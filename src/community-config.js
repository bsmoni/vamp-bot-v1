import { PermissionFlagsBits as P } from 'discord.js'
import { audit, transaction } from './db.js'
import { check } from './config.js'
import { clean } from './common.js'
import { textChannel } from './permissions.js'
import { text } from './mod-utils.js'
export async function options(db, guild, feature) {
  return (
    (
      await db.query(
        'SELECT data FROM community_options WHERE guild=$1 AND feature=$2',
        [guild, feature],
      )
    ).rows[0]?.data || {}
  )
}
export async function saveOptions({ db, g, m }, feature, patch) {
  await transaction(db, async (c) => {
    await c.query(
      'INSERT INTO community_options(guild,feature,data) VALUES($1,$2,$3) ON CONFLICT(guild,feature) DO UPDATE SET data=community_options.data || excluded.data',
      [g.id, feature, patch],
    )
    await audit(c, g.id, m.id, 'Updated ' + feature + ' settings')
  })
}
export function publicChannel(g, c) {
  return (
    textChannel(c) &&
    !c.nsfw &&
    c.permissionsFor(g.roles.everyone)?.has(P.ViewChannel)
  )
}
export function destination(g, id) {
  const c = g.channels.cache.get(id)
  return publicChannel(g, c) &&
    c
      .permissionsFor(g.members.me)
      ?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks])
    ? c
    : null
}
export function configChannel(ctx, channel) {
  const c = text(ctx, channel, P.ViewChannel)
  check(
    destination(ctx.g, c.id),
    'Use a public, non-NSFW text channel where Vamp can post embeds.',
  )
  return c
}
export async function config(ctx, feature) {
  const { db, g, st, args: a, m } = ctx
  const defaults = {
    starboard: { emoji: '⭐', threshold: 3 },
    clownboard: { emoji: '🤡', threshold: 3 },
    suggest: { channel: st.s.suggestions, enabled: !!st.s.suggestions },
  }
  const old = { ...defaults[feature], ...(await options(db, g.id, feature)) }
  const patch = {}
  if (a.channel) {
    patch.channel = configChannel(ctx, a.channel).id
    patch.enabled = true
  }
  if (a.setting) {
    check(['on', 'off'].includes(a.setting), 'Choose on or off.')
    patch.enabled = a.setting === 'on'
  }
  if (a.threshold) patch.threshold = a.threshold
  if (a.emoji) {
    check(
      /^(?:\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*$/u.test(
        a.emoji,
      ),
      'Use a single Unicode emoji.',
    )
    patch.emoji = a.emoji
  }
  if (a.role) {
    const r = g.roles.cache.get(a.role)
    check(
      r &&
        r.id !== g.id &&
        !r.managed &&
        r.mentionable &&
        m.permissions.has(P.ManageRoles),
      'Choose a mentionable role other than everyone. Manage Roles is required.',
    )
    patch.role = r.id
  }
  if (a.text) patch.text = a.text.trim()
  const next = { ...old, ...patch }
  if (Object.keys(patch).length) {
    if (next.enabled) configChannel(ctx, next.channel || 'missing')
    await saveOptions(ctx, feature, patch)
  }
  return [
    feature + ' • ' + (next.enabled ? 'On' : 'Off'),
    next.channel
      ? 'Channel: <#' + next.channel + '>'
      : 'Choose a channel to enable it.',
    next.emoji
      ? 'Reaction: ' + next.emoji + ' • ' + next.threshold + ' required'
      : '',
    next.role ? 'Role: <@&' + next.role + '>' : '',
    next.text ? clean(next.text) : '',
  ]
    .filter(Boolean)
    .join('\n')
}
