/* The records of the read-only team copy, which open in steps, so that a slow phone shows what was asked for before the rest has come:

     1  Home from the few records it shows, which are in index.html, or a list from the columns it shows. head.js asks for those
        of the address
     2  every record
     3  where each value came from and what changed, and with them a record's page, Updates and the evidence log
     4  the other logos: those on the screen first, the rest when nothing else is left to do

   Until a step is here its screens are outlines (`complete` in js/app.js), so nothing ever looks as if it were all there is. A list
   that has only its columns throws WAIT as soon as anything reads what is not here, and is an outline from then on. pack.py makes the
   files. Each has its content in its name, and the page names them, so an answer is never older than its page.
   Nothing is ever saved. Stars, saved views and conversations stay in each person's own browser, and only a question to Ask goes
   anywhere: to their own Claude. The calls are those of js/data.js. */
const Data = (() => {
  const NO = 'This is a read-only copy. Changes are made in the CRM itself.',
    no = async () => {
      throw new Error(NO)
    },
    AGAIN = 'Check your connection and try again.',
    can = { read: false, file: false, schema: false, ask: true, check: false },
    WAIT = new Error('Still on its way'),
    { files, sent } = Copy,
    later = (ms) => new Promise((r) => setTimeout(r, ms)),
    /* A second without an answer. The second half begins when the page has a moment, so an answer that only waited for a long drawing counts. */
    never = (done) => setTimeout(() => setTimeout(done, 500), 500)
  let whole = Copy.kept // every record is here, or in this browser: no list needs a part of its own, and logos take nobody's place
  /* This browser keeps the files for the next time. A name goes with its content, so what is kept is never old, and what the page no
     longer names is taken out. Without room for it, or where it is not allowed, the files are fetched again. */
  const store = new Promise((done) => {
    never(done)
    try {
      const r = indexedDB.open('crm-copy', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('files')
      r.onsuccess = () => done(r.result)
      r.onerror = () => done()
    } catch {
      done()
    }
  })
  const kept = async (mode, run) => {
    try {
      const files = (await store).transaction('files', mode).objectStore('files')
      return await new Promise((done, failed) => {
        const r = run(files)
        r.onsuccess = () => done(r.result)
        r.onerror = failed
        if (mode === 'readonly') never(done) // one that never answers is as good as none
      })
    } catch {}
  }
  const tidy = async (names) => {
    for (const k of (await kept('readonly', (s) => s.getAllKeys())) || [])
      if (!names.has(k)) kept('readwrite', (s) => s.delete(k))
  }
  /* A file that is gone will not come back: the copy was renewed while this page was open, so only a new page helps. Some hosts say so
     with 404, others with a page of their own. */
  const RENEWED = 'This copy has been renewed since you opened it. Load the page again to go on.'
  function renewed() {
    App.acts.reload = () => location.reload()
    return new Error(RENEWED)
  }
  async function gone(path) {
    try {
      const r = await fetch(path, { signal: AbortSignal.timeout(5000) }),
        from = r.body?.getReader(),
        begin = from && (await from.read()).value?.[0]
      from?.cancel() // its first letter is enough
      return r.status === 404 || (r.ok && begin === 60) // "<", with which none of the files begins
    } catch {}
    return false
  }
  /* The file, or nothing when the host has another answer. One that brings nothing more for 15 seconds is given up. */
  async function get(path, { stop = new AbortController(), answer = fetch(path, { signal: stop.signal }) } = {}) {
    let quiet
    const wait = () => {
      clearTimeout(quiet)
      quiet = setTimeout(() => stop.abort(), 15e3)
    }
    try {
      wait()
      const r = await answer
      if (!r.ok) return
      const parts = []
      for (const from = r.body.getReader(); ; wait()) {
        const { done, value } = await from.read()
        if (done) return new Blob(parts)
        parts.push(value)
      }
    } finally {
      clearTimeout(quiet)
    }
  }
  /* What `read` makes of a file, in three tries. One that was kept and cannot be read is taken out and fetched again. */
  async function json(path, read) {
    const early = sent[path], // by head.js
      look = !early && (path === files.records ? Copy.kept : Copy.before) // looking takes a while, in which a list would be drawn first
    delete sent[path]
    try {
      const had = look && (await kept('readonly', (s) => s.get(path)))
      if (had) return read(JSON.parse(await had.text()))
    } catch {
      kept('readwrite', (s) => s.delete(path))
    }
    for (let left = 2; ; left--) {
      try {
        const file = await get(path, left === 2 ? early : undefined)
        if (file) {
          const all = read(JSON.parse(await file.text()))
          kept('readwrite', (s) => s.put(file, path)).then((k) => k === files.records && Kit.store.set('copy', k)) // for head.js, next time
          return all
        }
      } catch {}
      if (await gone(path)) throw renewed()
      if (!left) throw new Error('The records did not load. ' + AGAIN)
      await later(500)
    }
  }

  /* ---- The records and their history, as pack.py folds them: one list for each field, and nothing said twice ---- */
  let raw = null // every record as it was saved
  function unfold(all) {
    const types = {}
    for (const [type, t] of Object.entries(all.types)) {
      const ways = t.ways.map((way) => way.map((i) => [t.fields[i], t.columns[i]])),
        plain = t.fields.map((f, i) => [f, t.columns[i]])
      types[type] = t.ids.map((id, i) => {
        const values = {}
        for (const [f, column] of t.way[i] === undefined ? plain : ways[t.way[i]])
          if (column[i] !== 0) values[f] = column[i]
        return { id, type, values, ...all.more[id] }
      })
    }
    const at = {}
    return all.order.flatMap(([type, n]) => types[type].slice((at[type] ||= 0), (at[type] += n)))
  }
  function unroll(all) {
    let at = '',
      n = 0,
      link = ''
    return all.at.map((x, i) => {
      at = x || at
      n += all.record[i]
      if (all.more[i]?.record) return { id: 'h' + i, ...all.more[i] } // unlike the others, so all of it stands there
      const r = raw[n],
        field = all.field[i],
        value = all.value[i] === 0 ? (field ? r.values[field] : Rules.titleOf(r)) : all.value[i]
      link = all.source[i] === 1 ? link : all.source[i] === 0 ? r.values[Rules.T[r.type].link] : all.source[i]
      return {
        id: 'h' + i,
        at,
        by: all.names[all.by[i]],
        record: r.id,
        label: all.label[i] || Rules.nameOf(r),
        field,
        old: all.old[i],
        value,
        source: link,
        quote: typeof all.quote[i] === 'number' ? all.quote[all.quote[i] - 1] : all.quote[i],
        ...all.more[i],
      }
    })
  }
  /* Where each value came from, worked out from the history as js/data.js does, for each record when it is first asked for. */
  function origins(records, activity) {
    const from = new Map()
    for (const a of [...activity].reverse())
      if (!a.into) {
        const x = { url: a.source || '', quote: a.quote || '', why: a.why || '', at: a.at, by: a.by }
        if (!from.has(a.was || a.record)) from.set(a.was || a.record, {})
        from.get(a.was || a.record)[a.field] = x
      } else {
        const had = from.get(a.was) || {},
          to = from.get(a.into) || {}
        for (const f of Object.keys(a.fills || {})) to[f] = had[f] || { ...(had[''] || {}), quote: '', why: '' }
        from.set(a.into, to)
      }
    for (const r of records) {
      const said = r.from
      Object.defineProperty(r, 'from', {
        configurable: true,
        enumerable: true,
        get() {
          const own = from.get(r.id) || {},
            value = {
              ...Object.fromEntries(
                Object.keys(r.values)
                  .filter((f) => own[f] || own[''])
                  .map((f) => [f, own[f] || { ...own[''], quote: '', why: '', whole: true }]),
              ),
              ...said,
            }
          Object.defineProperty(r, 'from', { value, configurable: true, enumerable: true, writable: true })
          return value
        },
      })
    }
  }

  /* ---- The logos. A screen that draws a record asks `logos` for its picture. One that is not here yet is asked for by that, and
     the record has its first letters until it is. Those of the screen come first, together, and each takes the place of its letters
     without a drawing of the page. ---- */
  const packs = [],
    packOf = new Map(),
    ofHome = new Set(files.logos[0][1].flat()), // the first file is Home's alone, and its logos stand in the others too
    held = [], // the pictures, so that each stays ready to be drawn
    SCREEN = 40 // asked for by about as many rows as a screen shows
  let asked = new Set(),
    n = 0,
    near = new Set(),
    line = [], // what the screen asked for, the newest first and each drawing from its top down
    first = near, // those of the rows on the screen
    at = null,
    busy = 0,
    idle = false, // nothing on the screen waits for the network, so what is not on it may come
    used = -500, // when somebody last scrolled, pressed or typed
    pause = 0
  for (const k of ['scroll', 'pointerdown', 'keydown']) addEventListener(k, () => (used = performance.now()), { capture: true, passive: true })
  const know = ([path, ids]) => {
    const p = { path, ids, state: '', tries: 0 }
    packs.push(p)
    for (const id of ids.flat()) packOf.set(id, p)
  }
  const packFor = (id) => (App.S.at.name === 'home' && ofHome.has(id) && packs[0].state !== 'gone' ? packs[0] : packOf.get(id))
  const logos = Object.create(
    new Proxy(Object.create(null), {
      get(_, id) {
        const p = packFor(id)
        if (!n++) queueMicrotask(drawn)
        if (!p || p.state === 'gone') return
        asked.add(p)
        if (n <= SCREEN) near.add(p)
      },
    }),
  )
  function drawn() {
    const now = App.S.at
    line = [...new Set([...asked, ...(at === now ? line : [])])]
    first = new Set([...near].slice(0, whole ? SCREEN : now.name === 'home' ? 1 : 2)) // the records are on their way too
    at = now
    asked = new Set()
    near = new Set()
    n = 0
    more()
  }
  function more() {
    line = line.filter((p) => !p.state)
    const waits = [...first].some((p) => p.state === 'coming')
    while (line.length && (first.has(line[0]) ? busy < 4 : whole && !waits && busy < (idle ? 4 : 2))) bring(line.shift())
    if (!busy && idle && !navigator.connection?.saveData) {
      const p = packs.find((p, i) => i && !p.state && !p.tries),
        rest = used + 500 - performance.now()
      clearTimeout(pause)
      if (p && rest > 0) pause = setTimeout(more, rest) // a page that is scrolled stutters while a file is taken apart
      else if (p) (window.requestIdleCallback || setTimeout)(() => (busy || p.state ? 0 : bring(p)))
    }
  }
  const bytes = (b64) => (Uint8Array.fromBase64 ? Uint8Array.fromBase64(b64) : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
  const bring = (p) => (p.state ? p.placed : (p.placed = fetched(p)))
  async function fetched(p) {
    p.state = 'coming'
    busy++
    try {
      const l = []
      let since = performance.now()
      for (const [type, b64] of await (p.file ||= json(p.path, (l) => l.slice()))) {
        const i = new Image()
        i.src = URL.createObjectURL(new Blob([bytes(b64)], { type }))
        l.push(i)
        if (performance.now() - since > 8) since = (await later(0), performance.now()) // a tap never waits for a whole pack
      }
      await Promise.all(l.map((i) => i.complete || new Promise((r) => (i.onload = i.onerror = r)))) // loaded, and not unpacked: that is done for those that are looked at, and all of them take some 65 MB
      held.push(...l)
      l.forEach((i, n) => p.ids[n].forEach((id) => Object.hasOwn(logos, id) || (logos[id] = i.src)))
      p.state = 'here'
      place()
    } catch {
      p.file = null
      p.state = ++p.tries < 3 ? '' : 'gone' // its records keep their first letters
    }
    busy--
    more()
  }
  /* The same picture as a drawing makes (`logoOf` in js/app.js). */
  function place() {
    for (const e of document.querySelectorAll('[data-logo]')) {
      if (!Object.hasOwn(logos, e.dataset.logo)) continue
      const i = document.createElement('img')
      for (const [k, v] of Object.entries({ class: 'mono', src: logos[e.dataset.logo], alt: '', decoding: 'sync' })) i.setAttribute(k, v)
      e.replaceWith(i)
    }
  }

  /* Those that were given up while the network was away are asked for again. */
  addEventListener('online', () => {
    for (const p of packs) if (p.path && p.state !== 'here' && p.state !== 'coming') Object.assign(p, { state: '', tries: 0 })
    if (App.D.loaded) App.render()
    more()
  })

  /* ---- The steps ---- */
  files.logos.forEach(know)
  if (Copy.at === 'home' && !Copy.kept) (packs[0].file = json(packs[0].path, (l) => l.slice())).catch(() => {}) // they come while it is drawn
  /* Reading any of `names` of what stands on this waits for every record. */
  const throws = (names, on = {}) => {
    for (const k of names)
      Object.defineProperty(on, k, {
        configurable: true,
        enumerable: true,
        get() {
          WAIT.what = k
          throw WAIT
        },
        set(value) {
          Object.defineProperty(this, k, { value, configurable: true, enumerable: true, writable: true })
        },
      })
    return on
  }
  /* The records of a list, with only its columns. One record of each kind that is not here stands for all of those. */
  function some({ records, wait }) {
    const l = unfold(records)
    for (const [type, { away, own, values, posting }] of Object.entries(wait)) {
      const on = [own, values, posting].map((names) => throws(names))
      if (away) l.push(Object.assign(Object.create(on[0]), { type, away }))
      else
        for (const r of l)
          if (r.type === type) {
            Object.setPrototypeOf(r, on[0])
            Object.setPrototypeOf(r.values, on[1])
            for (const p of r.postings || []) Object.setPrototypeOf(p, on[2])
          }
    }
    return l
  }
  /* Where the network is quick every record follows at once, and one drawing of all is sooner than one of a part before it. */
  const quick = () => performance.now() < 1000
  const parts = {},
    /* What Home or a list opens with. Home's stands in the page, and that of a list is asked for once, unless every record is kept
       here already. */
    part = ({ name, arg }) => {
      const key = `${name}/${arg}`,
        path = name === 'list' && !whole && files.first[Rules.T[arg].many],
        ready = (all, records) => ({ data: { ...all, records, logos, queue: [], readOnly: true, early: key, late: !!path } })
      if (parts[key]) return parts[key]
      if (name === 'home')
        try {
          const all = JSON.parse(document.getElementById('home').textContent)
          return (parts[key] = ready(all, unfold(all.records)))
        } catch {} // the page broke off here, so Home waits for every record
      if (!path) return
      const p = (parts[key] = { files: Promise.all([json(path, (all) => ready(all, some(all))), scripts('list')]) })
      p.files.then(
        ([{ data }]) => {
          p.data = data
          const { D, S } = App
          if (S.at.name === name && S.at.arg === arg) setTimeout(() => D.loaded || App.render(), quick() ? 60 : 0)
        },
        () => delete parts[key],
      )
      return p
    }
  let records = null,
    history = null,
    activity = null
  const getRecords = () =>
    (records ||= json(files.records, (all) => [all, (raw = unfold(all))]).then(
      ([all, records]) => {
        for (const s of all.rest.sources || []) s.name ||= Kit.site(s.url)
        return { ...all.rest, records }
      },
      (e) => {
        records = null
        throw e
      },
    ))
  const getHistory = () =>
    (history ||= Promise.all([json(files.history, (all) => (all.at.length, all)), getRecords(), scripts('more')]).then(
      ([all]) => {
        activity = unroll(all)
        settle()
      },
      (e) => {
        history = null
        if (!App.D.late) return
        App.D.trouble = e.message
        if (waits()) App.render()
      },
    ))
  const waits = () => App.screens[App.S.at.name].history || App.screens[App.S.at.name].soon || App.S.peek
  /* The history goes to the records that are drawn. A screen that shows none of it is left alone. */
  function settle() {
    const { D } = App
    if (!activity || !D.loaded || !D.late) return
    origins(D.records, activity)
    Object.assign(D, { activity, late: false, trouble: '' })
    if (waits()) App.render()
    idle = true
    more()
    tidy(new Set([files.records, files.history, ...packs.map((p) => p.path)]))
  }
  let scripts,
    askReady,
    quiet = false // what Ask loads now is for no question yet
  return {
    preview: false,
    can,
    files,
    WAIT,
    /* Whether the logo of a record can still come. */
    coming: (id) => ['', 'coming'].includes(packFor(id)?.state),
    get,
    gone,
    renewed,
    /* For Ask, whose file is loaded by its own script (pack.py puts this around it). Nobody who only opened Ask is told of it. */
    forAsk: (path, got, unasked = quiet) =>
      got.catch(async (e) => {
        if (await gone(path)) {
          e.message = renewed().message
          if (!unasked) App.toast(e.message, 'Load it again', () => location.reload())
        }
        throw e
      }),
    /* Gives App what the screen it is at can be drawn from before every record is here, and nothing of another one. */
    early(at) {
      const { D, take } = App,
        { trouble, checkedAt, campusAt, names } = D,
        data = at && part(at)?.data
      if (!data && !D.early) return
      take(data || { logos, checkedAt, campusAt, names, readOnly: true, early: 'nothing' })
      D.trouble = trouble
      if (!data) D.early = ''
      if (data?.late) throws(['activity', 'gaps', 'openings', 'sources', 'drops', 'aside'], D)
    },
    /* The other scripts: see first.js. */
    others: (get) => (scripts = get),
    async load() {
      const { name } = App.S.at
      /* What the opened screen shows comes before everything else, and Home's logos with it. Where they are not on their way for long
         they also stand there before the records are read, which would hold them up, unless somebody goes on meanwhile. */
      if (Copy.kept) Copy.soon('more') // every record is here, so the history follows at once and needs them
      else await Promise.race([part(App.S.at)?.files?.catch(() => {}), later(8000)]) // a list that stalls holds up nothing else
      if (name === 'home') {
        const placed = bring(packs[0]),
          left = new Promise((done) => addEventListener('hashchange', done, { once: true }))
        await Promise.race([Copy.kept || quick() ? placed : packs[0].file?.catch(() => {}), left, later(2000)])
      }
      if (files.told.includes(name)) getHistory()
      const [all] = await Promise.all([getRecords(), scripts('list')])
      whole = true
      const told = document.getElementById('toast')
      if (told.querySelector('span')?.textContent.endsWith(AGAIN)) told.querySelector('#toastNo')?.click() // it worked since
      getHistory()
      setTimeout(settle) // when it was here before the records were taken
      return { ...all, logos, activity: all.latest, queue: [], readOnly: true, late: true }
    },
    add: no,
    decide: no,
    undo: no,
    schema: no,
    people: no,
    read: async () => ({ unread: true }),
    file: async () => null,
    fileUrl: () => '',
    mine: async () => ({}),
    check: async () => null,
    /* The first question needs the records and the database of Ask, which take seconds on a slow phone. They come as soon as Ask is
       opened, and so while it is typed, but never before what the screen shows. Whatever goes wrong here goes wrong again for the
       question, which says so. */
    get ask() {
      const { ask } = Asker
      if (ask.ready)
        askReady ||= (async () => {
          while (!idle) await later(200)
          if (navigator.connection?.saveData) return
          quiet = true
          const ready = ask.ready()
          quiet = false
          await ready
        })().catch(() => {})
      return ask
    },
    NO,
    AGAIN,
  }
})()
