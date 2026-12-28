const specs = {
  setup: ['Create a Join to Create lobby and control panel', 'ManageGuild'],
  menu: ['Show server settings and the dashboard link', 'ManageGuild'],
  config: ['Show controls for your room'],
  name: ['Rename your room', null, 'name:New room name'],
  limit: ['Set the maximum occupancy', null, 'limit/0/99:Zero means unlimited'],
  lock: ['Restrict new connections'],
  unlock: ['Restore normal connection access'],
  ghost: ['Hide the room from the channel list'],
  unghost: ['Restore visibility'],
  permit: [
    'Allow a member or role to access the room',
    null,
    'target:Member or role',
  ],
  reject: [
    'Deny a member or role access to the room',
    null,
    'target:Member or role',
  ],
  role: [
    'Give participants a temporary role, or omit to clear',
    'ManageRoles',
    '?role:Safe temporary role',
  ],
  claim: ['Claim a room after the owner leaves'],
  transfer: ['Transfer your room to a participant', null, 'member:New owner'],
  music: ['Let only the owner speak', null, 'setting:On or Off'],
  status: ['Set the voice channel status', null, 'status:New status or clear'],
  bitrate: ['Change audio bitrate', null, 'kbps/8/384:Bitrate in kbps'],
  info: ['Show the current room and its owner'],
  reset: [
    'Remove VoiceMaster setup and empty rooms',
    'ManageGuild',
    'confirm:Type RESET to confirm',
  ],
}
export const voiceSpecs = Object.entries(specs).map(
  ([name, [desc, perm, arg]]) => [
    'vm-' + name,
    desc,
    arg ? [arg] : [],
    perm,
    true,
  ],
)
export const voiceGroup = Object.fromEntries(
  Object.keys(specs).map((k) => [k, 'vm-' + k]),
)
export const joinGroup = {
  setup: 'vm-setup',
  menu: 'vm-menu',
  reset: 'vm-reset',
  config: 'vm-menu',
  panel: 'vm-panel',
}
export const vmButtons = [
  'lock',
  'unlock',
  'ghost',
  'unghost',
  'claim',
  'info',
  'config',
]
