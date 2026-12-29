import sharp from 'sharp'
import { check } from './config.js'

const maxBytes = 4 * 1024 * 1024
const maxPixels = 24000000
const formats = new Set(['png', 'jpeg', 'gif', 'webp'])

// Only accept a real Discord upload; do not download arbitrary URLs.
// Persist bytes rather than the signed URL, which expires.
export async function readWelcomeUpload(upload, download = fetch) {
  check(upload, 'Attach a PNG, JPEG, GIF or WebP to this command.')
  check(
    Number.isInteger(upload.size) && upload.size > 0 && upload.size <= maxBytes,
    'Choose an image no larger than 4 MB.',
  )
  let url
  try {
    url = new URL(upload.url)
  } catch {
    check(false, 'Upload an image directly to Discord.')
  }
  check(
    url.protocol === 'https:' &&
      ['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname) &&
      !url.username && !url.password && !url.port &&
      /^\/attachments\/\d+\/\d+\//.test(url.pathname),
    'Upload an image directly to Discord.',
  )
  let bytes
  try {
    const res = await download(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok || !res.body) throw Error('Download failed')
    const reader = res.body.getReader()
    const chunks = []
    let size = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.length
        if (size > maxBytes) {
          await reader.cancel()
          throw Error('Image too large')
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
    bytes = Buffer.concat(chunks, size)
  } catch {
    check(false, 'Could not download the image. Reattach it (up to 4 MB) and try again.')
  }
  check(bytes.length === upload.size, 'Image size changed. Reattach it and try again.')
  let meta
  try {
    meta = await sharp(bytes, { animated: true, limitInputPixels: maxPixels }).metadata()
  } catch {
    check(false, 'That file is not a supported image.')
  }
  check(
    formats.has(meta.format) &&
      meta.width > 0 &&
      meta.height > 0 &&
      meta.width * (meta.pageHeight || meta.height) * (meta.pages || 1) <= maxPixels,
    'Use a PNG, JPEG, GIF or WebP with at most 24 million total pixels.',
  )
  return { format: meta.format, bytes }
}

export async function saveWelcomeImage(db, guild, upload) {
  const { format, bytes } = await readWelcomeUpload(upload)
  await db.query(
    'INSERT INTO welcome_images(guild,format,image) VALUES($1,$2,$3) ON CONFLICT(guild) DO UPDATE SET format=excluded.format,image=excluded.image',
    [guild, format, bytes],
  )
}

export async function loadWelcomeImage(db, guild) {
  const { rows: [row] } = await db.query(
    'SELECT format,image FROM welcome_images WHERE guild=$1',
    [guild],
  )
  return row
    ? { attachment: row.image, name: 'vamp-welcome.' + (row.format === 'jpeg' ? 'jpg' : row.format) }
    : null
}

export async function removeWelcomeImage(db, guild) {
  await db.query('DELETE FROM welcome_images WHERE guild=$1', [guild])
}
