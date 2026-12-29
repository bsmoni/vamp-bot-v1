import { options, config, destination } from './community-config.js'
import {
  PermissionFlagsBits as P,
  ActionRowBuilder,
  TextInputBuilder,
  ModalBuilder,
  TextInputStyle,
} from 'discord.js'
import { audit, transaction } from './db.js'
import { safe, check, id, response } from './config.js'
import { clean, card } from './common.js'
import { live } from './permissions.js'
import { text, owner, confirm, lines } from './mod-utils.js'
import { levels } from './levels.js'

export function confessionForm() {
  return new ModalBuilder()
    .setCustomId('v:confession')
    .setTitle('Vamp • Owner can identify you')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('text')
          .setStyle(TextInputStyle.Paragraph)
          .setLabel('Anonymous post for this server')
          .setPlaceholder('Visible to everyone. The owner can identify you.')
          .setRequired(true)
          .setMaxLength(1500),
      ),
    )
}
async function post(ctx, kind) {
  const { db, g, m, st, args: a } = ctx
  const opt = await options(db, g.id, kind)
  const channel = opt.channel || (kind === 'suggest' ? st.s.suggestions : null)
  const dest = destination(g, channel)
  check(
    opt.enabled !== false && dest && dest.permissionsFor(m)?.has(P.ViewChannel),
    'No accessible ' + kind + ' channel. Ask staff to configure one.',
  )
  check(
    a.text?.trim() && a.text.length <= 1500,
    'Enter up to 1,500 characters.',
  )
  if (kind === 'suggest')
    check(
      dest.permissionsFor(m)?.has(P.SendMessages),
      'You need permission to post there.',
    )
  const anonymous = kind === 'confessions'
  const body = clean(a.text.trim())
  const msg = await transaction(db, async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      g.id + ':' + kind + ':' + m.id,
    ])
    if (anonymous)
      check(
        !(
          await c.query(
            'SELECT 1 FROM community_blocks WHERE guild=$1 AND uid=$2',
            [g.id, m.id],
          )
        ).rowCount,
        'You cannot post confessions here.',
      )
    check(
      !(
        await c.query(
          "SELECT 1 FROM community_posts WHERE guild=$1 AND kind=$2 AND uid=$3 AND created>now()-interval '1 minute'",
          [g.id, kind, m.id],
        )
      ).rowCount,
      'Wait a minute before posting again.',
    )
    const record = (
      await c.query(
        'INSERT INTO community_posts(guild,kind,message,channel,uid,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING number',
        [
          g.id,
          kind,
          'pending:' + m.id + ':' + kind,
          channel,
          m.id,
          anonymous ? '' : a.text.trim(),
        ],
      )
    ).rows[0]
    const title = anonymous
      ? 'Confession #' + record.number
      : 'Suggestion • Open'
    const sent = await dest.send({
      embeds: [
        card(
          st.s,
          title,
          body + (anonymous ? '' : '\n\nSubmitted by <@' + m.id + '>'),
        ),
      ],
      allowedMentions: safe,
    })
    try {
      await c.query(
        'UPDATE community_posts SET message=$3 WHERE guild=$1 AND number=$2',
        [g.id, record.number, sent.id],
      )
    } catch (e) {
      await sent.delete().catch(() => {})
      throw e
    }
    return sent
  })
  if (!anonymous) {
    await Promise.allSettled(['👍', '👎'].map((e) => msg.react(e)))
  }
  return 'Posted: ' + msg.url
}

async function confession(ctx) {
  const { db, g, m, key, args: a } = ctx
  if (key === 'confess') {
    if (!ctx.modal)
      return 'Use /confess to open a private form. Never type a confession in a public channel.'
    return post(ctx, 'confessions')
  }
  if (key === 'confessions-reset') {
    owner(ctx)
    confirm(ctx)
    await transaction(db, async (c) => {
      await c.query(
        "DELETE FROM community_options WHERE guild=$1 AND feature='confessions'",
        [g.id],
      )
      await c.query('DELETE FROM community_blocks WHERE guild=$1', [g.id])
      await audit(c, g.id, m.id, 'Reset confession settings')
    })
    return 'Confessions are disabled. The block list was cleared. Existing posts remain.'
  }
  const lookup = async (n) => {
    check(/^\d{1,20}$/.test(n), 'Use the confession number or its message ID.')
    const r = (
      await db.query(
        "SELECT * FROM community_posts WHERE guild=$1 AND kind='confessions' AND (message=$2 OR number::text=$2)",
        [g.id, n],
      )
    ).rows[0]
    check(r, 'No such confession in this server.')
    return r
  }
  if (key === 'confessions-author') {
    owner(ctx)
    const r = await lookup(a.number)
    await audit(db, g.id, m.id, 'Reviewed author for confession #' + r.number)
    return (
      'Confession #' + r.number + ' • Author: <@' + r.uid + '> (' + r.uid + ')'
    )
  }
  if (key === 'confessions-delete') {
    const r = await lookup(a.number)
    const c = text(ctx, r.channel, [P.ManageMessages, P.ReadMessageHistory])
    const message = await c.messages.fetch(r.message)
    check(message.author.id === g.client.user.id, 'Not a Vamp post.')
    await message.delete()
    await db.query(
      'DELETE FROM community_posts WHERE guild=$1 AND message=$2',
      [g.id, r.message],
    )
    await audit(db, g.id, m.id, 'Deleted confession #' + r.number)
    return 'Confession removed.'
  }
  const ref = a.target_id.replace(/^<@!?(\d+)>$/, '$1')
  const uid = id.safeParse(ref).success ? ref : (await lookup(ref)).uid
  check(
    uid !== g.ownerId && uid !== g.client.user.id,
    'That account is protected.',
  )
  const block = key === 'confessions-block'
  const result = await db.query(
    block
      ? 'INSERT INTO community_blocks(guild,uid) VALUES($1,$2) ON CONFLICT DO NOTHING'
      : 'DELETE FROM community_blocks WHERE guild=$1 AND uid=$2',
    [g.id, uid],
  )
  await audit(
    db,
    g.id,
    m.id,
    block ? 'Blocked a confession author' : 'Removed a confession block',
  )
  return result.rowCount
    ? block
      ? 'Posting blocked.'
      : 'Posting restored.'
    : 'No change needed.'
}

async function suggestion(ctx) {
  const { db, g, m, key, args: a, st } = ctx
  if (key === 'suggest') return post(ctx, 'suggest')
  check(id.safeParse(a.message).success, 'Use the suggestion message ID.')
  const action = key.slice(8)
  await transaction(db, async (c) => {
    const r = (
      await c.query(
        "SELECT * FROM community_posts WHERE guild=$1 AND message=$2 AND kind='suggest' FOR UPDATE",
        [g.id, a.message],
      )
    ).rows[0]
    check(r, 'No suggestion with that ID in this server.')
    const dest = text(ctx, r.channel, [P.ViewChannel, P.ReadMessageHistory])
    const msg = await dest.messages.fetch(r.message)
    check(msg.author.id === g.client.user.id, 'Not a Vamp post.')
    if (action === 'reply') {
      const payload = {
        embeds: [card(st.s, 'Staff reply', clean(a.text))],
        allowedMentions: safe,
      }
      await msg.reply(payload)
    } else {
      const status = {
        consider: 'Under consideration',
        progress: 'In progress',
        approve: 'Approved',
        deny: 'Denied',
        reset: 'Open',
      }[action]
      check(status, 'Unknown status.')
      const body =
        clean(r.body) +
        '\n\nSubmitted by <@' +
        r.uid +
        '>' +
        (a.text ? '\nStaff note: ' + clean(a.text) : '')
      await msg.edit({
        embeds: [card(st.s, 'Suggestion • ' + status, body)],
        allowedMentions: safe,
      })
      await c.query(
        'UPDATE community_posts SET status=$3 WHERE guild=$1 AND message=$2',
        [g.id, r.message, status],
      )
    }
    await audit(c, g.id, m.id, 'Suggestion ' + a.message + ' • ' + action)
  })
  return 'Suggestion updated.'
}

async function tag(ctx) {
  const { db, g, m, key, args: a } = ctx
  const name = a.name?.toLowerCase()
  if (name)
    check(
      response.shape.name.safeParse(name).success,
      'Use 1–32 letters, numbers, hyphens or underscores, beginning with a letter.',
    )
  if (key === 'tags-add' || key === 'tags-remove') {
    const add = key === 'tags-add'
    const r = await db.query(
      add
        ? 'INSERT INTO community_tags(guild,name,body) VALUES($1,$2,$3) ON CONFLICT DO NOTHING'
        : 'DELETE FROM community_tags WHERE guild=$1 AND name=$2',
      add ? [g.id, name, a.text.trim()] : [g.id, name],
    )
    check(
      r.rowCount,
      add ? 'Tag exists. Remove it before replacing.' : 'Tag not found.',
    )
    await audit(db, g.id, m.id, (add ? 'Added' : 'Removed') + ' tag ' + name)
    return (add ? 'Saved' : 'Removed') + ' tag: ' + name
  }
  if (key === 'tags-use' || key === 'tags-random') {
    const r = (
      await db.query(
        key === 'tags-use'
          ? 'SELECT name,body FROM community_tags WHERE guild=$1 AND name=$2'
          : 'SELECT name,body FROM community_tags WHERE guild=$1 ORDER BY random() LIMIT 1',
        name ? [g.id, name] : [g.id],
      )
    ).rows[0]
    check(r, 'No matching tag in this server.')
    return { embeds: [card(ctx.st.s, r.name, r.body)] }
  }
  const rows = (
    await db.query(
      'SELECT name FROM community_tags WHERE guild=$1 AND strpos(name,$2)>0 ORDER BY name LIMIT 35 OFFSET $3',
      [g.id, a.query?.toLowerCase() || '', ((a.page || 1) - 1) * 35],
    )
  ).rows
  return lines(
    rows.map((r) => '• ' + r.name),
    'No matching tags.',
  )
}
export function birthDate(value) {
  const match = /^(\d{1,2})[-/](\d{1,2})$/.exec(value)
  check(match, 'Use MM-DD, for example 04-21, or remove.')
  const input = match[1].padStart(2, '0') + '-' + match[2].padStart(2, '0')
  const date = new Date('2000-' + input + 'T00:00:00Z')
  check(
    !isNaN(date) && date.toISOString().slice(5, 10) === input,
    'Invalid month or day.',
  )
  return input
}
async function birthday({ db, g, m, key, args: a }) {
  if (key === 'birthday-set') {
    if (a.date.toLowerCase() === 'remove') {
      await db.query(
        'DELETE FROM community_birthdays WHERE guild=$1 AND uid=$2',
        [g.id, m.id],
      )
      return 'Your birthday was removed from this server.'
    }
    const day = birthDate(a.date)
    await db.query(
      'INSERT INTO community_birthdays(guild,uid,birthday) VALUES($1,$2,$3) ON CONFLICT(guild,uid) DO UPDATE SET birthday=excluded.birthday',
      [g.id, m.id, day],
    )
    return (
      'Saved ' +
      day +
      ' for this server. Members can see it. Use /birthday set date:remove to opt out.'
    )
  }
  if (key === 'birthday-view') {
    const u = a.user ? await live(g, a.user) : m
    check(u, 'Member not found.')
    const r = (
      await db.query(
        'SELECT birthday FROM community_birthdays WHERE guild=$1 AND uid=$2',
        [g.id, u.id],
      )
    ).rows[0]
    return r ? '<@' + u.id + '> • ' + r.birthday : 'No birthday saved here.'
  }
  const rows = (
    await db.query(
      'SELECT uid,birthday FROM community_birthdays WHERE guild=$1 ORDER BY (birthday<$2),birthday,uid LIMIT 25 OFFSET $3',
      [g.id, new Date().toISOString().slice(5, 10), ((a.page || 1) - 1) * 25],
    )
  ).rows
  return lines(
    rows.map((r) => r.birthday + ' • <@' + r.uid + '>'),
    'No birthdays on this page.',
  )
}
export async function community(ctx) {
  const key = ctx.key
  if (key.startsWith('levels-')) return levels(ctx)
  if (key.endsWith('-config')) return config(ctx, key.split('-')[0])
  if (key.startsWith('confess')) return confession(ctx)
  if (key.startsWith('suggest')) return suggestion(ctx)
  if (key.startsWith('tags-')) return tag(ctx)
  if (key.startsWith('birthday-')) return birthday(ctx)
  check(false, 'Unknown community command.')
}
