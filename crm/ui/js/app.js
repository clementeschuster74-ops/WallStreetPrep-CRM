/* The frame: what is loaded, where you are, and the parts every screen shares. Each screen is a file in js/screens/ that
   calls App.screen(name, draw) and App.on({...}). Nothing else has to change to add one. */
const App = (() => {
  const R = Rules,
    K = Kit,
    { html, icon, store } = K,
    $ = (s) => document.querySelector(s)
  /* Firm groups that go by other names now. A view, a list or an answer kept from before still asks for the old ones, which no firm is in. */
  const WERE = {
    'Private equity, credit and VC': ['Private equity', 'Venture capital', 'Private credit', 'Growth equity or VC, to sort'],
    'Growth equity': ['Private equity'],
  }
  const renamed = (v) =>
      v.where?.['Firm group'] ? { ...v, where: { ...v.where, 'Firm group': [...new Set(v.where['Firm group'].flatMap((g) => WERE[g] || g))] } } : v,
    each = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)])),
    renamedAll = (views) => each(views, (l) => l.map(renamed))
  /* D is what is saved. S is what you are doing. Only S changes while you type. */
  const D = {
    records: [],
    queue: [],
    aside: [],
    activity: [],
    drops: [],
    sources: [],
    openings: [],
    checkedAt: '',
    campusAt: '',
    gaps: null, // what is missing, worked out by the server (engine/gaps.py)
    names: {},
    loaded: false,
    early: '', // the screen whose own part of the records is here (team/data.js), and so the only one that is drawn
    late: false, // the records are here, and where each value came from and what changed is still on its way
    readOnly: !!Data.NO, // the team copy says so itself, so that no button to add shows while it loads and then goes away
    trouble: '',
  }
  const S = {
    at: { name: 'home', arg: '' },
    me: 'you', // who a change is signed by: with sign-in the account, see take()
    stars: store.get('stars', []),
    peek: '',
    chat: null,
    pop: '',
    edit: null,
    busy: '',
    dialog: '',
    menu: false,
    lists: each(store.get('lists', {}), renamed),
    saved: renamedAll(store.get('views', {})),
    seen: store.get('seen', ''),
    fold: store.get('fold', false),
    shut: store.get('shut', []),
    recent: store.get('recent', []),
    still: new Map(),
  }
  const screens = {},
    acts = {},
    inputs = {},
    submits = {},
    drawn = [],
    offers = []
  const screen = (name, draw, more = {}) => {
    screens[name] = { draw, ...more }
  }
  const on = (o) => Object.assign(acts, o),
    onInput = (o) => Object.assign(inputs, o),
    onSubmit = (o) => Object.assign(submits, o)
  const T = R.T,
    kinOf = (type) => Object.values(T).find((t) => t.family?.includes(type))?.family || [type], // the kinds that share one place in the menu
    typeOf = (many) => Object.keys(T).find((k) => T[k].many === many),
    rec = (id) => D.byId?.get(id)
  const iconOf = (type) => T[type].icon || 'other'
  const waiting = () => D.queue.filter((q) => q.state === 'open')
  /* A closing day somebody still has to confirm, for a program that has none saved. */
  const mayClose = (r) =>
    r.values.Deadline
      ? ''
      : waiting()
          .filter((q) => q.record === r.id && q.column === 'Deadline' && q.new)
          .map((q) => q.new)
          .sort()[0] || ''
  const mayCloseNote = (r) =>
    html`<a class="when" href="#updates" title="May close ${K.day(mayClose(r))}, needs your yes">May close ${K.day(mayClose(r))} <small>needs your yes</small></a>`
  /* Two answers for one field are one decision. The soonest closing day comes first. A day that has passed can wait, and so can one that nobody gave. */
  const decisions = () => {
    const m = new Map()
    for (const q of waiting()) {
      const k = q.kind === 'change' ? q.record + '|' + q.column : q.id
      m.has(k) ? m.get(k).push(q) : m.set(k, [q])
    }
    const due = ([q]) => {
      const d = q.kind === 'new' ? q.row?.Deadline : q.column === 'Deadline' ? q.new : rec(q.record)?.values.Deadline
      return !d ? '9' : d < K.today() ? '8' + d : d
    }
    return [...m.values()].sort((a, b) => (due(a) < due(b) ? -1 : due(a) > due(b) ? 1 : 0))
  }

  /* What the person signed in may do. On one's own computer there is nobody to ask. The server checks it again. */
  const may = (what) => !D.me || { save: ['owner', 'editor'], rule: ['owner'] }[what].includes(D.me.role)

  /* The first name of the person signed in, or nothing: on one's own computer nobody signs in. */
  const firstName = () => (D.me && D.names[D.me.by]?.split(' ')[0]) || ''
  /* Who made a change, in words. The server signs it with the letters of the account, and says whose they are. */
  const BY = { watcher: 'the job board check', XLSX: 'your workbooks', CAL: 'the campus check', WEB: 'the page check', AI: 'Ask and research', CRM: 'the CRM' }
  const by = (who) =>
    String(who || 'you')
      .split(', ')
      .map((x) => D.names[x] || BY[x] || x)
      .join(', ')
  /* A person typed it, alone or together with one of the checks. */
  const byHand = (who) =>
    String(who || 'you')
      .split(', ')
      .some((x) => !BY[x])

  /* ---- Loading and saving ---- */
  let mineTimer,
    sending = Promise.resolve(),
    agreed = null // the stars and views as the server had them when this page last heard or told
  const mineNow = () => JSON.parse(JSON.stringify({ stars: S.stars, views: S.saved }))
  /* What was changed between the two, or null. Only that is sent: the whole would take away what another computer added. */
  function mineSince(was, now) {
    const stars = {},
      views = {},
      put = (type, name, v) => ((views[type] ||= {})[name] = v)
    for (const id of was.stars) if (!now.stars.includes(id)) stars[id] = false
    for (const id of now.stars) if (!was.stars.includes(id)) stars[id] = true
    for (const type of new Set([...Object.keys(was.views), ...Object.keys(now.views)])) {
      const a = was.views[type] || [],
        b = now.views[type] || []
      for (const v of a) if (!b.some((x) => x.name === v.name)) put(type, v.name, null)
      for (const v of b) if (JSON.stringify(v) !== JSON.stringify(a.find((x) => x.name === v.name))) put(type, v.name, v)
    }
    return Object.keys(stars).length || Object.keys(views).length ? { stars, views } : null
  }
  /* The same change made to what the server has. It does this too: keep_mine in engine/store.py. */
  function withMine(mine, { stars, views }) {
    const all = { ...mine.views }
    for (const [type, change] of Object.entries(views)) {
      const l = all[type] || []
      all[type] = [
        ...l.filter((v) => change[v.name] !== null).map((v) => change[v.name] || v),
        ...Object.values(change).filter((v) => v && !l.some((x) => x.name === v.name)),
      ]
    }
    return {
      stars: [...mine.stars.filter((id) => stars[id] !== false), ...Object.keys(stars).filter((id) => stars[id] && !mine.stars.includes(id))],
      views: all,
    }
  }
  /* Both are kept in this browser as one, so that what was not sent yet when a tab was closed is sent the next time. */
  const keepHere = () => {
    store.set('stars', S.stars)
    store.set('views', S.saved)
    if (D.mine) store.set('mine', { by: S.me, was: agreed, now: mineNow() })
  }
  async function sendMine() {
    try {
      const now = mineNow(),
        change = mineSince(agreed, now)
      if (change) await Data.mine({ change })
      agreed = now
      keepHere()
    } catch (e) {
      toast(e.message)
    }
    mineTimer = 0
  }
  function keepMine() {
    keepHere()
    if (!D.mine) return
    clearTimeout(mineTimer)
    mineTimer = setTimeout(() => (sending = sending.then(sendMine)), 400) // one after the other
  }
  /* Also of a record of which some is still on its way: what it lacks, it goes on waiting for. */
  const copyOf = (x, more) => Object.assign(Object.create(Object.getPrototypeOf(x)), x, more)
  function take(data) {
    const before = D.loaded && new Set(D.activity.map((a) => a.id))
    D.next = null
    D.page ||= data.page // the version of the page this tab runs
    Object.assign(D, {
      records: data.records || [],
      queue: data.queue || [],
      aside: data.aside || [],
      activity: data.activity || [],
      drops: data.drops || [],
      sources: data.sources || [],
      openings: data.openings || [],
      logos: data.logos || null,
      checkedAt: data.checkedAt || '',
      campusAt: data.campusAt || '',
      gaps: data.gaps || null,
      version: data.version || '',
      me: data.me || null,
      names: data.names || {},
      readOnly: !!data.readOnly,
      loaded: !data.early,
      early: data.early || '',
      late: !!data.late,
      trouble: '',
    })
    // The day after its deadline a program counts as closed everywhere, even before the updater has said so.
    D.records = D.records.map((r) =>
      !r.away && R.over(r, K.today()) ? copyOf(r, { over: true, values: copyOf(r.values, { Status: 'Closed' }) }) : r,
    )
    if (D.me) {
      S.me = D.me.by
      Data.can.schema = may('rule')
    }
    /* Stars and saved views follow the person to any computer. What this browser had goes along the first time. */
    if (!before && data.mine) {
      D.mine = true
      const none = { stars: [], views: {} },
        last = store.get('mine', null),
        first = !last && !data.mine.stars.length && !Object.keys(data.mine.views).length,
        change = first ? mineSince(none, mineNow()) : last?.by === S.me ? mineSince(last.was, last.now) : null,
        mine = change ? withMine(data.mine, change) : data.mine
      agreed = data.mine
      S.stars = mine.stars
      S.saved = renamedAll(JSON.parse(JSON.stringify(mine.views))) // a view is changed where it stands, and `agreed` must not change with it
      change ? keepMine() : keepHere()
    }
    D.byId = new Map(D.records.filter((r) => !r.away).map((r) => [r.id, r]))
    pictures()
    return before ? D.activity.filter((a) => !before.has(a.id)) : []
  }
  /* A change made here leaves the row where it is, though its new value belongs somewhere else in the list. S.still holds such
     records as they were when the list was laid out, and `was` gives that one to whatever sorts, groups or filters. */
  const was = (r) => S.still.get(r.id) || r
  function takeStill(data) {
    const old = D.byId
    take(data)
    for (const r of D.records) {
      const o = old?.get(r.id)
      if (o && !S.still.has(r.id) && JSON.stringify(o.values) !== JSON.stringify(r.values)) S.still.set(r.id, o)
    }
  }
  /* The page comes first and never waits for a logo. The logos on the screen come right after it, into room that is kept for them,
     and the others when nothing else is left to do. They are held, so the next screen has its logos from the start. */
  let held = new Map(), // by address
    wanted = ''
  const idle = (f) => (window.requestIdleCallback || setTimeout)(f)
  const pictures = () =>
    idle(() => {
      const l = [...new Set(Object.values(D.logos || {}))],
        mine = l.join()
      if (mine === wanted) return
      wanted = mine
      held = new Map(l.filter((src) => held.has(src)).map((src) => [src, held.get(src)]))
      const left = l.filter((src) => !held.has(src))
      /* A few at a time, so that whatever is pressed meanwhile never waits behind hundreds of them. */
      const some = () => {
        if (mine !== wanted || !left.length) return
        const now = left.splice(0, 48).map((src) => {
          const i = new Image()
          i.fetchPriority = 'low'
          held.set(src, i)
          return new Promise((done) => {
            i.onload = i.onerror = done
            i.src = src
          })
        })
        Promise.all(now).then(() => idle(some))
      }
      some()
    })
  async function refresh() {
    try {
      const fresh = take(await Data.load()).filter((a) => a.by === 'watcher')
      render()
      App.here?.('records') // what was pressed meanwhile goes on (team/first.js)
      if (fresh.length) tellDrops(fresh)
    } catch (e) {
      if (!D.loaded) D.trouble = e.message
      if (D.loaded || D.early) toast(e.message, 'Try again', () => acts.reload())
      render()
    }
  }
  /* What came in while someone was reading waits: the page under them does not change. It is shown when they ask for it, or
     when they go to another page. */
  function hold(data) {
    const known = new Set([...D.activity, ...D.queue].map((x) => x.id)),
      fresh = (data.activity || []).filter((a) => !known.has(a.id)),
      asked = (data.queue || []).filter((q) => q.state === 'open' && !known.has(q.id))
    D.next = data
    D.waiting = fresh.length + asked.length
    render()
    const boards = fresh.filter((a) => a.by === 'watcher')
    if (boards.length) tellDrops(boards)
  }
  function showNext() {
    if (!D.next) return
    S.still.clear()
    take(D.next)
  }
  function tellDrops(fresh) {
    const drops = fresh.filter((a) => !a.field)
    if (drops.length)
      toast(
        drops.length === 1 ? `Just opened: ${drops[0].label}` : `${drops.length} programs just opened`,
        drops.length === 1 ? 'Open' : 'See them',
        () => {
          showNext()
          drops.length === 1 ? openRecord(drops[0].record) : go('updates')
        },
      )
    else toast(`${K.plural(fresh.length, 'change')} saved from the job boards`, 'See them', () => go('updates'))
  }
  /* Runs one call to the server. What was typed stays until it worked. */
  async function save(run, done) {
    if (S.busy) return toast('The last change is still being saved. Press Save again in a moment.')
    S.busy = 'saving'
    render()
    try {
      const r = await run()
      if (r?.data) takeStill(r.data)
      S.busy = ''
      const said = r?.results || [],
        no = said.filter((x) => x.result === 'refused')
      /* Nothing of it was saved: the form stays as it is, and says why. Where only some were refused, `done` tells which. */
      if (no.length && no.length === said.length) toast(`Not saved. ${no[0].why}`)
      else done?.(said, r)
    } catch (e) {
      S.busy = ''
      toast(e.message)
    }
    render()
  }
  /* Takes changes back, all of them or none, and answers whether that worked. `what` is said only then. */
  async function undo(ids, what) {
    let ok = true
    try {
      // One save that changed two fields of a record names both changes twice.
      takeStill((await Data.undo([...new Set(ids)])).data)
    } catch (e) {
      toast(e.message)
      ok = false
    }
    render()
    if (what && ok) toast(what)
    return ok
  }
  /* Saves items and says what happened, with a way back. */
  function saveItems(items, { say, done } = {}) {
    return save(
      () => Data.add(items, { approve: true }),
      (results) => {
        const n = (k) => results.filter((r) => r.result === k).length,
          no = results.find((r) => r.result === 'refused'),
          saved = results.filter((r) => r.result === 'saved'),
          changes = saved.flatMap((r) => r.changes || [])
        done?.(results)
        const text = saved.length
          ? (!no && say) || `${K.plural(saved.length, 'item')} saved`
          : n('waiting')
            ? results.find((r) => r.result === 'waiting').why || 'Sent to Updates for someone to check'
            : results.find((r) => r.why)?.why || 'That is already saved.'
        toast(
          text +
            (saved.length && n('waiting') ? `. ${n('waiting')} went to Updates` : '') +
            (no ? `${/[.]$/.test(text) ? '' : '.'} ${n('refused')} not saved: ${no.why}` : ''),
          changes.length ? 'Undo' : '',
          () => undo(changes, 'Undone.'),
        )
      },
    )
  }

  /* ---- Where you are: #home, #programs, #PRG-0001, #ask-<conversation> ---- */
  const kindOf = (id) => Object.keys(T).find((k) => id.startsWith(T[k].prefix))
  function read(hash) {
    let h = hash.slice(1) || 'home'
    try {
      h = decodeURIComponent(h)
    } catch {} // a % that stands for nothing: the address is read as it is
    const prefix = kindOf(h)
    if (prefix) return { name: 'record', arg: h }
    if (typeOf(h)) return { name: 'list', arg: typeOf(h) }
    const [name, ...rest] = h.split('-')
    return Object.hasOwn(screens, name) ? { name, arg: rest.join('-') } : { name: 'home', arg: '' }
  }
  const go = (where) => {
    if (location.hash.slice(1) === where) arrive()
    else location.hash = where
  }
  /* Where each page of the browser's history was scrolled to, so going back lands on the same row. */
  const spots = new Map()
  let entry = 0,
    entries = 0
  const scrollers = () => [pane(), $('.tablewrap')].filter(Boolean)
  function turnPage() {
    spots.set(
      entry,
      scrollers().map((e) => e.scrollTop),
    )
    const seen = history.state?.entry
    if (seen === undefined) history.replaceState({ entry: (entry = ++entries) }, '')
    else entry = seen
    return seen === undefined ? null : spots.get(seen)
  }
  /* An open record is a page of the browser's history too, so Back closes it and stays on the list. */
  function openPeek(id) {
    if (history.state?.peek) history.replaceState({ entry, peek: id }, '')
    else {
      spots.set(
        entry,
        scrollers().map((e) => e.scrollTop),
      )
      history.pushState({ entry: (entry = ++entries), peek: id }, '')
    }
    S.peek = id
    S.chat = null
  }
  function closePeek() {
    const id = S.peek
    S.peek = ''
    S.edit = null
    drawPeek()
    document.querySelector(`#main [data-id="${id}"]`)?.focus({ preventScroll: true })
  }
  addEventListener('popstate', () => {
    const to = read(location.hash),
      id = history.state?.peek || ''
    if (to.name !== S.at.name || to.arg !== S.at.arg) return // another screen: see arrive
    entry = history.state?.entry ?? entry
    S.chat = null
    if (id && wide()) {
      S.peek = id
      render()
    } else if (S.peek) closePeek()
  })
  /* A newer version of the page is taken on the way to another screen, never under someone who is reading. It waits for the next
     move while anything here would be lost with it: words typed, an answer being written, a save, an Undo, rows chosen, or the
     row that Back returns to. */
  let newer = false
  const nothingToLose = () =>
    !S.busy && !mineTimer && !S.nextEdit && !S.after && !$('#toastDo') && !S.ask?.now && !S.ask?.text.trim() && !S.ask?.half.trim() &&
    !(S.add && !S.add.done && (S.add.text || S.add.draft || S.add.rows)) &&
    !Object.values(S.lists).some((l) => l.q || l.chosen?.length) &&
    ![...document.querySelectorAll('textarea, input:not([type=checkbox], [type=radio])')].some((e) => e.value.trim())
  function arrive() {
    const was = S.at,
      spot = turnPage(),
      to = read(location.hash)
    if (newer && !spot && (to.name !== was.name || to.arg !== was.arg) && nothingToLose()) return location.reload()
    showNext()
    keepShape()
    S.at = read(location.hash)
    S.pop = ''
    S.menu = false
    S.edit = S.nextEdit || null
    if (!S.edit) S.cell = null
    S.nextEdit = null
    if (S.dialog !== 'add' || was.name !== S.at.name) S.dialog = ''
    if (was.name !== S.at.name || was.arg !== S.at.arg) {
      S.peek = (wide() && history.state?.peek) || ''
      /* The assistant stays open from page to page. What it is asked about is the record that is open now. */
      if (S.chat && (S.at.name === 'ask' || S.peek || !wide())) S.chat = null
      else if (S.chat) S.chat.about = S.at.name === 'record' ? S.at.arg : ''
      S.still.clear()
    }
    const moved = was.name !== S.at.name || was.arg !== S.at.arg
    screens[S.at.name].enter?.(S.at.arg, was)
    S.after ? render() : renderSoon({ top: moved ? !spot?.some(Boolean) : atTop() })
    if (moved) scrollers().forEach((e, i) => e.scrollTo(0, spot?.[i] || 0))
    if (moved) $('#main h1')?.focus({ preventScroll: true })
    if (S.at.name === 'record') looked(S.at.arg)
    S.after?.()
    S.after = null
  }
  /* What Home shows as recently viewed. */
  const looked = (id) => {
    S.recent = [id, ...S.recent.filter((x) => x !== id)].slice(0, 8)
    store.set('recent', S.recent)
  }
  const wide = () => innerWidth >= 1180
  /* The page scrolls inside its pane on a computer, and as a page on a phone. */
  const pane = () => (innerWidth >= 1024 ? $('#main') : document.scrollingElement)
  /* Beside the list when there is room, on its own page when there is not. */
  function openRecord(id, page, tab = 'details', only) {
    if (!rec(id)) return toast('That record is no longer saved.')
    if (page || !wide() || !screens[S.at.name].peeks) return go(id)
    S.edit = null
    S.cell = null
    openPeek(id)
    looked(id)
    S.tab = tab
    S.pop = ''
    only ? drawPeek() : render()
    $('#peek h2')?.focus({ preventScroll: true })
  }

  /* ---- Shared pieces ---- */
  const TONE = {
    Opened: 'open',
    Expected: 'soon',
    Estimated: 'soon',
    Closed: 'shut',
    Active: 'open',
    Inactive: 'shut',
    Merged: 'shut',
  }
  const pill = (v) => html`<span class="pill ${TONE[v] || ''}" title="${v}">${v}</span>`
  /* The updater has the posting, but its own page would not open so far. A blank deadline is then not the firm's answer. */
  const unread = (r) => !!r.postings?.length && !r.values.Deadline && r.postings.some((p) => !p.read && !p.closed)
  const near = (r, f) =>
    f.name === 'Deadline' &&
    r.values.Status === 'Opened' &&
    K.isDay(r.values.Deadline) &&
    K.between(K.today(), r.values.Deadline)
  /* A saved value, drawn by its kind. */
  function value(type, f, v, r) {
    if (!v) return ''
    if (f.name === 'Status') return pill(v)
    if (f.kind === 'date') {
      const n = r && near(r, f),
        hot = typeof n === 'number' && n >= 0 && n <= 7
      return html`<span class="when ${hot ? 'hot' : ''}">${K.day(v)}${typeof n === 'number' && n >= 0 && n <= 21 ? html` <small>${K.away(v)}</small>` : ''}</span>`
    }
    if (f.kind === 'link')
      return K.link(v)
        ? html`<a href="${v}" title="${K.site(v)}" target="_blank" rel="noopener noreferrer">${K.site(v)}⁠${icon('out')}</a>`
        : v
    if (f.kind === 'domain')
      return html`<a href="https://${v}" target="_blank" rel="noopener noreferrer">${v}⁠${icon('out')}</a>`
    if (f.kind === 'file') {
      const u = Data.fileUrl(v)
      return u
        ? html`<a href="${u}" target="_blank" rel="noopener">${icon('file')}${v}</a>`
        : html`<span class="filename">${icon('file')}${v}</span>`
    }
    if (f.kind === 'ref') {
      const to = R.refRecord(f, v, D.records)
      return to ? html`<a href="#${to.id}">${R.nameOf(to)}</a>` : v
    }
    if (f.kind === 'long') return html`<span class="long">${v}</span>`
    return plain(f, v)
  }
  const plain = (f, v) =>
    !v
      ? ''
      : f?.kind === 'date'
        ? K.day(v)
        : /^\d\d:\d\d$/.test(v) && / time$/.test(f?.name)
          ? new Date(`2000-01-01T${v}`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
        : f?.kind === 'ref'
          ? R.titleOf(R.refRecord(f, v, D.records) || { type: f.to, values: { [T[f.to].title]: v } })
          : f?.many
            ? R.parts(f, v).join(', ')
            : v
  /* A small square with a record's first letters, so rows are found by shape and color as well as by name. */
  const HUES = 9,
    hue = (t) => [...t].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES
  /* A record's own picture when the server has one, its first letters when not. */
  const logoOf = (r) =>
    r && D.logos?.[r.id] ? html`<img class="mono" src="${D.logos[r.id]}" alt="" decoding="sync">` : ''
  /* What stands there meanwhile says whose logo it waits for, so that team/data.js puts it in its place without a drawing. */
  const till = (r) => (r && Data.coming?.(r.id) ? html` data-logo="${r.id}"` : '')
  const mono = (name, waits) => {
    const w = String(name || '')
      .replace(/[^\p{L}\p{N} ]/gu, '')
      .split(' ')
      .filter((x) => x && !/^(and|of|the|co|university)$/i.test(x))
    return html`<i class="mono h${hue(String(name || ''))}" aria-hidden="true"${waits}>${(w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)).toUpperCase()}</i>`
  }
  const tile = (type, waits) =>
    html`<i class="tile-icon t-${type}" aria-hidden="true"${waits}>${icon(T[type] ? iconOf(type) : type)}</i>`
  /* The record a name stands for. Rows ask for the same few again and again, so each answer is kept until the records change. */
  let known = { of: null, by: new Map() }
  const named = (type, name) => {
    if (known.of !== D.records) known = { of: D.records, by: new Map() }
    const key = type + '|' + name
    if (!known.by.has(key)) known.by.set(key, R.refRecord({ to: type }, name, D.records))
    return known.by.get(key)
  }
  const markOf = (type, name) => {
    const r = D.logos && named(type, name)
    return logoOf(r) || mono(name, till(r))
  }
  /* The mark in front of a record: its own picture, else that of the firm or university it belongs to, else first letters for
     an organization and the icon of its kind for the rest. */
  const mark = (r) => {
    const logo = logoOf(r)
    if (logo) return logo
    const own = T[r.type].mark || (r.type === 'event' && r.values.Firm && Query.reach(r, D.records) ? 'Firm' : T[r.type].parent), // of no one school
      up = R.fieldOf(r.type, own || ''),
      name = up && r.values[up.name],
      of = D.logos && name && named(up.to, name),
      waits = till(r) || till(of)
    return (
      logoOf(of) ||
      (r.type === 'program' || (T[r.type].mark && name)
        ? mono(name, waits)
        : ['firm', 'school', 'club', 'search'].includes(r.type)
          ? mono(R.titleOf(r), waits)
          : tile(r.type, waits))
    )
  }
  /* A picture that does not load is asked for twice more, and then gives way to the first letters. The count is of one address:
     drawing again may give the same element the picture of another record. */
  const askedAgain = new WeakMap()
  document.addEventListener(
    'error',
    ({ target: e }) => {
      const src = e.matches?.('img') && e.getAttribute('src'),
        was = askedAgain.get(e),
        n = was?.src === src ? was.n + 1 : 1
      if (src && n < 3) {
        askedAgain.set(e, { src, n })
        return setTimeout(() => e.getAttribute('src') === src && e.setAttribute('src', src), 500)
      }
      const id = e.matches?.('img.mono') && Object.keys(D.logos || {}).find((k) => D.logos[k] === src)
      if (id) {
        delete D.logos[id]
        render()
      }
    },
    true,
  )
  const fieldIcon = (f) =>
    icon(
      f.kind === 'ref'
        ? iconOf(f.to)
        : {
            list: 'tag',
            date: 'calendar',
            link: 'link',
            domain: 'link',
            long: 'lines',
            file: 'file',
            year: 'calendar',
            count: 'case',
          }[f.kind] || 'text',
    )
  /* The bar on top of every page: where you are on the left, what you can do on the right. Ask is in the menu, and only there. */
  const head = ({ mark: m, crumb, title, h1 = true, after = '', acts = '' }) =>
    html`<header class="head">${m || ''}${crumb ? html`<a class="crumb" href="#${crumb[0]}">${crumb[1]}</a><span class="slash" aria-hidden="true">/</span>` : ''}${h1 ? html`<h1 tabindex="-1">${title}</h1>` : html`<span class="here">${title}</span>`}${after}<div class="acts">${acts}</div></header>`
  /* A screen that is not a list: its mark and name are the same in the menu, in its bar and while it loads. */
  const PLACES = {
      home: ['home', 'Home'],
      shortlist: ['star', 'Shortlist'],
      ask: ['ask', 'Ask'],
      updates: ['updates', 'Updates'],
      evidence: ['log', 'Evidence log'],
      blanks: ['fill', 'Fill in blanks'],
      fields: ['fields', 'Fields'],
      people: ['person', 'People'],
    },
    place = (name, more) => head({ mark: tile(PLACES[name][0]), title: PLACES[name][1], ...more })
  /* A number beside a name keeps the width of the largest it can be, so what comes after it stays where it is. */
  const count = (n, most = n) =>
    html`<span class="count" style="min-width:calc(${most.toLocaleString('en-US').length}ch + 2px)">${n.toLocaleString('en-US')}</span>`
  /* The row of tabs, the same on every screen. A tab: its name, what it does, whether it is on, and how many when that helps. */
  const tabs = (label, list, most) =>
    html`<div class="tabs" role="group" aria-label="${label}">${list.map((t) => html`<button data-do="${t.do}" data-name="${t.data ?? ''}" data-key="tab-${t.data ?? ''}" aria-pressed="${!!t.on}">${t.icon ? icon(t.icon) : ''}${t.name}${t.n === undefined ? '' : count(t.n, most)}</button>`)}</div>`
  /* Something not everyone may see says so wherever it is named. */
  const limit = (r) =>
    r.values['Who may see'] && r.values['Who may see'] !== 'Students'
      ? html` <span class="pill bad">${r.values['Who may see']}</span>`
      : ''
  /* The same in a row of a table, where it is a lock at the end of the name, so the row stays as high as the others. */
  const lock = (r) => {
    const who = r.values['Who may see']
    return who && who !== 'Students'
      ? html`<span class="lock" title="${who}">${icon('lock')}<span class="sr">${who}</span></span>`
      : ''
  }
  const star = (r) =>
    html`<button class="iconbtn star" data-do="star" data-id="${r.id}" aria-pressed="${S.stars.includes(r.id)}" data-tip="Star" aria-label="Star ${R.titleOf(r)}">${icon('star')}</button>`
  const several = (r) => {
    const x = Query.several(r, 'School', D.records)
    return x && (x.say === 'Open' ? 'Open to any college' : x.at.length > 1 ? `${x.at.length} schools` : `${r.values.School} and other colleges`)
  }
  /* What a record is called in a row. One that stands for several search firms names them all. */
  const titled = (r) => {
    const x = Query.several(r, T[r.type].title, D.records)
    if (!x) return R.titleOf(r)
    const l = x.at.map((y) => y.name.replace(/ Search Partners$/, ''))
    return `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`
  }
  /* A full-time job says so beside its name wherever it can stand among internships. */
  const jobTag = (rows) => {
    const n = rows.filter((r) => r.type === 'program' && R.programKind(r.values) === 'Full-time').length
    return n ? html`<small class="pill jobtag">${n < rows.length ? 'Some full-time' : 'Full-time'}</small>` : ''
  }
  /* So does a program that is not of the US and Canada, wherever the two can stand together. */
  const sideTag = (rows) => {
    const all = new Set(rows.filter((r) => r.type === 'program').map((r) => R.sideOf(r.values))),
      l = [...all].filter((s) => s !== T.program.split.now)
    return l.length ? html`<small class="pill jobtag">${all.size > 1 ? 'Some ' : ''}${l.length > 1 ? 'abroad' : l[0] === 'Not known' ? 'Region not known' : l[0]}</small>` : ''
  }
  const under = (r) =>
    [
      r.type === 'headhunter' ? (r.values.Date ? K.day(r.values.Date) : r.values.Period) : '',
      r.type === 'client' ? r.values.Headhunter : '',
      r.type === 'timing' ? r.values.When : '',
      r.type === 'search' ? r.values.Focus : '',
      r.type === 'program' ? r.values.Firm : '',
      r.type === 'program' && R.sideOf(r.values) !== T.program.split.now ? R.sideOf(r.values) : '',
      r.values.School && r.type !== 'school' ? several(r) || r.values.School : '',
      r.type === 'program' ? r.values.Cycle : '',
      r.type === 'firm' ? (r.values['Firm type'] || '').replaceAll('; ', ', ') : '',
      r.type === 'firm' ? r.values.HQ : '',
      r.type === 'school' ? r.values.City : '',
      r.type === 'question' || r.type === 'material' ? r.values.Topic : '',
      r.type === 'material' ? r.values.Kind : '',
      r.type === 'question' ? r.values.Firm : '',
    ]
      .filter(Boolean)
      .join(', ')
  /* One line for one record, the same everywhere. */
  function row(r, { end, icon: withIcon = true } = {}) {
    const last =
      end !== undefined
        ? end
        : r.type === 'program'
          ? r.values.Deadline && r.values.Status === 'Opened'
            ? value('program', R.fieldOf('program', 'Deadline'), r.values.Deadline, r)
            : pill(r.values.Status)
          : ''
    return html`<li><a class="row" href="#${r.id}" data-do="open" data-id="${r.id}">${withIcon ? mark(r) : ''}<span class="grow"><b>${titled(r)}</b><small>${under(r)}</small>${limit(r)}</span>${last ? html`<span class="end">${last}</span>` : ''}</a></li>`
  }
  /* A button with a menu that always opens downward. What each one shows is kept, so that it opens without a drawing of the page. */
  const menus = new Map()
  const inMenu = (id, face, body, { cls = '', label = '' } = {}) =>
    html`<button id="${id}" class="btn ${cls}" data-do="pop" aria-haspopup="true" aria-expanded="${S.pop === id}" ${label ? html`aria-label="${label}"` : ''}>${face}</button>${S.pop === id ? html`<div class="pop" id="${id}-pop">${typeof body === 'function' ? body() : body}</div>` : ''}`
  const menu = (id, ...has) => {
    menus.set(id, has)
    return html`<span class="popwrap" data-key="pop-${id}">${inMenu(id, ...has)}</span>`
  }
  /* A heading that folds what is under it, the same everywhere: groups of a table, sections of a page, cards on Home. What a
     person folds stays folded in this browser. */
  let folds = []
  const isShut = (id) => S.shut.includes(id)
  const foldHead = (id, face) => {
    if (!folds.includes(id)) folds.push(id) // a group drawn by itself is in it already
    return html`<button class="foldhead" data-do="shut" data-id="${id}" aria-expanded="${!isShut(id)}">${icon(isShut(id) ? 'right' : 'down')}${face}</button>`
  }
  /* All of them at once. Call it after what holds the headings is drawn. With nothing to fold it stays, and rests. */
  const foldAll = () => {
    const [name, face] = folds.length && folds.every(isShut) ? ['Expand all', 'expand'] : ['Collapse all', 'collapse']
    return html`<button class="btn quiet foldall" data-do="shutall" data-ids="${JSON.stringify(folds)}" aria-label="${name}" aria-disabled="${!folds.length}">${icon(face)}<span class="word">${name}</span></button>`
  }
  const empty = (title, text, act) => html`<div class="empty"><b>${title}</b><p>${text}</p>${act || ''}</div>`
  let toastTimer
  /* The last thing that can go back, from its message, from the search box or with Ctrl Z. */
  acts.undolast = () => {
    const u = S.undo
    if (!u) return toast('Nothing to undo. Older changes are under Updates, Saved.')
    S.undo = null
    u.run()
  }
  function toast(text, action, run) {
    if (action === 'Undo') {
      const go = run
      S.undo = { text, run: go }
      run = () => {
        S.undo = null
        go()
      }
    }
    clearTimeout(toastTimer)
    const e = $('#toast')
    K.draw(
      e,
      html`<div class="toast" data-key="${Date.now()}"><span>${text}</span>${action ? html`<button id="toastDo">${action}</button>` : ''}<button id="toastNo" aria-label="Dismiss">${icon('close')}</button></div>`,
    )
    if (e.showPopover) {
      if (e.matches(':popover-open')) e.hidePopover()
      e.showPopover()
    }
    /* It leaves as it came, only quicker. What was pressed happens at once. */
    const gone = () => {
      const t = e.firstElementChild,
        clear = () => {
          if (t && !t.isConnected) return // a newer message has taken its place
          K.draw(e, html``)
          if (e.matches?.(':popover-open')) e.hidePopover()
        },
        leaving = Motion.play(t, [{ opacity: 1 }, { opacity: 0, translate: '0 6px' }], { length: 'quick' })
      if (!leaving) return clear()
      t.inert = true
      for (const b of t.querySelectorAll('[id]')) b.removeAttribute('id')
      leaving.finished.then(clear, () => {})
    }
    if (action)
      $('#toastDo').onclick = () => {
        gone()
        run()
      }
    $('#toastNo').onclick = gone
    toastTimer = setTimeout(gone, action ? 10000 : 5000)
  }

  /* ---- The frame ---- */
  const here = (where) => {
    const a = S.at,
      r = a.name === 'record' && rec(a.arg)
    const kin = (k) => T[kinOf(k)[0]].many === where // the menu has the first of a family
    return a.name === where || (a.name === 'list' && kin(a.arg)) || (r && kin(r.type))
      ? 'page'
      : false
  }
  const badge = (n) => (n ? html`<i class="badge">${n}<span class="sr"> waiting</span></i>` : '')
  const account = () =>
    D.me
      ? html`${may('rule') ? html`${link('people')}` : ''}<a href="/sign-in" role="button" data-do="signout">${icon('leave')}<span>Sign out ${by(D.me.by)}</span></a>`
      : ''
  const link = (where, name = PLACES[where][1], i = tile(PLACES[where][0]), more = '') =>
    html`<a href="#${where}" aria-current="${here(where)}" ${S.fold ? html`aria-label="${name}${where === 'updates' && decisions().length ? `, ${decisions().length} waiting` : ''}"` : ''}>${i}<span>${name}</span>${more}</a>`
  const kept = () => {
    const v = Object.entries(S.saved)
      .flatMap(([k, l]) => (T[k] ? l.filter((v) => v.pin !== false).map((v) => [k, v.name]) : []))
      .slice(0, 8)
    return v.length
      ? html`<div class="links kept" role="group" aria-label="Saved views"><b>Saved views</b>${v.map(([k, n]) => html`<a href="#${T[k].many}" data-do="savedview" data-type="${k}" data-name="${n}" data-key="v-${k}-${n}">${tile(k)}<span>${n}</span></a>`)}</div>`
      : ''
  }
  const keyName = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'
  const logo = () =>
    html`<a class="brand" href="#home" aria-label="Wall Street Prep Recruiting, Home"><img class="on-light" src="logo.svg" alt="Wall Street Prep"><img class="on-dark" src="logo-dark.svg" alt="Wall Street Prep"></a>`
  /* schema.json says which kinds of record sit under which heading. A kind made later, under no heading, comes last. */
  const groups = () => {
    const g = R.schema.groups || [],
      in_ = new Set(['program', ...g.flatMap((x) => x.types), ...Object.values(T).flatMap((t) => t.family || [])]),
      rest = Object.keys(T).filter((k) => !in_.has(k))
    return [...g, ...(rest.length ? [{ name: 'More', types: rest }] : [])].filter((x) => x.menu !== false)
  } // left out of the menu: found on a firm's or university's page, and in Search
  const nav =
    () => html`<div class="side-top">${logo()}<button class="iconbtn" data-do="fold" aria-expanded="${!S.fold}" aria-label="${S.fold ? 'Widen the menu' : 'Narrow the menu'}">${icon(S.fold ? 'unfold' : 'fold')}</button><button class="find" data-do="find" aria-label="Search">${icon('search')}<span>Search</span><kbd>${keyName}K</kbd></button></div>
    <div class="side-mid"><div class="links">${link('home')}${link('programs', T.program.menu, tile('program'))}${link('shortlist')}${Data.can.ask ? link('ask') : ''}${link('updates', undefined, undefined, badge(decisions().length))}</div>
    ${groups().map((g) => html`<div class="links" role="group" aria-label="${g.name}"><b>${g.name}</b>${g.types.map((k) => link(T[k].many, T[k].menu, tile(k)))}</div>`)}
    <div class="links" role="group" aria-label="Tools"><b>Tools</b>${link('blanks')}${link('fields')}<button class="keys" data-do="hotkeys" ${S.fold ? html`aria-label="Shortcuts"` : ''}>${tile('keys')}<span>Shortcuts</span></button></div>
    ${kept()}</div><div class="links low">${account()}${D.next && D.waiting ? html`<button class="fresh" data-do="shownew">${icon('refresh')}<span>${K.plural(D.waiting, 'new change')}. Show ${D.waiting === 1 ? 'it' : 'them'}</span></button>` : html`<p class="asof">${D.checkedAt ? html`Job boards read ${K.ago(D.checkedAt)}.<br>${D.campusAt ? `School calendars read ${K.ago(D.campusAt)}.` : D.loaded ? K.plural(D.records.length, 'record') + ' saved.' : ''}` : D.loaded ? '' : html`${Shape.bar(104)}<br>${Shape.bar(116)}<br>${Shape.bar(40)}`}</p>`}</div>`
  const bar = () =>
    html`<a href="#home" aria-current="${here('home')}">${icon('home')}Home</a><a href="#ask" aria-current="${here('ask')}">${icon('ask')}Ask</a><button class="plus" data-do="add">${icon('plus')}<span>Add</span></button><a href="#updates" aria-current="${here('updates')}">${icon('updates')}Updates${badge(decisions().length)}</a><button data-do="menu" aria-expanded="${S.menu}" aria-controls="nav">${icon('menu')}More</button>`
  /* While the records load: the page as it was last time, without its words (shape.js). The first time, what the page draws by
     itself, or its bar and name over rows of a mark and two lines. */
  const shapeName = () => (S.at.name === 'record' ? 'record-' + kindOf(S.at.arg) : S.at.name === 'list' ? S.at.arg : S.at.name + (S.at.arg ? '-one' : ''))
  const bones = (n = 9) =>
    html`<ul class="bones" aria-hidden="true">${Array.from({ length: n }, (_, i) => html`<li><i class="mono bone"></i><span class="grow">${Shape.bar([184, 152, 216, 168][i % 4])}${Shape.bar([112, 136, 88][i % 3], 'small')}</span>${Shape.bar(56)}</li>`)}</ul>`
  const skeleton = () => {
    const { name, arg } = S.at,
      was = Shape.of(shapeName())
    if (was) return was
    if (['list', 'home', 'ask', 'fields', 'shortlist'].includes(name)) return screens[name].draw(arg)
    if (name === 'record')
      return html`${head({ mark: tile(kindOf(arg)), crumb: [T[kindOf(arg)].many, T[kindOf(arg)].menu], title: Shape.bar(140), h1: false })}<div class="record"><header class="hero"><div class="top"><i class="mono bone"></i><div class="grow"><h1 class="of">${Shape.bar(240)}</h1><p class="sub">${Shape.bar(160)}</p></div></div></header><div class="card-of what-it-is"><section class="block facty"><header><h3>Details</h3></header><dl class="facts">${Array.from({ length: 10 }, (_, i) => html`<div class="fact"><dt>${Shape.bar([72, 96, 56][i % 3])}</dt><dd>${Shape.bar([96, 128, 72, 144][i % 4])}</dd></div>`)}</dl></section></div><aside class="card-of beside"><section class="block"><header><h3>Next steps</h3></header>${bones(2)}</section></aside><section class="card-of belongs"><div class="tabs"></div>${bones(6)}</section></div>`
    return html`<div class="list">${place(name)}${name === 'people' ? '' : html`<div class="viewbar">${name === 'updates' ? tabs('Updates', ['Saved', 'What’s missing', 'Job boards', 'Left out'].map((n, i) => ({ name: n, on: !i }))) : ''}</div>`}${bones(12)}</div>`
  }
  /* Kept when the page is left, unless something is open over it that would not be there next time. */
  const keepShape = () => {
    if (D.loaded && complete() && !S.pop && !S.cell && !S.dialog && !S.peek && !S.chat && !document.querySelector('#main > .page > .empty')) Shape.keep(shapeName(), $('#main'))
  }
  addEventListener('pagehide', keepShape)
  /* A screen is drawn when what it shows is here: Home and a list with their own part of the records, any other with all of them, and
     one that says where values came from or what changed (`history`) with the history. Until then it is an outline, never half of what
     is saved. */
  const at = () => `${S.at.name}/${S.at.arg}`,
    complete = () => (D.loaded ? !screens[S.at.name].soon && (!D.late || !screens[S.at.name].history) : D.early === at())
  /* A list with only its columns can be read, narrowed and opened. Whatever else is pressed on it is done once every record is here. */
  const LOOKS = 'open star pop shut shutall bank moreof kin view starred season split by group sort turnsort unfilter unbunch clear filterfield'.split(' ')
  let short = '' // a list that turned out to need more than its columns
  function wait() {
    short = at()
    render()
  }
  /* Does it now, or once every record is here, wherever it was pressed: on the list or in Search. True when it waits. */
  function later(what, run) {
    if (!D.early || S.at.name !== 'list' || LOOKS.includes(what)) return run()
    App.waits('records', run)
    wait()
    return true
  }
  const broken = () =>
    html`<div class="page">${empty('The CRM did not load', D.trouble, html`<button class="btn main" data-do="reload">Try again</button>`)}</div>`

  let last = ''
  function trying(draw) {
    try {
      draw()
    } catch (e) {
      if (!Data.WAIT || e !== Data.WAIT) throw e
      wait()
    }
  }
  const render = () => trying(drawAll),
    dialog = () => trying(drawDialog)
  function drawAll() {
    /* Its part is taken when it is needed, and no other screen is drawn from it. */
    if (!D.loaded && Data.early && (short === at() || !complete())) Data.early(short === at() ? null : S.at)
    /* Nothing in an outline can be pressed yet. */
    const ready = complete()
    $('#main').inert = !ready && !D.trouble
    if ($('#main').inert) $('#main').setAttribute('aria-busy', 'true')
    else $('#main').removeAttribute('aria-busy')
    if (D.trouble && !ready) K.draw($('#main'), broken())
    else if (!ready) K.draw($('#main'), skeleton())
    else {
      const s = screens[S.at.name]
      if (S.peek && !rec(S.peek)) S.peek = ''
      folds = []
      App.rest = null
      K.draw($('#main'), s.draw(S.at.arg))
      drawPanel()
      const title = $('#main h1')?.textContent
      if (title && title !== last) document.title = `${(last = title)} | Wall Street Prep Recruiting`
    }
    K.draw(
      $('#top'),
      html`${logo()}<button class="iconbtn" data-do="find" aria-label="Search">${icon('search')}</button>`,
    )
    drawNav()
    K.draw($('#bar'), bar())
    document.body.classList.toggle('menu', S.menu)
    document.body.classList.toggle('folded', !!S.fold && innerWidth >= 1024)
    drawDialog()
    drawn.forEach((f) => f())
    placeMenus()
  }
  /* A press that changes the whole table of a list draws the rows that the window shows, and the others once the browser has shown
     those. Whatever comes in between, but the next letter of a search, finds the table whole: it is finished first. */
  let turn = 0
  const atTop = () => scrollers().every((e) => !e.scrollTop)
  function renderSoon({ wait = 0, top = atTop() } = {}) {
    if (!top || !D.loaded || document.hidden || S.at.name !== 'list' || S.edit || S.dialog || S.menu) return render()
    App.room = Math.ceil(innerHeight / 36)
    try {
      render()
    } finally {
      App.room = Infinity
    }
    const mine = ++turn
    if (App.rest) requestAnimationFrame(() => setTimeout(() => mine === turn && whole(), wait))
  }
  function whole() {
    const draw = App.rest
    if (!draw) return
    App.rest = null
    trying(draw)
    drawn.forEach((f) => f())
  }
  const letter = (ev) => ev.target.id === 'q' && (ev.type === 'input' || (!ev.ctrlKey && !ev.metaKey && !ev.altKey && (ev.key.length === 1 || /^(Backspace|Delete|Shift|Process|Unidentified)$/.test(ev.key))))
  for (const x of ['pointerdown', 'mousedown', 'click', 'touchstart', 'wheel', 'contextmenu', 'copy', 'blur', 'beforeprint', 'resize', 'popstate'])
    addEventListener(x, (ev) => (x !== 'blur' || ev.target === window) && whole(), { capture: true, passive: true })
  for (const x of ['keydown', 'input']) addEventListener(x, (ev) => letter(ev) || whole(), true)
  addEventListener('scroll', () => atTop() || whole(), { capture: true, passive: true })
  document.addEventListener('visibilitychange', whole)
  function placeMenus() {
    // A menu near the right edge moves left, never up. The one in a conversation's bar has its place from ask.css.
    for (const p of document.querySelectorAll('.popwrap > .pop:not(.composer .pop, .cellpop)')) {
      p.style.left = '0'
      // Widths, not rects: a menu that is still growing measures smaller than it is.
      const over = p.parentElement.getBoundingClientRect().left + p.offsetWidth - document.documentElement.clientWidth + 12
      if (over > 0) p.style.left = -over + 'px'
      p.style.transformOrigin = `${Math.max(0, over) + p.parentElement.offsetWidth / 2}px 0` // it grows out of its button
    }
  }
  /* A menu that opens or closes changes nothing but itself, and so only it is drawn: the one that is open on the page and the one
     that S.pop names. A menu that menu() did not make, and one that is not on the page, take a whole drawing. */
  const popped = [] // what a screen forgets once another menu is open
  function drawMenus() {
    const l = new Set([...document.querySelectorAll('.popwrap > .pop')].map((p) => p.parentElement))
    if (S.pop) l.add(document.getElementById(S.pop)?.parentElement)
    const ids = [...l].map((w) => w?.dataset.key?.slice(4))
    if (!D.loaded || document.body.classList.contains('menu') || S.dialog || S.cell || !ids.every((id) => menus.has(id))) return render()
    popped.forEach((f) => f())
    ;[...l].forEach((w, i) => K.draw(w, inMenu(ids[i], ...menus.get(ids[i]))))
    drawn.forEach((f) => f())
    placeMenus()
  }
  /* The menu of a phone opens and closes over a page that stays as it is. */
  function drawMenu() {
    if (!D.loaded || S.dialog || S.cell || S.pop || $('.popwrap > .pop')) return render()
    drawNav()
    K.draw($('#bar'), bar())
    document.body.classList.toggle('menu', S.menu)
    drawn.forEach((f) => f())
  }
  /* Whether a part of a list can be drawn by itself: nothing is open over the page that the same press closes. */
  const alone = () => D.loaded && S.at.name === 'list' && !S.dialog && !document.body.classList.contains('menu') && !$('.popwrap > .pop')
  /* The record beside a list, and the rows that are marked as open there: each says in data-of which records it stands for,
     and `here` is the first word of its class. */
  function drawPeek() {
    if (!alone() || $('#main .cellpop') || (S.peek && !rec(S.peek))) return render()
    for (const e of document.querySelectorAll('#main tr.here')) e.className = e.className.replace(/^here/, '')
    if (S.peek) for (const e of document.querySelectorAll(`#main tr[data-of~="${CSS.escape(S.peek)}"]`)) e.className = 'here' + e.className
    drawPanel()
    drawn.forEach((f) => f())
  }
  /* The assistant beside a page while its answer comes in: the page is drawn when it is whole. */
  function drawChat() {
    if (!D.loaded || S.dialog || S.at.name === 'ask') return render()
    if (!S.chat) return
    drawPanel()
    drawn.forEach((f) => f())
    placeMenus()
  }
  /* The panel keeps what it holds while it slides away, inert, and is emptied once it is gone. On the way to another screen and
     in a narrow window, where it has moved into the page, it goes at once. */
  const soon = (r) =>
    html`<header class="head">${tile(r.type)}<span class="here">${T[r.type].one[0].toUpperCase() + T[r.type].one.slice(1)}</span><div class="acts"><button class="iconbtn" data-do="unpeek" aria-label="Close">${icon('close')}</button></div></header><div class="panel" aria-busy="true"><div class="top">${mark(r)}<div class="grow"><h2 tabindex="-1">${titled(r)}</h2></div></div>${D.trouble ? empty('The rest did not load', D.trouble, html`<button class="btn" data-do="reload">Try again</button>`) : bones(7)}</div>`
  let shown = '',
    shownAt = ''
  function drawPanel() {
    const p = $('#peek'),
      body = S.chat ? App.chat() : S.peek ? (D.late ? soon(rec(S.peek)) : App.peek(rec(S.peek))) : null,
      id = S.chat ? '' : S.peek,
      next = shown && id && id !== shown,
      moved = shownAt !== S.at.name + S.at.arg
    shown = id
    shownAt = S.at.name + S.at.arg
    if (body) {
      K.draw(p, body)
      p.setAttribute('aria-label', S.chat ? 'Assistant' : 'Record')
    }
    p.inert = !body
    document.body.classList.toggle('peeking', !!body)
    if (next) Motion.play(p.querySelector('.panel'), [{ opacity: 0.3 }, { opacity: 1 }]) // another record, in the same panel
    if (body || !p.firstChild) return
    const empty = () => !document.body.classList.contains('peeking') && K.draw(p, html``),
      leaving = wide() && !moved && !Motion.still() ? p.getAnimations() : []
    leaving.length ? Promise.allSettled(leaving.map((a) => a.finished)).then(empty) : empty()
  }
  /* The highlight of the menu goes from the page that was chosen to the one that is now. */
  let drawnAt = ''
  function drawNav() {
    const here = () => $('#nav [aria-current=page]'),
      moved = drawnAt && drawnAt !== S.at.name + S.at.arg,
      from = moved && Motion.topOfMark(here())
    drawnAt = S.at.name + S.at.arg
    K.draw($('#nav'), nav())
    if (from) Motion.glideMark(here(), from)
  }
  const dialogs = {}
  /* What is typed or pressed in a window, or in the box of a table's cell, shows nowhere else, so only that is drawn. `e` is where it was. */
  function redraw(e) {
    const cell = S.edit && S.cell && S.cell.in !== 'record' && e?.closest('.cellpop'),
      r = cell && rec(S.cell.id)
    if (r) K.draw(cell, App.editor(r, R.fieldOf(r.type, S.cell.f)))
    else if (S.dialog && !S.pop && !S.menu && e?.closest('#dialog')) dialog()
    else if (S.edit && S.cell?.in === 'record' && e?.closest('#peek')) return drawPeek()
    else return render()
    drawn.forEach((f) => f())
  }
  function drawDialog() {
    const e = $('#dialog'),
      d = dialogs[S.dialog]
    if (!d) {
      if (!e.open) return
      e.close()
      e.inert = true
      // Emptied once it has faded, unless another window has opened meanwhile.
      const empty = () => !e.open && K.draw(e, html``),
        leaving = Motion.still() ? [] : e.getAnimations()
      leaving.length ? Promise.allSettled(leaving.map((a) => a.finished)).then(empty) : empty()
      return
    }
    e.inert = false
    if (!e.open) K.draw(e, html``) // nothing left over from a window that was still fading
    e.className = S.dialog
    K.draw(e, d.draw())
    e.setAttribute('aria-label', d.label)
    if (!e.open) {
      e.showModal()
      d.open?.()
    }
  }
  function show(name) {
    const over = $('.popwrap > .pop') || document.body.classList.contains('menu') // it closes them, and the press that opens it may have let go of them already (see the clicks)
    S.dialog = name
    S.pop = ''
    S.menu = false
    over ? render() : dialog()
  }
  const hide = () => {
    dialogs[S.dialog]?.close?.()
    S.dialog = ''
    S.pop || S.menu ? render() : dialog()
  }
  /* A star changes nothing on a list or a record but its own buttons and the number on the tab Starred, so only those are drawn
     again. Not where more depends on it: among the starred, on any other screen, beside the assistant, whose first questions
     name what is starred, and where the same press closes a menu. A place that shows what is starred on a list has to be added. */
  function drawStar(id) {
    const { name, arg } = S.at,
      list = name === 'list' && S.lists[arg],
      n = $('#main [data-do=starred] .count')
    if (!D.loaded || !(name === 'record' || (list && !list.stars && n)) || S.chat || S.dialog || $('.pop') || document.body.classList.contains('menu')) return render()
    for (const b of document.querySelectorAll(`[data-do=star][data-id="${CSS.escape(id)}"]`)) b.setAttribute('aria-pressed', S.stars.includes(id))
    if (list) n.textContent = App.starred(arg).toLocaleString('en-US')
    drawn.forEach((f) => f())
  }

  /* ---- Clicks, typing and keys, in one place ---- */
  on({
    shownew: () => {
      showNext()
      render()
    },
    reload: () => {
      D.trouble = ''
      render()
      refresh()
    },
    open: (e, ev) => {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return true
      if (S.dialog) {
        S.dialog = ''
        dialog()
      }
      openRecord(e.dataset.id, false, 'details', true)
    },
    page: (e) => openRecord(e.dataset.id, true),
    unpeek: () => {
      if (S.chat) {
        S.chat = null
        drawPeek()
        return document.querySelector('[data-do=chat],[data-do=askabout]')?.focus()
      }
      if (history.state?.peek) history.back()
      else closePeek()
    },
    star: (e) => {
      const id = e.dataset.id
      S.stars = S.stars.includes(id) ? S.stars.filter((x) => x !== id) : [...S.stars, id]
      keepMine()
      drawStar(id)
    },
    pop: (e) => {
      S.pop = S.pop === e.id ? '' : e.id
      drawMenus()
      const p = $(`#${e.id}-pop`)
      if (p) {
        p.scrollIntoView({ block: 'nearest' })
        p.querySelector('input,button,a')?.focus({ preventScroll: true })
      }
    },
    shut: (e) => {
      const id = e.dataset.id
      S.shut = isShut(id) ? S.shut.filter((x) => x !== id) : [...S.shut, id]
      store.set('shut', S.shut)
      screens[S.at.name].fold?.(id) || render()
    },
    shutall: (e) => {
      const l = JSON.parse(e.dataset.ids),
        rest = S.shut.filter((x) => !l.includes(x))
      S.shut = l.every(isShut) ? rest : [...rest, ...l]
      store.set('shut', S.shut)
      render()
    },
    fold: () => {
      S.fold = !S.fold
      store.set('fold', S.fold)
      render()
      // The icons stay where they are, so only the words that come back fade in.
      if (!S.fold)
        for (const e of document.querySelectorAll('#nav :is(.links span:not(.tile-icon, .badge), .links > b, .find span, kbd, .kept, .asof)'))
          Motion.play(e, [{ opacity: 0 }, { opacity: 1 }])
    },
    menu: () => {
      S.menu = !S.menu
      drawMenu()
      if (S.menu) $('#nav a')?.focus()
    },
    close: hide,
    copy: async (e) => {
      try {
        await navigator.clipboard.writeText(e.dataset.text)
        toast(e.dataset.say || 'Copied.')
      } catch {
        toast('This browser did not allow copying.')
      }
    },
    undo: (e) => undo(e.dataset.ids.split(' '), 'Undone.'),
    check: async () => {
      if (S.checking) return
      S.checking = true
      render()
      try {
        const r = await Data.check()
        if (r?.data) {
          const fresh = take(r.data).filter((a) => a.by === 'watcher')
          fresh.length ? tellDrops(fresh) : toast(`Nothing new. The boards were last read ${K.ago(D.checkedAt)}.`)
        }
      } catch (e) {
        toast(e.message)
      }
      S.checking = false
      render()
    },
    reset: () => Data.reset(),
    signout: () => Data.signOut(),
  })
  document.addEventListener('click', (ev) => {
    const e = ev.target.closest('[data-do]')
    if (S.pop && !ev.target.closest(`[data-key="pop-${S.pop}"]`)) {
      S.pop = ''
      if (!e) return drawMenus()
    }
    if (S.menu && !ev.target.closest('#nav,#bar')) {
      S.menu = false
      if (!e) return drawMenu()
    }
    if (ev.target.id === 'dialog') return hide()
    if (!e || e.getAttribute('aria-disabled') === 'true') return
    const inner = ev.target.closest('a,button,input,select,label,textarea')
    if (inner && inner !== e && e.contains(inner)) return
    const act = () => acts[e.dataset.do]?.(e, ev)
    if (D.early && S.at.name === 'list' && e.closest('#main') && !LOOKS.includes(e.dataset.do)) {
      ev.preventDefault()
      return later(e.dataset.do, act)
    }
    if (act() !== true && (e.tagName === 'A' || e.type === 'submit')) ev.preventDefault()
  })
  document.addEventListener('input', (ev) => {
    const f = inputs[ev.target.dataset?.in],
      how = f?.(ev.target, ev)
    if (f && how !== false) how === 'soon' ? renderSoon({ wait: ev.target.id === 'q' ? 150 : 0 }) : redraw(ev.target) // longer than between two letters
  })
  document.addEventListener('submit', (ev) => {
    ev.preventDefault()
    submits[ev.target.dataset.form]?.(ev.target, ev)
  })
  const keys = []
  document.addEventListener('keydown', (ev) => {
    const x = ev.target,
      typing = x.matches?.('input:not([type=radio],[type=checkbox]),textarea,select,[contenteditable]')
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault()
      return S.dialog === 'find' ? hide() : acts.find()
    }
    if (ev.key === 'Escape') {
      if (S.pop) {
        const id = S.pop
        ev.preventDefault()
        S.pop = ''
        drawMenus()
        return $('#' + id)?.focus()
      }
      if (S.edit) {
        ev.preventDefault()
        return acts.editoff()
      }
      if (S.dialog) {
        ev.preventDefault()
        return hide()
      }
      if (S.menu) {
        S.menu = false
        return drawMenu()
      }
      if (S.peek || S.chat) return acts.unpeek()
    }
    for (const k of keys) if (k(ev, typing) === true) return
    if (!typing && !S.dialog && (ev.metaKey || ev.ctrlKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z') {
      ev.preventDefault()
      return acts.undolast()
    }
    if (typing || ev.metaKey || ev.ctrlKey || ev.altKey || S.dialog) return
    if (ev.key === 'n') {
      ev.preventDefault()
      acts.add()
    }
    if (ev.key === 'a' && acts.chat) {
      ev.preventDefault()
      acts.chat()
    }
    if (ev.key === '/') {
      ev.preventDefault()
      const q = $('#q')
      q ? q.focus() : acts.find()
    }
  })
  addEventListener('hashchange', arrive)
  /* What is drawn depends on how wide the window is, never on how high: a phone's browser hides and shows its bars while a list
     is scrolled, and each time only what stands over the page finds its place again. */
  let sized,
    width = innerWidth
  addEventListener('resize', () => {
    cancelAnimationFrame(sized)
    sized = requestAnimationFrame(() => {
      if (width === innerWidth && D.loaded) return drawn.forEach((f) => f())
      width = innerWidth
      if (S.chat && !wide()) S.chat = null
      if (S.peek && !wide()) {
        const id = S.peek
        S.peek = ''
        if (S.edit?.record === id && S.cell?.in === 'record') S.nextEdit = S.edit // what is typed there goes along
        go(id)
      } else render()
    })
  })
  /* A control that is only an icon says what it is: at once beside the menu, and after a moment under any other. One that stands
     beside what it is for says it in a word (data-tip); its label, read aloud, names the record too. */
  let tipTimer
  const tipOf = (e) => {
    const b = e.closest?.('button, a')
    return b && !b.closest('.rail') && !b.innerText.replace(b.querySelector('.badge')?.innerText || '', '').trim() ? b : null
  }
  function tip(b) {
    const e = $('#tip'),
      side = b.closest('#nav'),
      at = b.getBoundingClientRect()
    e.textContent = b.dataset.tip || b.getAttribute('aria-label') || b.querySelector('span')?.textContent || ''
    e.hidden = !e.textContent
    if (e.hidden) return
    const { width, height } = e.getBoundingClientRect()
    e.style.left =
      (side ? at.right + 8 : Math.max(8, Math.min(at.left + at.width / 2 - width / 2, innerWidth - width - 8))) + 'px'
    e.style.top = (side ? at.top + at.height / 2 - height / 2 : at.bottom + 4) + 'px'
  }
  const untip = () => {
    clearTimeout(tipTimer)
    $('#tip').hidden = true
  }
  const point = ({ target }) => {
    untip()
    const b = innerWidth >= 1024 && tipOf(target)
    if (b) b.closest('#nav') ? tip(b) : (tipTimer = setTimeout(() => b.isConnected && tip(b), 400))
  }
  document.addEventListener('pointerover', (ev) => ev.pointerType !== 'touch' && point(ev))
  document.addEventListener('focusin', (ev) => ev.target.matches(':focus-visible') && point(ev))
  for (const x of ['focusout', 'pointerdown', 'scroll']) document.addEventListener(x, untip, true)
  document.addEventListener('keydown', (ev) => ev.key === 'Escape' && untip(), true)
  /* The page looks again by itself, so a drop shows without anyone reloading. */
  let looking = false
  async function look() {
    if (document.hidden || S.busy || looking || !D.loaded || D.readOnly) return
    looking = true
    try {
      const c = await Data.changed()
      newer = !!(c.page && D.page && c.page !== D.page)
      if (c.version !== (D.next || D).version) {
        const had = D.version,
          data = await Data.load()
        // Something may have been saved here while that was on its way, and it can be from before it. The next look brings the rest.
        if (!S.busy && D.version === had) hold(data)
      } else if (Kit.ago(c.checkedAt) !== Kit.ago(D.checkedAt)) {
        D.checkedAt = c.checkedAt
        D.campusAt = c.campusAt ?? D.campusAt
        render()
      }
    } catch {}
    looking = false
  }
  if (!Data.preview) {
    setInterval(look, 10e3)
    document.addEventListener('visibilitychange', look)
  }
  function start() {
    history.scrollRestoration = 'manual'
    entry = entries = history.state?.entry || 0
    history.replaceState({ entry }, '')
    S.at = read(location.hash)
    screens[S.at.name].enter?.(S.at.arg, {})
    render()
    return refresh()
  }

  return {
    D,
    S,
    R,
    T,
    $,
    screen,
    screens,
    on,
    onInput,
    onSubmit,
    dialogs,
    keys,
    acts,
    offers,
    after: (f) => drawn.push(f),
    settle: () => drawn.forEach((f) => f()), // once a part of a page was drawn by itself
    alone,
    typeOf,
    kinOf,
    rec,
    iconOf,
    unread,
    waiting,
    mayClose,
    mayCloseNote,
    decisions,
    isShut,
    foldHead,
    foldAll,
    firstName,
    refresh,
    save,
    saveItems,
    undo,
    go,
    openRecord,
    openPeek,
    was,
    wide,
    pane,
    pill,
    value,
    plain,
    mono,
    mark,
    markOf,
    titled,
    jobTag,
    sideTag,
    logo,
    keyName,
    tile,
    fieldIcon,
    head,
    place,
    count,
    bones,
    broken,
    drawMenus,
    drawPeek,
    drawChat,
    popped,
    later,
    tabs,
    star,
    limit,
    lock,
    keepMine,
    renamed,
    under,
    row,
    menu,
    empty,
    by,
    byHand,
    may,
    toast,
    render,
    renderSoon,
    whole,
    room: Infinity, // how many rows a table draws now
    rest: null, // draws the others, while they are not there
    redraw,
    dialog,
    show,
    hide,
    start,
    take,
    hold,
  }
})()
