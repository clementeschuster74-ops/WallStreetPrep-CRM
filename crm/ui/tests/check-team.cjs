/* The read-only team copy opens in steps (crm/ui/team/), and nothing on the way looks as if it were all there is.
   node --test crm/ui/tests/check-team.cjs */
const { chromium } = require('playwright'),
  { test, before, after } = require('node:test'),
  A = require('node:assert/strict'),
  { execFileSync } = require('child_process'),
  fs = require('fs'),
  os = require('os'),
  path = require('path')
const UI = path.join(__dirname, '..'),
  AT = 'http://team.invalid',
  NOW = '2027-01-10T12:00:00+00:00',
  KIND = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
  },
  day = (n) => new Date(Date.parse(NOW) + n * 864e5).toISOString().slice(0, 10)

/* Invented records: enough of each kind for every step to have something of its own. */
const firms = Array.from(
    { length: 60 },
    (_, i) => `${['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir'][i % 6]} ${i} Partners`,
  ),
  records = [
    ...firms.map((Firm, i) => ({
      id: `FRM-${String(i).padStart(3, '0')}`,
      type: 'firm',
      values: { HQ: 'Boston', Firm, 'Early careers page': `https://firm${i}.example/careers` },
    })),
    { id: 'SCH-001', type: 'school', values: { School: 'North College', City: 'Boston' } },
    ...firms.map((Firm, i) => ({
      id: `PRG-${String(i).padStart(4, '0')}`,
      type: 'program',
      values: {
        Firm,
        'Program name': `Summer Analyst ${i}`,
        Cycle: 'Summer 2028',
        Region: 'US',
        Status: i % 3 ? 'Opened' : 'Expected',
        'Opened on': day(-i),
        ...(i % 2 && { Deadline: day(i - 5) }),
        'Application link': `https://firm${i}.example/jobs/${1000 + i}`,
        Notes: 'A <b>note</b> with </script> in it',
      },
      ...(i === 1 && {
        postings: [
          { link: 'https://firm1.example/jobs/1001', place: 'Boston', opened: day(-1), due: day(-4), read: day(0) },
        ],
        from: { Deadline: { url: 'https://firm1.example/jobs/1001', quote: 'Closes soon', at: NOW, by: 'watcher' } },
      }),
    })),
    {
      id: 'EVT-0001',
      type: 'event',
      values: { Event: 'Info session', Firm: firms[2], School: 'North College', Date: day(3), Time: '18:00' },
    },
  ],
  link = { firm: 'Early careers page', program: 'Application link' },
  title = { firm: 'Firm', program: 'Program name', school: 'School', event: 'Event' },
  activity = [
    {
      id: 'a1',
      at: NOW,
      by: 'watcher',
      record: 'PRG-0002',
      label: `${firms[2]}, Summer Analyst 2`,
      field: 'Status',
      old: 'Expected',
      value: 'Opened',
      source: 'https://firm2.example/news',
      quote: 'Now open',
    },
    {
      id: 'a2',
      at: NOW,
      by: 'you',
      record: 'FRM-003',
      label: 'An older name',
      field: 'HQ',
      old: 'Oslo',
      value: 'Bergen',
      source: '',
      why: 'Typed in',
    },
    {
      id: 'a3',
      at: NOW,
      by: 'AI',
      record: 'FRM-004',
      label: firms[4],
      field: '',
      old: 'Elm Ltd',
      value: '',
      source: '',
      was: 'FRM-900',
      into: 'FRM-004',
      fills: { HQ: 'Boston' },
    },
    ...records.map((r, i) => ({
      id: 'b' + i,
      at: day(-9) + 'T08:00:00+00:00',
      by: 'XLSX',
      record: r.id,
      label: r.type === 'program' ? `${r.values.Firm}, ${r.values['Program name']}` : r.values[title[r.type]],
      field: '',
      old: '',
      value: r.values[title[r.type]],
      source: r.values[link[r.type]] || '',
      ...(i % 7 === 0 && { quote: 'Now open' }),
    })),
    {
      id: 'a4',
      at: day(-20) + 'T08:00:00+00:00',
      by: 'WEB',
      record: 'FRM-900',
      label: 'Elm Ltd',
      field: 'HQ',
      old: '',
      value: 'Boston',
      source: 'https://elm.example',
      quote: 'Our home is Boston',
      was: 'FRM-900',
    },
  ].map((a) => (a.record === 'FRM-900' ? { ...a, record: 'FRM-004' } : a)),
  rest = {
    aside: [],
    drops: [],
    sources: [
      { id: 's1', firm: firms[0], url: 'https://jobs.firm0.example/all', read: NOW, problem: '', listed: 3, unread: 0 },
    ],
    openings: [],
    checkedAt: NOW,
    campusAt: NOW,
    gaps: null,
    names: { you: 'the owner' },
  },
  picture = fs.readFileSync(path.join(UI, 'favicon.png')).toString('base64'),
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'team-'))

/* A copy as the one that is shared: the pages of crm/ui/ and the records in files beside them. */
function copy(name, change = () => {}) {
  const from = path.join(tmp, name),
    out = from + '-fast',
    put = (n, x) => (
      fs.mkdirSync(path.dirname(path.join(from, n)), { recursive: true }),
      fs.writeFileSync(path.join(from, n), JSON.stringify(x))
    )
  for (const n of ['css', 'fonts', 'js', 'index.html', 'favicon.png', 'logo.svg', 'logo-dark.svg'])
    fs.cpSync(path.join(UI, n), path.join(from, n), { recursive: true })
  fs.copyFileSync(path.join(UI, '../schema.json'), path.join(from, 'schema.json'))
  const data = structuredClone({ records, activity, rest })
  change(data)
  put('data/records.json', data.records)
  put('data/activity.json', data.activity)
  put(
    'data/logos-1.json',
    firms.slice(0, 50).map((_, i) => [`${i}.png`, 'image/png', picture]),
  )
  put('data/rest.json', {
    ...data.rest,
    packs: ['data/logos-1.json'],
    logoOf: Object.fromEntries(firms.slice(0, 50).map((_, i) => [`FRM-${String(i).padStart(3, '0')}`, `${i}.png`])),
  })
  execFileSync('python3', [path.join(UI, 'team/pack.py'), from, out])
  return out
}
let browser, fast
before(async () => {
  fast = copy('one')
  browser = await chromium.launch()
})
after(async () => {
  await browser.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

/* `answer` may hold a file back, refuse it or change it. */
async function open({ dir = () => fast, answer = () => {}, hash = '', context, init, mine = {} } = {}) {
  const c = context || (await browser.newContext({ viewport: { width: 1280, height: 800 } })),
    p = await c.newPage(),
    asked = {},
    errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.clock.setFixedTime(new Date(NOW))
  await p.addInitScript(
    (mine) => Object.entries(mine).forEach(([k, v]) => localStorage.setItem('crm-' + k, JSON.stringify(v))),
    mine,
  )
  if (init) await p.addInitScript(init)
  await p.route('**/*', async (route) => {
    const at = new URL(route.request().url()).pathname.slice(1) || 'index.html',
      n = (asked[at] = (asked[at] || 0) + 1),
      said = await answer(at, n)
    if (said === 'refuse') return route.abort('connectionreset')
    const file = path.join(dir(), at)
    if (said === 'gone' || !fs.existsSync(file)) return route.fulfill({ status: 404, body: '' })
    route.fulfill({ body: fs.readFileSync(file), contentType: KIND[path.extname(file)] || 'application/octet-stream' })
  })
  await p.goto(`${AT}/${hash}`, { waitUntil: 'commit' })
  return { p, asked, errors, c }
}
const until = (p, f, arg) => p.waitForFunction(f, arg, { timeout: 15e3 }),
  /* App is there once the page's own script has run. */
  whole = (p) => until(p, () => window.document.readyState !== 'loading' && App.D.loaded && !App.D.late),
  main = (p) => p.locator('#main').innerText(),
  gate = () => {
    let open
    const held = new Promise((r) => (open = r))
    return { held, open }
  }

test('every record and every change comes out as it went in, and says the same of where it is from', async () => {
  const { p, errors, c } = await open()
  await whole(p)
  const got = await p.evaluate(() => ({
    records: App.D.records,
    activity: App.D.activity,
    over: App.D.records.filter((r) => r.over).length,
  }))
  A.equal(got.records.length, records.length)
  A.ok(got.over, 'a deadline that has passed closes its program')
  for (const [i, r] of records.entries()) {
    const x = got.records[i],
      { Status, ...values } = r.values,
      { Status: now, ...has } = x.values
    A.equal(x.id, r.id)
    A.deepEqual(Object.entries(has), Object.entries(values), r.id)
    A.equal(now, x.over ? 'Closed' : Status)
    A.deepEqual(x.postings, r.postings)
    A.deepEqual(
      Object.keys(x.from),
      Object.keys(r.values)
        .filter((f) => x.values[f])
        .sort((a, b) => Object.keys(x.from).indexOf(a) - Object.keys(x.from).indexOf(b)),
      `${r.id} says where each value is from`,
    )
  }
  A.deepEqual(
    got.activity.map(({ id, quote, ...a }) => ({ ...a, quote: quote || '' })),
    activity.map(({ id, quote, ...a }) => JSON.parse(JSON.stringify({ ...a, quote: quote || '' }))),
  )
  const from = (id) => got.records.find((r) => r.id === id).from
  A.equal(from('PRG-0002').Status.url, 'https://firm2.example/news')
  A.equal(from('PRG-0002').Region.whole, true)
  A.equal(from('PRG-0001').Deadline.quote, 'Closes soon')
  A.equal(from('FRM-003').HQ.why, 'Typed in')
  A.equal(from('FRM-004').HQ.url, 'https://elm.example', 'what a joined record filled in keeps its source')
  A.deepEqual(errors, [])
  await c.close()
})

test('Home is there first, with its true numbers, and every other screen is an outline until its records are in', async () => {
  const lists = gate(),
    told = gate(),
    { p, errors, c } = await open({
      answer: (at) => (/(records|programs|more)-/.test(at) ? lists.held : /history-/.test(at) ? told.held : null),
      mine: { recent: ['PRG-0000', 'FRM-059'], stars: ['PRG-0001'] },
    }),
    home = () =>
      p.evaluate(() =>
        [
          document.querySelector('.welcome'),
          ...['due', 'opened', 'review', 'campus'].map((k) => document.querySelector(`[data-key="hc-${k}"]`)),
        ].map((e) => {
          for (const i of (e = e.cloneNode(true)).querySelectorAll('.mono')) i.remove() // a logo, or the letters until it is here
          return e.textContent.replace(/\s+/g, ' ')
        }),
      )
  await until(p, () => document.querySelector('#main a.item b'))
  const early = await home()
  A.ok(early.every((x) => x && !/undefined/.test(x)))
  A.match(early[2], /4 Partners|3 Partners/)
  A.equal(await p.evaluate(() => App.D.loaded), false)
  A.equal(
    (await p.locator('[data-key="hc-recent"] .bone').count()) > 0,
    true,
    'a record that is not here yet is waited for, not left out',
  )
  A.equal(await p.locator('[data-key="hc-stars"] a.item').count(), 1, 'one that is here shows')
  await p.click('#nav a[href="#programs"]')
  await until(p, () => document.querySelector('#main').getAttribute('aria-busy') === 'true')
  A.equal(await p.locator('#main td a, #main .howmany').count(), 0)
  await p.locator('#nav [data-do=find]').click() // its script is not here yet
  lists.open()
  await p.waitForSelector('#dialog[open] #findbox')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#main .grid td.title')
  A.equal(await p.evaluate(() => App.D.late), true)
  await p.evaluate(() => App.openRecord('PRG-0002'))
  await p.waitForSelector('#peek .panel[aria-busy] h2')
  for (const h of ['PRG-0002', 'updates', 'evidence']) {
    await p.evaluate((h) => (location.hash = h), h)
    await until(p, () => document.querySelector('#main').getAttribute('aria-busy') === 'true')
    A.doesNotMatch(await main(p), /No public page|No changes|No facts|Nothing/i, h)
  }
  told.open()
  await until(p, () => !document.querySelector('#main').hasAttribute('aria-busy'))
  A.match(await main(p), /All facts/)
  await p.evaluate(() => (location.hash = 'home'))
  await until(p, () => App.S.at.name === 'home' && document.querySelector('[data-key="hc-recent"] a.item'))
  A.deepEqual(await home(), early)
  A.deepEqual(errors, [])
  await c.close()
})

test('a list opens from its own columns as it is with everything, and what needs more waits for all of it', async () => {
  const drawn = (p) =>
    p.evaluate(() => {
      const e = document.querySelector('#main').cloneNode(true)
      for (const i of e.querySelectorAll('.mono')) i.remove() // a logo, or the letters until it is here
      return e.textContent.replace(/\s+/g, ' ')
    })
  for (const hash of ['programs', 'firms', 'universities', 'events']) {
    const rest = gate(),
      { p, asked, errors, c } = await open({ hash: '#' + hash, answer: (at) => (/(records|more|history)-/.test(at) ? rest.held : null) }),
      stands = () => until(p, () => document.readyState !== 'loading' && App.D.early && document.querySelector('#main .howmany .count') && !document.querySelector('#main').inert)
    await stands()
    const early = await drawn(p)
    A.match(early, /Partners|College|session/, hash)
    A.equal(await p.evaluate(() => App.D.loaded), false)
    /* The words of a search can stand in a column that is not here. So nothing is found or counted, and typing goes on. */
    await p.click('#q')
    await p.keyboard.type('example')
    A.equal(await p.locator('#main .howmany .count, #main .empty, #main td').count(), 0, hash + ' says nothing it does not know')
    A.equal(await p.inputValue('#q'), 'example')
    await p.fill('#q', '')
    await stands()
    A.equal(await drawn(p), early)
    /* Another kind of screen, and no word of the first one in it. */
    await p.evaluate(() => (location.hash = 'updates'))
    await until(p, () => document.querySelector('#main').inert)
    A.equal(await p.evaluate(() => App.D.records.length), 0)
    await p.evaluate(() => history.back())
    await stands()
    /* What reads every column, such as a copy for a sheet, is done once and when all is here. */
    await p.evaluate(() => {
      const copyall = App.acts.copyall
      App.acts.copyall = () => ((window.copied = (window.copied || 0) + 1), copyall())
    })
    await p.click('#export')
    await p.click('[data-do=copyall]')
    await until(p, () => document.querySelector('#main').inert && !document.querySelector('#main .howmany'))
    A.equal(await p.evaluate(() => window.copied), undefined)
    rest.open()
    await whole(p)
    A.equal(await p.evaluate(() => window.copied), 1)
    A.equal(await drawn(p), early, hash + ' is the same with everything')
    A.deepEqual(errors, [])
    /* The next time every record is here at once, and nothing is asked for again. */
    await until(p, () => localStorage.getItem('crm-copy'))
    const again = await open({ context: c, hash: '#' + hash })
    await whole(again.p)
    A.equal(await drawn(again.p), early)
    A.deepEqual(Object.keys(again.asked).filter((x) => /data\/(?!logos)/.test(x)), [])
    A.ok(asked[Object.keys(asked).find((x) => x.includes(`/${hash}-`))], 'the first time its own file came')
    await c.close()
  }
})

test('a list kept with a filter on a column that is not in its file waits as an outline', async () => {
  const rest = gate(),
    lists = { program: { laid: 5, q: '', where: { Notes: ['any'] }, whole: true, sort: 'Deadline', dir: 1, look: 'table', by: '', cols: ['Firm', 'Program name'], most: 200, chosen: [] } },
    { p, errors, c } = await open({ hash: '#programs', mine: { lists }, answer: (at) => (/records-/.test(at) ? rest.held : null) })
  await until(p, () => document.readyState !== 'loading' && Data.WAIT.what)
  A.equal(await p.evaluate(() => Data.WAIT.what), 'Notes')
  A.equal(await p.locator('#main .howmany, #main .empty, #main td a').count(), 0)
  rest.open()
  await whole(p)
  A.match(await main(p), /Alder 0 Partners/)
  A.deepEqual(errors, [])
  await c.close()
})

test('a link to a record or a list opens it', async () => {
  for (const [hash, says] of [
    ['#FRM-001', /Birch 1 Partners/],
    ['#programs', /Alder 0 Partners/],
    ['#evidence', /All facts/],
    ['#shortlist', /Nothing on the shortlist/],
  ]) {
    const { p, errors, c } = await open({ hash })
    await whole(p)
    await until(p, () => !document.querySelector('#main').hasAttribute('aria-busy'))
    A.match(await main(p), says)
    A.deepEqual(errors, [])
    await c.close()
  }
})

test('each file may be refused once, and one that never comes is said, with a way to try again', async () => {
  for (const part of [/home-/, /records-/, /history-/, /list-/, /more-/]) {
    const { p, c } = await open({ answer: (at, n) => part.test(at) && n === 1 && 'refuse' })
    await whole(p)
    await c.close()
  }
  let down = true
  const { p, c } = await open({ answer: (at) => down && /(records|firms)-/.test(at) && 'refuse' })
  await p.waitForSelector('#toastDo')
  A.ok(await p.locator('#main a.item').count(), 'Home stays')
  await p.click('#nav a[href="#firms"]')
  await p.waitForSelector('#main [data-do=reload]')
  down = false
  await p.click('#main [data-do=reload]')
  await p.waitForSelector('#main .grid td.title')
  await c.close()

  down = true
  const h = await open({ hash: '#firms', answer: (at) => down && /history-/.test(at) && 'refuse' })
  await h.p.waitForSelector('#main .grid td.title')
  await until(h.p, () => App.D.trouble)
  A.ok(await h.p.locator('#main .grid td.title').count(), 'the list stays')
  await h.p.evaluate(() => (location.hash = 'FRM-001'))
  await h.p.waitForSelector('#main [data-do=reload]')
  down = false
  await h.p.click('#main [data-do=reload]')
  await until(h.p, () => /Birch 1 Partners/.test(document.querySelector('#main').innerText))
  A.equal(await h.p.evaluate(() => App.D.late), false)
  await h.c.close()
})

test('a page whose copy was renewed says so, and loads the new one', async () => {
  const next = copy('two', (d) => (d.records[1].values.Firm = 'Renamed Partners'))
  let dir = fast
  const { p, c } = await open({
    dir: () => dir,
    answer: (at) => (dir === fast && /(records|firms)-/.test(at) ? 'gone' : null),
    hash: '#firms',
  })
  await p.waitForSelector('#main [data-do=reload]')
  A.match(await main(p), /renewed since you opened it/)
  dir = next
  await p.click('#main [data-do=reload]')
  await p.waitForSelector('#main .grid td.title')
  A.match(await main(p), /Renamed Partners/)
  A.doesNotMatch(await main(p), /Birch 1 Partners/)
  await c.close()
})

test('it works where the browser keeps nothing', async () => {
  const { p, errors, c } = await open({
    init: () => {
      for (const k of ['localStorage', 'sessionStorage', 'indexedDB', 'caches'])
        Object.defineProperty(window, k, {
          get: () => {
            throw new DOMException('refused', 'SecurityError')
          },
        })
    },
  })
  await whole(p)
  A.deepEqual(errors, [])
  await c.close()
})

test('the logos on the screen come first, and the others after everything else', async () => {
  const seen = [],
    { p, c } = await open({ answer: (at) => void seen.push(at) })
  await until(p, () => document.querySelector('#main img.mono'))
  await until(p, () => Object.keys(App.D.logos).length === 50)
  const at = (r) => seen.findIndex((x) => r.test(x))
  A.ok(at(/logos-/) > at(/home-/) && at(/logos-/) < at(/records-/), 'those of Home come with it')
  A.ok(seen.findLastIndex((x) => /logos-/.test(x)) > at(/history-/))
  await c.close()
})
