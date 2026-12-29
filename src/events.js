import { greet } from './greetings.js'
import { assignRoles, rememberRoles } from './autoroles.js'
import { roleClick, roleReaction } from './role-controls.js'
import { autoPublish } from './announcements.js'
import { confessionForm } from './community.js'
import { earn } from './levels.js'
import { boardReaction, reminders, bump } from './community-events.js'
import { moderationTick, banRemoved } from './moderation.js'
import { enforceMember, newChannel } from './mod-restrictions.js'
import { cacheSnipe, forgetSnipes } from './mod-messages.js'
import { threadUpdated } from './mod-channels.js'
import { expandAlias } from './aliases.js'
import {
  Events,
  PermissionFlagsBits as P,
  MessageFlags,
  MessageType,
  ChannelType,
} from 'discord.js'
import { commands, parsePrefix, parseSlash } from './commands.js'
import { run } from './dispatch.js'
import { textChannel, live } from './permissions.js'
import { state } from './db.js'
import { safe, UserError, check } from './config.js'
import { log } from './common.js'
import { click, manageTicket, ticketAction } from './tickets.js'
import { enter, publish } from './draws.js'
import { onVoice, recoverRooms } from './voice.js'
import { vmButtons } from './voice-commands.js'
import { personal, revertExpired } from './subscription.js'
import { stop } from './music.js'
const counts = new Map()
function count(key, windowMs) {
  const now = Date.now(),
    existing = counts.get(key)
  const n =
    existing && existing.until > now
      ? existing
      : { total: 0, until: now + windowMs }
  n.total++
  counts.set(key, n)
  return n.total
}
const cleanCounts = () => {
  for (const [k, v] of counts) if (v.until < Date.now()) counts.delete(k)
}
// Never log Discord payloads, tokens, user text or HTTP request headers.
const warn = (e, event = '') => {
  const site = e?.stack?.match(/\/src\/([a-z-]+\.js:\d+:\d+)/)?.[1] || ''
  const code = /^\d{1,6}$|^[A-Z_]{2,30}$/.test(String(e?.code)) ? e.code : ''
  console.error('Bot event error:', event, e?.name || 'Error', code, site)
}
const discordErrors = new Map([
  [10003, 'That channel is no longer available. Choose another channel.'],
  [10007, 'That member is no longer in this server.'],
  [10008, 'That message no longer exists.'],
  [50001, 'Vamp cannot access that channel. Check View Channel.'],
  [50007, 'Discord could not deliver that DM. Check your privacy settings.'],
  [50013, 'Vamp is missing a permission. Check the channel and role order.'],
  [50035, 'Discord rejected the message. Check its length, links and attachments.'],
])
const errorText = (e) =>
  e instanceof UserError
    ? e.message
    : e.name === 'ZodError'
      ? 'Check your inputs and try again.'
      : discordErrors.get(e.code) ||
        'Could not complete that action. Check the bot console for the failing command.'
export async function interact(ctx, i, parsed) {
  const { db, g, ch, m } = ctx
  if (i.isChatInputCommand()) return run({ ...ctx, ...(parsed || parseSlash(i)) })
  if (i.isModalSubmit?.() && i.customId === 'v:confession')
    return run({
      ...ctx,
      key: 'confess',
      modal: true,
      args: { text: i.fields.getTextInputValue('text') },
    })
  const kind = i.customId.slice(2)
  check(i.message?.author?.id === g.client.user.id, 'Invalid control.')
  if (i.isModalSubmit?.() && kind.startsWith('intake:')) {
    const [, mid, version, index] = kind.split(':')
    check(mid === i.message.id, 'Use the original panel.')
    const layout =
      i.message.components[0]?.components[0]?.type === 2
        ? 'buttons'
        : 'dropdown'
    const result = await ticketAction(
      ctx,
      mid,
      index,
      version,
      layout,
      i.fields,
    )
    check(!result.modal, 'This ticket form has changed. Try again.')
    return result
  }
  if (
    i.isStringSelectMenu() &&
    (kind === 'ticket' || kind.startsWith('ticket:'))
  )
    return ticketAction(ctx, i.message.id, i.values[0], kind.split(':')[1])
  if (i.isButton() && kind.startsWith('ticket:')) {
    const [, version, index] = kind.split(':')
    return ticketAction(ctx, i.message.id, index, version, 'buttons')
  }
  if (i.isStringSelectMenu() && kind === 'rd')
    return roleClick(ctx, i.message.id, 'dropdown', i.values[0])
  if (i.isButton() && kind.startsWith('rb:'))
    return roleClick(ctx, i.message.id, 'button', kind.slice(3))
  if (i.isButton()) {
    if (kind === 'toggle') return click(ctx, i.message.id, kind)
    if (['claim', 'unclaim', 'close'].includes(kind))
      return manageTicket({ ...ctx, key: kind, confirmClose: kind === 'close' })
    if (kind === 'confirm-ticket-close')
      return manageTicket({ ...ctx, key: 'close' })
    if (kind === 'cancel-ticket-close') return 'Ticket kept open.'
    if (kind === 'enter') return enter(db, g.id, ch.id, i.message.id, m.id)
    if (kind.startsWith('vm-') && vmButtons.includes(kind.slice(3)))
      return run({ ...ctx, key: kind, args: {} })
  }
  check(false, 'Unknown control.')
}
function payload(result) {
  const data =
    typeof result === 'string'
      ? { content: result }
      : {
          content: result.text,
          files: result.files,
          embeds: result.embeds,
          components: result.components,
        }
  if (data.content?.length > 2000)
    data.content = data.content.slice(0, 1999) + '…'
  return { ...data, allowedMentions: safe }
}
async function deliver(result, send) {
  if (!result) return
  try {
    await send(payload(result))
  } finally {
    if (result.after) await result.after()
  }
}
async function message(db, conf, msg) {
  const g = msg.guild,
    ch = msg.channel,
    m = msg.member
  if (!g || msg.webhookId || !textChannel(ch)) return
  if (msg.author.bot) return bump(db, msg)
  if (!m) return
  const st = await state(db, g.id),
    s = st.s
  const mod = m.permissions.has(P.ManageMessages)
  const spam = s.spam && count('spam:' + g.id + ':' + m.id, 6000) > 6
  if (
    !mod &&
    (spam ||
      (s.links &&
        /(?:https?:\/\/|discord(?:app)?\.com\/invite\/|discord\.gg\/|www\.)/i.test(
          msg.content,
        )))
  ) {
    if (msg.deletable) await msg.delete()
    if (spam && m.moderatable) await m.timeout(60000, 'Vamp anti-spam')
    if (count('alert:' + g.id + ':' + m.id, 10000) === 1)
      await log(
        db,
        g,
        s,
        m.id,
        spam ? 'Spam filter triggered' : 'Link filter triggered',
      )
    return
  }
  const prefix = messagePrefix(msg.content, s.prefix, g.client.user.id)
  if (!prefix) {
    if (
      s.xp &&
      msg.content.trim().length >= 3 &&
      count('xp:' + g.id + ':' + m.id, 60000) === 1
    )
      await earn(db, st, msg)
    return
  }
  if (count('cmd:' + g.id + ':' + m.id, 5000) > 5) {
    if (count('slow:' + g.id + ':' + m.id, 5000) === 1)
      await ch.send({
        content: 'Slow down a moment, then try again.',
        allowedMentions: safe,
      })
    return
  }
  let cmd
  try {
    cmd = parsePrefix(msg.content, prefix)
    if (!cmd && prefix === s.prefix) return
    if (!cmd)
      return ch.send({
        content: 'My prefix is ' + s.prefix + '. Use /help for commands.',
        allowedMentions: safe,
      })
    if (!commands.has(cmd.key)) cmd = await expandAlias(db, g.id, cmd)
    const actor =
      commands.get(cmd.key)?.perm ||
      ['claim', 'close', 'ticket'].includes(cmd.key)
        ? await live(g, m.id)
        : m
    const result = await run({
      db,
      g,
      ch,
      m: actor,
      st,
      conf,
      ...cmd,
      sourceMessage: msg.id,
      ...(cmd.key === 'welcome-image'
        ? { args: { ...cmd.args, attachment: msg.attachments?.first() } }
        : {}),
    })
    if (cmd.key === 'confessions-author') {
      await deliver(result, (data) =>
        actor
          .send(data)
          .catch(() =>
            check(
              false,
              'Enable direct messages or use /confessions author privately.',
            ),
          ),
      )
      return ch.send({ content: 'Sent privately.', allowedMentions: safe })
    }
    if (commands.get(cmd.key)?.category === 'Moderation') {
      await deliver(result, async (data) => {
        if (cmd.key.startsWith('snipe-'))
          return actor
            .send(data)
            .catch(() =>
              check(
                false,
                'Enable direct messages or use the slash command for a private response.',
              ),
            )
        const sensitive =
          /^(case-|archive|history|modstats|moderationhistory|warnings|notes-|invoke-view|remind|modsettings|hardban-list|timeout-list|jail-list|mute-.*list|channel-nuke-view|dump|permissions|newmembers)/.test(
            cmd.key,
          )
        if (!sensitive) return ch.send(data)
        await actor
          .send(data)
          .catch(() =>
            check(
              false,
              'Enable direct messages or use the slash command for a private response.',
            ),
          )
        await ch.send({ content: 'Sent privately.', allowedMentions: safe })
      })
    } else await deliver(result, (data) => ch.send(data))
  } catch (e) {
    if (!(e instanceof UserError))
      warn(e, commands.has(cmd?.key) ? cmd.key : 'prefix')
    await ch.send({ content: errorText(e), allowedMentions: safe })
  }
}
export async function memberEvent(db, m, joined) {
  const g = m.guild
  const st = await state(db, g.id)
  if (joined) await assignRoles(db, m, st).catch(warn)
  if (m.user.bot) return
  if (joined && st.s.raid && count('raid:' + g.id, 15000) === 8)
    await log(
      db,
      g,
      st.s,
      m.id,
      'Raid alert: 8 joins in 15 seconds. Review new accounts.',
    )
  await greet(db, st, m, joined ? 'welcome' : 'goodbye')
}
async function boost(db, m) {
  if (!m || m.user.bot || count('boost:' + m.guild.id + ':' + m.id, 20000) > 1)
    return
  await greet(db, await state(db, m.guild.id), m, 'boosts')
}
export function wire(client, db, conf) {
  const handle = (event, fn) =>
    client.on(event, (...args) =>
      Promise.resolve()
        .then(() => fn(...args))
        .catch((error) => warn(error, event)),
    )
  handle(Events.MessageCreate, async (msg) => {
    if (
      msg.guild &&
      [
        MessageType.GuildBoost,
        MessageType.GuildBoostTier1,
        MessageType.GuildBoostTier2,
        MessageType.GuildBoostTier3,
      ].includes(msg.type)
    )
      return boost(db, msg.member)
    if (msg.channel?.type === ChannelType.GuildAnnouncement)
      return autoPublish(db, msg)
    return message(db, conf, msg)
  })
  handle(Events.GuildMemberAdd, async (m) => {
    await enforceMember(db, m, true).catch(warn)
    await memberEvent(db, m, true)
  })
  handle(Events.GuildBanRemove, (ban) => banRemoved(db, ban))
  handle(Events.ThreadUpdate, (old, c) => threadUpdated(db, old, c))
  handle(Events.ChannelCreate, (c) => newChannel(db, c))
  handle(Events.MessageReactionAdd, (reaction, u) =>
    roleReaction(db, reaction, u, true),
  )
  handle(Events.MessageReactionRemove, (reaction, u) =>
    roleReaction(db, reaction, u, false),
  )
  handle(Events.MessageReactionAdd, (reaction, u) =>
    boardReaction(db, reaction, u),
  )
  handle(Events.MessageReactionRemove, (reaction, u) =>
    cacheSnipe(
      db,
      'reaction',
      reaction.message,
      u.id + ' • ' + reaction.emoji.name,
    ),
  )
  handle(Events.GuildMemberRemove, async (m) => {
    await rememberRoles(db, m).catch(warn)
    await db.query(
      'DELETE FROM community_birthdays WHERE guild=$1 AND uid=$2',
      [m.guild.id, m.id],
    ).catch(warn)
    await removeLink(db, m).catch(warn)
    await memberEvent(db, m, false)
  })
  handle(Events.GuildMemberUpdate, async (old, m) => {
    if (old.pending && !m.pending)
      await assignRoles(db, m, await state(db, m.guild.id)).catch(warn)
    if (!old.premiumSince && m.premiumSince) await boost(db, m).catch(warn)
    if (old.nickname !== m.nickname) await enforceMember(db, m, false)
    if (!m.permissions.has(P.ManageGuild)) await removeLink(db, m)
  })
  handle(Events.VoiceStateUpdate, (old, now) => onVoice(db, old, now))
  handle(Events.ChannelDelete, async (c) => {
    for (const table of [
      'tickets',
      'rooms',
      'locks',
      'panels',
      'draws',
      'mod_schedules',
      'mod_overwrites',
      'community_posts',
      'auto_role_controls',
      'announcement_publishers',
    ])
      await db.query(
        'DELETE FROM ' + table + ' WHERE guild=$1 AND channel=$2',
        [c.guildId, c.id],
      )
  })
  handle(Events.GuildDelete, async (g) => {
    if (g.available !== false)
      await db.query('DELETE FROM premium_links WHERE guild=$1', [g.id])
    forgetSnipes(g.id)
    stop(g.id)
  })
  handle(Events.MessageDelete, async (msg) => {
    if (msg.guildId)
      await db.query(
        'DELETE FROM auto_role_controls WHERE guild=$1 AND message=$2',
        [msg.guildId, msg.id],
      )
    if (msg.guildId && msg.author?.id === client.user.id) {
      await db.query(
        'DELETE FROM community_posts WHERE guild=$1 AND message=$2',
        [msg.guildId, msg.id],
      )
      await db.query('DELETE FROM panels WHERE guild=$1 AND message=$2', [
        msg.guildId,
        msg.id,
      ])
      await db.query('DELETE FROM draws WHERE guild=$1 AND message=$2', [
        msg.guildId,
        msg.id,
      ])
    }
  })
  for (const ev of [Events.MessageDelete, Events.MessageUpdate])
    handle(ev, async (msg) => {
      if (
        !msg.guild ||
        !msg.author ||
        msg.author.bot ||
        !textChannel(msg.channel)
      )
        return
      await cacheSnipe(
        db,
        ev === Events.MessageDelete ? 'message' : 'edit',
        msg,
      ).catch(warn)
      const { s } = await state(db, msg.guild.id)
      if (s.log && msg.channelId !== s.log)
        await log(
          db,
          msg.guild,
          s,
          msg.author.id,
          (ev === Events.MessageDelete ? 'Deleted' : 'Edited') +
            ' message ' +
            msg.id +
            ' in ' +
            msg.channelId,
        )
    })
  handle(Events.InteractionCreate, async (i) => {
    if (
      !i.inGuild() ||
      (i.applicationId && i.applicationId !== client.user?.id) ||
      !(
        i.isChatInputCommand() ||
        (i.isModalSubmit() &&
          (i.customId === 'v:confession' ||
            i.customId.startsWith('v:intake:'))) ||
        ((i.isButton() || i.isStringSelectMenu()) &&
          i.customId.startsWith('v:'))
      )
    )
      return
    const g = i.guild,
      ch = i.channel
    if (
      i.isChatInputCommand() &&
      i.commandName === 'confess' &&
      textChannel(ch)
    )
      return i.showModal(confessionForm())
    let hidden = true
    let parsed
    if (i.isChatInputCommand()) {
      try {
        parsed = parseSlash(i)
        hidden = commands.get(parsed.key)?.privateReply ?? true
      } catch {
        return i.reply({
          content: 'This command is out of date. Try /help.',
          flags: MessageFlags.Ephemeral,
        })
      }
    }
    const panelClick =
      (i.isButton() || i.isStringSelectMenu()) &&
      /^v:ticket(?::|$)/.test(i.customId)
    const confirmation =
      i.isButton() &&
      ['v:confirm-ticket-close', 'v:cancel-ticket-close'].includes(i.customId)
    if (confirmation) await i.deferUpdate()
    else if (!panelClick)
      await i.deferReply(hidden ? { flags: MessageFlags.Ephemeral } : {})
    try {
      check(
        g &&
          (textChannel(ch) ||
            (ch?.type === ChannelType.GuildVoice &&
              i.isButton() &&
              i.customId.startsWith('v:vm-'))),
        'Use a server text channel or a voice control panel.',
      )
      check(
        count('cmd:' + g.id + ':' + i.user.id, 5000) <= 5,
        'Slow down a moment.',
      )
      const m = await live(g, i.user.id),
        st = await state(db, g.id)
      let result = await interact(
        {
          db,
          g,
          ch,
          m,
          st,
          conf,
          onOpen: panelClick
            ? () => i.deferReply({ flags: MessageFlags.Ephemeral })
            : null,
        },
        i,
        parsed,
      )
      if (result?.modal) return await i.showModal(result.modal)
      if (confirmation && result)
        result =
          typeof result === 'string'
            ? { text: result, components: [] }
            : { ...result, components: [] }
      await deliver(result, (data) => i.editReply(data))
    } catch (e) {
      if (!(e instanceof UserError)) warn(e, parsed?.key || 'interaction')
      if (e.code === 10062 || e.code === 40060) return
      const error = {
        content: errorText(e),
        allowedMentions: safe,
        components: [],
      }
      if (i.deferred || i.replied) await i.editReply(error)
      else await i.reply({ ...error, flags: MessageFlags.Ephemeral })
    }
  })
  async function refresh(g) {
    if (!g?.available) return
    await state(db, g.id)
    await refreshLink(db, g, conf).catch(warn)
    await revertExpired(db, g)
  }
  for (const event of [
    Events.EntitlementCreate,
    Events.EntitlementUpdate,
    Events.EntitlementDelete,
  ])
    handle(event, async (ent) => {
      if (ent.skuId !== conf.sku || !ent.userId) return
      const { rows } = await db.query(
        'SELECT guild FROM premium_links WHERE uid=$1',
        [ent.userId],
      )
      await personal(db, client, conf, ent.userId, true)
      for (const r of rows) {
        const g = client.guilds.cache.get(r.guild)
        if (g?.available) await revertExpired(db, g).catch(warn)
      }
    })
  handle(Events.GuildCreate, refresh)
  let ticking = false
  async function tick() {
    if (ticking || !client.isReady()) return
    ticking = true
    try {
      cleanCounts()
      await moderationTick(client, db).catch(warn)
      const { rows } = await db.query(
        'SELECT guild,message FROM draws WHERE NOT published AND ends<=now() ORDER BY ends LIMIT 50',
      )
      for (const d of rows) {
        const g = client.guilds.cache.get(d.guild)
        if (g?.available)
          await publish(
            db,
            g,
            (await state(db, g.id)).s,
            d.message,
            'auto',
          ).catch(warn)
      }
    } finally {
      ticking = false
    }
  }
  async function hourly() {
    await db.query(
      "DELETE FROM mod_pins WHERE created<now()-interval '30 days'",
    )
    await db.query(
      "DELETE FROM auto_role_restore WHERE recorded<now()-interval '90 days'",
    )
    await db.query('DELETE FROM sessions WHERE expires<now()')
    await db.query("DELETE FROM audit WHERE created<now()-interval '30 days'")
    await db.query(
      "DELETE FROM draws WHERE published AND ends<now()-interval '30 days'",
    )
    await db.query(
      "DELETE FROM tickets WHERE channel IS NULL AND created<now()-interval '5 minutes'",
    )
    for (const g of client.guilds.cache.values())
      if (g.available) {
        await refresh(g).catch(warn)
        await reminders(db, g).catch(warn)
        await recoverRooms(db, g).catch(warn)
      }
  }
  const timers = [
    setInterval(() => tick().catch(warn), 15000),
    setInterval(() => hourly().catch(warn), 300000),
  ]
  client.once(Events.ClientReady, () => {
    hourly().catch(warn)
    tick().catch(warn)
  })
  return () => timers.forEach(clearInterval)
}
async function removeLink(db, m) {
  const r = await db.query(
    'DELETE FROM premium_links WHERE guild=$1 AND uid=$2',
    [m.guild.id, m.id],
  )
  if (r.rowCount) await revertExpired(db, m.guild)
}
export async function refreshLink(db, g, conf) {
  const {
    rows: [link],
  } = await db.query('SELECT uid FROM premium_links WHERE guild=$1', [g.id])
  if (!link) return
  const uid = link.uid
  const member = await live(g, uid).catch((e) => {
    if (e.code === 10007) return null
    throw e
  })
  if (
    !member?.permissions.has(P.ManageGuild) ||
    !(await personal(db, g.client, conf, uid))
  )
    return removeLink(db, { guild: g, id: uid })
  await db.query(
    'UPDATE premium_links SET verified_at=now() WHERE guild=$1 AND uid=$2',
    [g.id, uid],
  )
}
export function messagePrefix(input, p, bot) {
  if (input.startsWith(p)) return p
  for (const mention of ['<@' + bot + '>', '<@!' + bot + '>']) {
    if (
      input === mention ||
      (input.startsWith(mention) && /^\s/.test(input.slice(mention.length)))
    )
      return mention
  }
  return null
}
