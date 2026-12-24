/* The tracker: one line for each firm in a season, under its firm type. Firms with something open come first, the newest
   opening on top, then those not open yet by when they opened last year, then the closed ones, then firms with something
   waiting in Updates. Firms with nothing to show fold into the last line, and each says whether its board was read. A firm with several programs shows the one that matters most; the rest unfold under it. A look of the Programs list. */
{
  const { D, S, R, T, on, render, openedOn, daysLeft } = App,
    { html, icon, plural } = Kit,
    OPEN = {},
    SHUT = new Set()
  const v = (r, f) => r.values[f] || '',
    live = App.isOpen,
    state = (r) => (v(r, 'Status') === 'Opened' && !live(r) ? 'Closed' : v(r, 'Status'))
  /* When it opens: the state in words, in the color of that state. */
  function opening(r) {
    const s = state(r),
      on = openedOn(r) || D.openings.find((o) => o.record === r.id)?.on,
      when = v(r, 'Expected window')
    if (s === 'Opened')
      return html`<span class="pill ${on && Kit.between(on, Kit.today()) <= 7 ? 'fresh' : 'open'}">${on ? `Opened ${Kit.day(on)}` : 'Open now'}</span>`
    if (s === 'Closed') return html`<span class="pill">Closed${on ? `, opened ${Kit.day(on)}` : ''}</span>`
    return ['Expected', 'Estimated'].includes(s)
      ? html`<span class="pill soon">${on ? `Opens ${Kit.day(on)}` : when ? `${s}: ${when}` : 'Not open yet'}</span>`
      : html`<span class="none">Not known</span>`
  }
  const none = html`<span class="none">–</span>`,
    NEED = { Required: '', Optional: ' (optional)' }
  const send = (r) =>
    ['Cover letter', 'Transcript', 'Written questions']
      .filter((f) => NEED[v(r, f)] !== undefined)
      .map((f, i) => (i ? f.toLowerCase() : f) + NEED[v(r, f)])
      .join(', ')
  /* A column: its name, what it shows, and its width. */
  const COLS = [
    ['Opening', (r) => opening(r), 184],
    [
      'Closes',
      (r) =>
        v(r, 'Deadline')
          ? html`<span class="when ${live(r) && daysLeft(r) <= 7 ? 'hot' : ''}">${Kit.day(v(r, 'Deadline'))}${live(r) && daysLeft(r) >= 0 ? html` <small>${Kit.away(v(r, 'Deadline'))}</small>` : ''}</span>`
          : live(r) && App.mayClose(r)
            ? App.mayCloseNote(r)
            : live(r) && !App.unread(r) && r.postings?.length
              ? html`<small>Not stated</small>`
              : live(r) && App.unread(r)
                ? html`<small>Not read yet</small>`
                : '',
      152,
    ],
    ['Location', (r) => App.several(v(r, 'Location')), 168],
    [
      'Opened last year',
      (r) => {
        const { day, from } = last(r)
        return from ? html`<a href="#${from.id}" data-do="open" data-id="${from.id}">${Kit.day(day)}</a>` : Kit.day(day)
      },
      136,
    ],
    ['Latest stage', (r) => v(r, 'Latest stage'), 136],
    ['Rolling', (r) => ({ Rolling: 'Rolling', 'Fixed window': 'Fixed window' })[v(r, 'Review type')], 112],
    ['Test', (r) => v(r, 'Test provider') || (v(r, 'Online test') === 'Required' ? 'Yes' : ''), 112],
    ['What to send', send, 184],
    ['Visa', (r) => v(r, 'Visa sponsorship'), 112],
    ['Class year', (r) => v(r, 'Graduating class') || v(r, 'Year of study'), 152],
    ['Minimum GPA', (r) => v(r, 'Minimum GPA'), 112],
    ['Who it is for', (r) => ({ 'Open to all': '' })[v(r, 'Eligibility focus')] ?? v(r, 'Eligibility focus'), 136],
    ['Pay', (r) => v(r, 'Pay'), 152],
    [
      'Page last read',
      (r, firm) => {
        const s = boards(firm).sort((a, b) => ((a.read || '') < (b.read || '') ? 1 : -1))[0]
        return s?.read ? html`<span class="${s.problem ? 'warn' : ''}">${Kit.ago(s.read)}</span>` : ''
      },
      120,
    ],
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
            ['Opening', 'Closes', 'Location'].includes(name) || l.some((r) => String(draw(r, v(r, 'Firm')) || '')),
        ),
      }
    }
    return filled.cols
  }
  const fitted = (x) => (typeof x === 'string' && x ? App.fit(x) : x)
  const boards = (firm) => D.sources.filter((s) => s.firm === firm),
    told = (firm) =>
      D.openings.filter((o) => o.firm === firm && o.on >= Kit.today()).sort((a, b) => (a.on < b.on ? -1 : 1))[0]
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
    const order = R.season(D.records, Kit.today())
    const L = S.lists.program,
      on = L.where,
      narrowed = L.q || L.stars || Object.keys(on).some((k) => on[k].length && !['Cycle', 'Firm type'].includes(k)),
      firms = D.records.filter(
        (r) => r.type === 'firm' && (!on['Firm type']?.length || on['Firm type'].includes(v(r, 'Firm type'))),
      ),
      by = new Map()
    for (const r of rows) by.has(v(r, 'Firm')) ? by.get(v(r, 'Firm')).push(r) : by.set(v(r, 'Firm'), [r])
    const cols = columns(),
      W = App.columns([40, 184, 96, 384, ...cols.map((c) => c[2])]),
      field = R.fieldOf('firm', 'Firm type'),
      kinds = [...R.schema.lists[field.list], ''],
      span = cols.length + 4
    const cells = (r, firm) =>
      cols.map(([name, draw]) => {
        const x = r
          ? fitted(draw(r, firm))
          : name === 'Page last read'
            ? draw(null, firm)
            : name === 'Opening' && told(firm)
              ? html`<span class="pill soon">Opens ${Kit.day(told(firm).on)}</span>`
              : ''
        return html`<td data-l="${name}" class="${String(x || '') ? (String(x.s ?? x).length < 24 || x.s ? 'term' : '') : 'blankcell'}">${String(x || '') ? x : none}</td>`
      })
    const program = (r) =>
      html`<td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${App.fit(R.titleOf(r))}</a></td>`
    /* 0 open or expected, 1 an opening day is announced, 2 closed, 3 waiting in Updates, 4 nothing to show. */
    const place = (x) =>
      x.l.length && ['Opened', 'Expected', 'Estimated'].includes(state(x.l[0]))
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
      .map((k) => ({
        k,
        l: firms
          .filter((f) => v(f, 'Firm type') === k)
          .map((f) => ({ f, name: R.titleOf(f), l: (by.get(R.titleOf(f)) || []).sort(order) }))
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
    return html`<div class="tablewrap" tabindex="0" role="region" aria-label="Tracker" style="--wide:${W.wide}px"><table class="grid tracker">${W.cols}<thead><tr><th class="tick"><span class="sr">Star</span></th><th scope="col"><span>Firm</span></th><th scope="col" class="num"><span>Programs</span></th><th scope="col" class="title"><span>Program</span></th>${cols.map(([n]) => html`<th scope="col"><span>${n}</span></th>`)}</tr></thead>${groups.map(
      ({ k, l }) => {
        const shut = SHUT.has(k),
          rest = l.filter((x) => x.at === 4).length,
          all = OPEN['rest-' + k] || rest < 2,
          n = l.filter((x) => x.l.length && live(x.l[0])).length
        return html`<tbody data-key="tg-${k}"><tr class="grouphead"><td colspan="${span}"><button data-do="trackshut" data-k="${k}" aria-expanded="${!shut}">${icon(shut ? 'right' : 'down')}<b class="pill h${k ? Groups.tint(field, k) : 9}">${k || 'Firm type not recorded'}</b><small>${plural(l.length, 'firm')}, ${n ? `${n} open` : 'none open'}</small></button></td></tr>${
          shut
            ? ''
            : l
                .filter((x) => all || x.at < 4)
                .flatMap(({ f, name, l }) => {
                  const r = l[0],
                    open = OPEN[f.id]
                  App.order.push(...(open ? l : l.slice(0, 1)).map((r) => r.id))
                  return [
                    html`<tr data-key="tf-${f.id}" class="${r && S.peek === r.id ? 'here' : ''}"><td class="tick">${App.star(r || f)}</td><td data-l="Firm"><a href="#${f.id}" data-do="open" data-id="${f.id}" class="refchip">${App.mark(f)}${App.fit(name)}</a></td><td data-l="Programs" class="num ${l.length ? '' : 'blankcell'}">${l.length > 1 ? html`<button class="btn quiet" data-do="trackopen" data-id="${f.id}" aria-expanded="${!!open}" aria-label="${open ? 'Fold' : 'Show'} all ${l.length} programs at ${name}">${l.length}${icon('down', open ? 'up' : '')}</button>` : l.length || none}</td>${r ? html`<td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${App.fit(R.titleOf(r))}</a></td>` : html`<td class="title">${empty(name)}</td>`}${cells(r, name)}</tr>`,
                    ...(open
                      ? l
                          .slice(1)
                          .map(
                            (r) =>
                              html`<tr data-key="tp-${r.id}" class="${S.peek === r.id ? 'here' : ''}"><td class="tick">${App.star(r)}</td><td class="blankcell"></td><td class="blankcell"></td>${program(r)}${cells(r, name)}</tr>`,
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
    trackshut: (e) => {
      const k = e.dataset.k
      SHUT.has(k) ? SHUT.delete(k) : SHUT.add(k)
      render()
    },
  })
}
