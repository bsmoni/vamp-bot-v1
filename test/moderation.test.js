import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  PermissionFlagsBits as P,
  PermissionsBitField,
  Collection,
  ChannelType,
} from 'discord.js'
import {
  slash,
  parsePrefix,
  parseSlash,
  commands,
  validated,
} from '../src/commands.js'
import { modPaths, modAliases } from '../src/mod-specs.js'
import { run } from '../src/dispatch.js'
import { openDB, state } from '../src/db.js'
import { cacheSnipe, forgetSnipes } from '../src/mod-messages.js'
import { millis, messageRef, effect } from '../src/mod-utils.js'
import { moderationTick } from '../src/moderation.js'
const id = (n) => String(900000000000000000n + BigInt(n))
const user = id(3),
  actor = id(2),
  guild = id(1),
  bot = id(4)
const member = ' <@' + user + '>'
const all = new PermissionsBitField(P.Administrator)
const no = new PermissionsBitField(0n)
function fixture(db, st, gid = guild) {
  const g = {
    id: gid,
    available: true,
    ownerId: actor,
    name: 'Test server',
    client: { user: { id: bot } },
    channels: { cache: new Collection() },
    roles: { cache: new Collection() },
    members: { cache: new Collection() },
  }
  const make = (id, rank) => ({
    id,
    guild: g,
    user: { id, bot: false },
    roles: {
      highest: { rank, comparePositionTo: (r) => rank - r.rank },
      cache: new Collection(),
    },
    permissions: no,
    send: async () => true,
    moderatable: true,
    manageable: true,
    kickable: true,
    bannable: true,
    voice: {},
  })
  const m = make(actor, 10)
  m.permissions = all
  const me = make(bot, 9)
  me.permissions = all
  const victim = make(user, 1)
  g.members.me = me
  for (const u of [m, me, victim]) g.members.cache.set(u.id, u)
  g.members.fetch = async ({ user }) => g.members.cache.get(user)
  const ch = {
    id: id(5),
    guild: g,
    type: ChannelType.GuildText,
    permissionsFor: (u) => u.permissions,
    permissionOverwrites: { cache: new Collection() },
  }
  g.channels.cache.set(ch.id, ch)
  const everyone = { id: gid, permissions: no }
  g.roles.cache.set(gid, everyone)
  g.roles.everyone = everyone
  return {
    g,
    m,
    me,
    victim,
    ch,
    db,
    st,
    exec: (input) =>
      run({ g, m, ch, db, st, ...parsePrefix(',' + input, ',') }),
  }
}
const dbTest = process.env.TEST_DATABASE_URL ? test : test.skip
async function scope(t) {
  const url = new URL(process.env.TEST_DATABASE_URL)
  const schema = 'mod_' + randomUUID().replaceAll('-', '')
  const base = await openDB(url.href)
  await base.query('CREATE SCHEMA ' + schema)
  url.searchParams.set('options', '-c search_path=' + schema)
  const db = await openDB(url.href)
  t.after(async () => {
    await db.end()
    await base.query('DROP SCHEMA ' + schema + ' CASCADE')
    await base.end()
  })
  const st = await state(db, guild)
  const other = await state(db, id(22))
  return { db, ctx: fixture(db, st), other: fixture(db, other, id(22)) }
}
test('The full moderation catalog has 85 slash paths, each parsed by both entry points', () => {
  const expected = {
    snipe: 'message edit reaction',
    kick: '',
    warn: 'add list',
    ban: '',
    purge: 'chat reactions',
    history: '',
    timeout: 'add remove list',
    mute: 'add remove list setup image.add image.remove image.list reaction.add reaction.remove reaction.list',
    jail: 'add remove list',
    unban: 'user all cancel',
    lockdown:
      'ignore.add ignore.remove ignore.list channel unlock all unlockall role clear',
    case: 'notes.menu notes.add notes.remove proof.menu proof.add proof.remove view reason remove removeall recentbans',
    rename: '',
    forcenickname: 'set remove list',
    drag: '',
    channel:
      'thread.add thread.remove thread.rename thread.lock thread.unlock thread.watch thread.watchlist nuke.now nuke.add nuke.archive nuke.remove nuke.view nuke.list info topic slowmode revokefiles hide unhide talk copyperms naughty moveall pin unpin firstmessage poll quickpoll',
    invoke: 'set clear view',
  }
  const roots = slash()
  const names = Object.keys(expected)
  const actual = []
  function walk(items, path = []) {
    for (const cmd of items) {
      const full = [...path, cmd.name]
      assert.ok(cmd.options.length <= 25)
      const nested = cmd.options.filter((x) => x.type <= 2)
      if (nested.length) walk(nested, full)
      else {
        actual.push(full.join(' '))
        const opts = {
          getSubcommandGroup: () => (full.length === 3 ? full[1] : null),
          getSubcommand: () => (full.length > 1 ? full.at(-1) : null),
          getUser: () => ({ id: user }),
          getInteger: () => 1,
          getString: () => 'test',
          getRole: () => ({ id: user }),
          getChannel: () => ({ id: user }),
          getMentionable: () => ({ id: user }),
          getBoolean: () => false,
        }
        const { key } = parseSlash({ commandName: full[0], options: opts })
        assert.equal(modPaths.get(key), full.join(' '))
        assert.equal(commands.get(key).privateReply, true)
        const parts = commands
          .get(key)
          .args.filter((a) => !a.optional)
          .map((a) =>
            a.type === 'Integer'
              ? a.min
              : a.type === 'String'
                ? 'sample'
                : user,
          )
        assert.equal(
          parsePrefix('!' + [...full, ...parts].join(' '), '!').key,
          key,
        )
      }
    }
  }
  walk(roots.filter((c) => names.includes(c.name)))
  const want = names.flatMap((n) =>
    expected[n]
      ? expected[n].split(' ').map((v) => n + ' ' + v.replace('.', ' '))
      : [n],
  )
  assert.equal(want.length, 85)
  assert.deepEqual(actual.sort(), want.sort())
})
test('Moderation prefix shortcuts retain the actual command permissions', () => {
  for (const [path, key] of modAliases) {
    const args = commands
      .get(key)
      .args.filter((a) => !a.optional)
      .map((a) =>
        a.type === 'Integer' ? a.min : a.type === 'String' ? 'sample' : user,
      )
    assert.equal(
      parsePrefix('!!' + [path, ...args].join(' '), '!!').key,
      key,
      path,
    )
  }
  assert.equal(
    parsePrefix(',mute' + member + ' 15 spamming', ',').key,
    'timeout',
  )
  assert.equal(
    parsePrefix(',mute' + member + ' 15m spamming', ',').key,
    'mute-add',
  )
  assert.equal(
    parsePrefix(',timeout add' + member + ' 2h repeated spam --silent', ',')
      .args.reason,
    'repeated spam',
  )
  assert.equal(
    parsePrefix(',ban' + member + ' 1d spam', ',').args.duration,
    '1d',
  )
  assert.equal(parsePrefix(',purge links 4', ',').key, 'purge-links')
  assert.throws(() => validated('unbanall', 'x'), /reserved/)
  assert.throws(() => validated('thread', 'x'), /reserved/)
  assert.throws(() => parsePrefix(',purge 101', ','))
  assert.throws(() => parsePrefix(',ban' + member + ' ' + 'x'.repeat(310), ','))
  assert.equal(parsePrefix(',poll A or B?', ',').key, 'poll')
  assert.equal(parsePrefix(',channel poll 5 A or B?', ',').key, 'channel-poll')
  assert.equal(millis('2h'), 7200000)
  assert.throws(() => millis('29d', 40320))
  assert.throws(() =>
    messageRef(
      { id: guild },
      'https://discord.com/channels/' + id(6) + '/' + id(5) + '/' + user,
    ),
  )
})
dbTest(
  'Warning, notes, reason and history are scoped to each guild, and a DM failure never creates a duplicate',
  async (t) => {
    const { ctx, other, db } = await scope(t)
    ctx.victim.send = async () => {
      throw Error('DM disabled')
    }
    assert.match(
      await ctx.exec('warn add' + member + ' spam'),
      /could not receive/,
    )
    assert.match(await ctx.exec('warnings' + member), /spam/)
    assert.equal(await other.exec('warnings' + member), 'No warnings.')
    const { rows } = await db.query('SELECT id FROM mod_cases WHERE guild=$1', [
      guild,
    ])
    assert.equal(rows.length, 1)
    const cid = rows[0].id
    assert.match(await ctx.exec('case view ' + cid), /spam/)
    await assert.rejects(other.exec('case view ' + cid), /No such case/)
    await ctx.exec('case reason ' + cid + ' Updated reason')
    assert.match(await ctx.exec('history' + member), /Updated reason/)
    await ctx.exec('notes add' + member + ' private note')
    assert.match(await ctx.exec('case notes menu' + member), /private note/)
    assert.doesNotMatch(await other.exec('notes' + member), /private note/)
    await ctx.exec('clearwarnings' + member)
    assert.equal(await ctx.exec('warnings' + member), 'No warnings.')
  },
)
dbTest(
  'Permission and hierarchy checks reject unauthorized requests before Discord mutations',
  async (t) => {
    const { ctx } = await scope(t)
    let calls = 0
    ctx.victim.kick = async () => calls++
    ctx.m.permissions = no
    await assert.rejects(ctx.exec('kick' + member), /KickMembers/)
    ctx.m.permissions = all
    ctx.me.permissions = no
    await assert.rejects(ctx.exec('kick' + member), /required permissions/)
    ctx.me.permissions = all
    ctx.victim.roles.highest.rank = 12
    await assert.rejects(ctx.exec('kick' + member), /role order/)
    ctx.victim.roles.highest.rank = 1
    ctx.victim.permissions = all
    await assert.rejects(ctx.exec('kick' + member), /protected/)
    assert.equal(calls, 0)
    ctx.victim.permissions = no
    await ctx.exec('kick' + member)
    assert.equal(calls, 1)
  },
)
dbTest(
  'Only the owner can confirm mass unbans and channel replacement, and the invoking channel is protected',
  async (t) => {
    const { ctx } = await scope(t)
    await assert.rejects(ctx.exec('unban all no'), /CONFIRM/)
    await assert.rejects(
      ctx.exec('nuke CONFIRM ' + ctx.ch.id),
      /different channel/,
    )
    ctx.g.ownerId = id(20)
    await assert.rejects(ctx.exec('unban all CONFIRM'), /owner/)
    await assert.rejects(
      ctx.exec('channel nuke now CONFIRM ' + ctx.ch.id),
      /owner/,
    )
  },
)
dbTest(
  'Purge targets only recent unpinned messages and never the source command or a different author',
  async (t) => {
    const { ctx } = await scope(t)
    const messages = new Collection()
    for (let i = 10; i <= 15; i++)
      messages.set(id(i), {
        id: id(i),
        pinned: i === 11,
        createdTimestamp: Date.now() - (i === 12 ? 15 * 86400000 : 0),
        author: { id: i === 13 ? actor : user },
        content: i === 14 ? 'ordinary text' : 'https://example.test',
      })
    ctx.ch.messages = { fetch: async () => messages }
    let deleted
    ctx.ch.bulkDelete = async (arr) => {
      deleted = arr
      return { size: arr.length }
    }
    await run({
      ...ctx,
      ...parsePrefix(',purge chat 20 ' + user + ' links', ','),
      sourceMessage: id(10),
    })
    assert.deepEqual(
      deleted.map((x) => x.id),
      [id(15)],
    )
    await assert.rejects(
      ctx.exec('purge chat 20 ' + user + ' contains'),
      /Add text/,
    )
  },
)
dbTest(
  'Lockdown restores all original overwrite states without widening permissions',
  async (t) => {
    const { ctx } = await scope(t)
    const allow = new PermissionsBitField(P.SendMessages)
    const deny = new PermissionsBitField(P.CreatePrivateThreads)
    const cache = ctx.ch.permissionOverwrites.cache
    cache.set(guild, { allow, deny })
    ctx.ch.permissionOverwrites.edit = async (_, patch) => {
      for (const [k, v] of Object.entries(patch)) {
        allow.remove(P[k])
        deny.remove(P[k])
        if (v === true) allow.add(P[k])
        if (v === false) deny.add(P[k])
      }
    }
    await ctx.exec('lockdown')
    assert.ok(deny.has(P.SendMessages))
    await ctx.exec('unlock')
    assert.ok(allow.has(P.SendMessages))
    assert.ok(deny.has(P.CreatePrivateThreads))
    assert.ok(!deny.has(P.SendMessagesInThreads))
    await ctx.exec('lockdown')
    deny.remove(P.SendMessages)
    await assert.rejects(ctx.exec('unlock'), /changed manually/)
  },
)
dbTest(
  'Snipe is opt-in, scoped to the original channel and removed on opt-out',
  async (t) => {
    const { ctx, other, db } = await scope(t)
    const msg = {
      guild: ctx.g,
      channel: ctx.ch,
      channelId: ctx.ch.id,
      author: ctx.victim.user,
      content: 'private text',
    }
    await cacheSnipe(db, 'message', msg)
    await assert.rejects(ctx.exec('snipe message'), /disabled/)
    await ctx.exec('modsettings snipe on')
    await cacheSnipe(db, 'message', msg)
    assert.match(await ctx.exec('snipe message'), /private text/)
    await assert.rejects(other.exec('snipe message'), /disabled/)
    await ctx.exec('modsettings snipe off')
    forgetSnipes(guild)
    await ctx.exec('modsettings snipe on')
    await assert.rejects(ctx.exec('snipe message'), /No recent event/)
  },
)
dbTest(
  'A temporary ban expires after a restart without lifting a different ban',
  async (t) => {
    const { ctx, db } = await scope(t)
    let reason,
      unbans = 0
    ctx.g.bans = {
      create: async (_, opts) => {
        reason = opts.reason
      },
      fetch: async () => ({ reason }),
      remove: async () => {
        unbans++
      },
    }
    await ctx.exec('tempban' + member + ' 1h spam')
    assert.ok(await effect(ctx, 'tempban', user))
    const client = { guilds: { cache: new Collection([[guild, ctx.g]]) } }
    await db.query(
      "UPDATE mod_effects SET expires=now()-interval '1 minute' WHERE guild=$1",
      [guild],
    )
    await moderationTick(client, db)
    assert.equal(unbans, 1)
    await ctx.exec('tempban' + member + ' 1h another reason')
    reason = 'Manual ban from another moderator'
    await db.query(
      "UPDATE mod_effects SET expires=now()-interval '1 minute' WHERE guild=$1",
      [guild],
    )
    await moderationTick(client, db)
    assert.equal(unbans, 1)
  },
)
dbTest(
  'Mute refuses conflicting role grants, then limits and restores only its own role',
  async (t) => {
    const { ctx, db } = await scope(t)
    const role = {
      id: id(25),
      rank: 2,
      permissions: no,
      editable: true,
      managed: false,
    }
    ctx.g.roles.cache.set(role.id, role)
    await db.query(
      "INSERT INTO mod_config(guild,name,value) VALUES($1,'restriction:mute-image',$2)",
      [guild, role.id],
    )
    const grants = ctx.ch.permissionOverwrites.cache
    grants.set(role.id, {
      deny: new PermissionsBitField([P.AttachFiles, P.EmbedLinks]),
      allow: no,
    })
    grants.set(user, {
      id: user,
      deny: no,
      allow: new PermissionsBitField(P.EmbedLinks),
    })
    ctx.victim.roles.add = async (r) => ctx.victim.roles.cache.set(r.id, r)
    ctx.victim.roles.remove = async (r) => ctx.victim.roles.cache.delete(r.id)
    await assert.rejects(ctx.exec('imute' + member + ' 1h'), /Conflicting/)
    assert.ok(!ctx.victim.roles.cache.has(role.id))
    grants.delete(user)
    await ctx.exec('imute' + member + ' 1h')
    assert.ok(ctx.victim.roles.cache.has(role.id))
    await ctx.exec('iunmute' + member)
    assert.ok(!ctx.victim.roles.cache.has(role.id))
  },
)
dbTest(
  'A protected channel is not cloned and a mismatched clone never deletes the original',
  async (t) => {
    const { ctx } = await scope(t)
    const c = {
      ...ctx.ch,
      id: id(32),
      isThread: () => false,
      threads: {
        cache: new Collection(),
        fetchActive: async () => ({ threads: new Collection() }),
        fetchArchived: async () => ({ threads: new Collection() }),
      },
      fetchWebhooks: async () => new Collection(),
      messages: { fetchPins: async () => ({ items: [], hasMore: false }) },
    }
    ctx.g.channels.cache.set(c.id, c)
    let cloned = 0,
      deleted = 0
    c.clone = async () => {
      cloned++
      return {
        ...c,
        id: id(33),
        guildId: guild,
        permissionOverwrites: { cache: new Collection([[user, {}]]) },
      }
    }
    c.delete = async () => deleted++
    ctx.st.s.log = c.id
    await assert.rejects(ctx.exec('nuke CONFIRM ' + c.id), /different channel/)
    assert.equal(cloned, 0)
    ctx.st.s.log = ''
    await assert.rejects(ctx.exec('nuke CONFIRM ' + c.id), /verify/)
    assert.equal(cloned, 1)
    assert.equal(deleted, 0)
  },
)
