import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { catalog, search, youtubeId } from '../src/library.js'
import { music, players } from '../src/music.js'
import { parsePrefix, slash } from '../src/commands.js'
const video = 'abcDEF123_4'
const url = 'https://www.youtube.com/watch?v=' + video
function fixtures(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vamp-library-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const name of [
    'Night Fog - Eclipse.ogg',
    'Second Act - Eclipse.flac',
    'file1.mp3',
  ])
    writeFileSync(join(dir, name), '')
  symlinkSync(join(dir, 'file1.mp3'), join(dir, 'hidden.wav'))
  writeFileSync(
    join(dir, 'catalog.json'),
    JSON.stringify([
      {
        file: 'file1.mp3',
        artist: 'Luna',
        title: 'Café Noir',
        youtubeId: video,
      },
    ]),
  )
  return dir
}
test('Song search handles accents, both artist orders, ambiguity and filenames', (t) => {
  const dir = fixtures(t)
  assert.equal(catalog(dir).length, 3)
  assert.equal(search('cafe noir luna', dir).track.file, 'file1.mp3')
  assert.equal(search('LUNA café noir', dir).track.file, 'file1.mp3')
  assert.equal(
    search('Eclipse by night fog', dir).track.file,
    'Night Fog - Eclipse.ogg',
  )
  assert.equal(search('Eclipse', dir).choices.length, 2)
  assert.equal(search('file1', dir).track.title, 'Café Noir')
  assert.equal(search('missing', dir).choices.length, 0)
  assert.equal(
    parsePrefix(',play Cafe Noir Luna', ',').args.query,
    'Cafe Noir Luna',
  )
  assert.equal(slash().find((c) => c.name === 'play').options[0].name, 'query')
})
test('YouTube catalog matching and unsafe URL rejection', (t) => {
  const dir = fixtures(t)

  for (const link of [
    url,
    'https://youtu.be/' + video + '?si=xyz',
    'https://music.youtube.com/watch?v=' + video,
    'https://youtube.com/shorts/' + video,
  ]) {
    assert.equal(youtubeId(link), video)
    assert.equal(search(link, dir).track.file, 'file1.mp3')
  }

  for (const link of [
    'https://youtube.com.other.invalid/watch?v=' + video,
    'https://youtube.com@not-a-site.invalid/watch?v=' + video,
    'file:///etc/passwd',
    'https://youtu.be/invalid',
    'https://www.youtube.com/playlist?list=abc',
    '../file1.mp3',
  ]) {
    assert.throws(() => search(link, dir))
  }
})

function mockLavalink() {
  const calls = []
  const node = {
    rest: {
      async resolve(identifier) {
        calls.push(identifier)
        return {
          loadType: 'track',
          data: {
            encoded: 'mock-track-' + calls.length,
            info: {
              title: 'Café Noir',
              author: 'Luna',
            },
          },
        }
      },
    },
  }

  const player = {
    node,
    on() {},
    async playTrack() {},
    async stopTrack() {},
    async setPaused() {},
    async setGlobalVolume() {},
  }

  const manager = {
    getIdealNode: () => node,
    async joinVoiceChannel() {
      return player
    },
    async leaveVoiceChannel() {},
  }

  return { manager, player, calls }
}

test('Lavalink accepts YouTube links and rejects unsafe URLs', async (t) => {
  const { manager, calls } = mockLavalink()

  t.after(() => players.delete('url-test'))

  const run = (query) =>
    music({
      g: {
        id: 'url-test',
        shardId: 0,
        client: { shoukaku: manager },
        members: { me: {} },
      },
      m: {
        voice: {
          channel: {
            type: 2,
            id: 'a',
            permissionsFor: () => ({
              has: () => true,
            }),
          },
        },
      },
      key: 'play',
      args: { query },
    })

  for (const link of [
    'https://example.com/audio.mp3',
    'https://youtube.com.other.invalid/watch?v=' + video,
    'https://youtube.com@not-a-site.invalid/watch?v=' + video,
    'file:///etc/passwd',
    'http://youtube.com/watch?v=' + video,
  ]) {
    await assert.rejects(run(link))
  }

  assert.equal(calls.length, 0)
  assert.match(await run(url), /Playing Café Noir/)
  assert.equal(calls[0], url)
})

test('Lavalink queue actions are isolated by guild and voice room', async (t) => {
  const { manager, player } = mockLavalink()

  const p = {
    gid: 'one',
    current: {
      encoded: 'current-track',
      label: 'Current song',
    },
    queue: [],
    room: 'a',
    volume: 60,
    repeat: 'off',
    paused: false,
    manager,
    player,
  }

  players.set('one', p)
  t.after(() => players.delete('one'))

  const run = (key, args = {}, guild = 'one', room = 'a') =>
    music({
      g: {
        id: guild,
        client: { shoukaku: manager },
      },
      m: {
        voice: {
          channel: { type: 2, id: room },
        },
      },
      key,
      args,
    })

  assert.match(await run('play', { query: url }), /Queued Café Noir/)

  await run('play', { query: 'Eclipse Night Fog' })

  const first = p.queue[0]

  await run('queue-move', {
    position: 1,
    new_position: 2,
  })

  assert.equal(p.queue[1], first)

  await run('queue-remove', { position: 1 })
  assert.equal(p.queue.length, 1)

  await run('queue-repeat', {
    option: 'current track',
  })

  assert.equal(p.repeat, 'current')

  await run('volume', { volume: 27 })

  await assert.rejects(
    run('volume', { volume: 100 }, 'two')
  )

  await assert.rejects(
    run('volume', { volume: 100 }, 'one', 'b')
  )

  assert.equal(p.volume, 27)

  await run('pause')
  assert.equal(p.paused, true)

  await run('resume')
  assert.equal(p.paused, false)

  await run('skip')
  assert.equal(p.current, first)

  await run('stop')
  assert.equal(players.has('one'), false)
})
