import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  escapeMarkdown,
} from 'discord.js'
import { safe } from './config.js'
import { audit } from './db.js'
export function card(s, title, body) {
  return new EmbedBuilder()
    .setColor(s.color)
    .setTitle(title.slice(0, 220))
    .setDescription(body.slice(0, 3800))
    .setFooter({ text: s.footer })
}
export const clean = (v) => escapeMarkdown(String(v)).replace(/@/g, '@\u200b')
export function render(text, g, m, args = '') {
  return text
    .replace(/\{(user|server|args)\}/g, (_, k) =>
      clean({ user: m.displayName, server: g.name, args }[k]),
    )
    .slice(0, 1850)
}
export const button = (id, label, style = ButtonStyle.Secondary) =>
  new ButtonBuilder()
    .setCustomId('v:' + id)
    .setLabel(label)
    .setStyle(style)
export const row = (...buttons) =>
  new ActionRowBuilder().addComponents(...buttons)
export async function log(db, g, s, uid, action) {
  await audit(db, g.id, uid, action)
  const c = g.channels.cache.get(s.log)
  if (
    c?.isTextBased() &&
    !c.permissionsFor(g.roles.everyone)?.has('ViewChannel')
  )
    await c
      .send({
        embeds: [card(s, 'Server activity', clean(action) + '\nActor: ' + uid)],
        allowedMentions: safe,
      })
      .catch(() => {})
}
