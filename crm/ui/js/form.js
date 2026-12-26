/* One draft, one set of controls and one judge, shared by Add, editing a field and Fill in blanks.
   A draft is {type, record, open: [fields shown], raw: {field: text}, source, parent: {field, type, raw}, quotes, note}. */
const Form = (() => {
  const { D, S, R, T, on, onInput, render, value } = App,
    { html, icon, id: slug } = Kit
  const where = {} // where each draft lives: add, edit, blank
  const draftAt = (key) => where[key]?.()
  function start(type, more = {}) {
    const t = T[type],
      d = {
        type,
        record: '',
        raw: {},
        open: [],
        quotes: {},
        source: '',
        sourceTouched: false,
        note: '',
        parent: null,
        tried: false,
        touched: [],
        ...more,
      }
    if (!d.record)
      d.open = [
        ...new Set([
          ...t.fields.filter((f) => f.first).map((f) => f.name),
          ...d.open,
          ...Object.keys(d.raw).filter((n) => d.raw[n]),
        ]),
      ]
    return d
  }
  /* The field's own link when it has one, or the page the saved value came from. */
  const sourceOf = (d) => (d.sourceTouched || d.source ? d.source : d.raw[T[d.type].link] || '')
  function judge(d) {
    const t = T[d.type],
      r = d.record && App.rec(d.record),
      checks = {},
      problems = {},
      out = {},
      today = Kit.today()
    for (const f of t.fields) {
      if (r ? !d.open.includes(f.name) : !(d.open.includes(f.name) || d.raw[f.name])) continue
      const c = (checks[f.name] = R.check(d.type, f.name, d.raw[f.name], today))
      if (r && !c.value && !d.raw[f.name]?.trim()) {
        delete c.problem
        if (r.values[f.name] && d.touched.includes(f.name))
          problems[f.name] = 'Put the right value in. A saved value cannot be emptied here.'
        continue
      }
      if (c.problem) problems[f.name] = c.problem
      else if (c.value && f.kind === 'ref') {
        const to = R.refRecord(f, c.value, D.records)
        if (to || f.open) out[f.name] = to ? R.refValue(to) : c.value // `open`: a name that has no record of its own
        else if (d.parent?.field !== f.name)
          problems[f.name] =
            `Pick it from the list${d.record || f.to === 'program' ? '' : `, or add it as a new ${T[f.to].one}`}.`
      } else if (c.value) out[f.name] = c.value
    }
    let parent = null
    if (d.parent) {
      const pt = T[d.parent.type]
      parent = {}
      for (const f of pt.fields.filter((f) => f.first)) {
        const c = R.check(d.parent.type, f.name, d.parent.raw[f.name], today)
        if (c.problem) problems['parent ' + f.name] = c.problem
        else if (c.value) parent[f.name] = c.value
      }
      const same = parent[pt.title] && R.twin(d.parent.type, parent, D.records)
      if (same?.sure) problems['parent ' + pt.title] = `${R.nameOf(same.record)} is already saved. ${same.why}`
      if (parent[pt.title]) {
        out[d.parent.field] = parent[pt.title]
        delete problems[d.parent.field]
      }
    }
    if (!r && R.lacks(d.type, out) && !Object.keys(problems).length) problems[t.needsOneOf[0]] = R.lacks(d.type, out)
    const s = sourceOf(d),
      link = s ? R.readLink(s) : {}
    if (link.problem) problems.Source = link.problem
    const bad = R.person(d.note || '')
    if (bad) problems.Note = bad
    const twin = !r && out[t.title] ? R.twin(d.type, out, D.records) : null
    const changes = r ? Object.keys(out).filter((n) => !R.equal(d.type, n, out[n], r.values[n])) : []
    return { checks, problems, out, parent, source: link.value || '', twin, changes, waits: !App.may('save') }
  }
  const toItems = (d, J) =>
    R.items(
      {
        type: d.type,
        record: d.record,
        values: d.record ? Object.fromEntries(J.changes.map((n) => [n, J.out[n]])) : J.out,
        source: J.source,
        note: d.note.trim(),
        quotes: d.quotes,
        parent: J.parent && {
          type: d.parent.type,
          values: J.parent,
          source: J.parent[T[d.parent.type].link] || J.source,
        },
      },
      D.records,
      S.me,
      new Date().toISOString(),
    )

  /* ---- Controls ---- */
  const idOf = (key, name) => `${key}-${slug(name)}`
  /* The choices of a field that can hold several. */
  const manyOf = (type, f, raw) => R.parts(f, R.check(type, f.name, raw, Kit.today()).value).filter((w) => R.schema.lists[f.list].includes(w))
  function control(key, type, f, raw, { bad, parent } = {}) {
    const id = idOf(parent ? key + '-p' : key, f.name),
      at = html`id="${id}" data-in="${f.many ? 'several' : 'field'}" data-d="${key}" data-f="${f.name}" ${parent ? html`data-parent="1"` : ''} aria-invalid="${!!bad}" aria-describedby="${id}-say"`,
      list = f.list && R.schema.lists[f.list]
    if (f.many) {
      const now = manyOf(type, f, raw)
      return html`<div class="severalof">${now.map((w) => html`<button type="button" class="btn" data-do="notthis" data-v="${w}" data-for="${id}" data-d="${key}" data-f="${f.name}" ${parent ? html`data-parent="1"` : ''} aria-label="Take out ${w}">${w}${icon('close')}</button>`)}<select ${at}><option value="">${now.length ? 'Add another' : 'Choose'}</option>${list.filter((w) => !now.includes(w)).map((w) => html`<option value="${w}">${w}</option>`)}</select></div>`
    }
    if (f.kind === 'list' && list.length <= 7) {
      const now = R.check(type, f.name, raw, Kit.today()).value
      return html`<div class="pick" role="radiogroup" aria-labelledby="${id}-name" id="${id}">${list.map((w) => html`<label><input type="radio" name="${id}" value="${w}" data-in="field" data-d="${key}" data-f="${f.name}" ${parent ? html`data-parent="1"` : ''} ${now === w ? html`checked` : ''}>${w}</label>`)}</div>`
    }
    if (f.kind === 'list') {
      const now = R.check(type, f.name, raw, Kit.today()).value
      return html`<select ${at}><option value="">Choose</option>${list.map((w) => html`<option value="${w}" ${now === w ? html`selected` : ''}>${w}</option>`)}</select>`
    }
    if (f.kind === 'long')
      return html`<textarea ${at} rows="${Math.min(12, Math.max(f.name === T[type].title ? 2 : 4, String(raw || '').split('\n').length + 1))}">${raw || ''}</textarea>`
    if (f.kind === 'file')
      return html`<div class="filepick">${raw ? html`<span class="filename">${icon('file')}${raw}</span>` : ''}<label class="btn">${raw ? 'Choose another' : 'Choose a file'}<input type="file" class="sr" id="${id}" data-in="pickfile" data-d="${key}" data-f="${f.name}"></label></div>`
    if (f.kind === 'ref') return combo(id, at, f, raw, key)
    return html`<input type="text" ${at} value="${raw || ''}" autocomplete="off" ${f.kind === 'link' || f.kind === 'domain' ? html`inputmode="url" spellcheck="false"` : ''} placeholder="${{ date: 'Jan 15, 2027', link: 'https://', year: '1998' }[f.kind] || ''}">`
  }
  /* A field that points at another record: type a few letters and pick, or add it as new. */
  function options(f, raw, key) {
    const own = D.records.filter((r) => r.type === f.to),
      q = (raw || '').trim(),
      list = q ? R.search(q, own, 7) : own.slice(0, 7),
      exact = R.refRecord(f, q, D.records)
    return [...(exact && !list.includes(exact) ? [exact] : []), ...list]
      .map((r) => ({ v: R.refValue(r), label: R.titleOf(r), small: r.type === 'program' ? r.values.Firm : '', r }))
      .concat(
        q && !exact && f.to !== 'program' && key === 'add'
          ? [{ fresh: q, label: `Add “${q}” as a new ${T[f.to].one}` }]
          : [],
      )
  }
  function combo(id, at, f, raw, key) {
    const open = S.combo?.id === id,
      list = open ? options(f, raw, key) : [],
      now = f.to === 'program' && App.rec(raw)
    return html`<div class="combo"><input type="text" ${at} data-ref="${f.to}" value="${now ? R.nameOf(now) : raw || ''}" role="combobox" aria-expanded="${open && !!list.length}" aria-controls="${id}-list" aria-autocomplete="list" ${open && list[S.combo.at] ? html`aria-activedescendant="${id}-${S.combo.at}"` : ''} autocomplete="off" placeholder="Type a few letters"><ul id="${id}-list" class="pop" role="listbox" ${open && list.length ? '' : html`hidden`}>${list.map((o, i) => html`<li role="option" id="${id}-${i}" aria-selected="${i === S.combo.at}" data-do="pickref" data-for="${id}" data-i="${i}" class="marked">${o.r ? App.mark(o.r) : ''}<span>${o.label}${o.small ? html`<small>${o.small}</small>` : ''}</span></li>`)}</ul></div>`
  }
  function said(d, f, J, name = f.name, raw = d.raw[f.name]) {
    const p = J.problems[name],
      c = J.checks[f.name]
    if (name === f.name && c?.either)
      return html`<span class="bad">Which day? ${c.either.map((x) => html`<button type="button" class="btn" data-do="setdate" data-d="${d.key}" data-f="${f.name}" data-v="${x}">${Kit.fullDay(x)}</button>`)}</span>`
    if (p && (raw || d.tried)) return html`<span class="bad">${p}</span>`
    if (name !== f.name) return ''
    if (c?.warn) return html`<span class="warn">${f.kind === 'date' ? Kit.fullDay(c.value) + '. ' : ''}${c.warn}</span>`
    if (d.quotes[f.name] && !d.touched.includes(f.name)) return html`From the text: <q>${d.quotes[f.name]}</q>`
    if (f.kind === 'date' && c?.value) return Kit.fullDay(c.value)
    if (raw && c?.value && !c.problem && ['text', 'domain'].includes(f.kind) && R.fold(c.value) !== R.fold(raw))
      return `Saved as ${c.value}`
    return ''
  }
  function field(key, d, f, J, { parent } = {}) {
    d.key = key
    const raw = parent ? d.parent.raw[f.name] : d.raw[f.name],
      name = parent ? 'parent ' + f.name : f.name,
      id = idOf(parent ? key + '-p' : key, f.name),
      msg = said(d, f, J, name, raw),
      bad = J.problems[name] && (raw || d.tried)
    return html`<div class="field" data-key="${id}-row"><label class="name" id="${id}-name" for="${id}">${R.label(f)}${f.need ? '' : ''}${f.hint ? html`<small>${f.hint}</small>` : ''}</label><div>${control(key, parent ? d.parent.type : d.type, f, raw, { bad, parent })}<p class="say" id="${id}-say">${msg}</p></div></div>`
  }
  function source(key, d, J) {
    const s = sourceOf(d),
      needs = R.needsSource(d.type),
      bad = J.problems.Source && s
    return html`<div class="field"><label class="name" for="${key}-source">Where it says so<small>${needs ? 'An official public page' : 'If there is a page'}</small></label><div><input type="text" id="${key}-source" data-in="source" data-d="${key}" value="${s}" inputmode="url" spellcheck="false" autocomplete="off" placeholder="https://" aria-invalid="${!!bad}" aria-describedby="${key}-source-say"><p class="say" id="${key}-source-say">${bad ? html`<span class="bad">${J.problems.Source}</span>` : needs && !s ? (App.may('save') ? 'Without a page it is saved under your name, and marked as having no public page yet.' : 'Someone checks it in Updates first.') : d.guessed && !d.sourceTouched ? 'This is the page on record. Change it if another page says so.' : ''}</p></div></div>`
  }
  /* Puts the cursor on the first thing that needs fixing. */
  function focusProblem(key, J) {
    const ids = Object.keys(J.problems).map((n) =>
      n === 'Source' ? key + '-source' : n.startsWith('parent ') ? idOf(key + '-p', n.slice(7)) : idOf(key, n),
    )
    setTimeout(() => {
      for (const id of ids) Motion.ring(document.getElementById(id))
      const e = document.getElementById(ids[0])
      ;(e?.matches('.pick') ? e.querySelector('input') : e)?.focus()
      e?.scrollIntoView({ block: 'center' })
    }, 0)
  }

  const put = (e, v) => {
    const d = draftAt(e.dataset.d)
    if (!d) return
    const raw = e.dataset.parent ? d.parent.raw : d.raw
    raw[e.dataset.f] = v
    if (!e.dataset.parent && !d.touched.includes(e.dataset.f)) d.touched.push(e.dataset.f)
    d.changed?.(e.dataset.f)
  }
  function pick(input, o) {
    const d = draftAt(input.dataset.d),
      f = R.fieldOf(d.type, input.dataset.f)
    S.combo = null
    if (o.fresh) {
      const h = Kit.link(d.source || d.raw[T[d.type].link]),
        domain = h && !R.ownerOfLink(h, D.records) ? R.host(h).replace(/^(careers|jobs|apply)\./, '') : ''
      d.raw[f.name] = o.fresh
      d.parent = {
        field: f.name,
        type: f.to,
        raw: { [T[f.to].title]: o.fresh, ...(domain && { 'Website domain': domain }) },
      }
      App.redraw(input)
      Motion.unfold(document.querySelector('[data-key="nest"]'))
      document
        .getElementById(idOf(input.dataset.d + '-p', T[f.to].fields[1].name))
        ?.querySelector('input')
        ?.focus()
    } else {
      put(input, o.v)
      App.redraw(input)
      input.focus()
      S.combo = null
      App.redraw(input)
    }
  }
  const chosen = (e) => {
    const d = draftAt(e.dataset.d),
      { type, raw } = e.dataset.parent ? d.parent : d
    return manyOf(type, R.fieldOf(type, e.dataset.f), raw[e.dataset.f])
  }
  onInput({
    field: (e) => {
      put(e, e.value)
      if (e.dataset.ref) S.combo = { id: e.id, at: -1 }
    },
    several: (e) => {
      if (!e.value) return false
      put(e, [...chosen(e), e.value].join('; '))
      e.value = ''
    },
    source: (e) => {
      const d = draftAt(e.dataset.d)
      d.source = e.value
      d.sourceTouched = true
    },
    note: (e) => {
      draftAt(e.dataset.d).note = e.value
    },
    pickfile: (e) => {
      const f = e.files[0]
      if (!f) return false
      const d = draftAt(e.dataset.d)
      ;(S.files ||= new Map()).set(f.name, f)
      put(e, f.name)
      queueMicrotask(() => Motion.unfold(document.getElementById(e.id)?.closest('.filepick')?.querySelector('.filename')))
      if (!d.record && !d.raw[T[d.type].title]) {
        const g = R.fileRow(f.name, D.records, Kit.today()).given
        for (const n in g) if (!d.raw[n]) d.raw[n] = g[n]
      }
    },
  })
  on({
    setdate: (e) => {
      const d = draftAt(e.dataset.d)
      d.raw[e.dataset.f] = e.dataset.v
      App.redraw(e)
      document.getElementById(idOf(e.dataset.d, e.dataset.f))?.focus()
    },
    notthis: (e) => {
      put(e, chosen(e).filter((w) => w !== e.dataset.v).join('; '))
      App.redraw(e)
      document.getElementById(e.dataset.for)?.focus()
    },
    pickref: (e) => {
      const i = document.getElementById(e.dataset.for),
        d = draftAt(i.dataset.d)
      pick(i, options(R.fieldOf(d.type, i.dataset.f), d.raw[i.dataset.f], i.dataset.d)[+e.dataset.i])
    },
    noparent: (e) => {
      const d = draftAt(e.dataset.d),
        n = d.parent.field
      d.parent = null
      d.raw[n] = ''
      render()
      document.getElementById(idOf(e.dataset.d, n))?.focus()
    },
  })
  document.addEventListener('focusin', (e) => {
    const c = e.target.closest?.('.combo')
    if (S.combo && (!c || !c.contains(document.getElementById(S.combo.id)))) {
      const was = document.getElementById(S.combo.id)
      S.combo = null
      if (was) App.redraw(was) // else it went with its form
    }
    if (e.target.dataset?.ref && !e.target.value && S.combo?.id !== e.target.id) {
      S.combo = { id: e.target.id, at: -1 }
      App.redraw(e.target)
    }
  })
  // The box keeps the cursor while an option is pressed, or the list would close before the click arrives.
  document.addEventListener('mousedown', (e) => {
    if (e.target.closest?.('.combo .pop')) e.preventDefault()
  })
  document.addEventListener('click', (e) => {
    if (S.combo && !e.target.closest('.combo')) {
      S.combo = null
      render()
    }
  })
  App.keys.push((e) => {
    const x = e.target
    if (!x.dataset?.ref) return
    const d = draftAt(x.dataset.d)
    if (!d) return
    const f = R.fieldOf(d.type, x.dataset.f),
      list = options(f, d.raw[f.name], x.dataset.d),
      open = S.combo?.id === x.id
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      S.combo = { id: x.id, at: open ? (S.combo.at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length : 0 }
      App.redraw(x)
      document.getElementById(`${x.id}-${S.combo.at}`)?.scrollIntoView({ block: 'nearest' })
      return true
    }
    if (
      e.key === 'Enter' &&
      open &&
      !e.metaKey &&
      !e.ctrlKey &&
      list.length &&
      !(S.combo.at < 0 && R.refRecord(f, d.raw[f.name], D.records))
    ) {
      e.preventDefault()
      pick(x, list[Math.max(0, S.combo.at)])
      return true
    }
  })
  /* Files go up first, so a record never points at a file that is not there. The server may have to give one another name. When the save
     after it fails, a second try sends no file again and still knows that name. */
  const sent = new WeakMap()
  async function upload(items) {
    for (const x of items)
      for (const f of T[x.type].fields.filter((f) => f.kind === 'file')) {
        const n = x.kind === 'new' ? x.values[f.name] : x.field === f.name && x.value,
          file = n && S.files?.get(n)
        if (!file) continue
        if (!sent.has(file)) {
          const r = await Data.file(file)
          if (!r) throw new Error('Files cannot be saved here yet. Add a link instead.')
          sent.set(file, r.name)
        }
        if (x.kind === 'new') x.values[f.name] = sent.get(file)
        else x.value = sent.get(file)
      }
    return items
  }
  return {
    start,
    judge,
    toItems,
    field,
    source,
    control,
    focusProblem,
    upload,
    idOf,
    at: (key, get) => {
      where[key] = get
    },
  }
})()
