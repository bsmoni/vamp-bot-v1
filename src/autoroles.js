import { PermissionFlagsBits as P } from 'discord.js'
import { safeRole, roleActor, update } from './permissions.js'
import { check } from './config.js'
import { audit, transaction } from './db.js'
import { lines, confirm, owner } from './mod-utils.js'
import { log, clean } from './common.js'
import { roleControls } from './role-controls.js'

export async function autoroles(ctx) {
  const { key, db, g, m, args: a, st } = ctx
  check(
    m.permissions.has(P.ManageGuild) &&
      ctx.ch.permissionsFor(m)?.has(P.ManageGuild),
    'Manage Server and Manage Roles are required.',
  )
  if (/^auto-(button|dropdown|reaction)-/.test(key)) return roleControls(ctx)
  const kind = key.startsWith('auto-sticky-')
    ? 'sticky'
    : (a.audience || 'members').toLowerCase()
  check(['members', 'bots', 'sticky'].includes(kind), 'Choose members or bots.')
  const primary = st.s.autorole
  if (key.endsWith('-menu')) {
    const { rows } = await db.query(
      "SELECT role,kind FROM auto_roles WHERE guild=$1 AND (kind='sticky')=$2 ORDER BY kind,role",
      [g.id, kind === 'sticky'],
    )
    if (primary && kind !== 'sticky')
      rows.unshift({ role: primary, kind: 'members' })
    return lines(
      rows.map(
        (r) =>
          r.kind +
          ' • <@&' +
          r.role +
          '> ' +
          clean(g.roles.cache.get(r.role)?.name || '(deleted)'),
      ),
      'No roles configured.',
    )
  }
  if (key === 'autorole-reset') {
    owner(ctx)
    confirm(ctx)
    await transaction(db, async (c) => {
      const result = await c.query(
        'UPDATE guilds SET settings=settings || \'{"autorole":""}\'::jsonb,auto_author=NULL,revision=revision+1 WHERE id=$1 AND revision=$2',
        [g.id, st.revision],
      )
      check(result.rowCount, 'Settings changed. Try again.')
      await c.query(
        "DELETE FROM auto_roles WHERE guild=$1 AND kind IN ('members','bots')",
        [g.id],
      )
      await audit(c, g.id, m.id, 'Cleared all join roles')
    })
    return 'All join roles cleared. Sticky roles and self-service panels are unchanged.'
  }
  const adding = key === 'autorole' || key === 'auto-sticky-add'
  if (adding) {
    safeRole(g, g.roles.cache.get(a.role), m)
    if (kind === 'members' && !primary) {
      await update(ctx, { autorole: a.role })
      return (
        'New members will receive <@&' +
        a.role +
        '>. This is the primary dashboard role.'
      )
    }
    check(kind !== 'members' || primary !== a.role, 'Already assigned on join.')
    await transaction(db, async (c) => {
      await c.query('SELECT id FROM guilds WHERE id=$1 FOR UPDATE', [g.id])
      const { rows } = await c.query(
        'SELECT count(*)::int AS n FROM auto_roles WHERE guild=$1 AND kind=$2',
        [g.id, kind],
      )
      check(
        rows[0].n + (kind === 'members' ? 1 : 0) < 10,
        'Maximum of 10 roles per category.',
      )
      const result = await c.query(
        'INSERT INTO auto_roles(guild,kind,role,actor) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [g.id, kind, a.role, m.id],
      )
      check(result.rowCount, 'This role is already configured.')
      await audit(c, g.id, m.id, 'Added ' + kind + ' role ' + a.role)
    })
    return 'Saved ' + kind + ' role <@&' + a.role + '>.'
  }
  if (kind === 'members' && primary && (!a.role || primary === a.role))
    await update(ctx, { autorole: '' })
  const diff = await db.query(
    'DELETE FROM auto_roles WHERE guild=$1 AND kind=$2 AND ($3::text IS NULL OR role=$3)',
    [g.id, kind, a.role || null],
  )
  check(
    diff.rowCount ||
      (kind === 'members' && primary && (!a.role || primary === a.role)),
    'No matching role configured.',
  )
  await audit(db, g.id, m.id, 'Removed ' + kind + ' role ' + (a.role || 'all'))
  return 'Role assignment stopped. Existing members keep their roles.'
}
export async function rememberRoles(db, m) {
  if (m.user.bot) return
  await db.query(
    "INSERT INTO auto_role_restore(guild,uid,role) SELECT guild,$2,role FROM auto_roles WHERE guild=$1 AND kind='sticky' AND role=ANY($3::text[]) ON CONFLICT(guild,uid,role) DO UPDATE SET recorded=now()",
    [m.guild.id, m.id, [...m.roles.cache.keys()]],
  )
}
export async function assignRoles(db, m, st) {
  const g = m.guild
  if (m.pending || m.id === g.client.user.id) return
  const kind = m.user.bot ? 'bots' : 'members'
  const { rows } = await db.query(
    "SELECT role,actor,kind FROM auto_roles a WHERE guild=$1 AND (kind=$2 OR (kind='sticky' AND $2='members' AND EXISTS(SELECT 1 FROM auto_role_restore b WHERE b.guild=a.guild AND b.uid=$3 AND b.role=a.role AND b.recorded>now()-interval '90 days')))",
    [g.id, kind, m.id],
  )
  if (kind === 'members' && st.s.autorole && st.auto_author)
    rows.unshift({ role: st.s.autorole, actor: st.auto_author, kind })
  let skipped = 0
  for (const r of rows) {
    if (m.roles.cache.has(r.role)) continue
    try {
      const role = g.roles.cache.get(r.role)
      await roleActor(g, role, r.actor)
      await m.roles.add(
        role,
        'Vamp • ' + (r.kind === 'sticky' ? 'Rejoin' : 'Join') + ' role',
      )
    } catch {
      skipped++
    }
  }
  if (kind === 'members')
    await db.query('DELETE FROM auto_role_restore WHERE guild=$1 AND uid=$2', [
      g.id,
      m.id,
    ])
  if (skipped)
    await log(
      db,
      g,
      st.s,
      m.id,
      skipped + ' autorole(s) skipped: check staff permissions and role order.',
    )
}
