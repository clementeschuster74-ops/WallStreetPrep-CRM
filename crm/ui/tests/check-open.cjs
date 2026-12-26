/* The page opens though the server refuses a file, whichever it is, and says so when it cannot. Reads the real files, not
   preview.html.  node --test crm/ui/tests/check-open.cjs */
const { chromium } = require('playwright'),
  { describe, test, before, after } = require('node:test'),
  A = require('node:assert/strict'),
  fs = require('fs'),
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
const CPUS = Math.min(4, require('os').availableParallelism())
let browser
before(async () => {
  browser = await chromium.launch()
})
after(() => browser.close())

/* `refuses` is asked for every file, with how often it was asked for before. */
async function open(refuses, hash = '') {
  const p = await (await browser.newContext()).newPage(),
    asked = {}
  await p.route('**/*', (route) => {
    const at = new URL(route.request().url()).pathname,
      n = (asked[at] = (asked[at] || 0) + 1)
    if (refuses(at, n)) return route.abort('connectionreset')
    if (at === '/api/data') return route.fulfill({ json: DATA })
    if (at.startsWith('/api/')) return route.fulfill({ json: {} })
    const file = path.join(
      UI,
      at === '/'
        ? 'index.html'
        : at === '/schema.json'
          ? '../schema.json'
          : at.startsWith('/logos/')
            ? 'favicon.png'
            : at,
    )
    route.fulfill({ body: fs.readFileSync(file), contentType: KIND[path.extname(file)] || 'application/octet-stream' })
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

describe('open', { concurrency: CPUS }, () => {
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
    const now = await p.evaluate(() => ({
      text: document.querySelector('#main').textContent,
      kept: localStorage['crm-shape-firms'],
      inert: document.querySelector('#main').inert,
    }))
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
      await p.waitForSelector('#main .mono')
      await p.waitForTimeout(1500)
      A.equal(
        await p.evaluate(() => [...document.querySelectorAll('#main img.mono')].some((i) => i.naturalWidth > 0)),
        shows,
      )
      A.ok(await p.evaluate(() => !!document.querySelector('#main .mono')))
      await p.context().close()
    }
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
})
