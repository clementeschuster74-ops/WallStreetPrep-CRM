/* The season as bars: a row for each firm and closing day, from the day it opened to the day it closes. A firm that never
   says when it closes gets one row, with a bar that runs on without an end. Drawn as one of the ways to see a list. */
{
  const { D, S, R, on } = App,
    { html, plural } = Kit,
    WEEKS = 11
  const isOpen = (r) => r.values.Status === 'Opened' && !R.over(r, Kit.today()),
    left = (r) => (r.values.Deadline ? Kit.between(Kit.today(), r.values.Deadline) : null)
  /* The day the firm opened it. The day it was saved here only counts when the check saw it open. */
  const opened = (r) => {
    const d = D.drops.find((d) => d.record === r.id)
    return r.values['Opened on'] || (d && Kit.dayOf(d.at)) || ''
  }
  App.openedOn = opened
  App.isOpen = isOpen
  App.daysLeft = left
  /* A firm that gives no deadline is not the same as a posting nobody has read yet. The updater marks each one it reads. */
  const none = (l) =>
    l.every((r) => r.postings?.length && r.postings.every((p) => p.closed || p.read))
      ? 'No deadline given'
      : 'Deadline not known yet'
  function lanes(list, end) {
    const m = new Map(),
      put = (key, r, off) => (m.has(key) ? m.get(key).l.push(r) : m.set(key, { key, l: [r], off, sort: off || '9' })),
      asked = (r) => D.queue.find((q) => q.record === r.id && q.column === 'Deadline')?.new
    for (const r of list.filter(isOpen))
      if (!r.values.Deadline) put(r.values.Firm, r, '')
      else if (left(r) >= 0) put(r.values.Firm + '|' + r.values.Deadline, r, r.values.Deadline)
    const rows = [...m.values()].map((x) => {
      const l = x.l.sort((a, b) => (opened(a) < opened(b) ? 1 : -1)),
        maybe = x.off ? '' : l.map(asked).filter(Boolean).sort()[0] || ''
      return {
        ...x,
        sort: maybe || x.sort,
        maybe,
        l,
        r: l[0],
        firm: l[0].values.Firm,
        on: x.off ? opened(l.at(-1)) : opened(l[0]),
      }
    })
    const here = new Set(list.map((r) => r.id))
    for (const o of D.openings)
      if (here.has(o.record) && o.on >= Kit.today() && o.on < end)
        rows.push({
          key: 'o-' + o.firm,
          l: [],
          r: App.rec(o.record),
          firm: o.firm,
          on: o.on,
          off: '',
          will: true,
          sort: o.on,
        })
    return rows.sort((a, b) => (a.sort !== b.sort ? (a.sort < b.sort ? -1 : 1) : a.on < b.on ? 1 : -1))
  }
  App.timeline = (list) => {
    const start = Kit.plus(Kit.today(), -14),
      end = Kit.plus(start, WEEKS * 7),
      at = (d) => Math.max(0, Math.min(100, (Kit.between(start, d) / (WEEKS * 7)) * 100))
    const rows = lanes(list, end),
      weeks = Array.from({ length: WEEKS }, (_, i) => Kit.plus(start, i * 7)),
      name = (r) => R.titleOf(r).replace(/^\d{4} /, '')
    if (!rows.length)
      return App.empty(
        'Nothing open to draw',
        'The timeline shows programs that are open now or open on an announced day.',
        html`<button class="btn" data-do="look" data-to="table">See the list</button>`,
      )
    return html`<section class="season" aria-label="Timeline"><p class="key"><span><i class="k hot"></i>Closes within a week</span><span><i class="k"></i>Open</span>${rows.some((x) => x.will) ? html`<span><i class="k will"></i>Opens on an announced day</span>` : ''}</p>
      <div class="lanes" style="--today:${at(Kit.today())}%;--weeks:${WEEKS}"><div class="axis" aria-hidden="true"><span></span><div>${weeks.map((w, i) => html`<i style="left:${at(w)}%">${i === 2 ? 'Today' : Kit.day(w)}</i>`)}</div></div>
      <ul>${rows.map(({ key, l, r, firm, on, off, will, maybe }) => {
        const n = off && Kit.between(Kit.today(), off),
          a = on ? at(on) : 0,
          b = off ? at(off) : will ? a : 100,
          hot = off && n <= 7,
          never = !off && !will,
          inside = !never && b > 82,
          one = l.length < 2
        const words = will
            ? `Opens ${Kit.day(on)}`
            : off
              ? Kit.day(off)
              : maybe
                ? `May close ${Kit.day(maybe)}`
                : none(l),
          small = will ? '' : off ? (n <= 21 ? Kit.away(off) : '') : on ? `opened ${Kit.day(on)}` : '',
          to = one && (r || D.records.find((x) => x.type === 'firm' && R.titleOf(x) === firm))
        return html`<li data-key="s-${key}"><a href="#${to ? to.id : 'programs'}" ${to ? html`data-do="open" data-id="${to.id}"` : html`data-do="firmopen" data-firm="${firm}" data-due="${off}"`}>${App.markOf('firm', firm)}<span class="lane-name"><b>${firm}</b><small>${one ? (r ? name(r) : '') : plural(l.length, 'program')}</small></span>
          <span class="track"><i class="bar ${hot ? 'hot' : ''} ${will ? 'will' : ''} ${never ? 'never' : ''} ${!on || on < start ? 'before' : ''}" style="left:${a}%;width:${will ? 0 : Math.max(1.2, b - a)}%"></i><em class="${inside ? 'inside' : ''}" style="${inside ? `right:${100 - b + (will ? 2 : 0)}%` : `left:${never ? Math.max(a, at(Kit.today())) + 2 : b}%`}">${words}${never && small ? ',' : ''}${small ? html` <small>${maybe ? 'needs your yes' : small}</small>` : ''}</em></span></a></li>`
      })}</ul></div></section>`
  }
  on({
    firmopen: (e) =>
      App.openList('program', {
        where: { Firm: [e.dataset.firm], Status: ['Opened'], ...(e.dataset.due && { Deadline: [e.dataset.due] }) },
      }),
  })
}
