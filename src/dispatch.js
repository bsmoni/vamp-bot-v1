import { onboardingNames } from './onboarding-specs.js'
import { greetings } from './greetings.js'
import { autoroles } from './autoroles.js'
import { announcements } from './announcements.js'
import { community } from './community.js'
import { communityNames } from './community-specs.js'
import { manageAlias } from './aliases.js'
import { randomInt } from 'node:crypto'
import { PermissionFlagsBits as P } from 'discord.js'
import {
  commands,
  usage,
  validated,
  resolve,
  globalReplies,
} from './commands.js'
import { check, invite, prefix, safe, id } from './config.js'
import { live, update, authorize, textChannel } from './permissions.js'
import { customize, reward, shop, buy, sendCoins } from './db.js'
import { render, card, clean } from './common.js'
import { music } from './music.js'
import { room } from './voice.js'
import { panel, openTicket, manageTicket } from './tickets.js'
import { restrictions } from './mod-roles.js'
import { modPaths } from './mod-specs.js'
import { moderate } from './moderation.js'
import { startDraw, publish } from './draws.js'
import { storeLink, personal } from './subscription.js'
import { version } from 'node:process'
const pick = (values) => values[randomInt(values.length)]
const premiumKeys = ['style', 'profile', 'vm-ghost', 'vm-unghost']
export async function run(ctx) {
  const { db, g, m, key, args: a, ch, st, conf } = ctx
  const cmd = commands.get(key),
    s = st.s,
    uid = m.id,
    gid = g.id
  if (cmd) authorize(m, ch, cmd)
  if (cmd && cmd.category !== 'Moderation' && db?.query)
    await restrictions(ctx, resolve, commands)
  if (premiumKeys.includes(key))
    check(
      st.premium ||
        (key !== 'style' && (await personal(db, g.client, conf, uid))),
      'Premium command. Use /premium for details.',
    )
  if (globalReplies.has(key))
    return render(globalReplies.get(key), g, m, a.args)
  if (key === 'help') {
    if (a.command) {
      const category = a.command.toLowerCase().replace(/^[^a-z0-9]+/i, '')
      if (
        ['onboarding', 'welcome', 'autorole', 'announcements'].includes(
          category,
        )
      )
        return (
          'Welcome, roles and announcements • ' +
          s.prefix +
          'help <command> for usage\n' +
          [...onboardingNames.values()].join(' · ')
        )
      if (category === 'community')
        return (
          'Community • ' +
          s.prefix +
          'help <command> for usage\n' +
          [
            ...communityNames.values(),
            'giveaways menu',
            'giveaways cancel',
          ].join(' · ')
        )
      if (['moderation', 'mod', 'mod 2', 'mod 3'].includes(category)) {
        const names = [...modPaths.values()]
        const start = category === 'mod 3' ? 120 : category === 'mod 2' ? 60 : 0
        return (
          'Moderation • ' +
          (start / 60 + 1) +
          '/3 • ' +
          s.prefix +
          'help mod 2 or mod 3 for more\n' +
          names.slice(start, start + 60).join(' · ')
        )
      }
      const [word, ...rest] = a.command
        .replace(/^[^a-z0-9]+/i, '')
        .toLowerCase()
        .split(/\s+/)
      const c = commands.get(resolve(word, rest).key)
      check(c, 'No built-in command. Try /customs.')
      return (
        usage(c, s.prefix) +
        ' — ' +
        c.description +
        (c.perm ? ' • ' + c.perm : '') +
        (premiumKeys.includes(c.key) ? ' • Premium' : '')
      )
    }
    const sections = {}
    for (const c of commands.values()) {
      if (c.category === 'Moderation' || c.key.startsWith('vm-')) continue
      if (
        onboardingNames.has(c.key) &&
        !['announce', 'autorole', 'welcome', 'goodbye', 'boosts'].includes(
          c.key,
        )
      )
        continue
      if (communityNames.has(c.key) && c.key !== 'confess') continue
      ;(sections[c.category] ??= []).push(
        c.key + (premiumKeys.includes(c.key) ? '★' : ''),
      )
    }
    sections.Setup.push('automation publisher', 'help onboarding')
    sections.Community.push(
      'confessions',
      'birthday',
      'tags',
      'levels',
      'giveaways',
      'starboard',
      'clownboard',
      'bumpreminder',
    )
    return [
      'Use / or ' +
        s.prefix +
        ' • ★ Premium • ' +
        s.prefix +
        'help <command> for usage',
      ...Object.entries(sections).map(
        ([k, v]) => '**' + k + '**\n' + v.join(' · '),
      ),
      '**Moderation**\n' +
        s.prefix +
        'help mod • ' +
        s.prefix +
        'help mod 2 • ' +
        s.prefix +
        'help mod 3',
      '**VoiceMaster**\n' +
        s.prefix +
        'vm setup · menu · config · name · limit · lock · unlock · ghost★ · unghost★ · permit · reject · role · claim · transfer · music · status · bitrate · info · reset',
    ].join('\n')
  }
  if (key === 'ping') return 'Gateway: ' + g.client.ws.ping + ' ms'
  if (key === 'invite') return invite(conf.app)
  if (key === 'dashboard') return (conf.dashboard || conf.base) + '/?server=' + gid
  if (key === 'premium') {
    const paid = await personal(db, g.client, conf, uid)
    return [
      paid
        ? 'Your Premium works on every server with Vamp.'
        : 'Personal Premium: ' +
          (storeLink(conf.app, conf.sku) || 'Checkout is not configured.'),
      st.premium
        ? 'Server Premium is active.'
        : 'Manage Server required to activate server benefits.',
      'Dashboard: ' + (conf.dashboard || conf.base) + '/?server=' + gid + '#premium',
      'Invite: ' + invite(conf.app),
    ].join('\n')
  }
  if (key === 'botinfo')
    return (
      'Vamp V2 • ' +
      g.client.guilds.cache.size +
      ' servers • ' +
      Math.floor(g.client.uptime / 60000) +
      ' minutes online • Node ' +
      version
    )
  if (key === 'membercount')
    return clean(g.name) + ' • ' + g.memberCount + ' members'
  if (key === 'servericon' || key === 'serverbanner')
    return (
      (key === 'servericon'
        ? g.iconURL({ size: 1024 })
        : g.bannerURL({ size: 1024 })) || 'No server image set.'
    )
  if (key === 'banner' || key === 'serveravatar') {
    const target = a.user ? await live(g, a.user) : m
    if (key === 'serveravatar')
      return target.avatarURL({ size: 512 }) || 'No server-specific avatar set.'
    const user = await target.user.fetch(true)
    return user.bannerURL({ size: 1024 }) || 'No profile banner set.'
  }
  if (key === 'roles')
    return (
      g.roles.cache
        .filter((r) => r.id !== gid)
        .sort((a, b) => b.position - a.position)
        .map((r) => clean(r.name))
        .join(' • ')
        .slice(0, 1800) || 'No roles yet.'
    )
  if (key === 'roleinfo') {
    const role = g.roles.cache.get(a.role)
    check(role, 'Role not found.')
    return (
      clean(role.name) +
      ' • ' +
      role.id +
      ' • ' +
      role.hexColor +
      ' • Position ' +
      role.position
    )
  }
  if (key === 'channelinfo') {
    const c = a.channel ? g.channels.cache.get(a.channel) : ch
    check(
      textChannel(c) && c.permissionsFor(m)?.has(P.ViewChannel),
      'Choose a channel you can view.',
    )
    return (
      '#' +
      clean(c.name) +
      ' • ' +
      c.id +
      ' • Slowmode: ' +
      c.rateLimitPerUser +
      's'
    )
  }
  if (key === 'serverinfo')
    return clean(g.name) + ' • ' + g.memberCount + ' members • ' + gid
  if (['avatar', 'userinfo'].includes(key)) {
    const v = a.user ? await live(g, a.user) : m
    if (key === 'avatar') return v.displayAvatarURL({ size: 512 })
    return (
      clean(v.displayName) +
      ' • ' +
      v.id +
      '\nJoined <t:' +
      Math.floor(v.joinedTimestamp / 1000) +
      ':D>'
    )
  }
  if (key === 'prefix') {
    if (!a.symbol) return 'Prefix: ' + s.prefix
    if (a.symbol.toLowerCase() === 'reset') a.symbol = ','
    check(
      prefix.safeParse(a.symbol).success,
      'Choose up to eight punctuation marks: , ! . ? ~ $ % + ; : = -',
    )
    await update(ctx, { prefix: a.symbol })
    return 'Prefix set to ' + a.symbol
  }
  if (key === 'style') {
    await update(ctx, { color: a.color, footer: a.footer })
    return 'Updated the server’s embed style.'
  }
  if (key === 'custom' || key === 'uncustom') {
    const c = validated(a.name, a.reply || 'delete')
    await customize(db, gid, uid, c.name, key === 'custom' ? c.body : null)
    return key === 'custom'
      ? 'Saved ' + s.prefix + c.name
      : 'Removed ' + s.prefix + c.name
  }
  if (key === 'customs')
    return (
      (
        await db.query(
          'SELECT name FROM responses WHERE guild=$1 ORDER BY name',
          [gid],
        )
      ).rows
        .map((r) => s.prefix + r.name)
        .join(' · ')
        .slice(0, 1850) || 'No custom commands yet.'
    )
  if (!cmd || key === 'run') {
    const {
      rows: [r],
    } = await db.query(
      'SELECT body FROM responses WHERE guild=$1 AND name=$2',
      [gid, (a.name || key).toLowerCase()],
    )
    if (!r && !cmd) return null
    check(r, 'No custom command with that name.')
    return render(r.body, g, m, a.args)
  }
  if (key === 'embed') return { embeds: [card(s, a.title, a.text)] }
  if (key === 'poll') {
    const msg = await ch.send({
      embeds: [card(s, 'Poll', a.question)],
      allowedMentions: safe,
    })
    await msg.react('👍')
    await msg.react('👎')
    return 'Posted: ' + msg.url
  }
  if (key === 'giveaways-start' || key === 'giveaway') return startDraw(ctx)
  if (
    communityNames.has(key) &&
    !['rank', 'leaderboard', 'endgiveaway', 'reroll'].includes(key)
  )
    return community(ctx)
  if (['ticketpanel', 'rolepanel'].includes(key)) return panel(ctx)
  if (key === 'ticket') return openTicket(ctx)
  if (['claim', 'close'].includes(key)) return manageTicket(ctx)
  if (key === 'giveaways-menu') {
    const { rows } = await db.query(
      'SELECT message,channel,prize,ends,winner_count FROM draws WHERE guild=$1 AND NOT finalized AND ends>now() ORDER BY ends LIMIT 50',
      [gid],
    )
    return (
      rows
        .filter((r) =>
          g.channels.cache
            .get(r.channel)
            ?.permissionsFor(m)
            ?.has(P.ViewChannel),
        )
        .map(
          (r) =>
            clean(r.prize) +
            ' • ' +
            r.winner_count +
            ' winner(s)' +
            ' • ' +
            r.message +
            ' • <t:' +
            Math.floor(r.ends.getTime() / 1000) +
            ':R>',
        )
        .join('\n')
        .slice(0, 1850) || 'No active giveaways in visible channels.'
    )
  }
  if (['giveaway-cancel', 'endgiveaway', 'reroll'].includes(key)) {
    check(id.safeParse(a.message).success, 'Use the giveaway message ID.')
    const {
      rows: [draw],
    } = await db.query(
      'SELECT channel FROM draws WHERE guild=$1 AND message=$2',
      [gid, a.message],
    )
    check(
      draw &&
        g.channels.cache
          .get(draw.channel)
          ?.permissionsFor(m)
          ?.has(P.ViewChannel),
      'No accessible giveaway with that ID.',
    )
    return publish(
      db,
      g,
      s,
      a.message,
      { reroll: 'reroll', 'giveaway-cancel': 'cancel', endgiveaway: 'end' }[
        key
      ],
    )
  }
  if (cmd.category === 'Moderation') return moderate(ctx)
  if (key.startsWith('alias-')) return manageAlias(ctx)
  if (onboardingNames.has(key)) {
    if (key === 'announce' || key.startsWith('publisher-'))
      return announcements(ctx)
    if (key.includes('autorole') || key.startsWith('auto-'))
      return autoroles(ctx)
    return greetings(ctx)
  }
  if (key === 'logs') {
    await update(ctx, { log: a.channel })
    return 'Settings saved.'
  }
  if (key === 'room')
    check(
      ['lock', 'unlock', 'limit', 'rename'].includes(a.action.toLowerCase()),
      'Use /voicemaster config.',
    )
  if (key === 'room' || key.startsWith('vm-')) return room(ctx)
  if (cmd.category === 'Voice') return music(ctx)
  if (key === 'flip') return pick(['Heads', 'Tails'])
  if (key === 'roll') return 'Rolled ' + (randomInt(a.sides || 6) + 1)
  if (key === 'choose') {
    const choices = a.choices
      .split('|')
      .map((x) => x.trim())
      .filter(Boolean)
    check(choices.length > 1, 'Separate two or more choices with |.')
    return pick(choices)
  }
  if (key === '8ball')
    return pick([
      'Yes.',
      'Not today.',
      'Ask again later.',
      'The odds look good.',
      'Unlikely.',
    ])
  if (['daily', 'work'].includes(key)) {
    const total = await reward(db, gid, uid, key)
    check(
      total !== undefined,
      'Already claimed. Try again after ' +
        (key === 'daily' ? '24 hours.' : 'one hour.'),
    )
    return (
      'Earned ' + (key === 'daily' ? 100 : 25) + ' coins • Balance: ' + total
    )
  }
  if (key === 'pay') {
    check(!(await live(g, a.user)).user.bot, 'Choose a person.')
    await sendCoins(db, gid, uid, a.user, a.amount)
    return 'Sent ' + a.amount + ' coins to <@' + a.user + '>.'
  }
  if (key === 'shop')
    return Object.entries(shop)
      .map(([name, cost]) => name + ' • ' + cost + ' coins')
      .join('\n')
  if (key === 'buy') {
    await buy(db, gid, uid, a.item.toLowerCase())
    return 'Purchased ' + a.item + '.'
  }
  if (key === 'leaderboard') {
    const { rows } = await db.query(
      'SELECT uid,xp FROM accounts WHERE guild=$1 AND xp>0 ORDER BY xp DESC,uid LIMIT 10',
      [gid],
    )
    return (
      rows
        .map((r, i) => i + 1 + '. <@' + r.uid + '> • ' + r.xp + ' XP')
        .join('\n') || 'No XP yet.'
    )
  }
  const who = a.user ? await live(g, a.user) : m
  const account = (
    await db.query('SELECT coins,xp FROM accounts WHERE guild=$1 AND uid=$2', [
      gid,
      who.id,
    ])
  ).rows[0] || { coins: 0, xp: 0 }
  const rank =
    'Level ' + (1 + Math.floor(account.xp / 100)) + ' • ' + account.xp + ' XP'
  if (key === 'rank') return clean(who.displayName) + ' • ' + rank
  if (key === 'balance')
    return clean(who.displayName) + ' • ' + account.coins + ' coins'
  const { rows } = await db.query(
    'SELECT item,qty FROM inventory WHERE guild=$1 AND uid=$2',
    [gid, uid],
  )
  const items =
    rows.map((r) => r.item + ' × ' + r.qty).join(' · ') ||
    'No collectibles yet.'
  if (key === 'inventory') return items
  if (key === 'profile')
    return {
      embeds: [
        card(
          s,
          clean(m.displayName),
          rank + '\n' + account.coins + ' coins\n' + items,
        ).setThumbnail(m.displayAvatarURL()),
      ],
    }
  check(false, 'Unknown command.')
}
