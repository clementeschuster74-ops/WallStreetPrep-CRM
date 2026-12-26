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
  /* These may hold a state that is not in the markup, such as a tick or a typed word, so two that look equal may not be.
     Whatever patch() sets as a property and not as an attribute has to be on this list. */
  const OWN = 'input,select,textarea,details,dialog'
  function patch(from, to) {
    if (from.nodeType !== 1) {
      if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue
      return
    }
    if (from.isEqualNode(to) && !from.matches(OWN) && !from.querySelector(OWN)) return
    for (const a of [...from.attributes]) if (!to.hasAttribute(a.name)) from.removeAttribute(a.name)
    for (const a of to.attributes) if (from.getAttribute(a.name) !== a.value) from.setAttribute(a.name, a.value)
    if (from.hasAttribute('data-keep')) return // what is typed in it is kept nowhere else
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
  function children(from, to, at = from.firstChild) {
    const keyed = new Map()
    for (const c of from.children) if (keyOf(c)) keyed.set(keyOf(c), c)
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
  /* `at`: a child of it from which on it is drawn, or null for what comes after the last. What stands before stays. */
  function draw(el, markup, at) {
    const t = document.createElement('template'),
      had = document.activeElement
    t.innerHTML = put(markup)
    children(el, t.content, at)
    if (had && had !== document.activeElement && had.isConnected && el.contains(had)) had.focus({ preventScroll: true })
  }

  /* ---- Dates: always a plain day, never a time zone ---- */
  const pad = (n) => String(n).padStart(2, '0')
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const today = () => window.CRM_TODAY || local(new Date())
  const plus = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
  const between = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
  const isDay = (x) => /^\d{4}-\d\d-\d\d$/.test(x || '')
  /* What writes a date in one shape takes long to make and no time to use, so each is made once. */
  const shapes = new Map()
  const show = (iso, o) => {
    const k = JSON.stringify(o),
      d = new Date(iso + 'T00:00:00Z')
    if (!shapes.has(k)) shapes.set(k, new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...o }))
    return isNaN(d) ? String(d) : shapes.get(k).format(d)
  }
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

  /* ---- Icons: one set, Lucide (ui/icons-license.txt), 24 by 24, drawn in the text color. Each is one path. ---- */
  const PATHS = {
    home: 'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    ask: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719',
    updates: 'M22 12 16 12 14 15 10 15 8 12 2 12M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
    case: 'M12 12h.01M16 6V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2M22 13a18.15 18.15 0 0 1-20 0M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2z',
    firm: 'M10 12h4M10 8h4M14 21v-3a2 2 0 0 0-4 0v3M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16',
    school: 'M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0zM22 10v6M6 12.5V16a6 3 0 0 0 12 0v-3.5',
    club: 'M18 21a8 8 0 0 0-16 0M5 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3',
    question: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01',
    material: 'M12 5v16M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z',
    other: 'M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1zM14 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0',
    people: 'M16 2v2M17.915 21a6 6 0 10-12 0M8 2v2M8 11a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z',
    hiring: 'M11 17l2 2a1 1 0 1 0 3-3M14 14l2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4M21 3l1 11h-2M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3M3 4h8',
    steps: 'M11 5h10M11 12h10M11 19h10M4 4h1v5M4 9h2M6.5 20H3.4c0-1 2.6-1.925 2.6-3.5a1.5 1.5 0 0 0-2.6-1.02',
    insight: 'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 22h4',
    plus: 'M5 12h14M12 5v14',
    search: 'M21 21l-4.34-4.34M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0',
    close: 'M18 6 6 18M6 6l12 12',
    check: 'M20 6 9 17l-5-5',
    down: 'M6 9l6 6 6-6',
    right: 'M9 18l6-6-6-6',
    left: 'M15 18l-6-6 6-6',
    out: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
    star: 'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z',
    undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11',
    send: 'M5 12l7-7 7 7M12 19V5',
    stop: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z',
    edit: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4',
    write: 'M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z',
    import: 'M12 15V3M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5',
    export: 'M12 3v12M17 8l-5-5-5 5M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
    keys: 'M10 8h.01M12 12h.01M14 8h.01M16 12h.01M18 8h.01M6 8h.01M7 16h10M8 12h.01M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2z',
    group: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM21 9H3M21 15H3',
    timeline: 'M6 5h12M4 12h10M12 19h8',
    more: 'M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0',
    collapse: 'M12 22v-6M12 8V2M4 12H2M10 12H8M16 12h-2M22 12h-2M15 19l-3-3-3 3M15 5l-3 3-3-3',
    expand: 'M12 22v-6M12 8V2M4 12H2M10 12H8M16 12h-2M22 12h-2M15 19l-3 3-3-3M15 5l-3-3-3 3',
    fold: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM9 3v18M16 15l-3-3 3-3',
    unfold: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM9 3v18M14 9l3 3-3 3',
    event: 'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2ZM13 5v2M13 17v2M13 11v2',
    scout: 'M5 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M2 21a8 8 0 0 1 10.434-7.62M15 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M22 22l-1.9-1.9',
    person: 'M7 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M20 21a8 8 0 0 0-16 0',
    log: 'M16 22h2a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v2.85M14 2v5a1 1 0 0 0 1 1h5M8 14v2.2l1.6 1M2 16a6 6 0 1 0 12 0a6 6 0 1 0 -12 0',
    clock: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M12 6v6l4 2',
    history: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2',
    leave: 'M16 17l5-5-5-5M21 12H9M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4',
    trash: 'M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
    filter: 'M2 5h20M6 12h12M9 19h6',
    columns: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM9 3v18M15 3v18',
    table: 'M3 9h18M9 3v18M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z',
    board: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM8 7v7M12 7v4M16 7v9',
    calendar: 'M8 2v3M16 2v3M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM3 9h18M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01M16 17h.01',
    file: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M10 9H8M16 13H8M16 17H8',
    copy: 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
    refresh: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5',
    lock: 'M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-7a2 2 0 0 1 2 -2zM7 11V7a5 5 0 0 1 10 0v4',
    fill: 'M5 3a2 2 0 0 0-2 2M19 3a2 2 0 0 1 2 2M21 19a2 2 0 0 1-2 2M5 21a2 2 0 0 1-2-2M9 3h1M9 21h1M14 3h1M14 21h1M3 9v1M21 9v1M3 14v1M21 14v1',
    fields: 'M10 5H3M12 19H3M14 3v4M16 17v4M21 12h-9M21 19h-5M21 5h-7M8 10v4M8 12H3',
    cards: 'M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1zM15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1zM15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1zM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1z',
    menu: 'M4 5h16M4 12h16M4 19h16',
    text: 'M12 4v16M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2M9 20h6',
    tag: 'M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42zM7 7.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0',
    link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
    lines: 'M21 5H3M15 12H3M17 19H3',
    sort: 'M21 16l-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16',
    options: 'M14 17H5M19 7h-9M14 17a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M4 7a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
    open: 'M15 3h6v6M21 3l-7 7M3 21l7-7M9 21H3v-6',
    bolt: 'M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z',
    arrow: 'M5 12h14M12 5l7 7-7 7',
    gaps: 'M13 5h8M13 12h8M13 19h8M3 17l2 2 4-4M3 7l2 2 4-4',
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
  const ours = (t) => /^(On the|The) application form/.test(t)
  const words = (t) =>
    ours(t) ? html`<span class="ours">${t}</span>` : html`<q>${t}</q>`
  return {
    words,
    ours,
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
