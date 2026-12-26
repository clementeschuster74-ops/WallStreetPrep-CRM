/* Search: every record and every action by name, from the keyboard. A screen adds its own actions with App.offers, each one
   [group, name, icon, what it runs, its key, other words people use for it]. The keys people can press are listed here too. */
{
  const { D, S, R, T, on, onInput } = App,
    { html, icon } = Kit
  let F = { q: '', at: 0 }
  const CTRL = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ ' : 'Ctrl ',
    GROUPS = {
      records: 'Records',
      chosen: 'Chosen rows',
      record: 'This record',
      page: 'This page',
      create: 'Add',
      go: 'Go to',
      help: 'Help and settings',
      ask: 'Assistant',
    }
  const KEYS = [
    [
      'Anywhere',
      ['Search everything', CTRL + 'K'],
      ['Add something', 'N'],
      ['Open the assistant', 'A'],
      ['Undo the last change', CTRL + 'Z'],
      ['Paste a link or rows to add them', CTRL + 'V'],
      ['Close what is open', 'Esc'],
      ['Show these keys', '?'],
    ],
    [
      'In a list',
      ['Next row', 'J'],
      ['Row before', 'K'],
      ['Open the row', 'Enter'],
      ['Choose the row', 'X'],
      ['Search the list', '/'],
    ],
    ['In a form', ['Save', CTRL + 'Enter']],
  ]
  const go = (name, i, to) => ['go', name, i, () => App.go(to), '', 'open show']
  App.offers.push(() => [
    ...(D.readOnly
      ? []
      : [
          ['create', 'Add anything', 'plus', () => App.openAdd(), 'N', 'new create paste'],
          ...Object.entries(T).map(([k, t]) => [
            'create',
            t.one === 'material' ? 'New material' : `New ${t.one}`,
            App.iconOf(k),
            () => App.openAdd({ type: k }),
            '',
            'add create',
          ]),
          ['create', 'Undo the last change', 'undo', () => App.acts.undolast(), CTRL + 'Z', 'revert back'],
        ]),
    go('Home', 'home', 'home'),
    ...(Data.can.ask ? [go('Ask', 'ask', 'ask')] : []),
    go('Updates', 'updates', 'updates'),
    ...Object.entries(T).map(([k, t]) => ['go', t.menu, App.iconOf(k), () => App.go(t.many), '', 'open show ' + t.many]),
    ...(T.program?.views || [])
      .filter((v) => v.name === 'Discovery programs')
      .map((v) => ['go', v.name, 'program', () => App.openList('program', { where: { ...v.where } }), '', 'insight spring week sophomore']),
    ['go', 'Deadline calendar', 'calendar', () => App.openList('program', { where: {}, look: 'calendar' }), '', 'dates'],
    go('Fill in blanks', 'fill', 'blanks'),
    ...Object.entries(S.saved).flatMap(([k, l]) =>
      T[k] ? l.map((v) => ['go', `${T[k].menu}: ${v.name}`, 'table', () => App.openView(k, v), '', 'view saved']) : [],
    ),
    ...(Data.can.check
      ? [['help', 'Check the job boards now', 'refresh', () => App.acts.check(), '', 'get latest update refresh']]
      : []),
    ['help', 'Fields and choices', 'fields', () => App.go('fields'), '', 'settings columns custom'],
    ...(D.me && App.may('rule')
      ? [['help', 'People who may sign in', 'person', () => App.go('people'), '', 'settings users access']]
      : []),
    ['help', 'Keyboard shortcuts', 'keys', () => App.show('hotkeys'), '?', 'help keys'],
    ...(D.me ? [['help', 'Sign out', 'leave', () => App.acts.signout()]] : []),
  ])
  /* The records for what is typed, kept while the arrow keys go through them. */
  let had = {}
  const found = (q) =>
    (had = had.q === q && had.of === D.records && had.n === D.records.length ? had : { q, of: D.records, n: D.records.length, l: R.search(q, D.records, 8) }).l
  function results() {
    const q = F.q.trim(),
      f = R.fold(q).split(' ').filter(Boolean),
      fits = ([, n, , , , also]) => {
        const t = ' ' + R.fold(n + ' ' + (also || ''))
        return f.every((w) => t.includes(' ' + w))
      }
    const recs = q && D.loaded
        ? found(q).map((r) => [
            'records',
            R.titleOf(r),
            r,
            () => App.openRecord(r.id),
            '',
            App.under(r) || T[r.type].one,
          ])
        : [],
      all = App.offers.flatMap((o) => o(q)).filter((x) => !q || fits(x))
    const l = [...recs, ...Object.keys(GROUPS).flatMap((g) => all.filter((x) => x[0] === g))]
    if (q && Data.can.ask && D.loaded) l.push(['ask', `Ask the assistant: ${q}`, 'ask', () => App.askNow(q)])
    return l
  }
  const run = (i) => {
    const x = results()[i]
    if (!x) return
    S.dialog = ''
    F = { q: '', at: 0 }
    App.dialog()
    x[3]()
  }
  App.dialogs.find = {
    label: 'Search',
    open: () => document.getElementById('findbox').focus(),
    close: () => {
      F = { q: '', at: 0 }
    },
    draw: () => {
      const l = results()
      F.at = Math.min(F.at, l.length - 1)
      return html`<div class="sheet finder"><label class="searchbox">${icon('search')}<span class="sr">Search everything</span><input id="findbox" type="text" data-in="findbox" value="${F.q}" placeholder="Search records, or type what you want to do" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="findlist" aria-activedescendant="find-${F.at}"><button class="iconbtn" data-do="close" aria-label="Close">${icon('close')}</button></label><ul id="findlist" role="listbox" aria-label="Results">${l.map(([g, name, i, , key, small], n) => html`${GROUPS[g] && g !== l[n - 1]?.[0] ? html`<li class="group" role="presentation" data-key="fg-${g}">${GROUPS[g]}</li>` : ''}<li id="find-${n}" data-key="f-${n}" role="option" aria-selected="${n === F.at}" data-do="findrun" data-i="${n}">${g === 'records' ? App.mark(i) : icon(i)}<span class="grow"><b>${name}</b>${g === 'records' ? html`<small>${small}</small>` : ''}</span>${key ? html`<kbd>${key}</kbd>` : ''}</li>`)}${F.q.trim() && !D.loaded ? html`<li class="group">${D.trouble ? html`${D.trouble} <button class="btn" data-do="reload">Try again</button>` : 'The records are still on their way.'}</li>` : l.length ? '' : html`<li class="group">Nothing by that name.</li>`}</ul></div>`
    },
  }
  App.dialogs.hotkeys = {
    label: 'Keyboard shortcuts',
    draw: () =>
      html`<div class="sheet"><header class="bar"><h2 tabindex="-1">Keyboard shortcuts</h2><button class="iconbtn" data-do="close" aria-label="Close">${icon('close')}</button></header><div class="under hotkeys">${KEYS.map(([name, ...l]) => html`<h3>${name}</h3>${l.map(([what, key]) => html`<p>${what}<kbd>${key}</kbd></p>`)}`)}</div></div>`,
  }
  onInput({
    findbox: (e) => {
      F.q = e.value
      F.at = 0
      App.dialog() // the page under the window shows nothing of it, so only the window is drawn
      return false
    },
  })
  on({ find: () => App.show('find'), findrun: (e) => run(+e.dataset.i), hotkeys: () => App.show('hotkeys') })
  App.keys.push((e, typing) => {
    if (e.key === '?' && !typing && !S.dialog) {
      e.preventDefault()
      App.show('hotkeys')
      return true
    }
    if (S.dialog !== 'find') return
    const n = results().length
    if (!n) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const from = F.at,
        line = () => document.getElementById('find-' + F.at),
        was = Motion.ground(line())
      F.at = (F.at + (e.key === 'ArrowDown' ? 1 : -1) + n) % n
      App.dialog()
      line()?.scrollIntoView({ block: 'nearest' })
      // One step slides. A held key, or the jump from one end to the other, is at once.
      if (!e.repeat && Math.abs(F.at - from) === 1) Motion.slide(line(), was)
      return true
    }
    if (e.key === 'Enter' && e.target.id === 'findbox') {
      e.preventDefault()
      run(F.at)
      return true
    }
  })
}
