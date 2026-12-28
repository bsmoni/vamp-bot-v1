import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { z } from 'zod'
import { check } from './config.js'

export const root = fileURLToPath(new URL('../tracks/', import.meta.url))
const filename = /^[a-z0-9][a-z0-9 _-]{0,100}\.(wav|ogg|mp3|flac|m4a)$/i
const video = /^[a-zA-Z0-9_-]{11}$/
const label = z
  .string()
  .trim()
  .min(1)
  .max(85)
  .regex(/^[^\p{Cc}\p{Cf}<>@]+$/u)
const metadata = z
  .array(
    z
      .object({
        file: z.string().regex(filename),
        title: label,
        artist: label,
        youtubeId: z.string().regex(video).optional(),
      })
      .strict(),
  )
  .max(10000)
export function tracks(dir = root) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && filename.test(f.name))
    .map((f) => f.name)
    .sort()
}
// YouTube URLs are identifiers only. No remote URL is ever passed to a player.
export function youtubeId(input) {
  let u
  try {
    u = new URL(input.trim())
  } catch {
    return null
  }
  if (
    !['http:', 'https:'].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.port
  )
    return null
  let key
  if (['youtu.be', 'www.youtu.be'].includes(u.hostname))
    key = u.pathname.slice(1)
  else if (
    [
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'music.youtube.com',
    ].includes(u.hostname)
  ) {
    if (u.pathname === '/watch') key = u.searchParams.get('v')
    else key = /^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(u.pathname)?.[1]
  }
  return key && video.test(key) ? key : null
}
export function catalog(dir = root) {
  const files = tracks(dir)
  let records = []
  try {
    records = metadata.parse(
      JSON.parse(readFileSync(join(dir, 'catalog.json'), 'utf8')),
    )
  } catch (e) {
    check(e.code === 'ENOENT', 'Ask the operator to fix tracks/catalog.json.')
  }
  const ids = new Set(),
    map = new Map()
  for (const r of records) {
    check(
      !map.has(r.file) && (!r.youtubeId || !ids.has(r.youtubeId)),
      'Duplicate track or YouTube ID in catalog.json.',
    )
    if (r.youtubeId) ids.add(r.youtubeId)
    map.set(r.file, r)
  }
  return files.map((file) => {
    const stem = file.slice(0, file.lastIndexOf('.'))
    const [first, ...rest] = stem.split(' - ')
    const {
      title = rest.length ? rest.join(' - ') : stem,
      artist = rest.length ? first : '',
      youtubeId,
    } = map.get(file) || {}
    return {
      file,
      stem,
      title,
      artist,
      youtubeId,
      label: artist ? title + ' — ' + artist : title,
    }
  })
}
const normalize = (s) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
export function search(input, dir = root) {
  const q = input.trim()
  check(
    q.length > 0 && q.length <= 300,
    'Enter a song title, artist or YouTube link.',
  )
  const id = youtubeId(q)
  if (!id)
    check(
      !/[:/\\]|^www\.|^(?:youtu\.be|youtube\.com)/i.test(q),
      'Use a title, artist, file name or a valid YouTube video link.',
    )
  const list = catalog(dir)
  if (id) return { track: list.find((t) => t.youtubeId === id), id }
  const exact = list.find(
    (t) =>
      t.file.toLowerCase() === q.toLowerCase() ||
      t.stem.toLowerCase() === q.toLowerCase(),
  )
  if (exact) return { track: exact }
  const terms = normalize(q)
  check(terms, 'Enter a title or artist.')
  const words = terms.split(' ').filter((w) => w !== 'by')
  const matches = list.filter(
    (t) => words.length && words.every((w) => normalize(t.label).includes(w)),
  )
  const best = matches.filter(
    (t) =>
      normalize(t.title) === terms ||
      normalize(t.label) === terms ||
      normalize(t.artist + ' ' + t.title) === terms,
  )
  const candidates = best.length ? best : matches
  return candidates.length === 1
    ? { track: candidates[0] }
    : { choices: candidates }
}
