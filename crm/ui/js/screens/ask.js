/* Ask: a conversation about what is saved. Records come back as IDs and are drawn from saved data, so an answer can never
   show a record that is not there. What Ask remembers is on the page, and can be changed. */
{
  const { D, S, R, T, on, onInput, screen, render } = App,
    { html, icon, plural } = Kit
  const A = (S.ask = {
    threads: [],
    memory: [],
    loaded: false,
    text: '',
    about: '',
    now: null,
    side: '',
    all: {},
    note: '',
  })
  let stopper = null
  async function load() {
    try {
      const r = await Data.ask.load()
      A.threads = r.threads || []
      A.memory = r.memory || []
      A.loaded = true
    } catch (e) {
      A.trouble = e.message
    }
    render()
  }
  const thread = () =>
    A.threads.find((t) => t.id === S.at.arg) || (A.now?.fresh && !A.now.panel && !S.at.arg ? A.now.thread : null)
  /* From anywhere: opens a new conversation and asks. */
  App.ask = (q) => {
    A.about = ''
    App.go('ask')
    setTimeout(() => send(q, true), 0)
  }
  /* The same beside the page when there is room, so what is open stays in view. */
  App.askNow = (q) => {
    if (!App.wide()) return App.ask(q)
    if (!S.chat) App.askAbout(App.rec(S.peek || (S.at.name === 'record' ? S.at.arg : '')))
    send(q, false, true)
  }
  /* Beside what is on the screen when there is room, and on its own page when there is not. It knows which record is open. */
  App.askAbout = (r) => {
    if (!App.wide()) {
      A.about = r?.id || ''
      A.text = ''
      App.go('ask')
      return void setTimeout(() => document.getElementById('askbox')?.focus(), 30)
    }
    if (!A.loaded) load()
    S.pop = ''
    S.chat = { about: r?.id || '', text: '', thread: '' }
    render()
    document.getElementById('chatbox')?.focus()
  }
  /* The conversation in the panel: the one being held, or the last one about this record. */
  const beside = () => {
    const C = S.chat
    if (!C || C.fresh) return null
    if (A.now?.panel) return A.now.thread
    return A.threads.find((t) => (C.thread ? t.id === C.thread : C.about && t.messages[0]?.about === C.about)) || null
  }

  async function send(q, fresh, panel) {
    q = q.trim()
    if (!q || A.now) return
    let t = !fresh && (panel ? beside() : thread())
    if (panel) {
      A.about = S.chat.about
      S.chat.text = ''
      S.chat.fresh = false
    }
    if (!t) t = { id: '', title: q, at: new Date().toISOString(), messages: [] }
    const mine = { who: 'you', at: new Date().toISOString(), text: q, about: A.about },
      reply = { who: 'ask', at: mine.at, text: '', steps: [], live: true },
      sent = { thread: t.id || undefined, text: q, about: A.about || undefined }
    t.messages = [...t.messages, mine, reply]
    A.now = { thread: t, fresh: !t.id, panel }
    if (panel) S.chat.thread = t.id
    else A.text = ''
    A.about = ''
    stopper = new AbortController()
    render()
    bottom()
    let painting = 0
    const paint = () => {
      painting ||= requestAnimationFrame(() => {
        painting = 0
        const stick = nearEnd()
        render()
        if (stick) bottom()
      })
    }
    try {
      await Data.ask.send(
        sent,
        (p) => {
          if (p.thread) {
            Object.assign(t, p.thread)
            if (!A.threads.includes(t)) A.threads.unshift(t)
            if (panel) {
              if (S.chat) S.chat.thread = t.id
            } else if (S.at.name === 'ask' && S.at.arg !== t.id && A.now.fresh) {
              history.replaceState(null, '', '#ask-' + t.id)
              S.at = { name: 'ask', arg: t.id }
            }
            A.now.fresh = false
          }
          if (p.text) reply.text += p.text
          if (p.step) reply.steps.push(p.step)
          if (p.remembered) {
            A.memory = [...A.memory.filter((m) => m.id !== p.remembered.id), p.remembered]
            reply.remembered = p.remembered
          }
          if (p.forgot) {
            reply.forgot = p.forgot.map((id) => A.memory.find((m) => m.id === id)?.text).filter(Boolean)
            A.memory = A.memory.filter((m) => !p.forgot.includes(m.id))
          }
          for (const k of ['records', 'items', 'view', 'next', 'used', 'stopped'])
            if (p[k] !== undefined) reply[k] = p[k]
          if (p.error) reply.error = p.error
          paint()
        },
        stopper.signal,
      )
    } catch (e) {
      if (e.name === 'AbortError') reply.stopped = true
      else reply.error = e.message
    }
    delete reply.live
    A.threads = [t, ...A.threads.filter((x) => x !== t)]
    A.now = null
    stopper = null
    t.at = new Date().toISOString()
    const stick = nearEnd()
    render()
    if (stick) top()
    if (innerWidth >= 900 && (panel ? S.chat : S.at.name === 'ask'))
      document.getElementById(panel ? 'chatbox' : 'askbox')?.focus({ preventScroll: true })
  }
  const log = () => (A.now?.panel || S.chat ? document.querySelector('.chatlog') || App.pane() : App.pane()),
    nearEnd = () => {
      const e = log()
      return e.scrollHeight - e.clientHeight - e.scrollTop < 160
    },
    bottom = () => log().scrollTo(0, 1e6)
  /* The question goes to the top, so a long answer is read from its start. */
  const top = () => {
    const e = log(),
      q = [...document.querySelectorAll('.messages .you')].at(-1)
    if (q)
      e.scrollTo(
        0,
        e.scrollTop +
          q.getBoundingClientRect().top -
          (e === document.scrollingElement ? 0 : e.getBoundingClientRect().top) -
          64,
      )
  }

  /* What Ask sends back, one drawing for each part. A new kind of part is one line here. */
  /* Records as a table: what it is, where it stands, when, and the page behind it. */
  function answers(l) {
    const type = l.every((r) => r.type === l[0].type) && l[0].type,
      cols = type
        ? T[type].columns
            .map((n) => R.fieldOf(type, n))
            .filter(
              (f) =>
                f &&
                f.name !== T[type].parent &&
                (type !== 'program' || ['Status', 'Deadline'].includes(f.name)) &&
                l.some((r) => r.values[f.name]),
            )
            .slice(0, 2)
        : []
    return html`<div class="answer-table"><table class="mini-table"><thead class="${cols.length ? '' : 'sr'}"><tr><th scope="col">${type ? T[type].one[0].toUpperCase() + T[type].one.slice(1) : 'Record'}</th>${cols.map((f) => html`<th scope="col">${R.label(f)}</th>`)}</tr></thead><tbody>${l.map(
      (r) => {
        const u = Kit.link(r.values[T[r.type].link])
        return html`<tr data-key="an-${r.id}"><td><a class="marked" href="#${r.id}" data-do="open" data-id="${r.id}">${App.mark(r)}<b>${R.titleOf(r)}</b></a><small>${App.under(r)}${u ? html`${App.under(r) ? ', ' : ''}<a href="${u}" target="_blank" rel="noopener noreferrer">${Kit.site(u)}</a>` : ''}</small></td>${cols.map((f) => html`<td>${App.value(type, f, r.values[f.name], r) || html`<span class="blank">Blank</span>`}</td>`)}</tr>`
      },
    )}</tbody></table></div>`
  }
  const PARTS = {
    records(m, i, k) {
      const all = m.records.map(App.rec).filter(Boolean),
        open = A.all[k + i],
        gone = m.records.length - all.length
      return html`${all.length ? answers(all.slice(0, open ? 100 : 6)) : ''}${all.length > 6 || m.view ? html`<div class="acts">${all.length > 6 ? html`<button class="btn" data-do="askall" data-i="${i}">${open ? 'Show fewer' : `Show all ${all.length}`}</button>` : ''}${m.view && T[m.view.type] ? html`<button class="btn" data-do="aslist" data-i="${i}">${icon('table')}Open as a list</button>` : ''}</div>` : ''}${gone ? html`<p class="hint">${plural(gone, 'record')} in this answer ${gone === 1 ? 'is' : 'are'} no longer saved.</p>` : ''}`
    },
    /* Changes: what is there now beside what it becomes. Nothing is saved until a person says so, and it can go back. */
    items(m, i) {
      const left = m.items.filter((x) => !x.saved),
        back = m.items.flatMap((x) => x.saved || []),
        what = [...new Set(m.items.filter((x) => x.kind === 'change').map((x) => x.record))],
        say = (x, v) => {
          const t = x.type || App.rec(x.record)?.type,
            f = t && R.fieldOf(t, x.field)
          return App.plain(f, v)
        }
      return html`<section class="offer" aria-label="Proposed changes"><header><h3>${left.length ? `${plural(left.length, 'change')} to save` : m.undone ? 'Put back' : 'Saved'}</h3>${left.length ? '' : m.undone ? '' : html`<span class="pill open">${icon('check')}Done</span>`}</header>
        ${what.map((id) => html`<div class="group"><a href="#${id}" data-do="open" data-id="${id}"><b>${App.rec(id) ? R.nameOf(App.rec(id)) : 'A record that is gone'}</b></a><table class="mini-table diff"><thead><tr><th scope="col">Field</th><th scope="col">Now</th><th scope="col">New</th></tr></thead><tbody>${m.items.filter((x) => x.record === id).map((x) => html`<tr><td>${x.field}</td><td>${x.old ? html`<s>${say(x, x.old)}</s>` : html`<span class="blank">Blank</span>`}</td><td><ins>${say(x, x.value)}</ins></td></tr>`)}</tbody></table></div>`)}
        ${m.items.filter((x) => x.kind === 'new').map((x) => html`<div class="group"><b>New ${T[x.type].one}</b><table class="mini-table diff"><tbody>${Object.entries(x.values).map(([k, v]) => html`<tr><th scope="row">${k}</th><td><ins>${App.plain(R.fieldOf(x.type, k), v)}</ins></td></tr>`)}</tbody></table></div>`)}
        ${[...new Set(m.items.map((x) => x.source).filter((u) => Kit.link(u)))].map((u) => html`<p class="hint">From <a href="${u}" target="_blank" rel="noopener noreferrer">${Kit.site(u)}</a></p>`)}
        ${left.length ? html`<div class="acts">${App.who('offer-me')}<button class="btn main" data-do="takeoffer" data-i="${i}">Save ${left.length > 1 ? `all ${left.length}` : 'the change'}</button><button class="btn" data-do="dropoffer" data-i="${i}">Leave as is</button></div>` : back.length && !m.undone ? html`<div class="acts"><button class="btn" data-do="undooffer" data-i="${i}">${icon('undo')}Undo</button></div>` : ''}</section>`
    },
    forgot: (m) => html`<p class="mem">${icon('memory')}<span>Forgot: ${m.forgot.join('. ')}</span></p>`,
    remembered: (m) => html`<p class="mem">${icon('memory')}<span>Remembered: ${m.remembered.text}</span></p>`,
    used: (m) => {
      const l = m.used.map((id) => A.memory.find((x) => x.id === id)).filter(Boolean)
      return l.length
        ? html`<p class="mem">${icon('memory')}<span>Used what you told me: ${l.map((x) => x.text).join('. ')}</span><button class="btn quiet" data-do="memories">Change</button></p>`
        : ''
    },
  }
  function message(m, i, last, k) {
    if (m.who === 'you')
      return html`<li class="you" data-key="m${i}">${m.about && App.rec(m.about) ? html`<small>About ${R.nameOf(App.rec(m.about))}</small>` : ''}<p>${m.text}</p></li>`
    return html`<li class="them" data-key="m${i}"><p class="by">${icon('ask')}<b>Assistant</b></p>${m.steps?.length ? html`<p class="steps ${m.live && !m.text ? 'live' : ''}">${m.live && !m.text ? m.steps.at(-1) : m.steps.join('. ')}</p>` : m.live && !m.text ? html`<p class="steps live">Looking through what is saved</p>` : ''}
      ${m.text ? html`<div class="said">${m.text}</div>` : ''}${Object.entries(PARTS).map(([p, f]) => (m[p] && (!Array.isArray(m[p]) || m[p].length) ? f(m, i, k) : ''))}
      ${m.stopped ? html`<p class="hint">You stopped this answer.</p>` : ''}${m.error ? html`<p class="bad">${m.error}</p><button class="btn" data-do="askagain" data-i="${i}">Ask again</button>` : ''}
      ${last && !m.live && m.next?.length ? html`<div class="quick">${m.next.map((q) => html`<button class="btn" data-do="asknext" data-q="${q}">${q}</button>`)}</div>` : ''}</li>`
  }
  const thinking = (t) =>
    html`<ol class="messages" data-thread="${t.id || 'now'}" aria-live="polite" aria-busy="${A.now?.thread === t}">${t.messages.map((m, i) => message(m, i, i === t.messages.length - 1, t.id))}</ol>`
  const box = (id, form, text, about, ph) =>
    html`<form class="composer" data-form="${form}">${about ? html`<p class="about">About ${R.nameOf(about)}<button type="button" class="iconbtn" data-do="noabout" aria-label="Not about this">${icon('close')}</button></p>` : ''}<div><label class="sr" for="${id}">Your question</label><textarea id="${id}" rows="1" data-in="${id}" placeholder="${ph}">${text}</textarea>${A.now ? html`<button type="button" class="send" data-do="askstop" aria-label="Stop">${icon('stop')}</button>` : html`<button class="send" aria-label="Send" aria-disabled="${!text.trim()}">${icon('send')}</button>`}</div>${Data.preview ? html`<p class="hint">Preview: simple rules answer here. Codex answers in the app.</p>` : ''}</form>`
  /* First questions that fit what is open. */
  const TRY = {
    program: ['Summarize this program', 'What should I do next?', 'Draft three practice questions for this firm'],
    firm: ['Summarize this firm', 'What is open here now?', 'What has this firm asked in interviews?'],
    school: ['Which clubs are saved here?', 'Summarize this university'],
    club: ['Summarize this club', 'What is still missing here?'],
    question: ['How would I answer this well?', 'Show similar questions'],
    material: ['Which questions does this help with?', 'Summarize this'],
  }
  const START = [
    'What closes in the next 14 days?',
    'What changed this week?',
    'Which firms still need interview questions?',
  ]
  App.chat = () => {
    const C = S.chat,
      r = C.about && App.rec(C.about),
      t = beside()
    return html`<div class="chat"><header class="head">${S.peek ? html`<button class="iconbtn" data-do="unpeek" aria-label="Back to the record">${icon('left')}</button>` : ''}<h2 tabindex="-1">Assistant</h2><div class="acts">${t ? html`<button class="iconbtn" data-do="chatnew" aria-label="Start a new conversation">${icon('plus')}</button><a class="iconbtn" href="#ask-${t.id}" aria-label="Open this conversation on its own page">${icon('out')}</a>` : ''}<button class="iconbtn" data-do="chatoff" aria-label="Close">${icon('close')}</button></div></header>
      <div class="chatlog">${t ? thinking(t) : html`<div class="hello"><h3>${r ? `Ask about ${R.titleOf(r)}` : 'Ask about anything saved'}</h3><p class="sub">It answers from the CRM, links its sources, and can change records once you confirm.</p><div class="starters">${(r ? TRY[r.type] || ['Summarize this'] : START).map((q) => html`<button class="btn" data-do="chatask" data-q="${q}">${q}</button>`)}</div></div>`}</div>${box('chatbox', 'chat', C.text, r, r ? 'Ask, or say what to change' : t ? 'Ask a follow-up' : 'Ask, or say what to change')}</div>`
  }
  const threads = () =>
    html`<header><h2>Conversations</h2></header>${A.threads.length ? html`<ul class="threads">${A.threads.map((t) => html`<li data-key="th-${t.id}"><a href="#ask-${t.id}" aria-current="${S.at.arg === t.id ? 'page' : 'false'}"><b>${t.title}</b><small>${Kit.ago(t.at)}</small></a><button class="iconbtn" data-do="dropthread" data-id="${t.id}" aria-label="Delete ${t.title}">${icon('trash')}</button></li>`)}</ul>` : html`<p class="blank">Your conversations stay here, so you can pick one up again.</p>`}`
  const memory =
    () => html`<header><h2>Memory</h2></header><p class="hint">Ask uses these in every conversation.</p>${A.memory.length ? html`<ul class="memories">${A.memory.map((m) => html`<li data-key="mem-${m.id}"><span>${m.text}</span><button class="iconbtn" data-do="forget" data-id="${m.id}" aria-label="Forget: ${m.text}">${icon('close')}</button></li>`)}</ul>` : html`<p class="blank">Nothing yet. Say “remember that I only want US programs”, or write it here.</p>`}
    <form class="mini" data-form="remember"><label for="memnew">Something to remember</label><input id="memnew" type="text" data-in="memnew" value="${A.note}" maxlength="300" autocomplete="off" placeholder="I am focused on Summer 2028"><button class="btn">Remember</button></form>`
  function draw(arg) {
    const t = thread(),
      msgs = t?.messages || [],
      about = A.about && App.rec(A.about),
      lost = arg && A.loaded && !t
    const bar = App.head({
      mark: icon('ask'),
      title: 'Ask',
      acts: html`<button class="btn talkbar" data-do="side" data-to="threads" aria-expanded="${A.side === 'threads'}">${icon('clock')}Conversations</button><button class="btn talkbar" data-do="side" data-to="memory" aria-expanded="${A.side === 'memory'}">${icon('memory')}Memory<span class="count">${A.memory.length}</span></button><a class="btn" href="#ask">${icon('plus')}New</a>`,
    })
    if (!Data.can.ask)
      return html`${bar}<div class="page">${App.empty('Ask is not connected yet', 'It needs the CRM’s own server. Everything else here works without it.')}</div>`
    const first = html`<div class="hello"><h2>What do you want to know, or change?</h2><p class="sub">It reads the ${D.records.length.toLocaleString('en-US')} records saved here, shows which ones it used, and changes nothing until you confirm.</p><div class="starters">${[
      ['Deadlines', 'What closes in the next 14 days?'],
      ['Changes', 'What changed this week?'],
      ['Interview prep', 'Which firms still need interview questions?'],
      ['Visas', 'Which open programs sponsor visas?'],
      ['Clubs', 'Which clubs take new members in the fall?'],
      ['Memory', 'Remember that I am focused on Summer 2028'],
    ].map(([n, q]) => html`<button data-do="asknext" data-q="${q}"><small>${n}</small>${q}</button>`)}</div></div>`
    return html`${bar}<div class="askpage ${A.side ? 'side-' + A.side : ''}"><aside class="col-threads" aria-label="Conversations">${threads()}</aside>
      <div class="talk">${lost ? App.empty('That conversation is gone', 'It was deleted, or it belongs to another browser.', html`<a class="btn" href="#ask">Start a new one</a>`) : msgs.length ? html`<h2 class="sr">${t.title}</h2>${thinking(t)}` : first}${box('askbox', 'ask', A.text, about, msgs.length ? 'Ask a follow-up, or say what to change' : 'Ask, or say what to change')}</div>
      <aside class="col-memory" aria-label="Memory">${memory()}</aside></div>`
  }
  screen('ask', draw, {
    enter: () => {
      if (!A.loaded) load()
      A.all = {}
      setTimeout(() => {
        if (thread()) bottom()
      }, 0)
    },
  })
  App.after(() => {
    for (const b of document.querySelectorAll('#askbox,#chatbox')) {
      b.style.height = 'auto'
      b.style.height = Math.min(180, b.scrollHeight) + 'px'
    }
  })
  onInput({
    askbox: (e) => {
      A.text = e.value
    },
    chatbox: (e) => {
      S.chat.text = e.value
    },
    memnew: (e) => {
      A.note = e.value
      return false
    },
  })
  App.onSubmit({
    ask: () => send(A.text),
    chat: () => send(S.chat.text, false, true),
    remember: async () => {
      const t = A.note.trim()
      if (!t) return
      const bad = R.person(t)
      if (bad) return App.toast(bad)
      try {
        const m = await Data.ask.remember(t)
        A.memory = [...A.memory, m]
        A.note = ''
        render()
      } catch (e) {
        App.toast(e.message)
      }
    },
  })
  App.keys.push((e) => {
    if (['askbox', 'chatbox'].includes(e.target.id) && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      e.target.id === 'askbox' ? send(A.text) : send(S.chat.text, false, true)
      return true
    }
  })
  const inPanel = (e) => !!e.closest('.chat'),
    held = (e) => (inPanel(e) ? beside() : thread()),
    at = (e) => held(e).messages[+e.dataset.i],
    key = (e) => held(e).id + e.dataset.i
  on({
    asknext: (e) => send(e.dataset.q, false, inPanel(e)),
    askstop: () => stopper?.abort(),
    noabout: (e) => {
      const p = inPanel(e)
      if (p) Object.assign(S.chat, { about: '', thread: beside()?.id || '' })
      else A.about = ''
      render()
      document.getElementById(p ? 'chatbox' : 'askbox').focus()
    },
    chat: () => {
      if (S.chat) return App.acts.chatoff()
      App.askAbout(App.rec(S.peek || (S.at.name === 'record' ? S.at.arg : '')))
    },
    chatoff: () => {
      S.chat = null
      render()
      document.querySelector('[data-do=chat]')?.focus()
    },
    chatask: (e) => send(e.dataset.q, true, true),
    chatnew: () => {
      Object.assign(S.chat, { fresh: true, thread: '' })
      render()
      document.getElementById('chatbox').focus()
    },
    memories: (e) => {
      if (inPanel(e)) App.go('ask')
      A.side = 'memory'
      render()
    },
    askagain: (e) => {
      const t = held(e),
        i = +e.dataset.i,
        q = t.messages[i - 1].text
      t.messages = t.messages.slice(0, i - 1)
      send(q, false, inPanel(e))
    },
    askall: (e) => {
      A.all[key(e)] = !A.all[key(e)]
      render()
    },
    aslist: (e) => {
      const v = at(e).view
      App.openList(v.type, { where: v.where, sort: v.sort })
    },
    side: (e) => {
      A.side = A.side === e.dataset.to ? '' : e.dataset.to
      render()
      if (A.side) document.querySelector(`.col-${A.side}`)?.scrollIntoView({ block: 'nearest' })
    },
    forget: async (e) => {
      const m = A.memory.find((x) => x.id === e.dataset.id)
      try {
        await Data.ask.forget(m.id)
        A.memory = A.memory.filter((x) => x !== m)
        render()
        App.toast('Forgotten.', 'Undo', async () => {
          const n = await Data.ask.remember(m.text)
          A.memory = [...A.memory, n]
          render()
        })
      } catch (x) {
        App.toast(x.message)
      }
    },
    dropthread: (e) => {
      const t = A.threads.find((x) => x.id === e.dataset.id),
        was = A.threads
      A.threads = was.filter((x) => x !== t)
      if (S.at.arg === t.id) App.go('ask')
      render()
      let kept = false
      const gone = setTimeout(() => kept || Data.ask.drop(t.id).catch((x) => App.toast(x.message)), 9000)
      App.toast('Conversation deleted.', 'Undo', () => {
        kept = true
        clearTimeout(gone)
        A.threads = was
        render()
      })
    },
    takeoffer: (e) => {
      if (!App.signed('offer-me')) return render()
      const m = at(e),
        left = m.items.filter((x) => !x.saved)
      App.saveItems(
        left.map((x) => ({ ...x, by: S.me })),
        {
          done: (rs) =>
            left.forEach((x, i) => {
              if (rs[i] && rs[i].result !== 'refused') x.saved = rs[i].changes || []
            }),
        },
      )
    },
    dropoffer: (e) => {
      at(e).items = []
      render()
      App.toast('Nothing was changed.')
    },
    undooffer: async (e) => {
      const m = at(e)
      await App.undo(
        m.items.flatMap((x) => x.saved || []),
        'Undone.',
      )
      m.undone = true
      render()
    },
  })
}
