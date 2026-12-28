import { pathToFileURL } from 'node:url'
import { REST, Routes } from 'discord.js'
import { slash } from './commands.js'
import { check, id, invite, UserError } from './config.js'

export function prepareRegistration(env, args = []) {
  const [flag] = args
  check(
    args.length <= 1 &&
      (!args.length ||
        ['--clear-test', '--dry-run', '--github'].includes(flag)),
    'Use --dry-run, --clear-test or --github, one at a time.',
  )
  const guild = env.TEST_GUILD_ID?.trim() || ''
  if (guild)
    check(id.safeParse(guild).success, 'Enter a valid numeric test server ID.')
  if (flag === '--clear-test')
    check(
      guild,
      'Clearing requires TEST_GUILD_ID. Global deletion is not supported.',
    )

  let preview = flag === '--dry-run'
  if (flag === '--github') {
    const target = env.REGISTRATION_TARGET
    check(
      ['preview', 'test', 'global'].includes(target),
      'Select preview, test or global.',
    )
    preview = target === 'preview'
    if (target === 'test')
      check(guild, 'Enter a test server ID. Nothing was published.')
    if (target === 'global') {
      check(!guild, 'Leave the test server ID blank for global registration.')
      check(
        env.REGISTRATION_CONFIRMATION === 'GLOBAL',
        'Type GLOBAL to confirm global registration.',
      )
    }
  }
  const body = flag === '--clear-test' ? [] : slash()
  if (flag !== '--clear-test')
    check(
      body.length > 0 &&
        body.length <= 100 &&
        new Set(body.map((command) => command.name)).size === body.length,
      'Invalid or empty command list.',
    )
  if (guild) {
    for (const command of body) {
      delete command.contexts
      delete command.integration_types
    }
  }
  return { guild, body, preview }
}

export async function registerCommands(
  env,
  args = [],
  makeRest = (token) => new REST({ version: '10' }).setToken(token),
) {
  const { guild, body, preview } = prepareRegistration(env, args)
  const scope = guild ? 'test server ' + guild : 'global'
  if (preview)
    return (
      'Preview only: ' +
      body.length +
      ' slash commands for ' +
      scope +
      '. No Discord changes.\n' +
      body
        .map((c) => '/' + c.name)
        .sort()
        .join(' ')
    )
  const app = env.DISCORD_CLIENT_ID?.trim()
  const token = env.DISCORD_TOKEN?.trim()
  check(
    id.safeParse(app).success,
    'Set DISCORD_CLIENT_ID to the application ID from Discord General Information.',
  )
  check(token, 'Set DISCORD_TOKEN to the bot token using a private secret.')
  const rest = makeRest(token)
  const current = await rest.get(Routes.currentApplication())
  check(
    current.id === app,
    'The bot token does not match DISCORD_CLIENT_ID. Nothing was published.',
  )
  const route = guild
    ? Routes.applicationGuildCommands(app, guild)
    : Routes.applicationCommands(app)
  const result = await rest.put(route, { body })
  const names = new Set(result.map((c) => c.name))
  check(
    result.length === body.length && body.every((c) => names.has(c.name)),
    'Discord returned a different list. Review the registered commands before retrying.',
  )
  if (!body.length) return 'Cleared commands for ' + scope + '.'
  return (
    'Registered ' +
    result.length +
    ' slash commands for ' +
    scope +
    '.\nInvite: ' +
    invite(app)
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    console.log(await registerCommands(process.env, process.argv.slice(2)))
  } catch (e) {
    // Never print request headers, environment values or raw HTTP error objects.
    console.error(
      'Registration failed:',
      e instanceof UserError
        ? e.message
        : 'Check the bot token, application ID and server installation. Discord status: ' +
            (Number.isInteger(e.status) ? e.status : 'unavailable'),
    )
    process.exitCode = 1
  }
}
