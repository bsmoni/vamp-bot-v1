const admin = 'ManageGuild',
  roles = 'ManageRoles'
const channel = 'channel:Text channel'
const optionalChannel = '?channel:Text channel'
const role = 'role:Role'
const message = 'message:Message ID or Discord link'
const text = '?text:Message with placeholders'
const target = '?audience:Members or bots'
const spec = (key, description, args = [], perm = admin) => [
  key,
  description,
  args,
  perm,
  true,
]
const cfg = (kind) => ({
  add: kind,
  remove: 'no' + kind,
  menu: kind + '-menu',
  view: kind + '-view',
  preview: kind + '-preview',
  variables: kind + '-variables',
  ...(kind === 'welcome'
    ? { dm: 'welcome-dm', image: 'welcome-image', 'image-remove': 'welcome-image-remove' }
    : {}),
})
export const greetingGroups = {
  welcome: cfg('welcome'),
  goodbye: cfg('goodbye'),
  boosts: cfg('boosts'),
}
export const autoGroup = {
  add: 'autorole',
  remove: 'noautorole',
  menu: 'autorole-menu',
  stickyrole: {
    add: 'auto-sticky-add',
    remove: 'auto-sticky-remove',
    menu: 'auto-sticky-menu',
  },
  reactionrole: {
    add: 'auto-reaction-add',
    remove: 'auto-reaction-remove',
    menu: 'auto-reaction-menu',
  },
  buttonrole: {
    add: 'auto-button-add',
    remove: 'auto-button-remove',
    menu: 'auto-button-menu',
  },
  dropdownrole: {
    create: 'auto-dropdown-create',
    add: 'auto-dropdown-add',
    remove: 'auto-dropdown-remove',
    menu: 'auto-dropdown-menu',
  },
}
export const publisherGroup = {
  publisher: {
    add: 'publisher-add',
    remove: 'publisher-remove',
    menu: 'publisher-menu',
  },
}
export const onboardingSpecs = [
  spec('autorole', 'Assign a safe role on join', [role, target], roles),
  spec(
    'noautorole',
    'Remove a join role or clear all join roles',
    ['?role:Role to remove', target],
    roles,
  ),
  spec('autorole-menu', 'View join roles and their audiences', [], roles),
  spec(
    'autorole-reset',
    'Clear every join role in this server',
    ['confirm:Type CONFIRM'],
    roles,
  ),
  spec(
    'auto-sticky-add',
    'Restore this role for members who left with it',
    [role],
    roles,
  ),
  spec(
    'auto-sticky-remove',
    'Stop restoring this role on rejoin',
    [role],
    roles,
  ),
  spec('auto-sticky-menu', 'List roles that return on rejoin', [], roles),
  spec(
    'auto-reaction-add',
    'Add a reaction role to a message',
    [message, 'emoji:Unicode emoji', role, optionalChannel],
    roles,
  ),
  spec(
    'auto-reaction-remove',
    'Remove a reaction role from a message',
    [message, 'emoji:Unicode emoji', optionalChannel],
    roles,
  ),
  spec(
    'auto-reaction-menu',
    'List reaction roles in visible channels',
    [],
    roles,
  ),
  spec(
    'auto-button-add',
    'Create a Vamp role button or extend a button panel',
    [role, '?message:Existing Vamp button panel ID', optionalChannel],
    roles,
  ),
  spec(
    'auto-button-remove',
    'Remove a role button from a panel',
    [message, role],
    roles,
  ),
  spec('auto-button-menu', 'List button panels in visible channels', [], roles),
  spec(
    'auto-dropdown-create',
    'Post a role dropdown in a text channel',
    [channel, role],
    roles,
  ),
  spec(
    'auto-dropdown-add',
    'Add a role to a Vamp dropdown',
    [message, role],
    roles,
  ),
  spec(
    'auto-dropdown-remove',
    'Remove a role from a Vamp dropdown',
    [message, role],
    roles,
  ),
  spec(
    'auto-dropdown-menu',
    'List role dropdowns in visible channels',
    [],
    roles,
  ),
  ...Object.keys(greetingGroups).flatMap((k) => [
    spec(k, 'Set a ' + k + ' message for a channel', [
      channel,
      '?style:Message style',
      '?self_destruct/0/60:Seconds before deletion, 0 to keep',
      ...(k === 'welcome' ? ['?pingable:On or Off'] : []),
      text,
    ]),
    spec(
      'no' + k,
      'Turn off ' + k + ' messages in one channel or all channels',
      [optionalChannel],
    ),
    spec(k + '-menu', 'List ' + k + ' messages by channel'),
    spec(k + '-view', 'View the saved ' + k + ' template', [optionalChannel]),
    spec(
      k + '-preview',
      'Preview a ' + k + ' message without posting or pinging',
      [optionalChannel],
    ),
    spec(k + '-variables', 'List placeholders for ' + k + ' messages'),
  ]),
  spec('welcome-dm', 'Configure an optional private greeting', [
    'setting:On or Off',
    text,
  ]),
  spec('welcome-image', 'Save a custom welcome image or animated GIF', [
    'attachment:Upload PNG, JPEG, GIF or WebP (up to 4 MB)',
  ]),
  spec('welcome-image-remove', 'Restore the default welcome style'),
  spec('announce', 'Post an announcement without mass mentions', [
    'channel:Text or announcement channel',
    'text:Announcement body',
    '?title:Heading for the embed',
    '?publish:On or Off',
    '?preview:On or Off',
  ]),
  spec(
    'publisher-add',
    'Automatically publish staff posts in an announcement channel',
    ['channel:Announcement channel'],
  ),
  spec('publisher-remove', 'Stop publishing in an announcement channel', [
    'channel:Announcement channel',
  ]),
  spec('publisher-menu', 'View configured announcement channels'),
]
export const onboardingNames = new Map()
function collect(group, prefix = '') {
  for (const [name, v] of Object.entries(group)) {
    const path = prefix + name
    if (typeof v === 'string') onboardingNames.set(v, path)
    else collect(v, path + ' ')
  }
}
collect(autoGroup, 'autorole ')
collect(greetingGroups, 'config ')
collect(publisherGroup, 'automation ')
onboardingNames.set('autorole-reset', 'autorole reset')
onboardingNames.set('announce', 'announce')
