/* One record: beside a list (peek) or on its own page. Every field is edited in place, says where it came from, and can go back. */
{
  const { D, S, R, T, on, render, value, screen, row, plain } = App,
    { html, icon, plural } = Kit
  Form.at('edit', () => S.edit)

  const isBlank = (r, f) => !r.values[f.name]
  /* Blanks worth filling, so a closed program is not "incomplete" for having no visa answer. */
  const asks = (r) =>
    T[r.type].fields.filter(
      (f) =>
        f.ask &&
        isBlank(r, f) &&
        (!f.askWhen || r.values[f.askWhen[0]] === f.askWhen[1]) &&
        !['Closed', 'Inactive'].includes(r.values.Status) &&
        !(r.type === 'material' && f.name === 'What it covers' && r.values.Link),
    )
  App.asks = asks
  function edit(r, name, more = {}) {
    const f = R.fieldOf(r.type, name),
      from = r.from?.[name]?.url,
      own = r.values[T[r.type].link]
    S.edit = Form.start(r.type, {
      record: r.id,
      open: [name],
      raw: { [name]: Kit.written(r.values[name]) },
      source: f.kind === 'link' ? '' : from || (R.needsSource(r.type) ? own : '') || '',
      guessed: true,
      ...more,
    })
  }
  const toField = (name) => {
    const i = document.getElementById(Form.idOf('edit', name))
    i?.scrollIntoView({ block: 'center' })
    ;(i?.matches('.pick') ? i.querySelector('input:checked') || i.querySelector('input') : i)?.focus()
  }
  /* Opens a record with one field ready to change. */
  App.openEdit = (r, name, more) => {
    edit(r, name, more)
    S.cell = null
    if (App.wide() && App.screens[S.at.name].peeks) {
      S.peek = r.id
      S.chat = null
      S.tab = 'details'
      render()
      toField(name)
    } else {
      S.nextEdit = S.edit
      App.go(r.id)
      S.after = () => toField(name)
    }
  }
  const back = (name, cell) =>
    document
      .querySelector(
        cell
          ? `[data-do="cell"][data-id="${cell.id}"][data-f="${CSS.escape(name)}"]`
          : `[data-do="edit"][data-f="${CSS.escape(name)}"]`,
      )
      ?.focus()
  function saveEdit() {
    const d = S.edit,
      J = Form.judge(d)
    d.tried = true
    if (!J.changes.length && !Object.keys(J.problems).length) {
      S.edit = null
      S.cell = null
      return render()
    }
    if (Object.keys(J.problems).length) {
      render()
      return Form.focusProblem('edit', J)
    }
    if (!App.signed('edit-me')) return render()
    const r = App.rec(d.record),
      name = J.changes[0]
    App.save(
      async () => Data.add(await Form.upload(Form.toItems(d, J)), { approve: !J.waits }),
      (results) => {
        const cell = S.cell
        S.edit = S.cell = null
        const x = results[0],
          ids = results.flatMap((y) => y.changes || [])
        App.toast(
          x?.result === 'saved'
            ? `${R.label(R.fieldOf(r.type, name))} saved`
            : x?.result === 'waiting'
              ? x.why || 'Sent to Updates for someone to check'
              : x?.why || 'That is already saved.',
          ids.length ? 'Undo' : '',
          () => App.undo(ids, 'Undone.'),
        )
        back(name, cell)
      },
    )
  }
  on({
    edit: (e) => {
      edit(App.rec(e.dataset.id), e.dataset.f)
      S.pop = ''
      S.cell = null
      render()
      const i = document.getElementById(Form.idOf('edit', e.dataset.f))
      ;(i?.matches('.pick') ? i.querySelector('input:checked') || i.querySelector('input') : i)?.focus()
      i?.select?.()
    },
    editoff: () => {
      const n = S.edit?.open[0],
        cell = S.cell
      S.edit = S.cell = null
      render()
      back(n || '', cell)
    },
    /* The same editor, opened under a cell of a list. */
    cell: (e) => {
      edit(App.rec(e.dataset.id), e.dataset.f)
      S.pop = ''
      S.cell = { id: e.dataset.id, f: e.dataset.f }
      render()
      toField(e.dataset.f)
    },
    rtab: (e) => {
      S.tab = e.dataset.to
      render()
    },
    stage: (e) => App.openEdit(App.rec(e.dataset.id), 'Status', { raw: { Status: e.dataset.v }, touched: ['Status'] }),
    editsave: saveEdit,
    addfor: (e) => {
      const r = App.rec(e.dataset.id),
        type = e.dataset.type,
        raw = {}
      for (const f of T[type].fields) if (f.kind === 'ref' && f.to === r.type) raw[f.name] = R.refValue(r)
      if (r.type === 'program' && R.fieldOf(type, 'Firm')) raw.Firm = r.values.Firm
      App.openAdd({ type, raw })
    },
    askabout: (e) => App.askAbout(App.rec(e.dataset.id)),
  })
  on({
    walk: (e) => {
      const { id, page } = e.dataset,
        tab = S.tab
      App.openRecord(id, !!page)
      if (!page) {
        S.tab = tab
        render()
      }
      document
        .querySelector(`#${page ? 'main' : 'peek'} [data-do=walk][aria-label="${e.getAttribute('aria-label')}"]`)
        ?.focus()
    },
  })
  App.onSubmit({ edit: saveEdit })
  App.keys.push((e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && S.edit && e.target.dataset?.d === 'edit') {
      e.preventDefault()
      saveEdit()
      return true
    }
  })

  function editor(r, f) {
    const J = Form.judge(S.edit)
    return html`<form class="editing" data-form="edit" data-key="editing-${f.name}">${Form.field('edit', S.edit, f, J)}${f.kind === 'link' ? '' : Form.source('edit', S.edit, J)}
      <div class="acts end">${App.who('edit-me')}<button type="button" class="btn quiet" data-do="editoff">Cancel</button><button class="btn main" aria-disabled="${!J.changes.length}" ${S.busy ? html`aria-busy="true"` : ''}>${J.waits && J.changes.length ? 'Send to Updates' : 'Save'}</button></div></form>`
  }
  App.editor = editor
  const by = (who) => (who === 'watcher' ? 'the job board check' : who)
  /* Most of a record comes from one page on one day. That is said once, and a line speaks up only when it differs. */
  const origin = (f, x) => (x?.at ? [x.url || '', x.by, Kit.dayOf(x.at)].join('|') : '')
  function common(r) {
    const n = {}
    for (const f of T[r.type].fields) {
      const k = r.values[f.name] && origin(f, r.from?.[f.name])
      if (k) (n[k] ||= []).push(r.from[f.name])
    }
    const top = Object.entries(n).sort((a, b) => b[1].length - a[1].length)[0]
    return top?.[1].length > 1 ? { key: top[0], from: top[1][0] } : { key: '' }
  }
  const says = (x, link, type) =>
    html`${link && x.url ? html`From <a href="${Kit.link(x.url)}" target="_blank" rel="noopener noreferrer">${Kit.site(x.url)}</a>, by` : 'Saved by'} ${by(x.by)}, ${Kit.ago(x.at)}${!x.url && R.needsSource(type) ? ', no public page yet' : ''}`
  const here = (r, f) => !S.cell && S.edit?.record === r.id && S.edit.open[0] === f.name
  function line(r, f, usual) {
    if (here(r, f)) return editor(r, f)
    const v = r.values[f.name],
      from = r.from?.[f.name],
      wait = App.waiting().filter((q) => q.record === r.id && q.column === f.name),
      can = !f.fixed && !D.readOnly
    return html`<div class="fact ${f.kind === 'long' && v ? 'tall' : ''}" data-key="fact-${f.name}"><dt>${App.fieldIcon(f)}<span>${R.label(f)}</span></dt><dd>${v ? value(r.type, f, v, r) : html`<span class="blank">Blank</span>${f.name === 'Deadline' && App.unread(r) ? html`<small class="from">The posting itself could not be opened yet, so check it there.</small>` : ''}`}
      ${r.over && f.name === 'Status' ? html`<small class="from">Its deadline has passed.</small>` : from?.at && v ? html`<small class="from">${origin(f, from) === usual ? '' : says(from, f.kind !== 'link', r.type)}${from.why ? html` ${from.why}` : ''}${from.quote ? Kit.words(from.quote) : ''}</small>` : ''}
      ${wait.length ? html`<a class="note" href="#updates">${wait.length > 1 ? `${wait.length} answers wait for you: ${wait.map((q) => plain(f, q.new)).join(' or ')}` : `Waiting for you: ${plain(f, wait[0].new)}`}</a>` : ''}</dd>
      ${can ? html`<button class="iconbtn" data-do="edit" data-id="${r.id}" data-f="${f.name}" aria-label="${v ? 'Edit' : 'Add'} ${R.label(f)}">${icon(v ? 'edit' : 'plus')}</button>` : ''}</div>`
  }
  /* Everything that points at this record, or that it points at, found from the schema's own links. */
  function related(r) {
    const out = [],
      name = R.refValue(r)
    for (const [k, t] of Object.entries(T)) {
      const refs = t.fields.filter((f) => f.kind === 'ref' && f.to === r.type)
      if (!refs.length) continue
      out.push([k, D.records.filter((x) => x.type === k && refs.some((f) => x.values[f.name] === name))])
    }
    if (r.type === 'program') {
      const firm = r.values.Firm
      for (const k of ['question', 'material']) {
        const i = out.findIndex((x) => x[0] === k),
          own = i >= 0 ? out[i][1] : []
        if (i >= 0)
          out[i][1] = [...own, ...D.records.filter((x) => x.type === k && x.values.Firm === firm && !own.includes(x))]
      }
      out.push([
        'program',
        D.records.filter((x) => x.type === 'program' && x.values.Firm === firm && x !== r),
        `More at ${firm}`,
      ])
    }
    return out
  }
  const change = (a, many) => {
    const f = a.field && R.fieldOf(App.rec(a.record)?.type || 'program', a.field)
    return html`<li class="event ${a.undone ? 'undone' : ''}" data-key="ev-${a.id}">${many && App.rec(a.record) ? App.mark(App.rec(a.record)) : ''}<span class="grow">${many ? html`<a href="#${a.record}" data-do="open" data-id="${a.record}"><b>${a.label}</b></a>` : ''}<span class="did">${a.field ? html`${R.label(f || { name: a.field })}: ${a.old ? html`<s>${plain(f, a.old)}</s> ` : ''}<b>${plain(f, a.value) || 'Blank'}</b>` : 'Added'}</span><small>${a.by === 'watcher' ? 'Saved on its own' : `By ${a.by}`}, ${many ? Kit.clock(a.at) : Kit.ago(a.at)}${Kit.link(a.source) ? html`, from <a href="${a.source}" target="_blank" rel="noopener noreferrer">${Kit.site(a.source)}</a>` : ''}${a.why ? `. ${a.why}` : ''}${a.quote ? Kit.words(a.quote) : ''}</small></span>${a.undone ? html`<span class="pill shut">Undone</span>` : D.readOnly ? '' : html`<button class="btn" data-do="undo" data-ids="${a.id}" aria-label="Undo ${a.label}${a.field ? ', ' + a.field : ''}">Undo</button>`}</li>`
  }
  App.event = change

  /* Where a program stands, as steps. Pressing one opens the change, filled in, so its source is still checked. */
  function path(r) {
    if (r.type !== 'program') return ''
    const now = r.values.Status,
      steps = [now === 'Estimated' ? 'Estimated' : 'Expected', 'Opened', 'Closed'],
      at = steps.indexOf(now),
      when = [
        r.values['Opened on'] ? '' : 'Not announced',
        r.values['Opened on'] ? Kit.day(r.values['Opened on']) : '',
        r.values.Deadline ? Kit.day(r.values.Deadline) : '',
      ]
    return html`<ol class="path" aria-label="Status">${steps.map((x, i) => html`<li class="${i < at ? 'past' : ''}"><button data-do="stage" data-id="${r.id}" data-v="${x}" aria-current="${i === at ? 'step' : 'false'}" aria-disabled="${i === at || !!D.readOnly}">${x}${when[i] ? html`<small>${when[i]}</small>` : ''}</button></li>`)}</ol>`
  }
  /* What to do about this record now, worked out from what is saved. */
  function next(r) {
    const out = [],
      v = r.values,
      link = Kit.link(v[T[r.type].link]),
      blanks = asks(r),
      wait = App.waiting().filter((q) => q.record === r.id),
      put = (i, title, small, act) =>
        out.push(
          html`<li><div class="row">${icon(i)}<span class="grow"><b>${title}</b>${small ? html`<small>${small}</small>` : ''}</span>${act || ''}</div></li>`,
        )
    const left = v.Status === 'Opened' && v.Deadline ? Kit.between(Kit.today(), v.Deadline) : null
    /* Some boards give the day they take the posting down, which can be a day too late. */
    const down = r.postings?.some((p) => p.ends && p.due === v.Deadline)
    if (left !== null)
      put(
        'calendar',
        `Apply ${down ? 'before' : 'by'} ${Kit.day(v.Deadline)}`,
        Kit.away(v.Deadline),
        link
          ? html`<a class="btn" href="${link}" target="_blank" rel="noopener noreferrer">Open${icon('out')}</a>`
          : '',
      )
    if (wait.length)
      put(
        'updates',
        `${plural(wait.length, 'answer')} ${wait.length === 1 ? 'waits' : 'wait'} for your decision`,
        [...new Set(wait.map((q) => q.column || 'New record'))].join(', '),
        html`<a class="btn" href="#updates">Decide</a>`,
      )
    if (blanks.length && !D.readOnly)
      put(
        'fill',
        `${plural(blanks.length, 'blank')} worth filling in`,
        blanks.map((f) => R.label(f)).join(', '),
        r.type === 'program' && link && Data.can.read
          ? html`<button class="btn" data-do="readposting" data-id="${r.id}">Read the posting</button>`
          : html`<button class="btn" data-do="edit" data-id="${r.id}" data-f="${blanks[0].name}">Fill in</button>`,
      )
    const firm = r.type === 'firm' ? R.titleOf(r) : r.type === 'program' ? v.Firm : '',
      open =
        firm && D.records.filter((x) => x.type === 'program' && x.values.Firm === firm && x.values.Status === 'Opened')
    if (r.type === 'firm' && open.length)
      put(
        'case',
        `${plural(open.length, 'program')} open now`,
        open
          .map((x) => x.values.Deadline)
          .filter(Boolean)
          .sort()
          .slice(0, 1)
          .map((d) => `The first closes ${Kit.day(d)}`)[0] || '',
        html`<button class="btn" data-do="listof" data-type="program" data-id="${r.id}">See ${open.length === 1 ? 'it' : 'them'}</button>`,
      )
    if (open?.length && !D.records.some((x) => x.type === 'question' && x.values.Firm === firm) && !D.readOnly)
      put(
        'question',
        `No interview questions for ${firm} yet`,
        'Paste a few from someone who interviewed there',
        html`<button class="btn" data-do="addfor" data-type="question" data-id="${r.id}">Add</button>`,
      )
    return out.length
      ? html`<section class="block next"><header><h3>Next steps</h3></header><ul class="rows">${out}</ul></section>`
      : ''
  }
  function body(r, page) {
    const t = T[r.type],
      link = Kit.link(r.values[t.link]),
      blanks = asks(r),
      facts = t.fields.filter((f) => f.name !== t.title && !(f.kind === 'long')),
      long = t.fields.filter((f) => f.kind === 'long' && f.name !== t.title),
      open = facts.filter((f) => r.values[f.name] || blanks.includes(f) || here(r, f)),
      rest = facts.filter((f) => !open.includes(f)),
      events = D.activity.filter((a) => a.record === r.id),
      most = common(r),
      up = t.parent && R.refRecord(R.fieldOf(r.type, t.parent), r.values[t.parent], D.records)
    const names = { program: 'Programs', question: 'Interview questions', material: 'Prep material', club: 'Clubs' },
      tab = S.tab || (page ? 'overview' : 'details')
    const facty = html`<section class="block facty"><header><h3>Details</h3></header><dl class="facts">${open.map((f) => line(r, f, most.key))}</dl>${rest.length ? html`<details class="rest" data-key="rest-${r.id}"><summary>${plural(rest.length, 'more field')} with nothing in ${rest.length > 1 ? 'them' : 'it'}</summary><dl class="facts">${rest.map((f) => line(r, f, most.key))}</dl></details>` : ''}${most.key ? html`<p class="hint usual">${says(most.from, true, r.type)}${open.some((f) => r.values[f.name] && r.from?.[f.name]?.at && origin(f, r.from[f.name]) !== most.key) ? ', unless a line says otherwise' : ''}.</p>` : ''}</section>`
    const longs = long.map((f) =>
      here(r, f)
        ? html`<section class="block" data-key="l-${f.name}">${editor(r, f)}</section>`
        : html`<section class="block prose" data-key="l-${f.name}"><header><h3>${R.label(f)}</h3>${D.readOnly ? '' : html`<button class="iconbtn" data-do="edit" data-id="${r.id}" data-f="${f.name}" aria-label="${r.values[f.name] ? 'Edit' : 'Add'} ${R.label(f)}">${icon(r.values[f.name] ? 'edit' : 'plus')}</button>`}</header>${r.values[f.name] ? html`<p class="long">${r.values[f.name]}</p>` : html`<p class="blank">Nothing written yet.</p>`}</section>`,
    )
    const posts =
      (r.postings || []).length > 1
        ? html`<section class="block"><header><h3>Postings</h3></header><ul class="rows">${r.postings.map((p) => html`<li><a class="row" href="${Kit.link(p.link)}" target="_blank" rel="noopener noreferrer"><span class="grow"><b>${p.place || Kit.site(p.link)}</b><small>${[p.opened && `Opened ${Kit.day(p.opened)}`, p.due && `closes ${Kit.day(p.due)}`].filter(Boolean).join(', ')}</small></span><span class="end">${App.pill(p.closed ? 'Closed' : 'Opened')}</span></a></li>`)}</ul></section>`
        : ''
    const links = related(r),
      count = links.reduce((n, x) => n + x[1].length, 0)
    const rel = links.map(
      ([k, list, title]) =>
        html`<section class="block" data-key="rel-${k}-${title ? 'more' : ''}"><header><h3>${title || names[k] || T[k].menu}<span class="count">${list.length}</span></h3>${title || D.readOnly ? '' : html`<button class="btn" data-do="addfor" data-type="${k}" data-id="${r.id}">${icon('plus')}Add</button>`}</header>${list.length ? html`<ul class="rows">${list.slice(0, page ? 12 : 5).map((x) => row(x, { icon: false }))}</ul>${list.length > (page ? 12 : 5) ? html`<button class="btn quiet" data-do="listof" data-type="${k}" data-id="${r.id}">See all ${list.length}</button>` : ''}` : html`<p class="blank">${title ? 'Nothing else saved here.' : 'None yet.'}</p>`}</section>`,
    )
    const past = html`<section class="block"><header><h3>Activity</h3></header>${events.length ? html`<ul class="events">${events.slice(0, 30).map((a) => change(a))}</ul>` : html`<p class="blank">No changes recorded yet.</p>`}</section>`
    const H = new Kit.Safe(page ? 'h1' : 'h2'),
      top = html`<div class="top">${App.mark(r)}<div class="grow"><${H} tabindex="-1">${App.star(r)}${R.titleOf(r)}</${H}><p class="sub">${up ? html`<a href="#${up.id}">${R.titleOf(up)}</a>` : r.type === 'question' || r.type === 'material' ? App.under(r) || t.one : [r.values['Firm type'], r.values.HQ, r.values.City, r.values.Country].filter(Boolean).join(', ')}${r.values.Status && r.type !== 'program' ? App.pill(r.values.Status) : ''}${App.limit(r)}</p></div></div>${path(r)}`
    const go = link
      ? html`<a class="btn main" href="${link}" target="_blank" rel="noopener noreferrer">${{ program: r.values.Status === 'Closed' ? 'Open the posting' : 'Open the application', firm: 'Open the student page', school: 'Open the career office', club: 'Open the website' }[r.type] || 'Open the link'}${icon('out')}</a>`
      : ''
    const copy = html`<button class="iconbtn" data-do="copy" data-text="${R.nameOf(r)}${link ? '\n' + link : ''}" data-say="Name and link copied." aria-label="Copy the name and link">${icon('copy')}</button>`
    /* The record before and after this one, in the order of the list it was opened from. */
    const order = App.order || [],
      at = order.indexOf(r.id),
      walk =
        at < 0 || order.length < 2
          ? ''
          : html`<span class="walk">${at + 1} of ${order.length}<button class="iconbtn" data-do="walk" data-id="${order[at - 1] || ''}" data-page="${page ? 1 : ''}" aria-disabled="${!at}" aria-label="Previous">${icon('down', 'up')}</button><button class="iconbtn" data-do="walk" data-id="${order[at + 1] || ''}" data-page="${page ? 1 : ''}" aria-disabled="${at === order.length - 1}" aria-label="Next">${icon('down')}</button></span>`
    /* On its own page each kind of related record is a table of its own. The one that matters most is on the overview too. */
    const full = ([k, list, title]) =>
      html`<section class="block" data-key="full-${k}-${title ? 'more' : ''}"><header><h3>${title || names[k] || T[k].menu}<span class="count">${list.length}</span></h3>${title || D.readOnly ? '' : html`<button class="btn" data-do="addfor" data-type="${k}" data-id="${r.id}">${icon('plus')}Add</button>`}</header>${list.length ? App.grid(k, list, k === 'program' ? 'Cycle' : '', { skip: T[k].fields.filter((f) => f.kind === 'ref' && (f.to === r.type || (r.type === 'program' && f.to === 'firm'))).map((f) => f.name) }) : html`<p class="blank">${title ? 'Nothing else saved here.' : 'None yet.'}</p>`}</section>`
    const tabs = (l) =>
      html`<div class="tabs" role="group" aria-label="Show">${l.map(([k, name, n]) => html`<button data-do="rtab" data-to="${k}" aria-pressed="${tab === k}">${name}${n ? html`<span class="count">${n}</span>` : ''}</button>`)}</div>`
    if (page)
      return html`${App.head({ mark: App.tile(r.type), crumb: [t.many, t.menu], title: r.id, h1: false, acts: html`${walk}${copy}${go}` })}<div class="record"><div class="side">${top}${facty}</div><div class="rest-of">${tabs([['overview', 'Overview'], ...links.map(([k, l, title]) => ['rel-' + k + (title ? '-more' : ''), title || names[k] || T[k].menu, l.length]).filter((x) => x[2]), ['activity', 'Activity', events.length]])}<div class="tabbed">${
        tab === 'activity'
          ? past
          : tab.startsWith('rel-')
            ? links.filter(([k, , title]) => tab === 'rel-' + k + (title ? '-more' : '')).map(full)
            : html`${next(r)}${longs}${posts}${links
                .filter((x) => x[1].length)
                .slice(0, 1)
                .map(
                  full,
                )}${links.filter((x) => !x[1].length && !x[2]).slice(0, 4).length && !D.readOnly ? html`<section class="block"><header><h3>Nothing yet</h3></header><div class="quick">${links.filter((x) => !x[1].length && !x[2]).map(([k]) => html`<button class="btn" data-do="addfor" data-type="${k}" data-id="${r.id}">${icon('plus')}${names[k] || T[k].menu}</button>`)}</div></section>` : ''}`
      }</div></div></div>`
    return html`<header class="head">${App.tile(r.type)}<span class="here">${t.one[0].toUpperCase() + t.one.slice(1)}</span><div class="acts">${walk}${copy}<a class="iconbtn" href="#${r.id}" aria-label="Open the full page">${icon('open')}</a><button class="iconbtn" data-do="unpeek" aria-label="Close">${icon('close')}</button></div></header>
      <div class="panel">${top}${tabs([
        ['details', 'Details'],
        ['related', 'Related', count],
        ['activity', 'Activity', events.length],
      ])}${tab === 'activity' ? past : tab === 'related' ? html`${posts}${rel}` : html`${next(r)}${longs}${facty}`}</div>
      <footer class="foot">${Data.can.ask ? html`<button class="btn" data-do="askabout" data-id="${r.id}">${icon('ask')}Ask about this</button>` : ''}${go}</footer>`
  }
  /* What the open record can do, for the search box. A field to change shows only once it is named. */
  App.offers.push((q) => {
    const r = App.rec(S.peek || (S.at.name === 'record' ? S.at.arg : ''))
    if (!r) return []
    const link = Kit.link(r.values[T[r.type].link]),
      d = { dataset: { id: r.id } },
      blanks = asks(r),
      on = S.stars.includes(r.id)
    return [
      ...(Data.can.ask ? [['record', 'Ask about this', 'ask', () => App.askAbout(r), 'A']] : []),
      ...(link
        ? [
            [
              'record',
              r.type === 'program' ? 'Open the application' : 'Open its page',
              'out',
              () => window.open(link, '_blank', 'noopener'),
              '',
              'link website posting',
            ],
          ]
        : []),
      ['record', on ? 'Take the star off' : 'Star this', 'star', () => App.acts.star(d), '', 'favorite keep'],
      [
        'record',
        'Copy the name and link',
        'copy',
        () =>
          App.acts.copy({ dataset: { text: R.nameOf(r) + (link ? '\n' + link : ''), say: 'Name and link copied.' } }),
      ],
      ...(S.peek ? [['record', 'Open the full page', 'open', () => App.openRecord(r.id, true)]] : []),
      ...(blanks.length && !D.readOnly && link && r.type === 'program' && Data.can.read
        ? [['record', 'Read the posting for its blanks', 'fill', () => App.acts.readposting(d)]]
        : []),
      ...(q && !D.readOnly
        ? T[r.type].fields
            .filter((f) => !f.fixed)
            .map((f) => ['record', `Change ${R.label(f)}`, 'edit', () => App.openEdit(r, f.name), '', 'edit set'])
        : []),
    ]
  })
  App.peek = (r) => body(r, false)
  screen(
    'record',
    (id) =>
      App.rec(id)
        ? body(App.rec(id), true)
        : html`<div class="page"><h1 tabindex="-1">Not saved any more</h1>${App.empty('That record is gone', 'It was taken out, or the link is wrong.', html`<a class="btn" href="#home">Go to Home</a>`)}</div>`,
    {
      enter: () => {
        S.tab = ''
      },
    },
  )
}
