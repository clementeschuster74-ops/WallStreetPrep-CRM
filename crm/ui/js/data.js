/* Everything the screens read or save goes through here. This is the version that talks to the CRM's own server.
   The preview replaces it with preview/store.js, which has the same calls. README.md lists what each call returns. */
const Data =
  window.PreviewData ||
  (() => {
    const can = { read: true, file: true, schema: true, ask: true, check: true }
    class Trouble extends Error {
      constructor(message, status) {
        super(message)
        this.status = status
      }
    }
    async function call(path, { body, headers, signal, method, keepalive, begun } = {}) {
      let r
      // Reading is tried three times. A change is sent once: the server may have made it before the line dropped.
      for (let left = method || body !== undefined ? 0 : 2; !r; left--)
        try {
          const early = begun
          begun = null // it counts as the first try
          r = await (early || fetch(path, {
            method: method || (body === undefined ? 'GET' : 'POST'),
            headers: {
              ...(body !== undefined && !(body instanceof Blob) && { 'Content-Type': 'application/json' }),
              ...headers,
            },
            body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
            signal,
            keepalive,
            cache: 'no-store',
          }))
        } catch (e) {
          if (e.name === 'AbortError') throw e
          if (!left)
            throw new Trouble('The CRM is not answering. What you typed is still here, so try again in a moment.', 0)
          await new Promise((r) => setTimeout(r, 400))
        }
      if (r.ok) return r
      const said = await r.json().catch(() => ({}))
      if (r.status === 401)
        throw new Trouble(
          'You are signed out. Sign in again in a new tab, then come back: what you typed is still here.',
          401,
        )
      throw new Trouble(said.error || 'That did not work. Nothing was saved.', r.status)
    }
    const json = async (path, o) => (await call(path, o)).json()
    /* The server keeps every change with its source. What the screens also want is worked out from that here: where each
     value came from, and which changes a save made, so that it can be undone. */
    let known = new Set()
    function tidy(data) {
      const from = new Map()
      for (const a of [...(data.activity || [])].reverse())
        if (!a.undone && !a.undoes && !a.into) {
          const x = { url: a.source || '', quote: a.quote || '', why: a.why || '', at: a.at, by: a.by }
          if (!from.has(a.was || a.record)) from.set(a.was || a.record, {})
          from.get(a.was || a.record)[a.field] = x
        } else if (a.into && !a.undone) {
          /* Two records that became one: what was filled in has the source it had there. */
          const had = from.get(a.was) || {},
            to = from.get(a.into) || {}
          for (const f of Object.keys(a.fills || {})) to[f] = had[f] || { ...(had[''] || {}), quote: '', why: '' }
          from.set(a.into, to)
        }
      for (const r of data.records || []) {
        const own = from.get(r.id) || {}
        r.from = {
          ...Object.fromEntries(
            Object.keys(r.values)
              .filter((f) => own[f] || own[''])
              .map((f) => [f, own[f] || { ...own[''], quote: '', why: '', whole: true }]),
          ),
          ...r.from,
        }
      }
      for (const s of data.sources || []) s.name ||= Kit.site(s.url)
      return data
    }
    function settle(answer) {
      const fresh = answer.data.activity.filter((a) => !known.has(a.id)),
        WORDS = { added: 'waiting', 'saved already': 'known' }
      for (const r of answer.results || []) {
        r.result = WORDS[r.result] || r.result
        if (r.result === 'saved' && !r.changes) r.changes = fresh.filter((a) => a.record === r.record).map((a) => a.id)
      }
      return remember(answer)
    }
    const remember = (answer) => {
      tidy(answer.data)
      for (const a of answer.data.activity) known.add(a.id) // never fewer: a late answer can be from before the last save
      return answer
    }
    /* A part the server does not have yet is hidden rather than shown broken. */
    const optional = async (name, run, or) => {
      try {
        return await run()
      } catch (e) {
        if (e.status === 404 || e.status === 501) {
          can[name] = false
          return or
        }
        throw e
      }
    }
    return {
      preview: false,
      can,
      async load() {
        const begun = window.BEGUN // by load.js, for the first time only
        window.BEGUN = null
        try {
          return remember({ data: await json('/api/data', { begun }) }).data
        } catch (e) {
          if (e.status === 401) {
            location.assign('/sign-in')
            return new Promise(() => {})
          }
          try {
            const r = await fetch('../data/crm.json', { cache: 'no-store' })
            if (r.ok) {
              for (const k in can) can[k] = false
              return { ...tidy(await r.json()), readOnly: true }
            }
          } catch {}
          throw e
        }
      },
      add: async (items, { approve } = {}) => settle(await json('/api/add', { body: { items, approve: !!approve } })),
      decide: async (id, answer, more) => settle(await json('/api/decide', { body: { id, answer, ...more } })),
      // One is asked for as it always was, so that a server from before still takes it.
      undo: async (ids) => settle(await json('/api/undo', { body: ids.length === 1 ? { id: ids[0] } : { ids } })),
      read: (url) => optional('read', () => json('/api/read', { body: { url } }), { unread: true }),
      file: (file) =>
        optional(
          'file',
          () => json('/api/file', { body: file, headers: { 'X-File-Name': encodeURIComponent(file.name) } }),
          null,
        ),
      fileUrl: (name) => '/files/' + encodeURIComponent(name),
      schema: async (patch) => {
        const r = await optional('schema', () => json('/api/schema', { body: patch }), null)
        if (!r) throw new Trouble('Fields cannot be changed from here yet. Add a line to schema.json.')
        return r
      },
      mine: (what) => json('/api/mine', { body: what }),
      changed: () => json('/api/changed'),
      people: (change) => json('/api/people', change && { body: change }),
      signOut: async () => {
        await fetch('/auth/out', { method: 'POST' }).catch(() => {})
        location.assign('/sign-in')
      },
      check: () => optional('check', async () => remember(await json('/api/check', { body: {} })), null),
      ask: {
        load: () => optional('ask', () => json('/api/ask'), { threads: [] }),
        /* One JSON object on each line, handed to onPart as it arrives. */
        async send(q, onPart, signal) {
          const r = await call('/api/ask', { body: q, signal }),
            reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
          let rest = ''
          for (;;) {
            const { value, done } = await reader.read()
            rest += value || ''
            const lines = rest.split('\n')
            rest = done ? '' : lines.pop()
            for (const l of lines) if (l.trim()) onPart(JSON.parse(l))
            if (done) return
          }
        },
        rename: (id, title) =>
          optional('rename', () => json('/api/ask/thread/' + encodeURIComponent(id), { body: { title } }), null),
        drop: (id) => json('/api/ask/thread/' + encodeURIComponent(id), { method: 'DELETE', keepalive: true }), // also while the page is being closed
      },
    }
  })()
