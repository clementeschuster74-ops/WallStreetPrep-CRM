/* Rows under headings: by week for a deadline, by month for another date, by choice for a list, by name for a firm or school. */
const Groups = (() => {
  const R = Rules,
    TINTS = 10
  const ORDER = [4, 1, 3, 8, 0, 5, 2, 7, 6, 9] // the tints of css/app.css, set so that neighbors in a list differ and a firm type is not mistaken for another kind of tag
  const FIRMS = [4, 1, 3, 8, 0, 5, 2, 9, 7, 6] // the same, with gray for the firms that are still to be sorted
  const tint = (f, v) => {
    const l = f?.kind === 'list' && R.schema.lists[f.list]
    if (f?.list === 'Standing' && l.includes(v)) return [0, 5, 3, 9][l.indexOf(v)] ?? 9 // the lowest is gray
    if (/^Firm (type|group)$/.test(f?.list)) {
      const g = R.schema.lists['Firm group']
      return FIRMS[Math.max(0, (g.includes(v) ? g : l).indexOf(v)) % TINTS] // "Private equity" has one color, as a type and as a group
    }
    return l ? ORDER[(Math.max(0, l.indexOf(v)) + 4) % TINTS] : 6
  }
  const monday = (v) => Kit.plus(v, -((new Date(v + 'T00:00:00Z').getUTCDay() + 6) % 7)),
    short = (v) => Kit.show(v, { month: 'short', day: 'numeric' })
  /* A program with no day ahead is still told apart by where it stands. */
  const REST = {
    open: ['Open, no deadline', '9a', 5],
    later: ['Not open yet', '9b', 3],
    past: ['Deadline passed', '9c', 9],
    shut: ['Closed', '9d', 9],
    other: ['Status not known', '9e', 9],
  }
  function week(r, v) {
    const s = r.values.Status,
      k =
        s === 'Closed'
          ? 'shut'
          : v
            ? v < Kit.today()
              ? 'past'
              : ''
            : s === 'Opened'
              ? 'open'
              : ['Expected', 'Estimated'].includes(s)
                ? 'later'
                : 'other'
    if (k) return { key: k, label: REST[k][0], sort: REST[k][1], tint: REST[k][2] }
    const a = monday(v),
      b = Kit.plus(a, 6),
      to = a.slice(0, 7) === b.slice(0, 7) ? String(+b.slice(8)) : short(b)
    return { key: a, label: `Due ${short(a)} to ${to}`, brief: `${short(a)} to ${to}`, sort: a, tint: 6 }
  }
  function place(r, f, v, type) {
    if (f.name === 'Deadline') return week(r, v)
    if (!v) return { key: '', label: `${R.label(f)} not recorded`, sort: '~', tint: 9 }
    /* What is over comes after what is ahead, all together. '}' sorts after every letter, and before the '~' of what is not recorded. */
    if (type === 'event' && (r.values.Ends || v) < Kit.today()) return { key: 'over', label: 'Already over', sort: '}', tint: 9 }
    if (f.kind === 'date')
      return {
        key: v.slice(0, 7),
        label: Kit.show(v.slice(0, 7) + '-01', { month: 'long', year: 'numeric' }),
        brief: Kit.show(v.slice(0, 7) + '-01', { month: 'short', year: 'numeric' }),
        sort: v.slice(0, 7),
        tint: 9,
      }
    if (f.kind === 'ref') return { key: v, label: v, sort: v.toLowerCase(), ref: true }
    if (f.kind === 'year') return { key: v, label: v, sort: String(9999 - v), tint: 9 } // the newest first
    const l = f.kind === 'list' && R.schema.lists[f.list]
    return { key: v, label: v, sort: l ? R.rank(l, v) : v.toLowerCase(), tint: tint(f, v) }
  }
  /* What rows of this kind can be put under. */
  const choices = (type) => {
    const t = R.T[type]
    return [
      ...t.fields.filter(
        (f) =>
          f.name === 'Deadline' ||
          (['date', 'year'].includes(f.kind) && f.name === t.by) ||
          f.kind === 'list' ||
          (f.kind === 'ref' && [t.parent, t.mark].includes(f.name)),
      ),
      ...(t.worked || []).filter((w) => ['field', 'group', 'part', 'side'].includes(w.show)).map((w) => Query.column(type, w.name)),
    ]
  }
  /* A record with several choices, such as a firm for private equity and private credit, stands under each of them that `only` lets through. */
  function make(type, by, rows, records, only = () => true) {
    const f = by && Query.column(type, by)
    if (!f) return [{ key: 'all', rows }]
    const m = new Map(),
      held = Query.reads(type, by, records)
    for (const r of rows)
      for (const v of f.many ? Query.parts(type, by, held(r), records).filter(only) : [held(r)]) {
        const p = place(r, f, v, type)
        m.has(p.key) ? m.get(p.key).rows.push(r) : m.set(p.key, { ...p, rows: [r] })
      }
    return [...m.values()].sort((a, b) => (a.sort < b.sort ? -1 : 1))
  }
  return { make, choices, tint, TINTS }
})()
