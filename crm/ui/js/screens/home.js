/* Home answers three things on the first screen: what opened, what closes next, and what needs you. */
{
  const { D, S, R, T, on, screen, render, decisions } = App, { html, icon, plural } = Kit, WEEKS = 9;
  const programs = () => D.records.filter(r => r.type === 'program'), isOpen = r => r.values.Status === 'Opened', left = r => r.values.Deadline ? Kit.between(Kit.today(), r.values.Deadline) : null;
  /* The day the firm opened it. The day it was saved here only counts when the check saw it open. */
  const opened = r => r.values['Opened on'] || (D.drops.find(d => d.record === r.id)?.at && Kit.dayOf(D.drops.find(d => d.record === r.id).at)) || '';
  const drops = days => programs().filter(r => isOpen(r) && opened(r) >= Kit.plus(Kit.today(), -days) && opened(r) <= Kit.today()).sort((a, b) => opened(a) < opened(b) ? 1 : -1);
  /* A firm that gives no deadline is not the same as a posting nobody has read yet. The updater marks each one it reads. */
  const none = l => l.every(r => r.postings?.length && r.postings.every(p => p.closed || p.read)) ? 'No deadline given' : 'Deadline not known yet';
  const Count = n => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] || String(n);
  function headline() {
    const o = drops(7).length, soon = programs().filter(r => isOpen(r) && left(r) !== null && left(r) >= 0 && left(r) <= 7).length;
    if (!programs().length) return 'Nothing saved yet'; const n = programs().filter(isOpen).length; if (!o && !soon) return n ? `A quiet week, with ${plural(n, 'program')} open` : 'A quiet week, with nothing open';
    return `${Count(o)} ${o === 1 ? 'program' : 'programs'} opened this week, ${soon ? Count(soon).toLowerCase() : 'none'} ${soon === 1 ? 'closes' : 'close'} in the next seven days`;
  }
  /* The season: a row for each firm and closing day, from the day it opened to the day it closes. Many firms never say when
     they close. Those come after, one row for each firm, with a bar that runs on without an end. */
  function lanes(start, end) {
    const m = new Map(), put = (key, r, off) => m.has(key) ? m.get(key).l.push(r) : m.set(key, { key, l: [r], off, sort: off || '9' }), asked = r => D.queue.find(q => q.record === r.id && q.column === 'Deadline')?.new;
    for (const r of programs().filter(isOpen)) if (!r.values.Deadline) put(r.values.Firm, r, ''); else if (left(r) >= 0) put(r.values.Firm + '|' + r.values.Deadline, r, r.values.Deadline);
    const rows = [...m.values()].map(x => { const l = x.l.sort((a, b) => opened(a) < opened(b) ? 1 : -1); const maybe = x.off ? '' : l.map(asked).filter(Boolean).sort()[0] || ''; return { ...x, sort: maybe || x.sort, maybe, l, r: l[0], firm: l[0].values.Firm, on: x.off ? opened(l.at(-1)) : opened(l[0]) } });
    for (const o of D.openings) if (o.on >= Kit.today() && o.on < end) rows.push({ key: 'o-' + o.firm, l: [], r: App.rec(o.record), firm: o.firm, on: o.on, off: '', will: true, sort: o.on });
    const starred = x => x.l.some(r => S.stars.includes(r.id));
    return rows.sort((a, b) => starred(b) - starred(a) || (a.sort !== b.sort ? a.sort < b.sort ? -1 : 1 : a.on < b.on ? 1 : -1));
  }
  function season() {
    const start = Kit.plus(Kit.today(), -7), end = Kit.plus(start, WEEKS * 7), at = d => Math.max(0, Math.min(100, Kit.between(start, d) / (WEEKS * 7) * 100));
    const rows = lanes(start, end), shown = rows.slice(0, S.allSeason ? 200 : 14), weeks = Array.from({ length: WEEKS }, (_, i) => Kit.plus(start, i * 7)), name = r => R.titleOf(r).replace(/^\d{4} /, '');
    return html`<section class="season tile" aria-labelledby="seasonh"><header><h2 id="seasonh">What closes next</h2><p class="key">${shown.some(x => x.off && Kit.between(Kit.today(), x.off) <= 7) ? html`<span><i class="k hot"></i>Closes within a week</span>` : ''}<span><i class="k"></i>Open</span>${shown.some(x => x.will) ? html`<span><i class="k will"></i>Opens on an announced day</span>` : ''}</p></header>
      <div class="lanes" style="--today:${at(Kit.today())}%"><div class="axis" aria-hidden="true"><span></span><div>${weeks.map((w, i) => html`<i style="left:${at(w)}%">${i === 1 ? 'Today' : Kit.day(w)}</i>`)}</div></div>
      <ul data-fit>${shown.map(({ key, l, r, firm, on, off, will, maybe }) => {
        const n = off && Kit.between(Kit.today(), off), a = on ? at(on) : 0, b = off ? at(off) : will ? a : 100, hot = off && n <= 7, never = !off && !will, inside = !never && b > 82, one = l.length < 2;
        const words = will ? `Opens ${Kit.day(on)}` : off ? Kit.day(off) : maybe ? `May close ${Kit.day(maybe)}` : none(l), small = will ? '' : off ? n <= 21 ? Kit.away(off) : '' : on ? `opened ${Kit.day(on)}` : '', to = one && (r || D.records.find(x => x.type === 'firm' && R.titleOf(x) === firm));
        return html`<li data-key="s-${key}"><a href="#${to ? to.id : 'programs'}" ${to ? html`data-do="open" data-id="${to.id}"` : html`data-do="firmopen" data-firm="${firm}" data-due="${off}"`}>${App.mono(firm)}<span class="lane-name"><b>${firm}</b><small>${one ? r ? name(r) : '' : `${l.length} programs`}</small></span>
          <span class="track"><i class="bar ${hot ? 'hot' : ''} ${will ? 'will' : ''} ${never ? 'never' : ''} ${!on || on < start ? 'before' : ''}" style="left:${a}%;width:${will ? 0 : Math.max(1.2, b - a)}%"></i><em class="${inside ? 'inside' : ''}" style="${inside ? `right:${100 - b + (will ? 2 : 0)}%` : `left:${never ? Math.max(a, at(Kit.today())) + 2 : b}%`}">${words}${never && small ? ',' : ''}${small ? html` <small>${maybe ? 'needs your yes' : small}</small>` : ''}</em></span></a></li>` })}</ul></div>
      ${!rows.length ? html`<p class="blank">No program is open right now.</p>` : ''}<footer>${S.allSeason ? html`<button class="btn quiet" data-do="allseason">Show fewer</button>` : rows.length > 3 ? html`<button class="btn quiet" data-do="allseason">Show all ${rows.length}</button>` : ''}<button class="btn quiet" data-do="calendar">${icon('calendar')}Open the calendar</button></footer></section>`;
  }
  const quick = () => { const t = Object.entries(T.question ? count('Topic') : {}).sort((a, b) => b[1] - a[1])[0]?.[0]; return ['What closes in the next 14 days?', 'What changed this week?', t ? `Show ${t} questions` : 'Which programs have no deadline?', 'Which firms still need interview questions?'] };
  const count = f => D.records.filter(r => r.type === 'question').reduce((o, r) => { const v = r.values[f]; if (v) o[v] = (o[v] || 0) + 1; return o }, {});
  function needs() {
    const groups = decisions();
    return html`<section class="tile needs" aria-labelledby="needsh"><header><h2 id="needsh">Needs you${groups.length ? html` <span class="count">${groups.length}</span>` : ''}</h2>${groups.length ? html`<a class="btn" href="#updates">Decide</a>` : ''}</header>${groups.length ? html`<ul class="rows" data-fit>${groups.slice(0, 8).map(g => { const q = g[0], r = App.rec(q.record), f = r && R.fieldOf(r.type, q.column); return html`<li data-key="n-${q.id}"><a class="row" href="#updates"><span class="grow"><b>${r ? r.type === 'program' ? r.values.Firm : R.titleOf(r) : q.row?.Firm || R.titleOf({ type: q.type, values: q.row || {} })}</b><small>${r ? `${R.label(f || { name: q.column })}: ${g.map(x => App.plain(f, x.new)).join(' or ')}` : `New ${T[q.type].one}: ${R.titleOf({ type: q.type, values: q.row || {} })}`}</small></span></a></li>` })}</ul>` : html`<p class="blank">Nothing waits for you. Sure finds save on their own.</p>`}</section>`;
  }
  function dropped() {
    const l = drops(14).slice(0, 8);
    return html`<section class="tile" aria-labelledby="droph"><header><h2 id="droph">Just opened</h2></header>${l.length ? html`<ul class="rows" data-fit>${l.map(r => html`<li data-key="d-${r.id}"><a class="row" href="#${r.id}" data-do="open" data-id="${r.id}"><span class="grow"><b>${r.values.Firm}</b><small>${R.titleOf(r).replace(/^\d{4} /, '')}</small></span><span class="end"><small>${Kit.daysAgo(opened(r))}</small></span></a></li>`)}</ul>` : html`<p class="blank">Nothing opened in the last two weeks.</p>`}</section>`;
  }
  /* What is thin: a firm people can apply to now, with nothing to prepare from. */
  function thin() {
    const firms = [...new Set(programs().filter(isOpen).map(r => r.values.Firm))], n = (f, type) => D.records.filter(r => r.type === type && r.values.Firm === f).length;
    const rows = firms.map(f => ({ f, q: n(f, 'question'), m: n(f, 'material'), due: programs().filter(r => isOpen(r) && r.values.Firm === f && left(r) >= 0 && r.values.Deadline).map(r => r.values.Deadline).sort()[0] })).filter(x => !x.q || !x.m).sort((a, b) => (a.q - b.q) || ((a.due || '9') < (b.due || '9') ? -1 : 1)).slice(0, 6);
    if (!rows.length) return ''; const id = f => D.records.find(r => r.type === 'firm' && R.titleOf(r) === f)?.id;
    return html`<section class="tile" aria-labelledby="thinh"><header><h2 id="thinh">Open now, with little to prepare from</h2></header><ul class="rows">${rows.map(x => html`<li data-key="t-${x.f}"><div class="row"><span class="grow"><a href="#${id(x.f)}"><b>${x.f}</b></a><small>${x.q ? plural(x.q, 'question') : 'No questions'}, ${x.m ? plural(x.m, 'guide or file', 'guides and files') : 'no material'}${x.due ? `, first closes ${Kit.day(x.due)}` : ''}</small></span>${id(x.f) && !D.readOnly ? html`<button class="btn" data-do="addfor" data-type="${x.q ? 'material' : 'question'}" data-id="${id(x.f)}" aria-label="Add ${x.q ? 'material' : 'a question'} for ${x.f}">${icon('plus')}${x.q ? 'Material' : 'Question'}</button>` : ''}</div></li>`)}</ul></section>`;
  }
  function topics() {
    const by = count('Topic'), list = Object.entries(by).sort((a, b) => b[1] - a[1]), max = Math.max(...Object.values(by), 1), none = R.schema.lists.Topic.filter(t => !by[t] && t !== 'Applications'); if (!list.length) return '';
    return html`<section class="tile" aria-labelledby="topich"><header><h2 id="topich">Questions by topic</h2><a class="btn quiet" href="#questions">All questions</a></header><ul class="bars">${list.map(([t, n]) => html`<li><button data-do="topic" data-t="${t}"><span>${t}</span><i><b style="width:${n / max * 100}%"></b></i><em>${n}</em></button></li>`)}</ul>${none.length ? html`<p class="hint">Nothing yet on ${none.join(', ')}.</p>` : ''}</section>`;
  }
  const latest = () => { const l = D.activity.filter(a => !a.undone && !a.field && ['question', 'material', 'club', 'school', 'firm'].includes(App.rec(a.record)?.type)).slice(0, 5); return l.length ? html`<section class="tile" aria-labelledby="lateh"><header><h2 id="lateh">Added by people</h2></header><ul class="rows">${l.map(a => App.row(App.rec(a.record), { end: html`<small>${Kit.ago(a.at)}</small>` }))}</ul></section>` : '' };
  /* The numbers people open the CRM for. Each one opens the records it counts. */
  function numbers() {
    const open = { Status: ['Opened'] }, n = where => Query.run(D.records, { type: 'program', where }).length, week = drops(7).length, blanks = D.records.reduce((n, r) => n + App.asks(r).length, 0);
    const l = [['Open now', n(open), 'numlist', open], ['Closing in 7 days', n({ ...open, Deadline: ['next 7 days'] }), 'numlist', { ...open, Deadline: ['next 7 days'] }], ['Opened this week', week, 'numlist', { ...open, 'Opened on': [...new Set(drops(7).map(opened))] }], ['Waiting for you', decisions().length, 'go', 'updates'], ['Blanks to fill in', blanks, 'go', 'blanks']];
    return html`<div class="numbers">${l.map(([name, n, act, to]) => html`<button data-do="${act}" data-to="${typeof to === 'string' ? to : JSON.stringify(to)}"><small>${name}</small><b>${n}</b></button>`)}</div>`;
  }
  function draw() {
    return html`${App.head({ mark: icon('home'), title: 'Home', h1: false, after: html`<span class="hint">${S.checking ? 'Getting the latest' : D.checkedAt ? `Job boards checked ${Kit.ago(D.checkedAt)}` : ''}</span>`, acts: html`${Data.can.check ? html`<button class="btn ${S.checking ? 'turning' : ''}" data-do="check" aria-disabled="${!!S.checking}">${icon('refresh')}<span class="word">Check now</span></button>` : ''}${D.readOnly ? '' : html`<button class="btn main" data-do="add">${icon('plus')}Add</button>`}` })}<div class="home">
      <div class="lead-in"><h1 tabindex="-1">${headline()}</h1>${Data.can.ask ? html`<form class="askbar" data-form="homeask"><label class="sr" for="homeask">Ask, or say what to change</label>${icon('ask')}<input id="homeask" type="text" data-in="homeask" value="${S.homeAsk || ''}" placeholder="Ask, or say what to change" autocomplete="off"><button class="send" aria-label="Ask">${icon('send')}</button></form><div class="quick">${quick().map(q => html`<button class="btn" data-do="ask" data-q="${q}">${q}</button>`)}</div>` : ''}</div>
      ${numbers()}<div class="first">${season()}<div class="stack">${needs()}${dropped()}</div></div>
      <div class="second">${thin()}${topics()}${latest()}</div></div>`;
  }
  /* The first screen ends where a section ends. The tiles get the height that is left, and rows that would be cut are not
     shown: "Show all", Updates and the lists have them. With little height, or large text, everything shows and scrolls. */
  App.after(() => {
    const first = document.querySelector('.home .first'); if (!first) return;
    const phone = innerWidth < 900, box = phone ? first.querySelector('.season') : first, bar = document.getElementById('bar').offsetHeight;
    for (const e of [first, first.querySelector('.season')]) e.style.height = ''; first.classList.remove('fits');
    const room = (bar ? innerHeight - bar - 12 : App.pane().getBoundingClientRect().bottom - 17) - (box.getBoundingClientRect().top + App.pane().scrollTop); if (S.allSeason || room < 330) return;
    first.classList.add('fits'); box.style.height = room + 'px';
    for (const ul of box.querySelectorAll('[data-fit]')) { const rows = [...ul.children], over = () => ul.scrollHeight > ul.clientHeight + 1; for (let i = rows.length - 1; i > 0 && over(); i--) rows[i].hidden = true }
  });
  screen('home', draw, { peeks: true });
  App.onInput({ homeask: e => { S.homeAsk = e.value; return false } });
  App.onSubmit({ homeask: () => { const q = (S.homeAsk || '').trim(); if (!q) return document.getElementById('homeask').focus(); S.homeAsk = ''; App.ask(q) } });
  on({ firmopen: e => App.openList('program', { where: { Firm: [e.dataset.firm], Status: ['Opened'], ...(e.dataset.due && { Deadline: [e.dataset.due] }) } }), numlist: e => App.openList('program', { where: JSON.parse(e.dataset.to) }), go: e => App.go(e.dataset.to), allseason: () => { S.allSeason = !S.allSeason; render() }, calendar: () => App.openList('program', { look: 'calendar' }), ask: e => App.ask(e.dataset.q), topic: e => App.openList('question', { where: { Topic: [e.dataset.t] } }) });
}
