/* No text runs into other text, and none is cut without a way to read it all. Every field of every kind of record holds the
   longest thing it can, on every screen, at six widths, with the menu open and folded.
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
const look = () => {
  const out = new Set(),
    LAYER = '#peek, #nav, #top, #bar, #toast, #tip, #preview, dialog, .pop, .head, .viewbar, thead, .bulk, .composer',
    box = (a, b) => ({
      left: Math.max(a.left, b.left),
      right: Math.min(a.right, b.right),
      top: Math.max(a.top, b.top),
      bottom: Math.min(a.bottom, b.bottom),
    }),
    some = (b) => b.right - b.left > 2 && b.bottom - b.top > 4,
    texts = [],
    walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  text: for (let n; (n = walk.nextNode());) {
    const e = n.parentElement
    if (!n.nodeValue.trim() || e.closest('.sr, script, style, option, svg, [hidden]')) continue
    if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    const r = document.createRange()
    r.selectNodeContents(n)
    let clip = { left: 0, top: -1e5, right: innerWidth, bottom: 1e5 },
      cut = false
    for (let p = e; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.overflow === 'visible') continue
      const b = p.getBoundingClientRect()
      if (b.width < 2) continue text // said, not shown
      clip = box(clip, b)
      if (/hidden|clip/.test(s.overflow) && (p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1))
        cut ||= !p.closest('[title]')
    }
    if (cut) out.add(`cut with no way to read it: ${n.nodeValue.trim().slice(0, 60)}`)
    const layer = e.closest(LAYER)
    for (const b of r.getClientRects()) {
      const seen = box(clip, b)
      if (some(seen)) texts.push({ ...seen, n, layer })
    }
  }
  texts.sort((a, b) => a.top - b.top)
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length && texts[j].top < texts[i].bottom; j++) {
      const [a, b] = [texts[i], texts[j]]
      if (a.n !== b.n && a.layer === b.layer && some(box(a, b)))
        out.add(`“${a.n.nodeValue.trim().slice(0, 40)}” over “${b.n.nodeValue.trim().slice(0, 40)}”`)
    }
  return [...out].slice(0, 6)
}
describe('text', { concurrency: CPUS }, () => {
  for (const [w, h, folded] of [
    [1512, 860],
    [1512, 860, true],
    [1280, 720],
    [1024, 768, true],
    [768, 1024],
    [390, 844],
    [320, 640],
  ])
    test(`no text over other text at ${w}${folded ? ', menu folded' : ''}`, async () => {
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
