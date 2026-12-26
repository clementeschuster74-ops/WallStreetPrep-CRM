/* Updates: what saved on its own, which job boards are read, what was left out, and what waits for a person when something does. */
{
  const { D, S, R, T, on, onInput, screen, render, decisions: groups } = App,
    { html, icon, plural } = Kit
  const U = (S.updates = { tab: '', who: 'all', of: 'firms', most: 40, links: {} })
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
    html`<small>${q.by === 'watcher' ? 'Found on its own' : `From ${App.by(q.by)}`}, ${Kit.ago(q.found)}${Kit.link(urlOf(q)) ? html`, on <a href="${urlOf(q)}" target="_blank" rel="noopener noreferrer">${Kit.site(urlOf(q))}⁠${icon('out')}</a>` : ''}</small>${q.quote ? html`<q>${q.quote}</q>` : ''}`
  const addLink = (q) =>
    html`<form class="mini inline" data-form="addlink" data-id="${q.id}"><label class="sr" for="l-${q.id}">The page that says so</label><input id="l-${q.id}" data-keep type="text" inputmode="url" placeholder="Paste the page that says so" autocomplete="off"><button class="btn">Add link</button></form>`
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
  const wait = () =>
    groups().length
      ? html`<ul class="decides">${groups().map(decide)}</ul>`
      : App.empty('Nothing waits for you', 'What the firms’ own pages say saves on its own.')
  /* What the updater was not sure of. Nobody has to look. */
  const aside = () =>
    D.aside.length
      ? html`<p class="hint">Postings that were not clear enough to save. You can leave them here.</p><ul class="decides">${D.aside.map((q) => decide([q]))}</ul>`
      : App.empty('Nothing was left out', 'A posting comes here when its page does not say enough to be saved.')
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
    const all = D.activity.filter((a) => U.who === 'all' || (U.who === 'hand') === App.byHand(a.by)),
      shown = all.slice(0, U.most),
      days = [...new Set(shown.map((a) => Kit.dayOf(a.at)))]
    return html`<div class="seg" role="group" aria-label="Which changes to show">${[
      ['all', 'Everything'],
      ['auto', 'Automatic'],
      ['hand', 'Edited by hand'],
    ].map(([k, n]) => html`<button data-do="uwho" data-to="${k}" aria-pressed="${U.who === k}">${n}</button>`)}</div>
      ${days.map((d) => html`<section class="day" data-key="day-${d}"><h2>${d === Kit.today() ? 'Today' : d === Kit.plus(Kit.today(), -1) ? 'Yesterday' : Kit.show(d, { weekday: 'long', month: 'long', day: 'numeric' })}</h2><ul class="events">${bundles(shown.filter((a) => Kit.dayOf(a.at) === d)).map((l) => (l.length < 3 ? l.map((a) => App.event(a, true)) : html`<li class="event" data-key="b-${l[0].id}"><details data-key="bd-${l[0].id}"><summary><b>${firmOf(l[0])}</b><span class="did">${plural(l.length, T[App.rec(l[0].record).type].one, T[App.rec(l[0].record).type].many)} added</span><small>${l[0].by === 'watcher' ? 'Saved on its own' : `By ${App.by(l[0].by)}`}, ${Kit.clock(l[0].at)}</small></summary><ul class="events">${l.map((a) => App.event(a, true))}</ul></details></li>`))}</ul></section>`)}${!shown.length ? html`<p class="blank">${U.who === 'hand' ? 'Nothing edited by hand yet.' : 'No changes yet.'}</p>` : ''}${all.length > shown.length ? html`<div class="acts mid"><button class="btn" data-do="umore">Show more</button></div>` : ''}`
  }
  /* What the CRM still lacks. The server works it out from fixed rules, so nobody keeps this list: saving something shortens it. */
  function missing() {
    const G = D.gaps,
      fix = G.checks.filter((c) => c.count),
      left = (l) => l.reduce((n, x) => n + x.missing.length, 0),
      links = (ids) =>
        html`<ul class="lacks">${ids
          .map(App.rec)
          .filter(Boolean)
          .slice(0, 60)
          .map(
            (r) =>
              html`<li><a href="#${r.id}" data-do="open" data-id="${r.id}">${R.titleOf(r)}</a>${r.type !== 'firm' && r.type !== 'school' && (r.values.Firm || r.values.School) ? html` <small>${r.values.Firm || r.values.School}</small>` : ''}</li>`,
          )}</ul>${ids.length > 60 ? html`<p class="hint">And ${ids.length - 60} more</p>` : ''}`,
      /* What is missing stands in the row itself. Opening it shows in which records, and what was looked for and is not public. */
      row = (type, x) => {
        const said = x.missing.map((m) => (m.records.length > 1 ? `${m.what} (${m.records.length})` : m.what)).join(', '),
          face = html`${App.markOf(type, x.name)}<span class="grow"><b>${x.name}</b><small>${said || (x.private?.length ? 'Everything that is public' : 'Nothing is missing')}</small></span>`
        return html`<li data-key="g-${x.record}"><details data-key="gd-${x.record}"><summary>${face}${icon('down')}</summary><div class="gap">${x.missing.filter((m) => m.records.length).map((m) => html`<h3>${m.what}</h3>${links(m.records)}`)}${x.private?.length ? html`<h3>Not public</h3><ul class="notpublic">${x.private.map((p) => html`<li>${p.what}: ${p.why} <small>Looked ${Kit.day(p.day)}</small></li>`)}</ul>` : ''}<a class="btn" href="#${x.record}" data-do="open" data-id="${x.record}">Open ${x.name}</a></div></details></li>`
      },
      far = (type, l) => {
        const lacks = l.filter((x) => x.missing.length).sort((a, b) => b.missing.length - a.missing.length || (a.name < b.name ? -1 : 1)),
          full = l.filter((x) => !x.missing.length).sort((a, b) => (a.name < b.name ? -1 : 1)),
          what = (n) => plural(n, T[type].one, T[type].many)
        return html`${lacks.length ? html`<ul class="gaps">${lacks.map((x) => row(type, x))}</ul>` : App.empty('Nothing is missing', `All ${what(l.length)} have what they need.`)}${full.length && lacks.length ? html`<details class="complete" data-key="full-${type}"><summary>${icon('down')}${what(full.length)} with nothing missing</summary><ul class="gaps">${full.map((x) => row(type, x))}</ul></details>` : ''}`
      }
    return html`<div class="seg" role="group" aria-label="Show what is missing for">${[
      ['firms', 'Firms', left(G.firms)],
      ['schools', 'Universities', left(G.schools)],
      ['fix', 'Records to fix', fix.reduce((n, c) => n + c.count, 0)],
    ].map(([k, n, c]) => html`<button data-do="uof" data-to="${k}" aria-pressed="${U.of === k}">${n}<span class="count">${c}</span></button>`)}</div>
      ${U.of === 'fix' ? (fix.length ? html`<ul class="gaps">${fix.map((c) => html`<li data-key="c-${c.what}"><details data-key="cd-${c.what}"><summary><b>${c.what}</b><small>${c.count}</small>${icon('down')}</summary><div class="gap">${links(c.records)}</div></details></li>`)}</ul>` : App.empty('Nothing to fix', 'Every record has what it needs.')) : far(U.of === 'firms' ? 'firm' : 'school', G[U.of])}`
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
      const n = groups().length,
        at = (U.tab === 'wait' && !n) || (U.tab === 'missing' && !D.gaps) ? 'done' : U.tab || (n ? 'wait' : 'done')
      return html`${App.place('updates')}<div class="viewbar">${App.tabs(
        'Updates',
        [
          ['done', 'Saved'],
          ...(D.gaps ? [['missing', 'What’s missing']] : []),
          ['boards', 'Job boards'],
          ['aside', 'Left out', D.aside.length || undefined],
          ...(n ? [['wait', 'Needs you', n]] : []),
        ].map(([k, name, n]) => ({ name, n, do: 'utab', data: k, on: at === k })),
      )}</div><div class="page updates">${{ wait, done, missing, boards, aside }[at]()}</div>`
    },
    { peeks: true, history: true },
  )

  /* The cards, and the answers within one, that close up after an answer and open again when it is taken back. */
  const settle = () => Motion.settle('.decides > li, .choices > li')
  const answer = (ids, a, say) => {
    /* The card that takes the answered one's place gets the cursor, so nothing scrolls under the pointer. */
    const mine = `[data-id="${ids[0]}"], [data-ids~="${ids[0]}"]`,
      at = [...document.querySelectorAll('.decide')].findIndex((li) => li.querySelector(mine))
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
        queueMicrotask(settle()) // the next drawing follows at once
        const back = results.flatMap((r) => r.changes || [])
        const kept = results.find((r) => r.result === 'known')
        App.toast(kept?.why || say, back.length ? 'Undo' : '', async () => {
          const open = settle()
          await App.undo(back, 'Undone.')
          open()
        })
        setTimeout(() => {
          const l = document.querySelectorAll('.decide'),
            li = l[Math.min(Math.max(at, 0), l.length - 1)]
          ;(li?.querySelector('.btn.main') || li?.querySelector('.btn') || App.$('#main h1'))?.focus({ preventScroll: true })
        }, 0)
      },
    )
  }
  on({
    utab: (e) => {
      U.tab = e.dataset.name
      U.most = 40
      render()
    },
    uwho: (e) => {
      U.who = e.dataset.to
      render()
    },
    uof: (e) => {
      U.of = e.dataset.to
      render()
    },
    umore: () => {
      U.most += 40
      render()
    },
    yes: (e) => answer([e.dataset.id], 'approved', 'Saved'),
    no: (e) => answer([e.dataset.id], 'rejected', 'Left out. It will not be asked again.'),
    noall: (e) => answer(e.dataset.ids.split(' '), 'rejected', 'Left out. It will not be asked again.'),
  })
  App.onSubmit({
    addlink: (f) => {
      const q = [...D.queue, ...D.aside].find((x) => x.id === f.dataset.id),
        l = R.readLink(f.querySelector('input').value)
      if (l.problem) return App.toast(l.problem)
      U.links[q.id] = l.value
      const close = settle()
      render()
      close()
      document.querySelector(`[data-do="yes"][data-id="${q.id}"]`)?.focus()
    },
  })
}
