import { search, catalog, root } from './library.js'
import { clean } from './common.js'
export { tracks } from './library.js'
import { join } from 'node:path'
import { ChannelType, PermissionFlagsBits as P } from 'discord.js'
import {
  createAudioPlayer,
  createAudioResource,
  joinVoiceChannel,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  entersState,
  NoSubscriberBehavior,
} from '@discordjs/voice'
import { check } from './config.js'
const api = 'https://api.audius.co/v1'
async function onlineSearch(query) {
  const q = String(query ?? '').trim()
  if (!q || q.length > 300 || /^https?:/i.test(q)) return null
  const url = new URL(api + '/tracks/search')
  url.searchParams.set('query', q.replace(/\s+by\s+/i, ' '))
  url.searchParams.set('limit', '50')
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw new Error('Music search unavailable')
  const { data } = await response.json()
  const normalize = (v) => String(v ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]+/g) ?? []
  const norm = v => normalize(v).join(' ')
  const variant = /\b(remix|bootleg|cover|karaoke|instrumental|sped up|slowed|screwed|chopped|nightcore|mashup|edit|rework|live|acoustic)\b/
  const requested = norm(q)
  const parts = q.split(/\s+by\s+/i)
  const explicit = variant.test(requested)
  const t = (Array.isArray(data) ? data : []).find(t => {
    if (!/^[a-zA-Z0-9]+$/.test(t.id ?? '') || ![true, 'true'].includes(t.is_streamable)) return false
    const title = norm(t.title)
    const artist = norm(t.user?.name)
    if (!explicit && (variant.test(title) || t.remix_of?.tracks?.length)) return false
    if (explicit) return normalize(q.replace(/\s+by\s+/i, ' ')).every(w => normalize(t.title + ' ' + t.user?.name).includes(w))
    const baseTitle = title.replace(/\s+(feat|ft|featuring)\s+.*$/, '')
    if (parts.length === 2) return artist === norm(parts[1]) && (title === norm(parts[0]) || baseTitle === norm(parts[0]))
    return [title, baseTitle].some(name => name && artist && (requested === name + ' ' + artist || requested === artist + ' ' + name))
  })
  return t ? { label: t.title + ' — ' + t.user?.name, stream: api + '/tracks/' + encodeURIComponent(t.id) + '/stream' } : null
}

export const players = new Map()
export function stop(gid) {
  const p = players.get(gid)
  if (!p) return
  players.delete(gid)
  clearTimeout(p.timer)
  p.audio.stop(true)
  if (p.vc.state.status !== VoiceConnectionStatus.Destroyed) p.vc.destroy()
}
function next(p) {
  if (players.get(p.gid) !== p) return
  clearTimeout(p.timer)
  if (p.current && p.repeat === 'queue' && p.queue.length < 30)
    p.queue.push(p.current)
  if (!p.current || p.repeat !== 'current') p.current = p.queue.shift()
  if (!p.current) {
    p.timer = setTimeout(() => stop(p.gid), 45000)
    return
  }
  try {
    const audio = createAudioResource(p.current.stream ?? join(p.current.directory ?? root, p.current.file), {
      inlineVolume: true,
    })
    audio.volume.setVolume(p.volume / 100)
    p.audio.play(audio)
  } catch {
    stop(p.gid)
  }
}
export async function music({ g, m, key, args }, dir = root) {
  if (key === 'tracks')
    return (
      catalog(dir)
        .map((t) => clean(t.label) + ' • ' + t.file)
        .join('\n')
        .slice(0, 1800) || 'No local tracks. Use /play with an artist and song to search Audius.'
    )
  let p = players.get(g.id)
  let track
  if (key === 'play') {
    const result = search(args.query ?? args.track, dir)
    if (!result.track && result.id)
      return (
        'This video has no matching audio in the server library. Watch on YouTube: https://www.youtube.com/watch?v=' +
        result.id
      )
    if (!result.track && result.choices.length)
      return (
        'Multiple matches. Try /play with the exact filename:\n' +
        result.choices
          .slice(0, 8)
          .map((t) => clean(t.label) + ' • ' + t.file)
          .join('\n')
          .slice(0, 1740)
      )
    track = result.track ? { ...result.track, directory: dir } : null
    if (!track) {
      try {
        track = await onlineSearch(args.query ?? args.track)
      } catch {
        check(false, 'Online music search is temporarily unavailable. Try again later.')
      }
    }
    check(track, 'No matching original track found on Audius or in the local library. Try song title by artist, or explicitly request a remix.')
    p = players.get(g.id)
  }
  const room = m.voice?.channel
  check(room?.type === ChannelType.GuildVoice, 'Join a voice channel first.')
  check(
    !p || p.room === room.id,
    'Join the voice channel where Vamp is playing.',
  )
  if (key === 'play') {
    if (!p) {
      check(
        room.permissionsFor(g.members.me)?.has([P.Connect, P.Speak]),
        'Give Vamp Connect and Speak in this channel.',
      )
      const vc = joinVoiceChannel({
        guildId: g.id,
        channelId: room.id,
        adapterCreator: g.voiceAdapterCreator,
        selfDeaf: true,
      })
      const audio = createAudioPlayer({
        behaviors: { noSubscriber: NoSubscriberBehavior.Stop },
      })
      p = {
        gid: g.id,
        room: room.id,
        vc,
        audio,
        queue: [],
        volume: 60,
        repeat: 'off',
        connecting: true,
      }
      players.set(g.id, p)
      vc.on('error', () => stop(g.id))
      vc.on(VoiceConnectionStatus.Disconnected, () => stop(g.id))
      audio.on('error', () => stop(g.id))
      audio.on(AudioPlayerStatus.Idle, () => next(p))
      try {
        await entersState(vc, VoiceConnectionStatus.Ready, 12000)
        vc.subscribe(audio)
        p.connecting = false
      } catch {
        stop(g.id)
        check(
          false,
          'Could not connect. Check voice permissions and outbound UDP.',
        )
      }
    }
    check(!p.connecting, 'Connecting. Please try again in a moment.')
    check(p.queue.length < 30, 'Queue full.')
    p.queue.push(track)
    if (!p.current) next(p)
    return (p.current === track ? 'Playing ' : 'Queued ') + clean(track.label)
  }
  check(p && !p.connecting, 'Nothing is playing.')
  if (key === 'queue')
    return [
      'Playing: ' + (p.current ? clean(p.current.label) : 'Nothing'),
      ...p.queue.map((t, i) => i + 1 + '. ' + clean(t.label)),
    ]
      .join('\n')
      .slice(0, 1850)
  if (key === 'nowplaying')
    return p.current ? clean(p.current.label) : 'Nothing is playing.'
  if (key === 'volume') {
    if (args.volume != null) {
      check(
        Number.isInteger(args.volume) && args.volume >= 0 && args.volume <= 100,
        'Use 0–100.',
      )
      p.volume = args.volume
      p.audio.state.resource?.volume?.setVolume(p.volume / 100)
    }
    return 'Volume: ' + p.volume + '%'
  }
  if (key === 'queue-repeat') {
    const mode = args.option.toLowerCase().trim()
    check(
      ['off', 'queue', 'current', 'current track', 'track'].includes(mode),
      'Choose off, queue or current track.',
    )
    p.repeat = mode.startsWith('current') || mode === 'track' ? 'current' : mode
    return 'Repeat: ' + p.repeat
  }
  if (key === 'queue-move' || key === 'queue-remove') {
    const from = args.position - 1,
      to = args.new_position - 1
    check(
      Number.isInteger(from) && from >= 0 && from < p.queue.length,
      'No queued track at that position.',
    )
    if (key === 'queue-move')
      check(
        Number.isInteger(to) && to >= 0 && to < p.queue.length,
        'Choose another position in the queue.',
      )
    const [item] = p.queue.splice(from, 1)
    if (key === 'queue-move') p.queue.splice(to, 0, item)
    return (key === 'queue-move' ? 'Moved ' : 'Removed ') + clean(item.label)
  }
  if (key === 'stop') {
    stop(g.id)
    return 'Stopped and cleared the queue.'
  }
  check(p.current, 'Nothing is playing.')
  if (key === 'pause') check(p.audio.pause(), 'Already paused.')
  if (key === 'resume') check(p.audio.unpause(), 'Not paused.')
  if (key === 'skip') {
    p.current = null
    p.audio.stop(true)
  }
  return { skip: 'Skipped.', pause: 'Paused.', resume: 'Resumed.' }[key]
}
