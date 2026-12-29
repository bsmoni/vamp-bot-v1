import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  PermissionFlagsBits as P,
  PermissionsBitField,
  Collection,
  ChannelType,
} from 'discord.js'
import { slash, parsePrefix, parseSlash, commands } from '../src/commands.js'
import { run } from '../src/dispatch.js'
import { openDB, state } from '../src/db.js'
import { confessionForm, birthDate } from '../src/community.js'
import { boardReaction, bump, reminders } from '../src/community-events.js'
import { enter, finalize } from '../src/draws.js'
import { interact } from '../src/events.js'
import { earn } from '../src/levels.js'
const id = (n) => String(900000000000000000n + BigInt(n))
const user = id(3),
  actor = id(2),
  guild = id(1),
  bot = id(4)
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
  return {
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
      run({ g, m: who, ch, db, st, ...parsePrefix(',' + input, ',') }),
  }
}
const dbTest = process.env.TEST_DATABASE_URL ? test : test.skip
async function scope(t) {
  const url = new URL(process.env.TEST_DATABASE_URL)
  const schema = 'community_' + randomUUID().replaceAll('-', '')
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
test('All 45 Community paths are registered and share the same prefix handlers', () => {
  const expected = {
    confess: '',
    confessions: 'config block unblock delete author reset',
    starboard: 'config',
    clownboard: 'config',
    bumpreminder: 'config',
    levels:
      'leaderboard.view rank roles config sync messages cleanup reset setxp setlevel removexp import',
    giveaways: 'start end cancel reroll menu',
    suggest: 'create reply consider reset progress deny approve config',
    birthday: 'view set list config',
    tags: 'use add random search remove menu',
  }
  const want = Object.entries(expected).flatMap(([k, v]) =>
    v.split(' ').map((x) => (k + ' ' + x.replace('.', ' ')).trim()),
  )
  assert.equal(want.length, 45)
  const actual = []
  function walk(items, path = []) {
    for (const item of items) {
      const full = [...path, item.name]
      const nested = item.options.filter((o) => o.type <= 2)
      if (nested.length) {
        walk(nested, full)
        continue
      }
      actual.push(full.join(' '))
      const result = parseSlash({
        commandName: full[0],
        options: {
          getSubcommandGroup: () => (full.length === 3 ? full[1] : null),
          getSubcommand: () => (full.length > 1 ? full.at(-1) : null),
          getUser: () => ({ id: user }),
          getInteger: () => 1,
          getString: () => 'sample',
          getChannel: () => ({ id: user }),
          getRole: () => ({ id: user }),
        },
      })
      const args = commands
        .get(result.key)
        .args.filter((a) => !a.optional)
        .map((a) =>
          a.type === 'Integer' ? a.min : a.type === 'String' ? 'sample' : user,
        )
      for (const p of [',', '!'])
        assert.equal(
          parsePrefix(p + [...full, ...args].join(' '), p).key,
          result.key,
        )
    }
  }
  walk(slash().filter((c) => Object.hasOwn(expected, c.name)))
  assert.deepEqual(actual.sort(), want.sort())
  assert.deepEqual(parsePrefix(',suggest New game nights', ',').args, {
    text: 'New game nights',
  })
  assert.deepEqual(parsePrefix(',giveaways start 2h 3 Gift cards', ',').args, {
    duration: '2h',
    winners: 3,
    prize: 'Gift cards',
  })
  assert.equal(parsePrefix(',rank', ',').key, 'rank')
  assert.equal(parsePrefix(',giveaway 10 Gift card', ',').key, 'giveaway')
  assert.equal(parsePrefix(',tag welcome', ',').key, 'tags-use')
  assert.equal(parsePrefix(',bday', ',').key, 'birthday-view')
  assert.deepEqual(parsePrefix(',confess secret', ',').args, {})
  assert.match(confessionForm().toJSON().title, /Owner/)
  assert.throws(() => birthDate('02-30'))
  assert.equal(birthDate('2/29'), '02-29')
})
dbTest(
  'Community tags, birthdays and suggestions respect server boundaries and permissions',
  async (t) => {
    const { ctx, other } = await scope(t)
    await assert.rejects(ctx.exec('tags add faq No', ctx.victim), /ManageGuild/)
    await ctx.exec('tags add faq Read the rules')
    assert.equal(
      (await ctx.exec('tags use faq')).embeds[0].data.description,
      'Read the rules',
    )
    await assert.rejects(other.exec('tags use faq'), /No matching/)
    await ctx.exec('birthday set 04-05', ctx.victim)
    assert.match(await ctx.exec('birthday list'), /04-05/)
    assert.doesNotMatch(await other.exec('birthday list'), /04-05/)
    await ctx.exec('birthday set remove', ctx.victim)
    assert.doesNotMatch(await ctx.exec('birthday list'), /04-05/)
    await ctx.exec('suggest config ' + ctx.ch.id)
    await ctx.exec('suggest create New events')
    const msg = ctx.posts.first()
    assert.deepEqual(ctx.sent.slice(1), ['👍', '👎'])
    await assert.rejects(
      ctx.exec('suggest approve ' + msg.id, ctx.victim),
      /ManageGuild/,
    )
    await assert.rejects(other.exec('suggest deny ' + msg.id), /No suggestion/)
    await ctx.exec('suggest progress ' + msg.id)
    assert.match(msg.payload.embeds[0].data.title, /In progress/)
    await ctx.exec('suggest approve ' + msg.id + ' Sounds great')
    assert.match(msg.payload.embeds[0].data.description, /Sounds great/)
    await ctx.exec('suggest reset ' + msg.id)
    assert.match(msg.payload.embeds[0].data.title, /Open/)
  },
)

dbTest(
  'Confession author lookup is owner-only; posting requires a form and block checks',
  async (t) => {
    const { ctx, db, other } = await scope(t)
    await ctx.exec('confessions config ' + ctx.ch.id)
    ctx.victim.permissions = new PermissionsBitField(P.ViewChannel)
    const form = {
      customId: 'v:confession',
      isChatInputCommand: () => false,
      isModalSubmit: () => true,
      fields: { getTextInputValue: () => 'I like bats' },
    }
    assert.match(await ctx.exec('confess my secret'), /private form/)
    assert.equal(ctx.posts.size, 0)
    const send = () => interact({ ...ctx, m: ctx.victim }, form)
    await send()
    const msg = ctx.posts.first()
    assert.doesNotMatch(JSON.stringify(msg.payload), new RegExp(user))
    const post = (
      await db.query("SELECT * FROM community_posts WHERE kind='confessions'")
    ).rows[0]
    assert.equal(post.body, '')
    const number = post.number
    assert.match(
      await ctx.exec('confessions author ' + number),
      new RegExp(user),
    )
    const staff = { ...ctx.m, id: id(18) }
    await assert.rejects(
      ctx.exec('confessions author ' + number, staff),
      /owner/,
    )
    await assert.rejects(
      other.exec('confessions author ' + number),
      /No such confession/,
    )
    await ctx.exec('confessions block ' + number)
    await assert.rejects(send(), /cannot post/)
    await ctx.exec('confessions unblock ' + number)
    await ctx.exec('confessions delete ' + number)
    assert.equal(ctx.posts.size, 0)
    await ctx.exec('confessions reset CONFIRM')
    await assert.rejects(send(), /No accessible/)
  },
)
dbTest(
  'XP import, edits, reset and rewards do not change a member’s coins or another server',
  async (t) => {
    const { db, ctx, other } = await scope(t)
    await ctx.exec('levels import CONFIRM ' + user + '=145, ' + actor + '=500')
    await ctx.exec('levels removexp ' + user + ' 10')
    await other.exec('levels setlevel ' + user + ' 3')
    assert.match(await ctx.exec('levels leaderboard view'), /135 XP/)
    assert.match(await other.exec('levels rank ' + user), /Level 3/)
    await db.query('UPDATE accounts SET coins=80 WHERE guild=$1 AND uid=$2', [
      guild,
      user,
    ])
    await assert.rejects(ctx.exec('levels reset YES'), /CONFIRM/)
    await ctx.exec('levels reset CONFIRM')
    assert.match(await ctx.exec('balance ' + user), /80 coins/)
    assert.match(await ctx.exec('levels rank ' + user), /0 XP/)
    assert.match(await other.exec('levels rank ' + user), /200 XP/)
    const role = {
      id: id(19),
      editable: true,
      managed: false,
      permissions: all,
      rank: 2,
    }
    ctx.g.roles.cache.set(role.id, role)
    await assert.rejects(ctx.exec('levels roles 2 ' + role.id), /elevated/)
    role.permissions = no
    await ctx.exec('levels roles 2 ' + role.id)
    await ctx.exec('levels setxp ' + user + ' 90')
    ctx.victim.roles.add = async (r) => ctx.victim.roles.cache.set(r.id, r)
    await earn(db, ctx.st, {
      guild: ctx.g,
      member: ctx.victim,
      channel: ctx.ch,
    })
    assert.ok(ctx.victim.roles.cache.has(role.id))
    ctx.victim.roles.cache.clear()
    role.permissions = all
    assert.match(await ctx.exec('levels sync ' + user), /1 skipped/)
    assert.equal(ctx.victim.roles.cache.size, 0)
  },
)
dbTest(
  'Multi-winner draws never repeat an entrant or reroll the same winners',
  async (t) => {
    const { db, ctx } = await scope(t)
    await ctx.exec('giveaways start 30m 2 Gift cards')
    const mid = ctx.posts.first().id
    for (const uid of [user, actor, id(18), id(19)])
      await enter(db, guild, ctx.ch.id, mid, uid)
    const result = await finalize(db, guild, mid, 'end')
    assert.equal(new Set(result.winners).size, 2)
    await db.query('UPDATE draws SET published=true WHERE message=$1', [mid])
    const again = await finalize(db, guild, mid, 'reroll')
    assert.equal(new Set([...again.winners, ...result.winners]).size, 4)
  },
)

dbTest(
  'Boards ignore private messages and self votes and only post once',
  async (t) => {
    const { ctx, db } = await scope(t)
    await ctx.exec('starboard config ' + ctx.ch.id + ' 2')
    const source = { ...ctx.ch, id: id(12) }
    ctx.g.channels.cache.set(source.id, source)
    const msg = {
      id: id(13),
      guild: ctx.g,
      channelId: source.id,
      channel: source,
      author: ctx.m.user,
      url:
        'https://discord.com/channels/' +
        guild +
        '/' +
        source.id +
        '/' +
        id(13),
      content: 'Welcome!',
    }
    const people = new Collection([
      [actor, ctx.m.user],
      [user, ctx.victim.user],
    ])
    const reaction = {
      message: msg,
      count: 3,
      emoji: { name: '⭐' },
      users: { fetch: async () => people },
    }
    await boardReaction(db, reaction, ctx.victim.user)
    people.set(id(21), { id: id(21), bot: false })
    source.permissionsFor = () => no
    await boardReaction(db, reaction, ctx.victim.user)
    assert.equal(ctx.posts.size, 0)
    source.permissionsFor = ctx.ch.permissionsFor
    await Promise.all([
      boardReaction(db, reaction, ctx.victim.user),
      boardReaction(db, reaction, ctx.victim.user),
    ])
    assert.equal(ctx.posts.size, 1)
    assert.match(
      ctx.posts.first().payload.embeds[0].data.description,
      /Welcome!/,
    )
  },
)
dbTest(
  'Bump reminders require the actual DISBOARD sender, and birthday reminders are once per day',
  async (t) => {
    const { ctx, db } = await scope(t)
    await ctx.exec('birthday config ' + ctx.ch.id)
    await ctx.exec('birthday set 06-25', ctx.victim)
    await ctx.exec('bumpreminder config ' + ctx.ch.id)
    const msg = {
      guild: ctx.g,
      author: { id: bot },
      channelId: ctx.ch.id,
      id: id(16),
      embeds: [{ description: 'Bump done!' }],
    }
    await bump(db, msg)
    const date = new Date('2099-06-25T00:01:00Z')
    await reminders(db, ctx.g, date)
    assert.equal(ctx.sent.length, 1)
    msg.author.id = '302050872383242240'
    await bump(db, msg)
    await reminders(db, ctx.g, new Date(0))
    assert.equal(ctx.sent.length, 1)
    await reminders(db, ctx.g, date)
    await reminders(db, ctx.g, date)
    assert.equal(ctx.sent.length, 2)
    assert.match(ctx.sent.at(-1).payload.content, /bump/)
  },
)
