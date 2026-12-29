import sharp from 'sharp'
import { check } from './config.js'
import { transaction } from './db.js'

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
      !url.username &&
      !url.password &&
      !url.port &&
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
    check(
      false,
      'Could not download the image. Reattach it (up to 4 MB) and try again.',
    )
  }
  check(
    bytes.length === upload.size,
    'Image size changed. Reattach it and try again.',
  )
  return readGreetingFile(bytes)
}

export async function readGreetingFile(bytes) {
  check(
    Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= maxBytes,
    'Choose an image no larger than 4 MB.',
  )
  let meta
  try {
    meta = await sharp(bytes, {
      animated: true,
      limitInputPixels: maxPixels,
    }).metadata()
  } catch {
    check(false, 'That file is not a supported image.')
  }
  check(
    formats.has(meta.format) &&
      meta.width > 0 &&
      meta.height > 0 &&
      meta.width * (meta.pageHeight || meta.height) * (meta.pages || 1) <=
        maxPixels,
    'Use a PNG, JPEG, GIF or WebP with at most 24 million total pixels.',
  )
  return { format: meta.format, bytes }
}

export async function saveWelcomeImage(db, guild, upload) {
  const file = await readWelcomeUpload(upload)
  await changeWelcomeImage(db, guild, file)
}

function table(kind) {
  check(kind === 'welcome' || kind === 'goodbye', 'Invalid greeting.')
  return kind === 'welcome' ? 'welcome_images' : 'goodbye_images'
}

export async function writeGreetingImage(db, guild, kind, file) {
  const name = table(kind)
  if (!file) return db.query('DELETE FROM ' + name + ' WHERE guild=$1', [guild])
  await db.query(
    'INSERT INTO ' +
      name +
      '(guild,format,image) VALUES($1,$2,$3) ON CONFLICT(guild) DO UPDATE SET format=excluded.format,image=excluded.image',
    [guild, file.format, file.bytes],
  )
}

async function changeWelcomeImage(db, guild, file) {
  await transaction(db, async (c) => {
    // Lock the guild first, in the same order as dashboard updates.
    await c.query('UPDATE guilds SET revision=revision+1 WHERE id=$1', [guild])
    await writeGreetingImage(c, guild, 'welcome', file)
  })
}

export async function loadWelcomeImage(db, guild, kind = 'welcome') {
  const {
    rows: [row],
  } = await db.query(
    'SELECT format,image FROM ' + table(kind) + ' WHERE guild=$1',
    [guild],
  )
  return row
    ? {
        attachment: row.image,
        name:
          'vamp-' + kind + '.' + (row.format === 'jpeg' ? 'jpg' : row.format),
      }
    : null
}

export async function removeWelcomeImage(db, guild) {
  await changeWelcomeImage(db, guild, null)
}
