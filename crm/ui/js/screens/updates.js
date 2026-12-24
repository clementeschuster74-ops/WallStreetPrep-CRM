/* Updates: what waits for a person, what saved on its own, and which job boards are read. */
{
  const { D, S, R, T, on, onInput, screen, render, decisions: groups } = App,
    { html, icon, plural } = Kit
  const U = (S.updates = { tab: 'wait', who: 'all', most: 40, links: {} })
  const urlOf = (q) => q.url || U.links[q.id] || ''
  /* What a person should know first. The same checks run again when it is saved. */
  const stops = (q) =>
    R.concerns(
      q.kind === 'new'
        ? { kind: 'new', type: q.type, values: q.row, source: urlOf(q), id: q.id }
        : {
            kind: 'change',
            type: q.type,
            record: q.record,
            field: q.column,
            old: q.old || '',
            value: q.new,
            source: urlOf(q),
            id: q.id,
          },
      [],
      D.records,
      Kit.today(),
    )
  const ready = (q) => App.may('save') && !stops(q).some((c) => c.stop)
  const from = (q) =>
    html`<small>${q.by === 'watcher' ? 'Found on its own' : `From ${q.by}`}, ${Kit.ago(q.found)}${Kit.link(urlOf(q)) ? html`, on <a href="${urlOf(q)}" target="_blank" rel="noopener noreferrer">${Kit.site(urlOf(q))}⁠${icon('out')}</a>` : ''}</small>${q.quote ? html`<q>${q.quote}</q>` : ''}`
  const addLink = (q) =>
    html`<form class="mini inline" data-form="addlink" data-id="${q.id}"><label class="sr" for="l-${q.id}">The page that says so</label><input id="l-${q.id}" type="text" inputmode="url" placeholder="Paste the page that says so" autocomplete="off"><button class="btn">Add link</button></form>`
  function decide(g) {
    const q = g[0],
      r = App.rec(q.record),
      f = r && R.fieldOf(r.type, q.column),
      clash = g.length > 1,
      key = q.id
    if (q.kind === 'new') {
      const c = stops(q),
        near = c.find((x) => x.record),
        title = R.titleOf({ type: q.type, values: q.row })
      return html`<li class="decide" data-key="q-${key}"><header><h3>${q.row.Firm || q.row.School ? html`<small class="marked">${App.markOf(q.row.Firm ? 'firm' : 'school', q.row.Firm || q.row.School)}${q.row.Firm || q.row.School}</small>` : ''}${title}</h3><span class="pill soon">New ${T[q.type].one}</span></header><p class="why">${q.why}</p>
      <dl class="mini-facts">${Object.entries(q.row)
        .filter(([k]) => k !== T[q.type].title && k !== 'Firm' && R.fieldOf(q.type, k)?.kind !== 'link')
        .map(
          ([k, v]) =>
            html`<div><dt>${R.label(R.fieldOf(q.type, k) || { name: k })}</dt><dd>${App.plain(R.fieldOf(q.type, k), v)}</dd></div>`,
        )}</dl>${near ? html`<p class="hint">Compare with <a href="#${near.record}" data-do="open" data-id="${near.record}">${R.nameOf(App.rec(near.record))}</a></p>` : ''}${from(q)}${c.filter((x) => x.stop && !x.record).map((x) => html`<p class="bad">${x.text}</p>`)}${!urlOf(q) ? addLink(q) : ''}
      <div class="acts"><button class="btn main" data-do="yes" data-id="${q.id}" aria-disabled="${!ready(q)}">Add it</button><button class="btn" data-do="no" data-id="${q.id}">Leave it out</button></div></li>`
    }
    if (!r)
      return html`<li class="decide" data-key="q-${key}"><h3>${q.label || 'A record that is gone'}</h3><p class="why">That record is no longer saved.</p><div class="acts"><button class="btn" data-do="no" data-id="${q.id}">Leave it out</button></div></li>`
    return html`<li class="decide" data-key="q-${key}"><header><h3>${r.type === 'program' || r.type === 'club' ? html`<small class="marked">${App.mark(r)}${r.values.Firm || r.values.School}</small>` : ''}<a href="#${r.id}" data-do="open" data-id="${r.id}">${R.titleOf(r)}</a></h3></header><p class="ask">${clash ? `Which ${R.label(f).toLowerCase()} is right?` : `Change ${R.label(f)}${q.old ? '' : ', blank now,'} to this?`}</p>${q.why ? html`<p class="why">${q.why}</p>` : ''}
      <ul class="choices ${clash ? 'many' : ''}">${g.map(
        (x) =>
          html`<li data-key="c-${x.id}">${q.old && !clash ? html`<s>${App.plain(f, q.old)}</s>` : ''}<strong>${f.kind === 'date' ? Kit.fullDay(x.new) : App.plain(f, x.new)}</strong>${from(x)}${stops(
            x,
          )
            .filter((c) => c.stop && urlOf(x))
            .map(
              (c) => html`<p class="bad">${c.text}</p>`,
            )}${!urlOf(x) ? addLink(x) : ''}<div class="acts"><button class="btn ${clash ? '' : 'main'}" data-do="yes" data-id="${x.id}" aria-disabled="${!ready(x)}">${clash ? 'Use this' : 'Save it'}</button>${clash ? '' : html`<button class="btn" data-do="no" data-id="${x.id}">${q.old ? `Keep ${App.plain(f, q.old)}` : 'Leave it blank'}</button>`}</div></li>`,
      )}</ul>${clash ? html`<button class="btn quiet" data-do="noall" data-ids="${g.map((x) => x.id).join(' ')}">Neither is right</button>` : ''}</li>`
  }
  function wait() {
    const g = groups(),
      easy = g.filter((x) => x.length === 1 && ready(x[0]) && x[0].kind === 'change' && !x[0].old)
    return g.length
      ? html`${easy.length > 1 ? html`<div class="notice"><span>${easy.length} of these fill a blank and have an official page.</span><button class="btn" data-do="yesall">Save those ${easy.length}</button></div>` : ''}<ul class="decides">${g.map(decide)}</ul>`
      : App.empty(
          'Nothing waits for you',
          'Finds that the firm’s own page confirms save on their own. Only the unclear ones come here.',
          D.sources.length ? html`<button class="btn" data-do="utab" data-to="done">See what was saved</button>` : '',
        )
  }
  /* Several records of one firm, added one after the other by the same hand, read as one line. */
  const firmOf = (a) => {
    const r = App.rec(a.record)
    return r && !a.field && !a.undone ? r.values.Firm || r.values.School || '' : ''
  }
  const bundles = (l) =>
    l.reduce((out, a) => {
      const last = out.at(-1),
        p = last?.at(-1)
      if (
        p &&
        firmOf(a) &&
        firmOf(a) === firmOf(p) &&
        a.by === p.by &&
        App.rec(a.record).type === App.rec(p.record).type
      )
        last.push(a)
      else out.push([a])
      return out
    }, [])
  function done() {
    const all = D.activity.filter((a) => U.who === 'all' || (U.who === 'auto') === (a.by === 'watcher')),
      shown = all.slice(0, U.most),
      days = [...new Set(shown.map((a) => Kit.dayOf(a.at)))]
    return html`<div class="seg" role="group" aria-label="Show changes from">${[
      ['all', 'Everyone'],
      ['auto', 'Saved on its own'],
      ['people', 'People'],
    ].map(([k, n]) => html`<button data-do="uwho" data-to="${k}" aria-pressed="${U.who === k}">${n}</button>`)}</div>
      ${days.map((d) => html`<section class="day" data-key="day-${d}"><h2>${d === Kit.today() ? 'Today' : d === Kit.plus(Kit.today(), -1) ? 'Yesterday' : Kit.show(d, { weekday: 'long', month: 'long', day: 'numeric' })}</h2><ul class="events">${bundles(shown.filter((a) => Kit.dayOf(a.at) === d)).map((l) => (l.length < 3 ? l.map((a) => App.event(a, true)) : html`<li class="event" data-key="b-${l[0].id}"><details data-key="bd-${l[0].id}"><summary><b>${firmOf(l[0])}</b><span class="did">${plural(l.length, T[App.rec(l[0].record).type].one, T[App.rec(l[0].record).type].many)} added</span><small>${l[0].by === 'watcher' ? 'Saved on its own' : `By ${l[0].by}`}, ${Kit.clock(l[0].at)}</small></summary><ul class="events">${l.map((a) => App.event(a, true))}</ul></details></li>`))}</ul></section>`)}${!shown.length ? html`<p class="blank">No changes yet.</p>` : ''}${all.length > shown.length ? html`<div class="acts mid"><button class="btn" data-do="umore">Show more</button></div>` : ''}`
  }
  function boards() {
    const seen = new Set(),
      all = D.sources
        .filter((s) => {
          const k = s.firm + s.problem + (s.problem ? '' : s.url || s.name)
          return !seen.has(k) && seen.add(k)
        })
        .sort((a, b) => (a.firm < b.firm ? -1 : 1)),
      bad = all.filter((s) => s.problem),
      good = all.filter((s) => !s.problem),
      have = new Set(all.map((s) => s.firm)),
      none = D.records.filter((r) => r.type === 'firm' && !have.has(R.titleOf(r))),
      upper = (t) => (/^\S+\.\S/.test(t) ? t[0] : t[0].toUpperCase()) + t.slice(1).replace(/\.$/, '')
    const list = (l) =>
      html`<ul class="rows boxed">${l.map((s, i) => html`<li data-key="b-${s.id || s.firm + i}"><div class="row">${App.markOf('firm', s.firm)}<span class="grow"><b>${s.firm}</b><small>${s.problem ? upper(s.problem) : `${s.name}, ${plural(s.listed || 0, 'posting')} listed${s.unread ? `, ${s.unread} could not be opened yet` : ''}`}</small></span><span class="end">${s.problem ? (Kit.link(s.url) ? html`<a class="btn" href="${s.url}" target="_blank" rel="noopener noreferrer" aria-label="Open the board of ${s.firm}">Open${icon('out')}</a>` : '') : html`<small>${s.read ? Kit.ago(s.read) : 'Not yet'}</small>`}</span></div></li>`)}</ul>`
    return html`<div class="notice"><span>${S.checking ? 'Getting the latest' : D.checkedAt ? `Last read ${Kit.ago(D.checkedAt)}. Most are read every few minutes while the CRM is open.` : 'Not read yet.'}</span>${Data.can.check ? html`<button class="btn ${S.checking ? 'turning' : ''}" data-do="check" aria-disabled="${!!S.checking}">${icon('refresh')}Get the latest</button>` : ''}</div>
      ${bad.length ? html`<section class="day"><h2>Not read</h2><p class="hint">These sites do not let a program read them, or did not answer. Open them yourself now and then, and paste what you find into Add.</p>${list(bad)}</section>` : ''}${good.length ? html`<section class="day"><h2>Read by itself</h2>${list(good)}</section>` : ''}${none.length ? html`<section class="day"><h2>No job board connected</h2><p class="hint">${none.map(R.titleOf).join(', ')}</p></section>` : ''}`
  }
  screen(
    'updates',
    () => {
      const n = groups().length
      return html`${App.head({ mark: icon('updates'), title: 'Updates' })}<div class="page narrow updates"><div class="tabs" role="group" aria-label="Updates">${[
        ['wait', 'Needs you', n],
        ['done', 'Saved', ''],
        ['boards', 'Job boards', ''],
      ].map(
        ([k, name, c]) =>
          html`<button data-do="utab" data-to="${k}" aria-pressed="${U.tab === k}">${name}${c ? html`<span class="count">${c}</span>` : ''}</button>`,
      )}</div>${{ wait, done, boards }[U.tab]()}</div>`
    },
    { peeks: true },
  )

  const answer = (ids, a, say) =>
    App.save(
      async () => {
        let last
        const results = []
        for (const id of ids) {
          last = await Data.decide(id, a, U.links[id] ? { url: U.links[id] } : {})
          results.push(...(last.results || []))
        }
        return { ...last, results }
      },
      (results) => {
        const back = results.flatMap((r) => r.changes || [])
        const kept = results.find((r) => r.result === 'known')
        App.toast(kept?.why || say, back.length ? 'Undo' : '', () => App.undo(back, 'Undone.'))
        setTimeout(() => (document.querySelector('.decide .btn.main, .decide .btn') || App.$('#main h1'))?.focus(), 0)
      },
    )
  on({
    utab: (e) => {
      U.tab = e.dataset.to
      U.most = 40
      render()
    },
    uwho: (e) => {
      U.who = e.dataset.to
      render()
    },
    umore: () => {
      U.most += 40
      render()
    },
    yes: (e) => answer([e.dataset.id], 'approved', 'Saved'),
    no: (e) => answer([e.dataset.id], 'rejected', 'Left out. It will not be asked again.'),
    noall: (e) => answer(e.dataset.ids.split(' '), 'rejected', 'Left out. It will not be asked again.'),
    yesall: () => {
      const l = groups()
        .filter((x) => x.length === 1 && ready(x[0]) && x[0].kind === 'change' && !x[0].old)
        .map((x) => x[0].id)
      answer(l, 'approved', `${l.length} saved`)
    },
  })
  App.onSubmit({
    addlink: (f) => {
      const q = D.queue.find((x) => x.id === f.dataset.id),
        l = R.readLink(f.querySelector('input').value)
      if (l.problem) return App.toast(l.problem)
      U.links[q.id] = l.value
      render()
      document.querySelector(`[data-do="yes"][data-id="${q.id}"]`)?.focus()
    },
  })
}
