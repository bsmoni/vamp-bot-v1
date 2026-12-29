import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import { Client, ClientUser, Routes } from 'discord.js'
import { config, id, safe } from './config.js'
import { openDB } from './db.js'
import { staff, live } from './permissions.js'
import { web } from './web.js'

// Only fixed, operator-facing hints may reach the log. Never print raw
// errors, connection strings, headers, or the submitted environment.
class StartupError extends Error {}

// Render supplies the actual hostname, including any suffix for a taken name.
export function dashboardConfig(env) {
  const vars = { ...env, PUBLIC_URL: env.RENDER_EXTERNAL_URL || env.PUBLIC_URL }
  const keys = [
    'DISCORD_CLIENT_ID',
    'DISCORD_TOKEN',
    'DISCORD_CLIENT_SECRET',
    'DATABASE_URL',
  ]
  for (const key of keys) {
    vars[key] = vars[key]?.trim()
    if (!vars[key])
      throw new StartupError('Missing ' + key + ' in Environment.')
  }
  if (!id.safeParse(vars.DISCORD_CLIENT_ID).success)
    throw new StartupError(
      'DISCORD_CLIENT_ID must be the numeric Discord Application ID.',
    )
  if (/\s/.test(vars.DISCORD_TOKEN))
    throw new StartupError(
      'DISCORD_TOKEN must contain only the bot token, without a Bot prefix or spaces.',
    )
  if (vars.TRUST_PROXY !== '1')
    throw new StartupError('Set TRUST_PROXY to 1 on the Render web service.')
  if (!vars.PUBLIC_URL?.startsWith('https://'))
    throw new StartupError(
      'Expected an HTTPS origin from RENDER_EXTERNAL_URL or PUBLIC_URL.',
    )
  if (!/^postgres(?:ql)?:\/\//i.test(vars.DATABASE_URL))
    throw new StartupError(
      'DATABASE_URL must be the full PostgreSQL connection string.',
    )
  try {
    return config(vars)
  } catch {
    throw new StartupError(
      'Check the HTTPS origin, PORT and any optional Discord IDs.',
    )
  }
}

// All operations use Discord's REST API. Do not start a gateway, register
// commands, run jobs or compete for the bot worker's advisory lock.
export async function dashboardAccess(client, conf) {
  client.rest.setToken(conf.token)
  const bot = await client.rest.get(Routes.user()).catch((error) => {
    if (error.status === 401 || error.status === 403)
      throw new StartupError(
        'Discord rejected DISCORD_TOKEN. Check the bot token stored on Render.',
      )
    if (error.status === 429)
      throw new StartupError('Discord rate limit reached. Retry later.')
    throw new StartupError(
      'Could not reach Discord to verify the bot. Check the connection and retry.',
    )
  })
  if (!bot.bot || bot.id !== conf.app)
    throw new StartupError(
      'The bot does not match the application. Check DISCORD_CLIENT_ID.',
    )
  client.user = new ClientUser(client, bot)

  async function guild(gid, uid, details = true) {
    // Use a fresh set of roles and channel overwrites per request. Share the
    // REST manager for rate limits, but not caches between requests.
    const view = new Client({
      intents: [],
      allowedMentions: safe,
      rest: { hashSweepInterval: 0, handlerSweepInterval: 0 },
    })
    view.sweepers.destroy()
    view.rest = client.rest
    view.user = new ClientUser(view, bot)
    try {
      const g = await view.guilds.fetch({ guild: gid, withCounts: details })
      if (g.id !== gid) return null
      const m = await live(g, uid)
      if (!staff(m)) return null
      if (details) {
        await Promise.all([g.channels.fetch(), g.members.fetchMe()])
        // REST guilds have no gateway availability flag. Only expose a
        // complete snapshot after both the member and channel checks pass.
        g.available = true
      }
      return g
    } catch (e) {
      if (e.status === 403 || e.status === 404) return null
      throw e
    }
  }

  async function servers(user) {
    const result = []
    // Intersect the user's OAuth list with the bot's own installations
    // before fetching membership data. Never expose unrelated guilds.
    let after
    for (;;) {
      const page = await client.guilds.fetch({ limit: 200, after })
      for (const gid of user.guilds) {
        if (!page.has(gid)) continue
        const g = await guild(gid, user.uid, false)
        if (g)
          result.push({ id: g.id, name: g.name, icon: g.iconURL({ size: 64 }) })
      }
      if (page.size < 200 || result.length === user.guilds.length) break
      const next = page.lastKey()
      if (!next || next === after) throw Error('Invalid guild pagination.')
      after = next
    }
    return result
  }
  return { ready: () => !!client.user, servers, guild }
}

function databaseHint(error) {
  switch (error.code) {
    case '28P01':
    case '28000':
      return 'PostgreSQL rejected the login. Check the role and password in DATABASE_URL.'
    case '3D000':
      return 'Database not found. Check the database name in DATABASE_URL.'
    case '42P01':
      return 'Missing sessions table. Use the same database and schema as the OriHost bot.'
    case '42501':
      return 'The database role cannot read Vamp tables. Check the role in DATABASE_URL.'
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'Database hostname lookup failed. Check the Neon host in DATABASE_URL.'
    case 'ERR_INVALID_URL':
    case 'ERR_INVALID_PORT':
      return 'Invalid DATABASE_URL. Use the complete connection string from Neon Connect.'
    case 'ETIMEDOUT':
    case 'ECONNREFUSED':
    case 'ECONNRESET':
      return 'Database connection failed. Check Neon availability and the connection endpoint.'
    default:
      return 'Could not open the existing database. Check DATABASE_URL and Neon availability.'
  }
}

export async function startDashboard(
  env = process.env,
  client = new Client({ intents: [], allowedMentions: safe }),
) {
  let db
  let stage = 'configuration'
  try {
    const conf = dashboardConfig(env)
    stage = 'Discord verification'
    const access = await dashboardAccess(client, conf)
    stage = 'database connection'
    db = await openDB(conf.db, { initialize: false })
    stage = 'web server'
    const server = web(client, db, conf, access).listen(conf.port, '0.0.0.0')
    await once(server, 'listening')
    console.log('Vamp dashboard ready:', conf.base)
    const close = () => server.close()
    server.once('close', async () => {
      process.off('SIGTERM', close)
      process.off('SIGINT', close)
      await client.destroy()
      await db.end()
    })
    process.once('SIGTERM', close)
    process.once('SIGINT', close)
    return server
  } catch (error) {
    await client.destroy()
    await db?.end()
    if (error instanceof StartupError) throw error
    if (stage === 'database connection')
      throw new StartupError(databaseHint(error))
    throw new StartupError(
      'Failed during ' + stage + '. Check the service settings.',
    )
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startDashboard().catch((error) => {
    const hint =
      error instanceof StartupError
        ? error.message
        : 'Check the service settings.'
    console.error('Dashboard startup failed: ' + hint)
    process.exitCode = 1
  })
}
