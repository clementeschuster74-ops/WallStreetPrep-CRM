/* Nothing moves unless the person moved it. Walks the CRM with about 4,000 invented records and fails when the menu, the bar,
   the tabs, a filter, a column heading or the first row is not where it was, when rows differ in height, or when two screens
   start in different places.  node --test crm/ui/tests/check-still.cjs   (build preview.html first: python3 crm/ui/build.py) */
const { chromium } = require('playwright'),
  { describe, test, before, after } = require('node:test'),
  A = require('node:assert/strict'),
  path = require('path')
let browser
before(async () => {
  browser = await chromium.launch()
})
after(() => browser.close())

const CPUS = Math.min(4, require('os').availableParallelism())

/* As many records as the real CRM holds, made from the preview's own. */
const MANY = { program: 530, firm: 200, school: 153, club: 3000 }
const fill = (many) => {
  const copies = Object.entries(many).flatMap(([type, n]) => {
    const l = App.D.records.filter((r) => r.type === type),
      title = App.T[type].title,
      parent = App.T[type].parent
    return Array.from({ length: Math.max(0, n - l.length) }, (_, i) => {
      const r = l[i % l.length],
        up = parent && l[(i * 7) % l.length].values[parent]
      return {
        ...r,
        id: `${App.T[type].prefix}9${String(i).padStart(4, '0')}`,
        values: {
          ...r.values,
          [title]: `${r.values[title]} ${i % 3 ? '' : 'at the Center for Finance and Markets '}${i + 1}`,
          ...(up && { [parent]: up }),
        },
      }
    })
  })
  return { ...App.D, records: [...App.D.records, ...copies] }
}
async function open(w = 1512, h = 860) {
  const p = await browser.newPage({ viewport: { width: w, height: h } })
  p.setDefaultTimeout(6000)
  await p.goto('file://' + path.join(__dirname, '../preview.html'))
  await p.waitForSelector('.homecard .item')
  await p.evaluate(`{ const fill = ${fill}; App.take(fill(${JSON.stringify(MANY)})); App.render() }`)
  return p
}
/* Where each fixed thing is, by a name that stays the same while the page changes. */
const places = (p) =>
  p.evaluate(() => {
    const out = {},
      put = (name, e, end) => {
        const b = e.getBoundingClientRect()
        if (b.width) out[name] = [end ? b.right : b.left, b.top, b.width, b.height].map((n) => Math.round(n * 2) / 2)
      },
      all = (s, name, of) => document.querySelectorAll(s).forEach((e) => put(`${name} ${of(e)}`, e))
    const label = (e) => e.dataset.name || e.dataset.to || e.id || e.dataset.do || e.getAttribute('aria-label')
    all('#nav .links > :is(a, button)', 'menu', (e) => e.getAttribute('href') || e.dataset.do)
    all('#main > * .head h1, #main > .head h1', 'title', () => '')
    all('.head .looks button, .head .acts > .btn, .head .acts > .popwrap', 'bar', label)
    all('.head .seg:not(.looks) button', 'season', (e) => e.dataset.v)
    all('.viewbar .tabs button', 'tab', label)
    all('.viewbar #saveview', 'button', label)
    all('.filters > *', 'filter', (e) => e.dataset.key || e.className)
    all('.strip > p', 'count', () => '')
    all('.foldall', 'button', () => 'fold all')
    all('.homecard h3', 'card', (e) => e.innerText.split('\n')[0])
    all('.welcome h2, .welcome .btn', 'welcome', (e) => (e.tagName === 'H2' ? 'name' : e.innerText))
    all('.grid thead th', 'column', (e) => e.innerText.trim() || 'tick')
    const body = document.querySelector('.list .body')?.getBoundingClientRect()
    if (body) out['first row'] = [body.left, body.top]
    return out
  })
/* What was there before must still be there, in the same place. Things may be added after it. */
const same = (was, now, what) => {
  const moved = Object.entries(was)
    .filter(([k, v]) => String(now[k]) !== String(v))
    .map(([k, v]) => `${what}: ${k} was at ${v}, is at ${now[k] || 'nowhere'}`)
  return moved
}

describe('still', { concurrency: CPUS }, () => {
  test('on a list, nothing moves when it is sorted, filtered, grouped, narrowed or read again', async () => {
    const p = await open(),
      bad = []
    await p.evaluate(() => App.openList('program'))
    await p.waitForSelector('td.title')
    const was = await places(p)
    A.ok(Object.keys(was).length > 40)
    const step = async (what, run, but = () => true) => {
      await run()
      await p.waitForTimeout(60)
      const from = Object.fromEntries(Object.entries(was).filter(([k]) => but(k)))
      bad.push(...same(from, await places(p), what))
    }
    const act = (name, d) => p.evaluate(([n, d]) => App.acts[n]({ dataset: d }), [name, d])
    for (const f of ['Firm', 'Firm', 'Status', 'Program name', 'Program name', 'Location', 'Deadline'])
      await step(`sort by ${f}`, () => p.click(`.grid th button[data-f="${f}"]`))
    for (const n of await p.locator('.viewbar .tabs button').evaluateAll((l) => l.map((e) => e.dataset.name)))
      await step(`the tab ${n}`, () => p.click(`.viewbar .tabs button[data-name="${n}"]`))
    await act('view', { name: 'All' })
    for (const v of await p.locator('.head .seg:not(.looks) button').evaluateAll((l) => l.map((e) => e.dataset.v)))
      await step(`the season ${v || 'All'}`, () => act('season', { v }))
    await act('season', { v: '' })
    for (const id of ['f-status', 'f-more', 'words', 'by', 'sort', 'cols', 'export', 'saveview'])
      await step(`the menu ${id}`, () => p.click('#' + id))
    await p.keyboard.press('Escape')
    await step('a filter', async () => {
      await p.click('#f-status')
      await p.click('#f-status-pop label >> nth=0')
      await p.keyboard.press('Escape')
    })
    await step('two more filters', async () => {
      for (const id of ['f-firm-type', 'f-track']) {
        if (!(await p.locator('#' + id).count())) continue
        await p.click('#' + id)
        await p.click(`#${id}-pop label >> nth=0`)
        await p.keyboard.press('Escape')
      }
    })
    await step('a search with one result', () => p.fill('#q', 'Markets 1'))
    await step(
      'a search with none',
      () => p.fill('#q', 'zzzz'),
      (k) => !k.startsWith('column'),
    )
    await step('no filter', () => act('clear', {}))
    await step('no groups', () => act('by', { f: '' }))
    await step('groups', () => act('by', { f: 'Deadline' }))
    await step('a folded group', () => p.click('.grouphead button >> nth=0'))
    await step('the group again', () => p.click('.grouphead button >> nth=0'))
    await step('more rows', () => act('moreof', {}))
    await step('a message from the job boards', () =>
      p.evaluate(() => App.toast('1 change saved from the job boards', 'See them', () => {})),
    )
    await step('an open record', () => p.click('td.title a >> nth=2'))
    await step('the assistant', () => p.click('.head .askbtn'))
    await step('nothing beside it', () => p.keyboard.press('Escape'))
    await step('a star', () => p.click('td.tick .star >> nth=0'))
    await step('a chosen row', () => p.click('td.tick label >> nth=0'))
    for (const l of ['tracker', 'timeline', 'board', 'calendar', 'table'])
      await step(
        `the look ${l}`,
        () => act('look', { to: l }),
        (k) => l === 'table' || !/^column|fold all/.test(k),
      )
    await p.close()
    A.deepEqual(bad.slice(0, 40), [], `${bad.length} things moved`)
  })

  test('every table holds still: Home, each kind of record and the Tracker', async () => {
    const p = await open(),
      bad = []
    const act = (name, d) => p.evaluate(([n, d]) => App.acts[n]({ dataset: d }), [name, d])
    const click = (s) => p.evaluate((s) => document.querySelector(s)?.click(), s)
    const at = await places(p)
    const walk = async (where, steps) => {
      await p.waitForTimeout(60)
      const was = await places(p)
      A.ok(
        Object.keys(was).some((k) => /^(column|card)/.test(k)),
        `${where} shows no table`,
      )
      for (const [what, run] of steps) {
        await run()
        await p.waitForTimeout(30)
        bad.push(...same(was, await places(p), `${where}, ${what}`))
      }
    }
    await walk('home', [
      ['a folded card', () => click('.homecard .foldhead')],
      ['the card again', () => click('.homecard .foldhead')],
      ['the assistant', () => click('.head .askbtn')],
      ['nothing beside it', () => p.keyboard.press('Escape')],
      [
        'a star and a viewed record',
        () =>
          p.evaluate(() => {
            App.S.recent = ['FRM-003']
            App.acts.star({ dataset: { id: 'FRM-003' } })
          }),
      ],
      [
        'no records at all, then all of them',
        async () => {
          await p.evaluate(() => {
            window.kept = { ...App.D }
            App.take({ ...App.D, records: [], queue: [] })
            App.render()
          })
          bad.push(...same(at, await places(p), 'home, empty'))
          await p.evaluate(() => {
            App.take(window.kept)
            App.render()
          })
        },
      ],
    ])
    for (const t of await p.evaluate(() => Object.keys(App.T).filter((t) => App.D.records.some((r) => r.type === t)))) {
      await p.evaluate((t) => App.openList(t), t)
      const heads = await p.locator('.grid th button[data-f]').evaluateAll((l) => l.map((e) => e.dataset.f))
      const tabs = await p.locator('.viewbar .tabs button').evaluateAll((l) => l.map((e) => e.dataset.name))
      await walk(t, [
        ['a folded group', () => click('.grouphead button')],
        ['the group again', () => click('.grouphead button')],
        ['every group folded', () => click('.foldall')],
        ['every group again', () => click('.foldall')],
        ...heads.map((f) => [`sort by ${f}`, () => click(`.grid th button[data-f="${f}"]`)]),
        ...tabs.slice(1).map((n) => [`the tab ${n}`, () => click(`.viewbar .tabs button[data-name="${n}"]`)]),
        ['all of them', () => click('.viewbar .tabs button')],
        ['more rows', () => act('moreof', {})],
        ['a search', () => p.fill('#q', 'a')],
        ['no search', () => p.fill('#q', '')],
        ['an open record', () => click('td.title a')],
        ['nothing beside it', () => p.keyboard.press('Escape')],
      ])
    }
    await p.evaluate(() => App.openList('program', { look: 'tracker' }))
    await walk('tracker', [
      ['a folded group', () => click('.grouphead button')],
      ['the group again', () => click('.grouphead button')],
      ['a firm', () => click('.tracker tbody tr:not(.grouphead) button')],
      ['a search', () => p.fill('#q', 'a')],
      ['no search', () => p.fill('#q', '')],
    ])
    await p.close()
    A.deepEqual(bad.slice(0, 30), [], `${bad.length} things moved`)
  })

  /* Where the rows on the screen are, by their record. */
  const onScreen = (p) =>
    p.evaluate(() => {
      const w = document.querySelector('.tablewrap').getBoundingClientRect()
      return Object.fromEntries(
        [...document.querySelectorAll('.grid tbody tr[data-key]')]
          .map((e) => [e.dataset.key, Math.round(e.getBoundingClientRect().top)])
          .filter(([, y]) => y > w.top && y < w.bottom),
      )
    })
  test('a group says how many it has however the list is sorted, and more rows only come after the last', async () => {
    const p = await open()
    await p.evaluate(() => App.openList('program'))
    await p.waitForSelector('td.title')
    const jumps = () => p.locator('.jumps').innerText(),
      was = await jumps(),
      sum = (await p.locator('.jumps .count').allInnerTexts()).reduce((n, x) => n + +x.replace(',', ''), 0)
    A.equal(sum, await p.evaluate(() => App.D.records.filter((r) => r.type === 'program').length))
    for (const f of ['Firm', 'Program name', 'Status']) {
      await p.click(`.grid th button[data-f="${f}"]`)
      A.equal(await jumps(), was, `sorted by ${f}`)
    }
    A.equal(await p.evaluate(() => App.order.length), sum)
    A.equal(await p.locator('.grid tbody tr[data-key]').count(), 200)
    await p.evaluate(() => document.querySelector('.tablewrap').scrollTo(0, 1e6))
    const rows = await onScreen(p)
    A.ok(Object.keys(rows).length > 5)
    await p.click('[data-do=moreof]')
    A.equal(await p.locator('.grid tbody tr[data-key]').count(), 400)
    A.deepEqual(await onScreen(p).then((l) => Object.fromEntries(Object.keys(rows).map((k) => [k, l[k]]))), rows)
    await p.click('.jumps button >> nth=-1')
    A.ok(await p.evaluate(() => document.querySelector('.grid tbody:last-of-type tr[data-key]')))
    await p.click('.foldall')
    A.equal(await p.locator('.grid tbody tr[data-key]').count(), 0)
    A.equal(await p.locator('.grouphead').count(), await p.locator('.jumps button').count())
    await p.close()
  })

  test('a row stays where it is after a change to it, until the list is sorted again', async () => {
    const p = await open()
    await p.evaluate(() => App.openList('program', { where: { Status: ['Opened'] } }))
    await p.waitForSelector('td.title')
    const was = await onScreen(p),
      id = Object.keys(was)[1].slice(3)
    const change = (values) =>
      p.evaluate(
        ([id, values]) =>
          App.save(async () => ({
            data: {
              ...App.D,
              records: App.D.records.map((r) => (r.id === id ? { ...r, values: { ...r.values, ...values } } : r)),
            },
          })),
        [id, values],
      )
    await change({ Deadline: '2031-03-01' })
    A.deepEqual(await onScreen(p), was)
    A.match(await p.innerText(`[data-key="tr-${id}"]`), /Mar 1, 2031/)
    await change({ Status: 'Closed' })
    A.deepEqual(await onScreen(p), was)
    await p.click('.grid th button[data-f="Firm"]')
    A.equal(await p.locator(`[data-key="tr-${id}"]`).count(), 0)
    await p.close()
  })

  test('the bar for chosen rows holds still while more are chosen', async () => {
    const p = await open()
    await p.evaluate(() => App.openList('program'))
    await p.waitForSelector('td.title')
    const at = () =>
      p.locator('.bulk > :is(b, select, button)').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().left))
    await p.click('td.tick label >> nth=0')
    const was = await at()
    await p.click('td.tick label >> nth=1')
    A.deepEqual(await at(), was)
    await p.click('th.tick label')
    A.match(await p.innerText('.bulk b'), /^200 chosen/)
    A.deepEqual(await at(), was)
    await p.close()
  })

  test('new records wait until the person asks for them or goes somewhere else', async () => {
    const p = await open()
    await p.evaluate(() => App.openList('program'))
    await p.waitForSelector('td.title')
    await p.evaluate(() => document.querySelector('.tablewrap').scrollTo(0, 1500))
    const rows = () =>
        p
          .locator('.grid tbody tr')
          .evaluateAll((l) => l.slice(0, 80).map((e) => [e.innerText, e.getBoundingClientRect().top])),
      was = await rows(),
      at = await places(p)
    await p.evaluate(() => {
      const first = App.D.records.find((r) => r.type === 'program' && r.values.Deadline)
      App.hold({
        ...App.D,
        version: 'later',
        records: [{ ...first, id: 'PRG-99990', values: { ...first.values, Deadline: Kit.today() } }, ...App.D.records],
        activity: [
          { id: 'new-1', record: 'PRG-99990', by: 'watcher', label: 'A new one', at: new Date().toISOString() },
          ...App.D.activity,
        ],
      })
    })
    A.deepEqual(await rows(), was)
    A.deepEqual(same(at, await places(p), 'read again'), [])
    await p.click('[data-do=shownew]')
    A.equal(await p.evaluate(() => !!App.rec('PRG-99990')), true)
    await p.close()
  })

  test('every row of a table is as high as the next, and no text in it is cut', async () => {
    const p = await open(),
      bad = []
    // Every choice of every list turns up in the first rows.
    await p.evaluate(() => {
      for (const [type, t] of Object.entries(App.T))
        App.D.records
          .filter((r) => r.type === type)
          .forEach((r, i) => {
            for (const f of t.fields)
              if (f.kind === 'list' && (r.values[f.name] || f.name === 'Who may see'))
                r.values[f.name] = Rules.schema.lists[f.list][i % Rules.schema.lists[f.list].length]
          })
      App.take({ ...App.D })
    })
    for (const t of await p.evaluate(() => Object.keys(App.T))) {
      await p.evaluate((t) => App.openList(t), t)
      await p.waitForTimeout(60)
      bad.push(
        ...(await p.evaluate((t) => {
          const h = [...document.querySelectorAll('.grid tbody tr:not(.grouphead, .more)')].map((e) => [
            e.getBoundingClientRect().height,
            e.innerText,
          ])
          return [
            ...h.filter(([n]) => n !== h[0][0]).map(([n, x]) => `${t}: ${n}, not ${h[0][0]}: ${x}`),
            ...[...document.querySelectorAll('.grid td, .grid th')]
              .filter((e) => e.scrollWidth > e.clientWidth + 1)
              .map((e) => `${t}: wider than its column: ${e.innerText}`),
            ...[...document.querySelectorAll('.grid tbody .pill')]
              .filter((e) => e.closest('td').offsetWidth < 160 && e.offsetHeight > 26)
              .map((e) => `${t}: a tag on two lines: ${e.innerText}`),
            ...[...document.querySelectorAll('.grid td > .incell')]
              .filter((e) => {
                const r = document.createRange()
                r.selectNodeContents(e.parentElement)
                r.setEndBefore(e)
                return [...r.getClientRects()].some((b) => b.width && b.right > e.getBoundingClientRect().left)
              })
              .map((e) => `${t}: the pencil covers: ${e.parentElement.innerText}`),
          ]
        }, t)),
      )
    }
    await p.evaluate(() => App.openList('program', { look: 'tracker' }))
    await p.waitForSelector('.tracker')
    bad.push(
      ...(await p.evaluate(() =>
        [...document.querySelectorAll('.tracker tbody tr:not(.grouphead, .more)')]
          .map((e) => [e.getBoundingClientRect().height, e.innerText])
          .filter(([n], _, l) => n !== l[0][0])
          .map(([n, x]) => `tracker: ${n}: ${x}`),
      )),
    )
    await p.close()
    A.deepEqual(bad.slice(0, 20), [], `${bad.length} in all`)
  })

  for (const w of [1512, 1280])
    test(`the assistant lies over every screen at ${w}, and moves nothing on it`, async () => {
      const p = await open(w),
        bad = [],
        at = () =>
          p.evaluate(() =>
            [...document.querySelectorAll('#main :is(h1, h2, h3, p, li, section, td, button, a)')].map((e) => {
              const b = e.getBoundingClientRect()
              return `${e.tagName} ${e.textContent.slice(0, 24)} ${[b.left, b.top, b.width].map(Math.round)}`
            }),
          )
      const screens = await p.evaluate(() => [
        ...['home', 'shortlist', 'updates', 'evidence', 'blanks', 'fields'],
        ...Object.values(App.T)
          .flatMap((t) => [t.many, App.D.records.find((r) => r.id.startsWith(t.prefix))?.id])
          .filter(Boolean),
      ])
      for (const s of [...screens, 'look timeline', 'look board', 'look calendar']) {
        await p.evaluate((s) => (s.startsWith('look ') ? App.openList('program', { look: s.slice(5) }) : App.go(s)), s)
        await p.waitForTimeout(60)
        const was = await at()
        await p.evaluate(() => document.querySelector('.head .askbtn').click())
        await p.waitForSelector('#peek .chat')
        const now = await at()
        bad.push(...was.filter((x, i) => x !== now[i]).map((x) => `${s}: ${x}`))
        await p.keyboard.press('Escape')
      }
      // What it covers can be scrolled out from under it.
      await p.evaluate(() => App.go(App.D.records.find((r) => r.type === 'firm').id))
      await p.waitForSelector('.record')
      await p.click('.head .askbtn')
      A.equal(await p.locator('#main').evaluate((e) => e.scrollWidth - e.clientWidth), 400)
      await p.close()
      A.deepEqual(bad.slice(0, 20), [], `${bad.length} things moved`)
    })

  for (const w of [1512, 1280])
    test(`every screen starts in the same place at ${w}`, async () => {
      const p = await open(w),
        seen = {}
      await p.evaluate(() => App.acts.star({ dataset: { id: 'FRM-003' } }))
      const screens = [
        'shortlist',
        'updates',
        'evidence',
        'blanks',
        'fields',
        'ask',
        ...(await p.evaluate(() => Object.values(App.T).map((t) => t.many))),
      ]
      for (const s of screens) {
        await p.evaluate((s) => App.go(s), s)
        await p.waitForTimeout(80)
        const at = await p.evaluate(() => {
          const box = (s) => {
              const e = document.querySelector('#main ' + s),
                b = e?.getBoundingClientRect()
              return b?.width ? [b.left, b.top, b.height].map(Math.round) : null
            },
            text = (e) => {
              const r = document.createRange()
              r.selectNodeContents(e)
              return Math.round(r.getBoundingClientRect().left)
            },
            tab = document.querySelector('#main .viewbar .tabs button')
          return {
            bar: box('.head'),
            mark: box('.head > :first-child'),
            title: box('.head h1')?.slice(0, 2),
            tabs: box('.viewbar'),
            'first tab': tab && text(tab),
            filters: box('.filters'),
            'page edge': document.querySelector('#main .page > *') && box('.page > *')[0],
          }
        })
        for (const [k, v] of Object.entries(at)) if (v) ((seen[k] ||= {})[JSON.stringify(v)] ||= []).push(s)
      }
      await p.close()
      const bad = Object.entries(seen).filter(([, l]) => Object.keys(l).length > 1)
      A.deepEqual(Object.fromEntries(bad), {})
    })

  test('the first load draws the page where it will stay', async () => {
    const p = await browser.newPage({ viewport: { width: 1512, height: 860 } })
    await p.goto('file://' + path.join(__dirname, '../preview.html') + '#programs')
    await p.waitForSelector('td.title')
    const at = () =>
        p.evaluate(() =>
          ['#nav [href="#programs"]', '.head', '.head h1', '.viewbar', '.filters', '.strip', '.body'].map((s) => {
            const b = (document.querySelector('#main ' + s) || document.querySelector(s))?.getBoundingClientRect()
            return b ? `${s} ${Math.round(b.left)} ${Math.round(b.top)}` : `${s} is missing`
          }),
        ),
      done = await at()
    await p.evaluate(() => {
      App.D.loaded = false
      App.render()
    })
    A.deepEqual(await at(), done)
    await p.evaluate(() => {
      App.D.loaded = true
      App.go('home')
    })
    await p.waitForSelector('.homecard .item')
    for (const w of [1512, 1024, 390, 320]) {
      await p.setViewportSize({ width: w, height: 860 })
      await p.waitForTimeout(60)
      const home = await places(p)
      A.ok(home['card Due soon'])
      await p.evaluate(() => {
        App.D.loaded = false
        App.render()
      })
      A.deepEqual(
        same(home, await places(p), `while Home loads at ${w}`).filter((x) => /card|welcome|title/.test(x)),
        [],
      )
      await p.evaluate(() => {
        App.D.loaded = true
        App.render()
      })
    }
    await p.close()
  })

  test('Back closes an open record and stays on the list, at the same row', async () => {
    const p = await open()
    await p.evaluate(() => App.go('programs'))
    await p.waitForSelector('td.title')
    await p.evaluate(() => document.querySelector('.tablewrap').scrollTo(0, 900))
    const was = await onScreen(p),
      peek = () => p.evaluate(() => App.S.peek),
      open_ = (n) => p.evaluate((n) => App.openRecord(App.order[n]), n)
    await open_(20)
    await open_(21)
    A.ok(await peek())
    await p.goBack()
    A.equal(await peek(), '')
    A.deepEqual(await onScreen(p), was)
    await p.goForward()
    A.ok(await peek())
    await p.keyboard.press('Escape')
    await p.waitForFunction(() => !App.S.peek)
    await open_(20)
    await p.evaluate(() => App.go('firms'))
    await p.waitForSelector('.head h1:has-text("Firms")')
    A.equal(await peek(), '')
    await p.goBack()
    await p.waitForSelector('.head h1:has-text("Programs")')
    A.ok(await peek())
    await p.goBack()
    A.equal(await peek(), '')
    A.equal(await p.innerText('.head h1'), 'Programs')
    await p.close()
  })

  test('going back returns to the same row', async () => {
    const p = await open()
    await p.evaluate(() => App.go('clubs'))
    await p.waitForSelector('td.title')
    const top = () => p.evaluate(() => document.querySelector('.tablewrap')?.scrollTop)
    await p.evaluate(() => document.querySelector('.tablewrap').scrollTo(0, 900))
    await p.evaluate(() => App.go('firms'))
    await p.waitForSelector('.head h1:has-text("Firms")')
    A.equal(await top(), 0)
    await p.goBack()
    await p.waitForSelector('.head h1:has-text("Clubs")')
    A.equal(await top(), 900)
    await p.close()
  })
})
