/* No text, icon or button runs into another, and no text is cut without a way to read it all. Every field of every kind of
   record holds the longest thing it can, on every screen, at ten widths, with the menu open and folded.
   node --test crm/ui/tests/check-text.cjs   (build preview.html first: python3 crm/ui/build.py) */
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

const PLACES =
    'New York, NY; TX - Houston - 5847 San Felipe St Ste 3800; TN - Nashville - 1033 Demonbreun St Ste 500; IL - Chicago - 120 S Riverside Plz Fl 6; GA - Atlanta - 3414 Peachtree Rd NE Ste 500; NC - Charlotte - 650 S Tryon St Ste 1525',
  NAME =
    '2027 Northern European Infrastructure Finance Analyst Internship – Emerging Talent Summer Experience Program Multiple Locations',
  WHO = 'Wellington, Fairweather and Montgomery International Securities Holdings',
  LINK =
    'https://careers.wellington-fairweather-montgomery.example/jobs/2028-summer-analyst-investment-banking-1234567890'
/* Two of each kind, and the same names in every record that points to them. */
const longest = ([PLACES, NAME, WHO, LINK]) => {
  const { T } = App,
    own = (t) => (['firm', 'school', 'headhunter'].includes(t) ? WHO : NAME)
  const value = (t, f, i) =>
    f.name === T[t].title
      ? `${own(t)} ${i}`
      : f.name === 'Status' && t === 'program'
        ? ['Opened', 'Expected'][i % 2]
        : f.name === 'Cycle'
          ? App.R.schema.lists.Cycle[0]
          : ({
              list: () => [...App.R.schema.lists[f.list]].sort((a, b) => b.length - a.length)[0],
              date: () => Kit.plus(Kit.today(), f.name === 'Opened on' ? -3 : 3 + i * 6),
              ref: () => (f.to === 'program' ? `PRG-800${i}` : `${own(f.to)} ${i}`),
              link: () => LINK,
              domain: () => 'careers.wellington-fairweather-montgomery.example',
              year: () => '2028',
              count: () => '1234',
              file: () => '',
            }[f.kind]?.() ?? PLACES)
  const records = Object.keys(T).flatMap((t) =>
    [0, 1, 2, 3].map((i) => ({
      id: `${T[t].prefix}800${i}`,
      type: t,
      values: Object.fromEntries(T[t].fields.map((f) => [f.name, value(t, f, i)]).filter(([, v]) => v)),
      from: { [T[t].title]: { url: LINK, quote: PLACES, at: new Date().toISOString(), by: 'watcher' } },
    })),
  )
  App.S.stars = records.map((r) => r.id)
  App.take({ ...App.D, records: [...records, ...App.D.records] })
}
/* Everything a person can see that is text, an icon, a picture or something to press, each cut to the part that shows. Two of
   them may not share a spot, unless one is inside the other. */
const look = () => {
  const out = new Set(),
    LAYER = '#peek, #nav, #top, #bar, #toast, #tip, #preview, dialog, .pop, .head, .viewbar, thead, .bulk, .composer',
    box = (a, b) => ({
      left: Math.max(a.left, b.left),
      right: Math.min(a.right, b.right),
      top: Math.max(a.top, b.top),
      bottom: Math.min(a.bottom, b.bottom),
    }),
    some = (b) => b.right - b.left > 1 && b.bottom - b.top > 4,
    THINGS =
      'button, a.btn, input:not([type=checkbox], [type=radio]), select, textarea, svg, img, .pill, .mono, .badge',
    name = (x) =>
      x.n
        ? `“${x.n.nodeValue.trim().slice(0, 40)}”`
        : `the ${x.e.nodeName.toLowerCase()} “${(x.e.innerText || x.e.getAttribute('aria-label') || x.e.closest('button, a, td, li, p')?.innerText || '').trim().slice(0, 30)}”`,
    seen = [],
    walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  /* The part of the page a thing can show in, or nothing when it is only there for a screen reader. */
  const window_ = (e, text) => {
    if (e.closest('.sr, script, style, option, [hidden]')) return
    if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return
    let clip = { left: 0, top: -1e5, right: innerWidth, bottom: 1e5 }
    for (let p = text ? e : e.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.overflow === 'visible') continue
      const b = p.getBoundingClientRect()
      if (b.width < 2) return
      clip = box(clip, b)
      if (
        text &&
        /hidden|clip/.test(s.overflow) &&
        (p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1) &&
        !p.closest('[title]')
      )
        out.add(`cut with no way to read it: ${text.trim().slice(0, 60)}`)
    }
    return clip
  }
  const add = (e, n, rects) => {
    const clip = window_(e, n?.nodeValue)
    if (!clip) return
    for (const b of rects) {
      const part = box(clip, b)
      if (some(part)) seen.push({ ...part, e, n, layer: e.closest(LAYER) })
    }
  }
  for (let n; (n = walk.nextNode());) {
    if (!n.nodeValue.trim() || n.parentElement.closest('svg')) continue
    const r = document.createRange()
    r.selectNodeContents(n)
    add(n.parentElement, n, r.getClientRects())
  }
  for (const e of document.querySelectorAll(THINGS)) {
    const { left, right, top, bottom } = e.getBoundingClientRect(),
      icon = e.matches('.searchbox input') ? parseFloat(getComputedStyle(e).paddingLeft) : 0 // its icon lies in this part
    add(e, null, [{ left: left + icon, right, top, bottom }])
  }
  seen.sort((a, b) => a.top - b.top)
  for (let i = 0; i < seen.length; i++)
    for (let j = i + 1; j < seen.length && seen[j].top < seen[i].bottom; j++) {
      const [a, b] = [seen[i], seen[j]]
      if (a.layer !== b.layer || !some(box(a, b)) || (a.n && a.n === b.n)) continue
      if ([a, b].some((x) => x.e.closest('.badge')) && a.e.closest('a') === b.e.closest('a')) continue // it sits on its icon
      if (!(a.n && b.n) && (a.e.contains(b.e) || b.e.contains(a.e))) continue
      out.add(`${name(a)} over ${name(b)}`)
    }
  return [...out].slice(0, 20)
}
describe('text', { concurrency: CPUS }, () => {
  for (const [w, h, folded] of [
    [1512, 860],
    [1512, 860, true],
    [1360, 768],
    [1280, 720],
    [1211, 720],
    [1100, 720],
    [1024, 768, true],
    [768, 1024],
    [390, 844],
    [320, 640],
  ])
    test(`nothing over anything else at ${w}${folded ? ', menu folded' : ''}`, async () => {
      const p = await browser.newPage({ viewport: { width: w, height: h } }),
        bad = []
      await p.goto('file://' + path.join(__dirname, '../preview.html'))
      await p.waitForSelector('.homecard .item')
      await p.evaluate(`(${longest})(${JSON.stringify([PLACES, NAME, WHO, LINK])}); App.render()`)
      if (folded) await p.evaluate(() => App.acts.fold())
      const see = async (name) => {
        await p.waitForTimeout(50)
        bad.push(...(await p.evaluate(look)).map((x) => `${name}: ${x}`))
      }
      const { many, ids } = await p.evaluate(() => ({
        many: Object.values(App.T).map((t) => t.many),
        ids: Object.values(App.T).map((t) => t.prefix + '8000'),
      }))
      for (const s of ['shortlist', 'updates', 'evidence', 'blanks', 'fields', 'ask', ...many, ...ids, 'home']) {
        await p.evaluate((s) => App.go(s), s)
        await see(s)
        const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        if (wide > 0) bad.push(`${s}: the page scrolls sideways by ${wide}`)
      }
      await p.evaluate(() => {
        App.S.recent = App.S.stars = Object.values(App.T).map((t) => t.prefix + '8000')
        App.render()
      })
      await see('home, with a shortlist')
      for (const l of ['tracker', 'timeline', 'board', 'calendar']) {
        await p.evaluate((l) => App.openList('program', { look: l }), l)
        await see(l)
      }
      if (w > 1180) {
        await p.evaluate(() => App.openList('program'))
        await p.evaluate(() => App.openRecord('PRG-8000'))
        for (const name of ['details', 'related', 'activity']) {
          await p.evaluate((name) => App.acts.rtab({ dataset: { name } }), name)
          await see('beside a list, ' + name)
        }
      }
      await p.close()
      A.deepEqual(bad, [])
    })
})
