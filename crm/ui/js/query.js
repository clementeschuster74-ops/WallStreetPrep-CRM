/* One way to ask for records, shared by lists, saved views and Ask: {type, where: {field: [values]}, sort, dir, q, star}.
   A value can also be '' (blank), 'any' (filled in), 'next 14 days', 'last 14 days', or days from and to: '2027-01-01..2027-01-31',
   either end of which can be left out. */
const Query = (() => {
  const R = Rules
  const SPAN = /^(\d{4}-\d\d-\d\d)?\.\.(\d{4}-\d\d-\d\d)?$/
  function fits(value, wanted) {
    return wanted.some((w) => {
      if (w === '') return !value
      if (w === 'any') return !!value
      const near = /^(next|last) (\d+) days$/.exec(w)
      if (near) {
        const n = Kit.isDay(value) ? Kit.between(Kit.today(), value) * (near[1] === 'next' ? 1 : -1) : -1
        return n >= 0 && n <= +near[2]
      }
      const [, from, to] = SPAN.exec(w) || []
      if (from || to) return Kit.isDay(value) && (!from || value >= from) && (!to || value <= to)
      return value === w
    })
  }
  /* What a column holds: a saved value, or one worked out from the other records. */
  const held = (r, name, records) =>
    name === 'Opened last year' ? R.lastOpened(r, records).day : name === 'Visa sponsorship' && r.type === 'program' ? R.sponsors(r, records).value : R.worksOut(r.type, name) ? R.worked(r, name, records, Kit.today()).value : r.values[name] || ''
  /* What a filter compares. A place is each of its cities, written one way: "New York", "New York, NY" and "New York City, NY" are
     one, and "Boston, MA; Chicago, IL" is two. A firm or university is its name, however it was typed. */
  const PLACES = ['Location', 'HQ'],
    known = new WeakMap() // for one set of records: the full name of each city, and of each firm or university
  const seen = (records) => {
    let k = known.get(records)
    if (k?.n !== records.length) known.set(records, (k = { n: records.length, full: null, names: new Map() }))
    return k
  }
  /* Read from every record of the kinds that have a place, once one is asked about. */
  const cities = (records) => {
    const k = seen(records)
    if (k.full) return k.full
    const full = new Map(Object.values(R.schema.places).flatMap((l) => Object.entries(l))),
      where = Object.fromEntries(Object.keys(R.T).map((t) => [t, PLACES.filter((f) => R.fieldOf(t, f))]))
    for (const r of records)
      for (const f of where[r.type] || PLACES)
        for (const t of split(r.values[f] || '')) if (/, [A-Z]{2}$/.test(t)) full.has(city(t)) || full.set(city(t), t)
    return (k.full = full)
  }
  const split = (v) =>
      v
        .replace(/\([^)]*\)/g, '')
        .split(/;|\/| and (?=[A-Z])/)
        .map((t) => t.trim())
        .filter(Boolean),
    city = (t) => t.replace(/,.*$/, '').replace(/^New York City$/, 'New York')
  const parts = (type, name, v, records) => {
    if (!v) return ['']
    if (PLACES.includes(name)) {
      const l = split(v).map((t) => (/, [A-Z]{2}$/.test(t) ? city(t) + t.slice(-4) : cities(records).get(city(t)) || t))
      return l.length ? [...new Set(l)] : ['']
    }
    if (R.worksOut(type, name)?.show === 'each') return v.split('; ')
    const f = column(type, name)
    if (f?.many) return R.parts(f, v)
    if (f?.kind !== 'ref') return [v]
    const names = seen(records).names,
      key = f.to + '|' + v
    if (!names.has(key)) {
      const to = R.refRecord(f, v, records)
      names.set(key, to ? R.titleOf(to) : v)
    }
    return [names.get(key)]
  }
  const matches = (r, where, but, records = []) =>
    Object.entries(where || {}).every(
      ([f, w]) =>
        f === but || !w.length || parts(r.type, f, held(r, f, records), records).some((v) => fits(v, meant(r.type, f, w, records))),
    )
  /* What was asked for, said the same way. */
  const meant = (type, name, w, records) =>
    PLACES.includes(name) || R.fieldOf(type, name)?.kind === 'ref'
      ? w.flatMap((x) => (x && x !== 'any' ? parts(type, name, x, records) : [x]))
      : w
  function order(type, sort, records) {
    if (R.worksOut(type, sort)) return (r) => R.worked(r, sort, records, Kit.today()).sort
    if (sort === 'Opened last year') return (r) => held(r, sort, records)
    const f = R.fieldOf(type, sort),
      list = f?.kind === 'list' && R.schema.lists[f.list]
    return (r) => {
      const v = (several(r, sort, records)?.say) || held(r, sort, records)
      return list && v ? R.rank(list, R.parts(f, v)[0]) : /^\d+$/.test(v) ? v.padStart(9, '0') : v.toLowerCase() // 9 before 10
    }
  }
  /* One event that several schools list, as one. It is the same event when the firm, the day and the start are the same and the names say the
     same. Without a firm the name says too little: two schools can each hold a "Spring Career Fair" on one day. The schools' own records stay,
     and the fullest of them stands for all. */
  const EXTRA = new Set('virtual online the a an and of for in on to at your our how session sessions presents with event person new york nyc'.split(' ')),
    WEST = { E: 0, C: 60, M: 120, P: 180 }, // minutes behind New York; a time without a zone is read as New York's
    starts = (t = '') => {
      const m = /(\d{1,2})(?::(\d\d))?/.exec(t)
      return m && (m[1] * 60 + +(m[2] || 0) + WEST[/\b([ECMP])[SD]?T\b/.exec(t)?.[1] || 'E']) % 720 // 15:00 is 3 PM
    }
  const wordsIn = (r) => new Set(R.fold(r.values.Event).split(' ').filter((w) => !EXTRA.has(w) && w !== r.values.Date.slice(0, 4))),
    numbers = (w) => [...w].filter((x) => /^\d+$/.test(x)).sort().join()
  function same(a, b) {
    const [s, t] = [a, b].map((r) => starts(r.values.Time)),
      [v, w] = [a, b].map(wordsIn),
      both = [...v].filter((x) => w.has(x)).length
    if ((s !== null && t !== null && s !== t) || numbers(v) !== numbers(w)) return false // "Part 1" is not "Part 2"
    const alike = (n, i, j) => n / (i + j - n) >= 0.75 || (n > 1 && n === Math.min(i, j)),
      [i, j] = [v, w].map((x) => +(x.has('info') || x.has('information'))) // with that word, and without it
    return alike(both, v.size, w.size) || (i !== j && alike(both, v.size - i, w.size - j))
  }
  /* All that a record says. A list of the team copy that has only its columns waits here (WAIT in team/data.js). */
  const every = (r) => (r.whole, Object.values(r.values))
  const joined = new WeakMap()
  function together(records, kind) {
    if (!joined.has(records)) joined.set(records, new Map())
    const done = joined.get(records)
    if (done.has(kind)) return done.get(kind)
    const of = new Map(),
      days = new Map()
    for (const r of records)
      if (kind === 'event' && r.type === 'event' && r.values.Firm && r.values.Date && r.values.School) {
        const k = R.fold(r.values.Firm) + r.values.Date
        days.has(k) ? days.get(k).push(r) : days.set(k, [r])
      }
    for (const day of days.values()) {
      const sets = []
      for (const r of day) {
        const s = sets.find((s) => s.some((x) => same(x, r)))
        s ? s.push(r) : sets.push([r])
      }
      for (const s of sets) {
        const at = new Map([...s].sort((a, b) => (a.values.School < b.values.School ? -1 : 1)).map((r) => [r.values.School, r]))
        if (at.size < 2) continue
        const full = (r) => r.filled ?? every(r).filter(Boolean).length,
          lead = [...s].sort((a, b) => full(b) - full(a) || (a.id < b.id ? -1 : 1))[0]
        for (const r of s) of.set(r.id, { lead, all: s, at: [...at.values()], field: 'School' })
      }
    }
    /* Other kinds say in schema.json what makes several records one: all of `by` the same, and only `each` differs, such as the
       four search firms of one panel. A headhunter's webinar for several universities is one, too. */
    const alike = (type, by, each, fit = () => true) => {
      const m = new Map()
      for (const r of records)
        if (r.type === type && r.values[each] && !of.has(r.id) && fit(r.values)) {
          const k = by.map((f) => R.fold(r.values[f])).join('|')
          m.has(k) ? m.get(k).push(r) : m.set(k, [r])
        }
      for (const s of m.values()) {
        const at = new Map(s.sort((a, b) => (a.values[each] < b.values[each] ? -1 : 1)).map((r) => [r.values[each], r]))
        if (at.size > 1) for (const r of s) of.set(r.id, { lead: s[0], all: s, at: [...at.values()], field: each })
      }
    }
    const ONE = ['Partnership', 'Resume book'] // these have no day of their own; "Fall 2025" alone can be two visits
    for (const [type, { shared }] of Object.entries(R.T))
      if (shared && type === kind) alike(type, shared.by, shared.each, type === 'headhunter' ? (v) => (v.Date || (v.Period && ONE.includes(v.Format))) && (v.School || v['Club or channel']) : undefined)
    if (kind === 'headhunter') alike('headhunter', ['Search firm', 'Date', 'Period'], 'School', (v) => v.Format === 'Webinar' && (v.Date || /^\d{4}-\d\d$/.test(v.Period || '')))
    done.set(kind, of) // only once it is whole
    return of
  }
  /* `apart`: true for every record by itself, or the field that a list is grouped by. */
  const lead = (r, records, apart) => {
    const s = apart !== true && together(records, r.type).get(r.id)
    return s && s.field !== apart ? s.lead : r
  }
  const leads = (l, records, apart) => [...new Set(l.map((r) => lead(r, records, apart)))]
  /* What `reach` says, when it is about this field. */
  const several = (r, field, records) => {
    const x = reach(r, records)
    return x?.field === field ? x : null
  }
  /* Whose students an event is for, when that is more than one school's: "Open" for any college, "Multiple" for some, and which list it. */
  const ANY = 'Students at any college',
    SOME = 'Students at some colleges'
  function reach(r, records) {
    const s = together(records, r.type).get(r.id)
    if (r.type !== 'event') return s ? { say: 'Multiple', at: s.at.map((x) => ({ name: x.values[s.field], event: x })), field: s.field } : null
    const says = (s?.all || [r]).map((x) => x.values['Who may attend'])
    const named = (r.values.Colleges || '').split(/;\s*/).filter(Boolean)
    if (!s && !named.length && !says.some((x) => [ANY, SOME].includes(x))) return null
    const at = (s?.at || [r]).map((e) => ({ name: e.values.School, event: e }))
    for (const n of named) if (!at.some((x) => x.name === n)) at.push({ name: n })
    return { say: says.includes(ANY) ? 'Open' : 'Multiple', at, named: named.length > 0, field: 'School' }
  }
  /* Every word that was searched for begins a word of the record. */
  const says = (r, q) => {
    const all = ' ' + R.fold(every(r).join(' '))
    return R.fold(q).split(' ').every((w) => all.includes(' ' + w))
  }
  function run(records, { type, where, sort, dir = 1, q, stars, apart }) {
    let list = records.filter(
      (r) => r.type === type && matches(r, where, '', records) && (!stars || stars.includes(r.id)),
    )
    if (q?.trim()) list = list.filter((r) => says(r, q))
    list = leads(list, records, apart)
    if (!sort) return [...list].sort((a, b) => (a.id < b.id ? dir : -dir)) // newest first
    const by = order(type, sort, records),
      late = (v) => Kit.isDay(v) && v < Kit.today(),
      /* By deadline, what can still be applied to comes first, with or without a day; then what is not open yet; then what is over. */
      stands = (r) =>
        r.values.Status === 'Closed' || late(r.values.Deadline) ? 4 : r.values.Status === 'Opened' ? (r.values.Deadline ? 0 : 1) : r.values.Deadline ? 2 : 3
    return [...list].sort((a, b) => {
      const x = by(a),
        y = by(b)
      if (type === 'program' && sort === 'Deadline' && stands(a) !== stands(b)) return stands(a) - stands(b)
      if (!x !== !y) return x ? -1 : 1
      if (late(x) !== late(y)) return late(x) ? 1 : -1
      if (x !== y) return x < y ? -dir : dir
      const [i, j] = [a, b].map((r) => r.values['Opened on'] || '')
      return i !== j ? (i < j ? 1 : -1) : R.fold(R.titleOf(a)) < R.fold(R.titleOf(b)) ? -1 : 1
    })
  }
  /* A column by name, typed or worked out, with the kind of thing it holds. */
  function column(type, name) {
    const f = R.fieldOf(type, name),
      w = !f && R.worksOut(type, name)
    if (!w) return f
    return {
      ...(w.show === 'field'
        ? column(R.fieldOf(type, w.through).to, name)
        : w.show === 'group'
          ? { kind: 'list', list: 'Firm group', many: true }
          : ['part', 'side'].includes(w.show)
            ? { kind: 'list', list: name }
          : w.show === 'each'
            ? { kind: 'list', list: R.fieldOf(w.from, w.field).list }
            : { kind: { count: 'count', next: 'date' }[w.show] || 'text' }),
      name,
      ...(w.label && { label: w.label }),
      worked: true,
      fixed: true,
    }
  }
  const text = (r, name, records) =>
    R.worksOut(r.type, name) ? R.worked(r, name, records, Kit.today()).text : r.values[name] || ''
  const say = (w) => {
    const [, from, to] = SPAN.exec(w) || []
    if (from || to)
      return from && to ? `${Kit.day(from)} to ${Kit.day(to)}` : from ? `From ${Kit.day(from)}` : `Until ${Kit.day(to)}`
    if (w === 'next 400 days') return 'Any day ahead'
    return w === '' ? 'Blank' : w === 'any' ? 'Filled in' : Kit.isDay(w) ? Kit.day(w) : w[0].toUpperCase() + w.slice(1)
  }
  return { run, says, lead, leads, reach, several, matches, meant, fits, held, parts, text, column, say, SPAN }
})()
