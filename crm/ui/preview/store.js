/* Stands in for the server in the preview: the same calls as js/data.js, on invented records kept in this browser. */
window.PreviewData = (() => {
  const R = Rules,
    copy = (x) => JSON.parse(JSON.stringify(x)),
    wait = (ms) => new Promise((r) => setTimeout(r, ms)),
    KEY = 'preview-3'
  const first = () => ({
    records: copy(SAMPLE.records),
    queue: copy(SAMPLE.queue),
    activity: copy(SAMPLE.activity),
    sources: copy(SAMPLE.sources),
    openings: copy(SAMPLE.openings),
    checkedAt: SAMPLE.checkedAt,
    found: false,
    ask: { threads: [] },
    schema: [],
  })
  let D = Kit.store.get(KEY, null) || first()
  const keep = () => Kit.store.set(KEY, D)
  const alter = (p) => {
    if (p.list) {
      const l = (SCHEMA.lists[p.list] ||= [])
      if (!l.includes(p.term)) l.push(p.term)
    } else if (p.make) SCHEMA.types[p.type] ||= p.make
    else if (p.field) {
      const f = SCHEMA.types[p.type].fields
      if (!f.some((x) => x.name === p.field.name)) f.push(p.field)
    }
  }
  D.schema.forEach(alter)
  const rec = (id) => D.records.find((r) => r.id === id),
    now = () => new Date().toISOString(),
    id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  /* What is missing, in the shape engine/gaps.py gives it. */
  const gaps = () => {
    const of = (type) => D.records.filter((r) => r.type === type),
      far = (type) =>
        of(type)
          .slice(0, 5)
          .map((r, i) => ({
            record: r.id,
            name: R.titleOf(r),
            done: 10 - (i % 4),
            of: 10,
            missing: [
              { what: 'Links to apply', records: of('program').slice(0, 2).map((x) => x.id) },
              { what: 'Visa sponsorship', records: [] },
              { what: 'Interview steps', records: [] },
            ].slice(0, i % 4),
            private: [],
          })),
      open = of('program').filter((r) => r.values.Status === 'Opened' && !r.values['Application link'])
    return {
      looked: Object.fromEntries(of('firm').map((r) => [r.values.Firm, { why: 'No student program found', day: now().slice(0, 10), pages: [] }])),
      firms: far('firm'),
      schools: far('school'),
      checks: [{ what: 'Open programs with no link to apply', count: open.length, records: open.map((r) => r.id) }],
    }
  }
  const out = (results) => {
    keep()
    return { results, data: { ...copy({ ...D, ask: undefined, schema: undefined }), logos: SAMPLE.logos, gaps: gaps() } }
  }
  function log(r, field, old, value, by, source, quote) {
    const a = {
      id: id(),
      at: now(),
      by,
      record: r.id,
      label: R.nameOf(r),
      field,
      old: old || '',
      value: value || '',
      source: source || '',
      quote: quote || '',
    }
    D.activity.unshift(a)
    return a.id
  }
  /* Why the server would not take an item, or nothing: the checks of `receive` and `sound` in engine/intake.py. What it refuses
     is in no list afterwards, so the screen has to say so and keep what was typed. */
  const LINK = /^https?:\/\/[^\s<>"\\^`{|}\x00-\x1f\x7f]+$/i,
    unread = (v) => !!v && (!LINK.test(v) || !!R.readLink(v).problem)
  function refused(x) {
    const change = x.kind === 'change'
    if (!R.sound(x) || (x.quote || '').length > 600 || unread(x.source)) return 'It is not in a shape this page can read.'
    if (change && rec(x.record)?.type !== x.type) return 'That record is not saved here.'
    const named = R.person(x.note || '') || R.person(x.quote || '')
    if (named) return named
    for (const f of R.T[x.type].fields) {
      if (change && f.name !== x.field) continue
      const v = change ? x.value : x.values[f.name],
        wrong =
          R.check(x.type, f.name, v, Kit.today()).problem ||
          (f.kind === 'link' && unread(v) && 'That is not a link. It should start with https://')
      if (wrong) return change ? wrong : `${f.name}: ${wrong}`
    }
    return change && !x.value ? 'A value can be corrected here, not emptied.' : ''
  }
  function write(x) {
    // x is an item as Rules.items makes it
    if (x.kind === 'new') {
      const same = R.twin(x.type, x.values, D.records)
      if (same?.sure)
        return {
          result: 'known',
          record: same.record.id,
          why: `${R.nameOf(same.record)} is already saved. ${same.why}`,
        }
      const r = { id: R.nextId(x.type, D.records), type: x.type, values: { ...x.values }, from: {} }
      for (const n in r.values) r.from[n] = { url: x.source || '', at: now(), by: x.by, quote: x.quote || '' }
      D.records.push(r)
      return { result: 'saved', record: r.id, changes: [log(r, '', '', '', x.by, x.source)] }
    }
    const r = rec(x.record),
      old = r.values[x.field] || ''
    if (R.equal(r.type, x.field, x.value, old)) return { result: 'known', record: r.id, why: 'That is already saved.' }
    if (x.value) r.values[x.field] = x.value
    else delete r.values[x.field]
    D.records = [...D.records] // a new list: what Rules looks up in the old one no longer holds
    ;(r.from ||= {})[x.field] = { url: x.source || '', at: now(), by: x.by, quote: x.quote || '' }
    return { result: 'saved', record: r.id, changes: [log(r, x.field, old, x.value, x.by, x.source, x.quote)] }
  }
  const asItem = (q) =>
    q.kind === 'new'
      ? { kind: 'new', type: q.type, values: q.row, by: q.by, source: q.url, id: q.id }
      : {
          kind: 'change',
          type: q.type,
          record: q.record,
          field: q.column,
          old: q.old,
          value: q.new,
          by: q.by,
          source: q.url,
          quote: q.quote,
          id: q.id,
        }
  const live = {
    preview: true,
    can: { read: true, file: true, schema: true, ask: true, check: true },
    async load() {
      await wait(120)
      return { ...copy(D), logos: SAMPLE.logos, gaps: gaps() }
    },
    async add(items, { approve } = {}) {
      await wait(220)
      const results = []
      for (const x of [...items].sort((a, b) => !!a.needs - !!b.needs)) {
        const why = refused(x)
        if (why) {
          results.push({ id: x.id, result: 'refused', why })
          continue
        }
        const stop = R.concerns(x, [], D.records, Kit.today()).find(
          (c) => c.stop && !c.record && !/is not saved\.$/.test(c.text),
        )
        if (approve && !stop) {
          results.push({ id: x.id, ...write(x) })
          continue
        }
        const q = {
          id: id(),
          state: 'open',
          found: now(),
          kind: x.kind,
          type: x.type,
          record: x.record || '',
          column: x.field,
          old: x.old,
          new: x.value,
          row: x.values,
          url: x.source,
          quote: x.quote || '',
          by: x.by,
          why: stop ? stop.text : x.note || 'Sent for someone to check.',
        }
        D.queue.unshift(q)
        results.push({ id: x.id, result: 'waiting', why: q.why, queue: q.id })
      }
      return out(results)
    },
    async decide(qid, answer, more = {}) {
      await wait(150)
      const q = D.queue.find((x) => x.id === qid)
      if (!q) return out([])
      if (more.url) q.url = more.url
      let res = { id: qid, result: 'rejected' }
      if (answer === 'approved') {
        res = { id: qid, ...write(asItem(q)) }
        D.queue = D.queue.filter(
          (x) =>
            x === q || !(x.kind === 'change' && q.kind === 'change' && x.record === q.record && x.column === q.column),
        )
      }
      D.queue = D.queue.filter((x) => x !== q)
      return out([res])
    },
    async undo(ids) {
      await wait(120)
      const l = D.activity.filter((x) => ids.includes(x.id)) // the newest first, as they are kept
      // The server refuses these two as well, and then takes none of them back: Store.undo in engine/store.py.
      if (l.length < ids.length || l.some((a) => a.undone)) throw new Error('That was already undone.')
      for (const a of l)
        if (D.activity.slice(0, D.activity.indexOf(a)).some((x) => x.record === a.record && !x.undone && !l.includes(x) && (!a.field || x.field === a.field)))
          throw new Error('Something newer was saved there. Undo that first.')
      for (const a of l) {
        const r = rec(a.record)
        a.undone = now()
        if (!r) continue
        if (!a.field) D.records = D.records.filter((x) => x !== r)
        else {
          if (a.old) r.values[a.field] = a.old
          else delete r.values[a.field]
          delete r.from?.[a.field]
          D.records = [...D.records]
        }
      }
      return out(l.map((a) => ({ id: a.id, result: 'undone' })))
    },
    async read(url) {
      await wait(700)
      return SAMPLE.pages[url] ? { text: SAMPLE.pages[url] } : { unread: true }
    },
    async file(f) {
      await wait(200)
      return { name: f.name }
    },
    fileUrl: () => '',
    async schema(p) {
      alter(p)
      D.schema.push(p)
      keep()
      return { schema: SCHEMA }
    },
    async check() {
      await wait(1400)
      D.checkedAt = now()
      let results = []
      if (!D.found) {
        D.found = true
        const r = { id: R.nextId('program', D.records), type: 'program', values: { ...SAMPLE.next.values }, from: {} }
        for (const n in r.values) r.from[n] = { url: r.values['Application link'], at: now(), by: 'watcher', quote: '' }
        D.records.push(r)
        log(r, '', '', '', 'watcher', r.values['Application link'])
        results = [{ result: 'saved', record: r.id }]
      }
      return out(results)
    },
    reset() {
      D = first()
      keep()
      location.hash = 'home'
      location.reload()
    },
    ask: {
      async load() {
        return copy(D.ask)
      },
      async send(q, onPart, signal) {
        await PreviewAsk(q, onPart, signal, { D, id, now, wait })
        keep()
      },
      async rename(tid, title) {
        const t = D.ask.threads.find((t) => t.id === tid)
        if (t) t.title = title
        keep()
        return { id: tid, title }
      },
      async drop(tid) {
        D.ask.threads = D.ask.threads.filter((t) => t.id !== tid)
        keep()
      },
    },
  }
  return live
})()
