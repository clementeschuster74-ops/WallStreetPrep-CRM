/* A list for any kind of record. Columns, filters, ready-made views and grouping come from schema.json. */
{
  const { D, S, R, T, on, onInput, screen, render, value, menu } = App,
    { html, icon, plural, store } = Kit,
    PAGE = 200
  const LAID = 2, // goes up when lists start out another way, so that one kept in the browser starts over once
    laidOf = (type) => LAID + ({ school: 1, program: 3, firm: 1 }[type] || 0) // schools start by rank now, programs with their dates and their region, and firms have other groups
  const fresh = (type) => ({
    laid: laidOf(type),
    q: '',
    where: {},
    sort: T[type].sort || '',
    dir: T[type].latest ? -1 : 1, // the latest first, where most of it is past
    look: 'table',
    group: T[type].group,
    by: T[type].under ?? T[type].by ?? T[type].group ?? '',
    stars: false,
    view: '',
    cols: T[type].listed || T[type].columns,
    most: PAGE,
    month: '',
    chosen: [],
  })
  /* What a list shows with no filter: for programs, the internships. Its other kinds are tabs of their own beside them. */
  /* `split` in schema.json names the field that a kind is parted by, over everything else: whose recruiting it is, or the country of a school.
     The switch before the filters chooses one. `now` is the one a list starts with, and `season` the season that another one is at. */
  const splitOf = (type) => T[type].split,
    sideOf = (type, w) => w?.[splitOf(type)?.by]?.[0] || '',
    seasonAt = (type, side) => splitOf(type)?.season?.[side] || T[type].now
  const base = (type, side = splitOf(type)?.now || '') => ({ ...T[type].base, ...(T[type].now && { [T[type].seasons]: [seasonAt(type, side)] }), ...(side && { [splitOf(type).by]: [side] }) }), // and the season students apply for now
    PART = 'Kind',
    partOf = (type, w) => T[type].base && w?.[PART]?.length === 1 && w[PART][0]
  /* Seasons side by side need more than one. */
  const start = (type, look, side) => (look === 'compare' ? rest(type, base(type, side)) : base(type, side))
  const list = (type) => {
      if (S.lists[type]?.laid !== laidOf(type)) S.lists[type] = fresh(type)
      const L = S.lists[type]
      if (!L.stars && !L.whole && !Object.keys(L.where).length) L.where = start(type, L.look)
      return L
    },
    state = () => list(S.at.arg)
  const keep = () =>
    store.set(
      'lists',
      Object.fromEntries(Object.entries(S.lists).map(([k, v]) => [k, { ...v, chosen: [], most: PAGE, q: '' }])),
    )
  /* Under each school's name, an event shows at every school that lists it. */
  const query = (type, L) => ({ apart: L.look === 'table' && L.by, type, where: L.where, sort: L.sort, dir: L.dir, q: L.q, stars: L.stars && S.stars })
  /* Full-time, or of Europe, where the list can hold others beside it. `told`: the words before it name the kinds already. */
  App.tags = (L, rows, told) => html`${told || partOf('program', L.where) === 'Full-time' ? '' : App.jobTag(rows)}${sideOf('program', L.where) ? '' : App.sideTag(rows)}`
  /* The announced opening days that belong in a list. One that names no saved program stands for the firm's summer analyst program in the
     US this season, as every one written down does, so a list of full-time jobs, of Europe or of another firm leaves it out. */
  App.announced = (L) =>
    D.openings.filter((o) => {
      const r = App.rec(o.record) || { id: '', type: 'program', values: { Firm: o.firm, Cycle: T.program.now, Region: 'US', 'Program type': 'Summer analyst', Status: 'Expected' } }
      return Query.matches(r, L.where, D.records) && (!L.q.trim() || Query.says(r, L.q)) && (!L.stars || S.stars.includes(r.id))
    })
  /* For a sheet, every school's own record of an event. */
  const each = (type, L) => Query.run(D.records, { ...query(type, L), apart: true })
  /* A table keeps a row where it is after a change to it, until the list is sorted, filtered or opened again: see App.was. */
  const stays = (L) => S.still.size && ['table', 'tracker'].includes(L.look),
    found = (type, L) =>
      stays(L)
        ? Query.run(D.records.map(App.was), query(type, L)).map((r) => App.rec(r.id))
        : Query.run(D.records, query(type, L))
  /* The groups of a table, each made from every row that fits, and which of those rows are drawn: the first `most`, from the
     top. More of them only ever come after the last one. */
  /* Programs stand under their firm: one row for each firm, which drops down to them. `each` in schema.json names the field. Not where the
     firm heads the group already, nor among the starred ones, which a person picked one by one. */
  const BANKS = ['Bulge bracket', 'Elite boutique', 'Middle market', 'Merchant bank'],
    OPENED = {}
  const eachOf = (type, L) => (L.by === T[type].each || L.stars ? '' : T[type].each)
  const units = (type, L, rows, at) => {
    const by = eachOf(type, L)
    if (!by) return rows.map((r) => ({ rows: [r] }))
    const m = new Map()
    for (const r of rows) {
      const k = r.values[by] || r.id
      m.has(k) ? m.get(k).rows.push(r) : m.set(k, { firm: r.values[by], id: [type, L.by, at, k].join('|'), rows: [r] })
    }
    return [...m.values()]
  }
  /* Whoever searches, or asks for one firm, sees the programs at once. */
  const opened = (L, u) => OPENED[u.id] ?? !!(L.q || L.where.Firm?.length)
  /* "9 banks, 61 programs" */
  const howMany = (type, L, key, rows, n, rest = 0) =>
    eachOf(type, L) ? !n ? `none of ${plural(rest, BANKS.includes(key) ? 'bank' : 'firm')}` : `${rest ? `${n} of ` : ''}${plural(n + rest, BANKS.includes(key) ? 'bank' : 'firm')}, ${plural(rows.length, T[type].one, R.many(T[type]))}` : plural(rows.length, T[type].one, R.many(T[type]))
  /* The firms of a group that have nothing posted, so that a group never looks as if they were all of it. Not under a filter that is about
     the programs: there, "nothing posted" would say too much. */
  const ABOUT = ['Firm group', 'Firm type', 'Firm']
  /* A firm stands in each of its groups. A list narrowed to one of them has only that one, and not the firm's others beside it. */
  const within = (L) => {
    const { [L.by]: own, 'Firm type': types, 'Firm group': groups } = L.where
    return (v) => (own?.length ? Query.fits(v, own) : L.by === 'Firm group' && types?.length ? types.some((t) => R.groupOf(t) === v) : L.by === 'Firm type' && groups?.length ? groups.includes(R.groupOf(v)) : true)
  }
  const without = (type, L) => {
    const t = T[type],
      out = new Map()
    if (!t.each || L.stars || L.look !== 'table' || !ABOUT.slice(0, 2).includes(L.by)) return out
    if (Object.entries(L.where).some(([k, w]) => w.length && ![PART, t.seasons, ...ABOUT].includes(k) && !(k === t.split?.by && w[0] === t.split.now))) return out // most firms here recruit in the US: for Europe it would be a long list of nothing
    const f = R.fieldOf(type, t.each),
      about = Object.fromEntries(ABOUT.slice(0, 2).map((k) => [k, L.where[k] || []])),
      named = L.where[t.each] || [],
      split = (r) => Query.parts(r.type, L.by, Query.held(r, L.by, D.records), D.records), // a firm can have a program in one of its groups and none in the other
      has = new Set(Query.pick(D.records, { type, where: L.where }).flatMap((r) => split(r).map((k) => R.refRecord(f, r.values[t.each], D.records)?.id + '|' + k))),
      words = R.fold(L.q).split(' ').filter(Boolean)
    for (const r of Query.run(D.records, { type: f.to, where: about, sort: t.each })) {
      if (named.length && !named.includes(R.titleOf(r))) continue
      const name = words.length && ' ' + R.fold(R.titleOf(r))
      if (!words.every((w) => name.includes(' ' + w))) continue
      for (const k of split(r).filter((k) => within(L)(k) && !has.has(r.id + '|' + k))) out.has(k) ? out.get(k).push(r) : out.set(k, [r])
    }
    return out
  }
  const laid = (type, L, rows) => {
    let room = L.most,
      cut = false
    const none = without(type, L),
      by = none.size && Query.column(type, L.by),
      made = Groups.make(type, L.by, rows.map(App.was), D.records, within(L)),
      bare = [...none.keys()].filter((k) => k && !made.some((g) => g.key === k)).map((k) => ({ key: k, label: k, sort: R.rank(R.schema.lists[by.list], k), tint: Groups.tint(by, k), rows: [] }))
    return [...made, ...bare].sort((a, b) => (bare.length ? (a.sort < b.sort ? -1 : 1) : 0)).map((g) => ({ ...g, rest: none.get(g.key) || [] })).map((g) => {
      const id = [type, L.by, g.key].join('|'),
        shut = !!g.label && App.isShut(id),
        all = units(type, L, g.rows.map((r) => App.rec(r.id)), g.key),
        here = !cut && (shut || room > 0),
        shown = here && !shut ? all.slice(0, room) : []
      room -= shown.length
      cut ||= !shut && shown.length < all.length
      return { ...g, id, shut, here, shown, all, n: all.length, rows: all.flatMap((u) => u.rows) }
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
  App.openList = (type, { where, sort, dir, look } = {}) => {
    S.still.clear()
    S.lists[type] = {
      ...fresh(type),
      where: where || {},
      whole: !!where && !Object.keys(where).length, // every record was asked for: no filter is put on
      ...(sort !== undefined && { sort }),
      ...(dir && { dir }),
      ...(look && { look }),
    }
    keep()
    App.go(T[type].many)
  }

  const viewsOf = (type) => [
    { name: 'All', where: { ...T[type].base } },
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
  const season = (type, w, to) => {
      const k = T[type].seasons
      return { ...(k && w?.[k]?.length && (!to || partOf(type, w) === partOf(type, to)) && { [k]: w[k] }), ...(sideOf(type, w) && { [splitOf(type).by]: w[splitOf(type).by] }) } // each kind has seasons of its own
    },
    rest = (type, w) => {
      const { [T[type].seasons]: _, ...more } = w || {}
      return more
    },
    bare = (type, w) => {
      const { [splitOf(type)?.by]: _, ...more } = rest(type, w)
      return more
    }
  const viewIs = (v, L, type) =>
    !L.stars &&
    (v.own
      ? sameWhere(v.where, L.where) && KEPT.every((k) => v[k] === undefined || String(v[k]) === String(L[k]))
      : sameWhere(v.where, bare(type, L.where)))
  const viewOf = (type, L) => {
    const l = viewsOf(type)
    return (
      l.find((v) => v.own && viewIs(v, L, type)) ||
      l.find((v) => v.own && v.name === L.view) ||
      l.find((v) => viewIs(v, L, type)) ||
      (!L.stars && partOf(type, L.where) && l.find((v) => sameWhere(v.where, { [PART]: L.where[PART] }))) // narrowed further, it is still that kind
    )
  }
  App.openView = (type, v) => {
    S.still.clear()
    S.lists[type] = { ...fresh(type), ...sees(type, { ...fresh(type), ...v }), view: v.name }
    keep()
    App.go(T[type].many)
  }
  const counted = (type, v, L) =>
    Query.count(D.records, { type, where: v.own ? v.where : { ...season(type, L.where, v.where), ...v.where } })
  /* Kinds that belong together, such as the headhunters, their events and their clients, are tabs of one page. The menu has the first. */
  const { kinOf } = App,
    allOf = (type) => (kinOf(type).length > 1 ? T[type].tab : T[type].base ? T[type].menu : `All ${R.many(T[type])}`),
    family = (type, own) =>
      kinOf(type).length < 2 ? own : kinOf(type).map((k) => ({ ...(k === type ? own : { name: T[k].tab, on: false, n: D.loaded || D.early ? Query.count(D.records, { type: k }) : undefined }), do: 'kin', data: T[k].many })),
    /* The heading, its icon and the button beside it stay as they are from tab to tab. */
    top = (type) => T[kinOf(type)[0]],
    adds = (type) => html`${icon('plus')}<span class="word">Add ${kinOf(type).length < 2 ? an(T[type]) : html`<span class="sr">${an(T[type])}</span>`}</span>`
  on({ kin: (e) => (e.dataset.name === T[state().type]?.many ? App.acts.view({ dataset: { name: 'All' } }) : App.go(e.dataset.name)) })
  /* The number on the tab Starred. A star puts it right without drawing the list: see drawStar in app.js. */
  App.starred = (type) => Query.count(D.records, { type, stars: S.stars })
  /* Ready-made and saved views, as tabs with their counts. What a saved one can do sits behind its own button. */
  function views(type, L, total) {
    const l = viewsOf(type),
      now = viewOf(type, L),
      moved = now?.own && !viewIs(now, L, type),
      t = T[type],
      starred = App.starred(type)
    const tab = (name, on, n, act) => ({ name: name === 'All' ? allOf(type) : l.find((v) => v.name === name)?.short || name, on, n, do: act, data: name })
    const own = now?.own && !L.stars
    return html`${App.tabs('Views', [...l.flatMap((v) => (v.name === 'All' && !v.own ? family(type, tab(v.name, v.name === now?.name && !L.stars, counted(type, v, L), 'view')) : tab(v.name, v.name === now?.name && !L.stars, counted(type, v, L), 'view'))), tab('Starred', L.stars, starred, 'starred')], total)}
      ${menu('saveview', icon('plus'), () => html`<form class="mini" data-form="saveview"><label for="viewname">Name this view</label><input id="viewname" data-keep type="text" maxlength="30" autocomplete="off" required><p class="hint">Keeps the filters, grouping, order and columns, and puts it in the menu.</p><button class="btn main">Save</button></form>`, { cls: 'quiet square', label: 'Save this as a view' })}
      ${own ? menu('viewmore', html`${moved ? html`<span>Changed</span>` : ''}${icon('more')}`, () => html`<div class="checks">${moved ? html`<button class="line" data-do="updateview" data-name="${now.name}">${icon('check')}Save the changes to ${now.name}</button>` : ''}<button class="line" data-do="pinview" data-name="${now.name}">${icon('memory')}${now.pin === false ? 'Keep it in the menu' : 'Take it out of the menu'}</button><button class="line" data-do="unview" data-name="${now.name}">${icon('trash')}Delete ${now.name}</button></div>`, { cls: 'quiet', label: `More about the view ${now.name}` }) : ''}`
  }
  /* Every record of the kind whose tab is open. */
  const ofPart = (type, L) =>
    Query.pick(D.records, { type, where: partOf(type, L.where) ? { [PART]: L.where[PART] } : {} })
  /* Seasons beside the page's name, each with how many it has. */
  function seasons(type, L) {
    const k = T[type].seasons
    if (!k) return ''
    const all = ofPart(type, partOf(type, L.where) ? L : { where: T[type].base || {} }), // Starred holds every part: the seasons stay as they were beside it
      side = splitOf(type) && L.where[splitOf(type).by],
      read = Query.reads(type, splitOf(type)?.by, D.records),
      here = side?.length ? all.filter((r) => side.includes(read(r))) : all,
      n = (v) => here.filter((r) => r.values[k] === v).length,
      l = R.schema.lists[R.fieldOf(type, k).list].filter((v) => all.some((r) => r.values[k] === v)).slice(0, 4), // the same ones for each region, so that they stay in place
      on = L.where[k] || [],
      one = new Set(l.map((v) => v.replace(/ ?\d{4}$/, ''))).size === 1, // all summers: the year says enough
      beside = type === 'program' && partOf(type, L.where) !== 'Discovery program' && l.length > 1
    if (l.length < 2) return ''
    return html`<div class="seg" role="group" aria-label="${R.label(R.fieldOf(type, k))}"><button data-do="season" data-v="" aria-pressed="${!on.length && L.look !== 'compare'}">All</button>${l.map((v) => html`<button data-do="season" data-v="${v}" aria-pressed="${L.look !== 'compare' && on.length === 1 && on[0] === v}" aria-label="${v}" title="${v}: ${plural(n(v), T[type].one, R.many(T[type]))}">${one ? v.slice(-4) : v}</button>`)}${beside ? html`<button data-do="look" data-to="compare" aria-pressed="${L.look === 'compare'}" title="When each season opened and closed, side by side">Compare</button>` : ''}</div>`
  }
  /* The regions or countries, first in the row of filters and there at every width. */
  function sides(type, L) {
    const s = splitOf(type)
    if (!s) return ''
    const side = Query.reads(type, s.by, D.records),
      has = new Map()
    for (const r of ofPart(type, L)) has.set(side(r), (has.get(side(r)) || 0) + 1)
    const f = Query.column(type, s.by),
      any = new Set(Query.pick(D.records, { type }).map(side)),
      l = R.schema.lists[f.list].filter((v) => v === s.now || any.has(v)),
      on = L.where[s.by] || []
    if (l.length < 2) return ''
    return html`<div class="seg sides" role="group" aria-label="${R.label(f)}"><button data-do="split" data-v="" aria-pressed="${!on.length}">All</button>${l.map((v) => html`<button data-do="split" data-v="${v}" aria-pressed="${on.length === 1 && on[0] === v}" aria-label="${v}" title="${v}: ${plural(has.get(v) || 0, T[type].one, R.many(T[type]))}">${R.schema.short[v] || v}</button>`)}</div>`
  }
  /* What one filter offers, each with how many it would show: the choices of a list in their own order, firms and universities by
     name, and anything else by how often it is there. What was chosen when it opened comes first and stays there. */
  const NEAR = {
      ahead: ['next 7 days', 'next 14 days', 'next 30 days', 'next 90 days'],
      back: ['last 7 days', 'last 14 days', 'last 30 days'],
    },
    MANY = 80
  function offers(type, L, f) {
    const all = Query.run(D.records, {
        type,
        where: Object.fromEntries(Object.entries(L.where).filter(([k]) => k !== f.name)),
        q: L.q,
        stars: L.stars && S.stars,
        apart: true, // each school that lists an event is offered
      }),
      on = L.where[f.name] || [],
      n = new Map(),
      seen = new Set()
    for (const r of all)
      for (const v of Query.parts(type, f.name, Query.held(r, f.name, D.records), D.records)) {
        const k = v + '|' + Query.lead(r, D.records).id
        if (!seen.has(k)) n.set(v, (n.get(v) || 0) + 1)
        seen.add(k)
      }
    if (f.kind === 'date') {
      const near = /open/i.test(f.name) ? NEAR.back : NEAR.ahead
      return [...near, ...on.filter((v) => v && !near.includes(v) && !Query.SPAN.test(v)), '']
        .map((v) => [v, Query.leads(all.filter((r) => Query.fits(Query.held(r, f.name, D.records), [v])), D.records).length])
        .filter(([v, k]) => v || k || on.includes(v))
    }
    const inList = f.kind === 'list' ? R.schema.lists[f.list] : null,
      rank = (v) => (inList ? R.rank(inList, v) : f.kind === 'ref' ? R.fold(v) : '')
    return [...new Set([...n.keys(), ...on])]
      .map((v) => [v, n.get(v) || 0])
      .sort(([v, i], [w, j]) => !v - !w || (rank(v) < rank(w) ? -1 : rank(v) > rank(w) ? 1 : j - i || (v < w ? -1 : 1)))
  }
  function filterBody(type, L, f) {
    const on = L.where[f.name] || [],
      F = (S.finding = S.finding?.for === S.pop + f.name ? S.finding : { for: S.pop + f.name, text: '', first: [...on] }),
      all = offers(type, L, f),
      words = R.fold(F.text).split(' ').filter(Boolean),
      fit = all.filter(([v]) => words.every((w) => (' ' + R.fold(Query.say(v))).includes(' ' + w))),
      l = [...fit.filter(([v]) => F.first.includes(v)), ...fit.filter(([v]) => !F.first.includes(v))],
      [, from = '', to = ''] = on.map((v) => Query.SPAN.exec(v)).find(Boolean) || [],
      face = (v) => {
        const r = v && f.kind === 'ref' && R.refRecord(f, v, D.records)
        return r ? App.mark(r) : ''
      }
    return html`${all.length > 8 ? html`<label class="searchbox"><span class="sr">Find in ${R.label(f)}</span>${icon('search')}<input type="search" id="${S.pop}-find" data-in="finding" value="${F.text}" placeholder="Find" autocomplete="off"></label>` : ''}
      <div class="checks many">${l.slice(0, MANY).map(([v, n]) => html`<label data-key="o-${v}" class="${on.includes(v) ? 'on' : ''}"><input type="checkbox" data-in="filter" data-f="${f.name}" value="${v}" ${on.includes(v) ? html`checked` : ''}>${face(v)}${App.fit(Query.say(v))}<span class="count">${n.toLocaleString('en-US')}</span></label>`)}${l.length > MANY ? html`<p class="hint">${l.length - MANY} more. Type to find one.</p>` : l.length ? '' : html`<p class="hint">Nothing by that name${onNow(type, L).some((k) => k !== f.name) ? ' with the other filters on' : ''}.</p>`}</div>
      ${f.kind === 'date' ? html`<div class="popset under-line"><div class="span"><label>From<input type="date" data-in="span" data-f="${f.name}" data-end="0" value="${from}"></label><label>To<input type="date" data-in="span" data-f="${f.name}" data-end="1" value="${to}"></label></div></div>` : ''}
      <div class="popfoot"><button class="btn quiet" data-do="unfilter" data-f="${f.name}" aria-disabled="${!on.length}">Clear</button></div>`
  }
  const fieldsOf = (type) => {
    const t = T[type],
      names = [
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
          ['compare', 'Compare seasons', 'columns'],
        ]
      : []),
    ['board', 'Board', 'board'],
    ...(isDate(type) ? [['calendar', 'Calendar', 'calendar']] : []),
    ...(type === 'question' ? [['cards', 'Practice', 'cards']] : []),
  ]
  /* Two rows. In the page's own bar: its name, how many, the season, search, the layout and Add. Under it: the views, the filters
     in use, and three buttons that are always in the same place: Filter, Group and Display. */
  const onNow = (type, L) =>
    Object.keys(L.where).filter((k) => L.where[k].length && !([T[type].seasons, splitOf(type)?.by].includes(k) && L.where[k].length === 1) && !(k === PART && partOf(type, L.where)))
  /* The filters people reach for, each a button of its own under the views. The others are under More. A button keeps its width:
     how many of its values are in use shows where its arrow was. */
  const quickOf = (type) =>
    fieldsOf(type)
      .filter((f) => ![T[type].seasons, splitOf(type)?.by].includes(f.name))
      .slice(0, 6 - (T[type].bunch ? 1 : splitOf(type)?.room || 0))
  function filterBar(type, L) {
    const quick = quickOf(type),
      on = onNow(type, L),
      bunch = T[type].bunch,
      picked = (bunch?.filters || []).flatMap((k) => L.where[k] || []),
      more = on.filter((k) => !quick.some((f) => f.name === k) && !bunch?.filters.includes(k)).length,
      some = (n, cls = '') => (n ? html`<b class="some ${cls}">${n}</b>` : icon('down', 'down ' + cls))
    return html`<div class="filterbar" role="group" aria-label="Filters">${sides(type, L)}${quick.map((f, i) => {
      const n = L.where[f.name]?.length || 0,
        name = R.label(f)
      const one = menu('ff-' + R.fold(f.name).replace(/ /g, '-'), html`<span>${name.replace('Visa sponsorship', 'Sponsorship')}</span>${some(n)}`, () => filterBody(type, L, f), {
        cls: n ? 'on' : '',
        label: n ? `${name}: ${saying(L, f.name)}` : name,
      })
      return bunch && i === quick.findIndex((f) => f.name === 'School') ? [one, menu('ff-bunch', html`<span>${bunch.name}</span>${some(picked.length)}`, () => bunchBody(type, L), { cls: picked.length ? 'on' : '', label: picked.length ? `${bunch.name}: ${picked.join(', ')}` : bunch.name })] : one
    })}${menu('f-more', html`<span class="wide-only">More</span><span class="narrow-only">Filters</span>${some(more, 'wide-only')}${some(on.length, 'narrow-only')}`, () => filterMenu(type, L), { cls: `moref ${more ? 'on' : ''} ${on.length ? 'any' : ''}`, label: more ? `More filters, ${more} in use` : 'More filters' })}${on.length || L.q || L.stars ? html`<button class="btn quiet" data-do="clear">Clear all</button>` : ''}</div>`
  }
  let typing
  const saying = (L, k) => L.where[k].map(Query.say).join(', ')
  /* Several short lists in one menu: the kinds of school that events, clubs and dates can be narrowed to. */
  const bunchBody = (type, L) => {
    const l = T[type].bunch.filters.map((n) => Query.column(type, n))
    return html`<div class="bunch"><div>${l.map((f) => {
      const on = L.where[f.name] || []
      return html`<fieldset data-key="b-${f.name}"><legend class="poptitle">${R.label(f)}</legend><div class="checks">${offers(type, L, f).filter(([v]) => v || on.includes(v)).map(([v, n]) => html`<label data-key="o-${v}" class="${on.includes(v) ? 'on' : ''}"><input type="checkbox" data-in="filter" data-f="${f.name}" value="${v}" ${on.includes(v) ? html`checked` : ''}>${App.fit(Query.say(v))}<span class="count">${n.toLocaleString('en-US')}</span></label>`)}</div></fieldset>`
    })}</div></div><div class="popfoot"><button class="btn quiet" data-do="unbunch" aria-disabled="${!l.some((f) => L.where[f.name]?.length)}">Clear</button></div>`
  }
  function filterMenu(type, L) {
    const f = Query.column(type, S.ff || ''),
      on = onNow(type, L)
    if (S.ff === 'words')
      return html`<button class="line back-line" data-do="filterfield" data-f="">${icon('left')}<b>Describe a list</b></button>${words(type)}`
    if (S.ff === 'bunch')
      return html`<button class="line back-line" data-do="filterfield" data-f="">${icon('left')}<b>${T[type].bunch.name}</b></button>${bunchBody(type, L)}`
    if (f)
      return html`<button class="line back-line" data-do="filterfield" data-f="">${icon('left')}<b>${R.label(f)}</b></button>${filterBody(type, L, f)}`
    const quick = quickOf(type)
    const all = [...fieldsOf(type).filter((f) => ![T[type].seasons, splitOf(type)?.by].includes(f.name)), ...on.map((k) => Query.column(type, k)).filter((f) => f && !T[type].bunch?.filters.includes(f.name))] // one that a view uses is here too, so it can be taken off
    return html`<div class="checks">${T[type].bunch ? html`<button class="line quick" data-do="filterfield" data-f="bunch">${icon('school')}${T[type].bunch.name}${((n) => (n ? html`<span class="count">${n}</span>` : ''))(T[type].bunch.filters.flatMap((k) => L.where[k] || []).length)}${icon('right')}</button>` : ''}${all
      .filter((f, i) => all.findIndex((x) => x.name === f.name) === i)
      .map(
        (f) =>
          html`<button class="line ${quick.some((q) => q.name === f.name) ? 'quick' : ''}" data-do="filterfield" data-f="${f.name}">${App.fieldIcon(f)}${R.label(f)}${L.where[f.name]?.length ? html`<span class="count">${L.where[f.name].length}</span>` : ''}${icon('right')}</button>`,
      )}</div>${Data.can.ask ? html`<div class="checks under-line"><button class="line" data-do="filterfield" data-f="words">${icon('ask')}Describe a list in words${icon('right')}</button></div>` : ''}${on.length ? html`<div class="checks under-line"><button class="line" data-do="clear">${icon('close')}Clear all filters</button></div>` : ''}`
  }
  function groupMenu(type, L, groups) {
    const some = groups.length > 1
    return html`${some ? html`<div class="checks"><b class="poptitle">Go to</b>${groups.map((g) => html`<button class="line" data-do="jump" data-g="${g.key}">${g.label}<span class="count">${g.rows.length.toLocaleString('en-US')}</span></button>`)}</div>` : ''}
      <div class="checks ${some ? 'under-line' : ''}"><b class="poptitle">Group by</b>${Groups.choices(type).map((f) => html`<button class="line ${L.by === f.name ? 'on' : ''}" data-do="by" data-f="${f.name}">${App.fieldIcon(f)}${R.label(f)}</button>`)}<button class="line ${L.by ? '' : 'on'}" data-do="by" data-f="">${icon('table')}Nothing</button></div>`
  }
  function displayMenu(type, L) {
    const t = T[type],
      sorts = [...new Set([...t.columns, t.title])].map((n) => Query.column(type, n)).filter(Boolean),
      f = Query.column(type, L.sort || '')
    return html`<div class="popset"><label for="sortby">Sort by</label><div><select id="sortby" data-in="sortby">${L.sort ? '' : html`<option value="" selected>As saved</option>`}${sorts.map((x) => html`<option value="${x.name}" ${L.sort === x.name ? html`selected` : ''}>${R.label(x)}</option>`)}</select><button class="btn" data-do="turnsort" aria-disabled="${!f}">${f?.kind === 'date' ? (L.dir > 0 ? 'Earliest first' : 'Latest first') : f?.kind === 'count' ? (L.dir > 0 ? 'Fewest first' : 'Most first') : L.dir > 0 ? 'A to Z' : 'Z to A'}</button></div></div>
      <div class="checks under-line"><b class="poptitle">Columns</b>${allCols(type)
        .filter((n) => n !== t.title)
        .map((n) => Query.column(type, n))
        .map(
          (f) =>
            html`<label class="${L.cols.includes(f.name) ? 'on' : ''}"><input type="checkbox" data-in="col" value="${f.name}" ${L.cols.includes(f.name) ? html`checked` : ''}>${R.label(f)}</label>`,
        )}</div>`
  }
  /* What was being looked for in a menu is forgotten with it. */
  const popped = () => {
    if (S.pop !== 'f-more') S.ff = ''
    if (!/^f+-/.test(S.pop || '')) S.finding = null
  }
  App.popped.push(popped)
  function tools(type, L, groups, total) {
    popped()
    for (const k in L.where) L.where[k] = [...new Set(Query.meant(type, k, L.where[k], D.records))] // written as the menus write it
    const by = Query.column(type, L.by || '')
    return html`<div class="viewbar">${views(type, L, total)}
      <div class="tools">
      ${L.look === 'table' ? menu('by', html`${icon('group')}<span class="word">${by ? html`Group by <b>${R.label(by)}</b>` : 'Group'}</span>`, () => groupMenu(type, L, groups), { cls: 'quiet', label: `Group by ${by ? R.label(by) : 'nothing'}` }) : ''}
      ${L.look === 'table' ? menu('display', html`${icon('options')}<span class="word">Display</span>`, () => displayMenu(type, L), { cls: 'quiet', label: 'Display: sort and columns' }) : ''}
      ${['table', 'tracker'].includes(L.look) ? App.foldAll() : ''}</div></div>${filterBar(type, L)}`
  }
  const allCols = (type) => {
    const t = T[type]
    return [
      ...new Set([
        ...(t.listed || t.columns),
        ...t.columns,
        ...(t.worked || []).map((w) => w.name),
        ...t.fields.filter((f) => f.kind !== 'long').map((f) => f.name),
      ]),
    ].filter((n) => Query.column(type, n))
  }

  /* The arrow of the sorted column takes the place of its icon, so the heading stays as wide. */
  function head(type, L, f) {
    const on = L.sort === f.name
    return html`<th scope="col" class="${f.name === T[type].title ? 'title' : isNumber(f) ? 'num' : ''}" aria-sort="${on ? (L.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button data-do="sort" data-f="${f.name}">${on ? icon('down', L.dir > 0 ? 'up' : '') : App.fieldIcon(f)}<span class="lbl" title="${R.label(f)}">${(T[type].each && HEAD[f.name]) || R.label(f)}</span></button></th>`
  }
  /* A column is as wide as its kind of field needs, with room for the pencil, whatever is in it now, so sorting and filtering never move it. In less
     room all of them get narrower together, each down to its least, so a table never scrolls sideways. The name takes what is left. A row is one line
     high: see .grid in css/app.css. */
  const NAME = { firm: 224, school: 224, search: 224, headhunter: 224, client: 224, timing: 460, program: 250 },
    WIDE = { date: 168, count: 96, year: 96, ref: 184, domain: 176, link: 200 },
    LEAST = { date: 126, count: 88, year: 64, ref: 112 }
  const isNumber = (f) => f.kind === 'count' || !!f.number
  const COMPACT = { 'Opened on': [112, 102], Deadline: [124, 114], 'Opened last year': [104, 96], Location: [152, 122], 'Visa sponsorship': [156, 134] },
    HEAD = { 'Opened last year': 'Last year', 'Visa sponsorship': 'Sponsorship' }
  const widthOf = (type, f) => {
    if (f.name === T[type].each) return [212, 166] // the name that each row goes by
    if (type === 'program' && COMPACT[f.name]) return COMPACT[f.name]
    const longest = f.kind === 'list' ? Math.max(...R.schema.lists[f.list].map((v) => v.length)) : 0,
      body = f.many ? 250 : f.kind === 'list' ? Math.min(228, longest * 7 + 64) : WIDE[f.number ? 'count' : f.kind] || 160
    const ideal = Math.ceil(Math.max(body, R.label(f).length * 6.9 + 44)) // its whole heading, with the icon
    return [ideal, Math.min(ideal, f.many ? 216 : f.kind === 'list' ? Math.min(136, longest * 7 + 54) : LEAST[f.number ? 'count' : f.kind] || 96)]
  }
  /* The columns of any table: a number is a width that never changes, a pair is [what it needs, its least], and 0 is the one column that
     takes the rest. `cqw` is the room the table has (see .tablewrap and .boxed-grid). */
  App.columns = (widths, name = 320) => {
    const still = widths.reduce((n, w) => n + (+w || 0), 0),
      l = widths.map((w) => (Array.isArray(w) ? w : w ? null : [name, Math.round(name * 0.6)])),
      sum = (i) => l.reduce((n, w) => n + (w?.[i] || 0), 0),
      [most, least] = [sum(0), sum(1)],
      room = `(100cqw - ${still}px)`,
      share = (n, of) => (n / (of || 1)).toFixed(4)
    return {
      cols: html`<colgroup>${widths.map((w, i) => (!w ? html`<col>` : !l[i] ? html`<col style="width:${w}px">` : html`<col style="width:calc(min(${w[1]}px, ${room} * ${share(w[1], least)}) + clamp(0px, (${room} - ${least}px) * ${share(w[0] - w[1], most - least)}, ${w[0] - w[1]}px))">`))}</colgroup>`,
    }
  }
  const columns = (type, cols, first) =>
    App.columns([...first, ...cols.map((f) => (f.name === (cols.some((c) => c.name === T[type].title) ? T[type].title : cols[0].name) ? 0 : widthOf(type, f)))], NAME[type])
  const an = (t) => (t.one === 'material' ? 'material' : (/^[aeio]/.test(t.one) ? 'an ' : 'a ') + t.one)
  /* Several places in one cell: the first, then how many more. All of them show when it is pointed at. */
  App.several = (v) => {
    const l = String(v).split(/;\s*/)
    return l.length < 3
      ? fit(l.join('; '))
      : html`<span class="fit" title="${v}">${l[0]} and ${l.length - 1} more</span>`
  }
  /* Two lines of any text, the whole of it when pointed at. */
  const fit = (App.fit = (v) => html`<span class="fit" title="${v}">${v}</span>`)
  /* A firm or university inside a row: its mark and name, and the way to it. */
  App.chip = (f, v) => {
    const to = R.refRecord(f, v, D.records),
      tag = (x) => new Kit.Safe(x)
    return html`<${tag(to ? `a href="#${to.id}" data-do="open" data-id="${to.id}"` : 'span')} class="refchip">${to ? App.mark(to) : ''}${fit(to ? R.titleOf(to) : v)}</${tag(to ? 'a' : 'span')}>`
  }
  /* Whose event it is when that is more than one school: "Open" or "Multiple", which opens to the schools that list it. */
  App.reach = (r, where) => {
    const x = Query.reach(r, D.records),
      id = `at-${where}-${r.id}`,
      n = x?.at.length
    if (!x) return ''
    return html`<span class="popwrap reach" data-key="pop-${id}"><button id="${id}" class="refchip" data-do="pop" aria-haspopup="true" aria-expanded="${S.pop === id}"><b>${x.say}</b>${n > 1 ? html`<span class="count">${n}<span class="sr"> ${x.field === 'School' ? 'schools' : 'headhunters'}</span></span>` : ''}${icon('down')}</button>${S.pop === id ? html`<div class="pop cellpop reachpop" id="${id}-pop" popover="manual"><b class="poptitle">${x.say === 'Open' ? 'Any college. ' : ''}${x.field !== 'School' ? `${n} headhunters` : r.type !== 'event' ? `For ${n} schools` : x.named ? `For ${n} colleges` : n > 1 ? `Listed by ${n} schools` : x.say === 'Open' ? 'Run by' : 'Some colleges. Run by'}</b><div class="checks">${x.at.map(({ name }) => {
      const to = R.refRecord(R.fieldOf(r.type, x.field), name, D.records)
      return to ? html`<a class="line" href="#${to.id}" data-do="open" data-id="${to.id}">${App.mark(to)}${fit(R.titleOf(to))}</a>` : html`<span class="line">${App.mono(name)}${fit(name)}</span>`
    })}</div></div>` : ''}</span>`
  }
  /* What several programs of a firm say between them, in the cell of one column. What only some of them say is counted, so that it never reads
     as true of all. */
  const places = (type, rows) => {
    const l = [...new Set(rows.flatMap((r) => Query.parts(type, 'Location', r.values.Location || '', D.records)))].filter(Boolean)
    return l.length > 1 ? html`<span class="fit" title="${l.join('; ')}">${l.length} locations</span>` : l.length ? fit(l[0]) : ''
  }
  /* The days of a program in the color of where it stands: green while it is open, blue in its first week, amber in its last, red once it is
     closed. Its tag says the same in words where there is no day, and to whoever points at it. */
  const short = (d) => Kit.day(d).replace(/, 20(\d\d)$/, ' ’$1') // this year's days go without their year
  function dated(f, r) {
    if (r.type !== 'program') return ''
    if (f.name === 'Location') return places(r.type, [r])
    const day = Query.held(r, f.name, D.records),
      tag = (tone, says, small = '') => html`<span class="pill stamp ${tone}" title="${[day && Kit.written(day), small].filter(Boolean).join(', ')}">${says}<span class="sr">${small && ', ' + small}</span></span>`,
      open = App.isOpen(r),
      shut = r.values.Status === 'Closed' || (r.values.Status === 'Opened' && !open)
    if (f.name === 'Opened last year') return day ? html`<span title="${Kit.written(day)}">${short(day)}</span>` : ''
    if (f.name === 'Opened on') {
      if (shut) return tag('shut', day ? short(day) : 'Closed', day ? 'closed since' : '')
      if (open) return tag(day && Kit.between(day, Kit.today()) <= 7 ? 'fresh' : 'open', day ? short(day) : 'Open', day ? 'open' : '')
      return ['Expected', 'Estimated'].includes(r.values.Status) ? tag('soon', day ? short(day) : r.values.Status, r.values['Expected window'] || 'not open yet') : ''
    }
    if (f.name === 'Deadline' && !day && App.mayClose(r)) {
      const says = `May close ${Kit.day(App.mayClose(r))} needs your yes`
      return html`<a class="pill stamp soon" href="#updates" title="${says}">${short(App.mayClose(r))}?<span class="sr"> ${says}</span></a>`
    }
    if (f.name === 'Deadline' && day) {
      const left = Kit.between(Kit.today(), day)
      return shut || left < 0 ? tag('shut', short(day), 'closed') : open ? tag(left <= 7 ? 'late' : 'open', short(day), Kit.away(day)) : ''
    }
    return ''
  }
  const STANDS = ['Opened', 'Expected', 'Estimated', 'Not known', 'Closed']
  function ofAll(type, f, rows, main, sort) {
    const all = new Map(rows.map((r) => [r, Query.held(r, f.name, D.records)])),
      say = (r) => all.get(r),
      has = rows.filter(say)
    if (f.kind === 'date') {
      /* The next one to close. Any other day is that of the program named beside it, unless the list is sorted by it. */
      const next = f.name === 'Deadline' && (rows.filter((r) => App.isOpen(r) && say(r) >= Kit.today()).sort((a, b) => (say(a) < say(b) ? -1 : 1))[0] || rows.find((r) => App.mayClose(r))),
        r = next || (sort === f.name ? rows[0] : main)
      return dated(f, r) || (say(r) ? cell(type, f, r) : '')
    }
    if (!has.length) return ''
    const l = [...new Set(has.map(say))]
    if (f.name === 'Location') return places(type, has)
    const top = f.name === 'Status' ? l.sort((a, b) => STANDS.indexOf(a) - STANDS.indexOf(b))[0] : l.length === 1 && l[0]
    if (!top) return html`<span class="none" title="${l.join('; ')}">Varies</span>`
    const n = has.filter((r) => say(r) === top)
    return html`<span class="share">${cell(type, f, n[0])}${n.length < rows.length ? html`<small title="${n.length} of ${rows.length} programs say so">${n.length}/${rows.length}</small>` : ''}</span>`
  }
  /* Whether a program sponsors visas. What only its firm says in general is marked, and silence is told apart from what nobody has read. */
  App.visaFrom = (s) => (s.by === 'firm' ? `What ${R.titleOf(s.firm)} says in general.` : `What ${s.n} other postings of ${R.titleOf(s.firm)} say.`) + ' For this program nothing was found.'
  App.visa = (r) => {
    const s = R.sponsors(r, D.records)
    if (!s.value) return html`<span class="none" title="No posting read yet" aria-label="Not known yet">–</span>`
    return s.firm
      ? html`<span class="share" title="${App.visaFrom(s)}">${fit(s.value)}<small>firm</small></span>`
      : html`<span class="${s.by === 'silence' ? 'silent' : 'fit'}" title="${s.by === 'silence' ? 'The posting says nothing about visas' : s.value}">${s.value}</span>`
  }
  /* One cell: a firm or school as its mark and name, a choice as a colored tag, a number to the right, a dash for nothing. */
  const shown = (text) => text.split(', closes ')[0] // the closing day has a column of its own
  function cell(type, f, r, v = Query.text(r, f.name, D.records)) {
    if (type === 'program' && f.name === 'Visa sponsorship') return App.visa(r)
    if (!v && f.name === 'Deadline' && App.mayClose(r)) return App.mayCloseNote(r)
    /* What is known of a day that nobody gives: a month, or a term. */
    if (!v && f.name === 'Date' && r.values.Period && r.values.Period !== 'Undated') return fit(/^\d{4}-\d\d$/.test(r.values.Period) ? Kit.show(r.values.Period + '-01', { month: 'short', year: 'numeric' }) : r.values.Period)
    if (!v) return html`<span class="none" aria-label="Nothing saved">–</span>`
    if (Query.several(r, f.name, D.records)) return App.reach(r, 'list')
    if (f.kind === 'ref') return App.chip(f, v)
    if (f.many) {
      const l = R.parts(f, Query.held(r, f.name, D.records)),
        tag = (x) => html`<span class="pill h${Groups.tint(f, x)}" title="${l.join(', ')}">${x}</span>`
      return l.length > 1 ? html`<span class="tags">${l.map(tag)}</span>` : tag(l[0])
    }
    if (T[type].tags?.includes(f.name)) return html`<span class="pill h${Groups.tint(f, v)}" title="${v}">${v}</span>`
    if (f.kind === 'date') {
      const d = Query.held(r, f.name, D.records),
        n = f.name === 'Deadline' && r.values.Status === 'Opened' ? Kit.between(Kit.today(), d) : 99
      return Kit.isDay(d)
        ? html`<span class="when ${n >= 0 && n <= 7 ? 'hot' : ''}" title="${Kit.written(d)}, ${Kit.show(d, { weekday: 'long' })}">${Kit.written(d)} <small>${Kit.show(d, { weekday: 'short' })}</small></span>`
        : v
    }
    if (isNumber(f)) return v === '0' ? html`<span class="none">0</span>` : html`<b>${v}</b>`
    return f.worked ? fit(shown(v)) : f.kind === 'text' ? App.several(v) : f.kind === 'list' && f.name !== 'Status' ? fit(v) : value(type, f, v, r)
  }
  /* The heading of a group says it already, so its rows do not say it again. A date's heading is only its week or month. */
  const headed = (f, L) => f.name === L.by && ['ref', 'list'].includes(f.kind)
  /* The table that stands on the page, for a press that changes one part of it: see drawCell, drawTicks and drawFold. */
  let grid = null
  function table(type, L, groups, nothing) {
    const t = T[type],
      cols = [...(L.cols.includes(t.title) ? [] : [t.title]), ...L.cols]
        .map((n) => Query.column(type, n))
        .filter((f) => f && !headed(f, L)),
      stands = eachOf(type, L), // programs under their firm
      span = cols.length + 1,
      left = groups.reduce((n, g) => n + (g.shut ? 0 : g.n - g.shown.length), 0),
      W = columns(type, cols, [D.readOnly ? 44 : 76]) // the star, and a box to choose the row
    let chosen = new Set(L.chosen)
    /* What holds a box, by the key of its row, group or list. */
    const ticks = new Map(),
      tick = (key, draw) => (ticks.set(key, draw), draw())
    /* A box that picks many rows at once: checked when all of them are, a dash when some are. */
    const pick = (attrs, rows, words) => {
      if (D.readOnly) return ''
      const n = rows.filter((r) => chosen.has(r.id)).length
      return html`<label class="pickbox"><input type="checkbox" ${attrs} class="${n && n < rows.length ? 'some' : ''}" ${n && n === rows.length ? html`checked` : ''}><span class="sr">${words}${n && n < rows.length ? `, ${n} of ${rows.length} are chosen` : ''}</span></label>`
    }
    const every = groups.flatMap((g) => g.rows),
      pickGroup = (key, name, rows) => (rows.length ? pick(html`data-in="choosegroup" data-key="${key}"`, rows, `Choose ${rows.length === 1 ? 'the one' : `all ${rows.length.toLocaleString('en-US')}`} in ${name}`) : D.readOnly ? '' : html`<span class="pickbox"></span>`)
    const inside = (r, f, at, text) =>
      html`${S.cell?.id === r.id && S.cell.f === f.name && S.cell.at === at && S.cell.in !== 'record' && S.edit ? html`<div class="pop cellpop" popover="manual" data-key="cellpop">${App.editor(r, f)}</div>` : ''}${(stands && dated(f, r)) || cell(type, f, r, text)}${f.fixed || (stands && f.name.startsWith('Opened')) || D.readOnly || (r.over && f.name === 'Status') ? '' : html`<button class="incell" data-do="cell" data-id="${r.id}" data-f="${f.name}" data-at="${at}" data-tip="${r.values[f.name] ? 'Change' : 'Add'}" aria-label="${r.values[f.name] ? 'Change' : 'Add'} ${R.label(f)} of ${R.titleOf(r)}">${icon(r.values[f.name] ? 'edit' : 'plus')}</button>`}`
    const field = (r, f, at) => {
      const text = Query.text(r, f.name, D.records) // asked once: some are worked out from many records
      return html`<td data-l="${R.label(f)}" class="${isNumber(f) ? 'num' : ''} ${(f.name === 'Visa sponsorship' ? Query.held(r, f.name, D.records) : text) ? (f.kind === 'date' || shown(text).length < 24 ? 'term' : '') : f.name === 'Deadline' && App.mayClose(r) ? 'term' : 'blankcell'}">${inside(r, f, at, text)}</td>`
    }
    /* `here` is the first word of the class of a row and `chosen` the last, for what sets only that. */
    const line = (r, under, at) =>
      html`<tr data-key="tr-${r.id}" data-of="${r.id}" class="${S.peek === r.id ? 'here' : ''} ${under === true ? 'child' : under ? 'sole' : ''} ${chosen.has(r.id) ? 'chosen' : ''}"><td class="tick">${tick('tr-' + r.id, () => html`${D.readOnly ? '' : html`<label><input type="checkbox" data-in="choose" value="${r.id}" ${chosen.has(r.id) ? html`checked` : ''}><span class="sr">Choose ${R.titleOf(r)}</span></label>`}${App.star(r)}`)}</td>${cols.map(
        (f) =>
          f.name === t.title
            ? html`<td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${!['club', 'client', 'headhunter'].includes(type) && t.parent && L.cols.includes(t.parent) && cols.some((c) => c.name === t.parent) ? '' : App.mark(r)}${App.fit(App.titled(r))}${App.tags(L, [r])}</a>${App.lock(r)}</td>`
            : under === true && f.name === t.each
            ? html`<td class="blankcell"></td>`
            : field(r, f, at),
      )}</tr>`
    /* A firm with several programs: what is true of them, and the way down to each. A firm with one shows that one. */
    const unit = (u, at) => {
      if (u.rows.length < 2) return line(u.rows[0], stands && 'sole', at)
      const f = R.refRecord(R.fieldOf(type, t.each), u.firm, D.records),
        name = f ? R.titleOf(f) : u.firm,
        open = opened(L, u),
        many = plural(u.rows.length, t.one, R.many(t)),
        face = cols[0].name === t.each ? t.each : t.title,
        on = u.rows.every((r) => chosen.has(r.id)),
        down = (x) => html`<button class="firmrow" data-do="bank" data-id="${u.id}" data-on="${open}" aria-expanded="${open}">${x}</button>`,
        who = html`${f ? App.mark(f) : App.mono(name)}${App.fit(name)}`,
        main = App.mainOf(u.rows),
        n = html`${App.fit(R.titleOf(main))}${App.tags(L, u.rows)}<span class="count">${u.rows.length}<span class="sr"> programs</span></span>${icon('down', open ? 'up' : '')}`
      return [
        html`<tr data-key="tb-${u.id}" data-of="${open ? '' : u.rows.map((r) => r.id).join(' ')}" class="${!open && u.rows.some((r) => r.id === S.peek) ? 'here' : ''} firmline ${on ? 'chosen' : ''}"><td class="tick">${tick('tb-' + u.id, () => html`${pick(html`data-in="choosebank" data-ids="${JSON.stringify(u.rows.map((r) => r.id))}"`, u.rows, `Choose the ${many} at ${name}`)}${f ? App.star(f) : ''}`)}</td>${cols.map((c) =>
          c.name === t.each
            ? html`<td data-l="${R.label(c)}" class="term">${down(who)}${f ? html`<a class="incell" href="#${f.id}" data-do="open" data-id="${f.id}" data-tip="Open" aria-label="Open ${name}">${icon('open')}</a>` : ''}</td>`
            : c.name === t.title
              ? html`<td class="title">${down(face === t.title && !cols.some((x) => x.name === t.each) ? html`${who}${n}` : n)}</td>`
              : ((x) => html`<td data-l="${R.label(c)}" class="${isNumber(c) ? 'num' : ''} ${x ? 'term' : 'blankcell'}">${x || html`<span class="none" aria-label="Nothing saved">–</span>`}</td>`)(ofAll(type, c, u.rows, main, L.sort)),
        )}</tr>`,
        ...(open ? u.rows.map((r) => line(r, true, at)) : []),
      ]
    }
    /* The rest of a group's firms, behind one line at its end. */
    const others = (g) => {
      const id = [type, L.by, 'rest', g.key].join('|'),
        open = OPENED[id] ?? !!(L.q || L.where.Firm?.length),
        season = L.where[t.seasons]?.length === 1 ? ` for ${L.where[t.seasons][0].toLowerCase()}` : '',
        what = { 'Discovery program': 'discovery program', 'Full-time': 'full-time job' }[partOf(type, L.where)] || 'internship',
        n = g.rest.length
      return [
        html`<tr class="more rest" data-key="rest-${g.key}"><td colspan="${span}"><button class="btn quiet" data-do="bank" data-id="${id}" data-on="${open}" aria-expanded="${open}">${icon('down', open ? 'up' : '')}${n.toLocaleString('en-US')} ${g.rows.length ? 'more ' : ''}${n === 1 ? 'firm' : 'firms'} with no ${what} found${season}</button></td></tr>`,
        ...(open
          ? g.rest.map((f) => {
              const page = f.values['Early careers page'],
                sought = D.gaps?.looked?.[f.values.Firm],
                its = Query.parts(f.type, L.by, Query.held(f, L.by, D.records), D.records).length > 1 ? Query.run(D.records, { type, where: { ...L.where, 'Firm group': [], 'Firm type': [], [t.each]: [R.titleOf(f)] } }) : [], // what it has in its other groups
                had = its.length ? `${its.length === 1 ? 'one' : its.length}, for ${[...new Set(its.flatMap((r) => Query.parts(type, L.by, Query.held(r, L.by, D.records), D.records)))].join(' and ').toLowerCase()}` : R.worksOut('firm', 'Recruiting for') ? Query.text(f, 'Recruiting for', D.records) : ''
              return html`<tr class="${S.peek === f.id ? 'here' : ''} restline" data-key="none-${f.id}" data-of="${f.id}"><td class="tick">${App.star(f)}</td><td class="title" colspan="${span - 1}"><div class="restrow"><a href="#${f.id}" data-do="open" data-id="${f.id}">${App.mark(f)}${App.fit(R.titleOf(f))}</a><small>${had ? `Has ${had}` : sought ? html`<span title="Looked up ${Kit.day(sought.day)}">${sought.why}</span>` : ''}</small>${page ? html`<a class="link" href="${page}" target="_blank" rel="noopener noreferrer">Careers page${icon('out')}</a>` : ''}</div></td></tr>`
            })
          : []),
      ]
    }
    let room = App.room,
      later = 0
    const part = (g) => {
      const tall = (l) => l.reduce((n, u) => n + (u.rows.length > 1 && opened(L, u) ? u.rows.length : 0) + 1, g.rest.length && !g.shut && g.shown.length === g.n ? 1 : 0)
      if (g.here && room <= 0) {
        later += tall(g.shown) + !!g.label
        if (g.label) App.foldHead(g.id, '') // "Collapse all" counts it already
        return ''
      }
      const shown = g.shown.slice(0, Math.max(0, room))
      room -= tall(g.shown) + 1
      if (shown.length < g.shown.length) later += tall(g.shown.slice(shown.length))
      const of = g.ref && R.refRecord(Query.column(type, L.by), g.key, D.records),
        name =
          g.label &&
          App.foldHead(
            g.id,
            html`${g.ref ? html`${of ? App.mark(of) : ''}<b>${of ? R.titleOf(of) : g.label}</b>` : html`<b class="pill h${g.tint}">${g.label}</b>`}<small>${howMany(type, L, g.key, g.rows, g.n, g.rest.length)}</small>`,
          ) // "Collapse all" folds the groups further down too
      if (!g.here) return ''
      return html`${g.label ? html`<tr class="grouphead"><td colspan="${span}">${tick('g-' + g.key, () => html`${pickGroup(g.key, of ? R.titleOf(of) : g.label, g.rows)}${name}`)}</td></tr>` : ''}${shown.map((u) => unit(u, String(g.key)))}${g.rest.length && !g.shut && shown.length === g.n ? others(g) : ''}`
    }
    grid = { type, L, groups, inside, part, ticks, chose: () => (chosen = new Set(L.chosen)) }
    const bodies = groups.map((g) => {
      const its = part(g)
      return g.here ? html`<tbody data-key="g-${g.key}" data-g="${g.key}">${its}</tbody>` : ''
    })
    room = Infinity // whatever draws a part from now on draws all of it
    if (later) App.rest = () => Kit.draw(document.querySelector('#main > .list > .body'), table(type, L, groups, nothing))
    return html`<div class="tablewrap" tabindex="0" role="region" aria-label="${t.menu}"><table class="grid">${W.cols}<thead><tr><th class="tick">${tick('list-' + type, () => pick(html`data-in="chooseall"`, every, `Choose every ${t.one} in the list`))}</th>${cols.map((f) => head(type, L, f))}</tr></thead>
      ${bodies}
      ${later ? html`<tbody data-key="later"><tr style="height:${later * 40}px"></tr></tbody>` : ''}${nothing ? html`<tbody><tr class="grouphead"><td colspan="${span}">${nothing}</td></tr></tbody>` : ''}
      ${left ? html`<tbody class="ends" data-key="more"><tr class="more"><td colspan="${span}"><button class="btn quiet" data-do="moreof">Show ${Math.min(PAGE, left)} more of ${left.toLocaleString('en-US')}</button></td></tr></tbody>` : ''}
      <tfoot>${D.readOnly ? '' : html`<tr><td colspan="${span}"><button class="btn quiet" data-do="addtype" data-type="${type}">${icon('plus')}Add ${an(t)}</button></td></tr>`}</tfoot></table></div>`
  }
  const all = (q) => [...document.querySelectorAll('#main ' + q)],
    alone = () => grid && grid.type === S.at.arg && grid.L === S.lists[grid.type] && App.alone()
  /* The editor of a cell shows nowhere but in its cell: that one is drawn, and the one where another was open. */
  App.drawCell = () => {
    const c = S.cell,
      to = c ? all(`[data-do=cell][data-id="${CSS.escape(c.id)}"][data-f="${CSS.escape(c.f)}"][data-at="${CSS.escape(c.at)}"]`) : [],
      cells = new Set([...all('.cellpop'), ...to].map((e) => e.parentElement))
    if (!alone() || (c && !to.length) || document.querySelector('#peek .cellpop') || ![...cells].every((e) => e.lastElementChild.matches('[data-do=cell]'))) return render()
    for (const e of cells) {
      const { id, f, at } = e.lastElementChild.dataset
      Kit.draw(e, grid.inside(App.rec(id), Query.column(grid.type, f), at))
    }
    App.settle()
  }
  /* What is chosen shows in the boxes, on their rows and in the bar under the table. */
  function drawTicks() {
    if (!alone()) return render()
    grid.chose()
    for (const e of all('.grid [data-in^=choose]')) {
      const box = e.closest('td, th'),
        row = box.closest('tr[data-of]')
      Kit.draw(box, grid.ticks.get(box.closest('[data-key]').dataset.key)())
      if (row) row.className = row.className.replace(/ (chosen)?$/, e.checked ? ' chosen' : ' ')
    }
    const body = document.querySelector('#main > .list > .body')
    Kit.draw(body.parentElement, bulk(grid.type, grid.L), body.nextSibling)
    App.settle()
  }
  /* A group that folds changes itself and the button for all of them, as long as every row of the others is drawn before and after. Where
     the table shows only its first rows, the groups under it get more or fewer: true only when it was drawn here. */
  function drawFold(id) {
    const g = alone() && grid.groups.find((g) => g.id === id),
      shut = App.isShut(id),
      room = g && grid.L.most - grid.groups.reduce((n, x) => n + (x === g ? 0 : x.shown.length), 0)
    if (!g || !grid.groups.every((x) => x.here && (x.shut || x.shown.length === x.n)) || (!shut && g.n >= room)) return false
    Object.assign(g, { shut, shown: shut ? [] : g.all })
    Kit.draw(all('tbody').find((e) => e.dataset.g === String(g.key)), grid.part(g))
    const button = document.querySelector('#main .tools .foldall')
    Kit.draw(button.parentElement, App.foldAll(), button)
    App.settle()
    return true
  }
  /* A plain table of some records, for a record's own page and the shortlist: the same cells, without the tools. */
  App.grid = (type, rows, by, { skip, stars } = {}) => {
    const t = T[type],
      bare = skip?.includes(t.title) && t.parent, // under the record that its title names, it goes by the other one
      cols = [...(bare ? [] : [t.title]), ...t.columns.filter((n) => n !== t.title && !skip?.includes(n))]
        .map((n) => Query.column(type, n))
        .filter(Boolean),
      W = columns(type, cols, stars ? [44] : [])
    return html`<div class="boxed-grid"><table class="grid">${W.cols}<thead><tr>${stars ? html`<th class="tick"><span class="sr">Star</span></th>` : ''}${cols.map((f) => html`<th scope="col" class="${f.name === (bare || t.title) ? 'title' : isNumber(f) ? 'num' : ''}"><span>${App.fieldIcon(f)}<span class="lbl" title="${R.label(f)}">${R.label(f)}</span></span></th>`)}</tr></thead>${Groups.make(type, by, rows, D.records).map((g) => html`<tbody data-g="${g.key ?? ''}">${g.label ? html`<tr class="grouphead"><td colspan="${cols.length + !!stars}">${App.foldHead(['grid', type, g.key].join('|'), html`<b class="pill h${g.tint ?? 6}">${g.label}</b><small>${plural(g.rows.length, t.one, R.many(t))}</small>`)}</td></tr>` : ''}${(g.label && App.isShut(['grid', type, g.key].join('|')) ? [] : g.rows).map((r) => html`<tr data-key="gr-${r.id}" class="${S.peek === r.id ? 'here' : ''}">${stars ? html`<td class="tick">${App.star(r)}</td>` : ''}${cols.map((f) => (f.name === (bare || t.title) && bare ? html`<td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${r.values[bare] ? html`${App.markOf(f.to, r.values[bare])}${App.fit(r.values[bare])}` : App.fit(r.values['Club or channel'] || 'No university')}</a></td>` : f.name === t.title ? html`<td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${t.parent && skip?.includes(t.parent) ? '' : App.mark(r)}${App.fit(R.titleOf(r))}${App.jobTag([r])}${App.sideTag([r])}</a>${App.lock(r)}</td>` : html`<td data-l="${R.label(f)}" class="${isNumber(f) ? 'num' : ''} ${Query.text(r, f.name, D.records) ? (f.kind === 'date' || shown(Query.text(r, f.name, D.records)).length < 24 ? 'term' : '') : f.name === 'Deadline' && App.mayClose(r) ? 'term' : 'blankcell'}">${cell(type, f, r)}</td>`))}</tr>`)}</tbody>`)}</table></div>`
  }
  function board(type, L, rows) {
    const t = T[type],
      groups = t.fields.filter((f) => f.kind === 'list'),
      g = R.fieldOf(type, L.group) || groups[0],
      opts = R.schema.lists[g.list],
      cols = [...opts, '']
        .map((v) => [v, rows.filter((r) => R.parts(g, r.values[g.name]).includes(v))])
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
    for (const o of App.announced(L)) {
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
      html`<li class="${g.what}"><a href="#${T[type].many}" data-do="sameday" data-firm="${g[0].values.Firm}" data-f="${VERB[g.what][1]}" data-day="${day}" data-status="${[...new Set(g.map((r) => r.values.Status || ''))].join('|')}"><b>${g[0].values.Firm}</b>, <span>${g.length} ${VERB[g.what][0]}</span> ${App.tags(L, g)}</a></li>`
    const item = ([r, what]) =>
      r.id
        ? html`<li class="${what}"><a href="#${r.id}" data-do="open" data-id="${r.id}"><b>${r.values.Firm}</b> <span>${what}</span><span class="sr">, ${R.titleOf(r)}</span> ${App.tags(L, [r])}</a></li>`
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
    return html`<form class="bulk" data-form="bulk" aria-label="Change the chosen rows"><b>${n} chosen</b><label class="sr" for="bulkf">Field</label><select id="bulkf" data-in="bulkf">${fs.map((x) => html`<option value="${x.name}" ${x === f ? html`selected` : ''}>${R.label(x)}</option>`)}</select><label class="sr" for="bulkv">New value</label><select id="bulkv" data-in="bulkv"><option value="">Set to</option>${R.schema.lists[f.list].map((x) => html`<option value="${x}" ${x === v ? html`selected` : ''}>${x}</option>`)}</select><button class="btn main" aria-disabled="${!v}">Save</button><button type="button" class="btn" data-do="copyrows">${icon('copy')}Copy for a sheet</button><button type="button" class="btn quiet" data-do="unchoose">Cancel</button></form>`
  }
  /* Rows as a sheet has them: the headings, then one line for each record. Import reads the same shape back. What would start a formula
     there gets an apostrophe first, whether it is copied or downloaded: anyone may have written it. */
  const sheet = (type, ids) => {
    const fs = T[type].fields,
      clean = (v) => String(v || '').replace(/\s+/g, ' ').trim().replace(/^(?=[=+\-@])/, "'")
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
  ) => html`<section class="starter"><div><h2>No ${R.many(t)} yet</h2><p class="sub">${t.about}</p></div>${D.readOnly ? '' : html`<div class="acts"><button class="btn" data-do="importrows">${icon('import')}Import rows</button>${Data.can.ask ? html`<button class="btn" data-do="chat">${icon('ask')}Ask the assistant to add some</button>` : ''}</div>`}
    <div class="example"><p>Example, not saved</p><dl>${Object.entries(t.example || {}).map(([k, v]) => html`<dt>${R.label(R.fieldOf(type, k))}</dt><dd>${v}</dd>`)}</dl></div></section>`
  /* While the records load, in a browser that has not had this list open before: its bar, views, filters and columns, and in each
     column what such a field looks like. */
  function first(type) {
    const t = T[type],
      L = list(type),
      cols = [...(L.cols.includes(t.title) ? [] : [t.title]), ...L.cols].map((n) => Query.column(type, n)).filter((f) => f && !headed(f, L)),
      W = columns(type, cols, [D.readOnly ? 44 : 76]),
      now = viewOf(type, L),
      line = (f, i) => {
        const w = f.name === t.title ? [208, 168, 232, 184, 152][i % 5] : f.kind === 'date' ? 104 : isNumber(f) ? 16 : f.kind === 'ref' ? [88, 120, 104][i % 3] : [72, 96, 56, 84][i % 4]
        return html`<td class="${f.name === t.title ? 'title' : isNumber(f) ? 'num' : ''}"><span class="refchip">${f.kind === 'ref' || (f.name === t.title && !(t.parent && cols.some((c) => c.name === t.parent))) ? html`<i class="mono bone"></i>` : ''}${Shape.bar(w)}</span></td>`
      }
    return html`<div class="list look-table">${App.head({ mark: App.tile(kinOf(type)[0]), title: top(type).menu, acts: html`<label class="searchbox">${icon('search')}<input type="search" placeholder="Find in ${R.many(t)}"></label>${D.readOnly ? '' : html`<button class="btn main">${adds(type)}</button>`}` })}
      <div class="viewbar">${App.tabs('Views', viewsOf(type).flatMap((v) => (v.name === 'All' ? family(type, { name: allOf(type), on: v.name === now?.name }) : { name: v.short || v.name, on: v.name === now?.name })))}</div>${filterBar(type, L)}
      <div class="body"><div class="tablewrap"><table class="grid">${W.cols}<thead><tr><th class="tick"></th>${cols.map((f) => head(type, L, f))}</tr></thead><tbody>${Array.from({ length: 16 }, (_, i) => html`<tr><td class="tick"></td>${cols.map((f) => line(f, i))}</tr>`)}</tbody></table></div></div></div>`
  }
  /* The page is headed by what is in it: full-time jobs are never under the name Internships. */
  const pageName = (type, L) => (type === 'program' && ({ 'Full-time': 'Full-time jobs', 'Discovery program': 'Discovery programs' }[partOf(type, L.where)] || (L.stars || !partOf(type, L.where) ? 'All programs' : ''))) || top(type).menu
  function draw(type) {
    grid = null
    if (!D.loaded && !D.early) return first(type)
    const t = T[type],
      asked = list(type),
      waits = !D.loaded && !!asked.q.trim(), // the words of a search can stand in a column that is not here yet
      L = waits ? { ...asked, q: '' } : asked,
      rows = found(type, L),
      total = Query.count(D.records, { type }),
      many = Query.leads(rows, D.records).length,
      groups = L.look === 'table' ? laid(type, L, rows) : []
    App.order = (groups.length ? groups.flatMap((g) => g.rows) : rows).map((r) => r.id)
    const body = waits
        ? D.trouble ? App.broken() : App.bones(12)
        : !total
        ? starter(type, t)
        : !rows.length && !groups.length
          ? (L.look === 'table' ? (x) => table(type, L, [], x) : (x) => x)(
              App.empty(
                L.stars && !S.stars.length ? 'Nothing starred yet' : 'Nothing fits',
                L.stars && !S.stars.length
                  ? 'Press the star beside a name to keep it here.'
                  : L.q
                    ? `No ${R.many(t)} match “${L.q}” with these filters.`
                    : `No ${R.many(t)} match these filters.`,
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
                    : L.look === 'compare' && type === 'program'
                      ? App.compare(rows)
                    : table(type, L, groups),
      look =
        !total || (!rows.length && L.look !== 'table')
          ? 'none'
          : (L.look === 'calendar' && !isDate(type)) || (['timeline', 'tracker', 'compare'].includes(L.look) && type !== 'program')
            ? 'table'
            : L.look
    const [, layout, sign] = looksOf(type).find(([k]) => k === L.look) || looksOf(type)[0],
      up = t.parent && T[R.fieldOf(type, t.parent).to],
      places = up ? new Set(rows.map((r) => r.values[t.parent]).filter(Boolean)).size : 0
    /* In the same place on every list, an empty one too. */
    const add = D.readOnly ? '' : html`<button class="btn main" data-do="addtype" data-type="${type}">${adds(type)}</button>`
    return html`<div class="list look-${look}" data-key="list-${type}">${App.head({
      mark: App.tile(kinOf(type)[0]),
      title: pageName(type, L),
      after: total
        ? html`<span class="howmany" title="${places && !waits ? `At ${plural(places, up.one, R.many(up))}` : ''}">${waits ? Shape.bar(24) : App.count(many, total)}</span>${seasons(type, L)}`
        : '',
      acts: total
        ? html`<label class="searchbox">${icon('search')}<span class="sr">Find in ${R.many(t)}</span><input id="q" type="search" data-in="q" value="${asked.q}" placeholder="Find in ${R.many(t)}" autocomplete="off"></label>
          ${menu('look', html`${icon(sign)}<span class="word">${layout}</span>${icon('down')}`, () => html`<div class="checks">${looksOf(type).map(([k, name, i]) => html`<button class="line ${L.look === k ? 'on' : ''}" data-do="look" data-to="${k}">${icon(i)}${name}</button>`)}</div>`, { label: `Shown as ${layout}` })}
          ${menu('export', icon('more', 'dots'), () => html`<div class="checks">${D.readOnly ? '' : html`<button class="line" data-do="importrows">${icon('import')}Import rows</button>`}<button class="line" data-do="copyall">${icon('copy')}Copy ${plural(each(type, L).length, 'row')} for a sheet</button><button class="line" data-do="download">${icon('export')}Download ${plural(each(type, L).length, 'row')} as CSV</button></div>`, { cls: 'square', label: 'Import and export' })}
          ${add}`
        : add,
    })}
      ${total ? tools(type, L, groups, total) : ''}<div class="body">${body}</div>${bulk(type, L)}</div>`
  }
  screen('list', draw, {
    peeks: true,
    fold: drawFold,
    enter: () => {
      S.practice = null
      S.bulk = null
      S.words = null
      S.cell = null
    },
  })

  /* The list that is open, or the one of another kind, for an Undo pressed from there. */
  const alter = (o, type = S.at.arg) => {
    Object.assign(list(type), o, { most: PAGE })
    S.still.clear()
    S.practice = null
    keep()
    if (type === S.at.arg) toTop()
    App.renderSoon()
  }
  /* The groups of the table: as they stand, where nothing else is open. */
  const parted = (L) => (alone() ? grid.groups : laid(S.at.arg, L, found(S.at.arg, L)))
  /* Another set of rows, or another order, starts at its first row. */
  const toTop = () => document.querySelector('.tablewrap')?.scrollTo({ top: 0 })
  onInput({
    q: (e) => {
      const L = state()
      L.q = e.value
      L.most = PAGE
      S.still.clear()
      toTop()
      return 'soon'
    },
    viewname: () => false,
    finding: (e) => {
      S.finding.text = e.value
      clearTimeout(typing)
      typing = setTimeout(App.drawMenus, 120)
      return false
    },
    /* Days from and to are one value of the filter. */
    span: (e) => {
      const L = state(),
        f = e.dataset.f,
        ends = [...e.closest('.span').querySelectorAll('input')].map((x) => x.value),
        w = (L.where[f] || []).filter((v) => !Query.SPAN.test(v))
      L.where = { ...L.where, [f]: ends.some(Boolean) ? [...w.filter((v) => v === ''), ends.join('..')] : w }
      if (!L.where[f].length) delete L.where[f]
      L.most = PAGE
      S.still.clear()
      keep()
      toTop()
    },
    filter: (e) => {
      const L = state(),
        w = L.where[e.dataset.f] || [],
        v = e.value
      /* One span of days at a time: two together would only be the longer one. */
      const one = v && Query.column(S.at.arg, e.dataset.f)?.kind === 'date'
      L.where = { ...L.where, [e.dataset.f]: e.checked ? [...(one ? [] : w), v] : w.filter((x) => x !== v) }
      if (!L.where[e.dataset.f].length) delete L.where[e.dataset.f]
      L.most = PAGE
      S.still.clear()
      S.practice = null
      keep()
      toTop()
      return 'soon'
    },
    col: (e) => {
      const L = state()
      L.cols = e.checked
        ? allCols(S.at.arg).filter((n) => L.cols.includes(n) || n === e.value)
        : L.cols.filter((n) => n !== e.value)
      keep()
    },
    sortby: (e) => {
      alter({ sort: e.value, dir: 1 })
      return false
    },
    choose: (e) => {
      const L = state()
      L.chosen = e.checked ? [...L.chosen, e.value] : L.chosen.filter((x) => x !== e.value)
      drawTicks()
      return false
    },
    choosebank: (e) => {
      const L = state(),
        ids = JSON.parse(e.dataset.ids),
        rest = L.chosen.filter((x) => !ids.includes(x))
      L.chosen = e.checked ? [...rest, ...ids] : rest
      drawTicks()
      return false
    },
    /* Folded or not, and past "Show more": all that its heading counts. */
    choosegroup: (e) => {
      const L = state(),
        ids = parted(L).find((g) => String(g.key) === e.dataset.key).rows.map((r) => r.id),
        its = new Set(ids),
        rest = L.chosen.filter((x) => !its.has(x))
      L.chosen = e.checked ? [...rest, ...ids] : rest
      drawTicks()
      return false
    },
    chooseall: (e) => {
      const L = state()
      L.chosen = e.checked ? [...new Set(parted(L).flatMap((g) => g.rows.map((r) => r.id)))] : []
      drawTicks()
      return false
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
          : { where: { ...season(S.at.arg, state().where, v.where), ...JSON.parse(JSON.stringify(v.where)) } }),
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
      alter({ stars: !state().stars, where: {}, whole: false })
    },
    season: (e) =>
      alter({
        ...(state().look === 'compare' && { look: 'table' }),
        where: { ...rest(S.at.arg, state().where), ...(e.dataset.v && { [T[S.at.arg].seasons]: [e.dataset.v] }) },
      }),
    /* The season moves along when it is the one the other region is at: Europe hires for next summer while New York hires for the one after. */
    split: (e) => {
      const type = S.at.arg,
        { by } = splitOf(type),
        k = T[type].seasons,
        was = sideOf(type, state().where),
        { [by]: _, ...w } = state().where
      if (e.dataset.v) w[by] = [e.dataset.v]
      if (k && partOf(type, w) === T[type].base[PART][0] && w[k]?.length === 1 && w[k][0] === seasonAt(type, was)) w[k] = [seasonAt(type, e.dataset.v)]
      alter({ where: w })
    },
    bank: (e) => {
      OPENED[e.dataset.id] = e.dataset.on !== 'true'
      render()
    },
    by: (e) => {
      S.pop = ''
      alter({ by: e.dataset.f })
    },
    jump: (e) => {
      const g = e.dataset.g,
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
    clear: () => {
      S.pop = ''
      const part = partOf(S.at.arg, state().where)
      const { by } = splitOf(S.at.arg) || {},
        side = sideOf(S.at.arg, state().where),
        now = part === T[S.at.arg].base?.[PART][0] ? start(S.at.arg, state().look, side) : { ...(part && { [PART]: [part] }), ...(side && { [by]: [side] }) } // the region stays: it is not one of the filters
      alter({ where: now, whole: false, q: '', stars: false, view: '' })
      if (document.activeElement === document.body) document.getElementById('f-more')?.focus({ preventScroll: true })
    },
    unbunch: () => {
      const w = { ...state().where }
      for (const k of T[S.at.arg].bunch.filters) delete w[k]
      alter({ where: w })
    },
    unfilter: (e) => {
      const w = { ...state().where }
      delete w[e.dataset.f]
      alter({ where: w })
    },
    filterfield: (e) => {
      S.ff = e.dataset.f
      App.drawMenus()
      document.querySelector('#f-more-pop :is(input, .line)')?.focus({ preventScroll: true })
    },
    sayit: (e) => say(e.dataset.q),
    savedview: (e) => {
      const v = (S.saved[e.dataset.type] || []).find((v) => v.name === e.dataset.name)
      if (v) App.openView(e.dataset.type, v)
    },
    look: (e) => {
      S.pop = ''
      const L = state(),
        k = T[S.at.arg].seasons
      alter({
        look: e.dataset.to,
        chosen: [],
        ...(e.dataset.to === 'compare' && { where: rest(S.at.arg, L.where) }),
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
    /* A line of the calendar or the timeline that stands for several: the list, with those alone. */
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
    turnsort: () => alter({ dir: -state().dir }),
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
      drawTicks()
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
      App.drawMenus()
      copy(
        S.at.arg,
        each(S.at.arg, state()).map((r) => r.id),
      )
    },
    download: () => {
      if (Data.preview) return App.toast('This preview page cannot save files. In the app, the file downloads.')
      const type = S.at.arg,
        ids = each(type, state()).map((r) => r.id),
        cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v),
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
      App.drawMenus()
      App.toast(`${plural(ids.length, 'row')} downloaded`)
    },
    importrows: () => App.openImport(S.at.arg),
  })
  /* The answer's own filter is used; the conversation it took is not kept. */
  async function say(q) {
    q = (q || '').trim()
    if (!q || S.words?.busy) return
    const type = S.at.arg
    let view,
      text = '',
      id = '',
      bad = ''
    const mine = (S.words = { text: q, busy: 'Reading your request' })
    render()
    try {
      await Data.ask.send({ text: `Show me a filtered list of ${R.many(T[type])}: ${q}` }, (p) => {
        if (p.thread) id = p.thread.id
        if (p.text) text += p.text
        if (p.view) view = p.view
        if (p.error) bad = p.error
        if (p.step && S.words === mine) {
          mine.busy = p.step
          render()
        }
      })
    } catch (e) {
      bad = e.message
    }
    if (id) Data.ask.drop(id).catch(() => {})
    /* It took seconds, and they went on to another page: what is open there is not touched. */
    if (S.words !== mine || S.at.name !== 'list' || S.at.arg !== type) {
      if (view?.type === type) App.toast(`Your list of ${R.many(T[type])} is ready`, 'See it', () => App.openList(type, { where: view.where, sort: view.sort }))
      return
    }
    if (!view || view.type !== type) {
      S.words = { text: q, said: bad || text || 'That did not fit a list. Try naming a status, a place or a date.' }
      return render()
    }
    S.words = null
    S.pop = ''
    const { where, sort, dir, stars, q: found } = state()
    alter({ q: '', where: view.where, sort: view.sort || T[type].sort || '', ...(!view.sort && T[type].latest && { dir: -1 }), stars: false })
    App.toast(text || 'Filters set.', 'Undo', () => alter({ where, sort, dir, stars, q: found }, type))
  }
  onInput({
    words: (e) => {
      S.words = { text: e.value }
      return false
    },
  })
  const place = () => {
    const e = document.querySelector('.cellpop')
    if (!e) return
    if (!e.matches(':popover-open')) e.showPopover()
    const c = e.parentElement.getBoundingClientRect(),
      w = e.offsetWidth
    /* Under what it changes; when there is no room there, as low as it fits. */
    e.style.maxHeight = innerHeight - 24 + 'px'
    e.style.left = Math.max(12, Math.min(c.left, innerWidth - w - 12)) + 'px'
    e.style.top = Math.max(12, Math.min(c.bottom, innerHeight - e.offsetHeight - 12)) + 'px'
  }
  App.after(place)
  /* It stays with its field while what is under it scrolls. */
  addEventListener('scroll', (e) => !e.target.closest?.('.cellpop') && place(), { capture: true, passive: true })
  /* A click elsewhere closes the editor, unless something was typed: only Save or Cancel ends that. What was clicked may have
     been drawn anew by now, so the click's own path says where it was. */
  document.addEventListener('click', (e) => {
    const inside = '.cellpop,[data-do=cell],[data-do=edit],[data-do=stage],#toast'
    if (S.cell && !e.composedPath().some((x) => x.matches?.(inside)) && !(S.edit && Form.judge(S.edit).changes?.length)) {
      const { in: where } = S.cell
      S.cell = S.edit = null
      S.peek && where === 'record' ? App.drawPeek() : App.drawCell() // the box that was pressed keeps its tick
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
      if (!v) return render()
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
        done: (rs) => {
          const no = new Set(rs.filter((r) => r.result === 'refused').map((r) => r.id))
          L.chosen = items.filter((x) => no.has(x.id)).map((x) => x.record) // these stay chosen, to try again
          S.bulk = null
        },
      })
    },
  })
  /* Dropping a card on a column opens the change, filled in, so the source is still checked. */
  let held = '',
    from = ''
  document.addEventListener('dragstart', (e) => {
    const c = e.target.closest?.('.card')
    if (c) {
      held = c.dataset.id
      from = c.closest('[data-drop]')?.dataset.drop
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
      many = R.fieldOf(r.type, f)?.many && R.parts(R.fieldOf(r.type, f), r.values[f]),
      v = many && c.dataset.drop ? [...new Set([...many.filter((x) => x && x !== from), c.dataset.drop])].join('; ') : c.dataset.drop // of several choices, the one it was dragged from makes way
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
        App.later(what, () => App.acts[what]({ dataset: d }))
  App.offers.push(() => {
    if (S.at.name !== 'list') return []
    const type = S.at.arg,
      t = T[type],
      L = state(),
      n = L.chosen.length,
      has = D.records.some((r) => r.type === type)
    if (!has) return [['page', `Import ${R.many(t)}`, 'import', click('importrows')]]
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
      ['page', 'Sort', 'sort', () => press('display'), '', 'order'],
      ['page', 'Choose columns', 'columns', () => press('display'), '', 'show hide fields'],
      ...(Data.can.ask
        ? [
            [
              'page',
              'Describe a list in words',
              'ask',
              () => {
                S.pop = 'f-more'
                click('filterfield', { f: 'words' })()
              },
            ],
          ]
        : []),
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
      ['page', `Export ${R.many(t)} to a sheet`, 'copy', click('copyall'), '', 'copy excel'],
      ['page', `Download ${R.many(t)} as CSV`, 'export', click('download'), '', 'export excel file'],
      ...(D.readOnly
        ? []
        : [['page', `Import ${R.many(t)}`, 'import', click('importrows'), '', 'upload sheet csv excel paste rows']]),
      ...(Object.keys(L.where).length || L.q ? [['page', 'Clear the filters', 'close', click('clear')]] : []),
    ]
  })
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
      App.drawPeek()
    }
    return true
  })
}
/* Motion of the lists: what was pressed says where things come from. A press notes what stands on the page; after the
   drawing, only what that press changed moves. Typing, sorting and filtering leave the rows alone. */
{
  const { S } = App,
    SWITCH = '.tabs,.seg',
    UNFOLDS = '[data-do=shut],[data-do=bank],[data-do=trackopen]',
    ROWS = 'tbody > tr:not(.grouphead)' // a card of Home unfolds in screens/home.js
  const all = (s, of = document) => [...of.querySelectorAll(s)],
    length = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) * 1000
  /* The chosen button of a row of choices, from the start of the row, so a row that scrolled changes nothing. */
  const spot = (b, row, face) => {
    const r = b.getBoundingClientRect(),
      o = row.getBoundingClientRect(),
      now = getComputedStyle(b, face).transform, // still on its way: it goes on from there
      m = new DOMMatrix(now === 'none' ? '' : now)
    return { x: r.left - o.left + row.scrollLeft + m.e, y: r.top - o.top + row.scrollTop + m.f, w: r.width * m.a }
  }
  const faceOf = (row) => (row.matches('.seg') ? '::before' : '::after'),
    rowOf = (p) => document.querySelector(`#${p.root} [aria-label="${CSS.escape(p.label)}"]:is(${SWITCH})`)
  let press = null
  document.addEventListener(
    'click',
    (ev) => {
      const e = ev.target.closest('[data-do]')
      if (!e || e.getAttribute('aria-disabled') === 'true') return
      press = { at: Date.now(), do: e.dataset.do, e }
      const row = e.closest(SWITCH),
        on = row?.querySelector('[aria-pressed="true"]')
      if (on)
        press.glide = {
          root: row.closest('#main,#peek,#dialog')?.id || 'main',
          label: row.getAttribute('aria-label'),
          name: on.textContent,
          ...spot(on, row, faceOf(row)),
        }
      if (e.matches(`${UNFOLDS},[data-do=shutall]`))
        Object.assign(press, {
          rows: new Set(all(ROWS)),
          open: new Map(all(UNFOLDS).map((b) => [b, b.getAttribute('aria-expanded')])),
          within: e.dataset.do !== 'shutall' && e.closest('tbody, section'),
        })
    },
    true,
  )
  /* The line or the face goes from the old choice to the new one. */
  function glide(p) {
    const row = rowOf(p),
      on = row?.querySelector('[aria-pressed="true"]')
    if (!on || on.textContent === p.name) return false
    const face = faceOf(row),
      to = spot(on, row, 'none')
    on.animate(
      [{ transform: `translate(${p.x - to.x}px, ${p.y - to.y}px) scaleX(${p.w / to.w})` }, { transform: 'none' }],
      {
        duration: length('--glide'),
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        pseudoElement: face,
      },
    )
    return true
  }
  /* The arrow turns, and what the press brought out comes down from under the row above it: the first dozen, together. */
  function unfold({ rows, open, within }) {
    for (const [b, was] of open) {
      const is = b.getAttribute('aria-expanded'),
        arrow = b.querySelector(':scope > .icon')
      if (!b.isConnected || is === was || !arrow) continue
      const from = b.matches('.foldhead') ? (is === 'true' ? '-90deg' : '90deg') : is === 'true' ? '0deg' : '180deg'
      Motion.play(arrow, [{ rotate: from }, {}], { name: 'turn' })
    }
    all(ROWS)
      .filter((r) => !rows.has(r) && (!within || within.contains(r)))
      .slice(0, 12)
      .forEach((r, i) =>
        Motion.play(
          r,
          [
            { opacity: 0, translate: '0 -12px', clipPath: 'inset(12px 0 0 0)' },
            { opacity: 1, translate: '0 0', clipPath: 'inset(0 0 0 0)' },
          ],
          { name: 'unfold', delay: i * 6 },
        ),
      )
  }
  /* What changed since the last drawing of the same list. */
  let was = {}
  const saved = new Map()
  App.after(() => {
    if (press && Date.now() - press.at > 1000) press = null
    if (press) {
      const p = press
      if (p.glide && !Motion.still() && glide(p.glide)) p.glide = null
      if (p.rows) unfold(p)
      if (p.do === 'star' && p.e.isConnected && p.e.getAttribute('aria-pressed') === 'true')
        Motion.play(p.e.querySelector('.icon'), [{ scale: 0.5, opacity: 0.4 }, {}], { name: 'star' })
      if (!p.glide) press = null
    }
    const list = document.querySelector('#main > .list'),
      now = {
        list,
        look: list?.className.match(/look-(\w+)/)?.[1],
        many: list?.querySelector('.howmany')?.textContent,
        some: new Map(
          all('.filterbar .btn[id]', list || undefined).map((b) => [b.id, b.querySelector('.some')?.textContent]),
        ),
        bulk: !!list?.querySelector('.bulk'),
      }
    if (list && was.list === list) {
      /* Another way to see the list: the table's area comes up, quietly. */
      if (now.look !== was.look && now.look !== 'none' && was.look !== 'none')
        Motion.play(list.querySelector('.body'), [{ opacity: 0.3 }, {}], { length: 'quick' })
      /* The number beside the name, unless someone is typing what changes it. */
      if (now.many !== was.many && !document.activeElement?.matches('input[type=search]'))
        Motion.play(list.querySelector('.howmany'), [{ opacity: 0.2 }, {}])
      for (const [id, n] of now.some)
        if (n && n !== was.some.get(id))
          Motion.play(list.querySelector(`#${id} .some`), [{ scale: 0.6, opacity: 0 }, {}])
      if (now.bulk && !was.bulk) Motion.play(list.querySelector('.bulk'), [{ translate: '0 12px', opacity: 0 }, {}])
    }
    was = now
    /* A row that was changed here answers once, where it stands (App.was keeps it there). */
    if (!S.still.size) saved.clear()
    let answered = 0
    for (const id of S.still.keys()) {
      const to = JSON.stringify(App.rec(id)?.values)
      if (saved.get(id) === to) continue
      saved.set(id, to)
      const row = answered < 12 && list?.querySelector(`tbody tr [data-id="${id}"]`)?.closest('tr')
      if (!row) continue
      answered++
      for (const cell of row.cells) Motion.answer(cell)
    }
  })
}
