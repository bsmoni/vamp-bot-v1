import {
  StringSelectMenuBuilder,
  ButtonStyle,
  PermissionFlagsBits as P,
} from 'discord.js'
import { check, safe, id } from './config.js'
import { button, row, card } from './common.js'
import { audit, transaction } from './db.js'
import { messageRef, text, lines } from './mod-utils.js'
import { safeRole, roleActor, live, textChannel } from './permissions.js'

function controls(g, s, kind, records) {
  const roles = records.map((r) => g.roles.cache.get(r.role)).filter(Boolean)
  const components = []
  if (kind === 'button') {
    for (let i = 0; i < roles.length; i += 5)
      components.push(
        row(
          ...roles
            .slice(i, i + 5)
            .map((r) =>
              button('rb:' + r.id, r.name.slice(0, 80), ButtonStyle.Secondary),
            ),
        ),
      )
  } else if (roles.length) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId('v:rd')
      .setPlaceholder('Select a role to add or remove')
      .setMinValues(1)
      .setMaxValues(1)
    menu.addOptions(
      roles.map((r) => ({ label: r.name.slice(0, 100), value: r.id })),
    )
    components.push(row(menu))
  }
  return {
    embeds: [
      card(
        s,
        'Choose your roles',
        roles.length
          ? 'Select a role to toggle it on or off.'
          : 'This role panel is closed.',
      ),
    ],
    components,
    allowedMentions: safe,
  }
}
export async function roleControls(ctx) {
  const { g, m, args: a, st, key, db, ch } = ctx
  const [, kind, action] = key.split('-')
  if (action === 'menu') {
    const { rows } = await db.query(
      'SELECT channel,message,role,emoji FROM auto_role_controls WHERE guild=$1 AND kind=$2 ORDER BY message,role',
      [g.id, kind],
    )
    return lines(
      rows
        .filter((r) =>
          g.channels.cache
            .get(r.channel)
            ?.permissionsFor(m)
            ?.has(P.ViewChannel),
        )
        .map(
          (r) =>
            '<#' +
            r.channel +
            '> • ' +
            r.message +
            ' • ' +
            r.emoji +
            ' <@&' +
            r.role +
            '>',
        ),
      'No visible ' + kind + ' roles.',
    )
  }
  const add = action !== 'remove'
  if (add) safeRole(g, g.roles.cache.get(a.role), m)
  const perms = [P.ViewChannel, P.ReadMessageHistory, P.ManageRoles]
  const reaction = kind === 'reaction'
  if (reaction) {
    check(
      /^(?:\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*$/u.test(
        a.emoji,
      ),
      'Use a single Unicode emoji.',
    )
    const ref = messageRef(
      g,
      a.message,
      a.channel || (id.safeParse(a.message).success ? ch.id : undefined),
    )
    const dest = text(ctx, ref.channel, [
      ...perms,
      P.ManageMessages,
      ...(add ? [P.AddReactions] : []),
    ])
    const msg = await dest.messages.fetch(ref.id)
    check(msg && msg.channelId === dest.id, 'Message not found here.')
    if (add) {
      const inserted = await db.query(
        "INSERT INTO auto_role_controls(guild,kind,channel,message,role,actor,emoji) VALUES($1,'reaction',$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
        [g.id, dest.id, msg.id, a.role, m.id, a.emoji],
      )
      check(inserted.rowCount, 'This emoji or role is already configured here.')
      try {
        await msg.react(a.emoji)
      } catch (e) {
        await db.query(
          'DELETE FROM auto_role_controls WHERE guild=$1 AND message=$2 AND kind=$3 AND emoji=$4',
          [g.id, msg.id, kind, a.emoji],
        )
        throw e
      }
    } else {
      const removed = await db.query(
        "DELETE FROM auto_role_controls WHERE guild=$1 AND channel=$2 AND message=$3 AND kind='reaction' AND emoji=$4",
        [g.id, dest.id, msg.id, a.emoji],
      )
      check(removed.rowCount, 'No reaction role with that emoji here.')
      await msg.reactions?.cache
        .find((r) => r.emoji.name === a.emoji)
        ?.users.remove(g.client.user.id)
        .catch(() => {})
    }
    await audit(db, g.id, m.id, 'Reaction role ' + action + ' • ' + msg.id)
    return (
      'Reaction role ' +
      (add ? 'added.' : 'removed. Existing roles are unchanged.')
    )
  }
  if (!a.message) {
    const dest = text(ctx, a.channel, [...perms, P.SendMessages, P.EmbedLinks])
    const msg = await dest.send(controls(g, st.s, kind, [{ role: a.role }]))
    try {
      await db.query(
        'INSERT INTO auto_role_controls(guild,kind,channel,message,role,actor) VALUES($1,$2,$3,$4,$5,$6)',
        [g.id, kind, dest.id, msg.id, a.role, m.id],
      )
    } catch (e) {
      await msg.delete().catch(() => {})
      throw e
    }
    await audit(db, g.id, m.id, 'Created ' + kind + ' panel ' + msg.id)
    return 'Role panel posted. Message ID: ' + msg.id
  }
  const ref = messageRef(g, a.message, a.channel || ch.id)
  return transaction(db, async (c) => {
    const { rows } = await c.query(
      'SELECT * FROM auto_role_controls WHERE guild=$1 AND kind=$2 AND message=$3 ORDER BY role FOR UPDATE',
      [g.id, kind, ref.id],
    )
    check(rows.length > 0, 'Use a Vamp ' + kind + ' panel from this server.')
    const dest = text(ctx, rows[0].channel, [
      ...perms,
      P.SendMessages,
      P.EmbedLinks,
    ])
    check(
      !a.channel || a.channel === dest.id,
      'Choose the correct panel channel.',
    )
    check(
      id.safeParse(a.message).success || ref.channel === dest.id,
      'Wrong panel link.',
    )
    const msg = await dest.messages.fetch(ref.id)
    check(msg?.author.id === g.client.user.id, 'Not a Vamp message.')
    const existing = rows.some((r) => r.role === a.role)
    if (add) {
      check(
        !existing && rows.length < 25,
        'This role is already listed or the panel is full.',
      )
      await c.query(
        'INSERT INTO auto_role_controls(guild,kind,channel,message,role,actor) VALUES($1,$2,$3,$4,$5,$6)',
        [g.id, kind, dest.id, msg.id, a.role, m.id],
      )
      rows.push({ role: a.role })
    } else {
      check(existing, 'No such role on that panel.')
      await c.query(
        'DELETE FROM auto_role_controls WHERE guild=$1 AND message=$2 AND kind=$3 AND role=$4',
        [g.id, msg.id, kind, a.role],
      )
    }
    await msg.edit(
      controls(
        g,
        st.s,
        kind,
        rows.filter((r) => add || r.role !== a.role),
      ),
    )
    await audit(c, g.id, m.id, 'Role panel ' + action + ' • ' + msg.id)
    return 'Role panel updated.'
  })
}
async function applyRole(g, ch, m, record, add) {
  check(
    m?.user &&
      !m.user.bot &&
      !m.pending &&
      textChannel(ch) &&
      ch.permissionsFor(m)?.has(P.ViewChannel),
    'Only current members who can view the channel may use this role.',
  )
  check(record, 'This role is no longer available.')
  const r = g.roles.cache.get(record.role)
  const actor = await roleActor(g, r, record.actor)
  check(
    ch.permissionsFor(actor)?.has([P.ViewChannel, P.ManageRoles]),
    'The configuring member no longer has permissions here.',
  )
  if (add === undefined) add = !m.roles.cache.has(r.id)
  if (add === m.roles.cache.has(r.id)) return 'No change needed.'
  if (add) await m.roles.add(r, 'Vamp • Self-service role')
  else await m.roles.remove(r, 'Vamp • Self-service role')
  return add ? 'Role added.' : 'Role removed.'
}
export async function roleClick({ db, g, ch, m }, msg, kind, role) {
  check(id.safeParse(role).success, 'Invalid role selection.')
  const result = await db.query(
    'SELECT * FROM auto_role_controls WHERE guild=$1 AND channel=$2 AND message=$3 AND kind=$4 AND role=$5',
    [g.id, ch.id, msg, kind, role],
  )
  return applyRole(g, ch, m, result.rows[0])
}
export async function roleReaction(db, reaction, user, add) {
  const msg = reaction.message,
    g = msg.guild
  if (user.bot || !g || !textChannel(msg.channel) || reaction.emoji.id) return
  const record = (
    await db.query(
      "SELECT * FROM auto_role_controls WHERE guild=$1 AND channel=$2 AND message=$3 AND kind='reaction' AND emoji=$4",
      [g.id, msg.channelId, msg.id, reaction.emoji.name],
    )
  ).rows[0]
  if (!record) return
  const member = await live(g, user.id)
  return applyRole(g, msg.channel, member, record, add)
}
