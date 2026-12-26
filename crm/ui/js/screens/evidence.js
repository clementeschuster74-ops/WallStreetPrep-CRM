/* The evidence log: every saved fact beside the page it came from, the words on that page, the day and who saved it. */
{
  const { D, S, R, T, screen, on, onInput, render } = App,
    { html, icon, plural } = Kit
  let most = 100,
    kept = {}
  /* Gathered when the log is opened, and again when the records or their history are others: typing in the search changes neither. */
  const facts = () => {
    if (kept.records !== D.records || kept.activity !== D.activity)
      kept = {
        records: D.records,
        activity: D.activity,
        all: D.records
          .flatMap((r) =>
            Object.entries(r.from || {})
              .filter(([f, x]) => x?.at && r.values[f])
              .map(([f, x]) => ({ r, f: R.fieldOf(r.type, f) || { name: f, kind: 'text' }, x })),
          )
          .sort((a, b) => (a.x.at < b.x.at ? 1 : -1)),
      }
    return kept.all
  }
  /* What the search looks through, folded once. It stays with the fact, never with `x`, which several facts can share. */
  const said = (e) => (e.said ??= R.fold([R.nameOf(e.r), R.label(e.f), e.r.values[e.f.name], e.x.url, e.x.quote, e.x.by].join(' ')))
  screen(
    'evidence',
    () => {
      const E = (S.ev ||= { q: '', kind: '' }),
        all = facts(),
        words = R.fold(E.q).split(' ').filter(Boolean),
        kinds = Object.keys(T).filter((k) => all.some((x) => x.r.type === k))
      const l = all.filter(
          (e) =>
            (!E.kind || (E.kind === 'none' ? !Kit.link(e.x.url) : e.r.type === E.kind)) &&
            words.every((w) => said(e).includes(w)),
        ),
        none = all.filter((x) => !Kit.link(x.x.url)).length
      const tab = (k, name, n) => ({ name, n, do: 'evkind', data: k, on: E.kind === k }),
        W = App.columns([80, [304, 168], [120, 88], [184, 104], [184, 104], 0, [120, 88]], 232)
      return html`<div class="list look-table" data-key="list-evidence">${App.place('evidence')}<div class="viewbar">${App.tabs('Kind', [tab('', 'All facts', all.length), ...kinds.map((k) => tab(k, T[k].menu, all.filter((x) => x.r.type === k).length)), ...(none ? [tab('none', 'No public page', none)] : [])], all.length)}</div>
      <div class="filters"><label class="searchbox">${icon('search')}<span class="sr">Find in the log</span><input id="q" type="search" data-in="evq" value="${E.q}" placeholder="Find in the log" autocomplete="off"></label><span class="hint">${plural(l.length, 'fact')}</span></div>
      <div class="body">${l.length ? html`<div class="tablewrap" tabindex="0" role="region" aria-label="Evidence log"><table class="grid">${W.cols}<thead><tr>${['Saved', 'Record', 'Field', 'Value', 'Where it comes from', 'Words on that page', 'By'].map((h) => html`<th scope="col"><span><span class="lbl" title="${h}">${h}</span></span></th>`)}</tr></thead><tbody>${l.slice(0, most).map(({ r, f, x }) => html`<tr data-key="ev-${r.id}-${f.name}"><td data-l="Saved" class="term">${Kit.day(Kit.dayOf(x.at))}</td><td class="title"><a href="#${r.id}" data-do="open" data-id="${r.id}">${App.mark(r)}${App.fit(R.nameOf(r))}</a></td><td data-l="Field">${R.label(f)}</td><td data-l="Value">${f.kind === 'link' ? App.value(r.type, f, r.values[f.name], r) : App.fit(App.plain(f, r.values[f.name]))}</td><td data-l="From">${Kit.link(x.url) ? html`<a href="${x.url}" target="_blank" rel="noopener noreferrer">${Kit.site(x.url)}⁠${icon('out')}</a>` : html`<span class="none">No public page yet</span>`}</td><td data-l="Words" class="${x.quote ? '' : 'blankcell'}">${x.quote ? html`<span class="fit" title="${x.quote}">${Kit.words(x.quote)}</span>` : html`<span class="none">–</span>`}</td><td data-l="By">${x.by === 'watcher' ? 'Job board check' : x.by}</td></tr>`)}</tbody>${l.length > most ? html`<tfoot><tr><td colspan="7"><button class="btn quiet" data-do="evmore">Show ${Math.min(100, l.length - most)} more of ${(l.length - most).toLocaleString('en-US')}</button></td></tr></tfoot>` : ''}</table></div>` : App.empty(all.length ? 'Nothing in the log matches' : 'No facts saved yet', all.length ? 'Try fewer words, or another kind.' : 'Each fact saved from a page is listed here with that page and its words.')}</div></div>`
    },
    {
      peeks: true,
      history: true,
      enter: () => {
        most = 100
        kept = {}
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
