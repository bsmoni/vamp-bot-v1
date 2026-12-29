import { PermissionFlagsBits as P, ChannelType as T } from 'discord.js'
import { check, id } from './config.js'
import { live, textChannel } from './permissions.js'
import {
  lines,
  member,
  requireBoth,
  text,
  configValue,
  saveValue,
  addEffect,
  effect,
  removeEffect,
  validRole,
  note,
  owner,
  confirm,
  modText,
  auditAction,
} from './mod-utils.js'

const permissionSets = {
  lockdown: [
    'SendMessages',
    'SendMessagesInThreads',
    'CreatePublicThreads',
    'CreatePrivateThreads',
  ],
  hide: ['ViewChannel'],
  talk: ['SendMessages'],
  files: ['AttachFiles', 'EmbedLinks'],
}
export async function overwrite(ctx, c, subject, kind, restore) {
  const { g, db } = ctx
  requireBoth(ctx, P.ManageRoles, c)
  const keys = permissionSets[kind]
  const old = c.permissionOverwrites.cache.get(subject.id)
  const previous = Object.fromEntries(
    keys.map((k) => [
      k,
      old?.allow.has(P[k]) ? true : old?.deny.has(P[k]) ? false : null,
    ]),
  )
  const args = [g.id, c.id, subject.id, kind]
  if (restore) {
    const saved = (
      await db.query(
        'SELECT previous FROM mod_overwrites WHERE guild=$1 AND channel=$2 AND subject=$3 AND kind=$4',
        args,
      )
    ).rows[0]
    if (!saved && kind === 'lockdown' && subject.id === g.id) {
      const legacy = (
        await db.query(
          'SELECT previous FROM locks WHERE guild=$1 AND channel=$2',
          args.slice(0, 2),
        )
      ).rows[0]
      check(legacy && previous.SendMessages === false, 'No active Vamp lock.')
      await c.permissionOverwrites.edit(
        subject,
        { SendMessages: legacy.previous },
        { reason: note(ctx) },
      )
      await db.query(
        'DELETE FROM locks WHERE guild=$1 AND channel=$2',
        args.slice(0, 2),
      )
      return
    }
    check(
      saved && keys.every((k) => previous[k] === false),
      'No matching restriction, or the channel was changed manually.',
    )
    await c.permissionOverwrites.edit(subject, saved.previous, {
      reason: note(ctx),
    })
    await db.query(
      'DELETE FROM mod_overwrites WHERE guild=$1 AND channel=$2 AND subject=$3 AND kind=$4',
      args,
    )
  } else {
    if (['lockdown', 'talk'].includes(kind)) {
      const conflict = await db.query(
        "SELECT 1 FROM mod_overwrites WHERE guild=$1 AND channel=$2 AND subject=$3 AND kind IN ('talk','lockdown')",
        args.slice(0, 3),
      )
      check(!conflict.rowCount, 'Remove the existing send restriction first.')
    }
    const r = await db.query(
      'INSERT INTO mod_overwrites(guild,channel,subject,kind,previous) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
      [...args, previous],
    )
    check(r.rowCount, 'Already restricted by Vamp.')
    try {
      await c.permissionOverwrites.edit(
        subject,
        Object.fromEntries(keys.map((k) => [k, false])),
        { reason: note(ctx) },
      )
    } catch (e) {
      await db.query(
        'DELETE FROM mod_overwrites WHERE guild=$1 AND channel=$2 AND subject=$3 AND kind=$4',
        args,
      )
      throw e
    }
  }
}
async function lockdown(ctx) {
  const { g, db, key, args: a, m } = ctx
  const ig = 'lock-ignore:'
  if (key === 'lockdown-ignore-list') {
    const { rows } = await db.query(
      "SELECT value FROM mod_config WHERE guild=$1 AND name LIKE 'lock-ignore:%'",
      [g.id],
    )
    return lines(
      rows
        .filter((r) =>
          g.channels.cache.get(r.value)?.permissionsFor(m)?.has(P.ViewChannel),
        )
        .map((r) => r.value),
    )
  }
  if (key === 'lockdown-ignore-add' || key === 'lockdown-ignore-remove') {
    const c = text(ctx, a.channel, P.ManageRoles)
    await saveValue(ctx, ig + c.id, key.endsWith('add') ? c.id : null)
    return 'Updated lockdown exclusions for ' + c.id
  }
  if (key === 'lockdown-clear' || key === 'lockdown-role') {
    if (key === 'lockdown-clear') {
      const setting = a.setting || 'all'
      check(
        ['all', 'role', 'ignore'].includes(setting),
        'Choose role, ignore or all.',
      )
      if (setting !== 'ignore') await saveValue(ctx, 'lock-role', null)
      if (setting !== 'role')
        await db.query(
          "DELETE FROM mod_config WHERE guild=$1 AND name LIKE 'lock-ignore:%'",
          [g.id],
        )
    } else
      await saveValue(
        ctx,
        'lock-role',
        validRole(ctx, g.roles.cache.get(a.role), true).id,
      )
    return 'Updated lockdown settings. Existing locks are unchanged.'
  }
  const restore = key === 'unlock' || key === 'lockdown-unlockall'
  const bulk = key === 'lockdown-all' || key === 'lockdown-unlockall'
  if (bulk) {
    owner(ctx)
    confirm(ctx)
  }
  const roleId = (await configValue(ctx, 'lock-role')) || g.id
  let list
  if (restore) {
    const { rows } = await db.query(
      "SELECT channel,subject FROM mod_overwrites WHERE guild=$1 AND kind='lockdown' UNION SELECT channel,guild FROM locks WHERE guild=$1",
      [g.id],
    )
    const matches = bulk
      ? rows
      : rows.filter((r) => r.channel === text(ctx, a.channel).id)
    list = matches.map((r) => [
      g.channels.cache.get(r.channel),
      g.roles.cache.get(r.subject),
    ])
  } else {
    const role = validRole(ctx, g.roles.cache.get(roleId), true)
    const channels = bulk
      ? [...g.channels.cache.values()].filter(textChannel)
      : [text(ctx, a.channel)]
    const excluded = bulk
      ? (
          await db.query(
            "SELECT value FROM mod_config WHERE guild=$1 AND name LIKE 'lock-ignore:%' UNION SELECT channel FROM tickets WHERE guild=$1",
            [g.id],
          )
        ).rows.map((r) => r.value)
      : []
    list = channels
      .filter(
        (c) =>
          !excluded.includes(c.id) &&
          c.id !== ctx.st.s.log &&
          (!bulk || c.id !== ctx.ch.id),
      )
      .map((c) => [c, role])
  }
  check(list.length, 'No eligible channels or active locks.')
  let done = 0
  for (const [c, role] of list) {
    try {
      check(textChannel(c), 'Channel unavailable.')
      validRole(ctx, role, true)
      await overwrite(ctx, c, role, 'lockdown', restore)
      done++
    } catch (e) {
      if (!bulk) throw e
    }
  }
  return (
    (restore ? 'Unlocked ' : 'Locked ') +
    done +
    ' of ' +
    list.length +
    ' channels. Role-specific grants can override @everyone.'
  )
}
async function threadAction(ctx) {
  const { g, m, db, key, args: a } = ctx
  const kind = 'watch'
  if (key === 'channel-thread-watchlist') {
    const { rows } = await db.query(
      "SELECT uid FROM mod_effects WHERE guild=$1 AND kind='watch'",
      [g.id],
    )
    return lines(
      rows
        .filter((r) =>
          g.channels.cache.get(r.uid)?.permissionsFor(m)?.has(P.ViewChannel),
        )
        .map((r) => r.uid),
    )
  }
  check(id.safeParse(a.thread).success, 'Use a thread ID.')
  const c = await g.channels.fetch(a.thread)
  check(
    c?.isThread() && c.guildId === g.id && c.parent,
    'Choose a thread in this server.',
  )
  requireBoth(ctx, P.ManageThreads, c.parent)
  requireBoth(ctx, P.ViewChannel, c)
  if (key === 'channel-thread-watch') {
    if (await effect(ctx, kind, c.id)) await removeEffect(ctx, kind, c.id)
    else await addEffect(ctx, kind, c.id)
    return 'Updated thread watch for ' + c.id
  }
  if (key === 'channel-thread-rename') {
    check(a.name.length <= 100, 'Maximum 100 characters.')
    await c.setName(a.name, note(ctx))
  } else if (key === 'channel-thread-lock' || key === 'channel-thread-unlock') {
    const locked = key === 'channel-thread-lock'
    await c.edit({ locked, archived: locked, reason: note(ctx) })
  } else {
    const user = await member(ctx)
    check(
      c.parent.permissionsFor(user)?.has(P.ViewChannel),
      'This member cannot view the parent channel.',
    )
    if (key === 'channel-thread-add') await c.members.add(user)
    else await c.members.remove(user)
  }
  return 'Updated thread ' + c.id
}
export async function channelAction(ctx) {
  const { g, m, db, args: a, key } = ctx
  if (key.startsWith('lockdown') || key === 'unlock') {
    const result = await lockdown(ctx)
    await auditAction(ctx, key + ' • ' + result)
    return result
  }
  if (key.startsWith('channel-thread-')) {
    const result = await threadAction(ctx)
    await auditAction(ctx, key + ' • ' + result)
    return result
  }
  const c = text(ctx, a.channel)
  if (key === 'channel-info')
    return (
      '#' +
      modText(c.name) +
      ' • ' +
      c.id +
      '\nSlowmode: ' +
      c.rateLimitPerUser +
      's • ' +
      (c.nsfw ? 'Age-restricted' : 'Standard') +
      '\n' +
      modText(c.topic || 'No topic')
    )
  if (
    ['channel-topic', 'slowmode', 'slowmode-off', 'channel-naughty'].includes(
      key,
    )
  ) {
    requireBoth(ctx, P.ManageChannels, c)
    if (key === 'channel-topic') {
      check(
        a.text?.length <= 1024,
        'A topic can contain up to 1024 characters.',
      )
      await c.setTopic(a.text === 'clear' ? null : a.text, note(ctx))
    } else if (key === 'channel-naughty') {
      owner(ctx)
      confirm(ctx)
      check(!c.nsfw, 'This channel is already marked age-restricted.')
      const e = await addEffect(
        ctx,
        'nsfw',
        c.id,
        '',
        new Date(Date.now() + 30000),
      )
      check(e.rowCount, 'Already scheduled.')
      try {
        await c.setNSFW(true, note(ctx))
      } catch (e) {
        await removeEffect(ctx, 'nsfw', c.id)
        throw e
      }
    } else await c.setRateLimitPerUser(a.seconds || 0, note(ctx))
  } else if (key === 'channel-copyperms') {
    owner(ctx)
    confirm(ctx)
    const to = text(ctx, a.destination, P.ManageRoles)
    requireBoth(ctx, P.ManageRoles, c)
    check(
      c.id !== to.id && to.id !== ctx.st.s.log && to.id !== ctx.ch.id,
      'Choose a separate non-log destination.',
    )
    check(
      !to.permissionOverwrites.cache.some((p) => p.type === 1) &&
        !c.permissionOverwrites.cache.some((p) => p.type === 1),
      'Cannot copy member-specific overwrites.',
    )
    const active = await db.query(
      'SELECT 1 FROM mod_overwrites WHERE guild=$1 AND channel=$2',
      [g.id, to.id],
    )
    check(
      !active.rowCount,
      'Remove active restrictions on the destination first.',
    )
    for (const o of c.permissionOverwrites.cache.values())
      validRole(ctx, g.roles.cache.get(o.id), true)
    await to.permissionOverwrites.set(
      c.permissionOverwrites.cache.map((o) => ({
        id: o.id,
        type: o.type,
        allow: o.allow,
        deny: o.deny,
      })),
      note(ctx),
    )
  } else {
    const sid = a.target || a.role || g.id
    const role = g.roles.cache.get(sid)
    const subject = role ? validRole(ctx, role, true) : await member(ctx, sid)
    check(
      c.id !== ctx.st.s.log &&
        (!role || !m.roles.cache.has(sid) || m.id === g.ownerId),
      'Do not restrict your own role or the log channel.',
    )
    const kind = ['channel-hide', 'channel-unhide'].includes(key)
      ? 'hide'
      : key === 'channel-talk'
        ? 'talk'
        : 'files'
    const setting =
      key === 'revokefiles-on'
        ? 'on'
        : key === 'revokefiles-off'
          ? 'off'
          : a.setting
    check(!setting || ['on', 'off'].includes(setting), 'Choose on or off.')
    const restore =
      key === 'channel-unhide' ||
      setting === 'on' ||
      (!setting &&
        kind !== 'hide' &&
        (
          await db.query(
            'SELECT 1 FROM mod_overwrites WHERE guild=$1 AND channel=$2 AND subject=$3 AND kind=$4',
            [g.id, c.id, sid, kind],
          )
        ).rowCount)
    await overwrite(ctx, c, subject, kind, restore)
  }
  await auditAction(ctx, key + ' • ' + c.id)
  return 'Updated ' + c.id + '.'
}
export async function threadUpdated(db, old, c) {
  if (old.archived || !c.archived || c.locked || c.type === T.PrivateThread)
    return
  const row = await effect({ db, g: c.guild }, 'watch', c.id)
  if (!row) return
  const actor = await live(c.guild, row.actor)
  requireBoth({ g: c.guild, m: actor }, P.ManageThreads, c.parent)
  await c.setArchived(false, 'Vamp thread watch')
}
