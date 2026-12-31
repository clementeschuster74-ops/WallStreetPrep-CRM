/* Ask, on its page and beside another screen: what it does with each part of an answer, and that nothing already on the screen
   moves while an answer comes in.  node --test crm/ui/tests/check-ask.cjs   (build preview.html first: python3 crm/ui/build.py) */
const { chromium } = require('playwright'),
  { describe, test, before, after } = require('node:test'),
  A = require('node:assert/strict'),
  path = require('path'),
  look = require('./overlap.js')
let browser
before(async () => {
  browser = await chromium.launch()
})
after(() => browser.close())

const CPUS = Math.min(4, require('os').availableParallelism())
async function open(hash = 'ask', w = 1512, h = 860) {
  const p = await browser.newPage({ viewport: { width: w, height: h }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(6000)
  p.bad = []
  p.on('pageerror', (e) => p.bad.push(e.message))
  await p.goto('file://' + path.join(__dirname, '../preview.html') + '#' + hash)
  await p.waitForSelector('#main h1:not([aria-busy] h1)')
  return p
}
const close = async (p) => {
  await p.close()
  A.deepEqual(p.bad, [])
}
/* Answers come from the test, part by part: window.say(part) gives one, window.end(error?) ends it. window.sent is what was asked. */
const byHand = (p) =>
  p.evaluate(() => {
    window.sent = []
    let n = 0
    PreviewData.ask.send = (q, onPart, signal) =>
      new Promise((done, fail) => {
        window.sent.push(q)
        window.say = onPart
        window.end = (e) => (e ? fail(new Error(e)) : done())
        signal.addEventListener('abort', () => fail(new DOMException('Stopped', 'AbortError')))
        if (!window.away) onPart({ thread: { id: q.thread || 't' + ++n, title: q.text.slice(0, 60) } })
      })
  })
const say = async (p, ...parts) => {
  await p.evaluate((l) => l.forEach((x) => window.say(x)), parts)
  await p.waitForTimeout(60)
}
const end = async (p, e) => {
  await p.evaluate((e) => window.end(e), e)
  await p.waitForTimeout(60)
}
const ask = async (p, q, box = '#askbox') => {
  await p.fill(box, q)
  await p.keyboard.press('Enter')
  await p.waitForSelector('.work.live')
}
const idle = (p) => p.waitForSelector('[data-do=askstop]', { state: 'detached' })
/* The past chats are a menu under the clock at the top right. */
const past = async (p) => {
  await p.click('.talkbar')
  await p.waitForSelector('.chats')
  // It comes up a little, also when motion is reduced.
  await p.evaluate(() => {
    const e = document.querySelector('.chats')
    return Promise.all(document.getAnimations().flatMap((a) => (a.effect.target.contains(e) ? a.finished : [])))
  })
}
const LONG = {
  text: `Three of them need you first:\n\n1. **Quayside** closes first.\n2. [Its program](#PRG-0001) asks for a letter, and [this one](#PRG-9999) is gone.\n\n- one\n- two\n\n| Firm | Closes |\n|---|---|\n| Quayside Markets and Company International | 2027-01-20 |\n\n${'A longer sentence that fills the line and wraps onto the next one. '.repeat(12)}`,
}
const places = (p) =>
  p.evaluate(() =>
    Object.fromEntries(
      [
        ...document.querySelectorAll(
          '.head h1, .head .acts > *, .composer, .composer-card, .composer-tools > *, .composer-trailing > *, .about button, .send, .fine, .chats, .chats-top > *, .chats li, .turn:last-child .you p, .work',
        ),
      ].map((e, i) => {
        const b = e.getBoundingClientRect()
        return [
          `${i} ${e.className || e.tagName}`.split(' ').slice(0, 2).join(' '),
          [b.left, b.top].map(Math.round).join(),
        ]
      }),
    ),
  )

describe('ask', { concurrency: CPUS }, () => {
  test('a question to start from is answered from the records, and the next one follows it up', async () => {
    const p = await open()
    await p.click('.asks button >> nth=0')
    await p.waitForSelector('.them .found tbody tr')
    await idle(p)
    A.match(p.url(), /#ask-/)
    A.ok((await p.locator('.them .found tbody tr').count()) > 0)
    const q = await p.textContent('.asks button >> nth=0')
    await p.click('.asks button >> nth=0')
    await p.waitForSelector('.turn >> nth=1')
    await idle(p)
    A.ok(q.includes(await p.textContent('.turn:last-child .you p')))
    await past(p)
    A.equal(await p.locator('.chats li').count(), 1)
    await close(p)
  })
  test('nothing moves while an answer comes in, and the newest question stays at the top', async () => {
    const p = await open()
    await byHand(p)
    for (const q of ['What closes this week?', 'And after that?']) {
      await ask(p, q)
      if (q === 'And after that?') await past(p) // the menu of past chats, open over the answer, keeps its place too
      const was = await places(p),
        bad = [],
        still = async (what) => {
          const now = await places(p)
          for (const k in was) if (now[k] !== was[k]) bad.push(`${what}: ${k} was at ${was[k]}, is at ${now[k]}`)
        }
      await say(p, { step: 'Reading programs' })
      await still('a step')
      await say(p, { step: 'Reading a much longer list of firms and universities' })
      await still('another step')
      await say(p, LONG)
      await still('the words')
      await say(p, { records: ['PRG-0001', 'PRG-0002', 'PRG-0003', 'PRG-0004', 'PRG-0005', 'PRG-0006', 'PRG-0007'] })
      await still('the records')
      await say(p, { next: ['Which of those are rolling?', 'What about the UK?'] })
      await end(p)
      await still('the end')
      A.deepEqual(bad, [])
      const top = await p.evaluate(
        () =>
          document.querySelector('.turn:last-child').getBoundingClientRect().top -
          document.querySelector('.chatlog').getBoundingClientRect().top,
      )
      A.ok(Math.abs(top) < 2, `the newest question is ${top} from the top`)
      A.ok(await p.isVisible('.further'))
    }
    await p.keyboard.press('Escape')
    await p.click('.further')
    await p.waitForFunction(() => getComputedStyle(document.querySelector('.further')).visibility === 'hidden')
    A.equal(await p.locator('.rail button').count(), 2) // a mark for each question
    await p.hover('.rail button >> nth=0')
    A.match(await p.innerText('.rail button >> nth=0'), /What closes this week/)
    await p.click('.rail button >> nth=0')
    await p.waitForFunction(() => document.querySelector('.rail button').getAttribute('aria-current') === 'true')
    await close(p)
  })
  test('the words of an answer: lists, a table, links to what is saved, and nothing else', async () => {
    const p = await open()
    await byHand(p)
    await ask(p, 'Tell me')
    await say(p, LONG, {
      text: '\n\n<img src=x onerror=window.bad=1> [press](javascript:window.bad=1) [here](https://pell.example/apply)\n\n### What to do\n- *Now*: write\n  - the letter\n  - the form\n\n- Later: call',
    })
    await end(p)
    A.equal(await p.locator('.said ol li').count(), 2)
    A.equal(await p.locator('.said > ul').count(), 2)
    A.deepEqual(await p.locator('.said > ul:last-child > li > ul > li').allTextContents(), ['the letter', 'the form'])
    A.equal(await p.locator('.said > ul:last-child > li').count(), 2) // an empty line between its items ends no list
    A.equal(await p.textContent('.said h3'), 'What to do')
    A.equal(await p.textContent('.said em'), 'Now')
    A.equal(await p.locator('.said tbody tr').count(), 1)
    A.match(await p.textContent('.said table'), /Jan 20/)
    A.deepEqual(await p.locator('.said a').evaluateAll((l) => l.map((a) => a.getAttribute('href'))), ['#PRG-0001', 'https://pell.example/apply'])
    A.equal(await p.getAttribute('.said a[href^=http]', 'rel'), 'noopener noreferrer')
    A.equal(await p.locator('.said img').count(), 0)
    A.equal(await p.evaluate(() => window.bad), undefined)
    await close(p)
  })
  test('an answer that leaves out records the assistant may not see says so', async () => {
    const p = await open()
    await byHand(p)
    await ask(p, 'Compare them')
    await say(p, { text: 'Two are open.', unseen: 'The assistant can’t see 3 programs from the original workbooks.' })
    await end(p)
    A.match(await p.textContent('.turn'), /Two are open\..*can’t see 3 programs/s)
    await close(p)
  })
  test('at the usage limit the question is kept, what still works is offered, and trying again replaces the try', async () => {
    const p = await open()
    await byHand(p)
    await ask(p, 'Write me a plan')
    await say(p, {
      error:
        'Codex has reached its usage limit. The records can answer simple questions without it, but not this one: there is no way to look up “plan”.',
      why: 'limit',
      back: new Date(Date.now() + 864e5).toISOString(),
      next: ['What closes today?'],
    })
    await end(p)
    A.match(
      await p.textContent('.outage'),
      /The assistant is back .*M\..*Your question is kept\. The records can .*“plan”/,
    )
    A.match(await p.textContent('.fine'), /simple rules|back/)
    A.equal(await p.textContent('.turn .you p'), 'Write me a plan')
    A.match(await p.textContent('.turn .asks'), /What closes today\?/)
    await p.click('[data-do=askagain]')
    await say(p, {
      text: 'Two close today.',
      plain: { why: 'limit', back: new Date(Date.now() + 864e5).toISOString() },
    })
    await end(p)
    A.equal(await p.locator('.turn').count(), 1)
    A.match(await p.textContent('.work'), /Looked up in your records/)
    /* Under the bar: that the assistant is out, until when, and what still gets an answer. */
    await p.evaluate(() => {
      PreviewData.preview = false
      App.render()
    })
    A.match(await p.textContent('.fine'), /The assistant is back .*M\. Questions about .* still get an answer/)
    A.deepEqual(await p.evaluate(() => sent.map((s) => [s.text, s.from])), [
      ['Write me a plan', undefined],
      ['Write me a plan', 0],
    ])
    await close(p)
  })
  test('a limit that was kept in words only is still told calmly', async () => {
    const p = await open()
    await byHand(p)
    await ask(p, 'What closes?')
    await say(p, { error: 'Codex has reached its usage limit. It answers again at Dec 26th, 2099 6:01 PM.' })
    await end(p)
    A.match(await p.textContent('.outage'), /The assistant is back Dec 26, 2099, 6:01 PM\./)
    await close(p)
  })
  test('an answer that ends with nothing in it says so, and so does a question that was kept alone', async () => {
    const p = await open()
    await byHand(p)
    await ask(p, 'programs at Lazard')
    await end(p)
    A.match(await p.textContent('.outage'), /got no answer/)
    await p.click('[data-do=askagain]')
    await say(p, { text: 'Two.' })
    await end(p)
    A.equal(await p.locator('.outage').count(), 0)
    await p.evaluate(() => {
      App.S.ask.threads[0].messages.pop()
      App.render()
    })
    A.match(await p.textContent('.outage'), /got no answer/)
    await p.click('[data-do=askagain]')
    A.equal(await p.evaluate(() => sent.at(-1).from), 0)
    await end(p)
    await close(p)
  })
  test('a question that never reached the server does not upset the count of the ones that did', async () => {
    const p = await open()
    await byHand(p)
    await ask(p, 'One')
    await say(p, { text: 'Yes.' })
    await end(p)
    await p.evaluate(() => (window.away = true))
    await ask(p, 'Two')
    await end(p, 'The CRM is not answering.')
    A.match(await p.textContent('.outage'), /The CRM is not answering/)
    await p.evaluate(() => (window.away = false))
    await ask(p, 'Three')
    await say(p, { text: 'Yes.' })
    await end(p)
    await p.click('.turn:last-child [data-do=askagain]')
    A.equal(await p.evaluate(() => sent.at(-1).from), 2)
    await end(p)
    await close(p)
  })
  test('while it thinks, one line says what it is doing, each thing long enough to read, and it opens to every step', async () => {
    const p = await open()
    await byHand(p)
    await ask(p, 'What closes this week?')
    const line = () => p.textContent('.work.live .says > :not(.gone)'),
      shows = (t) => p.waitForSelector(`.work.live .says > :not(.gone):text-is("${t}")`)
    A.equal(await line(), 'Thinking')
    A.equal(await p.locator('.work .icon').count(), 0) // nothing turns
    await say(p, { step: 'Checking which programs are open' }, { step: 'Comparing their deadlines' })
    A.notEqual(await line(), 'Comparing their deadlines')
    await shows('Checking which programs are open')
    await p.click('.work.live')
    A.deepEqual(await p.locator('.how li').allTextContents(), ['Checking which programs are open'])
    await shows('Comparing their deadlines')
    A.equal(await p.locator('.how li').count(), 2)
    await p.waitForTimeout(1300)
    A.doesNotMatch(await p.textContent('.work.live'), /\d/) // and nothing counts
    await say(p, { step: 'Searched every saved record: SELECT id FROM programs' }, LONG)
    await end(p)
    A.match(await p.textContent('button.work'), /^Thought for (a moment|\d+ seconds?)$/)
    A.equal(await p.getAttribute('button.work', 'aria-expanded'), 'true') // who opened it is still reading
    A.equal(await p.textContent('.how li:last-child code'), 'SELECT id FROM programs')
    await close(p)
  })
  test('words that were no answer yet are taken back, and what is half written is not drawn', async () => {
    const p = await open()
    await byHand(p)
    await ask(p, 'Which firm is best?')
    const said = () => p.evaluate(() => document.querySelector('.said')?.innerText.trim() || '')
    await say(p, { thought: 4, text: 'Let me look at one more thing before I say.' })
    A.match(await p.textContent('.work'), /^Thought for 4 seconds$/)
    await say(p, { redo: true })
    A.equal(await said(), '')
    A.equal(await p.locator('.work.live').count(), 1)
    await say(p, { thought: 70, text: 'It is **Pell Riv' })
    A.equal(await said(), 'It is Pell Riv')
    A.equal(await p.textContent('.said strong'), 'Pell Riv')
    A.match(await p.textContent('.work'), /^Thought for 1 min 10 s$/)
    await say(p, { text: 'er**, see [its rec' })
    A.equal(await said(), 'It is Pell River, see')
    await say(p, { text: 'ord](#PRG-0001).\n\n| Firm | Clo' })
    A.equal(await said(), 'It is Pell River, see its record.')
    await say(p, { text: 'ses |\n|---|---|\n| Pell River | Jan' })
    A.equal(await p.locator('.said tbody tr').count(), 0)
    await say(p, { text: ' 20 |' })
    await end(p)
    A.deepEqual(await p.locator('.said tbody td').allTextContents(), ['Pell River', 'Jan 20'])
    await close(p)
  })
  test('a text to send stands in a box of its own and is copied as it is to be sent', async () => {
    const p = await open()
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await byHand(p)
    await ask(p, 'Write a note')
    await say(p, { text: 'Here it is.\n\n> **Hello all**\n>\n> It closes on 2027-01-20.\n> - one page\n\nThat is it.\n\n> A second one' })
    await end(p)
    A.equal(await p.locator('.sendable').count(), 2)
    A.match(await p.textContent('.sendable'), /Hello all.*closes on Jan 20/s)
    A.deepEqual(await p.locator('.said > p').allTextContents(), ['Here it is.', 'That is it.'])
    await p.click('.sendable button >> nth=0')
    await p.waitForSelector('#toast:has-text("Draft copied")')
    A.equal(await p.evaluate(() => navigator.clipboard.readText()), 'Hello all\n\nIt closes on Jan 20.\n- one page')
    A.deepEqual(await p.locator('.sendable button').allInnerTexts(), ['Copied', 'Copy'])
    await close(p)
  })
  test('the list under an answer says what it holds, shows all of it on a press, and opens as a list', async () => {
    const p = await open()
    await byHand(p)
    await ask(p, 'What is open?')
    const ids = await p.evaluate(() => App.D.records.filter((r) => r.type === 'program').slice(0, 9).map((r) => r.id))
    await say(p, { found: '**9 programs** fit: 8 internships and 1 full-time job. All of them are listed below.', title: 'Open by 2027-01-20' }, { text: 'Take the first. ' })
    A.equal(await p.locator('.listed, .tally').count(), 0) // nothing is said of a list that has not come
    await say(p, { records: ids }, { view: { type: 'program', where: { Status: ['Opened'] }, sort: '' } }, { unseen: '2 of these come from the original workbooks.' })
    await end(p)
    A.deepEqual(await p.locator('.them > *').evaluateAll((l) => l.slice(0, 3).map((e) => e.className.trim())), ['worked', 'said', 'listed'])
    A.match(await p.innerText('.listed header'), /^Open by Jan 20\s+9 programs fit: 8 internships and 1 full-time job\.\s+Open as a list$/)
    A.equal(await p.locator('.listed tbody tr').count(), 6)
    await p.click('.listed .more')
    A.equal(await p.locator('.listed tbody tr').count(), 9)
    A.match(await p.innerText('.listed .more'), /Show fewer/)
    A.match(await p.innerText('.listed .hint'), /original workbooks/)
    await p.click('[data-do=aslist]')
    await p.waitForURL(/#programs/)
    await close(p)
  })
  test('of a long table the top stands there, and on a phone its rows become cards', async () => {
    const p = await open('ask', 390, 844)
    await byHand(p)
    await ask(p, 'Which firm has the most?')
    const rows = Array.from({ length: 25 }, (_, i) => `| [Firm ${i}](#PRG-0001) | ${50 - i} | Open | New York |`)
    await say(p, { found: `| Firm | **Programs** | Status | City |\n| --- | --- | --- | --- |\n${rows.join('\n')}\n\n5 more rows are not shown.\n\nCounted over every saved record.` })
    await say(p, { text: 'Firm 0 is first.\n\n| | [Quayside](#PRG-0001) | Harbor |\n|---|---|---|\n| Rounds | A phone call and then a day in the office | 4 |' })
    await end(p)
    const top = p.locator('.tally tbody tr')
    A.equal(await top.count(), 6)
    A.doesNotMatch(await p.textContent('.tally'), /not shown/)
    A.equal(await p.getAttribute('.tally td:nth-child(2)', 'data-name'), 'Programs')
    A.equal(await p.getAttribute('.said:not(.tally) td:nth-child(2)', 'data-name'), 'Quayside')
    for (const t of ['.tally', '.said:not(.tally)'])
      A.ok(await p.locator(`${t} .answer-table`).evaluate((e) => e.scrollWidth <= e.clientWidth), `${t} is wider than a phone`)
    await p.click('.tally button')
    A.equal(await top.count(), 25)
    A.match(await p.textContent('.tally'), /5 more rows are not shown/)
    await close(p)
  })
  test('stop, edit a question, and copy an answer', async () => {
    const p = await open()
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await byHand(p)
    await ask(p, 'What closes in Lodnon?')
    await p.click('[data-do=askstop]')
    await idle(p)
    A.match(await p.textContent('.work'), /You stopped this answer/)
    await p.hover('.you')
    await p.click('[data-do=askedit]')
    await p.keyboard.press('Escape')
    A.equal(await p.locator('#askedit').count(), 0)
    await p.hover('.you')
    await p.click('[data-do=askedit]')
    await p.fill('#askedit', 'What closes in London?')
    await p.keyboard.press('Enter')
    await say(p, { text: 'One **program**.', records: ['PRG-0001'] })
    await end(p)
    A.equal(await p.locator('.turn').count(), 1)
    A.equal(await p.textContent('.you p'), 'What closes in London?')
    await p.click('[data-do=askcopy][aria-label="Copy the answer"]')
    await p.waitForSelector('#toast:has-text("Answer copied")')
    A.match(await p.evaluate(() => navigator.clipboard.readText()), /^One program\.\n\n\w.+/)
    await close(p)
  })
  // GOOD TEST: caught a rename that closed the menu.
  test('conversations are grouped by day, found by their words, renamed, deleted and brought back', async () => {
    const p = await open()
    await byHand(p)
    for (const [q, a] of [
      ['First', 'About lemons'],
      ['Second', 'About pears'],
    ]) {
      await p.click('[data-do=asknew]')
      await p.waitForSelector('.begin')
      await ask(p, q)
      await say(p, { text: a })
      await end(p)
    }
    await p.evaluate(() => {
      App.S.ask.threads.find((t) => t.id === 't1').at = new Date(Date.now() - 3 * 864e5).toISOString()
      App.render()
    })
    await past(p)
    A.deepEqual(await p.locator('.chats h2').allTextContents(), ['Today', 'Previous 7 days'])
    await p.fill('#askpast', 'lemon')
    A.deepEqual(await p.locator('.chats li a > span').allTextContents(), ['First'])
    await p.fill('#askpast', '')
    await p.hover('.chats li:has-text("First")')
    await p.click('[aria-label="Rename First"]')
    await p.fill('#askname', 'Lemons')
    await p.keyboard.press('Enter')
    await p.waitForSelector('.chats li a:has-text("Lemons")')
    await p.hover('.chats li:has-text("Lemons")')
    await p.click('[aria-label="Delete Lemons"]')
    A.equal(await p.locator('.chats li').count(), 1)
    await p.click('#toastDo')
    A.equal(await p.locator('.chats li').count(), 2)
    await p.click('.chats li a:has-text("Lemons")')
    await p.waitForSelector('.said:has-text("lemons")')
    A.equal(await p.locator('.chats').count(), 0)
    await close(p)
  })
  test('past chats with the keyboard alone: open, search, pick one, and Escape goes back to the button', async () => {
    const p = await open(),
      at = () => p.evaluate(() => document.activeElement.id || document.activeElement.getAttribute('data-do')),
      shut = async () => {
        A.equal(await p.locator('.chats').count(), 0)
        A.equal(await p.getAttribute('.talkbar', 'aria-expanded'), 'false')
      }
    await byHand(p)
    for (const [q, a] of [
      ['First', 'About lemons'],
      ['Second', 'About pears'],
    ]) {
      await p.click('[data-do=asknew]')
      await p.waitForSelector('.begin')
      await ask(p, q)
      await say(p, { text: a })
      await end(p)
    }
    await p.focus('.talkbar')
    await p.keyboard.press('Enter')
    await p.waitForSelector('[role=dialog][aria-label="Past chats"]')
    A.equal(await p.getAttribute('.talkbar', 'aria-expanded'), 'true')
    A.equal(await at(), 'askpast')
    await p.keyboard.type('melon')
    A.match(await p.textContent('.chats'), /No chat has those words/)
    await p.keyboard.press('Escape')
    await shut()
    A.equal(await at(), 'side')
    await p.keyboard.press('Enter')
    await p.keyboard.press('ControlOrMeta+a')
    await p.keyboard.type('lemon')
    A.deepEqual(await p.locator('.chats li a > span').allTextContents(), ['First'])
    await p.keyboard.press('Tab')
    A.equal(await p.evaluate(() => document.activeElement.querySelector('span').textContent), 'First')
    await p.keyboard.press('Enter')
    await p.waitForSelector('.said:has-text("lemons")')
    await shut()
    /* A press anywhere else closes it too. */
    await past(p)
    await p.click('.chatlog', { position: { x: 20, y: 200 } })
    await shut()
    await close(p)
  })
  test('a change is shown old beside new, saved when confirmed, and put back', async () => {
    const p = await open('programs')
    const was = await p.evaluate(() => App.rec('PRG-0004').values.Location)
    await p.evaluate(() => { App.openPeek('PRG-0004'); App.render() })
    await p.click('#peek [data-do=askabout]')
    await p.waitForSelector('.about')
    await p.fill('#chatbox', 'Set the location to Boston')
    await p.keyboard.press('Enter')
    await p.waitForSelector('.offer .main')
    A.match(await p.textContent('.offer tbody'), /Location.*Boston/)
    A.equal(await p.evaluate(() => App.rec('PRG-0004').values.Location), was)
    await p.click('.offer .main')
    await p.waitForSelector('.offer .pill.open')
    A.equal(await p.evaluate(() => App.rec('PRG-0004').values.Location), 'Boston')
    await p.click('[data-do=undooffer]')
    await p.waitForSelector('.offer h3:has-text("Put back")')
    A.equal(await p.evaluate(() => App.rec('PRG-0004').values.Location), was)
    await close(p)
  })
  test('the panel knows the open record, goes on with an earlier conversation, and moves nothing', async () => {
    const p = await open('PRG-0004')
    await byHand(p)
    await p.keyboard.press('a')
    await ask(p, 'When does it close?', '#chatbox')
    A.equal(await p.evaluate(() => sent[0].about), 'PRG-0004')
    const was = await places(p)
    await say(p, LONG, { records: ['PRG-0004', 'PRG-0005'] })
    await end(p)
    const now = await places(p)
    for (const k in was) A.equal(now[k], was[k], k)
    await p.waitForTimeout(400)
    A.deepEqual(await p.evaluate(look), [])
    A.ok(
      await p.evaluate(() => {
        const e = document.querySelector('.chat .found').parentElement
        return e.scrollWidth <= e.clientWidth
      }),
      'the table is wider than the panel',
    )
    await p.click('[data-do=chatnew]')
    await p.click('#chatpast')
    await p.click('[data-do=chatopen]')
    await p.waitForSelector('.chat .said')
    await p.click('.chat .head a')
    await p.waitForSelector('.askpage .said')
    await close(p)
  })
  test('the chat stays the same from page to page and after a reload, until it is closed or a new one is started', async () => {
    const p = await open('ask')
    await byHand(p)
    await ask(p, 'When does it close?')
    await say(p, { text: 'On January 20.' })
    await end(p)
    await p.evaluate(() => App.go('firms'))
    await p.waitForSelector('.head h1:has-text("Firms")')
    await p.click('#nav [href="#ask"]')
    await p.waitForSelector('.askpage .said')
    await ask(p, 'And the one after it?')
    await say(p, { text: 'In February.' })
    await end(p)
    A.equal(await p.locator('.turn').count(), 2, 'the second question went to another chat')
    await p.evaluate(() => App.go('firms'))
    await p.keyboard.press('a')
    await p.waitForSelector('#peek .chat .said')
    await p.evaluate(() => App.go('clubs'))
    await p.waitForSelector('.head h1:has-text("Clubs")')
    A.equal(await p.locator('#peek .chat .turn').count(), 2, 'the panel lost the chat on another page')
    await p.click('[data-do=chatoff]')
    await p.click('#nav [href="#ask"]')
    await p.waitForSelector('.askpage')
    await p.waitForTimeout(200)
    A.equal(await p.locator('.askpage .turn').count(), 0, 'a closed chat came back')
    await close(p)
  })
  test('@ finds a record to ask about', async () => {
    const p = await open()
    await byHand(p)
    await p.keyboard.type('What is open at @')
    await p.waitForSelector('.composer-menu [role=option]')
    await p.keyboard.type('quayside')
    await p.keyboard.press('Enter')
    await p.waitForSelector('.about:has-text("Quayside")')
    A.equal(await p.inputValue('#askbox'), 'What is open at ')
    await p.keyboard.press('End')
    await p.keyboard.type('now? mail a@b or @ 5pm')
    A.equal(await p.locator('.composer-menu').count(), 0)
    await p.keyboard.press('Enter')
    A.equal(await p.evaluate(() => sent[0].about), 'FRM-011')
    await end(p)
    await close(p)
  })
  test('/ and the plus open one menu: arrows, Enter, Escape, and what was written stays', async () => {
    const p = await open(),
      lines = () => p.locator('.composer-menu [role=option]'),
      on = () => p.textContent('.composer-menu [aria-selected=true] .composer-name')
    await byHand(p)
    await p.keyboard.type('/')
    const first = await on(),
      tall = await p.locator('.composer-menu').evaluate((e) => e.offsetHeight),
      all = await lines().count()
    await p.keyboard.press('ArrowDown')
    A.notEqual(await on(), first)
    await p.keyboard.press('ArrowUp')
    A.equal(await on(), first)
    await p.keyboard.type('add question')
    A.ok((await lines().count()) < all)
    A.equal(await p.locator('.composer-menu').evaluate((e) => e.offsetHeight), tall)
    A.equal(await on(), 'Add a question')
    await p.keyboard.press('Enter')
    await p.waitForSelector('dialog.add[open]')
    A.equal(await p.inputValue('#askbox'), '')
    await p.keyboard.press('Escape')
    await p.click('#askbox')
    await p.keyboard.type('/clo')
    await p.keyboard.press('Escape')
    A.equal(await lines().count(), 0)
    await p.keyboard.type('se')
    A.equal(await lines().count(), 0)
    A.equal(await p.inputValue('#askbox'), '/close')
    await p.fill('#askbox', 'half a question')
    await p.click('[data-do=composermenu]')
    A.equal(await p.evaluate(() => document.activeElement.id), 'askbox-find')
    const line = p.locator('.composer-menu [role=option]', { hasText: first })
    await line.hover()
    A.equal(await p.evaluate(() => document.activeElement.id), 'askbox-find')
    await line.click()
    await p.waitForSelector('.work.live')
    A.equal(await p.evaluate(() => sent[0].text), first)
    A.equal(await p.inputValue('#askbox'), 'half a question')
    await end(p)
    await p.click('[data-do=composermenu]')
    await p.click('.head h1')
    A.equal(await lines().count(), 0)
    A.equal(await p.inputValue('#askbox'), 'half a question')
    await close(p)
  })
  test('the plus has one search: a record to ask about, a question, or a name to add', async () => {
    const p = await open(),
      lines = () => p.locator('.composer-menu [role=option]'),
      tall = () => p.locator('.composer-menu').evaluate((e) => e.offsetHeight),
      plus = () => p.click('[data-do=composermenu]')
    await byHand(p)
    await p.fill('#askbox', 'What is open here?')
    await plus()
    const was = await tall()
    await p.keyboard.type('quayside')
    A.match(await lines().first().innerText(), /Quayside/)
    A.equal(await tall(), was)
    await p.keyboard.press('Enter')
    await p.waitForSelector('.about:has-text("Quayside")')
    A.equal(await p.evaluate(() => document.activeElement.id), 'askbox')
    A.equal(await p.inputValue('#askbox'), 'What is open here?')
    A.equal(await p.evaluate(() => sent.length), 0)
    await p.click('[data-do=noabout]')
    await plus()
    await p.keyboard.type('changed this')
    A.match(await lines().first().innerText(), /What changed this week/)
    await p.keyboard.press('Escape')
    A.equal(await p.evaluate(() => document.activeElement.id), 'askbox')
    await plus()
    await plus()
    A.equal(await lines().count(), 0)
    await plus()
    await p.keyboard.type('Zebra Peak')
    A.match(await p.innerText('.composer-group'), /Nothing saved as “Zebra Peak”/)
    await p.keyboard.press('Enter')
    await p.waitForSelector('dialog.add[open]')
    A.equal(await p.evaluate(() => [...document.querySelectorAll('dialog.add input')].some((e) => e.value === 'Zebra Peak')), true)
    await close(p)
  })
  test('opening the menus and saying who answers move nothing', async () => {
    for (const hash of ['ask', 'PRG-0004']) {
      const p = await open(hash),
        id = hash === 'ask' ? '#askbox' : '#chatbox',
        bad = []
      if (hash !== 'ask') await p.keyboard.press('a')
      await byHand(p)
      await ask(p, 'One', id)
      await say(p, { text: 'Yes.' })
      await end(p)
      const was = await places(p),
        still = async (what) => {
          const now = await places(p)
          for (const k in was)
            if (now[k] !== was[k]) bad.push(`${hash}, ${what}: ${k} was at ${was[k]}, is at ${now[k]}`)
        }
      for (const s of ['/', '@']) {
        s === '/' ? await p.click('[data-do=composermenu]') : await p.locator(id).pressSequentially(s)
        await p.waitForSelector('.composer-menu')
        await still(s)
        A.deepEqual(await p.evaluate(look), [])
        await p.keyboard.press('Escape')
      }
      await p.evaluate(() => {
        const m = App.S.ask.threads[0].messages.at(-1)
        m.plain = { why: 'limit', back: new Date(Date.now() + 864e5).toISOString() }
        App.render()
      })
      await still('the assistant is out')
      /* The line under the bar is where that is said. The preview says something else there. */
      await p.evaluate(() => {
        PreviewData.preview = false
        App.render()
      })
      A.match(await p.textContent('.fine'), /The assistant is back/)
      await still('the line under the bar')
      A.deepEqual(bad, [])
      await close(p)
    }
  })
  // GOOD TEST: caught 2 mistakes, among them questions that stood 10 pixels beside the bar on a phone.
  test('the bar, its menu and what is around them begin on one edge, and the menu ends on a whole line', async () => {
    for (const [w, h] of [
      [1512, 860],
      [1180, 720],
      [390, 844],
    ]) {
      const p = await open('ask', w, h),
        edges = (l) =>
          p.evaluate(
            (l) => l.flatMap((s) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect().left)),
            l,
          )
      /* The questions are cards: two in a row, or under each other when there is no room. Each column is on one edge. */
      const icons = await edges(['.asks .tile-icon']),
        two = w >= 760,
        [near, far] = [0, 1].map((n) => icons.filter((_, i) => two && i % 2 === n))
      A.equal(icons.length, 4)
      A.equal(new Set(far).size, two ? 1 : 0)
      const at = [...(await edges(['.composer-hint', '[data-do=composermenu]'])), ...(two ? near : icons)]
      await p.click('[data-do=composermenu]')
      at.push(...(await edges(['.composer-menu .tile-icon'])))
      A.ok(
        at.length > (two ? 6 : 8) && Math.max(...at) - Math.min(...at) < 1,
        `${w}: left edges at ${[...new Set(at.map(Math.round))]}`,
      )
      const cut = await p.evaluate(() => {
        const menu = document.querySelector('.composer-menu'),
          more = menu.querySelector('.composer-more').getBoundingClientRect(),
          end = more.height ? more.top : menu.getBoundingClientRect().bottom
        return [...menu.querySelectorAll('[role=option]')].some((e) => {
          const r = e.getBoundingClientRect()
          return r.top < end - 1 && r.bottom > end + 1
        })
      })
      A.ok(!cut, `${w}: a line of the menu is cut`)
      await close(p)
    }
  })
  // GOOD TEST: caught typing that pushed the cards up.
  test('a long question grows over what is above it and moves nothing', async () => {
    const p = await open(),
      spots = () =>
        p
          .locator('.head .acts > *, .greet, .asks button, .fine, .composer-row')
          .evaluateAll((l) => l.map((e) => e.getBoundingClientRect().top))
    await p.waitForTimeout(400) // the cards come up one after another
    const was = await spots()
    await p.fill('#askbox', 'one\ntwo\nthree\nfour\nfive\nsix')
    A.deepEqual(await spots(), was)
    await close(p)
  })
  // GOOD TEST: caught a title of a page with no room left for it on a small phone.
  for (const [w, h] of [
    [1512, 860],
    [1180, 720],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 640],
  ])
    test(`no text over other text, and nothing off the side, at ${w}`, async () => {
      const p = await open('ask', w, h),
        bad = [],
        see = async (what) => {
          await p.waitForTimeout(400) // the parts of an answer come up one after another
          bad.push(...(await p.evaluate(look)).map((x) => `${what}: ${x}`))
          if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth))
            bad.push(`${what}: off the side`)
        }
      await see('start')
      await p.click('[data-do=composermenu]')
      await see('the menu')
      await p.click('[data-do=composermenu]')
      await byHand(p)
      const long =
        'What closes in the next two weeks at every firm in New York, London and Hong Kong that sponsors a visa?'
      await ask(p, long)
      await see('working')
      await say(p, { step: 'Reading programs' }, LONG, {
        records: ['PRG-0001', 'PRG-0002', 'QUE-0001'],
        used: ['m1'],
        next: [long, 'What about the UK?'],
      })
      await end(p)
      await see('answered')
      await p.evaluate(() => document.querySelector('.chatlog').scrollTo(0, 1e6))
      await see('its end')
      await ask(p, 'And after that?')
      await say(p, {
        error: 'Codex has reached its usage limit.',
        why: 'limit',
        back: new Date(Date.now() + 2 * 864e5).toISOString(),
      })
      await end(p)
      await see('the limit')
      await past(p)
      await see('conversations')
      await close(p)
      A.deepEqual(bad, [])
    })
  test('a change that waits for someone else is not called saved', async () => {
    const p = await open()
    await byHand(p)
    await ask(p, 'Set both')
    await p.evaluate(() => {
      const [a, b] = App.D.records.filter((r) => r.type === 'program' && r.values.Status === 'Opened'),
        item = (r) => ({ id: 'i' + r.id, kind: 'change', type: 'program', record: r.id, label: 'x', field: 'Location', old: r.values.Location || '', value: 'Boston, MA', source: '', quote: '', at: new Date().toISOString() })
      window.pair = [a.id, b.id]
      window.say({ items: [item(a), item(b)] })
      window.end()
    })
    await idle(p)
    /* The server's answer to a person who may only suggest: every change waits. */
    const answer = (...l) =>
      p.evaluate((l) => {
        PreviewData.add = async (items) => ({ results: items.map((x, i) => ({ id: x.id, record: x.record, result: l[i], changes: l[i] === 'saved' ? ['a1'] : undefined })), data: JSON.parse(JSON.stringify(App.D)) })
      }, l)
    await answer('waiting', 'waiting')
    await p.click('[data-do=takeoffer]')
    await p.waitForSelector('.offer h3:text-is("Sent to Updates")')
    A.equal(await p.locator('.offer .pill.open').count(), 0)
    await p.evaluate(() => {
      for (const x of App.S.ask.threads[0].messages.at(-1).items) delete x.saved
      App.render()
    })
    await answer('saved', 'waiting')
    await p.click('[data-do=takeoffer]')
    await p.waitForSelector('.offer h3:text-is("Saved, 1 sent to Updates")')
    A.equal(await p.locator('.offer .pill.open').count(), 0)
    await p.waitForSelector('[data-do=undooffer]')
    await close(p)
  })
  test('a question asked while an answer is being written waits in the box, and half a question stays there', async () => {
    const p = await open('firms')
    await byHand(p)
    await p.evaluate(() => App.acts.by({ dataset: { f: '' } }))
    await p.keyboard.press('a')
    await ask(p, 'First question', '#chatbox')
    await p.keyboard.press('Control+k')
    await p.fill('#findbox', 'which banks in Houston sponsor')
    await p.locator('#findlist [role=option]').last().click()
    await p.waitForSelector('#toast:has-text("waits in the box")')
    A.equal(await p.inputValue('#chatbox'), 'which banks in Houston sponsor')
    await end(p)
    await idle(p)
    /* A record opened beside the list takes the panel's place. */
    await p.fill('#chatbox', 'half a question')
    await p.locator('#main .title a').first().click()
    await p.waitForSelector('#chatbox', { state: 'detached' })
    await p.keyboard.press('a')
    A.equal(await p.inputValue('#chatbox'), 'half a question')
    await p.keyboard.press('Enter')
    await p.waitForFunction(() => window.sent.length === 2)
    A.equal(await p.inputValue('#chatbox'), '')
    await end(p)
    /* On a phone the question goes to the page of the assistant. */
    await p.setViewportSize({ width: 390, height: 844 })
    await p.evaluate(() => App.go('ask'))
    await ask(p, 'Third question')
    await p.evaluate(() => App.go('home'))
    await p.evaluate(() => App.askNow('And in Boston?'))
    await p.waitForSelector('#toast:has-text("waits in the box")')
    A.equal(await p.inputValue('#askbox'), 'And in Boston?')
    await close(p)
  })
  test('a deleted conversation comes back whenever Undo is offered, and never when it is not', async () => {
    const p = await open()
    await p.clock.install()
    await byHand(p)
    await p.evaluate(() => {
      window.dropped = []
      PreviewData.ask.drop = async (id) => void dropped.push(id)
    })
    const left = () => p.evaluate(() => App.S.ask.threads.length),
      drop = async () => {
        await past(p)
        await p.locator('.chats [data-do=dropthread]').first().click()
      },
      dropped = () => p.evaluate(() => window.dropped)
    await ask(p, 'First')
    await end(p)
    await p.clock.runFor(100)
    await drop()
    A.equal(await left(), 0)
    await p.clock.runFor(9700)
    await p.click('#toastDo')
    A.equal(await left(), 1)
    await p.clock.runFor(20000)
    A.deepEqual(await dropped(), [], 'undone at the last moment, the server never heard of it')
    await drop()
    await p.clock.runFor(11000)
    A.deepEqual(await dropped(), ['t1'])
    await p.evaluate(() => App.acts.undolast())
    A.equal(await left(), 0, 'Ctrl Z does not bring back what is gone')
    /* The page closed right after, and one deleted while its answer is being written. */
    await p.evaluate(() => App.acts.asknew())
    await p.clock.runFor(100)
    await ask(p, 'Second')
    await drop()
    await end(p)
    A.equal(await left(), 0)
    await p.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide')))
    A.deepEqual(await dropped(), ['t1', 't2'])
    await close(p)
  })
  test('an earlier chat opened in the panel during an answer is the one that is shown', async () => {
    const p = await open('home')
    await byHand(p)
    await p.keyboard.press('a')
    await ask(p, 'First question', '#chatbox')
    await say(p, { text: 'First answer' })
    await end(p)
    await idle(p)
    await p.click('[data-do=chatnew]')
    await ask(p, 'Second question', '#chatbox')
    const shown = () => p.locator('.chat .turn .you p').allTextContents()
    A.deepEqual(await shown(), ['Second question'])
    await p.click('[data-do=chatnew]')
    A.deepEqual(await shown(), [], 'a new one is empty')
    await p.click('#chatpast')
    const place = () => p.locator('#chatpast-pop').evaluate((e) => e.style.left)
    const left = await place()
    await p.evaluate(() => (window.parts = 0, App.after(() => window.parts++)))
    await say(p, { text: 'Second ' })
    await p.waitForFunction(() => window.parts)
    A.equal(await place(), left, 'the menu stays where it is while the answer comes in')
    await p.click('[data-do=chatopen][data-id=t1]')
    A.deepEqual(await shown(), ['First question'])
    await say(p, { text: 'answer' })
    await end(p)
    A.deepEqual(await shown(), ['First question'])
    await p.click('[data-do=chatnew]')
    await p.click('#chatpast')
    await p.click('[data-do=chatopen][data-id=t2]')
    await p.waitForSelector('.said:has-text("Second answer")')
    await close(p)
  })
})
