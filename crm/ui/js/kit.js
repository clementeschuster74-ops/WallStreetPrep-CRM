/* Small tools every screen uses: safe markup, drawing without losing the cursor, dates and icons. */
const Kit = (() => {
  class Safe {
    constructor(s) {
      this.s = s
    }
    toString() {
      return this.s
    }
  }
  const esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    )
  const put = (v) =>
    v instanceof Safe
      ? v.s
      : Array.isArray(v)
        ? v.map(put).join('')
        : v === null || v === undefined || v === false || v === true
          ? ''
          : esc(v)
  /* html`<b>${text}</b>` escapes every value unless html`` made it. Nothing from data can become markup.
     true and false draw nothing, except as the whole value of an attribute: aria-pressed="${on}". */
  const html = (parts, ...values) =>
    new Safe(
      parts.reduce(
        (out, p, i) =>
          out +
          p +
          (i < values.length ? (typeof values[i] === 'boolean' && p.endsWith('="') ? values[i] : put(values[i])) : ''),
        '',
      ),
    )

  /* ---- Drawing: the new markup is matched to the page, so focus, scroll and typing survive ---- */
  const keyOf = (n) => (n.nodeType === 1 ? n.id || n.dataset.key || '' : '')
  const same = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b)
  function patch(from, to) {
    if (from.nodeType !== 1) {
      if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue
      return
    }
    for (const a of [...from.attributes]) if (!to.hasAttribute(a.name)) from.removeAttribute(a.name)
    for (const a of to.attributes) if (from.getAttribute(a.name) !== a.value) from.setAttribute(a.name, a.value)
    if (from.hasAttribute('data-keep')) return
    if (from.nodeName === 'TEXTAREA') {
      if (from.value !== to.textContent) from.value = to.textContent
      return
    }
    if (from.nodeName === 'INPUT') {
      if (/checkbox|radio/.test(from.type)) from.checked = to.hasAttribute('checked')
      else if (from.type !== 'file' && from.value !== (to.getAttribute('value') ?? ''))
        from.value = to.getAttribute('value') ?? ''
      return
    }
    children(from, to)
    if (from.nodeName === 'SELECT')
      from.value = [...to.options].find((o) => o.hasAttribute('selected'))?.value ?? to.options[0]?.value ?? ''
  }
  function children(from, to) {
    const keyed = new Map()
    for (const c of from.children) if (keyOf(c)) keyed.set(keyOf(c), c)
    let at = from.firstChild
    for (const n of [...to.childNodes]) {
      const k = keyOf(n),
        hit = k ? keyed.get(k) : at && !keyOf(at) && same(at, n) ? at : null
      if (hit && same(hit, n)) {
        if (hit === at) at = at.nextSibling
        else from.insertBefore(hit, at)
        patch(hit, n)
      } else from.insertBefore(n, at)
    }
    while (at) {
      const next = at.nextSibling
      at.remove()
      at = next
    }
  }
  function draw(el, markup) {
    const t = document.createElement('template'),
      had = document.activeElement
    t.innerHTML = put(markup)
    children(el, t.content)
    if (had && had !== document.activeElement && had.isConnected && el.contains(had)) had.focus({ preventScroll: true })
  }

  /* ---- Dates: always a plain day, never a time zone ---- */
  const pad = (n) => String(n).padStart(2, '0')
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const today = () => window.CRM_TODAY || local(new Date())
  const plus = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
  const between = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
  const isDay = (x) => /^\d{4}-\d\d-\d\d$/.test(x || '')
  const show = (iso, o) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', ...o })
  const day = (iso) =>
    isDay(iso)
      ? show(iso, {
          month: 'short',
          day: 'numeric',
          ...(iso.slice(0, 4) !== today().slice(0, 4) && Math.abs(between(today(), iso)) > 200 && { year: 'numeric' }),
        })
      : iso || ''
  const fullDay = (iso) =>
    isDay(iso) ? show(iso, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : iso || ''
  /* How a saved value looks in a box you type in: a day is written as people write it. */
  const written = (v) => (isDay(v) ? show(v, { month: 'short', day: 'numeric', year: 'numeric' }) : v || '')
  const away = (iso) => {
    const n = between(today(), iso)
    return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`
  }
  const dayOf = (at) => (isDay(at) ? at : local(new Date(at)))
  function ago(at) {
    const m = Math.round((Date.now() - Date.parse(at)) / 6e4)
    return m < 1
      ? 'just now'
      : m < 60
        ? `${m} min ago`
        : m < 1440 && dayOf(at) === today()
          ? `${Math.round(m / 60)} hr ago`
          : dayOf(at) === plus(today(), -1)
            ? 'yesterday'
            : day(dayOf(at))
  }
  const daysAgo = (d) => (d === today() ? 'today' : d === plus(today(), -1) ? 'yesterday' : day(d))
  const clock = (at) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const plural = (n, one, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
  const link = (u) => (/^https?:\/\//i.test(u || '') ? u : '')
  const site = (u) => {
    try {
      return new URL(u).hostname.replace(/^www\./, '')
    } catch {
      return u || ''
    }
  }

  /* ---- Icons: one set, 24 by 24, drawn in the text color ---- */
  const PATHS = {
    home: 'M4 10.5 12 4l8 6.500V19a1 1 0 0 1-1 1h-4.500v-6h-5v6H5a1 1 0 0 1-1-1z',
    ask: 'M20 11.500a7.500 7.500 0 0 1-11 6.600L4.500 19.500l1.400-4.300A7.500 7.500 0 1 1 20 11.500z',
    updates:
      'M4 13h4l1.500 2.500h5L16 13h4M4 13l2.200-7a1 1 0 0 1 1-.7h9.600a1 1 0 0 1 1 .7L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z',
    case: 'M9 7V5.500A1.500 1.500 0 0 1 10.500 4h3A1.500 1.500 0 0 1 15 5.500V7M4 8a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 12.500h16',
    firm: 'M5 20V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v15M14 9.500h4a1 1 0 0 1 1 1V20M3 20h18M8 8h3M8 11.500h3M8 15h3',
    school: 'M12 5 2.500 9.500 12 14l9.500-4.500zM6.500 11.500V16c3 2.500 8 2.500 11 0v-4.500M21.500 9.500V15',
    club: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M2.500 19.500c0-7 13-7 13 0M15.500 4.300a3.500 3.500 0 0 1 0 6.400M18 14c2.200.8 3.500 2.500 3.500 5.500',
    question:
      'M5 4h14a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-5l-4 3.500V17H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM10 8.700A2.200 2.200 0 1 1 12.300 11.300v.7M12.300 14v.1',
    material:
      'M12 6.500C10 5 7 4.500 3.500 5v13c3.500-.5 6.500 0 8.500 1.500 2-1.500 5-2 8.500-1.500V5C17 4.500 14 5 12 6.500zM12 6.500v13',
    other: 'M4 6h16M4 12h16M4 18h10',
    people:
      'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M2.500 19.500c.6-3.400 3.200-5.200 6.500-5.200s5.900 1.800 6.500 5.200M16 4.300a3.500 3.500 0 0 1 0 6.400M18 14.800c2 .7 3.200 2.400 3.500 4.700',
    plus: 'M12 5v14M5 12h14',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M16.200 16.200 20 20',
    close: 'M6 6l12 12M18 6 6 18',
    check: 'm5 12.500 4.500 4.500L19 7.500',
    down: 'm7 10 5 5 5-5',
    right: 'm10 7 5 5-5 5',
    left: 'm14 7-5 5 5 5',
    out: 'M9 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-3M13 5h6v6M19 5l-8 8',
    star: 'm12 4 2.400 5 5.500.7-4 3.800 1 5.500-4.900-2.700L7.100 19l1-5.500-4-3.800 5.500-.7z',
    undo: 'M8 5 4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11h-3',
    send: 'M12 19V5M6 11l6-6 6 6',
    stop: 'M8 8h8v8H8z',
    edit: 'M5 19h3.500L19 8.500 15.500 5 5 15.500zM13 7.500l3.500 3.500',
    import: 'M12 4v10M8 10.500l4 4 4-4M5 16v3h14v-3',
    export: 'M12 15V5M8 8.500l4-4 4 4M5 16v3h14v-3',
    keys: 'M4 7h16v10H4zM8 14h8M7.500 10.500h.1M12 10.500h.1M16.500 10.500h.1',
    group: 'M5 4h14v5H5zM5 15h14v5H5zM5 12h14',
    timeline: 'M4 5v14M8 7h7M10 12h9M8 17h5',
    more: 'M5.500 12h.1M12 12h.1M18.500 12h.1',
    fold: 'M5 5h14v14H5zM10 5v14M15.500 10 13.500 12l2 2',
    log: 'M6 4h9l3 3v13H6zM9 10h6M9 13h6M9 16h4',
    clock: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16M12 7.500V12l3 2',
    leave: 'M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h4M14 8l4 4-4 4M18 12H10',
    trash: 'M5 7h14M10 7V5h4v2M7 7l1 12.500h8L17 7',
    filter: 'M4 7h16M7 12h10M10 17h4',
    columns: 'M5 5h14v14H5zM10 5v14M15 5v14',
    table: 'M4 6h16M4 12h16M4 18h16',
    board: 'M5 5h4v14H5zM10.500 5h4v9h-4zM16 5h3v6h-3z',
    calendar: 'M5 6h14v13H5zM5 10h14M9 4v4M15 4v4',
    memory: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z',
    file: 'M7 4h7l4 4v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM14 4v4h4',
    copy: 'M9 9h10v10H9zM5 15V5h10',
    more: 'M6 12h.01M12 12h.01M18 12h.01',
    refresh: 'M19 12a7 7 0 1 1-2-4.900M19 4v4h-4',
    lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
    fill: 'M5 12a7 7 0 1 1 7 7M5 12h7v7',
    fields: 'M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4',
    cards: 'M4 8h13v11H4zM7 8V5h13v11h-3',
    clock: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16M12 7.500V12l3 2',
    menu: 'M4 7h16M4 12h16M4 17h16',
    text: 'M6 18 11 6h1l5 12M8 14h7',
    tag: 'M4 5h7l9 9-6 6-9-9zM8 9h.01',
    link: 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1',
    lines: 'M5 7h14M5 12h14M5 17h8',
    sort: 'M8 5v14M5 16l3 3 3-3M16 19V5M13 8l3-3 3 3',
    options: 'M4 8h8M16 8h4M14 6v4M4 16h4M12 16h8M10 14v4',
    open: 'M14 5h5v5M19 5l-6 6M10 19H5v-5M5 19l6-6',
    bolt: 'M13 4 6 13.500h5L10.500 20 18 10.500h-5z',
    arrow: 'M5 12h14M14 7l5 5-5 5',
  }
  const icon = (name, cls) =>
    new Safe(
      `<svg class="icon ${esc(cls || '')}" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name] || PATHS.other}"/></svg>`,
    )

  const store = {
    get: (k, or) => {
      try {
        return JSON.parse(localStorage.getItem('crm-' + k)) ?? or
      } catch {
        return or
      }
    },
    set: (k, v) => {
      try {
        localStorage.setItem('crm-' + k, JSON.stringify(v))
      } catch {}
    },
  }
  const id = (x) => String(x).replace(/\W+/g, '-').toLowerCase()
  /* Words from a page, in quotation marks. What the reader says about an application form is ours, so it has none. */
  const words = (t) =>
    /^(On the|The) application form/.test(t) ? html`<span class="ours">${t}</span>` : html`<q>${t}</q>`
  return {
    words,
    html,
    esc,
    Safe,
    draw,
    today,
    plus,
    between,
    isDay,
    day,
    fullDay,
    written,
    away,
    ago,
    daysAgo,
    clock,
    dayOf,
    show,
    plural,
    link,
    site,
    icon,
    store,
    id,
  }
})()
