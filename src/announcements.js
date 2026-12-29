import {
  ChannelType as T,
  MessageType,
  PermissionFlagsBits as P,
} from 'discord.js'
import { check, safe } from './config.js'
import { card, clean } from './common.js'
import { audit, transaction } from './db.js'
import { lines, requireBoth } from './mod-utils.js'
import { live, textChannel } from './permissions.js'

function destination(ctx, mode) {
  const c = ctx.g.channels.cache.get(ctx.args.channel)
  check(
    c && (c.type === T.GuildAnnouncement || (!mode && textChannel(c))),
    'Choose a ' +
      (mode ? 'Discord announcement' : 'text or announcement') +
      ' channel in this server.',
  )
  requireBoth(ctx, P.ViewChannel, c)
  if (mode !== 'remove') requireBoth(ctx, [P.SendMessages, P.EmbedLinks], c)
  if (mode) requireBoth(ctx, P.ManageMessages, c)
  return c
}
export async function announcements(ctx) {
  const { db, g, m, args: a, key, st } = ctx
  if (key === 'announce') {
    check(!a.publish || ['on', 'off'].includes(a.publish), 'Use on or off.')
    const publish = a.publish === 'on'
    const dest = destination(ctx, publish ? 'publish' : null)
    check(
      a.text?.trim() && a.text.length <= 1500,
      'Enter up to 1,500 characters.',
    )
    const embeds = [
      card(st.s, clean(a.title?.trim() || 'Announcement'), a.text),
    ]
    if (a.preview === 'on') return { embeds }
    const msg = await dest.send({ embeds, allowedMentions: safe })
    await audit(db, g.id, m.id, 'Announcement ' + msg.id + ' in ' + dest.id)
    if (publish) {
      if (!msg.crosspostable)
        return 'Posted, but Discord cannot publish this message: ' + msg.url
      try {
        await msg.crosspost()
      } catch {
        return 'Posted, but publishing failed. Publish manually: ' + msg.url
      }
    }
    return (publish ? 'Published: ' : 'Posted: ') + msg.url
  }
  if (key === 'publisher-menu') {
    const { rows } = await db.query(
      'SELECT channel FROM announcement_publishers WHERE guild=$1',
      [g.id],
    )
    return lines(
      rows
        .filter((r) =>
          g.channels.cache
            .get(r.channel)
            ?.permissionsFor(m)
            ?.has(P.ViewChannel),
        )
        .map((r) => '<#' + r.channel + '>'),
      'No visible publisher channels.',
    )
  }
  const remove = key === 'publisher-remove'
  const c = destination(ctx, remove ? 'remove' : 'add')
  await transaction(db, async (conn) => {
    await conn.query('SELECT id FROM guilds WHERE id=$1 FOR UPDATE', [g.id])
    if (remove) {
      const result = await conn.query(
        'DELETE FROM announcement_publishers WHERE guild=$1 AND channel=$2',
        [g.id, c.id],
      )
      check(result.rowCount, 'This channel is not configured.')
    } else {
      const result = await conn.query(
        'SELECT count(*)::int AS n FROM announcement_publishers WHERE guild=$1',
        [g.id],
      )
      check(result.rows[0].n < 5, 'Maximum of five publisher channels.')
      const insert = await conn.query(
        'INSERT INTO announcement_publishers(guild,channel,actor) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [g.id, c.id, m.id],
      )
      check(insert.rowCount, 'This channel is already configured.')
    }
    await audit(
      conn,
      g.id,
      m.id,
      (remove ? 'Disabled' : 'Enabled') + ' publishing in ' + c.id,
    )
  })
  return remove
    ? 'Automatic publishing disabled.'
    : 'Automatic publishing enabled for staff posts. Servers following <#' +
        c.id +
        '> can receive new posts.'
}
export async function autoPublish(db, msg) {
  const { guild: g, channel: c } = msg
  if (
    c?.type !== T.GuildAnnouncement ||
    !g ||
    msg.author.bot ||
    msg.webhookId ||
    msg.type !== MessageType.Default ||
    !msg.crosspostable ||
    !msg.member?.permissions.has(P.ManageMessages)
  )
    return
  const row = (
    await db.query(
      'SELECT actor FROM announcement_publishers WHERE guild=$1 AND channel=$2',
      [g.id, c.id],
    )
  ).rows[0]
  if (!row) return
  const actor = await live(g, row.actor)
  if (!actor?.permissions.has(P.ManageGuild)) return
  const required = [P.ViewChannel, P.SendMessages, P.ManageMessages]
  if (
    ![actor, msg.member, g.members.me].every((member) =>
      c.permissionsFor(member)?.has(required),
    )
  )
    return
  await msg.crosspost()
  await audit(
    db,
    g.id,
    msg.author.id,
    'Auto-published ' + msg.id + ' in ' + c.id,
  )
}
