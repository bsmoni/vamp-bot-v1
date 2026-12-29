import {
  ChannelType as T,
  PermissionFlagsBits as P,
  ButtonStyle,
} from 'discord.js'
import { check, safe } from './config.js'
import { staff, safeRole, live } from './permissions.js'
import { card, button, row, log, clean, render } from './common.js'
import { transaction } from './db.js'
import { canLog, publishPanel, selection, ticketForm } from './ticket-panels.js'
export {
  publishPanel,
  removePanel,
  editPanel,
  panelData,
  dropdown,
} from './ticket-panels.js'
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
  if (kind === 'ticket') return ticketAction(ctx, mid, value)
  const { db, g, ch, m } = ctx
  const {
    rows: [p],
  } = await db.query(
    'SELECT * FROM panels WHERE guild=$1 AND channel=$2 AND message=$3 AND kind=$4',
    [g.id, ch.id, mid, kind],
  )
  check(p, 'This panel is no longer active.')
  const role = g.roles.cache.get(p.role)
  safeRole(g, role, await live(g, p.author))
  if (m.roles.cache.has(role.id)) {
    await m.roles.remove(role)
    return 'Role removed.'
  }
  await m.roles.add(role)
  return 'Role added.'
}
export async function ticketAction(
  ctx,
  mid,
  index,
  version = 'legacy',
  layout = 'dropdown',
  fields,
) {
  const { option, route, policy } = await selection(
    ctx,
    mid,
    index,
    version,
    layout,
  )
  const questions = option.questions || []
  if (questions.length && !fields)
    return { modal: ticketForm(mid, version, index, option) }
  const answers = questions.map((q, i) => {
    const answer = fields.getTextInputValue('q' + i).trim()
    check(
      (!q.required || answer) && answer.length <= (q.long ? 500 : 140),
      'Check the required answers and try again.',
    )
    return { name: q.label, value: answer || 'Not provided' }
  })
  if (ctx.onOpen) await ctx.onOpen()
  return openTicket(ctx, option, route, policy, answers)
}
export async function openTicket(
  { db, g, m, st },
  option = st.s,
  route = 'default',
  policy = {},
  answers = [],
) {
  const { category, support, label = 'Support' } = option
  const cat = g.channels.cache.get(category),
    role = g.roles.cache.get(support)
  check(
    cat?.type === T.GuildCategory && role && role.id !== g.id && !role.managed,
    'The support team needs to finish ticket setup.',
  )
  const reserve = async (conn) => {
    if (policy.limit) {
      const prefix = route.split(':')[0] + ':%'
      await conn.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        ['vamp:ticket:' + g.id + ':' + m.id + ':' + prefix],
      )
      const {
        rows: [open],
      } = await conn.query(
        'SELECT count(*)::int AS n, bool_or(route=$4) AS duplicate FROM tickets WHERE guild=$1 AND uid=$2 AND route LIKE $3',
        [g.id, m.id, prefix, route],
      )
      check(
        open.duplicate || open.n < policy.limit,
        'You have reached the open ticket limit for this panel.',
      )
    }
    return conn.query(
      'INSERT INTO tickets(guild,uid,category,staff,route,policy) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
      [g.id, m.id, category, support, route, policy],
    )
  }
  const r = policy.limit ? await transaction(db, reserve) : await reserve(db)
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
      name: ticketName(option, m, label),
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
    const body =
      'Opened by <@' +
      m.id +
      '>. ' +
      (option.opening
        ? render(option.opening, g, m)
        : 'Tell us how we can help.') +
      (policy.claims === false ? '' : ' Staff can claim this ticket.') +
      (policy.transcript === 'off'
        ? ''
        : ' Closing may send a transcript to the private server log.')
    const embed = card(
      {
        ...st.s,
        color: policy.color || st.s.color,
        footer: policy.footer || st.s.footer,
      },
      clean(label),
      body,
    )
    if (answers.length) embed.addFields(answers)
    const controls = []
    if (policy.claims !== false)
      controls.push(button('claim', 'Claim'), button('unclaim', 'Unclaim'))
    controls.push(button('close', 'Close', ButtonStyle.Danger))
    await ch.send({
      ...(option.ping ? { content: '<@&' + role.id + '>' } : {}),
      embeds: [embed],
      components: [row(...controls)],
      allowedMentions: option.ping ? { ...safe, roles: [role.id] } : safe,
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
function ticketName(option, m, label) {
  const slug = (value) =>
    String(value)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 30)
  const parts = {
    type: slug(label) || 'ticket',
    user: slug(m.user.username) || 'member',
    id: m.id.slice(-8),
  }
  return (option.name || '{type}-{id}')
    .replace(/\{(type|user|id)\}/g, (_, k) => parts[k])
    .slice(0, 100)
}
export async function manageTicket({ db, g, ch, m, st, key, confirmClose }) {
  const {
    rows: [t],
  } = await db.query('SELECT * FROM tickets WHERE guild=$1 AND channel=$2', [
    g.id,
    ch.id,
  ])
  check(t && !t.closing, 'Use this in an open ticket.')
  const support = staff(m) || m.roles.cache.has(t.staff)
  check(
    support ||
      (key === 'close' && t.uid === m.id && t.policy?.allowClose !== false),
    'This action is for the support team.',
  )
  if (key === 'claim' || key === 'unclaim')
    check(t.policy?.claims !== false, 'Claims are disabled for this panel.')
  if (key === 'unclaim') {
    const r = await db.query(
      'UPDATE tickets SET claimant=NULL WHERE guild=$1 AND channel=$2 AND claimant=$3 AND NOT closing',
      [g.id, ch.id, m.id],
    )
    check(
      r.rowCount,
      'Only the staff member who claimed this ticket can unclaim it.',
    )
    await log(db, g, st.s, m.id, 'Unclaimed ticket ' + ch.id)
    return 'Ticket released.'
  }
  if (key === 'claim') {
    const r = await db.query(
      'UPDATE tickets SET claimant=$3 WHERE guild=$1 AND channel=$2 AND claimant IS NULL AND NOT closing',
      [g.id, ch.id, m.id],
    )
    check(r.rowCount, 'Already claimed or closing.')
    await log(db, g, st.s, m.id, 'Claimed ticket ' + ch.id)
    return 'Claimed by <@' + m.id + '>.'
  }
  check(key === 'close', 'Unknown ticket action.')
  if (confirmClose)
    return {
      text: 'Close this ticket and delete the channel?',
      components: [
        row(
          button('confirm-ticket-close', 'Confirm close', ButtonStyle.Danger),
          button('cancel-ticket-close', 'Cancel'),
        ),
      ],
    }
  const r = await db.query(
    'UPDATE tickets SET closing=true WHERE guild=$1 AND channel=$2 AND NOT closing',
    [g.id, ch.id],
  )
  check(r.rowCount, 'Already closing.')
  try {
    const logId =
      t.policy?.transcript === 'off' ? '' : t.policy?.transcript || st.s.log
    const dest = g.channels.cache.get(logId)
    check(
      !logId || dest,
      'The log channel is missing. Update the dashboard before closing.',
    )
    if (dest) {
      check(
        dest.id !== ch.id && canLog(g, dest),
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
            ' attachment(s)' +
            (v.embeds || [])
              .map((e) =>
                [
                  e.title,
                  e.description,
                  ...(e.fields || []).map((f) => f.name + ': ' + f.value),
                ]
                  .filter(Boolean)
                  .join(' '),
              )
              .map((s) => ' ' + s.replace(/[\r\n]/g, ' '))
              .join(''),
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
          check(
            false,
            'Could not delete the ticket. Check Manage Channels and try again.',
          )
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
