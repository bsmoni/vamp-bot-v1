// One registry for both parsers. Nested paths have separate runtime permissions.
const mod = 'ModerateMembers',
  messages = 'ManageMessages',
  roles = 'ManageRoles',
  channels = 'ManageChannels',
  admin = 'ManageGuild',
  bans = 'BanMembers',
  nick = 'ManageNicknames',
  voice = 'MoveMembers',
  threads = 'ManageThreads'
const user = 'user:Member',
  reason = '?reason:Reason',
  channel = '?channel:Text channel (defaults to here)',
  role = 'role:Role',
  target = 'target:Member or role',
  duration = '?duration:Duration such as 30m, 2h or 1d',
  silent = '?silent:Skip the direct message',
  num = 'case_id:Case number',
  confirm = 'confirm:Type CONFIRM to proceed',
  msg = 'message:Message ID or link',
  thread = 'thread:Thread ID',
  dest = 'voice:Voice channel'
export const modSpecs = [],
  modGroups = {},
  modPaths = new Map(),
  modAliases = new Map()
function add(
  path,
  desc,
  perm,
  args = [],
  key = path.replaceAll(' ', '-'),
  prefixOnly = false,
) {
  modSpecs.push([key, desc, args, perm, true])
  modPaths.set(key, path)
  if (!prefixOnly && path.includes(' ')) {
    const [root, sub, leaf] = path.split(' ')
    const obj = (modGroups[root] ??= {})
    if (leaf) (obj[sub] ??= {})[leaf] = key
    else obj[sub] = key
  }
  if (prefixOnly) modAliases.set(path, key)
}
const prefix = (path, desc, perm, args, key) =>
  add(path, desc, perm, args, key, true)
const alias = (path, key) => modAliases.set(path, key)
for (const [key, desc] of [
  ['message', 'Review a recent deletion'],
  ['edit', 'Review the previous version of an edited message'],
  ['reaction', 'Review a removed reaction'],
])
  add('snipe ' + key, desc, messages)
add('kick', 'Remove a member from the server', 'KickMembers', [
  user,
  reason,
  silent,
])
add(
  'warn add',
  'Issue a warning and notify the member',
  mod,
  [user, reason, silent],
  'warn',
)
add('warn list', 'Review a member’s warnings', mod, [user], 'warnings')
add('ban', 'Ban a member or ID, optionally with an expiry', bans, [
  'user:Account to ban',
  reason,
  duration,
  '?type:normal, hard or soft',
  '?delete_messages/0/7:Days of history to delete',
  silent,
])
add(
  'purge chat',
  'Delete recent unpinned messages using optional filters',
  messages,
  [
    'count/1/100:Maximum messages',
    '?user:Author',
    '?type:Filter such as links, bots, images or files',
    '?message:Message ID or link',
    '?text:Message text to match',
  ],
  'purge',
)
add('purge reactions', 'Remove reactions on recent messages', messages, [
  'count/1/25:Messages to inspect',
  '?emoji:Only remove this emoji',
])
add('history', 'Review moderation cases for this server', messages, [
  '?user:Member',
  '?command:Action to filter by',
  '?page/1/1000:Page number',
])
add(
  'timeout add',
  'Apply a Discord timeout for up to 28 days',
  mod,
  [
    user,
    '?duration:Minutes or a duration such as 2h (default 10m)',
    reason,
    silent,
  ],
  'timeout',
)
add(
  'timeout remove',
  'End a Discord timeout',
  mod,
  [user, reason, silent],
  'untimeout',
)
add('timeout list', 'List active Discord timeouts', mod)
for (const [path, desc] of [
  ['mute', 'text'],
  ['mute image', 'image'],
  ['mute reaction', 'reaction'],
  ['jail', 'jail'],
]) {
  add(path + ' add', 'Apply a ' + desc + ' restriction', mod, [
    user,
    duration,
    reason,
    silent,
  ])
  add(path + ' remove', 'Remove a ' + desc + ' restriction', mod, [
    user,
    reason,
    silent,
  ])
  add(path + ' list', 'List active ' + desc + ' restrictions', mod)
}
add('mute setup', 'Configure moderation roles for this server', admin)
add(
  'unban user',
  'Lift a ban by user ID',
  bans,
  ['id:Account ID', reason],
  'unban',
)
add('unban all', 'Start a server-wide unban, excluding protected bans', bans, [
  confirm,
])
add('unban cancel', 'Cancel the active mass unban', bans)
for (const act of ['add', 'remove'])
  add(
    'lockdown ignore ' + act,
    act === 'add'
      ? 'Exclude a channel from bulk locks'
      : 'Allow bulk locks in a channel',
    roles,
    [channel],
  )
add('lockdown ignore list', 'View excluded channels', roles)
add(
  'lockdown channel',
  'Lock a text channel',
  roles,
  [channel, reason],
  'lockdown',
)
add(
  'lockdown unlock',
  'Restore the previous channel overwrite',
  roles,
  [channel, reason],
  'unlock',
)
add('lockdown all', 'Lock eligible text channels in this server', roles, [
  confirm,
])
add('lockdown unlockall', 'Restore only locks applied by Vamp', roles, [
  confirm,
])
add('lockdown role', 'Choose the default lockdown role', roles, [role])
add('lockdown clear', 'Reset the role or exclusions', roles, [
  '?setting:role, ignore or all',
])
add('case notes menu', 'View private notes for a member', messages, [user])
add('case notes add', 'Add a private note', messages, [user, 'text:Note'])
add('case notes remove', 'Remove one note by number', messages, [
  user,
  'note:Note number',
])
add('case proof menu', 'View evidence for a case', messages, [num])
add('case proof add', 'Attach a Discord message link to a case', messages, [
  num,
  'link:Message link from a visible server channel',
])
add('case proof remove', 'Remove evidence from a case', messages, [
  num,
  'proof:Evidence number',
])
add('case view', 'Review a case', messages, [num])
add('case reason', 'Update the reason on a case', messages, [
  num,
  'reason:New reason',
])
add(
  'case remove',
  'Remove a case record without reversing the action',
  messages,
  [num, confirm],
)
add('case removeall', 'Remove a member’s case records', messages, [
  user,
  confirm,
])
add('case recentbans', 'Review recent bans', bans)
add('rename', 'Change or reset a nickname', nick, [
  user,
  '?nickname:New nickname, or omit to reset',
])
add('forcenickname set', 'Keep a member’s nickname fixed', nick, [
  user,
  '?nickname:Defaults to the current nickname',
])
add('forcenickname remove', 'Stop enforcing a nickname', nick, [user])
add('forcenickname list', 'List enforced nicknames', nick)
add('drag', 'Move up to five members to a voice channel', voice, [
  user,
  '?voice:Defaults to your voice channel',
  ...['user2', 'user3', 'user4', 'user5'].map(
    (k) => '?' + k + ':Additional member',
  ),
])
for (const act of ['add', 'remove'])
  add(
    'channel thread ' + act,
    act === 'add'
      ? 'Add a member to a thread'
      : 'Remove a member from a thread',
    threads,
    [thread, user],
  )
add('channel thread rename', 'Change a thread name', threads, [
  thread,
  'name:New name',
])
for (const act of ['lock', 'unlock', 'watch'])
  add(
    'channel thread ' + act,
    act === 'watch'
      ? 'Watch or stop watching a thread for auto-archive'
      : act === 'lock'
        ? 'Lock and archive a thread'
        : 'Unlock and reopen a thread',
    threads,
    [thread],
  )
add('channel thread watchlist', 'List watched threads', threads)
add(
  'channel nuke now',
  'Permanently replace another text channel (owner only)',
  admin,
  [confirm, 'channel:Channel to replace'],
)
add(
  'channel nuke add',
  'Schedule recurring channel replacements (owner only)',
  admin,
  [
    'hours/24/720:Interval in hours',
    confirm,
    'channel:Channel to replace',
    '?text:Message to post in the replacement',
  ],
)
add(
  'channel nuke archive',
  'Toggle saving pinned text before replacement',
  admin,
  [channel],
)
add('channel nuke remove', 'Cancel a scheduled replacement', admin, [channel])
add('channel nuke view', 'View the replacement schedule and message', admin, [
  channel,
])
add('channel nuke list', 'List scheduled replacements', admin)
add('channel info', 'Inspect a visible text channel', messages, [channel])
add('channel topic', 'Set or clear a channel topic', channels, [
  'text:New topic or clear',
])
add(
  'channel slowmode',
  'Set slowmode in seconds or zero to disable',
  channels,
  ['seconds/0/21600:Seconds', channel],
  'slowmode',
)
add('channel revokefiles', 'Block or restore files and embedded links', roles, [
  '?setting:off to block, on to restore',
  '?target:Member or role, defaults to everyone',
  channel,
])
for (const act of ['hide', 'unhide'])
  add(
    'channel ' + act,
    act === 'hide'
      ? 'Hide a channel from a member or role'
      : 'Restore a previous visibility setting',
    roles,
    [target, channel],
  )
add('channel talk', 'Toggle a role’s ability to send messages', roles, [
  role,
  channel,
])
add(
  'channel copyperms',
  'Copy overwrites between text channels (owner only)',
  roles,
  ['channel:Source channel', 'destination:Destination channel', confirm],
)
add(
  'channel naughty',
  'Mark this channel as age-restricted for 30 seconds',
  channels,
  [confirm],
)
add('channel moveall', 'Move members from your voice channel', voice, [
  dest,
  confirm,
])
add('channel pin', 'Pin a message or the latest message', messages, [
  '?message:Message ID or link',
])
add('channel unpin', 'Unpin a message', messages, [msg])
add('channel firstmessage', 'Link to the oldest accessible message', messages, [
  channel,
])
add('channel poll', 'Create a timed yes or no poll', messages, [
  'minutes/1/1440:Duration in minutes',
  'question:Poll question',
])
add('channel quickpoll', 'Post a question with voting reactions', messages, [
  'question:Poll question',
])
const invoke = ['punishment:Action name', 'delivery:dm or channel']
add('invoke set', 'Save a custom moderation message', admin, [
  ...invoke,
  'text:Template using {user}, {reason} and {moderator}',
])
add('invoke clear', 'Remove a custom moderation message', admin, invoke)
add('invoke view', 'Preview the configured moderation message', admin, invoke)
prefix('clearwarnings', 'Clear a member’s active warnings', mod, [user])
prefix('security', 'Review the server protection settings', admin)
prefix('role', 'Toggle a safe role for a member', roles, [user, role])
prefix('setup', 'Configure the jail and private moderation log', admin)
alias('config setup', 'setup')
alias('setupmute', 'mute-setup')
alias('warn', 'warn')
alias('warnings', 'warnings')
alias('timeout', 'timeout')
alias('untimeout', 'untimeout')
alias('unban', 'unban')
alias('lockdown', 'lockdown')
alias('unlock', 'unlock')
alias('unlock all', 'lockdown-unlockall')
alias('lockdown ignore', 'lockdown-ignore-add')
for (const act of ['add', 'remove', 'list'])
  alias('lockdown ignore ' + act, 'lockdown-ignore-' + act)
alias('purge', 'purge')
alias('slowmode', 'slowmode')
alias('slowmode on', 'slowmode')
prefix('slowmode off', 'Disable slowmode', channels, [channel])
alias('jail', 'jail-add')
alias('unjail', 'jail-remove')
alias('jaillist', 'jail-list')
alias('mute', 'mute-add')
alias('unmute', 'mute-remove')
alias('imute', 'mute-image-add')
alias('iunmute', 'mute-image-remove')
alias('rmute', 'mute-reaction-add')
alias('runmute', 'mute-reaction-remove')
alias('forcenickname', 'forcenickname-set')
alias('unbanall', 'unban-all')
alias('unbanall cancel', 'unban-cancel')
alias('caselog', 'case-view')
alias('reason', 'case-reason')
alias('notes', 'case-notes-menu')
alias('history view', 'case-view')
alias('history remove', 'case-remove')
alias('history removeall', 'case-removeall')
alias('proof', 'case-proof-menu')
alias('proof list', 'case-proof-menu')
alias('remind add', 'remind')
alias('remind delete', 'remind-remove')
alias('remind list', 'reminders')
alias('remind cancel', 'remind-remove')
alias('proof view', 'case-proof-menu')
alias('proof set', 'case-proof-add')
alias('thread watch list', 'channel-thread-watchlist')
alias('forcenickname remove', 'forcenickname-remove')
alias('nuke now', 'channel-nuke-now')
alias('mute list', 'mute-list')
alias('restrictcommand', 'restrictcommand-list')
alias('stickyrole', 'stickyrole-list')
alias('nuke', 'channel-nuke-now')
alias('snipe', 'snipe-message')
for (const [key, path] of modPaths) {
  if (
    (path.startsWith('channel ') && path !== 'channel poll') ||
    path.startsWith('case notes ') ||
    path.startsWith('case proof ')
  )
    alias(path.replace(/^(channel|case) /, ''), key)
}
for (const filter of 'after webhooks between links humans endswith stickers mentions activity emoji startswith emotes upto embeds files images contains before bots'.split(
  ' ',
)) {
  const extra = {
    after: ['message:Message ID'],
    before: ['message:Message ID'],
    between: ['message:First ID', 'end:Last ID'],
    upto: ['message:Message link'],
    mentions: [user],
    endswith: ['text:Suffix'],
    startswith: ['text:Prefix'],
    contains: ['text:Text to match'],
  }
  prefix('purge ' + filter, 'Purge by ' + filter, messages, [
    'count/1/100:Maximum messages',
    ...(extra[filter] || []),
  ])
}
for (const value of ['on', 'off'])
  prefix('revokefiles ' + value, 'Set file permissions to ' + value, roles, [
    '?target:Member or role',
    channel,
  ])
prefix('modstats', 'Review a moderator’s case totals', messages, [
  '?user:Moderator',
])
prefix('moderationhistory', 'Review actions by a moderator', messages, [user])
prefix('notes clear', 'Clear private notes for a member', messages, [
  user,
  confirm,
])
prefix('tempban', 'Temporarily ban a user', bans, [
  user,
  'duration:Duration such as 1d',
  reason,
])
prefix(
  'softban',
  'Ban and immediately unban, removing one day of messages',
  bans,
  [user, reason],
)
prefix('hardban', 'Protect a ban against bulk unbans', bans, [user, reason])
prefix('hardban list', 'Review protected bans', bans)
prefix('ban purge', 'Set the default days of history to delete', bans, [
  'days/0/7:Days',
])
alias('ban recent', 'case-recentbans')
prefix('permissions', 'View channel permissions', messages, ['?user:Member'])
prefix('newmembers', 'Show recent joins', messages)
prefix('dump', 'List members with a role', roles, [role])
prefix('clearinvites', 'Remove the server’s active invites', admin, [confirm])
prefix('raid', 'Remove recent joins after confirmation', bans, [
  'minutes/1/60:Join window in minutes',
  confirm,
])
prefix('recentban', 'Ban a limited set of recent joins', bans, [
  'count/1/10:Count',
  confirm,
])
prefix('remind', 'Schedule a personal reminder', null, [
  'duration:Time such as 30m',
  'text:Reminder',
])
prefix('remind remove', 'Cancel a reminder', null, ['number:Reminder number'])
prefix('remind clear', 'Cancel all your reminders', null, [])
prefix('reminders', 'List your reminders', null)
prefix('temprole', 'Give a safe role for a limited time', roles, [
  user,
  role,
  'duration:Duration',
])
prefix('temprole list', 'List active temporary roles', roles)
for (const act of ['add', 'remove'])
  prefix('stickyrole ' + act, 'Manage a role on rejoin', roles, [user, role])
prefix('stickyrole list', 'Review sticky roles', roles)
for (const act of ['add', 'remove'])
  prefix(
    'restrictcommand ' + act,
    'Manage role restrictions on a command',
    admin,
    [role, 'command:Command path'],
  )
for (const act of ['list', 'reset'])
  prefix(
    'restrictcommand ' + act,
    'Manage command restrictions',
    admin,
    act === 'reset' ? [confirm] : [],
  )
for (const act of ['add', 'remove'])
  prefix('role ' + act, act + ' a safe member role', roles, [user, role])
for (const act of [
  'delete',
  'hoist',
  'mentionable',
  'restore',
  'edit',
  'color',
  'create',
  'icon',
  'topcolor',
  'color gradient',
  'humans',
  'humans remove',
  'bots',
  'bots remove',
  'has',
  'has remove',
  'cancel',
]) {
  const args = {
    restore: [user],
    create: ['name:Role name'],
    topcolor: ['color:Hex color'],
    edit: [role, 'name:Name'],
    color: [role, 'color:Hex color'],
    icon: [role, 'icon:Emoji'],
    'color gradient': [role, 'color:Hex color', 'second:Second hex color'],
    delete: [role, confirm],
    cancel: [],
  }[act] || [
    role,
    ...(act.startsWith('has') ? ['source:Source role'] : []),
    ...(act.match(/^(has|humans|bots)/) ? [confirm] : []),
  ]
  prefix('role ' + act, 'Manage safe roles: ' + act, roles, args)
}
prefix('stripstaff', 'Remove configured staff roles (owner only)', roles, [
  user,
  confirm,
])
prefix('staffrole', 'Toggle a staff role for stripstaff (owner only)', roles, [
  role,
])
prefix('modsettings', 'Review moderation settings', admin)
prefix(
  'archive',
  'Review pinned text preserved from a replaced channel',
  admin,
  ['id:Original channel ID'],
)
prefix(
  'modsettings snipe',
  'Enable or disable short-lived message recovery',
  admin,
  ['setting:on or off'],
)
export const modReserved = new Set(
  [...modAliases.keys()].map((k) => k.split(' ')[0]),
)
