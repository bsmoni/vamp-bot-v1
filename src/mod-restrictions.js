import { PermissionFlagsBits as P, ChannelType as T } from 'discord.js'
import { check } from './config.js'
import { live, above, textChannel, safeRole, update } from './permissions.js'
import {
  lines,
  member,
  requireBoth,
  note,
  owner,
  expiry,
  configValue,
  saveValue,
  addEffect,
  effect,
  removeEffect,
  auditAction,
} from './mod-utils.js'
import { record } from './mod-cases.js'
const restrictions = {
  mute: [
    'SendMessages',
    'SendMessagesInThreads',
    'CreatePublicThreads',
    'CreatePrivateThreads',
    'Speak',
  ],
  'mute-image': ['EmbedLinks', 'AttachFiles'],
  'mute-reaction': ['AddReactions', 'UseExternalEmojis'],
  jail: ['ViewChannel', 'Connect', 'SendMessages', 'SendMessagesInThreads'],
}
const jailAccess = {
  ViewChannel: true,
  SendMessages: true,
  ReadMessageHistory: true,
}
const roleName = (k) => 'restriction:' + k
async function managed(ctx, kind) {
  const role = ctx.g.roles.cache.get(await configValue(ctx, roleName(kind)))
  check(
    role?.editable && !role.managed && role.permissions.bitfield === 0n,
    'Run setup first, or restore Vamp’s moderation role.',
  )
  return role
}
const eligible = (c) =>
  [
    T.GuildText,
    T.GuildVoice,
    T.GuildForum,
    T.GuildAnnouncement,
    T.GuildStageVoice,
    T.GuildMedia,
    T.GuildCategory,
  ].includes(c.type)
async function apply(c, role, kind, jail) {
  if (!eligible(c)) return
  const entries =
    kind === 'jail' && c.id === jail
      ? jailAccess
      : Object.fromEntries(restrictions[kind].map((k) => [k, false]))
  if (
    Object.keys(entries).every((k) =>
      entries[k]
        ? c.permissionOverwrites.cache.get(role.id)?.allow.has(P[k])
        : c.permissionOverwrites.cache.get(role.id)?.deny.has(P[k]),
    )
  )
    return
  await c.permissionOverwrites.edit(role, entries, {
    reason: 'Vamp moderation setup',
  })
}
export async function setup(ctx) {
  const { g, st, key } = ctx
  owner(ctx)
  requireBoth(ctx, [P.ManageGuild, P.ManageRoles, P.ManageChannels])
  const kinds =
    key === 'setup' ? ['jail'] : ['mute', 'mute-image', 'mute-reaction']
  let jail = await configValue(ctx, 'jail-channel')
  for (const kind of kinds) {
    let role
    if (await configValue(ctx, roleName(kind))) role = await managed(ctx, kind)
    else {
      role = await g.roles.create({
        name: 'Vamp ' + kind,
        permissions: [],
        reason: note(ctx),
      })
      await saveValue(ctx, roleName(kind), role.id)
    }
    if (kind === 'jail') {
      if (!st.s.log) {
        const log = await g.channels.create({
          name: 'jail-log',
          type: T.GuildText,
          permissionOverwrites: [
            { id: g.id, deny: [P.ViewChannel] },
            {
              id: g.members.me.id,
              allow: [
                P.ViewChannel,
                P.SendMessages,
                P.ReadMessageHistory,
                P.EmbedLinks,
              ],
            },
          ],
        })
        await update(ctx, { log: log.id })
      }
      if (!textChannel(g.channels.cache.get(jail))) {
        const c = await g.channels.create({
          name: 'jail',
          type: T.GuildText,
          permissionOverwrites: [
            { id: g.id, deny: [P.ViewChannel] },
            {
              id: g.members.me.id,
              allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory],
            },
            { id: role.id, allow: Object.keys(jailAccess).map((k) => P[k]) },
          ],
        })
        jail = c.id
        await saveValue(ctx, 'jail-channel', jail)
      }
    }
    for (const c of g.channels.cache.values()) await apply(c, role, kind, jail)
  }
  await auditAction(ctx, 'Configured ' + kinds.join(', '))
  return (
    'Configured ' +
    kinds.join(', ') +
    '. Vamp checks for conflicting role grants before applying a restriction.'
  )
}
export async function newChannel(db, c) {
  if (!eligible(c) || !c.guild?.available) return
  const ctx = { db, g: c.guild }
  const { rows } = await db.query(
    "SELECT name,value FROM mod_config WHERE guild=$1 AND name LIKE 'restriction:%'",
    [c.guildId],
  )
  for (const row of rows) {
    const role = c.guild.roles.cache.get(row.value)
    const kind = row.name.split(':')[1]
    if (role?.editable && restrictions[kind])
      await apply(c, role, kind, await configValue(ctx, 'jail-channel'))
  }
}
export async function restriction(ctx) {
  const { g, m, db, key, args: a } = ctx
  const kind = key.replace(/-(add|remove|list)$/, '')
  if (key.endsWith('-list')) {
    const { rows } = await db.query(
      'SELECT uid,expires FROM mod_effects WHERE guild=$1 AND kind=$2 ORDER BY uid LIMIT 40',
      [g.id, kind],
    )
    return lines(
      rows.map(
        (r) =>
          r.uid +
          (r.expires ? ' • <t:' + Math.floor(r.expires / 1000) + ':R>' : ''),
      ),
    )
  }
  requireBoth(ctx, [P.ManageRoles, P.ModerateMembers])
  const victim = await member(ctx)
  const role = await managed(ctx, kind)
  check(above(m, role), 'Your role must be above the moderation role.')
  const adding = key.endsWith('-add')
  const active = await effect(ctx, kind, a.user)
  if (!adding) {
    check(active && active.value === role.id, 'No matching Vamp restriction.')
    await victim.roles.remove(role, note(ctx))
    await removeEffect(ctx, kind, a.user)
  } else {
    check(!active && !victim.roles.cache.has(role.id), 'Already restricted.')
    const jail = kind === 'jail' ? await configValue(ctx, 'jail-channel') : null
    if (jail) check(textChannel(g.channels.cache.get(jail)), 'Run setup again.')
    if (kind === 'jail') check(jail, 'Run setup first.')
    // A deny on one role can be overridden by a different role or member grant.
    for (const c of g.channels.cache.values()) {
      if (!eligible(c) || c.id === jail) continue
      const deny = c.permissionOverwrites.cache.get(role.id)?.deny
      const bits = restrictions[kind].map((k) => P[k])
      check(
        deny?.has(bits) &&
          !c.permissionOverwrites.cache.some(
            (o) =>
              (o.id === victim.id ||
                (victim.roles.cache.has(o.id) && o.id !== g.id)) &&
              o.allow.any(bits),
          ),
        'Conflicting channel permissions. Review overrides or run setup again.',
      )
    }
    const saved = await addEffect(
      ctx,
      kind,
      a.user,
      role.id,
      expiry(a.duration),
    )
    check(saved.rowCount, 'Already restricted.')
    try {
      await victim.roles.add(role, note(ctx))
      if (kind === 'jail' && victim.voice.channelId)
        await victim.voice.disconnect(note(ctx))
    } catch (e) {
      await victim.roles.remove(role, note(ctx)).catch(() => {})
      await removeEffect(ctx, kind, a.user)
      throw e
    }
  }
  const action = {
    mute: 'mute',
    'mute-image': 'imute',
    'mute-reaction': 'rmute',
    jail: 'jail',
  }[kind]
  return record(
    ctx,
    adding
      ? action
      : { mute: 'unmute', imute: 'iunmute', rmute: 'runmute', jail: 'unjail' }[
          action
        ],
    a.user,
    victim,
  )
}
export async function enforceMember(db, m, joined) {
  if (m.user.bot || m.id === m.guild.ownerId) return
  const g = m.guild
  const { rows } = await db.query(
    "SELECT * FROM mod_effects WHERE guild=$1 AND uid=$2 AND (expires IS NULL OR expires>now()) AND (kind='nickname' OR kind LIKE 'sticky:%' OR kind IN ('mute','mute-image','mute-reaction','jail'))",
    [g.id, m.id],
  )
  for (const row of rows) {
    const actor = await live(g, row.actor)
    const ctx = { db, g, m: actor }
    const current = await member(ctx, m.id)
    if (row.kind === 'nickname') {
      if (
        actor.permissions.has(P.ManageNicknames) &&
        current.nickname !== row.value
      )
        await current.setNickname(row.value, 'Vamp enforced nickname')
    } else if (joined && actor.permissions.has(P.ManageRoles)) {
      const role = g.roles.cache.get(row.value)
      if (row.kind.startsWith('sticky:')) {
        safeRole(g, role, actor)
      } else
        check(
          (await managed(ctx, row.kind)).id === row.value,
          'Invalid restriction role.',
        )
      if (!current.roles.cache.has(role.id))
        await current.roles.add(role, 'Restored Vamp restriction')
    }
  }
}
export async function restoreExpired(ctx, row) {
  const { g } = ctx
  const m = await live(g, row.uid).catch((e) => {
    if (e.code === 10007) return null
    throw e
  })
  if (!m || !m.roles.cache.has(row.value)) return
  check(m.manageable, 'Cannot remove expired role.')
  const role = g.roles.cache.get(row.value)
  check(
    role?.editable && !role.permissions.has(P.Administrator),
    'Unsafe role.',
  )
  await m.roles.remove(role, 'Vamp restriction expired')
}
