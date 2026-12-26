/* The evidence log: every saved fact beside the page it came from, the words on that page, the day and who saved it. */
{
  const { D, S, R, T, screen, on, onInput, render } = App,
    { html, icon, plural } = Kit
  let most = 100,
    kept = {}
  /* What the search looks through, for as long as the log is open. Many facts say the same, so each text is folded once. */
  let texts = new Map(),
    said = new Map()
  /* Tens of thousands, of which a hundred are shown. They are gathered when the records or their history are others, not each time the
     log is opened, and what is looked at in only a few, such as the field, is asked for there. The newest first; of those saved
     together, the last record first. */
  const facts = () => {
    if (kept.records !== D.records || kept.activity !== D.activity) {
      const at = new Map(),
        types = {}
      for (const r of D.records)
        for (const name in r.from || {}) {
          const x = r.from[name]
          if (!x?.at || !r.values[name]) continue
          if (!at.has(x.at)) at.set(x.at, [])
          at.get(x.at).push({ r, name, x })
          types[r.type] = (types[r.type] || 0) + 1
        }
      const all = [...at.keys()].sort().reverse().flatMap((k) => at.get(k).reverse())
      said = new Map() // of the facts of before
      kept = { records: D.records, activity: D.activity, all, types, none: all.filter((e) => !Kit.link(e.x.url)).length }
    }
    return kept
  }
  const fieldOf = (e) => R.fieldOf(e.r.type, e.name) || { name: e.name, kind: 'text' }
  const fold = (text) => {
    if (!texts.has(text)) texts.set(text, R.fold(text))
    return texts.get(text)
  }
  const saidOf = (e) => {
    if (!said.has(e)) said.set(e, [R.nameOf(e.r), R.label(fieldOf(e)), e.r.values[e.name], e.x.url, e.x.quote, e.x.by].map(fold).join(' '))
    return said.get(e)
  }
  screen(
    'evidence',
    () => {
      const E = (S.ev ||= { q: '', kind: '' }),
        { all, types, none } = facts(),
        tests = R.fold(E.q).split(' ').filter(Boolean).map((word) => (e) => saidOf(e).includes(word))
      if (E.kind) tests.unshift((e) => (E.kind === 'none' ? !Kit.link(e.x.url) : e.r.type === E.kind))
      const l = tests.length ? all.filter((e) => tests.every((fits) => fits(e))) : all
      const tab = (k, name, n) => ({ name, n, do: 'evkind', data: k, on: E.kind === k }),
        W = App.columns([80, [304, 168], [120, 88], [184, 104], [184, 104], 0, [120, 88]], 232)
      return html`<div class="list look-table" data-key="list-evidence">${App.place('evidence')}<div class="viewbar">${App.tabs('Kind', [tab('', 'All facts', all.length), ...Object.keys(T).filter((k) => types[k]).map((k) => tab(k, T[k].menu, types[k])), ...(none ? [tab('none', 'No public page', none)] : [])], all.length)}</div>
      <div class="filters"><label class="searchbox">${icon('search')}<span class="sr">Find in the log</span><input id="q" type="search" data-in="evq" value="${E.q}" placeholder="Find in the log" autocomplete="off"></label><span class="hint">${plural(l.length, 'fact')}</span></div>
      <div class="body">${l.length ? html`<div class="tablewrap" tabindex="0" role="region" aria-label="Evidence log"><table class="grid">${W.cols}<thead><tr>${['Saved', 'Record', 'Field', 'Value', 'Where it comes from', 'Words on that page', 'By'].map((h) => html`<th scope="col"><span><span class="lbl" title="${h}">${h}</span></span></th>`)}</tr></thead><tbody>${l.slice(0, most).map((e) => ({ ...e, f: fieldOf(e) })).map(({ r, f, x }) => html`<tr data-key="ev-${r.id}-${f.name}"><td data-l="Saved" class="term">${Kit.day(Kit.dayOf(x.at))}</td><td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${App.mark(r)}${App.fit(R.nameOf(r))}</a></td><td data-l="Field">${R.label(f)}</td><td data-l="Value">${f.kind === 'link' ? App.value(r.type, f, r.values[f.name], r) : App.fit(App.plain(f, r.values[f.name]))}</td><td data-l="From">${Kit.link(x.url) ? html`<a href="${x.url}" target="_blank" rel="noopener noreferrer">${Kit.site(x.url)}⁠${icon('out')}</a>` : html`<span class="none">No public page yet</span>`}</td><td data-l="Words" class="${x.quote ? '' : 'blankcell'}">${x.quote ? html`<span class="fit" title="${x.quote}">${Kit.words(x.quote)}</span>` : html`<span class="none">–</span>`}</td><td data-l="By">${x.by === 'watcher' ? 'Job board check' : x.by}</td></tr>`)}</tbody>${l.length > most ? html`<tfoot><tr><td colspan="7"><button class="btn quiet" data-do="evmore">Show ${Math.min(100, l.length - most)} more of ${(l.length - most).toLocaleString('en-US')}</button></td></tr></tfoot>` : ''}</table></div>` : App.empty(all.length ? 'Nothing in the log matches' : 'No facts saved yet', all.length ? 'Try fewer words, or another kind.' : 'Each fact saved from a page is listed here with that page and its words.')}</div></div>`
    },
    {
      peeks: true,
      history: true,
      enter: () => {
        most = 100
        texts = new Map()
        said = new Map()
      },
    },
  )
  on({
    evkind: (e) => {
      S.ev.kind = e.dataset.name
      render()
    },
    evmore: () => {
      most += 100
      render()
    },
  })
  onInput({
    evq: (e) => {
      S.ev.q = e.value
    },
  })
}
