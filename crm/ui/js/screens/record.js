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
    ;(i?.matches('.pick') ? i.querySelector('input:checked') || i.querySelector('input') : i)?.focus({ preventScroll: true })
  }
  /* Opens a record with one field ready to change. The editor always opens over the page, under its field, so nothing moves. */
  const under = (id, f) => ({ id, f, in: 'record' })
  App.openEdit = (r, name, more) => {
    edit(r, name, more)
    S.cell = under(r.id, name)
    if (App.wide() && App.screens[S.at.name].peeks) {
      App.openPeek(r.id)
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
        cell && cell.in !== 'record'
          ? `[data-do="cell"][data-id="${cell.id}"][data-f="${CSS.escape(name)}"]${cell.at ? `[data-at="${CSS.escape(cell.at)}"]` : ''}`
          : `[data-do="edit"][data-f="${CSS.escape(name)}"]`,
      )
      ?.focus()
  /* The value that was saved answers once among the details. So does the one an Undo puts back. In a table its row does (list.js). */
  const answered = (id, name, cell) => {
    if (!cell || cell.in === 'record')
      Motion.answer(document.querySelector(`[data-do="edit"][data-id="${id}"][data-f="${CSS.escape(name)}"]`)?.closest('.fact, .block'))
  }
  function saveEdit() {
    const d = S.edit,
      J = Form.judge(d)
    d.tried = true
    if (!J.changes.length && !Object.keys(J.problems).length) {
      S.edit = null
      S.cell = null
      return App.drawCell()
    }
    if (Object.keys(J.problems).length) {
      render()
      return Form.focusProblem('edit', J)
    }
    const r = App.rec(d.record),
      name = J.changes[0],
      cell = S.cell
    App.save(
      async () => Data.add(await Form.upload(Form.toItems(d, J)), { approve: !J.waits }),
      (results) => {
        const still = S.edit === d // or another value was opened while this one was being saved: that one stays, with its text
        if (still) S.edit = S.cell = null
        const x = results[0],
          ids = results.flatMap((y) => y.changes || [])
        App.toast(
          x?.result === 'saved'
            ? `${R.label(R.fieldOf(r.type, name))} saved`
            : x?.result === 'waiting'
              ? x.why || 'Sent to Updates for someone to check'
              : x?.why || 'That is already saved.',
          ids.length ? 'Undo' : '',
          async () => {
            await App.undo(ids, 'Undone.')
            answered(r.id, name, cell)
          },
        )
        if (still) back(name, cell)
        if (x?.result === 'saved') queueMicrotask(() => answered(r.id, name, cell)) // after the drawing that follows
      },
    )
  }
  on({
    edit: (e) => {
      edit(App.rec(e.dataset.id), e.dataset.f)
      S.pop = ''
      S.cell = under(e.dataset.id, e.dataset.f)
      S.peek && S.cell?.in === 'record' ? App.drawPeek() : render()
      const i = document.getElementById(Form.idOf('edit', e.dataset.f))
      ;(i?.matches('.pick') ? i.querySelector('input:checked') || i.querySelector('input') : i)?.focus({
        preventScroll: true,
      })
      i?.select?.()
    },
    editoff: () => {
      const n = S.edit?.open[0],
        cell = S.cell
      S.edit = S.cell = null
      S.peek && cell?.in === 'record' ? App.drawPeek() : App.drawCell()
      back(n || '', cell)
    },
    /* The same editor, opened under a cell of a list. */
    cell: (e) => {
      edit(App.rec(e.dataset.id), e.dataset.f)
      S.pop = ''
      S.cell = { id: e.dataset.id, f: e.dataset.f, at: e.dataset.at } // `at`: the group, for a row that stands in two
      App.drawCell()
      toField(e.dataset.f)
    },
    rtab: (e) => {
      const same = S.tab === e.dataset.name,
        box = e.closest?.('.panel, .belongs')
      S.tab = e.dataset.name
      S.source = ''
      App.drawPeek()
      /* What the tab holds comes in; the tabs and what is above them stay. */
      if (!same)
        for (const part of box?.querySelectorAll(':scope > .tabs ~ *') || [])
          Motion.play(part, [{ opacity: 0 }, { opacity: 1 }])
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
    restof: (e) => {
      S.blanks = S.blanks === e.dataset.id ? '' : e.dataset.id
      App.drawPeek()
    },
    sourceof: (e) => {
      S.tab = 'sources'
      S.source = e.dataset.f
      App.drawPeek()
      document.querySelector(`[data-source="${CSS.escape(e.dataset.f)}"]`)?.scrollIntoView({ block: 'center' })
    },
    askabout: (e) => App.askAbout(App.rec(e.dataset.id)),
  })
  on({
    walk: (e) => {
      const { id, page } = e.dataset
      App.openRecord(id, !!page, S.tab, true) // the next one opens at the same tab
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
      <div class="acts end"><button type="button" class="btn quiet" data-do="editoff">Cancel</button><button class="btn main" aria-disabled="${!J.changes.length}" ${S.busy ? html`aria-busy="true"` : ''}>${J.waits && J.changes.length ? 'Send to Updates' : 'Save'}</button></div></form>`
  }
  App.editor = editor
  const { by } = App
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
  const here = (r, f) => S.cell?.in === 'record' && S.edit?.record === r.id && S.edit.open[0] === f.name
  const over = (r, f) =>
    here(r, f)
      ? html`<div class="pop cellpop" popover="manual" data-key="cellpop">${editor(r, f)}</div>`
      : ''
  /* Where one value came from, when it is not where the others came from: a small mark that says it and opens the page. */
  function origins(r, f, from, usual) {
    if (r.over && f.name === 'Status') return html`<small class="from">Its deadline has passed.</small>`
    if (!from?.at || (origin(f, from) === usual && !from.why && !from.quote)) return ''
    const say = `${Kit.link(from.url) ? `From ${Kit.site(from.url)}, saved by` : 'Saved by'} ${by(from.by)}, ${Kit.ago(from.at)}.${from.why ? ` ${from.why}` : ''}${from.quote ? (Kit.ours(from.quote) ? ` ${from.quote}` : ` “${from.quote}”`) : ''}`
    return html`<a class="origin" href="#${r.id}" data-do="sourceof" data-f="${f.name}" title="${say}" aria-label="${say}">${icon(Kit.link(from.url) ? 'link' : 'lines')}</a>`
  }
  /* The chain behind one fact, down to a page: what it says, how it is known, and what that rests on in turn. */
  const KNOWN = {
    stated: ['open', 'Quoted'],
    page: ['', 'From a page'],
    worked: ['soon', 'Worked out'],
    person: ['', 'Typed in'],
    none: ['bad', 'No page kept'],
  }
  function chain(p, top = true) {
    const f = R.fieldOf(p.record.type, p.name) || { name: p.name, kind: 'text' },
      [tone, word] = KNOWN[p.kind],
      page = Kit.link(p.url)
    return html`<div class="proof"><div class="claim"><span class="grow"><small>${top ? R.label(f) : html`${R.label(f)} of <a href="#${p.record.id}" data-do="open" data-id="${p.record.id}">${R.titleOf(p.record)}</a>`}</small><b>${f.kind === 'link' ? Kit.site(p.value) : plain(f, p.value) || p.value}</b></span><span class="pill ${tone}">${word}</span></div>${p.quote ? html`<p class="saysit">${Kit.words(p.quote)}</p>` : ''}${p.why ? html`<p>${p.why}</p>` : ''}${p.whole && page ? html`<p>Saved with the rest of the record. The words were not kept for this fact alone.</p>` : ''}${p.at ? html`<p class="when-by">${page ? html`<a href="${page}" target="_blank" rel="noopener noreferrer">${Kit.site(page)}⁠${icon('out')}</a>` : 'No public page yet'}<span>${by(p.by)}, ${Kit.day(Kit.dayOf(p.at))}</span></p>` : ''}${p.from.length ? html`<div class="rests">${p.from.map((x) => chain(x, false))}</div>` : ''}</div>`
  }
  /* Each fact of a record with its chain, in the order of its details, then what the CRM worked out about it. */
  function sources(r) {
    const t = T[r.type],
      lead = t.lead || [],
      names = [...lead, ...t.fields.map((f) => f.name).filter((n) => !lead.includes(n)), ...(t.worked || []).map((w) => w.name)],
      l = names.map((n) => R.proof(r, n, D.records, Kit.today())).filter((p) => p.value),
      n = (k) => l.filter((p) => p.kind === k).length,
      sum = Object.entries(KNOWN).map(([k, [, word]]) => n(k) && `${n(k)} ${word.toLowerCase()}`).filter(Boolean)
    return html`<section class="block sources"><p class="hint">${plural(l.length, 'fact')}: ${sum.join(', ')}.${n('none') ? ' No page kept means it came with the first lists, before the CRM saved where things are from.' : ''}</p>${l.map((p) => html`<div class="sourced ${S.source === p.name ? 'on' : ''}" data-key="src-${p.name}" data-source="${p.name}">${chain(p)}</div>`)}</section>`
  }
  /* What a blank means. A posting that was read and says nothing is an answer; the firm's own rule on visas stands in for it. */
  function blank(r, f) {
    if (f.name === 'Deadline' && App.unread(r)) return html`<span class="blank">Not read yet, check the posting</span>`
    if (f.name === 'Visa sponsorship' && r.type === 'program') {
      const s = R.sponsors(r, D.records)
      if (s.firm) return html`<span class="what">${s.value}</span><small class="from">${App.visaFrom(s)}</small>`
    }
    return html`<span class="blank">${(T[r.type].lead || []).includes(f.name) && (r.postings || []).some((p) => p.read) ? 'Not stated' : 'Not known yet'}</span>`
  }
  function line(r, f, usual) {
    const v = f.name === 'Visa sponsorship' && r.type === 'program' && R.sponsors(r, D.records).firm ? '' : r.values[f.name],
      from = r.from?.[f.name],
      wait = App.waiting().filter((q) => q.record === r.id && q.column === f.name),
      can = !f.fixed && !D.readOnly
    return html`<div class="fact ${here(r, f) ? 'open' : ''} ${v?.length > 50 && f.kind === 'text' && T[r.type].roomy ? 'wide' : ''}" data-key="fact-${f.name}"><dt><span>${R.label(f)}</span></dt><dd>${v ? html`<span class="what" title="${f.kind === 'text' ? v : ''}">${value(r.type, f, v, r)}</span>${origins(r, f, from, usual)}` : blank(r, f)}
      ${wait.length ? html`<a class="note" href="#updates">${wait.length > 1 ? `${wait.length} answers wait for you: ${wait.map((q) => plain(f, q.new)).join(' or ')}` : `Waiting for you: ${plain(f, wait[0].new)}`}</a>` : ''}</dd>
      ${can ? html`<button class="iconbtn" data-do="edit" data-id="${r.id}" data-f="${f.name}" aria-label="${v ? 'Edit' : 'Add'} ${R.label(f)}">${icon(v ? 'edit' : 'plus')}</button>` : ''}${over(r, f)}</div>`
  }
  /* Everything that points at this record, or that it points at, found from the schema's own links. */
  const day = (x) => x.values.Date || /\d{4}(-\d\d)?/.exec(x.values.Period || '')?.[0] || ''
  function related(r) {
    const out = [],
      name = R.refValue(r)
    for (const [k, t] of Object.entries(T)) {
      const refs = t.fields.filter((f) => f.kind === 'ref' && f.to === r.type)
      if (!refs.length) continue
      const l = D.records.filter((x) => x.type === k && refs.some((f) => x.values[f.name] === name))
      /* The latest first where most of it is past, and by its own order where the schema sorts by a list. */
      const by = R.fieldOf(k, t.group || '')
      if (t.latest) l.sort((a, b) => (day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : 0))
      else if (t.family === undefined && t.tab && by?.kind === 'list') l.sort((a, b) => R.rank(R.schema.lists[by.list], a.values[by.name]) - R.rank(R.schema.lists[by.list], b.values[by.name]) || (R.titleOf(a) < R.titleOf(b) ? -1 : 1))
      out.push([k, l])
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
    return html`<li class="event ${a.undone ? 'undone' : ''}" data-key="ev-${a.id}">${many && App.rec(a.record) ? App.mark(App.rec(a.record)) : ''}<span class="grow">${many ? html`<a href="#${a.record}" data-do="open" data-id="${a.record}"><b>${a.label}</b></a>` : ''}<span class="did">${a.field ? html`${R.label(f || { name: a.field })}: ${a.old ? html`<s>${plain(f, a.old)}</s> ` : ''}<b>${plain(f, a.value) || 'Blank'}</b>` : a.into ? html`Joined with <b>${a.old}</b>` : a.old && !a.value ? 'Taken out' : 'Added'}</span><small>${a.by === 'watcher' ? 'Saved on its own' : `By ${by(a.by)}`}, ${many ? Kit.clock(a.at) : Kit.ago(a.at)}${Kit.link(a.source) ? html`, from <a href="${a.source}" target="_blank" rel="noopener noreferrer">${Kit.site(a.source)}</a>` : ''}${a.why ? `. ${a.why}` : ''}${a.quote ? Kit.words(a.quote) : ''}</small></span>${a.undone ? html`<span class="pill shut">Undone</span>` : D.readOnly || (a.was && !a.into) ? '' : html`<button class="btn" data-do="undo" data-ids="${a.id}" aria-label="Undo ${a.label}${a.field ? ', ' + a.field : ''}">Undo</button>`}</li>`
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
    if (r.type === 'firm' && open.length > roles(r).length)
      put(
        'case',
        `${R.kindsOf(open)} open now`,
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
  /* `roles` and the rest below are used by next() above, once a record is drawn. */
  const outTo = (url, say, main = true, tip = '') =>
    html`<a class="btn ${main ? 'main' : ''}" href="${Kit.link(url)}" target="_blank" rel="noopener noreferrer" ${tip ? html`title="${tip}"` : ''}>${say}${icon('out')}</a>`
  const roles = (firm, cycle) => (firm ? R.openPostings(firm, D.records, Kit.today(), cycle) : [])
  const firmOf = (r) => (r.type === 'firm' ? r : R.refRecord(R.fieldOf('program', 'Firm'), r.values.Firm, D.records))
  /* The one thing to press. It opens the posting where people apply, and says so when all there is is a careers page. */
  function button(r, link) {
    const name = R.titleOf(r)
    if (r.type === 'program') {
      const kind = R.linkKind(link, name),
        shut = r.values.Status === 'Closed'
      if (kind === 'posting') return outTo(link, shut ? 'Open the posting' : 'Open the application')
      if (kind === 'program') return outTo(link, 'Open the program page')
      const page = link || Kit.link(firmOf(r)?.values['Early careers page'])
      return page ? outTo(page, 'Open the careers page', true, 'The posting itself is not saved yet') : ''
    }
    if (r.type === 'firm') {
      const l = roles(r)
      if (l.length) return outTo(l[0].values['Application link'], 'Open the job posting', true, R.titleOf(l[0]))
      return link ? outTo(link, 'Open the careers page') : ''
    }
    if (r.type === 'search' && Kit.link(r.values['Sign-up page'])) return outTo(r.values['Sign-up page'], 'Open the sign-up page')
    return link ? outTo(link, { search: 'Open the website', headhunter: 'Open the source', client: 'Open the source', timing: 'Open the source', school: 'Open the career office', club: 'Open the website' }[r.type] || 'Open the link') : ''
  }
  /* A firm's open postings, each a press away from its page. For a program that is only a firm's general line, those of its season. */
  function postingsOf(r) {
    if (r.type !== 'firm' && (r.type !== 'program' || R.linkKind(Kit.link(r.values['Application link']), R.titleOf(r)) === 'posting')) return ''
    const l = roles(firmOf(r), r.type === 'program' ? r.values.Cycle : ''),
      most = S.roles === r.id ? l.length : 4,
      cut = (s) => s.replace(/^(20\d\d|Summer 20\d\d)\s*[|–-]?\s*/, '')
    if (!l.length) return ''
    return html`<section class="block roles"><header><h3>${r.type === 'firm' ? 'Open postings' : `Open postings at ${r.values.Firm}`}<span class="count">${l.length}</span></h3></header><ul class="rows">${l.slice(0, most).map((x) => html`<li data-key="role-${x.id}"><div class="row"><a class="grow" href="#${x.id}" data-do="open" data-id="${x.id}"><b>${cut(R.titleOf(x))}</b><small>${[x.values.Cycle, x.values.Location, x.values['Visa sponsorship'] && `Sponsorship: ${x.values['Visa sponsorship']}`].filter(Boolean).join(' · ')}</small></a>${x.values.Deadline ? html`<span class="end when ${App.daysLeft(x) <= 7 ? 'hot' : ''}">${Kit.day(x.values.Deadline)}</span>` : ''}<a class="iconbtn" href="${Kit.link(x.values['Application link'])}" target="_blank" rel="noopener noreferrer" aria-label="Open the posting: ${R.titleOf(x)}">${icon('out')}</a></div></li>`)}</ul>${l.length > 4 ? html`<button class="btn quiet restof" data-do="moreroles" data-id="${r.id}" aria-expanded="${most > 4}">${most > 4 ? 'Show fewer' : `Show all ${l.length}`}</button>` : ''}</section>`
  }
  /* When its summer program opened and closed in each season, so the next one can be told from the last. */
  const CYCLES = R.schema.lists.Cycle.filter((c) => /^Summer 20\d\d$/.test(c)).sort().reverse()
  const moved = (n) => (n === null ? '' : !n ? 'Same day as the season before' : `${plural(Math.abs(n), 'day')} ${n > 0 ? 'earlier' : 'later'} than the season before`)
  App.moved = moved
  function timing(r) {
    const firm = ['firm', 'program'].includes(r.type) && firmOf(r),
      l = firm ? R.seasons(firm, D.records, CYCLES, r.type === 'program' ? R.sideOf(r.values) : undefined).filter((x) => x.opened || x.due) : []
    if (l.length < 2) return ''
    return html`<section class="block timing"><header><h3>Season by season</h3></header><ul class="rows">${l.map((x) => html`<li data-key="tm-${x.cycle}"><a class="row" href="#${(x.from || x.dueFrom).id}" data-do="open" data-id="${(x.from || x.dueFrom).id}"><span class="grow"><b>${x.cycle}</b><small>${[x.opened ? `Opened ${Kit.written(x.opened)}` : 'Opening day not known', x.due && `closed ${Kit.written(x.due)}`.replace('closed', x.due >= Kit.today() ? 'closes' : 'closed')].filter(Boolean).join(', ')}</small></span>${x.moved === null ? '' : html`<span class="end ${x.moved > 0 ? 'sooner' : ''}">${x.moved ? `${Math.abs(x.moved)} days ${x.moved > 0 ? 'earlier' : 'later'}` : 'Same day'}</span>`}</a></li>`)}</ul></section>`
  }
  on({
    moreroles: (e) => {
      S.roles = S.roles === e.dataset.id ? '' : e.dataset.id
      App.drawPeek()
    },
  })
  const NAMES = { program: 'Programs', question: 'Interview questions', material: 'Prep material', club: 'Clubs' },
    /* What a kind is called on the page of another: a search firm's clients are, on the page of one of them, its headhunters. */
    called = (k, r) => (k === 'client' && r.type === 'firm' ? 'Headhunters' : NAMES[k] || (T[k].family || r.type !== 'search' ? T[k].menu : T[k].tab || T[k].menu)),
    /* Such a one goes by the record that it leads to. */
    other = (k, x, r) => (R.fieldOf(k, T[k].title).to === r.type && R.refRecord(R.fieldOf(k, T[k].parent || ''), x.values[T[k].parent], D.records)) || x
  /* The parts of a record. Beside a list they stand under each other; on a page of its own they share one screen. */
  function parts(r, page) {
    const t = T[r.type],
      blanks = asks(r),
      lead = (t.lead || []).map((n) => R.fieldOf(r.type, n)),
      reach = Query.reach(r, D.records), // an event of several schools names them in a part of its own
      facts = [...lead, ...t.fields.filter((f) => f.name !== t.title && f.kind !== 'long' && !lead.includes(f) && !(reach && [reach.field, reach.named && 'Colleges'].includes(f.name)))],
      /* Where it is, whether it sponsors and when it closes show even when nobody knows yet: that is an answer too. */
      must = lead.slice(0, r.type === 'program' ? 3 : 1),
      open = facts.filter((f) => r.values[f.name] || must.includes(f) || blanks.includes(f) || here(r, f)),
      rest = facts.filter((f) => !open.includes(f)),
      all = S.blanks === r.id,
      most = common(r),
      up = t.parent && R.refRecord(R.fieldOf(r.type, t.parent), r.values[t.parent], D.records),
      link = Kit.link(r.values[t.link]),
      links = related(r)
    const details = html`<section class="block facty"><header><h3>Details</h3></header><dl class="facts">${open.map((f) => line(r, f, most.key))}</dl>${rest.length && !D.readOnly ? html`${all ? html`<dl class="facts rest">${rest.map((f) => line(r, f, most.key))}</dl>` : ''}<button class="btn quiet restof" data-do="restof" data-id="${r.id}" aria-expanded="${all}">${all ? 'Hide the empty fields' : `Show ${plural(rest.length, 'empty field')}`}</button>` : ''}${most.key ? html`<p class="hint usual">${says(most.from, true, r.type)}.</p>` : ''}</section>`
    const long = t.fields
      .filter((f) => f.kind === 'long' && f.name !== t.title && (!page || r.values[f.name] || here(r, f)))
      .map(
        (f) =>
          html`<section class="block prose" data-key="l-${f.name}"><header><h3>${R.label(f)}</h3>${D.readOnly ? '' : html`<button class="iconbtn" data-do="edit" data-id="${r.id}" data-f="${f.name}" aria-label="${r.values[f.name] ? 'Edit' : 'Add'} ${R.label(f)}">${icon(r.values[f.name] ? 'edit' : 'plus')}</button>`}</header>${r.values[f.name] ? html`<p class="long">${r.values[f.name]}</p>` : html`<p class="blank">Nothing written yet.</p>`}${over(r, f)}</section>`,
      )
    const posts =
      (r.postings || []).length > 1
        ? html`<section class="block"><header><h3>Postings<span class="count">${r.postings.length}</span></h3></header><ul class="rows">${r.postings.map((p) => html`<li><a class="row" href="${Kit.link(p.link)}" target="_blank" rel="noopener noreferrer"><span class="grow"><b>${p.place || Kit.site(p.link)}</b><small>${[p.opened && `Opened ${Kit.day(p.opened)}`, p.due && `closes ${Kit.day(p.due)}`].filter(Boolean).join(', ')}</small></span><span class="end">${App.pill(p.closed ? 'Closed' : 'Opened')}</span></a></li>`)}</ul></section>`
        : ''
    /* Each school's own page for the event. */
    const schools = reach
      ? html`<section class="block"><header><h3>${reach.field !== 'School' ? 'Headhunters' : r.type !== 'event' ? 'Universities' : reach.named ? 'Colleges' : reach.at.length > 1 ? 'Listed by' : 'Run by'}${reach.at.length > 1 ? html`<span class="count">${reach.at.length}</span>` : ''}</h3></header><ul class="rows">${reach.at.map(({ name, event }) => {
          const s = R.refRecord(R.fieldOf(r.type, reach.field), name, D.records),
            to = !reach.named && Kit.link(event?.values[t.link]),
            says = html`<b>${s ? R.titleOf(s) : name}</b>${!reach.named && event?.values.Time ? html`<small>${event.values.Time}</small>` : ''}`
          return html`<li data-key="at-${name}"><div class="row">${s ? App.mark(s) : App.mono(name)}${s ? html`<a class="grow" href="#${s.id}" data-do="open" data-id="${s.id}">${says}</a>` : html`<span class="grow">${says}</span>`}${to ? html`<a class="iconbtn" href="${to}" target="_blank" rel="noopener noreferrer" aria-label="Open the ${r.type === 'event' ? 'event page' : 'source'} of ${name}">${icon('out')}</a>` : ''}</div></li>`
        })}</ul></section>`
      : ''
    const events = D.activity.filter((a) => a.record === r.id),
      past = events.length
        ? html`<ul class="events">${events.slice(0, 30).map((a) => change(a))}</ul>`
        : html`<p class="blank">No changes recorded yet.</p>`
    const H = new Kit.Safe(page ? 'h1' : 'h2'),
      top = html`<div class="top">${App.mark(r)}<div class="grow"><${H} tabindex="-1">${App.titled(r)}</${H}><p class="sub">${reach?.field === t.parent ? App.reach(r, page ? 'page' : 'peek') : up ? html`<a href="#${up.id}">${R.titleOf(up)}</a>` : r.type === 'question' || r.type === 'material' ? App.under(r) || t.one : ''}${(r.type === 'program' ? [r.values.Cycle, r.values.Location] : [r.values['Firm type']?.replaceAll('; ', ', '), r.values.Standing, r.values.HQ, r.values.City, r.values.Country]).filter(Boolean).map((x) => html`<span>${x}</span>`)}${r.values.Status && r.type !== 'program' ? App.pill(r.values.Status) : ''}${App.limit(r)}</p></div>${App.star(r)}</div>`
    const go = button(r, link)
    /* The record before and after this one, in the order of the list it was opened from. */
    const order = [...new Set(App.order || [])], // a firm that stands in two groups is one step
      at = order.indexOf(r.id),
      walk =
        at < 0 || order.length < 2
          ? ''
          : html`<span class="walk"><span>${at + 1} of ${order.length}</span><button class="iconbtn" data-do="walk" data-id="${order[at - 1] || ''}" data-page="${page ? 1 : ''}" aria-disabled="${!at}" aria-label="Previous">${icon('down', 'up')}</button><button class="iconbtn" data-do="walk" data-id="${order[at + 1] || ''}" data-page="${page ? 1 : ''}" aria-disabled="${at === order.length - 1}" aria-label="Next">${icon('down')}</button></span>`
    return { t, details: html`${details}${schools}`, long, posts, events, past, top, go, walk, links, roles: postingsOf(r), timing: timing(r) }
  }
  const tabsOf = (l, on) =>
    App.tabs(
      'Show',
      l.map(([k, name, n]) => ({ name, n: n || undefined, do: 'rtab', data: k, on: on === k })),
    )
  const addBtn = (r, k) =>
    D.readOnly
      ? ''
      : html`<button class="btn" data-do="addfor" data-type="${k}" data-id="${r.id}">${icon('plus')}Add ${T[k].one}</button>`
  /* On its own page: what it is on top, its details and the next steps beside each other, and what belongs to it in one card
     with tabs, which takes the height that is left and scrolls inside. */
  function whole(r) {
    const { t, details, long, posts, events, past, top, go, walk, links, roles, timing } = parts(r, true),
      key = ([k, , title]) => 'rel-' + k + (title ? '-more' : ''),
      full = links.filter((x) => x[1].length),
      all = [...full, ...links.filter((x) => !x[1].length && !x[2])],
      named = (x) => [key(x), x[2] || called(x[0], r), x[1].length], // what has something in it comes first, so the open tab is always in view
      tab = [...all.map(key), 'activity', 'sources'].includes(S.tab) ? S.tab : full[0] ? key(full[0]) : 'activity',
      now = all.find((x) => key(x) === tab),
      steps = next(r)
    return html`${App.head({ mark: App.tile(r.type), crumb: [t.many, t.menu], title: html`<span title="${R.titleOf(r)}">${R.titleOf(r)}</span>`, h1: false, acts: html`${walk}${go}` })}
      <div class="record"><header class="hero">${top}${path(r)}</header>
        <div class="card-of what-it-is">${details}</div>
        <aside class="card-of beside">${roles}${steps}${timing}${long}${posts}${roles || steps || timing || long.length || posts ? '' : html`<section class="block"><header><h3>Next steps</h3></header><p class="blank">Nothing to do here now.</p></section>`}</aside>
        <section class="card-of belongs">${tabsOf([...full.map(named), ['sources', 'Sources'], ['activity', 'Activity', events.length], ...all.slice(full.length).map(named)], tab)}<div class="tabbed">${
          tab === 'sources'
            ? sources(r)
            : !now
            ? past
            : now[1].length
              ? html`${App.grid(now[0], now[1], now[0] === 'program' ? 'Cycle' : '', {
                  skip: T[now[0]].fields
                    .filter(
                      (f) => f.kind === 'ref' && (f.to === r.type || (r.type === 'program' && f.to === 'firm')),
                    )
                    .map((f) => f.name),
                })}${now[2] ? '' : html`<p class="more-of">${addBtn(r, now[0])}</p>`}`
              : html`<div class="nothing"><p>No ${R.many(T[now[0]])} saved for ${R.titleOf(r)} yet.</p>${addBtn(r, now[0])}</div>`
        }</div></section></div>`
  }
  /* Beside a list. */
  function beside(r) {
    const { t, details, long, posts, events, past, top, go, walk, links, roles, timing } = parts(r, false),
      tab = S.tab || 'details',
      count = links.reduce((n, x) => n + x[1].length, 0),
      rel = links.map(
        ([k, list, title]) =>
          html`<section class="block" data-key="rel-${k}-${title ? 'more' : ''}"><header><h3>${title || called(k, r)}<span class="count">${list.length}</span></h3>${title ? '' : addBtn(r, k)}</header>${list.length ? html`<ul class="rows">${list.slice(0, 5).map((x) => row(other(k, x, r), { icon: false }))}</ul>${list.length > 5 ? html`<button class="btn quiet" data-do="listof" data-type="${k}" data-id="${r.id}">See all ${list.length}</button>` : ''}` : html`<p class="blank">${title ? 'Nothing else saved here.' : 'None yet.'}</p>`}</section>`,
      )
    return html`<header class="head">${App.tile(r.type)}<span class="here">${t.one[0].toUpperCase() + t.one.slice(1)}</span><div class="acts">${walk}<a class="iconbtn" href="#${r.id}" aria-label="Open the full page">${icon('open')}</a><button class="iconbtn" data-do="unpeek" aria-label="Close">${icon('close')}</button></div></header>
      <div class="panel">${top}${path(r)}${tabsOf(
        [
          ['details', 'Details'],
          ['related', 'Related', count],
          ['sources', 'Sources'],
          ['activity', 'Activity', events.length],
        ],
        tab,
      )}${tab === 'activity' ? html`<section class="block">${past}</section>` : tab === 'sources' ? sources(r) : tab === 'related' ? html`${posts}${rel}` : html`${roles}${details}${next(r)}${timing}${long}`}</div>
      <footer class="foot">${Data.can.ask ? html`<button class="btn" data-do="askabout" data-id="${r.id}">${icon('ask')}Ask about this</button>` : ''}${go}</footer>`
  }
  /* What the open record can do, for the search box. A field to change shows only once it is named. */
  App.offers.push((q) => {
    const r = App.rec(S.peek || (S.at.name === 'record' ? S.at.arg : ''))
    if (!r) return []
    const best = r.type === 'firm' && roles(r)[0]?.values['Application link'],
      link = Kit.link(best || r.values[T[r.type].link]),
      d = { dataset: { id: r.id } },
      blanks = asks(r),
      on = S.stars.includes(r.id)
    return [
      ...(Data.can.ask ? [['record', 'Ask about this', 'ask', () => App.askAbout(r), 'A']] : []),
      ...(link
        ? [
            [
              'record',
              best || R.linkKind(link, R.titleOf(r)) === 'posting' ? 'Open the job posting' : 'Open its page',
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
  App.peek = beside
  screen(
    'record',
    (id) =>
      App.rec(id)
        ? whole(App.rec(id))
        : html`<div class="page"><h1 tabindex="-1">Not saved any more</h1>${App.empty('That record is gone', 'It was taken out, or the link is wrong.', html`<a class="btn" href="#home">Go to Home</a>`)}</div>`,
    {
      history: true,
      enter: () => {
        S.tab = ''
      },
    },
  )
}
