const fs = require('fs'),
  path = require('path'),
  test = require('node:test'),
  A = require('node:assert/strict')
const src = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8')
const { Rules, SAMPLE, PAGES, TRIES } = new Function(
  `const SCHEMA=${src('../../schema.json')};${src('../js/rules.js')};${src('records.js')};return {Rules,SAMPLE,PAGES,TRIES}`,
)()
const C = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'))),
  day = C.today,
  R = Rules,
  copy = (x) => JSON.parse(JSON.stringify(x))
const read = (t) => R.read(t, SAMPLE, day),
  id = (x) => SAMPLE.find((r) => r.id === x)

for (const [type, field, given, value, says] of C.checks)
  test(`check ${type} ${field}: ${given || '(blank)'}`, () => {
    const c = R.check(type, field, given, day)
    if (value === null) {
      A.ok(c.problem)
      if (says === 'either') A.equal(c.either.length, 2)
      else A.match(c.problem, new RegExp(says, 'i'))
    } else {
      A.equal(c.problem || '', '')
      A.equal(c.value, value)
    }
  })
test('a deadline most of a year away, or passed, is questioned', () => {
  A.ok(R.check('program', 'Deadline', '2027-12-15', day).warn)
  A.ok(R.check('program', 'Deadline', '2026-12-01', day).warn)
  A.ok(!R.check('program', 'Deadline', '2027-01-15', day).warn)
})
test('schema: every list exists, every type has its title, parent and link', () => {
  for (const [k, t] of Object.entries(R.T)) {
    const n = t.fields.map((f) => f.name)
    A.equal(new Set(n).size, n.length)
    for (const x of [t.title, t.link, ...t.same, t.parent].filter(Boolean)) A.ok(n.includes(x), `${k} ${x}`)
    for (const f of t.fields) {
      if (f.kind === 'list') A.ok(R.schema.lists[f.list], f.list)
      if (f.kind === 'ref') A.ok(R.T[f.to])
    }
    for (const [f] of R.schema.hear[k] || []) A.ok(n.includes(f), f)
  }
  for (const l in R.schema.also) for (const v of Object.values(R.schema.also[l])) A.ok(R.schema.lists[l].includes(v), v)
})
test('a saved link opens its record, whatever is after the question mark', () =>
  A.equal(read('https://jobs.harborfield.example/jobs/448120?utm_source=x').record.id, 'PRG-0001'))
test("a year in a link is not the job's number", () => {
  const key = (path) => R.linkKey('https://a.example/' + path)
  A.notEqual(key('jobs/2028-summer-analyst-sales/'), key('jobs/2028-summer-analyst-trading/'))
  A.notEqual(key('Sales_2028-Summer'), key('Trading_2028-Summer'))
  A.equal(key('jobs/20281234-sales'), key('jobs/20281234'))
  A.equal(key('NY/Sales_2028-1234'), key('Sales_2028-1234'))
})
test('a new link finds the firm by its website', () => {
  const r = read('https://pellriver.example/jobs/5512098')
  A.equal(r.owner.id, 'FRM-006')
  A.equal(r.type, 'program')
  A.ok(!r.record)
})
test('a job board link finds the firm by its name in the address', () =>
  A.equal(read('https://boards.example/tarrantstreet/jobs/9981').owner.id, 'FRM-005'))
test('an unknown link has no owner', () => A.equal(read('https://unknown.example/jobs/9981').owner, undefined))
test('a LinkedIn link is refused', () => A.equal(read('https://www.linkedin.com/jobs/view/123').kind, 'bad link'))
test('a posting fills a program', () => {
  const r = read(PAGES['https://pellriver.example/jobs/5512098'])
  A.equal(r.type, 'program')
  A.equal(r.owner.id, 'FRM-006')
  A.ok(!r.record)
  A.deepEqual(Object.fromEntries(Object.entries(r.facts).map(([k, v]) => [k, v.value])), {
    Deadline: '2027-01-29',
    Status: 'Opened',
    'Review type': 'Rolling',
    'Visa sponsorship': 'No',
    'Cover letter': 'Optional',
    Cycle: 'Summer 2028',
    Region: 'US',
    'Program type': 'Summer analyst',
    'Program name': '2028 Summer Analyst, Private Equity',
  })
  A.match(r.facts.Deadline.quote, /January 29, 2027/)
})
test('a sentence about a club', () => {
  const r = read(TRIES[1][1])
  A.equal(r.record.id, 'CLB-0001')
  A.equal(r.facts['Takes new members'].value, 'Fall and spring')
  A.equal(r.facts['How it selects'].value, 'Open to all')
  A.equal(r.source, 'https://hollisfinance.example/join')
})
test('a sentence about a closed program', () => {
  const r = read(TRIES[3][1])
  A.equal(r.record?.id, 'PRG-0003')
  A.equal(r.facts.Status.value, 'Closed')
})
test('a firm with two programs is asked about, not guessed', () => {
  const r = read('Northgate summer 2028 analyst program closes January 9, 2027')
  A.ok(!r.record)
  A.equal(r.maybe.length, 2)
  A.equal(r.facts.Deadline.value, '2027-01-09')
})
test('a club that is not saved, at a saved university', () => {
  const r = read('Hollis University has a new club called Hollis Real Estate Club. It takes new members in the spring.')
  A.equal(r.type, 'club')
  A.ok(!r.record)
  A.equal(r.owner.id, 'SCH-001')
  A.equal(r.facts.Club.value, 'Hollis Real Estate Club')
  A.equal(r.facts['Takes new members'].value, 'Spring')
})
test('a date with no year is shown but not filled', () => {
  const r = read('Hollis University\nHarborfield restructuring summer 2028 analyst deadline is Jan 20')
  A.ok(r.facts.Deadline.problem)
})
test('just a name searches', () => {
  A.equal(read('harborf').matches[0].id, 'FRM-001')
  A.equal(read('zzz qqq').matches.length, 0)
})
test('rows: new, changed, wrong and unchanged', () => {
  const r = read(TRIES[2][1])
  A.equal(r.type, 'club')
  A.deepEqual(
    r.rows.map((x) => x.state),
    ['new', 'change', 'fix', 'same'],
  )
  A.equal(r.rows[0].values['Takes new members'], 'Fall and spring')
  A.deepEqual(r.rows[1].changes, ['Takes new members'])
})
test('rows: commas and quotes', () => {
  const r = read(
    'Firm,Program name,Cycle,Region,Status,Deadline\nHarborfield & Co,"2028 Analyst, ""Infra""",Summer 2028,US,Opened,2027-02-01',
  )
  A.equal(r.rows[0].state, 'new')
  A.equal(r.rows[0].values['Program name'], '2028 Analyst, "Infra"')
})
test('rows: a firm that is not saved is said', () => {
  const r = read('Firm\tProgram name\tCycle\tRegion\tStatus\nNobody LLP\tX Analyst\tSummer 2028\tUS\tOpened')
  A.match(r.rows[0].problems.Firm, /not saved/)
})
test('rows: no headings', () => A.ok(read('a\tb\nc\td').problem))
test('twins', () => {
  A.ok(R.twin('club', { School: 'Hollis University', Club: 'hollis finance society' }, SAMPLE).sure)
  const near = R.twin('club', { School: 'Hollis University', Club: 'Hollis Finance Society Club' }, SAMPLE)
  A.ok(near && !near.sure)
  A.equal(R.twin('club', { School: 'Carrow College', Club: 'Hollis Finance Society' }, SAMPLE), null)
  A.ok(R.twin('firm', { Firm: 'HF', 'Website domain': 'harborfield.example' }, SAMPLE).sure)
})
test('columns worked out from the programs', () => {
  const firm = { id: 'F', type: 'firm', values: { Firm: 'Pell' } },
    p = (Status, more = {}) => ({
      type: 'program',
      values: { Firm: 'Pell', Region: 'US', Cycle: 'Summer 2028', Status, ...more },
    })
  const say = (name, ...l) => R.worked(firm, name, [firm, ...l], '2026-12-23').text,
    us = (...l) => say('US summer 2028', ...l)
  A.equal(us(), '')
  A.equal(us(p('Opened', { Region: 'UK' })), '')
  A.equal(us(p('Opened', { 'Opened on': '2026-11-05' }), p('Closed')), 'Opened Nov 5, 2026')
  A.equal(
    us(p('Opened', { 'Opened on': '2026-11-05', Deadline: '2027-01-15' })),
    'Opened Nov 5, 2026, closes Jan 15, 2027',
  )
  A.equal(us(p('Opened', { Deadline: '2026-11-30' })), 'Closed (deadline was Nov 30, 2026)')
  A.equal(us(p('Expected', { 'Expected window': 'early Jan 2027' })), 'Expected: early Jan 2027')
  A.equal(
    us(p('Expected', { 'Expected window': 'early Jan 2027' }), p('Opened', { 'Program type': 'Sophomore program' })),
    'Expected: early Jan 2027',
  )
  A.equal(say('Programs', p('Closed'), p('Opened')), '2')
  A.equal(say('Programs'), '0')
  A.equal(
    say(
      'Next deadline',
      p('Opened', { Deadline: '2026-12-01' }),
      p('Closed', { Deadline: '2027-01-02' }),
      p('Opened', { Deadline: '2027-02-01' }),
    ),
    'Feb 1, 2027',
  )
})
test("last season's opening, and the order inside a firm type", () => {
  const firm = { id: 'FRM-1', type: 'firm', values: { Firm: 'Pell' } },
    other = { id: 'FRM-2', type: 'firm', values: { Firm: 'Ash' } }
  const p = (name, more) => ({
    id: name,
    type: 'program',
    values: {
      Firm: 'Pell',
      'Program name': name,
      Cycle: 'Summer 2028',
      Region: 'US',
      'Program type': 'Summer analyst',
      Status: 'Expected',
      ...more,
    },
  })
  const old = (name, on, more) => p(name, { Cycle: 'Summer 2027', Status: 'Closed', 'Opened on': on, ...more }),
    last = (r, ...l) => R.lastOpened(r, [firm, other, r, ...l])
  const next = p('2028 Summer Analyst, M&A')
  A.equal(
    last(next, old('2027 Summer Analyst, M&A', '2026-01-10'), old('2027 Summer Analyst, Tech', '2026-01-05')).day,
    '2026-01-10',
  )
  const track = { Track: 'Private equity' }
  A.equal(last(p('Analyst', track), old('Summer intern', '2026-01-07', track)).from.id, 'Summer intern')
  A.equal(last(p('Analyst', track), old('Quant intern', '2026-01-07')).day, '', 'another program of the firm')
  A.equal(
    last(p('Analyst', track), old('One', '2026-01-07', track), old('Two', '2026-01-08', track)).day,
    '',
    'two that fit are not guessed between',
  )
  A.equal(last(next, old('One', '2026-01-07', { Region: 'UK' }), old('Two', '2026-01-08', { Firm: 'Ash' })).day, '')
  A.equal(last(p('x', { 'Opened last year': '2025-12-01' }), old('x', '2026-01-07')).day, '2025-12-01')
  const open = p('2028 Summer Analyst, M&A', { Status: 'Opened', 'Opened on': '2026-12-02' })
  A.equal(last(open, old('2027 Summer Analyst, M&A', '2026-11-23')).day, '', 'two seasons that opened in one autumn')
  A.equal(last(open, old('2027 Summer Analyst, M&A', '2026-01-07')).day, '2026-01-07')
  const l = [
    p('closed', { Status: 'Closed', 'Opened on': '2026-11-01' }),
    p('someday'),
    p('February', { 'Opened last year': '2026-02-01' }),
    p('January', { 'Expected window': 'early January 2027' }),
    p('unknown', { Status: 'Not known' }),
    p('older', { Status: 'Opened', 'Opened on': '2026-11-02' }),
    p('no day', { Status: 'Opened' }),
    p('newer', { Status: 'Opened', 'Opened on': '2026-12-20' }),
    p('past', { Status: 'Opened', 'Opened on': '2026-12-01', Deadline: '2026-12-22' }),
  ]
  A.deepEqual(
    [...l].sort(R.season([firm, ...l], '2026-12-23')).map((r) => r.id),
    ['newer', 'older', 'no day', 'January', 'February', 'someday', 'past', 'closed', 'unknown'],
  )
})
test('schema: groups and worked columns name things that exist', () => {
  for (const g of R.schema.groups) for (const t of g.types) A.ok(R.T[t], t)
  for (const [k, t] of Object.entries(R.T)) {
    for (const w of t.worked || []) {
      A.ok(
        w.through ? R.fieldOf(R.fieldOf(k, w.through).to, w.name) : R.T[w.from].fields.some((f) => f.to === k),
        w.name,
      )
      A.ok(!R.fieldOf(k, w.name), w.name)
    }
    for (const c of [...t.columns, t.sort, t.group].filter(Boolean))
      A.ok(R.fieldOf(k, c) || R.worksOut(k, c), k + ' ' + c)
  }
})
test('one search firm at one university twice is two records, unless the day is the same', () => {
  const at = (Date) => ({
    type: 'headhunter',
    values: { 'Search firm': 'Alder Search', School: 'Hollis University', Date },
  })
  A.equal(R.twin('headhunter', at('2026-10-02').values, [at('2026-09-01')]), null)
  A.ok(R.twin('headhunter', at('2026-10-02').values, [at('2026-10-02')]).sure)
})
test('a form becomes one item for each changed cell', () => {
  const x = R.items(
    {
      type: 'club',
      record: 'CLB-0001',
      values: { 'Takes new members': 'Fall', Type: 'General finance' },
      source: 'https://hollisfinance.example',
    },
    SAMPLE,
    'CS',
    'now',
  )
  A.equal(x.length, 1)
  A.equal(x[0].old, '')
  A.equal(x[0].value, 'Fall')
})
const change = (by, value, more = {}) => ({
  id: by + value,
  group: 'g',
  kind: 'change',
  type: 'club',
  record: 'CLB-0001',
  label: 'Hollis Finance Society',
  field: 'Takes new members',
  old: '',
  value,
  source: 'https://hollisfinance.example',
  note: '',
  by,
  at: 'now',
  ...more,
})
test('two people with one answer count once; different answers clash', () => {
  const q = []
  A.deepEqual(R.join(q, [change('CS', 'Fall')]), { added: 1, known: 0 })
  A.deepEqual(R.join(q, [change('AB', 'Fall')]), { added: 0, known: 1 })
  A.equal(q[0].by, 'CS, AB')
  A.deepEqual(R.join(q, [change('AB', 'Fall')]), { added: 0, known: 1 })
  A.equal(q[0].by, 'CS, AB')
  R.join(q, [change('DE', 'Spring')])
  A.ok(R.concerns(q[0], q, SAMPLE, day).some((c) => c.clash))
})
test('no source, a stale value and an already saved value are caught', () => {
  const bare = R.concerns(change('CS', 'Fall', { source: '' }), [], SAMPLE, day)[0]
  A.match(bare.text, /No public page/)
  A.ok(!bare.stop)
  A.match(R.concerns(change('CS', 'Fall', { old: 'Spring' }), [], SAMPLE, day)[0].text, /changed after/)
  const s = copy(SAMPLE)
  s.find((r) => r.id === 'CLB-0001').values['Takes new members'] = 'Fall'
  A.ok(R.concerns(change('CS', 'Fall'), [], s, day)[0].done)
})
test('a program waits for its new firm', () => {
  const x = R.items(
    {
      type: 'program',
      values: { Firm: 'Stonewell', 'Program name': 'A', Cycle: 'Summer 2028', Region: 'US', Status: 'Opened' },
      source: 'https://stonewell.example/jobs/12345',
      parent: { type: 'firm', values: { Firm: 'Stonewell', 'Website domain': 'stonewell.example' } },
    },
    SAMPLE,
    'CS',
    'now',
  )
  A.equal(x.length, 2)
  A.equal(x[1].needs, x[0].id)
  const q = []
  R.join(q, x)
  A.match(R.concerns(q[1], q, SAMPLE, day)[0].text, /Approve Stonewell first/)
  q[0].state = 'approved'
  A.equal(R.concerns(q[1], q, SAMPLE, day).length, 0)
})
test('a second person adding the same new firm: their program follows the first one', () => {
  const make = (by, name) =>
    R.items(
      {
        type: 'program',
        values: { Firm: 'Stonewell', 'Program name': name, Cycle: 'Summer 2028', Region: 'US', Status: 'Opened' },
        source: 'https://stonewell.example/jobs/' + name,
        parent: { type: 'firm', values: { Firm: 'Stonewell', 'Website domain': 'stonewell.example' } },
      },
      SAMPLE,
      by,
      'now',
    )
  const q = []
  R.join(q, make('CS', '11111'))
  R.join(q, make('AB', '22222'))
  A.equal(q.length, 3)
  A.equal(q[2].needs, q[0].id)
})
test('next ID', () => {
  A.equal(R.nextId('club', SAMPLE), 'CLB-0010')
  A.equal(R.nextId('firm', SAMPLE), 'FRM-007')
})
test('messages come back the same, and damage is refused', async () => {
  const list = [change('CS', 'Fall', { note: 'Söciety “x”' }), change('CS', 'Spring')],
    [m, ...none] = await R.messages(list)
  A.equal(none.length, 0)
  A.match(m, /2 additions .* from CS/)
  const u = await R.unpack('hi\n> ' + m + '\nthanks')
  A.equal(u.problem, undefined)
  A.equal(u.items.length, 2)
  A.equal(u.items[0].note, 'Söciety “x”')
  A.ok((await R.unpack(m.slice(0, -4))).problem)
  A.ok((await R.unpack(m.replace(/WSP1\.(.{20})./, (a, b) => 'WSP1.' + b + (a.endsWith('A') ? 'B' : 'A')))).problem)
  A.ok((await R.unpack('hello')).problem)
})
test('a long list is cut into whole messages', async () => {
  const list = Array.from({ length: 150 }, (_, i) =>
    change('CS', 'v' + i, { id: 'i' + i, group: 'g' + i, source: 'https://a.example/' + Math.random() }),
  )
  const ms = await R.messages(list)
  A.ok(ms.length > 1)
  let n = 0
  for (const m of ms) {
    A.ok(m.length <= 3500)
    n += (await R.unpack(m)).items.length
  }
  A.equal(n, 150)
  A.equal((await R.unpack(ms.join('\n\n'))).items.length, 150)
  console.log('messages for 150:', ms.length)
})
test('nothing but the known shape gets in', () => {
  A.ok(R.sound(change('CS', 'Fall')))
  for (const bad of [
    { source: 'javascript:x' },
    { source: 'https://linkedin.com/x' },
    { field: 'Nothing' },
    { field: 'School' },
    { type: 'constructor' },
    { kind: 'x' },
    { value: 5 },
    { id: '<b>' },
    { by: 'x'.repeat(99) },
  ])
    A.ok(!R.sound(change('CS', 'Fall', bad)), JSON.stringify(bad))
})
test('a sentence that says no is not read as yes', () => {
  for (const t of [
    "Hollis Finance Society doesn't take new members in the fall",
    'Hollis Finance Society does not take new members in the spring',
    'The Harborfield restructuring program is not closed',
  ])
    A.deepEqual(
      Object.keys(read(t).facts).filter((k) => k !== 'Cycle'),
      [],
      t,
    )
  A.equal(read('Larkin Finance Association is no longer active').facts.Status.value, 'Inactive')
  A.equal(read('Harborfield restructuring role is not open yet').facts.Status.value, 'Expected')
  A.equal(read('Ashcombe 2027 internship: we are unable to sponsor visas').facts['Visa sponsorship'].value, 'No')
})
test('a firm nobody saved yet is picked out of a sentence', () => {
  const got = read(
    'Merritt Lane Capital summer analyst 2028 opened 2026-12-20, deadline January 30 2027 https://merrittlane.example/careers/77',
  )
  A.equal(got.unsaved, 'Merritt Lane Capital')
  A.equal(got.facts.Status.value, 'Opened')
  A.equal(got.facts['Opened on'].value, '2026-12-20')
  A.equal(got.facts.Deadline.value, '2027-01-30')
  for (const t of [
    'New summer analyst role at a bank',
    'Investment Banking Summer Analyst 2028',
    'Summer analyst 2028 is open',
    'The summer analyst program',
  ])
    A.ok(!read(t).unsaved, t)
})
/* Questions and material */
const one = (t) => read(t).facts,
  val = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.value]))
test('a posting with another title at the same firm is a new program, not a change', () => {
  const r = read(
    'Harborfield & Co\n2028 Real Assets Summer Analyst\nSummer 2028, New York. Applications close on January 29, 2027.',
  )
  A.ok(!r.record)
  A.equal(r.facts['Program name'].value, '2028 Real Assets Summer Analyst')
})
test('a list of questions, some with answers', () => {
  const r = read(
    'Harborfield first round\n1. How do you value a company with no profits?\nUse revenue multiples.\n2. Walk me through a merger model.',
  )
  A.equal(r.type, 'question')
  A.equal(r.rows.length, 2)
  A.equal(r.rows[0].given['Good answer'], 'Use revenue multiples.')
  A.equal(r.rows[0].given.Round, 'First round')
  A.equal(r.rows[0].given.Firm, 'Harborfield & Co')
  A.equal(r.rows[0].given.Topic, 'Valuation')
  A.equal(r.rows[1].given['Good answer'] || '', '')
})
test('one question gets its topic', () => {
  const r = read('Walk me through a DCF.')
  A.equal(r.type, 'question')
  A.equal(val(r.facts).Topic, 'DCF')
})
test('a posting that asks something is still a posting', () =>
  A.equal(
    read('Harborfield & Co\n2028 Summer Analyst, Healthcare\nWant to join us? Applications close on January 29, 2027.')
      .type,
    'program',
  ))
test('a guide is material, with its topic', () => {
  const f = val(one('LBO primer https://prep.example/lbo-primer.pdf\nHow debt is paid down.'))
  A.equal(f.Topic, 'LBO')
  A.equal(f.Kind, 'Guide')
  A.equal(f.Link, 'https://prep.example/lbo-primer.pdf')
})
test('a file becomes material named after it', () => {
  const r = R.fileRow('DCF_practice-set.xlsx', SAMPLE, day)
  A.equal(r.values.Title, 'DCF practice set')
  A.equal(r.values.File, 'DCF_practice-set.xlsx')
  A.equal(r.values.Topic, 'DCF')
})
test('an answer keeps its lines, and never a way to reach someone', () => {
  A.equal(R.check('question', 'Good answer', 'One.\n\n\n\nTwo.', day).value, 'One.\n\nTwo.')
  A.ok(R.check('question', 'Good answer', 'Write to ab@firm.example', day).problem)
})
test('material needs something to open or read', () =>
  A.ok(R.judgeRow('material', { given: { Title: 'Empty' }, source: '' }, SAMPLE, day).state === 'fix'))
const value = (t, f, owner) => R.read(t, SAMPLE, day, owner).facts[f]?.value
test('a page: its title gives the name and the type, not the words in its menu', () => {
  const page =
      '2028 Summer Analyst Program | Pell River Capital\nInsights Careers Our firm Spring week Events 2028 Summer Analyst Program Apply by January 29, 2027. Peers such as Harborfield & Co also hire.',
    r = R.read(page, SAMPLE, day, id('FRM-006'))
  A.equal(r.owner.id, 'FRM-006')
  A.equal(r.facts['Program name'].value, '2028 Summer Analyst Program')
  A.equal(r.facts['Program type'].value, 'Summer analyst')
  A.equal(r.facts.Deadline.value, '2027-01-29')
  A.equal(value('Harborfield & Co\n2027 Spring Insight Week', 'Program type'), 'Spring week or insight')
  A.equal(value('Our insights\nHarborfield & Co 2028 internship program', 'Program type'), undefined)
})
test('a sentence gives the name and says it is open', () => {
  const t = 'Pell River Capital 2028 Summer Analyst program opens now, deadline Jan 20 2027'
  A.equal(value(t, 'Program name'), '2028 Summer Analyst program')
  A.equal(value(t, 'Status'), 'Opened')
  A.equal(value(t, 'Deadline'), '2027-01-20')
  A.equal(value(t, 'Cycle'), 'Summer 2028')
  A.equal(
    value('Merritt Lane Capital 2028 Investment Banking Summer Analyst is open.', 'Program name'),
    '2028 Investment Banking Summer Analyst',
  )
  A.equal(
    value('Pell River Capital summer 2028 analyst program closes January 9, 2027', 'Program name'),
    undefined,
    'not written as a name',
  )
  for (const no of ['is not open now', 'is open to sophomores', 'opens January 5, 2027'])
    A.equal(value(`Pell River Capital 2028 Summer Analyst program ${no}`, 'Status'), undefined, no)
})
test('a sentence gives its city, but not a firm’s home or a whole page', () => {
  const at = (t) => value(t, 'Location')
  A.equal(at('Pell River Capital 2028 Summer Analyst program in New York opens now'), 'New York, NY')
  A.equal(
    at('Pell River Capital 2028 Summer Analyst in Chicago, IL and Boston, deadline Jan 20 2027'),
    'Chicago, IL; Boston, MA',
  )
  A.equal(at('Pell River Capital, based in Boston, 2028 Summer Analyst program opens now'), undefined)
  A.equal(at('Pell River Capital 2028 Summer Analyst, not in New York'), undefined)
  A.equal(
    at('Pell River Capital 2028 Summer Analyst\n' + 'Our offices. '.repeat(30) + 'We are in New York.'),
    undefined,
  )
})
test('a posting gives its locations', () => {
  A.equal(
    value('Pell River Capital\n2028 Summer Analyst\nLocations: New York, Los Angeles, Houston\nApply now', 'Location'),
    'New York, Los Angeles, Houston',
  )
  A.equal(
    value('Pell River Capital\n2028 Summer Analyst\nThe location: is not said on this page', 'Location'),
    undefined,
  )
})
test('a page title loses the name of its site, and nothing else', () => {
  A.equal(
    R.pageTitle('DCF Model Training: 6 Steps | Wall Street Prep', 'https://www.wallstreetprep.com/x'),
    'DCF Model Training: 6 Steps',
  )
  A.equal(R.pageTitle('LBO - Paper LBO', 'https://prep.example/x'), 'LBO - Paper LBO')
  A.equal(R.pageTitle('', 'https://prep.example/x'), '')
})
test('a program is over the day after its deadline', () => {
  const p = (d) => ({ type: 'program', values: { Status: 'Opened', Deadline: d } })
  A.ok(R.over(p('2026-12-22'), day))
  A.ok(!R.over(p(day), day))
  A.ok(!R.over(p(''), day))
})
