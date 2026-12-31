/* Ask: a conversation about what is saved, on a page of its own and beside every other screen. Both are the same pieces: the
   log, the box to write in, and the line under it. Records come back as IDs and are drawn from saved data, so an answer can
   never show a record that is not there. The newest question sits at the top of the log with room kept under it, so an answer
   grows into empty space and nothing that is already there moves. */
{
  const { D, S, R, T, on, onInput, screen, render } = App,
    { html, icon, plural } = Kit
  const A = (S.ask = {
    threads: [],
    loaded: false,
    trouble: '',
    text: '',
    half: '', // the words in the panel's box, which stay while the panel is away
    about: '',
    now: null, // the question being answered: {thread, reply, panel, fresh}
    side: false, // the menu of past chats, open under its button
    find: '', // the words in their search box
    named: null, // the one being renamed: {id, text}
    edit: null, // the question being changed: {thread, i, text}
    open: {}, // what is unfolded in an answer
    spots: new Map(), // where each conversation was scrolled to
    entered: false, // the page was just opened and is not drawn yet
    on: Kit.store.get('asking', ''), // the conversation being held, on whatever page
  })
  /* It goes on wherever a person goes, on its own page and beside the others, and after a reload. Another one starts only when they ask for
     a new one, close the assistant or open an earlier one. */
  const hold = (id) => {
    if (A.on === id) return
    A.on = id
    Kit.store.set('asking', id)
  }
  const current = () => (A.on && A.threads.find((t) => t.id === A.on)) || null
  let stopper = null
  const box = (panel) => document.getElementById(panel ? 'chatbox' : 'askbox')
  async function load() {
    try {
      const r = await Data.ask.load()
      A.threads = r.threads || []
      A.by = r.by || 'codex'
      A.loaded = true
      A.trouble = ''
      if (A.on && !current()) {
        const here = S.at.name === 'ask' && S.at.arg === A.on
        hold('') // it was deleted somewhere else
        if (here) App.go('ask')
      }
    } catch (e) {
      A.trouble = e.message
    }
    S.chat ? App.drawPeek() : render()
    settle()
  }

  /* ---- Which conversation ---- */
  const byDay = () => A.threads.filter((t) => t.id).sort((a, b) => (a.at < b.at ? 1 : -1))
  const thread = () =>
    A.threads.find((t) => t.id === S.at.arg) || (A.now?.fresh && !A.now.panel && !S.at.arg ? A.now.thread : null)
  /* In the panel. */
  const beside = () => {
    const C = S.chat
    if (!C || C.fresh) return null
    if (A.now?.panel && (C.thread || '') === A.now.thread.id) return A.now.thread // or an earlier one was opened meanwhile
    return (C.thread && A.threads.find((t) => t.id === C.thread)) || null
  }
  /* One question at a time: another one waits in the box, under what is typed there already. */
  function wait(q, panel) {
    const at = panel ? S.chat : A
    at.text = [at.text.trim(), q].filter(Boolean).join('\n')
    render()
    App.toast('An answer is still being written. Your question waits in the box.')
    setTimeout(() => box(panel)?.focus(), 30)
  }
  /* From anywhere: opens the conversation being held, or a new one, and asks there. */
  App.ask = async (q) => {
    A.about = ''
    if (A.on && !A.loaded) await load()
    const into = current()
    App.go(into ? 'ask-' + into.id : 'ask')
    if (A.now) return wait(q)
    setTimeout(() => send(q, { into }), 0)
  }
  /* The same beside the page when there is room, so what is open stays in view. */
  App.askNow = (q) => {
    if (!App.wide()) return App.ask(q)
    if (!S.chat) App.askAbout(App.rec(S.peek || (S.at.name === 'record' ? S.at.arg : '')))
    if (A.now) return wait(q, true)
    send(q, { panel: true })
  }
  /* Beside what is on the screen when there is room, and on its own page when there is not. It knows which record is open. */
  App.askAbout = (r) => {
    if (!App.wide()) {
      A.about = r?.id || ''
      A.text = ''
      App.go('ask')
      return void setTimeout(() => box()?.focus(), 30)
    }
    if (!A.loaded) load()
    S.pop = ''
    S.chat = {
      about: r?.id || '',
      thread: A.on,
      get text() {
        return A.half
      },
      set text(t) {
        A.half = t
      },
    }
    App.drawPeek()
    settle()
    box(true)?.focus()
  }

  /* ---- How it moves. motion.js plays it, and does nothing with reduced motion. ---- */
  const RISE = [
      { opacity: 0, translate: '0 4px' },
      { opacity: 1, translate: '0 0' },
    ],
    POP = [
      { opacity: 0, scale: 0.6 },
      { opacity: 1, scale: 1 },
    ],
    pop = (e) => Motion.play(e, POP, { length: 'quick' })
  /* A table opens downward, as far as can be seen, so that a long one does not rush past. The rest is below, unseen. */
  const opening = (e) => {
    const box = e.getBoundingClientRect(),
      end = e.closest('.chatlog')?.getBoundingClientRect().bottom ?? innerHeight,
      under = Math.max(0, box.bottom - Math.max(box.top, end))
    return [box.height, under].map((n) => ({ clipPath: `inset(0 0 ${n}px 0 round var(--R))` }))
  }
  /* The answer being written, and which of its parts have come up already. It is followed only while it arrives, so an
     earlier one never comes up again, however it is drawn. */
  let arriving = null // {thread, reply, seen, away}
  function arrive() {
    const a = arriving
    if (!a) return
    const them =
      held() === a.thread && document.querySelector(`${S.chat ? '.chat' : '.askpage'} .turn:last-child .them`)
    if (!a.reply.live) arriving = null
    if (!them) return void (a.away = true)
    /* The parts in the order they are read: the line of steps, each block of the words, then what lies under them. */
    const parts = [...them.children].flatMap((c) =>
        (c.matches('.worked, .said') ? [...c.children] : [c]).map((e, i) => [
          e,
          `${c.dataset.key}:${i}:${e.matches('.live') ? 'live' : e.nodeName}`,
        ]),
      ),
      fresh = parts.filter(([, k]) => !a.seen.has(k))
    for (const [, k] of fresh) a.seen.add(k)
    if (a.away) return void (a.away = false) // it came in while they were elsewhere: it is simply there
    const foot = (e) => e.matches('.asktools, .asks'),
      wait = fresh.some(([e]) => !foot(e) && !e.matches('.work, .how')) ? 240 : 80 // what to ask next comes last
    let n = 0
    for (const [e] of fresh) {
      if (e.matches('.how')) continue
      if (e.matches('.work.live')) Motion.play(e, [{ opacity: 0 }, { opacity: 1 }], { length: 'quick', delay: 100 })
      else if (e.matches('.work')) {
        /* The light goes out, and the line says how long it took. */
        if (e.firstElementChild.matches('.icon')) pop(e.firstElementChild)
        else Motion.play(e, [{ opacity: 0.3 }, { opacity: 1 }], { length: 'glide' })
      } else
        Motion.play(e, e.matches('.answer-table, .listed, .offer') ? opening(e) : RISE, {
          length: 'glide',
          delay: foot(e) ? wait : Math.min(n++, 3) * 60,
        })
    }
  }
  /* A question goes from the bar to the top. Call before it is drawn; what it gives back is called once the log is in place.
     With an earlier turn, the whole conversation slides up as one. With none, the question itself leaves the bar. */
  function travel(panel) {
    const last = log()?.querySelector('.turn:last-child'),
      was = last?.getBoundingClientRect().top,
      bar = box(panel)?.closest('.composer-card').getBoundingClientRect().top
    return () => {
      const l = log()
      if (!l) return
      const e = last?.isConnected ? l.firstElementChild : l.querySelector('.turn:last-child .you p'),
        d = last?.isConnected ? was - last.getBoundingClientRect().top : bar - e?.getBoundingClientRect().top
      if (!(d > 1)) return
      const a = Motion.play(e, [{ translate: `0 ${d}px` }, { translate: '0 0' }], { length: 'glide' })
      if (a) a.onfinish = sight // the arrow to the end measured it on its way
    }
  }
  /* What changed around the answer: a record in the panel giving way to the chat (app.js slides the panel itself), and Send and Stop taking each other's place. */
  let side = '',
    busy = false
  function turned() {
    const now = S.chat ? 'chat' : S.peek ? 'record' : '',
      peek = document.getElementById('peek')
    if (now === 'chat' && side === 'record') Motion.play(peek.firstElementChild, RISE)
    side = now
    if (busy !== !!A.now) {
      busy = !!A.now
      document.querySelectorAll('.composer-round.send svg').forEach(pop)
    }
  }
  /* The past chats that are left slide to their new places, and one that is brought back fades in. */
  const rows = () =>
    new Map([...document.querySelectorAll('.chats :is(li, h2)')].map((e) => [e, e.getBoundingClientRect().top]))
  function slide(was) {
    for (const [e, top] of rows())
      if (!was.has(e)) Motion.play(e, [{ opacity: 0 }, { opacity: 1 }])
      else if (top < innerHeight && Math.abs(was.get(e) - top) > 1)
        Motion.play(e, [{ translate: `0 ${was.get(e) - top}px` }, { translate: '0 0' }])
  }

  /* ---- Asking ----
     `from` puts the question in the place of an earlier one: what came after it goes. Try again and Edit use it. */
  async function send(q, { panel = false, into, from } = {}) {
    q = q.trim()
    if (!q || A.now) return
    let t = into === undefined ? (panel ? beside() : thread()) : into,
      about = panel ? S.chat.about : A.about
    if (!t) t = { id: '', key: 'new' + Date.now(), title: q, at: new Date().toISOString(), messages: [] }
    if (from !== undefined) {
      about = t.messages[from].about
      A.edit = null
    } else if (panel) S.chat.text = ''
    else A.text = A.about = ''
    if (panel) S.chat.fresh = false
    const kept = t.messages.slice(0, from),
      lost = kept.filter((m) => m.lost).length * 2, // questions that never reached the server are only on this page
      mine = { who: 'you', at: new Date().toISOString(), text: q, about },
      reply = { who: 'ask', by: A.by, at: mine.at, text: '', steps: [], live: true, lost: true, shown: 0 },
      leave = from === undefined && travel(panel)
    t.messages = [...kept, mine, reply]
    A.now = { thread: t, reply, fresh: !t.id, panel, was: -1, at: -1, turned: Date.now() }
    if (panel) S.chat.thread = t.id
    if (t.id) hold(t.id)
    stopper = new AbortController()
    arriving = { thread: t, reply, seen: new Set() }
    render()
    settle(true)
    leave && leave()
    let painting = 0
    const paint = () => {
      painting ||= requestAnimationFrame(() => {
        painting = 0
        App.drawChat()
      })
    }
    try {
      await Data.ask.send(
        {
          thread: t.id || undefined,
          text: q,
          about: about || undefined,
          from: from === undefined ? undefined : from - lost,
        },
        (p) => {
          delete reply.lost
          if (p.thread) begun(t, p.thread, panel)
          take(reply, p)
          if (p.step) onward(paint)
          if (p.text) flow(reply, paint)
          paint()
        },
        stopper.signal,
      )
      await flowed(reply, paint)
    } catch (e) {
      if (e.name === 'AbortError') reply.stopped = true
      else reply.error = e.message
    }
    cancelAnimationFrame(reply.flowing)
    for (const k of ['live', 'shown', 'flowing', 'ended']) delete reply[k]
    reply.at = t.at = new Date().toISOString()
    if (!A.threads.includes(t) && !t.dropped) A.threads.unshift(t)
    const typing = document.activeElement?.matches('input, textarea')
    clearTimeout(A.now.timer)
    A.now = stopper = null
    render()
    if (!typing && innerWidth >= 1024 && (panel ? S.chat : S.at.name === 'ask'))
      box(panel)?.focus({ preventScroll: true })
  }
  /* The server has given the conversation its ID: the address says so from now on. */
  function begun(t, given, panel) {
    Object.assign(t, given)
    if (!A.threads.includes(t)) A.threads.unshift(t)
    hold(t.id)
    if (panel) {
      if (S.chat && !S.chat.thread && !S.chat.fresh) S.chat.thread = t.id
    } else if (S.at.name === 'ask' && S.at.arg !== t.id && A.now.fresh) {
      history.replaceState(history.state, '', '#ask-' + t.id)
      S.at = { name: 'ask', arg: t.id }
    }
    A.now.fresh = false
  }
  /* What it is doing is shown one thing after the other, each long enough to be read, also when several come at once. */
  const READ = 1300 // ms
  function onward(paint) {
    const n = A.now
    if (!n || n.timer || n.at >= n.reply.steps.length - 1) return
    n.timer = setTimeout(
      () => {
        n.timer = 0
        n.was = n.at
        n.at = Math.max(n.at + 1, n.reply.steps.length - 2) // it never falls far behind
        n.turned = Date.now()
        paint()
        onward(paint)
      },
      Math.max(0, n.turned + READ - Date.now()),
    )
  }
  /* The words come from the server in clumps. They are drawn at a pace of their own, faster the more of them wait, so they
     flow. With reduced motion they are simply there. `until` ends once all of them are drawn. */
  function flow(reply, paint) {
    if (Motion.still()) reply.shown = reply.text.length
    if (reply.flowing || reply.shown >= reply.text.length) return
    const step = () => {
      const left = reply.text.length - reply.shown
      reply.shown += Math.min(left, Math.max(3, Math.ceil(left / (reply.ended ? 8 : 24))))
      reply.flowing = reply.shown < reply.text.length && !Motion.still() ? requestAnimationFrame(step) : 0
      if (Motion.still()) reply.shown = reply.text.length
      paint()
    }
    reply.flowing = requestAnimationFrame(step)
  }
  const flowed = async (reply, paint) => {
    reply.ended = true
    while (reply.text && reply.shown < reply.text.length && A.now?.reply === reply) {
      flow(reply, paint)
      await new Promise((r) => setTimeout(r, 30))
    }
  }
  /* What can be drawn of words that are still coming: no half link, no half row of a table, and what is bold is bold from its first letter. */
  function drawn(m) {
    if (!m.live || m.shown >= m.text.length) return m.live ? tidy(m.text) : m.text
    const t = m.text.slice(0, m.shown)
    return tidy(t.slice(0, Math.max(t.lastIndexOf(' '), t.lastIndexOf('\n'), 0)))
  }
  function tidy(t) {
    const at = t.lastIndexOf('\n') + 1
    let line = t.slice(at),
      before = t.slice(0, at)
    if (/^\s*\|/.test(line) && !/\|\s*$/.test(line)) line = ''
    const rows = (before + line).split('\n')
    if (PIPE.test(rows.at(-1) || rows.at(-2) || '') && !rows.some((r, i) => RULE.test(r) && i > rows.findLastIndex((x) => !PIPE.test(x) && x.trim()))) {
      while (rows.length && (PIPE.test(rows.at(-1)) || !rows.at(-1))) rows.pop() // a table is a table once its head is whole
      return rows.join('\n')
    }
    const open = line.lastIndexOf('[')
    if (open >= 0 && !/^\[[^\]]*\]\([^)]*\)/.test(line.slice(open))) line = line.slice(0, open)
    if (line.split('**').length % 2 === 0) line = line.endsWith('**') ? line.slice(0, -2) : line + '**'
    return before + line
  }
  /* One part of an answer, as README.md lists them. */
  function take(reply, p) {
    if (p.redo) Object.assign(reply, { text: '', shown: 0, thought: undefined }) // it went on looking: those were not the answer
    if (p.text) reply.text += p.text
    if (p.step) reply.steps.push(p.step)
    for (const k of [
      'found',
      'title',
      'thought',
      'records',
      'items',
      'view',
      'next',
      'stopped',
      'plain',
      'error',
      'why',
      'back',
      'unseen',
    ])
      if (p[k] !== undefined) reply[k] = p[k]
  }

  /* ---- Where the log stands ---- */
  const log = () => document.querySelector(S.chat ? '.chat .chatlog' : '.askpage .chatlog')
  const held = () => (S.chat ? beside() : thread())
  /* The newest question goes to the top, or the log back to where the person left it. */
  function settle(newest) {
    const e = log(),
      last = e?.querySelector('.turn:last-child')
    if (!last) return
    const was = newest ? undefined : A.spots.get(held()?.id)
    e.scrollTop = was ?? e.scrollTop + last.getBoundingClientRect().top - e.getBoundingClientRect().top
    sight()
  }
  /* Whether more of the answer is below: a round button over the log says so. And which question is being read: its mark on the
     rail is the long one. Both lie over the page, so they move nothing. */
  const more = (e) => e.scrollHeight - e.clientHeight - e.scrollTop > 48
  function sight() {
    for (const e of document.querySelectorAll('.chatlog')) {
      const b = e.parentElement.querySelector('.further')
      if (b) b.classList.toggle('off', !more(e))
      const at = e.getBoundingClientRect().top + 96,
        now = [...e.querySelectorAll('.turn')].findLastIndex((x) => x.getBoundingClientRect().top <= at)
      e.parentElement.querySelectorAll('.rail button').forEach((x, i) => x.setAttribute('aria-current', i === Math.max(0, now)))
    }
  }
  document.addEventListener(
    'scroll',
    ({ target: e }) => {
      if (!e.matches?.('.chatlog')) return
      if (held()?.id) A.spots.set(held().id, e.scrollTop)
      sight()
    },
    true,
  )

  /* ---- The words of an answer: paragraphs, headings, lists, one list in another, **bold**, *slanted*, a table, and links to saved
     records or to a page. The server lets no link through that is not saved. Lines that begin with > are a text to send: they stand in a
     box of their own, with a button that copies it. Nothing else has a meaning. ---- */
  const days = (s) => s.replace(/\b\d{4}-\d\d-\d\d\b/g, Kit.day)
  function inline(s) {
    const out = []
    let at = 0
    for (const m of s.matchAll(/\*\*(.+?)\*\*|\[([^\]\n]+)\]\(#?([^)\s]*)\)|(?<![*\w])\*([^*\s][^*\n]*?)\*(?![*\w])|`([^`\n]+)`/g)) {
      const r = m[2] && App.rec(m[3]),
        page = m[2] && !r && Kit.link(m[3])
      out.push(
        s.slice(at, m.index),
        m[1]
          ? html`<strong>${inline(m[1])}</strong>`
          : m[4]
            ? html`<em>${inline(m[4])}</em>`
            : m[5]
              ? m[5]
              : r
                ? html`<a href="#${r.id}" data-do="open" data-id="${r.id}">${m[2]}</a>`
                : page
                  ? html`<a href="${page}" target="_blank" rel="noopener noreferrer" title="${Kit.site(page)}">${m[2]}</a>`
                  : m[2],
      )
      at = m.index + m[0].length
    }
    return [...out, s.slice(at)].map((x) => (typeof x === 'string' ? days(x) : x))
  }
  /* The same words with no marks, for a copy and for the mark of a question. */
  const clean = (s) =>
    days(
      s
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/^\s*#{1,6} +|^\s*> ?/gm, '')
        .replace(/\[([^\]\n]+)\]\((https?:[^)\s]*)\)/g, '$1 ($2)')
        .replace(/\[([^\]\n]+)\]\([^)\s]*\)/g, '$1'),
    )
  const ITEM = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/,
    HEAD = /^\s*#{1,6}\s+(.*?)\s*#*$/,
    PIPE = /^\s*\|.*\|\s*$/,
    SEND = /^\s*>\s?/,
    RULE = /^\s*\|(\s*:?-+:?\s*\|)+\s*$/
  const cells = (l) => l.trim().slice(1, -1).split('|')
  /* `send(text, n)` draws the n-th text to send. */
  function prose(text, send) {
    const lines = text.split('\n'),
      out = []
    let i = 0,
      sent = 0
    const table = (n) => PIPE.test(lines[n] || '') && RULE.test(lines[n + 1] || ''),
      plain = (n) => lines[n]?.trim() && !ITEM.test(lines[n]) && !HEAD.test(lines[n]) && !(send && SEND.test(lines[n])) && !table(n),
      after = (n) => {
        while (n < lines.length && !lines[n].trim()) n++
        return n
      }
    /* A list goes on over an empty line, a further line of an item belongs to it, and one set further in is a list inside it. */
    const list = (deep) => {
      const items = [],
        first = ITEM.exec(lines[i]),
        counts = /\d/.test(first[2])
      while (i < lines.length) {
        const m = ITEM.exec(lines[i])
        if (!m) break
        const far = m[1].length
        if (far < deep || (far < deep + 2 && /\d/.test(m[2]) !== counts)) break
        if (far >= deep + 2 && items.length) items.at(-1).push(list(far))
        else {
          i++
          const words = [m[3]]
          while (plain(i) && /^\s/.test(lines[i])) words.push(lines[i++].trim())
          items.push([inline(words.join(' '))])
        }
        const n = after(i),
          next = ITEM.exec(lines[n] || '')
        if (n > i && next && (next[1].length > deep || /\d/.test(next[2]) === counts)) i = n
      }
      const l = items.map((x) => html`<li>${x}</li>`)
      return counts ? html`<ol start="${parseInt(first[2])}">${l}</ol>` : html`<ul>${l}</ul>`
    }
    while (i < lines.length) {
      const m = HEAD.exec(lines[i])
      if (!lines[i].trim() || /^\s*([-*_]\s*){3,}$/.test(lines[i])) i++
      else if (m) {
        out.push(html`<h3>${inline(m[1].replace(/^\*\*(.*)\*\*$/, '$1'))}</h3>`)
        i++
      } else if (ITEM.test(lines[i])) out.push(list(ITEM.exec(lines[i])[1].length))
      else if (send && SEND.test(lines[i])) {
        const l = []
        while (SEND.test(lines[i] || '')) l.push(lines[i++].replace(SEND, ''))
        out.push(send(l.join('\n').trim(), sent++))
      } else if (table(i)) {
        const rows = []
        while (PIPE.test(lines[i] || '')) rows.push(lines[i++])
        const head = cells(rows[0]),
          names = head.map((c) => c.replace(/\*\*|\[([^\]]+)\]\([^)]*\)/g, '$1').trim()),
          body = rows.slice(2),
          wide = head.length > 3 || (head.length > 2 && body.some((r) => cells(r).some((c) => c.length > 34))) // on a phone its rows become cards
        out.push(
          html`<div class="answer-table c${Math.min(head.length, 6)}" tabindex="0" role="region" aria-label="Table"><table class="mini-table ${wide ? 'wide' : ''} ${names.some((n) => n.length > 24) || (wide && head.length === 3) ? 'over' : ''}"><thead><tr>${head.map((c) => html`<th scope="col">${inline(c.trim())}</th>`)}</tr></thead><tbody>${body.map((r) => html`<tr>${cells(r).map((c, n) => html`<td data-name="${names[n] || ''}">${inline(c.trim())}</td>`)}</tr>`)}</tbody></table></div>`,
        )
      } else {
        const l = []
        while (plain(i)) l.push(lines[i++])
        if (l.length) out.push(html`<p>${inline(l.join('\n'))}</p>`)
        else i++
      }
    }
    return out
  }

  const toSend = (text) => {
    const l = []
    prose(text, (t) => l.push(t) && '')
    return l
  }

  /* ---- When the assistant is out ---- */
  const when = (at) => {
    const d = new Date(at),
      time = Kit.clock(d)
    return Kit.dayOf(at) === Kit.today() ? time : `${Kit.day(Kit.dayOf(at))}, ${time}`
  }
  /* Answers kept from before the server said why and until when have it in their words only. */
  const why = (m) => m.plain?.why || m.why || (/usage limit/i.test(m.error || '') ? 'limit' : '')
  const back = (m) => {
    const at =
      m.plain?.back ||
      m.back ||
      /again (?:at|on|in) (\w{3,9} \d+)\w*(, \d{4}.*?)\.?$/
        .exec(m.error || '')
        ?.slice(1)
        .join('')
    return at && Date.parse(at) > Date.now() ? at : ''
  }
  const WHY = {
    limit: 'The assistant has reached its usage limit',
    signin: 'The assistant is not signed in on this computer',
    missing: 'The assistant is not set up on this computer',
    off: 'The assistant is switched off here',
    slow: 'The assistant took too long',
    failed: 'The assistant could not answer',
  }
  const reason = (m) => (back(m) ? `The assistant is back ${when(back(m))}` : WHY[why(m)] || WHY.failed)
  /* The last thing it said tells whether it is out now. */
  const out = () => {
    const m = A.threads.flatMap((t) => t.messages).filter((m) => m.who === 'ask' && !m.live && !m.stopped && (m.lost || (m.by || 'codex') === A.by)) // another assistant's troubles are not this one's
    const last = m.reduce((a, b) => (!a || b.at > a.at ? b : a), null)
    return last && (back(last) || ['signin', 'missing', 'off'].includes(why(last))) ? last : null
  }

  /* ---- Questions to start from, each worked out from the records and answerable without the assistant ---- */
  /* The same places, days and counts as `cities` and `span_of` in engine/lookup.py, which answers these. */
  const cityOf = (p) => {
    const c = p.split(',')[0].trim()
    return /^(united (states|kingdom)|us|uk|england|remote)$/i.test(c)
      ? ''
      : c.replace(/^New York (New York|City)$/i, 'New York')
  }
  function starts() {
    const open = D.records.filter((r) => r.type === 'program' && r.values.Status === 'Opened'),
      due = (n) => open.filter((r) => Query.fits(r.values.Deadline, [`next ${n} days`])),
      days = [0, 7, 14].find((n) => due(n).length) ?? 30,
      close = due(days).sort((a, b) => (a.values.Deadline < b.values.Deadline ? -1 : 1)),
      opened = D.records.filter(
        (r) =>
          r.type === 'program' &&
          r.values['Opened on'] <= Kit.today() &&
          r.values['Opened on'] >= Kit.plus(Kit.today(), -7),
      ),
      cities = {},
      wait = App.decisions().length,
      events = Query.run(D.records, { type: 'event', where: { Date: ['next 30 days'] } }).length
    for (const r of open)
      for (const c of new Set((r.values.Location || '').split(/;\s*| and /).map(cityOf)))
        if (c) cities[c] = (cities[c] || 0) + 1
    const [city, n] = Object.entries(cities).sort((a, b) => b[1] - a[1])[0] || []
    return [
      {
        tile: 'program',
        q: days ? `What closes in the next ${days} days?` : 'What closes today?',
        fact: close.length ? `${plural(close.length, 'program')}, ${close[0].values.Firm} first` : 'No programs',
      },
      {
        tile: 'star',
        q: 'What opened this week?',
        fact: opened.length ? plural(opened.length, 'program') : 'No programs',
      },
      wait
        ? { tile: 'updates', q: 'What waits in Updates?', fact: plural(wait, 'decision') }
        : { tile: 'event', q: 'Which campus events are in the next 30 days?', fact: plural(events, 'event') },
      city
        ? { tile: 'firm', q: `Which open programs are in ${city}?`, fact: plural(n, 'program') }
        : { tile: 'clock', q: 'What changed this week?', fact: '' },
    ]
  }
  /* What only the assistant can do, for as long as it can: a text to send, two firms side by side, a plan. */
  function bigger() {
    if (!D.loaded || Data.preview || out()) return []
    const steps = {}
    for (const r of D.records) if (r.type === 'interview' && r.values.Firm) steps[r.values.Firm] = (steps[r.values.Firm] || 0) + 1
    const [a, b] = Object.entries(steps).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))
    return [
      'Write a note to students about what closes next week',
      a && b && `Compare how ${a[0]} and ${b[0]} interview`,
      'What should a sophomore do this month?',
    ].filter(Boolean)
  }
  /* The same for what is open beside the panel. The first of each needs the assistant, and is left out while it is away. */
  const TRY = {
    program: ['Summarize this program', 'What has this firm asked in interviews?', 'What is still blank here?'],
    firm: ['Summarize this firm', 'What is open here now?', 'What has this firm asked in interviews?'],
    school: ['Summarize this university', 'Which clubs are saved here?', 'What is still blank here?'],
    question: ['How would I answer this well?', 'What is still blank here?'],
    material: ['Which questions does this help with?', 'What is still blank here?'],
  }
  const about = (r) => {
    const l = TRY[r.type] || ['Summarize this', 'What is still blank here?']
    return (out() ? l.slice(1) : l).map((q) => ({ q }))
  }
  const asks = (list, name) =>
    html`<ul class="asks" data-key="next" aria-label="${name}">${list.map((x) => html`<li><button data-do="asknext" data-q="${x.q}">${x.tile ? App.tile(x.tile) : icon('right')}<span>${D.loaded ? x.q : Shape.bar(184)}</span>${D.loaded ? (x.fact ? html`<small>${x.fact}</small>` : '') : html`<small>${Shape.bar(104)}</small>`}</button></li>`)}</ul>`

  /* ---- What Ask sends back, one drawing for each part. A new kind of part is one line in PARTS. ---- */
  /* Records as a table: what it is, where it stands, when, and the page behind it. Columns keep their width whatever is in them. */
  const COLS = { program: ['Location', 'Status', 'Deadline'] }
  function answers(l) {
    const type = l.every((r) => r.type === l[0].type) && l[0].type,
      cols = type
        ? (COLS[type] || T[type].columns.filter((n) => n !== T[type].parent && n !== T[type].title).slice(0, 2))
            .map((n) => R.fieldOf(type, n))
            .filter(Boolean)
        : []
    return html`<table class="mini-table found n${cols.length} ${type === 'program' ? 'short' : ''}"><thead><tr><th scope="col">${type ? T[type].one[0].toUpperCase() + T[type].one.slice(1) : 'Record'}</th>${cols.map((f) => html`<th scope="col">${R.label(f)}</th>`)}</tr></thead><tbody>${l.map(
      (r) => {
        const u = Kit.link(r.values[T[r.type].link]),
          under = App.under(r)
        return html`<tr data-key="an-${r.id}"><td><a class="marked" href="#${r.id}" data-do="open" data-id="${r.id}">${App.mark(r)}<b>${R.titleOf(r)}</b></a><small>${App.jobTag([r])} ${under}${u ? html`${under ? ', ' : ''}<a href="${u}" target="_blank" rel="noopener noreferrer" title="${Kit.site(u)}">${Kit.site(u)}</a>` : ''}</small></td>${cols.map((f) => html`<td data-name="${R.label(f)}" class="${r.values[f.name] ? '' : 'none'}">${r.values[f.name] ? (f.kind === 'text' ? App.several(r.values[f.name]) : App.value(type, f, r.values[f.name], r)) : html`<span class="blank">Blank</span>`}</td>`)}</tr>`
      },
    )}</tbody></table>`
  }
  const FEW = 6
  /* What the database counted of a list stands in its head, without what the box itself shows. */
  const counted = (m) => (m.found || '').replace(/ All of them are listed below\.$/, ''),
    ofList = (m) => m.records?.length || (m.live && /^(None is open now\. )?\*\*[\d,]+ .*\bfits?\b/.test(m.found || ''))
  /* What the database found: how many fit, or a table of numbers. Of a long one the top stands there, so that the words about it stay near. */
  function tally(found, k) {
    const lines = found.split('\n'),
      end = lines.findLastIndex((l) => PIPE.test(l)) + 1,
      rows = end - 2,
      open = A.open['rows' + k],
      few = rows > FEW + 2 && !open
    return html`<div class="said tally" data-key="tally">${prose(lines.slice(0, few ? FEW + 2 : end || lines.length).join('\n'))}${rows > FEW + 2 ? html`<div class="acts" data-key="rows"><button class="btn" data-do="askopen" data-k="rows${k}" aria-expanded="${!!open}">${open ? 'Show fewer' : `Show ${rows} rows`}</button></div>` : ''}${end ? html`<p class="hint">${lines.slice(end).filter((l) => l.trim() && (!few || !l.includes('not shown'))).join(' ')}</p>` : ''}</div>`
  }
  const PARTS = {
    /* The list under the words: its name, what the database counted, the records, and all of them on a press. */
    records(m, i, k) {
      const all = m.records.map(App.rec).filter(Boolean),
        open = A.open['all' + k],
        gone = D.loaded ? m.records.length - all.length : 0,
        says = counted(m),
        view = m.view && T[m.view.type]
      return html`<section class="listed" data-key="table" aria-label="${m.title || 'Records'}">${says || m.title || view ? html`<header><div>${m.title ? html`<h3>${days(m.title)}</h3>` : ''}${says ? html`<p>${inline(says)}</p>` : ''}</div>${view ? html`<button class="btn quiet" data-do="aslist" data-i="${i}">${icon('table')}<span>Open as a list</span></button>` : ''}</header>` : ''}${all.length ? answers(open ? all : all.slice(0, FEW)) : ''}${all.length > FEW ? html`<button class="more" data-do="askopen" data-k="all${k}" aria-expanded="${!!open}">${open ? 'Show fewer' : `Show all ${all.length.toLocaleString('en-US')}`}${icon('down')}</button>` : ''}${gone ? html`<p class="hint" data-key="gone">${plural(gone, 'record')} in this answer ${gone === 1 ? 'is' : 'are'} no longer saved.</p>` : ''}${m.unseen ? html`<p class="hint" data-key="unseen">${m.unseen}</p>` : ''}</section>`
    },
    unseen: (m) => (m.records?.length ? '' : html`<p class="hint" data-key="unseen">${m.unseen}</p>`),
    /* Changes: what is there now beside what it becomes. Nothing is saved until a person says so, and it can go back. */
    items(m, i) {
      const left = m.items.filter((x) => !x.saved),
        done = m.items.flatMap((x) => x.saved || []),
        sent = m.items.filter((x) => x.waits).length, // to someone who may save them: nothing is changed yet
        what = [...new Set(m.items.filter((x) => x.kind === 'change').map((x) => x.record))],
        say = (x, v) => {
          const t = x.type || App.rec(x.record)?.type,
            f = t && R.fieldOf(t, x.field)
          return App.plain(f, v)
        }
      return html`<section class="offer" data-key="offer" aria-label="Proposed changes"><header><h3>${left.length ? `${plural(left.length, 'change')} to save` : sent === m.items.length ? 'Sent to Updates' : `${m.undone ? 'Put back' : 'Saved'}${sent ? `, ${sent} sent to Updates` : ''}`}</h3>${left.length || m.undone || sent ? '' : html`<span class="pill open">${icon('check')}Done</span>`}</header>
        ${what.map((id) => html`<div class="group"><a href="#${id}" data-do="open" data-id="${id}"><b>${App.rec(id) ? R.nameOf(App.rec(id)) : 'A record that is gone'}</b></a><table class="mini-table diff"><thead><tr><th scope="col">Field</th><th scope="col">Now</th><th scope="col">New</th></tr></thead><tbody>${m.items.filter((x) => x.record === id).map((x) => html`<tr><td>${x.field}</td><td>${x.old ? html`<s>${say(x, x.old)}</s>` : html`<span class="blank">Blank</span>`}</td><td><ins>${say(x, x.value)}</ins></td></tr>`)}</tbody></table></div>`)}
        ${m.items.filter((x) => x.kind === 'new').map((x) => html`<div class="group"><b>New ${T[x.type].one}</b><table class="mini-table diff"><tbody>${Object.entries(x.values).map(([k, v]) => html`<tr><th scope="row">${k}</th><td><ins>${App.plain(R.fieldOf(x.type, k), v)}</ins></td></tr>`)}</tbody></table></div>`)}
        ${[...new Set(m.items.map((x) => x.source).filter((u) => Kit.link(u)))].map((u) => html`<p class="hint">From <a href="${u}" target="_blank" rel="noopener noreferrer">${Kit.site(u)}</a></p>`)}
        ${left.length ? html`<div class="acts"><button class="btn main" data-do="takeoffer" data-i="${i}">Save ${left.length > 1 ? `all ${left.length}` : 'the change'}</button><button class="btn" data-do="dropoffer" data-i="${i}">Leave as is</button></div>` : done.length && !m.undone ? html`<div class="acts"><button class="btn" data-do="undooffer" data-i="${i}">${icon('undo')}Undo</button></div>` : ''}</section>`
    },
  }

  /* The one line over an answer: what it is doing now, with a light passing over it, then how long it thought. Nothing turns and
     nothing counts while it works. It keeps its place and its height. Pressing it shows every step, also while it works. */
  const spent = (s) => (s < 60 ? `${s} second${s === 1 ? '' : 's'}` : `${Math.floor(s / 60)} min ${s % 60} s`)
  const FULL = 'Searched every saved record: ' // and the query, as ask.py says it
  const how = (l, live) =>
    html`<ol class="how" data-key="how">${l.map((s, i) => html`<li data-key="${i}" class="${live && i === l.length - 1 ? 'now' : ''}">${s.startsWith(FULL) ? html`${FULL.slice(0, -2)}<code>${s.slice(FULL.length)}</code>` : s}</li>`)}</ol>`
  function work(m, asked, k) {
    const on = !!A.open['how' + k]
    if (m.live && !m.text) {
      const steps = m.steps.map((s) => (s.startsWith(FULL) ? 'Putting the answer together' : s)),
        says = ['Thinking', ...steps],
        at = Math.min(A.now.at, steps.length - 1) + 1
      return html`<button class="work live" data-do="askopen" data-k="how${k}" aria-expanded="${on}"><span class="says">${[...new Set([A.now.was + 1, at])].map((n) => html`<span class="shimmer ${n < at ? 'gone' : ''}" data-key="say-${n}" aria-hidden="${n < at}">${says[n]}</span>`)}</span>${at ? icon('right') : ''}</button>${on && at ? how(m.steps.slice(0, at), true) : ''}`
    }
    if (m.plain)
      return html`<p class="work">${icon('check')}<span>Looked up in your records</span></p>`
    /* The line stays over what was already being read, so that nothing under it moves up. */
    if (m.error) return m.text || m.found ? html`<p class="work"><span>This answer was cut short</span></p>` : ''
    const took = m.thought ?? Math.round((Date.parse(m.at) - Date.parse(asked.at)) / 1000),
      face = m.stopped ? 'You stopped this answer' : took < 1 ? 'Thought for a moment' : `Thought for ${spent(took)}`
    return m.steps?.length
      ? html`<button class="work" data-do="askopen" data-k="how${k}" aria-expanded="${on}"><span>${face}</span>${icon('right')}</button>${on ? how(m.steps) : ''}`
      : html`<p class="work"><span>${face}</span></p>`
  }
  /* When there is no answer: what happened, that the question is kept, and what still works. */
  /* The heading says why. Under it: what to do about it, or what in the question the records can't look up. */
  const told = (m) =>
    ['limit', 'slow', 'off'].includes(why(m))
      ? ['Your question is kept.', m.error.match(/The records can .+/s)?.[0]].filter(Boolean).join(' ')
      : m.error
  const trouble = (m, i, last) =>
    html`<section class="outage" data-key="outage" role="status">${icon('clock')}<div><h3>${why(m) ? `${reason(m)}.` : 'That question got no answer.'}</h3><p>${told(m)}${last ? ' These can be answered from your records now.' : ''}</p></div>${last ? html`<button class="btn" data-do="askagain" data-i="${i}">${icon('refresh')}Try again</button>` : ''}</section>`
  /* A text to send, as it is to be sent. */
  const draft = (i, k) => (text, n) =>
    html`<section class="sendable" aria-label="Text to send"><header><span>${icon('write')}Draft</span><button class="btn quiet" data-do="askcopy" data-i="${i}" data-n="${n}">${icon(copied === `${k}:${n}` ? 'check' : 'copy')}${copied === `${k}:${n}` ? 'Copied' : 'Copy'}</button></header><div>${prose(text)}</div></section>`
  const tools = (l) => html`<div class="asktools" data-key="tools">${l}</div>`
  /* After a copy the button is a check for a moment. */
  let copied = '',
    copiedFor
  const copyTool = (k, i, name) =>
    copied === k ? tool('askcopy', i, 'check', 'Copied') : tool('askcopy', i, 'copy', name)
  const tool = (what, i, sign, name) =>
    html`<button class="iconbtn" data-do="${what}" data-i="${i}" aria-label="${name}">${icon(sign)}</button>`
  function question(t, m, i) {
    if (A.edit?.thread === t && A.edit.i === i)
      return html`<form class="you editing" data-form="askedit"><div class="askfield"><label class="sr" for="askedit">Your question</label><textarea id="askedit" rows="1" data-in="askedit">${A.edit.text}</textarea><div class="askrow"><button type="button" class="btn" data-do="askeditoff">Cancel</button><button class="btn main">Ask</button></div></div></form>`
    return html`<div class="you">${m.about && App.rec(m.about) ? html`<small>About ${R.nameOf(App.rec(m.about))}</small>` : ''}<p>${m.text}</p>${tools(html`${m.at ? html`<small class="at">${Kit.clock(new Date(m.at))}</small>` : ''}${copyTool((t.id || 'now') + i, i, 'Copy the question')}${A.now ? '' : tool('askedit', i, 'edit', 'Edit the question')}`)}</div>`
  }
  /* An answer that ended with nothing in it, or that never came, says so like any other that failed. */
  const heard = (m) =>
    m && (m.live || m.text || m.error || m.stopped || Object.keys(PARTS).some((k) => m[k] && m[k].length !== 0))
      ? m
      : { ...m, who: 'ask', error: 'Something went wrong on the way. Your question is kept.' }
  function answer(t, m, i, last) {
    m = heard(m)
    const k = (t.id || 'now') + i,
      next = m.next?.length
        ? m.next.map((q) => ({ q }))
        : m.error
          ? starts()
              .filter((x) => x.q !== t.messages[i - 1].text)
              .slice(0, 3)
          : []
    return html`<div class="them"><div class="worked" data-key="worked">${work(m, t.messages[i - 1], k)}</div>${m.found && !ofList(m) ? tally(m.found, k) : ''}${m.text ? html`<div class="said ${m.live ? 'coming' : ''}" data-key="said">${prose(drawn(m), draft(i, k))}</div>` : ''}${m.live ? '' : Object.entries(PARTS).map(([p, f]) => (m[p] && (!Array.isArray(m[p]) || m[p].length) ? f(m, i, k) : ''))}
      ${m.error ? trouble(m, i, last) : ''}${m.live ? '' : m.error ? '' : tools(html`${m.text || m.found ? copyTool(k, i, 'Copy the answer') : ''}${last ? tool('askagain', i, 'refresh', 'Try again') : ''}`)}
      ${last && !m.live && next.length ? asks(next, 'Ask next') : ''}</div>`
  }
  function talk(t) {
    const turns = []
    t.messages.forEach((m, i) => (m.who === 'you' ? turns.push([i]) : turns.at(-1)?.push(i)))
    return html`<ol class="messages" aria-live="polite" aria-busy="${A.now?.thread === t}">${turns.map((l, n) => html`<li class="turn" data-key="${(t.key ||= t.id || 'now')}-${l[0]}">${l.map((i) => (t.messages[i].who === 'you' ? question(t, t.messages[i], i) : answer(t, t.messages[i], i, n === turns.length - 1)))}${l.length === 1 ? answer(t, null, l[0] + 1, n === turns.length - 1) : ''}</li>`)}</ol>`
  }

  /* The log with what lies over it: the way to its end and, from two questions on, a mark for each at the left. Pointing at one
     shows what was asked and how the answer starts. */
  function framed(log, t) {
    const l = t ? t.messages.map((m, i) => [m, t.messages[i + 1]]).filter(([m]) => m.who === 'you') : []
    return html`<div class="logframe"><div class="chatlog">${log}</div>${l.length > 1 ? html`<nav class="rail" aria-label="Questions in this chat">${l.map(([m, a], i) => html`<button data-do="askgo" data-i="${i}" data-key="mark-${i}" aria-label="${m.text}" aria-current="false"><span class="ahead" aria-hidden="true"><b>${m.text}</b><span>${a?.live ? 'Working on it' : clean(a?.text || a?.found || a?.error || '').slice(0, 240)}</span></span></button>`)}</nav>` : ''}${t ? html`<button type="button" class="further off" data-do="askend" data-tip="To the end" aria-label="Go to the end of the answer">${icon('down')}</button>` : ''}</div>`
  }

  /* ---- The box ---- */
  const boxed = (id) => (id === 'chatbox' ? S.chat : A)
  /* With no name typed yet: what was seen or starred lately, and otherwise the firms. */
  const found = (q) => {
    const late = [...new Set([...S.recent, ...S.stars])].map(App.rec).filter(Boolean),
      [group, l] = q.trim()
        ? ['Records', R.search(q, D.records, 30)]
        : late.length
          ? ['Seen lately', late]
          : ['Firms', D.records.filter((r) => r.type === 'firm').slice(0, 12)],
      seen = new Set() // two that read the same are one line
    return l
      .filter((r) => !seen.has(R.titleOf(r) + App.under(r)) && seen.add(R.titleOf(r) + App.under(r)))
      .slice(0, 12)
      .map((r) => ({ group, name: R.titleOf(r), note: App.under(r), face: App.mark(r), id: r.id }))
  }
  /* The other questions the records always answer, for the menu. */
  const COMMON = ['What closes today?', 'What closes in the next 30 days?', 'What changed this week?']
  App.composer.use({
    text: (id) => boxed(id)?.text || '',
    write: (id, text) => {
      boxed(id).text = text
    },
    items: (id, kind, query) => {
      const panel = id === 'chatbox',
        r = App.rec(boxed(id).about),
        records = (q) => found(q).map((x) => ({ ...x, run: () => attach(panel, x.id) }))
      if (kind === '@') return records(query)
      const words = R.fold(query).split(' ').filter(Boolean),
        fits = (x) => words.every((w) => (' ' + R.fold(x.name + ' ' + x.group)).includes(' ' + w))
      const first = r ? about(r) : starts(),
        more = r ? [] : COMMON.filter((q) => !first.some((x) => x.q === q)).map((q) => ({ q, more: true })), // the plus shows these when they are searched for
        does = (group, l) =>
          l.filter(Boolean).map(([name, face, run, note]) => ({ group, name, face: App.tile(face), run, note }))
      const rest = [
        ...(A.now
          ? []
          : [...first, ...more].map((x) => ({
              group: r ? `Ask about ${R.titleOf(r)}` : 'Ask',
              name: x.q,
              more: x.more,
              note: x.fact,
              face: App.tile(x.tile || (r ? r.type : 'clock')),
              /* What was already written stays. */
              run: () => {
                const text = boxed(id).text
                send(x.q, { panel })
                if (text) boxed(id).text = text
                render()
              },
            }))),
        ...(D.readOnly
          ? []
          : does('Add', [
              ...['program', 'question', 'material'].map((k) => [
                `Add ${k === 'material' ? '' : 'a '}${T[k].one}`,
                k,
                () => App.openAdd({ type: k }),
              ]),
              ['Add from a text, link or file', 'evidence', () => App.openAdd()],
            ])),
        ...does('Conversation', [
          !A.now && ['New conversation', 'plus', () => App.acts[panel ? 'chatnew' : 'asknew']()],
        ]),
      ]
      if (kind === '/') return rest
      if (!words.length)
        return [...records('').slice(0, 4).map((x) => ({ ...x, group: 'Ask about a record' })), ...rest.filter((x) => !x.more)]
      const l = [...records(query).map((x) => ({ ...x, group: 'Ask about a record' })), ...rest.filter(fits)]
      /* What is not saved yet can be added from here, with its name filled in. */
      return l.length || D.readOnly
        ? l
        : ['firm', 'program', 'school', 'club', 'event']
            .filter((k) => T[k])
            .map((k) => ({
              group: `Nothing saved as “${query.trim()}”. Add it as`,
              name: `A new ${T[k].one}`,
              face: App.tile(k),
              run: () => App.openAdd({ type: k, raw: { [T[k].title]: query.trim() } }),
            }))
    },
  })
  function composer(panel, asked) {
    const id = panel ? 'chatbox' : 'askbox',
      r = App.rec(boxed(id).about)
    return App.composer.bar({
      id,
      form: panel ? 'chat' : 'ask',
      busy: !!A.now,
      hint: asked ? 'Ask a follow-up' : 'Ask a question or say what to change',
      brief: asked ? 'Ask a follow-up' : 'Ask a question',
      tools: r
        ? html`<span class="about" data-key="about">${App.mark(r)}<span title="${R.nameOf(r)}">${R.titleOf(r)}</span><button type="button" class="iconbtn" data-do="noabout" aria-label="Not about this">${icon('close')}</button></span>`
        : '',
    })
  }
  /* One line under the bar: where answers come from, or since when the assistant is out and what still works. */
  const fine = () => {
    const o = out()
    return html`<p class="fine">${Data.preview ? 'Preview: simple rules answer here. The assistant answers in the app.' : o ? `${reason(o)}. Questions about dates, places and blanks still get an answer.` : 'Answers come from your saved records. Nothing changes until you confirm.'}</p>`
  }

  /* ---- Beside another screen ---- */
  App.chat = () => {
    const C = S.chat,
      r = C.about && App.rec(C.about),
      t = beside(),
      before = byDay().slice(0, 8)
    return html`<div class="chat"><header class="head">${S.peek ? html`<button class="iconbtn" data-do="unpeek" aria-label="Back to the record">${icon('left')}</button>` : ''}<h2 tabindex="-1">Assistant</h2><div class="acts">${t ? html`<button class="iconbtn" data-do="chatnew" aria-label="Start a new conversation">${icon('plus')}</button><a class="iconbtn" href="#ask-${t.id}" aria-label="Open this conversation on its own page">${icon('out')}</a>` : before.length ? App.menu('chatpast', icon('clock'), html`<ul class="earlier">${before.map((x) => html`<li><button data-do="chatopen" data-id="${x.id}" title="${x.title}">${x.title}</button></li>`)}</ul>`, { cls: 'quiet', label: 'Earlier conversations' }) : ''}<button class="iconbtn" data-do="chatoff" aria-label="Close">${icon('close')}</button></div></header>
      ${framed(t ? talk(t) : html`<div class="hello"><h3>${r ? `Ask about ${R.titleOf(r)}` : 'What do you want to know?'}</h3>${asks(r ? about(r) : starts(), 'Questions to start with')}</div>`, t)}${composer(true, !!t)}${fine()}</div>`
  }

  /* ---- The page ---- */
  const since = (at) => {
    const n = Kit.between(Kit.dayOf(at), Kit.today())
    return n <= 0
      ? 'Today'
      : n === 1
        ? 'Yesterday'
        : n <= 7
          ? 'Previous 7 days'
          : n <= 30
            ? 'Previous 30 days'
            : Kit.show(Kit.dayOf(at), { month: 'long', year: 'numeric' })
  }
  const line = (t) =>
    A.named?.id === t.id
      ? html`<li data-key="th-${t.id}"><form data-form="askname"><label class="sr" for="askname">Name of the conversation</label><input id="askname" type="text" data-in="askname" value="${A.named.text}" maxlength="120" autocomplete="off"></form></li>`
      : html`<li data-key="th-${t.id}"><a href="#ask-${t.id}" title="${t.title}" aria-current="${S.at.arg === t.id ? 'page' : 'false'}"><span>${t.title}</span>${A.now?.thread === t ? html`<i class="live" title="Answering now"></i>` : html`<time>${Kit.between(Kit.dayOf(t.at), Kit.today()) < 2 ? Kit.clock(t.at) : Kit.day(Kit.dayOf(t.at))}</time>`}</a><span class="asktools">${Data.can.rename === false ? '' : html`<button class="iconbtn" data-do="askname" data-id="${t.id}" data-tip="Rename" aria-label="Rename ${t.title}">${icon('edit')}</button>`}<button class="iconbtn" data-do="dropthread" data-id="${t.id}" data-tip="Delete" aria-label="Delete ${t.title}">${icon('trash')}</button></span></li>`
  function past() {
    const words = R.fold(A.find).split(' ').filter(Boolean),
      hit = (t) => {
        const all = R.fold([t.title, ...t.messages.map((m) => m.text)].join(' '))
        return words.every((w) => all.includes(w))
      },
      groups = Map.groupBy(byDay().filter(hit), (t) => since(t.at))
    return html`<div class="chats-top"><label class="searchbox">${icon('search')}<span class="sr">Search chats</span><input type="search" id="askpast" data-in="askpast" value="${A.find}" placeholder="${A.threads.length > 1 ? `Search ${A.threads.length} chats` : 'Search chats'}" autocomplete="off"></label></div>
      <div class="chats-list">${A.trouble ? html`<p class="hint">${A.trouble}</p><button class="btn" data-do="askload">${icon('refresh')}Try again</button>` : groups.size ? [...groups].map(([name, l]) => html`<section data-key="tg-${name}"><h2>${name}</h2><ul>${l.map(line)}</ul></section>`) : A.loaded ? html`<p class="hint">${words.length ? 'No chat has those words.' : 'Your chats are kept here, so you can pick one up again.'}</p>` : ''}</div>`
  }
  function draw(arg) {
    const t = thread(),
      gone = arg && A.loaded && !t,
      wait = arg && !A.loaded,
      begin = !t && !gone && !wait,
      name = App.firstName()
    const bar = App.place('ask', {
      ...(t && { crumb: ['ask', 'Ask'], title: html`<span title="${t.title}">${t.title}</span>` }),
      acts: html`<button class="btn quiet talkbar" data-do="side" aria-label="Past chats" aria-haspopup="dialog" aria-expanded="${A.side}">${icon('history')}<span>Past chats</span>${icon('down', 'flip')}</button><button class="btn newchat" data-do="asknew" aria-label="New chat">${icon('write')}<span>New chat</span></button>`,
    })
    if (!Data.can.ask)
      return html`${bar}<div class="page">${App.empty('Ask is not connected yet', 'It needs the CRM’s own server. Everything else here works without it.')}</div>`
    return html`${bar}<div class="askpage">${A.side ? html`<div class="chats" role="dialog" aria-label="Past chats">${past()}</div>` : ''}
      <section class="talk ${begin ? 'begin' : ''}" aria-label="Conversation">${begin ? html`<div class="opening"><h2 class="greet">${name ? `Hello, ${name}. What do you want to know?` : 'What do you want to know?'}</h2>${asks(starts(), 'Questions to start with')}${bigger().length ? html`<ul class="bigger" aria-label="What else it can do">${bigger().map((q) => html`<li><button data-do="asknext" data-q="${q}">${q}</button></li>`)}</ul>` : ''}</div>` : framed(gone ? App.empty('That conversation is gone', 'It was deleted, or it belongs to another person.', html`<button class="btn" data-do="asknew">Start a new one</button>`) : t ? talk(t) : '', t)}${composer(false, !!t)}${fine()}</section></div>`
  }
  screen('ask', draw, {
    enter: (arg) => {
      if (arg) hold(arg)
      else if (A.on && !A.now?.fresh) {
        history.replaceState(history.state, '', '#ask-' + A.on)
        S.at = { name: 'ask', arg: A.on }
      }
      if (!A.loaded) load()
      Object.assign(A, { side: false, named: null, edit: null, open: {}, entered: true })
    },
  })

  /* ---- Typing, keys and clicks ---- */
  const TALL = 200
  App.after(() => {
    const b = document.getElementById('askedit')
    if (b) {
      b.style.height = 'auto'
      b.style.height = Math.min(TALL, b.scrollHeight) + 'px'
    }
    /* The room kept for a scroll bar comes off the log's own margin, so the log and the bar have the same edges. */
    for (const e of document.querySelectorAll('.chatlog, .opening'))
      e.style.setProperty('--kept', (e.offsetWidth - e.clientWidth) / 2 + 'px')
    sight()
    turned()
    arrive()
    /* Once what was opened is drawn: the log at its place, the box ready to type in. */
    if (D.loaded && A.entered && box() && (A.loaded || !S.at.arg)) {
      A.entered = false
      setTimeout(() => {
        settle()
        if (!S.at.arg && innerWidth >= 1024) box()?.focus({ preventScroll: true })
      }, 0)
    }
  })
  onInput({
    askbox: (e) => {
      A.text = e.value
      /* Words that open and close no menu change the box and Send, and nothing else. */
      if (App.composer.track(e) || S.dialog || S.pop || S.menu || App.composer.openIn(e)) return
      App.composer.ready(e)
      App.settle()
      return false
    },
    chatbox: (e) => {
      const { pop } = S
      S.chat.text = e.value
      App.composer.track(e)
      if (S.pop !== pop) return // a menu of the page, which '@' and '/' close
      App.drawChat() // it shows nowhere but beside the page
      return false
    },
    askedit: (e) => {
      A.edit.text = e.value
    },
    askname: (e) => {
      A.named.text = e.value
      return false
    },
    askpast: (e) => {
      A.find = e.value
    },
  })
  const editOff = () => {
      A.edit = null
      render()
    },
    nameOff = () => {
      A.named = null
      render()
    }
  async function nameIt() {
    const n = A.named,
      t = n && A.threads.find((x) => x.id === n.id),
      title = n?.text.trim()
    nameOff()
    if (!t || !title || title === t.title) return
    const was = t.title
    t.title = title
    render()
    try {
      if (!(await Data.ask.rename(t.id, title)))
        throw new Error('This copy of the CRM cannot rename conversations yet.')
    } catch (e) {
      t.title = was
      render()
      App.toast(e.message)
    }
  }
  App.onSubmit({
    ask: () => send(A.text),
    chat: () => send(S.chat.text, { panel: true }),
    askedit: (e) => send(A.edit.text, { panel: inPanel(e), from: A.edit.i }),
    askname: nameIt,
  })
  /* Before the frame's own keys, which would close the panel. */
  addEventListener(
    'keydown',
    (e) => {
      const id = e.target.id,
        done = (f) => {
          e.preventDefault()
          e.stopPropagation()
          f()
        }
      if (e.key === 'Enter' && !e.isComposing) {
        if (['askbox', 'chatbox', 'askedit'].includes(id) && !e.shiftKey) done(() => e.target.form.requestSubmit())
      } else if (e.key === 'Escape') {
        if (id === 'askedit') done(editOff)
        /* Twice, one after the other, stops the answer. */ else if (A.now && log() && !document.querySelector('.composer-menu')) {
          if (e.timeStamp - (A.esc || -1e4) < 800) stopper?.abort()
          A.esc = e.timeStamp
          done(() => {})
        }
        else if (id === 'askname') done(nameOff)
        else if (A.side && S.at.name === 'ask' && !S.dialog) done(() => App.acts.side())
      }
    },
    true,
  )
  document.addEventListener('focusout', (e) => {
    if (e.target.id === 'askname' && A.named && e.target.isConnected) nameIt()
  })
  document.addEventListener('click', (e) => {
    if (!A.side || e.composedPath().some((x) => x.matches?.('.chats, .talkbar, #toast'))) return
    A.side = false
    render()
  })
  const glide = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'),
    inPanel = (e) => !!e.closest('.chat'),
    here = (e) => (inPanel(e) ? beside() : thread()),
    said = (e) => here(e).messages[+e.dataset.i]
  function attach(panel, id) {
    if (panel) S.chat.about = id
    else A.about = id
    /* A question about something else starts its own conversation only when none is open. */
    if (panel && beside()) S.chat.thread = beside().id
    render()
  }
  /* Conversations that were deleted here and can still come back. The server hears of it when that is over: once the message with Undo
     has gone, or the page is closed before. From then on Ctrl Z does not offer it either. */
  const leaving = new Map()
  function forget(t) {
    const { undo, timer } = leaving.get(t)
    clearTimeout(timer)
    if (S.undo === undo) S.undo = null
    if (A.now?.thread === t) stopper?.abort()
    leaving.delete(t)
    Data.ask.drop(t.id).catch((x) => App.toast(x.message))
  }
  addEventListener('pagehide', () => [...leaving.keys()].forEach(forget))
  const listed = (r) =>
    [
      R.titleOf(r),
      App.under(r),
      r.values.Deadline && `closes ${Kit.day(r.values.Deadline)}`,
      Kit.link(r.values[T[r.type].link]),
    ]
      .filter(Boolean)
      .join(', ')
  on({
    asknext: (e) => send(e.dataset.q, { panel: inPanel(e) }),
    askstop: () => stopper?.abort(),
    askload: load,
    askgo: (e) => {
      const l = e.closest('.logframe').querySelector('.chatlog'),
        turn = l.querySelectorAll('.turn')[+e.dataset.i]
      l.scrollTo({ top: l.scrollTop + turn.getBoundingClientRect().top - l.getBoundingClientRect().top, behavior: glide() })
    },
    askend: (e) => {
      const l = e.closest('.talk, .chat').querySelector('.chatlog')
      l.scrollTo({
        top: l.scrollHeight,
        behavior: glide(),
      })
    },
    noabout: (e) => {
      const p = inPanel(e)
      if (p) Object.assign(S.chat, { about: '', thread: beside()?.id || '' })
      else A.about = ''
      render()
      box(p).focus()
    },
    asknew: () => {
      A.threads = A.threads.filter((t) => t.id)
      A.about = A.text = ''
      hold('')
      App.go('ask')
      setTimeout(() => box()?.focus(), 0)
    },
    chat: () => {
      if (S.at.name === 'ask') return box()?.focus()
      if (S.chat) return App.acts.unpeek() // out of the way, and kept
      App.askAbout(App.rec(S.peek || (S.at.name === 'record' ? S.at.arg : '')))
    },
    chatoff: () => {
      hold('')
      A.half = ''
      S.chat = null
      render()
      document.querySelector('[data-do=askabout], #main h1')?.focus({ preventScroll: true })
    },
    chatnew: () => {
      hold('')
      Object.assign(S.chat, { fresh: true, thread: '' })
      render()
      box(true).focus()
    },
    chatopen: (e) => {
      hold(e.dataset.id)
      Object.assign(S.chat, { fresh: false, thread: e.dataset.id, about: '' })
      S.pop = ''
      render()
      settle()
      box(true).focus()
    },
    askcopy: async (e) => {
      const m = said(e),
        n = e.dataset.n, // of one text to send
        k = (here(e).id || 'now') + e.dataset.i,
        rows = (m.records || []).map(App.rec).filter(Boolean).map(listed),
        words = clean([rows.length ? '' : m.found, m.text].filter(Boolean).join('\n')),
        head = [m.title, clean(counted(m))].filter(Boolean).join(': ')
      App.acts.copy({
        dataset: {
          text:
            n === undefined
              ? [words, rows.length && [head, ...rows].filter(Boolean).join('\n')].filter(Boolean).join('\n\n')
              : clean(toSend(m.text)[n]),
          say: n !== undefined ? 'Draft copied.' : m.who === 'you' ? 'Question copied.' : 'Answer copied.',
        },
      })
      copied = n === undefined ? k : `${k}:${n}`
      render()
      pop(e.querySelector('svg'))
      clearTimeout(copiedFor)
      copiedFor = setTimeout(() => {
        copied = ''
        render()
      }, 1500)
    },
    askedit: (e) => {
      const i = +e.dataset.i
      A.edit = { thread: here(e), i, text: here(e).messages[i].text }
      render()
      const b = document.getElementById('askedit')
      b.focus({ preventScroll: true })
      b.setSelectionRange(b.value.length, b.value.length)
    },
    askeditoff: editOff,
    askagain: (e) => {
      const from = +e.dataset.i - 1
      send(here(e).messages[from].text, { panel: inPanel(e), from })
    },
    askopen: (e) => {
      const k = e.dataset.k
      A.open[k] = !A.open[k]
      render()
      /* The rows a press unfolded come one after another, the first dozen of them. */
      if (A.open[k] && k.startsWith('all'))
        [...e.closest('.them').querySelectorAll('.found tbody tr')]
          .slice(FEW, FEW + 12)
          .forEach((r, i) => Motion.play(r, RISE, { delay: i * 6 }))
    },
    aslist: (e) => {
      const v = App.renamed(said(e).view)
      App.openList(v.type, { where: v.where, sort: v.sort })
    },
    side: () => {
      A.side = !A.side
      render()
      document.querySelector(A.side ? '#askpast' : '.talkbar')?.focus()
    },
    askname: (e) => {
      const t = A.threads.find((x) => x.id === e.dataset.id)
      A.named = { id: t.id, text: t.title }
      render()
      document.getElementById('askname').select()
    },
    dropthread: (e) => {
      const t = A.threads.find((x) => x.id === e.dataset.id),
        was = rows()
      A.threads = A.threads.filter((x) => x !== t)
      if (A.on === t.id) hold('')
      if (S.at.arg === t.id) App.go('ask')
      render()
      if (document.activeElement === document.body) document.getElementById('askpast')?.focus()
      slide(was)
      App.toast('Conversation deleted.', 'Undo', () => {
        clearTimeout(leaving.get(t).timer)
        leaving.delete(t)
        t.dropped = false
        const was = rows()
        A.threads.push(t)
        render()
        slide(was)
      })
      t.dropped = true
      leaving.set(t, { undo: S.undo, timer: setTimeout(() => forget(t), 10500) }) // the message with Undo is there for 10 seconds
    },
    takeoffer: (e) => {
      const m = said(e),
        left = m.items.filter((x) => !x.saved)
      App.saveItems(
        left.map((x) => ({ ...x, by: S.me })),
        {
          done: (rs) =>
            left.forEach((x) => {
              const r = rs.find((r) => r.id === x.id) // the server may answer in another order
              if (r && r.result !== 'refused') x.saved = r.changes || []
              x.waits = r?.result === 'waiting'
            }),
        },
      )
    },
    dropoffer: (e) => {
      said(e).items = []
      render()
      App.toast('Nothing was changed.')
    },
    undooffer: async (e) => {
      const m = said(e)
      const ok = await App.undo(
        m.items.flatMap((x) => x.saved || []),
        'Undone.',
      )
      if (ok) m.undone = true
      render()
    },
  })
}
