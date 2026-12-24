/* Home: find anything, see what is due next, and open the lists people use most. */
{
  const { D, S, R, T, on, screen, render, decisions, openedOn: opened, isOpen, daysLeft: left } = App,
    { html, icon, plural } = Kit,
    WEEKS = 8
  const programs = () => D.records.filter((r) => r.type === 'program')
  const drops = (days) =>
    programs()
      .filter((r) => isOpen(r) && opened(r) >= Kit.plus(Kit.today(), -days) && opened(r) <= Kit.today())
      .sort((a, b) => (opened(a) < opened(b) ? 1 : -1))
  const soon = (days) => ({ Status: ['Opened'], Deadline: [`next ${days} days`] }),
    count = (where) => Query.run(D.records, { type: 'program', where }).length
  function headline() {
    const all = programs(),
      o = drops(7).length,
      c = count(soon(7))
    if (!all.length) return 'Nothing saved yet. Add a link, or paste a list.'
    return `${plural(all.filter(isOpen).length, 'program')} open. ${o ? `${o} opened` : 'None opened'} in the last seven days, and ${c ? `${c} ${c === 1 ? 'closes' : 'close'}` : 'none close'} in the next seven.`
  }
  /* The season everything on this page is about, until another one is chosen. */
  const seasons = () => {
    const n = {}
    for (const r of programs()) if (r.values.Cycle) n[r.values.Cycle] = (n[r.values.Cycle] || 0) + 1
    return R.schema.lists.Cycle.filter((c) => n[c]).slice(0, 3)
  }
  const season = () => (seasons().includes(S.homeSeason) ? S.homeSeason : seasons()[0] || '')
  App.season = () => seasons()[0] || ''
  const monday = (d) => Kit.plus(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7)),
    link = (text, act, more = '') =>
      html`<button class="more-link" data-do="${act}" ${more}>${text}${icon('right')}</button>`
  function due() {
    const now = season(),
      list = programs()
        .filter((r) => r.values.Cycle === now && isOpen(r) && left(r) !== null && left(r) >= 0)
        .sort((a, b) =>
          a.values.Deadline < b.values.Deadline
            ? -1
            : a.values.Deadline > b.values.Deadline
              ? 1
              : a.values.Firm < b.values.Firm
                ? -1
                : 1,
        ),
      start = monday(Kit.today())
    const weeks = Array.from({ length: WEEKS + 1 }, (_, i) => {
        const from = Kit.plus(start, i * 7),
          l = list.filter((r) => (i < WEEKS ? monday(r.values.Deadline) === from : r.values.Deadline >= from))
        return { name: i < WEEKS ? Kit.show(from, { month: 'short', day: 'numeric' }) : 'Later', l }
      }),
      most = Math.max(...weeks.map((w) => w.l.length), 1)
    const m = new Map()
    for (const r of list) {
      const k = r.values.Deadline + '|' + r.values.Firm
      m.has(k) ? m.get(k).push(r) : m.set(k, [r])
    }
    let day = ''
    return html`<section class="part" aria-labelledby="dueh"><header><h2 id="dueh">Due next</h2>${seasons().length > 1 ? html`<div class="seg" role="group" aria-label="Season">${seasons().map((c) => html`<button data-do="homeseason" data-v="${c}" aria-pressed="${c === now}">${c}</button>`)}</div>` : ''}</header>
      ${
        list.length
          ? html`<ul class="weeks">${weeks.map((w) => html`<li class="${w.l.length ? '' : 'zero'}"><button data-do="dueweek" data-days="${[...new Set(w.l.map((r) => r.values.Deadline))].join(' ')}" aria-disabled="${!w.l.length}" aria-label="${w.name === 'Later' ? 'Later' : `Week of ${w.name}`}: ${plural(w.l.length, 'program')} due"><b>${w.l.length || ''}</b><i style="height:${w.l.length ? Math.max(4, Math.round((w.l.length / most) * 52)) : 2}px"></i><small>${w.name}</small></button></li>`)}</ul>
      <ul class="due" data-fit>${[...m.values()].slice(0, 12).map((l) => {
        const r = l[0],
          d = r.values.Deadline,
          again = d === day,
          places = [...new Set(l.flatMap((x) => (x.values.Location || '').split(/, | and /)).filter(Boolean))]
        day = d
        return html`<li class="${again ? 'again' : ''}" data-key="due-${r.id}"><a href="#${l.length > 1 ? 'programs' : r.id}" ${l.length > 1 ? html`data-do="firmopen" data-firm="${r.values.Firm}" data-due="${d}"` : html`data-do="open" data-id="${r.id}"`}><time class="${left(r) <= 7 ? 'when hot' : ''}" datetime="${d}">${Kit.day(d)} <small>${Kit.show(d, { weekday: 'short' })}</small></time><span class="firm">${App.markOf('firm', r.values.Firm)}<span>${r.values.Firm}</span></span><span class="what">${l.length > 1 ? plural(l.length, 'program') : R.titleOf(r)}</span><small>${places.length > 2 ? plural(places.length, 'city', 'cities') : places.join(', ')}</small></a></li>`
      })}</ul>
      ${link(`See all ${plural(list.length, 'program')} due`, 'dueall')}`
          : html`<p class="blank">No open program in this season has a deadline ahead.</p>`
      }</section>`
  }
  function quick() {
    const starred = S.stars.filter(App.rec).length,
      blanks = D.records.reduce((n, r) => n + App.asks(r).length, 0)
    const l = [
      ['clock', 'Due in the next 14 days', count(soon(14)), 'numlist', soon(14)],
      [
        'plus',
        'Opened in the last seven days',
        drops(7).length,
        'numlist',
        { Status: ['Opened'], 'Opened on': [...new Set(drops(7).map(opened))] },
      ],
      [
        'calendar',
        'Not open yet',
        count({ Status: ['Expected', 'Estimated'] }),
        'numlist',
        { Status: ['Expected', 'Estimated'] },
      ],
      ['updates', 'Waiting for your decision', decisions().length, 'go', 'updates'],
      ['fill', 'Blanks to fill in', blanks, 'go', 'blanks'],
      ['star', 'Shortlist', starred, 'go', 'shortlist'],
    ]
    return html`<section class="part" aria-labelledby="quickh"><header><h2 id="quickh">Quick lists</h2></header><ul class="lines">${l.map(([i, name, n, act, to]) => html`<li><button data-do="${act}" data-to="${typeof to === 'string' ? to : JSON.stringify(to)}">${icon(i)}<span>${name}</span><span class="${act === 'go' && to === 'updates' && n ? 'hotcount' : 'count'}">${n}</span>${icon('right')}</button></li>`)}</ul></section>`
  }
  /* The same programs, counted another way. A program in two cities counts in both. */
  const SPLITS = [
    ['Firm type', 'Firm type'],
    ['City', 'Location'],
    ['Type', 'Program type'],
  ]
  const parts = (r, f) => {
    const v = Query.text(r, f, D.records)
    return f === 'Location' ? [...new Set(v.split(/, | and /).filter(Boolean))] : v ? [v] : []
  }
  function by() {
    const at = SPLITS.find((x) => x[0] === S.homeBy) || SPLITS[0],
      list = programs().filter((r) => r.values.Cycle === season()),
      n = {}
    let blank = 0
    for (const r of list) {
      const p = parts(r, at[1])
      if (!p.length) blank++
      for (const v of p) n[v] = (n[v] || 0) + 1
    }
    const rows = Object.entries(n)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10),
      most = rows[0]?.[1] || 1
    if (!list.length) return ''
    return html`<section class="part" aria-labelledby="byh"><header><h2 id="byh">Programs by</h2><div class="seg" role="group" aria-label="Count programs by">${SPLITS.map(([name]) => html`<button data-do="homeby" data-v="${name}" aria-pressed="${name === at[0]}">${name}</button>`)}</div></header><ul class="shares">${rows.map(([v, n]) => html`<li><button data-do="homepart" data-f="${at[1]}" data-v="${v}"><i style="width:${(n / most) * 100}%"></i><span>${v}</span><span class="count">${n}</span></button></li>`)}${blank ? html`<li class="rest-of-it"><button data-do="homepart" data-f="${at[1]}" data-v=""><span>Not recorded</span><span class="count">${blank}</span></button></li>` : ''}</ul></section>`
  }
  /* A plain list with a day, a mark and a name, used for everything under the first screen. */
  const days = (id, title, l, more) =>
    l.length
      ? html`<section class="part" aria-labelledby="${id}"><header><h2 id="${id}">${title}</h2>${more || ''}</header><ul class="due">${l.map(([r, d, firm, what, small]) => html`<li data-key="${id}-${r.id}"><a href="#${r.id}" data-do="open" data-id="${r.id}"><time>${d}</time><span class="firm">${firm ? App.markOf(...firm) : App.mark(r)}<span>${firm ? firm[1] : App.T[r.type].menu}</span></span><span class="what">${what}</span><small>${small || ''}</small></a></li>`)}</ul></section>`
      : ''
  const dropped = () =>
    days(
      'droph',
      'Just opened',
      drops(14)
        .slice(0, 6)
        .map((r) => [r, Kit.day(opened(r)), ['firm', r.values.Firm], R.titleOf(r), r.values.Location]),
      link('All open programs', 'numlist', html`data-to="${JSON.stringify({ Status: ['Opened'] })}"`),
    )
  const campus = () =>
    T.event
      ? days(
          'campush',
          'Next on campus',
          D.records
            .filter((r) => r.type === 'event' && r.values.Date >= Kit.today() && r.values.Status !== 'Cancelled')
            .sort((a, b) => (a.values.Date < b.values.Date ? -1 : 1))
            .slice(0, 6)
            .map((r) => [
              r,
              Kit.day(r.values.Date),
              r.values.School && ['school', r.values.School],
              R.titleOf(r),
              r.values.Type,
            ]),
          html`<a class="more-link" href="#events">All events${icon('right')}</a>`,
        )
      : ''
  /* What is thin: a firm people can apply to now, with nothing to prepare from. */
  function thin() {
    const firms = [
        ...new Set(
          programs()
            .filter(isOpen)
            .map((r) => r.values.Firm),
        ),
      ],
      n = (f, type) => D.records.filter((r) => r.type === type && r.values.Firm === f).length
    const rows = firms
      .map((f) => ({
        f,
        q: n(f, 'question'),
        m: n(f, 'material'),
        due: programs()
          .filter((r) => isOpen(r) && r.values.Firm === f && left(r) >= 0 && r.values.Deadline)
          .map((r) => r.values.Deadline)
          .sort()[0],
      }))
      .filter((x) => !x.q || !x.m)
      .sort((a, b) => a.q - b.q || ((a.due || '9') < (b.due || '9') ? -1 : 1))
      .slice(0, 6)
    if (!rows.length) return ''
    const id = (f) => D.records.find((r) => r.type === 'firm' && R.titleOf(r) === f)?.id
    return html`<section class="part" aria-labelledby="thinh"><header><h2 id="thinh">Open now, with little to prepare from</h2></header><ul class="rows">${rows.map((x) => html`<li data-key="t-${x.f}"><div class="row">${App.markOf('firm', x.f)}<span class="grow"><a href="#${id(x.f)}"><b>${x.f}</b></a><small>${x.q ? plural(x.q, 'question') : 'No questions'}, ${x.m ? plural(x.m, 'guide or file', 'guides and files') : 'no material'}${x.due ? `, first closes ${Kit.day(x.due)}` : ''}</small></span>${id(x.f) && !D.readOnly ? html`<button class="btn" data-do="addfor" data-type="${x.q ? 'material' : 'question'}" data-id="${id(x.f)}" aria-label="Add ${x.q ? 'material' : 'a question'} for ${x.f}">${icon('plus')}${x.q ? 'Material' : 'Question'}</button>` : ''}</div></li>`)}</ul></section>`
  }
  const topicsOf = () =>
    Object.entries(
      D.records
        .filter((r) => r.type === 'question')
        .reduce((o, r) => {
          const v = r.values.Topic
          if (v) o[v] = (o[v] || 0) + 1
          return o
        }, {}),
    ).sort((a, b) => b[1] - a[1])
  function topics() {
    const l = topicsOf(),
      most = l[0]?.[1],
      none = R.schema.lists.Topic.filter((t) => !l.some((x) => x[0] === t) && t !== 'Applications')
    if (!l.length) return ''
    return html`<section class="part" aria-labelledby="topich"><header><h2 id="topich">Questions by topic</h2><a class="more-link" href="#questions">All questions${icon('right')}</a></header><ul class="shares">${l.map(([t, n]) => html`<li><button data-do="topic" data-t="${t}"><i style="width:${(n / most) * 100}%"></i><span>${t}</span><span class="count">${n}</span></button></li>`)}</ul>${none.length ? html`<p class="hint">Nothing yet on ${none.join(', ')}.</p>` : ''}</section>`
  }
  const chips = () => {
    const t = topicsOf()[0]?.[0]
    return [
      'What closes in the next 14 days?',
      'What changed this week?',
      t ? `Show ${t} questions` : 'Which programs have no deadline?',
    ]
  }
  const draw =
    () => html`${App.head({ mark: App.tile('home'), title: 'Home', h1: false, after: html`<span class="hint">${S.checking ? 'Reading the job boards' : D.checkedAt ? `Job boards read ${Kit.ago(D.checkedAt)}` : ''}</span>`, acts: Data.can.check ? html`<button class="btn ${S.checking ? 'turning' : ''}" data-do="check" aria-disabled="${!!S.checking}">${icon('refresh')}<span class="word">Check now</span></button>` : '' })}<div class="home">
      <div class="hero"><div><h1 tabindex="-1">Find a firm, university or program</h1><p class="sub">${headline()}</p><button class="bigfind" data-do="find">${icon('search')}<span>${Data.can.ask ? 'Search, ask a question, or say what to change' : 'Search by name, city or ID'}</span><kbd>${App.keyName}K</kbd></button>${Data.can.ask ? html`<div class="quick">${chips().map((q) => html`<button class="btn" data-do="ask" data-q="${q}">${icon('ask')}${q}</button>`)}</div>` : ''}</div></div>
      <div class="left">${due()}</div><div class="right">${quick()}${by()}</div><div class="also">${dropped()}${campus()}${thin()}${topics()}</div></div>`
  /* The first screen ends where a section ends: rows of "Due next" that would be cut are left to "See all". */
  App.after(() => {
    const ul = document.querySelector('.home [data-fit]')
    if (!ul || innerWidth < 900) return
    const rows = [...ul.children],
      pane = App.pane(),
      bottom = pane.getBoundingClientRect().bottom,
      top = pane.scrollTop
    for (const r of rows) r.hidden = false
    const box = ul.closest('.left')
    box.style.minHeight = ''
    const end = () => document.querySelector('.home .also').getBoundingClientRect().top + top
    for (let i = rows.length - 1; i > 3 && end() > bottom; i--) rows[i].hidden = true
    const spare = bottom - end()
    if (spare > 0 && spare < 420) box.style.minHeight = box.offsetHeight + spare + 'px' // what comes next starts below the fold, whole
  })
  screen('home', draw, { peeks: true })
  const list = (where, more) => App.openList('program', { where, ...more }),
    inSeason = (where) => ({ Cycle: [season()], ...where })
  on({
    numlist: (e) => list(JSON.parse(e.dataset.to)),
    go: (e) => App.go(e.dataset.to),
    ask: (e) => App.ask(e.dataset.q),
    topic: (e) => App.openList('question', { where: { Topic: [e.dataset.t] } }),
    homeseason: (e) => {
      S.homeSeason = e.dataset.v
      render()
    },
    homeby: (e) => {
      S.homeBy = e.dataset.v
      render()
    },
    dueall: () => list(inSeason({ Status: ['Opened'], Deadline: ['next 400 days'] })),
    dueweek: (e) => list(inSeason({ Status: ['Opened'], Deadline: e.dataset.days.split(' ') })),
    homepart: (e) => {
      const { f, v } = e.dataset
      list(
        inSeason({
          [f]: v
            ? [
                ...new Set(
                  programs()
                    .filter((r) => parts(r, f).includes(v))
                    .map((r) => Query.text(r, f, D.records)),
                ),
              ]
            : [''],
        }),
        f === 'Firm type' ? {} : {},
      )
    },
  })

  /* The shortlist: everything with a star, under its kind. */
  screen(
    'shortlist',
    () => {
      const l = S.stars.map(App.rec).filter(Boolean)
      return html`${App.head({ mark: App.tile('star'), title: 'Shortlist', after: l.length ? html`<span class="count">${l.length}</span>` : '' })}<div class="list look-table"><div class="body">${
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
