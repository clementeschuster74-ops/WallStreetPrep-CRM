/* Ask: a conversation about what is saved. Records come back as IDs and are drawn from saved data, so an answer can never
   show a record that is not there. What Ask remembers is on the page, and can be changed. */
{
  const { D, S, R, T, on, onInput, screen, render } = App, { html, icon, plural } = Kit;
  const A = S.ask = { threads: [], memory: [], loaded: false, text: '', about: '', now: null, side: '', all: {}, note: '' };
  let stopper = null;
  async function load() { try { const r = await Data.ask.load(); A.threads = r.threads || []; A.memory = r.memory || []; A.loaded = true } catch (e) { A.trouble = e.message } render() }
  const thread = () => A.threads.find(t => t.id === S.at.arg) || (A.now?.fresh && !S.at.arg ? A.now.thread : null);
  /* From anywhere: opens a new conversation and asks. */
  App.ask = q => { A.about = ''; App.go('ask'); setTimeout(() => send(q, true), 0) };
  App.askAbout = r => { A.about = r.id; A.text = ''; S.peek = ''; App.go('ask'); setTimeout(() => document.getElementById('askbox')?.focus(), 30) };

  async function send(q, fresh) {
    q = q.trim(); if (!q || A.now) return; let t = !fresh && thread();
    if (!t) t = { id: '', title: q, at: new Date().toISOString(), messages: [] };
    const mine = { who: 'you', at: new Date().toISOString(), text: q, about: A.about }, reply = { who: 'ask', at: mine.at, text: '', steps: [], live: true }, sent = { thread: t.id || undefined, text: q, about: A.about || undefined };
    t.messages = [...t.messages, mine, reply]; A.now = { thread: t, fresh: !t.id }; A.text = ''; A.about = ''; stopper = new AbortController(); render(); bottom(true);
    let painting = 0; const paint = () => { painting ||= requestAnimationFrame(() => { painting = 0; const stick = nearEnd(); render(); if (stick) bottom() }) };
    try {
      await Data.ask.send(sent, p => {
        if (p.thread) { Object.assign(t, p.thread); if (!A.threads.includes(t)) A.threads.unshift(t); if (S.at.name === 'ask' && S.at.arg !== t.id && A.now.fresh) { history.replaceState(null, '', '#ask-' + t.id); S.at = { name: 'ask', arg: t.id } } A.now.fresh = false }
        if (p.text) reply.text += p.text; if (p.step) reply.steps.push(p.step); if (p.remembered) { A.memory = [...A.memory.filter(m => m.id !== p.remembered.id), p.remembered]; reply.remembered = p.remembered }
        if (p.forgot) { reply.forgot = p.forgot.map(id => A.memory.find(m => m.id === id)?.text).filter(Boolean); A.memory = A.memory.filter(m => !p.forgot.includes(m.id)) }
        for (const k of ['records', 'items', 'view', 'next', 'used', 'stopped']) if (p[k] !== undefined) reply[k] = p[k]; if (p.error) reply.error = p.error; paint();
      }, stopper.signal);
    } catch (e) { if (e.name === 'AbortError') reply.stopped = true; else reply.error = e.message }
    delete reply.live; A.threads = [t, ...A.threads.filter(x => x !== t)]; A.now = null; stopper = null; t.at = new Date().toISOString(); const stick = nearEnd(); render(); if (stick) bottom(); if (S.at.name === 'ask' && Kit.store && innerWidth >= 900) document.getElementById('askbox')?.focus({ preventScroll: true });
  }
  const nearEnd = () => document.documentElement.scrollHeight - innerHeight - scrollY < 160, bottom = () => scrollTo(0, document.documentElement.scrollHeight);

  /* What Ask sends back, one drawing for each part. A new kind of part is one line here. */
  const PARTS = {
    records(m, i) { const all = m.records.map(App.rec).filter(Boolean), open = A.all[i], gone = m.records.length - all.length; return html`<ul class="rows boxed">${all.slice(0, open ? 100 : 6).map(r => App.row(r))}</ul>${all.length > 6 || m.view ? html`<div class="acts">${all.length > 6 ? html`<button class="btn small" data-do="askall" data-i="${i}">${open ? 'Show fewer' : `Show all ${all.length}`}</button>` : ''}${m.view && T[m.view.type] ? html`<button class="btn small" data-do="aslist" data-i="${i}">${icon('table')}Open as a list</button>` : ''}</div>` : ''}${gone ? html`<p class="hint">${plural(gone, 'record')} in this answer ${gone === 1 ? 'is' : 'are'} no longer saved.</p>` : ''}` },
    items(m, i) { const open = m.items.filter(x => !x.saved); return html`<section class="offer"><h3>${open.length ? `${plural(open.length, 'change')} to save` : 'Saved'}</h3><ul>${m.items.map(x => html`<li><b>${x.kind === 'new' ? `New ${T[x.type].one}: ${R.titleOf({ type: x.type, values: x.values })}` : x.label}</b><span>${x.kind === 'new' ? Object.entries(x.values).filter(([k]) => k !== T[x.type].title).map(([k, v]) => `${k}: ${v}`).join(', ') : html`${x.field}: ${x.old ? html`<s>${x.old}</s> ` : ''}${x.value}`}</span></li>`)}</ul>${open.length ? html`<div class="acts">${App.who('offer-me')}<button class="btn main" data-do="takeoffer" data-i="${i}">Save ${open.length > 1 ? 'them' : 'it'}</button></div>` : ''}</section>` },
    forgot: m => html`<p class="mem">${icon('memory')}<span>Forgot: ${m.forgot.join('. ')}</span></p>`,
    remembered: m => html`<p class="mem">${icon('memory')}<span>Remembered: ${m.remembered.text}</span></p>`,
    used: m => { const l = m.used.map(id => A.memory.find(x => x.id === id)).filter(Boolean); return l.length ? html`<p class="mem">${icon('memory')}<span>Used what you told me: ${l.map(x => x.text).join('. ')}</span><button class="btn small quiet" data-do="side" data-to="memory">Change</button></p>` : '' },
  };
  function message(m, i, last) {
    if (m.who === 'you') return html`<li class="you" data-key="m${i}">${m.about && App.rec(m.about) ? html`<small>About ${R.nameOf(App.rec(m.about))}</small>` : ''}<p>${m.text}</p></li>`;
    return html`<li class="them" data-key="m${i}">${m.steps?.length ? html`<p class="steps ${m.live && !m.text ? 'live' : ''}">${m.live && !m.text ? m.steps.at(-1) : m.steps.join('. ')}</p>` : m.live && !m.text ? html`<p class="steps live">Looking through what is saved</p>` : ''}
      ${m.text ? html`<div class="said">${m.text}</div>` : ''}${Object.entries(PARTS).map(([k, f]) => m[k] && (!Array.isArray(m[k]) || m[k].length) ? f(m, i) : '')}
      ${m.stopped ? html`<p class="hint">You stopped this answer.</p>` : ''}${m.error ? html`<p class="bad">${m.error}</p><button class="btn small" data-do="askagain" data-i="${i}">Ask again</button>` : ''}
      ${last && !m.live && m.next?.length ? html`<div class="quick">${m.next.map(q => html`<button class="btn small" data-do="asknext" data-q="${q}">${q}</button>`)}</div>` : ''}</li>`;
  }
  const threads = () => html`<header><h2>Conversations</h2><a class="btn small" href="#ask">${icon('plus')}New</a></header>${A.threads.length ? html`<ul class="threads">${A.threads.map(t => html`<li data-key="th-${t.id}"><a href="#ask-${t.id}" aria-current="${S.at.arg === t.id ? 'page' : 'false'}"><b>${t.title}</b><small>${Kit.ago(t.at)}</small></a><button class="iconbtn" data-do="dropthread" data-id="${t.id}" aria-label="Delete ${t.title}">${icon('trash')}</button></li>`)}</ul>` : html`<p class="blank">Your conversations stay here, so you can pick one up again.</p>`}`;
  const memory = () => html`<header><h2>Memory</h2></header><p class="hint">Ask uses these in every conversation.</p>${A.memory.length ? html`<ul class="memories">${A.memory.map(m => html`<li data-key="mem-${m.id}"><span>${m.text}</span><button class="iconbtn" data-do="forget" data-id="${m.id}" aria-label="Forget: ${m.text}">${icon('close')}</button></li>`)}</ul>` : html`<p class="blank">Nothing yet. Say “remember that I only want US programs”, or write it here.</p>`}
    <form class="mini" data-form="remember"><label for="memnew">Something to remember</label><input id="memnew" type="text" data-in="memnew" value="${A.note}" maxlength="300" autocomplete="off" placeholder="I am focused on Summer 2028"><button class="btn">Remember</button></form>`;
  function draw(arg) {
    const t = thread(), msgs = t?.messages || [], about = A.about && App.rec(A.about), lost = arg && A.loaded && !t;
    if (!Data.can.ask) return html`<div class="page"><h1 tabindex="-1">Ask</h1>${App.empty('Ask is not connected yet', 'It needs the CRM’s own server. Everything else here works without it.')}</div>`;
    const first = html`<div class="hello"><h1 tabindex="-1">What do you want to know?</h1><p class="sub">Ask reads the ${D.records.length.toLocaleString('en-US')} records saved here and shows you which ones it used.</p><div class="starters">${[['Deadlines', 'What closes in the next 14 days?'], ['Changes', 'What changed this week?'], ['Interview prep', 'Which firms still need interview questions?'], ['Visas', 'Which open programs sponsor visas?'], ['Clubs', 'Which clubs take new members in the fall?'], ['Memory', 'Remember that I am focused on Summer 2028']].map(([n, q]) => html`<button data-do="asknext" data-q="${q}"><small>${n}</small>${q}</button>`)}</div></div>`;
    return html`<div class="askpage ${A.side ? 'side-' + A.side : ''}"><aside class="col-threads" aria-label="Conversations">${threads()}</aside>
      <div class="talk"><div class="talkbar"><button class="btn small" data-do="side" data-to="threads" aria-expanded="${A.side === 'threads'}">${icon('clock')}Conversations</button><button class="btn small" data-do="side" data-to="memory" aria-expanded="${A.side === 'memory'}">${icon('memory')}Memory<span class="count">${A.memory.length}</span></button></div>
        ${lost ? App.empty('That conversation is gone', 'It was deleted, or it belongs to another browser.', html`<a class="btn" href="#ask">Start a new one</a>`) : msgs.length ? html`<h1 class="sr" tabindex="-1">${t.title}</h1><ol class="messages" aria-live="polite" aria-busy="${!!A.now}">${msgs.map((m, i) => message(m, i, i === msgs.length - 1))}</ol>` : first}
        <form class="composer" data-form="ask">${about ? html`<p class="about">About ${R.nameOf(about)}<button type="button" class="iconbtn" data-do="noabout" aria-label="Not about this">${icon('close')}</button></p>` : ''}<div><label class="sr" for="askbox">Your question</label><textarea id="askbox" rows="1" data-in="askbox" placeholder="${msgs.length ? 'Ask a follow-up' : 'Ask about anything saved here'}">${A.text}</textarea>${A.now ? html`<button type="button" class="send" data-do="askstop" aria-label="Stop">${icon('stop')}</button>` : html`<button class="send" aria-label="Send" aria-disabled="${!A.text.trim()}">${icon('send')}</button>`}</div>${Data.preview ? html`<p class="hint">Preview: simple rules answer here, from invented records. Codex answers in the app.</p>` : ''}</form></div>
      <aside class="col-memory" aria-label="Memory">${memory()}</aside></div>`;
  }
  screen('ask', draw, { enter: () => { if (!A.loaded) load(); A.all = {}; setTimeout(() => { if (thread()) bottom() }, 0) } });
  App.after(() => { const b = document.getElementById('askbox'); if (b) { b.style.height = 'auto'; b.style.height = Math.min(180, b.scrollHeight) + 'px' } });
  onInput({ askbox: e => { A.text = e.value }, memnew: e => { A.note = e.value; return false } });
  App.onSubmit({ ask: () => send(A.text), remember: async () => { const t = A.note.trim(); if (!t) return; const bad = R.person(t); if (bad) return App.toast(bad); try { const m = await Data.ask.remember(t); A.memory = [...A.memory, m]; A.note = ''; render() } catch (e) { App.toast(e.message) } } });
  App.keys.push(e => { if (e.target.id === 'askbox' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(A.text); return true } });
  const at = e => thread().messages[+e.dataset.i];
  on({
    asknext: e => send(e.dataset.q), askstop: () => stopper?.abort(), noabout: () => { A.about = ''; render(); document.getElementById('askbox').focus() },
    askagain: e => { const t = thread(), i = +e.dataset.i, q = t.messages[i - 1].text; t.messages = t.messages.slice(0, i - 1); send(q) },
    askall: e => { A.all[e.dataset.i] = !A.all[e.dataset.i]; render() }, aslist: e => { const v = at(e).view; App.openList(v.type, { where: v.where, sort: v.sort }) },
    side: e => { A.side = A.side === e.dataset.to ? '' : e.dataset.to; render(); if (A.side) document.querySelector(`.col-${A.side}`)?.scrollIntoView({ block: 'nearest' }) },
    forget: async e => { const m = A.memory.find(x => x.id === e.dataset.id); try { await Data.ask.forget(m.id); A.memory = A.memory.filter(x => x !== m); render(); App.toast('Forgotten.', 'Undo', async () => { const n = await Data.ask.remember(m.text); A.memory = [...A.memory, n]; render() }) } catch (x) { App.toast(x.message) } },
    dropthread: e => { const t = A.threads.find(x => x.id === e.dataset.id), was = A.threads; A.threads = was.filter(x => x !== t); if (S.at.arg === t.id) App.go('ask'); render(); let kept = false; const gone = setTimeout(() => kept || Data.ask.drop(t.id).catch(x => App.toast(x.message)), 9000); App.toast('Conversation deleted.', 'Undo', () => { kept = true; clearTimeout(gone); A.threads = was; render() }) },
    takeoffer: e => { if (!App.signed('offer-me')) return render(); const m = at(e), left = m.items.filter(x => !x.saved); App.saveItems(left.map(x => ({ ...x, by: S.me })), { done: rs => left.forEach((x, i) => { if (rs[i] && rs[i].result !== 'refused') x.saved = true }) }) },
  });
}
