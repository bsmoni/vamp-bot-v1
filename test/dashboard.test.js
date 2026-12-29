import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { Client, Routes, PermissionFlagsBits as P } from 'discord.js'
import {
  dashboardAccess,
  dashboardConfig,
  startDashboard,
} from '../src/dashboard.js'
import { openDB } from '../src/db.js'
import { web } from '../src/web.js'
import { config } from '../src/config.js'

const bot = '100000000000000001'
const uid = '100000000000000002'
const first = '100000000000000003'
const second = '100000000000000004'
const hidden = '100000000000000005'
const staffRole = '100000000000000006'
const botRole = '100000000000000007'
const env = {
  DISCORD_CLIENT_ID: bot,
  DISCORD_TOKEN: 'test-only',
  DISCORD_CLIENT_SECRET: 'test-only',
  DATABASE_URL: 'postgresql://localhost/test',
  PUBLIC_URL: 'http://localhost:3000',
  RENDER_EXTERNAL_URL: 'https://example.onrender.com',
  TRUST_PROXY: '1',
  PORT: '10000',
}
const conf = dashboardConfig(env)
const role = (id, permissions, position) => ({
  id,
  permissions: String(permissions),
  position,
  name: id,
  managed: false,
})

function fixture(t) {
  const client = new Client({ intents: [] })
  t.after(() => client.destroy())
  client.login = () => assert.fail('Dashboard must not open a Discord gateway')
  const allowed = new Set([first, second])
  const calls = []
  const identity = {
    id: bot,
    bot: true,
    username: 'Vamp',
    discriminator: '0',
    avatar: null,
  }
  const guilds = [first, second, hidden].map((id) => ({
    id,
    name: id,
    icon: null,
    permissions: '0',
    owner_id: hidden,
    features: [],
    premium_tier: 0,
    roles: [
      role(id, P.ViewChannel, 0),
      role(staffRole, P.ManageGuild, 1),
      role(botRole, P.Administrator, 2),
    ],
  }))
  client.rest.get = async (path) => {
    calls.push(path)
    if (path === Routes.user()) return identity
    if (path === Routes.userGuilds()) return guilds
    for (const g of guilds) {
      if (path === Routes.guild(g.id)) return g
      if (path === Routes.guildMember(g.id, uid))
        return {
          user: { id: uid, username: 'Tester', discriminator: '0' },
          roles: allowed.has(g.id) ? [staffRole] : [],
        }
      if (path === Routes.guildMember(g.id, bot))
        return { user: identity, roles: [botRole] }
      if (path === Routes.guildChannels(g.id))
        return [
          {
            id: g.id + '0',
            type: 0,
            guild_id: g.id,
            name: 'general',
            permission_overwrites: [],
          },
        ]
    }
    assert.fail('Unexpected route: ' + path)
  }
  return { client, calls, allowed }
}

test('Render uses the assigned HTTPS domain and rejects a missing proxy or insecure origin', () => {
  assert.equal(conf.base, env.RENDER_EXTERNAL_URL)
  assert.equal(conf.port, 10000)
  assert.throws(() => dashboardConfig({ ...env, TRUST_PROXY: '0' }))
  assert.throws(() => dashboardConfig({ ...env, RENDER_EXTERNAL_URL: '' }))
})

test('The bot can link to Render without changing its local OAuth origin', () => {
  const vars = { ...env, DASHBOARD_URL: env.RENDER_EXTERNAL_URL }
  assert.equal(config(vars).base, env.PUBLIC_URL)
  assert.equal(config(vars).dashboard, env.RENDER_EXTERNAL_URL)
  assert.equal(config(env).dashboard, env.PUBLIC_URL)
  for (const url of ['http://example.com', 'https://user@example.com', 'https://example.com/a'])
    assert.throws(() => config({ ...vars, DASHBOARD_URL: url }))
})

test('The standalone dashboard rejects a token for a different application', async (t) => {
  const { client } = fixture(t)
  await assert.rejects(
    dashboardAccess(client, { ...conf, app: uid }),
    /does not match/,
  )
})

test('Startup hints identify settings, never their contents', () => {
  for (const key of [
    'DISCORD_CLIENT_ID',
    'DISCORD_TOKEN',
    'DISCORD_CLIENT_SECRET',
    'DATABASE_URL',
  ]) {
    assert.throws(
      () => dashboardConfig({ ...env, [key]: ' ' }),
      new RegExp('Missing ' + key),
    )
  }
  assert.throws(
    () => dashboardConfig({ ...env, TRUST_PROXY: '' }),
    /TRUST_PROXY/,
  )
  assert.throws(
    () =>
      dashboardConfig({ ...env, PUBLIC_URL: 'bad', RENDER_EXTERNAL_URL: '' }),
    /HTTPS/,
  )
  assert.throws(
    () => dashboardConfig({ ...env, DATABASE_URL: 'PRIVATE_VALUE' }),
    (err) =>
      err.message.includes('DATABASE_URL') &&
      !err.message.includes('PRIVATE_VALUE'),
  )
  assert.equal(
    dashboardConfig({ ...env, DISCORD_TOKEN: '  test-only  ' }).token,
    'test-only',
  )
})

test('Discord rejection is distinguished from an outage without logging raw errors', async (t) => {
  const { client } = fixture(t)
  for (const [status, hint] of [
    [401, /DISCORD_TOKEN/],
    [503, /Could not reach Discord/],
  ]) {
    client.rest.get = async () => {
      throw Object.assign(new Error('PRIVATE_VALUE'), { status })
    }
    await assert.rejects(
      dashboardAccess(client, conf),
      (err) => hint.test(err.message) && !err.message.includes('PRIVATE_VALUE'),
    )
  }
})

test(
  'Dashboard starts alongside a locked bot worker without running migrations',
  {
    skip: !process.env.TEST_DATABASE_URL,
  },
  async (t) => {
    const { client } = fixture(t)
    const worker = await openDB(process.env.TEST_DATABASE_URL)
    const lock = await worker.connect()
    t.after(async () => {
      lock.release()
      await worker.end()
    })
    await lock.query("SELECT pg_advisory_lock(hashtext('vamp:'||$1))", [bot])
    await lock.query("SELECT pg_advisory_lock(hashtext('vamp:schema:v1'))")
    const probe = createServer().listen(0, '127.0.0.1')
    await once(probe, 'listening')
    const port = probe.address().port
    probe.close()
    await once(probe, 'close')
    const server = await startDashboard(
      {
        ...env,
        DATABASE_URL: process.env.TEST_DATABASE_URL,
        PORT: String(port),
      },
      client,
    )
    t.after(() => server.close())
    const origin = 'http://127.0.0.1:' + server.address().port
    assert.equal((await fetch(origin + '/health')).status, 200)
    assert.match(
      await (await fetch(origin + '/')).text(),
      /Sign in with Discord/,
    )
    assert.equal(client.isReady(), false)
  },
)

test('REST dashboard separates servers and rechecks permission before every write', async (t) => {
  const { client, calls, allowed } = fixture(t)
  const access = await dashboardAccess(client, conf)
  const user = {
    uid,
    username: 'Tester',
    csrf: 'test-csrf',
    guilds: [first, second],
  }
  const db = {
    query: async (sql) => {
      if (sql.startsWith('SELECT * FROM sessions')) return { rows: [user] }
      if (sql.startsWith('SELECT g.settings'))
        return { rows: [{ settings: {}, revision: 0 }] }
      assert.match(sql, /^SELECT /)
      return { rows: [] }
    },
  }
  const server = web(client, db, conf, access).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const headers = {
    cookie: '__Host-vamp=mock',
    origin: conf.base,
    'x-vamp-csrf': user.csrf,
  }
  const get = (path) => fetch(origin + path, { headers })
  assert.equal((await get('/health')).status, 200)
  const login = await fetch(origin + '/auth/login', { redirect: 'manual' })
  assert.equal(
    new URL(login.headers.get('location')).searchParams.get('redirect_uri'),
    conf.base + '/auth/callback',
  )
  assert.match(login.headers.get('set-cookie'), /Secure/i)
  const me = await (await get('/api/me')).json()
  assert.deepEqual(
    me.servers.map((g) => g.id),
    [first, second],
  )
  for (const id of [first, second]) {
    const res = await get('/api/g/' + id)
    assert.equal(res.status, 200)
    assert.deepEqual(
      (await res.json()).channels.map((c) => c.id),
      [id + '0'],
    )
  }
  assert.equal((await get('/api/g/' + hidden)).status, 403)
  assert.ok(!calls.includes(Routes.guild(hidden)))
  allowed.delete(second)
  const post = await fetch(origin + '/api/g/' + second + '/custom', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'welcome', body: 'Hello' }),
  })
  assert.equal(post.status, 403)
  assert.deepEqual(
    (await (await get('/api/me')).json()).servers.map((g) => g.id),
    [first],
  )
  assert.equal(client.isReady(), false)
})
