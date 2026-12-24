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
            localStorage.setItem('crm-me', '"AB"')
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
      A.ok((await p.locator(`tr[data-key="tr-${id.a}"]`).innerText()).replace(/\s+/g, ' ').includes(says), 'list')
      await p.setViewportSize({ width: 390, height: 844 })
      A.ok(await p.locator(`tr[data-key="tr-${id.a}"] .when`).first().isVisible(), 'on a phone too')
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
    A.equal(await p.locator('.tracker [data-l="Firm"]').count(), firms.length + 4)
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
    await p.waitForSelector('.ours:has-text("On the application form")')
    await p.waitForSelector('q:has-text("The salary is")')
    A.equal(await p.locator('q:has-text("application form")').count(), 0)
  })

  /* Adding */
  flow('a link to a posting: filled in, saved, undone', 'home', async (p, { saved }) => {
    await add(p, 'https://summitferry.example/jobs/5512098')
    await p.waitForSelector('text=Filled in from')
    A.equal(await p.inputValue('[id$="-program-name"]'), '2028 Summer Analyst, Real Assets')
    await p.keyboard.press('Control+Enter')
    await p.waitForSelector('.done')
    A.equal((await saved('program', '2028 Summer Analyst, Real Assets')).values['Visa sponsorship'], 'No')
    await p.click('[data-do=undoadd]')
    await p.waitForSelector('#addbox')
    await p.waitForTimeout(100)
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
    const pick = async (v) => p.click(`.draft > .field label:text-is("${v}")`)
    await p.fill('[id$="-program-name"]', '2028 Summer Analyst')
    await pick('Summer 2028')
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
      A.equal((await v()).from.Location.by, 'AB')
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
    await p.waitForTimeout(80)
    A.notEqual(await p.textContent('#peek h2'), one)
    await p.keyboard.press('Escape')
    await p.waitForSelector('#peek', { state: 'hidden', timeout: 2000 }) // it closes by going back, which takes a moment
  })
  flow('filter, save as a view, find it again after a reload', 'programs', async (p) => {
    await p.click('#f-firm-type')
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
  flow('several rows at once, and back', 'programs', async (p, { data, toast, undo }) => {
    const s = async () =>
        (await data()).records.filter((r) => r.values.Status === 'Closed' && r.type === 'program').length,
      was = await s()
    await p.click('tbody .tick label >> nth=0')
    await p.click('tbody .tick label >> nth=1')
    await p.selectOption('#bulkv', 'Closed')
    await p.click('.bulk .btn.main')
    await toast('saved')
    A.equal(await s(), was + 2)
    await undo()
    await toast('Undone')
    A.equal(await s(), was)
  })
  flow('a card dragged on the board opens the change', 'programs', async (p, { data }) => {
    await p.click('[data-to=board]')
    await p.dragAndDrop('.col[data-drop=Expected] .card >> nth=0', '.col[data-drop=Opened]', {
      targetPosition: { x: 100, y: 20 },
    })
    await p.waitForTimeout(400)
    const open = await p.evaluate(() => App.S.edit && [App.S.edit.open[0], App.S.edit.raw.Status]),
      n = (await data()).activity[0]
    A.ok(
      open ? open.join() === 'Status,Opened' : n.field === 'Status' && n.value === 'Opened',
      JSON.stringify([open, n]),
    )
  })
  flow('columns can be chosen, sorted, and rows starred', 'firms', async (p) => {
    await p.click('#cols')
    await p.click('.pop label:has-text("Office rule")')
    await p.keyboard.press('Escape')
    await p.waitForSelector('th:has-text("Office rule")')
    await p.click('th button:has-text("HQ")')
    A.equal(await p.getAttribute('th:has-text("HQ")', 'aria-sort'), 'ascending')
    await p.click('tbody .star >> nth=0')
    await p.click('[data-do=starred]')
    A.equal(await p.locator('tbody tr:not(.grouphead, .more)').count(), 1)
  })
  flow('practice: answer, look, next', 'questions', async (p) => {
    await p.click('[data-to=cards]')
    const q = await p.textContent('#practiceq')
    await p.click('[data-do=reveal]')
    await p.waitForSelector('.answer')
    await p.click('[data-do=turn][data-by="1"]')
    A.notEqual(await p.textContent('#practiceq'), q)
    A.equal(await p.$('.answer'), null)
  })

  /* Updates and blanks */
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
    const b = p.locator('.answers .btn').first()
    if (await b.count()) {
      await b.click()
      await p.waitForTimeout(300)
      A.ok((await data()).activity.length === acts + 1 || (await data()).queue.length > 6, 'saved or sent')
    }
    A.ok(n > 1)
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
    await p.waitForTimeout(300)
    A.ok(await p.evaluate(() => Rules.fieldOf('program', 'GPA floor')))
  })
  flow('search finds a record and opens it', 'home', async (p) => {
    await p.keyboard.press('Control+k')
    await p.keyboard.type('quayside')
    await p.waitForSelector('.finder li')
    await p.keyboard.press('Enter')
    await p.waitForTimeout(150)
    A.match(await p.textContent('body'), /Quayside Markets/)
    A.equal(await p.evaluate(() => App.S.peek || App.S.at.arg), 'FRM-011')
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
    await p.waitForSelector('.head h1:has-text("Programs")')
    A.match(await p.textContent('.strip'), new RegExp(`^${due} program`))
    await p.goBack()
    const many = p.locator('[data-key=hc-due] .item[data-firm]').first(),
      n = parseInt(await many.locator('.grow small').textContent())
    await many.click()
    await p.waitForSelector('.head h1:has-text("Programs")')
    A.match(await p.textContent('.strip'), new RegExp(`^${n} program`))
  })
  flow('groups fold, one or all, and stay folded', 'programs', async (p) => {
    const rows = p.locator('.grid tbody tr:not(.grouphead)'),
      all = await rows.count(),
      first = p.locator('.grouphead button').first()
    await first.click()
    A.ok((await rows.count()) < all)
    await p.reload()
    await p.waitForSelector('.grouphead')
    A.equal(await first.getAttribute('aria-expanded'), 'false')
    await p.click('.foldall')
    A.equal(await rows.count(), 0)
    A.equal(await p.textContent('.foldall'), 'Expand all')
    await p.click('.foldall')
    A.equal(await rows.count(), all)
    await p.evaluate(() => App.go('home'))
    await p.click('[data-key=hc-due] .foldhead')
    A.equal(await p.locator('[data-key=hc-due] ul').count(), 0)
    A.equal(await p.locator('.homecard ul').count(), 5)
  })
  flow(
    'the narrow menu shows the round logo, every page with its name, and moves nothing in the page',
    'home',
    async (p) => {
      await p.setViewportSize({ width: 1512, height: 861 })
      const icons = await p.$$eval('#nav .links svg path', (l) => l.map((e) => e.getAttribute('d')))
      A.equal(new Set(icons).size, icons.length, 'two pages share an icon')
      const page = () =>
          p.$$eval('#main .head h1, #main .welcome h2, #main .homecard', (l) =>
            l.map((e) => Math.round(e.getBoundingClientRect().top)),
          ),
        before = await page()
      await p.click('[data-do=fold]')
      A.deepEqual(await page(), before)
      const logo = await p.locator('#nav .brand').boundingBox()
      A.deepEqual([logo.width, logo.height, logo.x + 14], [28, 28, 42])
      A.equal(await p.evaluate(() => document.querySelector('#main').getBoundingClientRect().left), 84)
      A.deepEqual(
        await p.evaluate(() => {
          const m = document.querySelector('.side-mid'),
            cut = [...m.querySelectorAll('a')].filter((a) => a.getClientRects().length && a.scrollWidth > a.clientWidth)
          return [m.scrollHeight - m.clientHeight, cut.length]
        }),
        [0, 0],
        'every page fits, whole',
      )
      A.deepEqual(
        await p.$$eval('#nav :is(.links span:not(.sr), .find span)', (l) =>
          l.filter((e) => !e.closest('.keys, .kept') && e.getBoundingClientRect().height < 11).map((e) => e.innerText),
        ),
        [],
        'a name is not shown',
      )
      /* The one control there without a name says what it is, beside it. */
      const button = p.locator('#nav [data-do=fold]')
      await p.mouse.move(700, 500)
      await button.hover()
      A.equal(await p.textContent('#tip'), 'Widen the menu')
      const [at, tip] = [await button.boundingBox(), await p.locator('#tip').boundingBox()]
      A.ok(tip.x >= at.x + at.width && Math.abs(tip.y + tip.height / 2 - at.y - at.height / 2) < 2)
      await p.keyboard.press('Escape')
      A.equal(await p.isVisible('#tip'), false)
      await button.click()
      A.equal(await p.evaluate(() => document.querySelector('#main').getBoundingClientRect().left), 224)
    },
  )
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
    A.equal(await p.locator('table.grid tbody tr:not(.grouphead, .more)').count(), 12)
    A.match(await p.textContent('.chips'), /Pell River Capital/)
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
})
