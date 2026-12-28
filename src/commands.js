import { readFileSync } from 'node:fs'
import { z } from 'zod'
import {
  SlashCommandBuilder,
  PermissionFlagsBits as P,
  ApplicationIntegrationType,
  InteractionContextType,
} from 'discord.js'
import { check, id, response } from './config.js'
import { voiceSpecs, voiceGroup, joinGroup } from './voice-commands.js'
const user = 'user:Member',
  reason = '?reason:Reason',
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
            : key === 'channel'
              ? 'Channel'
              : ['user', 'member'].includes(key)
                ? 'User'
                : key === 'role'
                  ? 'Role'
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
group('Moderation', [
  ['warn', 'Record a warning', [user, reason], 'ModerateMembers', true],
  ['warnings', 'Review recent warnings', [user], 'ModerateMembers', true],
  [
    'clearwarnings',
    'Clear warnings for one member',
    [user],
    'ModerateMembers',
    true,
  ],
  [
    'timeout',
    'Timeout a member',
    [user, 'minutes/1/40320:Minutes', reason],
    'ModerateMembers',
    true,
  ],
  ['untimeout', 'End a timeout', [user, reason], 'ModerateMembers', true],
  ['kick', 'Remove a member', [user, reason], 'KickMembers', true],
  ['ban', 'Ban a member', [user, reason], 'BanMembers', true],
  [
    'purge',
    'Delete recent messages in this channel',
    ['count/1/100:Messages to delete'],
    'ManageMessages',
    true,
  ],
  [
    'slowmode',
    'Set slowmode in this channel',
    ['seconds/0/21600:Seconds, or zero to disable'],
    'ManageChannels',
    true,
  ],
  [
    'unban',
    'Remove a ban by user ID',
    ['id:User ID', reason],
    'BanMembers',
    true,
  ],
  [
    'lockdown',
    'Block @everyone from sending in this channel',
    [],
    'ManageRoles',
    true,
  ],
  [
    'unlock',
    'Restore the channel’s previous @everyone send setting',
    [],
    'ManageRoles',
    true,
  ],
  [
    'role',
    'Toggle a safe role for a member',
    [user, 'role:Role'],
    'ManageRoles',
    true,
  ],
  ['security', 'View the server protection settings', [], admin, true],
])
group('Community', [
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
  mute: 'timeout',
  unmute: 'untimeout',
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
  giveaways: {
    menu: 'giveaways-menu',
    cancel: 'giveaway-cancel',
    start: 'giveaway',
    end: 'endgiveaway',
    reroll: 'reroll',
  },
  levels: { rank: 'rank', leaderboard: { view: 'leaderboard' } },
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
  autorole: { add: 'autorole', remove: 'noautorole' },
  config: {
    alias: { add: 'alias-add', remove: 'alias-remove', menu: 'alias-menu' },
    welcome: { add: 'welcome', remove: 'nowelcome' },
    goodbye: { add: 'goodbye', remove: 'nogoodbye' },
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
  [
    'autorole',
    'Assign a safe role to new members',
    ['role:Role'],
    'ManageRoles',
    true,
  ],
  ['noautorole', 'Stop automatic role assignment', [], admin, true],
  [
    'welcome',
    'Choose a welcome channel and optional message',
    ['channel:Text channel', '?text:Welcome message'],
    admin,
    true,
  ],
  ['nowelcome', 'Turn off welcome messages', [], admin, true],
  [
    'goodbye',
    'Choose a goodbye channel and optional message',
    ['channel:Text channel', '?text:Goodbye message'],
    admin,
    true,
  ],
  ['nogoodbye', 'Turn off goodbye messages', [], admin, true],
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
  if (key === 'config-alias') {
    key = 'config'
    parts.unshift('alias')
  }
  let group = groups[key],
    action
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
  return { key, action }
}
function specs(c, action) {
  if (!action) return c.args
  if (['lock', 'unlock'].includes(action)) return []
  return [
    action === 'limit'
      ? {
          key: 'value',
          type: 'Integer',
          desc: 'Room capacity (0–99)',
          min: 0,
          max: 99,
          optional: false,
        }
      : { ...c.args[1], optional: false },
  ]
}
function addOptions(b, args) {
  for (const a of args)
    b['add' + a.type + 'Option']((o) => {
      o.setName(a.key).setDescription(a.desc).setRequired(!a.optional)
      if (a.type === 'Integer') o.setMinValue(a.min).setMaxValue(a.max)
      if (a.key === 'setting')
        o.addChoices({ name: 'On', value: 'on' }, { name: 'Off', value: 'off' })
      if (a.type === 'Channel') o.addChannelTypes(0)
      if (a.type === 'String')
        o.setMaxLength(
          a.key === 'reply'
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
  const all = [...commands.values()]
    .filter((c) => !has(groups, c.key) && !c.key.startsWith('vm-'))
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
            specs(commands.get(v), v === 'room' ? key : null),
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
    c.key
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
  const { key, action } = resolve(first.toLowerCase(), words),
    c = commands.get(key)
  if (!c) return { key, args: { args: words.join(' ') } }
  const args = action ? { action } : {},
    list = specs(c, action)
  for (const [i, a] of list.entries()) {
    const val =
      i === list.length - 1 ? words.splice(0).join(' ') : words.shift()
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
    } else args[a.key] = val
  }
  check(!words.length, 'Use ' + usage(c, p))
  return { key, args }
}
export function parseSlash(i) {
  const parts = [
    i.options.getSubcommandGroup(false),
    i.options.getSubcommand(false),
  ].filter(Boolean)
  const { key, action } = resolve(i.commandName, parts),
    c = commands.get(key),
    args = action ? { action } : {}
  for (const a of specs(c, action)) {
    const v = i.options['get' + a.type](a.key, !a.optional)
    if (v != null) args[a.key] = typeof v === 'object' ? v.id : v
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
