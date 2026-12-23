/* A list for any kind of record. Columns, filters, ready-made views and grouping come from schema.json. */
{
  const { D, S, R, T, on, onInput, screen, render, value, menu } = App, { html, icon, plural, store } = Kit, PAGE = 60;
  const fresh = type => ({ q: '', where: {}, sort: T[type].sort || '', dir: 1, look: 'table', group: T[type].group, stars: false, view: '', cols: T[type].columns, most: PAGE, month: '', chosen: [] });
  const list = type => S.lists[type] ||= fresh(type), state = () => list(S.at.arg);
  const keep = () => store.set('lists', Object.fromEntries(Object.entries(S.lists).map(([k, v]) => [k, { ...v, chosen: [], most: PAGE, q: '' }])));
  const query = (type, L) => ({ type, where: L.where, sort: L.sort, dir: L.dir, q: L.q, stars: L.stars && S.stars });
  const found = (type, L) => Query.run(D.records, query(type, L));
  const sameWhere = (a, b) => { const c = w => JSON.stringify(Object.entries(w || {}).filter(([, v]) => v.length).map(([k, v]) => [k, [...v].sort()]).sort()); return c(a) === c(b) };
  const isDate = type => T[type].fields.find(f => f.kind === 'date' && ['Deadline'].includes(f.name));
  /* Opens a list already narrowed, from Home, Ask or a record. */
  App.openList = (type, { where = {}, sort, look } = {}) => { S.lists[type] = { ...fresh(type), where, ...(sort !== undefined && { sort }), ...(look && { look }) }; keep(); App.go(T[type].many) };

  const viewsOf = type => [{ name: 'All', where: {} }, ...(T[type].views || []), ...(S.saved[type] || []).map(v => ({ ...v, own: true }))];
  const tabs = (type, L) => html`<div class="tabs" role="group" aria-label="Views">${viewsOf(type).map(v => { const on = !L.stars && sameWhere(v.where, L.where), n = Query.run(D.records, { type, where: v.where }).length; return html`<button data-do="view" data-name="${v.name}" aria-pressed="${on}">${v.name}<span class="count">${n}</span></button>` })}<button data-do="starred" aria-pressed="${L.stars}">${icon('star')}Starred<span class="count">${D.records.filter(r => r.type === type && S.stars.includes(r.id)).length}</span></button></div>`;
  function filterBody(type, L, f) {
    const all = Query.run(D.records, { type, where: Object.fromEntries(Object.entries(L.where).filter(([k]) => k !== f.name)), q: L.q }), on = L.where[f.name] || [], n = v => all.filter(r => (r.values[f.name] || '') === v).length;
    const opts = [...(f.kind === 'date' ? ['next 7 days', 'next 14 days', 'next 30 days'] : R.schema.lists[f.list]), ''].filter(v => on.includes(v) || f.kind === 'date' || n(v));
    return html`<div class="checks">${opts.map(v => html`<label class="${on.includes(v) ? 'on' : ''}"><input type="checkbox" data-in="filter" data-f="${f.name}" value="${v}" ${on.includes(v) ? html`checked` : ''}>${Query.say(v)}<span class="count">${/^next/.test(v) ? all.filter(r => Query.fits(r.values[f.name], [v])).length : n(v)}</span></label>`)}</div>${on.length ? html`<button class="btn small quiet" data-do="unfilter" data-f="${f.name}">Clear</button>` : ''}`;
  }
  const face = (f, on) => html`${R.label(f)}${on?.length ? html`: <b>${on.map(Query.say).join(', ')}</b>` : ''}${icon('down')}`;
  function tools(type, L, n) {
    const t = T[type], names = [...(isDate(type) ? ['Deadline'] : []), ...(t.filters || t.fields.filter(f => f.kind === 'list').map(f => f.name))], fs = names.map(x => R.fieldOf(type, x)).filter(Boolean), shown = fs.filter((f, i) => i < 4 && innerWidth >= 760 || L.where[f.name]?.length), more = fs.filter(f => !shown.includes(f)), other = Object.keys(L.where).filter(k => L.where[k].length && !names.includes(k)), any = Object.values(L.where).some(w => w.length) || L.q;
    const looks = [['table', 'List', 'table'], ['board', 'Board', 'board'], ...(isDate(type) ? [['calendar', 'Calendar', 'calendar']] : []), ...(type === 'question' ? [['cards', 'Practice', 'cards']] : [])];
    return html`<div class="tools"><label class="searchbox">${icon('search')}<span class="sr">Search ${t.many}</span><input id="q" type="search" data-in="q" value="${L.q}" placeholder="Search ${t.many}" autocomplete="off"></label>
      <div class="filters">${shown.map(f => menu('f-' + Kit.id(f.name), face(f, L.where[f.name]), () => filterBody(type, L, f), { cls: L.where[f.name]?.length ? 'on' : '' }))}
      ${other.map(k => html`<button class="btn on" data-do="unfilter" data-f="${k}">${R.label(R.fieldOf(type, k))}: <b>${L.where[k].map(Query.say).join(', ')}</b>${icon('close')}<span class="sr">Remove</span></button>`)}
      ${more.length ? menu('f-more', html`${icon('filter')}${shown.length ? 'More' : 'Filter'}`, () => html`<div class="checks">${more.map(f => html`<button class="line" data-do="morefilter" data-f="${f.name}">${R.label(f)}</button>`)}</div>`) : ''}
      ${any ? html`<button class="btn quiet" data-do="clear">Clear all</button>` : ''}</div>
      <div class="look"><div class="seg" role="group" aria-label="Show as">${looks.map(([k, name, i]) => html`<button data-do="look" data-to="${k}" aria-pressed="${L.look === k}">${icon(i)}${name}</button>`)}</div></div></div>`;
  }
  const saveView = (type, L) => { const known = viewsOf(type).some(v => sameWhere(v.where, L.where)), own = (S.saved[type] || []).find(v => sameWhere(v.where, L.where)); return own ? html`<button class="btn small quiet" data-do="unview" data-name="${own.name}">${icon('trash')}Remove this view</button>` : known ? '' : menu('saveview', html`${icon('plus')}Save as a view`, () => html`<form class="mini" data-form="saveview"><label for="viewname">Name this view</label><input id="viewname" type="text" maxlength="30" autocomplete="off" required><button class="btn main">Save</button></form>`, { cls: 'small' }) };

  function head(type, L, f) { const on = L.sort === f.name; return html`<th scope="col" aria-sort="${on ? L.dir > 0 ? 'ascending' : 'descending' : 'none'}"><button data-do="sort" data-f="${f.name}">${R.label(f)}${on ? icon('down', L.dir > 0 ? 'up' : '') : ''}</button></th>` }
  /* Beside an open record, or in a narrow window, there is room for three columns: whose it is, where it stands, and when. */
  const brief = (l, t) => { const rank = f => f.name === t.parent ? 0 : f.name === 'Status' ? 1 : f.kind === 'date' ? 2 : 3 + l.indexOf(f), most = [...l].sort((a, b) => rank(a) - rank(b)).slice(0, 3); return l.filter(f => most.includes(f)) };
  function table(type, L, rows) {
    const t = T[type], title = R.fieldOf(type, t.title), mine = L.cols.map(n => R.fieldOf(type, n)).filter(f => f && f.name !== t.title), tight = innerWidth >= 760 && innerWidth - (innerWidth < 1024 ? 0 : 236) - (S.peek ? 440 : 0) - 480 < mine.length * 112, cols = tight && (S.peek || L.cols === t.columns || String(L.cols) === String(t.columns)) ? brief(mine, t) : mine, all = rows.length && rows.every(r => L.chosen.includes(r.id));
    return html`<div class="tablewrap"><table class="grid"><thead><tr>${D.readOnly ? '' : html`<th class="tick"><label><input type="checkbox" data-in="chooseall" ${all ? html`checked` : ''}><span class="sr">Choose every row shown</span></label></th>`}${head(type, L, title)}${cols.map(f => head(type, L, f))}</tr></thead>
      <tbody>${rows.map(r => html`<tr data-key="tr-${r.id}" class="${S.peek === r.id ? 'here' : ''} ${L.chosen.includes(r.id) ? 'chosen' : ''}">${D.readOnly ? '' : html`<td class="tick"><label><input type="checkbox" data-in="choose" value="${r.id}" ${L.chosen.includes(r.id) ? html`checked` : ''}><span class="sr">Choose ${R.titleOf(r)}</span></label></td>`}
        <td class="title"><span class="lead">${App.star(r)}<a href="#${r.id}" data-do="open" data-id="${r.id}">${R.titleOf(r)}</a></span></td>${cols.map(f => { const v = r.values[f.name]; return html`<td data-l="${R.label(f)}" class="${v ? f.kind === 'list' && v.length < 16 ? 'term' : '' : 'none'}">${v ? value(type, f, v, r) : f.fixed || D.readOnly ? '' : html`<button class="fillin" data-do="fillin" data-id="${r.id}" data-f="${f.name}" aria-label="Add ${R.label(f)} for ${R.titleOf(r)}">Add</button>`}</td>` })}</tr>`)}</tbody></table></div>`;
  }
  function board(type, L, rows) {
    const t = T[type], groups = t.fields.filter(f => f.kind === 'list'), g = R.fieldOf(type, L.group) || groups[0], opts = R.schema.lists[g.list], cols = [...opts, ''].map(v => [v, rows.filter(r => (r.values[g.name] || '') === v)]).filter(([v, l]) => l.length || g.name === 'Status' && v);
    return html`<div class="boardbar">Grouped by ${menu('group', html`<b>${R.label(g)}</b>${icon('down')}`, () => html`<div class="checks">${groups.map(f => html`<button class="line ${f === g ? 'on' : ''}" data-do="group" data-f="${f.name}">${R.label(f)}</button>`)}</div>`, { cls: 'small' })}${D.readOnly ? '' : html`<span class="hint">Drag a card to change its ${R.label(g).toLowerCase()}.</span>`}</div>
      <div class="board" tabindex="0" role="region" aria-label="Board">${cols.map(([v, l]) => html`<section class="col" data-drop="${v}" data-f="${g.name}"><h3>${v || 'Blank'}<span class="count">${l.length}</span></h3><ul>${l.slice(0, 40).map(r => html`<li data-key="card-${r.id}"><a class="card" href="#${r.id}" data-do="open" data-id="${r.id}" draggable="${!D.readOnly && !!v}"><b>${R.titleOf(r)}</b><small>${App.under(r)}</small>${r.values.Deadline && r.values.Status === 'Opened' ? value(type, R.fieldOf(type, 'Deadline'), r.values.Deadline, r) : ''}</a></li>`)}</ul>${l.length > 40 ? html`<p class="hint">and ${l.length - 40} more</p>` : ''}</section>`)}</div>`;
  }
  function calendar(type, L, rows) {
    const m = L.month || Kit.today().slice(0, 7), first = m + '-01', lead = new Date(first + 'T00:00:00Z').getUTCDay(), start = Kit.plus(first, -lead), next = Kit.plus(first, 32).slice(0, 7), total = Math.ceil((lead + Kit.between(first, next + '-01')) / 7) * 7, on = {};
    const put = (day, r, what) => (on[day] ||= []).push([r, what]);
    for (const r of rows) { if (r.values.Deadline && r.values.Status !== 'Closed') put(r.values.Deadline, r, 'closes'); if (r.values['Opened on'] && r.values.Status !== 'Closed') put(r.values['Opened on'], r, 'opened') }
    for (const o of D.openings) { const r = App.rec(o.record); if (!r || rows.includes(r)) put(o.on, r || { id: '', values: {}, firm: o.firm }, 'opens') }
    const days = Array.from({ length: total }, (_, i) => Kit.plus(start, i)), none = rows.filter(r => r.values.Status === 'Opened' && !r.values.Deadline).length;
    /* A firm that opens twelve programs on one day is one line, which opens the twelve. */
    const VERB = { closes: ['close', 'Deadline'], opened: ['opened', 'Opened on'] };
    const group = l => { const m = new Map(); for (const [r, what] of l) { const k = what === 'opens' ? r : r.values.Firm + '|' + what; m.has(k) ? m.get(k).push(r) : m.set(k, Object.assign([r], { what })) } return [...m.values()] };
    const several = (g, day) => html`<li class="${g.what}"><a href="#${T[type].many}" data-do="sameday" data-firm="${g[0].values.Firm}" data-f="${VERB[g.what][1]}" data-day="${day}" data-status="${[...new Set(g.map(r => r.values.Status || ''))].join('|')}"><b>${g[0].values.Firm}</b>, <span>${g.length} ${VERB[g.what][0]}</span></a></li>`;
    const item = ([r, what]) => r.id ? html`<li class="${what}"><a href="#${r.id}" data-do="open" data-id="${r.id}"><b>${r.values.Firm}</b> <span>${what}</span><span class="sr">, ${R.titleOf(r)}</span></a></li>` : html`<li class="${what}"><b>${r.firm}</b> ${what}</li>`;
    return html`<div class="calhead"><h2>${Kit.show(first, { month: 'long', year: 'numeric' })}</h2><div class="acts"><button class="btn small" data-do="month" data-to="">Today</button><button class="iconbtn" data-do="month" data-to="${Kit.plus(first, -1).slice(0, 7)}" aria-label="Month before">${icon('left')}</button><button class="iconbtn" data-do="month" data-to="${next}" aria-label="Month after">${icon('right')}</button></div><span class="hint">${none ? `${plural(none, 'open program')} ${none === 1 ? 'has' : 'have'} no deadline saved` : ''}</span></div>
      <div class="cal"><div class="dows" aria-hidden="true">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => html`<span>${d}</span>`)}</div><ol>${days.map(d => html`<li class="${d.slice(0, 7) !== m ? 'out' : ''} ${d === Kit.today() ? 'now' : ''} ${on[d] ? '' : 'free'}"><time datetime="${d}"><span class="n">${+d.slice(8)}</span><span class="dow">${Kit.show(d, { weekday: 'short', month: 'short' })}</span></time>${on[d] ? html`<ul>${group(on[d]).map(g => g.length > 1 ? several(g, d) : item([g[0], g.what]))}</ul>` : ''}</li>`)}</ol></div>`;
  }
  /* Say the answer aloud, then look. Nothing is scored. */
  function practice(L, rows) {
    const list = rows.filter(r => r.values['Good answer']), P = S.practice ||= { at: 0, open: false }; P.at = Math.min(P.at, Math.max(0, list.length - 1)); const r = list[P.at];
    if (!r) return App.empty('No answers to practice with', 'These questions have no written answer yet. Add one, or widen the filters.');
    return html`<section class="practice" aria-live="polite"><p class="hint">${P.at + 1} of ${list.length}. Say your answer aloud, then look.</p><h2 tabindex="-1" id="practiceq">${R.titleOf(r)}</h2><p class="sub">${[r.values.Topic, r.values.Difficulty, r.values.Firm && `asked at ${r.values.Firm}`].filter(Boolean).join(', ')}</p>
      ${P.open ? html`<p class="long answer">${r.values['Good answer']}</p>` : html`<button class="btn main" data-do="reveal">Show the answer</button>`}
      <div class="acts"><button class="btn" data-do="turn" data-by="-1" aria-disabled="${!P.at}">${icon('left')}Before</button><button class="btn" data-do="turn" data-by="1" aria-disabled="${P.at >= list.length - 1}">Next${icon('right')}</button><a class="btn quiet" href="#${r.id}" data-do="open" data-id="${r.id}">Open the question</a></div></section>`;
  }
  /* Several rows at once: one field, one value, one source. */
  function bulk(type, L) {
    const n = L.chosen.length; if (!n) return ''; const t = T[type], fs = t.fields.filter(f => f.kind === 'list'), f = R.fieldOf(type, S.bulk?.f || (type === 'program' ? 'Status' : t.group)) || fs[0], v = S.bulk?.v || '';
    return html`<form class="bulk" data-form="bulk" aria-label="Change the chosen rows"><b>${n} chosen</b><label class="sr" for="bulkf">Field</label><select id="bulkf" data-in="bulkf">${fs.map(x => html`<option value="${x.name}" ${x === f ? html`selected` : ''}>${R.label(x)}</option>`)}</select><label class="sr" for="bulkv">New value</label><select id="bulkv" data-in="bulkv"><option value="">Set to</option>${R.schema.lists[f.list].map(x => html`<option value="${x}" ${x === v ? html`selected` : ''}>${x}</option>`)}</select>${App.who('bulk-me')}<button class="btn main" aria-disabled="${!v}">Save ${plural(n, 'row')}</button><button type="button" class="btn" data-do="copyrows">${icon('copy')}Copy for a sheet</button><button type="button" class="btn quiet" data-do="unchoose">Cancel</button></form>`;
  }
  function draw(type) {
    const t = T[type], L = list(type), rows = found(type, L), shown = rows.slice(0, L.most), total = D.records.filter(r => r.type === type).length;
    const body = !total ? App.empty(`No ${t.many} yet`, `Paste a link, type a sentence, or bring rows from a sheet.`, html`<button class="btn main" data-do="addtype" data-type="${type}">${icon('plus')}Add the first one</button>`) : !rows.length ? App.empty(L.stars && !S.stars.length ? 'Nothing starred yet' : 'Nothing fits', L.stars && !S.stars.length ? 'Press the star beside a name to keep it here.' : L.q ? `No ${t.many} match “${L.q}” with these filters.` : `No ${t.many} match these filters.`, html`<button class="btn" data-do="clear">Clear the filters</button>${L.q ? html`<button class="btn" data-do="addtype" data-type="${type}" data-title="${L.q}">${icon('plus')}Add “${L.q}”</button>` : ''}`)
      : L.look === 'board' ? board(type, L, rows) : L.look === 'calendar' && isDate(type) ? calendar(type, L, rows) : L.look === 'cards' ? practice(L, rows) : html`${table(type, L, shown)}${rows.length > shown.length ? html`<div class="acts mid"><button class="btn" data-do="moreof">Show ${Math.min(PAGE, rows.length - shown.length)} more</button></div>` : ''}`;
    const cols = t.fields.filter(f => f.name !== t.title && f.kind !== 'long');
    return html`<div class="page list"><header class="title"><h1 tabindex="-1">${t.menu}</h1><div class="acts">${L.look === 'table' ? menu('cols', html`${icon('columns')}Columns`, () => html`<div class="checks">${cols.map(f => html`<label class="${L.cols.includes(f.name) ? 'on' : ''}"><input type="checkbox" data-in="col" value="${f.name}" ${L.cols.includes(f.name) ? html`checked` : ''}>${R.label(f)}</label>`)}</div>`, { cls: 'quiet' }) : ''}<button class="btn" data-do="addtype" data-type="${type}">${icon('plus')}Add ${t.one === 'material' ? 'material' : (/^[aeio]/.test(t.one) ? 'an ' : 'a ') + t.one}</button></div></header>
      ${tabs(type, L)}${tools(type, L, rows.length)}<div class="found" role="status">${rows.length === total ? plural(total, t.one, t.many) : `${rows.length} of ${plural(total, t.one, t.many)}`}${saveView(type, L)}</div>${body}${bulk(type, L)}</div>`;
  }
  screen('list', draw, { peeks: true, enter: () => { S.practice = null; S.bulk = null } });

  const alter = (o, more) => { const L = state(); Object.assign(L, o, { most: PAGE }); S.practice = null; keep(); render() };
  onInput({
    q: e => { const L = state(); L.q = e.value; L.most = PAGE }, viewname: () => false,
    filter: e => { const L = state(), w = L.where[e.dataset.f] || [], v = e.value; L.where = { ...L.where, [e.dataset.f]: e.checked ? [...w, v] : w.filter(x => x !== v) }; if (!L.where[e.dataset.f].length) delete L.where[e.dataset.f]; L.most = PAGE; S.practice = null; keep() },
    col: e => { const L = state(); L.cols = e.checked ? T[S.at.arg].fields.map(f => f.name).filter(n => L.cols.includes(n) || n === e.value) : L.cols.filter(n => n !== e.value); keep() },
    choose: e => { const L = state(); L.chosen = e.checked ? [...L.chosen, e.value] : L.chosen.filter(x => x !== e.value) },
    chooseall: e => { const L = state(); L.chosen = e.checked ? found(S.at.arg, L).slice(0, L.most).map(r => r.id) : [] },
    bulkf: e => { S.bulk = { f: e.value, v: '' } }, bulkv: e => { S.bulk = { ...S.bulk, v: e.value } },
  });
  on({
    view: e => { const v = viewsOf(S.at.arg).find(v => v.name === e.dataset.name); alter({ where: JSON.parse(JSON.stringify(v.where)), stars: false }) },
    starred: () => alter({ stars: !state().stars, where: {} }), clear: () => alter({ where: {}, q: '', stars: false }),
    unfilter: e => { const w = { ...state().where }; delete w[e.dataset.f]; S.pop = ''; alter({ where: w }) },
    morefilter: e => { const L = state(), f = R.fieldOf(S.at.arg, e.dataset.f); L.where = { ...L.where, [f.name]: ['any'] }; S.pop = 'f-' + Kit.id(f.name); L.where[f.name] = R.schema.lists[f.list].filter(v => D.records.some(r => r.type === S.at.arg && r.values[f.name] === v)); render(); document.querySelector(`#${S.pop}-pop input`)?.focus() },
    look: e => alter({ look: e.dataset.to, chosen: [] }), group: e => { S.pop = ''; alter({ group: e.dataset.f }) }, month: e => alter({ month: e.dataset.to }),
    sameday: e => alter({ look: 'table', where: { ...state().where, Firm: [e.dataset.firm], [e.dataset.f]: [e.dataset.day], Status: e.dataset.status.split('|') } }),
    sort: e => { const L = state(); alter(L.sort === e.dataset.f ? L.dir > 0 ? { dir: -1 } : { sort: T[S.at.arg].sort || '', dir: 1 } : { sort: e.dataset.f, dir: 1 }) },
    moreof: () => { state().most += PAGE; render() }, addtype: e => App.openAdd({ type: e.dataset.type, raw: e.dataset.title ? { [T[e.dataset.type].title]: e.dataset.title } : {} }),
    fillin: e => App.openEdit(App.rec(e.dataset.id), e.dataset.f),
    listof: e => { const r = App.rec(e.dataset.id), f = T[e.dataset.type].fields.find(f => f.kind === 'ref' && f.to === r.type); App.openList(e.dataset.type, { where: f ? { [f.name]: [R.refValue(r)] } : { Firm: [r.values.Firm] } }) },
    unchoose: () => { state().chosen = []; render() }, reveal: () => { S.practice.open = true; render() }, turn: e => { S.practice = { at: S.practice.at + +e.dataset.by, open: false }; render(); document.getElementById('practiceq')?.focus() },
    unview: e => { const type = S.at.arg, was = S.saved[type]; S.saved[type] = was.filter(v => v.name !== e.dataset.name); store.set('views', S.saved); render(); App.toast('View removed.', 'Undo', () => { S.saved[type] = was; store.set('views', S.saved); render() }) },
    copyrows: async () => { const type = S.at.arg, L = state(), fs = T[type].fields, clean = v => String(v || '').replace(/\s+/g, ' '), text = [fs.map(f => f.name), ...L.chosen.map(id => fs.map(f => clean(f.kind === 'ref' && f.to === 'program' ? App.plain(f, App.rec(id).values[f.name]) : App.rec(id).values[f.name])))].map(x => x.join('\t')).join('\n'); try { await navigator.clipboard.writeText(text); App.toast(`${plural(L.chosen.length, 'row')} copied. Paste into any sheet.`) } catch { App.toast('This browser did not allow copying.') } },
  });
  App.onSubmit({
    saveview: f => { const type = S.at.arg, name = f.querySelector('input').value.trim(); if (!name) return; if (viewsOf(type).some(v => R.fold(v.name) === R.fold(name))) return App.toast('There is already a view with that name.'); (S.saved[type] ||= []).push({ name, where: state().where }); store.set('views', S.saved); S.pop = ''; render(); App.toast(`Saved as ${name}`) },
    bulk: () => {
      const type = S.at.arg, L = state(), f = S.bulk?.f || (type === 'program' ? 'Status' : T[type].group), v = S.bulk?.v; if (!v || !App.signed('bulk-me')) return render();
      const items = L.chosen.map(App.rec).filter(r => (r.values[f] || '') !== v).flatMap(r => R.items({ record: r.id, type, values: { [f]: v }, source: r.values[T[type].link] || '' }, D.records, S.me, new Date().toISOString()));
      if (!items.length) return App.toast('They already say that.'); App.saveItems(items, { say: `${plural(items.length, 'row')} saved`, done: () => { L.chosen = []; S.bulk = null } });
    },
  });
  /* Dropping a card on a column opens the change, filled in, so the source is still checked. */
  let held = '';
  document.addEventListener('dragstart', e => { const c = e.target.closest?.('.card'); if (c) { held = c.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', held) } });
  document.addEventListener('dragover', e => { const c = held && e.target.closest?.('[data-drop]'); if (!c) return; e.preventDefault(); document.querySelectorAll('.over').forEach(x => x !== c && x.classList.remove('over')); c.classList.add('over') });
  document.addEventListener('dragend', () => { held = ''; document.querySelectorAll('.over').forEach(x => x.classList.remove('over')) });
  document.addEventListener('drop', e => { const c = held && e.target.closest?.('[data-drop]'); if (!c) return; e.preventDefault(); const r = App.rec(held), f = c.dataset.f, v = c.dataset.drop; held = ''; c.classList.remove('over'); if (!v || (r.values[f] || '') === v) return; App.openEdit(r, f, { raw: { [f]: v }, touched: [f] }) });
  /* J and K walk the list, Enter opens, X chooses. */
  App.keys.push((e, typing) => { if (typing || S.dialog || S.at.name !== 'list' || e.metaKey || e.ctrlKey || !['j', 'k', 'x'].includes(e.key)) return; const all = [...document.querySelectorAll('#main .title a[data-id], #main .card')], at = all.indexOf(document.activeElement); if (e.key === 'x') { if (at >= 0) { document.activeElement.closest('tr')?.querySelector('input[type=checkbox]')?.click(); return true } return } const to = all[Math.max(0, Math.min(all.length - 1, at + (e.key === 'j' ? 1 : -1)))]; to?.focus(); if (S.peek && to) { S.peek = to.dataset.id; render() } return true });
}
