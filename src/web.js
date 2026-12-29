import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { parseCookie, stringifySetCookie } from 'cookie'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import {
  check, id, invite, UserError, settings, defaultWelcomeDM,
} from './config.js'
import { staff, live, visibleChannels, update, above } from './permissions.js'
import { state, customize } from './db.js'
import {
  publishPanel,
  removePanel,
  editPanel,
  manageTicket,
} from './tickets.js'
import { canLog, ticketReady } from './ticket-panels.js'
import { PermissionFlagsBits as P } from 'discord.js'
import { brand, storeLink, personal, linkPremium } from './subscription.js'
import { validated, slash } from './commands.js'
import { editGreeting, greetingInfo } from './greeting-editor.js'
import { loadWelcomeImage } from './welcome-upload.js'
const token = () => randomBytes(32).toString('hex')
const hash = (s) => createHash('sha256').update(s).digest('hex')
const equal = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)))
const api = 'https://discord.com/api/v10'
async function discord(path, opts) {
  const r = await fetch(api + path, {
    ...opts,
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
  })
  check(r.ok, 'Discord login failed. Please try again.')
  return r.json()
}
export function web(client, db, conf, access = {}) {
  const app = express()
  const ready = access.ready ?? (() => client.isReady())
  app.disable('x-powered-by')
  if (conf.proxy) app.set('trust proxy', 1)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'https://cdn.discordapp.com', 'data:', 'blob:'],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'none'"],
          upgradeInsecureRequests: null,
        },
      },
      referrerPolicy: { policy: 'same-origin' },
      strictTransportSecurity: conf.base.startsWith('https:')
        ? undefined
        : false,
    }),
  )
  const dir = fileURLToPath(new URL('../public/', import.meta.url))
  app.use(express.static(dir, { dotfiles: 'deny', index: 'index.html' }))
  for (const face of ['manrope', 'space-grotesk'])
    app.get('/' + face + '.woff2', (_, res) =>
      res.sendFile(
        fileURLToPath(
          new URL(
            '../node_modules/@fontsource-variable/' +
              face +
              '/files/' +
              face +
              '-latin-wght-normal.woff2',
            import.meta.url,
          ),
        ),
      ),
    )
  app.get('/health', async (_, res) => {
    await db.query('SELECT 1')
    const online = ready()
    res.status(online ? 200 : 503).json({ ready: online })
  })
  app.use(
    rateLimit({
      windowMs: 60000,
      limit: 100,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    }),
  )
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    req.cookies = parseCookie(req.headers.cookie || '')
    next()
  })
  const secure = conf.base.startsWith('https:'),
    cookieName = secure ? '__Host-vamp' : 'vamp'
  const set = (res, name, value, maxAge) =>
    res.append(
      'Set-Cookie',
      stringifySetCookie({
        name,
        value,
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure,
        maxAge,
      }),
    )
  const callback = conf.base + '/auth/callback'
  app.get('/auth/login', (_, res) => {
    const state = token()
    set(res, 'vamp_state', state, 600)
    res.redirect(
      'https://discord.com/oauth2/authorize?' +
        new URLSearchParams({
          client_id: conf.app,
          response_type: 'code',
          scope: 'identify guilds',
          redirect_uri: callback,
          state,
        }),
    )
  })
  app.get('/auth/callback', async (req, res) => {
    const prev = req.cookies.vamp_state
    set(res, 'vamp_state', '', 0)
    check(
      equal(req.query.state, prev) && typeof req.query.code === 'string',
      'Log in again.',
    )
    const grant = await discord('/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: conf.app,
        client_secret: conf.secret,
        grant_type: 'authorization_code',
        redirect_uri: callback,
        code: req.query.code,
      }),
    })
    const headers = { Authorization: 'Bearer ' + grant.access_token }
    const [me, guilds] = await Promise.all([
      discord('/users/@me', { headers }),
      discord('/users/@me/guilds?limit=200', { headers }),
    ])
    const session = token()
    await db.query(
      "INSERT INTO sessions(hash,uid,username,csrf,expires,guilds) VALUES($1,$2,$3,$4,now()+interval '8 hours',$5)",
      [
        hash(session),
        id.parse(me.id),
        me.username,
        token(),
        guilds.map((g) => g.id),
      ],
    )
    set(res, cookieName, session, 28800)
    res.redirect('/')
  })
  app.use('/api', async (req, res, next) => {
    const sid = req.cookies[cookieName]
    req.user = sid
      ? (
          await db.query(
            'SELECT * FROM sessions WHERE hash=$1 AND expires>now()',
            [hash(sid)],
          )
        ).rows[0]
      : null
    if (req.method !== 'GET') {
      if (
        !req.user ||
        req.get('origin') !== conf.base ||
        !equal(req.get('x-vamp-csrf'), req.user.csrf)
      )
        return res.status(403).json({ error: 'Sign in again to continue.' })
    }
    next()
  })
  app.get('/api/me', async (req, res) => {
    const u = req.user
    const servers = []
    if (u && access.servers) servers.push(...(await access.servers(u)))
    else if (u)
      for (const gid of u.guilds) {
        const g = client.guilds.cache.get(gid)
        if (!g?.available) continue
        const m =
          g.members.cache.get(u.uid) || (await live(g, u.uid).catch(() => null))
        if (staff(m))
          servers.push({
            id: g.id,
            name: g.name,
            icon: g.iconURL({ size: 64 }),
          })
      }
    res.json({
      invite: invite(conf.app),
      checkout: storeLink(conf.app, conf.sku),
      subscribed: u
        ? await personal(db, client, conf, u.uid).catch(() => null)
        : false,
      user: u?.username,
      csrf: u?.csrf,
      servers,
      ready: ready(),
      commands: slash().map((c) => ({
        name: c.name,
        description: c.description,
        sub: c.options
          .filter((a) => a.type === 1 || a.type === 2)
          .map((a) => a.name),
      })),
    })
  })
  app.post('/api/logout', async (req, res) => {
    await db.query('DELETE FROM sessions WHERE hash=$1', [req.user.hash])
    set(res, cookieName, '', 0)
    res.json({ ok: true })
  })
  app.use('/api/g/:gid', async (req, res, next) => {
    const gid = req.params.gid
    if (!req.user?.guilds.includes(gid))
      return res.status(403).json({ error: 'No access to this server.' })
    const g = access.guild
      ? await access.guild(gid, req.user.uid)
      : client.guilds.cache.get(gid)
    if (!g?.available)
      return res.status(403).json({ error: 'No access to this server.' })
    const m = access.guild
      ? g.members.cache.get(req.user.uid)
      : await live(g, req.user.uid).catch(() => null)
    if (!staff(m))
      return res.status(403).json({ error: 'Manage Server is required.' })
    req.ctx = { g, m, db, conf, st: await state(db, g.id) }
    next()
  })
  app.get('/api/g/:gid', async (req, res) => {
    const { g, m, st } = req.ctx
    const channels = visibleChannels(g, m)
    const ticketVersion = await ticketReady(db)
    const [greetings, cmds, panels, activity, tickets] = await Promise.all([
      greetingInfo(db, g.id),
      db.query('SELECT name,body FROM responses WHERE guild=$1 ORDER BY name', [
        g.id,
      ]),
      db.query(
        "SELECT message,channel,data FROM panels WHERE guild=$1 AND kind='ticket' ORDER BY message DESC",
        [g.id],
      ),
      db.query(
        'SELECT action,created,actor FROM audit WHERE guild=$1 ORDER BY id DESC LIMIT 30',
        [g.id],
      ),
      db.query(
        'SELECT channel,uid,claimant,created,closing,' +
          (ticketVersion ? "policy->>'claims' AS claims" : 'NULL AS claims') +
          ' FROM tickets WHERE guild=$1 AND channel IS NOT NULL ORDER BY created DESC',
        [g.id],
      ),
    ])
    const visible = new Set(channels.map((c) => c.id))
    res.json({
      name: g.name,
      settings: st.s,
      defaultWelcomeDM,
      greetings,
      member: {
        display: m.displayName,
        username: m.user.username,
        id: m.id,
        count:
          g.memberCount || g.approximateMemberCount || g.members.cache.size,
        boosts: g.premiumSubscriptionCount || 0,
      },
      revision: st.revision,
      premium: st.premium,
      subscribed: await personal(db, client, conf, m.id).catch(() => null),
      linked: st.sponsor === m.id,
      sponsored: !!st.sponsor,
      until: st.premium_until,
      checkout: storeLink(conf.app, conf.sku),
      channels,
      roles: g.roles.cache
        .filter((r) => r.id !== g.id && !r.managed && above(m, r))
        .map((r) => ({ id: r.id, name: r.name })),
      profile: {
        nick: g.members.me.nickname || '',
        avatar: g.members.me.displayAvatarURL({ size: 256 }),
      },
      commands: cmds.rows,
      panels: panels.rows.filter((p) => visible.has(p.channel)),
      ticketEditorReady: ticketVersion,
      ticketLogs: channels
        .filter((c) => canLog(g, g.channels.cache.get(c.id)))
        .map((c) => c.id),
      tickets: tickets.rows.flatMap((t) => {
        const perm = g.channels.cache.get(t.channel)?.permissionsFor(m)
        if (!perm?.has([P.ViewChannel, P.ReadMessageHistory])) return []
        return [
          {
            ...t,
            claims: t.claims !== 'false',
            canClose: perm.has(P.ManageChannels),
          },
        ]
      }),
      activity: activity.rows,
      rate: g.maximumBitrate / 1000,
    })
  })
  app.get('/api/g/:gid/greetings/:kind/image', async (req, res) => {
    const { g, db } = req.ctx
    const { kind } = req.params
    const info = await greetingInfo(db, g.id)
    if (!['welcome', 'goodbye'].includes(kind) || !info?.[kind]?.format)
      return res.sendStatus(404)
    const file = await loadWelcomeImage(db, g.id, kind)
    if (!file) return res.sendStatus(404)
    res.type(file.name).send(file.attachment)
  })
  // Only this authenticated route accepts a base64-encoded 4 MiB image.
  app.post(
    '/api/g/:gid/greetings',
    express.json({ limit: '6mb', strict: true }),
    async (req, res) => {
      const revision = await editGreeting(req.ctx, req.body)
      res.json({ ok: true, revision })
    },
  )
  app.use('/api/g/:gid', express.json({ limit: '1550kb', strict: true }))
  app.post('/api/g/:gid/:action', async (req, res) => {
    const ctx = req.ctx,
      { g, m, st } = ctx,
      input = req.body
    const action = req.params.action
    if (action === 'settings') {
      const data = z
        .object({ settings, revision: z.number().int() })
        .strict()
        .parse(input)
      check(
        data.revision === st.revision,
        'Settings changed. Refresh this page.',
      )
      if (!st.premium)
        check(
          data.settings.color === st.s.color &&
            data.settings.footer === st.s.footer,
          'Premium is required for custom styles.',
        )
      check(
        JSON.stringify(data.settings.greetingRoutes) ===
          JSON.stringify(st.s.greetingRoutes),
        'Edit extra greeting channels using /config in Discord.',
      )
      for (const kind of ['welcome', 'goodbye']) {
        const channel = data.settings[kind]
        if (!channel || channel === st.s[kind]) continue
        const extra = st.s.greetingRoutes.filter((r) => r.kind === kind)
        check(
          !extra.some((r) => r.channel === channel),
          'That is already an extra greeting channel. Choose a different channel.',
        )
        check(extra.length < 5, 'Use up to five channels per event.')
      }
      const revision = await update(ctx, data.settings)
      return res.json({ ok: true, revision })
    } else if (action === 'custom' || action === 'delete') {
      const c = validated(
        input.name,
        action === 'delete' ? 'delete' : input.body,
      )
      await customize(
        db,
        g.id,
        m.id,
        c.name,
        action === 'delete' ? null : c.body,
      )
    } else if (action === 'panel' || action === 'edit-panel') {
      const ready = await ticketReady(db)
      check(ready, 'Update and restart the bot on OriHost first.')
      if (action === 'panel') await publishPanel(ctx, input)
      else await editPanel(ctx, input)
    } else if (action === 'remove-panel') {
      await removePanel(ctx, id.parse(input.message), input.version)
    } else if (action === 'ticket-action') {
      const { channel, key } = z
        .object({ channel: id, key: z.enum(['claim', 'unclaim', 'close']) })
        .strict()
        .parse(input)
      const ch = g.channels.cache.get(channel)
      check(
        ch?.permissionsFor(m)?.has([P.ViewChannel, P.ReadMessageHistory]),
        'You need access to this ticket.',
      )
      if (key === 'close')
        check(
          ch.permissionsFor(m)?.has(P.ManageChannels),
          'Manage Channels is required to close tickets here.',
        )
      const result = await manageTicket({ ...ctx, ch, key })
      if (result.after) await result.after()
    } else if (action === 'profile') await brand(ctx, input)
    else if (action === 'refresh') {
      check(conf.sku, 'Checkout is not configured.')
      await personal(db, client, conf, m.id, true)
    } else if (action === 'activate' || action === 'unlink') {
      z.object({}).strict().parse(input)
      await linkPremium(ctx, action === 'activate')
    } else return res.sendStatus(404)
    res.json({ ok: true })
  })
  app.use((e, req, res, next) => {
    if (res.headersSent) return next(e)
    const known =
      e instanceof UserError || e.name === 'ZodError' || e.status === 413
    if (!known) console.error('Dashboard error:', e.name, e.code || '')
    res.status(known ? 400 : 503).json({
      error:
        e instanceof UserError
          ? e.message
          : known
            ? 'Check the fields or file size.'
            : 'Could not complete that request. Check the bot’s permissions and try again.',
    })
  })
  return app
}
