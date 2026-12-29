const $ = (s) => document.querySelector(s),
  root = $('#root')
let me,
  g,
  server,
  view,
  notice,
  locked = false
let greetingKind = 'welcome'
const el = (tag, props = {}, ...nodes) => {
  const n = document.createElement(tag)
  for (const [key, v] of Object.entries(props))
    if (key === 'class') n.className = v
    else n[key] = v
  n.append(...nodes.filter((v) => v != null))
  return n
}
const p = (text) => el('p', {}, text),
  h = (text) => el('h2', {}, text),
  button = (label, fn, cls = '') =>
    el('button', { type: 'button', class: cls, onclick: fn }, label)
const box = (...children) => el('section', { class: 'box' }, ...children)
const line = (...children) => el('div', { class: 'line' }, ...children)
const grid = (...children) => el('div', { class: 'grid' }, ...children)
const label = (title, field) => el('label', {}, title, field)
const input = (value = '', maxLength = 100, type = 'text') =>
  el('input', { type, value, maxLength })
const select = (choices, selected = '', placeholder = 'Disabled') => {
  const n = el('select')
  if (placeholder) n.append(el('option', { value: '' }, placeholder))
  for (const c of choices) n.append(el('option', { value: c.id }, c.name))
  n.value = selected
  if (!n.value && selected)
    n.append(
      el(
        'option',
        { value: selected, selected: true },
        'Unavailable • ' + selected,
      ),
    )
  return n
}
const channel = (type, selected, placeholder) =>
  select(
    g.channels
      .filter((c) => c.type === type)
      .map((c) => ({ ...c, name: (type === 0 ? '# ' : '') + c.name })),
    selected,
    placeholder,
  )
const area = (value, maxLength = 400) => el('textarea', { value, maxLength })
function toast(msg, error = false) {
  const n = $('#notice')
  n.hidden = false
  n.textContent = msg
  n.className = error ? 'error' : ''
  clearTimeout(notice)
  notice = setTimeout(() => (n.hidden = true), 5500)
}
async function request(path, body) {
  const res = await fetch(
    '/api/' + path,
    body
      ? {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-vamp-csrf': me.csrf,
          },
          body: JSON.stringify(body),
        }
      : {},
  )
  const out = await res
    .json()
    .catch(() => ({ error: 'Request failed. Please retry.' }))
  if (!res.ok) throw Error(out.error)
  return out
}
const path = () => 'g/' + server
async function send(action, data, success = 'Saved') {
  if (locked) return
  locked = true
  const original = server
  try {
    await request(path() + '/' + action, data)
    if (original === server) {
      await load()
      toast(success)
    }
  } catch (e) {
    toast(e.message, true)
  } finally {
    locked = false
  }
}
function page(title, info, ...nodes) {
  view.replaceChildren(el('h1', {}, title), p(info), ...nodes)
}
function settings(title, info, fields) {
  const form = el(
    'form',
    {
      onsubmit: (e) => {
        e.preventDefault()
        const values = { ...g.settings }
        for (const [key, [, control]] of Object.entries(fields))
          values[key] =
            control.type === 'checkbox'
              ? control.checked
              : control.type === 'number'
                ? Number(control.value)
                : control.value
        send('settings', { settings: values, revision: g.revision })
      },
    },
    grid(...Object.values(fields).map(([title, c]) => label(title, c))),
    el(
      'div',
      { class: 'actions' },
      el('button', { class: 'primary', type: 'submit' }, 'Save changes'),
    ),
  )
  form.lastChild.style.marginTop = '22px'
  page(title, info, box(form))
}
const s = () => g.settings
const toggle = (k) => el('input', { type: 'checkbox', checked: s()[k] })
const number = (v, min, max) =>
  el('input', { type: 'number', value: v, min, max, required: true })
const tabs = {
  overview: [
    'Overview',
    () => {
      const hero = el(
        'section',
        { class: 'box hero' },
        el(
          'div',
          {},
          el('span', { class: 'eyebrow' }, g.premium ? 'Premium' : 'Free plan'),
          h('Vamp on ' + g.name),
          p(
            'Prefix: ' +
              s().prefix +
              '  ·  ' +
              g.commands.length +
              ' custom replies  ·  ' +
              g.panels.length +
              ' ticket panels',
          ),
          button(
            g.premium ? 'Customize profile' : 'View Premium',
            () => go('premium'),
            'primary',
          ),
        ),
        el('img', { src: '/vamp.png', alt: '' }),
      )
      page(
        'Overview',
        'Manage ' + g.name,
        hero,
        box(
          h('Recent activity'),
          ...(g.activity.length
            ? g.activity.map((a) =>
                line(
                  el('span', {}, a.action),
                  el(
                    'span',
                    { class: 'small' },
                    new Date(a.created).toLocaleString(),
                  ),
                ),
              )
            : [p('No recent activity.')]),
        ),
      )
    },
  ],
  settings: [
    'Server settings',
    () =>
      settings(
        'Server settings',
        'Use {user}, {server} and {server.memberCount}. Open Welcome & Goodbye for embeds, GIFs and social links.',
        {
          prefix: ['Prefix', input(s().prefix, 8)],
          autorole: ['New member role', select(g.roles, s().autorole)],
          welcome: ['Welcome channel', channel(0, s().welcome)],
          goodbye: ['Goodbye channel', channel(0, s().goodbye)],
          welcomeText: ['Welcome message', area(s().welcomeText)],
          welcomeStyle: [
            'Welcome style',
            el(
              'select',
              {},
              ...['card', 'embed', 'text'].map((value) =>
                el(
                  'option',
                  { value, selected: s().welcomeStyle === value },
                  value,
                ),
              ),
            ),
          ],
          welcomePing: [
            'Notify the joining member when using {user} or {user.mention}',
            toggle('welcomePing'),
          ],
          goodbyeStyle: [
            'Goodbye style',
            select(
              ['embed', 'card', 'text'].map((id) => ({ id, name: id })),
              s().goodbyeStyle,
              null,
            ),
          ],
          welcomeDM: ['Send a private greeting on join', toggle('welcomeDM')],
          welcomeDMText: ['Private greeting', area(s().welcomeDMText)],
          goodbyeText: ['Goodbye message', area(s().goodbyeText)],
          log: ['Private log and transcript channel', channel(0, s().log)],
          suggestions: ['Suggestion channel', channel(0, s().suggestions)],
          category: ['Default ticket category', channel(4, s().category)],
          support: ['Default support role', select(g.roles, s().support)],
          xp: ['Award XP for chat activity', toggle('xp')],
        },
      ),
  ],
  greetings: ['Welcome & Goodbye', greetingPage],
  security: [
    'Security',
    () =>
      settings(
        'Security',
        'Choose the protections for this server. Members with Manage Messages bypass the message filters.',
        {
          links: ['Remove links and invites', toggle('links')],
          spam: ['Limit spam: 7 messages in 6 seconds', toggle('spam')],
          raid: ['Alert staff at 8 joins in 15 seconds', toggle('raid')],
          log: ['Private log channel', channel(0, s().log)],
        },
      ),
  ],
  voice: [
    'VoiceMaster',
    () =>
      settings(
        'VoiceMaster',
        'Run /voicemaster setup in Discord to create a new lobby and controls, or select an existing lobby here. Changes apply to new rooms.',
        {
          lobby: ['Join to Create lobby', channel(2, s().lobby)],
          voiceName: [
            'Room name • {user} inserts display name',
            input(s().voiceName, 70),
          ],
          voiceLimit: [
            'Seats • 0 means unlimited',
            number(s().voiceLimit, 0, 99),
          ],
          voiceRate: ['Bitrate in kbps', number(s().voiceRate, 8, g.rate)],
          voiceRegion: [
            'Voice region',
            select(
              [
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
              ].map((id) => ({ name: id, id })),
              s().voiceRegion,
              null,
            ),
          ],
          voicePanel: ['Post controls in new rooms', toggle('voicePanel')],
        },
      ),
  ],
  tickets: ['Ticket panels', ticketPage],
  custom: ['Custom commands', customPage],
  commands: ['Command list', commandPage],
  premium: ['Premium', premiumPage],
}
function greetingPage() {
  const kind = greetingKind
  const welcome = kind === 'welcome'
  const title = welcome ? 'Welcome' : 'Goodbye'
  const serverPath = path()
  const settings = s()
  const saved = g.greetings?.[kind] || {}
  const design = saved.design || { title: '', footer: '', links: [] }
  const member = g.member
  const extra = settings.greetingRoutes.filter((route) => route.kind === kind)
  const dest = channel(0, settings[kind], 'Disabled')
  const style = select(
    [
      { id: 'embed', name: 'Embed' },
      { id: 'card', name: 'Member card' },
      { id: 'text', name: 'Text' },
    ],
    settings[kind + 'Style'],
    null,
  )
  const heading = input(design.title, 120)
  const footer = input(design.footer, 100)
  const body = area(settings[kind + 'Text'])
  const ping = toggle('welcomePing')
  const dm = toggle('welcomeDM')
  const privateText = area(settings.welcomeDMText)
  const seconds = number(settings[kind + 'Seconds'], 0, 60)
  const editor = el('form', { class: 'greeting-editor' })
  const preview = el('div', { class: 'greeting-preview' })
  const upload = el('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
  })
  const media = el('div', { class: 'media-row' })
  const links = el('div', { class: 'social-list' })
  const addLink = button('+ Add link', () => appendLink())
  const save = el(
    'button',
    { type: 'submit', class: 'primary', disabled: !g.greetings },
    'Save changes',
  )
  const embed = el(
    'div',
    { class: 'embed-fields' },
    label('Embed title', heading),
    label('Footer', footer),
  )
  const privateField = label('Private message', privateText)
  const switcher = el('div', {
    class: 'event-switch',
    role: 'group',
    ariaLabel: 'Greeting type',
  })
  for (const [value, name] of [
    ['welcome', 'Welcome'],
    ['goodbye', 'Goodbye'],
  ]) {
    const toggleTab = button(name, () => {
      if (kind === value || locked) return
      if (
        editor.hasAttribute('data-unsaved') &&
        !window.confirm('Discard unsaved changes?')
      )
        return
      greetingKind = value
      greetingPage()
    })
    toggleTab.setAttribute('aria-pressed', String(kind === value))
    switcher.append(toggleTab)
  }
  heading.placeholder = title
  footer.placeholder = settings.footer
  body.required = true
  body.rows = 4
  privateText.required = true
  privateField.hidden = !dm.checked
  const imagePath =
    '/api/' +
    serverPath +
    '/greetings/' +
    kind +
    '/image?revision=' +
    g.revision
  let image = saved.format ? imagePath : ''
  let newFile
  const fileName = el('span', { class: 'small' })
  const remove = button('Remove image', () => {
    newFile = null
    if (image.startsWith('blob:')) URL.revokeObjectURL(image)
    upload.value = ''
    image = ''
    changed()
  })
  const replace = button('Choose file', () => upload.click())
  upload.hidden = true
  upload.onchange = () => {
    const file = upload.files[0]
    upload.value = ''
    if (!file) return
    if (
      file.size > 4 * 1024 * 1024 ||
      !file.size ||
      !['image/gif', 'image/png', 'image/jpeg', 'image/webp'].includes(
        file.type,
      )
    ) {
      toast('Choose a PNG, JPG, WebP or GIF up to 4 MB.', true)
      return
    }
    newFile = file
    if (image.startsWith('blob:')) URL.revokeObjectURL(image)
    image = URL.createObjectURL(file)
    changed()
  }
  media.append(upload, replace, remove, fileName)
  const fields = []
  function appendLink(link) {
    const name = input(link?.label || '', 50)
    const url = input(link?.url || '', 512, 'url')
    name.placeholder = 'Instagram'
    url.placeholder = 'https://…'
    name.setAttribute('aria-label', 'Link label')
    url.setAttribute('aria-label', 'Link URL')
    name.required = url.required = true
    url.pattern = 'https://.+'
    const item = { name, url }
    const del = button('Remove', () => {
      item.row.remove()
      fields.splice(fields.indexOf(item), 1)
      changed()
    })
    del.setAttribute('aria-label', 'Remove link')
    item.row = el('div', { class: 'social-row' }, name, url, del)
    fields.push(item)
    links.append(item.row)
    if (!link) {
      name.focus()
      changed()
    }
  }
  design.links.forEach(appendLink)
  const tokens = el('div', { class: 'tokens' })
  for (const token of ['{user}', '{server}', '{server.memberCount}']) {
    tokens.append(
      button(token, () => {
        if (
          body.value.length -
            (body.selectionEnd - body.selectionStart) +
            token.length >
          body.maxLength
        )
          return toast('Keep the message under 400 characters.', true)
        body.setRangeText(token, body.selectionStart, body.selectionEnd, 'end')
        body.focus()
        changed()
      }),
    )
  }
  const values = {
    user: member.display,
    'user.mention': member.display,
    'user.name': member.display,
    'user.username': member.username,
    'user.id': member.id,
    server: g.name,
    'server.name': g.name,
    'server.id': server,
    'server.memberCount': member.count,
    'server.member_count': member.count,
    'server.boostCount': member.boosts,
    'guild.name': g.name,
    'guild.member_count': member.count,
  }
  const render = (str) =>
    str.replace(/\{([\w.]+)\}/g, (match, key) =>
      Object.hasOwn(values, key) ? String(values[key]) : match,
    )
  const selected = el('div', { class: 'preview-destination' })
  const bodyPreview = el('div', { class: 'preview-text' })
  const titlePreview = el('strong')
  const footerPreview = el('span', { class: 'preview-footer' })
  const banner = el('img', {
    class: 'preview-art',
    alt: 'Uploaded greeting image',
  })
  const memberCard = el(
    'div',
    { class: 'preview-card' },
    el('img', { src: '/avatar.png', alt: '' }),
    el(
      'div',
      {},
      el('span', {}, title),
      el('strong', {}, member.display),
      el('small', {}, g.name + ' / ' + member.count + ' members'),
    ),
  )
  const previewButtons = el('div', { class: 'preview-links' })
  const message = el('div', { class: 'preview-message' })
  const botHeader = el(
    'div',
    { class: 'preview-header' },
    el('img', { src: g.profile.avatar || '/vamp.png', alt: '' }),
    el('strong', {}, g.profile.nick || 'Vamp'),
    el('span', {}, 'APP'),
  )
  const accent = el('div', { class: 'preview-embed' })
  accent.style.borderLeftColor = settings.color
  preview.append(
    el('div', { class: 'preview-top' }, el('h2', {}, 'Live preview'), selected),
    botHeader,
    message,
    previewButtons,
  )
  function refresh() {
    const useEmbed = style.value === 'embed'
    const showCard = style.value === 'card' && !image
    embed.hidden = style.value !== 'embed'
    privateField.hidden = !dm.checked
    privateText.disabled = !dm.checked
    addLink.disabled = fields.length >= 5
    fileName.textContent = newFile
      ? newFile.name
      : image
        ? 'Saved ' + saved.format.toUpperCase()
        : 'PNG, JPG, WebP or GIF · 4 MB max'
    replace.textContent = image ? 'Replace image' : 'Upload image'
    remove.hidden = !image
    selected.textContent = dest.value
      ? dest.selectedOptions[0]?.textContent
      : 'Channel disabled'
    titlePreview.textContent = render(heading.value.trim() || title)
    bodyPreview.textContent = render(body.value)
    footerPreview.textContent = render(footer.value.trim() || settings.footer)
    if (image && banner.getAttribute('src') !== image) banner.src = image
    if (!image) banner.removeAttribute('src')
    const content = [
      bodyPreview,
      image ? banner : showCard ? memberCard : null,
    ].filter(Boolean)
    if (useEmbed) {
      accent.replaceChildren(titlePreview, ...content, footerPreview)
      message.replaceChildren(accent)
    } else message.replaceChildren(...content)
    previewButtons.replaceChildren(
      ...fields.map((f) =>
        el('span', {}, f.name.value.trim() || 'Link', ' ↗'),
      ),
    )
  }
  function changed() {
    editor.dataset.unsaved = 'true'
    refresh()
  }
  const controls = el(
    'div',
    { class: 'greeting-controls' },
    grid(label(title + ' channel', dest), label('Message style', style)),
    label('Message', body),
    tokens,
    embed,
    el('div', { class: 'greeting-block' }, el('h3', {}, 'Image or GIF'), media),
    el(
      'div',
      { class: 'greeting-block' },
      el(
        'div',
        { class: 'social-header' },
        el('h3', {}, 'Social links'),
        addLink,
      ),
      links,
    ),
    el(
      'details',
      { class: 'delivery-settings' },
      el('summary', {}, 'Delivery options'),
      label('Delete after (seconds) · 0 keeps the message', seconds),
      welcome ? label('Notify the joining member with {user}', ping) : null,
      welcome ? label('Send a private greeting too', dm) : null,
      welcome ? privateField : null,
    ),
    extra.length
      ? p(
          'Extra channels stay active. Manage them with /config ' +
            kind +
            ' menu.',
        )
      : null,
    !g.greetings
      ? el(
          'p',
          { class: 'greeting-warning' },
          'Update and restart Vamp on OriHost to enable saving.',
        )
      : null,
    el(
      'div',
      { class: 'actions' },
      save,
      button('Reset', () => {
        if (!locked) greetingPage()
      }),
    ),
  )
  editor.append(controls, preview)
  editor.oninput = changed
  editor.onchange = changed
  editor.onsubmit = async (event) => {
    event.preventDefault()
    if (locked || !g.greetings) return
    const data = {
      revision: g.revision,
      kind,
      channel: dest.value,
      style: style.value,
      text: body.value,
      seconds: Number(seconds.value),
      ping: welcome && ping.checked,
      design: {
        title: heading.value,
        footer: footer.value,
        links: fields.map(({ name, url }) => ({
          label: name.value,
          url: url.value,
        })),
      },
      ...(welcome
        ? { dm: { enabled: dm.checked, text: privateText.value } }
        : {}),
    }
    const editable = [
      ...editor.querySelectorAll('input, select, textarea, button'),
    ]
    const enabled = editable.filter((c) => !c.disabled)
    enabled.forEach((c) => (c.disabled = true))
    save.textContent = 'Saving…'
    try {
      if (newFile === null) data.image = null
      if (newFile) {
        const file = newFile
        data.image = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result.split(',')[1])
          reader.onerror = () => reject(Error('Could not read this image.'))
          reader.readAsDataURL(file)
        })
      }
      if (serverPath === path() && editor.isConnected)
        await send('greetings', data, title + ' saved for ' + g.name)
    } catch (err) {
      toast(err.message, true)
    } finally {
      enabled.forEach((c) => (c.disabled = false))
      save.textContent = 'Save changes'
    }
  }
  const observer = new MutationObserver(() => {
    if (!editor.isConnected) {
      if (image.startsWith('blob:')) URL.revokeObjectURL(image)
      observer.disconnect()
    }
  })
  view.replaceChildren(
    el(
      'div',
      { class: 'greeting-head' },
      el('h1', {}, 'Welcome & Goodbye'),
      switcher,
    ),
    editor,
  )
  observer.observe(view, { childList: true })
  refresh()
}

function customPage() {
  const name = input('', 32),
    body = area('', 1500)
  page(
    'Custom commands',
    'Use {user}, {server} and {args} in replies. Members can run them with ' +
      s().prefix +
      'name or /run.',
    box(
      h('Create or update a reply'),
      grid(label('Command name', name), label('Response', body)),
      button(
        'Save command',
        () => send('custom', { name: name.value, body: body.value }),
        'primary',
      ),
    ),
    box(
      h(g.commands.length + ' of ' + (g.premium ? 100 : 10) + ' replies'),
      ...g.commands.map((c) =>
        line(
          el('div', {}, el('strong', {}, s().prefix + c.name), p(c.body)),
          el(
            'div',
            { class: 'actions' },
            button('Edit', () => {
              name.value = c.name
              body.value = c.body
              name.focus()
            }),
            button('Delete', () => {
              if (confirm('Delete this command?'))
                send('delete', { name: c.name })
            }),
          ),
        ),
      ),
    ),
  )
}
function commandPage() {
  const filter = input('')
  filter.placeholder = 'Search commands'
  const results = box()
  const render = () =>
    results.replaceChildren(
      ...me.commands
        .filter((c) =>
          (c.name + ' ' + c.sub.join(' ') + ' ' + c.description)
            .toLowerCase()
            .includes(filter.value.toLowerCase()),
        )
        .map((c) =>
          line(
            el('strong', {}, '/' + c.name),
            p(c.sub.length ? c.sub.join(' · ') : c.description),
          ),
        ),
    )
  filter.oninput = render
  render()
  page(
    'Command list',
    'Use / or ' +
      s().prefix +
      ' in Discord. For exact syntax, try ' +
      s().prefix +
      'help followed by a command.',
    filter,
    results,
  )
}
let ticketView = 'panels'
const ticketVersion = (a) => a.data.revision || 'legacy'
function ticketSwitch(name, active, handler) {
  const b = button(name, handler)
  b.setAttribute('aria-pressed', String(active))
  return b
}
function ticketPage() {
  const switcher = el('div', {
    class: 'event-switch',
    role: 'group',
    ariaLabel: 'Ticket view',
  })
  for (const [id, name] of [
    ['panels', 'Panels'],
    ['queue', 'Open tickets (' + g.tickets.length + ')'],
  ])
    switcher.append(
      ticketSwitch(name, ticketView === id, () => {
        if (locked || ticketView === id) return
        if (
          view.querySelector('form[data-unsaved]') &&
          !confirm('Discard unsaved changes?')
        )
          return
        ticketView = id
        ticketPage()
      }),
    )
  const head = el(
    'div',
    { class: 'greeting-head' },
    el('h1', {}, 'Ticket panels'),
    switcher,
  )
  view.replaceChildren(head)
  if (ticketView === 'queue') return ticketQueue()
  if (!g.ticketEditorReady)
    view.append(
      box(
        p(
          'Update and restart Vamp on OriHost, then reload this page to enable the ticket editor.',
        ),
      ),
    )
  const list = box(
    el(
      'div',
      { class: 'social-header' },
      h('Published panels'),
      button('New panel', () => ticketEditor(null), 'primary'),
    ),
  )
  if (!g.panels.length) list.append(p('No panels posted yet.'))
  for (const a of g.panels) {
    const name = g.channels.find((c) => c.id === a.channel)?.name
    const link = el(
      'a',
      {
        href:
          'https://discord.com/channels/' +
          server +
          '/' +
          a.channel +
          '/' +
          a.message,
        target: '_blank',
        rel: 'noopener',
      },
      a.data.title + ' · #' + name + ' ↗',
    )
    const paused = !!a.data.paused
    const actions = el(
      'div',
      { class: 'actions' },
      button('Edit', () => ticketEditor(a)),
      button('Duplicate', () => ticketEditor(a, true)),
      button(paused ? 'Resume' : 'Pause', () => {
        if (
          !confirm(
            (paused ? 'Resume' : 'Pause') +
              ' new tickets for “' +
              a.data.title +
              '”? Open tickets stay active.',
          )
        )
          return
        send(
          'edit-panel',
          {
            message: a.message,
            version: ticketVersion(a),
            data: { ...a.data, paused: !paused },
          },
          paused ? 'Panel resumed.' : 'New tickets paused.',
        )
      }),
      button('Remove', () => {
        if (
          confirm(
            'Delete “' +
              a.data.title +
              '” from Discord? Open tickets will stay open.',
          )
        )
          send(
            'remove-panel',
            { message: a.message, version: ticketVersion(a) },
            'Panel removed.',
          )
      }),
    )
    if (!g.ticketEditorReady)
      for (const b of actions.children) b.disabled = true
    list.append(
      el(
        'div',
        { class: 'line ticket-row' },
        el(
          'div',
          {},
          link,
          el(
            'span',
            { class: 'panel-state' + (paused ? ' paused' : '') },
            paused ? 'Paused' : 'Active',
          ),
          p(a.data.options.map((o) => o.label).join(' · ')),
        ),
        actions,
      ),
    )
  }
  view.append(list)
  if (!g.panels.length && g.ticketEditorReady) ticketEditor(null)
  else if (!g.ticketEditorReady) list.querySelector('button').disabled = true
}
function ticketQueue() {
  const filter = input('', 100, 'search')
  filter.placeholder = 'Search by channel, member ID or staff ID'
  const status = select(
    [
      { id: 'unclaimed', name: 'Unclaimed' },
      { id: 'mine', name: 'Claimed by me' },
      { id: 'claimed', name: 'Claimed' },
    ],
    '',
    'All tickets',
  )
  const list = el('div')
  const refresh = button('Refresh', async () => {
    if (locked) return
    locked = true
    try {
      await load()
    } catch (e) {
      toast(e.message, true)
    } finally {
      locked = false
    }
  })
  view.append(
    box(
      grid(label('Find a ticket', filter), label('Status', status)),
      list,
      refresh,
    ),
  )
  const drawQueue = () => {
    list.replaceChildren()
    for (const t of g.tickets) {
      const name = g.channels.find((c) => c.id === t.channel)?.name
      if (
        (status.value === 'mine' && t.claimant !== g.member.id) ||
        (status.value === 'claimed' && !t.claimant) ||
        (status.value === 'unclaimed' && t.claimant)
      )
        continue
      if (
        ![name, t.uid, t.claimant]
          .join(' ')
          .toLowerCase()
          .includes(filter.value.toLowerCase().trim())
      )
        continue
      const actions = el('div', { class: 'actions' })
      const run = (key, msg) =>
        send('ticket-action', { channel: t.channel, key }, msg)
      if (!t.closing) {
        if (t.claims && t.claimant === g.member.id)
          actions.append(
            button('Unclaim', () => run('unclaim', 'Ticket released.')),
          )
        else if (t.claims && !t.claimant)
          actions.append(button('Claim', () => run('claim', 'Ticket claimed.')))
        if (t.canClose)
          actions.append(
            button('Close', () => {
              if (
                confirm(
                  'Close #' +
                    name +
                    ' and permanently delete this channel? Only the configured transcript, if any, will remain.',
                )
              )
                run('close', 'Ticket closed.')
            }),
          )
      }
      list.append(
        el(
          'div',
          { class: 'line ticket-row' },
          el(
            'div',
            {},
            el(
              'a',
              {
                href:
                  'https://discord.com/channels/' + server + '/' + t.channel,
                target: '_blank',
                rel: 'noopener',
              },
              '#' + name + ' ↗',
            ),
            p(
              'Opened by ' +
                t.uid +
                ' · ' +
                new Date(t.created).toLocaleString(),
            ),
            p(
              t.closing
                ? 'Closing…'
                : t.claimant
                  ? 'Claimed by ' +
                    (t.claimant === g.member.id ? 'you' : t.claimant)
                  : t.claims
                    ? 'Unclaimed'
                    : 'Claims disabled',
            ),
          ),
          actions,
        ),
      )
    }
    if (!list.childElementCount)
      list.append(p('No matching tickets you can access.'))
  }
  filter.oninput = status.onchange = drawQueue
  drawQueue()
}
const presets = [
  {
    name: 'General support',
    emoji: '💬',
    opening: 'Hi {user}! Tell us what you need help with.',
    questions: ['How can we help?'],
  },
  {
    name: 'Purchase',
    emoji: '🛍️',
    opening:
      'Hi {user}! A staff member will check your order. Never share payment details.',
    questions: [
      'What did you purchase?',
      'Order reference (no payment details)',
    ],
  },
  {
    name: 'Report',
    emoji: '🚩',
    opening: 'Thanks for reporting this. Please attach any evidence here.',
    questions: ['Who are you reporting?', 'What happened?'],
  },
  {
    name: 'Staff application',
    emoji: '📋',
    opening: 'Thanks for applying, {user}! The team will review your answers.',
    questions: [
      'Which position are you applying for?',
      'What experience do you have?',
      'When are you available?',
    ],
  },
  {
    name: 'Appeal',
    emoji: '⚖️',
    opening: 'A staff member will review your appeal.',
    questions: [
      'What decision are you appealing?',
      'Why should we reconsider?',
    ],
  },
]
function ticketEditor(existing, duplicate = false) {
  if (locked || !g.ticketEditorReady) return
  const source = existing?.data || {},
    editing = existing && !duplicate
  const form = el('form', { class: 'ticket-editor' })
  const heading = el(
    'div',
    { class: 'social-header' },
    h(editing ? 'Edit panel' : duplicate ? 'Duplicate panel' : 'New panel'),
    button('Cancel', () => {
      if (
        form.hasAttribute('data-unsaved') &&
        !confirm('Discard unsaved changes?')
      )
        return
      ticketPage()
    }),
  )
  const dest = channel(0, duplicate ? '' : source.channel, 'Select channel')
  dest.required = true
  dest.disabled = !!editing
  const title = input(source.title || 'Support', 100)
  const description = area(
    source.description || 'Choose a topic to open a private ticket.',
    1200,
  )
  const mode = select(
    [
      { id: 'dropdown', name: 'Dropdown' },
      { id: 'buttons', name: 'Buttons' },
    ],
    source.layout || 'dropdown',
    null,
  )
  const placeholder = input(source.placeholder || 'Select a ticket type', 100)
  const color = input(source.color || s().color, 7, 'color')
  const footer = input(source.footer || '', 100)
  footer.placeholder = s().footer
  const image = input(source.image || '', 512, 'url')
  image.placeholder = 'https://…'
  image.pattern = 'https://.+'
  const transcript = select(
    [
      { id: 'off', name: 'Do not save a transcript' },
      ...g.channels
        .filter((c) => g.ticketLogs.includes(c.id))
        .map((c) => ({ id: c.id, name: '# ' + c.name })),
    ],
    source.transcript,
    s().log
      ? 'Server log · #' +
          (g.channels.find((c) => c.id === s().log)?.name || 'Unavailable')
      : 'Server log · not configured',
  )
  const limit = number(source.limit || 0, 0, 25)
  const checkBox = (value) => el('input', { type: 'checkbox', checked: value })
  const close = checkBox(source.allowClose !== false),
    claims = checkBox(source.claims !== false)
  const paused = checkBox(!duplicate && !!source.paused)
  const placeholderField = label('Dropdown prompt', placeholder)
  const types = el('div', { class: 'ticket-types' })
  const rows = []
  const preview = el('aside', { class: 'greeting-preview ticket-preview' })
  const preset = select(
    presets.map((p, i) => ({ id: String(i), name: p.name })),
    '',
    'Custom type',
  )
  const add = button('Add ticket type', () => {
    const selected = presets[preset.value]
    const data = selected
      ? {
          ...selected,
          label: selected.name,
          name: '',
          questions: selected.questions.map((label, i) => ({
            label,
            required: true,
            long: i === selected.questions.length - 1,
          })),
        }
      : {}
    preset.value = ''
    addType(data, true)
  })
  const selectStyle = (v) =>
    select(
      [
        ['secondary', 'Gray'],
        ['primary', 'Blue'],
        ['success', 'Green'],
        ['danger', 'Red'],
      ].map(([id, name]) => ({ id, name })),
      v || 'secondary',
      null,
    )
  title.required = description.required = placeholder.required = true
  function changed() {
    form.dataset.unsaved = ''
    redraw()
  }
  function addType(o, focus = false) {
    if (rows.length >= 25)
      return toast('A panel can have up to 25 ticket types.', true)
    const f = {
      label: input(o.label || '', 60),
      emoji: input(o.emoji || '', 32),
      description: input(o.description || '', 90),
      style: selectStyle(o.style),
      category: channel(4, o.category || s().category, 'Choose category'),
      support: select(g.roles, o.support || s().support, 'Choose support role'),
      requiredRole: select(g.roles, o.requiredRole, 'Everyone'),
      ping: checkBox(!!o.ping),
      name: input(o.name || '', 48),
      opening: area(o.opening || '', 900),
    }
    f.label.required = f.category.required = f.support.required = true
    f.label.placeholder = 'General support'
    f.emoji.placeholder = '🎫'
    f.name.placeholder = '{type}-{id}'
    f.opening.placeholder = 'Hi {user}! How can we help?'
    const type = { f, key: editing ? o.key : undefined, questions: [] }
    const questions = el('div', { class: 'ticket-questions' })
    const summary = el('summary', {}, o.label || 'New ticket type')
    const qAdd = button('Add question', () =>
      question({ required: true }, true),
    )
    const qCount = el('span', { class: 'small' })
    const question = (item, focus = false) => {
      if (type.questions.length >= 5) return
      const field = input(item.label || '', 45)
      field.required = true
      field.placeholder = 'What do you need help with?'
      const required = checkBox(item.required)
      const format = select(
        [
          { id: 'short', name: 'Short answer' },
          { id: 'long', name: 'Paragraph' },
        ],
        item.long ? 'long' : 'short',
        null,
      )
      const q = { field, required, format }
      const del = button('Remove', () => {
        type.questions.splice(type.questions.indexOf(q), 1)
        q.node.remove()
        changed()
      })
      q.node = el(
        'div',
        { class: 'ticket-question' },
        label('Question', field),
        el(
          'div',
          { class: 'actions' },
          label('Required', required),
          format,
          del,
        ),
      )
      format.setAttribute('aria-label', 'Answer length')
      type.questions.push(q)
      questions.append(q.node)
      if (focus) {
        field.focus()
        changed()
      }
    }
    for (const q of o.questions || []) question(q)
    const move = (step) => {
      const i = rows.indexOf(type)
      if (i + step < 0 || i + step >= rows.length) return
      const other = rows[i + step]
      rows[i] = other
      rows[i + step] = type
      if (step === -1) other.node.before(type.node)
      else other.node.after(type.node)
      changed()
    }
    const up = button('Move up', () => move(-1)),
      down = button('Move down', () => move(1))
    const drop = button('Remove type', () => {
      if (rows.length === 1) return
      if (
        (f.label.value || type.questions.length) &&
        !confirm('Remove this ticket type? Its open tickets will stay open.')
      )
        return
      rows.splice(rows.indexOf(type), 1)
      type.node.remove()
      changed()
    })
    const desc = label('Short description', f.description),
      style = label('Button color', f.style)
    const details = el(
      'details',
      { class: 'ticket-options' },
      el('summary', {}, 'Access & opening message'),
      grid(
        label('Required member role', f.requiredRole),
        label('Channel name', f.name),
      ),
      p('Use {type}, {user} or {id} in channel names.'),
      label('First message in the ticket', f.opening),
      p('Use {user} and {server} to personalize the message.'),
      label('Notify the support role', f.ping),
    )
    const formDetails = el(
      'details',
      { class: 'ticket-options' },
      el('summary', {}, 'Intake form ', qCount),
      p(
        'Ask up to five questions before opening a ticket. Answers appear in the private channel.',
      ),
      questions,
      qAdd,
    )
    type.node = el(
      'details',
      { class: 'ticket-type', open: focus || !o.label },
      summary,
      el(
        'div',
        { class: 'type-fields' },
        grid(
          label('Label', f.label),
          label('Emoji', f.emoji),
          desc,
          style,
          label('Private category', f.category),
          label('Support role', f.support),
        ),
        details,
        formDetails,
        el('div', { class: 'actions' }, up, down, drop),
      ),
    )
    Object.assign(type, { desc, style, summary, up, down, drop, qAdd, qCount })
    rows.push(type)
    types.append(type.node)
    if (focus) {
      f.label.focus()
      changed()
    }
  }
  const original = source.options || [{}]
  original.forEach((o, i) => addType({ ...o, key: o.key ?? String(i) }))
  const redraw = () => {
    const buttons = mode.value === 'buttons'
    placeholderField.hidden = buttons
    placeholder.disabled = buttons
    add.disabled = rows.length >= 25
    for (const [i, t] of rows.entries()) {
      t.summary.textContent = (
        t.f.emoji.value +
        ' ' +
        (t.f.label.value || 'New ticket type')
      ).trim()
      t.desc.hidden = buttons
      t.style.hidden = !buttons
      t.up.disabled = i === 0
      t.down.disabled = i === rows.length - 1
      t.drop.disabled = rows.length === 1
      t.qAdd.disabled = t.questions.length === 5
      t.qCount.textContent = t.questions.length
        ? '(' + t.questions.length + ')'
        : ''
    }
    const destination = dest.selectedOptions[0]?.textContent
    const embed = el(
      'div',
      { class: 'preview-embed' },
      el('strong', {}, title.value),
      el(
        'span',
        { class: 'preview-text' },
        description.value +
          (paused.checked
            ? '\n\nTickets are paused.'
            : transcript.value === 'off'
              ? ''
              : '\n\nClosing may send a transcript to the private staff log.'),
      ),
      el('span', { class: 'preview-footer' }, footer.value || s().footer),
    )
    embed.style.borderColor = color.value
    if (image.value) {
      // Only preview Discord-hosted files. Never contact arbitrary URLs from the dashboard.
      if (/^https:\/\/cdn\.discordapp\.com\/attachments\//i.test(image.value))
        embed.insertBefore(
          el('img', {
            class: 'preview-art',
            src: image.value,
            alt: 'Panel image',
            referrerPolicy: 'no-referrer',
          }),
          embed.lastChild,
        )
      else
        embed.insertBefore(
          el('span', { class: 'small' }, 'Image will appear in Discord.'),
          embed.lastChild,
        )
    }
    const options = el('div', { class: 'ticket-preview-options' })
    if (buttons) {
      for (const t of rows)
        options.append(
          el(
            'span',
            { class: 'ticket-chip ' + t.f.style.value },
            t.summary.textContent,
          ),
        )
    } else {
      const menu = el(
        'details',
        { class: 'menu-preview', open: true },
        el('summary', {}, placeholder.value || 'Select a ticket type'),
      )
      for (const t of rows)
        menu.append(
          el(
            'div',
            {},
            t.summary.textContent,
            t.f.description.value
              ? el('small', {}, t.f.description.value)
              : null,
          ),
        )
      options.append(menu)
    }
    preview.replaceChildren(
      el(
        'div',
        { class: 'preview-top' },
        h('Panel preview'),
        el(
          'span',
          { class: 'preview-destination' },
          dest.value ? destination : 'No channel selected',
        ),
      ),
      el(
        'div',
        { class: 'preview-header' },
        el('img', { src: g.profile.avatar, alt: '' }),
        el('strong', {}, g.profile.nick || 'Vamp'),
        el('span', {}, 'APP'),
      ),
      el('div', { class: 'preview-message' }, embed, options),
    )
    const withQuestions = rows.filter((t) => t.questions.length)
    if (withQuestions.length) {
      const forms = el(
        'details',
        { class: 'ticket-options' },
        el('summary', {}, 'Preview intake forms'),
      )
      for (const t of withQuestions)
        forms.append(
          el(
            'div',
            { class: 'intake-preview' },
            el('strong', {}, t.summary.textContent),
            ...t.questions.map((q) =>
              el(
                'span',
                {},
                (q.field.value || 'Question') +
                  (q.required.checked ? ' *' : ''),
              ),
            ),
          ),
        )
      preview.append(forms)
    }
  }
  const appearance = el(
    'details',
    { class: 'ticket-options' },
    el('summary', {}, 'Embed style & image'),
    grid(label('Accent color', color), label('Footer', footer)),
    label('Image or GIF URL', image),
    p(
      'Use a direct HTTPS image link. Only Discord attachments are shown in the preview.',
    ),
  )
  const settings = el(
    'details',
    { class: 'ticket-options' },
    el('summary', {}, 'Ticket rules & transcripts'),
    grid(
      label('Transcript destination', transcript),
      label('Open tickets per member · 0 = no panel limit', limit),
    ),
    p(
      'One open ticket per type. Transcripts contain the last 100 messages. Use a private staff channel.',
    ),
    label('Allow staff to claim and unclaim', claims),
    label('Allow the opener to close their own ticket', close),
    label('Pause new tickets', paused),
  )
  const submit = el(
    'button',
    { type: 'submit', class: 'primary' },
    editing ? 'Save changes' : 'Post panel',
  )
  const controls = el(
    'div',
    { class: 'greeting-controls ticket-controls' },
    heading,
    grid(label('Post in', dest), label('Layout', mode)),
    label('Panel title', title),
    label('Panel message', description),
    placeholderField,
    appearance,
    settings,
    el(
      'div',
      { class: 'social-header' },
      el('h3', {}, 'Ticket types'),
      el('span', { class: 'small' }, 'Up to 25'),
    ),
    types,
    el('div', { class: 'type-add' }, label('Start from', preset), add),
    el('div', { class: 'actions' }, submit),
  )
  form.append(controls, preview)
  form.oninput = form.onchange = changed
  preset.oninput = preset.onchange = (e) => e.stopPropagation()
  form.addEventListener(
    'invalid',
    (event) => {
      let parent = event.target.parentElement
      while (parent && parent !== form) {
        if (parent.tagName === 'DETAILS') parent.open = true
        parent = parent.parentElement
      }
    },
    true,
  )
  form.onsubmit = (e) => {
    e.preventDefault()
    const options = rows.map(({ f, questions, key }) => ({
      key,
      label: f.label.value.trim(),
      description: mode.value === 'buttons' ? '' : f.description.value,
      category: f.category.value,
      support: f.support.value,
      emoji: f.emoji.value,
      style: f.style.value,
      requiredRole: f.requiredRole.value,
      ping: f.ping.checked,
      opening: f.opening.value,
      name: f.name.value,
      questions: questions.map((q) => ({
        label: q.field.value.trim(),
        required: q.required.checked,
        long: q.format.value === 'long',
      })),
    }))
    if (
      new Set(options.map((o) => o.label.toLowerCase())).size !== options.length
    )
      return toast('Give each ticket type a different label.', true)
    const data = {
      channel: dest.value,
      title: title.value,
      description: description.value,
      layout: mode.value,
      placeholder: placeholder.value || 'Select a ticket type',
      image: image.value,
      footer: footer.value,
      color: color.value,
      transcript: transcript.value,
      limit: Number(limit.value),
      allowClose: close.checked,
      claims: claims.checked,
      paused: paused.checked,
      options,
    }
    if (editing)
      send(
        'edit-panel',
        { message: existing.message, version: ticketVersion(existing), data },
        'Updated the original Discord panel.',
      )
    else send('panel', data, 'Panel posted.')
  }
  redraw()
  view.querySelector('.box')?.remove()
  view.append(form)
  window.scrollTo(0, 0)
}
function premiumPage() {
  const cta = el('div', { class: 'actions' })
  const external = (label, href, cls = '') =>
    el('a', { href, class: cls, rel: 'noopener', target: '_blank' }, label)
  if (g.checkout)
    cta.append(
      external(
        g.subscribed ? 'Manage subscription' : 'Subscribe on Discord',
        g.checkout,
        'primary',
      ),
      button('Check purchase', () =>
        send('refresh', {}, 'Subscription checked.'),
      ),
    )
  cta.append(
    external('Invite to another server', me.invite),
    button('Reload servers', () => location.reload()),
  )
  const serverStatus = g.linked
    ? 'Your subscription covers ' + g.name + '.'
    : g.premium
      ? 'Server benefits are active on ' + g.name + '.'
      : g.subscribed
        ? 'Activate server benefits for ' + g.name + ' to customize Vamp here.'
        : 'Server benefits are off for ' + g.name + '.'
  if (g.linked)
    cta.append(
      button('Unlink this server', () => {
        if (
          confirm(
            'Remove your server benefits from ' +
              g.name +
              '? Your subscription and other servers will not change.',
          )
        )
          send('unlink', {}, 'Server unlinked.')
      }),
    )
  else if (g.subscribed && !g.sponsored)
    cta.append(
      button(
        'Activate this server',
        () => send('activate', {}, 'Premium activated for this server.'),
        'primary',
      ),
    )
  const summary = el(
    'section',
    { class: 'box hero' },
    el(
      'div',
      {},
      el(
        'span',
        { class: 'eyebrow' },
        g.subscribed
          ? 'Personal Premium active'
          : g.subscribed === null
            ? 'Unable to check subscription'
            : g.checkout
              ? 'Personal subscription'
              : 'Checkout not configured',
      ),
      h('Vamp Premium'),
      p(serverStatus),
      cta,
    ),
    el('img', { src: '/vamp.png', alt: '' }),
  )
  const benefits = box(
    h('Included in Premium'),
    el(
      'ul',
      {},
      ...[
        'Server-specific nickname and avatar',
        'Custom embed colors and signature',
        'Up to 100 custom commands',
        '/profile cards and /voicemaster ghost',
      ].map((x) => el('li', {}, x)),
    ),
  )
  page(
    'Premium',
    'Your subscription follows you. Activate each server you manage to share Premium with its members.',
    summary,
    benefits,
  )
  if (!g.premium) return
  const avatar = el('img', {
    class: 'avatar',
    src: g.profile.avatar,
    alt: 'Server avatar',
  })
  const nick = input(g.profile.nick, 32),
    file = el('input', {
      type: 'file',
      accept: 'image/png,image/jpeg,image/webp',
    })
  let image
  file.onchange = () => {
    const f = file.files[0]
    image = undefined
    if (!f) return
    if (f.size > 1048576) {
      file.value = ''
      return toast('Choose an image smaller than 1 MB.', true)
    }
    const reader = new FileReader()
    reader.onload = () => {
      image = reader.result
      avatar.src = image
    }
    reader.readAsDataURL(f)
  }
  const color = input(s().color, 7, 'color'),
    footer = input(s().footer, 60)
  view.append(
    box(
      h('Server profile'),
      p(
        'Only this server changes. Upload a static PNG, JPEG or WebP up to 1 MB and 4 megapixels.',
      ),
      avatar,
      grid(label('Nickname', nick), label('Avatar', file)),
      el(
        'div',
        { class: 'actions' },
        button(
          'Save profile',
          () => send('profile', { nick: nick.value, image }),
          'primary',
        ),
        button('Restore defaults', () =>
          send('profile', { nick: '', reset: true }),
        ),
      ),
    ),
    box(
      h('Embed style'),
      grid(label('Accent color', color), label('Signature', footer)),
      button(
        'Save style',
        () =>
          send('settings', {
            settings: { ...s(), color: color.value, footer: footer.value },
            revision: g.revision,
          }),
        'primary',
      ),
    ),
  )
}
function go(tab) {
  if (locked) return
  if (
    view.querySelector('form[data-unsaved]') &&
    !window.confirm('Discard unsaved changes?')
  )
    return
  if (location.hash === '#' + tab) draw()
  else location.hash = tab
  window.scrollTo(0, 0)
}
function draw() {
  if (!g) return
  const tab = location.hash.slice(1)
  const key = Object.hasOwn(tabs, tab) ? tab : 'overview'
  $('nav').replaceChildren(
    ...Object.entries(tabs).map(([k, v]) => {
      const b = button(v[0], () => go(k))
      if (k === key) b.setAttribute('aria-current', 'page')
      return b
    }),
  )
  tabs[key][1]()
}
async function load() {
  const id = server
  const result = await request(path())
  if (id === server) {
    g = result
    draw()
  }
}
async function init() {
  me = await request('me')
  if (!me.user) {
    root.replaceChildren($('#landing').content.cloneNode(true))
    $('.invite').href = me.invite
    return
  }
  $('#user').append(
    el('span', {}, me.user),
    button('Sign out', async () => {
      try {
        await request('logout', {})
        location.assign('/')
      } catch (e) {
        toast(e.message, true)
      }
    }),
  )
  if (!me.servers.length) {
    root.replaceChildren(
      el('h1', {}, 'Vamp Premium'),
      p(
        me.subscribed
          ? 'Your Premium commands work wherever Vamp is installed.'
          : 'A personal subscription works across servers.',
      ),
      me.checkout
        ? el(
            'a',
            { href: me.checkout, rel: 'noopener', target: '_blank' },
            me.subscribed ? 'Manage subscription' : 'Subscribe on Discord',
          )
        : null,
      p(
        'Sign in with Manage Server access where Vamp is installed, or invite it to a server you manage.',
      ),
      el('a', { href: me.invite, class: 'primary' }, 'Invite to a server'),
      button('Reload servers', () => location.reload()),
      el('a', { href: '/auth/login' }, 'Sign in again'),
    )
    return
  }
  root.replaceChildren($('#shell').content.cloneNode(true))
  view = $('#view')
  $('.invite').href = me.invite
  const wanted = new URLSearchParams(location.search).get('server')
  server = me.servers.find((v) => v.id === wanted)?.id || me.servers[0].id
  const list = select(me.servers, server, null)
  list.id = 'servers'
  $('#servers').replaceWith(list)
  list.onchange = () => {
    if (
      locked ||
      (view.querySelector('form[data-unsaved]') &&
        !window.confirm('Discard unsaved changes?'))
    ) {
      list.value = server
      return
    }
    greetingKind = 'welcome'
    ticketView = 'panels'
    server = list.value
    g = null
    view.replaceChildren(p('Loading server…'))
    history.replaceState({}, '', '/?server=' + server + location.hash)
    load().catch((e) => toast(e.message, true))
  }
  window.onhashchange = draw
  window.addEventListener('beforeunload', (e) => {
    if (view.querySelector('form[data-unsaved]')) e.preventDefault()
  })
  await load()
}
init().catch((e) => {
  root.replaceChildren(
    p(e.message),
    el('a', { href: '/auth/login' }, 'Sign in again'),
  )
})
