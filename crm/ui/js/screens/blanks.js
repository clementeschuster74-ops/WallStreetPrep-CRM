/* Fill in blanks: one question at a time, for two spare minutes. The questions are the "ask" lines in schema.json. */
{
  const { D, S, R, T, on, screen, render } = App,
    { html, icon, plural } = Kit
  const B = (S.blanks = { kind: '', skip: Kit.store.get('skips', []), draft: null, key: '', done: 0 })
  Form.at('blank', () => B.draft)
  const order = ['program', 'question', 'club', 'firm', 'material', 'school'],
    rank = (r) => (S.stars.includes(r.id) ? 0 : 1) + '' + ((i) => (i < 0 ? 9 : i))(order.indexOf(r.type))
  function gaps(kind = B.kind) {
    const skip = new Set(B.skip),
      out = []
    for (const r of [...D.records].sort((a, b) => (rank(a) < rank(b) ? -1 : 1)))
      if (!kind || r.type === kind)
        for (const f of App.asks(r))
          if (!skip.has(r.id + f.name) && !App.waiting().some((q) => q.record === r.id && q.column === f.name))
            out.push([r, f])
    return out
  }
  const siteOf = (r) =>
    r.values[T[r.type].link] ||
    (r.values['Website domain'] ? 'https://' + r.values['Website domain'] : '') ||
    (r.type === 'program'
      ? siteOf(
          D.records.find((x) => x.type === 'firm' && R.titleOf(x) === r.values.Firm) || { type: 'firm', values: {} },
        )
      : '')
  function current(every = gaps('')) {
    const all = B.kind ? every.filter(([r]) => r.type === B.kind) : every,
      now = all[0]
    if (!now) {
      B.draft = null
      B.key = ''
      return all
    }
    const [r, f] = now,
      key = r.id + f.name
    if (B.key !== key) {
      B.key = key
      B.draft = Form.start(r.type, {
        record: r.id,
        open: [f.name],
        source: f.kind === 'link' || !R.needsSource(r.type) ? '' : siteOf(r),
        guessed: true,
      })
    }
    return all
  }
  function draw() {
    const every = gaps(''), // once for the question and all the tabs
      all = current(every),
      [r, f] = all[0] || [],
      total = Object.keys(T)
        .map((k) => [k, every.filter(([r]) => r.type === k).length])
        .filter(([k, n]) => n || k === B.kind)
    const top = html`${App.place('blanks')}<div class="viewbar">${App.tabs(
        'Ask about',
        [['', every.length], ...total].map(([k, n]) => ({
          name: k ? T[k].menu : 'Everything',
          n,
          do: 'bkind',
          data: k,
          on: B.kind === k,
        })),
      )}</div>`,
      head = html`<p class="sub intro">One question at a time. Each answer fills one blank, and you can skip anything you cannot find.</p>`
    if (!r)
      return html`${top}<div class="page">${head}${App.empty(B.skip.length ? 'Only the ones you skipped are left' : 'No blanks left here', B.done ? `You filled in ${plural(B.done, 'blank')}.` : 'Everything worth asking about is filled in.', B.skip.length ? html`<button class="btn" data-do="unskip">Show the ${B.skip.length} skipped</button>` : '')}</div>`
    const J = Form.judge(B.draft),
      site = siteOf(r),
      list = f.kind === 'list',
      long = f.kind === 'long'
    return html`${top}<div class="page">${head}<section class="question" data-key="bq-${B.key}"><p class="sub">${App.mark(r)}<a href="#${r.id}">${R.nameOf(r)}</a></p><h2 id="blankq" tabindex="-1">${f.ask}</h2>
      ${list ? html`<div class="answers">${R.schema.lists[f.list].map((w, i) => html`<button class="btn" data-do="banswer" data-v="${w}">${w}${i < 9 ? html`<kbd>${i + 1}</kbd>` : ''}</button>`)}</div>` : html`<form data-form="blank">${Form.field('blank', B.draft, f, J)}<div class="acts end"><button class="btn main">Save</button></div></form>`}
      ${R.needsSource(r.type) && f.kind !== 'link' ? html`<div class="look">${site ? html`<p>Look here: <a href="${site}" target="_blank" rel="noopener noreferrer">${Kit.site(site)}⁠${icon('out')}</a></p>` : ''}${Form.source('blank', B.draft, J)}</div>` : site && !long ? html`<p>Look here: <a href="${site}" target="_blank" rel="noopener noreferrer">${Kit.site(site)}⁠${icon('out')}</a></p>` : ''}
      <footer><span class="hint">${B.done ? `${B.done} filled in just now` : ''}</span><button class="btn" data-do="bskip">Skip<kbd>S</kbd></button></footer></section></div>`
  }
  screen('blanks', draw, {
    enter: () => {
      B.done = 0
      B.key = ''
    },
  })
  /* The next question comes in from the right, one that is taken back from the left. Choosing what to ask about does not move. */
  const turnTo = (x) =>
    Motion.play(document.querySelector('.question'), [{ opacity: 0, translate: `${x}px 0` }, { opacity: 1, translate: '0 0' }], {
      name: 'turn',
    })
  function save(v) {
    const d = B.draft,
      n = d.open[0]
    if (v !== undefined) {
      d.raw[n] = v
      d.touched.push(n)
    }
    d.tried = true
    const J = Form.judge(d)
    if (Object.keys(J.problems).length || !J.changes.length) {
      render()
      return J.changes.length || Object.keys(J.problems).length
        ? Form.focusProblem('blank', J)
        : document.getElementById(Form.idOf('blank', n))?.focus()
    }
    const r = App.rec(d.record)
    App.save(
      () => Data.add(Form.toItems(d, J), { approve: !J.waits }),
      (results) => {
        const still = B.draft === d // or this one was skipped while it was being saved, and the next has text by now
        B.done++
        if (still) {
          B.key = ''
          queueMicrotask(() => turnTo(12))
        }
        const ids = results.flatMap((x) => x.changes || [])
        App.toast(
          results[0]?.result === 'waiting'
            ? 'Sent to Updates for someone to check'
            : `${R.titleOf(r)}: ${J.out[n].length > 60 ? 'saved' : App.plain(R.fieldOf(r.type, n), J.out[n])}`,
          ids.length ? 'Undo' : '',
          async () => {
            const at = B.key
            if (!(await App.undo(ids))) return
            B.done--
            render()
            if (B.key !== at) turnTo(-12)
          },
        )
        if (!still) return
        setTimeout(
          () =>
            ((list) => list || document.getElementById('blankq'))(
              document.querySelector('.question textarea, .question form input'),
            )?.focus({ preventScroll: true }),
          0,
        )
      },
    )
  }
  on({
    bkind: (e) => {
      B.kind = e.dataset.name
      B.key = ''
      render()
    },
    banswer: (e) => save(e.dataset.v),
    unskip: () => {
      B.skip = []
      Kit.store.set('skips', [])
      render()
    },
    bskip: () => {
      const [r, f] = gaps()[0],
        k = r.id + f.name
      B.skip.push(k)
      Kit.store.set('skips', B.skip)
      render()
      turnTo(12)
      document.getElementById('blankq')?.focus({ preventScroll: true })
    },
  })
  App.onSubmit({ blank: () => save() })
  App.keys.push((e, typing) => {
    if (typing || S.dialog || S.at.name !== 'blanks' || e.metaKey || e.ctrlKey) return
    if (e.repeat) return true // a key held down answers one question, not the ones after it
    if (e.key === 's') {
      document.querySelector('[data-do="bskip"]')?.click()
      return true
    }
    const b = document.querySelectorAll('.answers .btn')[+e.key - 1]
    if (b) {
      b.click()
      return true
    }
  })
}
