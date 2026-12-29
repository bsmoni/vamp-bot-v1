import { catalog, root } from './library.js'
import { clean } from './common.js'
import { ChannelType, PermissionFlagsBits as P } from 'discord.js'
import { check } from './config.js'
export { tracks } from './library.js'
export const players = new Map()
const locks = new Map()
async function serial(gid, fn) {
  const previous = locks.get(gid) ?? Promise.resolve()
  const task = previous.catch(() => {}).then(fn)
  locks.set(gid, task)
  try { return await task } finally { if (locks.get(gid) === task) locks.delete(gid) }
}
function identifier(query) {
  const q = String(query ?? '').trim()
  check(q && q.length <= 300, 'Enter a song title or YouTube link (300 characters maximum).')
  if (/^[a-z][a-z\d+.-]*:/i.test(q)) {
    let u
    try { u = new URL(q) } catch { check(false, 'Invalid music URL.') }
    check(u.protocol === 'https:' && !u.username && !u.password && !u.port && ['youtube.com','www.youtube.com','music.youtube.com','m.youtube.com','youtu.be'].includes(u.hostname), 'Use an HTTPS YouTube link.')
    return u.href
  }
  const platform = process.env.LAVALINK_SEARCH_PLATFORM === 'ytsearch' ? 'ytsearch' : 'ytmsearch'
  return `${platform}:${q}`
}
async function resolve(node, query) {
  const id = identifier(query)
  const result = await node.rest.resolve(id)
  check(result && result.loadType !== 'error', 'Music search unavailable.')
  const candidates = result.loadType === 'track' ? [result.data] : result.loadType === 'search' ? result.data : result.loadType === 'playlist' ? result.data.tracks : []
  const variant = /\b(remix|cover|karaoke|instrumental|sped up|slowed|nightcore|mashup|live|acoustic)\b/i
  const track = candidates.find(t => t.encoded && (!id.includes('search:') || variant.test(query) || !variant.test(t.info.title)))
  check(track, 'No matching track found. Try song title by artist.')
  return { encoded: track.encoded, label: `${track.info.title} — ${track.info.author}` }
}
async function close(p) {
  if (players.get(p.gid) !== p) return
  players.delete(p.gid)
  clearTimeout(p.timer)
  try { await p.manager.leaveVoiceChannel(p.gid) } catch (e) { console.error('Music disconnect:', e.message) }
}
export function stop(gid) { return serial(gid, async () => { const p = players.get(gid); if (p) await close(p) }) }
async function next(p, repeat = true) {
  if (players.get(p.gid) !== p) return
  clearTimeout(p.timer)
  if (repeat && p.current && p.repeat === 'queue' && p.queue.length < 30) p.queue.push(p.current)
  if (!repeat || !p.current || p.repeat !== 'current') p.current = p.queue.shift()
  p.paused = false
  if (!p.current) { p.timer = setTimeout(() => { if (players.get(p.gid) === p && !p.current) void stop(p.gid) }, 45000); return }
  try { await p.player.playTrack({ track: { encoded: p.current.encoded }, options: { paused: false, volume: p.volume } }) }
  catch (e) { await close(p); throw e }
}
export async function music({ g, m, key, args = {} }, dir = root) {
  if (key === 'tracks') return catalog(dir).map(t => clean(t.label) + ' • ' + t.file).join('\n').slice(0,1800) || 'No local tracks. Use /play to search YouTube.'
  return serial(g.id, async () => {
    let p = players.get(g.id)
    const room = m.voice?.channel
    check(room?.type === ChannelType.GuildVoice, 'Join a voice channel first.')
    check(!p || p.room === room.id, 'Join the voice channel where Vamp is playing.')
    if (key === 'play') {
      const manager = g.client?.shoukaku ?? m.client?.shoukaku
      check(manager, 'Lavalink is not initialized.')
      const node = p?.player.node ?? manager.getIdealNode()
      check(node, 'Lavalink is not connected. Try again later.')
      const track = await resolve(node, args.query ?? args.track)
      if (!p) {
        check(room.permissionsFor(g.members.me)?.has([P.Connect,P.Speak]), 'Give Vamp Connect and Speak in this channel.')
        const player = await manager.joinVoiceChannel({ guildId:g.id, channelId:room.id, shardId:g.shardId, deaf:true })
        p = { gid:g.id, room:room.id, manager, player, queue:[], volume:60, repeat:'off', paused:false }
        players.set(g.id,p)
        const advance = event => { if (['replaced','stopped','cleanup'].includes(event?.reason)) return; void serial(g.id, async () => { if (players.get(g.id) === p) await next(p, event?.reason === 'finished') }).catch(e => console.error('Music advance:',e.message)) }
        player.on('end', advance)
        player.on('closed', () => { void serial(g.id, () => close(p)) })
        player.on('exception', e => console.error('Music track exception:', e))
      }
      check(p.queue.length < 30, 'Queue full.')
      p.queue.push(track)
      if (!p.current) await next(p)
      return (p.current === track ? 'Playing ' : 'Queued ') + clean(track.label)
    }
    check(p, 'Nothing is playing.')
    if (key === 'queue') return ['Playing: ' + (p.current ? clean(p.current.label) : 'Nothing'), ...p.queue.map((t,i) => `${i+1}. ${clean(t.label)}`)].join('\n').slice(0,1850)
    if (key === 'nowplaying') return p.current ? clean(p.current.label) : 'Nothing is playing.'
    if (key === 'volume') {
      if (args.volume != null) { check(Number.isInteger(args.volume) && args.volume >= 0 && args.volume <= 100, 'Use 0–100.'); await p.player.setGlobalVolume(args.volume); p.volume = args.volume }
      return `Volume: ${p.volume}%`
    }
    if (key === 'queue-repeat') {
      const mode = String(args.option ?? '').toLowerCase().trim()
      check(['off','queue','current','current track','track'].includes(mode), 'Choose off, queue or current track.')
      p.repeat = mode.startsWith('current') || mode === 'track' ? 'current' : mode
      return 'Repeat: ' + p.repeat
    }
    if (key === 'queue-move' || key === 'queue-remove') {
      const from = args.position - 1, to = args.new_position - 1
      check(Number.isInteger(from) && from >= 0 && from < p.queue.length, 'No queued track at that position.')
      if (key === 'queue-move') check(Number.isInteger(to) && to >= 0 && to < p.queue.length, 'Choose another position in the queue.')
      const [item] = p.queue.splice(from,1)
      if (key === 'queue-move') p.queue.splice(to,0,item)
      return (key === 'queue-move' ? 'Moved ' : 'Removed ') + clean(item.label)
    }
    if (key === 'stop') { await close(p); return 'Stopped and cleared the queue.' }
    check(p.current, 'Nothing is playing.')
    if (key === 'pause' || key === 'resume') { const paused = key === 'pause'; check(p.paused !== paused, paused ? 'Already paused.' : 'Not paused.'); await p.player.setPaused(paused); p.paused = paused; return paused ? 'Paused.' : 'Resumed.' }
    if (key === 'skip') { if (!p.queue.length) await p.player.stopTrack(); await next(p,false); return 'Skipped.' }
  })
}
