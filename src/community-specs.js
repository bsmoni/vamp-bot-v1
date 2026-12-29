const admin = 'ManageGuild'
const channel = '?channel:Destination text channel'
const enabled = '?setting:On or Off'
const member = '?user:Member (defaults to you)'
const message = 'message:Suggestion message ID'
const reason = '?text:Public staff note'
const confirm = 'confirm:Type CONFIRM'
const number = 'number:Confession number or message ID'
export const communitySpecs = [
  ['confess', 'Open a private form for a server confession', [], null, true],
  [
    'confessions-config',
    'Configure anonymous posting in this server',
    [channel, enabled],
    admin,
    true,
  ],
  [
    'confessions-block',
    'Block a member or the author of a confession',
    ['target_id:Member mention, user ID or confession number'],
    admin,
    true,
  ],
  [
    'confessions-unblock',
    'Allow a blocked member to post again',
    ['target_id:Member mention, user ID or confession number'],
    admin,
    true,
  ],
  [
    'confessions-delete',
    'Delete a confession by number or message ID',
    [number],
    'ManageMessages',
    true,
  ],
  [
    'confessions-author',
    'Server owner only: identify a confession author privately',
    [number],
    admin,
    true,
  ],
  [
    'confessions-reset',
    'Disable confessions and reset the channel and block list',
    [confirm],
    admin,
    true,
  ],
  ...['starboard', 'clownboard'].map((k) => [
    k + '-config',
    'Configure the ' + k,
    [
      channel,
      '?threshold/1/100:Minimum reactions',
      enabled,
      '?emoji:Unicode emoji',
    ],
    admin,
    true,
  ]),
  [
    'bumpreminder-config',
    'Set a reminder for successful DISBOARD bumps',
    [
      channel,
      enabled,
      '?role:Optional reminder role',
      '?text:Reminder message',
    ],
    admin,
    true,
  ],
  ['birthday-view', 'Show a registered birthday', [member]],
  [
    'birthday-set',
    'Save your birthday in this server or remove it',
    ['date:MM-DD or remove'],
    null,
    true,
  ],
  [
    'birthday-list',
    'Show upcoming birthdays in this server',
    ['?page/1/1000:Page number'],
  ],
  [
    'birthday-config',
    'Configure birthday announcements in UTC',
    [channel, enabled],
    admin,
    true,
  ],
  ['tags-use', 'Show a saved tag', ['name:Tag name']],
  [
    'tags-add',
    'Save a reusable server response',
    ['name:Tag name', 'text:Tag content'],
    admin,
    true,
  ],
  ['tags-random', 'Show a random tag'],
  ['tags-search', 'Search for tags by name', ['query:Part of a tag name']],
  ['tags-remove', 'Delete a tag', ['name:Tag name'], admin, true],
  ['tags-menu', 'Browse this server’s tags', ['?page/1/1000:Page number']],
  [
    'suggest-config',
    'Configure the suggestion channel',
    [channel, enabled],
    admin,
    true,
  ],
  ...['reply', 'consider', 'reset', 'progress', 'deny', 'approve'].map((k) => [
    'suggest-' + k,
    'Update a suggestion: ' + k,
    [message, k === 'reply' ? 'text:Staff reply' : reason],
    admin,
    true,
  ]),
  [
    'giveaways-start',
    'Start a giveaway with one or more winners',
    [
      'duration:Duration e.g. 30m, 2h or 1d',
      'winners/1/20:Number of winners',
      'prize:Prize',
    ],
    admin,
    true,
  ],
  [
    'levels-roles',
    'List, add or remove level rewards',
    [
      '?level/1/100000:Required level',
      '?role:Safe reward role',
      '?setting:On or Off',
    ],
    'ManageRoles',
    true,
  ],
  [
    'levels-config',
    'Configure XP, announcements and exclusions',
    [
      enabled,
      '?rate/1/100:XP per minute',
      '?channel:Level-up channel',
      '?ignore:Channel ID or role ID to toggle for XP',
    ],
    admin,
    true,
  ],
  [
    'levels-sync',
    'Reapply earned roles to one member or a batch',
    ['?user:Member', '?page/1/10000:Batch of 25 members'],
    'ManageRoles',
    true,
  ],
  [
    'levels-messages',
    'Set the level-up message or turn it off',
    ['?text:Use {user}, {level}, {server}, {xp}, or off'],
    admin,
    true,
  ],
  [
    'levels-cleanup',
    'Clear XP for departed members in a batch',
    [confirm, '?page/1/10000:Batch of 25 accounts'],
    admin,
    true,
  ],
  [
    'levels-reset',
    'Reset one member’s XP or all server XP',
    [confirm, member],
    admin,
    true,
  ],
  [
    'levels-setxp',
    'Set a member’s XP',
    ['user:Member', 'xp/0/10000000:Total XP'],
    admin,
    true,
  ],
  [
    'levels-setlevel',
    'Set a member’s level',
    ['user:Member', 'level/1/100000:Level'],
    admin,
    true,
  ],
  [
    'levels-removexp',
    'Subtract XP without going below zero',
    ['user:Member', 'xp/1/10000000:XP to remove'],
    admin,
    true,
  ],
  [
    'levels-import',
    'Import up to 50 XP entries: ID=XP pairs separated by commas',
    [confirm, 'text:User ID=XP, user ID=XP'],
    admin,
    true,
  ],
]
export const communityGroups = {
  confessions: {
    config: 'confessions-config',
    block: 'confessions-block',
    unblock: 'confessions-unblock',
    delete: 'confessions-delete',
    author: 'confessions-author',
    reset: 'confessions-reset',
  },
  starboard: { config: 'starboard-config' },
  clownboard: { config: 'clownboard-config' },
  bumpreminder: { config: 'bumpreminder-config' },
  birthday: {
    view: 'birthday-view',
    set: 'birthday-set',
    list: 'birthday-list',
    config: 'birthday-config',
  },
  tags: {
    use: 'tags-use',
    add: 'tags-add',
    random: 'tags-random',
    search: 'tags-search',
    remove: 'tags-remove',
    menu: 'tags-menu',
  },
  suggest: {
    create: 'suggest',
    reply: 'suggest-reply',
    consider: 'suggest-consider',
    reset: 'suggest-reset',
    progress: 'suggest-progress',
    deny: 'suggest-deny',
    approve: 'suggest-approve',
    config: 'suggest-config',
  },
  levels: {
    rank: 'rank',
    leaderboard: { view: 'leaderboard' },
    roles: 'levels-roles',
    config: 'levels-config',
    sync: 'levels-sync',
    messages: 'levels-messages',
    cleanup: 'levels-cleanup',
    reset: 'levels-reset',
    setxp: 'levels-setxp',
    setlevel: 'levels-setlevel',
    removexp: 'levels-removexp',
    import: 'levels-import',
  },
}
export const communityNames = new Map(
  communitySpecs.map(([key]) => [key, key.replace('-', ' ')]),
)
communityNames.set('suggest', 'suggest create')
communityNames.set('rank', 'levels rank')
communityNames.set('leaderboard', 'levels leaderboard view')
communityNames.set('endgiveaway', 'giveaways end')
communityNames.set('reroll', 'giveaways reroll')
