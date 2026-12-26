/* The seasons side by side: a line for each firm under its group, with the day its summer program opened and closed in each season,
   and how the newest one moved. For full-time programs, the same with their years. Only firms with a day in at least one season. */
{
  const { D, S, R, T, on, render } = App,
    { html, icon, plural } = Kit
  /* 200 days later than the year before is a program for another start, not a move. */
  const FAR = 200
  const cell = (x) => {
    const r = x.from || x.dueFrom || x.its[0]
    if (!r) return html`<span class="none">–</span>`
    const words = x.opened ? `Opened ${Kit.day(x.opened)}` : x.due ? 'Opening not known' : r.values.Status === 'Closed' ? 'No dates kept' : ['Expected', 'Estimated'].includes(r.values.Status) ? 'Not open yet' : x.its.some(App.isOpen) ? 'Open, no date' : 'Not known',
      open = x.main.some(App.isOpen) // the programs these days are about, not another team's
    return html`<a class="span-of" href="#${r.id}" data-do="open" data-id="${r.id}" title="${R.titleOf(r)}"><span class="${x.opened ? 'began' : 'none'}">${x.opened ? `Opened ${Kit.written(x.opened)}` : words}</span><small>${x.due ? `${x.due < Kit.today() ? 'closed' : 'closes'} ${Kit.written(x.due)}` : open && x.opened ? 'still open' : x.opened ? 'closing day not known' : ''}</small></a>`
  }
  const shift = (n) =>
    n === null || Math.abs(n) > FAR ? html`<span class="none">–</span>` : !n ? 'Same day' : html`<span class="${n > 0 ? 'sooner' : 'later'}">${icon(n > 0 ? 'left' : 'right')}${plural(Math.abs(n), 'day')} ${n > 0 ? 'earlier' : 'later'}</span>`
  const middle = (l) => l.sort((a, b) => a - b)[Math.floor(l.length / 2)]
  App.compare = (rows) => {
    const full = rows.length && rows.every((r) => /^Full/.test(r.values.Cycle)),
      has = new Set(rows.map((r) => r.values.Cycle)),
      cycles = R.schema.lists.Cycle.filter((c) => (full ? /^Full-time \d/ : /^Summer \d/).test(c) && has.has(c)).sort().reverse().slice(0, 3),
      names = new Set(rows.map((r) => r.values.Firm)),
      sides = new Set(rows.map((r) => R.sideOf(r.values))), // days of two regions are never compared with each other
      side = sides.size === 1 ? [...sides][0] : undefined,
      field = Query.column('firm', 'Firm group'),
      picked = S.lists.program?.where || {},
      on = picked['Firm group']?.length ? (k) => picked['Firm group'].includes(k) : picked['Firm type']?.length ? (k) => R.groupsOf(picked['Firm type']).includes(k) : null,
      firms = D.records
        .filter((r) => r.type === 'firm' && names.has(R.titleOf(r)))
        .flatMap((f) => {
          const l = R.groupsOf(R.typesOf(f, D.records))
          return l.map((k) => ({ f, l: R.seasons(f, D.records, cycles, side, l.length > 1 && ((r) => R.groupsOf(R.typesOf(r, D.records)).includes(k))), k })) // in each of its groups, with the programs that are for it
        })
        .filter((x) => !on || on(x.k))
        .filter((x) => x.l.some((y) => y.opened || y.due)),
      W = App.columns([44, [240, 150], ...cycles.map(() => [200, 128]), 0]),
      groups = [...R.schema.lists['Firm group'], ''].map((k) => ({ k, l: firms.filter((x) => x.k === k) })).filter((g) => g.l.length)
    /* The nearest opening first, so the firms that moved ahead stand on top; those with no day for the newest season follow. */
    for (const g of groups) g.l.sort((a, b) => (a.l[0].opened || '9' + (a.l[1]?.opened || '9') < (b.l[0].opened || '9' + (b.l[1]?.opened || '9')) ? -1 : 1))
    App.order = [...new Set(groups.flatMap((g) => g.l.map((x) => x.f.id)))]
    if (!cycles.length || !groups.length) return App.empty('No dates to compare yet', 'A firm shows here once the day its program opened or closed is saved for a season.')
    return html`<div class="tablewrap" tabindex="0" role="region" aria-label="Seasons side by side"><table class="grid compare">${W.cols}<thead><tr><th class="tick"><span class="sr">Star</span></th><th scope="col"><span>Firm</span></th>${cycles.map((c) => html`<th scope="col"><span>${c}</span></th>`)}<th scope="col"><span>${cycles[1] ? `${cycles[0].slice(-4)} against ${cycles[1].slice(-4)}` : ''}</span></th></tr></thead>${groups.map(({ k, l }) => {
      const id = 'compare|' + k,
        shut = App.isShut(id),
        now = l.map((x) => x.l[0].moved).filter((n) => n !== null && Math.abs(n) <= FAR),
        n = now.length > 2 ? middle(now) : null
      return html`<tbody data-key="cg-${k}"><tr class="grouphead"><td colspan="${cycles.length + 3}">${App.foldHead(id, html`<b class="pill h${k ? Groups.tint(field, k) : 9}">${k || 'Firm type not recorded'}</b><small>${plural(l.length, 'firm')}${n === null ? '' : `, ${n ? `typically ${plural(Math.abs(n), 'day')} ${n > 0 ? 'earlier' : 'later'}` : 'typically the same day'}`}</small>`)}</td></tr>${shut ? '' : l.map(({ f, l }) => html`<tr data-key="cf-${f.id}" data-of="${f.id}" class="${S.peek === f.id ? 'here' : ''}"><td class="tick">${App.star(f)}</td><td data-l="Firm"><a href="#${f.id}" data-do="open" data-id="${f.id}" class="refchip">${App.mark(f)}${App.fit(R.titleOf(f))}</a></td>${l.map((x) => html`<td data-l="${x.cycle}">${cell(x)}</td>`)}<td data-l="Moved">${shift(l[0].moved)}</td></tr>`)}</tbody>`
    })}</table></div>`
  }
}
