/* The records of the read-only team copy, which open in steps, so that a slow phone shows what was asked for before the rest has come:

     1  Home from the few records it shows, or a list from the columns it shows. head.js asks for those of the address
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
    can = { read: false, file: false, schema: false, ask: true, check: false },
    WAIT = new Error('Still on its way'),
    { files, sent } = Copy,
    later = (ms) => new Promise((r) => setTimeout(r, ms))
  let whole = Copy.kept // every record is here, or in this browser: no list needs a part of its own, and logos take nobody's place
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
      })
    } catch {}
  }
  const tidy = async (names) => {
    for (const k of (await kept('readonly', (s) => s.getAllKeys())) || [])
      if (!names.has(k)) kept('readwrite', (s) => s.delete(k))
  }
  /* Three tries. A file that is gone will not come back: the copy was renewed while this page was open, so only a new page helps. */
  async function json(path) {
    const early = sent[path], // by head.js
      look = !early && (path === files.records ? Copy.kept : Copy.before) // looking takes a while, in which a list would be drawn first
    delete sent[path]
    try {
      const had = look && (await kept('readonly', (s) => s.get(path)))
      if (had) return JSON.parse(await had.text())
    } catch {}
    for (let left = 2; ; left--) {
      let r
      try {
        r = await ((left === 2 && early) || fetch(path))
        if (r.ok) {
          const file = await r.blob(),
            all = JSON.parse(await file.text())
          kept('readwrite', (s) => s.put(file, path)).then((k) => k === files.records && Kit.store.set('copy', k)) // for head.js, next time
          return all
        }
      } catch {}
      if (r?.status === 404) {
        App.acts.reload = () => location.reload()
        throw new Error('This copy has been renewed since you opened it. Load the page again to go on.')
      }
      if (!left) throw new Error('The records did not load. Check your connection and try again.')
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
      const r = raw[(n += all.record[i])],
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
    fresh = false,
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
    line = [...new Set([...asked, ...line])].filter((p) => !p.state)
    asked = new Set()
    if (!busy && whole) for (const p of line.splice(0, 4)) bring(p, true)
    if (!busy && idle && !navigator.connection?.saveData) {
      const p = packs.find((p) => !p.state && !p.tries)
      if (p) (window.requestIdleCallback || setTimeout)(() => (busy || p.state ? 0 : bring(p, false)))
    }
  }
  async function bring(p, shown) {
    if (p.state) return
    p.state = 'coming'
    p.shown = shown // or as soon as a drawing asks for it on its way
    busy++
    try {
      const l = (await (p.file = json(p.path))).map(([type, b64]) => {
        const i = new Image()
        i.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type }))
        return i
      })
      await Promise.all(l.map((i) => i.decode().catch(() => {})))
      held.push(...l)
      l.forEach((i, n) => p.ids[n].forEach((id) => (logos[id] = i.src)))
      p.state = 'here'
      fresh ||= p.shown
    } catch {
      p.state = p.path && ++p.tries < 3 ? '' : 'gone' // its records keep their first letters
    }
    if (--busy) return
    if (fresh) draw()
    fresh = false
    more()
  }
  /* The packs that are asked for together are one drawing. */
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

  /* ---- The steps ---- */
  files.logos.forEach(know)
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
    /* What Home or a list opens with, asked for once. A list for which every record is kept here already does without. */
    part = ({ name, arg }) => {
      const type = name === 'list' && arg,
        path = files.first[type ? Rules.T[type].many : name],
        key = `${name}/${arg}`
      if (!path || (type && whole)) return
      if (!parts[key]) {
        const p = (parts[key] = { files: Promise.all([json(path), type && scripts('list')]) })
        p.files.then(
          ([all]) => {
            p.data = { ...all, records: type ? some(all) : unfold(all.records), logos, queue: [], readOnly: true, early: key, late: !!type }
            const { D, S } = App
            if (S.at.name === name && S.at.arg === arg) setTimeout(() => D.loaded || App.render(), type && quick() ? 60 : 0)
          },
          () => delete parts[key],
        )
      }
      return parts[key]
    }
  let records = null,
    history = null,
    activity = null
  const getRecords = () =>
    (records ||= json(files.records).then(
      (all) => {
        for (const s of all.rest.sources || []) s.name ||= Kit.site(s.url)
        return { ...all.rest, records: (raw = unfold(all)) }
      },
      (e) => {
        records = null
        throw e
      },
    ))
  const getHistory = () =>
    (history ||= Promise.all([json(files.history), getRecords(), scripts('more')]).then(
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
    tidy(new Set([files.records, files.history, files.first.home, ...packs.map((p) => p.path)]))
  }
  let scripts
  return {
    preview: false,
    can,
    files,
    WAIT,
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
      /* What the opened screen shows comes before everything else, and Home's logos with it, unless this browser has it all. */
      if (!Copy.kept) {
        await part(App.S.at)?.files.catch(() => {})
        if (name === 'home') bring(packs[0], true)
        if (!quick()) await packs[0].file?.catch(() => {})
      }
      if (files.told.includes(name)) getHistory()
      const [all] = await Promise.all([getRecords(), scripts('list')])
      whole = true
      more() // the logos that were asked for meanwhile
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
    get ask() {
      return Asker.ask
    },
    NO,
  }
})()
