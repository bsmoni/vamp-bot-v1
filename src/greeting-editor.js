import { PermissionFlagsBits as P } from 'discord.js'
import { z } from 'zod'
import { check, id } from './config.js'
import { textChannel, update } from './permissions.js'
import { readGreetingFile, writeGreetingImage } from './welcome-upload.js'

const kind = z.enum(['welcome', 'goodbye'])
const link = z
  .object({
    label: z.string().trim().min(1).max(50),
    url: z
      .string()
      .trim()
      .max(512)
      .refine((value) => {
        if (
          !/^https:\/\/[^/]/i.test(value) ||
          /^https:\/\/[^/?#]*:\//i.test(value) ||
          /[\s\\]/.test(value) ||
          [...value].some((ch) => ch.charCodeAt(0) < 32)
        )
          return false
        try {
          const url = new URL(value)
          return (
            !url.username &&
            !url.password &&
            !url.port &&
            url.hostname.includes('.') &&
            !url.hostname.endsWith('.') &&
            !/^[\d.]+$/.test(url.hostname) &&
            url.href.length <= 512
          )
        } catch {
          return false
        }
      }),
  })
  .strict()
const design = z
  .object({
    title: z.string().trim().max(120),
    footer: z.string().trim().max(100),
    links: z.array(link).max(5),
  })
  .strict()
const greeting = z
  .object({
    kind,
    revision: z.number().int().nonnegative(),
    channel: id.or(z.literal('')),
    style: z.enum(['embed', 'card', 'text']),
    text: z.string().trim().min(1).max(400),
    seconds: z.number().int().min(0).max(60),
    ping: z.boolean(),
    design,
    image: z.string().min(1).max(5592408).nullable().optional(),
    dm: z
      .object({ enabled: z.boolean(), text: z.string().trim().min(1).max(400) })
      .strict()
      .optional(),
  })
  .strict()

// Never include attachment bytes in the dashboard's normal JSON response.
export async function greetingInfo(db, guild) {
  const {
    rows: [status],
  } = await db.query(
    "SELECT to_regclass('greeting_designs') IS NOT NULL AND to_regclass('goodbye_images') IS NOT NULL AND to_regclass('welcome_images') IS NOT NULL AS ready",
  )
  if (!status?.ready) return null
  const { rows } = await db.query(
    `SELECT k.kind, d.design, COALESCE(w.format,b.format) AS format
       FROM (VALUES ('welcome'), ('goodbye')) AS k(kind)
       LEFT JOIN greeting_designs d ON d.guild=$1 AND d.kind=k.kind
       LEFT JOIN welcome_images w ON w.guild=$1 AND k.kind='welcome'
       LEFT JOIN goodbye_images b ON b.guild=$1 AND k.kind='goodbye'`,
    [guild],
  )
  return Object.fromEntries(
    rows.map(({ kind, design, format }) => [kind, { design, format }]),
  )
}

export async function greetingDesign(db, guild, event) {
  const {
    rows: [row],
  } = await db.query(
    'SELECT design FROM greeting_designs WHERE guild=$1 AND kind=$2',
    [guild, event],
  )
  return row ? design.parse(row.design) : null
}

export async function editGreeting(ctx, input) {
  const { g, m, st } = ctx
  const result = greeting.safeParse(input)
  if (!result.success) {
    const field = result.error.issues[0].path[0]
    check(
      field !== 'design',
      'Use up to five links with a label and a valid HTTPS URL.',
    )
    check(
      field !== 'image',
      'Choose a PNG, JPG, GIF or WebP no larger than 4 MB.',
    )
    check(false, 'Check the greeting message and delivery settings.')
  }
  const v = result.data
  const k = v.kind
  const welcome = k === 'welcome'
  check(welcome || (!v.ping && !v.dm), 'Goodbyes cannot notify or DM members.')
  check(st.revision === v.revision, 'Settings changed. Reload before saving.')
  const info = await greetingInfo(ctx.db, g.id)
  check(info, 'Update and restart the bot on OriHost before saving greetings.')
  const hasImage = v.image === undefined ? !!info[k].format : !!v.image
  if (v.channel) {
    const dest = g.channels.cache.get(v.channel)
    check(
      textChannel(dest) && dest.permissionsFor(m)?.has(P.ViewChannel),
      'Choose a text channel you can see.',
    )
    check(
      !st.s.greetingRoutes.some((r) => r.kind === k && r.channel === v.channel),
      'This is already an extra greeting channel. Choose another, or remove the extra route in Discord first.',
    )
    const perms = dest.permissionsFor(g.members.me)
    check(
      perms?.has([P.ViewChannel, P.SendMessages]),
      'Vamp needs View Channel and Send Messages there.',
    )
    check(
      v.style !== 'embed' || perms.has(P.EmbedLinks),
      'Vamp needs Embed Links in that channel for embeds.',
    )
    check(
      !(hasImage || v.style === 'card') || perms.has(P.AttachFiles),
      'Give Vamp Attach Files in that channel to use an image or card.',
    )
    check(
      st.s.greetingRoutes.filter((r) => r.kind === k && r.channel !== st.s[k])
        .length < 5,
      'Use up to five channels per event.',
    )
  }
  let file
  if (v.image) {
    const bytes = Buffer.from(v.image, 'base64')
    check(bytes.toString('base64') === v.image, 'Choose a valid image file.')
    file = await readGreetingFile(bytes)
  }
  const patch = {
    [k]: v.channel,
    [k + 'Style']: v.style,
    [k + 'Text']: v.text,
    [k + 'Seconds']: v.seconds,
    ...(welcome ? { welcomePing: v.ping } : {}),
    ...(v.dm ? { welcomeDM: v.dm.enabled, welcomeDMText: v.dm.text } : {}),
  }
  // Only the selected event changes. Commit the settings, artwork and links
  // together using the same optimistic revision check as other settings.
  return update(ctx, patch, async (c) => {
    await c.query(
      'INSERT INTO greeting_designs(guild,kind,design) VALUES($1,$2,$3) ON CONFLICT(guild,kind) DO UPDATE SET design=excluded.design',
      [g.id, k, v.design],
    )
    if (v.image !== undefined) await writeGreetingImage(c, g.id, k, file)
  })
}
