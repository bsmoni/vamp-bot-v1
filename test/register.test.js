import test from 'node:test'
import assert from 'node:assert/strict'
import { Routes } from 'discord.js'
import { registerCommands } from '../src/register.js'
import { slash } from '../src/commands.js'

const app = '100000000000000001'
const guild = '100000000000000002'
const env = { DISCORD_CLIENT_ID: app, DISCORD_TOKEN: 'fake-for-test' }
function mock(id = app) {
  const calls = []
  const rest = () => ({
    get: async (route) => {
      calls.push({ route })
      return { id }
    },
    put: async (route, { body }) => {
      calls.push({ route, body })
      return body
    },
  })
  return { calls, rest }
}
test('Preview needs no credentials and never opens a connection', async () => {
  const { calls, rest } = mock()
  for (const [vars, args] of [
    [{}, ['--dry-run']],
    [{ REGISTRATION_TARGET: 'preview' }, ['--github']],
  ]) {
    const msg = await registerCommands(vars, args, rest)
    assert.match(msg, /Preview only/)
    assert.match(msg, /\/play/)
    assert.match(msg, /\/voicemaster/)
    assert.equal(calls.length, 0)
  }
})
test('Guild registration uses only the chosen server and removes global-only fields', async () => {
  const { calls, rest } = mock()
  const input = { ...env, REGISTRATION_TARGET: 'test', TEST_GUILD_ID: guild }
  const result = await registerCommands(input, ['--github'], rest)
  assert.equal(calls[0].route, Routes.currentApplication())
  assert.equal(calls[1].route, Routes.applicationGuildCommands(app, guild))
  assert.equal(calls[1].body.length, slash().length)
  assert.ok(
    calls[1].body.every(
      (c) => !('contexts' in c) && !('integration_types' in c),
    ),
  )
  assert.match(result, /Registered/)
  assert.doesNotMatch(result, /fake-for-test/)
})
test('Global registration keeps install context and needs a deliberate confirmation in Actions', async () => {
  const { calls, rest } = mock()
  const input = {
    ...env,
    REGISTRATION_TARGET: 'global',
    REGISTRATION_CONFIRMATION: 'GLOBAL',
  }
  await registerCommands(input, ['--github'], rest)
  assert.equal(calls[1].route, Routes.applicationCommands(app))
  assert.deepEqual(calls[1].body, slash())
  assert.ok(
    calls[1].body.every(
      (c) => c.contexts[0] === 0 && c.integration_types[0] === 0,
    ),
  )
})
test('Missing or invalid settings fail before any network calls', async () => {
  const { calls, rest } = mock()
  for (const values of [
    {},
    { REGISTRATION_TARGET: 'test' },
    { REGISTRATION_TARGET: 'test', TEST_GUILD_ID: 'bad' },
    { REGISTRATION_TARGET: 'global' },
    {
      REGISTRATION_TARGET: 'global',
      REGISTRATION_CONFIRMATION: 'GLOBAL',
      TEST_GUILD_ID: guild,
    },
    {
      REGISTRATION_TARGET: 'global',
      REGISTRATION_CONFIRMATION: 'GLOBAL',
      DISCORD_TOKEN: '',
    },
    {
      REGISTRATION_TARGET: 'global',
      REGISTRATION_CONFIRMATION: 'GLOBAL',
      DISCORD_CLIENT_ID: 'bad',
    },
  ]) {
    await assert.rejects(
      registerCommands({ ...env, ...values }, ['--github'], rest),
    )
  }
  await assert.rejects(registerCommands(env, ['--clear-test'], rest))
  await assert.rejects(registerCommands(env, ['--wrong-flag'], rest))
  assert.deepEqual(calls, [])
})
test('Wrong application token never overwrites commands', async () => {
  const { calls, rest } = mock(guild)
  await assert.rejects(registerCommands(env, [], rest), /does not match/)
  assert.deepEqual(calls, [{ route: Routes.currentApplication() }])
})
test('Local clear-test only clears the specified test server', async () => {
  const { calls, rest } = mock()
  await registerCommands(
    { ...env, TEST_GUILD_ID: guild },
    ['--clear-test'],
    rest,
  )
  assert.deepEqual(calls[1], {
    route: Routes.applicationGuildCommands(app, guild),
    body: [],
  })
})
