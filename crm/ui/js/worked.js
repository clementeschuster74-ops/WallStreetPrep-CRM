/* Columns nobody types: worked out from other records each time they are drawn. schema.json names them under "worked".
   show: "count" (how many), "next" (the nearest deadline), "opening" (when it opens or opened), "field" (the same field on the parent). */
const Worked = (() => {
  const R = Rules, day = v => Kit.show(v, { month: 'short', day: 'numeric', year: 'numeric' });
  const of = (type, name) => (R.T[type].worked || []).find(w => w.name === name);
  let seen = null, by = new Map();
  /* Records of one type under the record they belong to, sorted out once for each load. */
  function under(r, w, records) {
    if (seen !== records) { seen = records; by = new Map() } const key = w.from + '|' + r.type; let m = by.get(key);
    if (!m) { m = new Map(); const fs = R.T[w.from].fields.filter(f => f.kind === 'ref' && f.to === r.type); for (const x of records) if (x.type === w.from) for (const f of fs) { const v = x.values[f.name]; if (v) m.has(v) ? m.get(v).push(x) : m.set(v, [x]) } by.set(key, m) }
    return (m.get(R.refValue(r)) || []).filter(x => Object.entries(w.where || {}).every(([f, l]) => l.includes(x.values[f] || '')));
  }
  const SHOW = {
    count: l => ({ text: String(l.length), sort: l.length }),
    next: l => { const d = l.filter(x => x.values.Status !== 'Closed').map(x => x.values.Deadline).filter(v => v && v >= Kit.today()).sort()[0] || ''; return { text: d && day(d), sort: d } },
    opening: l => {
      const open = l.filter(x => x.values.Status === 'Opened'), first = (open.length ? open : l).map(x => x.values['Opened on']).filter(Boolean).sort()[0] || '', wait = l.find(x => ['Expected', 'Estimated'].includes(x.values.Status));
      if (open.length) return { text: first ? `Opened ${day(first)}` : 'Open now', sort: first || '1' }; if (wait) return { text: wait.values['Expected window'] ? `Expected: ${wait.values['Expected window']}` : 'Not open yet', sort: '8' };
      return l.length ? { text: first ? `Closed, opened ${day(first)}` : 'Closed', sort: '9' + first } : { text: '', sort: '' };
    },
  };
  function get(r, name, records) {
    const w = of(r.type, name); if (!w) return null;
    if (w.show === 'field') { const p = R.refRecord(R.fieldOf(r.type, w.through), r.values[w.through], records), v = p?.values[name] || ''; return { text: v, sort: v } }
    const l = under(r, w, records); return R.worked ? R.worked(r, w, l) : SHOW[w.show](l);
  }
  /* What a filter compares: a day for a date, the words for anything else. */
  const raw = (r, name, records) => { const w = of(r.type, name), g = w && get(r, name, records); return g ? w.show === 'next' ? g.sort : g.text : r.values[name] || '' };
  /* A column by name, typed or worked out, with the kind of thing it holds. */
  function column(type, name) {
    const f = R.fieldOf(type, name); if (f) return f; const w = of(type, name); if (!w) return null;
    return { ...(w.show === 'field' ? R.fieldOf(R.fieldOf(type, w.through).to, name) : { kind: w.show === 'count' ? 'count' : w.show === 'next' ? 'date' : 'text' }), name: w.name, worked: true, fixed: true };
  }
  return { of, get, raw, column };
})();
