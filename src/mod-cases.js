import { PermissionFlagsBits as P } from 'discord.js'
import { check, safe, id } from './config.js'
import { transaction } from './db.js'
import { clean } from './common.js'
import {
  lines,
  number,
  confirm,
  owner,
  millis,
  configValue,
  saveValue,
  text,
  messageRef,
  link,
  modText,
  auditAction,
} from './mod-utils.js'
const punishments = new Set(
  'ban softban tempban hardban kick warn timeout untimeout jail unjail mute unmute imute iunmute rmute runmute unban'.split(
    ' ',
  ),
)
function template(input, values) {
  return input
    .replace(/\{(user|moderator|reason|server|case)\}/g, (_, k) =>
      clean(values[k]),
    )
    .slice(0, 1800)
}
export async function record(ctx, action, uid, other = null) {
  const { g, m, db, args: a } = ctx
  const reason = (a.reason || 'No reason supplied').slice(0, 300)
  const caseId = await transaction(db, async (c) => {
    if (action === 'warn')
      await c.query(
        'INSERT INTO warnings(guild,uid,moderator,reason) VALUES($1,$2,$3,$4)',
        [g.id, uid, m.id, reason],
      )
    const { rows } = await c.query(
      'INSERT INTO mod_cases(guild,uid,actor,action,reason) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [g.id, uid, m.id, action, reason],
    )
    return rows[0].id
  })
  await auditAction(
    ctx,
    'Case #' + caseId + ' • ' + action + ' • ' + uid + ' • ' + reason,
  )
  const values = {
    user: uid,
    moderator: m.id,
    reason,
    server: g.name,
    case: caseId,
  }
  const custom = await configValue(ctx, 'invoke:' + action + ':channel')
  if (other && !a.silent) {
    const dm = await configValue(ctx, 'invoke:' + action + ':dm')
    if (dm || action === 'warn') {
      const content = template(dm || 'Warning from {server}: {reason}', values)
      const sent = await other.send({ content, allowedMentions: safe }).then(
        () => true,
        () => false,
      )
      if (!sent)
        return (
          'Recorded case #' + caseId + '. The member could not receive a DM.'
        )
    }
  }
  return custom
    ? template(custom, values)
    : 'Case #' + caseId + ' • ' + action + ' • ' + uid
}
export async function invokes(ctx) {
  const { args: a, key } = ctx
  let action = a.punishment.toLowerCase().replaceAll(' ', '')
  action =
    {
      imagemute: 'imute',
      imageunmute: 'iunmute',
      reactionmute: 'rmute',
      reactionunmute: 'runmute',
    }[action] || action
  const dest = a.delivery.toLowerCase()
  check(
    punishments.has(action) && ['dm', 'channel'].includes(dest),
    'Use a punishment name and dm or channel.',
  )
  const name = 'invoke:' + action + ':' + dest
  if (key === 'invoke-view') {
    const raw = await configValue(ctx, name)
    return raw
      ? template(raw, {
          user: 'Example member',
          moderator: ctx.m.id,
          server: ctx.g.name,
          reason: 'Example reason',
          case: '1',
        })
      : 'No custom message.'
  }
  await saveValue(ctx, name, key === 'invoke-clear' ? null : a.text)
  await auditAction(ctx, key + ' ' + action + ' ' + dest)
  return 'Updated ' + action + ' ' + dest + ' message.'
}
const format = (r) =>
  '#' +
  r.id +
  ' • ' +
  r.action +
  ' • ' +
  r.uid +
  ' • ' +
  r.actor +
  ' • ' +
  modText(r.reason) +
  ' • <t:' +
  Math.floor(r.created / 1000) +
  ':d>'
export async function cases(ctx) {
  const { g, m, db, key, args: a } = ctx
  const params = [g.id]
  const query = (sql, ...args) => db.query(sql, [g.id, ...args])
  if (key === 'warnings') {
    const { rows } = await query(
      'SELECT id,moderator,reason FROM warnings WHERE guild=$1 AND uid=$2 ORDER BY id DESC LIMIT 10',
      a.user,
    )
    return lines(
      rows.map(
        (r) => '#' + r.id + ' • ' + modText(r.reason) + ' • ' + r.moderator,
      ),
      'No warnings.',
    )
  }
  if (
    key === 'history' ||
    key === 'moderationhistory' ||
    key === 'case-recentbans' ||
    key === 'modstats'
  ) {
    let where = 'guild=$1'
    if (key === 'modstats') {
      const { rows } = await query(
        'SELECT action,count(*) n FROM mod_cases WHERE guild=$1 AND actor=$2 GROUP BY action ORDER BY action',
        a.user || m.id,
      )
      return lines(rows.map((r) => r.action + ' • ' + r.n))
    }
    if (a.user)
      where +=
        ' AND ' +
        (key === 'moderationhistory' ? 'actor' : 'uid') +
        '=$' +
        params.push(a.user)
    if (a.command)
      where += ' AND action=$' + params.push(a.command.toLowerCase())
    if (key === 'case-recentbans')
      where += " AND action IN ('ban','hardban','tempban','softban')"
    const { rows } = await db.query(
      'SELECT * FROM mod_cases WHERE ' +
        where +
        ' ORDER BY id DESC LIMIT 10 OFFSET $' +
        params.push(((a.page || 1) - 1) * 10),
      params,
    )
    return lines(rows.map(format))
  }
  if (key.startsWith('case-notes-') || key === 'notes-clear') {
    if (key === 'case-notes-menu') {
      const { rows } = await query(
        'SELECT * FROM mod_notes WHERE guild=$1 AND uid=$2 ORDER BY id DESC LIMIT 10',
        a.user,
      )
      return lines(
        rows.map((r) => '#' + r.id + ' • ' + r.actor + ' • ' + modText(r.body)),
      )
    }
    if (key === 'case-notes-add') {
      const { rows } = await query(
        'INSERT INTO mod_notes(guild,uid,actor,body) VALUES($1,$2,$3,$4) RETURNING id',
        a.user,
        m.id,
        a.text.slice(0, 1500),
      )
      await auditAction(ctx, 'Added note #' + rows[0].id + ' for ' + a.user)
      return 'Note #' + rows[0].id + ' saved.'
    }
    const all = key === 'notes-clear'
    if (all) {
      owner(ctx)
      confirm(ctx)
    }
    const r = all
      ? await query('DELETE FROM mod_notes WHERE guild=$1 AND uid=$2', a.user)
      : await query(
          'DELETE FROM mod_notes WHERE guild=$1 AND uid=$2 AND id=$3 AND (actor=$4 OR $5)',
          a.user,
          number(a.note),
          m.id,
          g.ownerId === m.id,
        )
    check(r.rowCount, 'No matching note you can remove.')
    await auditAction(ctx, key + ' ' + a.user)
    return 'Removed ' + r.rowCount + ' notes.'
  }
  if (key === 'case-removeall') {
    confirm(ctx)
    owner(ctx)
    const result = await query(
      'DELETE FROM mod_cases WHERE guild=$1 AND uid=$2',
      a.user,
    )
    await auditAction(
      ctx,
      'Deleted ' + result.rowCount + ' case records for ' + a.user,
    )
    return (
      'Removed ' +
      result.rowCount +
      ' records. Discord actions were not reversed.'
    )
  }
  const cid = number(a.case_id)
  const row = (
    await query('SELECT * FROM mod_cases WHERE guild=$1 AND id=$2', cid)
  ).rows[0]
  check(row, 'No such case in this server.')
  if (key === 'case-view') return format(row)
  if (key === 'case-proof-menu') {
    const { rows } = await query(
      'SELECT * FROM mod_proof WHERE guild=$1 AND case_id=$2 ORDER BY id DESC LIMIT 20',
      cid,
    )
    return lines(
      rows
        .filter((r) =>
          g.channels.cache
            .get(r.channel)
            ?.permissionsFor(m)
            ?.has([P.ViewChannel, P.ReadMessageHistory]),
        )
        .map((r) => '#' + r.id + ' • ' + r.link),
    )
  }
  if (key === 'case-proof-add') {
    const ref = messageRef(g, a.link)
    const ch = text(ctx, ref.channel, P.ReadMessageHistory)
    await ch.messages.fetch(ref.id)
    const { rows } = await query(
      'INSERT INTO mod_proof(guild,case_id,actor,link,channel) VALUES($1,$2,$3,$4,$5) RETURNING id',
      cid,
      m.id,
      link(g, ch.id, ref.id),
      ch.id,
    )
    await auditAction(ctx, 'Added evidence #' + rows[0].id + ' to case #' + cid)
    return 'Evidence #' + rows[0].id + ' saved.'
  }
  if (key === 'case-proof-remove') {
    const r = await query(
      'DELETE FROM mod_proof WHERE guild=$1 AND case_id=$2 AND id=$3 AND (actor=$4 OR $5)',
      cid,
      number(a.proof),
      m.id,
      g.ownerId === m.id,
    )
    check(r.rowCount, 'No matching evidence you can remove.')
  } else if (key === 'case-reason') {
    check(
      row.actor === m.id || m.id === g.ownerId,
      'Only the original moderator or the owner can edit this case.',
    )
    await query(
      'UPDATE mod_cases SET reason=$3 WHERE guild=$1 AND id=$2',
      cid,
      a.reason.slice(0, 300),
    )
  } else if (key === 'case-remove') {
    owner(ctx)
    confirm(ctx)
    await query('DELETE FROM mod_cases WHERE guild=$1 AND id=$2', cid)
  } else check(false, 'Unknown case action.')
  await auditAction(ctx, key + ' #' + cid)
  return 'Updated case #' + cid + '. Discord actions were not reversed.'
}
export async function reminders(ctx) {
  const { g, m, db, args: a, key } = ctx
  const params = [g.id, m.id]
  if (key === 'reminders') {
    const { rows } = await db.query(
      'SELECT * FROM mod_reminders WHERE guild=$1 AND uid=$2 ORDER BY due LIMIT 10',
      params,
    )
    return lines(
      rows.map(
        (r) =>
          '#' +
          r.id +
          ' • <t:' +
          Math.floor(r.due / 1000) +
          ':R> • ' +
          modText(r.body),
      ),
    )
  }
  if (key === 'remind') {
    const due = new Date(Date.now() + millis(a.duration))
    const { rows } = await db.query(
      'INSERT INTO mod_reminders(guild,uid,body,due) SELECT $1,$2,$3,$4 WHERE (SELECT count(*) FROM mod_reminders WHERE guild=$1 AND uid=$2)<10 RETURNING id',
      [...params, a.text.slice(0, 1000), due],
    )
    check(rows.length, 'Remove a reminder first. Maximum 10.')
    return (
      'Reminder #' +
      rows[0].id +
      ' scheduled for <t:' +
      Math.floor(due / 1000) +
      ':R>.'
    )
  }
  if (key === 'remind-remove') params.push(number(a.number))
  const r = await db.query(
    'DELETE FROM mod_reminders WHERE guild=$1 AND uid=$2' +
      (params.length === 3 ? ' AND id=$3' : ''),
    params,
  )
  return 'Cancelled ' + r.rowCount + ' reminders.'
}
export async function deliverReminders(client, db) {
  const { rows } = await db.query(
    'DELETE FROM mod_reminders WHERE id IN (SELECT id FROM mod_reminders WHERE due<=now() ORDER BY due LIMIT 10) RETURNING *',
  )
  for (const r of rows) {
    const g = client.guilds.cache.get(r.guild)
    if (g && id.safeParse(r.uid).success)
      await g.members
        .fetch(r.uid)
        .then((u) =>
          u.send({
            content:
              'Reminder • ' +
              clean(g.name) +
              '\n' +
              clean(r.body).slice(0, 1500),
            allowedMentions: safe,
          }),
        )
        .catch(() => {})
  }
}
