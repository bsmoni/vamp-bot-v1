import { slash } from './commands.js'
import { generateDependencyReport } from '@discordjs/voice'
import { config, invite } from './config.js'
import { openDB } from './db.js'
import { tracks } from './music.js'
console.log(
  slash().length,
  'top-level commands,',
  tracks().length,
  'tracks.\n',
  generateDependencyReport(),
)
if (process.env.DISCORD_CLIENT_ID) {
  const c = config()
  console.log(
    'Invite:',
    invite(c.app),
    '\nOAuth callback:',
    c.base + '/auth/callback',
  )
  const db = await openDB(c.db)
  await db.end()
  console.log('PostgreSQL connected.')
}
