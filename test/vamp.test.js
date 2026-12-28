import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  PermissionFlagsBits as P,
  PermissionsBitField,
  Collection,
} from 'discord.js'
import {
  parsePrefix,
  parseSlash,
  slash,
  commands,
  validated,
} from '../src/commands.js'
import { authorize, safeRole } from '../src/permissions.js'
import { activeEntitlement, brand, storeLink } from '../src/subscription.js'
import { settings, perms, safe } from '../src/config.js'
import {
  openDB,
  state,
  saveSettings,
  customize,
  reward,
  sendCoins,
  buy,
} from '../src/db.js'
import {
  publishPanel,
  click,
  dropdown,
  openTicket,
  manageTicket,
} from '../src/tickets.js'
import { onVoice, room } from '../src/voice.js'
import { enter, finalize } from '../src/draws.js'
import { web } from '../src/web.js'
import { run } from '../src/dispatch.js'
import { tracks, music } from '../src/music.js'
const id = (n) => String(100000000000000000n + BigInt(n))
const gid = id(10),
  other = id(11),
  uid = id(20),
  bot = id(21)
const s = settings.parse({})
const none = new PermissionsBitField(0n),
  all = new PermissionsBitField(P.Administrator)
test('Discord commands, aliases, feature flags and prefixes', () => {
  const list = slash()
  assert.equal(new Set(list.map((c) => c.name)).size, list.length)
  assert.ok(list.length <= 100)
  assert.equal(list.find((c) => c.name === 'voicemaster').options.length, 19)
  assert.equal(list.find((c) => c.name === 'join-to-create').options.length, 5)
  assert.equal(
    parsePrefix(',vm name Midnight Club', ',').args.name,
    'Midnight Club',
  )
  assert.equal(parsePrefix(',jtc setup', ',').key, 'vm-setup')
  assert.equal(
    parsePrefix(',voicemaster permit <@&' + uid + '>', ',').args.target,
    uid,
  )
  assert.equal(parsePrefix('!help', ','), null)
  assert.equal(
    parsePrefix(',mute <@' + uid + '> 15 reason', ',').key,
    'timeout',
  )
  assert.throws(() => parsePrefix(',vm limit 100', ','))
  assert.throws(() => validated('vm', 'x'))
  assert.throws(() => validated('ban', 'x'))
  assert.equal(
    new PermissionsBitField(BigInt(perms)).has(P.Administrator),
    false,
  )
  assert.deepEqual(safe.parse, [])
  for (const cmd of list) {
    const walk = (opts, names = []) => {
      for (const o of opts.filter((o) => o.type <= 2)) {
        if (o.type === 2) walk(o.options, [o.name])
        else {
          const i = {
            commandName: cmd.name,
            options: {
              getSubcommandGroup: () => names[0],
              getSubcommand: () => o.name,
              getString: () => 'sample',
              getInteger: () => 4,
              getUser: () => ({ id: uid }),
              getChannel: () => ({ id: uid }),
              getRole: () => ({ id: uid }),
              getMentionable: () => ({ id: uid }),
            },
          }
          assert.ok(commands.has(parseSlash(i).key))
        }
      }
    }
    walk(cmd.options)
  }
})
test('Permission checks deny elevated roles and privilege escalation via aliases', () => {
  const m = { user: { bot: false }, permissions: none },
    ch = { permissionsFor: () => all }
  assert.throws(() =>
    authorize(m, ch, commands.get(parsePrefix(',clear 5', ',').key)),
  )
  assert.throws(() =>
    authorize(
      { ...m, permissions: all },
      { permissionsFor: () => none },
      commands.get('kick'),
    ),
  )
  assert.throws(() =>
    safeRole(
      { id: gid },
      { id: uid, editable: true, permissions: all },
      { ...m, id: uid, permissions: all, guild: { ownerId: uid } },
    ),
  )
})
test('Premium entitlement matches application, SKU, user and time', () => {
  const e = { sku_id: uid, user_id: gid, application_id: bot }
  assert.equal(activeEntitlement(e, bot, uid, gid), true)
  for (const patch of [
    { user_id: other },
    { guild_id: gid },
    { sku_id: other },
    { deleted: true },
    { ends_at: '2021-01-01' },
    { starts_at: '2090-01-01' },
  ])
    assert.equal(activeEntitlement({ ...e, ...patch }, bot, uid, gid), false)
  assert.equal(
    storeLink(bot, uid),
    'https://discord.com/application-directory/' + bot + '/store/' + uid,
  )
})
test('Only server-specific profile calls; no remote image fetches', async () => {
  let data
  const ctx = {
    st: { premium: true },
    g: {
      id: gid,
      members: {
        editMe: async (d) => {
          data = d
        },
        me: {},
      },
    },
    m: { id: uid, permissions: all },
    db: { query: async () => {} },
  }
  await assert.rejects(
    brand(ctx, { nick: 'Test', image: 'https://example.org/file.jpg' }),
  )
  await assert.rejects(
    brand({ ...ctx, st: { premium: false } }, { nick: 'Test' }),
  )
  await brand(ctx, {
    nick: 'Night',
    image:
      'data:image/png;base64,' +
      readFileSync(new URL('../public/avatar.png', import.meta.url)).toString(
        'base64',
      ),
  }).catch(async (e) => {
    if (!/1 MB/.test(e.message)) throw e
    const { default: sharp } = await import('sharp')
    const bytes = await sharp(
      readFileSync(new URL('../public/avatar.png', import.meta.url)),
    )
      .resize(100)
      .png()
      .toBuffer()
    await brand(ctx, {
      nick: 'Night',
      image: 'data:image/png;base64,' + bytes.toString('base64'),
    })
  })
  assert.equal(data.nick, 'Night')
  assert.ok(Buffer.isBuffer(data.avatar))
})
test('Music rejects URLs, paths and unlisted files', async () => {
  for (const track of [
    'https://example.com/a.mp3',
    '../sample.mp3',
    'C:\\test.wav',
  ])
    await assert.rejects(
      music({
        g: { id: gid },
        m: { voice: { channel: { type: 2 } } },
        key: 'play',
        args: { track },
      }),
    )
})
test('Dropdown sends only indexed options, with a single selection', () => {
  const data = {
    title: 'Support',
    description: 'Select',
    options: [{ label: 'Help' }, { label: 'Application' }],
  }
  const menu = dropdown(s, data).components[0].toJSON().components[0]
  assert.equal(menu.type, 3)
  assert.deepEqual(
    menu.options.map((x) => x.value),
    ['0', '1'],
  )
})
const dbTest = process.env.TEST_DATABASE_URL ? test : test.skip
async function dbScope(t) {
  const schema = 'test_' + randomUUID().replaceAll('-', '')
  const url = new URL(process.env.TEST_DATABASE_URL)
  const db = await openDB(url.href)
  await db.query('CREATE SCHEMA ' + schema)
  url.searchParams.set('options', '-c search_path=' + schema)
  const pool = await openDB(url.href)
  t.after(async () => {
    await pool.end()
    await db.query('DROP SCHEMA ' + schema + ' CASCADE')
    await db.end()
  })
  await state(pool, gid)
  await state(pool, other)
  return pool
}
dbTest(
  'Independent server settings and commands; stale writes blocked',
  async (t) => {
    const db = await dbScope(t)
    await saveSettings(db, gid, uid, { ...s, prefix: '!' }, 0)
    await assert.rejects(saveSettings(db, gid, uid, s, 0))
    assert.equal((await state(db, other)).s.prefix, ',')
    await customize(db, gid, uid, 'rules', 'A')
    await customize(db, other, uid, 'rules', 'B')
    const response = async (id) =>
      run({
        db,
        g: { id },
        m: { id: uid },
        key: 'rules',
        args: {},
        st: await state(db, id),
      })
    assert.equal(await response(gid), 'A')
    assert.equal(await response(other), 'B')
    const writes = await Promise.allSettled(
      Array.from({ length: 15 }, (_, i) =>
        customize(db, gid, uid, 'x' + i, 'text'),
      ),
    )
    assert.equal(writes.filter((r) => r.status === 'fulfilled').length, 9)
  },
)
dbTest('Concurrent claims and transfers never double spend', async (t) => {
  const db = await dbScope(t)
  const claims = await Promise.all(
    Array.from({ length: 10 }, () => reward(db, gid, uid, 'daily')),
  )
  assert.deepEqual(claims.filter(Boolean), [100])
  assert.equal(await reward(db, other, uid, 'daily'), 100)
  await buy(db, gid, uid, 'rose')
  const moves = await Promise.allSettled([
    sendCoins(db, gid, uid, bot, 60),
    sendCoins(db, gid, uid, other, 60),
  ])
  assert.equal(moves.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(
    (
      await db.query('SELECT sum(coins) total FROM accounts WHERE guild=$1', [
        gid,
      ])
    ).rows[0].total,
    '60',
  )
})
dbTest(
  'Giveaway entries, deadline and rerolls are scoped to one server',
  async (t) => {
    const db = await dbScope(t)
    await db.query(
      "INSERT INTO draws(guild,channel,message,prize,ends) VALUES($1,$2,$3,'Prize',now()+interval '1 minute')",
      [gid, uid, bot],
    )
    await assert.rejects(enter(db, other, uid, bot, uid))
    await enter(db, gid, uid, bot, uid)
    await enter(db, gid, uid, bot, uid)
    await enter(db, gid, uid, bot, other)
    await assert.rejects(finalize(db, gid, bot, 'auto'))
    const draw = await finalize(db, gid, bot, 'end')
    await db.query('UPDATE draws SET published=true WHERE message=$1', [bot])
    assert.notEqual(
      draw.winner,
      (await finalize(db, gid, bot, 'reroll')).winner,
    )
  },
)
function fakeGuild() {
  let n = 100
  const channels = new Collection(),
    roles = new Collection(),
    people = new Collection()
  const g = {
    id: gid,
    ownerId: uid,
    maximumBitrate: 96000,
    client: { user: { id: bot } },
    roles: { cache: roles, everyone: { id: gid } },
    members: {
      cache: people,
      me: { id: bot },
      fetch: async ({ user }) => people.get(user),
    },
    channels: { cache: channels },
    available: true,
  }
  const member = (id, permissions) => {
    const m = {
      id,
      guild: g,
      permissions,
      user: { bot: false, username: 'name' },
      displayName: 'Test',
      roles: { cache: new Collection() },
      voice: {
        setChannel: async (c) => {
          m.voice.channel = c
          m.voice.channelId = c.id
          c.members.set(m.id, m)
        },
      },
    }
    people.set(id, m)
    return m
  }
  const m = member(uid, all),
    visitor = member(other, none)
  g.channels.create = async (input) => {
    const c = {
      id: id(n++),
      ...input,
      overwrites: input.permissionOverwrites,
      guild: g,
      permissionsFor: () => all,
      members: new Collection(),
      permissionOverwrites: {
        cache: new Collection(),
        edit: async () => {},
        delete: async () => {},
      },
      send: async (payload) => ({ id: id(n++), payload }),
      delete: async () => channels.delete(c.id),
      setUserLimit: async (k) => {
        c.userLimit = k
      },
    }
    channels.set(c.id, c)
    return c
  }
  return { g, m, visitor }
}
dbTest(
  'Multiple ticket menus, duplicate clicks, private routing and claims',
  async (t) => {
    const db = await dbScope(t),
      { g, m, visitor } = fakeGuild()
    const ch = await g.channels.create({ type: 0 }),
      second = await g.channels.create({ type: 0 }),
      cat = await g.channels.create({ type: 4 })
    const support = { id: id(43), name: 'Staff' }
    g.roles.cache.set(support.id, support)
    const ctx = { db, g, m, ch, st: await state(db, gid) }
    const options = ['Support', 'Application'].map((label) => ({
      label,
      description: '',
      category: cat.id,
      support: support.id,
    }))
    const mid = await publishPanel(ctx, {
      channel: ch.id,
      title: 'Main',
      description: 'Select',
      options,
    })
    const mid2 = await publishPanel(ctx, {
      channel: second.id,
      title: 'Extra',
      description: 'Select',
      options,
    })
    const user = { ...ctx, m: visitor }
    await assert.rejects(click(user, mid2, 'ticket', '0'))
    await assert.rejects(click(user, mid, 'ticket', '7'))
    await Promise.all([
      click(user, mid, 'ticket', '0'),
      click(user, mid, 'ticket', '0'),
    ])
    await click(user, mid, 'ticket', '1')
    await click({ ...user, ch: second }, mid2, 'ticket', '0')
    const rows = (await db.query('SELECT * FROM tickets WHERE guild=$1', [gid]))
      .rows
    assert.equal(rows.length, 3)
    const ticket = g.channels.cache.get(rows[0].channel)
    assert.equal(ticket.overwrites[0].deny[0], P.ViewChannel)
    assert.equal(ticket.overwrites[2].id, support.id)
    await assert.rejects(manageTicket({ ...user, ch: ticket, key: 'claim' }))
    await manageTicket({ ...ctx, ch: ticket, key: 'claim' })
    const closed = await manageTicket({ ...user, ch: ticket, key: 'close' })
    await closed.after()
    assert.equal(g.channels.cache.has(ticket.id), false)
  },
)
dbTest(
  'VoiceMaster setup, lobby entry, claim and empty-room cleanup',
  async (t) => {
    const db = await dbScope(t),
      { g, m, visitor } = fakeGuild()
    const ctx = {
      db,
      g,
      m,
      st: await state(db, gid),
      key: 'vm-setup',
      args: {},
    }
    await room(ctx)
    const st = await state(db, gid),
      lobby = g.channels.cache.get(st.s.lobby)
    assert.equal(lobby.name, 'Join to Create')
    await m.voice.setChannel(lobby)
    await onVoice(
      db,
      {},
      { guild: g, member: m, channel: lobby, channelId: lobby.id },
    )
    const c = m.voice.channel
    assert.notEqual(c.id, lobby.id)
    await visitor.voice.setChannel(c)
    const otherCtx = {
      ...ctx,
      m: visitor,
      st,
      key: 'vm-limit',
      args: { limit: 3 },
    }
    await assert.rejects(room(otherCtx))
    await assert.rejects(room({ ...otherCtx, key: 'vm-claim' }))
    c.members.delete(m.id)
    await room({ ...otherCtx, key: 'vm-claim' })
    await room(otherCtx)
    assert.equal(c.userLimit, 3)
    await assert.rejects(
      room({ ...ctx, st, key: 'vm-reset', args: { confirm: 'RESET' } }),
    )
    c.members.clear()
    await onVoice(
      db,
      { channelId: c.id, channel: c },
      { guild: g, member: visitor, channelId: null },
    )
    assert.equal(g.channels.cache.has(c.id), false)
  },
)
dbTest(
  'Dashboard rejects wrong origin, invalid CSRF and users without Manage Server',
  async (t) => {
    const db = await dbScope(t),
      { g, m } = fakeGuild()
    const cookie = randomUUID(),
      hash = createHash('sha256').update(cookie).digest('hex')
    await db.query(
      "INSERT INTO sessions(hash,uid,username,csrf,expires,guilds) VALUES ($1,$2,'test','csrf',now()+interval '1 hour',$3)",
      [hash, uid, [gid]],
    )
    const client = {
      guilds: { cache: new Collection([[gid, g]]) },
      isReady: () => true,
    }
    const conf = { app: bot, base: 'http://127.0.0.1' }
    const server = web(client, db, conf).listen(0, '127.0.0.1')
    await new Promise((r) => server.once('listening', r))
    conf.base += ':' + server.address().port
    t.after(() => server.close())
    const post = (origin, csrf, serverId = gid) =>
      fetch(conf.base + '/api/g/' + serverId + '/custom', {
        method: 'POST',
        headers: {
          origin,
          'x-vamp-csrf': csrf,
          cookie: 'vamp=' + cookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ name: 'hello', body: 'Welcome' }),
      })
    assert.equal((await post('https://invalid.example', 'csrf')).status, 403)
    assert.equal((await post(conf.base, 'wrong')).status, 403)
    assert.equal((await post(conf.base, 'csrf', other)).status, 403)
    assert.equal((await post(conf.base, 'csrf')).status, 200)
    m.permissions = none
    assert.equal((await post(conf.base, 'csrf')).status, 403)
  },
)
import { personal, linkPremium } from '../src/subscription.js'
import { refreshLink } from '../src/events.js'
dbTest(
  'One buyer, two servers: personal access is portable but server activation, permissions and revocation are isolated',
  async (t) => {
    const db = await dbScope(t)
    const conf = { app: bot, sku: id(400) }
    const { g, m, visitor } = fakeGuild()
    const second = fakeGuild()
    second.g.id = other
    let calls = 0
    let valid = true
    const client = {
      rest: {
        get: async (route, { query }) => {
          calls++
          assert.equal(query.get('sku_ids'), conf.sku)
          return valid
            ? [
                {
                  application_id: bot,
                  sku_id: conf.sku,
                  user_id: uid,
                  ends_at: new Date(Date.now() + 3600000).toISOString(),
                },
              ]
            : []
        },
      },
    }
    g.client = second.g.client = client
    m.displayAvatarURL = () => 'https://cdn.discordapp.com/avatars/test.png'
    const profile = async (g, m) =>
      run({
        db,
        g,
        m,
        conf,
        key: 'profile',
        args: {},
        st: await state(db, g.id),
      })
    assert.ok((await profile(g, m)).embeds.length)
    assert.ok((await profile(second.g, m)).embeds.length)
    assert.equal(calls, 1)
    await assert.rejects(profile(g, visitor), /Premium/)
    await assert.rejects(
      linkPremium({ db, g, conf, m: visitor }, true),
      /Manage Server/,
    )
    assert.equal((await state(db, gid)).premium, false)
    await linkPremium({ db, g, conf, m }, true)
    await linkPremium({ db, g: second.g, conf, m: second.m }, true)
    assert.equal((await state(db, gid)).premium, true)
    assert.equal((await state(db, other)).premium, true)
    visitor.permissions = all
    await assert.rejects(
      linkPremium({ db, g, conf, m: visitor }, false),
      /Only the subscriber/,
    )
    await linkPremium({ db, g, conf, m }, false)
    assert.equal((await state(db, gid)).premium, false)
    assert.equal((await state(db, other)).premium, true)
    await linkPremium({ db, g, conf, m }, true)
    m.permissions = none
    await refreshLink(db, g, conf)
    assert.equal((await state(db, gid)).premium, false)
    assert.equal((await state(db, other)).premium, true)
    valid = false
    assert.equal(await personal(db, client, conf, uid, true), false)
    assert.equal((await state(db, other)).premium, false)
    await assert.rejects(profile(second.g, m), /Premium/)
  },
)
import { expandAlias } from '../src/aliases.js'
import { messagePrefix } from '../src/events.js'
test('Mention dispatch recognizes only this bot; custom prefixes may contain more than one character', () => {
  assert.equal(
    messagePrefix('<@' + bot + '> play Sun', ',', bot),
    '<@' + bot + '>',
  )
  assert.equal(
    messagePrefix('<@!' + bot + '> ban', ',', bot),
    '<@!' + bot + '>',
  )
  assert.equal(messagePrefix('<@' + uid + '> play Sun', ',', bot), null)
  assert.equal(messagePrefix('<@' + bot + '>play', ',', bot), null)
  assert.equal(parsePrefix('!!play Luna', '!!').args.query, 'Luna')
  assert.equal(parsePrefix(',prefix set !!', ',').args.symbol, '!!')
  assert.equal(settings.parse({ prefix: '!!' }).prefix, '!!')
  assert.throws(() => settings.parse({ prefix: '/' }))
})
dbTest(
  'Server aliases retain the invoker’s permissions and cannot shadow other commands',
  async (t) => {
    const db = await dbScope(t)
    const { g, m, visitor } = fakeGuild()
    const ch = await g.channels.create({ type: 0 })
    const ctx = { db, g, m, ch, st: await state(db, gid) }
    const command = (input) => run({ ...ctx, ...parsePrefix(input, ',') })
    await command(',alias add bye ban {0} Breaking rules')
    const c = parsePrefix(',bye <@' + uid + '>', ',')
    const expanded = await expandAlias(db, gid, c)
    assert.equal(expanded.key, 'ban')
    assert.equal(expanded.args.user, uid)
    assert.equal(expanded.args.reason, 'Breaking rules')
    await assert.rejects(run({ ...ctx, m: visitor, ...expanded }), /BanMembers/)
    assert.equal((await expandAlias(db, other, c)).key, 'bye')
    await assert.rejects(command(',alias add ban avatar'), /reserved/)
    await assert.rejects(command(',alias add repeat bye'), /built-in/)
    await assert.rejects(customize(db, gid, uid, 'bye', 'test'), /alias/)
    await command(',alias remove bye')
    assert.equal((await expandAlias(db, gid, c)).key, 'bye')
  },
)
dbTest(
  'Canceled giveaways have no winner and cannot be rerolled',
  async (t) => {
    const db = await dbScope(t)
    await db.query(
      "INSERT INTO draws(guild,channel,message,prize,ends) VALUES($1,$2,$3,'Prize',now()+interval '1 minute')",
      [gid, uid, bot],
    )
    await enter(db, gid, uid, bot, uid)
    const draw = await finalize(db, gid, bot, 'cancel')
    assert.equal(draw.winner, null)
    assert.equal(draw.canceled, true)
    await db.query('UPDATE draws SET published=true WHERE message=$1', [bot])
    await assert.rejects(finalize(db, gid, bot, 'reroll'))
    await assert.rejects(enter(db, gid, uid, bot, other))
  },
)
test('GitHub-edited replies are registered in both command formats and never need an eval', async () => {
  const ctx = {
    g: { name: 'Midnight' },
    m: { id: uid, displayName: 'Luna', user: { bot: false } },
    st: { s },
  }
  const reply = await run({ ...ctx, ...parsePrefix(',about', ',') })
  assert.match(reply, /Luna/)
  assert.match(reply, /Midnight/)
  assert.ok(slash().some((c) => c.name === 'about'))
  assert.throws(() => validated('about', 'different'))
})
