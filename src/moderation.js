import { PermissionFlagsBits as P } from 'discord.js'
import { check } from './config.js'
import { live } from './permissions.js'
import { state } from './db.js'
import { commands, resolve } from './commands.js'
import { auditAction, removeEffect, requireBoth } from './mod-utils.js'
import { punish, move, nickname, misc } from './mod-members.js'
import { restriction, setup, restoreExpired } from './mod-restrictions.js'
import { roles, restrictions } from './mod-roles.js'
import { cases, invokes, reminders, deliverReminders } from './mod-cases.js'
import {
  purge,
  channelMessages,
  snipe,
  modSettings,
  endPoll,
} from './mod-messages.js'
import { channelAction } from './mod-channels.js'
import { nuke, scheduled } from './mod-replace.js'
export async function moderate(ctx) {
  const { key, g } = ctx
  const command = commands.get(key)
  check(command?.category === 'Moderation', 'Unknown moderation command.')
  if (command.perm) requireBoth(ctx, P[command.perm], ctx.ch)
  const restricted = await restrictions(ctx, resolve, commands)
  if (restricted) return restricted
  if (
    key.startsWith('case-') ||
    [
      'warnings',
      'history',
      'notes-clear',
      'moderationhistory',
      'modstats',
    ].includes(key)
  )
    return cases(ctx)
  if (key.startsWith('invoke-')) return invokes(ctx)
  if (key.startsWith('remind')) return reminders(ctx)
  if (key.startsWith('snipe-')) return snipe(ctx)
  if (key.startsWith('modsettings')) return modSettings(ctx)
  if (key.startsWith('purge')) return purge(ctx)
  if (key === 'archive' || key.startsWith('channel-nuke-')) return nuke(ctx)
  if (
    [
      'channel-pin',
      'channel-unpin',
      'channel-poll',
      'channel-quickpoll',
      'channel-firstmessage',
    ].includes(key)
  )
    return channelMessages(ctx)
  if (key === 'drag' || key === 'channel-moveall') return move(ctx)
  if (
    key.startsWith('channel-') ||
    key.startsWith('revokefiles-') ||
    ['lockdown', 'unlock', 'slowmode', 'slowmode-off'].includes(key) ||
    key.startsWith('lockdown-')
  )
    return channelAction(ctx)
  if (key === 'rename' || key.startsWith('forcenickname-')) return nickname(ctx)
  if (key === 'setup' || key === 'mute-setup') return setup(ctx)
  if (key.startsWith('jail-') || key.startsWith('mute-'))
    return restriction(ctx)
  if (
    key.startsWith('role') ||
    key.startsWith('temprole') ||
    key.startsWith('stickyrole') ||
    ['staffrole', 'stripstaff'].includes(key)
  )
    return roles(ctx)
  if (
    [
      'permissions',
      'newmembers',
      'dump',
      'clearinvites',
      'raid',
      'recentban',
    ].includes(key)
  )
    return misc(ctx)
  if (key === 'security')
    return ['spam', 'links', 'raid']
      .map((k) => k + ': ' + (ctx.st.s[k] ? 'on' : 'off'))
      .join('\n')
  check(g.available !== false, 'Server unavailable.')
  return punish(ctx)
}
export async function moderationTick(client, db) {
  await deliverReminders(client, db)
  const { rows } = await db.query(
    'SELECT * FROM mod_effects WHERE expires<=now() ORDER BY expires LIMIT 30',
  )
  for (const row of rows) {
    const g = client.guilds.cache.get(row.guild)
    if (!g?.available) continue
    const ctx = { g, db, m: { id: row.actor }, st: await state(db, g.id) }
    try {
      if (row.kind === 'poll') await endPoll(g, row)
      else if (row.kind === 'nsfw') {
        const ch = g.channels.cache.get(row.uid)
        if (ch?.nsfw) await ch.setNSFW(false, 'Vamp’s 30 second timer ended')
      } else if (row.kind === 'tempban') {
        const ban = await g.bans
          .fetch({ user: row.uid, force: true })
          .catch((e) => {
            if (e.code === 10026) return null
            throw e
          })
        if (ban?.reason === row.value)
          await g.bans.remove(row.uid, 'Vamp temporary ban expired')
      } else if (row.kind !== 'timeout') await restoreExpired(ctx, row)
      await removeEffect(ctx, row.kind, row.uid)
      if (row.kind !== 'timeout')
        await auditAction(ctx, 'Expired ' + row.kind + ' for ' + row.uid)
    } catch {
      await db.query(
        "UPDATE mod_effects SET expires=now()+interval '5 minutes' WHERE guild=$1 AND kind=$2 AND uid=$3",
        [g.id, row.kind, row.uid],
      )
      await auditAction(
        ctx,
        'Could not expire ' +
          row.kind +
          ' for ' +
          row.uid +
          '. Check permissions. Retrying in 5 minutes.',
      )
    }
  }
  await scheduled(client, db)
}
export async function banRemoved(db, ban) {
  const { rows } = await db.query(
    "SELECT * FROM mod_effects WHERE guild=$1 AND uid=$2 AND kind='hardban'",
    [ban.guild.id, ban.user.id],
  )
  if (!rows.length) return
  const actor = await live(ban.guild, rows[0].actor)
  check(
    actor.id === ban.guild.ownerId && actor.permissions.has(P.BanMembers),
    'Hardban authorization expired.',
  )
  await ban.guild.bans.create(ban.user.id, { reason: rows[0].value })
}
