/* A list for any kind of record. Columns, filters, ready-made views and grouping come from schema.json. */
{
  const { D, S, R, T, on, onInput, screen, render, value, menu } = App,
    { html, icon, plural, store } = Kit,
    PAGE = 200
  const fresh = (type) => ({
    q: '',
    where: {},
    sort: T[type].sort || '',
    dir: 1,
    look: 'table',
    group: T[type].group,
    by: T[type].by ?? T[type].group ?? '',
    stars: false,
    view: '',
    cols: T[type].columns,
    most: PAGE,
    month: '',
    chosen: [],
  })
  const list = (type) => (S.lists[type] ||= fresh(type)),
    state = () => list(S.at.arg)
  const keep = () =>
    store.set(
      'lists',
      Object.fromEntries(Object.entries(S.lists).map(([k, v]) => [k, { ...v, chosen: [], most: PAGE, q: '' }])),
    )
  const query = (type, L) => ({ type, where: L.where, sort: L.sort, dir: L.dir, q: L.q, stars: L.stars && S.stars })
  /* A table keeps a row where it is after a change to it, until the list is sorted, filtered or opened again: see App.was. */
  const stays = (L) => S.still.size && ['table', 'tracker'].includes(L.look),
    found = (type, L) =>
      stays(L)
        ? Query.run(D.records.map(App.was), query(type, L)).map((r) => App.rec(r.id))
        : Query.run(D.records, query(type, L))
  /* The groups of a table, each made from every row that fits, and which of those rows are drawn: the first `most`, from the
     top. More of them only ever come after the last one. */
  const laid = (type, L, rows) => {
    let room = L.most,
      cut = false
    return Groups.make(type, L.by, rows.map(App.was), D.records).map((g) => {
      const id = [type, L.by, g.key].join('|'),
        shut = !!g.label && App.isShut(id),
        all = g.rows.map((r) => App.rec(r.id)),
        here = !cut && (shut || room > 0),
        drawn = here && !shut ? all.slice(0, room) : []
      room -= drawn.length
      cut ||= !shut && drawn.length < all.length
      return { ...g, id, shut, here, drawn, rows: all }
    })
  }
  const sameWhere = (a, b) => {
    const c = (w) =>
      JSON.stringify(
        Object.entries(w || {})
          .filter(([, v]) => v.length)
          .map(([k, v]) => [k, [...v].sort()])
          .sort(),
      )
    return c(a) === c(b)
  }
  const isDate = (type) => T[type].fields.find((f) => f.kind === 'date' && ['Deadline'].includes(f.name))
  /* Opens a list already narrowed, from Home, Ask or a record. */
  App.openList = (type, { where = {}, sort, dir, look } = {}) => {
    S.still.clear()
    S.lists[type] = {
      ...fresh(type),
      where,
      ...(sort !== undefined && { sort }),
      ...(dir && { dir }),
      ...(look && { look }),
    }
    keep()
    App.go(T[type].many)
  }

  const viewsOf = (type) => [
    { name: 'All', where: {} },
    ...(T[type].views || []),
    ...(S.saved[type] || []).map((v) => ({ ...v, own: true })),
  ]
  /* A saved view keeps the filters, the layout, the order and the columns. A ready-made one is only filters. */
  const KEPT = ['look', 'sort', 'dir', 'cols', 'group', 'by'],
    sees = (type, L) => ({
      where: JSON.parse(JSON.stringify(L.where)),
      ...Object.fromEntries(KEPT.map((k) => [k, L[k]])),
    })
  /* The season is chosen beside the page's name, so a ready-made view is the same view in every season. */
  const season = (type, w) => {
      const k = T[type].seasons
      return k && w?.[k]?.length ? { [k]: w[k] } : {}
    },
    rest = (type, w) => {
      const { [T[type].seasons]: _, ...more } = w || {}
      return more
    }
  const viewIs = (v, L, type) =>
    !L.stars &&
    (v.own
      ? sameWhere(v.where, L.where) && KEPT.every((k) => v[k] === undefined || String(v[k]) === String(L[k]))
      : sameWhere(v.where, rest(type, L.where)))
  const viewOf = (type, L) => {
    const l = viewsOf(type)
    return (
      l.find((v) => v.own && viewIs(v, L, type)) ||
      l.find((v) => v.own && v.name === L.view) ||
      l.find((v) => viewIs(v, L, type))
    )
  }
  App.openView = (type, v) => {
    S.still.clear()
    S.lists[type] = { ...fresh(type), ...sees(type, { ...fresh(type), ...v }), view: v.name }
    keep()
    App.go(T[type].many)
  }
  const counted = (type, v, L) =>
    Query.run(D.records, { type, where: v.own ? v.where : { ...season(type, L.where), ...v.where } }).length
  /* Ready-made and saved views, as tabs with their counts. What a saved one can do sits behind its own button. */
  function views(type, L) {
    const l = viewsOf(type),
      now = viewOf(type, L),
      moved = now?.own && !viewIs(now, L, type),
      t = T[type],
      starred = D.records.filter((r) => r.type === type && S.stars.includes(r.id)).length
    const tab = (name, on, n, act) => ({ name: name === 'All' ? `All ${t.many}` : name, on, n, do: act, data: name })
    const own = now?.own && !L.stars
    return html`${App.tabs('Views', [...l.map((v) => tab(v.name, v.name === now?.name && !L.stars, counted(type, v, L), 'view')), tab('Starred', L.stars, starred, 'starred')], D.records.filter((r) => r.type === type).length)}
      ${menu('saveview', html`${icon('plus')}<span class="word">Save view</span>`, () => html`<form class="mini" data-form="saveview"><label for="viewname">Name this view</label><input id="viewname" type="text" maxlength="30" autocomplete="off" required><p class="hint">Keeps the filters, grouping, order and columns, and puts it in the menu.</p><button class="btn main">Save</button></form>`, { cls: 'quiet', label: 'Save as a view' })}
      ${own ? menu('viewmore', html`${moved ? html`<span>Changed</span>` : ''}${icon('more')}`, () => html`<div class="checks">${moved ? html`<button class="line" data-do="updateview" data-name="${now.name}">${icon('check')}Save the changes to ${now.name}</button>` : ''}<button class="line" data-do="pinview" data-name="${now.name}">${icon('memory')}${now.pin === false ? 'Keep it in the menu' : 'Take it out of the menu'}</button><button class="line" data-do="unview" data-name="${now.name}">${icon('trash')}Delete ${now.name}</button></div>`, { cls: 'quiet', label: `More about the view ${now.name}` }) : ''}`
  }
  /* Seasons beside the page's name, each with how many it has. */
  function seasons(type, L) {
    const k = T[type].seasons
    if (!k) return ''
    const all = D.records.filter((r) => r.type === type),
      n = (v) => all.filter((r) => r.values[k] === v).length,
      l = R.schema.lists[R.fieldOf(type, k).list].filter(n).slice(0, 3),
      on = L.where[k] || []
    if (l.length < 2) return ''
    return html`<div class="seg" role="group" aria-label="${R.label(R.fieldOf(type, k))}"><button data-do="season" data-v="" aria-pressed="${!on.length}">All</button>${l.map((v) => html`<button data-do="season" data-v="${v}" aria-pressed="${on.length === 1 && on[0] === v}">${v}${App.count(n(v))}</button>`)}</div>`
  }
  function filterBody(type, L, f) {
    const all = Query.run(D.records, {
        type,
        where: Object.fromEntries(Object.entries(L.where).filter(([k]) => k !== f.name)),
        q: L.q,
      }),
      on = L.where[f.name] || [],
      n = (v) => all.filter((r) => Query.held(r, f.name, D.records) === v).length
    const opts = [
      ...(f.kind === 'date' ? ['next 7 days', 'next 14 days', 'next 30 days', 'last 14 days'] : R.schema.lists[f.list]),
      '',
    ].filter((v) => on.includes(v) || f.kind === 'date' || n(v))
    return html`<div class="checks">${opts.map((v) => html`<label class="${on.includes(v) ? 'on' : ''}"><input type="checkbox" data-in="filter" data-f="${f.name}" value="${v}" ${on.includes(v) ? html`checked` : ''}>${Query.say(v)}<span class="count">${/^next/.test(v) ? all.filter((r) => Query.fits(Query.held(r, f.name, D.records), [v])).length : n(v)}</span></label>`)}</div>${on.length ? html`<button class="btn quiet" data-do="unfilter" data-f="${f.name}">Clear</button>` : ''}`
  }
  const fieldsOf = (type) => {
    const t = T[type],
      names = [
        ...(isDate(type) ? ['Deadline'] : []),
        ...(t.filters?.length ? t.filters : t.fields.filter((f) => f.kind === 'list').map((f) => f.name)),
      ]
    return [...new Set(names)].map((x) => Query.column(type, x)).filter(Boolean)
  }
  /* A list in plain words. The assistant turns it into filters, which can then be changed like any others. */
  const SAY = {
    program: ['US programs closing this month', 'Open programs that sponsor visas', 'What is not open yet in the UK'],
    firm: ['Elite boutiques', 'Middle market banks'],
    club: ['Clubs that take new members in the fall'],
    question: ['Hard LBO questions', 'Questions with no answer'],
    school: ['Universities in the United Kingdom'],
    material: ['Guides on LBO'],
  }
  const words = (type) => {
    const W = S.words || {}
    return html`<form class="mini" data-form="words"><label for="wordsq">Describe the list you want</label><input id="wordsq" type="text" data-in="words" value="${W.text || ''}" maxlength="300" autocomplete="off" placeholder="${(SAY[type] || ['Added this month'])[0]}">${W.busy ? html`<p class="steps live" role="status">${W.busy}</p>` : W.said ? html`<p class="hint" role="status">${W.said}</p>` : ''}<button class="btn main" aria-disabled="${!!W.busy}">Show it</button></form>${W.busy || W.said ? '' : html`<div class="checks">${(SAY[type] || []).map((q) => html`<button class="line" data-do="sayit" data-q="${q}">${q}</button>`)}</div>`}`
  }
  const looksOf = (type) => [
    ['table', 'List', 'table'],
    ...(type === 'program'
      ? [
          ['tracker', 'Tracker', 'firm'],
          ['timeline', 'Timeline', 'timeline'],
        ]
      : []),
    ['board', 'Board', 'board'],
    ...(isDate(type) ? [['calendar', 'Calendar', 'calendar']] : []),
    ...(type === 'question' ? [['cards', 'Practice', 'cards']] : []),
  ]
  /* The row of views, with how the rows are set out on the right. Then the filters, the common ones by name. */
  function tools(type, L) {
    const t = T[type],
      fs = fieldsOf(type),
      f = S.pop === 'f-more' && Query.column(type, S.ff || ''),
      by = Query.column(type, L.by || ''),
      table = L.look === 'table',
      sorts = [...new Set([...t.columns, t.title])].map((n) => Query.column(type, n)).filter(Boolean),
      on = Object.keys(L.where).filter((k) => L.where[k].length && !(k === t.seasons && L.where[k].length === 1))
    if (S.pop !== 'f-more') S.ff = ''
    /* The same buttons are always in the same place. One that narrows the list says by how many, where its arrow was. */
    const shown = fs.filter((f) => f.name !== t.seasons).slice(0, 4),
      more = on.filter((k) => !shown.some((f) => f.name === k)),
      others = more.length,
      end = (n) => (n ? html`<b class="some">${n}</b>` : icon('down')),
      saying = (f) => L.where[f.name].map(Query.say).join(', ')
    return html`<div class="viewbar">${views(type, L)}${
      table
        ? html`<div class="tools">
      ${menu('by', html`${icon('group')}<span class="word">Group by </span><b>${by ? R.label(by) : 'Nothing'}</b>${icon('down')}`, () => html`<div class="checks">${Groups.choices(type).map((f) => html`<button class="line ${L.by === f.name ? 'on' : ''}" data-do="by" data-f="${f.name}">${App.fieldIcon(f)}${R.label(f)}</button>`)}<button class="line ${L.by ? '' : 'on'}" data-do="by" data-f="">${icon('table')}Nothing</button></div>`, { cls: 'quiet', label: `Group by ${by ? R.label(by) : 'nothing'}` })}
      ${menu('sort', html`${icon('sort')}<span class="word">Sort</span>`, () => html`<div class="checks">${sorts.map((f) => html`<button class="line ${L.sort === f.name ? 'on' : ''}" data-do="sort" data-f="${f.name}">${App.fieldIcon(f)}${R.label(f)}${L.sort === f.name ? html`<span class="count">${f.kind === 'date' ? (L.dir > 0 ? 'Earliest first' : 'Latest first') : L.dir > 0 ? 'First to last' : 'Last to first'}</span>` : ''}</button>`)}</div>`, { cls: 'quiet', label: 'Sort' })}
      ${menu(
        'cols',
        html`${icon('columns')}<span class="word">Columns</span>`,
        () =>
          html`<div class="checks">${allCols(type)
            .filter((n) => n !== t.title)
            .map((n) => Query.column(type, n))
            .map(
              (f) =>
                html`<label class="${L.cols.includes(f.name) ? 'on' : ''}"><input type="checkbox" data-in="col" value="${f.name}" ${L.cols.includes(f.name) ? html`checked` : ''}>${R.label(f)}</label>`,
            )}</div>`,
        { cls: 'quiet', label: 'Columns' },
      )}</div>`
        : ''
    }</div>
      <div class="filters"><label class="searchbox">${icon('search')}<span class="sr">Find in ${t.many}</span><input id="q" type="search" data-in="q" value="${L.q}" placeholder="Find in ${t.many}" autocomplete="off"></label>
      ${shown.map((f) => {
        const n = L.where[f.name]?.length || 0
        return menu('f-' + Kit.id(f.name), html`${R.label(f)}${end(n)}`, () => filterBody(type, L, f), {
          cls: n ? 'on' : '',
          label: n ? `${R.label(f)}: ${saying(f)}` : '',
        })
      })}
      ${menu('f-more', html`${icon('filter')}<span class="word">All filters</span><span class="if-wide">${end(others)}</span><span class="if-narrow">${end(on.length)}</span>`, () => (f ? html`<button class="line back-line" data-do="filterfield" data-f="">${icon('left')}<b>${R.label(f)}</b></button>${filterBody(type, L, f)}` : html`<div class="checks">${fs.map((f) => html`<button class="line" data-do="filterfield" data-f="${f.name}">${App.fieldIcon(f)}${R.label(f)}${L.where[f.name]?.length ? html`<span class="count">${L.where[f.name].length}</span>` : ''}</button>`)}</div>`), { cls: others ? 'on' : on.length ? 'on-narrow' : '', label: on.length ? `All filters, ${on.length} in use` : 'All filters' })}
      ${Data.can.ask ? menu('words', html`${icon('ask')}<span class="word">Describe a list</span>`, () => words(type), { cls: 'quiet', label: 'Describe a list in your own words' }) : ''}
      ${
        others
          ? html`<div class="chips" role="group" aria-label="Other filters in use">${more
              .map((k) => Query.column(type, k))
              .filter(Boolean)
              .map(
                (f) =>
                  html`<button class="btn on" data-do="unfilter" data-f="${f.name}" data-key="chip-${f.name}" aria-label="Remove the ${R.label(f)} filter">${R.label(f)}: <b>${saying(f)}</b>${icon('close')}</button>`,
              )}</div>`
          : ''
      }</div>`
  }
  /* The way out of every filter keeps its place while there is none, so nothing beside it moves. */
  const clearing = (type, L) => {
    const k = T[type].seasons,
      on = L.q || Object.keys(L.where).some((x) => L.where[x].length && !(x === k && L.where[x].length === 1))
    return html`<button class="btn quiet clearall ${on ? '' : 'off'}" data-do="clear" aria-label="Clear filters">Clear<span class="word"> filters</span></button>`
  }
  /* How many, and a way to jump to each group. */
  App.strip = (type, rows, groups, end) => {
    const t = T[type],
      up = t.parent && T[R.fieldOf(type, t.parent).to],
      places = up && new Set(rows.map((r) => r.values[t.parent])).size,
      letters = groups.length > 14 && groups[0].ref
    const l = letters
      ? Object.values(
          groups.reduce((o, g) => {
            const c = g.label[0].toUpperCase()
            ;(o[c] ||= { key: g.key, label: c, n: 0 }).n += g.rows.length
            return o
          }, {}),
        )
      : groups.map((g) => ({ key: g.key, label: g.brief || g.label, n: g.rows.length }))
    return html`<div class="strip"><p><b>${plural(rows.length, t.one, t.many)}</b>${places ? html` <small>at ${plural(places, up.one, up.many)}</small>` : ''}</p>${groups.length > 1 ? html`<div class="jumps" role="group" aria-label="Jump to">${l.map((g) => html`<button data-do="jump" data-g="${g.key}" data-key="j-${g.key}">${g.label}${letters ? '' : html`<span class="count">${g.n.toLocaleString('en-US')}</span>`}</button>`)}</div>` : ''}${end || ''}</div>`
  }
  const allCols = (type) => {
    const t = T[type]
    return [
      ...new Set([
        ...t.columns,
        ...(t.worked || []).map((w) => w.name),
        ...t.fields.filter((f) => f.kind !== 'long').map((f) => f.name),
      ]),
    ].filter((n) => Query.column(type, n))
  }

  /* The arrow of the sorted column takes the place of its icon, so the heading stays as wide. */
  function head(type, L, f) {
    const on = L.sort === f.name
    return html`<th scope="col" class="${f.name === T[type].title ? 'title' : f.kind === 'count' ? 'num' : ''}" aria-sort="${on ? (L.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button data-do="sort" data-f="${f.name}">${on ? icon('down', L.dir > 0 ? 'up' : '') : App.fieldIcon(f)}${R.label(f)}</button></th>`
  }
  /* A column is as wide as its kind of field needs, with room for the pencil, whatever is in it now, so sorting and filtering never move it. The name
     takes what is left. Rows are two lines high: see .grid in css/app.css. */
  const NAME = { firm: 224, school: 224, headhunter: 224 },
    WIDE = { date: 160, count: 96, year: 96, ref: 184, domain: 176, link: 176 }
  const widthOf = (type, f) => {
    const longest = f.kind === 'list' ? Math.max(...R.schema.lists[f.list].map((v) => v.length)) : 0,
      body = f.kind === 'list' ? Math.min(184, longest * 7 + 64) : WIDE[f.kind] || 160
    return Math.ceil(Math.max(body, R.label(f).length * 6.9 + 44)) // at least its heading, with the icon
  }
  /* Fixed widths for any table. A width of 0 is the one column that takes the rest, and is never less than `least`. */
  App.columns = (widths, least = 320) => ({
    cols: html`<colgroup>${widths.map((w) => (w ? html`<col style="width:${w}px">` : html`<col>`))}</colgroup>`,
    wide: widths.reduce((n, w) => n + (w || least), 0),
  })
  const columns = (type, cols, first) =>
    App.columns([...first, ...cols.map((f) => (f.name === T[type].title ? 0 : widthOf(type, f)))], NAME[type])
  const an = (t) => (t.one === 'material' ? 'material' : (/^[aeio]/.test(t.one) ? 'an ' : 'a ') + t.one)
  /* Several places in one cell: the first, then how many more. All of them show when it is pointed at. */
  App.several = (v) => {
    const l = String(v).split(/;\s*/)
    return l.length < 3
      ? fit(l.join('; '))
      : html`<span class="fit" title="${v}">${l[0]} and ${l.length - 1} more</span>`
  }
  /* Two lines of any text, the whole of it when pointed at. */
  const fit = (App.fit = (v) => html`<span class="fit" ${String(v).length > 24 ? html`title="${v}"` : ''}>${v}</span>`)
  /* A firm or university inside a row: its mark and name, and the way to it. */
  App.chip = (f, v) => {
    const to = R.refRecord(f, v, D.records),
      tag = (x) => new Kit.Safe(x)
    return html`<${tag(to ? `a href="#${to.id}" data-do="open" data-id="${to.id}"` : 'span')} class="refchip">${to ? App.mark(to) : ''}${fit(to ? R.titleOf(to) : v)}</${tag(to ? 'a' : 'span')}>`
  }
  /* One cell: a firm or school as its mark and name, a choice as a colored tag, a number to the right, a dash for nothing. */
  const shown = (f, r) => Query.text(r, f.name, D.records).split(', closes ')[0] // the closing day has a column of its own
  function cell(type, f, r) {
    const v = f.worked ? Query.text(r, f.name, D.records) : r.values[f.name]
    if (!v && f.name === 'Deadline' && App.mayClose(r)) return App.mayCloseNote(r)
    if (!v) return html`<span class="none" aria-label="Nothing saved">–</span>`
    if (f.kind === 'ref') return App.chip(f, v)
    if (T[type].tags?.includes(f.name)) return html`<span class="pill h${Groups.tint(f, v)}">${v}</span>`
    if (f.kind === 'date') {
      const d = Query.held(r, f.name, D.records),
        n = f.name === 'Deadline' && r.values.Status === 'Opened' ? Kit.between(Kit.today(), d) : 99
      return Kit.isDay(d)
        ? html`<span class="when ${n >= 0 && n <= 7 ? 'hot' : ''}">${Kit.written(d)} <small>${Kit.show(d, { weekday: 'short' })}</small></span>`
        : v
    }
    if (f.kind === 'count') return v === '0' ? html`<span class="none">0</span>` : html`<b>${v}</b>`
    return f.worked ? fit(shown(f, r)) : f.kind === 'text' ? App.several(v) : value(type, f, v, r)
  }
  function table(type, L, groups, nothing) {
    const t = T[type],
      cols = [...(L.cols.includes(t.title) ? [] : [t.title]), ...L.cols]
        .map((n) => Query.column(type, n))
        .filter((f) => f && !(f.kind === 'ref' && f.name === L.by)), // the heading of its group says it
      drawn = groups.flatMap((g) => g.drawn),
      all = drawn.length && drawn.every((r) => L.chosen.includes(r.id)),
      span = cols.length + 1,
      left = groups.reduce((n, g) => n + (g.shut ? 0 : g.rows.length - g.drawn.length), 0),
      W = columns(type, cols, [72])
    const line = (r) =>
      html`<tr data-key="tr-${r.id}" class="${S.peek === r.id ? 'here' : ''} ${L.chosen.includes(r.id) ? 'chosen' : ''}"><td class="tick">${D.readOnly ? '' : html`<label><input type="checkbox" data-in="choose" value="${r.id}" ${L.chosen.includes(r.id) ? html`checked` : ''}><span class="sr">Choose ${R.titleOf(r)}</span></label>`}${App.star(r)}</td>${cols.map(
        (f) =>
          f.name === t.title
            ? html`<td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${!['club', 'headhunter'].includes(type) && t.parent && L.cols.includes(t.parent) && cols.some((c) => c.name === t.parent) ? '' : App.mark(r)}${App.fit(R.titleOf(r))}</a>${App.limit(r)}</td>`
            : html`<td data-l="${R.label(f)}" class="${f.kind === 'count' ? 'num' : ''} ${(f.worked ? Query.text(r, f.name, D.records) : r.values[f.name]) ? (f.kind === 'date' || shown(f, r).length < 24 ? 'term' : '') : f.name === 'Deadline' && App.mayClose(r) ? 'term' : 'blankcell'}">${S.cell?.id === r.id && S.cell.f === f.name && S.edit ? html`<div class="pop cellpop" popover="manual" data-key="cellpop">${App.editor(r, f)}</div>` : ''}${cell(type, f, r)}${f.fixed || D.readOnly || (r.over && f.name === 'Status') ? '' : html`<button class="incell" data-do="cell" data-id="${r.id}" data-f="${f.name}" aria-label="${r.values[f.name] ? 'Change' : 'Add'} ${R.label(f)} of ${R.titleOf(r)}">${icon(r.values[f.name] ? 'edit' : 'plus')}</button>`}</td>`,
      )}</tr>`
    return html`<div class="tablewrap" tabindex="0" role="region" aria-label="${t.menu}" style="--wide:${W.wide}px"><table class="grid">${W.cols}<thead><tr><th class="tick">${D.readOnly ? '' : html`<label><input type="checkbox" data-in="chooseall" ${all ? html`checked` : ''}><span class="sr">Choose every row shown</span></label>`}</th>${cols.map((f) => head(type, L, f))}</tr></thead>
      ${groups.map((g) => {
        const of = g.ref && R.refRecord(Query.column(type, L.by), g.key, D.records),
          name =
            g.label &&
            App.foldHead(
              g.id,
              html`${g.ref ? html`${of ? App.mark(of) : ''}<b>${of ? R.titleOf(of) : g.label}</b>` : html`<b class="pill h${g.tint}">${g.label}</b>`}<small>${plural(g.rows.length, t.one, t.many)}</small>`,
            ) // "Collapse all" folds the groups further down too
        if (!g.here) return ''
        return html`<tbody data-key="g-${g.key}" data-g="${g.key}">${g.label ? html`<tr class="grouphead"><td colspan="${span}">${name}</td></tr>` : ''}${g.drawn.map(line)}</tbody>`
      })}
      ${nothing ? html`<tbody><tr class="grouphead"><td colspan="${span}">${nothing}</td></tr></tbody>` : ''}
      <tfoot>${left ? html`<tr><td colspan="${span}"><button class="btn quiet" data-do="moreof">Show ${Math.min(PAGE, left)} more of ${left.toLocaleString('en-US')}</button></td></tr>` : ''}${D.readOnly ? '' : html`<tr><td colspan="${span}"><button class="btn quiet" data-do="addtype" data-type="${type}">${icon('plus')}Add ${an(t)}</button></td></tr>`}</tfoot></table></div>`
  }
  /* A plain table of some records, for a record's own page and the shortlist: the same cells, without the tools. */
  App.grid = (type, rows, by, { skip, stars } = {}) => {
    const t = T[type],
      cols = [t.title, ...t.columns.filter((n) => n !== t.title && !skip?.includes(n))]
        .map((n) => Query.column(type, n))
        .filter(Boolean),
      W = columns(type, cols, stars ? [40] : [])
    return html`<div class="boxed-grid" style="--wide:${W.wide}px"><table class="grid">${W.cols}<thead><tr>${stars ? html`<th class="tick"><span class="sr">Star</span></th>` : ''}${cols.map((f) => html`<th scope="col" class="${f.name === t.title ? 'title' : f.kind === 'count' ? 'num' : ''}"><span>${App.fieldIcon(f)}${R.label(f)}</span></th>`)}</tr></thead>${Groups.make(type, by, rows, D.records).map((g) => html`<tbody data-g="${g.key ?? ''}">${g.label ? html`<tr class="grouphead"><td colspan="${cols.length + !!stars}">${App.foldHead(['grid', type, g.key].join('|'), html`<b class="pill h${g.tint ?? 6}">${g.label}</b><small>${plural(g.rows.length, t.one, t.many)}</small>`)}</td></tr>` : ''}${(g.label && App.isShut(['grid', type, g.key].join('|')) ? [] : g.rows).map((r) => html`<tr data-key="gr-${r.id}" class="${S.peek === r.id ? 'here' : ''}">${stars ? html`<td class="tick">${App.star(r)}</td>` : ''}${cols.map((f) => (f.name === t.title ? html`<td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${t.parent && skip?.includes(t.parent) ? '' : App.mark(r)}${App.fit(R.titleOf(r))}</a>${App.limit(r)}</td>` : html`<td data-l="${R.label(f)}" class="${f.kind === 'count' ? 'num' : ''} ${Query.text(r, f.name, D.records) ? (f.kind === 'date' || shown(f, r).length < 24 ? 'term' : '') : f.name === 'Deadline' && App.mayClose(r) ? 'term' : 'blankcell'}">${cell(type, f, r)}</td>`))}</tr>`)}</tbody>`)}</table></div>`
  }
  function board(type, L, rows) {
    const t = T[type],
      groups = t.fields.filter((f) => f.kind === 'list'),
      g = R.fieldOf(type, L.group) || groups[0],
      opts = R.schema.lists[g.list],
      cols = [...opts, '']
        .map((v) => [v, rows.filter((r) => (r.values[g.name] || '') === v)])
        .filter(([v, l]) => l.length || (g.name === 'Status' && v))
    return html`<div class="boardbar">Grouped by ${menu('group', html`${App.fieldIcon(g)}<b>${R.label(g)}</b>${icon('down')}`, () => html`<div class="checks">${groups.map((f) => html`<button class="line ${f === g ? 'on' : ''}" data-do="group" data-f="${f.name}">${R.label(f)}</button>`)}</div>`)}${D.readOnly ? '' : html`<span class="hint">Drag a card to change its ${R.label(g).toLowerCase()}.</span>`}</div>
      <div class="board" tabindex="0" role="region" aria-label="Board">${cols.map(([v, l]) => html`<section class="col" data-drop="${v}" data-f="${g.name}"><h3>${v ? App.pill(v) : html`<span class="pill">Blank</span>`}<span class="count">${l.length}</span></h3><ul>${l.slice(0, 40).map((r) => html`<li data-key="card-${r.id}"><a class="card" href="#${r.id}" data-do="open" data-id="${r.id}" draggable="${!D.readOnly && !!v}"><span class="lead">${App.mark(r)}<b>${R.titleOf(r)}</b></span><small>${App.under(r)}</small>${r.values.Deadline && r.values.Status === 'Opened' ? value(type, R.fieldOf(type, 'Deadline'), r.values.Deadline, r) : ''}</a></li>`)}</ul>${l.length > 40 ? html`<p class="hint">and ${l.length - 40} more</p>` : ''}${D.readOnly || !v ? '' : html`<button class="btn quiet" data-do="addtype" data-type="${type}" data-f="${g.name}" data-v="${v}">${icon('plus')}Add</button>`}</section>`)}</div>`
  }
  function calendar(type, L, rows) {
    const m = L.month || Kit.today().slice(0, 7),
      first = m + '-01',
      lead = new Date(first + 'T00:00:00Z').getUTCDay(),
      start = Kit.plus(first, -lead),
      next = Kit.plus(first, 32).slice(0, 7),
      total = Math.ceil((lead + Kit.between(first, next + '-01')) / 7) * 7,
      on = {}
    const put = (day, r, what) => (on[day] ||= []).push([r, what])
    for (const r of rows) {
      if (r.values.Deadline && r.values.Status !== 'Closed') put(r.values.Deadline, r, 'closes')
      if (r.values['Opened on'] && r.values.Status !== 'Closed') put(r.values['Opened on'], r, 'opened')
    }
    for (const o of D.openings) {
      const r = App.rec(o.record)
      if (!r || rows.includes(r)) put(o.on, r || { id: '', values: {}, firm: o.firm }, 'opens')
    }
    const days = Array.from({ length: total }, (_, i) => Kit.plus(start, i)),
      none = rows.filter((r) => r.values.Status === 'Opened' && !r.values.Deadline).length
    /* A firm that opens twelve programs on one day is one line, which opens the twelve. */
    const VERB = { closes: ['close', 'Deadline'], opened: ['opened', 'Opened on'] }
    const group = (l) => {
      const m = new Map()
      for (const [r, what] of l) {
        const k = what === 'opens' ? r : r.values.Firm + '|' + what
        m.has(k) ? m.get(k).push(r) : m.set(k, Object.assign([r], { what }))
      }
      return [...m.values()]
    }
    const several = (g, day) =>
      html`<li class="${g.what}"><a href="#${T[type].many}" data-do="sameday" data-firm="${g[0].values.Firm}" data-f="${VERB[g.what][1]}" data-day="${day}" data-status="${[...new Set(g.map((r) => r.values.Status || ''))].join('|')}"><b>${g[0].values.Firm}</b>, <span>${g.length} ${VERB[g.what][0]}</span></a></li>`
    const item = ([r, what]) =>
      r.id
        ? html`<li class="${what}"><a href="#${r.id}" data-do="open" data-id="${r.id}"><b>${r.values.Firm}</b> <span>${what}</span><span class="sr">, ${R.titleOf(r)}</span></a></li>`
        : html`<li class="${what}"><b>${r.firm}</b> ${what}</li>`
    return html`<div class="calhead"><h2>${Kit.show(first, { month: 'long', year: 'numeric' })}</h2><div class="acts"><button class="btn" data-do="month" data-to="">Today</button><button class="iconbtn" data-do="month" data-to="${Kit.plus(first, -1).slice(0, 7)}" aria-label="Month before">${icon('left')}</button><button class="iconbtn" data-do="month" data-to="${next}" aria-label="Month after">${icon('right')}</button></div><span class="hint">${none ? `${plural(none, 'open program')} ${none === 1 ? 'has' : 'have'} no deadline saved` : ''}</span></div>
      <div class="cal"><div class="dows" aria-hidden="true">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => html`<span>${d}</span>`)}</div><ol>${days.map((d) => html`<li class="${d.slice(0, 7) !== m ? 'out' : ''} ${d === Kit.today() ? 'now' : ''} ${on[d] ? '' : 'free'}"><time datetime="${d}"><span class="n">${+d.slice(8)}</span><span class="dow">${Kit.show(d, { weekday: 'short', month: 'short' })}</span></time>${on[d] ? html`<ul>${group(on[d]).map((g) => (g.length > 1 ? several(g, d) : item([g[0], g.what])))}</ul>` : ''}</li>`)}</ol></div>`
  }
  /* Say the answer aloud, then look. Nothing is scored. */
  function practice(L, rows) {
    const list = rows.filter((r) => r.values['Good answer']),
      P = (S.practice ||= { at: 0, open: false })
    P.at = Math.min(P.at, Math.max(0, list.length - 1))
    const r = list[P.at]
    if (!r)
      return App.empty(
        'No answers to practice with',
        'These questions have no written answer yet. Add one, or widen the filters.',
      )
    return html`<section class="practice" aria-live="polite"><p class="hint">${P.at + 1} of ${list.length}. Say your answer aloud, then look.</p><h2 tabindex="-1" id="practiceq">${R.titleOf(r)}</h2><p class="sub">${[r.values.Topic, r.values.Difficulty, r.values.Firm && `asked at ${r.values.Firm}`].filter(Boolean).join(', ')}</p>
      ${P.open ? html`<p class="long answer">${r.values['Good answer']}</p>` : html`<button class="btn main" data-do="reveal">Show the answer</button>`}
      <div class="acts"><button class="btn" data-do="turn" data-by="-1" aria-disabled="${!P.at}">${icon('left')}Before</button><button class="btn" data-do="turn" data-by="1" aria-disabled="${P.at >= list.length - 1}">Next${icon('right')}</button><a class="btn quiet" href="#${r.id}" data-do="open" data-id="${r.id}">Open the question</a></div></section>`
  }
  /* Several rows at once: one field, one value, one source. */
  function bulk(type, L) {
    const n = L.chosen.length
    if (!n) return ''
    const t = T[type],
      fs = t.fields.filter((f) => f.kind === 'list'),
      f = R.fieldOf(type, S.bulk?.f || (type === 'program' ? 'Status' : t.group)) || fs[0],
      v = S.bulk?.v || ''
    return html`<form class="bulk" data-form="bulk" aria-label="Change the chosen rows"><b>${n} chosen</b><label class="sr" for="bulkf">Field</label><select id="bulkf" data-in="bulkf">${fs.map((x) => html`<option value="${x.name}" ${x === f ? html`selected` : ''}>${R.label(x)}</option>`)}</select><label class="sr" for="bulkv">New value</label><select id="bulkv" data-in="bulkv"><option value="">Set to</option>${R.schema.lists[f.list].map((x) => html`<option value="${x}" ${x === v ? html`selected` : ''}>${x}</option>`)}</select>${App.who('bulk-me')}<button class="btn main" aria-disabled="${!v}">Save</button><button type="button" class="btn" data-do="copyrows">${icon('copy')}Copy for a sheet</button><button type="button" class="btn quiet" data-do="unchoose">Cancel</button></form>`
  }
  /* Rows as a sheet has them: the headings, then one line for each record. Import reads the same shape back. */
  const sheet = (type, ids) => {
    const fs = T[type].fields,
      clean = (v) => String(v || '').replace(/\s+/g, ' ')
    return [
      fs.map((f) => f.name),
      ...ids.map((id) =>
        fs.map((f) => {
          const v = App.rec(id).values[f.name]
          return clean(f.kind === 'ref' && f.to === 'program' ? App.plain(f, v) : v)
        }),
      ),
    ]
  }
  async function copy(type, ids) {
    try {
      await navigator.clipboard.writeText(
        sheet(type, ids)
          .map((r) => r.join('\t'))
          .join('\n'),
      )
      App.toast(`${plural(ids.length, 'row')} copied. Paste into any sheet.`)
    } catch {
      App.toast('This browser did not allow copying.')
    }
  }
  /* Nothing saved yet: what belongs here, one made-up example, and every way in. */
  const starter = (
    type,
    t,
  ) => html`<section class="starter"><div><h2>No ${t.many} yet</h2><p class="sub">${t.about}</p></div>${D.readOnly ? '' : html`<div class="acts"><button class="btn main" data-do="addtype" data-type="${type}">${icon('plus')}Add ${an(t)}</button><button class="btn" data-do="importrows">${icon('import')}Import rows</button>${Data.can.ask ? html`<button class="btn" data-do="chat">${icon('ask')}Ask the assistant to add some</button>` : ''}</div>`}
    <div class="example"><p>Example, not saved</p><dl>${Object.entries(t.example || {}).map(([k, v]) => html`<dt>${R.label(R.fieldOf(type, k))}</dt><dd>${v}</dd>`)}</dl></div></section>`
  function draw(type) {
    const t = T[type],
      L = list(type),
      rows = found(type, L),
      total = D.records.filter((r) => r.type === type).length,
      groups = L.look === 'table' ? laid(type, L, rows) : []
    App.order = groups.length ? groups.flatMap((g) => g.rows.map((r) => r.id)) : rows.map((r) => r.id)
    const body = !total
        ? starter(type, t)
        : !rows.length
          ? (L.look === 'table' ? (x) => table(type, L, [], x) : (x) => x)(
              App.empty(
                L.stars && !S.stars.length ? 'Nothing starred yet' : 'Nothing fits',
                L.stars && !S.stars.length
                  ? 'Press the star beside a name to keep it here.'
                  : L.q
                    ? `No ${t.many} match “${L.q}” with these filters.`
                    : `No ${t.many} match these filters.`,
                html`<button class="btn" data-do="clear">Clear the filters</button>${L.q ? html`<button class="btn" data-do="addtype" data-type="${type}" data-title="${L.q}">${icon('plus')}Add “${L.q}”</button>` : ''}`,
              ),
            )
          : L.look === 'board'
            ? board(type, L, rows)
            : L.look === 'calendar' && isDate(type)
              ? calendar(type, L, rows)
              : L.look === 'cards'
                ? practice(L, rows)
                : L.look === 'tracker' && type === 'program'
                  ? App.tracker(rows)
                  : L.look === 'timeline' && type === 'program'
                    ? App.timeline(rows)
                    : table(type, L, groups),
      look =
        !total || (!rows.length && L.look !== 'table')
          ? 'none'
          : (L.look === 'calendar' && !isDate(type)) || (['timeline', 'tracker'].includes(L.look) && type !== 'program')
            ? 'table'
            : L.look
    return html`<div class="list look-${look}" data-key="list-${type}">${App.head({ mark: App.tile(type), title: t.menu, after: total ? seasons(type, L) : '', acts: html`${total ? html`<div class="seg looks" role="group" aria-label="Show as">${looksOf(type).map(([k, name, i]) => html`<button data-do="look" data-to="${k}" aria-pressed="${L.look === k}" aria-label="${name}">${icon(i)}<span class="word">${name}</span></button>`)}</div>` : ''}${D.readOnly || !total ? '' : html`<button class="iconbtn" data-do="importrows" aria-label="Import">${icon('import')}</button>`}${total ? menu('export', icon('export'), () => html`<div class="checks"><button class="line" data-do="copyall">${icon('copy')}Copy ${plural(rows.length, 'row')} for a sheet</button><button class="line" data-do="download">${icon('export')}Download ${plural(rows.length, 'row')} as CSV</button></div>`, { cls: 'quiet square', label: 'Export' }) : ''}${D.readOnly || !total ? '' : html`<button class="btn main" data-do="addtype" data-type="${type}">${icon('plus')}<span class="word">Add ${an(t)}</span></button>`}` })}
      ${total ? html`${tools(type, L)}${App.strip(type, rows, groups, html`${clearing(type, L)}${['table', 'tracker'].includes(L.look) ? App.foldAll() : ''}`)}` : ''}<div class="body">${body}</div>${bulk(type, L)}</div>`
  }
  screen('list', draw, {
    peeks: true,
    enter: () => {
      S.practice = null
      S.bulk = null
      S.words = null
      S.cell = null
    },
  })

  const alter = (o, more) => {
    const L = state()
    Object.assign(L, o, { most: PAGE })
    S.still.clear()
    S.practice = null
    keep()
    render()
    toTop()
  }
  /* Another set of rows, or another order, starts at its first row. */
  const toTop = () => document.querySelector('.tablewrap')?.scrollTo({ top: 0 })
  onInput({
    q: (e) => {
      const L = state()
      L.q = e.value
      L.most = PAGE
      S.still.clear()
      toTop()
    },
    viewname: () => false,
    filter: (e) => {
      const L = state(),
        w = L.where[e.dataset.f] || [],
        v = e.value
      L.where = { ...L.where, [e.dataset.f]: e.checked ? [...w, v] : w.filter((x) => x !== v) }
      if (!L.where[e.dataset.f].length) delete L.where[e.dataset.f]
      L.most = PAGE
      S.still.clear()
      S.practice = null
      keep()
      toTop()
    },
    col: (e) => {
      const L = state()
      L.cols = e.checked
        ? allCols(S.at.arg).filter((n) => L.cols.includes(n) || n === e.value)
        : L.cols.filter((n) => n !== e.value)
      keep()
    },
    choose: (e) => {
      const L = state()
      L.chosen = e.checked ? [...L.chosen, e.value] : L.chosen.filter((x) => x !== e.value)
    },
    chooseall: (e) => {
      const L = state()
      L.chosen = e.checked ? laid(S.at.arg, L, found(S.at.arg, L)).flatMap((g) => g.drawn.map((r) => r.id)) : []
    },
    bulkf: (e) => {
      S.bulk = { f: e.value, v: '' }
    },
    bulkv: (e) => {
      S.bulk = { ...S.bulk, v: e.value }
    },
  })
  on({
    view: (e) => {
      const v = viewsOf(S.at.arg).find((v) => v.name === e.dataset.name)
      S.pop = ''
      alter({
        ...(v.own
          ? sees(S.at.arg, { ...state(), ...v })
          : { where: { ...season(S.at.arg, state().where), ...JSON.parse(JSON.stringify(v.where)) } }),
        view: v.name,
        stars: false,
      })
    },
    nameview: () => {
      S.pop = 'saveview'
      render()
      document.getElementById('viewname')?.focus()
    },
    updateview: (e) => {
      Object.assign(
        S.saved[S.at.arg].find((v) => v.name === e.dataset.name),
        sees(S.at.arg, state()),
      )
      App.keepMine()
      S.pop = ''
      render()
      App.toast(`${e.dataset.name} updated`)
    },
    pinview: (e) => {
      const v = S.saved[S.at.arg].find((v) => v.name === e.dataset.name)
      v.pin = v.pin === false
      App.keepMine()
      render()
    },
    starred: () => {
      S.pop = ''
      alter({ stars: !state().stars, where: {} })
    },
    season: (e) =>
      alter({
        where: { ...rest(S.at.arg, state().where), ...(e.dataset.v && { [T[S.at.arg].seasons]: [e.dataset.v] }) },
      }),
    by: (e) => {
      S.pop = ''
      alter({ by: e.dataset.f })
    },
    jump: (e) => {
      const g = (aim = e.dataset.g),
        L = state(),
        id = [S.at.arg, L.by, g].join('|')
      S.pop = ''
      if (App.isShut(id)) App.acts.shut({ dataset: { id } })
      const gs = laid(S.at.arg, L, found(S.at.arg, L)),
        above = gs
          .slice(
            0,
            gs.findIndex((x) => x.key === g),
          )
          .filter((x) => !x.shut)
      L.most = Math.max(L.most, above.reduce((n, x) => n + x.rows.length, 0) + PAGE)
      render()
      const to = document.querySelector(`tbody[data-g="${CSS.escape(g)}"]`),
        w = to?.closest('.tablewrap')
      if (!to) return
      if (innerWidth >= 1024) w.scrollTo(0, to.offsetTop - w.querySelector('thead').offsetHeight)
      else to.scrollIntoView()
      to.querySelector('button, a')?.focus({ preventScroll: true })
    },
    clear: () => alter({ where: {}, q: '', stars: false, view: '' }),
    unfilter: (e) => {
      const w = { ...state().where }
      delete w[e.dataset.f]
      S.pop = ''
      alter({ where: w })
    },
    filterfield: (e) => {
      S.ff = e.dataset.f
      render()
      document.querySelector('#f-more-pop :is(input, .line)')?.focus()
    },
    sayit: (e) => say(e.dataset.q),
    savedview: (e) => {
      const v = (S.saved[e.dataset.type] || []).find((v) => v.name === e.dataset.name)
      if (v) App.openView(e.dataset.type, v)
    },
    look: (e) => {
      const L = state(),
        k = T[S.at.arg].seasons
      alter({
        look: e.dataset.to,
        chosen: [],
        ...(e.dataset.to === 'tracker' &&
          !L.where[k]?.length &&
          App.season() && { where: { ...L.where, [k]: [App.season()] } }),
      })
    },
    group: (e) => {
      S.pop = ''
      alter({ group: e.dataset.f })
    },
    month: (e) => alter({ month: e.dataset.to }),
    sameday: (e) =>
      alter({
        look: 'table',
        where: {
          ...state().where,
          Firm: [e.dataset.firm],
          [e.dataset.f]: [e.dataset.day],
          Status: e.dataset.status.split('|'),
        },
      }),
    sort: (e) => {
      const L = state(),
        f = e.dataset.f
      alter({ sort: f, dir: L.sort === f ? -L.dir : 1 })
    },
    moreof: () => {
      state().most += PAGE
      render()
    },
    addtype: (e) =>
      App.openAdd({
        type: e.dataset.type,
        raw: {
          ...(e.dataset.title && { [T[e.dataset.type].title]: e.dataset.title }),
          ...(e.dataset.v && { [e.dataset.f]: e.dataset.v }),
        },
      }),
    listof: (e) => {
      const r = App.rec(e.dataset.id),
        f = T[e.dataset.type].fields.find((f) => f.kind === 'ref' && f.to === r.type)
      App.openList(e.dataset.type, { where: f ? { [f.name]: [R.refValue(r)] } : { Firm: [r.values.Firm] } })
    },
    unchoose: () => {
      state().chosen = []
      render()
    },
    reveal: () => {
      S.practice.open = true
      render()
    },
    turn: (e) => {
      S.practice = { at: S.practice.at + +e.dataset.by, open: false }
      render()
      document.getElementById('practiceq')?.focus()
    },
    unview: (e) => {
      S.pop = ''
      const type = S.at.arg,
        was = S.saved[type]
      S.saved[type] = was.filter((v) => v.name !== e.dataset.name)
      App.keepMine()
      render()
      App.toast('View removed.', 'Undo', () => {
        S.saved[type] = was
        App.keepMine()
        render()
      })
    },
    copyrows: () => copy(S.at.arg, state().chosen),
    copyall: () => {
      S.pop = ''
      render()
      copy(
        S.at.arg,
        found(S.at.arg, state()).map((r) => r.id),
      )
    },
    download: () => {
      if (Data.preview) return App.toast('This preview page cannot save files. In the app, the file downloads.')
      const type = S.at.arg,
        ids = found(type, state()).map((r) => r.id),
        cell = (v) => {
          v = /^[=+\-@\t]/.test(v) ? "'" + v : v
          return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
        },
        a = document.createElement('a')
      a.href = URL.createObjectURL(
        new Blob(
          [
            '\ufeff' +
              sheet(type, ids)
                .map((r) => r.map(cell).join(','))
                .join('\r\n'),
          ],
          { type: 'text/csv' },
        ),
      )
      a.download = `${T[type].many}-${Kit.today()}.csv`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1e4)
      S.pop = ''
      render()
      App.toast(`${plural(ids.length, 'row')} downloaded`)
    },
    importrows: () => App.openImport(S.at.arg),
  })
  /* The answer's own filter is used; the conversation it took is not kept. */
  async function say(q) {
    q = (q || '').trim()
    if (!q || S.words?.busy) return
    const type = S.at.arg,
      L = state(),
      was = { where: L.where, sort: L.sort, stars: L.stars, q: L.q }
    let view,
      text = '',
      id = '',
      bad = ''
    S.words = { text: q, busy: 'Reading your request' }
    render()
    try {
      await Data.ask.send({ text: `Show me a filtered list of ${T[type].many}: ${q}` }, (p) => {
        if (p.thread) id = p.thread.id
        if (p.text) text += p.text
        if (p.view) view = p.view
        if (p.error) bad = p.error
        if (p.step && S.words) {
          S.words.busy = p.step
          render()
        }
      })
    } catch (e) {
      bad = e.message
    }
    if (id) Data.ask.drop(id).catch(() => {})
    if (!view || view.type !== type) {
      S.words = { text: q, said: bad || text || 'That did not fit a list. Try naming a status, a place or a date.' }
      return render()
    }
    S.words = null
    S.pop = ''
    Object.assign(L, { q: '' })
    alter({ where: view.where, sort: view.sort || T[type].sort || '', stars: false })
    App.toast(text || 'Filters set.', 'Undo', () => alter(was))
  }
  onInput({
    words: (e) => {
      S.words = { text: e.value }
      return false
    },
  })
  App.after(() => {
    const e = document.querySelector('.cellpop')
    if (!e) return
    if (!e.matches(':popover-open')) e.showPopover()
    const c = e.parentElement.getBoundingClientRect(),
      w = e.offsetWidth
    e.style.left = Math.max(12, Math.min(c.left, innerWidth - w - 12)) + 'px'
    e.style.top = c.bottom + 'px'
    e.style.maxHeight = Math.max(200, innerHeight - c.bottom - 12) + 'px'
  })
  document.addEventListener('click', (e) => {
    if (S.cell && !e.target.closest('.cellpop,[data-do=cell],#toast')) {
      S.cell = S.edit = null
      render()
    }
  })
  App.onSubmit({
    words: () => say(S.words?.text || document.getElementById('wordsq').value),
    saveview: (f) => {
      const type = S.at.arg,
        name = f.querySelector('input').value.trim()
      if (!name) return
      if (viewsOf(type).some((v) => R.fold(v.name) === R.fold(name)))
        return App.toast('There is already a view with that name.')
      ;(S.saved[type] ||= []).push({ name, ...sees(type, state()) })
      App.keepMine()
      state().view = name
      keep()
      S.pop = ''
      render()
      App.toast(`${name} is saved, and in the menu on the left`)
    },
    bulk: () => {
      const type = S.at.arg,
        L = state(),
        f = S.bulk?.f || (type === 'program' ? 'Status' : T[type].group),
        v = S.bulk?.v
      if (!v || !App.signed('bulk-me')) return render()
      const items = L.chosen
        .map(App.rec)
        .filter((r) => (r.values[f] || '') !== v)
        .flatMap((r) =>
          R.items(
            { record: r.id, type, values: { [f]: v }, source: r.values[T[type].link] || '' },
            D.records,
            S.me,
            new Date().toISOString(),
          ),
        )
      if (!items.length) return App.toast('They already say that.')
      App.saveItems(items, {
        say: `${plural(items.length, 'row')} saved`,
        done: () => {
          L.chosen = []
          S.bulk = null
        },
      })
    },
  })
  /* Dropping a card on a column opens the change, filled in, so the source is still checked. */
  let held = ''
  document.addEventListener('dragstart', (e) => {
    const c = e.target.closest?.('.card')
    if (c) {
      held = c.dataset.id
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', held)
    }
  })
  document.addEventListener('dragover', (e) => {
    const c = held && e.target.closest?.('[data-drop]')
    if (!c) return
    e.preventDefault()
    document.querySelectorAll('.over').forEach((x) => x !== c && x.classList.remove('over'))
    c.classList.add('over')
  })
  document.addEventListener('dragend', () => {
    held = ''
    document.querySelectorAll('.over').forEach((x) => x.classList.remove('over'))
  })
  document.addEventListener('drop', (e) => {
    const c = held && e.target.closest?.('[data-drop]')
    if (!c) return
    e.preventDefault()
    const r = App.rec(held),
      f = c.dataset.f,
      v = c.dataset.drop
    held = ''
    c.classList.remove('over')
    if (!v || (r.values[f] || '') === v) return
    App.openEdit(r, f, { raw: { [f]: v }, touched: [f] })
  })
  /* What this page can do, for the search box. */
  const press = (id) => document.getElementById(id)?.click(),
    click =
      (what, d = {}) =>
      () =>
        App.acts[what]({ dataset: d })
  App.offers.push(() => {
    if (S.at.name !== 'list') return []
    const type = S.at.arg,
      t = T[type],
      L = state(),
      n = L.chosen.length,
      has = D.records.some((r) => r.type === type)
    if (!has) return [['page', `Import ${t.many}`, 'import', click('importrows')]]
    return [
      ...(n
        ? [
            ['chosen', `Change ${plural(n, 'chosen row')}`, 'edit', () => document.getElementById('bulkf')?.focus()],
            ['chosen', `Copy ${plural(n, 'chosen row')} for a sheet`, 'copy', click('copyrows')],
            ['chosen', 'Choose none', 'close', click('unchoose')],
          ]
        : []),
      ['page', 'Filter', 'filter', () => press('f-more')],
      ['page', 'Group by', 'group', () => press('by')],
      ['page', 'Sort', 'sort', () => press('sort'), '', 'order'],
      ['page', 'Choose columns', 'columns', () => press('cols'), '', 'show hide fields'],
      ...(Data.can.ask ? [['page', 'Describe a list in words', 'ask', () => press('words')]] : []),
      ...[
        ['table', 'list'],
        ...(type === 'program'
          ? [
              ['tracker', 'firm'],
              ['timeline', 'timeline'],
            ]
          : []),
        ['board', 'board'],
        ...(isDate(type) ? [['calendar', 'calendar']] : []),
        ...(type === 'question' ? [['cards', 'practice']] : []),
      ]
        .filter(([k]) => k !== L.look)
        .map(([k, name]) => [
          'page',
          name === 'practice' ? 'Practice these questions' : `Show as a ${name}`,
          k,
          click('look', { to: k }),
          '',
          'view layout',
        ]),
      ['page', 'Save this as a view', 'plus', click('nameview')],
      ['page', `Export ${t.many} to a sheet`, 'copy', click('copyall'), '', 'copy excel'],
      ['page', `Download ${t.many} as CSV`, 'export', click('download'), '', 'export excel file'],
      ...(D.readOnly
        ? []
        : [['page', `Import ${t.many}`, 'import', click('importrows'), '', 'upload sheet csv excel paste rows']]),
      ...(Object.keys(L.where).length || L.q ? [['page', 'Clear the filters', 'close', click('clear')]] : []),
    ]
  })
  /* The strip shows which group is at the top while the rows scroll. */
  let aim = ''
  for (const e of ['wheel', 'touchmove'])
    document.addEventListener(
      e,
      () => {
        aim = ''
      },
      { passive: true },
    )
  const spy = () => {
    const w = document.querySelector('.tablewrap'),
      l = [...document.querySelectorAll('.jumps button')]
    if (!w || !l.length) return
    const top = w.scrollTop + 60,
      gs = [...w.querySelectorAll('tbody')],
      at = Math.max(
        0,
        gs.findLastIndex((g) => g.offsetTop <= top),
      ),
      i =
        aim && l.some((b) => b.dataset.g === aim)
          ? l.findIndex((b) => b.dataset.g === aim)
          : Math.max(
              0,
              l.findLastIndex((b) => gs.findIndex((g) => g.dataset.g === b.dataset.g) <= at),
            )
    l.forEach((b, n) => b.classList.toggle('on', n === i))
  }
  App.after(spy)
  document.addEventListener(
    'scroll',
    (e) => {
      if (e.target.matches?.('.tablewrap')) spy()
    },
    true,
  )
  /* J and K walk the list, Enter opens, X chooses. */
  App.keys.push((e, typing) => {
    if (typing || S.dialog || S.at.name !== 'list' || e.metaKey || e.ctrlKey || !['j', 'k', 'x'].includes(e.key)) return
    const all = [...document.querySelectorAll('#main .title a[data-id], #main .card')],
      at = all.indexOf(document.activeElement)
    if (e.key === 'x') {
      if (at >= 0) {
        document.activeElement.closest('tr')?.querySelector('input[type=checkbox]')?.click()
        return true
      }
      return
    }
    const to = all[Math.max(0, Math.min(all.length - 1, at + (e.key === 'j' ? 1 : -1)))]
    to?.focus()
    if (S.peek && to) {
      App.openPeek(to.dataset.id)
      render()
    }
    return true
  })
}
