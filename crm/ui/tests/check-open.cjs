/* The page opens though the server refuses a file, whichever it is, and says so when it cannot. Reads the real files, not
   preview.html.  node --test crm/ui/tests/check-open.cjs */
const { chromium } = require('playwright'),
  { describe, test, before, after } = require('node:test'),
  A = require('node:assert/strict'),
  fs = require('fs'),
  http = require('http'),
  path = require('path')
const UI = path.join(__dirname, '..'),
  AT = 'http://crm.invalid',
  KIND = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
  }
const firm = { id: 'FRM-001', type: 'firm', values: { Firm: 'Alder Partners' } },
  DATA = {
    records: [firm],
    queue: [],
    activity: [],
    logos: { 'FRM-001': '/logos/one.png' },
    mine: { stars: [], views: {} },
  }
let browser
before(async () => {
  browser = await chromium.launch()
})
after(() => browser.close())

/* What the server says to an address: the real files, invented records, and one picture for every logo. */
function answer(at, data) {
  if (at.startsWith('/api/')) return { contentType: 'application/json', body: JSON.stringify(at === '/api/data' ? data : {}) }
  const file = path.join(UI, at === '/' ? 'index.html' : at === '/schema.json' ? '../schema.json' : at.startsWith('/logos/') ? 'favicon.png' : at)
  return {
    body: fs.readFileSync(file),
    contentType: KIND[path.extname(file)] || 'application/octet-stream',
    headers: at.startsWith('/logos/') ? { 'cache-control': 'private, max-age=604800' } : {}, // as engine/server.py says
  }
}
/* `refuses` is asked for every file, with how often it was asked for before. A promise holds the answer back. */
async function open(refuses, hash = '', data = DATA) {
  const p = await (await browser.newContext()).newPage(),
    asked = {}
  await p.route('**/*', async (route) => {
    const at = new URL(route.request().url()).pathname,
      n = (asked[at] = (asked[at] || 0) + 1)
    if (await refuses(at, n)) return route.abort('connectionreset')
    route.fulfill(answer(at, data))
  })
  await p.goto(AT + '/' + hash)
  return { p, asked }
}
const home = (p) =>
  p.waitForFunction(
    () => {
      try {
        return App.D.records.length && document.querySelector('#main h1')
      } catch {} // the files are not all here yet
    },
    null,
    { timeout: 15e3 },
  )

describe('open', { concurrency: true }, () => {
  test('each file the page needs may be refused once', async () => {
    const { p, asked } = await open(() => false)
    await home(p)
    const needed = Object.keys(asked).filter((f) => /^\/(js\/(?!load)|css\/|schema|api\/data)/.test(f))
    await p.context().close()
    A.ok(needed.length > 20, `only ${needed.length} files`)
    for (let i = 0; i < needed.length; i += 6)
      await Promise.all(
        needed.slice(i, i + 6).map(async (f) => {
          const { p } = await open((at, n) => at === f && n === 1)
          await home(p).catch(() => A.fail(`${f} refused once: the page did not open`))
          A.ok(await p.evaluate(() => [...document.querySelectorAll('link[rel=stylesheet]')].every((l) => l.sheet)), f)
          await p.context().close()
        }),
      )
  })

  test('a file that never comes is said, after three more tries', async () => {
    const { p, asked } = await open((at) => at === '/js/kit.js')
    await p.waitForFunction(() => /did not finish opening/.test(document.querySelector('#main').textContent), null, {
      timeout: 15e3,
    })
    A.equal(asked['/js/kit.js'], 4)
    await p.context().close()
  })

  test('while the records load, the page is its own outline and says nothing of a record', async () => {
    const { p } = await open(() => false, '#firms')
    await p.waitForSelector('#main:not([aria-busy]) .grid td.title')
    const spots = () =>
      p.evaluate(() =>
        [...document.querySelectorAll('#main :is(.head, .tabs button, .filterbar .btn, th, .grid tr)')].map((e) => {
          const b = e.getBoundingClientRect()
          return [b.left, b.top, b.width, b.height].map(Math.round).join()
        }),
      )
    const was = await spots()
    let go
    const held = new Promise((r) => (go = r))
    await p.route('**/api/data', async (route) => {
      await held
      await route.fulfill({ json: DATA })
    })
    await p.reload()
    await p.waitForSelector('#main[aria-busy] .bone')
    const now = await p.evaluate(() => ({ text: document.querySelector('#main').textContent, kept: localStorage['crm-shape-firms'], inert: document.querySelector('#main').inert }))
    A.ok(!/Alder/.test(now.text + now.kept))
    A.match(now.text, /All firms/)
    A.ok(now.inert)
    A.deepEqual(await spots(), was)
    go()
    await p.waitForSelector('#main:not([aria-busy]) .grid td.title:has-text("Alder")')
    await p.context().close()
  })

  test('the page is not blank without load.js', async () => {
    const { p } = await open((at) => at === '/js/load.js')
    const seen = () => p.evaluate(() => getComputedStyle(document.querySelector('#main'), '::after').visibility)
    A.equal(await seen(), 'hidden')
    await p.waitForTimeout(8500)
    A.equal(await seen(), 'visible')
    await p.context().close()
  })

  test('a picture refused once still shows, and a missing one gives way to letters', async () => {
    for (const [refuses, shows] of [
      [(at, n) => at.startsWith('/logos/') && n < 3, true],
      [(at) => at.startsWith('/logos/'), false],
    ]) {
      const { p } = await open(refuses, '#firms')
      const there = () => [...document.querySelectorAll('#main img.mono')].some((i) => i.naturalWidth > 0)
      await p.waitForSelector('#main .mono')
      if (shows) await p.waitForFunction(there) // however long a busy machine takes to ask again
      await p.waitForTimeout(1500) // and what shows stays
      A.equal(await p.evaluate(there), shows)
      A.ok(await p.evaluate(() => !!document.querySelector('#main .mono')))
      await p.context().close()
    }
  })

  /* Six firms and six universities, each with a logo. */
  const names = ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir'],
    many = {
      ...DATA,
      records: names.flatMap((x, i) => [
        { id: `FRM-00${i + 1}`, type: 'firm', values: { Firm: `${x} Partners` } },
        { id: `SCH-00${i + 1}`, type: 'school', values: { School: `${x} College`, Country: 'United States' } },
      ]),
    }
  many.logos = Object.fromEntries(many.records.map((r) => [r.id, `/logos/${r.id}.png`]))

  test('one place that shows six firms in turn has the logo of each, though the first answers are lost', async () => {
    for (const lost of [1, 2]) {
      const { p } = await open((at, n) => at.startsWith('/logos/') && n <= lost, '', many)
      await home(p)
      for (const r of many.records.filter((r) => r.type === 'firm')) {
        await p.evaluate((id) => void (location.hash = id), r.id)
        await p
          .waitForFunction((src) => document.querySelector('#main .top img.mono')?.matches(`[src="${src}"]`) && document.querySelector('#main .top img.mono').naturalWidth, many.logos[r.id], { timeout: 4000 })
          .catch(() => A.fail(`${lost} lost: ${r.values.Firm} has no logo`))
      }
      await p.context().close()
    }
  })

  test('the page never waits for a logo, nothing moves when they come, and the next screen has its own from the start', async () => {
    /* From a server of its own: a browser whose answers come from route() keeps no picture. */
    let go
    const held = new Promise((r) => (go = r)),
      asked = {},
      server = http.createServer(async (q, r) => {
        const at = new URL(q.url, AT).pathname
        asked[at] = (asked[at] || 0) + 1
        if (at.startsWith('/logos/')) await held
        const { body, contentType, headers } = answer(at, many)
        r.writeHead(200, { 'content-type': contentType, ...headers }).end(body)
      })
    await new Promise((r) => server.listen(0, '127.0.0.1', r).unref()) // unref: a failure here does not hold the run
    const p = await (await browser.newContext()).newPage()
    await p.addInitScript(() => {
      window.idle = []
      window.requestIdleCallback = (f) => idle.push(f)
      window.ahead = []
      window.Image = new Proxy(Image, { construct: (I) => ahead[ahead.push(new I()) - 1] })
      const look = () => {
        try {
          window.waits ||= App.D.loaded && !!document.querySelector('#main[aria-busy]')
        } catch {} // the files are not all here yet
        requestAnimationFrame(look)
      }
      look()
    })
    await p.goto(`http://127.0.0.1:${server.address().port}/#firms`)
    await p.waitForSelector('#main:not([aria-busy]) .grid td.title')
    const logos = () => Object.keys(asked).filter((x) => x.startsWith('/logos/')).sort(),
      of = (type) => many.records.filter((r) => r.type === type).map((r) => many.logos[r.id]),
      spots = () =>
        p.evaluate(() =>
          [...document.querySelectorAll('#main *')].map((e) => {
            const b = e.getBoundingClientRect()
            return [e.nodeName, b.left, b.top, b.width, b.height].join()
          }),
        ),
      blank = () => p.evaluate(() => [...document.querySelectorAll('#main img.mono')].filter((i) => !i.naturalWidth).length)
    A.equal(await blank(), 6)
    A.equal(await p.evaluate(() => waits), false, 'the records are drawn as soon as they are here')
    A.deepEqual(logos(), of('firm'), 'only those on the screen are asked for')
    const was = await spots()
    go()
    await p.waitForFunction(() => [...document.querySelectorAll('#main img.mono')].every((i) => i.naturalWidth))
    A.deepEqual(await spots(), was)
    await p.evaluate(() => idle.forEach((f) => f()))
    await p.waitForFunction((n) => ahead.length === n && ahead.every((i) => i.complete && i.naturalWidth), many.records.length)
    A.deepEqual(logos(), Object.values(many.logos).sort())
    const next = await p.evaluate(
      () =>
        new Promise((done) => {
          addEventListener('hashchange', () => done([...document.querySelectorAll('#main img.mono')].map((i) => i.complete && i.naturalWidth > 0)), { once: true })
          location.hash = 'universities'
        }),
    )
    A.deepEqual(next, Array(6).fill(true))
    await p.context().close()
  })

  test('the records are asked for at once, only one time, and anew when the page wants them again', async () => {
    let n = 0
    const order = [],
      { p } = await open((at) => (order.push(at), false))
    await home(p)
    A.equal(order.filter((x) => x === '/api/data').length, 1)
    A.ok(order.indexOf('/api/data') < order.indexOf('/js/kit.js'), 'before the scripts')
    await p.route('**/api/data', (route) => (n++, route.fulfill({ json: { ...DATA, records: [firm, { ...firm, id: 'FRM-002' }] } })))
    await p.evaluate(() => App.refresh())
    A.deepEqual([n, await p.evaluate(() => App.D.records.length)], [1, 2])
    await p.context().close()
  })

  test('the logos that no one sees yet come a few at a time, and all of them come', async () => {
    const lots = { ...DATA, logos: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`FRM-${i + 100}`, `/logos/${i}.png`])) },
      { p, asked } = await open((at) => at === '/logos/7.png', '', lots)
    await p.addInitScript(() => {
      window.most = window.now = 0
      window.Image = new Proxy(Image, {
        construct(I) {
          const i = new I()
          most = Math.max(most, ++now)
          for (const x of ['load', 'error']) i.addEventListener(x, () => now--)
          return i
        },
      })
    })
    await p.reload()
    await home(p)
    const all = Object.values(lots.logos).filter((x) => x !== '/logos/7.png') // one that never comes does not hold up the others
    await p.waitForFunction((n) => performance.getEntriesByType('resource').filter((e) => /logos/.test(e.name)).length >= n && now === 0, all.length)
    A.ok(all.every((x) => asked[x]))
    A.ok((await p.evaluate(() => most)) <= 48)
    await p.context().close()
  })

  test('a tab takes a newer page on the way to another screen, and never loses what was typed', async () => {
    const { p } = await open(() => false, '#firms')
    let page = 'one'
    await p.route('**/api/data', (route) => route.fulfill({ json: { ...DATA, page: 'one' } }))
    await p.route('**/api/changed', (route) => route.fulfill({ json: { version: '', page } }))
    await p.reload()
    await home(p)
    const look = async () => {
        const asked = p.waitForResponse('**/api/changed')
        await p.evaluate(() => {
          document.dispatchEvent(new Event('visibilitychange'))
        })
        await asked
        await p.waitForTimeout(50)
      },
      mark = () => p.evaluate(() => void (window.same = true)),
      same = () => p.evaluate(() => !!window.same),
      to = async (hash) => {
        await p.evaluate((h) => void (location.hash = h), hash)
        await p.waitForTimeout(700)
        await home(p)
      }
    await mark()
    await look()
    await to('schools')
    A.ok(await same(), 'the same page stays')
    page = 'two'
    await look()
    A.ok(await same(), 'nobody loses the screen they are on')
    await p.goBack()
    await p.waitForTimeout(500)
    A.ok(await same(), 'Back lands on the same row')
    await p.fill('#q', 'Alder')
    await to('schools')
    A.ok(await same(), 'words typed are kept')
    await p.evaluate(() => (App.S.lists.firm.q = ''))
    await to('clubs')
    A.ok(!(await same()), 'the new page is here')
    A.equal(await p.evaluate(() => location.hash + App.S.at.arg), '#clubsclub')
    await p.context().close()
  })

  test('an answer that was on its way during a save does not put older records over it', async () => {
    const with_ = (hq, version) => ({ ...DATA, version, records: [{ ...firm, values: { ...firm.values, HQ: hq } }] }),
      { p } = await open(() => false, '#FRM-001', with_('Oslo', 'one'))
    await home(p)
    let go,
      asked = 0,
      version = 'two', // someone else saved something: the page asks for the records
      now = with_('Oslo', 'two')
    const late = new Promise((r) => (go = r))
    await p.route('**/api/changed', (route) => route.fulfill({ json: { version } }))
    await p.route('**/api/data', async (route) => {
      const json = now
      if (!asked++) await late
      await route.fulfill({ json }).catch(() => {})
    })
    await p.route('**/api/add', (route) => {
      now = with_('Bergen', (version = 'three'))
      route.fulfill({ json: { results: [{ id: route.request().postDataJSON().items[0].id, result: 'saved', record: 'FRM-001' }], data: now } })
    })
    const look = () => p.evaluate(() => void document.dispatchEvent(new Event('visibilitychange'))),
      hq = () => p.evaluate(() => App.rec('FRM-001').values.HQ)
    await Promise.all([p.waitForRequest('**/api/data'), look()])
    await p.evaluate(() => App.openEdit(App.rec('FRM-001'), 'HQ'))
    await p.fill('#edit-hq', 'Bergen')
    await p.keyboard.press('Control+Enter')
    await p.waitForFunction(() => App.rec('FRM-001').values.HQ === 'Bergen')
    const came = p.waitForResponse('**/api/data')
    go()
    await came
    await p.waitForTimeout(100)
    await p.evaluate(() => App.go('home'))
    await p.waitForTimeout(100)
    A.equal(await hq(), 'Bergen')
    /* What comes next is still taken. */
    now = with_('Malmo', (version = 'four'))
    await look()
    await p.waitForFunction(() => App.D.next)
    await p.evaluate(() => App.go('firms'))
    await p.waitForFunction(() => App.rec('FRM-001').values.HQ === 'Malmo')
    await p.context().close()
  })
})
