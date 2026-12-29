import { Shoukaku, Connectors } from 'shoukaku'

export function setupLavalink(client) {
  const manager = new Shoukaku(
    new Connectors.DiscordJS(client),
    [{
      name: 'Vamp Music',
      url: `${process.env.LAVALINK_HOST}:${process.env.LAVALINK_PORT}`,
      auth: process.env.LAVALINK_PASSWORD,
      secure: process.env.LAVALINK_SECURE === 'true'
    }]
  )

  manager.on('ready', name => {
    console.log(`Lavalink connected: ${name}`)
  })

  manager.on('error', (name, error) => {
    console.error(`Lavalink error: ${name}`, error.message)
  })

  client.shoukaku = manager
  return manager
}
