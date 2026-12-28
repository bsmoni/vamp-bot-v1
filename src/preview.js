// Offline dashboard preview. No Discord requests or billing; only binds to loopback.
import express from 'express'
import { web } from './web.js'
import { settings } from './config.js'
import { slash } from './commands.js'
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
  profile: { nick: 'Vamp', avatar: '/vamp.png' },
  commands: [{ name: 'rules', body: 'Read the server rules before you play.' }],
  panels: [],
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
demo.use(express.json({ limit: '1550kb' }))
demo.get('/api/g/:id', (req, res) =>
  res.json(data.find((g) => g.id === req.params.id)),
)
demo.post('/api/g/:id/:action', (req, res) => {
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
      g.settings = v.settings
      break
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
      g.panels.push({
        message: String(Date.now()),
        channel: v.channel,
        data: v,
      })
      break
    case 'remove-panel':
      g.panels = g.panels.filter((p) => p.message !== v.message)
      break
    default:
      return res.sendStatus(400)
  }
  res.json({ ok: true })
})
demo.use(web({}, {}, fake))
demo.listen(3090, '127.0.0.1', () =>
  console.log('Offline simulation only: ' + fake.base),
)
