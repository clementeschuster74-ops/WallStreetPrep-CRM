/* Fields: what each kind of record holds. Adding a field, a choice or a whole new kind here changes every form, filter,
   list and record page at once, because all of them read the same schema. */
{
  const { D, S, R, T, on, onInput, screen, render } = App,
    { html, icon, plural } = Kit,
    F = (S.fields = { type: '', adding: '', d: {}, open: '' })
  const KINDS = {
    text: 'Short text',
    long: 'Long text',
    list: 'Pick from a list',
    date: 'Date',
    link: 'Link',
    year: 'Year',
    ref: 'Another record',
  }
  const kindSay = (f) =>
    f.kind === 'list'
      ? 'List'
      : f.kind === 'ref'
        ? T[f.to].one[0].toUpperCase() + T[f.to].one.slice(1)
        : f.kind === 'domain'
          ? 'Web address'
          : f.kind === 'file'
            ? 'File'
            : KINDS[f.kind]
  const shared = (l) =>
    Object.entries(T).flatMap(([k, t]) => t.fields.filter((f) => f.list === l).map((f) => `${t.menu}, ${R.label(f)}`))
  function row(type, f) {
    const all = D.records.filter((r) => r.type === type),
      n = all.filter((r) => r.values[f.name]).length,
      open = F.open === f.name
    return html`<li data-key="fld-${f.name}"><div class="fieldrow"><span class="grow"><b>${R.label(f)}</b><small>${kindSay(f)}${f.need ? ', always needed' : ''}${f.ask ? ', asked in Fill in blanks' : ''}</small></span><span class="end"><span class="meter" aria-hidden="true"><i style="width:${all.length ? (n / all.length) * 100 : 0}%"></i></span><small>${D.loaded ? `${n} of ${all.length}` : Shape.bar(64)}</small></span>${f.kind === 'list' ? html`<button class="btn" data-do="fopen" data-f="${f.name}" aria-expanded="${open}">${plural(R.schema.lists[f.list].length, 'choice')}${icon('down', open ? 'up' : '')}</button>` : html`<span class="spacer"></span>`}</div>
      ${
        open
          ? html`<div class="choicesof"><ul>${R.schema.lists[f.list].map((w) => html`<li>${w}<span class="count">${all.filter((r) => R.parts(f, r.values[f.name]).includes(w)).length}</span></li>`)}</ul>${
              shared(f.list).length > 1
                ? html`<p class="hint">Also used by ${shared(f.list)
                    .filter((x) => x !== `${T[type].menu}, ${R.label(f)}`)
                    .join(' and ')}.</p>`
                : ''
            }${Data.can.schema ? html`<form class="mini inline" data-form="term" data-l="${f.list}"><label class="sr" for="termnew">New choice</label><input id="termnew" data-keep type="text" maxlength="60" autocomplete="off" placeholder="New choice"><button class="btn">Add</button></form>` : ''}</div>`
          : ''
      }</li>`
  }
  const newField =
    () => html`<form class="draft newfield" data-form="field"><h2>New field for ${R.many(T[F.type])}</h2><div class="field"><label class="name" for="nf-name">Name</label><input id="nf-name" type="text" data-in="nf" data-k="name" value="${F.d.name || ''}" maxlength="50" autocomplete="off"></div>
      <div class="field"><span class="name" id="nf-kind">What goes in it</span><div class="pick" role="radiogroup" aria-labelledby="nf-kind">${Object.entries(KINDS).map(([k, n]) => html`<label><input type="radio" name="nfkind" data-in="nf" data-k="kind" value="${k}" ${F.d.kind === k ? html`checked` : ''}>${n}</label>`)}</div></div>
      ${F.d.kind === 'list' ? html`<div class="field"><label class="name" for="nf-choices">Choices<small>One on each line</small></label><textarea id="nf-choices" rows="4" data-in="nf" data-k="choices">${F.d.choices || ''}</textarea></div>` : ''}${F.d.kind === 'ref' ? html`<div class="field"><label class="name" for="nf-to">Which kind</label><select id="nf-to" data-in="nf" data-k="to">${Object.entries(T).map(([k, t]) => html`<option value="${k}" ${F.d.to === k ? html`selected` : ''}>${t.menu}</option>`)}</select></div>` : ''}
      <div class="field"><label class="name" for="nf-ask">Question for Fill in blanks<small>Leave empty to never ask</small></label><input id="nf-ask" type="text" data-in="nf" data-k="ask" value="${F.d.ask || ''}" maxlength="120" autocomplete="off" placeholder="Does it…?"></div>
      <div class="acts end"><button type="button" class="btn quiet" data-do="fcancel">Cancel</button><button class="btn main">Add the field</button></div></form>`
  const newKind =
    () => html`<form class="draft newfield" data-form="kind"><h2>New kind of record</h2><p class="hint">It gets its own page, form, filters and place in search. Every kind starts with a name, a link and notes. Add its other fields after.</p><div class="field"><label class="name" for="nk-one">One of them is called<small>Like “event”</small></label><input id="nk-one" type="text" data-in="nf" data-k="one" value="${F.d.one || ''}" maxlength="24" autocomplete="off"></div><div class="field"><label class="name" for="nk-many">Many are called<small>Like “events”</small></label><input id="nk-many" type="text" data-in="nf" data-k="many" value="${F.d.many || ''}" maxlength="24" autocomplete="off"></div>
      <div class="acts end"><button type="button" class="btn quiet" data-do="fcancel">Cancel</button><button class="btn main">Add this kind</button></div></form>`
  screen('fields', () => {
    if (!T[F.type]) F.type = Object.keys(T)[0]
    const t = T[F.type]
    return html`${App.place('fields')}<div class="viewbar">${App.tabs('Kind of record', [
      ...Object.entries(T).map(([k, x]) => ({
        name: x.menu,
        do: 'ftype',
        data: k,
        on: k === F.type && F.adding !== 'kind',
      })),
      ...(Data.can.schema
        ? [{ name: 'New kind', do: 'fkind', data: 'kind', icon: 'plus', on: F.adding === 'kind' }]
        : []),
    ])}</div><div class="page fields"><p class="sub intro">What each kind of record holds. A change here shows up in every form, list and filter.</p>
      ${F.adding === 'kind' ? newKind() : html`<ul class="fieldlist">${t.fields.map((f) => row(F.type, f))}</ul>${F.adding === 'field' ? newField() : Data.can.schema ? html`<div class="acts"><button class="btn" data-do="fadd" data-to="field">${icon('plus')}Add a field</button></div>` : html`<p class="hint">Fields can be changed here once the CRM’s own server is running.</p>`}`}</div>`
  })
  onInput({
    nf: (e) => {
      F.d[e.dataset.k] = e.value
      return e.type === 'radio'
    },
  })
  on({
    ftype: (e) => {
      F.type = e.dataset.name
      F.adding = ''
      F.open = ''
      render()
    },
    fkind: () => App.acts.fadd({ dataset: { to: 'kind' } }),
    fadd: (e) => {
      F.adding = e.dataset.to
      F.d = { kind: 'text', to: Object.keys(T)[0] }
      const from = e.getBoundingClientRect?.() // the New kind tab passes no element
      render()
      Motion.unfold(document.querySelector('.newfield'), from)
      document.querySelector('.newfield input')?.focus()
    },
    fcancel: () => {
      F.adding = ''
      render()
    },
    fopen: (e) => {
      F.open = F.open === e.dataset.f ? '' : e.dataset.f
      const settle = Motion.settle('.fieldlist > li, .page.fields > :is(.acts, .newfield, .hint)')
      render()
      settle()
      Motion.unfold(document.querySelector('.choicesof'))
    },
  })
  const apply = async (patches, say) => {
    try {
      for (const p of patches) {
        const r = await Data.schema(p)
        if (r.schema && r.schema !== R.schema) {
          Object.assign(R.schema.lists, r.schema.lists)
          for (const k in r.schema.types) T[k] ? Object.assign(T[k], r.schema.types[k]) : (T[k] = r.schema.types[k])
        }
      }
      F.adding = ''
      render()
      /* What was added answers once: a field in its row, a choice in its list. */
      const { field, term } = patches.at(-1)
      if (field) Motion.answer(document.querySelector(`[data-key="fld-${CSS.escape(field.name)}"]`))
      if (term) Motion.answer(document.querySelector('.choicesof li:last-child'))
      App.toast(say)
    } catch (e) {
      App.toast(e.message)
    }
  }
  const clean = (x) => (x || '').replace(/\s+/g, ' ').trim()
  App.onSubmit({
    term: (f) => {
      const i = f.querySelector('input'),
        w = clean(i.value),
        l = f.dataset.l
      if (!w) return
      if (R.schema.lists[l].some((x) => R.fold(x) === R.fold(w))) return App.toast('That choice is already there.')
      i.value = ''
      apply([{ list: l, term: w }], `${w} added`)
    },
    field: () => {
      const d = F.d,
        name = clean(d.name),
        t = T[F.type]
      if (!name || !/[a-z]/i.test(name)) return App.toast('Give the field a name.')
      if (t.fields.some((f) => R.fold(f.name) === R.fold(name))) return App.toast(`${t.menu} already have that field.`)
      const out = { name, kind: d.kind },
        more = []
      if (d.kind === 'list') {
        const c = [...new Set((d.choices || '').split('\n').map(clean).filter(Boolean))]
        if (c.length < 2) return App.toast('Write at least two choices, one on each line.')
        out.list = R.schema.lists[name] ? `${t.menu}: ${name}` : name
        more.push(...c.map((term) => ({ list: out.list, term })))
      }
      if (d.kind === 'ref') out.to = d.to
      if (clean(d.ask)) out.ask = clean(d.ask)
      apply([...more, { type: F.type, field: out }], `${name} added to every ${t.one}`)
    },
    kind: () => {
      const one = clean(F.d.one).toLowerCase(),
        many = clean(F.d.many).toLowerCase(),
        key = one.replace(/[^a-z0-9]+/g, '')
      if (!key || !many) return App.toast('Write both names.')
      const slug = many.replace(/[^a-z0-9]+/g, '-')
      if (T[key] || App.typeOf(slug) || App.screens[slug]) return App.toast('That name is taken.')
      let prefix = (key + 'xxx').slice(0, 3).toUpperCase() + '-'
      for (let i = 0; Object.values(T).some((t) => t.prefix === prefix); i++)
        prefix = key.slice(0, 2).toUpperCase() + String.fromCharCode(65 + i) + '-'
      const Up = (s) => s[0].toUpperCase() + s.slice(1)
      F.type = key
      apply(
        [
          {
            type: key,
            make: {
              one,
              many: slug,
              menu: Up(many),
              icon: 'other',
              book: null,
              sheet: Up(many),
              id: Up(one) + ' ID',
              prefix,
              digits: 4,
              title: 'Name',
              same: ['Name'],
              link: 'Link',
              source: 'optional',
              columns: ['Link'],
              filters: [],
              sort: 'Name',
              views: [],
              fields: [
                { name: 'Name', kind: 'text', need: true, first: true },
                { name: 'Link', kind: 'link', first: true },
                { name: 'Notes', kind: 'long', first: true },
              ],
            },
          },
        ],
        `${Up(many)} added. It is in the menu now.`,
      )
    },
  })
}
