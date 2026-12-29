import { ChannelType as T, PermissionFlagsBits as P } from 'discord.js'
import { check, safe } from './config.js'
import { stop, players } from './music.js'
import { log, card, row, button, clean } from './common.js'
import { state } from './db.js'
import { live, staff, update, safeRole, above } from './permissions.js'
const busy = new Set()
async function exclusive(key, fn) {
  check(
    !busy.has(key),
    'Another voice change is in progress. Try again shortly.',
  )
  busy.add(key)
  try {
    return await fn()
  } finally {
    busy.delete(key)
  }
}
export function controls(s) {
  return {
    embeds: [
      card(
        s,
        'Voice controls',
        'Join the lobby to create a room. Use these buttons in your room, or try /voicemaster config for more controls.',
      ),
    ],
    components: [
      row(
        ...['lock', 'unlock', 'ghost', 'unghost'].map((k) =>
          button('vm-' + k, k[0].toUpperCase() + k.slice(1)),
        ),
      ),
      row(
        button('vm-claim', 'Claim'),
        button('vm-info', 'Info'),
        button('vm-config', 'Commands'),
      ),
    ],
    allowedMentions: safe,
  }
}
async function setup(ctx) {
  const { db, g, m, st, key, ch, conf } = ctx
  const s = st.s
  check(staff(m), 'Manage Server required.')
  if (key === 'vm-menu')
    return (
      'Join to Create: ' +
      (s.lobby ? '<#' + s.lobby + '>' : 'Not set') +
      '\nDefault: ' +
      clean(s.voiceName) +
      ' • ' +
      s.voiceRate +
      ' kbps • ' +
      (s.voiceLimit || 'Unlimited') +
      ' seats\nEdit voice settings: ' +
      (conf.dashboard || conf.base) +
      '/?server=' +
      g.id +
      '#voice'
    )
  check(
    m.permissions.has([P.ManageChannels, P.ManageRoles]),
    'You also need Manage Channels and Manage Roles.',
  )
  if (key === 'vm-panel') {
    await ch.send(controls(s))
    return 'Voice controls posted.'
  }
  const prior = (
    await db.query('SELECT * FROM voice_setup WHERE guild=$1', [g.id])
  ).rows[0]
  if (key === 'vm-reset') {
    check(ctx.args.confirm === 'RESET', 'Confirm with RESET.')
    const { rows } = await db.query(
      'SELECT channel FROM rooms WHERE guild=$1',
      [g.id],
    )
    check(
      rows.every((r) => !g.channels.cache.get(r.channel)?.members.size),
      'Wait until all temporary rooms are empty.',
    )
    for (const r of rows)
      await cleanRoom(db, g, g.channels.cache.get(r.channel))
    for (const k of ['lobby', 'interface', 'category']) {
      const c = g.channels.cache.get(prior?.[k])
      if (!c || c.members?.size || c.children?.cache.size) continue
      if (k === 'interface' && c.topic !== 'Vamp • Voice controls') continue
      await c.delete('Vamp VoiceMaster reset')
    }
    await update(ctx, {
      lobby: '',
      voiceName: "{user}'s room",
      voiceRate: 64,
      voiceLimit: 0,
      voicePanel: true,
      voiceRegion: 'auto',
    })
    await db.query('DELETE FROM voice_setup WHERE guild=$1', [g.id])
    return 'VoiceMaster disabled. Existing custom or occupied channels were not removed.'
  }
  check(
    !s.lobby && !prior,
    'Already configured. Use /voicemaster menu or reset first.',
  )
  const created = []
  try {
    const cat = await g.channels.create({
      name: 'Vamp Voice',
      type: T.GuildCategory,
    })
    created.push(cat)
    const panel = await g.channels.create({
      name: 'voice-controls',
      type: T.GuildText,
      parent: cat.id,
      topic: 'Vamp • Voice controls',
      permissionOverwrites: [
        { id: g.id, deny: [P.SendMessages] },
        {
          id: g.client.user.id,
          allow: [P.SendMessages, P.EmbedLinks, P.ViewChannel],
        },
      ],
    })
    created.push(panel)
    const lobby = await g.channels.create({
      name: 'Join to Create',
      type: T.GuildVoice,
      parent: cat.id,
    })
    created.push(lobby)
    await panel.send(controls(s))
    await db.query(
      'INSERT INTO voice_setup(guild,category,lobby,interface) VALUES($1,$2,$3,$4)',
      [g.id, cat.id, lobby.id, panel.id],
    )
    await update(ctx, { lobby: lobby.id })
    return (
      'Join <#' +
      lobby.id +
      '> to create a room. Controls: <#' +
      panel.id +
      '>.'
    )
  } catch (e) {
    await db.query('DELETE FROM voice_setup WHERE guild=$1', [g.id])
    for (const c of created.reverse())
      await c.delete('Incomplete VoiceMaster setup').catch(() => {})
    throw e
  }
}
async function ownerChange(db, g, c, r, member) {
  check(
    !member.user.bot && member.voice.channelId === c.id,
    'Choose a human in the room.',
  )
  const exists = await db.query(
    'SELECT 1 FROM rooms WHERE guild=$1 AND uid=$2',
    [g.id, member.id],
  )
  check(!exists.rowCount, 'That member already owns a room.')
  await c.permissionOverwrites.edit(member, {
    Connect: true,
    ViewChannel: true,
    Speak: true,
  })
  const changed = await db.query(
    'UPDATE rooms SET uid=$3 WHERE guild=$1 AND channel=$2 AND uid=$4 AND NOT EXISTS (SELECT 1 FROM rooms WHERE guild=$1 AND uid=$3)',
    [g.id, c.id, member.id, r.uid],
  )
  check(
    changed.rowCount,
    'That member already has a room or ownership changed.',
  )
  await c.permissionOverwrites.delete(r.uid).catch(() => {})
  return 'Room owner: <@' + member.id + '>.'
}
function restore(c, bit) {
  const o = c.parent?.permissionOverwrites?.cache.get(c.guild.id)
  return o?.allow.has(bit) ? true : o?.deny.has(bit) ? false : null
}
export async function room(ctx) {
  const { db, g, m, st, args, key } = ctx
  if (['vm-setup', 'vm-menu', 'vm-panel', 'vm-reset'].includes(key))
    return exclusive('setup' + g.id, () => setup(ctx))
  const c = m.voice?.channel
  check(c?.type === T.GuildVoice, 'Join a Vamp room first.')
  return exclusive(c.id, async () => {
    const {
      rows: [r],
    } = await db.query('SELECT * FROM rooms WHERE guild=$1 AND channel=$2', [
      g.id,
      c.id,
    ])
    check(r, 'This isn’t a temporary room.')
    const action =
      key === 'room'
        ? args.action.toLowerCase().replace('rename', 'name')
        : key.slice(3)
    const v = String(args.value ?? args.name ?? args.limit ?? '')
    if (action === 'info')
      return (
        'Owner: <@' +
        r.uid +
        '> • ' +
        c.members.size +
        '/' +
        (c.userLimit || '∞') +
        ' • ' +
        c.bitrate / 1000 +
        ' kbps\n' +
        clean(c.name)
      )
    if (action === 'claim') {
      check(!c.members.has(r.uid), 'The owner is still in this room.')
      return ownerChange(db, g, c, r, m)
    }
    check(r.uid === m.id, 'Only the room owner can do that.')
    if (action === 'config')
      return {
        text: 'Use /voicemaster name, limit, permit, reject, transfer, role, music, status or bitrate. Use the buttons for privacy.',
        components: controls(st.s).components,
      }
    if (action === 'transfer')
      return ownerChange(db, g, c, r, await live(g, args.member))
    if (action === 'name') {
      check(v.trim() && v.length <= 60, 'Choose a name up to 60 characters.')
      check(
        !r.renamed || Date.now() - r.renamed.getTime() >= 600000,
        'Rename once every 10 minutes.',
      )
      await c.setName(v)
      await db.query(
        'UPDATE rooms SET renamed=now() WHERE guild=$1 AND channel=$2',
        [g.id, c.id],
      )
    } else if (action === 'limit') {
      check(/^\d{1,2}$/.test(v), 'Choose 0–99.')
      await c.setUserLimit(+v)
    } else if (action === 'bitrate') {
      check(
        args.kbps >= 8 && args.kbps * 1000 <= g.maximumBitrate,
        'This server allows up to ' + g.maximumBitrate / 1000 + ' kbps.',
      )
      await c.setBitrate(args.kbps * 1000)
    } else if (action === 'status') {
      check(args.status.length <= 250, 'Use 250 characters or fewer.')
      await c.setStatus(args.status === 'clear' ? null : args.status)
    } else if (action === 'role') {
      check(m.permissions.has(P.ManageRoles), 'You need Manage Roles.')
      if (args.role) safeRole(g, g.roles.cache.get(args.role), m)
      await clearRoles(db, g, c.id)
      await db.query(
        'UPDATE rooms SET join_role=$3,role_author=$4 WHERE guild=$1 AND channel=$2',
        [g.id, c.id, args.role || null, m.id],
      )
      if (args.role)
        for (const participant of c.members.values())
          await grant(db, g, c, participant)
    } else if (['permit', 'reject'].includes(action)) {
      const role = g.roles.cache.get(args.target)
      const target = role || (await live(g, args.target))
      check(
        target.id !== g.id &&
          target.id !== m.id &&
          target.id !== g.client.user.id,
        'Choose another member or role.',
      )
      if (role)
        check(
          m.permissions.has(P.ManageRoles) && above(m, role) && !role.managed,
          'You need Manage Roles and a higher role.',
        )
      else
        check(
          !target.permissions.has(P.Administrator) && !target.user.bot,
          'Cannot change access for this member.',
        )
      const allow = action === 'permit'
      await c.permissionOverwrites.edit(target, {
        ViewChannel: allow,
        Connect: allow,
      })
      if (!role && !allow && target.voice.channelId === c.id)
        await target.voice.disconnect('Vamp room access removed')
    } else if (
      ['lock', 'unlock', 'ghost', 'unghost', 'music'].includes(action)
    ) {
      const bit =
        action === 'music'
          ? 'Speak'
          : action.endsWith('ghost')
            ? 'ViewChannel'
            : 'Connect'
      if (action === 'music')
        check(/^(on|off)$/i.test(args.setting), 'Use on or off.')
      const block =
        action === 'lock' ||
        action === 'ghost' ||
        args.setting?.toLowerCase() === 'on'
      const base = block ? false : restore(c, P[bit])
      for (const o of c.permissionOverwrites.cache.values()) {
        if (o.id === m.id || o.id === g.client.user.id || o.id === g.id)
          continue
        if (o.allow.has(P[bit]) && block)
          await c.permissionOverwrites.edit(o.id, { [bit]: null })
      }
      await c.permissionOverwrites.edit(g.id, { [bit]: base })
    } else check(false, 'Use /voicemaster config.')
    return 'Room updated.'
  })
}
async function grant(db, g, c, m) {
  if (m.user.bot) return
  const {
    rows: [r],
  } = await db.query(
    'SELECT join_role,role_author FROM rooms WHERE guild=$1 AND channel=$2',
    [g.id, c.id],
  )
  if (!r?.join_role || m.roles.cache.has(r.join_role)) return
  const role = g.roles.cache.get(r.join_role)
  safeRole(g, role, await live(g, r.role_author))
  if (m.voice.channelId !== c.id) return
  const rec = await db.query(
    'INSERT INTO voice_roles(guild,channel,uid,role) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [g.id, c.id, m.id, role.id],
  )
  if (rec.rowCount) await m.roles.add(role)
}
export async function clearRoles(db, g, cid, uid = null) {
  const { rows } = await db.query(
    'SELECT * FROM voice_roles WHERE guild=$1 AND channel=$2 AND ($3::text IS NULL OR uid=$3)',
    [g.id, cid, uid],
  )
  for (const r of rows) {
    const m = g.members.cache.get(r.uid)
    if (m?.roles.cache.has(r.role)) await m.roles.remove(r.role)
    await db.query(
      'DELETE FROM voice_roles WHERE guild=$1 AND channel=$2 AND uid=$3 AND role=$4',
      [g.id, cid, r.uid, r.role],
    )
  }
}
export async function cleanRoom(db, g, c) {
  if (!c || c.type !== T.GuildVoice || c.members.size) return
  if (
    (
      await db.query('SELECT 1 FROM rooms WHERE guild=$1 AND channel=$2', [
        g.id,
        c.id,
      ])
    ).rowCount &&
    !c.members.size
  ) {
    await clearRoles(db, g, c.id)
    if (c.members.size) return
    await c.delete('Empty temporary voice room')
    await db.query('DELETE FROM rooms WHERE guild=$1 AND channel=$2', [
      g.id,
      c.id,
    ])
  }
}
export async function onVoice(db, old, now) {
  if (old.channelId === now.channelId) return
  const g = now.guild,
    m = now.member
  if (
    old.channel &&
    players.get(g.id)?.room === old.channelId &&
    !old.channel.members.some((v) => !v.user.bot)
  )
    stop(g.id)
  if (old.channelId && m) await clearRoles(db, g, old.channelId, m.id)
  if (old.channel) await cleanRoom(db, g, old.channel)
  if (!m || m.user.bot || !now.channelId) return
  const { s } = await state(db, g.id)
  if (now.channel?.type !== T.GuildVoice) return
  if (s.lobby !== now.channelId) return grant(db, g, now.channel, m)
  return exclusive('join' + g.id + m.id, async () => {
    if (m.voice.channelId !== s.lobby) return
    const existing = (
      await db.query('SELECT channel FROM rooms WHERE guild=$1 AND uid=$2', [
        g.id,
        m.id,
      ])
    ).rows[0]
    if (existing && g.channels.cache.has(existing.channel))
      return m.voice.setChannel(existing.channel)
    if (existing)
      await db.query('DELETE FROM rooms WHERE guild=$1 AND uid=$2', [
        g.id,
        m.id,
      ])
    const parent = now.channel.parent
    const inherited =
      parent?.permissionOverwrites?.cache
        .filter((o) => o.id !== m.id && o.id !== g.client.user.id)
        .map((o) => ({
          id: o.id,
          type: o.type,
          allow: o.allow.bitfield,
          deny: o.deny.bitfield,
        })) || []
    const name = s.voiceName
      .replace(/\{user(?:\.display_name)?\}/g, () => m.displayName)
      .replace(/\{user\.name\}/g, () => m.user.username)
      .slice(0, 90)
    const c = await g.channels.create({
      name,
      type: T.GuildVoice,
      parent: parent?.id,
      userLimit: s.voiceLimit,
      bitrate: Math.min(s.voiceRate * 1000, g.maximumBitrate),
      rtcRegion: s.voiceRegion === 'auto' ? null : s.voiceRegion,
      permissionOverwrites: [
        ...inherited,
        { id: m.id, allow: [P.ViewChannel, P.Connect, P.Speak] },
        {
          id: g.client.user.id,
          allow: [
            P.ViewChannel,
            P.Connect,
            P.ManageChannels,
            P.MoveMembers,
            P.SendMessages,
            P.EmbedLinks,
          ],
        },
      ],
    })
    try {
      await db.query('INSERT INTO rooms(guild,uid,channel) VALUES($1,$2,$3)', [
        g.id,
        m.id,
        c.id,
      ])
      if (m.voice.channelId === s.lobby) await m.voice.setChannel(c)
      else return cleanRoom(db, g, c)
    } catch (e) {
      if (!c.members.size) await c.delete().catch(() => {})
      throw e
    }
    if (s.voicePanel) await c.send(controls(s)).catch(() => {})
    await log(db, g, s, m.id, 'Created temporary room ' + c.id)
  })
}
export async function recoverRooms(db, g) {
  const { rows } = await db.query('SELECT channel FROM rooms WHERE guild=$1', [
    g.id,
  ])
  for (const r of rows) {
    const c = g.channels.cache.get(r.channel)
    if (!c) {
      await clearRoles(db, g, r.channel)
      await db.query('DELETE FROM rooms WHERE guild=$1 AND channel=$2', [
        g.id,
        r.channel,
      ])
    } else if (!c.members.size) await cleanRoom(db, g, c)
  }
  const roles = await db.query(
    'SELECT channel,uid FROM voice_roles WHERE guild=$1',
    [g.id],
  )
  for (const r of roles.rows)
    if (g.members.cache.get(r.uid)?.voice.channelId !== r.channel)
      await clearRoles(db, g, r.channel, r.uid)
}
