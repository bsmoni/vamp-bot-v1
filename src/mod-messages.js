import { PermissionFlagsBits as P, MessageType } from 'discord.js'
import { check, safe } from './config.js'
import {
  lines,
  requireBoth,
  text,
  messageRef,
  link,
  auditAction,
  modText,
  configValue,
  saveValue,
} from './mod-utils.js'
import { textChannel } from './permissions.js'
const recent = new Map()
const age = 60000
function clearOld() {
  for (const [k, v] of recent) if (v.until <= Date.now()) recent.delete(k)
}
export function forgetSnipes(guild) {
  for (const k of recent.keys()) if (k.startsWith(guild + ':')) recent.delete(k)
}
export async function cacheSnipe(db, kind, msg, reaction) {
  if (
    !msg?.guild ||
    !textChannel(msg.channel) ||
    !msg.author ||
    msg.author.bot ||
    msg.partial ||
    msg.webhookId
  )
    return
  if (kind !== 'reaction' && !msg.content) return
  const g = msg.guild
  if ((await configValue({ db, g }, 'snipe')) !== 'on') return
  clearOld()
  if (recent.size >= 300) recent.delete(recent.keys().next().value)
  const k = g.id + ':' + msg.channelId + ':' + kind
  const entry = {
    until: Date.now() + age,
    uid: msg.author.id,
    value: kind === 'reaction' ? reaction : msg.content.slice(0, 1000),
  }
  recent.set(k, entry)
  setTimeout(() => {
    if (recent.get(k) === entry) recent.delete(k)
  }, age).unref()
}
export async function snipe(ctx) {
  const { g, ch, key } = ctx
  requireBoth(ctx, P.ReadMessageHistory, ch)
  check(
    (await configValue(ctx, 'snipe')) === 'on',
    'Message recovery is disabled. Use /moderation snipe to opt in.',
  )
  clearOld()
  const cached = recent.get(g.id + ':' + ch.id + ':' + key.slice(6))
  check(cached, 'No recent event in this channel.')
  await auditAction(ctx, key + ' in ' + ch.id)
  return cached.uid + ' • ' + modText(cached.value)
}
export async function modSettings(ctx) {
  if (ctx.key === 'modsettings-snipe') {
    const value = ctx.args.setting.toLowerCase()
    check(['on', 'off'].includes(value), 'Choose on or off.')
    if (value === 'on')
      check(ctx.g.ownerId === ctx.m.id, 'Only the server owner can opt in.')
    await saveValue(ctx, 'snipe', value)
    forgetSnipes(ctx.g.id)
    await auditAction(ctx, 'Message recovery ' + value)
    return (
      'Message recovery ' +
      value +
      '. When enabled, Vamp keeps a short in-memory copy for 60 seconds. Inform your members.'
    )
  }
  const { rows } = await ctx.db.query(
    "SELECT name,value FROM mod_config WHERE guild=$1 AND name NOT LIKE 'invoke:%' ORDER BY name LIMIT 40",
    [ctx.g.id],
  )
  return lines(
    rows.map((r) => r.name + ': ' + modText(r.value)),
    'No moderation settings. Message recovery is off.',
  )
}
function matches(msg, filter, a) {
  const body = msg.content || ''
  const contains = (pattern) => pattern.test(body)
  switch (filter) {
    case '':
    case 'all':
      return true
    case 'bots':
      return msg.author?.bot
    case 'humans':
      return !msg.author?.bot && !msg.webhookId
    case 'webhooks':
      return !!msg.webhookId
    case 'links':
      return contains(/https?:\/\/|www\./i)
    case 'images':
      return (
        msg.attachments?.some((x) => x.contentType?.startsWith('image/')) ||
        contains(/\.(?:png|jpe?g|gif|webp)(?:\?|$)/i)
      )
    case 'files':
      return msg.attachments?.size > 0
    case 'embeds':
      return msg.embeds?.length > 0
    case 'stickers':
      return msg.stickers?.size > 0
    case 'emotes':
      return contains(/<a?:\w+:\d+>/)
    case 'emoji':
      return contains(/\p{Extended_Pictographic}/u)
    case 'mentions':
      return msg.mentions?.users.has(a.user)
    case 'activity':
      return msg.type !== MessageType.Default && msg.type !== MessageType.Reply
    case 'contains':
      return body.includes(a.text)
    case 'startswith':
      return body.startsWith(a.text)
    case 'endswith':
      return body.endsWith(a.text)
    default:
      check(
        false,
        'Use a supported purge filter, e.g. bots, links, files or images.',
      )
  }
}
export async function purge(ctx) {
  const { g, ch, key, args: a } = ctx
  requireBoth(ctx, [P.ReadMessageHistory, P.ManageMessages], ch)
  const filter = key === 'purge' ? (a.type || '').toLowerCase() : key.slice(6)
  check(
    !['contains', 'startswith', 'endswith'].includes(filter) || a.text,
    'Add text for this purge filter.',
  )
  check(filter !== 'mentions' || a.user, 'Choose a member to match mentions.')
  const window = ['before', 'after', 'between', 'upto'].includes(filter)
  const ref = a.message ? messageRef(g, a.message, ch.id) : null
  const end = a.end ? messageRef(g, a.end, ch.id) : null
  const opts = { limit: 100, cache: false }
  if (window) {
    check(ref, 'Use a message ID or link.')
    if (filter === 'before') opts.before = ref.id
    if (filter === 'after') opts.after = ref.id
    if (filter === 'between') {
      check(end && ref.id !== end.id, 'Use two distinct message IDs.')
      opts.before = BigInt(ref.id) > BigInt(end.id) ? ref.id : end.id
    }
  }
  const all = await ch.messages.fetch(opts)
  const messages = all
    .filter((v) => {
      if (
        v.pinned ||
        v.createdTimestamp < Date.now() - 1209500000 ||
        v.id === ctx.sourceMessage
      )
        return false
      if (key === 'purge-reactions') return v.reactions.cache.size > 0
      if (filter === 'upto') return BigInt(v.id) >= BigInt(ref.id)
      if (filter === 'between')
        return BigInt(v.id) > BigInt(opts.before === ref.id ? end.id : ref.id)
      if (window) return true
      if (ref && v.id !== ref.id) return false
      if (a.user && filter !== 'mentions' && a.user !== v.author?.id)
        return false
      if (
        a.text &&
        !['contains', 'startswith', 'endswith'].includes(filter) &&
        !v.content?.includes(a.text)
      )
        return false
      return matches(v, filter, a)
    })
    .first(a.count)
  let count = 0
  if (key === 'purge-reactions') {
    for (const msg of messages) {
      if (a.emoji) {
        const reaction = msg.reactions.cache.find(
          (r) => r.emoji.name === a.emoji || r.emoji.id === a.emoji,
        )
        if (!reaction) continue
        await reaction.remove()
      } else await msg.reactions.removeAll()
      count++
    }
  } else if (messages.length) count = (await ch.bulkDelete(messages, true)).size
  await auditAction(ctx, key + ' • ' + count + ' in ' + ch.id)
  return key === 'purge-reactions'
    ? 'Cleared reactions on ' + count + ' messages.'
    : 'Deleted ' + count + ' recent unpinned messages.'
}
export async function channelMessages(ctx) {
  const { g, key, args: a } = ctx
  const ch = text(ctx, undefined, P.ManageMessages)
  requireBoth(ctx, P.ReadMessageHistory, ch)
  if (key === 'channel-firstmessage') {
    const first = (
      await ch.messages.fetch({ after: '0', limit: 1, cache: false })
    ).first()
    return first ? link(g, ch.id, first.id) : 'No messages.'
  }
  if (key === 'channel-poll' || key === 'channel-quickpoll') {
    requireBoth(ctx, [P.AddReactions, P.SendMessages], ch)
    const msg = await ch.send({
      content:
        modText(a.question) +
        (a.minutes
          ? '\nVoting ends <t:' +
            Math.floor((Date.now() + a.minutes * 60000) / 1000) +
            ':R>'
          : ''),
      allowedMentions: safe,
    })
    await msg.react('👍')
    await msg.react('👎')
    if (a.minutes)
      await ctx.db.query(
        "INSERT INTO mod_effects(guild,kind,uid,actor,value,expires) VALUES($1,'poll',$2,$3,$4,$5)",
        [
          g.id,
          msg.id,
          ctx.m.id,
          ch.id,
          new Date(Date.now() + a.minutes * 60000),
        ],
      )
    return 'Posted ' + link(g, ch.id, msg.id)
  }
  requireBoth(ctx, P.PinMessages, ch)
  const msg = a.message
    ? await ch.messages.fetch(messageRef(g, a.message, ch.id).id)
    : (await ch.messages.fetch({ limit: 5 })).find(
        (v) => v.id !== ctx.sourceMessage,
      )
  check(msg, 'No message to pin.')
  if (key === 'channel-pin') await msg.pin()
  else await msg.unpin()
  await auditAction(ctx, key + ' ' + msg.id)
  return 'Updated ' + link(g, ch.id, msg.id)
}
export async function endPoll(g, row) {
  const c = g.channels.cache.get(row.value)
  if (!textChannel(c)) return
  const msg = await c.messages.fetch(row.uid)
  if (msg.author.id !== g.client.user.id) return
  const votes = ['👍', '👎'].map((x) =>
    Math.max(
      0,
      (msg.reactions.cache.find((r) => r.emoji.name === x)?.count || 0) - 1,
    ),
  )
  await msg.edit({
    content:
      msg.content + '\nClosed: ' + votes[0] + ' yes • ' + votes[1] + ' no',
    allowedMentions: safe,
  })
}
