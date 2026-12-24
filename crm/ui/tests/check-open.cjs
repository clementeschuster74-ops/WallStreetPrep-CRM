/* The page opens though the server refuses a file, whichever it is, and says so when it cannot. Reads the real files, not
   preview.html.  node --test crm/ui/tests/check-open.cjs */
const { chromium } = require('playwright'),
  { test, before, after } = require('node:test'),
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
