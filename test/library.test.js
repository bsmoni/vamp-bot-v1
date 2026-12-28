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
test('Only recognized YouTube links can match a catalog ID. No remote audio is fetched.', async (t) => {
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
  assert.equal(
    await music(
      {
        g: { id: 'one' },
        m: {},
        key: 'play',
        args: { query: 'https://youtu.be/0123456789a' },
      },
      dir,
    ),
    'This video has no matching audio in the server library. Watch on YouTube: https://www.youtube.com/watch?v=0123456789a',
  )
})
test('Queue actions and matched playback are isolated by guild and voice room', async (t) => {
  const dir = fixtures(t)
  const p = {
    current: catalog(dir)[0],
    queue: [],
    room: 'a',
    volume: 60,
    audio: { state: {} },
  }
  players.set('one', p)
  t.after(() => players.delete('one'))
  const run = (key, args = {}, guild = 'one', room = 'a') =>
    music(
      {
        g: { id: guild },
        m: { voice: { channel: { type: 2, id: room } } },
        key,
        args,
      },
      dir,
    )
  assert.match(await run('play', { query: url }), /Queued Café Noir/)
  await run('play', { query: 'Eclipse Night Fog' })
  assert.equal(p.queue[0].file, 'file1.mp3')
  await run('queue-move', { position: 1, new_position: 2 })
  assert.equal(p.queue[1].file, 'file1.mp3')
  await run('queue-remove', { position: 1 })
  assert.equal(p.queue.length, 1)
  await run('queue-repeat', { option: 'current track' })
  assert.equal(p.repeat, 'current')
  await run('volume', { volume: 27 })
  await assert.rejects(run('volume', { volume: 100 }, 'two'))
  await assert.rejects(run('volume', { volume: 100 }, 'one', 'b'))
  assert.equal(p.volume, 27)
})
