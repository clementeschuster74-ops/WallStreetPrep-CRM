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
  /* Days of the US and Canada and of Europe stand side by side here, so what is not of the first says so. */
  const abroad = (l) => {
    const all = [...new Set(l.map((r) => R.sideOf(r.values)))],
      far = all.filter((s) => s !== T.program.split.now)
    return !far.length ? '' : all.length > 1 ? `Some in ${far.join(' or ')}: ` : `${far[0]}: `
  }
  /* A firm is one line, however many programs it has, with the nearest of their days. More than one leads to the list. */
  const firms = (rows, field, soon) => {
    const m = new Map()
    for (const r of rows) {
      const k = r.values.Firm
      m.has(k) ? m.get(k).push(r) : m.set(k, [r])
    }
    return [...m.values()].slice(0, ROWS).map((l) => {
      const [r] = l,
        day = r.values[field]
      return line({
        mark: App.mark(r),
        name: r.values.Firm,
        text: `${abroad(l)}${l.length > 1 ? R.kindsOf(l) : `${R.programKind(r.values) === 'Full-time' ? 'Full-time job: ' : ''}${R.titleOf(r).replace(r.values.Firm, '').replace(/^\W+/, '')}`}`,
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
    return [...m].slice(0, ROWS).map(([name, l]) => {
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
  /* What was saved last, each record once. */
  const latest = () => {
    const seen = new Set(),
      l = []
    for (const a of D.activity) {
      const r = !a.undone && App.rec(a.record)
      if (!r || seen.has(r.id)) continue
      seen.add(r.id)
      if (l.push({ r, day: Kit.dayOf(a.at) }) === ROWS) break
    }
    return l
  }
  const events = () =>
    Query.leads(of('event'), D.records)
      .filter((r) => r.values.Date >= Kit.today() && r.values.Status !== 'Cancelled')
      .sort(by((r) => r.values.Date))
  const starred = () =>
    S.stars
      .map(App.rec)
      .filter(Boolean)
      .sort(by((r) => (isOpen(r) && r.values.Deadline) || '9'))
  const one = (r, day = '', soon = r.type === 'program' && day && left(r) <= 7) =>
    line({
      mark: App.mark(r),
      name: R.titleOf(r),
      text: App.under(r) || T[r.type].one,
      day,
      soon,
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
      name: () => (App.decisions().length ? 'Needs your review' : 'Latest changes'),
      rows: () => (App.decisions().length ? App.decisions() : latest()),
      count: () => App.decisions().length,
      lines: (l) => (App.decisions().length ? review() : l.map((x) => one(x.r, x.day, false))),
      more: ['Open Updates', html`href="#updates"`],
      none: 'Nothing has changed yet.',
    },
    {
      key: 'recent',
      icon: 'clock',
      name: 'Recently viewed',
      rows: () => S.recent.map(App.rec).filter(Boolean),
      lines: (l) => l.slice(0, ROWS).map((r) => one(r)),
      more: ['Search all records', html`href="#home" data-do="find"`],
      none: 'Records you open show up here.',
    },
    {
      key: 'campus',
      icon: 'event',
      name: 'Coming up on campus',
      rows: events,
      lines: (l) => l.slice(0, ROWS).map((r) => one(r, r.values.Date)),
      more: ['View all events', html`href="#events"`],
      none: 'No event ahead.',
    },
    {
      key: 'stars',
      icon: 'star',
      name: 'Your shortlist',
      rows: starred,
      lines: (l) => l.slice(0, ROWS).map((r) => one(r, isOpen(r) && left(r) >= 0 ? r.values.Deadline : '')),
      more: ['View the shortlist', html`href="#shortlist"`],
      none: 'Press the star in front of a name to keep it here.',
    },
  ]
  /* While the records load: a line for each it will have, as far as this browser knows. */
  const waits = (c) => {
    const n = { recent: S.recent, stars: S.stars }[c.key]?.length ?? ROWS
    return n
      ? Array.from({ length: Math.min(n, ROWS) }, (_, i) => html`<li><span class="item"><i class="mono bone"></i><span class="grow"><b>${Shape.bar([128, 96, 144, 112][i % 4])}</b><small>${Shape.bar([88, 152, 120][i % 3])}</small></span><span class="end">${Shape.bar(40)}<small>${Shape.bar(56)}</small></span></span></li>`)
      : html`<li class="none">${c.none}</li>`
  }
  /* What came first has all that Home counts and lists, but not every record: one a person viewed or starred may still be on its way. */
  const complete = (c) => D.loaded || (D.early && !{ recent: S.recent, stars: S.stars }[c.key]?.some((id) => !App.rec(id)))
  const card = (c) => {
    const ready = complete(c),
      l = ready ? c.rows() : [],
      id = 'home|' + c.key,
      name = typeof c.name === 'function' ? c.name() : c.name,
      n = c.count ? c.count() : l.length,
      shut = App.isShut(id)
    return html`<section class="homecard ${shut ? 'shut' : ''}" data-key="hc-${c.key}"><h3>${App.foldHead(id, html`${App.tile(c.icon)}<b>${name}</b>${n ? html`<span class="count">${n.toLocaleString('en-US')}</span>` : ''}`)}</h3>${shut ? '' : html`<ul>${ready ? (l.length ? c.lines(l) : html`<li class="none">${c.none}</li>`) : waits(c)}</ul><footer><a class="btn quiet" ${c.more[1]}>${c.more[0]}</a></footer>`}</section>`
  }
  /* Good morning, with a name when the person is signed in with one. */
  const hello = () => {
    const h = new Date().getHours(),
      name = App.firstName()
    return `Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${name ? ', ' + name : ''}`
  }
  const today = () => {
    const day = Kit.show(Kit.today(), { weekday: 'long', month: 'long', day: 'numeric' })
    if (!D.loaded && !D.early) return html`<span>${day}.</span> ${Shape.bar(248)}`
    const l = due(),
      now = l.filter((r) => left(r) === 0),
      week = l.filter((r) => left(r) <= 7),
      say = (rows, when) => `${R.kindsOf(rows)} ${rows.length === 1 ? 'closes' : 'close'} ${when}`
    return html`<span>${day}.</span> <span>${
      now.length
        ? say(now, 'today')
        : week.length
          ? say(week, 'in the next seven days')
          : 'No program closes in the next seven days'
    }.</span>`
  }
  /* A card that was just unfolded grows down from its heading. Folding is at once. */
  let folded = new Set()
  App.after(() => {
    if (S.at.name !== 'home') return
    const now = new Set()
    for (const c of document.querySelectorAll('#main .homecard')) {
      const key = c.dataset.key
      if (c.classList.contains('shut')) now.add(key)
      else if (folded.has(key)) {
        const rest = c.offsetHeight - c.querySelector('h3').offsetHeight
        Motion.play(c, [
          { clipPath: `inset(-1px -1px ${rest}px -1px round var(--R))` },
          { clipPath: 'inset(-1px -1px -1px -1px round var(--R))' },
        ])
      }
    }
    folded = now
  })
  screen('home', () => {
    App.order = []
    const cards = html`<div class="homecards">${CARDS.filter((c) => c.key !== 'campus' || T.event).map(card)}</div>`
    return html`<div class="list home" data-key="list-home">${App.place(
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
        !D.loaded && S.stars.length ? App.bones(Math.min(12, S.stars.length)) :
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
