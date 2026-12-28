import {
  ChannelType as T,
  PermissionFlagsBits as P,
  ButtonStyle,
  StringSelectMenuBuilder,
} from 'discord.js'
import { z } from 'zod'
import { check, safe, id } from './config.js'
import { staff, safeRole, live, above, textChannel } from './permissions.js'
import { card, button, row, log, clean } from './common.js'
const route = z
  .object({
    label: z.string().trim().min(1).max(60),
    description: z.string().trim().max(90),
    category: id,
    support: id,
  })
  .strict()
export const panelData = z
  .object({
    channel: id,
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().min(1).max(1200),
    options: z.array(route).min(1).max(25),
  })
  .strict()
export function dropdown(s, data) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('v:ticket')
    .setPlaceholder('Select a ticket type')
    .addOptions(
      data.options.map((o, i) => ({
        label: o.label,
        value: String(i),
        ...(o.description ? { description: o.description } : {}),
      })),
    )
  return {
    embeds: [
      card(
        s,
        data.title,
        data.description +
          '\n\nClosing may send a transcript to the private staff log.',
      ),
    ],
    components: [row(menu)],
    allowedMentions: safe,
  }
}
export async function publishPanel(ctx, input) {
  const { db, g, m, st } = ctx
  const data = panelData.parse(input),
    ch = g.channels.cache.get(data.channel)
  check(
    staff(m) && m.permissions.has([P.ManageChannels, P.ManageRoles]),
    'Manage Server, Channels and Roles required.',
  )
  check(
    textChannel(ch) &&
      ch.permissionsFor(m)?.has([P.ViewChannel, P.SendMessages]),
    'Choose a text channel where you can post.',
  )
  check(
    new Set(data.options.map((o) => o.label.toLowerCase())).size ===
      data.options.length,
    'Each option needs a unique label.',
  )
  for (const o of data.options) {
    const r = g.roles.cache.get(o.support),
      cat = g.channels.cache.get(o.category)
    check(
      r && r.id !== g.id && !r.managed && above(m, r),
      'Choose a support role below yours.',
    )
    check(
      cat?.type === T.GuildCategory &&
        cat.permissionsFor(m)?.has([P.ViewChannel, P.ManageChannels]) &&
        cat
          .permissionsFor(g.members.me)
          ?.has([P.ViewChannel, P.ManageChannels]),
      'Check category permissions.',
    )
  }
  const msg = await ch.send(dropdown(st.s, data))
  try {
    await db.query(
      "INSERT INTO panels(guild,channel,message,kind,author,data) VALUES($1,$2,$3,'ticket',$4,$5)",
      [g.id, ch.id, msg.id, m.id, data],
    )
  } catch (e) {
    await msg.delete().catch(() => {})
    throw e
  }
  await log(db, g, st.s, m.id, 'Posted ticket panel ' + msg.id)
  return msg.id
}
export async function removePanel({ db, g, m }, mid) {
  const {
    rows: [p],
  } = await db.query(
    "SELECT * FROM panels WHERE guild=$1 AND message=$2 AND kind='ticket'",
    [g.id, mid],
  )
  const ch = g.channels.cache.get(p?.channel)
  check(
    p && ch?.permissionsFor(m)?.has([P.ViewChannel, P.ManageMessages]),
    'You need Manage Messages in this panel’s channel.',
  )
  const msg = await ch.messages.fetch(mid).catch((e) => {
    if (e.code !== 10008) throw e
  })
  if (msg) {
    check(msg.author.id === g.client.user.id, 'Not a Vamp panel.')
    await msg.delete()
  }
  await db.query('DELETE FROM panels WHERE guild=$1 AND message=$2', [
    g.id,
    mid,
  ])
}
export async function panel(ctx) {
  const { db, g, m, ch, st, args, key } = ctx
  if (key === 'ticketpanel') {
    check(
      st.s.category && st.s.support,
      'Set the default ticket category and support role first, or create a panel in the dashboard.',
    )
    await publishPanel(ctx, {
      channel: ch.id,
      title: args.title || 'Support',
      description: 'Choose a topic to open a private ticket.',
      options: [
        {
          label: 'Support',
          description: 'Contact staff',
          category: st.s.category,
          support: st.s.support,
        },
      ],
    })
    return 'Dropdown posted.'
  }
  const role = g.roles.cache.get(args.role)
  safeRole(g, role, m)
  const msg = await ch.send({
    embeds: [
      card(st.s, 'Self-service roles', 'Toggle the ' + role.name + ' role.'),
    ],
    components: [
      row(button('toggle', role.name.slice(0, 80), ButtonStyle.Primary)),
    ],
    allowedMentions: safe,
  })
  try {
    await db.query(
      "INSERT INTO panels(guild,channel,message,kind,role,author) VALUES($1,$2,$3,'toggle',$4,$5)",
      [g.id, ch.id, msg.id, role.id, m.id],
    )
  } catch (e) {
    await msg.delete().catch(() => {})
    throw e
  }
  return 'Role panel posted.'
}
export async function click(ctx, mid, kind, value) {
  const { db, g, ch, m } = ctx
  const {
    rows: [p],
  } = await db.query(
    'SELECT * FROM panels WHERE guild=$1 AND channel=$2 AND message=$3 AND kind=$4',
    [g.id, ch.id, mid, kind],
  )
  check(p, 'This panel is no longer active.')
  if (kind === 'ticket') {
    const option = p.data?.options?.[Number(value)]
    check(/^\d{1,2}$/.test(value) && option, 'Select a valid ticket type.')
    return openTicket(ctx, option, mid + ':' + value)
  }
  const role = g.roles.cache.get(p.role)
  safeRole(g, role, await live(g, p.author))
  if (m.roles.cache.has(role.id)) {
    await m.roles.remove(role)
    return 'Role removed.'
  }
  await m.roles.add(role)
  return 'Role added.'
}
export async function openTicket(
  { db, g, m, st },
  option = st.s,
  route = 'default',
) {
  const { category, support, label = 'Support' } = option
  const cat = g.channels.cache.get(category),
    role = g.roles.cache.get(support)
  check(
    cat?.type === T.GuildCategory && role && role.id !== g.id && !role.managed,
    'The support team needs to finish ticket setup.',
  )
  const r = await db.query(
    'INSERT INTO tickets(guild,uid,category,staff,route) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
    [g.id, m.id, category, support, route],
  )
  if (!r.rowCount) {
    const {
      rows: [t],
    } = await db.query(
      'SELECT channel FROM tickets WHERE guild=$1 AND uid=$2 AND route=$3',
      [g.id, m.id, route],
    )
    return t?.channel
      ? 'Your ticket: <#' + t.channel + '>'
      : 'Your ticket is being created.'
  }
  const allow = [
    P.ViewChannel,
    P.SendMessages,
    P.ReadMessageHistory,
    P.AttachFiles,
    P.EmbedLinks,
  ]
  let ch
  try {
    ch = await g.channels.create({
      name:
        (label
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .slice(0, 30) || 'ticket') +
        '-' +
        m.id.slice(-8),
      parent: cat.id,
      type: T.GuildText,
      topic: 'Vamp • ' + label + ' • ' + m.id,
      permissionOverwrites: [
        { id: g.id, deny: [P.ViewChannel] },
        { id: m.id, allow },
        { id: role.id, allow },
        {
          id: g.client.user.id,
          allow: [...allow, P.ManageChannels, P.ManageMessages],
        },
      ],
    })
    await db.query(
      'UPDATE tickets SET channel=$3 WHERE guild=$1 AND uid=$2 AND route=$4',
      [g.id, m.id, ch.id, route],
    )
    await ch.send({
      embeds: [
        card(
          st.s,
          clean(label),
          'Opened by <@' +
            m.id +
            '>. Tell us how we can help. Staff can claim this ticket. Closing may send a transcript to the private server log.',
        ),
      ],
      components: [
        row(
          button('claim', 'Claim'),
          button('close', 'Close', ButtonStyle.Danger),
        ),
      ],
      allowedMentions: safe,
    })
  } catch (e) {
    if (ch) await ch.delete().catch(() => {})
    await db.query(
      'DELETE FROM tickets WHERE guild=$1 AND uid=$2 AND route=$3',
      [g.id, m.id, route],
    )
    throw e
  }
  await log(db, g, st.s, m.id, 'Opened ticket ' + ch.id)
  return 'Ticket created: <#' + ch.id + '>'
}
export async function manageTicket({ db, g, ch, m, st, key }) {
  const {
    rows: [t],
  } = await db.query('SELECT * FROM tickets WHERE guild=$1 AND channel=$2', [
    g.id,
    ch.id,
  ])
  check(t && !t.closing, 'Use this in an open ticket.')
  const support = staff(m) || m.roles.cache.has(t.staff)
  check(
    support || (key === 'close' && t.uid === m.id),
    'This action is for the support team.',
  )
  if (key === 'claim') {
    const r = await db.query(
      'UPDATE tickets SET claimant=$3 WHERE guild=$1 AND channel=$2 AND claimant IS NULL AND NOT closing',
      [g.id, ch.id, m.id],
    )
    check(r.rowCount, 'Already claimed or closing.')
    await log(db, g, st.s, m.id, 'Claimed ticket ' + ch.id)
    return 'Claimed by <@' + m.id + '>.'
  }
  const r = await db.query(
    'UPDATE tickets SET closing=true WHERE guild=$1 AND channel=$2 AND NOT closing',
    [g.id, ch.id],
  )
  check(r.rowCount, 'Already closing.')
  try {
    const dest = g.channels.cache.get(st.s.log)
    check(
      !st.s.log || dest,
      'The log channel is missing. Update the dashboard before closing.',
    )
    if (dest) {
      check(
        dest.id !== ch.id &&
          !dest.permissionsFor(g.roles.everyone)?.has(P.ViewChannel),
        'Choose a separate private log channel before closing.',
      )
      const messages = await ch.messages.fetch({ limit: 100 })
      const transcript = [...messages.values()]
        .reverse()
        .map(
          (v) =>
            v.createdAt.toISOString() +
            ' ' +
            v.author.id +
            ' ' +
            v.content.replace(/[\r\n]/g, ' ') +
            ' ' +
            v.attachments.size +
            ' attachment(s)',
        )
        .join('\n')
      await dest.send({
        content: 'Ticket ' + ch.id + ' • last 100 messages • closed by ' + m.id,
        files: [
          {
            attachment: Buffer.from(transcript),
            name: 'ticket-' + ch.id + '.txt',
          },
        ],
        allowedMentions: safe,
      })
    }
    await log(db, g, st.s, m.id, 'Closed ticket ' + ch.id)
    return {
      text: 'Ticket closed. This channel will be removed.',
      after: async () => {
        try {
          await ch.delete('Ticket closed')
          await db.query('DELETE FROM tickets WHERE guild=$1 AND channel=$2', [
            g.id,
            ch.id,
          ])
        } catch {
          await db.query(
            'UPDATE tickets SET closing=false WHERE guild=$1 AND channel=$2',
            [g.id, ch.id],
          )
          await ch
            .send(
              'Could not delete this ticket. Check Manage Channels and try again.',
            )
            .catch(() => {})
        }
      },
    }
  } catch (e) {
    await db.query(
      'UPDATE tickets SET closing=false WHERE guild=$1 AND channel=$2',
      [g.id, ch.id],
    )
    throw e
  }
}
