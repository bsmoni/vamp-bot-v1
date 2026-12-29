import { PermissionFlagsBits as P } from 'discord.js'
import { safe } from './config.js'
import { state } from './db.js'
import { card, clean } from './common.js'
import { options, destination, publicChannel } from './community-config.js'

export async function boardReaction(db, reaction, user) {
  if (user.bot) return
  const message = reaction.message
  const g = message.guild
  if (!g || !publicChannel(g, message.channel)) return
  const rows = (
    await db.query(
      "SELECT feature,data FROM community_options WHERE guild=$1 AND feature IN ('starboard','clownboard') AND data->>'enabled'='true'",
      [g.id],
    )
  ).rows
  if (!rows.length) return
  if (reaction.partial) await reaction.fetch()
  if (message.partial) await message.fetch()
  if (
    !message.author ||
    message.author.bot ||
    message.webhookId ||
    user.id === message.author.id ||
    reaction.emoji.id
  )
    return
  for (const { feature, data } of rows) {
    const emoji = data.emoji || (feature === 'starboard' ? '⭐' : '🤡')
    if (reaction.emoji.name !== emoji || reaction.count < (data.threshold || 3))
      continue
    const dest = destination(g, data.channel)
    if (
      !dest ||
      dest.id === message.channelId ||
      !message.channel
        .permissionsFor(g.members.me)
        ?.has([P.ViewChannel, P.ReadMessageHistory])
    )
      continue
    const users = await reaction.users.fetch({ limit: 100 })
    const votes = users.filter((u) => !u.bot && u.id !== message.author.id).size
    if (votes < (data.threshold || 3)) continue
    const fields = [g.id, feature, message.id]
    const reserved = await db.query(
      'INSERT INTO community_board_posts(guild,kind,source,destination) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [...fields, dest.id],
    )
    if (!reserved.rowCount) continue
    let sent
    try {
      const { s } = await state(db, g.id)
      if (!publicChannel(g, message.channel))
        throw Error('Source is no longer public.')
      const body =
        clean(
          message.content || 'Open the original message to see the attachment.',
        ).slice(0, 1450) +
        '\n\n' +
        emoji +
        ' ' +
        votes +
        ' • <@' +
        message.author.id +
        '> • [Original message](' +
        message.url +
        ')'
      sent = await dest.send({
        embeds: [
          card(s, feature === 'starboard' ? 'Starboard' : 'Clownboard', body),
        ],
        allowedMentions: safe,
      })
      await db.query(
        'UPDATE community_board_posts SET message=$4 WHERE guild=$1 AND kind=$2 AND source=$3',
        [...fields, sent.id],
      )
    } catch (e) {
      if (!sent)
        await db.query(
          'DELETE FROM community_board_posts WHERE guild=$1 AND kind=$2 AND source=$3',
          fields,
        )
      throw e
    }
  }
}

const disboard = '302050872383242240'
export async function bump(db, msg) {
  const g = msg.guild
  if (!g || msg.author.id !== disboard || msg.webhookId) return
  if (!msg.embeds.some((e) => /\bbump done\b/i.test(e.description || '')))
    return
  const cfg = await options(db, g.id, 'bumpreminder')
  if (!cfg.enabled || cfg.channel !== msg.channelId) return
  await db.query(
    "INSERT INTO community_bumps(guild,message,due) VALUES($1,$2,now()+interval '2 hours') ON CONFLICT(guild) DO UPDATE SET due=excluded.due,message=excluded.message,sent=false WHERE community_bumps.message<>excluded.message",
    [g.id, msg.id],
  )
}
export async function reminders(db, g, now = new Date()) {
  const list = (
    await db.query(
      "SELECT feature,data FROM community_options WHERE guild=$1 AND feature IN ('birthday','bumpreminder') AND data->>'enabled'='true'",
      [g.id],
    )
  ).rows
  for (const { feature, data } of list) {
    const dest = destination(g, data.channel)
    if (!dest) continue
    if (feature === 'birthday') {
      const today = now.toISOString().slice(0, 10)
      if (data.announced >= today) continue
      const match = await db.query(
        'SELECT uid FROM community_birthdays WHERE guild=$1 AND birthday=$2 ORDER BY uid',
        [g.id, today.slice(5)],
      )
      const claim = await db.query(
        "UPDATE community_options SET data=data || jsonb_build_object('announced',$2::text) WHERE guild=$1 AND feature='birthday' AND coalesce(data->>'announced','') < $2",
        [g.id, today],
      )
      if (!claim.rowCount || !match.rowCount) continue
      const { s } = await state(db, g.id)
      for (let i = 0; i < match.rows.length; i += 50) {
        const names = match.rows
          .slice(i, i + 50)
          .map((r) => '<@' + r.uid + '>')
          .join(' • ')
        await dest.send({
          embeds: [card(s, 'Happy birthday!', names)],
          allowedMentions: safe,
        })
      }
      continue
    }
    if (feature === 'bumpreminder') {
      const due = await db.query(
        'UPDATE community_bumps SET sent=true WHERE guild=$1 AND NOT sent AND due<=$2 RETURNING message',
        [g.id, now],
      )
      if (!due.rowCount) continue
      const role = g.roles.cache.get(data.role)
      const ping =
        role?.mentionable && !role.managed && role.id !== g.id ? role.id : null
      const payload = {
        content:
          (ping ? '<@&' + ping + '> ' : '') +
          clean(data.text || 'Time to run /bump for DISBOARD.'),
        allowedMentions: { ...safe, roles: ping ? [ping] : [] },
      }
      try {
        await dest.send(payload)
      } catch (e) {
        await db.query(
          'UPDATE community_bumps SET sent=false WHERE guild=$1 AND message=$2',
          [g.id, due.rows[0].message],
        )
        throw e
      }
    }
  }
}
