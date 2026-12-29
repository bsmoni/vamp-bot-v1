import {
  ChannelType as T,
  PermissionFlagsBits as P,
  PermissionsBitField,
} from 'discord.js'
import { check, settings } from './config.js'
import { saveSettings } from './db.js'
export const textChannel = (c) => c?.type === T.GuildText
export const staff = (m) => m?.permissions.has(P.ManageGuild)
export const above = (m, role) =>
  m.id === m.guild.ownerId || m.roles.highest.comparePositionTo(role) > 0
export async function live(g, uid) {
  return g.members.fetch({ user: uid, force: true })
}
export function authorize(m, channel, command) {
  check(m && !m.user.bot, 'Only server members can use this command.')
  if (command.perm) {
    const bit = P[command.perm]
    check(
      m.permissions.has(bit) && channel.permissionsFor(m)?.has(bit),
      'You need ' + command.perm + ' here.',
    )
  }
}
export function target(m, other) {
  check(
    other &&
      other.id !== m.id &&
      other.id !== m.guild.ownerId &&
      other.id !== m.guild.client.user.id,
    'You cannot target that member.',
  )
  check(above(m, other.roles.highest), 'Your role must be above that member.')
  check(
    !other.permissions.has(P.Administrator) || m.id === m.guild.ownerId,
    'Only the owner can target an administrator.',
  )
}
const normal = new PermissionsBitField([
  P.ViewChannel,
  P.SendMessages,
  P.EmbedLinks,
  P.ReadMessageHistory,
  P.AttachFiles,
  P.AddReactions,
  P.UseExternalEmojis,
  P.UseExternalStickers,
  P.UseApplicationCommands,
  P.Connect,
  P.Speak,
  P.UseVAD,
  P.ChangeNickname,
  P.SendMessagesInThreads,
  P.Stream,
  P.SendPolls,
])
export function safeRole(g, role, actor) {
  check(
    role &&
      role.id !== g.id &&
      !role.managed &&
      role.editable &&
      actor.permissions.has(P.ManageRoles) &&
      above(actor, role),
    'Choose a role below both your role and Vamp’s role.',
  )
  check(
    (role.permissions.bitfield & ~normal.bitfield) === 0n,
    'That role has elevated permissions.',
  )
  check(
    !g.channels.cache.some(
      (c) => c.permissionOverwrites?.cache.get(role.id)?.allow.bitfield,
    ),
    'Roles with channel-specific grants cannot be self-assigned.',
  )
}
export async function roleActor(g, role, uid) {
  const actor = await live(g, uid)
  check(
    actor?.permissions.has(P.ManageGuild),
    'The configuring member no longer has Manage Server.',
  )
  safeRole(g, role, actor)
  return actor
}
export function verifySettings(g, m, s, old = {}) {
  check(staff(m), 'Manage Server is required.')
  const me = g.members.me
  for (const k of [
    'welcome',
    'goodbye',
    'log',
    'suggestions',
    'category',
    'lobby',
  ]) {
    if (!s[k] || (s[k] === old[k] && s[k + 'Style'] === old[k + 'Style']))
      continue
    const c = g.channels.cache.get(s[k])
    const type =
      k === 'category'
        ? T.GuildCategory
        : k === 'lobby'
          ? T.GuildVoice
          : T.GuildText
    check(
      c?.type === type && c.permissionsFor(m)?.has(P.ViewChannel),
      'Select a visible ' + k + ' channel.',
    )
    const needed = type === T.GuildText
      ? [P.ViewChannel, P.SendMessages]
      : [P.ViewChannel, P.ManageChannels]
    if (type === T.GuildText && !['text', 'card'].includes(s[k + 'Style']))
      needed.push(P.EmbedLinks)
    check(
      c.permissionsFor(me)?.has(needed),
      'Vamp needs more permissions in ' + c.name + '.',
    )
    if (k === 'log')
      check(
        !c.permissionsFor(g.roles.everyone)?.has(P.ViewChannel),
        'Make the log channel private first.',
      )
    if (k === 'category' || k === 'lobby')
      check(
        m.permissions.has(P.ManageChannels) &&
          c.permissionsFor(m)?.has(P.ManageChannels),
        'Manage Channels is required.',
      )
  }
  if (s.voiceRate > g.maximumBitrate / 1000 && s.voiceRate !== old.voiceRate)
    check(false, 'Choose a lower bitrate for this server.')
  if (s.autorole && s.autorole !== old.autorole)
    safeRole(g, g.roles.cache.get(s.autorole), m)
  if (s.support && s.support !== old.support) {
    const r = g.roles.cache.get(s.support)
    check(
      r &&
        r.id !== g.id &&
        !r.managed &&
        m.permissions.has(P.ManageRoles) &&
        above(m, r),
      'Select a staff role below yours.',
    )
  }
  check(
    !!s.category === !!s.support,
    'Choose a ticket category and a support role together.',
  )
}
export async function update(ctx, patch, after = null) {
  const { db, g, m, st } = ctx
  const s = settings.parse({ ...st.s, ...patch })
  verifySettings(g, m, s, st.s)
  if (s.autorole !== st.s.autorole) ctx.autoAuthor = s.autorole ? m.id : ''
  await saveSettings(db, g.id, m.id, s, st.revision, ctx.autoAuthor, after)
  return st.revision + 1
}
export function visibleChannels(g, m) {
  return g.channels.cache
    .filter(
      (c) =>
        [T.GuildText, T.GuildVoice, T.GuildCategory].includes(c.type) &&
        c.permissionsFor(m)?.has(P.ViewChannel),
    )
    .map((c) => ({ id: c.id, name: c.name, type: c.type }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
