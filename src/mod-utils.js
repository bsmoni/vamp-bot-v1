import { PermissionFlagsBits as P, ChannelType as T } from 'discord.js'
import { check, id } from './config.js'
import { live, target, above, textChannel } from './permissions.js'
import { clean, log } from './common.js'

export const lines = (rows, empty = 'No matching records.') =>
  rows.join('\n').slice(0, 1850) || empty
export function number(x) {
  check(/^[1-9]\d{0,17}$/.test(x), 'Enter a valid record number.')
  return x
}
export function millis(value, limit = 365 * 24 * 60) {
  const match = /^(\d{1,7})([mhdw]?)$/i.exec(value || '')
  const minutes =
    match &&
    +match[1] *
      ({ m: 1, h: 60, d: 1440, w: 10080 }[match[2].toLowerCase()] || 1)
  check(
    minutes > 0 && minutes <= limit,
    'Enter a valid duration, e.g. 30m, 2h or 1d (up to ' + limit + ' minutes).',
  )
  return minutes * 60000
}
export const owner = ({ g, m }) =>
  check(g.ownerId === m.id, 'Only the server owner can do that.')
export const confirm = ({ args }) =>
  check(args.confirm === 'CONFIRM', 'Type CONFIRM to authorize this action.')
export function requireBoth({ g, m }, perm, channel) {
  for (const actor of [m, g.members.me]) {
    check(
      actor?.permissions.has(perm) &&
        (!channel ||
          channel
            .permissionsFor(actor)
            ?.has([P.ViewChannel, ...[perm].flat()])),
      'Both you and Vamp need the required permissions here.',
    )
  }
}
export function text(ctx, chan = ctx.args.channel, perm) {
  const c = chan ? ctx.g.channels.cache.get(chan) : ctx.ch
  check(textChannel(c), 'Choose a server text channel.')
  requireBoth(ctx, perm || P.ViewChannel, c)
  return c
}
export async function member(ctx, uid = ctx.args.user) {
  const other = await live(ctx.g, uid)
  target(ctx.m, other)
  check(
    above(ctx.g.members.me, other.roles.highest) &&
      !other.permissions.has(P.Administrator),
    'That member is protected by Discord or Vamp’s role order.',
  )
  return other
}
export async function subject(ctx, uid) {
  check(id.safeParse(uid).success, 'Use a valid account ID.')
  check(
    ![ctx.g.ownerId, ctx.g.client.user.id, ctx.m.id].includes(uid),
    'That account is protected.',
  )
  return member(ctx, uid).catch((e) => {
    if (e.code !== 10007) throw e
    return null
  })
}
export async function configValue({ db, g }, name) {
  return (
    await db.query('SELECT value FROM mod_config WHERE guild=$1 AND name=$2', [
      g.id,
      name,
    ])
  ).rows[0]?.value
}
export function saveValue({ db, g }, name, value) {
  return value == null
    ? db.query('DELETE FROM mod_config WHERE guild=$1 AND name=$2', [
        g.id,
        name,
      ])
    : db.query(
        'INSERT INTO mod_config(guild,name,value) VALUES($1,$2,$3) ON CONFLICT(guild,name) DO UPDATE SET value=excluded.value',
        [g.id, name, value],
      )
}
export async function effect({ db, g }, kind, uid) {
  return (
    await db.query(
      'SELECT * FROM mod_effects WHERE guild=$1 AND kind=$2 AND uid=$3',
      [g.id, kind, uid],
    )
  ).rows[0]
}
export function addEffect({ db, g, m }, kind, uid, value = '', expires = null) {
  return db.query(
    'INSERT INTO mod_effects(guild,kind,uid,actor,value,expires) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
    [g.id, kind, uid, m.id, value, expires],
  )
}
export function removeEffect({ db, g }, kind, uid) {
  return db.query(
    'DELETE FROM mod_effects WHERE guild=$1 AND kind=$2 AND uid=$3',
    [g.id, kind, uid],
  )
}
export const expiry = (v) => (v ? new Date(Date.now() + millis(v)) : null)
export const note = ({ m, args }) =>
  'Vamp: ' + m.id + ' • ' + (args.reason || 'No reason supplied').slice(0, 300)
export async function auditAction({ g, db, m, st }, action) {
  return log(db, g, st.s, m.id, action)
}
export function link(g, channel, message) {
  return 'https://discord.com/channels/' + g.id + '/' + channel + '/' + message
}
export function messageRef(g, raw, channel) {
  const parts =
    /^https:\/\/(?:www\.|canary\.|ptb\.)?discord\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})\/?$/.exec(
      raw,
    )
  if (parts) {
    check(
      parts[1] === g.id && (!channel || parts[2] === channel),
      'Use a message from this server and channel.',
    )
    return { channel: parts[2], id: parts[3] }
  }
  check(
    channel && id.safeParse(raw).success,
    'Use a valid message ID or Discord message link.',
  )
  return { channel, id: raw }
}
export function voiceChannel(ctx, id = ctx.args.voice) {
  const c = id ? ctx.g.channels.cache.get(id) : ctx.m.voice?.channel
  check(c?.type === T.GuildVoice, 'Choose a voice channel.')
  requireBoth(ctx, P.MoveMembers, c)
  check(
    c.permissionsFor(ctx.m)?.has(P.Connect),
    'You cannot enter that voice channel.',
  )
  return c
}
export function validRole({ g, m }, role, allowEveryone = false) {
  check(
    role &&
      ((role.id === g.id && allowEveryone) ||
        (role.id !== g.id &&
          role.editable &&
          !role.managed &&
          above(m, role) &&
          !role.permissions.has(P.Administrator))),
    'Choose a manageable role below both you and Vamp.',
  )
  return role
}
export function modText(value) {
  return clean(value).slice(0, 400)
}
