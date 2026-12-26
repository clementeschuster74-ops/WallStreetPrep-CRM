/* Every flow, in a real browser, on the invented records of preview.html. Build it first: python3 crm/ui/build.py
   node --test crm/ui/tests/check-flows.cjs   (needs Playwright) */
const { chromium } = require('playwright'),
  { describe, test, before, after } = require('node:test'),
  A = require('node:assert/strict'),
  fs = require('fs'),
  path = require('path')
/* Over http, as the app is: a browser does not keep storage reliably for a page opened from a file. */
const web = require('http').createServer((_, r) => {
  r.setHeader('Content-Type', 'text/html; charset=utf-8')
  r.end(fs.readFileSync(path.join(__dirname, '../preview.html')))
})
let URL_, browser
describe('flows', { concurrency: 4 }, () => {
  before(async () => {
    await new Promise((r) => web.listen(0, '127.0.0.1', r))
    URL_ = `http://127.0.0.1:${web.address().port}/`
    browser = await chromium.launch()
  })
  after(async () => {
    await browser.close()
    web.close()
  })
  /* What the Internships page shows first. */
const coming = (r) => r.type === 'program' && r.values.Cycle === 'Summer 2028' && r.values.Region === 'US' // the season and the region the list starts on
const flow = (name, hash, run, o = {}) =>
    test(name, async () => {
      const c = await browser.newContext({
          viewport: { width: o.w || 1440, height: o.h || 900 },
          reducedMotion: 'reduce',
          colorScheme: o.dark ? 'dark' : 'light',
        }),
        p = await c.newPage(),
        bad = []
      p.setDefaultTimeout(6000)
      p.on('pageerror', (e) => bad.push(e.message))
      p.on('console', (m) => m.type() === 'error' && !/favicon/.test(m.location().url) && bad.push(m.text()))
      try {
        await p.addInitScript(() => {
          try {
          } catch {}
        })
        await p.goto(URL_ + '#' + hash)
        await p.waitForSelector('#main h1:not([aria-busy] h1)')
        const data = () => p.evaluate(() => JSON.parse(JSON.stringify(App.D))),
          saved = async (type, name) =>
            (await data()).records.find((r) => r.type === type && Object.values(r.values).includes(name))
        const toast = (t) => p.waitForSelector(`#toast:has-text(${JSON.stringify(t)})`),
          undo = () => p.click('#toastDo')
        await run(p, { data, saved, toast, undo })
        A.deepEqual(bad, [])
      } finally {
        await c.close()
      }
    })
  const add = async (p, text) => {
    await p.keyboard.press('n')
    await p.fill('#addbox', text)
  }

  flow('what is drawn again as it was takes back what was done to it by hand, and equal neighbours both stay', 'home', async (p) => {
    const got = await p.evaluate(() => {
      const at = document.body.appendChild(document.createElement('div')),
        $ = (q) => at.querySelector(q),
        markup = new Kit.Safe(
          '<div><p><input id="tick" type="checkbox"><input id="ticked" type="checkbox" checked><input id="word" value="Alder"></p>' +
            '<p><textarea id="note">Alder</textarea><select id="pick"><option>One</option><option selected>Two</option></select></p>' +
            '<details id="more"><summary>More</summary>Rest</details><p><b id="mark" class="a">Alder</b></p>' +
            '<ul><li data-key="k">1</li><li data-key="k">2</li></ul></div>',
        ),
        now = () => [$('#tick').checked, $('#ticked').checked, $('#word').value, $('#note').value, $('#pick').value, $('#more').open, $('#mark').outerHTML, $('ul').textContent]
      Kit.draw(at, markup)
      const was = now(),
        parts = ['#tick', '#word', '#more', '#mark', 'ul'].map($)
      $('#tick').checked = true
      $('#ticked').checked = false
      $('#word').value = $('#note').value = 'Birch'
      $('#pick').value = 'One'
      $('#more').open = true
      $('#mark').style.left = '5px'
      $('#mark').classList.add('b')
      $('#mark').firstChild.splitText(2)
      const hand = now()
      Kit.draw(at, markup)
      const again = now(),
        same = ['#tick', '#word', '#more', '#mark', 'ul'].every((q, i) => $(q) === parts[i])
      at.remove()
      return { was, hand, again, same }
    })
    A.deepEqual(got.was, [false, true, 'Alder', 'Alder', 'Two', false, '<b id="mark" class="a">Alder</b>', '12'])
    got.was.slice(0, 7).forEach((x, i) => A.notEqual(got.hand[i], x))
    A.deepEqual(got.again.map((x) => (typeof x === 'string' ? x.replace(' style=""', '') : x)), got.was)
    A.ok(got.same, 'the same parts, not new ones')
  })

  /* Programs stand in one row for each firm. Under each firm's own heading every program has a row of its own. */
  const apart = (p) => p.evaluate(() => App.acts.by({ dataset: { f: 'Firm' } }))
  flow(
    'tracker on a phone: nothing in a card is drawn over the rest',
    'home',
    async (p) => {
      await p.evaluate(() => App.openList('program', { look: 'tracker' }))
      await p.waitForSelector('.tracker .refchip')
      const over = await p.locator('.tracker tbody tr:not(.grouphead, .more)').evaluateAll((rows) =>
        rows.flatMap((r) => {
          const l = [...r.querySelectorAll('td > *')]
            .map((x) => [x, x.getBoundingClientRect()])
            .filter(([, b]) => b.width)
          return l.flatMap(([x, a], i) =>
            l
              .slice(i + 1)
              .filter(
                ([, b]) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1,
              )
              .map(([y]) => `${x.innerText} / ${y.innerText}`),
          )
        }),
      )
      A.deepEqual(over, [])
    },
    { w: 390, h: 844 },
  )

  flow(
    'pictures: a record’s own, else its firm’s or university’s, else first letters',
    'home',
    async (p) => {
      const of = (type) => p.evaluate((t) => App.D.records.filter((r) => r.type === t).map((r) => r.id), type)
      const [firm, bad] = await of('firm'),
        [own, plain] = await of('club')
      await p.evaluate(
        ({ firm, bad, own, plain }) => {
          const svg = (c) =>
              'data:image/svg+xml,' +
              encodeURIComponent(
                `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 20"><path fill="${c}" d="M0 0h90v20H0z"/></svg>`,
              ),
            school = App.D.records.find((r) => r.type === 'school')
          App.rec(plain).values.School = school.values.School
          App.take({
            ...App.D,
            logos: { [firm]: svg('#111'), [bad]: '/logos/gone.png', [own]: svg('#222'), [school.id]: svg('#333') },
          })
          App.render()
        },
        { firm, bad, own, plain },
      )
      const mark = (id) => p.locator(`tr:has(td.title a[data-id="${id}"]) td.title .mono`)
      await p.evaluate(() => App.openList('firm'))
      A.match(await mark(firm).getAttribute('src'), /%23111/)
      await p.waitForSelector(`tr:has(td.title a[data-id="${bad}"]) td.title i.mono`)
      A.equal(await mark(firm).evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(255, 255, 255)')
      await p.evaluate(() => App.openList('club'))
      A.match(await mark(own).getAttribute('src'), /%23222/)
      A.match(await mark(plain).getAttribute('src'), /%23333/)
    },
    { dark: true },
  )

  flow(
    'a deadline that waits for a yes shows in the lists, and the soonest comes first in Updates',
    'home',
    async (p) => {
      const day = (n) => p.evaluate((n) => Kit.plus(Kit.today(), n), n),
        soon = await day(5),
        later = await day(40)
      const id = await p.evaluate(
        ({ soon, later }) => {
          const l = App.D.records.filter((r) => r.type === 'program' && App.isOpen(r)),
            [a, b] = l
          delete a.values.Deadline
          b.values.Deadline = soon
          b.postings = [{ link: 'https://jobs.example/1', due: soon, ends: true, read: soon }]
          const ask = (id, v) => ({
            id,
            kind: 'change',
            type: 'program',
            record: a.id,
            column: 'Deadline',
            old: '',
            new: v,
            url: 'https://jobs.example/2',
            by: 'watcher',
            state: 'open',
            found: new Date().toISOString(),
          })
          const row = (id, d) => ({
            ...ask(id, ''),
            kind: 'new',
            record: '',
            column: '',
            row: { ...b.values, 'Program name': 'Program ' + id, Deadline: d },
          })
          App.take({ ...App.D, queue: [row('later', later), row('none', ''), ask('soon', soon)] })
          App.openList('program', { look: 'tracker', where: { Firm: [a.values.Firm] } })
          return { a: a.id, b: b.id }
        },
        { soon, later },
      )
      const says = await p.evaluate((d) => `May close ${Kit.day(d)} needs your yes`, soon)
      A.ok((await p.locator('.tracker').innerText()).replace(/\s+/g, ' ').includes(says), 'tracker')
      await p.evaluate(() => App.openList('program', { look: 'table' }))
      await apart(p)
      A.ok((await p.locator(`tr[data-key="tr-${id.a}"]`).innerText()).replace(/\s+/g, ' ').includes(says), 'list')
      await p.setViewportSize({ width: 390, height: 844 })
      A.ok(await p.locator(`tr[data-key="tr-${id.a}"] :is(.when, .stamp)`).first().isVisible(), 'on a phone too')
      await p.evaluate(() => App.go('updates'))
      A.deepEqual(await p.locator('.decide').evaluateAll((l) => l.map((e) => e.dataset.key)), [
        'q-soon',
        'q-later',
        'q-none',
      ])
      await p.evaluate((id) => App.go(id), id.b)
      A.match(await p.locator('.next').innerText(), /Apply before/)
    },
  )

  flow(
    'evidence: a long link stays inside a phone',
    'home',
    async (p) => {
      await p.evaluate(() => {
        const r = App.D.records.find((r) => r.type === 'program'),
          url = 'https://jobs.example/recruiting/' + 'a-very-long-name-'.repeat(12)
        r.values['Application link'] = url
        r.from = { 'Application link': { url, at: new Date().toISOString(), by: 'you', quote: 'x'.repeat(200) } }
        App.take({ ...App.D })
        App.go('evidence')
      })
      await p.waitForSelector('.grid')
      A.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
    },
    { w: 320, h: 700 },
  )

  flow('evidence: the search is right whatever was typed before, and after a change', 'home', async (p) => {
    await p.evaluate(() => {
      const [a, b] = App.D.records.filter((r) => r.type === 'firm'),
        both = { url: 'https://pages.example/one', at: '2020-01-01T10:00:00Z', by: 'you', quote: '' } // one source, two records
      a.from = { Firm: both }
      b.from = { Firm: both, HQ: both }
      Object.assign(a.values, { Firm: 'Alder Test Bank' })
      Object.assign(b.values, { Firm: 'Birch Test Bank', HQ: 'Old Town' })
      App.take({ ...App.D })
      App.go('evidence')
    })
    await p.waitForSelector('.grid')
    const find = async (q) => {
      await p.fill('#q', q)
      return p.locator('.grid tbody tr').evaluateAll((l) => l.map((r) => ['title', 'Field', 'Value'].map((n) => r.querySelector(n === 'title' ? 'td.title' : `[data-l=${n}]`).textContent.trim()).join(': ')))
    }
    A.equal((await find('alder test')).length, 1)
    A.equal((await find('birch test')).length, 2)
    A.match((await find('birch test old')).join(), /Birch Test Bank.*: HQ: Old Town$/)
    /* Folded once: the next letters read what is there. */
    const again = await p.evaluate(() => {
      const q = document.querySelector('#q'),
        fold = Rules.fold
      let n = 0
      Rules.fold = (x) => (n++, fold(x))
      q.value = 'birch'
      q.dispatchEvent(new Event('input', { bubbles: true }))
      Rules.fold = fold
      return n
    })
    A.ok(again < 5, again)
    /* A record that changed, while the search stands. */
    await p.fill('#q', 'test')
    await p.evaluate(() => {
      const b = App.D.records.find((r) => r.values.HQ === 'Old Town')
      App.take({ ...App.D, records: App.D.records.map((r) => (r === b ? { ...b, values: { ...b.values, HQ: 'New Town' } } : r)) })
      App.render()
    })
    A.equal((await find('old town')).length, 0)
    A.equal((await find('birch new town')).length, 1)
    /* The same records with their history, which can come after them. */
    await p.evaluate(() => {
      const b = App.D.records.find((r) => r.values.HQ === 'New Town')
      b.from = { HQ: { ...b.from.HQ, quote: 'Head office moved' } }
      App.D.activity = [...App.D.activity]
      App.render()
    })
    A.equal((await find('head office moved')).length, 1)
    A.equal((await find('birch')).length, 1)
    /* A field that got another name on the Fields page. */
    await p.evaluate(() => {
      Rules.fieldOf('firm', 'HQ').label = 'Main office'
      App.go('fields')
    })
    await p.waitForSelector('.fieldlist')
    await p.evaluate(() => App.go('evidence'))
    await p.waitForSelector('.grid')
    A.match((await find('birch main office')).join(), /: Main office: New Town$/)
  })

  flow('evidence: the newest first, counted by kind, and never older than the records', 'home', async (p) => {
    const go = (s) => p.evaluate((s) => App.go(s), s),
      rows = async () => {
        await go('evidence')
        await p.waitForSelector('.grid')
        return p.locator('.grid tbody tr').evaluateAll((l) => l.map((r) => r.dataset.key))
      },
      tabs = () => p.locator('[data-do=evkind]').evaluateAll((l) => l.map((b) => [b.dataset.name, b.textContent.replace(/\D/g, '')].join(':')))
    const ids = await p.evaluate(() => {
      const l = ['firm', 'firm', 'school'].map((t, i, all) => App.D.records.filter((r) => r.type === t)[all.slice(0, i).filter((x) => x === t).length]),
        fact = (at, url = 'https://pages.example/a') => ({ at, url, by: 'you', quote: '' }),
        from = [{ Firm: fact('2020-01-02'), HQ: fact('2020-01-01', '') }, { Firm: fact('2020-01-02'), Gone: fact('2020-01-09') }, { School: fact('2020-01-03') }]
      App.take({ ...App.D, records: l.map((r, i) => ({ ...r, values: { ...r.values, ...(i === 0 && { HQ: 'Old Town' }) }, from: from[i] })) })
      return l.map((r) => r.id)
    })
    const [a, b, c] = ids
    A.deepEqual(await rows(), [`ev-${c}-School`, `ev-${b}-Firm`, `ev-${a}-Firm`, `ev-${a}-HQ`]) // of two saved together, the last record first; a fact without its value is none
    A.deepEqual((await tabs()).sort(), [':4', 'firm:3', 'none:1', 'school:1'])
    /* Away from the log and back: the same, and after a change what is there now. */
    await go('home')
    A.equal((await rows()).length, 4)
    await go('home')
    await p.evaluate((id) => App.take({ ...App.D, records: App.D.records.map((r) => (r.id === id ? { ...r, from: { HQ: { ...r.from.HQ, at: '2020-01-08' } } } : r)) }), a)
    A.deepEqual(await rows(), [`ev-${a}-HQ`, `ev-${c}-School`, `ev-${b}-Firm`])
    A.deepEqual((await tabs()).sort(), [':3', 'firm:2', 'none:1', 'school:1'])
  })

  flow('tracker: a line for every firm, newest opening first, the rest unfold', 'home', async (p, { data }) => {
    await p.evaluate(() => App.openList('program', { look: 'tracker' }))
    const d = await data(),
      firms = d.records.filter((r) => r.type === 'firm')
    /* One firm of each kind of nothing: found but not decided, announced, board refused, no board. */
    await p.evaluate(() => {
      const own = new Set(App.D.records.filter((r) => r.type === 'program').map((r) => r.values.Firm)),
        kind = App.D.records.find((r) => r.type === 'firm').values['Firm type'],
        mk = (n) => ({
          id: 'FRM-90' + n,
          type: 'firm',
          values: {
            ...App.D.records.find((r) => r.type === 'firm').values,
            [Rules.schema.types.firm.title]: 'Test Firm ' + n,
            'Firm type': kind,
          },
          from: {},
        })
      App.take({
        ...App.D,
        records: [...App.D.records, mk(1), mk(2), mk(3), mk(4)],
        queue: [
          ...App.D.queue,
          {
            id: 'q90',
            state: 'open',
            kind: 'new',
            type: 'program',
            record: '',
            row: { Firm: 'Test Firm 1', 'Program name': 'X' },
            by: 'watcher',
            found: new Date().toISOString(),
          },
        ],
        openings: [...App.D.openings, { firm: 'Test Firm 2', on: Kit.plus(Kit.today(), 9), url: '' }],
        sources: [...App.D.sources, { firm: 'Test Firm 3', name: 'x', read: '', problem: 'Refused' }],
      })
      App.render()
    })
    const line = (n) => p.locator(`.tracker tbody tr:has-text("Test Firm ${n}")`)
    await line(1).locator('a:has-text("1 waiting in Updates")').waitFor()
    await line(2).locator('.pill.soon:has-text("Opens")').waitFor()
    A.equal(await line(3).count(), 0)
    const folds = p.locator('.tracker .more button')
    for (let i = 0; i < (await folds.count()); i++) await folds.nth(i).click()
    await line(3).locator('text=Board can’t be read').waitFor()
    await line(4).locator('text=No board to read').waitFor()
    A.equal(await p.locator('.tracker [data-l="Firm"]').count(), firms.reduce((n, r) => n + r.values['Firm type'].split('; ').length, 4)) // a firm that does two things stands in both groups
    for (const l of await p
      .locator('.tracker tbody')
      .evaluateAll((l) =>
        l.map((b) =>
          [...b.querySelectorAll('tr:not(.grouphead, .more)')]
            .filter((r) => r.querySelector('td.title [data-id]') && r.querySelector('.refchip'))
            .map((r) => r.querySelector('td.title a').dataset.id),
        ),
      )) {
      const rows = l.map((id) => d.records.find((r) => r.id === id)?.values || {}),
        rank = rows.map((v) => ({ Opened: 0, Expected: 1, Estimated: 1, Closed: 2 })[v.Status] ?? 3),
        on = rows.filter((v) => v.Status === 'Opened').map((v) => v['Opened on'] || '')
      A.deepEqual(rank, [...rank].sort())
      A.deepEqual(on, [...on].sort().reverse())
    }
    const more = p.locator('[data-do=trackopen]:not([data-id^=rest])').first(),
      n = +(await more.innerText()),
      was = await p.locator('.tracker tbody tr').count()
    await more.click()
    A.equal(await p.locator('.tracker tbody tr').count(), was + n - 1)
    await more.click()
    A.equal(await p.locator('.tracker tbody tr').count(), was)
  })

  // GOOD TEST: caught full-time jobs that were gone from the Tracker.
  flow('tracker: role and area side by side; under a firm internships before full-time jobs, and investment banking first', 'home', async (p) => {
    const firm = await p.evaluate(() => {
      const l = App.D.records.filter((r) => r.type === 'program').slice(0, 5),
        area = ['Sales and trading', 'Investment banking: M&A and coverage', 'Investment banking: M&A and coverage', '', 'Investment banking: M&A and coverage'],
        firm = App.D.records.find((r) => r.type === 'firm').values.Firm
      l.forEach((r, i) => Object.assign(r.values, { Firm: firm, Status: i === 4 ? 'Closed' : 'Opened', Deadline: '', Cycle: i === 1 ? 'Full-time 2028' : 'Summer 2028', Track: area[i], Division: i === 3 ? 'Healthcare' : '', 'Graduating class': 'December 2028 to June 2029' }))
      App.take({ ...App.D, records: App.D.records.filter((r) => r.type !== 'program' || l.includes(r)) })
      App.openList('program', { look: 'tracker', where: {} })
      return firm
    })
    A.deepEqual(await p.locator('.tracker thead th').allInnerTexts().then((l) => l.map((x) => x.trim())), ['Star', 'Firm', 'Programs', 'Program', 'Role', 'Area', 'Opening', 'Closes', 'Sponsors', 'Location', 'Class year'])
    await p.locator(`.tracker tr:has-text("${firm}") [data-do=trackopen]`).click()
    const say = (n) => p.locator(`.tracker td[data-l="${n}"]`).allInnerTexts().then((l) => l.filter((x) => x !== '–'))
    A.deepEqual(await say('Role'), ['Intern', 'Intern', 'Intern', 'Intern', 'Full-time'])
    A.deepEqual(await say('Area'), ['IB', 'Sales and trading', 'Healthcare', 'IB', 'IB']) // the closed one after the open ones
    A.equal((await say('Class year'))[0], 'Dec ’28–Jun ’29')
  })
  flow('tracker: a past summer stands without full-time jobs, says the day it opened, and the American program speaks for its firm', 'home', async (p) => {
    const firm = await p.evaluate(() => {
      const l = App.D.records.filter((r) => r.type === 'program').slice(0, 4),
        firm = App.D.records.find((r) => r.type === 'firm').values.Firm,
        set = [
          { Cycle: 'Summer 2027', Region: 'UK', Status: 'Opened', Location: '' },
          { Cycle: 'Summer 2027', Region: 'US', Status: 'Closed', 'Opened on': '2025-01-15', Location: 'New York, NY' },
          { Cycle: 'Full-time 2027', Region: 'US', Status: 'Opened' },
          { Cycle: 'Summer 2028', Region: 'US', Status: 'Opened' },
        ]
      l.forEach((r, i) => Object.assign(r.values, { Firm: firm, Deadline: '', 'Opened on': '', 'Program type': '', ...set[i] }))
      App.take({ ...App.D, records: App.D.records.filter((r) => r.type !== 'program' || l.includes(r)) })
      App.openList('program', { look: 'tracker', where: { Kind: ['Internship'], Cycle: ['Summer 2027'] } })
      return firm
    })
    await p.locator(`.tracker tr:has-text("${firm}") [data-do=trackopen]`).click()
    const say = (n) => p.locator(`.tracker tbody:has([data-do=trackopen]) tr:has(td.title a) td[data-l="${n}"]`).allInnerTexts().then((l) => l.slice(0, 2).map((x) => x.trim())) // its own two come first
    A.deepEqual([await say('Role'), await say('Opening'), await say('Closes'), await say('Location')], [['Intern', 'Intern'], ['Jan 15 ’25', 'Open now'], ['Closed', '–'], ['New York, NY', 'UK']])
  })
  // GOOD TEST: caught a note of our own shown as a quote.
  flow('a posting is quoted, our own words about an application form are not', 'home', async (p) => {
    const id = await p.evaluate(() => {
      const r = App.D.records.find((r) => r.type === 'program')
      Object.assign(r.values, { 'Cover letter': 'Required', Pay: '$110,000' })
      const x = (quote) => ({ url: r.values['Application link'], at: new Date().toISOString(), by: 'watcher', quote })
      r.from = {
        ...r.from,
        'Cover letter': x('On the application form: Cover Letter'),
        Pay: x('The salary is $110,000.'),
      }
      location.hash = r.id
      return r.id
    })
    A.ok(id)
    /* The mark after a value says where it came from, with the words of the page in quotation marks. */
    const says = (f) => p.getAttribute(`[data-key="fact-${f}"] .origin`, 'aria-label')
    A.match(await says('Pay'), /“The salary is \$110,000\.”/)
    A.match(await says('Cover letter'), /On the application form: Cover Letter/)
    A.doesNotMatch(await says('Cover letter'), /“/)
  })

  /* Adding */
  flow('a link to a posting: filled in, saved, undone', 'home', async (p, { saved, toast }) => {
    await add(p, 'https://summitferry.example/jobs/5512098')
    await p.waitForSelector('text=Filled in from')
    A.equal(await p.inputValue('[id$="-program-name"]'), '2028 Summer Analyst, Real Assets')
    await p.keyboard.press('Control+Enter')
    await p.waitForSelector('.done')
    A.equal((await saved('program', '2028 Summer Analyst, Real Assets')).values['Visa sponsorship'], 'No')
    await p.click('[data-do=undoadd]')
    await toast('Undone')
    await p.waitForSelector('#addbox')
    A.equal(await saved('program', '2028 Summer Analyst, Real Assets'), undefined)
  })
  flow('a list of questions, then the next thing', 'home', async (p, { data }) => {
    const n = (await data()).records.length
    await add(
      p,
      'Merrow Lane first round\n1. How do you value a company with no profits?\nUse revenue multiples.\n2. Walk me through a merger model.\n3. Walk me through a DCF.',
    )
    await p.waitForSelector('.many')
    await p.click('[data-do=saverows]')
    await p.waitForSelector('.done')
    const d = await data()
    A.equal(d.records.length, n + 2)
    A.equal(
      d.records.find((r) => r.values.Question === 'Walk me through a merger model.').values.Firm,
      'Merrow Lane Partners',
    )
    A.equal(d.records.find((r) => r.values.Question === 'Walk me through a DCF.').values.Firm, 'Harborfield & Co')
    await p.click('#addagain')
    A.equal(await p.evaluate(() => document.activeElement.id), 'addbox')
  })
  flow('one question by hand, its topic follows, then another for the same firm', 'questions', async (p, { saved }) => {
    await p.click('.head [data-do=addtype]')
    await p.keyboard.type('What is a covenant in a loan agreement when creditors lend?')
    await p.waitForSelector('[role=dialog], dialog[open]')
    A.equal(await p.evaluate(() => App.S.add.draft.raw.Topic), 'Restructuring')
    await p.keyboard.press('Control+Enter')
    await p.waitForSelector('.done')
    A.ok(await saved('question', 'What is a covenant in a loan agreement when creditors lend?'))
    await p.click('#addagain')
    await p.waitForSelector('.draft')
  })
  flow(
    'rows from a sheet: saves the good ones, keeps the one to fix, which is then fixed',
    'home',
    async (p, { saved, toast }) => {
      await add(
        p,
        'University\tClub\tType\tWebsite\tTakes new members\nCarrow College\tCarrow Quant Club\tInvesting/Fund\thttps://carrowquant.example\tspring and fall\nLarkin State University\tLarkin Women in Finance\tGeneral finance\thttps://larkinwif.example\tSummer',
      )
      await p.waitForSelector('text=is not one of the choices')
      await p.click('[data-do=saverows]')
      await toast('1 club saved')
      A.ok(await saved('club', 'Carrow Quant Club'))
      A.ok(!(await saved('club', 'Larkin Women in Finance')))
      await p.selectOption('.many-rows select[aria-invalid=true]', 'Fall')
      await p.click('[data-do=saverows]')
      await p.waitForSelector('.done')
      A.equal((await saved('club', 'Larkin Women in Finance')).values['Takes new members'], 'Fall')
    },
  )
  flow('pasting anywhere opens Add', 'programs', async (p) => {
    await p.evaluate(() => {
      const d = new DataTransfer()
      d.setData(
        'text/plain',
        'Hollis Finance Society takes new members in the fall and spring. https://hollisfinance.example/join',
      )
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))
    })
    await p.waitForSelector('.draft')
    A.match(await p.textContent('.draft h3'), /Hollis Finance Society/)
    await p.click('[data-do=saveadd]')
    await p.waitForSelector('.done')
  })
  flow('a page is named by its title: a program, and a guide', 'home', async (p) => {
    await p.evaluate(() => {
      PreviewData.read = async (u) =>
        /ashcombe/.test(u)
          ? {
              title: '2028 Summer Analyst Program | Ashcombe Capital',
              text: 'Insights Careers Spring week Apply now. 2028 Summer Analyst Program in New York. Harborfield & Co is another firm.',
            }
          : { title: 'DCF Model Training: 6 Steps | Prep', text: 'How to build one.' }
    })
    await add(p, 'https://ashcombe.example/jobs/77120')
    await p.waitForSelector('text=Filled in from')
    A.equal(await p.inputValue('[id$="-program-name"]'), '2028 Summer Analyst Program')
    const d = await p.evaluate(() => App.S.add.draft.raw)
    A.equal(d['Program type'], 'Summer analyst')
    A.equal(d.Firm, 'Ashcombe Capital')
    await p.fill('#addbox', 'https://prep.example/dcf-model-training-6-steps-guide')
    await p.waitForFunction(() => App.S.add.draft?.type === 'material' && !App.S.add.reading)
    const m = await p.evaluate(() => App.S.add.draft.raw)
    A.equal(m.Title, 'DCF Model Training: 6 Steps')
    A.equal(m.Topic, 'DCF')
    A.equal(m.Link, 'https://prep.example/dcf-model-training-6-steps-guide')
    await p.click('[data-do=saveadd]')
    await p.waitForSelector('.done')
    A.match(await p.textContent('.done'), /Saved on this computer/)
  })
  flow('files dropped anywhere become material', 'home', async (p, { data }) => {
    await p.evaluate(() => {
      const d = new DataTransfer()
      d.items.add(new File(['x'], 'LBO_practice-set.xlsx'))
      d.items.add(new File(['y'], 'Accounting guide.pdf'))
      dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true }))
    })
    await p.waitForSelector('.many')
    await p.click('[data-do=saverows]')
    await p.waitForSelector('.done')
    const m = (await data()).records.filter((r) => r.type === 'material' && r.values.File)
    A.equal(m.find((r) => r.values.Title === 'LBO practice set').values.Topic, 'LBO')
    A.ok(m.some((r) => r.values.Title === 'Accounting guide'))
  })
  flow('a program at a firm that is not saved: both, in one go', 'home', async (p, { saved }) => {
    await p.keyboard.press('n')
    await p.click('[data-do=blankform][data-type=program]')
    await p.keyboard.type('Pinecrest Advisors')
    await p.click('.combo .pop li >> text=Pinecrest Advisors')
    await p.waitForSelector('.nest')
    const empty = await p.$$('.nest input[type=text]')
    for (const i of empty) if (!(await i.inputValue())) await i.fill('pinecrest.example')
    const pick = async (v) => p.click(`.draft .fields > .field label:text-is("${v}")`)
    await p.fill('[id$="-program-name"]', '2028 Summer Analyst')
    await p.selectOption('.draft .fields > .field:has(> label:text-is("Cycle")) select', 'Summer 2028')
    await pick('US')
    await pick('Expected')
    const f = p.locator('.nest .pick label').first()
    if (await f.count()) await f.click()
    await p.fill('#add-source, [id^=add][id*=source]', 'https://pinecrest.example/students')
    await p.click('[data-do=saveadd]')
    await p.waitForSelector('.done')
    A.ok(await saved('firm', 'Pinecrest Advisors'))
    A.equal((await saved('program', '2028 Summer Analyst')).values.Firm, 'Pinecrest Advisors')
  })
  flow('what is typed survives closing by accident', 'home', async (p) => {
    await add(p, 'Walk me through a merger')
    await p.keyboard.press('Escape')
    await p.keyboard.press('n')
    A.equal(await p.inputValue('#addbox'), 'Walk me through a merger')
  })
  flow('contact details are refused', 'home', async (p) => {
    await p.keyboard.press('n')
    await p.click('[data-do=blankform][data-type=question]')
    await p.keyboard.type('Email jo@firm.example about it')
    await p.click('[data-do=saveadd]')
    await p.waitForSelector('.draft .bad')
    A.ok(await p.$('.draft'))
  })

  /* Records and lists */
  flow(
    'a field is changed in place, with where it says so, and undone',
    'PRG-0009',
    async (p, { data, toast, undo }) => {
      const v = async () => (await data()).records.find((r) => r.id === 'PRG-0009')
      const was = (await v()).values.Location
      await p.click('[data-do=edit][data-f=Location]')
      await p.keyboard.type('Dublin')
      await p.keyboard.press('Enter')
      await toast('Location saved')
      A.equal((await v()).values.Location, 'Dublin')
      A.equal((await v()).from.Location.by, 'you')
      await undo()
      await toast('Undone')
      A.equal((await v()).values.Location, was)
    },
  )
  flow('open a row beside the list, move with the keyboard, close', 'programs', async (p) => {
    await p.click('td.title a >> nth=1')
    A.equal(await p.evaluate(() => document.querySelector('#peek h2') === document.activeElement), true)
    const one = await p.textContent('#peek h2')
    await p.keyboard.press('j')
    await p.waitForFunction((one) => ![one, undefined].includes(document.querySelector('#peek h2')?.textContent), one)
    await p.keyboard.press('Escape')
    await p.waitForSelector('#peek', { state: 'hidden', timeout: 2000 }) // it closes by going back, which takes a moment
  })
  flow('next and previous beside the list: the same tab, and the list is not drawn for it', 'programs', async (p) => {
    await p.click('td.title a >> nth=1')
    const state = () =>
      p.evaluate(() => {
        const on = document.activeElement.getAttribute('aria-label'),
          page = () => document.querySelector('#peek').innerHTML + document.querySelector('#main').innerHTML,
          was = page(),
          n = window.drawn
        App.render()
        window.drawn = 0
        return { on, n, tab: document.querySelector('#peek [data-do=rtab][aria-pressed=true]').dataset.name, same: was === page(), id: App.S.peek }
      })
    await p.evaluate(() => {
      const list = App.screens.list,
        { draw } = list
      list.draw = (...x) => (window.drawn++, draw(...x))
      window.drawn = 0
    })
    for (const tab of ['related', 'sources', 'activity', 'details']) {
      await p.click(`#peek [data-do=rtab][data-name=${tab}]`)
      for (const [to, step] of [['Next', 1], ['Next', 1], ['Previous', -1]]) {
        const { id } = await state(),
          next = await p.evaluate(([id, step]) => { const l = [...new Set(App.order)]; return l[l.indexOf(id) + step] }, [id, step])
        await p.click(`#peek [aria-label=${to}]`)
        A.deepEqual(await state(), { on: to, n: 0, tab, same: true, id: next })
      }
    }
    /* Opened from the list, a record starts at its details. */
    await p.click('#peek [data-do=rtab][data-name=sources]')
    await p.click('td.title a >> nth=2')
    A.equal((await state()).tab, 'details')
  })
  flow('filter, save as a view, find it again after a reload', 'programs', async (p) => {
    await p.click('#ff-firm-group')
    await p.click('.pop label:has-text("Bulge bracket")')
    await p.keyboard.press('Escape')
    const n = await p.locator('tbody tr:not(.grouphead, .more)').count()
    A.ok(n > 0 && n < 25)
    await p.click('#saveview')
    await p.keyboard.type('London season')
    await p.keyboard.press('Enter')
    await p.waitForSelector('.tabs button:has-text("London season")')
    await p.reload()
    await p.waitForSelector('.tabs button:has-text("London season")')
    A.equal(await p.locator('tbody tr:not(.grouphead, .more)').count(), n)
  })
  /* A filter is judged by what is in the rows it leaves, and by its count of them. */
  const left = (p, f) =>
    p
      .locator('.grid tbody tr[data-key^="tr-"]')
      .evaluateAll((l, f) => l.map((e) => App.rec(e.dataset.key.slice(3)).values[f]), f)
  flow('programs of one firm, found by typing part of its name', 'programs', async (p, { data }) => {
    const n = (await data()).records.filter((r) => coming(r) && r.values.Firm === 'Quayside Markets').length,
      all = (await data()).records.filter(coming).length
    await p.click('#ff-firm')
    await p.fill('#ff-firm-find', 'quay')
    const one = p.locator('#ff-firm-pop .checks label')
    await p.waitForFunction(() => document.querySelectorAll('#ff-firm-pop .checks label').length === 1)
    A.equal(await one.count(), 1)
    A.equal(await one.locator('.count').textContent(), String(n))
    await one.click()
    A.deepEqual(await left(p, 'Firm'), Array(n).fill('Quayside Markets'))
    await p.keyboard.press('Escape')
    A.equal(await p.locator('#ff-firm-pop').count(), 0)
    A.equal(await p.getAttribute('#ff-firm', 'aria-label'), 'Firm: Quayside Markets')
    A.equal(await p.textContent('.howmany'), String(n))
    await p.click('.filterbar [data-do=clear]')
    A.equal(await p.textContent('.howmany'), String(all))
    A.equal(await p.getAttribute('#ff-firm', 'aria-label'), 'Firm')
  })
  // GOOD TEST: caught a list that opened without its usual filter.
  flow('discovery programs are a tab beside the internships, and full-time jobs come last in the list', 'programs', async (p) => {
    await p.evaluate(() => {
      App.D.records.filter((r) => r.type === 'program').forEach((r, i) => Object.assign(r.values, { Region: 'US', Cycle: ['Early insight', 'Spring 2027', 'Full-time 2027'][i] || 'Summer 2028' }))
      App.take({ ...App.D, records: [...App.D.records] })
      App.openList('program')
    })
    const on = () => p.getAttribute('.viewbar .tabs [aria-pressed=true]', 'data-name'),
      n = async () => +(await p.textContent('.howmany'))
    const all = await p.evaluate(() => App.D.records.filter((r) => r.type === 'program').length)
    A.deepEqual([await on(), await n()], ['All', all - 3])
    A.equal(await p.locator('.filterbar .some').count(), 0)
    await p.click('.viewbar [data-name="Discovery programs"]')
    A.deepEqual([await on(), await n()], ['Discovery programs', 2])
    /* Narrowed, it is still that tab, and so it is after the filters are cleared. */
    await p.click('.head .seg button:has-text("Early insight")')
    A.deepEqual([await on(), await n()], ['Discovery programs', 1])
    await p.click('.viewbar [data-name="All"]') // the season of one kind is not carried to another
    A.deepEqual([await on(), await n()], ['All', all - 3])
    /* Full-time jobs are never among the internships: they have a tab, a heading and seasons of their own. */
    const jobs = () => p.evaluate(() => App.order.map((id) => /^Full-time/.test(App.rec(id).values.Cycle)))
    A.ok(!(await jobs()).includes(true))
    await p.click('.viewbar [data-name="Full-time"]')
    A.deepEqual([await on(), await n(), await jobs()], ['Full-time', 1, [true]])
    A.equal(await p.locator('.head h1').textContent(), 'Full-time jobs')
    A.equal(await p.locator('.grid .jobtag').count(), 0)
    /* In a list that holds both, each says what it is. */
    await p.evaluate(() => App.openList('program', { where: {} }))
    A.equal(await p.locator('.head h1').textContent(), 'All programs')
    A.ok((await p.locator('.grid .jobtag').count()) > 0)
    await p.click('.viewbar [data-name="Discovery programs"]')
    await p.fill('#q', 'zzz')
    await p.click('.body [data-do=clear]')
    A.deepEqual([await on(), await n()], ['Discovery programs', 2])
  })
  flow('no form asks for initials, and a change is saved as yours', 'programs', async (p) => {
    const ask = () => p.locator('label:has-text("initials"), input[data-in=me]').count()
    await p.click('.viewbar + * .title a, .grid .title a')
    await p.click('[data-do=addtype]')
    await p.waitForSelector('[data-do=saveadd]')
    A.equal(await ask(), 0)
    A.equal(await p.evaluate(() => App.S.me), 'you')
    A.equal(await p.evaluate(() => App.by('you, watcher')), 'you, the job board check')
    await p.evaluate(() => (App.D.names = { MO: 'Maya Ortiz' }))
    A.equal(await p.evaluate(() => App.by('MO')), 'Maya Ortiz')
  })
  // GOOD TEST: caught a form that had to be scrolled.
  flow('what is typed and picked in a form draws the form alone, and the page is as it would be', 'programs', async (p) => {
    await p.evaluate(() => {
      window.draws = 0
      const { draw } = App.screens.list
      App.screens.list.draw = (...a) => (window.draws++, draw(...a))
      window.page = () => {
        const { id, dataset, selectionStart, value } = document.activeElement
        return JSON.stringify([...['#main', '#peek', '#nav', '#top', '#bar', '#dialog'].map((q) => document.querySelector(q).innerHTML), [...document.querySelectorAll('input, textarea, select')].map((e) => (/checkbox|radio/.test(e.type) ? e.checked : e.value)), document.body.className, [id, { ...dataset }, selectionStart, value]])
      }
    })
    const press = async (what, does, n = 0) => {
      await p.evaluate(() => (window.draws = 0))
      await does()
      A.equal(await p.evaluate(() => window.draws), n, what)
      const [was, whole] = await p.evaluate(() => [window.page(), (App.render(), window.page())])
      A.ok(was === whole, what)
    }
    const key = (k) => () => p.keyboard.press(k)
    /* A field of the record beside the list. */
    await p.click('td.title a >> nth=0')
    await p.click('#peek [data-do=edit][data-f=Location] >> nth=0')
    await p.waitForSelector('#peek .cellpop :focus')
    for (const k of ['End', 'x', 'y', 'ArrowLeft', 'Backspace', 'z']) await press('in the panel, ' + k, key(k))
    A.match(await p.evaluate(() => document.activeElement.value), /zy$/)
    await p.keyboard.press('Escape')
    A.equal(await p.locator('.cellpop').count(), 0)
    await p.click('#peek [data-do=unpeek]')
    /* The Add window: its picker, another type, one more field. */
    await p.evaluate(() => App.openAdd({ type: 'program' }))
    const firm = p.locator('#dialog .combo input').first(),
      list = p.locator('#dialog .combo .pop')
    await firm.focus()
    await press('a letter in the picker', key('a'))
    for (const k of ['ArrowDown', 'ArrowDown', 'ArrowUp']) await press('in the picker, ' + k, key(k))
    A.ok(await list.isVisible())
    await press('take what is marked', key('Enter'))
    A.ok(await list.isHidden())
    A.ok((await firm.inputValue()).length > 1)
    await press('one more field', () => p.locator('#dialog [data-do=openfield]').first().click())
    await p.click('#astypes')
    await press('another type', () => p.click('#dialog [data-do=astype][data-type=firm]'))
    A.equal(await p.locator('#astypes-pop').count(), 0)
    await press('another firm that is not saved', async () => {
      await p.evaluate(() => (App.acts.close(), App.openAdd({ type: 'program' })))
      await p.evaluate(() => (window.draws = 0))
      await firm.fill('Pinecrest Advisors')
      await p.click('#dialog .combo .pop li >> text=Pinecrest Advisors')
    })
    A.equal(await p.locator('#dialog .nest').count(), 1)
    await p.evaluate(() => (App.acts.close(), App.openAdd({ type: 'program' })))
    await p.fill('#dialog [data-in=field][data-f=Deadline]', '1/2/2028')
    await press('which of two days', () => p.locator('#dialog [data-do=setdate]').first().click())
    A.equal(await p.locator('#dialog [data-do=setdate]').count(), 0)
    await p.evaluate(() => (App.acts.close(), App.openAdd({ type: 'firm' })))
    for (const i of [1, 2]) await press('one of several, ' + i, () => p.selectOption('#dialog [data-in=several]', { index: i }))
    A.equal(await p.locator('#dialog [data-do=notthis]').count(), 2)
    await press('not this one', () => p.locator('#dialog [data-do=notthis]').first().click())
    A.equal(await p.locator('#dialog [data-do=notthis]').count(), 1)
  })
  flow('the Add window shows a whole new record without scrolling, and so does its list of kinds', 'programs', async (p) => {
    await p.setViewportSize({ width: 1230, height: 720 })
    for (const t of await p.evaluate(() => Object.keys(App.T))) {
      await p.evaluate((type) => App.openAdd({ type }), t)
      A.ok(await p.locator('dialog .under').evaluate((e) => e.scrollHeight <= e.clientHeight), t)
    }
    await p.click('#astypes')
    A.ok(await p.locator('#astypes-pop').evaluate((e) => e.scrollHeight <= e.clientHeight && e.getBoundingClientRect().bottom < innerHeight))
  })
  flow('a list opened for every program holds them all, and Clear all brings the usual ones', 'programs', async (p) => {
    const count = (where) => p.evaluate((where) => Query.run(App.D.records, { type: 'program', where: where || App.S.lists.program.where }).length, where)
    await p.evaluate(() => App.openList('program', { where: {}, sort: 'Deadline' }))
    A.equal(await count(), await count({}))
    await p.evaluate(() => App.acts.clear())
    A.ok((await count()) < (await count({})))
  })
  flow('the internships of Europe and of the US and Canada never stand in one list unless asked for', 'programs', async (p, { data }) => {
    const on = (g) => p.locator(`${g} [aria-pressed=true]`).getAttribute('aria-label'),
      shown = () => p.evaluate(() => Query.run(App.D.records, { type: 'program', where: App.S.lists.program.where }).map((r) => r.values.Region)),
      turn = (v) => p.click(`.sides [data-v="${v}"]`)
    const has = (await data()).records.filter((r) => r.type === 'program')
    A.ok(has.some((r) => r.values.Region === 'UK') && has.some((r) => r.values.Region === 'US'))
    A.deepEqual([await on('.sides'), await on('.seg:not(.sides)')], ['US and Canada', 'Summer 2028'])
    A.deepEqual([...new Set(await shown())], ['US'])
    /* Europe hires for another summer, so the season goes along, and comes back. */
    await turn('Europe')
    A.deepEqual([await on('.sides'), await on('.seg:not(.sides)')], ['Europe', 'Summer 2027'])
    A.deepEqual([...new Set(await shown())], ['UK'])
    /* A filter is cleared, the region is not. */
    await p.evaluate(() => App.openList('program', { where: { ...App.S.lists.program.where, Status: ['Opened'] } }))
    await p.click('.filterbar [data-do=clear]')
    A.deepEqual([await on('.sides'), await on('.seg:not(.sides)')], ['Europe', 'Summer 2027'])
    await turn('US and Canada')
    A.equal(await on('.seg:not(.sides)'), 'Summer 2028')
    /* Together, each row says which it is. */
    await turn('')
    await p.click('.seg:not(.sides) [data-v=""]')
    const l = await shown()
    A.ok(l.includes('UK') && l.includes('US'))
    A.ok(await p.locator('.jobtag', { hasText: 'Europe' }).count())
  })
  flow('universities are chosen by their country', 'universities', async (p) => {
    const names = () => p.evaluate(() => [...new Set(Query.run(App.D.records, { type: 'school', where: App.S.lists.school.where }).map((r) => r.values.Country))])
    A.ok((await names()).length > 1)
    await p.click('.sides [data-v="United Kingdom"]')
    A.deepEqual(await names(), ['United Kingdom'])
    await p.click('.sides [data-v="United States"]')
    A.deepEqual(await names(), ['United States'])
  })
  flow('Clear all in Compare seasons keeps the seasons side by side', 'programs', async (p) => {
    const heads = () => p.locator('thead th').allTextContents()
    await p.evaluate(() => App.acts.look({ dataset: { to: 'compare' } }))
    const was = await heads()
    await p.evaluate(() => ((App.S.lists.program.where.Region = ['US']), App.render()))
    await p.click('.filterbar [data-do=clear]')
    A.deepEqual(await heads(), was)
  })
  flow('no table scrolls sideways, in a list or on a record', 'programs', async (p) => {
    const over = () => p.locator('.tablewrap, .boxed-grid, .tabbed, .belongs > .tabs').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.className))
    for (const width of [1512, 1230, 1024]) {
      await p.setViewportSize({ width, height: 780 })
      for (const t of await p.evaluate(() => Object.keys(App.T).filter((t) => App.D.records.some((r) => r.type === t)))) {
        await p.evaluate((t) => App.openList(t), t)
        A.deepEqual(await over(), [], `${t} at ${width}`)
        await p.evaluate((t) => App.go(App.D.records.find((r) => r.type === t).id), t)
        await p.waitForSelector('.record')
        A.deepEqual(await over(), [], `a ${t} at ${width}`)
      }
      await p.evaluate(() => App.openList('program', { look: 'compare' }))
      A.deepEqual(await over(), [], `the seasons at ${width}`)
      await p.evaluate(() => App.openList('program', { look: 'tracker' }))
      A.deepEqual(await over(), [], `the tracker at ${width}`)
    }
  })
  flow('a city written several ways is one choice, and a program in two cities is under both', 'home', async (p) => {
    await p.evaluate(() => {
      const l = App.D.records.filter((r) => r.type === 'program'),
        at = ['Boston', 'Boston, MA', 'Chicago, IL; Boston, MA', 'Chicago']
      l.forEach((r, i) => (r.values.Location = at[i] || 'London'))
      App.take({ ...App.D, records: [...App.D.records] })
      App.openList('program')
    })
    await apart(p)
    await p.click('#ff-location')
    const city = (name) => p.locator('#ff-location-pop .checks label', { hasText: name })
    A.deepEqual(await p.locator('#ff-location-pop .checks .fit').allTextContents(), [
      'London',
      'Boston, MA',
      'Chicago, IL',
    ])
    A.equal(await city('Boston').locator('.count').textContent(), '3')
    await city('Boston').click()
    A.deepEqual((await left(p, 'Location')).sort(), ['Boston', 'Boston, MA', 'Chicago, IL; Boston, MA'])
    await city('Boston').click()
    await city('Chicago').click()
    A.deepEqual((await left(p, 'Location')).sort(), ['Chicago', 'Chicago, IL; Boston, MA'])
  })
  // GOOD TEST: caught a deadline filter that was gone.
  flow('programs that close between two days, or from one day on', 'programs', async (p, { data }) => {
    const due = (await data()).records
        .filter(coming)
        .map((r) => r.values.Deadline)
        .filter(Boolean),
      day = (n) => p.evaluate((n) => Kit.plus(Kit.today(), n), n),
      [now, week, from, to] = [await day(0), await day(7), await day(10), await day(20)],
      within = due.filter((d) => d >= from && d <= to).sort()
    A.ok(within.length > 1 && within.length < due.length && due.some((d) => d > to))
    await apart(p)
    await p.click('#ff-deadline')
    await p.getByLabel('From', { exact: true }).fill(from)
    A.deepEqual((await left(p, 'Deadline')).sort(), due.filter((d) => d >= from).sort())
    await p.getByLabel('To', { exact: true }).fill(to)
    A.deepEqual((await left(p, 'Deadline')).sort(), within)
    A.equal(
      await p.getAttribute('#ff-deadline', 'aria-label'),
      'Deadline: ' + (await p.evaluate(([a, b]) => `${Kit.day(a)} to ${Kit.day(b)}`, [from, to])),
    )
    /* A ready-made span takes the place of the two days, and Clear takes either away. */
    await p.click('#ff-deadline-pop label:has-text("Next 7 days")')
    A.equal(await p.getByLabel('From', { exact: true }).inputValue(), '')
    A.deepEqual((await left(p, 'Deadline')).sort(), due.filter((d) => d >= now && d <= week).sort())
    await p.click('#ff-deadline-pop [data-do=unfilter]')
    A.equal(await p.textContent('.howmany'), String((await data()).records.filter(coming).length))
  })
  flow('several rows at once, and back', 'programs', async (p, { data, toast, undo }) => {
    const s = async () =>
        (await data()).records.filter((r) => r.values.Status === 'Closed' && r.type === 'program').length,
      was = await s()
    await p.click('.firmline .tick label >> nth=0') // a firm, with all of its programs
    const n = await p.evaluate(() => App.S.lists.program.chosen.filter((id) => App.rec(id).values.Status !== 'Closed').length)
    A.ok(n > 1)
    await p.selectOption('#bulkv', 'Closed')
    await p.click('.bulk .btn.main')
    await toast('saved')
    A.equal(await s(), was + n)
    await undo()
    await toast('Undone')
    A.equal(await s(), was)
  })
  flow('a card dragged on the board opens the change', 'programs', async (p) => {
    await p.click('#look')
    await p.click('[data-to=board]')
    await p.dragAndDrop('.col[data-drop=Expected] .card >> nth=0', '.col[data-drop=Opened]', {
      targetPosition: { x: 100, y: 20 },
    })
    await p.waitForFunction(() => App.S.edit)
    A.deepEqual(await p.evaluate(() => [App.S.edit.open[0], App.S.edit.raw.Status]), ['Status', 'Opened'])
    await p.waitForTimeout(400)
    A.ok(await p.isVisible('.cellpop'), 'it does not stay open')
  })
  flow('columns can be chosen, sorted, and rows starred', 'firms', async (p) => {
    await p.click('#display')
    await p.click('.pop label:has-text("Office rule")')
    await p.keyboard.press('Escape')
    await p.waitForSelector('th:has-text("Office rule")')
    await p.click('th button:has-text("HQ")')
    A.equal(await p.getAttribute('th:has-text("HQ")', 'aria-sort'), 'ascending')
    await p.click('tbody .star >> nth=0')
    await p.click('[data-do=starred]')
    A.equal(await p.locator('tbody tr:not(.grouphead, .more)').count(), 1)
  })
  /* On a list and on a record only the star and the number on its tab are drawn again: the page must be what a full drawing makes. */
  flow('a list says what its records, the day and the stars say now, whatever it was asked before', 'home', async (p) => {
    const bad = await p.evaluate(() => {
      const { D, S, T } = App,
        now = () => (App.render(), document.querySelector('#main').innerHTML),
        out = [],
        /* The list as it is, and drawn from copies of the same records, of which nothing was asked yet. */
        check = (what) => {
          const got = now()
          App.take({ ...D, records: JSON.parse(JSON.stringify(D.records)) })
          if (now() !== got) out.push(`${S.at.arg}: ${what}`)
          return got
        },
        change = (id, values) => App.take({ ...D, records: D.records.map((r) => (r.id === id ? { ...r, values: { ...r.values, ...values } } : r)) }),
        differs = (what, had, run) => {
          run()
          const got = check(what)
          if (got === had) out.push(`${S.at.arg}: ${what} shows nothing`)
          return got
        }
      for (const q of ['', 'summer'])
        for (const type of ['program', 'firm']) {
          App.openList(type)
          S.at = { name: 'list', arg: type }
          const L = S.lists[type]
          Object.assign(L, { q: type === 'firm' ? '' : q, by: 'Firm group', where: type === 'firm' ? {} : { Kind: ['Internship'] }, whole: true })
          let had = check('at first')
          const r = App.rec(App.order.find((id) => App.rec(id).type === 'program')) || D.records.find((r) => r.type === 'program' && r.values.Status === 'Opened' && r.values.Deadline > Kit.today()),
            firm = Rules.refRecord({ to: 'firm' }, r.values.Firm, D.records)
          had = differs('a record changes', had, () => change(r.id, { Deadline: Kit.plus(Kit.today(), 1), Status: 'Opened', Region: 'US', Cycle: T.program.now }))
          had = differs('the firm it names changes', had, () => change(firm.id, { 'Firm type': firm.values['Firm type'] === 'Hedge fund' ? 'Consulting' : 'Hedge fund' }))
          had = differs('one is added', had, () => App.take({ ...D, records: [...D.records, { ...App.rec(r.id), id: `PRG-9${type}${q}` }] }))
          const today = Kit.today()
          had = differs('the day', had, () => {
            window.CRM_TODAY = Kit.plus(today, 3)
            App.take({ ...D }) // it says which programs are over
          })
          delete window.CRM_TODAY
          had = check('the day it was')
          had = differs('a star', had, () => (S.stars = [...S.stars, type === 'firm' ? firm.id : r.id]))
          differs('one is taken out', had, () => App.take({ ...D, records: D.records.filter((x) => x.id !== r.id) }))
        }
      return out
    })
    A.deepEqual(bad, [])
  })
  flow('a star leaves every screen as a full drawing of it would, and draws no list for it', 'home', async (p) => {
    const bad = await p.evaluate(async () => {
      const bad = [],
        $ = (q) => document.querySelector(q),
        later = () => new Promise((r) => setTimeout(r, 60)),
        parts = ['main', 'peek', 'nav', 'top', 'bar', 'dialog'],
        page = () => parts.map((id) => document.getElementById(id).outerHTML),
        many = (q) => [...document.querySelectorAll(q)],
        firm = App.D.records.find((r) => r.type === 'firm'),
        press = (what, q, quick) => {
          const all = many(q)
          if (!all.length) return bad.push(`${what}: no star`)
          for (const b of new Set([all[0], all.at(-1), all[0]])) {
            const id = b.dataset.id,
              on = !App.S.stars.includes(id)
            $('#main').firstElementChild.dataset.drawn = 'no' // a full drawing takes this off
            b.focus()
            b.click()
            const full = !$('#main').firstElementChild?.dataset.drawn
            if (full === quick) bad.push(`${what}: ${quick ? 'drawn in full' : 'not drawn in full'}`)
            if (many(`[data-do=star][data-id="${id}"]`).some((x) => x.getAttribute('aria-pressed') !== String(on))) bad.push(`${what}: a star of it was left as it was`)
            if (quick && document.activeElement !== b) bad.push(`${what}: the focus is gone`)
            delete $('#main').firstElementChild.dataset.drawn
            const was = page()
            App.render()
            page().forEach((x, i) => x !== was[i] && bad.push(`${what}: ${parts[i]} is not as it should be`))
          }
        }
      for (const [type, o, by] of [['program', {}, 'Firm'], ['program', {}], ['program', { look: 'tracker' }], ['program', { look: 'compare', where: {} }], ['firm', {}, 'Firm group'], ['event', {}], ['school', {}], ['question', {}]]) {
        const what = [type, o.look, by].filter(Boolean).join(' ')
        App.openList(type, o)
        await later()
        if (by) App.acts.by({ dataset: { f: by } })
        press(what, '#main [data-do=star]', true)
        const r = $('#main [data-do=open]')
        App.openRecord(r.dataset.id)
        press(what + ' with a record beside it', '#peek [data-do=star]', true)
        press(what + ' beside a record', '#main [data-do=star]', true)
        App.S.stars = App.D.records.filter((r) => r.type === type).slice(0, 4).map((r) => r.id)
        App.acts.starred({ dataset: {} })
        press(what + ' among the starred', '#main tbody [data-do=star]', false)
        press(what + ', the record beside the starred', '#peek [data-do=star]', false)
        App.S.stars = [firm.id]
      }
      App.go(firm.id)
      await later()
      press('a record', '#main .hero [data-do=star]', true)
      App.openList('firm')
      await later()
      App.acts.chat()
      press('a list beside the assistant', '#main [data-do=star]', false)
      App.S.stars = App.D.records.slice(0, 4).map((r) => r.id)
      App.go('shortlist')
      await later()
      press('the shortlist', '#main [data-do=star]', false)
      return bad
    })
    A.deepEqual(bad, [])
  })
  flow('a letter of a question draws its box and Send, and the page is as it would be', 'ask', async (p) => {
    await p.evaluate(() => {
      window.draws = 0
      const s = App.screens[App.S.at.name],
        { draw } = s
      s.draw = (...a) => (window.draws++, draw(...a))
      window.page = () => {
        const { id, dataset, selectionStart, value } = document.activeElement
        return JSON.stringify([...['#main', '#peek', '#nav', '#top', '#bar'].map((q) => document.querySelector(q).innerHTML), [...document.querySelectorAll('#main input, #main textarea')].map((e) => (e.type === 'checkbox' ? e.checked : e.value)), document.body.className, [id, { ...dataset }, selectionStart, value], scrollY])
      }
    })
    const press = async (what, does, n = 0) => {
      await p.evaluate(() => (window.draws = 0))
      await does()
      A.equal(await p.evaluate(() => window.draws), n, what)
      const [was, whole] = await p.evaluate(() => [window.page(), (App.render(), window.page())])
      A.ok(was === whole, what)
    }
    const send = () => p.getAttribute('.composer .send', 'aria-disabled'),
      key = (k) => () => p.keyboard.press(k)
    await p.locator('#askbox').focus()
    A.equal(await send(), 'true')
    for (const k of ['Space', 'W', 'h', 'ArrowLeft', 'o', 'Backspace', 'Shift+Enter', 'End']) await press('type ' + k, key(k))
    A.equal(await send(), 'false')
    await press('nothing left', () => p.fill('#askbox', ''))
    A.equal(await send(), 'true')
    /* What opens a menu, narrows it or closes it draws the page. */
    for (const [k, menu] of [['@', 1], ['a', 1], ['Backspace', 1], ['Backspace', 0], ['/', 1], ['Backspace', 0]]) {
      await key(k)()
      await p.waitForTimeout(50)
      A.equal(await p.locator('.composer-menu').count(), menu, k)
      await press('after ' + k, () => {})
    }
    await press('and on', key('x'))
    /* A question may start with an empty line, and the caret stays where it is. */
    await p.fill('#askbox', '')
    for (const k of ['Shift+Enter', 'a', 'b', 'ArrowLeft']) await press('an empty line, ' + k, key(k))
    A.deepEqual(await p.evaluate(() => [document.querySelector('#askbox').value, document.activeElement.selectionStart]), ['\nab', 2])
  })
  flow('a star closes an open menu, plays once, shows on Home, and stays when the server refuses it or the page is read again', 'firms', async (p, { toast }) => {
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    const star = p.locator('tbody [data-do=star]').first(),
      n = () => p.textContent('#main [data-do=starred] .count')
    await p.click('#display')
    await p.waitForSelector('#display-pop')
    await star.evaluate((e) => e.click())
    A.equal(await p.locator('.pop').count(), 0, 'the menu is closed')
    A.equal(await n(), '1')
    await star.click()
    A.equal(await n(), '0')
    /* On, it plays; what is drawn next does not play it again. */
    await star.evaluate((e) => e.querySelector('.icon').getAnimations().forEach((a) => a.finish()))
    const plays = () => star.evaluate((e) => e.querySelector('.icon').getAnimations().filter((a) => a.id === 'star').length)
    A.equal(await plays(), 0)
    A.equal(await star.evaluate((e) => (e.click(), e.querySelector('.icon').getAnimations().filter((a) => a.id === 'star').length)), 1)
    await star.evaluate((e) => e.querySelector('.icon').getAnimations().forEach((a) => a.finish()))
    await p.evaluate(() => App.render())
    A.equal(await plays(), 0)
    await p.evaluate(() => {
      App.D.loaded = false // as a server that keeps the stars of each person opens it
      App.take({ ...App.D, mine: { stars: App.S.stars, views: {} } })
      App.render()
      PreviewData.mine = () => Promise.reject(new Error('The CRM is not answering.'))
    })
    const second = p.locator('tbody [data-do=star]').nth(1)
    await second.click()
    await toast('The CRM is not answering.')
    A.equal(await n(), '2')
    A.equal(await second.getAttribute('aria-pressed'), 'true')
    const name = await p.evaluate(() => Rules.titleOf(App.rec(App.S.stars[0])))
    await p.evaluate(() => App.go('home'))
    await p.waitForSelector(`[data-key=hc-stars]:has-text(${JSON.stringify(name)})`)
    await p.evaluate(() => App.go('firms'))
    await p.reload()
    await p.waitForSelector('#main:not([aria-busy]) tbody [data-do=star][aria-pressed=true]')
    A.equal(await n(), '2')
  })
  flow('practice: answer, look, next', 'questions', async (p) => {
    await p.click('#look')
    await p.click('[data-to=cards]')
    const q = await p.textContent('#practiceq')
    await p.click('[data-do=reveal]')
    await p.waitForSelector('.answer')
    await p.click('[data-do=turn][data-by="1"]')
    A.notEqual(await p.textContent('#practiceq'), q)
    A.equal(await p.$('.answer'), null)
  })

  /* Updates and blanks */
  flow('with nothing to decide, Updates opens on what was saved, and what was left out can still be added', 'updates', async (p) => {
    const tabs = () => p.locator('.viewbar [data-do=utab]').allInnerTexts()
    A.match((await tabs()).join(), /Saved.*Job boards.*Left out.*Needs you/s)
    await p.evaluate(() => {
      const q = App.D.queue.find((x) => x.kind === 'new')
      App.take({ ...App.D, queue: [], aside: [q] })
      App.S.updates.tab = ''
      App.render()
    })
    A.deepEqual((await tabs()).map((t) => t.replace(/\s+/g, ' ')), ['Saved', 'What’s missing', 'Job boards', 'Left out 1'])
    A.equal(await p.getAttribute('.viewbar [aria-pressed=true]', 'data-name'), 'done')
    A.equal(await p.locator('#nav .badge').count(), 0)
    await p.click('.viewbar [data-name=aside]')
    A.equal(await p.locator('.decide [data-do=yes]').count(), 1)
  })
  flow('two answers for one field: choosing one settles both', 'updates', async (p, { data, toast }) => {
    A.equal((await p.textContent('#nav .badge')).trim(), '5 waiting')
    await p.click('.choices.many [data-do=yes] >> nth=0')
    await toast('Saved')
    const d = await data()
    A.equal(d.queue.filter((q) => q.state === 'open').length, 4)
    A.ok(
      d.records.find(
        (r) =>
          r.values.Firm === 'Northgate Securities' &&
          r.values['Program name'] === '2028 Investment Banking Summer Analyst',
      ).values.Deadline,
    )
  })
  flow('a find with no page can be given one before it is saved', 'updates', async (p, { data, toast }) => {
    const li = p.locator('.decide:has-text("Carrow Investment Group")')
    A.equal(await li.locator('[data-do=yes]').getAttribute('aria-disabled'), 'false')
    await li.locator('input').fill('https://carrow.example/investment')
    await li.locator('button:has-text("Add link")').click()
    await li.locator('[data-do=yes]').click()
    await toast('Saved')
    A.equal(
      (await data()).records.find((r) => r.values.Club === 'Carrow Investment Group').values['Takes new members'],
      'Fall',
    )
  })
  flow('Updates tells what a person edited from what was saved automatically', 'updates', async (p) => {
    const by = ['watcher', 'AI', 'CAL', 'XLSX', 'CRM, AI', 'you', 'AI, you']
    const seen = await p.evaluate((l) => l.filter(App.byHand), by)
    A.deepEqual(seen, ['you', 'AI, you'])
    await p.click('.tabs button:has-text("Saved")')
    await p.click('.seg button:has-text("Edited by hand")')
    const l = await p.evaluate(() => App.D.activity.filter((a) => App.byHand(a.by)).length)
    A.equal(!!(await p.locator('.day').count()), !!l)
  })
  flow(
    'a new program found on its own is added, or left out for good',
    'updates',
    async (p, { data, saved, toast }) => {
      await p.click('.decide:has-text("2028 Energy Summer Analyst") [data-do=no]')
      await toast('Left out')
      A.equal(await saved('program', '2028 Energy Summer Analyst'), undefined)
      A.ok(!(await data()).queue.some((q) => q.state === 'open' && q.kind === 'new'))
    },
  )
  flow('checking the job boards shows what just opened', 'home', async (p, { toast }) => {
    await p.click('[data-do=check]')
    await toast('Just opened: Pell River Capital')
    await p.waitForSelector('[data-key=hc-opened] :text("Pell River Capital")')
  })
  flow('fill in blanks: answer one, skip one', 'blanks', async (p, { data }) => {
    await p.click('.tabs button:has-text("Clubs")')
    const n = +(await p.textContent('.tabs [aria-pressed=true] .count')),
      acts = (await data()).activity.length,
      q = (await p.textContent('.question h2')) + (await p.textContent('.question'))
    await p.click('.question button:has-text("Skip")')
    A.notEqual((await p.textContent('.question h2')) + (await p.textContent('.question')), q)
    A.ok(n > 1)
    await p.locator('.answers .btn').first().click()
    await p.waitForSelector('.question footer:has-text("1 filled in just now")')
    A.equal((await data()).activity.length, acts + 1)
  })

  /* Fields, search, Ask */
  flow('a new field shows up in the form, the list and the record', 'fields', async (p) => {
    await p.evaluate(() => 0)
    await p.click('[data-do=newfield], button:has-text("Add a field")')
    await p.waitForSelector('.newfield input')
    await p.fill('.newfield input >> nth=0', 'GPA floor')
    await p.click('.newfield .btn.main')
    await p.waitForSelector('.fieldlist :text("GPA floor")')
    await p.goto(URL_ + '#PRG-0001')
    await p.waitForSelector('.record')
    await p.waitForTimeout(300)
    A.ok(await p.evaluate(() => Rules.fieldOf('program', 'GPA floor')))
  })
  flow('search finds a record and opens it', 'home', async (p) => {
    await p.keyboard.press('Control+k')
    await p.keyboard.type('quayside')
    await p.waitForSelector('.finder li')
    await p.keyboard.press('Enter')
    await p.waitForSelector(':is(h1, h2):has-text("Quayside Markets")')
    await p.waitForTimeout(150)
    A.equal(await p.evaluate(() => App.S.peek || App.S.at.arg), 'FRM-011')
  })
  flow('typing in the search draws its window, and the page under it is as it would be', 'programs', async (p) => {
    await p.click('td.title a >> nth=1')
    await p.waitForSelector('#peek h2')
    await p.keyboard.press('Control+k')
    const bad = await p.evaluate(() => {
      const page = () => ['main', 'peek', 'nav', 'top', 'bar', 'dialog'].map((id) => document.getElementById(id).outerHTML),
        list = App.screens.list,
        { draw } = list,
        box = document.querySelector('#findbox'),
        bad = []
      let n = 0
      list.draw = (...x) => (n++, draw(...x))
      for (const q of ['b', 'ba', 'ban', 'bank', 'bank zzqq', '', 'star', 'shortcuts']) {
        n = 0
        box.value = q
        box.dispatchEvent(new Event('input', { bubbles: true }))
        const drawn = n,
          was = page()
        App.render()
        if (drawn) bad.push(`${q}: the list was drawn`)
        page().forEach((x, i) => x !== was[i] && bad.push(`${q}: ${x.slice(0, 40)}`))
      }
      list.draw = draw
      return bad
    })
    A.deepEqual(bad, [])
    /* What is run from the window shows on the page. */
    await p.fill('#findbox', 'star this')
    await p.keyboard.press('Enter')
    await p.waitForSelector('#peek [data-do=star][aria-pressed=true]')
    A.equal(await p.evaluate(() => document.querySelector('#dialog').open), false)
  })
  flow('text in a record can never become part of the page', 'home', async (p, { saved }) => {
    await p.keyboard.press('n')
    await p.click('[data-do=blankform][data-type=question]')
    await p.keyboard.type('<img src=x onerror=window.bad=1> what is it?')
    await p.click('[data-do=saveadd]')
    await p.waitForSelector('.done')
    A.equal(await p.evaluate(() => window.bad), undefined)
    A.equal(await p.locator('.done img').count(), 0)
  })

  /* Every screen at every size: nothing runs off the side, every control has a name and room to press */
  const SCREENS = [
    'home',
    'programs',
    'firms',
    'universities',
    'events',
    'questions',
    'PRG-0001',
    'FRM-003',
    'QUE-0001',
    'shortlist',
    'evidence',
    'updates',
    'blanks',
    'fields',
    'ask',
  ]
  /* Every piece of text against what is behind it: 4.5 to 1, or 3 to 1 when it is large. */
  const contrast = (s) => {
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }),
      rgba = (x) => {
        c.clearRect(0, 0, 1, 1)
        c.fillStyle = x
        c.fillRect(0, 0, 1, 1)
        const d = c.getImageData(0, 0, 1, 1).data
        return [d[0], d[1], d[2], d[3] / 255]
      },
      lum = (v) => {
        const [r, g, b] = v.map((x) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      },
      bad = []
    for (const e of document.querySelectorAll('body *')) {
      if (
        ![...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim()) ||
        e.closest('.sr,[aria-disabled=true],script,style') ||
        !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        continue
      let b = e,
        back
      while (b && (back = rgba(getComputedStyle(b).backgroundColor))[3] < 1) b = b.parentElement
      if (!b) continue
      const st = getComputedStyle(e),
        a = lum(rgba(st.color).slice(0, 3)),
        z = lum(back.slice(0, 3)),
        r = (Math.max(a, z) + 0.05) / (Math.min(a, z) + 0.05),
        size = parseFloat(st.fontSize),
        need = size >= 24 || (size >= 18.66 && st.fontWeight >= 700) ? 3 : 4.5
      if (r < need) bad.push(`${s}: contrast ${r.toFixed(2)} on "${e.textContent.trim().slice(0, 24)}"`)
    }
    return bad
  }
  // GOOD TEST: caught 2 mistakes, among them buttons too small to tap.
  for (const [w, h, dark] of [
    [320, 640],
    [390, 844, true],
    [720, 450],
    [768, 1024],
    [1024, 768],
    [1280, 720, true],
    [1920, 1080],
  ])
    flow(
      `screens at ${w} by ${h}`,
      'home',
      async (p) => {
        const out = []
        for (const s of SCREENS) {
          await p.evaluate((x) => {
            location.hash = x
          }, s)
          await p.waitForTimeout(90)
          out.push(
            ...(await p.evaluate(
              ([s, w]) => {
                const bad = [],
                  seen = (e) =>
                    e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
                    e.getBoundingClientRect().width
                if (document.documentElement.scrollWidth > innerWidth)
                  bad.push(`${s}: ${document.documentElement.scrollWidth - innerWidth}px too wide`)
                for (const e of document.querySelectorAll('a,button,input,select,textarea'))
                  if (seen(e)) {
                    const r = e.getBoundingClientRect(),
                      name = (e.getAttribute('aria-label') || e.textContent || e.labels?.[0]?.textContent || '').trim()
                    if (!name) bad.push(`${s}: no name on ${e.outerHTML.slice(0, 90)}`)
                    const box = (
                        e.matches('input[type=checkbox],input[type=radio]') ? e.closest('label') : e
                      ).getBoundingClientRect(),
                      inline = e.closest('p,dd,small,.said,td') && e.tagName === 'A'
                    if (!inline && !e.classList.contains('sr') && (box.height < (w < 760 ? 40 : 24) || box.width < 24))
                      bad.push(`${s}: ${Math.round(box.width)}x${Math.round(box.height)} ${name.slice(0, 30)}`)
                    if (e.matches('button,.btn') && e.scrollWidth > e.clientWidth + 2)
                      bad.push(`${s}: text cut in ${name.slice(0, 30)}`)
                  }
                return bad
              },
              [s, w],
            )),
          )
          out.push(...(await p.evaluate(contrast, s)))
        }
        A.deepEqual([...new Set(out)], [])
      },
      { w, h, dark },
    )
  flow('Home: cards of one size, a firm on one line, and the rest one click away', 'home', async (p) => {
    const boxes = await p.locator('.homecard').evaluateAll((l) => l.map((e) => [e.offsetWidth, e.offsetHeight].join()))
    A.equal(boxes.length, 6)
    A.equal(new Set(boxes).size, 1)
    for (const n of await p.locator('.homecard ul').evaluateAll((l) => l.map((e) => e.children.length)))
      A.ok(n > 0 && n <= 5)
    const names = await p.locator('[data-key=hc-due] .item b').allTextContents()
    A.equal(new Set(names).size, names.length)
    const due = await p.textContent('[data-key=hc-due] .count')
    await p.click('[data-key=hc-due] footer a')
    await p.waitForSelector('.head h1:has-text("All programs")')
    A.equal(await p.textContent('.howmany'), due)
    await p.goBack()
    const many = p.locator('[data-key=hc-due] .item[data-firm]').first(),
      n = (await many.locator('.grow small').textContent()).match(/\d+/g).reduce((a, x) => a + +x, 0) // so many internships, and so many full-time jobs
    await many.click()
    await p.waitForSelector('.head h1:has-text("All programs")')
    A.equal(await p.textContent('.howmany'), String(n))
  })
  flow('events and clubs can be narrowed to a type of school', 'clubs', async (p) => {
    const of = () => p.evaluate(() => [...new Set([...document.querySelectorAll('.grid tr[data-key^=tr-]')].map((e) => App.rec(e.dataset.key.slice(3)).values.School))])
    await p.evaluate(() => {
      const l = App.D.records.filter((r) => r.type === 'school')
      l.forEach((r, i) => Object.assign(r.values, { State: i ? 'Ohio' : 'New York', 'Kind of school': i ? 'Research university' : 'Ivy League', 'Undergraduate business degree': i ? 'Yes' : 'No' }))
      window.first = l[0].values.School
      App.take({ ...App.D, records: [...App.D.records] })
      App.render()
    })
    A.ok((await of()).length > 1)
    await p.click('#ff-bunch')
    await p.click('#ff-bunch-pop label:has-text("East Coast")')
    A.deepEqual(await of(), [await p.evaluate(() => first)])
    await p.click('#ff-bunch-pop label:has-text("Ivy League")')
    A.equal(await p.textContent('#ff-bunch .some'), '2')
    await p.click('#ff-bunch-pop [data-do=unbunch]')
    A.ok((await of()).length > 1)
  })
  flow('a filter is looked for and chosen in its menu without the list, and the page is as it would be', 'programs', async (p) => {
    await p.evaluate(() => {
      window.draws = 0
      const s = App.screens[App.S.at.name],
        { draw } = s
      s.draw = (...a) => (window.draws++, draw(...a))
      window.page = () => {
        const { id, dataset, selectionStart, value } = document.activeElement
        return JSON.stringify([...['#main', '#peek', '#nav', '#top', '#bar'].map((q) => document.querySelector(q).innerHTML), [...document.querySelectorAll('#main input, #main textarea')].map((e) => (e.type === 'checkbox' ? e.checked : e.value)), document.body.className, [id, { ...dataset }, selectionStart, value], scrollY])
      }
    })
    const press = async (what, does, n = 0) => {
      await p.evaluate(() => (window.draws = 0))
      await does()
      A.equal(await p.evaluate(() => window.draws), n, what)
      const [was, whole] = await p.evaluate(() => [window.page(), (App.render(), window.page())])
      A.ok(was === whole, what)
    }
    const button = p.locator('#main .popwrap > button', { hasText: /^Firm$/ }),
      find = p.locator('.popwrap > .pop input[type=search]'),
      count = () => p.locator('.popwrap > .pop .checks.many label').count(),
      typed = (k) => async () => (await p.keyboard.press(k), await p.waitForTimeout(200))
    await button.click()
    await find.focus()
    const all = await count()
    for (const k of ['g', 'o', 'ArrowLeft', 'z', 'q']) await press('type ' + k, typed(k))
    A.equal(await count(), 0)
    A.equal(await find.inputValue(), 'gzqo')
    await press('nothing left', async () => (await find.fill(''), await p.waitForTimeout(200)))
    A.equal(await count(), all)
    /* The letter that was just typed has no menu to be drawn in any more. */
    await p.keyboard.press('g')
    await p.keyboard.press('Escape')
    await press('closed in the meantime', () => p.waitForTimeout(200))
    A.equal(await p.locator('.popwrap > .pop').count(), 0)
    await p.click('#f-more')
    for (const f of ['Track', 'Region']) {
      await press('choose ' + f, () => p.click(`#f-more-pop [data-do=filterfield][data-f="${f}"]`))
      A.ok(await p.evaluate(() => document.activeElement.closest('#f-more-pop')))
      await press('back to the fields', () => p.click('#f-more-pop .back-line'))
    }
    await p.keyboard.press('Escape')
    A.equal(await p.locator('.popwrap > .pop').count(), 0)
  })
  flow('what the heading of a group says is not said again in its rows, and the panel still says it', 'universities', async (p) => {
    const heads = () => p.locator('.grid th button[data-f]').evaluateAll((l) => l.map((e) => e.dataset.f))
    A.match(await p.textContent('#by'), /Standing/)
    A.ok(!(await heads()).includes('Standing'))
    await p.click('td.title a >> nth=0')
    await p.waitForSelector('#peek dt:has-text("Standing")')
    await p.keyboard.press('Escape')
    await p.click('#by')
    await p.click('#by-pop [data-do=by][data-f=""]')
    A.ok((await heads()).includes('Standing'))
  })
  flow('a group shows its firms with nothing posted, and a search finds them too', 'programs', async (p) => {
    const none = await p.evaluate(() => {
        const at = (r) => Query.held(r, 'Firm group', App.D.records).split('; ').map((k) => r.values.Firm + k),
          has = new Set(Query.run(App.D.records, { type: 'program', where: App.S.lists.program.where }).flatMap(at))
        return App.D.records.filter((r) => r.type === 'firm').flatMap((r) => at(r).filter((k) => !has.has(k)).map(() => r.values.Firm)) // once in each of its groups that has nothing
      }),
      shown = () => p.locator('.restrow > a:first-child').allInnerTexts()
    A.ok(none.length > 0)
    A.deepEqual(await shown(), [])
    for (const b of await p.locator('.rest button').all()) await b.click()
    A.deepEqual((await shown()).sort(), [...none].sort())
    A.equal(await p.locator('.restrow small').evaluateAll((l) => l.filter((e) => !/^Has |No student program found/.test(e.innerText)).length), 0) // each says why it is empty
    await p.fill('#q', none[0])
    await p.waitForFunction((n) => document.querySelectorAll('.restrow').length === n, 1)
    A.deepEqual(await shown(), [none[0]])
    await p.fill('#q', '')
    await p.evaluate(() => App.acts.view({ dataset: { name: 'Open now' } })) // about the programs, so it says nothing of the other firms
    A.equal(await p.locator('.rest').count(), 0)
  })
  flow('a firm that does two things: chosen one after the other, shown in both groups, counted once', 'programs', async (p, { data }) => {
    const f = (await data()).records.find((r) => r.values['Firm type'] === 'Hedge fund'),
      n = (await data()).records.filter((r) => r.type === 'firm').length
    await p.evaluate((id) => App.openEdit(App.rec(id), 'Firm type'), f.id)
    const box = p.locator('.severalof')
    await box.locator('select').selectOption('Private credit')
    await box.locator('select').selectOption('Private equity')
    await box.locator('button', { hasText: 'Hedge fund' }).click()
    A.deepEqual(await box.locator('button').allInnerTexts(), ['Private equity', 'Private credit'])
    await p.locator('form[data-form=edit] .btn.main').click()
    await p.waitForFunction((id) => App.rec(id).values['Firm type'] === 'Private equity; Private credit', f.id)
    await p.evaluate(() => App.openList('firm', { where: {} }))
    await p.evaluate(() => {
      App.S.lists.firm.by = 'Firm group'
      App.render()
    })
    const groups = p.locator('tbody[data-g]').filter({ has: p.locator(`[data-do=open][data-id="${f.id}"]`) })
    A.deepEqual(await groups.evaluateAll((l) => l.map((x) => x.dataset.g)), ['Private equity', 'Private credit'])
    A.equal(await p.evaluate(() => Query.run(App.D.records, { type: 'firm', where: App.S.lists.firm.where }).length), n)
    await p.locator('[data-in=chooseall]').check()
    A.equal(await p.evaluate(() => App.S.lists.firm.chosen.length), n)
  })
  flow('sponsorship falls back on what the firm says, and silence is told apart from what nobody read', 'programs', async (p) => {
    const say = (own, firm, read) =>
      p.evaluate(
        ([own, firm, read]) => {
          const f = { id: 'f', type: 'firm', values: { Firm: 'Pell River', ...(firm && { 'Visa sponsorship stated': firm }) } },
            r = { id: 'r', type: 'program', values: { Firm: 'Pell River', ...(own && { 'Visa sponsorship': own }) }, postings: read ? [{ read: true }] : [] }
          return Query.held(r, 'Visa sponsorship', [f, r])
        },
        [own, firm, read],
      )
    A.deepEqual(
      [await say('No', 'Yes'), await say('', 'Yes', true), await say('Not stated', 'No'), await say('', '', true), await say('Not stated', ''), await say('', '')],
      ['No', 'Yes', 'No', 'Not stated', 'Not stated', ''],
    )
    A.deepEqual(
      await p.evaluate(() => {
        const role = (id, v, Region = 'US') => ({ id, type: 'program', values: { Firm: 'Pell River', Region, ...(v && { 'Visa sponsorship': v }) } }),
          of = (...l) => Query.held(l[0], 'Visa sponsorship', [{ id: 'f', type: 'firm', values: { Firm: 'Pell River' } }, ...l])
        return [of(role('a'), role('b', 'No'), role('c', 'No')), of(role('a'), role('b', 'No')), of(role('a'), role('b', 'No'), role('c', 'Yes')), of(role('a', '', 'UK'), role('b', 'No'), role('c', 'No'))]
      }),
      ['No', '', '', ''], // two that agree, one alone, two that do not, and another country
    )
    await p.click('#ff-visa-sponsorship')
    A.match(await p.textContent('#ff-visa-sponsorship-pop'), /Not stated|No/)
  })
  flow('a box on each group picks all of it, folded or not, and shows when only some of it is picked', 'programs', async (p) => {
    const group = p.locator('tbody:has(.grouphead [data-in=choosegroup])').first(),
      box = group.locator('[data-in=choosegroup]'),
      n = await p.evaluate(() => Number(document.querySelector('.grouphead [data-in=choosegroup]').closest('label').textContent.match(/\d+|one/)[0].replace('one', 1))),
      chosen = async () => parseInt((await p.locator('.bulk b').count()) ? await p.textContent('.bulk b') : '0')
    await box.check()
    A.equal(await chosen(), n)
    A.ok(await group.locator('.tick input').evaluateAll((l) => l.every((e) => e.checked)))
    await group.locator('.tick input').first().click()
    A.equal(await box.isChecked(), false)
    A.ok((await chosen()) < n)
    if (n > 1) A.match(await box.getAttribute('class'), /some/)
    await group.locator('.foldhead').click()
    await box.check()
    A.equal(await chosen(), n)
    await box.uncheck()
    A.equal(await chosen(), 0)
    await p.click('.viewbar .foldall')
    await p.check('[data-in=chooseall]') // with every group folded, too
    A.ok((await chosen()) >= n)
    A.ok(await p.locator('[data-in=choosegroup]').evaluateAll((l) => l.every((e) => e.checked)))
  })
  flow('groups fold, one or all, and stay folded', 'programs', async (p) => {
    const rows = p.locator('.grid tbody tr:not(.grouphead, .more)'),
      all = await rows.count(),
      first = p.locator('.grouphead button').first()
    await first.click()
    A.ok((await rows.count()) < all)
    await p.reload()
    await p.waitForSelector('#main:not([aria-busy]) .grouphead')
    A.equal(await first.getAttribute('aria-expanded'), 'false')
    await p.click('.viewbar .foldall')
    A.equal(await rows.count(), 0)
    A.equal((await p.textContent('.foldall')).trim(), 'Expand all')
    await p.click('.foldall')
    A.equal(await rows.count(), all)
    await p.evaluate(() => App.go('home'))
    await p.click('[data-key=hc-due] .foldhead')
    A.equal(await p.locator('[data-key=hc-due] ul').count(), 0)
    A.equal(await p.locator('.homecard ul').count(), 5)
  })
  // GOOD TEST: caught links with no name for a screen reader.
  flow("a phone's menu opens and closes without the page, and the page is as it would be", 'programs', async (p) => {
    await p.evaluate(() => {
      window.draws = 0
      const s = App.screens[App.S.at.name],
        { draw } = s
      s.draw = (...a) => (window.draws++, draw(...a))
      window.page = () => {
        const { id, dataset, selectionStart, value } = document.activeElement
        return JSON.stringify([...['#main', '#peek', '#nav', '#top', '#bar'].map((q) => document.querySelector(q).innerHTML), [...document.querySelectorAll('#main input, #main textarea')].map((e) => (e.type === 'checkbox' ? e.checked : e.value)), document.body.className, [id, { ...dataset }, selectionStart, value], scrollY])
      }
    })
    const press = async (what, does, n = 0) => {
      await p.evaluate(() => (window.draws = 0))
      await does()
      A.equal(await p.evaluate(() => window.draws), n, what)
      const [was, whole] = await p.evaluate(() => [window.page(), (App.render(), window.page())])
      A.ok(was === whole, what)
    }
    const more = () => p.click('#bar [data-do=menu]'),
      open = () => p.evaluate(() => document.body.classList.contains('menu') && document.querySelector('#bar [data-do=menu]').getAttribute('aria-expanded') === 'true')
    await p.evaluate(() => scrollTo(0, 300))
    for (const [how, away] of [
      ['More', more],
      ['a tap beside it', () => p.mouse.click(4, 400)],
      ['Esc', () => p.keyboard.press('Escape')],
    ]) {
      await press('open', more)
      A.ok(await open())
      A.ok(await p.evaluate(() => document.activeElement.closest('#nav')))
      await press(how, away)
      A.ok(!(await open()), how)
    }
    /* A menu that is open on the page is drawn as before. */
    await p.evaluate(() => scrollTo(0, 0))
    await p.click('#f-more')
    await press('over another menu', () => p.evaluate(() => App.acts.menu()), 1)
    await press('and away', () => p.evaluate(() => App.acts.menu()), 1)
  }, { w: 390, h: 844 })
  flow('the narrow menu shows the round logo and the icons, each where it was, with the button beside the logo', 'home', async (p) => {
    await p.setViewportSize({ width: 1512, height: 861 })
    const icons = await p.$$eval('#nav .links svg path', (l) => l.map((e) => e.getAttribute('d')))
    A.equal(new Set(icons).size, icons.length, 'two pages share an icon')
    /* The middle of every icon, and the top of what is on the page. */
    const spots = () =>
        p.evaluate(() => {
          const at = (e) => e.getBoundingClientRect(),
            mid = (b) => [b.left + b.width / 2, b.top + b.height / 2].map(Math.round).join()
          return [
            ...[...document.querySelectorAll('#nav .find .icon, #nav .links .tile-icon')].map((e) => mid(at(e))),
            ...[...document.querySelectorAll('#main .head h1, #main .welcome h2, #main .homecard')].map((e) =>
              Math.round(at(e).top),
            ),
          ]
        }),
      main = () => p.evaluate(() => document.querySelector('#main').getBoundingClientRect().left),
      before = await spots(),
      button = p.locator('#nav [data-do=fold]'),
      logo = p.locator('#nav .brand img').first(),
      wide = await logo.boundingBox()
    await button.click()
    await p.mouse.move(700, 500)
    A.deepEqual(await spots(), before)
    A.equal(await main(), 68)
    /* The round mark of the logo stays where it is and as large, without the words after it. The button is right beside it. */
    const mark = await logo.boundingBox(),
      at = await button.boundingBox()
    A.deepEqual([mark.x, mark.y, mark.height], [wide.x, wide.y, wide.height])
    A.ok(mark.width <= mark.height, 'the logo is cut to its circle')
    A.ok(at.x >= mark.x + mark.width && at.x - mark.x - mark.width < 12 && at.x + at.width <= 68)
    A.ok(Math.abs(at.y + at.height / 2 - mark.y - mark.height / 2) < 2)
    A.equal(await p.locator('.side-mid').evaluate((e) => e.scrollHeight - e.clientHeight), 0, 'every page fits')
    A.equal(
      await p.$$eval(
        '#nav :is(.links > b, .links a, .links button, .find)',
        (l) => l.filter((e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).overflow === 'visible').length,
      ),
      0,
      'something is cut or runs out of the menu',
    )
    /* Each has a name still: for a screen reader, and beside it when it is pointed at. */
    const nameless = [],
      untold = []
    for (const e of await p.locator('#nav :is(.links a, .links button, .find)').all()) {
      if (!(await e.isVisible())) continue
      const name = await e.evaluate((e) => (e.querySelector('span:not(.tile-icon, .sr)') || e).textContent.trim())
      if (!(await e.ariaSnapshot()).includes(name)) nameless.push(name)
      await p.mouse.move(700, 500)
      await e.hover()
      if (!(await p.isVisible('#tip')) || !(await p.textContent('#tip')).startsWith(name)) untold.push(name)
    }
    A.deepEqual([nameless, untold], [[], []], 'without a name; with none shown beside it')
    await p.mouse.move(700, 500)
    await button.hover()
    A.equal(await p.textContent('#tip'), 'Widen the menu')
    const tip = await p.locator('#tip').boundingBox()
    A.ok(tip.x >= at.x + at.width && Math.abs(tip.y + tip.height / 2 - at.y - at.height / 2) < 2)
    await p.keyboard.press('Escape')
    A.equal(await p.isVisible('#tip'), false)
    await button.click()
    A.equal(await main(), 224)
    A.deepEqual(await spots(), before)
  })
  /* What the updater can hand over: many openings on one day, and a deadline that passed since */
  const program = (n, v) => ({
    id: 'PRG-9' + String(n).padStart(3, '0'),
    type: 'program',
    values: {
      Firm: 'Pell River Capital',
      'Program name': `2028 Analyst ${n}`,
      Cycle: 'Summer 2028',
      Region: 'US',
      Status: 'Opened',
      'Application link': `https://pellriver.example/jobs/9${n}`,
      ...v,
    },
  })
  flow('twelve openings on one day are one line in the calendar, which opens the twelve', 'home', async (p) => {
    await p.evaluate(
      (l) => {
        const day = Kit.today()
        App.take({
          ...App.D,
          records: [...App.D.records, ...l.map((r) => ({ ...r, values: { ...r.values, 'Opened on': day } }))],
        })
        App.openList('program', { look: 'calendar' })
      },
      Array.from({ length: 12 }, (_, i) => program(i, {})),
    )
    const one = p.locator('.cal a', { hasText: 'Pell River Capital' }).filter({ hasText: '12 opened' })
    A.equal(await one.count(), 1)
    await one.click()
    await p.waitForSelector('table.grid')
    A.equal(await p.locator('table.grid tbody tr.child').count(), 12) // asked for one firm, its programs show at once
    A.equal(await p.getAttribute('#ff-firm', 'aria-label'), 'Firm: Pell River Capital')
    A.equal(await p.getAttribute('#f-more', 'aria-label'), 'More filters, 1 in use') // the day they opened
  })
  flow('a program past its deadline is closed on every screen', 'home', async (p) => {
    const n = () =>
        p.evaluate(() => Query.run(App.D.records, { type: 'program', where: { Status: ['Opened'] } }).length),
      was = await n()
    await p.evaluate(
      (l) => {
        App.take({
          ...App.D,
          records: [
            ...App.D.records,
            { ...l[0], values: { ...l[0].values, Deadline: Kit.plus(Kit.today(), -1) } },
            { ...l[1], values: { ...l[1].values, Deadline: Kit.today() } },
          ],
        })
        App.render()
      },
      [program(1, {}), program(2, {})],
    )
    A.equal(await n(), was + 1)
    await p.evaluate(() => App.go('PRG-9001'))
    await p.waitForSelector('text=Its deadline has passed')
    A.match(await p.textContent('#main'), /Closed/)
    A.match(await p.textContent('#main'), /Open the posting/)
    A.doesNotMatch(await p.textContent('#main'), /Open the application/)
    await p.evaluate(() => App.go('PRG-9002'))
    await p.waitForSelector('text=Open the application')
  })
  flow('no deadline given, or a posting nobody has read', 'home', async (p) => {
    await p.evaluate(
      (l) => {
        App.D.records
          .filter((r) => r.type === 'program')
          .forEach((r) => {
            r.values.Status = 'Closed'
          })
        const read = (x) => ({ postings: [{ link: 'https://pellriver.example/jobs/1', due: '', ...x }] })
        App.take({
          ...App.D,
          openings: [],
          records: [
            ...App.D.records,
            { ...l[0], ...read({ read: '2026-12-23' }) },
            { ...l[1], values: { ...l[1].values, Firm: 'Stonevale Bank' }, ...read({}) },
          ],
        })
        App.openList('program', { look: 'timeline' })
        App.render()
      },
      [program(1, {}), program(2, {})],
    )
    const row = (f) => p.locator('.lanes li', { hasText: f }).textContent()
    A.match(await row('Pell River Capital'), /No deadline given/)
    A.doesNotMatch(await row('Stonevale Bank'), /No deadline given/)
  })
  /* data/openings.json holds a firm, a day and a page, and names no program. */
  flow('an announced opening of next summer in the US shows only in lists it belongs to', 'programs', async (p) => {
    const firm = 'Test Firm 8'
    await p.evaluate((firm) => {
      App.take({
        ...App.D,
        records: [
          ...App.D.records,
          { id: 'FIR-908', type: 'firm', values: { Firm: firm, 'Firm type': 'Bulge bracket' } },
          { id: 'PRG-9801', type: 'program', values: { Firm: firm, 'Program name': 'Analyst', Cycle: 'Full-time 2027', Region: 'US', Status: 'Closed' } },
          { id: 'PRG-9802', type: 'program', values: { Firm: firm, 'Program name': 'London analyst', Cycle: 'Summer 2027', Region: 'UK', Status: 'Closed' } },
        ],
        openings: [{ firm, on: Kit.plus(Kit.today(), 9), url: '' }],
      })
    }, firm)
    const days = async (where) => {
        await p.evaluate((where) => {
          App.openList('program', { where, look: 'calendar' })
          App.S.lists.program.month = Kit.plus(Kit.today(), 9).slice(0, 7)
          App.render()
        }, where)
        await p.waitForSelector('.cal')
        return p.locator('.cal li.opens').count()
      },
      told = async (where) => {
        await p.evaluate((where) => App.openList('program', { where, look: 'tracker' }), where)
        await p.waitForSelector('.tracker')
        return p.locator(`.tracker tbody tr:has-text("${firm}") .pill:has-text("Opens")`).count()
      },
      lists = {
        ours: { Kind: ['Internship'], 'Recruiting region': ['US and Canada'] },
        season: { Cycle: ['Summer 2028'], 'Program type': ['Summer analyst'] },
        firm: { Firm: [firm] },
        type: { 'Firm type': ['Bulge bracket'] },
        jobs: { Kind: ['Full-time'], 'Recruiting region': ['US and Canada'] },
        europe: { Kind: ['Internship'], 'Recruiting region': ['Europe'] },
        other: { Firm: ['Northgate Securities'] },
      },
      got = {}
    for (const [k, where] of Object.entries(lists)) got[k] = await days(where)
    A.deepEqual(got, { ours: 1, season: 1, firm: 1, type: 1, jobs: 0, europe: 0, other: 0 }, 'the calendar')
    A.deepEqual([await told(lists.ours), await told(lists.jobs), await told(lists.europe)], [1, 0, 0], 'the tracker')
    await days(lists.ours)
    await p.fill('#q', 'northgate')
    await p.waitForFunction(() => !document.querySelector('.cal li.opens'))
  })
  flow('a London program shows the days its firm opened in London, and Compare seasons has them too', 'home', async (p) => {
    await p.evaluate(() => {
      const mk = (n, v) => ({ id: 'PRG-96' + n, type: 'program', values: { Firm: 'Test Firm 9', 'Program name': 'Banking analyst ' + n, 'Program type': 'Summer analyst', Status: 'Closed', ...v }, from: {} })
      App.take({
        ...App.D,
        records: [
          ...App.D.records,
          { id: 'FIR-909', type: 'firm', values: { Firm: 'Test Firm 9', 'Firm type': 'Bulge bracket' } },
          mk('01', { Cycle: 'Summer 2027', Region: 'US', 'Opened on': '2026-01-05' }),
          mk('02', { Cycle: 'Summer 2026', Region: 'US', 'Opened on': '2025-01-15' }),
          mk('03', { Cycle: 'Summer 2027', Region: 'UK', 'Opened on': '2026-09-01', Deadline: '2026-11-30' }),
          mk('04', { Cycle: 'Summer 2026', Region: 'UK', 'Opened on': '2025-09-03', Deadline: '2025-11-20' }),
        ],
      })
      App.go('PRG-9603')
    })
    const days = async () => (await p.locator('.timing li small').allTextContents()).map((t) => t.replace(/,? ?clos.*/, ''))
    await p.waitForSelector('.timing')
    A.deepEqual((await days()).map((t) => /\w{3,9} \d+/.exec(t)[0].slice(0, 5)), ['Sep 1', 'Sep 3'])
    await p.evaluate(() => App.go('PRG-9601'))
    await p.waitForSelector('.timing :text("Jan 5")')
    await p.evaluate(() => App.openList('program', { where: { Kind: ['Internship'], 'Recruiting region': ['Europe'] }, look: 'compare' }))
    const row = p.locator('.compare tr:has-text("Test Firm 9")')
    await row.locator(':text("Opened Sep 1")').first().waitFor()
    A.match(await row.textContent(), /Sep 1, 2026.*Nov 30, 2026.*Sep 3, 2025.*Nov 20, 2025/)
  })
  flow('a view saved under a group that has since been split still shows its firms', 'home', async (p) => {
    const old = { name: 'Funds', where: { 'Firm group': ['Private equity, credit and VC', 'Hedge fund'] } },
      now = ['Private equity', 'Venture capital', 'Private credit', 'Growth equity or VC, to sort', 'Hedge fund'],
      of = () => p.evaluate(() => App.S.saved.firm[0].where['Firm group'])
    await p.evaluate((v) => localStorage.setItem('crm-views', JSON.stringify({ firm: [v] })), old)
    await p.reload()
    await p.waitForSelector('#main h1:not([aria-busy] h1)')
    A.deepEqual(await of(), now)
    await p.evaluate(() => App.go('firms'))
    await p.click('[data-do=view][data-name=Funds]')
    await p.waitForSelector('.viewbar [aria-pressed=true]:has-text("Funds")')
    A.ok((await p.locator('#main table.grid tbody tr[data-key^=tr]').count()) > 0)
    /* The same for one that the server kept for the person. */
    await p.evaluate((v) => {
      App.D.loaded = false
      App.take({ ...App.D, mine: { stars: [], views: { firm: [{ ...v, where: { 'Firm group': ['Growth equity', 'Private equity'] } }] } } })
    }, old)
    A.deepEqual(await of(), ['Private equity'])
  })
  flow('a calendar and a timeline of all programs say which are full-time or in Europe, and a line opens only its own', 'home', async (p) => {
    const day = await p.evaluate(
      (l) => {
        const day = Kit.plus(Kit.today(), 3)
        App.take({ ...App.D, records: [...App.D.records, ...l.map((r) => ({ ...r, values: { ...r.values, ...(r.id < 'PRG-9003' ? { Deadline: day } : {}) } }))] })
        App.openList('program', { where: {}, look: 'calendar' })
        App.S.lists.program.month = day.slice(0, 7)
        App.render()
        return day
      },
      [
        program(1, { Firm: 'Stonevale Bank', Cycle: 'Full-time 2027' }),
        program(2, { Firm: 'Calder Row Partners', Region: 'UK', Cycle: 'Summer 2027' }),
        program(3, {}),
        program(4, {}),
        program(5, { Cycle: 'Full-time 2027' }),
        program(6, { Region: 'UK' }),
      ],
    )
    const at = (firm) => p.locator(`.cal ol > li:has(time[datetime="${day}"]) ul li`, { hasText: firm }),
      line = (firm) => p.locator('.lanes li', { hasText: firm }),
      look = (where, look) => p.evaluate((o) => App.openList('program', o), { where, look })
    await at('Stonevale Bank').locator('.jobtag:has-text("Full-time")').waitFor()
    await at('Calder Row Partners').locator('.jobtag:text-is("Europe")').waitFor()
    await look({}, 'timeline')
    await line('Stonevale Bank').locator('.jobtag:has-text("Full-time")').first().waitFor()
    await line('Calder Row Partners').locator('.jobtag:text-is("Europe")').first().waitFor()
    const pell = line('Pell River Capital').filter({ hasText: 'internships' })
    A.match(await pell.textContent(), /internships and 1 full-time job.*Some Europe/)
    /* Among internships in the US nothing has to be said, and the line stands for those alone. */
    await look(undefined, 'timeline')
    await pell.waitFor()
    A.equal(await p.locator('.lanes .jobtag').count(), 0)
    const n = parseInt(/\d+ internships/.exec(await pell.textContent()))
    await pell.locator('a').click()
    await p.waitForSelector('table.grid')
    A.equal(await p.textContent('#main h1'), 'Internships')
    A.equal(await p.locator('table.grid tbody tr.child').count(), n)
  })
  for (const how of ['a pasted link', 'the page of a saved program'])
    flow(`${how} that is still being read leaves a form started since alone`, 'home', async (p) => {
      await p.evaluate(() => {
        PreviewData.read = () => new Promise((done) => (window.answer = () => done({ title: 'Analyst', text: 'Northgate Securities 2028 Summer Analyst. Apply by January 20, 2027.' })))
      })
      if (how === 'a pasted link') await add(p, 'https://northgate.example/jobs/99887-analyst')
      else {
        await p.evaluate(() => App.go(App.D.records.find((r) => r.type === 'program' && r.values.Status === 'Opened' && r.values['Application link'] && App.asks(r).length).id))
        await p.click('[data-do=readposting]')
      }
      await p.waitForSelector('.steps.live')
      await p.waitForFunction(() => window.answer)
      await p.keyboard.press('Escape')
      await p.evaluate(() => App.go('questions'))
      await p.click('.head [data-do=addtype]')
      await p.fill('#add-question', 'How do you value a company with no profits?')
      await p.evaluate(() => window.answer())
      await p.waitForTimeout(100)
      A.equal(await p.inputValue('#add-question'), 'How do you value a company with no profits?')
    })
  flow('a form chosen right after typing stays', 'home', async (p) => {
    await add(p, 'Calder')
    await p.waitForSelector('.kinds [data-type=firm]')
    await p.locator('#addbox').pressSequentially(' Row')
    await p.evaluate(() => document.querySelector('.kinds [data-type=firm]').click())
    await p.waitForTimeout(400) // the box is read 0.3 s after the last key
    A.equal(await p.inputValue('#add-firm'), 'Calder Row')
  })
  flow('what is typed stays when the page is drawn again by itself', 'programs', async (p) => {
    /* A box whose words no screen keeps says so with data-keep. */
    const stays = async (box, words) => {
      await p.fill(box, words)
      await p.evaluate(() => App.hold({ ...App.D, activity: [{ id: 'z' + Math.random(), at: new Date().toISOString(), by: 'you', record: 'PRG-0001', label: 'x', field: 'Notes', value: 'y' }, ...App.D.activity] }))
      A.equal(await p.inputValue(box), words)
    }
    await p.click('#saveview')
    await stays('#viewname', 'My London list')
    await p.evaluate(() => App.go('fields'))
    await p.locator('[data-do=fopen]').first().click()
    await stays('#termnew', 'Quant trading')
    await p.evaluate(() => {
      App.waiting()[0].url = ''
      App.S.updates.tab = 'wait'
      App.go('updates')
    })
    await p.waitForSelector('[data-form=addlink] input')
    await stays(`[id="${await p.locator('[data-form=addlink] input').first().getAttribute('id')}"]`, 'https://northgate.example/students/2028')
  })
  flow('a key held down answers or skips one blank, not the ones after it', 'blanks', async (p) => {
    await p.evaluate(() => {
      const add = PreviewData.add
      window.sent = 0
      PreviewData.add = (...a) => (window.sent++, add(...a))
    })
    const hold = async (key) => {
      for (let i = 0; i < 12; i++) {
        await p.keyboard.down(key)
        await p.waitForTimeout(30)
      }
      await p.keyboard.up(key)
    }
    await p.locator('.viewbar [data-name=club]').click()
    const skipped = () => p.evaluate(() => App.S.blanks.skip.length)
    for (let i = 0; i < 9 && !(await p.locator('.answers .btn').count()); i++) await p.click('[data-do=bskip]')
    await hold('1')
    A.equal(await p.evaluate(() => window.sent), 1)
    const was = await skipped()
    await hold('s')
    A.equal(await skipped(), was + 1)
  })
  flow('a window made narrower keeps what is being typed about a record', 'firms', async (p) => {
    const id = await p.evaluate(() => {
      const id = App.D.records.find((r) => r.type === 'firm').id
      App.openRecord(id)
      App.acts.edit({ dataset: { id, f: 'Notes' } })
      return id
    })
    await p.fill('#edit-notes', 'Half a paragraph')
    await p.setViewportSize({ width: 1100, height: 800 })
    await p.waitForFunction((id) => location.hash === '#' + id, id)
    await p.waitForSelector('#main h1:not([aria-busy] h1)')
    A.equal(await p.inputValue('#edit-notes'), 'Half a paragraph')
  })
  for (const hash of ['%', '100%25%', 'constructor', 'toString-x'])
    flow(`an address nobody has, #${hash}, opens Home`, hash, async (p) => {
      A.equal(await p.evaluate(() => App.S.at.name), 'home')
  })
  flow('a file that got another name keeps it when the save is tried again', 'home', async (p, { toast, saved }) => {
    await p.evaluate(() => {
      const add = PreviewData.add
      window.up = 0
      PreviewData.file = async (f) => (window.up++, { name: f.name.replace('.pdf', ' (2).pdf') })
      PreviewData.add = async () => {
        PreviewData.add = add
        throw new Error('The CRM is not answering.')
      }
      App.openAdd({ type: 'material', raw: {} })
    })
    await p.setInputFiles('#dialog input[data-in=pickfile]', { name: 'Primer.pdf', mimeType: 'application/pdf', buffer: Buffer.from('invented') })
    await p.fill('#add-title', 'A primer of our own')
    await p.keyboard.press('Control+Enter')
    await toast('The CRM is not answering.')
    await p.keyboard.press('Control+Enter')
    await p.waitForSelector('.done')
    A.equal((await saved('material', 'A primer of our own')).values.File, 'Primer (2).pdf')
    A.equal(await p.evaluate(() => window.up), 1)
  })
  flow('more files or rows than fit say how many were read', 'home', async (p) => {
    await p.evaluate(() => App.openAdd())
    await p.setInputFiles('#addfiles', Array.from({ length: 53 }, (_, i) => ({ name: `Guide ${i + 1}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('x') })))
    await p.waitForSelector('.many .hint:has-text("Only the first 50 were read. Add the other 3 next.")')
    await p.evaluate(() => App.acts.clearadd())
    await p.evaluate((text) => App.openAdd({ text }), ['Question\tTopic', ...Array.from({ length: 2004 }, (_, i) => `What is number ${i}?\tValuation`)].join('\n'))
    await p.waitForSelector('.many .hint:has-text("Only the first 2,000 rows were read, down to “What is number 1999?”. Paste the other 4 next, with the line of headings above them.")')
  })
  flow('a long sheet is drawn in parts, never without a row to fix, and typing in a row draws that row and the counts', 'clubs', async (p) => {
    await add(
      p,
      ['University\tClub\tTakes new members', ...Array.from({ length: 500 }, (_, i) => `Carrow College\tQz${i}\t${i === 450 ? 'Summer' : 'Fall'}`)].join('\n'),
    )
    await p.waitForSelector('.many-rows')
    const drawn = () => p.evaluate(() => [...document.querySelectorAll('.many-rows > .new, .many-rows > .fix')].map((x) => +x.dataset.key.slice(5)))
    A.deepEqual(await drawn(), [...Array(200).keys(), 450])
    A.match(await p.textContent('[data-key=many-rest]'), /Show 200 more of 299/)
    A.equal(await p.innerText('.many h3'), '499 new, 1 to fix')
    A.match(await p.innerText('[data-do=saverows]'), /Save 499 clubs/)
    await p.focus('#cell-450-takes-new-members')
    await p.selectOption('#cell-450-takes-new-members', 'Fall')
    A.equal(await p.innerText('.many h3'), '500 new')
    A.match(await p.innerText('[data-do=saverows]'), /Save 500 clubs/)
    A.equal(await p.evaluate(() => document.activeElement.id), 'cell-450-takes-new-members')
    A.equal((await drawn()).at(-1), 450) // fixed, and still where it was
    await p.fill('#cell-3-school', '')
    A.equal(await p.innerText('.many h3'), '499 new, 1 to fix')
    A.equal(await p.getAttribute('[data-key=many-3]', 'class'), 'fix')
    // The focus goes on beside what went away, never back to the page.
    const at = () => p.evaluate(() => document.activeElement.closest('.many-rows > li')?.dataset.key)
    await p.click('[data-key=many-3] [data-do=droprow]')
    A.equal(await p.innerText('.many h3'), '499 new')
    A.equal(await at(), 'many-4')
    await p.click('[data-do=morerows]')
    A.equal((await drawn()).length, 400)
    A.equal(await at(), 'many-rest')
    await p.click('[data-do=morerows]')
    // One press of Enter too many takes no row out.
    const rows = await p.locator('.many-rows > li').count()
    await p.keyboard.press('Enter')
    A.equal(await p.locator('.many-rows > li').count(), rows)
    A.equal(await at(), 'many-400')
    A.deepEqual(await drawn(), [...Array(500).keys()].filter((i) => i !== 3))
    A.equal(await p.locator('[data-key=many-rest]').count(), 0)
  })
  flow('rows copied for a sheet start no formula there, as in the download', 'questions', async (p) => {
    const rows = await p.evaluate(async () => {
      const mk = (n, q) => ({ id: 'QST-990' + n, type: 'question', values: { Question: q, Topic: 'Valuation' }, from: {} }),
        out = {}
      App.take({ ...App.D, records: [mk(1, '=HYPERLINK("https://sheet.example/?"&A1,"Answer")'), mk(2, '-2+3'), mk(3, 'What is a DCF?')] })
      App.render()
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => (out.copy = t) } })
      App.acts.copyall()
      URL.createObjectURL = (b) => ((out.file = b.text()), 'blob:none')
      HTMLAnchorElement.prototype.click = () => {}
      PreviewData.preview = false
      App.acts.download()
      PreviewData.preview = true
      return { copy: out.copy.split('\n').slice(1).map((l) => l.split('\t')[0]).sort(), file: await out.file }
    })
    A.deepEqual(rows.copy, [`'-2+3`, `'=HYPERLINK("https://sheet.example/?"&A1,"Answer")`, 'What is a DCF?'])
    A.match(rows.file, /^'-2\+3,/m)
    A.match(rows.file, /^"'=HYPERLINK/m)
  })
  flow('a list described in words changes only the list it was asked on, also when it is undone', 'programs', async (p, { toast }) => {
    await p.evaluate(() => {
      PreviewData.ask.send = (q, on) =>
        new Promise((done) => {
          window.answer = () => {
            on({ view: { type: 'program', where: { Region: ['UK'] }, sort: 'Firm' } })
            on({ text: 'Here they are.' })
            done()
          }
        })
    })
    const asked = async () => {
        await p.click('#f-more')
        await p.click('[data-f=words]')
        await p.fill('#wordsq', 'What is there in the UK')
        await p.keyboard.press('Enter')
        await p.waitForFunction(() => window.answer)
      },
      state = () => p.evaluate(() => JSON.stringify(['program', 'firm'].map((k) => App.S.lists[k] && [App.S.lists[k].where, App.S.lists[k].sort, App.S.lists[k].dir])))
    await p.evaluate(() => App.go('firms'))
    await p.evaluate(() => App.go('programs'))
    await p.waitForSelector('#f-more')
    const was = await state()
    /* Gone to another list before the answer: that one stays, and theirs is a press away. */
    await asked()
    await p.evaluate(() => App.go('firms'))
    await p.waitForSelector('#main h1:has-text("Firms")')
    await p.evaluate(() => window.answer())
    await toast('Your list of programs is ready')
    A.equal(await state(), was)
    await p.click('#toastDo')
    await p.waitForFunction(() => App.S.at.arg === 'program' && App.S.lists.program.where.Region?.[0] === 'UK')
    /* Home is no list. */
    await p.evaluate(() => delete window.answer)
    await asked()
    await p.evaluate(() => App.go('home'))
    await p.waitForSelector('#main .hcard, #main [data-key^=hc-]')
    await p.evaluate(() => window.answer())
    await toast('Your list of programs is ready')
    await p.click('#toastDo')
    await p.waitForSelector('#f-more')
    /* Undone from another list. */
    const before = await state()
    await p.evaluate(() => delete window.answer)
    await asked()
    await p.evaluate(() => window.answer())
    await toast('Here they are.')
    await p.evaluate(() => App.go('firms'))
    await p.waitForSelector('#main h1:has-text("Firms")')
    await p.click('#toastDo')
    A.equal(await state(), before)
  })
  flow('what is typed and pressed in a window or in a cell of the table draws only that, and the page is as it would be', 'firms', async (p, { toast }) => {
    await p.evaluate(() => {
      window.draws = 0
      const { draw } = App.screens.list
      App.screens.list.draw = (...a) => (window.draws++, draw(...a))
      window.page = () => ['#main', '#nav', '#top', '#bar'].map((q) => document.querySelector(q).innerHTML).join()
    })
    const alone = async (what, does) => {
      await p.evaluate(() => (window.draws = 0))
      await does()
      A.equal(await p.evaluate(() => window.draws), 0, what)
      A.ok(await p.evaluate(() => [window.page(), App.render(), window.page()].filter(Boolean).every((x, _, l) => x === l[0])), what)
    }
    await alone('open Search', () => p.keyboard.press('Control+k'))
    await p.keyboard.type('a')
    const first = await p.getAttribute('#findbox', 'aria-activedescendant')
    await alone('an arrow key in Search', () => p.keyboard.press('ArrowDown'))
    A.notEqual(await p.getAttribute('#findbox', 'aria-activedescendant'), first)
    await alone('close Search', () => p.keyboard.press('Escape'))
    await alone('open Add', () => p.keyboard.press('n'))
    await alone('type in Add', () => p.keyboard.type('a firm'))
    await p.evaluate(() => (App.acts.clearadd(), App.hide(), App.openAdd({ type: 'question', raw: {} })))
    await alone('type in a form', async () => {
      await p.fill('#add-question', 'Why this firm')
      await p.waitForSelector('.savebar .btn.main:not([aria-disabled=true])')
    })
    await p.evaluate(() => (App.acts.clearadd(), App.hide()))
    const cell = p.locator('.grid [data-do=cell][data-f=HQ]').first()
    await cell.evaluate((e) => e.click())
    await alone('type in a cell', async () => {
      await p.fill('.cellpop input', 'Boston, MA')
      A.equal(await p.inputValue('.cellpop input'), 'Boston, MA')
    })
    /* What is typed on the page itself while a cell is open still changes the page. */
    await p.keyboard.press('Control+Enter')
    await toast('saved')
    A.ok(await p.evaluate(() => window.draws > 0))
    /* The press that opens a window also closes an open menu of the page. */
    await p.keyboard.press('Escape')
    await p.click('#f-more')
    await p.click('#nav [data-do=find]')
    A.equal(await p.locator('#main .pop').count(), 0)
    A.equal(await p.getAttribute('#f-more', 'aria-expanded'), 'false')
  })
  flow('a window that only gets higher or lower draws no list, and one that gets wider does', 'programs', async (p) => {
    await p.setViewportSize({ width: 390, height: 844 })
    await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
    await p.evaluate(() => {
      window.draws = window.sizes = 0
      const { draw } = App.screens.list
      App.screens.list.draw = (...a) => (window.draws++, draw(...a))
      addEventListener('resize', () => requestAnimationFrame(() => requestAnimationFrame(() => window.sizes++)))
    })
    const to = async (width, height) => {
      const n = await p.evaluate(() => window.sizes)
      await p.setViewportSize({ width, height })
      await p.waitForFunction((n) => window.sizes > n, n)
      return p.evaluate(() => window.draws)
    }
    A.equal(await to(390, 900), 0)
    A.equal(await to(390, 844), 0)
    A.ok(await p.evaluate(() => { const was = document.body.innerHTML; App.render(); window.draws = 0; return was === document.body.innerHTML }))
    A.ok((await to(844, 390)) > 0)
  })
  flow('a menu, and the record beside a list, are drawn without the list, and the page is as it would be', 'programs', async (p) => {
    await p.evaluate(() => {
      window.draws = 0
      const { draw } = App.screens.list
      App.screens.list.draw = (...a) => (window.draws++, draw(...a))
      window.page = () => ['#main', '#peek', '#nav', '#top', '#bar'].map((q) => document.querySelector(q).innerHTML).join()
    })
    const alone = async (what, does, n = 0) => {
      await p.evaluate(() => (window.draws = 0))
      await does()
      A.equal(await p.evaluate(() => window.draws), n, what)
      const [was, whole] = await p.evaluate(() => [window.page(), (App.render(), window.page())])
      A.ok(was === whole, what)
    }
    for (const id of ['f-more', 'by', 'display', 'look', 'export', 'saveview']) {
      await alone('open ' + id, () => p.click('#' + id))
      A.equal(await p.locator(`#${id}-pop`).count(), 1)
    }
    await alone('another menu closes the first', () => p.click('#by'))
    A.equal(await p.locator('.pop').count(), 1)
    await alone('Esc closes it', () => p.keyboard.press('Escape'))
    A.equal(await p.evaluate(() => document.activeElement.id), 'by')
    /* What was looked for in a menu is forgotten with it. */
    const line = () => p.locator('#f-more-pop [data-do=filterfield]:visible').first()
    await p.click('#f-more')
    const lines = await p.locator('#f-more-pop').innerHTML()
    if (await line().count()) await line().click()
    await alone('press beside it', () => p.mouse.click(2, 2))
    await alone('open it again', () => p.click('#f-more'))
    A.equal(await p.locator('#f-more-pop').innerHTML(), lines)
    /* A row pressed while a menu is open closes the menu, which takes a whole drawing. */
    await p.locator('td.title a').first().evaluate((e) => e.click())
    A.equal(await p.locator('.pop').count(), 0)
    A.equal(await p.locator('#main tr.here').count(), 1)
    await alone('another record', () => p.click('td.title a >> nth=2'))
    await alone('another tab', () => p.click('#peek [data-do=rtab][data-name=sources]'))
    await alone('next', () => p.click('#peek [aria-label=Next]'))
    A.equal(await p.locator('#main tr.here').count(), 1)
    await p.click('#peek [data-do=unpeek]')
    await p.waitForFunction(() => !document.querySelector('#peek').firstChild)
    A.equal(await p.locator('#main tr.here').count(), 0)
    await alone('open a record', () => p.click('td.title a >> nth=1'))
    /* Compare marks the firm that is open beside it. */
    await p.evaluate(() => App.openList('program', { look: 'compare', where: {} }))
    await alone('a firm in Compare', () => p.click('.compare a.refchip >> nth=1'))
    A.equal(await p.locator('#main tr.here').count(), 1)
    /* On a phone, a menu of the list closes the one behind More. */
    await p.setViewportSize({ width: 390, height: 844 })
    await p.waitForFunction(() => !App.S.peek) // it is a page of its own there
    await p.evaluate(() => App.openList('program', { where: {} }))
    await p.waitForSelector('#f-more')
    await p.click('#bar [data-do=menu]')
    await p.locator('#f-more').evaluate((e) => e.click())
    A.deepEqual(await p.evaluate(() => [document.body.classList.contains('menu'), document.querySelector('#bar [data-do=menu]').getAttribute('aria-expanded'), !!document.querySelector('#f-more-pop')]), [false, 'false', true])
  })
  flow('the assistant beside a list opens, is typed to and closes without the list, and the page is as it would be', 'programs', async (p) => {
    await p.evaluate(() => {
      window.draws = 0
      const { draw } = App.screens.list
      App.screens.list.draw = (...a) => (window.draws++, draw(...a))
      window.page = () => {
        const { id, dataset, selectionStart, value } = document.activeElement
        return JSON.stringify([...['#main', '#peek', '#nav', '#top', '#bar'].map((q) => document.querySelector(q).innerHTML), document.body.className, document.querySelector('#peek').inert, [id, { ...dataset }, selectionStart, value]])
      }
    })
    const press = async (what, does, n = 0) => {
      await p.evaluate(() => (window.draws = 0))
      await does()
      A.equal(await p.evaluate(() => window.draws), n, what)
      const [was, whole] = await p.evaluate(() => [window.page(), (App.render(), window.page())])
      A.ok(was === whole, what)
    }
    const key = (k) => () => p.keyboard.press(k),
      chat = (open) => p.waitForFunction((open) => !!document.querySelector('#chatbox') === open, open)
    for (const beside of [false, true]) {
      const what = beside ? 'over a record: ' : ''
      if (beside) await p.locator('#main td.title a, #main [data-do=open]').first().click()
      await press(what + 'open', async () => (await p.evaluate(() => App.askAbout(App.rec(App.S.peek))), await chat(true)))
      A.equal(await p.evaluate(() => document.activeElement.id), 'chatbox')
      for (const k of ['W', 'h', 'o', 'Backspace', 'ArrowLeft', 'x', 'Space', '@', 'a']) await press(`${what}type ${k}`, key(k))
      A.equal(await p.inputValue('#chatbox'), 'Wx @ah')
      await press(what + 'close', () => p.evaluate(() => App.acts.unpeek()))
      await chat(false)
      await p.evaluate(() => (App.askAbout(), (App.S.chat.text = ''), App.acts.unpeek()))
      await chat(false)
    }
    /* A menu that is open on the page is closed by the same press: that takes a whole drawing. */
    await p.locator('#f-more').evaluate((e) => e.click())
    await press('open over a menu', () => p.evaluate(() => App.askAbout()), 1)
    A.equal(await p.locator('.popwrap > .pop').count(), 0)
    /* By keyboard the box can be reached while a menu is open. The assistant's own menu then closes that one. */
    await p.locator('#f-more').press('Enter')
    await p.locator('#chatbox').focus()
    await press('type W under a menu', key('W'))
    A.equal(await p.locator('#main .popwrap > .pop').count(), 1)
    await press('type a space', key('Space'))
    await press('type @ under a menu', key('@'), 1)
    A.equal(await p.locator('#main .popwrap > .pop').count(), 0)
  })
  flow('a cell that opens and closes, a tick and a group that folds draw only what changes, and the page is as it would be', 'programs', async (p, { toast }) => {
    await p.evaluate(() => {
      window.draws = 0
      const { draw } = App.screens.list
      App.screens.list.draw = (...a) => (window.draws++, draw(...a))
      window.page = () => {
        const { id, dataset, selectionStart } = document.activeElement
        return JSON.stringify([
          ...['#main', '#peek', '#nav', '#top', '#bar'].map((q) => document.querySelector(q).innerHTML),
          [...document.querySelectorAll('#main input, #main select')].map((e) => (e.type === 'checkbox' ? e.checked : e.value)),
          [id, { ...dataset }, selectionStart, !!document.querySelector('.cellpop:popover-open'), document.querySelector('.tablewrap').scrollTop],
          App.order,
        ])
      }
    })
    /* `n`: how often the list is drawn. The page is compared with the one that a whole drawing leaves. */
    const press = async (what, does, n = 0) => {
      await p.evaluate(() => (window.draws = 0))
      await does()
      A.equal(await p.evaluate(() => window.draws), n, what)
      const [was, whole] = await p.evaluate(() => [window.page(), (App.render(), window.page())])
      A.ok(was === whole, what)
    }
    const press1 = (q, i = 0) => () => p.locator('#main ' + q).nth(i).evaluate((e) => e.click()),
      count = (q) => p.locator('#main ' + q).count(),
      cells = async (what) => {
        const at = (i) => press1('.grid [data-do=cell]', i)
        await press(what + ': open a cell', at(0))
        A.equal(await count('.cellpop'), 1)
        A.ok(await p.evaluate(() => document.activeElement.closest('.cellpop')), what)
        await press(what + ': another one', at(4))
        A.equal(await count('.cellpop'), 1)
        await press(what + ': Esc', () => p.keyboard.press('Escape'))
        A.equal(await count('.cellpop'), 0)
        A.equal(await p.evaluate(() => document.activeElement.dataset.do), 'cell')
        await press(what + ': open it again', at(4))
        await press(what + ': Cancel', () => p.click('.cellpop [data-do=editoff]'))
        await press(what + ': and again', at(0))
        await press(what + ': press beside it', press1('h1'))
        A.equal(await count('.cellpop'), 0)
      },
      ticks = async (what, q) => {
        await press(`${what}: tick`, press1(q))
        A.equal(await count('.bulk'), 1)
        await press(`${what}: a second one`, press1('.grid tbody [data-in^=choose]', 2))
        await press(`${what}: all`, press1('[data-in=chooseall]'))
        await press(`${what}: one less`, press1(q))
        await press(`${what}: none`, press1('.bulk [data-do=unchoose]'))
        A.equal(await count('.bulk, #main tr.chosen, #main input:checked, #main input.some'), 0)
      },
      folds = async (what) => {
        const n = await count('tbody tr')
        await press(`${what}: fold`, press1('.grouphead [data-do=shut]'))
        A.ok((await count('tbody tr')) < n)
        await press(`${what}: tick the folded group`, press1('[data-in=choosegroup]'))
        await press(`${what}: unfold`, press1('.grouphead [data-do=shut]'))
        A.equal(await count('tbody tr'), n)
        await press(`${what}: tick it no more`, press1('[data-in=choosegroup]'))
      }
    /* Programs under their firm, a firm closed and open. */
    await ticks('a firm', '[data-in=choosebank]')
    await folds('programs')
    await press1('[data-do=bank]')()
    await ticks('a program', '[data-in=choose]')
    await folds('an open firm')
    await cells('programs')
    /* The record beside the list stays, and its row stays marked. */
    if (await count('td.title a')) await press1('td.title a')()
    await ticks('beside a record', '[data-in=choose]')
    await cells('beside a record')
    A.equal(await count('tr.here'), 1)
    /* A row that stands in two groups is ticked in both, and its editor opens in the one that was pressed. */
    await p.evaluate(() => {
      const r = App.D.records.find((r) => r.type === 'firm')
      r.values['Firm type'] = 'Bulge bracket; Middle market'
      App.openList('firm', { where: {} })
    })
    await p.waitForSelector('#main h1:has-text("Firms")')
    await p.evaluate(() => App.acts.by({ dataset: { f: 'Firm type' } }))
    const two = await p.evaluate(() => App.D.records.find((r) => r.type === 'firm').id)
    A.equal(await count(`tr[data-of="${two}"]`), 2)
    await press('a row in two groups', press1(`[data-in=choose][value="${two}"]`, 1))
    A.equal(await count(`tr.chosen[data-of="${two}"]`), 2)
    await press('and no more', press1(`[data-in=choose][value="${two}"]`))
    await press('its cell', press1(`tr[data-of="${two}"] [data-do=cell]`))
    A.equal(await count('.cellpop'), 1)
    await p.keyboard.press('Escape')
    await cells('firms')
    await ticks('firms', '[data-in=choose]')
    await folds('firms')
    /* What was typed and not saved is left with Esc. Saved and undone, the list is drawn. */
    const hq = '.grid [data-do=cell][data-f=HQ]'
    await press1(hq)()
    await p.fill('.cellpop input', 'Boston, MA')
    await press('Esc over what was typed', () => p.keyboard.press('Escape'))
    await press1(hq)()
    await p.fill('.cellpop input', 'Boston, MA')
    await p.keyboard.press('Control+Enter')
    await toast('saved')
    await press('a tick after a save', press1('[data-in=choose]'))
    await press('a cell after a save', press1(hq, 1))
    await p.keyboard.press('Escape')
    /* A table that shows only its first rows gets others when a group folds: the list is drawn. */
    await p.evaluate(() => ((App.S.lists.firm.most = 3), App.render()))
    await press('fold where not every row shows', press1('.grouphead [data-do=shut]'), 1)
    await press('unfold there', press1('.grouphead [data-do=shut]'), 1)
    /* A press that also closes a menu takes a whole drawing. */
    await p.click('#f-more')
    await press1('.grid [data-do=cell]')()
    A.deepEqual([await count('.popwrap > .pop'), await count('.cellpop')], [0, 1])
  })
  flow('a box that is pressed while an editor is open keeps its tick', 'firms', async (p) => {
    const box = async () => {
        const at = await p.locator('#main [data-in=choose]').nth(4).locator('..').boundingBox()
        await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2) // with the mouse: the press closes the editor before the box is read
      },
      chosen = () => p.evaluate(() => App.S.lists.firm.chosen.length)
    for (const editor of ['.grid [data-do=cell][data-f=HQ] >> nth=8', '#peek [data-do=edit] >> nth=1']) {
      if (editor.startsWith('#peek')) await p.click('#main td.title a >> nth=1')
      for (const n of [1, 0]) {
        await p.locator(editor).evaluate((e) => e.click())
        await p.waitForSelector('.cellpop')
        await box()
        A.equal(await p.locator('.cellpop').count(), 0)
        A.equal(await chosen(), n, editor)
        A.equal(await p.locator('#main tr.chosen').count(), n)
      }
    }
  })
})
