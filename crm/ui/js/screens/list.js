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
  /* A saved view keeps the filters, the layout, the order and the columns. A ready-made one is only filters. */
  const KEPT = ['look', 'sort', 'dir', 'cols', 'group'], sees = (type, L) => ({ where: JSON.parse(JSON.stringify(L.where)), ...Object.fromEntries(KEPT.map(k => [k, L[k]])) });
  const viewIs = (v, L) => !L.stars && sameWhere(v.where, L.where) && (!v.own || KEPT.every(k => v[k] === undefined || String(v[k]) === String(L[k])));
  const viewOf = (type, L) => { const l = viewsOf(type); return l.find(v => v.own && viewIs(v, L)) || l.find(v => v.own && v.name === L.view) || l.find(v => viewIs(v, L)) };
  App.openView = (type, v) => { S.lists[type] = { ...fresh(type), ...sees(type, { ...fresh(type), ...v }), view: v.name }; keep(); App.go(T[type].many) };
  const counted = (type, v) => Query.run(D.records, { type, where: v.where }).length;
  /* Saved views: one button that names what you are looking at, with all the others behind it. */
  function views(type, L, n) {
    const l = viewsOf(type), now = viewOf(type, L), moved = now?.own && !viewIs(now, L), name = L.stars ? 'Starred' : now ? now.name : 'Filtered', starred = D.records.filter(r => r.type === type && S.stars.includes(r.id)).length; if (S.pop !== 'views') S.naming = false;
    return menu('views', html`${icon('table')}<b>${name}</b>${moved && !L.stars ? html`<span class="hint">changed</span>` : ''}<span class="count">${n}</span>${icon('down')}`, () => S.naming ? html`<form class="mini" data-form="saveview"><label for="viewname">Name this view</label><input id="viewname" type="text" maxlength="30" autocomplete="off" required><p class="hint">Keeps the filters, layout, order and columns.</p><button class="btn main">Save</button></form>`
      : html`<div class="checks" role="group" aria-label="Views">${l.map(v => html`<button class="line ${v === now && !L.stars ? 'on' : ''}" data-do="view" data-name="${v.name}" aria-pressed="${v === now && !L.stars}">${v.name}<span class="count">${counted(type, v)}</span></button>`)}<button class="line ${L.stars ? 'on' : ''}" data-do="starred" aria-pressed="${L.stars}">Starred<span class="count">${starred}</span></button></div>
      <div class="checks after">${moved ? html`<button class="line" data-do="updateview" data-name="${now.name}">${icon('check')}Update ${now.name}</button>` : ''}${L.stars ? '' : html`<button class="line" data-do="nameview">${icon('plus')}Save as a new view</button>`}${now?.own ? html`<button class="line" data-do="pinview" data-name="${now.name}">${icon('memory')}${now.pin === false ? 'Keep in the menu' : 'Take out of the menu'}</button><button class="line" data-do="unview" data-name="${now.name}">${icon('trash')}Delete ${now.name}</button>` : ''}</div>`, { cls: 'view', label: `View: ${name}. Choose another` });
  }
  function filterBody(type, L, f) {
    const all = Query.run(D.records, { type, where: Object.fromEntries(Object.entries(L.where).filter(([k]) => k !== f.name)), q: L.q }), on = L.where[f.name] || [], n = v => all.filter(r => (r.values[f.name] || '') === v).length;
    const opts = [...(f.kind === 'date' ? ['next 7 days', 'next 14 days', 'next 30 days'] : R.schema.lists[f.list]), ''].filter(v => on.includes(v) || f.kind === 'date' || n(v));
    return html`<div class="checks">${opts.map(v => html`<label class="${on.includes(v) ? 'on' : ''}"><input type="checkbox" data-in="filter" data-f="${f.name}" value="${v}" ${on.includes(v) ? html`checked` : ''}>${Query.say(v)}<span class="count">${/^next/.test(v) ? all.filter(r => Query.fits(r.values[f.name], [v])).length : n(v)}</span></label>`)}</div>${on.length ? html`<button class="btn quiet" data-do="unfilter" data-f="${f.name}">Clear</button>` : ''}`;
  }
  const face = (f, on) => html`${R.label(f)}${on?.length ? html`: <b>${on.map(Query.say).join(', ')}</b>` : ''}${icon('down')}`;
  const fieldsOf = type => { const t = T[type], names = [...(isDate(type) ? ['Deadline'] : []), ...(t.filters?.length ? t.filters : t.fields.filter(f => f.kind === 'list').map(f => f.name))]; return names.map(x => R.fieldOf(type, x)).filter(Boolean) };
  /* A list in plain words. The assistant turns it into filters, which can then be changed like any others. */
  const SAY = { program: ['US programs closing this month', 'Open programs that sponsor visas', 'What is not open yet in the UK'], firm: ['Elite boutiques', 'Middle market banks'], club: ['Clubs that take new members in the fall'], question: ['Hard LBO questions', 'Questions with no answer'], school: ['Universities in the United Kingdom'], material: ['Guides on LBO'] };
  const words = type => { const W = S.words || {}; return html`<form class="mini" data-form="words"><label for="wordsq">Describe the list you want</label><input id="wordsq" type="text" data-in="words" value="${W.text || ''}" maxlength="300" autocomplete="off" placeholder="${(SAY[type] || ['Added this month'])[0]}">${W.busy ? html`<p class="steps live" role="status">${W.busy}</p>` : W.said ? html`<p class="hint" role="status">${W.said}</p>` : ''}<button class="btn main" aria-disabled="${!!W.busy}">Show it</button></form>${W.busy || W.said ? '' : html`<div class="checks">${(SAY[type] || []).map(q => html`<button class="line" data-do="sayit" data-q="${q}">${q}</button>`)}</div>`}` };
  function tools(type, L, n) {
    const t = T[type], fs = fieldsOf(type), f = S.pop === 'f-more' && R.fieldOf(type, S.ff || ''), sorts = t.fields.filter(f => ['list', 'date', 'text', 'ref', 'year'].includes(f.kind)), cols = t.fields.filter(f => f.name !== t.title && f.kind !== 'long'); if (S.pop !== 'f-more') S.ff = '';
    const looks = [['table', 'List', 'table'], ['board', 'Board', 'board'], ...(isDate(type) ? [['calendar', 'Calendar', 'calendar']] : []), ...(type === 'question' ? [['cards', 'Practice', 'cards']] : [])];
    return html`<div class="viewbar">${views(type, L, n)}<div class="seg" role="group" aria-label="Show as">${looks.map(([k, name, i]) => html`<button data-do="look" data-to="${k}" aria-pressed="${L.look === k}" aria-label="${name}">${icon(i)}<span class="word">${name}</span></button>`)}</div>
      <div class="tools"><label class="searchbox">${icon('search')}<span class="sr">Search ${t.many}</span><input id="q" type="search" data-in="q" value="${L.q}" placeholder="Search ${t.many}" autocomplete="off"></label>
      ${Data.can.ask ? menu('words', html`${icon('ask')}<span class="word">Describe a list</span>`, () => words(type), { label: 'Describe a list in your own words' }) : ''}
      ${menu('f-more', html`${icon('filter')}<span class="word">Filter</span>`, () => f ? html`<button class="line back-line" data-do="filterfield" data-f="">${icon('left')}<b>${R.label(f)}</b></button>${filterBody(type, L, f)}` : html`<div class="checks">${fs.map(f => html`<button class="line" data-do="filterfield" data-f="${f.name}">${App.fieldIcon(f)}${R.label(f)}${L.where[f.name]?.length ? html`<span class="count">${L.where[f.name].length}</span>` : ''}</button>`)}</div>`, { label: 'Filter' })}
      ${L.look === 'table' ? menu('sort', html`${icon('sort')}<span class="word">Sort</span>`, () => html`<div class="checks">${sorts.map(f => html`<button class="line ${L.sort === f.name ? 'on' : ''}" data-do="sort" data-f="${f.name}">${App.fieldIcon(f)}${R.label(f)}${L.sort === f.name ? html`<span class="count">${f.kind === 'date' ? L.dir > 0 ? 'Earliest first' : 'Latest first' : L.dir > 0 ? 'First to last' : 'Last to first'}</span>` : ''}</button>`)}</div>`, { label: 'Sort' }) : ''}
      ${L.look === 'table' ? menu('cols', html`${icon('columns')}<span class="word">Columns</span>`, () => html`<div class="checks">${cols.map(f => html`<label class="${L.cols.includes(f.name) ? 'on' : ''}"><input type="checkbox" data-in="col" value="${f.name}" ${L.cols.includes(f.name) ? html`checked` : ''}>${R.label(f)}</label>`)}</div>`, { label: 'Columns' }) : ''}</div></div>${chips(type, L)}`;
  }
  /* What narrows the list, in words, each one a menu of its own. */
  function chips(type, L) {
    const on = Object.keys(L.where).filter(k => L.where[k].length); if (!on.length && !L.q && !L.stars) return ''; const known = fieldsOf(type);
    return html`<div class="filters">${on.map(k => { const f = R.fieldOf(type, k); return html`<span class="chip" data-key="chip-${k}">${known.includes(f) ? menu('f-' + Kit.id(k), face(f, L.where[k]), () => filterBody(type, L, f), { cls: 'on' }) : html`<span class="btn on">${R.label(f)}: <b>${L.where[k].map(Query.say).join(', ')}</b></span>`}<button class="iconbtn on" data-do="unfilter" data-f="${k}" aria-label="Remove the ${R.label(f)} filter">${icon('close')}</button></span>` })}${on.length || L.q ? html`<button class="btn quiet" data-do="clear">Clear all</button>` : ''}${saveView(type, L)}</div>`;
  }
  const saveView = (type, L) => viewOf(type, L) || L.stars || !Object.keys(L.where).length ? '' : html`<button class="btn quiet" data-do="nameview">${icon('plus')}Save as a view</button>`;

  function head(type, L, f) { const on = L.sort === f.name; return html`<th scope="col" aria-sort="${on ? L.dir > 0 ? 'ascending' : 'descending' : 'none'}"><button data-do="sort" data-f="${f.name}">${App.fieldIcon(f)}${R.label(f)}${on ? icon('down', L.dir > 0 ? 'up' : '') : ''}</button></th>` }
  /* Beside an open record, or in a narrow window, there is room for three columns: whose it is, where it stands, and when. */
  const brief = (l, t) => { const rank = f => f.name === t.parent ? 0 : f.name === 'Status' ? 1 : f.kind === 'date' ? 2 : 3 + l.indexOf(f), most = [...l].sort((a, b) => rank(a) - rank(b)).slice(0, 3); return l.filter(f => most.includes(f)) };
  const an = t => t.one === 'material' ? 'material' : (/^[aeio]/.test(t.one) ? 'an ' : 'a ') + t.one;
  function table(type, L, rows) {
    const t = T[type], title = R.fieldOf(type, t.title), mine = L.cols.map(n => R.fieldOf(type, n)).filter(f => f && f.name !== t.title), tight = innerWidth >= 760 && innerWidth - (innerWidth < 1024 ? 0 : 236) - (S.peek || S.chat ? 420 : 0) - 420 < mine.length * 120, cols = tight && (S.peek || S.chat || L.cols === t.columns || String(L.cols) === String(t.columns)) ? brief(mine, t) : mine, all = rows.length && rows.every(r => L.chosen.includes(r.id));
    return html`<div class="tablewrap" tabindex="0" role="region" aria-label="${t.menu}"><table class="grid"><thead><tr>${D.readOnly ? '' : html`<th class="tick"><label><input type="checkbox" data-in="chooseall" ${all ? html`checked` : ''}><span class="sr">Choose every row shown</span></label></th>`}${head(type, L, title)}${cols.map(f => head(type, L, f))}</tr></thead>
      <tbody>${rows.map(r => html`<tr data-key="tr-${r.id}" class="${S.peek === r.id ? 'here' : ''} ${L.chosen.includes(r.id) ? 'chosen' : ''}">${D.readOnly ? '' : html`<td class="tick"><label><input type="checkbox" data-in="choose" value="${r.id}" ${L.chosen.includes(r.id) ? html`checked` : ''}><span class="sr">Choose ${R.titleOf(r)}</span></label></td>`}
        <td class="title"><span class="lead">${App.star(r)}${App.mark(r)}<a href="#${r.id}" data-do="open" data-id="${r.id}">${R.titleOf(r)}</a></span></td>${cols.map(f => { const v = r.values[f.name]; return html`<td data-l="${R.label(f)}" class="${v ? f.kind === 'list' && v.length < 16 ? 'term' : '' : 'none'}">${S.cell?.id === r.id && S.cell.f === f.name && S.edit ? html`<div class="pop cellpop" popover="manual" data-key="cellpop">${App.editor(r, f)}</div>` : ''}${v ? value(type, f, v, r) : ''}${f.fixed || D.readOnly || r.over && f.name === 'Status' ? '' : html`<button class="incell ${v ? '' : 'fillin'}" data-do="cell" data-id="${r.id}" data-f="${f.name}" aria-label="${v ? 'Change' : 'Add'} ${R.label(f)} for ${R.titleOf(r)}">${icon(v ? 'edit' : 'plus')}</button>`}</td>` })}</tr>`)}</tbody>${D.readOnly ? '' : html`<tfoot><tr><td></td><td colspan="${cols.length + 1}"><button class="btn quiet" data-do="addtype" data-type="${type}">${icon('plus')}Add ${an(t)}</button></td></tr></tfoot>`}</table></div>`;
  }
  function board(type, L, rows) {
    const t = T[type], groups = t.fields.filter(f => f.kind === 'list'), g = R.fieldOf(type, L.group) || groups[0], opts = R.schema.lists[g.list], cols = [...opts, ''].map(v => [v, rows.filter(r => (r.values[g.name] || '') === v)]).filter(([v, l]) => l.length || g.name === 'Status' && v);
    return html`<div class="boardbar">Grouped by ${menu('group', html`${App.fieldIcon(g)}<b>${R.label(g)}</b>${icon('down')}`, () => html`<div class="checks">${groups.map(f => html`<button class="line ${f === g ? 'on' : ''}" data-do="group" data-f="${f.name}">${R.label(f)}</button>`)}</div>`)}${D.readOnly ? '' : html`<span class="hint">Drag a card to change its ${R.label(g).toLowerCase()}.</span>`}</div>
      <div class="board" tabindex="0" role="region" aria-label="Board">${cols.map(([v, l]) => html`<section class="col" data-drop="${v}" data-f="${g.name}"><h3>${v ? App.pill(v) : html`<span class="pill">Blank</span>`}<span class="count">${l.length}</span></h3><ul>${l.slice(0, 40).map(r => html`<li data-key="card-${r.id}"><a class="card" href="#${r.id}" data-do="open" data-id="${r.id}" draggable="${!D.readOnly && !!v}"><span class="lead">${App.mark(r)}<b>${R.titleOf(r)}</b></span><small>${App.under(r)}</small>${r.values.Deadline && r.values.Status === 'Opened' ? value(type, R.fieldOf(type, 'Deadline'), r.values.Deadline, r) : ''}</a></li>`)}</ul>${l.length > 40 ? html`<p class="hint">and ${l.length - 40} more</p>` : ''}${D.readOnly || !v ? '' : html`<button class="btn quiet" data-do="addtype" data-type="${type}" data-f="${g.name}" data-v="${v}">${icon('plus')}Add</button>`}</section>`)}</div>`;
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
    return html`<div class="calhead"><h2>${Kit.show(first, { month: 'long', year: 'numeric' })}</h2><div class="acts"><button class="btn" data-do="month" data-to="">Today</button><button class="iconbtn" data-do="month" data-to="${Kit.plus(first, -1).slice(0, 7)}" aria-label="Month before">${icon('left')}</button><button class="iconbtn" data-do="month" data-to="${next}" aria-label="Month after">${icon('right')}</button></div><span class="hint">${none ? `${plural(none, 'open program')} ${none === 1 ? 'has' : 'have'} no deadline saved` : ''}</span></div>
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
  /* Rows as a sheet has them: the headings, then one line for each record. Import reads the same shape back. */
  const sheet = (type, ids) => { const fs = T[type].fields, clean = v => String(v || '').replace(/\s+/g, ' '); return [fs.map(f => f.name), ...ids.map(id => fs.map(f => { const v = App.rec(id).values[f.name]; return clean(f.kind === 'ref' && f.to === 'program' ? App.plain(f, v) : v) }))] };
  async function copy(type, ids) { try { await navigator.clipboard.writeText(sheet(type, ids).map(r => r.join('\t')).join('\n')); App.toast(`${plural(ids.length, 'row')} copied. Paste into any sheet.`) } catch { App.toast('This browser did not allow copying.') } }
  /* Nothing saved yet: what belongs here, one made-up example, and every way in. */
  const starter = (type, t) => html`<section class="starter"><div><h2>No ${t.many} yet</h2><p class="sub">${t.about}</p></div>${D.readOnly ? '' : html`<div class="acts"><button class="btn main" data-do="addtype" data-type="${type}">${icon('plus')}Add ${an(t)}</button><button class="btn" data-do="importrows">${icon('import')}Import rows</button>${Data.can.ask ? html`<button class="btn" data-do="chat">${icon('ask')}Ask the assistant to add some</button>` : ''}</div>`}
    <div class="example"><p>Example, not saved</p><dl>${Object.entries(t.example || {}).map(([k, v]) => html`<dt>${R.label(R.fieldOf(type, k))}</dt><dd>${v}</dd>`)}</dl></div></section>`;
  function draw(type) {
    const t = T[type], L = list(type), rows = found(type, L), shown = rows.slice(0, L.most), total = D.records.filter(r => r.type === type).length;
    const body = !total ? starter(type, t) : !rows.length ? App.empty(L.stars && !S.stars.length ? 'Nothing starred yet' : 'Nothing fits', L.stars && !S.stars.length ? 'Press the star beside a name to keep it here.' : L.q ? `No ${t.many} match “${L.q}” with these filters.` : `No ${t.many} match these filters.`, html`<button class="btn" data-do="clear">Clear the filters</button>${L.q ? html`<button class="btn" data-do="addtype" data-type="${type}" data-title="${L.q}">${icon('plus')}Add “${L.q}”</button>` : ''}`)
      : L.look === 'board' ? board(type, L, rows) : L.look === 'calendar' && isDate(type) ? calendar(type, L, rows) : L.look === 'cards' ? practice(L, rows) : table(type, L, shown), look = !rows.length ? 'none' : L.look === 'calendar' && !isDate(type) ? 'table' : L.look;
    return html`<div class="list look-${look}">${App.head({ mark: App.tile(type), title: t.menu, acts: html`${D.readOnly || !total ? '' : html`<button class="btn quiet" data-do="importrows" aria-label="Import">${icon('import')}<span class="word">Import</span></button>`}${rows.length ? menu('export', html`${icon('export')}<span class="word">Export</span>`, () => html`<div class="checks"><button class="line" data-do="copyall">${icon('copy')}Copy ${plural(rows.length, 'row')} for a sheet</button><button class="line" data-do="download">${icon('export')}Download ${plural(rows.length, 'row')} as CSV</button></div>`, { cls: 'quiet', label: 'Export' }) : ''}${D.readOnly || !total ? '' : html`<button class="btn main" data-do="addtype" data-type="${type}">${icon('plus')}Add ${an(t)}</button>`}` })}
      ${total ? tools(type, L, rows.length) : ''}<div class="body">${body}</div>${bulk(type, L)}<footer class="found" role="status" ${total ? '' : html`hidden`}>${rows.length === total ? plural(total, t.one, t.many) : `${rows.length} of ${plural(total, t.one, t.many)}`}${look === 'table' && rows.length > shown.length ? html`<button class="btn quiet" data-do="moreof">Show ${Math.min(PAGE, rows.length - shown.length)} more</button>` : ''}</footer></div>`;
  }
  screen('list', draw, { peeks: true, enter: () => { S.practice = null; S.bulk = null; S.words = null; S.cell = null } });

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
    view: e => { const v = viewsOf(S.at.arg).find(v => v.name === e.dataset.name); S.pop = ''; alter({ ...(v.own ? sees(S.at.arg, { ...state(), ...v }) : { where: JSON.parse(JSON.stringify(v.where)) }), view: v.name, stars: false }) },
    nameview: () => { S.pop = 'views'; S.naming = true; render(); document.getElementById('viewname')?.focus() },
    updateview: e => { Object.assign(S.saved[S.at.arg].find(v => v.name === e.dataset.name), sees(S.at.arg, state())); store.set('views', S.saved); S.pop = ''; render(); App.toast(`${e.dataset.name} updated`) },
    pinview: e => { const v = S.saved[S.at.arg].find(v => v.name === e.dataset.name); v.pin = v.pin === false; store.set('views', S.saved); render() },
    starred: () => { S.pop = ''; alter({ stars: !state().stars, where: {} }) }, clear: () => alter({ where: {}, q: '', stars: false, view: '' }),
    unfilter: e => { const w = { ...state().where }; delete w[e.dataset.f]; S.pop = ''; alter({ where: w }) },
    filterfield: e => { S.ff = e.dataset.f; render(); document.querySelector('#f-more-pop :is(input, .line)')?.focus() }, sayit: e => say(e.dataset.q),
    savedview: e => { const v = (S.saved[e.dataset.type] || []).find(v => v.name === e.dataset.name); if (v) App.openView(e.dataset.type, v) },
    look: e => alter({ look: e.dataset.to, chosen: [] }), group: e => { S.pop = ''; alter({ group: e.dataset.f }) }, month: e => alter({ month: e.dataset.to }),
    sameday: e => alter({ look: 'table', where: { ...state().where, Firm: [e.dataset.firm], [e.dataset.f]: [e.dataset.day], Status: e.dataset.status.split('|') } }),
    sort: e => { const L = state(); alter(L.sort === e.dataset.f ? L.dir > 0 ? { dir: -1 } : { sort: T[S.at.arg].sort || '', dir: 1 } : { sort: e.dataset.f, dir: 1 }) },
    moreof: () => { state().most += PAGE; render() }, addtype: e => App.openAdd({ type: e.dataset.type, raw: { ...(e.dataset.title && { [T[e.dataset.type].title]: e.dataset.title }), ...(e.dataset.v && { [e.dataset.f]: e.dataset.v }) } }),
    listof: e => { const r = App.rec(e.dataset.id), f = T[e.dataset.type].fields.find(f => f.kind === 'ref' && f.to === r.type); App.openList(e.dataset.type, { where: f ? { [f.name]: [R.refValue(r)] } : { Firm: [r.values.Firm] } }) },
    unchoose: () => { state().chosen = []; render() }, reveal: () => { S.practice.open = true; render() }, turn: e => { S.practice = { at: S.practice.at + +e.dataset.by, open: false }; render(); document.getElementById('practiceq')?.focus() },
    unview: e => { S.pop = ''; const type = S.at.arg, was = S.saved[type]; S.saved[type] = was.filter(v => v.name !== e.dataset.name); store.set('views', S.saved); render(); App.toast('View removed.', 'Undo', () => { S.saved[type] = was; store.set('views', S.saved); render() }) },
    copyrows: () => copy(S.at.arg, state().chosen), copyall: () => { S.pop = ''; render(); copy(S.at.arg, found(S.at.arg, state()).map(r => r.id)) },
    download: () => {
      if (Data.preview) return App.toast('This preview page cannot save files. In the app, the file downloads.');
      const type = S.at.arg, ids = found(type, state()).map(r => r.id), cell = v => { v = /^[=+\-@\t]/.test(v) ? "'" + v : v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v }, a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff' + sheet(type, ids).map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = `${T[type].many}-${Kit.today()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); S.pop = ''; render(); App.toast(`${plural(ids.length, 'row')} downloaded`);
    },
    importrows: () => App.openImport(S.at.arg),
  });
  /* The answer's own filter is used; the conversation it took is not kept. */
  async function say(q) {
    q = (q || '').trim(); if (!q || S.words?.busy) return; const type = S.at.arg, L = state(), was = { where: L.where, sort: L.sort, stars: L.stars, q: L.q }; let view, text = '', id = '', bad = ''; S.words = { text: q, busy: 'Reading your request' }; render();
    try { await Data.ask.send({ text: `Show me a filtered list of ${T[type].many}: ${q}` }, p => { if (p.thread) id = p.thread.id; if (p.text) text += p.text; if (p.view) view = p.view; if (p.error) bad = p.error; if (p.step && S.words) { S.words.busy = p.step; render() } }) } catch (e) { bad = e.message }
    if (id) Data.ask.drop(id).catch(() => { }); if (!view || view.type !== type) { S.words = { text: q, said: bad || text || 'That did not fit a list. Try naming a status, a place or a date.' }; return render() }
    S.words = null; S.pop = ''; Object.assign(L, { q: '' }); alter({ where: view.where, sort: view.sort || T[type].sort || '', stars: false }); App.toast(text || 'Filters set.', 'Undo', () => alter(was));
  }
  onInput({ words: e => { S.words = { text: e.value }; return false } });
  App.after(() => { const e = document.querySelector('.cellpop'); if (!e) return; if (!e.matches(':popover-open')) e.showPopover(); const c = e.parentElement.getBoundingClientRect(), w = e.offsetWidth; e.style.left = Math.max(12, Math.min(c.left, innerWidth - w - 12)) + 'px'; e.style.top = c.bottom + 'px'; e.style.maxHeight = Math.max(200, innerHeight - c.bottom - 12) + 'px' });
  document.addEventListener('click', e => { if (S.cell && !e.target.closest('.cellpop,[data-do=cell],#toast')) { S.cell = S.edit = null; render() } });
  App.onSubmit({
    words: () => say(S.words?.text || document.getElementById('wordsq').value), saveview: f => { const type = S.at.arg, name = f.querySelector('input').value.trim(); if (!name) return; if (viewsOf(type).some(v => R.fold(v.name) === R.fold(name))) return App.toast('There is already a view with that name.'); (S.saved[type] ||= []).push({ name, ...sees(type, state()) }); store.set('views', S.saved); state().view = name; keep(); S.pop = ''; S.naming = false; render(); App.toast(`${name} is saved, and in the menu on the left`) },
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
  /* What this page can do, for the search box. */
  const press = id => document.getElementById(id)?.click(), click = (what, d = {}) => () => App.acts[what]({ dataset: d });
  App.offers.push(() => {
    if (S.at.name !== 'list') return []; const type = S.at.arg, t = T[type], L = state(), n = L.chosen.length, has = D.records.some(r => r.type === type); if (!has) return [['page', `Import ${t.many}`, 'import', click('importrows')]];
    return [...(n ? [['chosen', `Change ${plural(n, 'chosen row')}`, 'edit', () => document.getElementById('bulkf')?.focus()], ['chosen', `Copy ${plural(n, 'chosen row')} for a sheet`, 'copy', click('copyrows')], ['chosen', 'Choose none', 'close', click('unchoose')]] : []),
      ['page', 'Filter', 'filter', () => press('f-more')], ['page', 'Sort', 'sort', () => press('sort'), '', 'order'], ['page', 'Choose columns', 'columns', () => press('cols'), '', 'show hide fields'], ...(Data.can.ask ? [['page', 'Describe a list in words', 'ask', () => press('words')]] : []),
      ...[['table', 'list'], ['board', 'board'], ...(isDate(type) ? [['calendar', 'calendar']] : []), ...(type === 'question' ? [['cards', 'practice']] : [])].filter(([k]) => k !== L.look).map(([k, name]) => ['page', name === 'practice' ? 'Practice these questions' : `Show as a ${name}`, k, click('look', { to: k }), '', 'view layout']),
      ['page', 'Save this as a view', 'plus', click('nameview')], ['page', `Export ${t.many} to a sheet`, 'copy', click('copyall'), '', 'copy excel'], ['page', `Download ${t.many} as CSV`, 'export', click('download'), '', 'export excel file'], ...(D.readOnly ? [] : [['page', `Import ${t.many}`, 'import', click('importrows'), '', 'upload sheet csv excel paste rows']]),
      ...(Object.keys(L.where).length || L.q ? [['page', 'Clear the filters', 'close', click('clear')]] : [])];
  });
  /* J and K walk the list, Enter opens, X chooses. */
  App.keys.push((e, typing) => { if (typing || S.dialog || S.at.name !== 'list' || e.metaKey || e.ctrlKey || !['j', 'k', 'x'].includes(e.key)) return; const all = [...document.querySelectorAll('#main .title a[data-id], #main .card')], at = all.indexOf(document.activeElement); if (e.key === 'x') { if (at >= 0) { document.activeElement.closest('tr')?.querySelector('input[type=checkbox]')?.click(); return true } return } const to = all[Math.max(0, Math.min(all.length - 1, at + (e.key === 'j' ? 1 : -1)))]; to?.focus(); if (S.peek && to) { S.peek = to.dataset.id; render() } return true });
}
