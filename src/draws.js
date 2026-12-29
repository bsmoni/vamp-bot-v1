import { millis } from './mod-utils.js'
import { randomInt } from 'node:crypto'
import { ButtonStyle } from 'discord.js'
import { check, id, safe } from './config.js'
import { transaction } from './db.js'
import { button, row, card, clean, log } from './common.js'
export async function startDraw({ g, db, ch, m, st, args }) {
  const ends = Date.now() + millis(args.duration || String(args.minutes), 10080)
  const count = args.winners ?? 1
  check(
    Number.isInteger(count) && count >= 1 && count <= 20,
    'Choose 1–20 winners.',
  )
  const prize = args.prize.slice(0, 200)
  const msg = await ch.send({
    embeds: [
      card(
        st.s,
        'Giveaway',
        clean(prize) +
          '\nWinners: ' +
          count +
          ' • Ends <t:' +
          Math.floor(ends / 1000) +
          ':R>',
      ),
    ],
    components: [row(button('enter', 'Enter giveaway', ButtonStyle.Primary))],
    allowedMentions: safe,
  })
  try {
    await db.query(
      'INSERT INTO draws(guild,channel,message,prize,ends,winner_count) VALUES($1,$2,$3,$4,$5,$6)',
      [g.id, ch.id, msg.id, prize, new Date(ends), count],
    )
  } catch (e) {
    await msg.delete().catch(() => {})
    throw e
  }
  await log(db, g, st.s, m.id, 'Started a giveaway: ' + msg.id)
  return 'Giveaway posted. Message ID: ' + msg.id
}
export async function enter(db, gid, cid, mid, uid) {
  return transaction(db, async (c) => {
    const r = await c.query(
      'SELECT 1 FROM draws WHERE guild=$1 AND message=$2 AND channel=$3 AND NOT finalized AND ends>now() FOR UPDATE',
      [gid, mid, cid],
    )
    check(r.rowCount, 'This giveaway has ended or is unavailable.')
    return (
      await c.query(
        'INSERT INTO entries(message,uid) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [mid, uid],
      )
    ).rowCount
      ? 'You’re in!'
      : 'You already entered.'
  })
}
export async function finalize(db, gid, mid, mode) {
  return transaction(db, async (c) => {
    const r = (
      await c.query(
        'SELECT *,ends<=now() AS due FROM draws WHERE guild=$1 AND message=$2 FOR UPDATE',
        [gid, mid],
      )
    ).rows[0]
    check(r, 'No giveaway with that ID here.')
    if (mode === 'reroll')
      check(
        r.finalized && r.published && !r.canceled,
        'Finish an uncanceled giveaway first.',
      )
    else if (r.finalized) {
      check(mode === 'auto', 'Already ended.')
      return r
    } else check(mode === 'end' || mode === 'cancel' || r.due, 'Not due yet.')
    const previous = r.winners.length ? r.winners : r.winner ? [r.winner] : []
    const { rows } = await c.query(
      'SELECT uid FROM entries WHERE message=$1 AND NOT (uid=ANY($2::text[]))',
      [mid, previous],
    )
    if (mode === 'reroll') check(rows.length, 'No other entrants.')
    const winners = []
    if (mode !== 'cancel') {
      while (rows.length && winners.length < r.winner_count)
        winners.push(rows.splice(randomInt(rows.length), 1)[0].uid)
    }
    return (
      await c.query(
        'UPDATE draws SET winner=$3,canceled=$4,finalized=true,published=false,winners=$5 WHERE guild=$1 AND message=$2 RETURNING *',
        [gid, mid, winners[0] || null, mode === 'cancel', winners],
      )
    ).rows[0]
  })
}
export async function publish(db, g, s, mid, mode) {
  check(id.safeParse(mid).success, 'Use the giveaway message ID.')
  const d = await finalize(db, g.id, mid, mode)
  if (d.published) return
  const channel = g.channels.cache.get(d.channel)
  check(channel?.isTextBased(), 'Giveaway channel not found.')
  const msg = await channel.messages.fetch(mid)
  check(msg.author.id === g.client.user.id, 'Wrong message.')
  await msg.edit({
    embeds: [
      card(
        s,
        d.canceled ? 'Giveaway canceled' : 'Giveaway closed',
        clean(d.prize) +
          '\n' +
          (d.canceled
            ? 'No winner selected.'
            : d.winner
              ? 'Winners: ' +
                (d.winners.length ? d.winners : [d.winner])
                  .map((uid) => '<@' + uid + '>')
                  .join(', ')
              : 'No entries.'),
      ),
    ],
    components: [],
    allowedMentions: safe,
  })
  await db.query(
    'UPDATE draws SET published=true WHERE guild=$1 AND message=$2 AND winner IS NOT DISTINCT FROM $3',
    [g.id, mid, d.winner],
  )
  return 'Giveaway updated.'
}
