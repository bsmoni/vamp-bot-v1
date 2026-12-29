import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  PermissionFlagsBits as P,
  PermissionsBitField,
  Collection,
  ChannelType,
  MessageType,
  Events,
  MessageFlags,
} from 'discord.js'
import { slash, parsePrefix, parseSlash, commands } from '../src/commands.js'
import { run } from '../src/dispatch.js'
import { openDB, state } from '../src/db.js'
import { interact, memberEvent, wire } from '../src/events.js'
import { assignRoles, rememberRoles } from '../src/autoroles.js'
import { roleReaction, roleClick } from '../src/role-controls.js'
import { autoPublish } from '../src/announcements.js'
import { greetingText, routes } from '../src/greetings.js'
import { readWelcomeUpload } from '../src/welcome-upload.js'
import { safe } from '../src/config.js'
import sharp from 'sharp'
const id = (n) => String(900000000000000000n + BigInt(n))
const user = id(3),
  actor = id(2),
  guild = id(1),
  bot = id(4)
const all = new PermissionsBitField(P.Administrator)
const no = new PermissionsBitField(0n)
function fixture(db, st, gid = guild) {
  const g = {
    memberCount: 72,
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
    user: { id, bot: false, username: 'moni' },
    displayName: 'Moni',
    roles: {
      highest: { rank, comparePositionTo: (r) => rank - r.rank },
      cache: new Collection(),
    },
    permissions: new PermissionsBitField([P.ViewChannel]),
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
  victim.roles.add = async (r) => victim.roles.cache.set(r.id, r)
  victim.roles.remove = async (r) => victim.roles.cache.delete(r.id)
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
  const everyone = {
    id: gid,
    permissions: new PermissionsBitField([P.ViewChannel, P.SendMessages]),
  }
  g.roles.cache.set(gid, everyone)
  g.roles.everyone = everyone
  const sent = []
  const posts = new Collection()
  let next = 100
  ch.messages = { fetch: async (mid) => posts.get(mid) }
  ch.send = async (payload) => {
    const mid = id(next++)
    const msg = {
      id: mid,
      guild: g,
      channel: ch,
      channelId: ch.id,
      author: me.user,
      url: 'https://discord.com/channels/' + g.id + '/' + ch.id + '/' + mid,
      payload,
      react: async (emoji) => sent.push(emoji),
      edit: async (data) => {
        msg.payload = data
      },
      delete: async () => posts.delete(mid),
      reply: async (data) => ch.send(data),
    }
    posts.set(mid, msg)
    sent.push(msg)
    return msg
  }
  const role = (n, permissions = no) => {
    const r = {
      id: id(n),
      name: 'Member ' + n,
      editable: true,
      managed: false,
      permissions,
      rank: 2,
    }
    g.roles.cache.set(r.id, r)
    return r
  }
  return {
    role,
    posts,
    sent,
    g,
    m,
    me,
    victim,
    ch,
    db,
    st,
    exec: (input, who = m) =>
      state(db, g.id).then((st) =>
        run({ g, m: who, ch, db, st, ...parsePrefix(',' + input, ',') }),
      ),
  }
}
const dbTest = process.env.TEST_DATABASE_URL ? test : test.skip
async function scope(t) {
  const url = new URL(process.env.TEST_DATABASE_URL)
  const schema = 'onboarding_' + randomUUID().replaceAll('-', '')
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
test('All 16 autorole paths resolve consistently via Slash, comma and custom prefixes', () => {
  const root = slash().find((c) => c.name === 'autorole')
  const paths = []
  function walk(nodes, path = []) {
    for (const n of nodes) {
      const full = [...path, n.name]
      if (n.type === 2) {
        walk(n.options, full)
        continue
      }
      paths.push(full.join(' '))
      const opts = {
        getSubcommand: () => n.name,
        getSubcommandGroup: () => path[0],
        getRole: () => ({ id: user }),
        getChannel: () => ({ id: user }),
        getString: () => user,
      }
      const result = parseSlash({ commandName: root.name, options: opts })
      const args = commands
        .get(result.key)
        .args.filter((a) => !a.optional)
        .map(() => user)
      for (const p of [',', '!'])
        assert.equal(
          parsePrefix(p + ['autorole', ...full, ...args].join(' '), p).key,
          result.key,
        )
    }
  }
  walk(root.options)
  assert.equal(paths.length, 16)
  assert.equal(parsePrefix(',autorole list', ',').key, 'autorole-menu')
  assert.equal(
    parsePrefix(',buttonrole add ' + user, ',').key,
    'auto-button-add',
  )
  assert.equal(parsePrefix(',config boosts menu', ',').key, 'boosts-menu')
  assert.equal(parsePrefix(',welcome test', ',').key, 'welcome-preview')
  assert.equal(
    parsePrefix(',welcome ' + user + ' Glad to see you!', ',').args.text,
    'Glad to see you!',
  )
  assert.equal(
    parsePrefix(',welcome add ' + user + ' card 30 on Hello {user}', ',').args
      .self_destruct,
    30,
  )
  assert.equal(
    parsePrefix(',welcome add ' + user + ' See you in chat!', ',').args.text,
    'See you in chat!',
  )
  assert.equal(
    parsePrefix(',announcement ' + user + ' News | Welcome!', ',').args.title,
    'News',
  )
  assert.equal(
    parsePrefix(',stickyrole add ' + user + ' ' + actor, ',').key,
    'stickyrole-add',
  )
})
test('Placeholders are single-pass, and names cannot inject pings', () => {
  const result = greetingText(
    '{user.name} {server.name} {server.memberCount}',
    { name: 'Team @everyone', memberCount: 7 },
    { user: { username: 'Me' }, displayName: '{server} @here' },
  )
  assert.match(result, /^\{server\}/)
  assert.doesNotMatch(result, /@everyone|@here/)
  assert.match(result, /7$/)
})
test('Only standalone visible text-channel IDs are expanded, once', () => {
  const { g, ch, victim } = fixture()
  const hidden = { ...ch, id: id(23), permissionsFor: () => no }
  const voice = { ...ch, id: id(24), type: ChannelType.GuildVoice }
  g.channels.cache.set(hidden.id, hidden)
  g.channels.cache.set(voice.id, voice)
  victim.displayName = ch.id
  const mention = '<#' + ch.id + '>'
  assert.equal(
    greetingText('Read ' + ch.id + ', then (#' + ch.id + '). ' + mention, g, victim),
    'Read ' + mention + ', then (' + mention + '). ' + mention,
  )
  for (const token of [
    hidden.id, '#' + voice.id, id(100), user, '<@' + user + '>',
    '<@&' + id(30) + '>', 'https://example.com/' + ch.id, 'https://example.com/#' + ch.id,
    ch.id + '999', 'prefix' + ch.id, '0' + ch.id + 'aaa',
  ]) assert.equal(greetingText(token, g, victim), token)
  assert.equal(greetingText('{user.name} {user.id}', g, victim), ch.id + ' ' + user)
})
dbTest('Welcome links from the prefix, slash command and dashboard stay in one post', async (t) => {
  const { ctx, db, other } = await scope(t)
  const { g, ch, victim, posts } = ctx
  const rules = { ...ch, id: id(46), name: 'rules' }
  const roles = { ...ch, id: id(47), name: 'roles' }
  g.channels.cache.set(rules.id, rules)
  g.channels.cache.set(roles.id, roles)
  const body = 'Welcome {user}! Read ' + rules.id + ' and choose roles in #' + roles.id + '.'
  const expected = 'Read <#' + rules.id + '> and choose roles in <#' + roles.id + '>.'
  await ctx.exec('welcome ' + ch.id + ' embed on ' + body)
  const preview = await ctx.exec('welcome preview')
  assert.equal(preview.embeds[0].data.description, 'Welcome Moni! ' + expected)
  assert.equal(preview.text, undefined)
  assert.equal(posts.size, 0)
  await memberEvent(db, victim, true)
  const joined = posts.last()
  assert.equal(joined.channelId, ch.id)
  assert.equal(joined.payload.content, '<@' + user + '>')
  assert.equal(joined.payload.embeds[0].data.description, 'Welcome <@' + user + '>! ' + expected)
  assert.deepEqual(joined.payload.allowedMentions.users, [user])
  assert.deepEqual(joined.payload.allowedMentions.parse, [])
  assert.equal(posts.size, 1)
  const parsed = parseSlash({
    commandName: 'welcome',
    options: {
      getSubcommandGroup: () => null, getSubcommand: () => null, getChannel: () => ch,
      getString: (key) => ({ text: body, style: 'text', pingable: 'off' })[key],
    },
  })
  await run({ ...ctx, st: await state(db, g.id), ...parsed })
  await memberEvent(db, victim, true)
  assert.equal(posts.last().payload.content, 'Welcome Moni! ' + expected)
  assert.deepEqual(posts.last().payload.allowedMentions, safe)
  assert.equal((await state(db, other.g.id)).s.welcome, '')
  assert.match(await ctx.exec('welcome variables'), /CHANNEL_ID/)
})
dbTest(
  'Preview renders a PNG but does not post or ping. DM failure does not block other welcome channels',
  async (t) => {
    const { ctx, other, db } = await scope(t)
    const { g, ch, victim } = ctx
    const extra = { ...ch, id: id(45) }
    g.channels.cache.set(extra.id, extra)
    await ctx.exec(
      'welcome add ' + ch.id + ' card 0 on Meet {user} in {server}!',
    )
    await ctx.exec(
      'welcome add ' +
        extra.id +
        ' text Welcome {user.name} - {server.memberCount}',
    )
    await ctx.exec('config welcome dm on Hi {user.username}')
    const preview = await ctx.exec('welcome preview ' + ch.id)
    assert.equal(ctx.posts.size, 0)
    assert.doesNotMatch(preview.text, /<@/)
    assert.equal(
      (await sharp(preview.files[0].attachment).metadata()).format,
      'png',
    )
    let dm
    victim.send = async (payload) => {
      dm = payload
      throw Error('DMs disabled')
    }
    await memberEvent(db, victim, true)
    assert.equal(dm.content, 'Hi moni')
    assert.deepEqual(dm.allowedMentions, safe)
    assert.equal(ctx.posts.size, 2)
    const welcome = ctx.sent.find((x) => x.payload.files)
    assert.deepEqual(welcome.payload.allowedMentions.users, [user])
    assert.match(
      ctx.sent.find((x) => !x.payload.files).payload.content,
      /Moni - 72/,
    )
    assert.doesNotMatch(await other.exec('welcome list'), new RegExp(ch.id))
    await ctx.exec('welcome remove ' + extra.id)
    assert.equal(routes((await state(db, guild)).s, 'welcome').length, 1)
    await ctx.exec('goodbye add ' + ch.id + ' text Left: {user}')
    await memberEvent(db, victim, false)
    assert.equal(ctx.posts.last().payload.content, 'Left: Moni')
    await ctx.exec('boosts add ' + ch.id + ' text Thanks {user}!')
    assert.equal(routes((await state(db, guild)).s, 'boosts').length, 1)
    await assert.rejects(ctx.exec('welcome dm off', victim), /ManageGuild/)
  },
)

dbTest(
  'Join roles remain isolated; pending members wait, and only eligible roles return',
  async (t) => {
    const { db, ctx, other } = await scope(t)
    const r = ctx.role(11),
      alt = ctx.role(12),
      sticky = ctx.role(13),
      botRole = ctx.role(14),
      danger = ctx.role(15, all)
    const { victim } = ctx
    await assert.rejects(ctx.exec('autorole add ' + danger.id), /elevated/)
    await assert.rejects(
      ctx.exec('autorole add ' + r.id, victim),
      /ManageRoles/,
    )
    await ctx.exec('autorole add ' + r.id)
    await ctx.exec('autorole add ' + alt.id)
    await ctx.exec('autorole add ' + botRole.id + ' bots')
    await ctx.exec('autorole stickyrole add ' + sticky.id)
    await assert.rejects(ctx.exec('autorole reset yes'), /CONFIRM/)
    assert.match(await ctx.exec('autorole list'), /bots/)
    assert.doesNotMatch(await other.exec('autorole list'), new RegExp(r.id))
    const st = await state(db, guild)
    victim.pending = true
    await assignRoles(db, victim, st)
    assert.equal(victim.roles.cache.size, 0)
    victim.pending = false
    await assignRoles(db, victim, st)
    assert.deepEqual([...victim.roles.cache.keys()].sort(), [r.id, alt.id])
    await victim.roles.add(sticky)
    await rememberRoles(db, victim)
    victim.roles.cache.clear()
    alt.permissions = all
    await assignRoles(db, victim, st)
    assert.deepEqual([...victim.roles.cache.keys()].sort(), [r.id, sticky.id])
    victim.roles.cache.clear()
    victim.user.bot = true
    await assignRoles(db, victim, st)
    assert.deepEqual([...victim.roles.cache.keys()], [botRole.id])
    await ctx.exec('autorole remove ' + r.id)
    await ctx.exec('autorole reset CONFIRM')
    assert.match(await ctx.exec('autorole menu'), /No roles/)
    assert.match(
      await ctx.exec('autorole stickyrole menu'),
      new RegExp(sticky.id),
    )
  },
)
dbTest(
  'Button and dropdown controls validate server, panel and the original configuring staff member',
  async (t) => {
    const { ctx, other } = await scope(t)
    const r = ctx.role(11),
      alt = ctx.role(12)
    const current = { ...ctx, m: ctx.victim }
    await ctx.exec('autorole buttonrole add ' + r.id)
    const msg = ctx.posts.first()
    const i = {
      isChatInputCommand: () => false,
      isStringSelectMenu: () => false,
      isButton: () => true,
      message: msg,
      customId: 'v:rb:' + r.id,
    }
    await interact(current, i)
    assert.ok(ctx.victim.roles.cache.has(r.id))
    await interact(current, i)
    assert.equal(ctx.victim.roles.cache.size, 0)
    await assert.rejects(
      roleClick({ ...other, m: other.victim }, msg.id, 'button', r.id),
      /no longer available/,
    )
    await ctx.exec('autorole dropdownrole create ' + ctx.ch.id + ' ' + r.id)
    const menu = ctx.posts.last()
    await ctx.exec('autorole dropdownrole add ' + menu.id + ' ' + alt.id)
    assert.equal(
      menu.payload.components[0].toJSON().components[0].options.length,
      2,
    )
    await roleClick(current, menu.id, 'dropdown', alt.id)
    assert.ok(ctx.victim.roles.cache.has(alt.id))
    await ctx.exec('autorole dropdownrole remove ' + menu.id + ' ' + alt.id)
    await assert.rejects(
      roleClick(current, menu.id, 'dropdown', alt.id),
      /no longer available/,
    )
    ctx.m.permissions = no
    await assert.rejects(
      roleClick(current, menu.id, 'dropdown', r.id),
      /Manage Server/,
    )
  },
)
dbTest(
  'Reaction roles are bound to one emoji and one server message',
  async (t) => {
    const { db, ctx } = await scope(t)
    const r = ctx.role(11)
    const msg = await ctx.ch.send({ content: 'Choose' })
    await ctx.exec('reactionrole add ' + msg.id + ' ⭐ ' + r.id)
    const reaction = { message: msg, emoji: { name: '⭐' } }
    await roleReaction(db, reaction, ctx.victim.user, true)
    assert.ok(ctx.victim.roles.cache.has(r.id))
    await roleReaction(db, reaction, ctx.victim.user, false)
    assert.equal(ctx.victim.roles.cache.size, 0)
    await ctx.exec('reactionrole remove ' + msg.id + ' ⭐')
    await roleReaction(db, reaction, ctx.victim.user, true)
    assert.equal(ctx.victim.roles.cache.size, 0)
  },
)

dbTest(
  'Announcements block mass pings and cross-post only eligible staff messages',
  async (t) => {
    const { ctx, db, other } = await scope(t)
    const { ch, g, m, victim } = ctx
    await assert.rejects(
      ctx.exec('announce ' + ch.id + ' Not allowed', victim),
      /ManageGuild/,
    )
    const draft = await ctx.exec(
      'announce preview ' + ch.id + ' News | @everyone Check it out!',
    )
    assert.equal(draft.embeds[0].data.title, 'News')
    assert.equal(ctx.posts.size, 0)
    await ctx.exec('announce ' + ch.id + ' News | @everyone Check it out!')
    assert.deepEqual(ctx.posts.first().payload.allowedMentions, safe)
    assert.equal(ctx.posts.first().payload.embeds[0].data.title, 'News')
    await assert.rejects(
      ctx.exec('automation publisher add ' + ch.id),
      /announcement/,
    )
    const dest = { ...ch, id: id(25), type: ChannelType.GuildAnnouncement }
    g.channels.cache.set(dest.id, dest)
    await ctx.exec('automation publisher add ' + dest.id)
    assert.doesNotMatch(
      await other.exec('automation publisher menu'),
      new RegExp(dest.id),
    )
    let published = 0
    const msg = {
      guild: g,
      channel: dest,
      author: m.user,
      member: m,
      id: id(20),
      type: MessageType.Default,
      crosspostable: true,
      crosspost: async () => published++,
    }
    await autoPublish(db, { ...msg, author: victim.user, member: victim })
    await autoPublish(db, { ...msg, webhookId: bot })
    await autoPublish(db, { ...msg, type: MessageType.Reply })
    await autoPublish(db, msg)
    assert.equal(published, 1)
    m.permissions = new PermissionsBitField([
      P.ManageMessages,
      P.SendMessages,
      P.ViewChannel,
    ])
    await autoPublish(db, msg)
    assert.equal(published, 1)
    m.permissions = all
    await ctx.exec('automation publisher remove ' + dest.id)
    await autoPublish(db, msg)
    assert.equal(published, 1)
  },
)

// A tiny two-frame GIF, generated for this test; no external assets.
const welcomeGif = Buffer.from(
  'R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBCgABACwAAAAAAgACAIEAAP8AAAAAAAAAAAAIBgABCAQQEAA7',
  'base64',
)
const imageUpload = {
  url: 'https://cdn.discordapp.com/attachments/123/456/welcome.gif?ex=123',
  size: welcomeGif.length,
}
const imageOptions = {
  getSubcommandGroup: () => 'welcome',
  getSubcommand: () => 'image',
  getAttachment: () => imageUpload,
}
test('Welcome image supports an actual slash attachment and prefix upload', () => {
  const root = slash().find((c) => c.name === 'config')
  const image = root.options
    .find((g) => g.name === 'welcome')
    .options.find((c) => c.name === 'image')
  assert.equal(image.options[0].type, 11)
  assert.equal(image.options[0].required, true)
  assert.deepEqual(parsePrefix(',welcome image', ','), {
    key: 'welcome-image',
    args: {},
  })
  assert.equal(
    parsePrefix('!welcome image-remove', '!').key,
    'welcome-image-remove',
  )
  assert.throws(() =>
    parsePrefix(',welcome image https://example.com/image.gif', ','),
  )
  assert.equal(
    parseSlash({ commandName: 'config', options: imageOptions }).args
      .attachment,
    imageUpload,
  )
})

test('Welcome uploads preserve GIF frames and reject invalid files and external hosts', async () => {
  const download = async (url, opts) => {
    assert.equal(url.hostname, 'cdn.discordapp.com')
    assert.equal(opts.redirect, 'error')
    return new Response(welcomeGif)
  }
  const loaded = await readWelcomeUpload(imageUpload, download)
  assert.equal(loaded.format, 'gif')
  assert.deepEqual(loaded.bytes, welcomeGif)
  assert.equal(
    (await sharp(loaded.bytes, { animated: true }).metadata()).pages,
    2,
  )
  const forbidden = () => {
    throw Error('Unexpected download')
  }
  await assert.rejects(readWelcomeUpload(undefined, forbidden), /Attach/)
  await assert.rejects(
    readWelcomeUpload({ ...imageUpload, size: 4194305 }, forbidden),
    /4 MB/,
  )
  await assert.rejects(
    readWelcomeUpload(
      {
        ...imageUpload,
        url: 'https://cdn.discordapp.com.evil.example/attachments/123/456/x',
      },
      forbidden,
    ),
    /directly to Discord/,
  )
  await assert.rejects(
    readWelcomeUpload(
      { ...imageUpload, size: 3 },
      async () => new Response('bad'),
    ),
    /supported image/,
  )
  await assert.rejects(
    readWelcomeUpload(
      imageUpload,
      async () => new Response(Buffer.alloc(4194305)),
    ),
    /Could not download/,
  )
})

dbTest(
  'Custom banner persists per server; comma, slash, preview, join, replacement and removal work',
  async (t) => {
    const { db, ctx, other } = await scope(t)
    await ctx.exec('welcome add ' + ctx.ch.id + ' text Welcome {user}!')
    await other.exec('welcome add ' + other.ch.id + ' text Other server')
    const png = await sharp({
      create: { width: 8, height: 4, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer()
    const pngUpload = { ...imageUpload, size: png.length }
    let fetches = 0
    t.mock.method(globalThis, 'fetch', async (url) => {
      fetches++
      return new Response(url.search.includes('png') ? png : welcomeGif)
    })
    const handlers = new Map()
    const unwire = wire(
      {
        on: (event, fn) => handlers.set(event, fn),
        once: () => {},
      },
      db,
      {},
    )
    t.after(unwire)
    const prefixUpload = {
      id: id(105),
      guild: ctx.g,
      channel: ctx.ch,
      member: ctx.m,
      author: ctx.m.user,
      content: ',welcome image',
      type: MessageType.Default,
      attachments: new Collection([[id(106), imageUpload]]),
    }
    await handlers.get(Events.MessageCreate)(prefixUpload)
    assert.match(ctx.posts.last().payload.content, /saved/)
    const preview = await ctx.exec('welcome preview')
    assert.equal(preview.files[0].name, 'vamp-welcome.gif')
    assert.deepEqual(preview.files[0].attachment, welcomeGif)
    assert.doesNotMatch(preview.text, /<@/)
    assert.equal((await other.exec('welcome preview')).files, undefined)
    await memberEvent(db, ctx.victim, true)
    assert.deepEqual(ctx.posts.last().payload.files[0].attachment, welcomeGif)
    assert.match(ctx.posts.last().payload.content, /Welcome Moni/)
    assert.equal(fetches, 1)
    const i = {
      isChatInputCommand: () => true,
      commandName: 'config',
      options: {
        ...imageOptions,
        getAttachment: () => ({ ...pngUpload, url: imageUpload.url + '&png' }),
      },
    }
    await assert.rejects(interact({ ...ctx, m: ctx.victim }, i), /ManageGuild/)
    await interact(ctx, i)
    const updated = await ctx.exec('welcome preview')
    assert.equal(updated.files[0].name, 'vamp-welcome.png')
    assert.deepEqual(updated.files[0].attachment, png)
    assert.equal(fetches, 2)
    await ctx.exec('welcome image-remove')
    assert.equal((await ctx.exec('welcome preview')).files, undefined)
  },
)

dbTest(
  'Dashboard edits reach the next join and leave with isolated images, links and channels',
  async (t) => {
    const { web } = await import('../src/web.js')
    const { once } = await import('node:events')
    const { db, ctx, other } = await scope(t)
    const { g, m, ch, victim } = ctx
    const origin = 'http://127.0.0.1:3090'
    ctx.me.displayAvatarURL = () => '/vamp.png'
    const client = {
      guilds: {
        cache: new Collection([
          [g.id, g],
          [other.g.id, other.g],
        ]),
      },
    }
    const session = {
      username: 'Manager',
      guilds: [g.id],
      uid: m.id,
      csrf: 'csrf',
    }
    await db.query(
      "INSERT INTO sessions(hash,uid,username,csrf,expires,guilds) VALUES(encode(sha256('mock'::bytea),'hex'),$1,$2,$3,now()+interval '1 hour',$4)",
      [m.id, session.username, session.csrf, session.guilds],
    )
    const app = web(client, db, { base: origin, app: bot })
    const http = app.listen(0, '127.0.0.1')
    await once(http, 'listening')
    t.after(() => http.close())
    const api = 'http://127.0.0.1:' + http.address().port + '/api/g/'
    const headers = {
      origin,
      cookie: 'vamp=mock',
      'x-vamp-csrf': 'csrf',
      'content-type': 'application/json',
    }
    const post = (body, h = headers, gid = g.id) =>
      fetch(api + gid + '/greetings', {
        method: 'POST',
        headers: h,
        body: JSON.stringify(body),
      })
    const load = async () => (await fetch(api + g.id, { headers })).json()
    const media = (kind, gid = g.id) =>
      fetch(api + gid + '/greetings/' + kind + '/image', { headers })
    const design = {
      title: 'Welcome to {server}',
      footer: 'Member {server.memberCount}',
      links: [{ label: 'Twitch', url: 'https://twitch.tv/vamp' }],
    }
    const welcome = {
      revision: 0,
      kind: 'welcome',
      style: 'embed',
      channel: ch.id,
      ping: true,
      seconds: 0,
      text: 'Welcome {user}! See <#' + ch.id + '>',
      design,
      image: welcomeGif.toString('base64'),
    }
    assert.equal(
      (await post(welcome, { ...headers, origin: 'https://unknown.example' }))
        .status,
      403,
    )
    assert.equal(
      (await post(welcome, { ...headers, 'x-vamp-csrf': 'wrong' })).status,
      403,
    )
    assert.equal((await post(welcome, headers, other.g.id)).status, 403)
    assert.equal((await post({ ...welcome, channel: id(88) })).status, 400)
    assert.equal(
      (await post({ ...welcome, image: Buffer.from('bad').toString('base64') }))
        .status,
      400,
    )
    for (const url of [
      'javascript:alert(1)',
      'http://example.com',
      'https://example.com@unknown.example',
      'https://127.0.0.1',
      'https://www.https://example.onrender.com',
      'https://https://example.com',
      'https://www.http://example.com/path',
    ]) {
      assert.equal(
        (
          await post({
            ...welcome,
            design: { ...design, links: [{ label: 'Bad', url }] },
          })
        ).status,
        400,
      )
    }
    assert.equal(
      (
        await post({
          ...welcome,
          design: { ...design, links: Array(6).fill(design.links[0]) },
        })
      ).status,
      400,
    )
    const saved = await post(welcome)
    assert.equal(saved.status, 200)
    assert.deepEqual(await saved.json(), { ok: true, revision: 1 })
    const snapshot = await load()
    assert.equal(snapshot.greetings.welcome.format, 'gif')
    assert.equal(snapshot.greetings.goodbye.format, null)
    assert.ok(!JSON.stringify(snapshot).includes(welcome.image))
    assert.equal((await post(welcome)).status, 400)
    const image = await media('welcome')
    assert.equal(image.headers.get('content-type'), 'image/gif')
    assert.equal(image.headers.get('cache-control'), 'no-store')
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), welcomeGif)
    assert.equal((await media('welcome', other.g.id)).status, 403)
    await memberEvent(db, victim, true)
    const joined = ctx.posts.last().payload
    assert.equal(joined.embeds[0].data.title, 'Welcome to Test server')
    assert.equal(joined.embeds[0].data.footer.text, 'Member 72')
    assert.equal(
      joined.embeds[0].data.image.url,
      'attachment://vamp-welcome.gif',
    )
    assert.deepEqual(joined.allowedMentions.users, [user])
    assert.equal(joined.embeds[0].data.description, 'Welcome <@' + user + '>! See <#' + ch.id + '>')
    assert.deepEqual(joined.files[0].attachment, welcomeGif)
    assert.equal(
      joined.components[0].toJSON().components[0].url,
      design.links[0].url,
    )
    assert.equal(
      (await ctx.exec('welcome preview')).components[0].toJSON().components[0]
        .label,
      'Twitch',
    )
    ctx.me.permissions = new PermissionsBitField([P.ViewChannel, P.SendMessages])
    const plain = await ctx.exec('welcome preview')
    assert.equal(plain.text, 'Welcome Moni! See <#' + ch.id + '>')
    assert.equal(plain.files, undefined)
    assert.equal(plain.embeds, undefined)
    ctx.me.permissions = all
    const png = await sharp({
      create: { width: 8, height: 4, channels: 3, background: 'black' },
    })
      .png()
      .toBuffer()
    const goodbye = {
      ...welcome,
      revision: snapshot.revision,
      kind: 'goodbye',
      ping: false,
      text: 'Bye {user}',
      design: { title: 'See you later', footer: '', links: [] },
      image: png.toString('base64'),
    }
    assert.equal((await post({ ...goodbye, ping: true })).status, 400)
    assert.equal((await post(goodbye)).status, 200)
    await memberEvent(db, victim, false)
    const left = ctx.posts.last().payload
    assert.equal(left.embeds[0].data.description, 'Bye Moni')
    assert.equal(left.embeds[0].data.image.url, 'attachment://vamp-goodbye.png')
    assert.deepEqual(left.files[0].attachment, png)
    assert.deepEqual(left.allowedMentions, safe)
    assert.equal(left.components, undefined)
    const next = (await load()).revision
    assert.equal(
      (await post({ ...goodbye, revision: next, image: null })).status,
      200,
    )
    assert.equal((await media('goodbye')).status, 404)
    assert.equal((await media('welcome')).status, 200)
    await ctx.exec('welcome image-remove')
    assert.equal((await post({ ...welcome, revision: next + 1 })).status, 400)
    assert.equal((await media('welcome')).status, 404)
    assert.equal((await load()).settings.goodbyeText, goodbye.text)
    m.permissions = no
    assert.equal((await post({ ...welcome, revision: next + 2 })).status, 403)
  },
)

dbTest('Dashboard saves, slash commands and prefix messages share live guild settings', async (t) => {
  // Exercise each command without hitting the production burst limit.
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { web } = await import('../src/web.js')
  const { once } = await import('node:events')
  const { db, ctx, other } = await scope(t)
  const { g, m, ch, victim } = ctx
  const base = 'http://127.0.0.1:3090'
  ctx.me.displayAvatarURL = () => '/vamp.png'
  g.client.ws = { ping: 24 }
  const handlers = new Map()
  const client = {
    user: { id: bot },
    guilds: { cache: new Collection([[g.id, g], [other.g.id, other.g]]) },
    on: (event, fn) => handlers.set(event, fn),
    once: () => {},
  }
  t.after(wire(client, db, { base, app: bot }))
  await db.query(
    "INSERT INTO sessions(hash,uid,username,csrf,expires,guilds) VALUES(encode(sha256('mock'::bytea),'hex'),$1,'Manager','csrf',now()+interval '1 hour',$2)",
    [m.id, [g.id]],
  )
  const server = web(client, db, { base, app: bot }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const api = 'http://127.0.0.1:' + server.address().port + '/api/g/' + g.id
  const headers = {
    origin: base, cookie: 'vamp=mock', 'x-vamp-csrf': 'csrf',
    'content-type': 'application/json',
  }
  const save = async (action, data) => {
    const res = await fetch(api + '/' + action, {
      headers, method: 'POST', body: JSON.stringify(data),
    })
    assert.equal(res.status, 200)
    return res.json()
  }
  const send = async (content, who = m) => {
    now += 1100
    const before = ctx.posts.size
    await handlers.get(Events.MessageCreate)({
      guild: g, member: who, author: who.user, channel: ch, content,
    })
    return ctx.posts.size === before ? null : ctx.posts.last().payload
  }
  const slashCommand = async (commandName, options = {}, who = m) => {
    now += 1100
    let reply, deferred
    await handlers.get(Events.InteractionCreate)({
      applicationId: bot, commandName, guild: g, user: who.user, channel: ch,
      inGuild: () => true, isChatInputCommand: () => true,
      isButton: () => false, isStringSelectMenu: () => false,
      options: {
        getSubcommand: () => null, getSubcommandGroup: () => null,
        getString: (key) => options[key] ?? null,
        getChannel: () => ch, getInteger: () => null,
      },
      deferReply: async function (data) {
        deferred = data
        this.deferred = true
      },
      editReply: async (data) => { reply = data },
    })
    assert.ok(deferred)
    assert.ok(reply)
    return { ...reply, flags: deferred.flags }
  }
  assert.equal((await save('settings', {
    revision: 0, settings: { ...ctx.st.s, prefix: '!!' },
  })).revision, 1)
  assert.equal(await send(',ping'), null)
  assert.equal((await send('!!ping')).content, 'Gateway: 24 ms')
  assert.equal((await slashCommand('ping')).content, 'Gateway: 24 ms')
  assert.equal((await save('custom', { name: 'rules', body: 'Rules for {user}' })).ok, true)
  assert.equal((await send('!!rules')).content, 'Rules for Moni')
  assert.equal((await slashCommand('run', { name: 'rules' })).content, 'Rules for Moni')
  assert.equal((await slashCommand('prefix', { symbol: '-' })).flags, MessageFlags.Ephemeral)
  assert.equal((await send('-ping')).content, 'Gateway: 24 ms')
  assert.match((await slashCommand('welcome', { text: 'Denied' }, victim)).content, /ManageGuild/)
  assert.equal((await state(db, g.id)).s.welcome, '')
  const data = {
    revision: 2, kind: 'welcome', channel: '', style: 'embed', text: 'Fresh {user}',
    design: { title: '', footer: '', links: [] }, seconds: 0, ping: false,
    dm: { enabled: true, text: 'Fresh {user}' },
  }
  assert.equal((await save('greetings', data)).revision, 3)
  const dms = []
  victim.send = async (payload) => dms.push(payload.content)
  assert.match((await send('-welcome preview')).content, /Fresh Moni/)
  assert.equal(dms.length, 0)
  const before = ctx.posts.size
  await handlers.get(Events.GuildMemberAdd)(victim)
  assert.deepEqual(dms, ['Fresh Moni'])
  assert.equal(ctx.posts.size, before)
  const welcome = await slashCommand('welcome', { style: 'text', text: 'New {user}' })
  assert.match(welcome.content, /saved for/)
  assert.equal(welcome.flags, MessageFlags.Ephemeral)
  await handlers.get(Events.GuildMemberAdd)(victim)
  assert.equal(ctx.posts.last().payload.content, 'New Moni')
  assert.deepEqual(dms, ['Fresh Moni', 'New Moni'])
  assert.equal((await save('greetings', {
    ...data, revision: 4, channel: ch.id, text: 'Again {user}', dm: { enabled: true, text: 'Personal {user}' },
  })).revision, 5)
  assert.match((await send('-welcome view')).content, /Again/)
  await handlers.get(Events.GuildMemberAdd)(victim)
  assert.equal(ctx.posts.last().payload.embeds[0].data.description, 'Again Moni')
  assert.equal(dms.at(-1), 'Personal Moni')
  const goodbye = await slashCommand('goodbye', { style: 'text', text: 'Bye {user}' })
  assert.match(goodbye.content, /saved for/)
  await handlers.get(Events.GuildMemberRemove)(victim)
  assert.equal(ctx.posts.last().payload.content, 'Bye Moni')
  assert.equal((await state(db, other.g.id)).s.prefix, ',')
  assert.equal((await state(db, other.g.id)).s.welcome, '')
  assert.equal(await other.exec('customs'), 'No custom commands yet.')
})
