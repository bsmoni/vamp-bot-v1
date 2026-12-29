import { PermissionFlagsBits as P } from 'discord.js'
import { check, safe } from './config.js'
import { card, clean, log } from './common.js'
import { update, textChannel } from './permissions.js'
import { text, lines } from './mod-utils.js'
import { welcomeImage } from './welcome-card.js'
import { loadWelcomeImage, saveWelcomeImage, removeWelcomeImage } from './welcome-upload.js'
const titles = {
  welcome: 'Welcome',
  goodbye: 'Goodbye',
  boosts: 'Thank you for boosting!',
}
const vars =
  '{user} • {user.mention} • {user.name} • {user.username} • {user.id} • {server} • {server.name} • {server.memberCount} • {server.member_count} • {server.id} • {server.boostCount} • {guild.name} • {guild.member_count}'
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
    .replace(/\{([\w.]+)\}/g, (s, key) =>
      Object.hasOwn(values, key) ? values[key] : s,
    )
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
export async function greetingPayload(s, g, m, route, preview = false, customImage = null) {
  const ping = route.kind === 'welcome' && route.ping && !preview
  const body = greetingText(route.text, g, m, ping)
  const allowedMentions = ping ? { ...safe, users: [m.id] } : safe
  if (route.kind === 'welcome' && customImage)
    return { content: body, files: [customImage], allowedMentions }
  if (route.style === 'text') return { content: body, allowedMentions }
  if (route.style === 'card') {
    const image = await welcomeImage(g, m, route.kind).catch(() => null)
    if (image) return { content: body, files: [image], allowedMentions }
  }
  const embed = card(s, titles[route.kind], body)
  return {
    embeds: [embed],
    allowedMentions,
    ...(ping && body.includes('<@' + m.id + '>')
      ? { content: '<@' + m.id + '>' }
      : {}),
  }
}
export async function greet(db, st, m, kind) {
  const g = m.guild,
    s = st.s
  if (m.user.bot) return
  const channels = routes(s, kind)
  const customImage =
    kind === 'welcome' && channels.length
      ? await loadWelcomeImage(db, g.id).catch(() => null)
      : null
  const jobs = channels.map(async (r) => {
    const c = g.channels.cache.get(r.channel)
    if (
      !textChannel(c) ||
      !c.permissionsFor(g.members.me)?.has([P.ViewChannel, P.SendMessages])
    )
      return
    if (kind !== 'goodbye' && !c.permissionsFor(m)?.has(P.ViewChannel)) return
    const payload = await greetingPayload(s, g, m, r, false, customImage)
    if (payload.files && !c.permissionsFor(g.members.me)?.has(P.AttachFiles)) {
      delete payload.files
    }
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
      m
        .send({
          content: greetingText(s.welcomeDMText, g, m),
          allowedMentions: safe,
        })
        .catch(() => null),
    )
  const results = await Promise.allSettled(jobs)
  if (results.some((x) => x.status === 'rejected'))
    await log(
      db,
      g,
      s,
      m.id,
      'A ' + kind + ' message failed. Check channel permissions.',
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
    return 'Custom welcome image saved for this server. Use ' + s.prefix +
      'welcome preview to see it. To remove it, use ' + s.prefix + 'welcome image-remove.'
  }
  if (key === 'welcome-image-remove') {
    await removeWelcomeImage(ctx.db, g.id)
    return 'Custom welcome image removed. Your saved welcome styles are restored.'
  }
  if (key === 'welcome-dm') {
    check(['on', 'off'].includes(a.setting), 'Use on or off.')
    await update(ctx, {
      welcomeDM: a.setting === 'on',
      ...(a.text ? { welcomeDMText: a.text } : {}),
    })
    return (
      'Welcome DMs ' +
      (a.setting === 'on'
        ? 'enabled. Members with closed DMs will be skipped.'
        : 'disabled.')
    )
  }
  if (key.endsWith('-variables')) return vars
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
    if (kind === 'welcome')
      result.push('Welcome DMs: ' + (s.welcomeDM ? 'On' : 'Off'))
    return lines(result, 'No ' + kind + ' channels set.')
  }
  if (key.endsWith('-view') || key.endsWith('-preview')) {
    const r = a.channel ? existing : list[0]
    check(r, 'No saved template. Set a channel first.')
    text(ctx, r.channel)
    if (key.endsWith('-view'))
      return 'Template in <#' + r.channel + '>\n' + clean(r.text)
    const customImage = kind === 'welcome' ? await loadWelcomeImage(ctx.db, g.id) : null
    const payload = await greetingPayload(s, g, m, r, true, customImage)
    return {
      text: payload.content,
      files: payload.files,
      embeds: payload.embeds,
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
    dest.permissionsFor(g.members.me)?.has([P.SendMessages, P.EmbedLinks]),
    'Vamp needs Send Messages and Embed Links.',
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
  const patch = {
    greetingRoutes: s.greetingRoutes.filter(
      (r) => r.kind !== kind || r.channel !== a.channel,
    ),
  }
  if (kind !== 'boosts' && (!s[kind] || s[kind] === a.channel))
    Object.assign(patch, primary(route))
  else patch.greetingRoutes.push(route)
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
