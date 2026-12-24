/* Home: what needs attention now, as one table. A tab is one question, with how many answer it. */
{
  const { D, S, R, T, on, screen, render, openedOn: opened, isOpen, daysLeft: left } = App,
    { html, icon } = Kit,
    MOST = 200
  const programs = () => D.records.filter((r) => r.type === 'program')
  /* The season this page is about, until another one is chosen. */
  const seasons = () => {
    const n = {}
    for (const r of programs()) if (r.values.Cycle) n[r.values.Cycle] = (n[r.values.Cycle] || 0) + 1
    return R.schema.lists.Cycle.filter((c) => n[c])
      .slice(0, 3)
      .map((c) => [c, n[c]])
  }
  App.season = () => seasons()[0]?.[0] || ''
  const season = () =>
    S.homeSeason === '' || seasons().some(([c]) => c === S.homeSeason) ? S.homeSeason : App.season()
  const by = (f) => (a, b) => {
    const k = (r) => f(r) + '|' + (r.values.Firm || r.values.School || '')
    return k(a) < k(b) ? -1 : 1
  }
  /* Rows under headings, in order. A heading: its name, its tint, and what belongs under it when nothing before it took the row. */
  const under = (rows, heads) => {
    const g = heads.map(([label, tint]) => ({ key: label, label, tint, rows: [] }))
    for (const r of rows) g[heads.findIndex((h) => h[2](r))].rows.push(r)
    return g.filter((x) => x.rows.length)
  }
  const sunday = () => {
    const d = Kit.today()
    return Kit.plus(d, 6 - ((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7))
  }
  const ahead = (day) => [
    ['Today', 4, (r) => day(r) === Kit.today()],
    ['This week', 3, (r) => day(r) <= sunday()],
    ['Next week', 6, (r) => day(r) <= Kit.plus(sunday(), 7)],
    ['Later', 9, () => true],
  ]
  /* The tabs. To add one: its name, its rows, their headings, the columns, and the same rows as a list of their own. */
  const TABS = [
    {
      key: 'due',
      name: 'Due next',
      type: 'program',
      rows: (l) => l.filter((r) => isOpen(r) && left(r) !== null && left(r) >= 0).sort(by((r) => r.values.Deadline)),
      heads: () => ahead((r) => r.values.Deadline),
      columns: ['Deadline', 'Firm', 'Program name', 'Program type', 'Location', 'Opened on'],
      list: { where: { Status: ['Opened'], Deadline: ['next 400 days'] } },
      none: 'No open program has a deadline ahead.',
    },
    {
      key: 'new',
      name: 'Just opened',
      type: 'program',
      rows: (l) =>
        l
          .filter((r) => isOpen(r) && opened(r) >= Kit.plus(Kit.today(), -14) && opened(r) <= Kit.today())
          .sort((a, b) => (opened(a) > opened(b) ? -1 : 1)),
      heads: () => [
        ['Today', 4, (r) => opened(r) === Kit.today()],
        ['In the last seven days', 5, (r) => opened(r) >= Kit.plus(Kit.today(), -7)],
        ['The week before', 9, () => true],
      ],
      columns: ['Opened on', 'Firm', 'Program name', 'Program type', 'Location', 'Deadline'],
      list: { where: { Status: ['Opened'] }, sort: 'Opened on' },
      none: 'Nothing opened in the last two weeks.',
    },
    {
      key: 'soon',
      name: 'Not open yet',
      type: 'program',
      rows: (l) =>
        l.filter((r) => ['Expected', 'Estimated'].includes(r.values.Status)).sort(R.season(D.records, Kit.today())),
      heads: () => [
        ['Expected', 3, (r) => r.values.Status === 'Expected'],
        ['Estimated', 9, () => true],
      ],
      columns: ['Expected window', 'Firm', 'Program name', 'Program type', 'Location', 'Opened last year'],
      list: { where: { Status: ['Expected', 'Estimated'] } },
      none: 'No program is expected to open.',
    },
    ...(T.event
      ? [
          {
            key: 'campus',
            name: 'On campus',
            type: 'event',
            rows: () =>
              D.records
                .filter((r) => r.type === 'event' && r.values.Date >= Kit.today() && r.values.Status !== 'Cancelled')
                .sort(by((r) => r.values.Date)),
            heads: () => ahead((r) => r.values.Date),
            columns: ['Date', 'School', 'Event', 'Type', 'Firm'],
            list: {},
            none: 'No event ahead.',
          },
        ]
      : []),
  ]
  const now = () => TABS.find((t) => t.key === S.homeTab) || TABS[0]
  screen(
    'home',
    () => {
      const s = season(),
        mine = programs().filter((r) => !s || r.values.Cycle === s),
        tab = now(),
        rows = TABS.map((t) => t.rows(mine)),
        l = rows[TABS.indexOf(tab)],
        groups = under(l.slice(0, MOST), tab.heads()),
        t = T[tab.type]
      App.order = l.map((r) => r.id)
      return html`<div class="list look-table home" data-key="list-home">${App.place('home', {
        after:
          seasons().length > 1
            ? html`<div class="seg" role="group" aria-label="Season">${[['', programs().length], ...seasons()].map(([c, n]) => html`<button data-do="homeseason" data-v="${c}" aria-pressed="${c === s}">${c || 'All'}${c ? App.count(n) : ''}</button>`)}</div>`
            : '',
        acts: html`${Data.can.check ? html`<button class="btn quiet ${S.checking ? 'turning' : ''}" data-do="check" aria-disabled="${!!S.checking}">${icon('refresh')}<span class="word">Check now</span></button>` : ''}${D.readOnly ? '' : html`<button class="btn main" data-do="add">${icon('plus')}<span class="word">Add</span></button>`}`,
      })}
      <div class="viewbar">${App.tabs(
        'What needs attention',
        TABS.map((t, i) => ({ name: t.name, n: rows[i].length, do: 'hometab', data: t.key, on: t === tab })),
        programs().length,
      )}<div class="tools"><span class="hint">${S.checking ? 'Reading the job boards' : D.checkedAt ? `Job boards read ${Kit.ago(D.checkedAt)}` : ''}</span></div></div>
      ${App.strip(tab.type, l, groups, html`<div class="chips"><button class="btn quiet" data-do="homelist">Open as a list${icon('right')}</button></div>`)}
      <div class="body">${l.length ? App.grid(tab.type, l, '', { stars: true, full: true, columns: tab.columns, groups }) : programs().length ? App.empty(tab.none, 'Choose another season, or another tab.') : App.empty('Nothing saved yet', 'Add a link, or paste a list.', D.readOnly ? '' : html`<button class="btn main" data-do="add">${icon('plus')}Add</button>`)}</div></div>`
    },
    { peeks: true },
  )
  on({
    hometab: (e) => {
      S.homeTab = e.dataset.name
      render()
      document.querySelector('.tablewrap')?.scrollTo(0, 0)
    },
    homeseason: (e) => {
      S.homeSeason = e.dataset.v
      render()
      document.querySelector('.tablewrap')?.scrollTo(0, 0)
    },
    homelist: () => {
      const t = now(),
        s = season()
      App.openList(t.type, {
        ...t.list,
        where: { ...(t.type === 'program' && s && { Cycle: [s] }), ...t.list.where },
      })
    },
  })

  /* The shortlist: everything with a star, under its kind. */
  screen(
    'shortlist',
    () => {
      const l = S.stars.map(App.rec).filter(Boolean)
      return html`<div class="list" data-key="list-shortlist">${App.place('shortlist')}<div class="body">${
        l.length
          ? html`${Object.keys(T)
              .filter((k) => l.some((r) => r.type === k))
              .map((k) => {
                const mine = l.filter((r) => r.type === k)
                return html`<section class="sect"><header>${App.tile(k)}<h2>${T[k].menu}</h2><span class="count">${mine.length}</span></header>${App.grid(k, mine, '', { stars: true })}</section>`
              })}`
          : App.empty(
              'Nothing on the shortlist yet',
              'Press the star in front of any program, firm, university or question to keep it here.',
              html`<a class="btn" href="#programs">See programs</a>`,
            )
      }</div></div>`
    },
    { peeks: true },
  )
}
