import { randomBytes } from 'node:crypto'
import {
  ButtonStyle,
  ChannelType as T,
  PermissionFlagsBits as P,
  StringSelectMenuBuilder,
  ModalBuilder,
  LabelBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js'
import { z } from 'zod'
import { check, id, safe } from './config.js'
import { staff, above, textChannel } from './permissions.js'
import { button, card, row, log } from './common.js'
import { transaction } from './db.js'

const stamp = () => randomBytes(8).toString('hex')
const revision = z.string().regex(/^(legacy|[a-f0-9]{16})$/)
const roleId = id.or(z.literal(''))
const short = (max) => z.string().trim().min(1).max(max)
const question = z
  .object({
    label: short(45),
    required: z.boolean(),
    long: z.boolean(),
  })
  .strict()
const emoji = z
  .string()
  .trim()
  .max(32)
  .refine(
    (value) =>
      !value ||
      /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]\ufe0f?\u20e3)(?:[\ufe0f\p{Emoji_Modifier}]|\u200d\p{Extended_Pictographic})*$/u.test(
        value,
      ),
  )
const image = z
  .string()
  .trim()
  .max(512)
  .refine((value) => {
    if (!value) return true
    if (!/^https:\/\//i.test(value) || /[\s\\]/.test(value)) return false
    try {
      const url = new URL(value)
      return (
        !url.username &&
        !url.password &&
        !url.port &&
        url.hostname.includes('.') &&
        !/^[\d.]+$/.test(url.hostname) &&
        url.href.length <= 512
      )
    } catch {
      return false
    }
  })
const route = z
  .object({
    key: z
      .string()
      .regex(/^(?:\d{1,2}|[a-f0-9]{16})$/)
      .optional(),
    label: short(60),
    description: z.string().trim().max(90),
    category: id,
    support: id,
    requiredRole: roleId.optional(),
    emoji: emoji.optional(),
    style: z.enum(['primary', 'secondary', 'success', 'danger']).optional(),
    ping: z.boolean().optional(),
    opening: z.string().trim().max(900).optional(),
    name: z
      .string()
      .trim()
      .max(48)
      .regex(/^(?:[a-z0-9-]|\{(?:type|user|id)\})*$/)
      .optional(),
    questions: z.array(question).max(5).optional(),
  })
  .strict()
export const panelData = z
  .object({
    channel: id,
    title: short(100),
    description: short(1200),
    options: z.array(route).min(1).max(25),
    layout: z.enum(['dropdown', 'buttons']).optional(),
    placeholder: short(100).optional(),
    color: z
      .string()
      .regex(/^#[a-fA-F0-9]{6}$/)
      .optional(),
    footer: z.string().trim().max(100).optional(),
    image: image.optional(),
    paused: z.boolean().optional(),
    transcript: id.or(z.enum(['', 'off'])).optional(),
    limit: z.number().int().min(0).max(25).optional(),
    allowClose: z.boolean().optional(),
    claims: z.boolean().optional(),
    revision: revision.optional(),
  })
  .strict()
const styles = {
  primary: ButtonStyle.Primary,
  secondary: ButtonStyle.Secondary,
  success: ButtonStyle.Success,
  danger: ButtonStyle.Danger,
}
export async function ticketReady(db) {
  const {
    rows: [status],
  } = await db.query(
    "SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('tickets') AND attname='policy' AND NOT attisdropped) AS ready",
  )
  return status?.ready === true
}
export const currentVersion = (data) => data.revision || 'legacy'
export function dropdown(s, data) {
  const embed = card(
    s,
    data.title,
    data.description +
      (data.paused
        ? '\n\n**Tickets are paused.**'
        : data.transcript === 'off'
          ? ''
          : '\n\nClosing may send a transcript to the private staff log.'),
  )
  if (data.color) embed.setColor(data.color)
  if (data.footer) embed.setFooter({ text: data.footer })
  if (data.image) embed.setImage(data.image)
  const components = []
  const control = 'ticket' + (data.revision ? ':' + data.revision : '')
  if (data.layout === 'buttons') {
    const buttons = data.options.map((o, i) => {
      const b = button(
        control + ':' + i,
        o.label,
        styles[o.style] || ButtonStyle.Secondary,
      ).setDisabled(!!data.paused)
      if (o.emoji) b.setEmoji(o.emoji)
      return b
    })
    for (let i = 0; i < buttons.length; i += 5)
      components.push(row(...buttons.slice(i, i + 5)))
  } else {
    const menu = new StringSelectMenuBuilder()
      .setCustomId('v:' + control)
      .setPlaceholder(data.placeholder || 'Select a ticket type')
      .setDisabled(!!data.paused)
      .addOptions(
        data.options.map((o, i) => ({
          label: o.label,
          value: String(i),
          ...(o.description ? { description: o.description } : {}),
          ...(o.emoji ? { emoji: { name: o.emoji } } : {}),
        })),
      )
    components.push(row(menu))
  }
  return { embeds: [embed], components, allowedMentions: safe }
}

export function canLog(g, dest) {
  if (!textChannel(dest)) return false
  const everyone = dest.permissionsFor(g.roles.everyone)
  return (
    everyone &&
    !everyone.has(P.ViewChannel) &&
    dest
      .permissionsFor(g.members.me)
      ?.has([P.ViewChannel, P.SendMessages, P.AttachFiles])
  )
}
function validatePanel({ g, m }, input, previous) {
  const parsed = panelData.safeParse(input)
  check(
    parsed.success,
    'Check the panel fields, emoji, HTTPS image URL and channel name template.',
  )
  const data = parsed.data,
    ch = g.channels.cache.get(data.channel)
  check(
    staff(m) && m.permissions.has([P.ManageChannels, P.ManageRoles]),
    'Manage Server, Channels and Roles required.',
  )
  check(
    textChannel(ch) &&
      ch.permissionsFor(m)?.has([P.ViewChannel, P.SendMessages]) &&
      ch
        .permissionsFor(g.members.me)
        ?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks]),
    'Choose a channel where you and Vamp can post embeds.',
  )
  check(
    !previous || previous.channel === data.channel,
    'Duplicate this panel to post it in a different channel.',
  )
  check(
    new Set(data.options.map((o) => o.label.toLowerCase())).size ===
      data.options.length,
    'Each option needs a unique label.',
  )
  if (data.transcript && data.transcript !== 'off') {
    const dest = g.channels.cache.get(data.transcript)
    check(
      dest?.id !== ch.id &&
        canLog(g, dest) &&
        dest.permissionsFor(m)?.has(P.ViewChannel),
      'Select a separate private transcript channel where Vamp can post files.',
    )
  }
  const keys = new Set(previous?.options.map((o, i) => o.key ?? String(i)))
  const seen = new Set()
  for (const o of data.options) {
    const r = g.roles.cache.get(o.support),
      cat = g.channels.cache.get(o.category)
    check(
      r && r.id !== g.id && !r.managed && above(m, r),
      'Choose a support role below yours.',
    )
    check(
      cat?.type === T.GuildCategory &&
        cat.permissionsFor(m)?.has([P.ViewChannel, P.ManageChannels]) &&
        cat
          .permissionsFor(g.members.me)
          ?.has([P.ViewChannel, P.ManageChannels]),
      'Check category permissions.',
    )
    if (o.requiredRole) {
      const role = g.roles.cache.get(o.requiredRole)
      check(
        role && role.id !== g.id && !role.managed && above(m, role),
        'Choose an eligible member role.',
      )
    }
    check(
      !o.key || (keys.has(o.key) && !seen.has(o.key)),
      'Refresh this panel before editing.',
    )
    if (o.questions)
      check(
        new Set(o.questions.map((q) => q.label.toLowerCase())).size ===
          o.questions.length,
        'Use a different label for each question.',
      )
    if (o.name)
      check(
        /\{(?:id|user|type)\}/.test(o.name),
        'Use {type}, {user} or {id} in the channel name.',
      )
    if (data.layout === 'buttons')
      check(!o.description, 'Descriptions are only available in dropdowns.')
    seen.add(o.key)
  }
  // Old dropdowns use their numeric index. Keep it on edit, even when reordered.
  if (
    previous ||
    data.layout ||
    data.options.some((o) => o.questions?.length)
  ) {
    data.revision = stamp()
    for (const o of data.options) o.key ||= stamp()
  } else delete data.revision
  return { data, ch }
}

export async function publishPanel(ctx, input) {
  const { db, g, m, st } = ctx
  const { data, ch } = validatePanel(ctx, input)
  const msg = await ch.send(dropdown(st.s, data))
  try {
    await db.query(
      "INSERT INTO panels(guild,channel,message,kind,author,data) VALUES($1,$2,$3,'ticket',$4,$5)",
      [g.id, ch.id, msg.id, m.id, data],
    )
  } catch (e) {
    await msg.delete().catch(() => {})
    throw e
  }
  await log(db, g, st.s, m.id, 'Posted ticket panel ' + msg.id)
  return msg.id
}

async function existing({ db, g, m }, mid) {
  const {
    rows: [p],
  } = await db.query(
    "SELECT * FROM panels WHERE guild=$1 AND message=$2 AND kind='ticket'",
    [g.id, mid],
  )
  const ch = g.channels.cache.get(p?.channel)
  check(
    p &&
      staff(m) &&
      ch?.permissionsFor(m)?.has([P.ViewChannel, P.ManageMessages]),
    'You need Manage Messages in this panel’s channel.',
  )
  const msg = await ch.messages
    .fetch({ message: mid, force: true })
    .catch((e) => {
      if (e.code !== 10008) throw e
    })
  check(!msg || msg.author.id === g.client.user.id, 'Not a Vamp panel.')
  return { p, msg }
}
export async function editPanel(ctx, input) {
  const { db, g, m, st } = ctx
  const {
    message,
    version,
    data: next,
  } = z
    .object({ message: id, version: revision, data: panelData })
    .strict()
    .parse(input)
  const { p, msg } = await existing(ctx, message)
  check(msg, 'This Discord message is gone. Remove the entry or duplicate it.')
  check(
    currentVersion(p.data) === version,
    'This panel changed. Reload before editing.',
  )
  const { data } = validatePanel(ctx, next, p.data)
  // Lock only the panel row, not the guild. A failed Discord edit rolls the update back.
  await transaction(db, async (c) => {
    const updated = await c.query(
      "UPDATE panels SET data=$3, author=$4 WHERE guild=$1 AND message=$2 AND kind='ticket' AND data=$5",
      [g.id, message, data, m.id, p.data],
    )
    check(updated.rowCount, 'This panel changed. Reload before editing.')
    await msg.edit(dropdown(st.s, data))
  })
  await log(db, g, st.s, m.id, 'Updated ticket panel ' + message)
}

export async function removePanel(ctx, mid, version) {
  const { db, g } = ctx
  const { p, msg } = await existing(ctx, mid)
  check(
    !version || currentVersion(p.data) === version,
    'This panel changed. Refresh before removing.',
  )
  await transaction(db, async (c) => {
    const deleted = await c.query(
      "DELETE FROM panels WHERE guild=$1 AND message=$2 AND kind='ticket' AND data=$3",
      [g.id, mid, p.data],
    )
    check(deleted.rowCount, 'This panel changed. Refresh before removing.')
    if (msg) await msg.delete()
  })
}

export function ticketForm(mid, version, index, option) {
  return new ModalBuilder()
    .setCustomId('v:intake:' + mid + ':' + version + ':' + index)
    .setTitle(option.label.slice(0, 45))
    .addLabelComponents(
      ...option.questions.map((q, i) =>
        new LabelBuilder().setLabel(q.label).setTextInputComponent(
          new TextInputBuilder()
            .setCustomId('q' + i)
            .setStyle(q.long ? TextInputStyle.Paragraph : TextInputStyle.Short)
            .setRequired(q.required)
            .setMaxLength(q.long ? 500 : 140),
        ),
      ),
    )
}

export async function selection(
  ctx,
  mid,
  index,
  version = 'legacy',
  layout = 'dropdown',
) {
  const { db, g, m, ch } = ctx
  const {
    rows: [p],
  } = await db.query(
    "SELECT data FROM panels WHERE guild=$1 AND channel=$2 AND message=$3 AND kind='ticket'",
    [g.id, ch.id, mid],
  )
  check(p, 'This panel is no longer active.')
  const data = p.data
  check(
    currentVersion(data) === version && (data.layout || 'dropdown') === layout,
    'This panel changed. Choose again.',
  )
  check(!data.paused, 'Tickets are paused for this panel.')
  const option = data.options[Number(index)]
  check(/^\d{1,2}$/.test(index) && option, 'Select a valid ticket type.')
  check(
    !option.requiredRole || m.roles.cache.has(option.requiredRole),
    'You need the required role to open this ticket.',
  )
  return {
    option,
    route: mid + ':' + (option.key ?? index),
    policy: {
      limit: data.limit || 0,
      transcript: data.transcript || '',
      allowClose: data.allowClose !== false,
      claims: data.claims !== false,
      color: data.color,
      footer: data.footer,
    },
  }
}
