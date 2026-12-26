/* One look on every screen. Fails when a style, or anything drawn, uses a corner, a type size, a control height or a color
   that is not one of the shared values at the top of css/app.css.  node --test crm/ui/tests/check-design.cjs
   (build preview.html first: python3 crm/ui/build.py) */
const { chromium } = require('playwright'),
  { describe, test } = require('node:test'),
  A = require('node:assert/strict'),
  fs = require('fs'),
  path = require('path')
const ui = path.join(__dirname, '..'),
  css = ['app', 'ask', 'composer', 'motion']
    .map((n) => fs.readFileSync(path.join(ui, `css/${n}.css`), 'utf8'))
    .join('')
    .replace(/\/\*[\s\S]*?\*\//g, ''),
  root = /:root \{[\s\S]*?\n\}/.exec(css)[0],
  rules = css.replace(root, '')
const token = (n) => new RegExp(`--${n}: ([^;]+);`).exec(root)[1].trim()

// GOOD TEST: caught 2 mistakes, among them a corner of its own.
test('styles use the shared values and no others', () => {
  const bad = [],
    ok = {
      'border-radius': /^(0|50%|var\(--r\)|var\(--R(-bar|-menu)?\)|\s)+$/,
      'font-size': /^(var\(--t(-read|-big|-s)?\)|16px)$/,
    } // 16px: phones zoom into a smaller field
  for (const [, name, value] of rules.matchAll(/(?<![\w-])(border-radius|font-size)\s*:\s*([^;}]+)/g))
    if (!ok[name].test(value.replace('!important', '').trim())) bad.push(`${name}: ${value.trim()}`)
  /* Colors live in :root. What is left over is the veil behind a dialog and a hover on the dark message. */
  for (const [c] of rules.replace(/url\("[^"]*"\)/g, '').matchAll(/#[0-9a-f]{3,8}\b(?=[^{]*\})|\brgba?\([^)]*\)/gi))
    if (!['#0b0d1059', '#8882', '#7fd4f7', '#06709e'].includes(c)) bad.push('color: ' + c)
  for (const [, value] of rules.matchAll(/(?<![\w-])font\s*:\s*([^;}]+)/g))
    if (!/^(inherit|\d+ var\(--t\)|600 10px\/1 |500 var|var\(--t\)\/20px Inter)/.test(value)) bad.push('font: ' + value)
  A.deepEqual(bad, [])
})
/* So what is drawn is measured in light only: in the dark no size, corner or font can differ. */
test('the dark changes colors, and which logo shows, and nothing else', () => {
  const js = fs
      .readdirSync(path.join(ui, 'js'), { recursive: true })
      .filter((f) => f.endsWith('.js'))
      .map((f) => fs.readFileSync(path.join(ui, 'js', f), 'utf8')),
    logo =
      /@media \(prefers-color-scheme: dark\) \{(\s*:root:not\(\[data-theme='light'\]\) \.brand \.on-(light|dark) \{\s*display: (none|block);\s*\}){2}\s*\}/
  A.match(css, logo)
  A.doesNotMatch(css.replace(logo, '') + js.join(''), /prefers-color-scheme/)
})
test('screens carry no styling of their own', () => {
  const bad = []
  for (const f of fs.readdirSync(path.join(ui, 'js'), { recursive: true }).filter((f) => f.endsWith('.js')))
    for (const [, s] of fs.readFileSync(path.join(ui, 'js', f), 'utf8').matchAll(/style="([^"]*)/g))
      if (/color|radius|font|background|padding|margin|#[0-9a-f]{3}/i.test(s)) bad.push(`${f}: ${s}`)
  A.deepEqual(bad, [])
})

const SCREENS = [
  'home',
  'programs',
  'firms',
  'universities',
  'clubs',
  'events',
  'questions',
  'material',
  'shortlist',
  'evidence',
  'updates',
  'blanks',
  'fields',
  'ask',
  'PRG-0001',
  'FRM-003',
  'SCH-001',
  'QUE-0001',
]
describe('drawn', { concurrency: true }, () => {
  // GOOD TEST: caught 3 mistakes, among them two parts with one name, which broke every page.
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
  ])
    test(`everything drawn at ${w} by ${h}`, async () => {
      const b = await chromium.launch(),
        p = await b.newPage({ viewport: { width: w, height: h }, reducedMotion: 'reduce' }),
        bad = new Set()
      try {
        await p.goto('file://' + path.join(ui, 'preview.html'))
        await p.waitForSelector('.homecard a.item')
        const look = async (name) => {
          await p.waitForTimeout(120)
          for (const x of await p.evaluate(
            ([r, R, sizes, control]) => {
              const out = [],
                seen = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })
              for (const e of document.querySelectorAll('body *')) {
                if (!seen(e) || e.closest('svg,.sr,#preview')) continue
                const s = getComputedStyle(e),
                  who = `${e.tagName.toLowerCase()}.${e.className}`
                if (!e.matches('.composer-card'))
                  for (const c of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'])
                    if (!['0px', r, R, '50%'].includes(s[`border${c}Radius`]))
                      out.push(`${who} corner ${s[`border${c}Radius`]}`)
                if (
                  [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim()) &&
                  !sizes.includes(s.fontSize) &&
                  !e.matches('.mono')
                )
                  out.push(`${who} type ${s.fontSize}`)
                if (!/^Inter/.test(s.fontFamily.replace(/"/g, ''))) out.push(`${who} font ${s.fontFamily}`)
                if (
                  e.matches('.btn,.iconbtn,select,input:not([type=checkbox],[type=radio],[type=file])') &&
                  e.getBoundingClientRect().height < control - 0.5 &&
                  !e.closest('.finder')
                )
                  out.push(`${who} height ${e.getBoundingClientRect().height}`)
                if (
                  e.matches('.iconbtn') &&
                  Math.abs(e.getBoundingClientRect().width - e.getBoundingClientRect().height) > 13
                )
                  out.push(`${who} not square`)
              }
              return out
            },
            [
              token('r'),
              token('R'),
              [token('t'), token('t-read'), token('t-big'), token('t-s'), ...(w < 760 ? ['16px'] : [])],
              w < 760 ? 44 : parseInt(token('h')),
            ],
          ))
            bad.add(`${name}: ${x}`)
        }
        for (const s of SCREENS) {
          await p.evaluate((x) => {
            location.hash = x
          }, s)
          await look(s)
        }
        for (const l of ['board', 'calendar', 'timeline', 'tracker']) {
          await p.evaluate((l) => App.openList('program', { look: l }), l)
          await look(l)
        }
        await p.evaluate(() => App.openList('program'))
        for (const id of await p.locator('.popwrap > .btn:visible').evaluateAll((l) => l.map((e) => e.id))) {
          await p.click('#' + id)
          await look('the menu ' + id)
          await p.keyboard.press('Escape')
        }
        await p.evaluate(() => App.go('ask'))
        await p.click('.talkbar')
        await look('past chats')
        await p.keyboard.press('Escape')
        await p.evaluate(() => App.openList('program'))
        await p.keyboard.press('n')
        await look('add')
        await p.keyboard.press('Escape')
        await p.keyboard.press('Control+k')
        await look('search')
        await p.keyboard.press('Escape')
        if (w > 1200) {
          await p.evaluate(() => App.openList('program', {}))
          await p.waitForSelector('td.title a')
          await p.click('td.title a')
          await look('beside a list')
          await p.keyboard.press('a')
          await p.waitForSelector('#peek .chat')
          await look('assistant')
          await p.keyboard.press('Escape')
          await p.click('[data-do=fold]')
          await look('the menu folded')
        }
      } finally {
        await b.close()
      }
      A.deepEqual([...bad], [])
    })
})
