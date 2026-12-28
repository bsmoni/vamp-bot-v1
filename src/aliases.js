import { parsePrefix, validated, commands, resolve } from './commands.js'
import { check } from './config.js'
import { transaction, audit } from './db.js'

// Resolve the target first; aliases never run arbitrary code or other aliases.
function templateFor(input, prefix) {
  let raw = input.trim()
  if (raw.startsWith(prefix)) raw = raw.slice(prefix.length)
  else raw = raw.replace(/^[/,]/, '')
  check(raw.length <= 200, 'Use a command of at most 200 characters.')
  const [head, ...parts] = raw.split(/\s+/)
  const target = resolve(head.toLowerCase(), parts).key
  check(
    commands.has(target) && !target.startsWith('alias-'),
    'Choose a built-in command, not another alias.',
  )
  return raw
}
export async function manageAlias({ db, g, m, st, key, args }) {
  if (key === 'alias-menu') {
    const { rows } = await db.query(
      'SELECT name,template FROM shortcuts WHERE guild=$1 ORDER BY name',
      [g.id],
    )
    return (
      rows
        .map((r) => st.s.prefix + r.name + ' → ' + r.template)
        .join('\n')
        .slice(0, 1800) || 'No server aliases yet.'
    )
  }
  const { name } = validated(args.shortcut, 'alias')
  const adding = key === 'alias-add'
  const raw = adding ? templateFor(args.command, st.s.prefix) : null
  await transaction(db, async (c) => {
    await c.query('SELECT id FROM guilds WHERE id=$1 FOR UPDATE', [g.id])
    if (adding) {
      check(
        !(
          await c.query('SELECT 1 FROM responses WHERE guild=$1 AND name=$2', [
            g.id,
            name,
          ])
        ).rowCount,
        'That name is already a custom command.',
      )
      const count = await c.query(
        'SELECT count(*)::int AS n FROM shortcuts WHERE guild=$1',
        [g.id],
      )
      check(
        count.rows[0].n < 50,
        'Remove an alias first. The limit is 50 per server.',
      )
      const result = await c.query(
        'INSERT INTO shortcuts(guild,name,template) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [g.id, name, raw],
      )
      check(result.rowCount, 'That shortcut already exists. Remove it first.')
    } else {
      const result = await c.query(
        'DELETE FROM shortcuts WHERE guild=$1 AND name=$2',
        [g.id, name],
      )
      check(result.rowCount, 'No such shortcut in this server.')
    }
    await audit(
      c,
      g.id,
      m.id,
      (adding ? 'Added' : 'Removed') + ' alias ' + name,
    )
  })
  return (adding ? 'Added ' : 'Removed ') + st.s.prefix + name
}
export async function expandAlias(db, gid, cmd) {
  const {
    rows: [r],
  } = await db.query(
    'SELECT template FROM shortcuts WHERE guild=$1 AND name=$2',
    [gid, cmd.key],
  )
  if (!r) return cmd
  const words = cmd.args.args.split(/\s+/)
  const slots = /\{(\d{1,2})\}/g
  const raw = slots.test(r.template)
    ? r.template.replace(slots, (_, n) => words[Number(n)] ?? '')
    : r.template + ' ' + cmd.args.args
  const expanded = parsePrefix(',' + raw, ',')
  check(
    commands.has(expanded?.key) && !expanded.key.startsWith('alias-'),
    'This shortcut is no longer available.',
  )
  return expanded
}
