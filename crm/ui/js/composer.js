/* The bar to write a question in, on the assistant's page and in its panel.
   Adapted from the input bar of DeepSeek Harness, https://github.com/deepseek-ai/deepseek-harness, version 0.3.0-rc.5
   (packages dsh-client-ui-conversation and dsh-client-ui-input-trigger). Theirs is React; this is the same bar by hand, with
   the CRM's own menus, colors and icons. This notice has to stay with it:

   MIT License

   Copyright (c) 2026 DeepSeek

   Permission is hereby granted, free of charge, to any person obtaining a copy
   of this software and associated documentation files (the "Software"), to deal
   in the Software without restriction, including without limitation the rights
   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
   copies of the Software, and to permit persons to whom the Software is
   furnished to do so, subject to the following conditions:

   The above copyright notice and this permission notice shall be included in all
   copies or substantial portions of the Software.

   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
   SOFTWARE. */
{
  const { S, render } = App,
    { html, icon } = Kit
  const TALLEST = { '+': 400, '/': 400, '@': 320 },
    AIR = 12
  let from = null, // where the menus get their lines and the words in the bar are kept: see App.composer.use
    M = null, // the open menu: {id, kind, start, end, query, items, at, tall}. The plus opens '+', which has a search of its own
    shut = null // the one that was closed by hand: it stays closed while its words are finished
  const box = (id) => document.getElementById(id),
    card = (id) => box(id)?.closest('.composer-card'),
    finder = () => (M?.kind === '+' ? box(M.id + '-find') : null)

  /* ---- "/" and "@" ----
     "/" opens at the start of the bar. "@" opens at the start of a word, so an address or "a@b" does not, and what follows it
     may have spaces: "@goldman sachs". */
  function find(text, caret) {
    const lead = /^\s*\/([^\n]*)$/.exec(text.slice(0, caret))
    if (lead) return { kind: '/', query: lead[1], start: caret - lead[1].length - 1, end: caret }
    const at = text.lastIndexOf('@', caret - 1)
    if (at < 0 || (at && !/[\s\p{P}]/u.test(text[at - 1]))) return null
    const query = text.slice(at + 1, caret)
    return /^\s|\n/.test(query) || query.length > 40 ? null : { kind: '@', query, start: at, end: caret }
  }
  const lines = (id, kind, query) => {
    const l = from.items(id, kind, query)
    if (kind !== '/') return l
    const words = Rules.fold(query).split(' ').filter(Boolean)
    return l.filter((x) => words.every((w) => Rules.fold(x.name + ' ' + x.group).includes(w)))
  }
  /* What is typed decides the menu. True when it changed. */
  function track(e) {
    const hit = e.selectionStart === e.selectionEnd ? find(e.value, e.selectionStart) : null,
      was = M
    if (!hit) {
      shut = null
      if (M?.id === e.id) M = null
    } else if (shut !== e.id + hit.start && !(M?.id === e.id && M.kind === hit.kind && M.query === hit.query)) {
      const items = lines(e.id, hit.kind, hit.query)
      /* Words that fit nothing are just words. */
      if (!items.length && (hit.kind === '/' || /\s/.test(hit.query))) M = null
      else {
        const same = M?.id === e.id && M.kind === hit.kind
        M = { ...hit, id: e.id, items, at: 0, tall: same ? M.tall : 0 }
        S.pop = ''
      }
    } else if (M) M.end = hit.end
    return M !== was
  }
  function close(byHand) {
    if (!M) return
    const { id, start } = M,
      back = document.activeElement === finder()
    if (byHand && start >= 0) shut = id + start
    M = null
    if (back) box(id).focus({ preventScroll: true })
    render()
  }
  /* The plus opens everything there is to add or ask, with a search over it. */
  function open(id) {
    if (M?.id === id && M.kind === '+') return close()
    S.pop = ''
    shut = null
    M = { id, kind: '+', start: -1, end: -1, query: '', items: lines(id, '+', ''), at: 0, tall: 0 }
    render()
    /* On a touch screen the keyboard waits until the search is touched. */
    ;(matchMedia('(pointer: coarse)').matches ? box(id) : finder()).focus({ preventScroll: true })
  }
  function pick(n) {
    const { id, start, end, items } = M,
      text = from.text(id),
      before = text.slice(0, Math.max(0, start)),
      after = text.slice(Math.max(0, end))
    if (start >= 0) from.write(id, before + (/(^|\s)$/.test(before) ? after.replace(/^ /, '') : after))
    M = null
    render()
    const b = box(id)
    b.focus({ preventScroll: true })
    if (start >= 0) b.setSelectionRange(start, start)
    items[n].run()
  }
  /* The pointer and the arrow keys move one and the same highlight. */
  function point(n, scroll) {
    M.at = n
    for (const [i, e] of card(M.id).querySelectorAll('[role=option]').entries()) {
      e.setAttribute('aria-selected', i === n)
      if (i === n && scroll) e.scrollIntoView({ block: 'nearest' })
    }
    ;(finder() || box(M.id)).setAttribute('aria-activedescendant', `${M.id}-line-${n}`)
  }
  const points = () =>
    html`aria-controls="${M.id}-lines" aria-activedescendant="${M.items.length ? `${M.id}-line-${M.at}` : ''}"`
  const NAMES = { '+': 'Records, questions and actions', '/': 'Questions and actions', '@': 'Records' }
  const menu = () =>
    html`<div class="composer-menu" data-key="menu-${M.kind}">${M.kind === '+' ? html`<label class="searchbox"><span class="sr">Search for a record, a question or something to add</span>${icon('search')}<input type="search" id="${M.id}-find" value="${M.query}" placeholder="Search for a record, a question or something to add" autocomplete="off" role="combobox" aria-expanded="true" aria-autocomplete="list" ${points()}></label>` : ''}<div class="composer-lines" id="${M.id}-lines" role="listbox" aria-label="${NAMES[M.kind]}">${M.items.map((x, i) => html`${x.group !== M.items[i - 1]?.group ? html`<div class="composer-group" role="presentation" data-key="g-${x.group}">${x.group}</div>` : ''}<button type="button" role="option" tabindex="-1" id="${M.id}-line-${i}" data-do="composerpick" data-n="${i}" aria-selected="${i === M.at}">${x.face}<span class="composer-name" title="${x.name}">${x.name}</span>${x.note ? html`<small title="${x.note}">${x.note}</small>` : ''}</button>`)}${M.items.length ? '' : html`<p>Nothing by that name.</p>`}<div class="composer-more" role="presentation">${icon('down')}</div></div></div>`

  /* ---- The bar ---- */
  const SEND =
      'M8.3125 0.980183C8.66767 1.0531 8.97902 1.20418 9.2627 1.43233C9.48724 1.61297 9.73029 1.85793 9.97949 2.10714L14.707 6.83468L13.293 8.24874L9 3.95577V15.0417H7V3.95577L2.70703 8.24874L1.29297 6.83468L6.02051 2.10714C6.26971 1.85793 6.51277 1.61297 6.7373 1.43233C6.97662 1.23986 7.28445 1.04402 7.6875 0.980183C7.8973 0.947006 8.1031 0.95516 8.3125 0.980183Z',
    art = (inside) => html`<svg viewBox="0 0 16 16" aria-hidden="true">${inside}</svg>`
  /* `brief` is the hint for a narrow bar. `tools` stand beside the plus, `side` beside Send. The line break before the
     text is the one that HTML leaves out there, so that an empty first line of a question stays. */
  const bar = ({ id, form, hint, brief, tools, side, busy }) => {
    const text = from.text(id),
      on = M?.id === id
    return html`<form class="composer" data-form="${form}" data-key="composer-${id}"><div class="composer-card"><textarea id="${id}" rows="1" data-in="${id}" placeholder=" " aria-label="${hint}" aria-autocomplete="list" ${on && M.kind !== '+' ? points() : ''}>\n${text}</textarea><p class="composer-hint" aria-hidden="true"><span>${hint}</span><span>${brief}</span></p><div class="composer-row"><div class="composer-tools"><button type="button" class="composer-round" data-do="composermenu" data-tip="Add a record or pick a question" aria-label="Add a record or pick a question" aria-haspopup="listbox" aria-expanded="${on && M.kind === '+'}">${icon('plus')}</button>${tools}</div><div class="composer-trailing">${side}${
      busy
        ? html`<button type="button" class="composer-round send stop" data-key="stop" data-do="askstop" data-tip="Stop, or press Esc twice" aria-label="Stop">${art(html`<rect x="3" y="3" width="10" height="10" rx="3" />`)}</button>`
        : html`<button class="composer-round send" data-key="send" aria-label="Send" aria-disabled="${!text.trim()}">${art(html`<path d="${SEND}" />`)}</button>`
    }</div></div>${on ? menu() : ''}</div></form>`
  }

  App.composer = {
    ring: () => html`<i class="ring" aria-hidden="true"><span><i></i><i></i></span></i>`,
    shimmer: (words) => html`<span class="shimmer" data-key="say-${Kit.id(words)}">${words}<span data-text="${words}" aria-hidden="true"></span></span>`,
    /* {text(id), write(id, text), items(id, kind, query)}: an item is {group, name, note, face, run}.
       '+' finds its own lines; those of '/' are narrowed here. */
    use: (x) => (from = x),
    bar,
    track,
    openIn: (e) => M?.id === e.id,
    ready: (e) => e.form.querySelector('[data-key=send]')?.setAttribute('aria-disabled', !e.value.trim()),
  }
  App.on({
    composermenu: (e) => open(e.closest('form').querySelector('textarea').id),
    composerpick: (e) => pick(+e.dataset.n),
  })
  App.after(() => {
    if (M && (!box(M.id) || S.pop || S.dialog)) M = null
    for (const b of document.querySelectorAll('.composer textarea')) {
      b.style.height = 'auto'
      b.style.height = b.scrollHeight + 'px'
      b.onwheel = wheel
    }
    const e = document.querySelector('.composer-lines')
    if (!e || !M) return
    /* It opens to the side with its room, and keeps the height it opened with, whatever is typed. */
    const c = card(M.id).getBoundingClientRect(),
      pane = e.closest('.talk, .chat').getBoundingClientRect(),
      room = c.top - pane.top - AIR - (e.parentElement.offsetHeight - e.offsetHeight)
    if (!M.tall || M.tall > room) M.tall = fit(e, Math.min(TALLEST[M.kind], room))
    e.style.height = M.tall + 'px'
    e.classList.toggle('long', e.scrollHeight > e.clientHeight)
    const more = () => e.classList.toggle('end', e.scrollTop + e.clientHeight > e.scrollHeight - 4)
    e.onscroll = more
    more()
    e.querySelector('.composer-more').onclick = () => (e.scrollTop += e.clientHeight / 2)
  })
  /* The height for a menu in the room there is: all of it, or as many whole lines as fit with the arrow under them. */
  function fit(e, room) {
    e.classList.remove('long')
    e.style.height = 'auto'
    if (e.scrollHeight <= room) return e.scrollHeight
    e.classList.add('long')
    const arrow = e.querySelector('.composer-more').offsetHeight,
      ends = [...e.querySelectorAll('[role=option]')].map((l) => l.offsetTop + l.offsetHeight + arrow)
    return ends.findLast((n) => n <= room) || room
  }
  /* At its own top or end the bar hands the wheel to the conversation. */
  function wheel(e) {
    const b = e.currentTarget,
      log = b.closest('.talk, .chat').querySelector('.chatlog')
    if (!log || !e.deltaY) return
    if (e.deltaY < 0 ? b.scrollTop > 0 : b.scrollTop + b.clientHeight < b.scrollHeight - 1) return
    e.preventDefault()
    log.scrollTop += e.deltaY
  }
  addEventListener(
    'keydown',
    (e) => {
      if (!M || (e.target.id !== M.id && e.target !== finder()) || e.isComposing) return
      const n = M.items.length,
        step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (step && n) point((M.at + step + n) % n, true)
      else if (n && ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey))) pick(M.at)
      else if (e.key === 'Escape' || (e.key === 'Tab' && e.shiftKey)) close(true)
      else if (e.key !== 'Enter' || e.target.id === M.id) return // with nothing found, Enter in the search asks nothing
      e.preventDefault()
      e.stopImmediatePropagation()
    },
    true,
  )
  /* A press on the bar goes to its words, and its buttons leave the cursor where it is. */
  document.addEventListener('mousedown', (e) => {
    const c = e.target.closest?.('.composer-card')
    if (!c || e.button || e.target.closest('textarea, .pop, .composer-menu .searchbox')) return
    e.preventDefault()
    if (!e.target.closest('button, .composer-menu')) c.querySelector('textarea').focus({ preventScroll: true })
  })
  document.addEventListener('mousemove', (e) => {
    const l = M && e.target.closest?.('.composer-menu [role=option]')
    if (l && +l.dataset.n !== M.at) point(+l.dataset.n)
  })
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (M && !card(M.id)?.contains(e.target)) close(true)
    },
    true,
  )
  document.addEventListener('focusout', (e) => {
    if (M && (e.target.id === M.id || e.target === finder()) && e.relatedTarget && !card(M.id).contains(e.relatedTarget)) close(true)
  })
  /* Back to the words: the menu of the plus is done. */
  document.addEventListener('focusin', (e) => {
    if (M?.kind === '+' && e.target.id === M.id && !matchMedia('(pointer: coarse)').matches) close()
  })
  document.addEventListener('input', (e) => {
    if (!M || e.target !== finder()) return
    Object.assign(M, { query: e.target.value, items: lines(M.id, '+', e.target.value), at: 0 })
    render()
    document.querySelector('.composer-lines').scrollTop = 0
  })
  document.addEventListener('selectionchange', () => {
    const e = document.activeElement
    if (e?.matches?.('.composer textarea') && !(M?.start === -1) && track(e)) render()
  })
}
