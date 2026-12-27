/* What was typed is kept until it is saved, and the page never says that something worked when it did not.
   node --test crm/ui/tests/check-saving.cjs   (build preview.html first: python3 crm/ui/build.py; needs Playwright) */
const { chromium } = require('playwright'),
  { describe, test, before, after } = require('node:test'),
  A = require('node:assert/strict'),
  { execFileSync, spawn } = require('child_process'),
  path = require('path')
let browser
before(async () => {
  browser = await chromium.launch()
})
after(() => browser.close())

/* A screen of the preview, on its invented records. */
const flow = (name, hash, run) =>
  test(name, async () => {
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }),
      p = await c.newPage(),
      bad = []
    p.setDefaultTimeout(8000)
    p.on('pageerror', (e) => bad.push(e.message))
    try {
      await p.goto('file://' + path.join(__dirname, '../preview.html') + '#' + hash)
      await p.waitForSelector('#main h1:not([aria-busy] h1)')
      await run(p)
      A.deepEqual(bad, [])
    } finally {
      await c.close()
    }
  })
const toast = (p, text) => p.waitForSelector(`#toast:has-text(${JSON.stringify(text)})`)
/* The server refuses every item but the first ones it is told to take. */
const refuse = (p, take = 0) =>
  p.evaluate((take) => {
    const add = PreviewData.add
    PreviewData.add = async (items, o) => {
      const r = await add(items.slice(0, take), o)
      r.results.push(...items.slice(take).map((x) => ({ id: x.id, result: 'refused', why: 'The server knows better.' })))
      return r
    }
  }, take)
const paste = async (p, text) => {
  await p.keyboard.press('n')
  await p.fill('#addbox', text)
}

describe('saving', { concurrency: 4 }, () => {
  /* ---- What the server refuses ---- */
  flow('the preview refuses what the server refuses, in the same words', 'home', async (p) => {
    const { records, items } = await p.evaluate(() => {
      const base = { by: 'you', at: new Date().toISOString(), source: '', note: '', label: 'x' },
        firm = App.D.records.find((r) => r.type === 'firm'),
        change = (more) => ({ ...base, kind: 'change', type: 'firm', record: firm.id, field: 'HQ', old: firm.values.HQ || '', value: 'Oslo', ...more }),
        added = (type, values, more) => ({ ...base, kind: 'new', type, values, ...more }),
        bar = 'https://alder.example/list?tags=a|b'
      return {
        records: App.D.records,
        items: [
          change({}),
          change({ value: '' }),
          change({ value: 'Ask a.person@alder.example' }),
          change({ quote: 'Write to a.person@alder.example by March 1' }),
          change({ quote: 'x'.repeat(601) }),
          change({ note: 'Contact Jordan Smith' }),
          change({ source: bar }),
          change({ source: 'https://alder.example/a' }),
          change({ record: 'FRM-9999' }),
          change({ field: 'Nothing' }),
          change({ field: 'Early careers page', value: bar }),
          added('firm', { Firm: 'Alder Peak Partners', 'Website domain': 'alderpeak.example' }),
          added('firm', { Firm: '' }),
          added('firm', { Firm: 'Birch Peak Partners', Nothing: 'x' }),
          added('question', { Question: 'Why us? Call 212 555 0123' }),
          added('question', { Question: 'Why this city?', 'Good answer': 'Say why.' }),
        ].map((x, i) => ({ ...x, id: 'i' + i })),
      }
    })
    const server = JSON.parse(
        execFileSync(
          'python3',
          ['-B', '-c', 'import sys, json, intake; g = json.load(sys.stdin); print(json.dumps(intake.receive(g["items"], g["records"], [], g["items"][0]["at"])))'],
          { cwd: path.join(__dirname, '../../engine'), input: JSON.stringify({ records, items }) },
        ),
      ),
      page = await p.evaluate(async (items) => (await PreviewData.add(items, { approve: true })).results, items),
      no = (l) => l.filter((r) => r.result === 'refused').map((r) => [r.id, r.why])
    A.ok(no(server).length > 9)
    A.deepEqual(no(page), no(server))
  })
  flow('a deadline is saved though the sentence around it holds an address, and the address is not', 'home', async (p) => {
    const r = await p.evaluate(() => {
      const r = App.D.records.find((r) => r.type === 'program' && r.values.Status === 'Opened' && !r.values.Deadline && r.values['Application link'])
      return { id: r.id, ...r.values }
    })
    await paste(p, `${r.Firm} ${r['Program name']}\nSend a resume to recruiting@alder.example, applications close on January 29, 2030.\n${r['Application link']}`)
    await p.waitForSelector('.draft')
    await p.click('[data-do=saveadd]')
    await p.waitForSelector('#dialog .done')
    A.equal(await p.evaluate((id) => App.rec(id).values.Deadline, r.id), '2030-01-29')
    A.ok(!(await p.evaluate(() => JSON.stringify(App.D))).includes('recruiting@alder.example'))
  })
  flow('a value the server refuses stays in its box, and the reason is said', 'firms', async (p) => {
    await refuse(p)
    const id = await p.evaluate(() => {
      const id = App.D.records.find((r) => r.type === 'firm').id
      App.openRecord(id)
      App.acts.edit({ dataset: { id, f: 'HQ' } })
      return id
    })
    await p.fill('#edit-hq', 'Oslo')
    await p.keyboard.press('Control+Enter')
    await toast(p, 'Not saved. The server knows better.')
    A.equal(await p.inputValue('#edit-hq'), 'Oslo')
    A.notEqual(await p.evaluate((id) => App.rec(id).values.HQ, id), 'Oslo')
  })
  flow('a new record the server refuses stays in the form', 'questions', async (p) => {
    await refuse(p)
    await p.click('.head [data-do=addtype]')
    await p.fill('#add-question', 'Why this firm and not another?')
    await p.click('[data-do=saveadd]')
    await toast(p, 'Not saved. The server knows better.')
    A.equal(await p.inputValue('#add-question'), 'Why this firm and not another?')
    A.equal(await p.locator('#dialog .done').count(), 0)
  })
  flow('a firm is saved and its program refused: the form keeps the program, at the firm that is saved now', 'home', async (p) => {
    await refuse(p, 1)
    await paste(p, 'Tarn Hollow Capital 2028 Summer Analyst program\nhttps://careers.tarnhollow.example/jobs/2028-summer-analyst')
    await p.waitForSelector('.nest')
    await p.evaluate(() => Object.assign(App.S.add.draft.raw, { Region: 'US', Status: 'Opened' }))
    await p.click('[data-do=saveadd]')
    await toast(p, 'Not all of it was saved. The server knows better.')
    A.equal(await p.inputValue('#add-firm'), 'Tarn Hollow Capital')
    A.equal(await p.locator('.nest').count(), 0)
    A.deepEqual(await p.evaluate(() => [App.S.add.draft.raw.Status, App.S.add.draft.parent]), ['Opened', null])
  })
  flow('of several rows the refused ones stay, each with its reason', 'home', async (p) => {
    await refuse(p, 1)
    await paste(p, 'Question\tTopic\nHow do you unlever a beta?\tValuation\nWhy would a firm issue convertible debt?\tValuation\nWhat is a stock split?\tValuation')
    await p.click('[data-do=saverows]')
    await toast(p, '1 question saved, 2 not saved')
    A.deepEqual(
      await p.locator('.many-rows li').evaluateAll((l) => l.map((x) => [x.querySelector('b').innerText, x.querySelector('p.bad').innerText])),
      [
        ['Why would a firm issue convertible debt?', 'Not saved. The server knows better.'],
        ['What is a stock split?', 'Not saved. The server knows better.'],
      ],
    )
    A.equal((await p.innerText('[data-do=saverows]')).trim(), 'Save 2 questions')
  })
  flow('several rows changed at once: the ones refused stay chosen', 'questions', async (p) => {
    await refuse(p, 1)
    const l = await p.evaluate(() => {
      const l = App.D.records.filter((r) => r.type === 'question' && r.values.Difficulty !== 'Hard').slice(0, 3).map((r) => r.id)
      App.S.lists.question.chosen = l
      App.S.bulk = { f: 'Difficulty', v: 'Hard' }
      App.render()
      return l
    })
    await p.locator('form[data-form=bulk] .btn.main').click()
    await toast(p, '1 item saved. 2 not saved: The server knows better.')
    A.deepEqual(await p.evaluate(() => App.S.lists.question.chosen), l.slice(1))
  })

  /* ---- While something is being saved ---- */
  /* The next save waits until the test lets it go on: window.answer() */
  const hold = (p) =>
    p.evaluate(() => {
      const add = PreviewData.add
      PreviewData.add = async (...a) => {
        PreviewData.add = add
        await new Promise((r) => (window.answer = r))
        return add(...a)
      }
    })
  flow('a second value opened while the first is being saved stays, with its text', 'firms', async (p) => {
    const id = await p.evaluate(() => App.D.records.find((r) => r.type === 'firm').id),
      edit = (f) => p.evaluate(([id, f]) => App.acts.edit({ dataset: { id, f } }), [id, f])
    await p.evaluate((id) => App.openRecord(id), id)
    await hold(p)
    await edit('HQ')
    await p.fill('#edit-hq', 'Oslo')
    await p.keyboard.press('Control+Enter')
    await p.waitForFunction(() => window.answer)
    await edit('Early careers page')
    await p.fill('#edit-early-careers-page', 'https://careers.alder.example/early')
    await p.keyboard.press('Control+Enter')
    await toast(p, 'The last change is still being saved. Press Save again in a moment.')
    await p.evaluate(() => answer())
    await toast(p, 'HQ saved')
    A.equal(await p.inputValue('#edit-early-careers-page'), 'https://careers.alder.example/early')
    A.equal(await p.evaluate(() => document.activeElement.id), 'edit-early-careers-page')
    await p.keyboard.press('Control+Enter')
    await p.waitForFunction((id) => App.rec(id).values['Early careers page'] === 'https://careers.alder.example/early', id)
    A.equal(await p.evaluate((id) => App.rec(id).values.HQ, id), 'Oslo')
    A.equal(await p.locator('form.editing').count(), 0)
  })
  flow('a second form started while the first is being saved stays', 'home', async (p) => {
    const start = (type) => p.evaluate((type) => App.openAdd({ type }), type)
    await hold(p)
    await start('question')
    await p.fill('#add-question', 'Why this firm and not another?')
    await p.keyboard.press('Control+Enter')
    await p.waitForFunction(() => window.answer)
    await start('firm')
    await p.fill('#add-firm', 'Alder Peak Partners')
    await p.evaluate(() => answer())
    await toast(p, 'Why this firm and not another?: saved')
    A.equal(await p.inputValue('#add-firm'), 'Alder Peak Partners')
  })
  flow('a blank skipped while its answer is being saved: the next one keeps what is typed', 'blanks', async (p) => {
    await p.evaluate(() => App.acts.bkind({ dataset: { name: 'question' } }))
    const box = p.locator('.question textarea').first(),
      asked = () => p.evaluate(() => App.S.blanks.key)
    await hold(p)
    const first = await asked()
    await box.fill('Say what you did there.')
    await p.click('.question form .btn.main')
    await p.waitForFunction(() => window.answer)
    await p.click('[data-do=bskip]')
    const second = await asked()
    A.notEqual(second, first)
    await box.fill('Half an answer')
    await p.evaluate(() => answer())
    await p.waitForSelector('#toast .toast')
    await p.waitForTimeout(100)
    A.equal(await box.inputValue(), 'Half an answer')
    A.equal(await asked(), second)
  })

  /* ---- A form closed by accident ---- */
  flow('the same Add button brings a half-filled form back, and another one starts empty', 'questions', async (p) => {
    const start = (o) => p.evaluate((o) => App.openAdd(o), o),
      typed = () => p.inputValue('#add-question')
    await p.click('.head [data-do=addtype]')
    await p.fill('#add-question', 'Walk me through a buyout')
    await p.fill('#add-good-answer', 'An answer that took ten minutes to write.')
    await p.mouse.click(5, 5) // beside the window
    A.equal(await p.locator('#dialog[open]').count(), 0)
    await p.click('.head [data-do=addtype]')
    A.deepEqual([await typed(), await p.inputValue('#add-good-answer')], ['Walk me through a buyout', 'An answer that took ten minutes to write.'])
    await p.keyboard.press('Escape')
    await start({ type: 'question', raw: { Question: 'Why us?' } }) // asked for with something in it, it holds that
    A.equal(await typed(), 'Why us?')
    await p.keyboard.press('Escape')
    await start({ type: 'firm' })
    A.equal(await p.inputValue('#add-firm'), '')
    await p.keyboard.press('Escape')
    await start({ type: 'question', raw: { Topic: 'Valuation' } })
    await p.fill('#add-question', 'What is a stub year?')
    await p.click('[data-do=saveadd]')
    await p.waitForSelector('#dialog .done')
    await p.keyboard.press('Escape')
    await p.click('.head [data-do=addtype]')
    A.equal(await typed(), '') // what is saved does not come back
  })

  /* ---- Undo ---- */
  const two = (p) =>
    p.evaluate(() => {
      const add = PreviewData.add
      // As js/data.js tells it: each result of one record has all the changes that were made to it.
      PreviewData.add = async (...a) => {
        const r = await add(...a),
          of = (id) => r.results.filter((x) => x.record === id).flatMap((x) => x.changes || [])
        return { ...r, results: r.results.map((x) => ({ ...x, changes: of(x.record) })) }
      }
      const l = App.D.records.filter((r) => r.type === 'club' && !r.values['Year founded'] && !r.values['Takes new members']).slice(0, 3)
      return { ids: l.map((r) => r.id), text: 'University\tClub\tYear founded\tTakes new members\n' + l.map((r) => [r.values.School, r.values.Club, '1998', 'Fall'].join('\t')).join('\n') }
    })
  const filled = (p, ids) => p.evaluate((ids) => ids.map((id) => ['Year founded', 'Takes new members'].filter((f) => App.rec(id).values[f]).length), ids)
  flow('undo takes back every row of a save that changed two fields of each', 'clubs', async (p) => {
    const { ids, text } = await two(p)
    await paste(p, text)
    await p.click('[data-do=saverows]')
    await p.waitForSelector('[data-do=undoadd]')
    A.deepEqual(await filled(p, ids), ids.map(() => 2))
    await p.click('[data-do=undoadd]')
    await toast(p, 'Undone. Nothing was kept.')
    A.deepEqual(await filled(p, ids), ids.map(() => 0))
  })
  flow('an undo that did not work says why, never that it did, and can be tried again', 'clubs', async (p) => {
    const { ids, text } = await two(p),
      gone = (on) =>
        p.evaluate((on) => {
          window.undo ||= PreviewData.undo
          PreviewData.undo = on ? async () => Promise.reject(new Error('The CRM is not answering.')) : undo
        }, on)
    await paste(p, text)
    await p.click('[data-do=saverows]')
    await p.waitForSelector('[data-do=undoadd]')
    await gone(true)
    await p.click('[data-do=undoadd]')
    await toast(p, 'The CRM is not answering.')
    await p.waitForTimeout(100)
    A.ok(!/Undone/.test(await p.innerText('#toast')))
    await gone(false)
    await p.click('[data-do=undoadd]')
    await toast(p, 'Undone. Nothing was kept.')
    A.deepEqual(await filled(p, ids), ids.map(() => 0))
  })
  flow('a change with a newer one over it is not undone, and the page says so', 'firms', async (p) => {
    const id = await p.evaluate(() => App.D.records.find((r) => r.type === 'firm').id),
      set = async (v) => {
        await p.evaluate((id) => App.acts.edit({ dataset: { id, f: 'HQ' } }), id)
        await p.fill('#edit-hq', v)
        await p.keyboard.press('Control+Enter')
        await p.waitForFunction(([id, v]) => App.rec(id).values.HQ === v, [id, v])
      }
    await p.evaluate((id) => App.openRecord(id), id)
    await set('Oslo')
    await set('Bergen')
    await p.evaluate((id) => {
      const older = App.D.activity.filter((a) => a.record === id && a.field === 'HQ' && !a.undone)[1]
      App.acts.undo({ dataset: { ids: older.id } })
    }, id)
    await toast(p, 'Something newer was saved there. Undo that first.')
    A.equal(await p.evaluate((id) => App.rec(id).values.HQ, id), 'Bergen')
  })
  flow('undo of several is one call, and all or nothing', 'questions', async (p) => {
    await paste(p, 'Question\tTopic\n' + [1, 2, 3].map((n) => `Why number ${n}?\tValuation`).join('\n'))
    await p.click('[data-do=saverows]')
    await p.waitForSelector('[data-do=undoadd]')
    const left = () => p.evaluate(() => App.D.records.filter((r) => /^Why number/.test(r.values.Question)).length),
      ids = await p.getAttribute('[data-do=undoadd]', 'data-ids')
    await p.evaluate(() => {
      const undo = PreviewData.undo
      window.calls = 0
      PreviewData.undo = (ids) => (calls++, undo(ids))
    })
    A.equal(await p.evaluate((l) => App.undo([...l, 'nothing'], 'Undone.'), ids.split(' ')), false)
    A.equal(await left(), 3)
    await p.click('[data-do=undoadd]')
    await toast(p, 'Undone. Nothing was kept.')
    A.deepEqual([await left(), await p.evaluate(() => calls)], [0, 2])
  })
})

/* ---- One person at two computers: two browsers on one real server, with invented records in a folder of its own ---- */
const SERVER = `
import json, sys, tempfile
from pathlib import Path
import server
from store import Store
with tempfile.TemporaryDirectory() as t:
    data, own = Path(t, 'data'), Path(t, 'own')
    data.mkdir()
    records = [dict(id=f'FRM-{n:03d}', type='firm', values={'Firm': f'Alder {n}', 'Website domain': f'alder{n}.example'}) for n in range(1, 5)]
    (data / 'crm.json').write_text(json.dumps(dict(version=1, records=records, activity=[], queue=[])))
    (data / 'sources.json').write_text(json.dumps(dict(checkedAt='', sources={})))
    (data / 'openings.json').write_text('[]')
    H = server.Handler
    H.store, H.files, H.logos = Store(data, own), own / 'files', own / 'logos'
    s = server.Server(('127.0.0.1', 0), H)
    print(s.server_address[1], flush=True)
    s.serve_forever()
`
describe('two computers', { concurrency: 4 }, () => {
  /* Each on a server of its own, so that several can run at a time. */
  const served = (name, run) =>
    test(name, async () => {
      const server = spawn('python3', ['-B', '-c', SERVER], { cwd: path.join(__dirname, '../../engine'), stdio: ['ignore', 'pipe', 'inherit'] })
      try {
        const at = `http://127.0.0.1:${String(await new Promise((r) => server.stdout.once('data', r))).trim()}/`
        await run(() => computer(at))
      } finally {
        server.kill('SIGINT')
      }
    })
  const loaded = (p) =>
      p.waitForFunction(() => {
        try {
          return App.D.loaded
        } catch {} // the files are not all here yet
      }),
    computer = async (at) => {
      const p = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage()
      await p.goto(at + '#firms')
      await loaded(p)
      return p
    },
    again = async (p) => {
      await p.reload()
      await loaded(p)
    },
    /* Does something, and waits until the server has it. */
    told = async (p, does, arg) => {
      await Promise.all([p.waitForResponse('**/api/mine'), p.evaluate(does, arg)])
      await p.waitForTimeout(50)
    },
    star = (id) => App.acts.star({ dataset: { id } }),
    has = (p) => p.evaluate(async () => (await Data.load()).mine),
    stars = async (p) => (await has(p)).stars

  served('stars and views given on one stay when the other adds its own, and one taken out stays out', async (computer) => {
    const a = await computer(),
      b = await computer()
    await told(a, star, 'FRM-001')
    await told(a, () => {
      App.S.saved.firm = [{ name: 'Near', where: {} }]
      App.keepMine()
    })
    await told(b, star, 'FRM-002') // this page was opened before the first star was given
    await told(b, () => {
      App.S.saved.firm = [{ name: 'Far', where: {} }]
      App.keepMine()
    })
    A.deepEqual(await has(a), { stars: ['FRM-001', 'FRM-002'], views: { firm: [{ name: 'Near', where: {} }, { name: 'Far', where: {} }] } })
    await again(a)
    A.deepEqual(await a.evaluate(() => App.S.stars), ['FRM-001', 'FRM-002'])
    await told(a, star, 'FRM-001')
    await told(a, star, 'FRM-002')
    await again(b)
    await b.waitForTimeout(600)
    A.deepEqual([await b.evaluate(() => App.S.stars), await stars(b)], [[], []]) // the last one taken out does not come back from the other
    await a.context().close()
    await b.context().close()
  })
  served('an answer from before a save does not make the next undo take that save back too', async (computer) => {
    const p = await computer(),
      id = await p.evaluate(() => App.D.records.find((r) => r.type === 'firm' && !r.values.HQ && !r.values.Notes).id),
      save = (field, value) =>
        p.evaluate(
          async ([id, field, value]) => {
            const r = App.rec(id),
              { results, data } = await Data.add([{ id: 'late-' + field, kind: 'change', type: 'firm', record: id, field, old: '', value, by: 'you', at: new Date().toISOString(), source: '', note: '', label: r.values.Firm }], { approve: true })
            App.take(data)
            return results[0].changes.length
          },
          [id, field, value],
        ),
      held = await p.evaluateHandle(async () => (await fetch('/api/data')).json())
    A.equal(await save('HQ', 'Boston, MA'), 1)
    await p.route('**/api/data', async (route) => route.fulfill({ json: await held.jsonValue() }))
    await p.evaluate(() => Data.load())
    await p.unroute('**/api/data')
    A.equal(await save('Notes', 'A note'), 1)
    await p.context().close()
  })
  served('a star is not lost when the page is closed at once, or the server is away for a moment', async (computer) => {
    const p = await computer()
    await p.evaluate(star, 'FRM-003')
    await p.reload() // before it was sent
    await Promise.all([p.waitForResponse('**/api/mine'), loaded(p)])
    A.deepEqual([await p.evaluate(() => App.S.stars), await stars(p)], [['FRM-003'], ['FRM-003']])
    await p.route('**/api/mine', (route) => route.abort())
    await p.evaluate(star, 'FRM-004')
    await toast(p, 'The CRM is not answering.')
    await p.unroute('**/api/mine')
    await told(p, star, 'FRM-002')
    A.deepEqual((await stars(p)).sort(), ['FRM-002', 'FRM-003', 'FRM-004'])
    await p.context().close()
  })
  served('every row of a long sheet is saved, in no more at once than the server takes', async (computer) => {
    const p = await computer(),
      sent = [],
      n = 2003,
      name = (i) => `Quill ${i} Partners`,
      sheet = async (heads, rows) => {
        await p.evaluate((text) => App.openAdd({ text }), [heads, ...rows].map((l) => l.join('\t')).join('\n'))
        await p.waitForSelector('[data-do=saverows]')
      },
      save = async (then) => {
        await p.click('[data-do=saverows]')
        await p.waitForFunction(() => !App.S.busy)
        await p.waitForSelector(then)
      },
      firms = () => p.evaluate(async () => (await Data.load()).records.filter((r) => /^Quill/.test(r.values.Firm)).map((r) => r.values))
    p.on('request', (r) => r.url().endsWith('/api/add') && sent.push(r.postDataJSON().items.length))
    const heads = ['Firm', 'Website domain'],
      rows = Array.from({ length: n }, (_, i) => [name(i), `quill${i}.example`])
    await sheet(heads, rows)
    await save('.done')
    // What was not read is said once more when the list is gone.
    A.match(await p.innerText('.done'), /2,000 firms saved[^]*Paste the other 3 next, with the line of headings above them/)
    await sheet(heads, rows.slice(2000))
    await save('.done:has-text("3 firms saved")')
    A.deepEqual((await firms()).map((v) => v.Firm).sort(), rows.map(([v]) => v).sort())
    // 900 saved firms, three cells of each: 2,700 changes. They go in two saves, and the page says so before the first.
    await sheet(['Firm', 'HQ', 'Early careers page', 'Notes'], rows.slice(0, 900).map(([v], i) => [v, 'Oslo', `https://quill${i}.example/students`, `Note ${i}`]))
    A.match(await p.innerText('.savebar'), /The first 666 go now, and the other 234 stay here for the next[^]*Save 666 firms/)
    await save('#toast:has-text("234 left for the next save")')
    A.equal(await p.innerText('.many h3'), '234 to add to')
    A.equal(await p.locator('.many-rows > .change').count(), 200)
    await save('.done')
    // Few rows, but more than the 5 MB of one call.
    await sheet(['Firm', 'Notes'], rows.slice(0, 300).map(([v], i) => [v, `${i} ` + 'é'.repeat(9500)]))
    A.match(await p.innerText('.savebar'), /The first 2\d\d go now/)
    await save('#toast:has-text("left for the next save")')
    await save('.done')
    A.deepEqual(sent.slice(0, 4), [2000, 3, 1998, 702])
    A.deepEqual([sent.length, sent[4] + sent[5]], [6, 300])
    const all = await firms()
    A.equal(all.length, n)
    A.equal(all.filter((v) => v.Notes?.endsWith('é')).length, 300)
    A.deepEqual(all.filter((v) => v.HQ === 'Oslo' && v['Early careers page'] && v.Notes).map((v) => v.Firm).sort(), rows.slice(0, 900).map(([v]) => v).sort())
  })
  /* A list of rows on the real server. */
  const listed = async (p, heads, rows) => {
      await p.evaluate((text) => App.openAdd({ text }), [heads, ...rows].map((l) => l.join('\t')).join('\n'))
      await p.waitForSelector('[data-do=saverows]')
    },
    settled = (p) => p.waitForFunction(() => !App.S.busy),
    save = async (p) => {
      await p.click('[data-do=saverows]')
      await settled(p)
    },
    /* Does something while a save is on its way. `spoil` changes what the server gets. */
    during = async (p, does, spoil = () => {}) => {
      let go
      const come = new Promise((r) => (go = r))
      await p.route(
        '**/api/add',
        async (r) => {
          await come
          const sent = r.request().postDataJSON()
          spoil(sent.items)
          await r.continue({ postData: JSON.stringify(sent) })
        },
        { times: 1 },
      )
      await p.click('[data-do=saverows]')
      await p.waitForFunction(() => App.S.busy)
      await does()
      go()
      await settled(p)
    },
    titled = (p, start) => p.evaluate(async (start) => (await Data.load()).records.filter((r) => Rules.titleOf(r).startsWith(start)).map((r) => r.values), start),
    said = (p) => p.innerText('#toast .toast > span'),
    head = (p) => p.innerText('.many h3'),
    FIRM = ['Firm', 'Website domain', 'HQ']

  // GOOD TEST: caught values that were lost while the page counted their row as saved.
  served('a second row for one new record, far down the sheet, is not counted as saved, and what only it says is kept', async (computer) => {
    const p = await computer(),
      rows = Array.from({ length: 302 }, (_, i) => [`Why larch ${i} at all?`, 'Valuation', '', ''])
    rows[300] = rows[1]
    rows[301] = [rows[0][0], 'Valuation', 'The answer that took long.', 'Hard']
    await listed(p, ['Question', 'Topic', 'Good answer', 'Difficulty'], rows)
    await save(p)
    A.equal(await said(p), '300 questions saved, 1 already saved, 1 left that says more of one that is saved')
    A.equal(await head(p), '1 to add to')
    await save(p)
    const all = await titled(p, 'Why larch')
    A.equal(all.length, 300)
    A.deepEqual(
      all.filter((v) => v.Difficulty).map((v) => [v.Question, v['Good answer']]),
      [['Why larch 0 at all?', 'The answer that took long.']],
    )
    await p.context().close()
  })
  // GOOD TEST: caught a row that came back and was saved.
  served('a row taken out while the first part of a long sheet is saved is never saved', async (computer) => {
    const p = await computer(),
      rows = Array.from({ length: 700 }, (_, i) => [`Wren ${i} Partners`, `wren${i}.example`, '', '', ''])
    await listed(p, [...FIRM, 'Early careers page', 'Notes'], rows)
    await save(p)
    await listed(p, [...FIRM, 'Early careers page', 'Notes'], [
      ...rows.map(([v, w], i) => [v, w, 'Oslo', `https://${w}/students`, `Note ${i}`]),
      ['Wrenlow Capital', 'wrenlow.example', '', '', ''],
      ['Wrenmoor Capital', 'wrenmoor.example', '', '', ''],
    ])
    for (let i = 0; i < 3; i++) await p.click('[data-do=morerows]')
    await during(p, () => p.click('[data-key=many-700] [data-do=droprow]'))
    A.equal(await head(p), '1 new, 34 to add to')
    await save(p)
    const all = await titled(p, 'Wren')
    A.equal(all.filter((v) => v.HQ === 'Oslo' && v.Notes).length, 700)
    A.deepEqual(all.filter((v) => !v.HQ).map((v) => v.Firm), ['Wrenmoor Capital'])
    await p.context().close()
  })
  // GOOD TEST: caught a save that did nothing, without a word.
  served('after the first part of a long sheet is undone, all of it can be saved, also a row for a record that went with it', async (computer) => {
    const p = await computer(),
      long = 'é'.repeat(9500),
      rows = Array.from({ length: 300 }, (_, i) => [`Sorrel ${i} Partners`, `sorrel${i}.example`, 'Oslo', long])
    rows[299] = [rows[0][0], rows[0][1], 'Bergen', '']
    await listed(p, [...FIRM, 'Notes'], rows)
    await save(p)
    A.match(await said(p), /left for the next save/)
    A.match(await head(p), /^\d+ new, 1 to add to$/)
    await p.evaluate(() => document.querySelector('#toastDo').click())
    await toast(p, 'Undone.')
    A.equal((await titled(p, 'Sorrel')).length, 0)
    A.equal(await head(p), '300 new')
    for (let i = 0; i < 4 && (await p.locator('[data-do=saverows]').count()); i++) await save(p)
    const all = await titled(p, 'Sorrel')
    A.equal(all.length, 299)
    A.equal(all.find((v) => v.Firm === rows[0][0]).HQ, 'Bergen')
    await p.context().close()
  })
  // GOOD TEST: caught an Undo that lay under the window.
  served('the last save is undone from the list, with a press, and its rows are in the list again, also when Updates undid it', async (computer) => {
    const p = await computer(),
      n = async () => (await titled(p, 'Rowan')).length
    await listed(p, FIRM, [
      ['Rowan One Partners', 'rowanone.example', 'Oslo'],
      ['Rowan Two Partners', 'rowantwo.example', 'Oslo'],
      ['Rowan Six Partners', 'nope', 'Oslo'],
    ])
    await p.click('[data-key=many-1] [data-do=droprow]')
    await save(p)
    A.deepEqual([await head(p), await n()], ['1 to fix', 1])
    await p.click('[data-do=undorows]')
    await toast(p, 'Undone.')
    A.deepEqual([await head(p), await n()], ['1 new, 1 to fix', 0]) // and not the one that was taken out
    A.equal(await p.locator('[data-do=undorows]').count(), 0)
    await save(p)
    A.equal(await n(), 1)
    await p.evaluate(() => App.acts.undo({ dataset: { ids: App.D.activity.find((a) => a.label === 'Rowan One Partners' && !a.undone).id } }))
    await toast(p, 'Undone')
    await p.waitForFunction(() => /1 new, 1 to fix/.test(document.querySelector('.many h3').innerText))
    A.deepEqual([await n(), await p.locator('[data-do=undorows]').count()], [0, 0])
    await p.context().close()
  })
  // GOOD TEST: caught a change and a reason that were lost.
  served('a row that is changed while it is saved keeps the change, and its reason when it is refused', async (computer) => {
    const p = await computer(),
      rows = (w) => [0, 1, 2].map((i) => [`${w} ${i} Partners`, `${w}${i}.example`, 'Oslo'].map((x, j) => (j === 1 ? x.toLowerCase() : x)))
    await listed(p, FIRM, rows('Osier'))
    await during(p, () => p.fill('#cell-1-hq', 'Bergen'))
    A.equal(await said(p), '3 firms saved')
    A.equal(await head(p), '1 to add to')
    await save(p)
    A.deepEqual((await titled(p, 'Osier')).map((v) => v.HQ).sort(), ['Bergen', 'Oslo', 'Oslo'])
    await listed(p, FIRM, rows('Quince'))
    await during(
      p,
      () => p.fill('#cell-1-hq', 'Bergen'),
      (items) => (items[1].values.HQ = 'a.person@alder.example'),
    )
    A.equal(await said(p), '2 firms saved, 1 not saved')
    A.equal(await head(p), '1 new')
    A.match(await p.innerText('[data-key=many-1] p.bad'), /^Not saved\. ./)
    A.equal(await p.inputValue('#cell-1-hq'), 'Bergen')
    await p.context().close()
  })
  served('a view kept under a group that was split shows its firms, and is sent that way once something changes', async (computer) => {
    const p = await computer(),
      old = 'Private equity, credit and VC'
    await p.evaluate((old) => Data.mine({ change: { stars: {}, views: { firm: { Old: { name: 'Old', where: { 'Firm group': [old] } } } } } }), old)
    await again(p)
    const shown = await p.evaluate(() => App.S.saved.firm.find((v) => v.name === 'Old').where['Firm group'])
    A.ok(!shown.includes(old))
    await told(p, star, 'FRM-005')
    A.deepEqual((await has(p)).views.firm.find((v) => v.name === 'Old').where['Firm group'], shown)
    await p.context().close()
  })
})
