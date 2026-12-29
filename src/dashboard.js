import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import { Client, ClientUser, Routes } from 'discord.js'
import { check, config, safe } from './config.js'
import { openDB } from './db.js'
import { staff, live } from './permissions.js'
import { web } from './web.js'

// Render supplies the actual hostname, including any suffix for a taken name.
export function dashboardConfig(env) {
  const conf = config({
    ...env,
    PUBLIC_URL: env.RENDER_EXTERNAL_URL || env.PUBLIC_URL,
  })
  check(
    conf.proxy && conf.base.startsWith('https://'),
    'Use HTTPS and TRUST_PROXY=1.',
  )
  return conf
}

// All operations use Discord's REST API. Do not start a gateway, register
// commands, run jobs or compete for the bot worker's advisory lock.
export async function dashboardAccess(client, conf) {
  client.rest.setToken(conf.token)
  const bot = await client.rest.get(Routes.user())
  check(
    bot.bot && bot.id === conf.app,
    'The bot does not match the application.',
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
      const g = await view.guilds.fetch({ guild: gid, withCounts: false })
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

export async function startDashboard(
  env = process.env,
  client = new Client({ intents: [], allowedMentions: safe }),
) {
  const conf = dashboardConfig(env)
  let db
  try {
    const access = await dashboardAccess(client, conf)
    db = await openDB(conf.db, { initialize: false })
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
    throw error
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startDashboard().catch(() => {
    console.error(
      'Dashboard startup failed. Check HTTPS, TRUST_PROXY, Discord credentials and the existing database.',
    )
    process.exitCode = 1
  })
}
