/* Home: a welcome, what to add, and one card for each thing worth a look today. Every card has the same size and at most
   ROWS lines, so nothing moves when the records arrive or change. */
{
  const { D, S, R, T, on, screen, isOpen, daysLeft: left } = App,
    { html, icon, plural } = Kit,
    ROWS = 5
  const of = (type) => D.records.filter((r) => r.type === type)
  /* The season a list starts with when a person asks for one. */
  App.season = () => {
    const has = new Set(of('program').map((r) => r.values.Cycle))
    return R.schema.lists.Cycle.find((c) => has.has(c)) || ''
  }
  const by = (f) => (a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0)
  /* One line on a card: whose it is, what it is, and when. `to` says where it leads. */
  const line = ({ mark, name, text, day, soon, to }) =>
    html`<li><a class="item" ${to}>${mark}<span class="grow"><b title="${name}">${name}</b><small title="${text}">${text}</small></span>${day ? html`<span class="end ${soon ? 'hot' : ''}">${Kit.day(day)}<small>${Kit.away(day)}</small></span>` : ''}</a></li>`
  const record = (r) => html`href="#${r.id}" data-key="${r.id}"`
  /* A firm is one line, however many programs it has, with the nearest of their days. More than one leads to the list. */
  const firms = (rows, field, soon) => {
    const m = new Map()
    for (const r of rows) {
      const k = r.values.Firm
      m.has(k) ? m.get(k).push(r) : m.set(k, [r])
    }
    return [...m.values()].map((l) => {
      const [r] = l,
        day = r.values[field]
      return line({
        mark: App.mark(r),
        name: r.values.Firm,
        text: l.length > 1 ? plural(l.length, 'program') : R.titleOf(r).replace(r.values.Firm, '').replace(/^\W+/, ''),
        day,
        soon: soon && left(r) <= 7,
        to:
          l.length > 1
            ? html`href="#programs" data-do="homelist" data-firm="${r.values.Firm}" data-field="${field}"`
            : record(r),
      })
    })
  }
  const due = () =>
      of('program')
        .filter((r) => isOpen(r) && left(r) >= 0 && r.values.Deadline)
        .sort(by((r) => r.values.Deadline + r.values.Firm)),
    fresh = () =>
      of('program')
        .filter((r) => isOpen(r) && Query.fits(r.values['Opened on'], ['last 14 days']))
        .sort(by((r) => r.values.Firm))
        .sort((a, b) => by((r) => r.values['Opened on'])(b, a))
  /* What waits in Updates, one line for each firm. */
  const review = () => {
    const m = new Map()
    for (const g of App.decisions()) {
      const q = g[0],
        r = App.rec(q.record),
        v = q.kind === 'new' ? q.row : r?.values || {},
        name = v.Firm || v.School || (r ? R.titleOf(r) : q.label || 'A record that is gone')
      m.has(name) ? m.get(name).push({ q, r, v }) : m.set(name, [{ q, r, v }])
    }
    return [...m].map(([name, l]) => {
      const { q, r, v } = l[0],
        what =
          q.kind === 'new'
            ? R.titleOf({ type: q.type, values: q.row })
            : `${r ? R.label(R.fieldOf(r.type, q.column) || { name: q.column }) : q.column} to confirm`
      return line({
        mark: v.Firm
          ? App.markOf('firm', name)
          : v.School
            ? App.markOf('school', name)
            : r
              ? App.mark(r)
              : App.markOf('firm', name),
        name,
        text:
          l.length < 2
            ? what
            : l.every((x) => x.q.kind === 'new' && x.q.type === 'program')
              ? `${l.length} new programs`
              : `${l.length} finds`,
        day: v.Deadline >= Kit.today() ? v.Deadline : '',
        to: html`href="#updates" data-do="homereview" data-id="${q.id}"`,
      })
    })
  }
  const events = () =>
    of('event')
      .filter((r) => r.values.Date >= Kit.today() && r.values.Status !== 'Cancelled')
      .sort(by((r) => r.values.Date))
  const starred = () =>
    S.stars
      .map(App.rec)
      .filter(Boolean)
      .sort(by((r) => (isOpen(r) && r.values.Deadline) || '9'))
  const one = (r, day = '') =>
    line({
      mark: App.mark(r),
      name: R.titleOf(r),
      text: App.under(r) || T[r.type].one,
      day,
      soon: r.type === 'program' && day && left(r) <= 7,
      to: record(r),
    })
  /* The cards, in order. To add one: its icon, its name, how many there are, its lines, where the rest is, and what it says
     when it has none. */
  const CARDS = [
    {
      key: 'due',
      icon: 'calendar',
      name: 'Due soon',
      rows: due,
      lines: (l) => firms(l, 'Deadline', true),
      more: ['View all deadlines', html`href="#programs" data-do="homelist" data-field="Deadline"`],
      none: 'No open program has a deadline ahead.',
    },
    {
      key: 'opened',
      icon: 'program',
      name: 'Just opened',
      rows: fresh,
      lines: (l) => firms(l, 'Opened on'),
      more: ['View all openings', html`href="#programs" data-do="homelist" data-field="Opened on"`],
      none: 'Nothing opened in the last two weeks.',
    },
    {
      key: 'review',
      icon: 'updates',
      name: 'Needs your review',
      rows: () => App.decisions(),
      lines: review,
      more: ['Open Updates', html`href="#updates"`],
      none: 'Nothing waits for you.',
    },
    {
      key: 'recent',
      icon: 'clock',
      name: 'Recently viewed',
      rows: () => S.recent.map(App.rec).filter(Boolean),
      lines: (l) => l.map((r) => one(r)),
      more: ['Search all records', html`href="#home" data-do="find"`],
      none: 'Records you open show up here.',
    },
    {
      key: 'campus',
      icon: 'event',
      name: 'Coming up on campus',
      rows: events,
      lines: (l) => l.map((r) => one(r, r.values.Date)),
      more: ['View all events', html`href="#events"`],
      none: 'No event ahead.',
    },
    {
      key: 'stars',
      icon: 'star',
      name: 'Your shortlist',
      rows: starred,
      lines: (l) => l.map((r) => one(r, isOpen(r) && left(r) >= 0 ? r.values.Deadline : '')),
      more: ['View the shortlist', html`href="#shortlist"`],
      none: 'Press the star in front of a name to keep it here.',
    },
  ]
  const card = (c) => {
    const l = D.loaded ? c.rows() : [],
      id = 'home|' + c.key,
      shut = App.isShut(id)
    return html`<section class="homecard ${shut ? 'shut' : ''}" data-key="hc-${c.key}"><h3>${App.foldHead(id, html`${App.tile(c.icon)}<b>${c.name}</b>${l.length ? html`<span class="count">${l.length.toLocaleString('en-US')}</span>` : ''}`)}</h3>${shut ? '' : html`<ul>${D.loaded ? (l.length ? c.lines(l).slice(0, ROWS) : html`<li class="none">${c.none}</li>`) : ''}</ul><footer><a class="btn quiet" ${c.more[1]}>${c.more[0]}</a></footer>`}</section>`
  }
  /* Good morning, with a name when the person is signed in with one. */
  const hello = () => {
    const h = new Date().getHours(),
      name = App.firstName()
    return `Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${name ? ', ' + name : ''}`
  }
  const today = () => {
    const day = Kit.show(Kit.today(), { weekday: 'long', month: 'long', day: 'numeric' })
    if (!D.loaded) return html`<span>${day}</span>`
    const l = due(),
      now = l.filter((r) => left(r) === 0).length,
      week = l.filter((r) => left(r) <= 7).length
    return html`<span>${day}.</span> <span>${
      now
        ? `${plural(now, 'program')} ${now === 1 ? 'closes' : 'close'} today`
        : week
          ? `${plural(week, 'program')} ${week === 1 ? 'closes' : 'close'} in the next seven days`
          : 'No program closes in the next seven days'
    }.</span>`
  }
  screen('home', () => {
    App.order = []
    const cards = html`<div class="homecards">${CARDS.filter((c) => c.key !== 'campus' || T.event).map(card)}</div>`
    return html`<div class="list home" data-key="list-home" ${D.loaded ? '' : html`aria-busy="true"`}>${App.place(
      'home',
      {
        acts: html`${App.foldAll()}${Data.can.check ? html`<button class="btn quiet ${S.checking ? 'turning' : ''}" data-do="check" aria-disabled="${!!S.checking}">${icon('refresh')}<span class="word">Check job boards</span></button>` : ''}`,
      },
    )}<div class="body"><header class="welcome"><div><h2>${hello()}</h2><p>${today()}</p></div>${
      D.readOnly
        ? ''
        : html`<div class="quick">${['program', 'question', 'material']
            .filter((k) => T[k])
            .map(
              (k, i) =>
                html`<button class="btn ${i ? '' : 'main'}" data-do="addtype" data-type="${k}">${icon('plus')}Add ${k === 'material' ? '' : 'a '}${T[k].one}</button>`,
            )}</div>`
    }</header>${cards}</div></div>`
  })
  on({
    /* The programs behind a line or a card, as a list. */
    homelist: (e) => {
      const { firm, field } = e.dataset
      App.openList('program', {
        where: {
          Status: ['Opened'],
          [field]: [field === 'Deadline' ? 'next 400 days' : 'last 14 days'],
          ...(firm && { Firm: [firm] }),
        },
        sort: field,
        dir: field === 'Deadline' ? 1 : -1,
      })
    },
    homereview: (e) => {
      S.after = () => document.querySelector(`[data-key="q-${CSS.escape(e.dataset.id)}"]`)?.scrollIntoView()
      App.go('updates')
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
