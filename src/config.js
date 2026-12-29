import { PermissionsBitField, PermissionFlagsBits as P } from 'discord.js'
import { z } from 'zod'
export const id = z.string().regex(/^\d{17,20}$/)
export const prefix = z.string().regex(/^[,!.?~$%+;:=-]{1,8}$/)
export const defaultWelcomeDM =
  'You made it to {server}, {user.name}! Check the rules and say hello.'
const ref = id.or(z.literal('')).default('')
const greetingStyle = z.enum(['embed', 'card', 'text'])
const greetingRoute = z
  .object({
    kind: z.enum(['welcome', 'goodbye', 'boosts']),
    channel: id,
    text: z.string().trim().min(1).max(400),
    style: greetingStyle,
    seconds: z.number().int().min(0).max(60),
    ping: z.boolean(),
  })
  .strict()
export const settings = z
  .object({
    prefix: prefix.default(','),
    welcome: ref,
    welcomeDM: z.boolean().default(false),
    welcomeDMText: z
      .string()
      .trim()
      .min(1)
      .max(400)
      .default(defaultWelcomeDM),
    welcomeStyle: greetingStyle.default('card'),
    welcomePing: z.boolean().default(false),
    welcomeSeconds: z.number().int().min(0).max(60).default(0),
    goodbyeStyle: greetingStyle.default('embed'),
    goodbyeSeconds: z.number().int().min(0).max(60).default(0),
    greetingRoutes: z.array(greetingRoute).max(15).default([]),
    goodbye: ref,
    log: ref,
    suggestions: ref,
    category: ref,
    support: ref,
    lobby: ref,
    autorole: ref,
    voiceName: z.string().trim().min(1).max(70).default("{user}'s room"),
    voiceLimit: z.number().int().min(0).max(99).default(0),
    voiceRate: z.number().int().min(8).max(384).default(64),
    voicePanel: z.boolean().default(true),
    voiceRegion: z
      .enum([
        'auto',
        'brazil',
        'hongkong',
        'india',
        'japan',
        'rotterdam',
        'russia',
        'singapore',
        'south-korea',
        'southafrica',
        'sydney',
        'us-central',
        'us-east',
        'us-south',
        'us-west',
      ])
      .default('auto'),
    welcomeText: z
      .string()
      .trim()
      .min(1)
      .max(400)
      .default('Welcome to {server}, {user}!'),
    goodbyeText: z
      .string()
      .trim()
      .min(1)
      .max(400)
      .default('See you next time, {user}.'),
    spam: z.boolean().default(false),
    links: z.boolean().default(false),
    raid: z.boolean().default(false),
    xp: z.boolean().default(true),
    color: z
      .string()
      .regex(/^#[a-fA-F0-9]{6}$/)
      .default('#e6e6e6'),
    footer: z.string().trim().min(1).max(60).default('Vamp'),
  })
  .strict()
export const response = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),
    body: z.string().trim().min(1).max(1500),
  })
  .strict()
export const perms = new PermissionsBitField([
  P.ViewChannel,
  P.SendMessages,
  P.AddReactions,
  P.EmbedLinks,
  P.ReadMessageHistory,
  P.AttachFiles,
  P.ManageMessages,
  P.ManageChannels,
  P.ManageNicknames,
  P.ManageThreads,
  P.PinMessages,
  P.ManageRoles,
  P.KickMembers,
  P.BanMembers,
  P.ModerateMembers,
  P.Connect,
  P.Speak,
  P.MoveMembers,
  P.UseVAD,
  P.SetVoiceChannelStatus,
  P.ChangeNickname,
]).bitfield.toString()
export const safe = { parse: [], repliedUser: false }
export const invite = (app) =>
  'https://discord.com/oauth2/authorize?' +
  new URLSearchParams({
    client_id: app,
    scope: 'bot applications.commands',
    permissions: perms,
    integration_type: '0',
  })
export class UserError extends Error {}
export function check(ok, msg) {
  if (!ok) throw new UserError(msg)
}
export function config(env = process.env) {
  const app = id.parse(env.DISCORD_CLIENT_ID)
  const base = new URL(env.PUBLIC_URL)
  if (
    base.href !== base.origin + '/' ||
    base.username ||
    (base.protocol !== 'https:' &&
      !(
        base.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(base.hostname)
      ))
  )
    throw Error('Use an HTTPS origin or localhost for PUBLIC_URL.')
  for (const key of ['DISCORD_TOKEN', 'DISCORD_CLIENT_SECRET', 'DATABASE_URL'])
    if (!env[key]?.trim()) throw Error('Missing ' + key)
  const dashboard = env.DASHBOARD_URL?.trim() ? new URL(env.DASHBOARD_URL) : base
  if (
    dashboard !== base &&
    (dashboard.protocol !== 'https:' || dashboard.href !== dashboard.origin + '/')
  )
    throw Error('Use an HTTPS origin for DASHBOARD_URL.')
  return {
    app,
    dashboard: dashboard.origin,
    sku: env.PREMIUM_SKU_ID ? id.parse(env.PREMIUM_SKU_ID) : null,
    base: base.origin,
    token: env.DISCORD_TOKEN,
    secret: env.DISCORD_CLIENT_SECRET,
    db: env.DATABASE_URL,
    port: z.coerce
      .number()
      .int()
      .min(1)
      .max(65535)
      .parse(env.PORT || 3000),
    testGuild: env.TEST_GUILD_ID ? id.parse(env.TEST_GUILD_ID) : null,
    proxy: env.TRUST_PROXY === '1',
  }
}
