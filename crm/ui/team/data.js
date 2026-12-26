/* The records of the read-only team copy, which open in steps, so that a slow phone shows Home before the rest has come:

     1  Home, from the few records it shows, and then their logos. All of it is in index.html
     2  every record, and with them every list
     3  where each value came from and what changed, and with them a record's page, Updates and the evidence log
     4  the other logos: those on the screen first, the rest when nothing else is left to do

   Until a step is here its screens are outlines (`complete` in js/app.js), so nothing ever looks as if it were all there is. pack.py
   makes the files. Each has its content in its name, and the page names them, so an answer is never older than its page.
   Nothing is ever saved. Stars, saved views and conversations stay in each person's own browser, and only a question to Ask goes
   anywhere: to their own Claude. The calls are those of js/data.js. */
const Data = (() => {
  const NO = 'This is a read-only copy. Changes are made in the CRM itself.',
    no = async () => {
      throw new Error(NO)
    },
    AGAIN = 'Check your connection and try again.',
    can = { read: false, file: false, schema: false, ask: true, check: false },
    { files, first } = JSON.parse(document.getElementById('first').textContent),
    later = (ms) => new Promise((r) => setTimeout(r, ms))
  /* This browser keeps the files for the next time. A name goes with its content, so what is kept is never old, and what the page no
     longer names is taken out. Without room for it, or where it is not allowed, the files are fetched again. */
  const store = new Promise((done) => {
    setTimeout(done, 1000)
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
        setTimeout(done, 1000) // one that never answers is as good as none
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
  async function get(path) {
    const stop = new AbortController()
    let quiet
    const wait = () => {
      clearTimeout(quiet)
      quiet = setTimeout(() => stop.abort(), 15e3)
    }
    try {
      wait()
      const r = await fetch(path, { signal: stop.signal })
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
    try {
      const had = await kept('readonly', (s) => s.get(path))
      if (had) return read(JSON.parse(await had.text()))
    } catch {
      kept('readwrite', (s) => s.delete(path))
    }
    for (let left = 2; ; left--) {
      try {
        const file = await get(path)
        if (file) {
          const all = read(JSON.parse(await file.text()))
          kept('readwrite', (s) => s.put(file, path))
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
     the record has its first letters until it is. ---- */
  const packs = [],
    packOf = new Map(),
    held = [] // the pictures, so that each stays ready to be drawn
  let asked = new Set(),
    line = [],
    busy = 0,
    idle = false // nothing on the screen waits for the network, so what is not on it may come
  const know = ([path, ids]) => {
    const p = { path, ids, state: '', tries: 0 }
    packs.push(p)
    for (const id of ids.flat()) packOf.set(id, p)
  }
  const logos = Object.create(
    new Proxy(Object.create(null), {
      get(_, id) {
        const p = packOf.get(id)
        if (p?.state === 'coming') p.shown = true
        if (!p || p.state) return
        if (!asked.size) queueMicrotask(more)
        asked.add(p)
      },
    }),
  )
  /* What the newest drawing asked for goes first, from its top down. */
  function more() {
    line = [...asked, ...line.filter((p) => !asked.has(p) && !p.state)]
    asked = new Set()
    while (busy < 4 && line.length) bring(line.shift(), true)
    if (!busy && idle && !navigator.connection?.saveData) {
      const p = packs.find((p) => !p.state && !p.tries)
      if (p) (window.requestIdleCallback || setTimeout)(() => (busy || p.state ? 0 : bring(p, false)))
    }
  }
  const bytes = (b64) => (Uint8Array.fromBase64 ? Uint8Array.fromBase64(b64) : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
  async function bring(p, shown, had) {
    if (p.state) return
    p.state = 'coming'
    p.shown = shown // or as soon as a drawing asks for it on its way
    busy++
    try {
      const l = []
      let since = performance.now()
      for (const [type, b64] of had || (await json(p.path, (l) => l.slice()))) {
        const i = new Image()
        i.src = URL.createObjectURL(new Blob([bytes(b64)], { type }))
        l.push(i)
        if (performance.now() - since > 8) since = (await later(0), performance.now()) // a tap never waits for a whole pack
      }
      await Promise.all(l.map((i) => i.decode().catch(() => {})))
      held.push(...l)
      l.forEach((i, n) => p.ids[n].forEach((id) => (logos[id] = i.src)))
      p.state = 'here'
      if (p.shown) draw()
    } catch {
      p.state = p.path && ++p.tries < 3 ? '' : 'gone' // its records keep their first letters
    }
    busy--
    more()
  }
  /* Several packs that come together are one drawing. */
  let drawing = 0,
    drawnAt = -1e4
  function draw() {
    drawing ||= setTimeout(
      () => {
        drawing = 0
        drawnAt = performance.now()
        App.render()
      },
      Math.max(0, drawnAt + 400 - performance.now()),
    )
  }

  /* Those that were given up while the network was away are asked for again. */
  addEventListener('online', () => {
    for (const p of packs) if (p.path && p.state !== 'here' && p.state !== 'coming') Object.assign(p, { state: '', tries: 0 })
    if (App.D.loaded) App.render()
    more()
  })

  /* ---- The steps ---- */
  let records = null,
    history = null,
    activity = null
  const getRecords = () =>
    (records ||= json(files.records, (all) => [all, (raw = unfold(all))]).then(
      ([all, records]) => {
        all.logos.forEach(know)
        for (const s of all.rest.sources || []) s.name ||= Kit.site(s.url)
        return { ...all.rest, records }
      },
      (e) => {
        records = null
        throw e
      },
    ))
  const getHistory = () =>
    (history ||= Promise.all([json(files.history, (all) => (all.at.length, all)), getRecords()]).then(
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
  const waits = () => App.screens[App.S.at.name].history || App.S.peek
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
  /* Home's own logos stand after it in the page, so they come after it is drawn and before anything else is asked for. */
  const opened = new Promise((done) => document.addEventListener('DOMContentLoaded', done, { once: true })).then(() => {
    know(['', first.logos])
    try {
      bring(packs[0], App.S.at.name === 'home', JSON.parse(document.getElementById('logos').textContent))
    } catch {
      packs[0].state = 'gone' // the page broke off here
    }
  })
  let scripts,
    askReady,
    quiet = false // what Ask loads now is for no question yet
  return {
    preview: false,
    can,
    files,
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
    early: () => ({ ...first, records: unfold(first.records), logos, queue: [], readOnly: true, early: true }),
    /* The other scripts: see first.js. */
    others: (get) => (scripts = () =>
      (scripts.here ||= get().catch((e) => {
        scripts.here = null
        throw e
      }))),
    async load() {
      const { name } = App.S.at
      if (name === 'home') await opened
      const now = [getRecords(), scripts()]
      if (files.told.includes(name)) getHistory()
      const [all] = await Promise.all(now)
      const told = document.getElementById('toast')
      if (told.querySelector('span')?.textContent.endsWith(AGAIN)) told.querySelector('#toastNo')?.click() // it worked since
      getHistory()
      setTimeout(settle) // when it was here before the records were taken
      return { ...all, logos, activity: first.activity, queue: [], readOnly: true, late: true }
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
