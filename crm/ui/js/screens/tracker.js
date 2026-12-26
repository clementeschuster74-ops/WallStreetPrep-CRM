/* The tracker: one line for each firm in a season, under its firm group. Firms with something open come first, the newest
   opening on top, then those not open yet by when they opened last year, then the closed ones, then firms with something
   waiting in Updates. Firms with nothing to show fold into the last line, and each says whether its board was read. A firm with several programs shows the first of them; the rest
   unfold under it: internships before full-time jobs, what is open before what is not, then by area, investment banking first. */
{
  const { D, S, R, T, on, render, openedOn, daysLeft } = App,
    /* A day of a past season with its year, in as little room as today's: Jan 15 ’25. */
    short = (d) => Kit.day(d).replace(/, 20(\d\d)$/, ' ’$1'),
    { html, icon, plural } = Kit,
    OPEN = {}
  const v = (r, f) => r.values[f] || '',
    live = App.isOpen,
    state = (r) => (v(r, 'Status') === 'Opened' && !live(r) ? 'Closed' : v(r, 'Status'))
  /* When it opens: the state in words, in the color of that state. */
  function opening(r) {
    const s = state(r),
      on = openedOn(r) || D.openings.find((o) => o.record === r.id)?.on,
      when = v(r, 'Expected window')
    const say = (tone, words) => html`<span class="pill ${tone}" title="${words}">${words}</span>`
    if (s === 'Opened') return say(on && Kit.between(on, Kit.today()) <= 7 ? 'fresh' : 'open', on ? `Opened ${Kit.day(on)}` : 'Open now')
    const was = (title) => html`<span class="pill" title="${title}">${/\d{4}$/.test(Kit.day(on)) ? '' : 'Opened '}${short(on)}</span>` // over: the day in gray, and Closes says the rest
    if (s === 'Closed') return on ? was(`Opened ${Kit.day(on)}, closed`) : say('', 'Closed')
    return ['Expected', 'Estimated'].includes(s)
      ? say('soon', on ? `Opens ${Kit.day(on)}` : when ? `${s}: ${when}` : 'Not open yet')
      : on && on <= Kit.today()
        ? was(`Opened ${Kit.day(on)}. When it closed is not known.`)
        : html`<span class="none">Not known</span>`
  }
  const none = html`<span class="none">–</span>`
  /* The role and the area are two facts about one program: an internship or a full-time job, in investment banking or elsewhere. */
  const SHORT = {
      Internship: 'Intern',
      'Discovery program': 'Discovery',
      'Investment banking': 'IB',
      'Leveraged finance and private credit': 'Leveraged finance',
      'Asset management and hedge funds': 'Asset management',
      'Venture capital and growth equity': 'Venture capital',
    },
    said = (full, x = full) => full && html`<span class="fit" title="${full}">${SHORT[x] || x}</span>`,
    role = (r) => Query.text(r, 'Kind', D.records),
    track = (r) => v(r, 'Track') || (/^(global )?investment bank(ing)?$/i.test(v(r, 'Division')) ? 'Investment banking' : ''),
    area = (r) => (track(r) ? said(track(r), track(r).split(':')[0]) : said(v(r, 'Division')))
  /* "December 2028 to June 2029" as Dec ’28–Jun ’29. */
  const years = (r) => {
    const x = v(r, 'Graduating class') || v(r, 'Year of study')
    return x && html`<span class="fit" title="${x}">${x.replace(/^class of /i, '').replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]+\b/g, '$1').replace(/ (to|through) /g, '–').replace(/^Between (.*) and /i, '$1–').replace(/\b(\w{3}) 20(\d\d)\b/g, '$1 ’$2').replace(' - ', '–')}</span>`
  }
  const within = (l, x) => (l.findIndex((y) => x && y.startsWith(x)) + 1 || 99),
    rank = (r) => [
      within(['US'], v(r, 'Region') || 'US'), // the American program speaks for its firm
      within(['Internship', 'Discovery program', 'Full-time'], role(r)),
      within(['Opened', 'Expected', 'Estimated', 'Not known', 'Closed'], state(r)),
      within(R.schema.lists.Track, track(r)),
    ]
  /* Of several programs of a firm, the one that it is known for: the shortest name among those that rank the same. */
  App.mainOf = (l) =>
    l
      .map((r) => [r, rank(r)])
      .sort(([a, x], [b, y]) => x.reduce((n, v, i) => n || v - y[i], 0) || R.titleOf(a).length - R.titleOf(b).length || (a.id < b.id ? -1 : 1))[0][0]
  /* A column: its name, what it shows, and its width as App.columns takes it. What it is, when it opens and
     closes, where it is, and who may apply. They all fit the window at once. Everything else is on the program's own page. */
  const COLS = [
    ['Role', (r) => said(role(r)), [92, 78]],
    ['Area', area, [144, 74]],
    ['Opening', (r) => opening(r), [184, 146]],
    [
      'Closes',
      (r) =>
        v(r, 'Deadline')
          ? html`<span class="when ${live(r) && daysLeft(r) <= 7 ? 'hot' : ''}" title="${Kit.written(v(r, 'Deadline'))}">${short(v(r, 'Deadline'))}${live(r) && daysLeft(r) >= 0 ? html` <small>${Kit.away(v(r, 'Deadline'))}</small>` : ''}</span>`
          : live(r) && App.mayClose(r)
            ? App.mayCloseNote(r)
            : live(r) && !App.unread(r) && r.postings?.length
              ? html`<small>Not stated</small>`
              : live(r) && App.unread(r)
                ? html`<small>Not read yet</small>`
                : state(r) === 'Closed' && openedOn(r)
                  ? html`<small>Closed</small>`
                  : '',
      [152, 98],
    ],
    ['Sponsors', (r) => (R.sponsors(r, D.records).value ? App.visa(r) : ''), [148, 130]],
    ['Location', (r) => (v(r, 'Location') ? App.several(v(r, 'Location')) : ['', 'US'].includes(v(r, 'Region')) ? '' : v(r, 'Region')), [160, 102]],
    ['Class year', years, [150, 122]],
  ]
  /* A column nobody has filled in yet stays out of the way. Which ones show depends on what is saved, never on the filters. */
  let filled = { of: null, cols: [] }
  const columns = () => {
    if (filled.of !== D.records) {
      const l = D.records.filter((r) => r.type === 'program')
      filled = {
        of: D.records,
        cols: COLS.filter(
          ([name, draw]) =>
            ['Role', 'Area', 'Opening', 'Closes', 'Sponsors', 'Location'].includes(name) || l.some((r) => String(draw(r) || '')),
        ),
      }
    }
    return filled.cols
  }
  const fitted = (x) => (typeof x === 'string' && x ? App.fit(x) : x)
  const boards = (firm) => D.sources.filter((s) => s.firm === firm),
    told = (firm) =>
      App.announced(S.lists.program).filter((o) => o.firm === firm && o.on >= Kit.today()).sort((a, b) => (a.on < b.on ? -1 : 1))[0]
  const found = (firm) =>
    App.waiting().filter((q) => q.type === 'program' && q.kind === 'new' && q.row?.Firm === firm).length
  /* Why a firm has no program here. */
  function empty(firm) {
    const n = found(firm),
      l = boards(firm)
    if (n) return html`<a href="#updates">${n} waiting in Updates</a>`
    return html`<span class="none">${D.records.some((r) => r.type === 'program' && v(r, 'Firm') === firm) ? 'Nothing for this season' : l.some((s) => s.read && !s.problem) ? 'Nothing listed' : l.length ? 'Board can’t be read' : 'No board to read'}</span>`
  }
  const last = (r) => R.lastOpened(r, D.records)
  App.tracker = (rows) => {
    const season = R.season(D.records, Kit.today()),
      order = (a, b) => season(App.was(a), App.was(b)),
      ranks = new Map(rows.map((r) => [r, rank(App.was(r))])),
      inFirm = (a, b) => ranks.get(a).reduce((n, x, i) => n || x - ranks.get(b)[i], 0) || order(a, b)
    const groupsOf = (r) => R.groupsOf(R.typesOf(r, D.records)), // a firm stands in each of its groups, and a program where it is for
      L = S.lists.program,
      on = L.where,
      split = T.program.split,
      narrowed = L.q || L.stars || Object.keys(on).some((k) => on[k].length && !['Cycle', 'Firm group', 'Firm type', 'Kind'].includes(k) && !(k === split.by && on[k][0] === split.now)),
      firms = D.records.filter(
        (r) =>
          r.type === 'firm' &&
          (!on['Firm type']?.length || R.typesOf(r, D.records).some((t) => on['Firm type'].includes(t))) &&
          (!on['Firm group']?.length || groupsOf(r).some((k) => on['Firm group'].includes(k))),
      ),
      by = new Map()
    for (const r of rows) by.has(v(r, 'Firm')) ? by.get(v(r, 'Firm')).push(r) : by.set(v(r, 'Firm'), [r])
    const cols = columns(),
      W = App.columns([44, [208, 148], 80, 0, ...cols.map((c) => c[2])]),
      field = Query.column('firm', 'Firm group'),
      kinds = [...R.schema.lists[field.list], ''],
      span = cols.length + 4
    const cells = (r, firm) =>
      cols.map(([name, draw]) => {
        const x = r
          ? fitted(draw(r))
          : name === 'Opening' && told(firm)
            ? html`<span class="pill soon">Opens ${Kit.day(told(firm).on)}</span>`
            : ''
        return html`<td data-l="${name}" class="${String(x || '') ? (String(x.s ?? x).length < 24 || x.s ? 'term' : '') : 'blankcell'}">${String(x || '') ? x : none}</td>`
      })
    const program = (r) =>
      html`<td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${App.fit(R.titleOf(r))}</a></td>`
    /* 0 open or expected, 1 an opening day is announced, 2 closed, 3 waiting in Updates, 4 nothing to show. */
    const place = (x) =>
      x.l.length && ['Opened', 'Expected', 'Estimated'].includes(state(App.was(x.l[0])))
        ? 0
        : told(x.name)
          ? 1
          : x.l.length
            ? 2
            : found(x.name)
              ? 3
              : 4
    App.order = []
    const groups = kinds
      .filter((k) => (on['Firm group']?.length ? on['Firm group'].includes(k) : !on['Firm type']?.length || R.groupsOf(on['Firm type']).includes(k)))
      .map((k) => ({
        k,
        l: firms
          .filter((f) => groupsOf(f).includes(k))
          .map((f) => ({ f, name: R.titleOf(f), l: (by.get(R.titleOf(f)) || []).filter((r) => groupsOf(r).includes(k)).sort(inFirm) }))
          .filter((x) => x.l.length || !narrowed)
          .map((x) => ({ ...x, at: place(x) }))
          .sort(
            (a, b) =>
              a.at - b.at ||
              (a.l.length && b.l.length
                ? order(a.l[0], b.l[0])
                : a.at === 1 && told(a.name).on !== told(b.name).on
                  ? told(a.name).on < told(b.name).on
                    ? -1
                    : 1
                  : a.name < b.name
                    ? -1
                    : 1),
          ),
      }))
      .filter((g) => g.l.length)
    return html`<div class="tablewrap" tabindex="0" role="region" aria-label="Tracker"><table class="grid tracker">${W.cols}<thead><tr><th class="tick"><span class="sr">Star</span></th><th scope="col"><span>Firm</span></th><th scope="col" class="num"><span>Programs</span></th><th scope="col" class="title"><span>Program</span></th>${cols.map(([n]) => html`<th scope="col"><span><span class="lbl" title="${n}">${n}</span></span></th>`)}</tr></thead>${groups.map(
      ({ k, l }) => {
        const id = 'tracker|' + k,
          shut = App.isShut(id),
          rest = l.filter((x) => x.at === 4).length,
          all = OPEN['rest-' + k] || rest < 2,
          n = l.filter((x) => x.l.length && live(x.l[0])).length
        return html`<tbody data-key="tg-${k}"><tr class="grouphead"><td colspan="${span}">${App.foldHead(id, html`<b class="pill h${k ? Groups.tint(field, k) : 9}">${k || 'Firm type not recorded'}</b><small>${plural(l.length, 'firm')}, ${n ? `${n} open` : 'none open'}</small>`)}</td></tr>${
          shut
            ? ''
            : l
                .filter((x) => all || x.at < 4)
                .flatMap(({ f, name, l }) => {
                  const r = l[0],
                    id = k + '|' + f.id,
                    open = OPEN[id]
                  App.order.push(...(open ? l : l.slice(0, 1)).map((r) => r.id))
                  return [
                    html`<tr data-key="tf-${f.id}" data-of="${r ? r.id : ''}" class="${r && S.peek === r.id ? 'here' : ''}"><td class="tick">${App.star(r || f)}</td><td data-l="Firm"><a href="#${f.id}" data-do="open" data-id="${f.id}" class="refchip">${App.mark(f)}${App.fit(name)}</a></td><td data-l="Programs" class="num ${l.length ? '' : 'blankcell'}">${l.length > 1 ? html`<button class="btn quiet" data-do="trackopen" data-id="${id}" aria-expanded="${!!open}" aria-label="${open ? 'Fold' : 'Show'} all ${l.length} programs at ${name}">${l.length}${icon('down', open ? 'up' : '')}</button>` : l.length || none}</td>${r ? html`<td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${App.fit(R.titleOf(r))}</a></td>` : html`<td class="title">${empty(name)}</td>`}${cells(r, name)}</tr>`,
                    ...(open
                      ? l
                          .slice(1)
                          .map(
                            (r) =>
                              html`<tr data-key="tp-${r.id}" data-of="${r.id}" class="${S.peek === r.id ? 'here' : ''}"><td class="tick">${App.star(r)}</td><td class="blankcell"></td><td class="blankcell"></td>${program(r)}${cells(r, name)}</tr>`,
                          )
                      : []),
                  ]
                })
        }${!shut && rest > 1 ? html`<tr class="more"><td colspan="${span}"><button class="btn quiet" data-do="trackopen" data-id="rest-${k}" aria-expanded="${!!all}">${icon('down', all ? 'up' : '')}${all ? 'Fold the firms with nothing to show' : `${rest} more firms with nothing to show`}</button></td></tr>` : ''}</tbody>`
      },
    )}</table></div>`
  }
  on({
    trackopen: (e) => {
      OPEN[e.dataset.id] = !OPEN[e.dataset.id]
      render()
    },
  })
}
