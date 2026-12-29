import { PermissionFlagsBits as P } from 'discord.js'
import { check, safe } from './config.js'
import { transaction, state } from './db.js'
import { live, textChannel } from './permissions.js'
import {
  lines,
  owner,
  confirm,
  text,
  requireBoth,
  note,
  modText,
  auditAction,
} from './mod-utils.js'
const running = new Set()
async function checkChannel(ctx, c) {
  const { g, db, st } = ctx
  owner(ctx)
  requireBoth(
    ctx,
    [P.ManageChannels, P.ManageRoles, P.ReadMessageHistory, P.SendMessages],
    c,
  )
  check(
    ![
      g.rulesChannelId,
      g.publicUpdatesChannelId,
      g.systemChannelId,
      g.safetyAlertsChannelId,
      st.s.log,
      st.s.welcome,
      st.s.goodbye,
      st.s.suggestions,
      ctx.ch.id,
    ].includes(c.id),
    'Choose a different channel, not this one or a configured server channel.',
  )
  check(
    textChannel(c) &&
      !c.nsfw &&
      !c.isThread() &&
      !c.threads.cache.size &&
      !c.permissionOverwrites.cache.some((o) => o.type === 1),
    'Select an ordinary text channel without threads or member overrides.',
  )
  const { rowCount } = await db.query(
    `SELECT 1 FROM tickets WHERE guild=$1 AND channel=$2
    UNION SELECT 1 FROM panels WHERE guild=$1 AND channel=$2
    UNION SELECT 1 FROM draws WHERE guild=$1 AND channel=$2 AND NOT published
    UNION SELECT 1 FROM voice_setup WHERE guild=$1 AND interface=$2
    UNION SELECT 1 FROM mod_overwrites WHERE guild=$1 AND channel=$2
    UNION SELECT 1 FROM locks WHERE guild=$1 AND channel=$2
    UNION SELECT 1 FROM mod_config WHERE guild=$1 AND value=$2
    UNION SELECT 1 FROM mod_effects WHERE guild=$1 AND (value=$2 OR uid=$2)`,
    [g.id, c.id],
  )
  check(!rowCount, 'This channel is in use by another feature.')
  const threads = await c.threads.fetchActive()
  check(
    !threads.threads.some((t) => t.parentId === c.id),
    'This channel has active threads.',
  )
  check(
    !(await c.threads.fetchArchived({ limit: 1 })).threads.size,
    'This channel has archived threads.',
  )
  requireBoth(ctx, P.ManageWebhooks, c)
  check(
    !(await c.threads.fetchArchived({ type: 'private', limit: 1 })).threads
      .size,
    'This channel has private threads.',
  )
  check(
    !(await c.fetchWebhooks()).size,
    'Remove webhooks before replacing this channel.',
  )
}
async function replace(ctx, c, schedule) {
  const { g, db } = ctx
  check(!running.has(c.id), 'A replacement is already running.')
  running.add(c.id)
  try {
    await checkChannel(ctx, c)
    const pins = await c.messages.fetchPins()
    check(
      !pins.hasMore && (!pins.items.length || schedule?.archive),
      'This channel has pins. Enable archive for scheduled resets, or unpin first.',
    )
    const copy = await c.clone({ reason: note(ctx) })
    check(
      copy.id !== c.id &&
        copy.guildId === g.id &&
        copy.permissionOverwrites.cache.size ===
          c.permissionOverwrites.cache.size &&
        c.permissionOverwrites.cache.every((o) => {
          const next = copy.permissionOverwrites.cache.get(o.id)
          return (
            next &&
            next.allow.bitfield === o.allow.bitfield &&
            next.deny.bitfield === o.deny.bitfield
          )
        }),
      'Could not verify the replacement’s permissions. The original was not deleted.',
    )
    await copy.setPosition(c.rawPosition)
    if (schedule?.body)
      await copy.send({ content: schedule.body, allowedMentions: safe })
    await transaction(db, async (conn) => {
      for (const { message } of pins.items)
        await conn.query(
          'INSERT INTO mod_pins(guild,channel,message,author,body) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
          [
            g.id,
            c.id,
            message.id,
            message.author.id,
            message.content.slice(0, 2000),
          ],
        )
      if (schedule)
        await conn.query(
          "UPDATE mod_schedules SET channel=$3,due=now()+interval_hours*interval '1 hour' WHERE guild=$1 AND channel=$2",
          [g.id, c.id, copy.id],
        )
    })
    try {
      await c.delete(note(ctx))
    } catch (e) {
      if (schedule)
        await db.query(
          'DELETE FROM mod_schedules WHERE guild=$1 AND channel=$2',
          [g.id, copy.id],
        )
      throw e
    }
    await auditAction(ctx, 'Replaced channel ' + c.id + ' with ' + copy.id)
    return 'Replaced ' + c.id + ' with <#' + copy.id + '>.'
  } finally {
    running.delete(c.id)
  }
}
export async function nuke(ctx) {
  const { g, db, key, args: a, m } = ctx
  owner(ctx)
  if (key === 'archive') {
    const { rows } = await db.query(
      'SELECT message,author,body FROM mod_pins WHERE guild=$1 AND channel=$2 ORDER BY created DESC LIMIT 10',
      [g.id, a.id],
    )
    return lines(rows.map((r) => r.author + ' • ' + modText(r.body)))
  }
  if (key === 'channel-nuke-list') {
    const { rows } = await db.query(
      'SELECT * FROM mod_schedules WHERE guild=$1 ORDER BY due LIMIT 20',
      [g.id],
    )
    return lines(
      rows.map(
        (r) =>
          r.channel +
          ' • ' +
          r.interval_hours +
          'h • <t:' +
          Math.floor(r.due / 1000) +
          ':R>',
      ),
    )
  }
  const c = text(ctx, a.channel, P.ManageChannels)
  const params = [g.id, c.id]
  const row = (
    await db.query(
      'SELECT * FROM mod_schedules WHERE guild=$1 AND channel=$2',
      params,
    )
  ).rows[0]
  if (key === 'channel-nuke-view') {
    check(row, 'No schedule for that channel.')
    return (
      'Every ' +
      row.interval_hours +
      'h • archive pinned text: ' +
      row.archive +
      '\n' +
      modText(row.body || 'No replacement message.')
    )
  }
  if (key === 'channel-nuke-add') {
    confirm(ctx)
    check(!row, 'Already scheduled.')
    await checkChannel(ctx, c)
    await db.query(
      "INSERT INTO mod_schedules(guild,channel,actor,interval_hours,due,body) VALUES($1,$2,$3,$4,now()+$4::integer*interval '1 hour',$5)",
      [...params, m.id, a.hours, a.text || ''],
    )
  } else if (key === 'channel-nuke-now') {
    confirm(ctx)
    return replace(ctx, c, row)
  } else {
    check(row, 'No schedule for that channel.')
    if (key === 'channel-nuke-remove')
      await db.query(
        'DELETE FROM mod_schedules WHERE guild=$1 AND channel=$2',
        params,
      )
    else if (key === 'channel-nuke-archive')
      await db.query(
        'UPDATE mod_schedules SET archive=NOT archive WHERE guild=$1 AND channel=$2',
        params,
      )
    else check(false, 'Unknown schedule action.')
  }
  await auditAction(ctx, key + ' • ' + c.id)
  return 'Updated channel replacement schedule.'
}
export async function scheduled(client, db) {
  const { rows } = await db.query(
    'SELECT * FROM mod_schedules WHERE due<=now() ORDER BY due LIMIT 3',
  )
  for (const row of rows) {
    const g = client.guilds.cache.get(row.guild)
    if (!g?.available) continue
    const c = g.channels.cache.get(row.channel)
    try {
      const m = await live(g, row.actor)
      const st = await state(db, g.id)
      const ctx = { g, db, m, st, args: {}, key: 'channel-nuke-now' }
      await replace(ctx, c, row)
    } catch {
      await db.query(
        'DELETE FROM mod_schedules WHERE guild=$1 AND channel=$2',
        [g.id, row.channel],
      )
      await db.query('INSERT INTO audit(guild,actor,action) VALUES($1,$2,$3)', [
        g.id,
        row.actor,
        'Stopped channel schedule; check permissions and pins for ' +
          row.channel,
      ])
    }
  }
}
