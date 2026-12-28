import { PermissionFlagsBits as P } from 'discord.js'
import { check, id } from './config.js'
import { live, above, target, safeRole } from './permissions.js'
import { clean, log } from './common.js'
export async function moderate({ db, g, m, st, key, args: a, ch }) {
  const uid = a.user
  const reason = (a.reason || 'No reason supplied').slice(0, 300)
  const why = 'Vamp: ' + m.id + ' • ' + reason
  let action = key + ' ' + (uid || ch.id),
    result
  if (key === 'warnings') {
    const { rows } = await db.query(
      'SELECT reason,moderator,id FROM warnings WHERE guild=$1 AND uid=$2 ORDER BY id DESC LIMIT 10',
      [g.id, uid],
    )
    return (
      rows
        .map((v) => '#' + v.id + ' • ' + clean(v.reason) + ' — ' + v.moderator)
        .join('\n')
        .slice(0, 1850) || 'No warnings.'
    )
  }
  if (key === 'security')
    return ['spam', 'links', 'raid']
      .map((k) => k + ': ' + (st.s[k] ? 'on' : 'off'))
      .join('\n')
  if (key === 'unban') {
    check(id.safeParse(a.id).success, 'Enter a user ID.')
    await g.bans.remove(a.id, why)
    action = key + ' ' + a.id
  } else if (key === 'purge') {
    check(
      ch
        .permissionsFor(g.members.me)
        ?.has([P.ManageMessages, P.ReadMessageHistory]),
      'Give Vamp Manage Messages and Read Message History.',
    )
    const messages = await ch.messages.fetch({ limit: a.count })
    const eligible = messages.filter(
      (v) => !v.pinned && v.createdTimestamp > Date.now() - 1209500000,
    )
    const deleted = eligible.size
      ? (await ch.bulkDelete(eligible, true)).size
      : 0
    result = 'Deleted ' + deleted + ' recent unpinned messages.'
  } else if (key === 'slowmode') await ch.setRateLimitPerUser(a.seconds, why)
  else if (key === 'lockdown' || key === 'unlock') {
    const old = ch.permissionOverwrites.cache.get(g.id)
    const prior = old?.allow.has(P.SendMessages)
      ? true
      : old?.deny.has(P.SendMessages)
        ? false
        : null
    if (key === 'lockdown') {
      const r = await db.query(
        'INSERT INTO locks(guild,channel,previous) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [g.id, ch.id, prior],
      )
      check(r.rowCount, 'Already locked by Vamp.')
      try {
        await ch.permissionOverwrites.edit(g.id, { SendMessages: false })
      } catch (e) {
        await db.query('DELETE FROM locks WHERE guild=$1 AND channel=$2', [
          g.id,
          ch.id,
        ])
        throw e
      }
    } else {
      const r = await db.query(
        'SELECT previous FROM locks WHERE guild=$1 AND channel=$2',
        [g.id, ch.id],
      )
      check(
        r.rowCount && prior === false,
        'No active Vamp lock, or channel settings changed.',
      )
      await ch.permissionOverwrites.edit(g.id, {
        SendMessages: r.rows[0].previous,
      })
      await db.query('DELETE FROM locks WHERE guild=$1 AND channel=$2', [
        g.id,
        ch.id,
      ])
    }
  } else {
    const other = await live(g, uid)
    target(m, other)
    if (key === 'role') {
      const role = g.roles.cache.get(a.role)
      safeRole(g, role, m)
      if (other.roles.cache.has(role.id)) await other.roles.remove(role, why)
      else await other.roles.add(role, why)
      action += ' • ' + role.id
    } else if (key === 'warn')
      await db.query(
        'INSERT INTO warnings(guild,uid,moderator,reason) VALUES($1,$2,$3,$4)',
        [g.id, uid, m.id, reason],
      )
    else if (key === 'clearwarnings')
      await db.query('DELETE FROM warnings WHERE guild=$1 AND uid=$2', [
        g.id,
        uid,
      ])
    else if (key === 'kick') {
      check(other.kickable, 'Vamp cannot kick this member.')
      await other.kick(why)
    } else if (key === 'ban') {
      check(other.bannable, 'Vamp cannot ban this member.')
      await other.ban({ reason: why })
    } else if (key === 'timeout' || key === 'untimeout') {
      check(other.moderatable, 'Vamp cannot timeout this member.')
      await other.timeout(key === 'timeout' ? a.minutes * 60000 : null, why)
    } else check(false, 'Unknown action.')
  }
  await log(db, g, st.s, m.id, action + (a.reason ? ' • ' + reason : ''))
  return result || action + ' completed.'
}
