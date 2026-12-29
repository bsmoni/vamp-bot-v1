import sharp from 'sharp'
import { fileURLToPath } from 'node:url'
const emblem = fileURLToPath(new URL('../public/avatar.png', import.meta.url))
const plane = (width, height, background) =>
  sharp({ create: { width, height, channels: 4, background } })
const escape = (s) =>
  String(s)
    .replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch])
    .replace(/[\r\n\t]/g, ' ')
    .trim()
async function avatar(m) {
  const url = m.displayAvatarURL?.({ extension: 'png', size: 128 })
  if (
    !url ||
    !/^https:\/\/cdn\.discordapp\.com\/(avatars|guilds|embed)\//.test(url)
  )
    return emblem
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(1800),
      redirect: 'error',
    })
    if (!res.ok || !res.headers.get('content-type')?.startsWith('image/'))
      return emblem
    const bytes = Buffer.from(await res.arrayBuffer())
    return bytes.length <= 1024 * 1024 ? bytes : emblem
  } catch {
    return emblem
  }
}
async function label(value, size, shade, width, height, left, top) {
  const text = escape(value).slice(0, 75) || 'Vamp'
  const input = await sharp({
    text: {
      text: '<span foreground="' + shade + '">' + text + '</span>',
      font: 'DejaVu Sans Bold ' + size,
      rgba: true,
      width,
      height,
      wrap: 'word-char',
    },
  })
    .png()
    .toBuffer()
  return { input, left, top }
}
// A local PNG, not a remote card service. Names never enter raw markup.
export async function welcomeImage(g, m, kind) {
  const caption = {
    welcome: 'WELCOME',
    goodbye: 'GOODBYE',
    boosts: 'THANK YOU',
  }[kind]
  const photo = await sharp(await avatar(m), { limitInputPixels: 4000000 })
    .resize(136, 136)
    .greyscale()
    .png()
    .toBuffer()
  const stripe = await plane(4, 144, '#fafafa').png().toBuffer()
  const surface = await plane(840, 222, '#101011')
    .composite([
      { input: photo, left: 39, top: 43 },
      { input: stripe, left: 201, top: 39 },
      await label(caption, 16, '#c9c9ca', 530, 26, 236, 39),
      await label(
        m.displayName || m.user.username,
        33,
        '#ffffff',
        556,
        69,
        236,
        80,
      ),
      await label(
        g.name + '   /   ' + g.memberCount + ' members',
        17,
        '#d6d6d6',
        556,
        33,
        236,
        157,
      ),
    ])
    .png()
    .toBuffer()
  return { attachment: surface, name: 'vamp-greeting.png' }
}
