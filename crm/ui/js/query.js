/* One way to ask for records, shared by lists, saved views and Ask: {type, where: {field: [values]}, sort, dir, q, star}.
   A value can also be '' (blank), 'any' (filled in) 'next 14 days' or 'last 14 days'. */
const Query = (() => {
  const R = Rules
  function fits(value, wanted) {
    return wanted.some((w) => {
      if (w === '') return !value
      if (w === 'any') return !!value
      const near = /^(next|last) (\d+) days$/.exec(w)
      if (near) {
        const n = Kit.isDay(value) ? Kit.between(Kit.today(), value) * (near[1] === 'next' ? 1 : -1) : -1
        return n >= 0 && n <= +near[2]
      }
      return value === w
    })
  }
  /* What a column holds: a saved value, or one worked out from the other records. */
  const held = (r, name, records) =>
    R.worksOut(r.type, name) ? R.worked(r, name, records, Kit.today()).value : r.values[name] || ''
  const matches = (r, where, but, records = []) =>
    Object.entries(where || {}).every(([f, w]) => f === but || !w.length || fits(held(r, f, records), w))
  function order(type, sort, records) {
    if (R.worksOut(type, sort)) return (r) => R.worked(r, sort, records, Kit.today()).sort
    const f = R.fieldOf(type, sort),
      list = f?.kind === 'list' && R.schema.lists[f.list]
    return (r) => {
      const v = r.values[sort] || ''
      return list && v ? String(list.indexOf(v)).padStart(3, '0') : v.toLowerCase()
    }
  }
  function run(records, { type, where, sort, dir = 1, q, stars }) {
    let list = records.filter(
      (r) => r.type === type && matches(r, where, '', records) && (!stars || stars.includes(r.id)),
    )
    if (q?.trim()) {
      const words = R.fold(q).split(' ')
      list = list.filter((r) => {
        const all = ' ' + R.fold(Object.values(r.values).join(' '))
        return words.every((w) => all.includes(' ' + w))
      })
    }
    if (!sort) return [...list].sort((a, b) => (a.id < b.id ? dir : -dir)) // newest first
    const by = order(type, sort, records),
      late = (v) => Kit.isDay(v) && v < Kit.today()
    return [...list].sort((a, b) => {
      const x = by(a),
        y = by(b)
      if (!x !== !y) return x ? -1 : 1
      if (late(x) !== late(y)) return late(x) ? 1 : -1
      return x < y ? -dir : x > y ? dir : (a.values['Opened on'] || '') < (b.values['Opened on'] || '') ? 1 : -1
    })
  }
  /* A column by name, typed or worked out, with the kind of thing it holds. */
  function column(type, name) {
    const f = R.fieldOf(type, name),
      w = !f && R.worksOut(type, name)
    if (!w) return f
    return {
      ...(w.show === 'field'
        ? R.fieldOf(R.fieldOf(type, w.through).to, name)
        : { kind: { count: 'count', next: 'date' }[w.show] || 'text' }),
      name,
      worked: true,
      fixed: true,
    }
  }
  const text = (r, name, records) =>
    R.worksOut(r.type, name) ? R.worked(r, name, records, Kit.today()).text : r.values[name] || ''
  const say = (w) =>
    w === '' ? 'Blank' : w === 'any' ? 'Filled in' : Kit.isDay(w) ? Kit.day(w) : w[0].toUpperCase() + w.slice(1)
  return { run, matches, fits, held, text, column, say }
})()
