/* People: who may sign in to the shared CRM, and what each may do. Only an owner sees it. */
{
  const { D, S, on, onInput, screen, render, toast } = App,
    { html, icon } = Kit,
    P = (S.people = { list: null, me: '', d: { role: 'editor' }, sure: '' })
  const MAY = {
    adder: ['Add', 'What they add waits in Updates until someone saves it.'],
    editor: ['Add and save', 'They also approve, change and undo.'],
    owner: ['Everything', 'They also choose the people and the fields.'],
  }
  const ask = async (change) => {
    try {
      const r = await Data.people(change)
      P.list = r.people
      P.me = r.me
      return true
    } catch (e) {
      toast(e.message)
      P.list ||= []
    } finally {
      render()
    }
  }
  const pick = (id, now, extra) =>
    html`<select id="${id}" ${extra}>${Object.entries(MAY).map(([k, [n]]) => html`<option value="${k}" ${k === now ? html`selected` : ''}>${n}</option>`)}</select>`
  const row = (p) =>
    html`<li data-key="pp-${p.id}"><div class="row"><span class="grow"><b>${p.by}</b><small>${p.email}${p.been ? '' : ', has not signed in yet'}</small></span>${p.id === P.me ? html`<span class="end">You</span>` : html`<label class="sr" for="r-${p.id}">What ${p.by} may do</label><span class="end">${pick('r-' + p.id, p.role, html`data-in="role" data-id="${p.id}"`)}</span><button class="btn ${P.sure === p.id ? 'main' : ''}" data-do="pgone" data-id="${p.id}">${P.sure === p.id ? 'Take off now' : 'Take off'}<span class="sr"> ${p.by}</span></button>`}</div></li>`
  screen(
    'people',
    () => html`${App.head({ mark: icon('people'), title: 'People' })}<div class="page people"><p class="sub intro">Who may sign in. Everyone uses their work account, and every change is signed with their letters.</p>${P.list ? html`<ul class="rows boxed">${P.list.map(row)}</ul>` : html`<p class="blank">Loading</p>`}
    <form class="draft newfield" data-form="person"><h2>Add someone</h2><div class="field"><label class="name" for="p-email">Work email</label><input id="p-email" type="email" data-in="p" data-k="email" value="${P.d.email || ''}" autocomplete="off"></div><div class="field"><label class="name" for="p-by">Letters they sign with</label><input id="p-by" class="short" type="text" data-in="p" data-k="by" value="${P.d.by || ''}" maxlength="4" autocomplete="off"></div>
      <div class="field"><label class="name" for="p-role">They may</label><div>${pick('p-role', P.d.role, html`data-in="p" data-k="role"`)}<p class="say">${MAY[P.d.role][1]}</p></div></div><div class="acts end"><button class="btn main">Add</button></div></form></div>`,
    {
      enter: () => {
        P.sure = ''
        if (D.me) ask()
      },
    },
  )
  onInput({
    p: (e) => {
      P.d[e.dataset.k] = e.value
      return e.dataset.k === 'role'
    },
    role: async (e) => {
      const by = P.list.find((p) => p.id === e.dataset.id).by
      if (await ask({ id: e.dataset.id, role: e.value }))
        toast(`${by}: ${MAY[P.list.find((p) => p.id === e.dataset.id).role][0]}`)
    },
  })
  on({
    pgone: async (e) => {
      const id = e.dataset.id,
        by = P.list.find((p) => p.id === id).by
      if (P.sure !== id) {
        P.sure = id
        return render()
      }
      P.sure = ''
      if (await ask({ id, gone: true })) toast(`${by} can no longer sign in. What they saved stays.`)
    },
  })
  App.onSubmit({
    person: async () => {
      const by = (P.d.by || '').trim().toUpperCase()
      if (await ask({ email: P.d.email, by, role: P.d.role })) {
        P.d = { role: P.d.role }
        render()
        toast(`${by} can sign in now. Send them the address of this page.`)
      }
    },
  })
}
