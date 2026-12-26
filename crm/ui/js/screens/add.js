/* Add: one box for everything. Paste or drop anywhere, or press N. It reads what you gave it, fills in a form or a
   list to check, and saves. Kinds of record, fields and forms come from schema.json. */
{
  const { D, S, R, T, on, onInput, render, value } = App,
    { html, icon, plural } = Kit
  let turn = 0,
    timer
  /* What is still being read belongs to what was open before, so it is dropped with it. */
  const drop = () => {
    clearTimeout(timer)
    return ++turn
  }
  const blank = () => {
    drop()
    return {
      text: '',
      draft: null,
      rows: null,
      found: null,
      reading: '',
      done: null,
      more: false,
      over: false,
    }
  }
  let A = (S.add = blank())
  Form.at('add', () => A.draft)
  const today = () => Kit.today(),
    an = (w) => (/^[aeio]/.test(w) ? 'an ' : 'a ') + w
  const start = (type, more) => {
    const d = Form.start(type, more)
    d.changed = (n) => {
      if (n === T[type].title && type === 'question') resort(d)
    }
    return d
  }
  /* While a question is typed, its topic follows, until someone picks one. */
  function resort(d) {
    const g = R.readQuestions('Q: ' + (d.raw.Question || ''), [], today()).facts || {}
    for (const n of ['Topic', 'Question type']) if (!d.touched.includes(n)) d.raw[n] = g[n]?.value || ''
  }

  /* What a press asked for has come: it opens out. What typing makes is simply there. */
  const open = (s = '#dialog .under > :first-child', from) => Motion.unfold(document.querySelector(s), from)
  async function taken() {
    const reading = understand(),
      me = turn
    await reading
    if (me === turn) open()
  }

  App.openAdd = ({ type, raw = {}, text = '' } = {}) => {
    const d = A.draft,
      /* A form that was closed by accident and is asked for again, by the same button or for the same firm. */
      same =
        type && !A.done && d?.type === type && !d.record && (d.touched.length || d.sourceTouched || d.parent) &&
        Object.entries(raw).every(([n, v]) => d.raw[n] === v),
      keep = !type && !text && (A.text || d || A.rows) && !A.done
    if (!keep && !same) A = S.add = blank()
    if (type && !same) A.draft = start(type, { raw: { ...raw } })
    if (text) A.text = text
    App.show('add')
    if (text) taken()
    setTimeout(() => {
      const f = type && T[type].fields.find((f) => f.first && !raw[f.name])
      ;(type ? document.getElementById(Form.idOf('add', f?.name || '')) : document.getElementById('addbox'))?.focus()
    }, 0)
  }
  /* Rows of one kind, pasted or from a CSV file. */
  App.openImport = (type) => {
    A = S.add = blank()
    A.want = type
    App.show('add')
    setTimeout(() => document.getElementById('addbox')?.focus(), 0)
  }
  on({
    add: () => App.openAdd(),
    headings: () =>
      App.acts.copy({
        dataset: {
          text: T[A.want].fields.map((f) => f.name).join('\t'),
          say: 'Headings copied. Paste them into the first row of a sheet.',
        },
      }),
  })
  /* A saved program with blanks: its own posting is read again, and what it says about the blanks is put up for a yes. */
  on({
    readposting: async (e) => {
      const r = App.rec(e.dataset.id),
        url = r.values[T[r.type].link],
        blanks = T[r.type].fields.filter((f) => !r.values[f.name])
      A = S.add = blank()
      const me = turn
      A.reading = Kit.site(url)
      App.show('add')
      let page = {}
      try {
        page = await Data.read(url)
      } catch {}
      if (me !== turn) return
      A.reading = ''
      const facts = page.text
          ? R.read(
              [R.pageTitle(page.title, url), page.text].filter(Boolean).join('\n'),
              D.records,
              today(),
              D.records.find((x) => x.type === 'firm' && R.titleOf(x) === r.values.Firm),
            ).facts || {}
          : {},
        got = blanks.filter((f) => facts[f.name]?.value && !facts[f.name].problem)
      A.found = page.text ? { kind: 'page', url } : { unread: true }
      A.draft = start(r.type, {
        record: r.id,
        source: url,
        guessed: true,
        open: (got.length ? got : App.asks(r)).map((f) => f.name),
        raw: Object.fromEntries(got.map((f) => [f.name, Kit.written(facts[f.name].value)])),
        quotes: Object.fromEntries(got.map((f) => [f.name, facts[f.name].quote])),
      })
      if (page.text && !got.length)
        A.found = { badSource: 'The posting says nothing about these blanks. Fill in what you know.' }
      render()
      open()
    },
  })

  /* ---- Reading what was given ---- */
  function draftFrom(got) {
    const facts = got.facts || {},
      raw = {},
      quotes = {},
      open = [],
      t = T[got.type],
      r = got.record
    for (const [n, x] of Object.entries(facts)) {
      if (
        r &&
        (n === t.title ||
          R.fieldOf(got.type, n).fixed ||
          (!x.problem && R.equal(got.type, n, x.value, r.values[n])) ||
          (got.type === 'program' && ['Cycle', 'Region', 'Program type'].includes(n)))
      )
        continue
      raw[n] = Kit.written(x.value)
      quotes[n] = x.quote
      open.push(n)
    }
    const more = { raw, quotes, open, source: got.source || '' }
    if (r) {
      more.record = r.id
      if (!more.source && R.needsSource(got.type)) {
        more.source = r.values[t.link] || ''
        more.guessed = true
      }
    } else if (got.owner && t.parent) raw[t.parent] = R.titleOf(got.owner)
    if (!r && got.type === 'program' && got.source) raw['Application link'] = got.source
    if (!r && !got.owner && got.unsaved && t.parent) {
      const f = R.fieldOf(got.type, t.parent),
        h = got.source && R.host(got.source)
      raw[t.parent] = got.unsaved
      more.parent = {
        field: f.name,
        type: f.to,
        raw: { [T[f.to].title]: got.unsaved, ...(h && { 'Website domain': h.replace(/^(careers|jobs|apply)\./, '') }) },
      }
    }
    return start(got.type, more)
  }
  async function understand() {
    const me = drop()
    A.reading = ''
    A.rows = null
    A.draft = null
    A.done = null
    const got = (A.found = R.read(A.text, D.records, today()))
    if (got.kind === 'rows' && got.rows) A.rows = got
    else if (got.kind === 'link' && !got.record) {
      if (Data.can.read && !D.readOnly) {
        A.reading = Kit.site(got.url)
        render()
        let page = {}
        try {
          page = await Data.read(got.url)
        } catch {
          page = { unread: true }
        }
        if (me !== turn) return
        A.reading = ''
        const read =
          page.text &&
          R.read(
            [R.pageTitle(page.title, got.url), page.text].filter(Boolean).join('\n'),
            D.records,
            today(),
            got.owner,
          )
        if (read?.type && read.kind === 'text') {
          A.found = { ...read, kind: 'page', url: got.url }
          A.draft = draftFrom({ ...read, source: got.url })
        } else {
          A.found = { ...got, unread: true }
          A.draft = draftFrom({ type: got.type, owner: got.owner, source: got.url })
        }
      } else A.draft = draftFrom({ type: got.type, owner: got.owner, source: got.url })
    } else if (
      got.kind === 'text' &&
      got.type &&
      !got.maybe?.length &&
      (Object.keys(got.facts).length || !got.record)
    ) {
      A.draft = draftFrom(got)
      // A link to material on its own: its page says what it is called better than its address does.
      const url = got.type === 'material' && !/\s/.test(A.text.trim()) && got.facts.Link?.value
      if (url && Data.can.read && !D.readOnly) {
        A.reading = Kit.site(url)
        render()
        let page = {}
        try {
          page = await Data.read(url)
        } catch {}
        if (me !== turn) return
        A.reading = ''
        const title = R.pageTitle(page.title, url)
        if (title) A.draft = draftFrom({ ...got, facts: { ...R.readMaterial(title + '\n' + url, url, D.records) } })
      }
    }
    render()
  }
  onInput({
    addbox: (e) => {
      A.text = e.value
      clearTimeout(timer)
      timer = setTimeout(understand, 300)
    },
  })

  /* ---- Files: text and sheets are read, anything else becomes material ---- */
  async function files(list) {
    const l = [...list].slice(0, 50)
    if (!l.length) return
    const text = l.filter((f) => /\.(txt|md|csv|tsv)$/i.test(f.name) && f.size < 2e6),
      other = l.filter((f) => !text.includes(f))
    A = S.add = blank()
    App.show('add')
    S.files ||= new Map()
    if (text.length && !other.length) {
      const me = turn,
        words = await Promise.all(text.map((f) => f.text()))
      if (me !== turn) return
      A.text = words.join('\n')
      return taken()
    }
    l.forEach((f) => S.files.set(f.name, f))
    const rows = l.map((f) => R.fileRow(f.name, D.records, today()))
    if (rows.length === 1) A.draft = start('material', { raw: { ...rows[0].given } })
    else
      A.rows = {
        type: 'material',
        map: ['Title', 'Kind', 'File', 'Topic', 'Firm'],
        left: [],
        more: list.length - l.length,
        rows,
      }
    render()
    open()
  }
  onInput({
    addfiles: (e) => {
      files(e.files)
      return false
    },
  })
  let over = 0
  const has = (e) => [...(e.dataTransfer?.types || [])].includes('Files'),
    veil = (on) => document.body.classList.toggle('dropping', on)
  addEventListener('dragenter', (e) => {
    if (has(e)) {
      over++
      veil(true)
    }
  })
  addEventListener('dragleave', (e) => {
    if (has(e) && --over <= 0) {
      over = 0
      veil(false)
    }
  })
  addEventListener('dragover', (e) => {
    if (has(e)) e.preventDefault()
  })
  addEventListener('drop', (e) => {
    if (!has(e)) return
    e.preventDefault()
    over = 0
    veil(false)
    if (!D.readOnly) files(e.dataTransfer.files)
  })
  document.addEventListener('paste', (e) => {
    const c = e.clipboardData,
      typing = e.target.matches?.('input,textarea,[contenteditable]')
    if (D.readOnly || !c) return
    if (c.files.length && (!typing || e.target.id === 'addbox')) {
      e.preventDefault()
      return files(c.files)
    }
    if (typing || S.dialog) return
    const text = c.getData('text/plain').trim()
    if (text.length > 3) {
      e.preventDefault()
      App.openAdd({ text })
    }
  })

  /* ---- One record ---- */
  function twin(J) {
    if (!J.twin) return ''
    const r = J.twin.record
    return html`<div class="notice"><span><b>${J.twin.sure ? 'Already saved' : 'Is it this one?'}</b> ${R.nameOf(r)}. ${J.twin.why}</span><button class="btn" data-do="usetwin" data-id="${r.id}">${J.twin.sure ? 'Open that one' : 'Yes, that one'}</button></div>`
  }
  function single(d) {
    const J = Form.judge(d),
      t = T[d.type],
      r = d.record && App.rec(d.record),
      open = t.fields.filter((f) => d.open.includes(f.name)),
      rest = t.fields.filter((f) => !d.open.includes(f.name) && !(r && (f.fixed || f.name === t.title))),
      found = A.found || {}
    const why =
      found.kind === 'page'
        ? html`Filled in from <a href="${found.url}" target="_blank" rel="noopener noreferrer">${Kit.site(found.url)}</a>. Check it, then save.`
        : found.unread
          ? 'That page could not be read. Fill in what it says, or paste its text above.'
          : found.badSource || ''
    const types = html`<div class="checks kindlist">${Object.entries(T).map(([k, x]) => html`<button class="line ${k === d.type ? 'on' : ''}" data-do="astype" data-type="${k}">${icon(App.iconOf(k))}${x.one[0].toUpperCase() + x.one.slice(1)}</button>`)}</div>`
    const n = r ? J.changes.length : 1
    return html`<section class="draft" data-key="draft"><header><h3>${r ? html`Change <a href="#${r.id}" data-do="open" data-id="${r.id}">${R.nameOf(r)}</a>` : html`New ${App.menu('astypes', html`<b>${t.one}</b>${icon('down')}`, types, { label: `New ${t.one}. Change what this is` })}`}</h3></header>
      ${why ? html`<p class="hint">${why}</p>` : ''}${twin(J)}
      <div class="fields">${open.map((f) => (d.parent?.field === f.name ? html`<section class="nest" data-key="nest"><header><h4>New ${T[d.parent.type].one}, saved together with this</h4><button class="btn quiet" data-do="noparent" data-d="add">Pick a saved one</button></header><div class="fields">${T[d.parent.type].fields.filter((x) => x.first).map((x) => Form.field('add', d, x, J, { parent: true }))}</div></section>` : Form.field('add', d, f, J)))}${R.needsSource(d.type) ? Form.source('add', d, J) : ''}</div>
      ${rest.length ? html`<div class="morefields"><span>More</span>${rest.map((f) => html`<button class="btn" data-do="openfield" data-f="${f.name}">${icon('plus')}${R.label(f)}</button>`)}</div>` : ''}</section>
      <footer class="savebar"><p>${r && !n ? 'Nothing changed yet.' : J.waits ? 'Someone checks it in Updates first.' : 'Saved at once. You can undo it.'}</p><button class="btn main" data-do="saveadd" aria-disabled="${r ? !n : false}" ${S.busy ? html`aria-busy="true"` : ''}>${J.waits ? 'Send to Updates' : r ? `Save ${plural(n, 'change')}` : d.parent ? 'Save both' : `Save ${t.one}`}<kbd>${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} ↵</kbd></button></footer>`
  }
  function saveOne() {
    const d = A.draft,
      J = Form.judge(d)
    d.tried = true
    if (d.record && !J.changes.length && !Object.keys(J.problems).length) return
    if (Object.keys(J.problems).length) {
      render()
      return Form.focusProblem('add', J)
    }
    if (J.twin?.sure) return render()
    const t = T[d.type],
      title = d.record ? R.nameOf(App.rec(d.record)) : J.out[t.title],
      keep = Object.fromEntries(
        t.fields
          .filter(
            (f) =>
              f.kind === 'ref' ||
              (['Cycle', 'Region', 'Status', 'Round', 'Topic'].includes(f.name) && d.type !== 'club'),
          )
          .filter((f) => f.name !== 'Program' && J.out[f.name] && !(d.type === 'question' && f.name === 'Topic'))
          .map((f) => [f.name, J.out[f.name]]),
      )
    App.save(
      async () => Data.add(await Form.upload(Form.toItems(d, J)), { approve: !J.waits }),
      (results) => {
        const main = results.at(-1),
          no = results.find((r) => r.result === 'refused')
        if (no) {
          /* Part of it was saved. The rest stays in the form, with the reason. */
          const ids = results.flatMap((r) => r.changes || [])
          if (d.parent && results[0] !== no) {
            d.raw[d.parent.field] = J.out[d.parent.field] // the firm or university is saved by now, so it is picked
            d.parent = null
          }
          return App.toast(`Not all of it was saved. ${no.why}`, ids.length ? 'Undo' : '', () => App.undo(ids, 'Undone.'))
        }
        if (A.draft !== d) {
          // Another form was started while this one was being saved: that one stays, and the message says what became of the first.
          const ids = results.flatMap((r) => r.changes || [])
          return App.toast(`${title}: ${main?.result === 'waiting' ? 'sent to Updates' : 'saved'}`, ids.length ? 'Undo' : '', () => App.undo(ids, 'Undone.'))
        }
        A = S.add = {
          ...blank(),
          done: {
            title,
            type: d.type,
            keep: d.record ? null : keep,
            results,
            record: results
              .map((x) => x.record)
              .filter(Boolean)
              .at(-1),
            waits: main?.result === 'waiting',
            known: results.every((x) => x.result === 'known') && main?.why,
          },
        }
        setTimeout(() => document.getElementById('addagain')?.focus(), 0)
      },
    )
  }

  /* ---- Many at once: a list of questions, rows from a sheet, or several files ---- */
  const STATE = {
    new: ['New', 'open'],
    change: ['Adds to a saved one', 'soon'],
    fix: ['Fix', 'bad'],
    same: ['Already saved', 'shut'],
  }
  const live = () => A.rows.rows.filter((r) => !r.gone),
    rejudge = (i, more) => {
      const r = A.rows.rows[i],
        n = { given: more ? { ...r.given, ...more } : r.given, source: r.source, guessed: r.guessed }
      A.rows.rows[i] = { ...R.judgeRow(A.rows.type, n, D.records, today()), guessed: r.guessed, shown: r.shown }
    }
  /* The rows are judged again once the saved records are others: after a save, an undo, or someone else's change. When all of
     the last save was undone, here or in Updates, its rows are back in the list. */
  const fresh = (m) => {
    if ((m.seen ??= D.records) === D.records) return
    m.seen = D.records
    if (m.saved) {
      const ids = new Set(m.saved.ids),
        back = D.activity.filter((a) => a.undone && ids.has(a.id)).length
      if (back === ids.size) for (const i of m.saved.rows) m.rows[i].gone = false
      if (back) m.saved = null
    }
    m.rows.forEach((r, i) => {
      if (r.gone) return
      rejudge(i)
      m.rows[i].refused = r.refused
    })
  }
  /* A long sheet is drawn in parts. A row that needs the person is always drawn, and one that was drawn stays. */
  const PART = 200,
    needs = (r) => r.state === 'fix' || r.refused || r.near,
    hidden = () => live().filter((r) => !r.shown)
  /* The server takes 2,000 items and 5 MB in one call. A row that changes a saved record is an item for each cell. */
  const ITEMS = 2000,
    BYTES = 4.8e6, // a little less, for what stands around the items
    itemsOf = (r, records, at) =>
      R.items(
        {
          type: A.rows.type,
          record: r.record?.id,
          values: r.record ? Object.fromEntries(r.changes.map((n) => [n, r.values[n]])) : r.values,
          source: r.source,
        },
        records,
        S.me,
        at,
      ),
    sizeOf = (r) => {
      if (r.size) return r.size // a row that is changed is made anew
      const l = itemsOf(r, [r.record], new Date().toISOString())
      return (r.size = [l.length, new TextEncoder().encode(JSON.stringify(l)).length])
    }
  /* The rows that can be saved, and how many of them, from the top, one save takes. A row is never split. */
  function ready() {
    const rows = live().filter((r) => ['new', 'change'].includes(r.state))
    let items = 0,
      bytes = 0
    const over = rows.findIndex((r) => {
      const [n, b] = sizeOf(r)
      return (items += n) > ITEMS || (bytes += b) > BYTES
    })
    return over < 0 ? [rows, []] : [rows.slice(0, over || 1), rows.slice(over || 1)]
  }
  const count = (n) => n.toLocaleString('en-US'),
    unread = (m) =>
      m.sheet
        ? `Only the first ${count(m.rows.length)} rows were read, down to “${m.rows.at(-1).given[T[m.type].title] || 'No name'}”. Paste the other ${count(m.more)} next, with the line of headings above them.`
        : `Only the first ${m.rows.length} were read. Add the other ${m.more} next.`
  function cell(r, i, n) {
    const f = R.fieldOf(A.rows.type, n),
      p = r.problems[n],
      v = r.given[n] || '',
      id = `cell-${i}-${Kit.id(n)}`,
      label = html`<label for="${id}">${R.label(f)}</label>`
    if (f.kind === 'list') {
      const now = r.values[n],
        ok = !!now && !p,
        l = R.schema.lists[f.list]
      return html`<span class="cell ${p ? 'bad' : ''}">${label}<select id="${id}" data-in="cell" data-i="${i}" data-f="${n}" aria-invalid="${!!p}"><option value="">${p ? 'Choose' : 'Not set'}</option>${(ok && !l.includes(now) ? [now, ...l] : l).map((w) => html`<option value="${w}" ${ok && w === now ? html`selected` : ''}>${f.many ? R.parts(f, w).join(', ') : w}</option>`)}</select>${p ? html`<small class="bad">${v ? `“${v}” is not one of the choices` : p}</small>` : ''}</span>`
    }
    if (p || f.kind !== 'long')
      return html`<span class="cell ${p ? 'bad' : ''}">${label}<input id="${id}" type="text" data-in="cell" data-i="${i}" data-f="${n}" value="${v}" aria-invalid="${!!p}" autocomplete="off">${p ? html`<small class="bad">${p}</small>` : ''}</span>`
    return html`<span class="cell wide">${label}<textarea id="${id}" rows="${Math.min(6, Math.max(2, v.split('\n').length))}" data-in="cell" data-i="${i}" data-f="${n}" placeholder="${n === 'Good answer' ? 'What a strong answer covers. You can add it later.' : ''}">${v}</textarea></span>`
  }
  const tally = () => {
    const n = (s) => live().filter((r) => r.state === s).length
    return html`<h3>${[n('new') && `${count(n('new'))} new`, n('change') && `${count(n('change'))} to add to`, n('fix') && `${count(n('fix'))} to fix`, n('same') && `${count(n('same'))} already saved`].filter(Boolean).join(', ') || 'No rows left'}</h3>${A.rows.saved ? html`<button class="btn quiet" data-do="undorows" aria-disabled="${!!S.busy}">${icon('undo')}Undo the last save</button>` : ''}`
  }
  const inRow = (m, r, i) => {
    const t = T[m.type]
    return html`<header><span class="pill ${STATE[r.state][1]}">${STATE[r.state][0]}</span><b>${r.values[t.title] || 'No name yet'}</b><button class="iconbtn" data-do="droprow" data-i="${i}" aria-label="Take out row ${i + 1}">${icon('close')}</button></header>
        ${r.refused ? html`<p class="bad" role="alert">Not saved. ${r.refused}</p>` : ''}${r.state === 'same' ? '' : r.record ? html`<p class="hint">Adds ${r.changes.map((c) => html`<b>${R.label(R.fieldOf(m.type, c))}</b>`).map((x, j) => html`${j ? ', ' : ''}${x}`)} to the one that is saved.</p>` : r.near ? html`<p class="hint">Close to one that is saved: ${R.nameOf(r.near)}. Take this out if it is the same.</p>` : ''}
        ${r.state === 'same' ? '' : html`<div class="cells">${m.map.filter((c) => c !== t.title || r.problems[c]).map((c) => cell(r, i, c))}</div>`}`
  }
  const saveBar = (m) => {
    const t = T[m.type],
      fix = live().filter((r) => r.state === 'fix').length,
      [go, later] = ready(),
      left = R.needsSource(m.type) ? go.filter((r) => !r.source).length : 0
    return html`<p>${fix ? `${plural(fix, 'row')} to fix ${fix === 1 ? 'stays' : 'stay'} here. ` : ''}${later.length ? `That is more than one save takes. The first ${count(go.length)} go now, and the other ${count(later.length)} stay here for the next. ` : ''}${!go.length ? '' : App.may('save') ? `Saved at once. You can undo it.${left ? ` ${plural(left, 'row has', 'rows have')} no public page yet.` : ''}` : 'Someone checks them in Updates first.'}</p><button class="btn main" data-do="saverows" aria-disabled="${!go.length}" ${S.busy ? html`aria-busy="true"` : ''}>Save ${plural(go.length, t.one, R.many(t))}</button>`
  }
  function many(m) {
    const t = T[m.type],
      all = t.fields.filter(
        (f) =>
          (f.kind === 'list' &&
            ['Topic', 'Round', 'Difficulty', 'Kind', 'Cycle', 'Region', 'Status', 'Type'].includes(f.name)) ||
          (f.kind === 'ref' && ['firm', 'school'].includes(f.to)),
      )
    fresh(m)
    live().forEach((r, i) => (r.shown ||= i < PART || !!needs(r)))
    const rest = hidden()
    return html`<section class="many" data-key="many"><header>${tally()}</header>
      <div class="forall"><span>For all of them</span>${all.map(
        (f) =>
          html`<label class="sr" for="all-${Kit.id(f.name)}">${R.label(f)}</label><select id="all-${Kit.id(f.name)}" data-in="forall" data-f="${f.name}"><option value="">${R.label(f)}</option>${(f.kind ===
          'ref'
            ? D.records
                .filter((r) => r.type === f.to)
                .map(R.titleOf)
                .sort()
            : R.schema.lists[f.list]
          ).map((w) => html`<option value="${w}">${w}</option>`)}</select>`,
      )}</div>
      ${m.left.length ? html`<p class="hint">Left out, because there is no field for ${m.left.length > 1 ? 'them' : 'it'}: ${m.left.join(', ')}</p>` : ''}${m.more > 0 ? html`<p class="hint">${unread(m)}</p>` : ''}
      <ol class="many-rows">${m.rows.map((r, i) =>
        r.gone
          ? ''
          : r.shown
            ? html`<li data-key="many-${i}" class="${r.state}">${inRow(m, r, i)}</li>`
            : r === rest[0] // where the first one that is not drawn would be, so that nothing above it moves
              ? html`<li data-key="many-rest"><button class="btn quiet" data-do="morerows">Show ${Math.min(PART, rest.length)} more of ${count(rest.length)}</button><span class="hint">None of these needs a fix. They are saved with the others.</span></li>`
              : '',
      )}</ol></section>
      <footer class="savebar">${saveBar(m)}</footer>`
  }
  /* A change to one row draws that row and the counts, not the whole list: that takes too long to type in. */
  function drawRow(i) {
    const $ = (s) => document.querySelector('#dialog ' + s),
      li = $(`[data-key="many-${i}"]`),
      r = A.rows.rows[i]
    if (r.gone) {
      const next = li.nextElementSibling || li.previousElementSibling
      li.remove()
      ;(next?.querySelector('button') || $('#addbox')).focus()
    } else {
      li.className = r.state
      Kit.draw(li, inRow(A.rows, r, i))
    }
    Kit.draw($('.many > header'), tally())
    Kit.draw($('.savebar'), saveBar(A.rows))
  }
  function saveMany() {
    const m = A.rows,
      [go, later] = ready()
    if (!go.length) return
    const at = new Date().toISOString(),
      t = T[m.type],
      place = new Map(m.rows.map((r, i) => [r, i])) // a row that is changed meanwhile is made anew, in the same place
    const of = new Map(), // the row each item is from
      items = go.flatMap((r) => {
        const l = itemsOf(r, D.records, at)
        for (const x of l) of.set(x.id, r)
        return l
      })
    App.save(
      async () => Data.add(await Form.upload(items), { approve: true }),
      (results) => {
        const no = new Map(results.filter((r) => r.result === 'refused').map((r) => [of.get(r.id), r.why])),
          told = new Set(results.filter((r) => r.result !== 'known').map((r) => of.get(r.id))),
          known = go.filter((r) => !told.has(r)).length,
          off = [], // the places of the rows this save takes off the list
          here = A.rows === m // or another form was started while these were being saved: that one stays
        let more = 0,
          waits = 0
        if (here) {
          fresh(m)
          for (const r of go) {
            const i = place.get(r),
              now = m.rows[i]
            if (now.gone) continue
            now.refused = no.get(r)
            // It was changed while it was being saved, and that is not saved yet.
            if (no.has(r) || (now.given !== r.given && now.state !== 'same')) continue
            // Two rows for one record: the first was saved, and what only the second says is a change to it now.
            if (!told.has(r)) {
              if (now.state === 'change') {
                more++
                continue
              }
              if (now.state === 'new') waits++
            }
            now.gone = true
            off.push(i)
          }
        }
        const kept = !here || live().some((r) => r.state !== 'same'),
          ok = results.filter((r) => r.result === 'saved'),
          wait = new Set(results.filter((r) => r.result === 'waiting').map((r) => of.get(r.id))).size,
          ids = ok.flatMap((r) => r.changes || []),
          say =
            [
              ok.length && `${plural(go.length - no.size - wait - known, t.one, R.many(t))} saved`,
              known > more + waits && `${count(known - more - waits)} already saved`,
              more && `${count(more)} left that ${more === 1 ? 'says' : 'say'} more of one that is saved`,
              waits && `${count(waits)} already in Updates`,
              wait && `${wait} sent to Updates`,
              no.size && `${no.size} not saved`,
              later.length && `${count(later.length)} left for the next save`,
            ]
              .filter(Boolean)
              .join(', ')
        m.saved = ids.length ? { ids, rows: off } : null
        if (kept) App.toast(say, ids.length ? 'Undo' : '', () => App.undo(ids, 'Undone.'))
        else A = S.add = { ...blank(), done: { title: say, type: m.type, many: true, more: m.more > 0 && unread(m), results, waits: !!wait && !ok.length, known: !ok.length && !wait && 'Nothing was added.' } }
      },
    )
  }
  function finished(d) {
    const ids = d.results.flatMap((r) => r.changes || []),
      t = T[d.type],
      place = d.keep && (d.keep.Firm || d.keep.School)
    return html`<section class="done" role="status" data-key="done"><span class="tick">${icon(d.known ? 'copy' : 'check')}</span><h3>${d.title}</h3><p>${d.known || (d.waits ? 'In Updates, waiting for someone to check it.' : 'Saved on this computer.')}</p>${d.more ? html`<p class="hint">${d.more}</p>` : ''}
      <div class="acts mid"><button class="btn main" id="addagain" data-do="again">${icon('plus')}Add ${d.many || !d.keep ? 'something else' : `another ${t.one === 'material' ? 'piece of material' : t.one}${place ? ` for ${place}` : ''}`}</button>${d.record ? html`<a class="btn" href="#${d.record}" data-do="open" data-id="${d.record}">Open it</a>` : d.many ? html`<a class="btn" href="#${t.many}">See ${t.many}</a>` : ''}${ids.length ? html`<button class="btn quiet" data-do="undoadd" data-ids="${ids.join(' ')}">${icon('undo')}Undo</button>` : ''}</div></section>`
  }

  /* ---- The dialog ---- */
  function under() {
    if (A.done) return finished(A.done)
    if (A.reading) return html`<p class="steps live" role="status">Reading ${A.reading}</p>`
    if (A.rows) return many(A.rows)
    if (A.draft) return single(A.draft)
    const f = A.found
    if (A.text.trim() && f) {
      if (f.problem) return html`<p class="bad" role="alert">${f.problem}</p>`
      if (f.kind === 'link' && f.record)
        return html`<section class="pickone"><h3>That link is already saved</h3><ul class="rows boxed">${App.row(f.record)}</ul></section>`
      if (f.maybe?.length)
        return html`<section class="pickone"><h3>Which program?</h3><ul class="rows boxed">${f.maybe.map((r) => html`<li><button class="row" data-do="maybe" data-id="${r.id}"><span class="grow"><b>${R.titleOf(r)}</b><small>${r.values.Firm}, ${r.values.Status}</small></span></button></li>`)}<li><button class="row" data-do="maybe" data-id=""><span class="grow"><b>One that is not here yet</b></span></button></li></ul></section>`
      if (f.kind === 'text') {
        const l = [...new Set([f.record, ...(f.matches || R.search(A.text, D.records))].filter(Boolean))]
        return html`${l.length ? html`<section class="pickone"><h3>Change one that is saved</h3><ul class="rows boxed">${l.map((r) => App.row(r))}</ul></section>` : ''}<section class="pickone"><h3>Or add “${A.text.trim().slice(0, 60)}” as new</h3>${kinds()}</section>`
      }
    }
    if (A.want)
      return html`<section class="pickone"><h3>Which columns it reads</h3><p class="hint">Any of these, in any order: ${T[A.want].fields.map((f) => R.label(f)).join(', ')}. You check every row before it is saved.</p><div class="acts"><button class="btn" data-do="headings">${icon('copy')}Copy the headings</button></div></section>`
    return html`${Data.preview ? html`<section class="pickone"><h3>Try one</h3><div class="quick">${SAMPLE.tries.map(([n], i) => html`<button class="btn" data-do="tryone" data-i="${i}">${n}</button>`)}</div></section>` : ''}<section class="pickone"><h3>Or start with an empty form</h3>${kinds()}</section>`
  }
  const kinds = () =>
    html`<div class="kinds">${Object.entries(T).map(([k, t]) => html`<button data-do="blankform" data-type="${k}">${icon(App.iconOf(k))}<b>${t.one[0].toUpperCase() + t.one.slice(1)}</b></button>`)}</div>`
  App.dialogs.add = {
    label: 'Add',
    draw: () => html`<div class="sheet"><header class="bar"><h2 tabindex="-1">${A.want ? `Import ${R.many(T[A.want])}` : 'Add'}</h2><button class="iconbtn" data-do="close" aria-label="Close">${icon('close')}</button></header>
      ${A.done || (A.draft && !A.text && !A.found) ? '' : html`<div class="giver"><label class="sr" for="addbox">Paste or type anything</label><textarea id="addbox" data-in="addbox" rows="${A.draft || A.rows ? 2 : 4}" placeholder="${A.want ? `Copy the rows in your sheet, headings included, and paste them here` : 'Paste a link, a job posting, interview questions or rows from a sheet. Or type a sentence.'}">${A.text}</textarea><div><label class="btn">${icon('file')}Choose files<input type="file" class="sr" multiple data-in="addfiles" id="addfiles"></label><span class="hint">You can also drop files, or paste, anywhere in the CRM.</span>${A.text ? html`<button class="btn quiet" data-do="clearadd">Clear</button>` : ''}</div></div>`}
      <div class="under">${under()}</div></div>`,
    close: () => {
      if (A.done) A = S.add = blank()
    },
  }
  onInput({
    cell: (e) => {
      rejudge(+e.dataset.i, { [e.dataset.f]: e.value })
      drawRow(+e.dataset.i)
      return false
    },
    forall: (e) => {
      const v = e.value,
        n = e.dataset.f
      if (!v) return
      A.rows.rows.forEach((r, i) => {
        if (!r.gone && r.state !== 'same') rejudge(i, { [n]: v })
      })
      if (!A.rows.map.includes(n)) A.rows.map.push(n)
      e.value = ''
      App.toast(`${n} set to ${v} on all of them`)
    },
  })
  on({
    saveadd: saveOne,
    saverows: saveMany,
    clearadd: () => {
      A = S.add = blank()
      render()
      document.getElementById('addbox').focus()
    },
    tryone: (e) => {
      A.text = SAMPLE.tries[+e.dataset.i][1]
      taken()
    },
    blankform: (e) => {
      const type = e.dataset.type,
        from = e.getBoundingClientRect(),
        title = A.text.trim()
      drop()
      A.found = null
      A.draft = start(type, { raw: title && title.length < 200 ? { [T[type].title]: title } : {} })
      A.text = ''
      App.redraw(document.getElementById('dialog'))
      open('#dialog .draft', from)
      document.getElementById(Form.idOf('add', T[type].fields[0].name))?.focus()
    },
    astype: (e) => {
      const was = A.draft,
        type = e.dataset.type,
        raw = {}
      for (const f of T[type].fields) {
        const v = was.raw[f.name]
        if (v && !(f.kind === 'list' && R.check(type, f.name, v, today()).problem)) raw[f.name] = v
      }
      const t0 = T[was.type].title,
        t1 = T[type].title,
        l = was.source || was.raw[T[was.type].link]
      if (was.raw[t0] && !raw[t1]) raw[t1] = was.raw[t0]
      if (l && !raw[T[type].link] && T[type].link) raw[T[type].link] = l
      S.pop = ''
      A.draft = start(type, { raw, source: was.source })
      App.redraw(document.getElementById('dialog'))
      open('#dialog .draft .fields')
      document.getElementById('astypes')?.focus()
    },
    openfield: (e) => {
      const n = e.dataset.f
      A.draft.open.push(n)
      if (A.draft.record) A.draft.raw[n] ??= App.rec(A.draft.record).values[n] || ''
      App.redraw(document.getElementById('dialog'))
      const i = document.getElementById(Form.idOf('add', n))
      Motion.unfold(i?.closest('.field'))
      ;(i?.matches('.pick') ? i.querySelector('input') : i)?.focus()
    },
    usetwin: (e) => {
      const r = App.rec(e.dataset.id),
        J = Form.judge(A.draft),
        d = A.draft,
        open = Object.keys(J.out).filter(
          (n) =>
            n !== T[d.type].title &&
            !R.fieldOf(d.type, n).fixed &&
            !R.equal(d.type, n, J.out[n], r.values[n]) &&
            (R.needsSource(d.type) || !r.values[n]),
        )
      if (!open.length) {
        App.hide()
        return App.openRecord(r.id)
      }
      A.draft = start(d.type, {
        record: r.id,
        open,
        raw: Object.fromEntries(open.map((n) => [n, J.out[n]])),
        source: J.source,
        quotes: d.quotes,
      })
      render()
    },
    maybe: (e) => {
      const from = e.getBoundingClientRect()
      A.draft = draftFrom({ ...A.found, record: e.dataset.id ? App.rec(e.dataset.id) : null })
      A.found = { ...A.found, maybe: null }
      if (A.draft.record && !A.draft.open.length) {
        const id = A.draft.record
        App.hide()
        return App.openRecord(id)
      }
      render()
      open('#dialog .draft', from)
    },
    droprow: (e) => {
      A.rows.rows[+e.dataset.i].gone = true
      drawRow(+e.dataset.i)
    },
    morerows: () => {
      const rest = hidden(),
        i = A.rows.rows.indexOf(rest[0])
      for (const r of rest.slice(0, PART)) r.shown = true
      App.dialog()
      if (rest.length > PART) return
      // The button that was pressed is gone. The row itself, not its button: one more press of Enter would take it out.
      const li = document.querySelector(`[data-key="many-${i}"]`)
      li.tabIndex = -1
      li.focus()
    },
    undorows: () => App.undo(A.rows.saved.ids, 'Undone. The rows are back in the list.'),
    again: () => {
      const d = A.done
      A = S.add = blank()
      if (d.keep) A.draft = start(d.type, { raw: { ...d.keep } })
      render()
      if (d.keep) open('#dialog .draft')
      document
        .getElementById(d.keep ? Form.idOf('add', T[d.type].fields.find((f) => !d.keep[f.name]).name) : 'addbox')
        ?.focus()
    },
    undoadd: async (e) => {
      if (!(await App.undo(e.dataset.ids.split(' '), 'Undone. Nothing was kept.'))) return
      A = S.add = blank()
      render()
    },
  })
  App.keys.push((e) => {
    if (S.dialog === 'add' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      if (A.rows) saveMany()
      else if (A.draft) saveOne()
      return true
    }
  })
}
