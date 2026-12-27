/* The read-only team copy opens in steps (crm/ui/team/), and nothing on the way looks as if it were all there is.
   node --test crm/ui/tests/check-team.cjs */
const { chromium } = require('playwright'),
  { describe, test: run, before, after } = require('node:test'),
  A = require('node:assert/strict'),
  { execFileSync } = require('child_process'),
  { createHash } = require('crypto'),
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
function copy(name, change = () => {}, last = () => {}) {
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
  last(from)
  pack(from, out)
  return out
}
const pack = (from, out) => execFileSync('python3', [path.join(UI, 'team/pack.py'), from, out], { stdio: 'pipe' })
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
    if (said === 'other') return route.fulfill({ json: { error: 'Too many requests' } })
    if (said === 'page') return route.fulfill({ body: '<!doctype html>', contentType: 'text/html' })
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

/* Most of a test here is waiting, so four run at a time, each in a browser context of its own. */
const all = [],
  test = (...x) => all.push(x)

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
  await p.waitForSelector('[data-key="hc-due"] a.item img') // the initials that stand in for a logo are text too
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
  await p.locator('#nav [data-do=find]').click()
  await p.waitForSelector('#dialog[open] #findbox')
  await p.keyboard.type('birch 1')
  A.match(await p.locator('#findlist').innerText(), /still on their way/)
  lists.open()
  await p.waitForSelector('#findlist :text("Birch 1 Partners")')
  A.equal(await p.inputValue('#findbox'), 'birch 1')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#main:not([aria-busy]) .grid td.title')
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

test('what Search does to a list that has only its columns waits as well', async () => {
  const rest = gate(),
    { p, errors, c } = await open({ hash: '#firms', answer: (at) => (/records-/.test(at) ? rest.held : null) })
  await until(p, () => document.readyState !== 'loading' && document.querySelector('#main .howmany .count'))
  await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (x) => (window.copied = x) } }))
  await p.keyboard.press('Control+k')
  await p.keyboard.type('to a sheet')
  await p.keyboard.press('Enter')
  await p.waitForSelector('#toast :text("still on its way")')
  A.equal(await p.evaluate(() => window.copied), undefined)
  rest.open()
  await p.waitForSelector('#toast :text("copied")')
  A.match(await p.evaluate(() => window.copied), /Birch 1 Partners/)
  A.deepEqual(errors, [])
  await c.close()
})

test('Search that needs a column which is not in the file of the list behind it waits for it too', async () => {
  const rest = gate(),
    { p, errors, c } = await open({ hash: '#programs', answer: (at) => (/records-/.test(at) ? rest.held : null) })
  await until(p, () => document.readyState !== 'loading' && document.querySelector('#main .howmany .count'))
  await p.evaluate(() => App.offers.push(() => (App.D.records.find((r) => r.type === 'program')?.values.Notes, [])))
  await p.keyboard.press('Control+k')
  await until(p, () => document.querySelector('#main').hasAttribute('aria-busy'))
  A.equal(await p.locator('#dialog .finder').count(), 1)
  rest.open()
  await whole(p)
  A.match(await main(p), /Alder 0 Partners/)
  A.deepEqual(errors, [])
  await c.close()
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
  for (const part of [/records-/, /history-/, /list-/, /more-/]) {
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
  await p.waitForSelector('#main:not([aria-busy]) .grid td.title')
  await c.close()

  down = true
  const h = await open({ hash: '#firms', answer: (at) => down && /history-/.test(at) && 'refuse' })
  await h.p.waitForSelector('#main:not([aria-busy]) .grid td.title')
  await until(h.p, () => App.D.trouble)
  A.ok(await h.p.locator('#main:not([aria-busy]) .grid td.title').count(), 'the list stays')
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
  await p.waitForSelector('#main:not([aria-busy]) .grid td.title')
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
    { p, c } = await open({ init: () => (HTMLImageElement.prototype.decode = () => ((window.unpacked = true), Promise.resolve())), answer: (at) => void seen.push(at) })
  await until(p, () => document.querySelector('#main img.mono'))
  await until(p, () => Object.keys(App.D.logos).length === 50)
  const at = (r) => seen.findIndex((x) => r.test(x))
  A.ok(!(await p.evaluate(() => window.unpacked)), 'nor is one unpacked before somebody looks at it')
  A.ok(at(/logos-/) >= 0 && at(/logos-/) < at(/records-/), 'those of Home come with it')
  A.ok(seen.findLastIndex((x) => /logos-/.test(x)) > at(/history-/))
  await c.close()
})

test('logos nobody looks at wait while somebody scrolls', async () => {
  const told = gate(),
    { p, errors, c } = await open({ answer: (at) => (/history-/.test(at) ? told.held : null) }), // the last thing before those logos
    n = () => p.evaluate(() => Object.keys(App.D.logos).length)
  await until(p, () => App.D.records.length && document.querySelector('#main img.mono'))
  await p.evaluate(() => (window.moving = setInterval(() => document.dispatchEvent(new Event('scroll')), 50)))
  told.open()
  await whole(p)
  await p.waitForTimeout(700)
  const some = await n()
  A.ok(some < 50, some)
  await p.waitForTimeout(700)
  A.equal(await n(), some)
  await p.evaluate(() => clearInterval(window.moving))
  await until(p, () => Object.keys(App.D.logos).length === 50)
  A.deepEqual(errors, [])
  await c.close()
})

test('of the files of logos, only those whose own logos changed are new when the copy is made again', () => {
  const sha = (x) => createHash('sha256').update(x).digest('base64'),
    named = (i) => `L-${String(i).padStart(3, '0')}`,
    /* 400 firms, each with a logo of its own of 1 to 5 kB. */
    made = (name, days, change = () => {}) => {
      const logos = new Map(Array.from({ length: 400 }, (_, i) => [named(i), sha(named(i)).slice(0, 43).repeat(32 + ((i * 37) % 128))]))
      change(logos)
      const out = copy(
        name,
        (data) => {
          data.rest.checkedAt = day(days) + 'T12:00:00+00:00'
          data.records = [
            ...[...logos.keys()].map((id) => ({ id, type: 'firm', values: { Firm: `Firm ${id}` } })),
            ...Array.from({ length: 40 }, (_, i) => ({
              id: `P-${i}`,
              type: 'program',
              values: { Firm: `Firm ${named(i * 9)}`, 'Program name': 'Analyst', Status: 'Opened', Deadline: day(i) },
            })),
          ]
          data.activity = []
        },
        (from) => {
          const rest = path.join(from, 'data/rest.json'),
            logoOf = Object.fromEntries([...logos.keys()].map((id) => [id, `${id}.png`]))
          fs.writeFileSync(rest, JSON.stringify({ ...JSON.parse(fs.readFileSync(rest, 'utf8')), logoOf }))
          fs.writeFileSync(path.join(from, 'data/logos-1.json'), JSON.stringify([...logos].map(([id, b64]) => [`${id}.png`, 'image/png', b64])))
        },
      )
      const [home, ...others] = JSON.parse(/\n\}\)\((\{.*\})\)\n<\/script>/.exec(fs.readFileSync(path.join(out, 'index.html'), 'utf8'))[1]).logos
      return { out, home, others, paths: others.map(([at]) => at) }
    },
    was = made('logos', 0),
    renewed = (now) => now.paths.filter((at) => !was.paths.includes(at)).length
  A.deepEqual(was.others.flatMap(([, ids]) => ids.flat()).sort(), Array.from({ length: 400 }, (_, i) => named(i)), 'each stands in one of them')
  for (const [at, ids] of was.others) {
    const kB = JSON.parse(fs.readFileSync(path.join(was.out, at), 'utf8')).reduce((n, [, b64]) => n + (b64.length * 3) / 4e3, 0)
    A.ok(kB <= 60 && ids.length >= 4, `${ids.length} logos of ${kB} kB in one file`)
  }
  const week = made('logos-week', 7)
  A.notEqual(week.home[0], was.home[0], 'Home shows other firms')
  A.equal(renewed(week), 0)
  A.equal(renewed(made('logos-other', 0, (l) => l.set(named(200), sha('another').repeat(40)))), 1)
  A.ok(renewed(made('logos-gone', 0, (l) => l.delete(named(5)))) <= 2)
  A.ok(renewed(made('logos-new', 0, (l) => l.set(named(5) + '-b', sha('new').repeat(40)))) <= 2)
})

test('who opens a list gets its logos from its own files, and no logo twice', async () => {
  const { p, asked, errors, c } = await open({ hash: '#firms' }),
    home = await p.evaluate(() => Copy.files.logos[0][0])
  await whole(p)
  await until(p, () => Object.keys(App.D.logos).length === 50)
  await p.waitForLoadState('networkidle')
  A.equal(asked[home], undefined)
  A.deepEqual(errors, [])
  await c.close()
})

test('a logo takes the place of its letters without a drawing, and the page is what a drawing makes', async () => {
  const pictures = gate(),
    { p, errors, c } = await open({ hash: '#firms', answer: (at) => (/logos-/.test(at) ? pictures.held : null) })
  await whole(p)
  A.equal(await p.locator('#main img.mono').count(), 0)
  A.ok(await p.locator('#main .mono[data-logo]').count())
  await p.evaluate(() => {
    const { draw } = Kit
    window.draws = 0
    Kit.draw = (...a) => (draws++, draw(...a))
  })
  pictures.open()
  await until(p, () => Object.keys(App.D.logos).length === 50)
  const main = () => p.locator('#main').innerHTML(),
    had = await main()
  A.equal(await p.evaluate(() => draws), 0)
  A.equal(await p.locator('#main [data-logo]').count(), 0)
  A.equal(await p.locator('#main .title img.mono').count(), 50)
  await p.evaluate(() => App.render())
  A.equal(await main(), had)
  A.deepEqual(errors, [])
  await c.close()
})

test('what counts as one with a last change is there from the start, and what was taken back is not', async () => {
  const lists = gate(),
    dir = copy('beside', (d) => {
      d.rest.campusAt = ''
      const night = (id, School) => ({ id, type: 'event', values: { Event: 'Info night', Firm: firms[2], School, Date: day(-3), Time: '18:00' } })
      d.records.push(night('EVT-0002', 'North College'), night('EVT-0003', 'South College'))
      const told = { at: NOW, by: 'CAL', field: '', old: '', source: '' }
      d.activity.unshift(
        { ...told, id: 'c1', record: 'FRM-007', label: firms[7], value: firms[7], undone: true },
        { ...told, id: 'c2', record: 'EVT-0002', label: 'Info night', value: 'Info night' },
      )
    }),
    { p, c } = await open({ dir: () => dir, answer: (at) => (/(records|list|more)-/.test(at) ? lists.held : null) }),
    latest = () => p.locator('[data-key="hc-review"]').innerText()
  await p.waitForSelector('[data-key="hc-review"] a.item img')
  const early = await latest()
  A.match(early, /Info night/)
  A.match(early, /2 schools/)
  A.ok(!early.includes(firms[7]))
  A.doesNotMatch(await p.locator('#nav .asof').innerText(), /saved/)
  lists.open()
  await whole(p)
  await until(p, () => /saved/.test(document.querySelector('#nav .asof').innerText))
  A.equal(await latest(), early)
  await c.close()
})

test('a change that is unlike the others comes out as it went in, and a value that cannot be kept stops the packer', async () => {
  const odd = [
      { id: 'o1', at: NOW, by: 'you', record: 'FRM-950', label: 'A firm that is gone', field: 'HQ', old: 'Oslo', value: '', source: 'https://gone.example' },
      { id: 'o2', at: '', by: 'you', record: 'FRM-003', label: '', field: 'HQ', old: '', value: 0, source: '' },
      { id: 'o3', at: NOW, by: 'you', record: 'FRM-003', label: 'An older name', field: 'HQ', old: 'a', value: null, source: '' },
      { id: 'o4', at: NOW, by: 'you', record: 'FRM-003', label: 'One without a value', field: 'HQ', old: 'a', source: '' },
    ],
    dir = copy('odd', (d) => d.activity.splice(1, 0, ...odd)),
    { p, errors, c } = await open({ dir: () => dir })
  await whole(p)
  const got = await p.evaluate(() => App.D.activity.slice(0, 6))
  A.deepEqual(
    got.map(({ id, quote, ...a }) => a),
    [activity[0], ...odd, activity[1]].map(({ id, quote, ...a }) => a),
  )
  A.deepEqual(errors, [])
  await c.close()
  A.throws(() => copy('nameless', (d) => delete d.activity[1].record), /names no record/)
  copy('null', (d) => d.records.forEach((r) => r.type === 'program' && (r.values.Deadline = null)))
  A.throws(() => copy('zero', (d) => (d.records[2].values.HQ = 0)), /FRM-002, HQ: the copy cannot hold 0/)
})

test('a tap that has to wait goes on only for someone who is still there', async () => {
  for (const then of ['waits', 'moves', 'puts it away']) {
    const lists = gate(),
      { p, errors, c } = await open({ answer: (at) => (/list-/.test(at) ? lists.held : null) })
    await until(p, () => document.querySelector('#main a.item b'))
    await p.click('[data-key="hc-due"] footer a')
    await p.waitForSelector('#toast :text("still on its way")')
    if (then === 'moves') await p.click('#nav a[href="#firms"]')
    if (then === 'puts it away') await p.click('#toastNo')
    lists.open()
    await whole(p)
    if (then !== 'puts it away') await p.waitForSelector('#main:not([aria-busy]) .grid')
    A.equal(await p.evaluate(() => location.hash), { waits: '#programs', moves: '#firms', 'puts it away': '' }[then])
    await until(p, () => !document.querySelector('#toast').textContent)
    A.deepEqual(errors, [])
    await c.close()
  }
})

test('while something did not load, Search and a tap that waits say so, and the network coming back is enough', async () => {
  for (const part of [/records-/, /list-/]) {
    let down = true
    const { p, errors, c } = await open({ answer: (at) => down && part.test(at) && 'refuse' })
    await p.waitForSelector('#toastDo')
    await p.click('#toastNo')
    await until(p, () => !document.querySelector('#toast').textContent) // the clock stands still here: the next message would go with this one
    await p.click('#nav [data-do=find]')
    await p.keyboard.type('birch')
    A.match(await p.locator('#findlist').innerText(), /Check your connection[^]*Try again/)
    A.doesNotMatch(await p.locator('#findlist').innerText(), /Ask the assistant/, 'a name nobody could look up yet is no question')
    await p.keyboard.press('Escape')
    if (part.test('list-')) {
      await p.click('[data-key="hc-due"] footer a')
      await p.waitForSelector('#toast :text("Check your connection")')
    } else {
      await p.evaluate(() => App.acts.reload())
      await p.waitForSelector('#toastDo')
    }
    down = false
    await p.evaluate(() => dispatchEvent(new Event('online')))
    await whole(p)
    await until(p, () => !/Check your connection/.test(document.querySelector('#toast').textContent), null)
    A.deepEqual(errors, [])
    await c.close()
  }
})

test('the network that comes back during the last try is not missed, nor a copy that was renewed', async () => {
  /* The third try for the file of the lists is held, or the fourth time it is asked for: whether it is gone for good. */
  for (const [n, says] of [
    [3, 'refuse'],
    [4, 'refuse'],
    [3, 'gone'],
  ]) {
    let down = true,
      pressed = false,
      tries = 0
    const last = gate(),
      { p, errors, c } = await open({
        answer: async (at) => {
          if (!down || !/list-/.test(at)) return
          if (pressed && ++tries === n) await last.held
          return pressed ? says : 'refuse'
        },
      })
    await p.waitForSelector('#toastDo')
    await p.click('#toastNo')
    await until(p, () => !document.querySelector('#toast').textContent)
    pressed = true
    await p.click('[data-key="hc-due"] footer a')
    while (tries < n) await p.waitForTimeout(20)
    down = says === 'gone'
    await p.evaluate(() => dispatchEvent(new Event('online')))
    last.open() // it was asked for before the network came back, so the answer is the old one
    if (says === 'gone') {
      await until(p, () => /renewed since you opened it/.test(document.querySelector('#toast').textContent + document.querySelector('#main').textContent))
      A.equal(tries, 4)
    } else await whole(p)
    A.deepEqual(errors, [])
    await c.close()
  }
})

test('of what waits for the two script files and for the records, only the newest press goes on', async () => {
  const lists = gate(),
    rest = gate(),
    { p, errors, c } = await open({ answer: (at) => (/list-/.test(at) ? lists.held : /more-/.test(at) ? rest.held : null) })
  await until(p, () => document.querySelector('#main a.item b'))
  await p.evaluate(() => {
    window.did = []
    App.waits('more', () => did.push('more'))
    App.waits('list', () => did.push('list'))
  })
  await p.waitForSelector('#toast :text("still on its way")')
  lists.open()
  await until(p, () => did.length)
  await until(p, () => !document.querySelector('#toast').textContent)
  await p.evaluate(() => {
    App.waits('more', () => did.push('old'))
    App.waits('more', () => did.push('new'))
  })
  rest.open()
  await whole(p)
  await until(p, () => did.length > 1)
  A.deepEqual(await p.evaluate(() => did), ['list', 'new'])
  A.deepEqual(errors, [])
  await c.close()

  /* On a list that has only its columns: what was pressed there is not done to someone who went on. */
  const all = gate(),
    q = await open({ hash: '#programs', answer: (at) => (/records-/.test(at) ? all.held : null) })
  await until(q.p, () => document.readyState !== 'loading' && document.querySelector('#main .howmany .count'))
  await q.p.evaluate(() => (App.acts.copyall = () => (window.copied = true)))
  await q.p.click('#export')
  await q.p.click('[data-do=copyall]')
  await q.p.click('#nav a[href="#firms"]')
  all.open()
  await whole(q.p)
  A.equal(await q.p.evaluate(() => window.copied), undefined)
  A.deepEqual(q.errors, [])
  await q.c.close()
})

test('when the last scripts do not come the list stays, and what needs them says so', async () => {
  let down = true
  const { p, errors, c } = await open({ hash: '#firms', answer: (at) => down && /more-/.test(at) && 'refuse' })
  await until(p, () => document.readyState !== 'loading' && App.D.trouble)
  A.ok(await p.locator('#main:not([aria-busy]) .grid td.title').count())
  await p.evaluate(() => App.askNow('which firms are new'))
  await p.waitForSelector('#toast :text("Check your connection")')
  down = false
  await p.click('#toastDo')
  await whole(p)
  A.deepEqual(errors, [])
  await c.close()
})

test('the logos that were given up come when the network is back', async () => {
  let down = true
  const { p, errors, c } = await open({ hash: '#firms', answer: (at) => down && /logos-/.test(at) && 'refuse' })
  await whole(p)
  for (let i = 0; i < 4; i++) {
    await p.evaluate(() => App.render())
    await p.waitForTimeout(700) // each pack gives up after its tries
  }
  const had = await p.evaluate(() => document.querySelectorAll('#main .grid img').length) // those of Home, which are in the page
  down = false
  await p.evaluate(() => dispatchEvent(new Event('online')))
  await until(p, (had) => document.querySelectorAll('#main .grid img').length > had, had)
  A.deepEqual(errors, [])
  await c.close()
})

test('scripts that stall are asked for again, and a page that is not the history is not kept as it', async () => {
  const never = new Promise(() => {}),
    first = await open({
      hash: '#firms',
      answer: (at, n) => (/more-/.test(at) && n === 1 ? never : null),
      init: () => {
        const wait = setTimeout
        window.setTimeout = (f, ms, ...a) => wait(f, ms === 45e3 ? 500 : ms, ...a)
      },
    })
  await whole(first.p)
  A.deepEqual(first.errors, [])
  await first.c.close()
  const { p, c } = await open({ answer: (at, n) => /history-/.test(at) && n === 1 && 'other' })
  await whole(p)
  await c.close()
})

test('a file that stops coming is asked for again', async () => {
  const never = new Promise(() => {}),
    { p, asked, c } = await open({
      hash: '#firms',
      answer: (at, n) => (/(records|firms)-/.test(at) && n === 1 ? never : null),
      init: () => {
        const wait = setTimeout
        window.setTimeout = (f, ms, ...a) => wait(f, ms === 15e3 ? 200 : ms, ...a)
      },
    })
  await whole(p)
  for (const x of [/records-/, /firms-/]) A.ok(Object.entries(asked).find(([at]) => x.test(at))[1] > 1)
  await c.close()
})

test('a browser that keeps files badly is no hindrance', async () => {
  const slow = await open({
    init: () => {
      IDBObjectStore.prototype.get = () => ({})
    },
  })
  await whole(slow.p)
  await slow.c.close()
  /* One that answers while the page is busy with something long is not taken for one that never does. */
  const long = () => {
    const { get } = IDBObjectStore.prototype
    IDBObjectStore.prototype.get = function (k) {
      const real = get.call(this, k),
        r = {}
      real.onsuccess = () => setTimeout(() => ((r.result = real.result), r.onsuccess()), 50)
      queueMicrotask(() => {
        const t = performance.now()
        while (performance.now() - t < 1100);
      })
      return r
    }
  }
  const busy = await open({ init: long })
  await whole(busy.p)
  await until(busy.p, () => localStorage.getItem('crm-copy'))
  await busy.p.waitForTimeout(300)
  const kept = await open({ context: busy.c, init: long })
  await whole(kept.p)
  A.deepEqual(Object.keys(kept.asked).filter((at) => /records-/.test(at)), [])
  await busy.c.close()
  const { p, c } = await open(),
    all = (mode, run) =>
      p.evaluate(
        ([mode, run]) =>
          new Promise((done) => {
            indexedDB.open('crm-copy', 1).onsuccess = ({ target }) => {
              const s = target.result.transaction('files', mode).objectStore('files')
              s.getAllKeys().onsuccess = (e) => {
                if (run) for (const k of e.target.result) s.put(new Blob(['null']), k)
                s.transaction.oncomplete = () => done(e.target.result)
              }
            }
          }),
        [mode, run],
      )
  await whole(p)
  await until(p, () => Object.keys(App.D.logos).length === 50)
  while (!(await all('readonly')).some((k) => /history-/.test(k))) await p.waitForTimeout(50)
  await all('readwrite', true)
  for (const again of [true, false]) {
    const next = await open({ context: c })
    await whole(next.p)
    A.equal(Object.keys(next.asked).some((at) => /records-/.test(at)), again, 'what was kept wrongly is fetched, once')
    await next.p.waitForTimeout(300)
    await next.p.close()
  }
  await c.close()
})

test('a host that answers a missing file with a page has a renewed copy too, and Ask says the same', async () => {
  for (const part of [/(records|firms)-/, /list-/]) {
    const { p, c } = await open({ hash: '#firms', dir: () => fast, answer: (at) => part.test(at) && 'page' })
    await p.waitForSelector('#main [data-do=reload]')
    A.match(await main(p), /renewed since you opened it/)
    await c.close()
  }
  const dir = copy('ask', undefined, (from) => {
      const load = path.join(from, 'js/load.js')
      fs.writeFileSync(load, fs.readFileSync(load, 'utf8').replace("  'start',", "  'ask/asker',\n  'start',"))
      fs.mkdirSync(path.join(from, 'js/ask'))
      fs.writeFileSync(
        path.join(from, 'js/ask/asker.js'),
        `const Asker = (() => {
          const get = async (path, kind) => { const r = await fetch(path); if (r.ok) return r[kind](); throw new Error('Check your connection') }
          return { ask: () => get('data/ask.json', 'json') }
        })()`,
      )
      fs.writeFileSync(path.join(from, 'data/ask.json'), '{"tables":1}')
    }),
    { p, c } = await open({ dir: () => dir })
  await whole(p)
  A.deepEqual(await p.evaluate(() => Data.ask()), { tables: 1 })
  fs.rmSync(path.join(dir, fs.readdirSync(path.join(dir, 'data')).map((f) => 'data/' + f).find((f) => /ask-/.test(f))))
  A.match(await p.evaluate(() => Data.ask().catch((e) => e.message)), /renewed since you opened it/)
  await p.waitForSelector('#toast :text("Load it again")')
  await c.close()
})

test('what the first question needs comes when Ask is opened, after what the screen shows, and an asker.js of another shape is left alone', async () => {
  const make = (name, load) =>
      copy(name, undefined, (from) => {
        const js = path.join(from, 'js/load.js')
        fs.writeFileSync(js, fs.readFileSync(js, 'utf8').replace("  'start',", "  'ask/asker',\n  'start',"))
        fs.mkdirSync(path.join(from, 'js/ask'))
        fs.writeFileSync(
          path.join(from, 'js/ask/asker.js'),
          `const Asker = (() => {
  window.did = []
  async function get(path, kind) {
    for (let left = 2; ; left--)
      try {
        const r = await fetch(path)
        if (r.ok) return await r[kind]()
        throw new Error(r.status)
      } catch {
        if (!left) throw new Error('What Ask needs did not load.')
      }
  }
  let loading = null,
    known = null
  async function know(step) {
    if (!loading) {
      step('Loading the records for Ask, once')
      loading = get('data/ask.json', 'json')
      loading.catch(() => (loading = null))
    }
    return (known = await loading)
  }
  async function run(k, name, sql) {
    did.push([App.D.late, k.tables, name, sql])
    if (window.broken) throw new Error('no database')
  }
  return {
    ask: {
      ${load}
      send: async (step = () => {}) => run(await know(step), 'seen', 'SELECT 2'),
    },
  }
})()
`,
        )
        fs.writeFileSync(path.join(from, 'data/ask.json'), '{"tables":1}')
      }),
    warm = make('warm', 'load: async () => ({ by: "claude", threads: [] }),')
  for (const broken of [false, true]) {
    const history = gate(),
      { p, asked, errors, c } = await open({ dir: () => warm, init: broken ? () => (window.broken = true) : undefined, answer: (at) => (/history-/.test(at) ? history.held : null) })
    await until(p, () => App.D.loaded)
    await p.click('#nav a[href="#ask"]')
    await p.waitForTimeout(500)
    A.ok(!Object.keys(asked).some((at) => /ask-/.test(at)))
    history.open()
    await until(p, () => did.length)
    A.deepEqual(await p.evaluate(() => did), [[false, 1, 'seen', 'SELECT 1']])
    A.deepEqual(errors, [])
    await c.close()
  }
  /* A load that stalls while nobody has asked yet does not hold up the question, which says what it waits for. */
  const never = new Promise(() => {}),
    stalled = await open({
      dir: () => warm,
      answer: (at, n) => (/ask-/.test(at) && n === 1 ? never : null),
      init: () => {
        const wait = setTimeout
        window.setTimeout = (f, ms, ...a) => wait(f, ms === 15e3 ? 1000 : ms, ...a)
      },
    })
  await whole(stalled.p)
  await stalled.p.click('#nav a[href="#ask"]')
  await stalled.p.waitForTimeout(400)
  const said = await stalled.p.evaluate(async () => {
    const said = []
    await Data.ask.send((x) => said.push(x))
    return [said, did.at(-1)[3]]
  })
  A.deepEqual(said, [['Loading the records for Ask, once'], 'SELECT 2'])
  await stalled.c.close()
  /* A copy that was renewed is no news to somebody who only opened Ask. */
  const gone = await open({ dir: () => warm, answer: (at) => (/ask-/.test(at) ? 'gone' : null) })
  await whole(gone.p)
  await gone.p.click('#nav a[href="#ask"]')
  await gone.p.waitForTimeout(800)
  A.equal(await gone.p.evaluate(() => document.querySelector('#toast').textContent), '')
  A.match(await gone.p.evaluate(() => Data.ask.send().catch((e) => e.message)), /renewed since you opened it/)
  A.match(await gone.p.evaluate(() => document.querySelector('#toast').textContent), /renewed since you opened it/)
  await gone.c.close()

  const other = make('other', 'async load() { return { by: "claude", threads: [] } },'),
    { p, asked, errors, c } = await open({ dir: () => other })
  await whole(p)
  await p.click('#nav a[href="#ask"]')
  await p.waitForTimeout(500)
  A.ok(!Object.keys(asked).some((at) => /ask-/.test(at)))
  A.deepEqual(errors, [])
  await c.close()
})

test('the packer never touches the copy it reads, and leaves the last one alone when it cannot finish', () => {
  const from = path.join(tmp, 'one'),
    all = (d) => fs.readdirSync(d, { recursive: true }).sort().join(),
    was = [all(from), all(fast)]
  for (const out of [from, path.join(from, 'out'), tmp]) A.throws(() => pack(from, out), /apart from COPY/)
  const bad = path.join(tmp, 'bad')
  fs.cpSync(from, bad, { recursive: true })
  fs.rmSync(path.join(bad, 'js/kit.js'))
  A.throws(() => pack(bad, fast))
  const project = path.join(tmp, 'project') // it has data/ too
  fs.mkdirSync(path.join(project, 'data'), { recursive: true })
  fs.writeFileSync(path.join(project, 'data/crm.json'), '{}')
  const site = path.join(tmp, 'site')
  fs.cpSync(fast, site, { recursive: true })
  fs.mkdirSync(path.join(site, '.git'))
  fs.rmSync(path.join(fast, 'logo.svg'))
  pack(from, fast) // over the last one, which is its own
  A.ok(fs.existsSync(path.join(fast, 'logo.svg')))
  for (const out of [bad, project, site]) A.throws(() => pack(from, out), /holds something else/)
  A.ok(fs.existsSync(path.join(project, 'data/crm.json')))
  A.deepEqual([all(from), all(fast)], was)
  A.ok(!fs.readdirSync(tmp).some((f) => f.startsWith('.')), 'nothing half made is left')
})
describe('the shared copy', { concurrency: 4 }, () => all.forEach((x) => run(...x)))
