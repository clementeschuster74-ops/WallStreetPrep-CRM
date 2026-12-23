/* One record: beside a list (peek) or on its own page. Every field is edited in place, says where it came from, and can go back. */
{
  const { D, S, R, T, on, render, value, screen, row, plain } = App, { html, icon, plural } = Kit;
  Form.at('edit', () => S.edit);

  const isBlank = (r, f) => !r.values[f.name];
  /* Blanks worth filling, so a closed program is not "incomplete" for having no visa answer. */
  const asks = r => T[r.type].fields.filter(f => f.ask && isBlank(r, f) && (!f.askWhen || r.values[f.askWhen[0]] === f.askWhen[1]) && !['Closed', 'Inactive'].includes(r.values.Status) && !(r.type === 'material' && f.name === 'What it covers' && r.values.Link));
  App.asks = asks;
  function edit(r, name, more = {}) {
    const f = R.fieldOf(r.type, name), from = r.from?.[name]?.url, own = r.values[T[r.type].link];
    S.edit = Form.start(r.type, { record: r.id, open: [name], raw: { [name]: Kit.written(r.values[name]) }, source: f.kind === 'link' ? '' : from || (R.needsSource(r.type) ? own : '') || '', guessed: true, ...more });
  }
  const toField = name => { const i = document.getElementById(Form.idOf('edit', name)); i?.scrollIntoView({ block: 'center' }); (i?.matches('.pick') ? i.querySelector('input:checked') || i.querySelector('input') : i)?.focus() };
  /* Opens a record with one field ready to change. */
  App.openEdit = (r, name, more) => { edit(r, name, more); if (App.wide() && App.screens[S.at.name].peeks) { S.peek = r.id; render(); toField(name) } else { S.nextEdit = S.edit; App.go(r.id); S.after = () => toField(name) } };
  function saveEdit() {
    const d = S.edit, J = Form.judge(d); d.tried = true;
    if (!J.changes.length && !Object.keys(J.problems).length) { S.edit = null; return render() }
    if (Object.keys(J.problems).length) { render(); return Form.focusProblem('edit', J) }
    if (!App.signed('edit-me')) return render();
    const r = App.rec(d.record), name = J.changes[0];
    App.save(async () => Data.add(await Form.upload(Form.toItems(d, J)), { approve: !J.waits }), results => {
      S.edit = null; const x = results[0], ids = results.flatMap(y => y.changes || []);
      App.toast(x?.result === 'saved' ? `${R.label(R.fieldOf(r.type, name))} saved` : x?.result === 'waiting' ? x.why || 'Sent to Updates for someone to check' : x?.why || 'That is already saved.', ids.length ? 'Undo' : '', () => App.undo(ids, 'Undone.'));
      document.querySelector(`[data-do="edit"][data-f="${CSS.escape(name)}"]`)?.focus();
    });
  }
  on({
    edit: e => { edit(App.rec(e.dataset.id), e.dataset.f); S.pop = ''; render(); const i = document.getElementById(Form.idOf('edit', e.dataset.f)); (i?.matches('.pick') ? i.querySelector('input:checked') || i.querySelector('input') : i)?.focus(); i?.select?.() },
    editoff: () => { const n = S.edit?.open[0]; S.edit = null; render(); document.querySelector(`[data-do="edit"][data-f="${CSS.escape(n || '')}"]`)?.focus() },
    editsave: saveEdit,
    addfor: e => { const r = App.rec(e.dataset.id), type = e.dataset.type, raw = {}; for (const f of T[type].fields) if (f.kind === 'ref' && f.to === r.type) raw[f.name] = R.refValue(r); if (r.type === 'program' && R.fieldOf(type, 'Firm')) raw.Firm = r.values.Firm; App.openAdd({ type, raw }) },
    askabout: e => App.askAbout(App.rec(e.dataset.id)),
  });
  App.onSubmit({ edit: saveEdit });
  App.keys.push(e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && S.edit && e.target.dataset?.d === 'edit') { e.preventDefault(); saveEdit(); return true } });

  function editor(r, f) {
    const J = Form.judge(S.edit);
    return html`<form class="editing" data-form="edit" data-key="editing-${f.name}">${Form.field('edit', S.edit, f, J)}${f.kind === 'link' ? '' : Form.source('edit', S.edit, J)}
      <div class="acts end">${App.who('edit-me')}<button type="button" class="btn quiet" data-do="editoff">Cancel</button><button class="btn main" aria-disabled="${!J.changes.length}" ${S.busy ? html`aria-busy="true"` : ''}>${J.waits && J.changes.length ? 'Send to Updates' : 'Save'}</button></div></form>`;
  }
  const by = who => who === 'watcher' ? 'the job board check' : who;
  /* Most of a record comes from one page on one day. That is said once, and a line speaks up only when it differs. */
  const origin = (f, x) => x?.at ? [x.url || '', x.by, Kit.dayOf(x.at)].join('|') : '';
  function common(r) { const n = {}; for (const f of T[r.type].fields) { const k = r.values[f.name] && origin(f, r.from?.[f.name]); if (k) (n[k] ||= []).push(r.from[f.name]) } const top = Object.entries(n).sort((a, b) => b[1].length - a[1].length)[0]; return top?.[1].length > 1 ? { key: top[0], from: top[1][0] } : { key: '' } }
  const says = (x, link) => html`${link && x.url ? html`From <a href="${Kit.link(x.url)}" target="_blank" rel="noopener noreferrer">${Kit.site(x.url)}</a>, by` : 'Saved by'} ${by(x.by)}, ${Kit.ago(x.at)}`;
  function line(r, f, usual) {
    if (S.edit?.record === r.id && S.edit.open[0] === f.name) return editor(r, f);
    const v = r.values[f.name], from = r.from?.[f.name], wait = App.waiting().filter(q => q.record === r.id && q.column === f.name), can = !f.fixed && !D.readOnly;
    return html`<div class="fact ${f.kind === 'long' && v ? 'tall' : ''}" data-key="fact-${f.name}"><dt>${R.label(f)}</dt><dd>${v ? value(r.type, f, v, r) : html`<span class="blank">Blank</span>${f.name === 'Deadline' && App.unread(r) ? html`<small class="from">The posting itself could not be opened yet, so check it there.</small>` : ''}`}
      ${r.over && f.name === 'Status' ? html`<small class="from">Its deadline has passed.</small>` : from?.at && v ? html`<small class="from">${origin(f, from) === usual ? '' : says(from, f.kind !== 'link')}${from.why ? html` ${from.why}` : ''}${from.quote ? html`<q>${from.quote}</q>` : ''}</small>` : ''}
      ${wait.length ? html`<a class="note" href="#updates">${wait.length > 1 ? `${wait.length} answers wait for you: ${wait.map(q => plain(f, q.new)).join(' or ')}` : `Waiting for you: ${plain(f, wait[0].new)}`}</a>` : ''}</dd>
      ${can ? html`<button class="${v ? 'iconbtn' : 'btn small'}" data-do="edit" data-id="${r.id}" data-f="${f.name}" aria-label="${v ? 'Edit' : 'Add'} ${R.label(f)}">${v ? icon('edit') : 'Add'}</button>` : ''}</div>`;
  }
  /* Everything that points at this record, or that it points at, found from the schema's own links. */
  function related(r) {
    const out = [], name = R.refValue(r);
    for (const [k, t] of Object.entries(T)) {
      const refs = t.fields.filter(f => f.kind === 'ref' && f.to === r.type); if (!refs.length) continue;
      out.push([k, D.records.filter(x => x.type === k && refs.some(f => x.values[f.name] === name))]);
    }
    if (r.type === 'program') { const firm = r.values.Firm; for (const k of ['question', 'material']) { const i = out.findIndex(x => x[0] === k), own = i >= 0 ? out[i][1] : []; if (i >= 0) out[i][1] = [...own, ...D.records.filter(x => x.type === k && x.values.Firm === firm && !own.includes(x))] } out.push(['program', D.records.filter(x => x.type === 'program' && x.values.Firm === firm && x !== r), `More at ${firm}`]) }
    return out;
  }
  const change = (a, many) => { const f = a.field && R.fieldOf(App.rec(a.record)?.type || 'program', a.field); return html`<li class="event ${a.undone ? 'undone' : ''}" data-key="ev-${a.id}"><span class="grow">${many ? html`<a href="#${a.record}" data-do="open" data-id="${a.record}"><b>${a.label}</b></a>` : ''}<span class="did">${a.field ? html`${R.label(f || { name: a.field })}: ${a.old ? html`<s>${plain(f, a.old)}</s> ` : ''}<b>${plain(f, a.value) || 'Blank'}</b>` : 'Added'}</span><small>${a.by === 'watcher' ? 'Saved on its own' : `By ${a.by}`}, ${many ? Kit.clock(a.at) : Kit.ago(a.at)}${Kit.link(a.source) ? html`, from <a href="${a.source}" target="_blank" rel="noopener noreferrer">${Kit.site(a.source)}</a>` : ''}${a.why ? `. ${a.why}` : ''}${a.quote ? html`<q>${a.quote}</q>` : ''}</small></span>${a.undone ? html`<span class="pill shut">Undone</span>` : D.readOnly ? '' : html`<button class="btn small" data-do="undo" data-ids="${a.id}" aria-label="Undo ${a.label}${a.field ? ', ' + a.field : ''}">Undo</button>`}</li>` };
  App.event = change;

  function body(r, page) {
    const t = T[r.type], link = Kit.link(r.values[t.link]), blanks = asks(r), facts = t.fields.filter(f => f.name !== t.title && !(f.kind === 'long')), long = t.fields.filter(f => f.kind === 'long' && f.name !== t.title), filled = facts.concat(long).filter(f => r.values[f.name]), open = facts.filter(f => r.values[f.name] || blanks.includes(f) || S.edit?.open[0] === f.name && S.edit.record === r.id), rest = facts.filter(f => !open.includes(f)), events = D.activity.filter(a => a.record === r.id), most = common(r), up = t.parent && R.refRecord(R.fieldOf(r.type, t.parent), r.values[t.parent], D.records);
    const names = { program: 'Programs', question: 'Interview questions', material: 'Prep material', club: 'Clubs' };
    const facty = html`<section class="block"><h3>Details</h3>${most.key ? html`<p class="hint usual">${says(most.from, true)}${open.some(f => r.values[f.name] && r.from?.[f.name]?.at && origin(f, r.from[f.name]) !== most.key) ? ', unless a line says otherwise' : ''}.</p>` : ''}<dl class="facts">${open.map(f => line(r, f, most.key))}</dl>${rest.length ? html`<details class="rest" data-key="rest-${r.id}"><summary>${plural(rest.length, 'more field')} with nothing in ${rest.length > 1 ? 'them' : 'it'}</summary><dl class="facts">${rest.map(f => line(r, f, most.key))}</dl></details>` : ''}</section>`;
    const longs = long.map(f => S.edit?.record === r.id && S.edit.open[0] === f.name ? html`<section class="block" data-key="l-${f.name}">${editor(r, f)}</section>` : html`<section class="block prose" data-key="l-${f.name}"><header><h3>${R.label(f)}</h3>${D.readOnly ? '' : html`<button class="${r.values[f.name] ? 'iconbtn' : 'btn small'}" data-do="edit" data-id="${r.id}" data-f="${f.name}" aria-label="${r.values[f.name] ? 'Edit' : 'Add'} ${R.label(f)}">${r.values[f.name] ? icon('edit') : 'Add'}</button>`}</header>${r.values[f.name] ? html`<p class="long">${r.values[f.name]}</p>` : html`<p class="blank">Nothing written yet.</p>`}</section>`);
    const posts = (r.postings || []).length > 1 ? html`<section class="block"><h3>Postings</h3><ul class="rows">${r.postings.map(p => html`<li><a class="row" href="${Kit.link(p.link)}" target="_blank" rel="noopener noreferrer"><span class="grow"><b>${p.place || Kit.site(p.link)}</b><small>${[p.opened && `Opened ${Kit.day(p.opened)}`, p.due && `closes ${Kit.day(p.due)}`].filter(Boolean).join(', ')}</small></span><span class="end">${App.pill(p.closed ? 'Closed' : 'Opened')}</span></a></li>`)}</ul></section>` : '';
    const rel = related(r).map(([k, list, title]) => html`<section class="block" data-key="rel-${k}"><header><h3>${title || names[k] || T[k].menu}${list.length ? html` <span class="count">${list.length}</span>` : ''}</h3>${title || D.readOnly ? '' : html`<button class="btn small" data-do="addfor" data-type="${k}" data-id="${r.id}">${icon('plus')}Add</button>`}</header>${list.length ? html`<ul class="rows">${list.slice(0, page ? 12 : 5).map(x => row(x, { icon: false }))}</ul>${list.length > (page ? 12 : 5) ? html`<button class="btn small quiet" data-do="listof" data-type="${k}" data-id="${r.id}">See all ${list.length}</button>` : ''}` : title ? html`<p class="blank">Nothing else saved here.</p>` : html`<p class="blank">None yet.</p>`}</section>`);
    const past = html`<section class="block"><h3>History</h3>${events.length ? html`<ul class="events">${events.slice(0, page ? 30 : 6).map(a => change(a))}</ul>` : html`<p class="blank">No changes recorded yet.</p>`}</section>`;
    const H = page ? 'h1' : 'h2', head = html`<header class="top">${page ? html`<a class="back" href="#${t.many}">${icon('left')}${t.menu}</a>` : html`<div class="peekbar"><span class="kind">${icon(App.iconOf(r.type))}${t.one[0].toUpperCase() + t.one.slice(1)}</span><span class="acts"><a class="btn small quiet" href="#${r.id}">Open page</a><button class="iconbtn" data-do="unpeek" aria-label="Close">${icon('close')}</button></span></div>`}
      <${new Kit.Safe(H)} tabindex="-1">${App.star(r)}${R.titleOf(r)}</${new Kit.Safe(H)}>
      <p class="sub">${up ? html`<a href="#${up.id}">${R.titleOf(up)}</a>` : r.type === 'question' || r.type === 'material' ? App.under(r) || t.one : [r.values['Firm type'], r.values.HQ, r.values.City, r.values.Country].filter(Boolean).join(', ')}${r.values.Status ? html` ${App.pill(r.values.Status)}` : ''}</p>
      <div class="acts">${link ? html`<a class="btn ${page ? 'main' : ''}" href="${link}" target="_blank" rel="noopener noreferrer">${{ program: r.values.Status === 'Closed' ? 'Open the posting' : 'Open the application', firm: 'Open the student page', school: 'Open the career office', club: 'Open the website' }[r.type] || 'Open the link'}${icon('out')}</a>` : ''}<button class="btn" data-do="askabout" data-id="${r.id}">${icon('ask')}Ask about this</button><button class="${page ? 'btn quiet' : 'iconbtn'}" data-do="copy" data-text="${R.nameOf(r)}${link ? '\n' + link : ''}" data-say="Name and link copied." aria-label="Copy the name and link">${icon('copy')}${page ? 'Copy' : ''}</button></div>
      <div class="full" role="img" aria-label="${filled.length} of ${facts.length + long.length} fields filled in"><span class="meter"><i style="width:${Math.round(filled.length / (facts.length + long.length) * 100)}%"></i></span><small>${filled.length} of ${facts.length + long.length} filled in${blanks.length ? `, ${blanks.length} worth finding` : ''}</small></div></header>`;
    return page ? html`<div class="page record">${head}<div class="two"><div>${longs}${facty}${past}</div><div>${posts}${rel}</div></div></div>` : html`${head}${longs}${facty}${posts}${rel}${past}`;
  }
  App.peek = r => body(r, false);
  screen('record', id => App.rec(id) ? body(App.rec(id), true) : html`<div class="page"><h1 tabindex="-1">Not saved any more</h1>${App.empty('That record is gone', 'It was taken out, or the link is wrong.', html`<a class="btn" href="#home">Go to Home</a>`)}</div>`);
}
