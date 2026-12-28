import { REST, Routes } from 'discord.js'
import { slash } from './commands.js'
import { config, invite } from './config.js'
try {
  const c = config(),
    rest = new REST({ version: '10' }).setToken(c.token)
  const route = c.testGuild
    ? Routes.applicationGuildCommands(c.app, c.testGuild)
    : Routes.applicationCommands(c.app)
  const body = slash()
  if (c.testGuild)
    for (const cmd of body) {
      delete cmd.contexts
      delete cmd.integration_types
    }
  const commands = await rest.put(route, {
    body: process.argv.includes('--clear-test') && c.testGuild ? [] : body,
  })
  console.log(
    'Registered',
    commands.length,
    'commands for',
    c.testGuild || 'all servers',
    '\nInvite:',
    invite(c.app),
  )
} catch (e) {
  console.error('Registration failed:', e.name, e.code || '')
  process.exitCode = 1
}
