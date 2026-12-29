import {
  autoGroup,
  greetingGroups,
  publisherGroup,
  onboardingSpecs,
  onboardingNames,
} from './onboarding-specs.js'
import {
  communitySpecs,
  communityGroups,
  communityNames,
} from './community-specs.js'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import {
  SlashCommandBuilder,
  PermissionFlagsBits as P,
  ApplicationIntegrationType,
  InteractionContextType,
} from 'discord.js'
import {
  modSpecs,
  modGroups,
  modAliases,
  modPaths,
  modReserved,
} from './mod-specs.js'
import { check, id, response } from './config.js'
import { voiceSpecs, voiceGroup, joinGroup } from './voice-commands.js'
const user = 'user:Member',
  name = 'name:Command name',
  text = 'text:Message'
const member = '?user:Member (defaults to you)'
const admin = 'ManageGuild'
export const commands = new Map()
function group(category, rows) {
  for (const [
    key,
    description,
    options = [],
    perm = null,
    privateReply = false,
  ] of rows) {
    const args = options.map((spec) => {
      let [opt, desc] = spec.split(':')
      const optional = opt.startsWith('?')
      opt = opt.replace(/^\?/, '')
      const [key, min, max] = opt.split('/')
      return {
        key,
        desc,
        optional,
        type: min
          ? 'Integer'
          : key === 'target'
            ? 'Mentionable'
            : ['channel', 'destination', 'voice'].includes(key)
              ? 'Channel'
              : ['user', 'member', 'user2', 'user3', 'user4', 'user5'].includes(
                    key,
                  )
                ? 'User'
                : ['role', 'source'].includes(key)
                  ? 'Role'
                  : key === 'silent'
                    ? 'Boolean'
                    : key === 'attachment'
                      ? 'Attachment'
                      : 'String',
        min: +min,
        max: +max,
      }
    })
    commands.set(key, { key, category, description, args, perm, privateReply })
  }
}
group('Server', [
  [
    'help',
    'Browse commands or look up one command',
    ['?command:Command name'],
    null,
    true,
  ],
  ['ping', 'Check bot latency'],
  ['botinfo', 'Show Vamp version, uptime and server count'],
  ['membercount', 'Show this server’s member count'],
  ['servericon', 'Show the server icon'],
  ['serverbanner', 'Show the server banner'],
  ['banner', 'Show a member’s profile banner', [member]],
  [
    'channelinfo',
    'Show information about a visible text channel',
    ['?channel:Text channel'],
  ],
  ['roleinfo', 'Show details about a server role', ['role:Role']],
  ['roles', 'Show the server’s roles'],
  ['serveravatar', 'Show a member’s server avatar', [member]],
  ['serverinfo', 'Show server details'],
  ['userinfo', 'Show member details', [member]],
  ['avatar', 'Show an avatar', [member]],
  ['invite', 'Get the public server invite'],
  ['dashboard', 'Open server settings'],
  [
    'style',
    'Set Premium embed color and signature',
    ['color:Hex color', 'footer:Signature'],
    admin,
    true,
  ],
  ['profile', 'Show your XP, balance and collectibles'],
  ['premium', 'Check personal and server Premium status', [], null, true],
  [
    'prefix',
    'Set the server prefix',
    ['?symbol:One to eight punctuation marks or reset'],
    admin,
    true,
  ],
  [
    'custom',
    'Create or update a custom reply',
    [name, 'reply:Response using {user}, {server} or {args}'],
    admin,
    true,
  ],
  ['uncustom', 'Delete a custom reply', [name], admin, true],
  ['customs', 'List server commands'],
  [
    'run',
    'Run a custom command',
    [name, '?args:Words to pass into the response'],
  ],
  ['embed', 'Send a formatted message', ['title:Short title', text], admin],
])
group('Moderation', modSpecs)
group('Community', [
  ...communitySpecs,
  [
    'giveaways-menu',
    'List active giveaways in visible channels',
    [],
    admin,
    true,
  ],
  [
    'giveaway-cancel',
    'Cancel a giveaway without selecting a winner',
    ['message:Giveaway message ID'],
    admin,
    true,
  ],
  ['suggest', 'Submit a suggestion for voting', [text]],
  ['poll', 'Start a yes or no poll', ['question:Question']],
  [
    'rolepanel',
    'Post a self-role button',
    ['role:Non-privileged role'],
    'ManageRoles',
  ],
  [
    'ticketpanel',
    'Post a dropdown using the default ticket route',
    ['?title:Panel title'],
    admin,
  ],
  ['ticket', 'Open a private support ticket', [], null, true],
  ['claim', 'Claim this support ticket', [], null, true],
  ['close', 'Archive and close this ticket', [], null, true],
  [
    'giveaway',
    'Run a giveaway',
    ['minutes/1/10080:Duration in minutes', 'prize:Prize'],
    admin,
  ],
  [
    'endgiveaway',
    'End a giveaway early',
    ['message:Giveaway message ID'],
    admin,
    true,
  ],
  [
    'reroll',
    'Draw a different winner',
    ['message:Giveaway message ID'],
    admin,
    true,
  ],
])
group('Progress', [
  ['rank', 'Show level and XP', [member]],
  ['leaderboard', 'Top ten members by XP'],
  ['balance', 'Show server coins', [member]],
  ['daily', 'Claim 100 coins every 24 hours'],
  ['work', 'Earn 25 coins each hour'],
  [
    'pay',
    'Send coins to another member',
    [user, 'amount/1/10000:Coins to send'],
  ],
  ['shop', 'Show collectible items'],
  ['buy', 'Buy an item', ['item:rose, fang or crown']],
  ['inventory', 'View your collectibles'],
])
group('Fun', [
  ['flip', 'Flip a coin'],
  ['roll', 'Roll a die', ['?sides/2/1000:Number of sides, default six']],
  ['choose', 'Pick a random option', ['choices:Separate choices with |']],
  ['8ball', 'Ask a question', ['question:Question']],
])
group('Voice', [
  ...voiceSpecs,
  ['vm-panel', 'Post room controls here', [], admin, true],
  [
    'room',
    'Manage your temporary voice room',
    ['action:lock, unlock, limit or rename', '?value:New limit or room name'],
    null,
    true,
  ],
  ['nowplaying', 'Show the current track'],
  ['tracks', 'List songs and artists in the music library'],
  [
    'play',
    'Play or queue a track',
    [
      'query:Song title, artist, filename or YouTube link matched to a library track',
    ],
  ],
  ['queue', 'View the music queue'],
  ['volume', 'View or change volume', ['?volume/0/100:Percentage']],
  ['queue-remove', 'Remove a queued track', ['position/1/30:Track number']],
  [
    'queue-move',
    'Move a queued track',
    ['position/1/30:Track number', 'new_position/1/30:New position'],
  ],
  ['queue-repeat', 'Set repeat mode', ['option:Off, Queue or Current Track']],
  ...['pause', 'resume', 'skip', 'stop'].map((k) => [
    k,
    k[0].toUpperCase() + k.slice(1) + ' playback',
  ]),
])
export const shortcuts = {
  announcement: 'announce',
  announcements: 'announce',
  autoroles: 'autorole',
  bday: 'birthday',
  tag: 'tags',
  setxp: 'levels-setxp',
  removexp: 'levels-removexp',
  setlevel: 'levels-setlevel',
  vm: 'voicemaster',
  alias: 'config-alias',
  guildinfo: 'serverinfo',
  memberinfo: 'userinfo',
  bot: 'botinfo',
  mc: 'membercount',
  coinflip: 'flip',
  q: 'queue',
  jtc: 'join-to-create',
  joincreate: 'join-to-create',
  clear: 'purge',
  av: 'avatar',
  ui: 'userinfo',
  si: 'serverinfo',
  lb: 'leaderboard',
  bal: 'balance',
  gstart: 'giveaway',
  gend: 'endgiveaway',
  greroll: 'reroll',
  np: 'nowplaying',
  lock: 'lockdown',
  open: 'ticket',
}
export const groups = {
  ...modGroups,
  moderation: {
    clearwarnings: 'clearwarnings',
    security: 'security',
    role: 'role',
    setup: 'setup',
    settings: 'modsettings',
    snipe: 'modsettings-snipe',
  },
  giveaways: {
    menu: 'giveaways-menu',
    cancel: 'giveaway-cancel',
    start: 'giveaways-start',
    end: 'endgiveaway',
    reroll: 'reroll',
  },
  ...communityGroups,
  eco: {
    daily: 'daily',
    work: 'work',
    shop: 'shop',
    balance: 'balance',
    pay: 'pay',
    buy: 'buy',
    inventory: 'inventory',
  },
  tickets: {
    open: 'ticket',
    claim: 'claim',
    close: 'close',
    panel: 'ticketpanel',
  },
  voicemaster: voiceGroup,
  'join-to-create': joinGroup,
  queue: {
    remove: 'queue-remove',
    move: 'queue-move',
    repeat: 'queue-repeat',
    view: 'queue',
    pause: 'pause',
    resume: 'resume',
    stop: 'stop',
  },
  autorole: autoGroup,
  automation: publisherGroup,
  config: {
    setup: 'setup',
    alias: { add: 'alias-add', remove: 'alias-remove', menu: 'alias-menu' },
    ...greetingGroups,
  },
  logs: { message: 'logs' },
}
group('Setup', [
  [
    'alias-add',
    'Add a shortcut to a built-in command',
    ['shortcut:Shortcut name', 'command:Command with optional argument slots'],
    admin,
    true,
  ],
  [
    'alias-remove',
    'Remove a server shortcut',
    ['shortcut:Shortcut name'],
    admin,
    true,
  ],
  ['alias-menu', 'List server shortcuts', [], admin, true],
  ...onboardingSpecs,
  [
    'logs',
    'Set a private event log channel',
    ['channel:Text channel'],
    admin,
    true,
  ],
])
const has = (o, k) => Object.hasOwn(o, k)
export function resolve(key, parts) {
  if (has(shortcuts, key)) key = shortcuts[key]
  if (
    key === 'mute' &&
    /^<@!?\d+>$|^\d{17,20}$/.test(parts[0] || '') &&
    /^\d+$/.test(parts[1] || '')
  )
    return { key: 'timeout' }
  for (let count = Math.min(2, parts.length); count >= 0; --count) {
    const path = [key, ...parts.slice(0, count)].join(' ').toLowerCase()
    const route = modAliases.get(path)
    if (
      route &&
      !(
        count === 0 &&
        has(groups, key) &&
        has(groups[key], parts[0]?.toLowerCase())
      )
    ) {
      parts.splice(0, count)
      return { key: route }
    }
  }
  if (
    ['reactionrole', 'buttonrole', 'dropdownrole', 'publisher'].includes(key)
  ) {
    parts.unshift(key)
    key = key === 'publisher' ? 'automation' : 'autorole'
  }
  if (key === 'autorole') {
    if (!parts.length) parts.push('menu')
    if (parts[0]?.toLowerCase() === 'reset') {
      parts.shift()
      return { key: 'autorole-reset' }
    }
    if (
      !has(autoGroup, parts[0]?.toLowerCase()) &&
      /^<@&\d+>$|^\d{17,20}$/.test(parts[0])
    )
      parts.unshift('add')
    if (parts[0]?.toLowerCase() === 'list') parts[0] = 'menu'
    if (
      has(autoGroup, parts[0]?.toLowerCase()) &&
      typeof autoGroup[parts[0].toLowerCase()] === 'object'
    ) {
      if (parts.length === 1) parts.push('menu')
      if (parts[1]?.toLowerCase() === 'list') parts[1] = 'menu'
    }
  }
  if (
    key === 'automation' &&
    parts[0]?.toLowerCase() === 'publisher' &&
    (!parts[1] || parts[1].toLowerCase() === 'list')
  )
    parts[1] = 'menu'
  if (
    key === 'welcome' &&
    ['card', 'text', 'embed'].includes(parts[0]?.toLowerCase())
  ) {
    const style = parts.shift()
    parts.splice(1, 0, style)
  }
  if (has(greetingGroups, key)) {
    if (!parts.length) parts.push('menu')
    if (parts[0]?.toLowerCase() === 'test') parts[0] = 'preview'
    if (parts[0]?.toLowerCase() === 'list') parts[0] = 'menu'
    if (has(greetingGroups[key], parts[0]?.toLowerCase())) {
      parts.unshift(key)
      key = 'config'
    }
  }
  if (key === 'starboard' || key === 'clownboard') {
    const sub = parts[0]?.toLowerCase()
    if (sub === 'set') parts[0] = 'config'
    if (sub === 'threshold') parts.splice(0, 1, 'config', '-')
    if (sub === 'emoji') parts.splice(0, 1, 'config', '-', '-', '-')
    if (['lock', 'unlock'].includes(sub))
      parts.splice(0, 1, 'config', '-', '-', sub === 'lock' ? 'off' : 'on')
    if (!parts.length) parts.push('config')
  }
  if (key === 'bumpreminder' && parts[0]?.toLowerCase() === 'channel')
    parts[0] = 'config'
  if (key === 'bumpreminder' && parts[0]?.toLowerCase() === 'message')
    parts.splice(0, 1, 'config', '-', '-', '-')
  if (key === 'levels' && !parts.length) return { key: 'rank' }
  if (
    key === 'levels' &&
    parts[0]?.toLowerCase() === 'leaderboard' &&
    parts.length === 1
  )
    parts.push('view')
  if (key === 'giveaways' && parts[0]?.toLowerCase() === 'list')
    parts[0] = 'menu'
  if (key === 'birthday' && !parts.length) parts.push('view')
  if (key === 'tags' && !parts.length) parts.push('menu')
  if (key === 'tags' && !has(groups.tags, parts[0]?.toLowerCase()))
    parts.unshift('use')
  if (key === 'suggest' && !has(groups.suggest, parts[0]?.toLowerCase()))
    return { key }
  if (key === 'config-alias') {
    key = 'config'
    parts.unshift('alias')
  }
  const group = groups[key]
  if (has(groups, key) && parts.length) parts[0] = parts[0].toLowerCase()
  if (has(groups, key) && has(group, parts[0])) {
    const sub = parts.shift()
    key = group[sub]

    if (typeof key === 'object') {
      if (parts.length) parts[0] = parts[0].toLowerCase()
      check(has(key, parts[0]), 'Choose ' + Object.keys(key).join(' or '))
      key = key[parts.shift()]
    }
  }
  if (has(groups, key) && !commands.has(key))
    check(false, 'Choose a subcommand: ' + Object.keys(groups[key]).join(', '))
  return { key }
}
function addOptions(b, args) {
  for (const a of args)
    b['add' + a.type + 'Option']((o) => {
      o.setName(a.key).setDescription(a.desc).setRequired(!a.optional)
      if (a.type === 'Integer') o.setMinValue(a.min).setMaxValue(a.max)
      if (a.key === 'setting' && a.desc === 'On or Off')
        o.addChoices({ name: 'On', value: 'on' }, { name: 'Off', value: 'off' })
      if (a.key === 'style')
        o.addChoices(
          ...['card', 'embed', 'text'].map((value) => ({ name: value, value })),
        )
      if (a.key === 'audience')
        o.addChoices(
          { name: 'Members', value: 'members' },
          { name: 'Bots', value: 'bots' },
        )
      if (['pingable', 'publish', 'preview'].includes(a.key))
        o.addChoices({ name: 'On', value: 'on' }, { name: 'Off', value: 'off' })
      if (a.type === 'Channel')
        o.addChannelTypes(
          a.key === 'voice' ? 2 : a.desc === 'Announcement channel' ? 5 : 0,
          ...(a.desc === 'Text or announcement channel' ? [5] : []),
        )
      if (a.type === 'String')
        o.setMaxLength(
          a.desc === 'Message with placeholders'
            ? 400
            : a.key === 'title' && a.desc === 'Heading for the embed'
              ? 150
              : a.key === 'reply'
                ? 1500
                : a.key === 'reason'
                  ? 300
                  : a.key === 'text'
                    ? 1500
                    : 300,
        )
      return o
    })
  return b
}
export function slash() {
  // These existing names stay available to moderators after the grouped rollout.
  const directModeration = new Set([
    'kick',
    'ban',
    'history',
    'rename',
    'drag',
    'warnings',
    'clearwarnings',
    'security',
    'unlock',
    'role',
    'slowmode',
    'untimeout',
  ])
  const groupedOnly = new Set([
    'alias-add',
    'alias-menu',
    'alias-remove',
    'noautorole',
    'nowelcome',
    'nogoodbye',
    'queue-remove',
    'queue-move',
    'queue-repeat',
    'giveaways-menu',
    'giveaway-cancel',
    'suggest',
    'rank',
    'leaderboard',
    'endgiveaway',
    'reroll',
    'logs',
    'autorole',
    'queue',
  ])
  const all = [...commands.values()]
    .filter(
      (c) =>
        !groupedOnly.has(c.key) &&
        (!onboardingNames.has(c.key) ||
          ['announce', 'welcome', 'goodbye'].includes(c.key)) &&
        (!communityNames.has(c.key) || c.key === 'confess') &&
        !c.key.startsWith('vm-') &&
        (!modPaths.has(c.key) || directModeration.has(c.key)),
    )
    .map((c) => {
      const b = new SlashCommandBuilder()
        .setName(c.key)
        .setDescription(c.description)
        .setContexts(InteractionContextType.Guild)
        .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
      if (c.perm) b.setDefaultMemberPermissions(P[c.perm])
      return addOptions(b, c.args).toJSON()
    })
  for (const [name, sub] of Object.entries(groups)) {
    const b = new SlashCommandBuilder()
      .setName(name)
      .setDescription('Vamp • ' + name)
      .setContexts(0)
      .setIntegrationTypes(0)
    const permissions = new Set(
      Object.values(sub)
        .flatMap((v) => (typeof v === 'string' ? [v] : Object.values(v)))
        .map((v) => commands.get(v).perm),
    )
    if (name === 'autorole')
      b.setDefaultMemberPermissions(P.ManageGuild | P.ManageRoles)
    else if (permissions.size === 1 && [...permissions][0])
      b.setDefaultMemberPermissions(P[[...permissions][0]])
    for (const [key, v] of Object.entries(sub)) {
      if (typeof v === 'object')
        b.addSubcommandGroup((g) => {
          g.setName(key).setDescription('Manage ' + key)
          for (const [n, k] of Object.entries(v))
            g.addSubcommand((t) =>
              addOptions(
                t.setName(n).setDescription(commands.get(k).description),
                commands.get(k).args,
              ),
            )
          return g
        })
      else
        b.addSubcommand((t) =>
          addOptions(
            t.setName(key).setDescription(commands.get(v).description),
            commands.get(v).args,
          ),
        )
    }
    all.push(b.toJSON())
  }
  return all
}
export function usage(c, p) {
  return (
    p +
    (
      modPaths.get(c.key) ||
      communityNames.get(c.key) ||
      onboardingNames.get(c.key) ||
      c.key
    )
      .replace(/^vm-/, 'voicemaster ')
      .replace(/^alias-/, 'config alias ')
      .replace(/^queue-/, 'queue ')
      .replace(/^giveaways-menu$/, 'giveaways menu')
      .replace(/^giveaway-cancel$/, 'giveaways cancel') +
    c.args
      .map(
        (a) =>
          ' ' + (a.optional ? '[' : '<') + a.key + (a.optional ? ']' : '>'),
      )
      .join('')
  )
}
export function parsePrefix(input, p) {
  if (!input.startsWith(p)) return null
  const [first, ...words] = input.slice(p.length).trim().split(/\s+/)
  if (!first) return null
  if (
    ['vm', 'voicemaster', 'jtc', 'join-to-create', 'joincreate'].includes(
      first.toLowerCase(),
    )
  ) {
    words[0] = words[0]?.toLowerCase() || 'menu'
  }
  if (first.toLowerCase() === 'prefix' && words[0]?.toLowerCase() === 'set')
    words.shift()
  const { key } = resolve(first.toLowerCase(), words),
    c = commands.get(key)
  if (!c) return { key, args: { args: words.join(' ') } }
  const args = {},
    list = c.args
  if (['welcome', 'goodbye', 'boosts'].includes(key)) {
    const channel = words.shift()
    if (channel) args.channel = channel.replace(/^<#(\d+)>$/, '$1')
    check(
      id.safeParse(args.channel).success,
      'Mention a channel or use its ID.',
    )
    if (['card', 'embed', 'text'].includes(words[0]?.toLowerCase()))
      args.style = words.shift().toLowerCase()
    if (/^\d{1,2}$/.test(words[0] || '')) {
      args.self_destruct = +words.shift()
      check(args.self_destruct <= 60, 'Use 0–60 seconds.')
    }
    if (key === 'welcome' && ['on', 'off'].includes(words[0]?.toLowerCase()))
      args.pingable = words.shift().toLowerCase()
    if (words.length) args.text = words.join(' ')
    check(!args.text || args.text.length <= 400, 'Use up to 400 characters.')
    return { key, args }
  }
  if (key === 'announce') {
    if (words[0]?.toLowerCase() === 'preview') {
      args.preview = 'on'
      words.shift()
    }
    if (words[0]?.toLowerCase() === 'publish') {
      args.publish = 'on'
      words.shift()
    }
    const dest = words.shift()?.replace(/^<#(\d+)>$/, '$1')
    check(id.safeParse(dest).success, 'Mention a channel or use its ID.')
    args.channel = dest
    const raw = words.join(' ').split(' | ')
    if (raw.length > 1) args.title = raw.shift()
    args.text = raw.join(' | ')
    check(
      args.text &&
        args.text.length <= 1500 &&
        (!args.title || args.title.length <= 150),
      'Use up to 1,500 characters and an optional title (150 characters).',
    )
    return { key, args }
  }
  if (
    key === 'auto-button-add' &&
    words[1]?.startsWith('<@&') &&
    !words[0]?.startsWith('<@&')
  )
    [words[0], words[1]] = [words[1], words[0]]
  if (key === 'auto-button-add' && words[1]?.startsWith('<#'))
    words.splice(1, 0, '-')
  if (key === 'confess') return { key, args }
  if (key === 'giveaways-start' && !/^\d+$/.test(words[1] || ''))
    words.splice(1, 0, '1')
  if (
    key === 'levels-reset' &&
    words[0] !== 'CONFIRM' &&
    words[1] === 'CONFIRM'
  )
    words.reverse()
  if (key === 'levels-roles' && words[1] === 'off') words.splice(1, 0, '-')
  if (
    [
      'starboard-config',
      'clownboard-config',
      'birthday-config',
      'confessions-config',
      'bumpreminder-config',
      'suggest-config',
    ].includes(key) &&
    ['on', 'off'].includes(words[0])
  )
    words.unshift('-')
  if (
    ['starboard-config', 'clownboard-config'].includes(key) &&
    ['on', 'off'].includes(words[1])
  )
    words.splice(1, 0, '-')
  if (key === 'levels-config' && /^\d+$/.test(words[0])) words.unshift('-')
  if (key === 'levels-config' && words[0]?.startsWith('<#'))
    words.unshift('-', '-')
  if (key === 'levels-config' && words[1]?.startsWith('<#'))
    words.splice(1, 0, '-')

  if (
    key === 'bumpreminder-config' &&
    words[1] &&
    !['on', 'off', '-'].includes(words[1])
  )
    words.splice(1, 0, '-')
  if (key === 'levels-roles' && words[0] === 'list') words.shift()
  if (c.category === 'Moderation') {
    if (list.some((a) => a.key === 'silent') && words.at(-1) === '--silent') {
      args.silent = true
      words.pop()
    }
    if (key === 'ban' && words[1] && /^\d+[mhdw]$/i.test(words[1]))
      args.duration = words.splice(1, 1)[0]
    if (key === 'timeout' && words[1] && !/^\d+[mhdw]?$/i.test(words[1]))
      words.splice(1, 0, '10m')
    if (key === 'timeout' && /^\d+$/.test(words[1] || '')) {
      check(
        +words[1] >= 1 && +words[1] <= 40320,
        'Timeout must be 1–40320 minutes.',
      )
      args.minutes = +words[1]
    }
    if (
      key === 'purge' &&
      words.length > 1 &&
      /^https:\/\/discord\.com\/channels\//.test(words[1])
    )
      args.message = words.splice(1, 1)[0]
    if (
      key === 'purge' &&
      !args.message &&
      words.length > 1 &&
      !/^<@!?\d+>$|^\d{17,20}$/.test(words[1])
    ) {
      args.text = words.splice(1).join(' ')
    }
    if (key === 'drag' && words.length > 1 && /^<@!?\d+>$/.test(words[1]))
      words.splice(1, 0, '-')

    if (
      key === 'history' &&
      words[0] &&
      !/^<@!?\d+>$|^\d{17,20}$/.test(words[0])
    )
      args.command = words.shift()
    if (
      ['mute-add', 'mute-reaction-add', 'mute-image-add', 'jail-add'].includes(
        key,
      ) &&
      words[1] &&
      !/^\d+[mhdw]$/i.test(words[1])
    )
      args.reason = words.splice(1).join(' ')
    if (
      ['lockdown', 'unlock'].includes(key) &&
      words[0] &&
      !/^<#\d+>$|^\d{17,20}$/.test(words[0])
    )
      args.reason = words.splice(0).join(' ')
    if (
      key === 'channel-revokefiles' &&
      words[0] &&
      !/^(on|off)$/i.test(words[0])
    )
      words.unshift('off')
  }
  for (const [i, a] of list.entries()) {
    // Prefix attachments are supplied by the message, not its text.
    if (Object.hasOwn(args, a.key) || ['Boolean', 'Attachment'].includes(a.type))
      continue
    const val =
      i === list.length - 1 ||
      list
        .slice(i + 1)
        .every((v) => v.type === 'Boolean' || Object.hasOwn(args, v.key)) ||
      (['reason', 'text'].includes(a.key) &&
        c.category === 'Moderation' &&
        key !== 'purge')
        ? words.splice(0).join(' ')
        : words.shift()
    if (val === '-' && a.optional && key !== 'prefix') continue
    if (!val) {
      check(a.optional, 'Use ' + usage(c, p))
      continue
    }
    if (a.type === 'Integer') {
      check(
        /^\d+$/.test(val) && +val >= a.min && +val <= a.max,
        a.key + ' must be ' + a.min + '–' + a.max,
      )
      args[a.key] = +val
    } else if (['User', 'Role', 'Channel', 'Mentionable'].includes(a.type)) {
      const v = val.replace(
        a.type === 'Mentionable'
          ? /^<@[!&]?(\d+)>$/
          : a.type === 'User'
            ? /^<@!?(\d+)>$/
            : a.type === 'Channel'
              ? /^<#(\d+)>$/
              : /^<@&(\d+)>$/,
        '$1',
      )
      check(id.safeParse(v).success, 'Mention a ' + a.key + ' or use its ID.')
      args[a.key] = v
    } else {
      check(
        val.length <= (['reply', 'text'].includes(a.key) ? 1500 : 300),
        'That argument is too long.',
      )
      args[a.key] = val
    }
  }
  check(!words.length, 'Use ' + usage(c, p))
  return { key, args }
}
export function parseSlash(i) {
  // Discord supplies an exact command path. Prefix shortcuts such as bare
  // "welcome" -> "welcome menu" must never rewrite a slash command.
  const group = i.options.getSubcommandGroup(false)
  const sub = i.options.getSubcommand(false)
  let key = i.commandName
  if (group || sub) {
    let branch = has(groups, key) ? groups[key] : null
    if (group) branch = branch && has(branch, group) ? branch[group] : null
    check(
      branch && typeof branch === 'object' && has(branch, sub),
      'Command is unavailable.',
    )
    key = branch[sub]
  } else check(!has(groups, key), 'Choose a subcommand.')
  const c = commands.get(key),
    args = {}
  check(c, 'Command is unavailable.')
  for (const a of c.args) {
    const v = i.options['get' + a.type]?.(a.key, !a.optional)
    check(
      a.optional || v != null,
      'Missing ' + a.key + '. Please reopen the command.',
    )
    if (v != null)
      args[a.key] = a.type === 'Attachment' ? v : typeof v === 'object' ? v.id : v
  }
  return { key: c.key, args }
}
export function validated(name, body) {
  const out = response.safeParse({ name: name.toLowerCase(), body })
  check(
    out.success,
    'Use a short command name and a reply of up to 1,500 characters.',
  )
  check(
    !commands.has(out.data.name) &&
      !has(groups, out.data.name) &&
      !has(shortcuts, out.data.name) &&
      !modReserved.has(out.data.name) &&
      !['publisher', 'reactionrole', 'buttonrole', 'dropdownrole'].includes(
        out.data.name,
      ) &&
      out.data.name !== 'config-alias',
    'That name is reserved by Vamp.',
  )
  return out.data
}
// Shared, non-executable replies. Edits here are validated before registration.
export const globalReplies = new Map()
const entries = z
  .array(
    z
      .object({
        name: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),
        description: z.string().trim().min(1).max(100),
        reply: z.string().trim().min(1).max(1500),
      })
      .strict(),
  )
  .parse(
    JSON.parse(
      readFileSync(new URL('./replies.json', import.meta.url), 'utf8'),
    ),
  )
for (const { name, description, reply } of entries) {
  validated(name, reply)
  globalReplies.set(name, reply)
  group('Replies', [[name, description, ['?args:Optional text']]])
}
check(
  slash().length <= 100,
  'Too many top-level commands. Remove a global reply first.',
)
