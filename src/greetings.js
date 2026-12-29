import {
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits as P,
} from 'discord.js'
import { check, safe, defaultWelcomeDM } from './config.js'
import { card, clean, log, row } from './common.js'
import { greetingDesign } from './greeting-editor.js'
import { update, textChannel } from './permissions.js'
import { text, lines } from './mod-utils.js'
import { welcomeImage } from './welcome-card.js'
import {
  loadWelcomeImage,
  saveWelcomeImage,
  removeWelcomeImage,
} from './welcome-upload.js'
const titles = {
  welcome: 'Welcome',
  goodbye: 'Goodbye',
  boosts: 'Thank you for boosting!',
}
const vars =
  '{user} • {user.mention} • {user.name} • {user.username} • {user.id} • {server} • {server.name} • {server.memberCount} • {server.member_count} • {server.id} • {server.boostCount} • {guild.name} • {guild.member_count}'
// Match standalone channel IDs, not raw mentions, URLs or parts of other IDs.
// Expand in one pass so names and {user.id} cannot introduce new links.
const tokens = /\{([\w.]+)\}|(?:^|(?<=[\s([,;]))#?(\d{17,20})(?=$|[\s.,;:!?)}\]])/g
export function greetingText(template, g, m, ping = false) {
  const username = clean(m.user.username || m.displayName)
  const display = clean(m.displayName || m.user.username)
  const name = clean(g.name)
  const member = ping ? '<@' + m.id + '>' : display
  const count = String(g.memberCount ?? g.members.cache.size)
  const values = {
    user: member,
    'user.mention': member,
    'user.name': display,
    'user.username': username,
    'user.id': m.id,
    server: name,
    'server.name': name,
    'server.memberCount': count,
    'server.member_count': count,
    'server.id': g.id,
    'server.boostCount': String(g.premiumSubscriptionCount || 0),
    'guild.name': name,
    'guild.member_count': count,
  }
  return template
    .replace(tokens, (token, key, channelId) => {
      if (channelId) {
        const channel = g.channels?.cache?.get(channelId)
        return textChannel(channel) && channel.permissionsFor(m)?.has(P.ViewChannel)
          ? '<#' + channelId + '>'
          : token
      }
      return Object.hasOwn(values, key) ? values[key] : token
    })
    .slice(0, 1800)
}
export function routes(s, kind) {
  const routes = s.greetingRoutes.filter(
    (r) => r.kind === kind && r.channel !== s[kind],
  )
  if (s[kind])
    routes.unshift({
      kind,
      channel: s[kind],
      text: s[kind + 'Text'],
      style: s[kind + 'Style'],
      seconds: s[kind + 'Seconds'],
      ping: kind === 'welcome' && s.welcomePing,
    })
  return routes
}
export async function greetingPayload(
  s,
  g,
  m,
  route,
  preview = false,
  customImage = null,
  design = null,
) {
  const ping = route.kind === 'welcome' && route.ping && !preview
  const body = greetingText(route.text, g, m, ping)
  const allowedMentions = ping ? { ...safe, users: [m.id] } : safe
  const components = design?.links.length
    ? [
        row(
          ...design.links.map(({ label, url }) =>
            new ButtonBuilder()
              .setStyle(ButtonStyle.Link)
              .setURL(url)
              .setLabel(label),
          ),
        ),
      ]
    : undefined
  const base = { allowedMentions, ...(components ? { components } : {}) }
  // A legacy Discord upload is a standalone banner unless the dashboard
  // explicitly configured an embed. Never change unedited greetings.
  if (customImage && (route.style !== 'embed' || !design))
    return { ...base, content: body, files: [customImage] }
  if (route.style === 'text') return { ...base, content: body }
  if (route.style === 'card') {
    const image = await welcomeImage(g, m, route.kind).catch(() => null)
    if (image) return { ...base, content: body, files: [image] }
  }
  const title = design?.title
    ? greetingText(design.title, g, m).slice(0, 220)
    : titles[route.kind]
  const embed = card(s, title, body)
  if (design?.footer)
    embed.setFooter({ text: greetingText(design.footer, g, m) })
  if (customImage) embed.setImage('attachment://' + customImage.name)
  return {
    ...base,
    embeds: [embed],
    ...(customImage ? { files: [customImage] } : {}),
    ...(ping && body.includes('<@' + m.id + '>')
      ? { content: '<@' + m.id + '>' }
      : {}),
  }
}
async function visuals(db, guild, kind) {
  if (kind === 'boosts') return []
  return Promise.all([
    loadWelcomeImage(db, guild, kind).catch(() => null),
    greetingDesign(db, guild, kind).catch(() => null),
  ])
}
export async function greet(db, st, m, kind) {
  const g = m.guild,
    s = st.s
  if (m.user.bot) return
  const channels = routes(s, kind)
  const [image, design] = channels.length ? await visuals(db, g.id, kind) : []
  const jobs = channels.map(async (r) => {
    const c = g.channels.cache.get(r.channel)
    check(textChannel(c), 'The greeting channel is unavailable.')
    check(
      c.permissionsFor(g.members.me)?.has([P.ViewChannel, P.SendMessages]),
      'Vamp needs View Channel and Send Messages.',
    )
    if (kind !== 'goodbye' && !c.permissionsFor(m)?.has(P.ViewChannel)) return
    const perms = c.permissionsFor(g.members.me)
    const primary = r.channel === s[kind]
    const artwork = kind === 'welcome' || primary ? image : null
    const edited = primary ? design : null
    const fallback = !perms.has(P.EmbedLinks) && r.style === 'embed'
    const route =
      fallback || (r.style === 'card' && !perms.has(P.AttachFiles))
        ? { ...r, style: 'text' }
        : r
    const payload = await greetingPayload(
      s,
      g,
      m,
      route,
      false,
      perms.has(P.AttachFiles) ? artwork : null,
      edited,
    )
    const sent = await c.send(payload)
    if (r.seconds) {
      const timer = setTimeout(
        () => sent.delete().catch(() => {}),
        r.seconds * 1000,
      )
      timer.unref()
    }
  })
  if (kind === 'welcome' && s.welcomeDM)
    jobs.push(
      Promise.resolve()
        .then(() => m.send({
          content: greetingText(s.welcomeDMText, g, m),
          allowedMentions: safe,
        }))
        .catch(() => null),
    )
  const results = await Promise.allSettled(jobs)
  if (results.some((x) => x.status === 'rejected'))
    await log(
      db,
      g,
      s,
      m.id,
      'A ' + kind + ' message failed. Check the channel and Vamp’s permissions.',
    )
}
function primary(route) {
  const { kind: k } = route
  const patch = {
    [k]: route.channel,
    [k + 'Text']: route.text,
    [k + 'Style']: route.style,
    [k + 'Seconds']: route.seconds,
  }
  if (k === 'welcome') patch.welcomePing = route.ping
  return patch
}
export async function greetings(ctx) {
  const { key, args: a, st, m, g } = ctx,
    s = st.s
  const kind = key.replace(/^no/, '').split('-')[0]
  const list = routes(s, kind)
  const existing = list.find((r) => r.channel === a.channel)
  if (key === 'welcome-image') {
    await saveWelcomeImage(ctx.db, g.id, a.attachment)
    return (
      'Custom welcome image saved for this server. Use ' +
      s.prefix +
      'welcome preview to see it. To remove it, use ' +
      s.prefix +
      'welcome image-remove.'
    )
  }
  if (key === 'welcome-image-remove') {
    await removeWelcomeImage(ctx.db, g.id)
    return 'Custom welcome image removed. Your saved welcome styles are restored.'
  }
  if (key === 'welcome-dm') {
    check(['on', 'off'].includes(a.setting), 'Use on or off.')
    const text = a.text ||
      (a.setting === 'on' && s.welcomeDMText === defaultWelcomeDM ? s.welcomeText : null)
    check(!text || text.length <= 400, 'Use up to 400 characters.')
    await update(ctx, {
      welcomeDM: a.setting === 'on',
      ...(text ? { welcomeDMText: text } : {}),
    })
    return (
      'Welcome DMs ' +
      (a.setting === 'on'
        ? 'enabled. Members with closed DMs will be skipped.'
        : 'disabled.')
    )
  }
  if (key.endsWith('-variables'))
    return vars + '\nLink a text channel in the message with its ID, #CHANNEL_ID or a Discord channel mention. Only the first channel sets where Vamp posts.'
  if (key.endsWith('-menu')) {
    const result = list
      .filter((r) =>
        g.channels.cache.get(r.channel)?.permissionsFor(m)?.has(P.ViewChannel),
      )
      .map(
        (r) =>
          '<#' +
          r.channel +
          '> • ' +
          r.style +
          (r.ping ? ' • member ping' : '') +
          (r.seconds ? ' • deletes after ' + r.seconds + 's' : ''),
      )
    if (kind === 'welcome') {
      if (!list.length) result.push('No public welcome channel set.')
      result.push('Welcome DMs: ' + (s.welcomeDM ? 'On' : 'Off'))
    }
    return lines(result, 'No ' + kind + ' channels set.')
  }
  if (key.endsWith('-view') || key.endsWith('-preview')) {
    const r = a.channel ? existing : list[0]
    if (!a.channel && !r && kind === 'welcome' && s.welcomeDM)
      return key.endsWith('-view')
        ? 'Private welcome only (no public channel)\n' + clean(s.welcomeDMText)
        : 'Private welcome preview (not sent)\n' +
          greetingText(s.welcomeDMText, g, m)
    check(r, 'No saved template. Set a channel first.')
    text(ctx, r.channel)
    if (key.endsWith('-view'))
      return 'Template in <#' + r.channel + '>\n' + clean(r.text)
    const [image, design] = await visuals(ctx.db, g.id, kind)
    const primary = r.channel === s[kind]
    const perms = ctx.ch.permissionsFor(g.members.me)
    const canAttach = perms?.has(P.AttachFiles)
    const canEmbed = perms?.has(P.EmbedLinks)
    const preview =
      (r.style === 'embed' && !canEmbed) ||
      (r.style === 'card' && !canAttach && !canEmbed)
        ? { ...r, style: 'text' }
        : r
    const payload = await greetingPayload(
      s,
      g,
      m,
      preview,
      true,
      canAttach && (kind === 'welcome' || primary) ? image : null,
      primary ? design : null,
    )
    return {
      text: payload.content,
      files: payload.files,
      embeds: payload.embeds,
      components: payload.components,
    }
  }
  if (key.startsWith('no')) {
    if (a.channel) {
      check(existing, 'No greeting in that channel.')
      text(ctx, a.channel)
    }
    const patch = {
      greetingRoutes: s.greetingRoutes.filter(
        (r) => r.kind !== kind || (a.channel && r.channel !== a.channel),
      ),
    }
    if (kind !== 'boosts' && (!a.channel || a.channel === s[kind]))
      patch[kind] = ''
    await update(ctx, patch)
    return (
      titles[kind] +
      ' posts disabled ' +
      (a.channel ? 'in <#' + a.channel + '>.' : 'in all channels.') +
      (kind === 'welcome' && s.welcomeDM
        ? ' DMs are still on; use /config welcome dm to disable them.'
        : '')
    )
  }
  check(a.channel, 'Choose a channel.')
  const dest = text(ctx, a.channel, P.ViewChannel)
  check(
    dest.permissionsFor(g.members.me)?.has(P.SendMessages),
    'Vamp needs Send Messages there.',
  )
  check(!a.pingable || ['on', 'off'].includes(a.pingable), 'Choose on or off.')
  check(existing || list.length < 5, 'Use up to five channels per event.')
  const route = {
    kind,
    channel: a.channel,
    text:
      a.text ||
      existing?.text ||
      s[kind + 'Text'] ||
      'Thank you, {user}, for supporting {server}!',
    style: a.style || existing?.style || s[kind + 'Style'] || 'embed',
    seconds: a.self_destruct ?? existing?.seconds ?? 0,
    ping:
      kind === 'welcome' &&
      (a.pingable ? a.pingable === 'on' : !!existing?.ping),
  }
  check(route.text.length <= 400, 'Use up to 400 characters.')
  const patch = {
    greetingRoutes: s.greetingRoutes.filter(
      (r) => r.kind !== kind || r.channel !== a.channel,
    ),
  }
  if (kind !== 'boosts' && (!s[kind] || s[kind] === a.channel)) {
    Object.assign(patch, primary(route))
    if (
      kind === 'welcome' &&
      s.welcomeDM &&
      [defaultWelcomeDM, s.welcomeText].includes(s.welcomeDMText)
    )
      patch.welcomeDMText = route.text
  } else patch.greetingRoutes.push(route)
  await update(ctx, patch)
  return (
    titles[kind] +
    ' saved for <#' +
    a.channel +
    '>. Use ' +
    s.prefix +
    kind +
    ' preview to test it without posting.'
  )
}
