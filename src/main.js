import { Client, GatewayIntentBits as I, Events, Partials } from 'discord.js'
import { config, safe, invite } from './config.js'
import { openDB } from './db.js'
import { web } from './web.js'
import { wire } from './events.js'
import { stop, players } from './music.js'
import { setupLavalink } from './lavalink.js'
async function start() {
  const conf = config(),
    db = await openDB(conf.db)
  const lock = await db.connect()
  if (
    !(
      await lock.query(
        "SELECT pg_try_advisory_lock(hashtext('vamp:'||$1)) AS ok",
        [conf.app],
      )
    ).rows[0].ok
  )
    throw Error('Only one worker is allowed.')
  lock.on('error', () => process.exit(1))
  await db.query(
    'DELETE FROM subscribers WHERE app<>$1 OR sku IS DISTINCT FROM $2',
    [conf.app, conf.sku],
  )
  const client = new Client({
    allowedMentions: safe,
    partials: [Partials.Message, Partials.Reaction],
    intents: [
      I.Guilds,
      I.GuildMessages,
      I.GuildMessageReactions,
      I.GuildModeration,
      I.MessageContent,
      I.GuildMembers,
      I.GuildVoiceStates,
    ],
  })
  client.on(Events.Error, (e) =>
    console.error('Gateway error:', e.name, e.code || ''),
  )
  client.once(Events.ClientReady, () => {
    if (client.user.id !== conf.app) process.exit(1)
    console.log(
      'Vamp ready. Dashboard:',
      conf.dashboard,
      'Invite:',
      invite(conf.app),
    )
  })
  const clear = wire(client, db, conf)
  const server = web(client, db, conf).listen(
    conf.port,
    conf.proxy ? '0.0.0.0' : '127.0.0.1',
  )
  async function shutdown() {
    clear()
    server.close()
    await Promise.allSettled([...players.keys()].map(stop))
    await client.destroy()
    lock.release()
    await db.end()
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  setupLavalink(client)
  await client.login(conf.token)
}
start().catch((e) => {
  console.error(
    'Startup failed. Verify configuration, database, permissions and Discord intents.',
    e.name,
    e.code || '',
  )
  process.exit(1)
})
