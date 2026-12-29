// Offline dashboard preview. No Discord requests or billing; only binds to loopback.
import express from 'express'
import { web } from './web.js'
import { settings, defaultWelcomeDM } from './config.js'
import { slash } from './commands.js'
import { panelData } from './ticket-panels.js'
import { readGreetingFile } from './welcome-upload.js'
const demo = express()
const fake = { app: '100000000000000000', base: 'http://127.0.0.1:3090' }
const names = ['Midnight RP', 'After Hours']
const servers = names.map((name, i) => ({
  name,
  id: '100000000000000' + (100 + i),
}))
const channels = [
  'support',
  'applications',
  'staff-log',
  'welcome',
  'Tickets',
  'Applications',
  'Join to Create',
].map((name, i) => ({
  name,
  id: '100000000000000' + (200 + i),
  type: i === 6 ? 2 : i >= 4 ? 4 : 0,
}))
const roles = [
  { id: '100000000000000300', name: 'Support Team' },
  { id: '100000000000000301', name: 'Recruitment' },
]
const data = servers.map((g, i) => ({
  ...g,
  defaultWelcomeDM,
  channels,
  roles,
  rate: 96,
  premium: i === 1,
  subscribed: true,
  linked: i === 1,
  sponsored: i === 1,
  settings: settings.parse({
    lobby: '100000000000000206',
    category: '100000000000000204',
    support: '100000000000000300',
    log: '100000000000000202',
  }),
  checkout: null,
  revision: 0,
  member: {
    display: 'Preview',
    username: 'preview',
    count: 128,
    boosts: 4,
    id: '100000000000000001',
  },
  greetings: {
    welcome: { design: null, format: null },
    goodbye: { design: null, format: null },
  },
  images: {},
  profile: { nick: 'Vamp', avatar: '/vamp.png' },
  commands: [{ name: 'rules', body: 'Read the server rules before you play.' }],
  ticketEditorReady: true,
  ticketLogs: [channels[2].id],
  tickets: i
    ? []
    : [
        {
          channel: channels[1].id,
          uid: '100000000000000017',
          created: new Date(),
          claimant: null,
          claims: true,
          canClose: true,
        },
      ],
  panels: i
    ? []
    : [
        {
          channel: channels[0].id,
          message: '100000000000000455',
          data: {
            channel: channels[0].id,
            title: 'Support',
            description: 'Choose a topic to open a private ticket.',
            options: ['General support', 'Purchase'].map((label) => ({
              label,
              description: '',
              category: channels[4].id,
              support: roles[0].id,
            })),
          },
        },
      ],
  activity: [],
}))
demo.get('/api/me', (_, res) =>
  res.json({
    username: 'Preview',
    user: 'Preview',
    csrf: 'demo',
    servers,
    invite: 'https://discord.com/developers/applications',
    commands: slash().map((c) => ({
      name: c.name,
      description: c.description,
      sub: c.options.filter((a) => a.type <= 2).map((a) => a.name),
    })),
  }),
)
demo.use(express.json({ limit: '6mb' }))
demo.get('/api/g/:id/greetings/:kind/image', (req, res) => {
  const g = data.find((g) => g.id === req.params.id)
  const k = req.params.kind
  if (!['welcome', 'goodbye'].includes(k) || !g?.images[k])
    return res.sendStatus(404)
  res.type(g.greetings[k].format).send(g.images[k])
})
demo.get('/api/g/:id', (req, res) =>
  res.json(
    data.find((g) => g.id === req.params.id),
    (key, value) => (key === 'images' ? undefined : value),
  ),
)
demo.post('/api/g/:id/:action', async (req, res) => {
  const g = data.find((g) => g.id === req.params.id),
    v = req.body
  if (
    !g ||
    req.get('origin') !== fake.base ||
    req.get('x-vamp-csrf') !== 'demo'
  )
    return res.sendStatus(403)
  switch (req.params.action) {
    case 'activate':
    case 'unlink':
      g.premium = g.linked = g.sponsored = req.params.action === 'activate'
      if (!g.premium) g.profile = { nick: 'Vamp', avatar: '/vamp.png' }
      break
    case 'settings':
      if (g.revision !== v.revision)
        return res.status(400).json({ error: 'Reload before saving.' })
      g.settings = v.settings
      g.revision++
      break
    case 'greetings': {
      const k = v.kind
      if (!['welcome', 'goodbye'].includes(k) || g.revision !== v.revision)
        return res.status(400).json({ error: 'Reload before saving.' })
      let file
      if (v.image) {
        try {
          file = await readGreetingFile(Buffer.from(v.image, 'base64'))
        } catch {
          return res.status(400).json({ error: 'Choose a supported image.' })
        }
      }
      g.settings[k] = v.channel
      g.settings[k + 'Text'] = v.text
      g.settings[k + 'Style'] = v.style
      g.settings[k + 'Seconds'] = v.seconds
      if (k === 'welcome') {
        g.settings.welcomePing = v.ping
        g.settings.welcomeDM = v.dm.enabled
        g.settings.welcomeDMText = v.dm.text
      }
      const info = g.greetings[k]
      info.design = v.design
      if (v.image !== undefined) {
        g.images[k] = file?.bytes
        info.format = file?.format || null
      }
      g.revision++
      break
    }
    case 'custom':
      g.commands = g.commands.filter((c) => c.name !== v.name)
      g.commands.push(v)
      break
    case 'delete':
      g.commands = g.commands.filter((c) => c.name !== v.name)
      break
    case 'profile':
      g.profile = {
        nick: v.nick,
        avatar: v.reset ? '/vamp.png' : v.image || g.profile.avatar,
      }
      break
    case 'panel':
    case 'edit-panel': {
      const result = panelData.safeParse(v.data || v)
      if (!result.success)
        return res.status(400).json({ error: 'Check the panel settings.' })
      const next = result.data
      const message = v.message || String(Date.now())
      g.panels = g.panels.filter((p) => p.message !== message)
      g.panels.push({ message, channel: next.channel, data: next })
      break
    }
    case 'ticket-action': {
      const t = g.tickets.find((t) => t.channel === v.channel)
      if (!t) return res.sendStatus(404)
      if (v.key === 'close') g.tickets = g.tickets.filter((x) => x !== t)
      else t.claimant = v.key === 'claim' ? g.member.id : null
      break
    }
    case 'remove-panel':
      g.panels = g.panels.filter((p) => p.message !== v.message)
      break
    default:
      return res.sendStatus(400)
  }
  res.json({ ok: true, revision: g.revision })
})
demo.use(web({}, {}, fake))
demo.listen(3090, '127.0.0.1', () =>
  console.log('Offline simulation only: ' + fake.base),
)
