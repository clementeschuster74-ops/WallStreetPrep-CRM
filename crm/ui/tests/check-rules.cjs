const fs = require('fs'),
  path = require('path'),
  test = require('node:test'),
  A = require('node:assert/strict')
const src = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8')
const { Rules, SAMPLE, PAGES, TRIES, Query } = new Function(
  `const SCHEMA=${src('../../schema.json')};${src('../js/rules.js')};${src('records.js')};
   const Kit={today:()=>'2026-12-24',isDay:(v)=>/^\\d{4}-\\d\\d-\\d\\d$/.test(v)};${src('../js/query.js')};return {Rules,SAMPLE,PAGES,TRIES,Query}`,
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
test('a search finds a record by what it says now, however often it was asked before', () => {
  const l = copy(SAMPLE),
    f = l.find((r) => r.type === 'firm'),
    p = l.find((r) => r.type === 'program'),
    ids = (q) => R.search(q, l, 99).map((r) => r.id)
  A.deepEqual(ids('zebrawood'), [])
  f.values[R.T.firm.title] = 'Zebrawood & Søn'
  p.values.Firm = 'Zebrawood & Søn'
  A.deepEqual(ids('zebrawood and s'), [f.id, p.id])
  A.deepEqual(ids('zebrawood'), [f.id, p.id])
  p.values = { ...p.values, Firm: 'Quillfeather', Cycle: undefined }
  A.deepEqual(ids('zebrawood'), [f.id])
  A.deepEqual(ids('quill'), [p.id])
  delete f.values.HQ
  f.values[R.T.firm.title] = 'Ébène'
  A.deepEqual(ids('ebene'), [f.id])
  A.deepEqual(ids('zebrawood'), [])
  A.deepEqual(ids('ood'), []) // words are found by how they start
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
  const at = (Club, k) => ({ School: 'Hollis University', Club, ...k }),
    club = (Club) => ({ id: 'CLB-A9999', type: 'club', values: at(Club) })
  for (const [one, two] of [
    ['Association of Latino Professionals For America (ALPFA)', 'ALPFA - Hollis Chapter'],
    ['FIRM (Finance Innovation Representation and Mentorship Program)', 'Finance Innovation Representation and Mentorship (FIRM) Program'],
    ['Hollis Women in Finance (WIF)', 'Women in Finance Club'],
  ]) {
    A.equal(R.clubKey(at(one)), R.clubKey(at(two)))
    A.equal(R.twin('club', at(two), [club(one)]).record.id, 'CLB-A9999')
  }
  A.notEqual(R.clubKey(at('Women in Finance')), R.clubKey(at('Women in Business')))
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
  A.equal(us(p('Opened', { Deadline: '2026-11-30' })), 'Closed Nov 30, 2026')
  A.equal(us(p('Expected', { 'Expected window': 'early Jan 2027' })), 'Expected: early Jan 2027')
  A.equal(us(p('Not known', { 'Opened on': '2026-01-05' })), 'Opened Jan 5, 2026')
  A.equal(us(p('Not known')), '')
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
    for (const w of (t.worked || []).filter((w) => !['kind', 'group', 'each', 'part', 'side'].includes(w.show))) {
      A.ok(
        w.through ? R.fieldOf(R.fieldOf(k, w.through).to, w.name) || R.worksOut(R.fieldOf(k, w.through).to, w.name) : R.T[w.from].fields.some((f) => f.to === k),
        w.name,
      )
      A.ok(!R.fieldOf(k, w.name), w.name)
    }
    for (const c of [...t.columns, t.sort, t.group].filter(Boolean))
      A.ok(R.fieldOf(k, c) || R.worksOut(k, c), k + ' ' + c)
  }
})
test('a school is in one part of the country, by its state, and what is held at it says the same', () => {
  const all = Object.values(R.schema.parts).flat()
  A.equal(new Set(all).size, 52) // 50 states, Washington DC and Canada
  A.equal(all.length, 52)
  A.deepEqual(Object.keys(R.schema.parts), R.schema.lists['Part of the country'])
  const l = [
      { id: 'SCH-1', type: 'school', values: { School: 'Hollis', State: 'California', Country: 'United States', 'Kind of school': 'Liberal arts college' } },
      { id: 'SCH-2', type: 'school', values: { School: 'Carrow', Country: 'Canada' } },
      { id: 'CLB-1', type: 'club', values: { School: 'Hollis', Club: 'Finance' } },
    ],
    say = (i, name) => R.worked(l[i], name, l).value
  A.deepEqual([say(0, 'Part of the country'), say(1, 'Part of the country'), say(2, 'Part of the country'), say(2, 'Kind of school')], ['West Coast', 'Canada', 'West Coast', 'Liberal arts college'])
  A.equal(R.proof(l[2], 'Part of the country', l).from[0].from[0].name, 'State')
})
test('recruiting is that of the US and Canada or that of Europe, by the region saved, and a blank one is not guessed', () => {
  const side = (Region) => R.worked({ type: 'program', values: { Region, Location: 'London' } }, 'Recruiting region', []).value
  A.deepEqual(['US', 'Canada', 'UK', 'Europe', 'Other', '', undefined].map(side), ['US and Canada', 'US and Canada', 'Europe', 'Europe', 'Elsewhere', 'Not known', 'Not known'])
  A.deepEqual(Object.keys(R.schema.sides), R.schema.lists['Recruiting region'])
  A.deepEqual(Object.values(R.schema.sides).flat().sort(), ['', ...R.schema.lists.Region].sort()) // each region is on one side, once
  A.equal(R.proof({ id: 'PRG-1', type: 'program', values: { Region: 'UK' } }, 'Recruiting region', []).from[0].name, 'Region')
  for (const [k, t] of Object.entries(R.T))
    if (t.split) {
      A.ok(R.fieldOf(k, t.split.by) || R.worksOut(k, t.split.by), k)
      for (const [s, c] of Object.entries(t.split.season || {})) A.ok(R.schema.sides[s] && R.schema.lists.Cycle.includes(c), s)
    }
})
test('a program is an internship, a discovery program or a full-time job, by its season', () => {
  const kind = (Cycle, type = '') => R.worked({ type: 'program', values: { Cycle, 'Program type': type } }, 'Kind', []).value
  A.deepEqual(
    [kind('Summer 2028'), kind('Summer 2027', 'Sophomore program'), kind('Spring 2027'), kind('Early insight'), kind('Spring 2027', 'Off-cycle'), kind('Full-time 2027')],
    ['Internship', 'Internship', 'Discovery program', 'Discovery program', 'Internship', 'Full-time'],
  )
  for (const c of R.schema.lists.Cycle) A.ok(kind(c), c)
  for (const v of R.T.program.views) A.ok(['Internship', 'Discovery program', 'Full-time'].includes(v.where.Kind[0]), v.name)
})
test('one search firm at one university twice is two records, unless the day is the same', () => {
  const at = (Date) => ({
    type: 'headhunter',
    values: { 'Search firm': 'Alder Search', School: 'Hollis University', Date },
  })
  A.equal(R.twin('headhunter', at('2026-10-02').values, [at('2026-09-01')]), null)
  A.ok(R.twin('headhunter', at('2026-10-02').values, [at('2026-10-02')]).sure)
})
test('several search firms at one panel are one row, and each has its own record', () => {
  const v = (x) => ({ Date: '2026-09-21', School: 'Hollis University', Format: 'Panel', 'Club or channel': 'Finance Club', ...x }),
    l = [
      { id: 'a', type: 'headhunter', values: v({ 'Search firm': 'Birchline' }) },
      { id: 'b', type: 'headhunter', values: v({ 'Search firm': 'Alder' }) },
      { id: 'c', type: 'headhunter', values: v({ 'Search firm': 'Cedar', Date: '2026-09-22' }) },
      { id: 'd', type: 'headhunter', values: { 'Search firm': 'Cedar', School: 'Hollis University', Period: 'Undated', Format: 'Info session', 'Club or channel': 'X' } },
      { id: 'e', type: 'headhunter', values: { 'Search firm': 'Alder', School: 'Hollis University', Period: 'Undated', Format: 'Info session', 'Club or channel': 'X' } },
      { id: 'f', type: 'headhunter', values: { 'Search firm': 'Alder', School: 'Hollis University', Date: '2026-10-07', Format: 'Webinar' } },
      { id: 'g', type: 'headhunter', values: { 'Search firm': 'Alder', School: 'Ashford College', Date: '2026-10-07', Format: 'Webinar' } },
    ],
    ids = (o) => Query.run(l, { type: 'headhunter', ...o }).map((r) => r.id).sort()
  A.deepEqual(ids({}), ['b', 'c', 'd', 'e', 'g'])
  A.deepEqual(ids({ apart: 'Search firm' }), ['a', 'b', 'c', 'd', 'e', 'g'])
  A.deepEqual(ids({ apart: 'School' }), ['b', 'c', 'd', 'e', 'f', 'g'])
  A.deepEqual(Query.several(l[1], 'Search firm', l).at.map((x) => x.name), ['Alder', 'Birchline'])
  A.equal(Query.several(l[1], 'School', l), null)
  A.deepEqual(Query.several(l[6], 'School', l).at.map((x) => x.name), ['Ashford College', 'Hollis University'])
})
test('a client may be a firm that has no record of its own', () => {
  const row = (Headhunter) => R.readRows(`Client\tHeadhunter\tHow we know\nSable Point Capital\t${Headhunter}\tLogo only`, [{ id: 'SRF-0001', type: 'search', values: { Headhunter: 'Alder Search' } }], '2026-12-25').rows[0]
  A.deepEqual(row('Alder Search').problems, {})
  A.match(row('Elm Search').problems.Headhunter, /not saved yet/)
})
test('a sheet of 2,000 rows is read whole, and what a longer one has over is counted', () => {
  const sheet = (n) => R.read(['Firm\tHQ', ...Array.from({ length: n }, (_, i) => `Quill ${i} Partners\tOslo`)].join('\n'), SAMPLE, '2026-08-19')
  const whole = sheet(2000),
    long = sheet(2003)
  A.deepEqual([whole.rows.length, whole.more], [2000, 0])
  A.deepEqual([long.rows.length, long.more, long.rows.at(-1).given.Firm], [2000, 3, 'Quill 1999 Partners'])
  A.ok(long.sheet)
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
test('a link with letters the server takes in no link is written so that it does', () => {
  const link = (l) => R.check('program', 'Application link', l, day).value
  A.equal(link('https://careers.example.com/search?place=New%20York|London&tags={a}'), 'https://careers.example.com/search?place=New%20York%7CLondon&tags=%7Ba%7D')
  A.equal(link('https://careers.example.com/a|b^c`d'), 'https://careers.example.com/a%7Cb%5Ec%60d')
})
test('the words around a fact go along, unless they hold an address or a name', () => {
  const quote = (q) =>
    R.items({ type: 'club', record: 'CLB-0001', values: { 'Takes new members': 'Fall' }, quotes: { 'Takes new members': q }, source: '' }, SAMPLE, 'CS', 'now')[0].quote
  A.equal(quote('New members join in the fall'), 'New members join in the fall')
  A.equal(quote('Join in the fall, write to join@hollisfinance.example'), '')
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
/* A firm with its programs, for the rules about postings, seasons and sources */
const house = { id: 'FRM-X', type: 'firm', values: { Firm: 'Alder & Co', 'Firm type': 'Elite boutique' } }
const role = (id, v, from) => ({
  id,
  type: 'program',
  values: { Firm: 'Alder & Co', 'Program name': id, Region: 'US', Status: 'Opened', Cycle: 'Summer 2028', 'Program type': 'Summer analyst', ...v },
  from,
})
const job = (n) => `https://alder.example/jobs/${n}`
test('a link is a posting, a page about the program, or a careers page', () => {
  for (const u of [job(5512098), 'https://boards.example/alder?gh_jid=443', 'https://alder.wd1.example/en-US/Careers/job/New-York/Analyst_R-100'])
    A.equal(R.linkKind(u, '2028 Summer Analyst'), 'posting', u)
  A.equal(R.linkKind('https://alder.example/students/restructuring-program', 'Restructuring Summer Analyst'), 'program')
  for (const u of ['https://alder.example/careers', 'https://alder.example/careers/students/', 'https://alder.example/search-jobs?q=analyst'])
    A.equal(R.linkKind(u, '2028 Summer Analyst'), 'careers', u)
  A.equal(R.linkKind('', 'x'), '')
})
test('of the postings of a firm, the US investment banking internship that closes first comes first', () => {
  const l = [
    role('no posting', { 'Application link': 'https://alder.example/careers' }),
    role('over', { 'Application link': job(10001), Deadline: '2026-12-01' }),
    role('closed', { 'Application link': job(10002), Status: 'Closed' }),
    role('London', { 'Application link': job(10003), Region: 'UK' }),
    role('older', { 'Application link': job(10004), Cycle: 'Summer 2027' }),
    role('trading', { 'Application link': job(10005), Deadline: '2026-12-30' }),
    role('banking later', { 'Application link': job(10006), Track: 'Investment banking: M&A and coverage', Deadline: '2027-02-01' }),
    role('banking first', { 'Application link': job(10007), Track: 'Investment banking: M&A and coverage', Deadline: '2027-01-08' }),
    role('full-time', { 'Application link': job(10008), Cycle: 'Full-time 2028' }),
  ]
  const ids = (c) => R.openPostings(house, [house, ...l], '2026-12-24', c).map((r) => r.id)
  A.deepEqual(ids(), ['banking first', 'banking later', 'trading', 'older', 'full-time', 'London'])
  A.deepEqual(ids('Full-time 2028'), ['full-time'])
})
test('a season is compared with the one before it, by the same kind of program', () => {
  const l = [
    role('28', { 'Opened on': '2026-11-23', Track: 'Investment banking: M&A and coverage' }),
    role('28 research', { 'Opened on': '2026-09-01' }), // another kind of work says nothing about banking
    role('27', { Cycle: 'Summer 2027', 'Opened on': '2025-12-15', Deadline: '2026-01-31', Track: 'Investment banking: M&A and coverage' }),
    role('27 late', { Cycle: 'Summer 2027', 'Opened on': '2026-07-21', Track: 'Investment banking: M&A and coverage' }), // a late extra
    role('26 abroad', { Cycle: 'Summer 2026', 'Opened on': '2025-01-10', Region: 'UK' }),
  ]
  const [a, b, c] = R.seasons(house, [house, ...l], ['Summer 2028', 'Summer 2027', 'Summer 2026'])
  A.deepEqual([a.opened, a.moved], ['2026-11-23', 22])
  A.deepEqual([b.opened, b.due, b.moved], ['2025-12-15', '2026-01-31', null])
  A.equal(c.opened, '')
  // A season with no day in between: nothing is compared across it.
  const gap = [l[0], role('26', { Cycle: 'Summer 2026', 'Opened on': '2024-12-02' })]
  A.equal(R.seasons(house, [house, ...gap], ['Summer 2028', 'Summer 2027', 'Summer 2026'])[0].moved, null)
})
test('summer programs in Europe open in the fall before, and are compared with each other', () => {
  const l = [
    role('27 London', { Cycle: 'Summer 2027', 'Opened on': '2026-09-01', Deadline: '2026-11-30', Region: 'UK' }),
    role('26 London', { Cycle: 'Summer 2026', 'Opened on': '2025-09-03', Region: 'UK' }),
    role('27 New York', { Cycle: 'Summer 2027', 'Opened on': '2026-07-21' }), // still a late extra
  ]
  const [a, b] = R.seasons(house, [house, ...l], ['Summer 2027', 'Summer 2026'], 'Europe')
  A.deepEqual([a.opened, a.due, a.moved, b.opened], ['2026-09-01', '2026-11-30', 2, '2025-09-03'])
  A.equal(R.seasons(house, [house, ...l], ['Summer 2027'])[0].opened, '')
})
test('rows read back from a download change nothing, also notes of several lines', () => {
  const firm = { ...house, values: { ...house.values, Notes: '- One office only\n- No second try\n\nAsk again in spring.' } },
    read = (notes) => R.read(`Firm\tNotes\n${firm.values.Firm}\t${notes}\nMerrow Lane Partners\t'- New here`, [firm], '2026-12-24').rows
  A.equal(read("'- One office only - No second try Ask again in spring.")[0].state, 'same')
  const [r, other] = read("'- Two offices now")
  A.deepEqual([r.changes, r.values.Notes], [['Notes'], '- Two offices now'])
  A.equal(other.values.Notes, '- New here')
})
test('a fact leads back to the page it is from, through what it was worked out from', () => {
  const src = (quote) => ({ url: job(10007), quote, at: '2026-12-20', by: 'watcher' }),
    r = role('28', { Deadline: '2027-01-08', Location: 'New York, NY' }, { Deadline: src('Apply by January 8, 2027.'), Location: src('') }),
    all = [house, r],
    p = (x, n) => R.proof(x, n, all, '2026-12-24')
  A.deepEqual([p(r, 'Deadline').kind, p(r, 'Deadline').quote], ['stated', 'Apply by January 8, 2027.'])
  A.equal(p(r, 'Location').kind, 'page')
  A.equal(p(r, 'Region').kind, 'none', 'nothing is claimed for a value without a source')
  const next = p(house, 'Next deadline')
  A.equal(next.kind, 'worked')
  A.deepEqual([next.from[0].record.id, next.from[0].kind], ['28', 'stated'])
  const group = p(r, 'Firm group')
  A.deepEqual([group.value, group.kind, group.from[0].name], ['Elite boutique', 'worked', 'Firm type'])
})
test('every type of firm is in one group, and the groups stand in the order of the list', () => {
  const g = R.schema.firmGroups
  A.deepEqual(Object.keys(g).filter((k) => !R.schema.lists['Firm group'].includes(k)), [])
  for (const t of R.schema.lists['Firm type']) A.ok(Object.values(g).flat().filter((x) => x === t).length <= 1, t)
  A.equal(R.groupOf('Regional bank'), 'Middle market')
  A.deepEqual(R.groupsOf(['Private equity', 'Growth equity', 'Venture capital']), ['Private equity', 'Venture capital'], 'growth equity is with private equity, once')
  A.ok(R.rank(['a', 'b'], 'new') > R.rank(['a', 'b'], 'b'), 'a choice the page does not know yet comes last, not first')
  // Banks first and trading last, the same in both lists, so that neither way of grouping puts a type out of its place.
  A.deepEqual(R.schema.lists['Firm group'], ['Bulge bracket', 'Elite boutique', 'Middle market', 'Merchant bank', 'Private equity', 'Venture capital', 'Private credit', 'Growth equity or VC, to sort', 'Hedge fund', 'Asset and wealth management', 'Consulting, tax and audit', 'Other', 'Trading and quant'])
  A.deepEqual(R.schema.lists['Firm type'], R.schema.lists['Firm group'].flatMap((k) => g[k]))
})
test('a firm that does several things is in each of those groups, and its program where it is for', () => {
  const Groups = new Function('Rules', 'Query', 'Kit', `${src('../js/groups.js')};return Groups`)(R, Query, { today: () => '2026-12-24', show: (v) => v }),
    both = { ...house, values: { ...house.values, 'Firm type': 'Private equity; Private credit' } },
    l = [
      both,
      role('any', { 'Program name': 'Summer Analyst' }),
      role('name', { 'Program name': 'Private Credit Summer Analyst', Track: 'Private equity' }),
      role('part', { 'Program name': 'Summer Analyst', Division: 'Direct Lending' }),
      role('track', { 'Program name': 'Summer Analyst', Track: 'Private equity' }),
      role('else', { 'Program name': 'Summer Analyst', Track: 'Accounting' }),
    ],
    of = (type, by) => Object.fromEntries(Groups.make(type, by, l.filter((r) => r.type === type), l).map((g) => [g.key, g.rows.map((r) => r.id).join()])),
    find = (type, where) => Query.run(l, { type, where }).map((r) => r.id)
  A.deepEqual(of('firm', 'Firm group'), { 'Private equity': house.id, 'Private credit': house.id })
  A.deepEqual(of('program', 'Firm group'), { 'Private equity': 'any,track,else', 'Private credit': 'any,name,part,else' })
  A.deepEqual(find('firm', { 'Firm group': ['Private equity', 'Private credit'] }), [house.id], 'one record, however many of its groups are asked for')
  A.deepEqual(find('firm', { 'Firm type': ['Private credit'] }), [house.id])
  A.deepEqual(find('program', { 'Firm group': ['Private credit'] }).sort(), ['any', 'else', 'name', 'part'])
  for (const t in R.schema.forType) A.ok(R.schema.lists['Firm type'].includes(t) && R.schema.forType[t].tracks.every((x) => R.schema.lists.Track.includes(x)), t)
})
test('a firm is found by each season it recruits for', () => {
  const l = [role('a', {}), role('b', { Cycle: 'Full-time 2028' })]
  A.equal(R.worked(house, 'Recruiting for', [house, ...l], '2026-12-24').value, 'Summer 2028; Full-time 2028')
})
test('numbers written as text sort as numbers, and the same place by name', () => {
  const s = (id, School, rank) => ({ id, type: 'school', values: { School, 'Placement rank': rank } })
  const l = [s('4', 'Birch', ''), s('1', 'Oak', '10'), s('2', 'Elm', '9'), s('3', 'Ash', '')]
  A.deepEqual(Query.run(l, { type: 'school', where: {}, sort: 'Placement rank' }).map((r) => r.values.School), ['Elm', 'Oak', 'Ash', 'Birch'])
})

test('events that are over come after those ahead, whatever they are grouped by', () => {
  const Groups = new Function('Rules', 'Query', 'Kit', `${src('../js/groups.js')};return Groups`)(R, Query, { today: () => '2026-12-24', show: (v) => v }),
    e = (id, School, Date) => ({ id, type: 'event', values: { Event: id, School, Date, Ends: Date } }),
    l = [e('past', 'Ash', '2026-12-01'), e('next', 'Zinnia', '2027-01-10'), e('none', '', '2027-01-10')]
  A.deepEqual(Groups.make('event', 'School', l, l).map((g) => g.key), ['Zinnia', 'over', ''])
  A.deepEqual(Groups.make('event', 'Date', l, l).map((g) => g.key), ['2027-01', 'over'])
})

test('one event at several schools is one row, and says whose it is', () => {
  const ev = (id, School, Event, more = {}) => ({ id, type: 'event', values: { Event, School, Date: '2027-01-12', Firm: 'Bank A', Time: '4 PM to 5 PM', ...more } }),
    l = [
      ev('1', 'North', 'Bank A Resume Workshop'),
      ev('2', 'West', 'Bank A: Resume Workshop (virtual)', { Time: '2 PM to 3 PM MT' }),
      ev('3', 'South', 'Bank A Resume Workshop', { Time: '16:00-17:00 ET', Organizer: 'Bank A' }),
      ev('4', 'North', 'Bank A Resume Workshop', { Time: '7 PM to 8 PM' }), // another hour
      ev('5', 'South', 'Meet the Team, Part 1'),
      ev('6', 'North', 'Meet the Team, Part 2'),
      ev('7', 'North', 'Spring Career Fair', { Firm: '' }),
      ev('8', 'South', 'Spring Career Fair', { Firm: '' }), // no firm: each school has its own
      ev('9', 'North', 'National Pitch', { 'Who may attend': 'Students at any college' }),
      ev('10', 'North', 'Regional Final', { 'Who may attend': 'Students at some colleges', Colleges: 'North; East; South' }),
    ],
    ids = (o) => Query.run(l, { type: 'event', ...o }).map((r) => r.id).sort((a, b) => a - b).join(),
    says = (i) => {
      const x = Query.reach(l[i - 1], l)
      return x && `${x.say}: ${x.at.map((e) => e.name).join()}`
    }
  A.equal(ids({}), '3,4,5,6,7,8,9,10')
  A.equal(ids({ apart: true }), '1,2,3,4,5,6,7,8,9,10')
  A.equal(ids({ where: { School: ['West'] } }), '3') // found by any school that lists it
  A.equal(says(1), 'Multiple: North,South,West')
  A.equal(says(9), 'Open: North')
  A.equal(says(10), 'Multiple: North,East,South')
  for (const i of [4, 5, 6, 7, 8]) A.equal(says(i), null)
})
/* As the page did it before names were kept: every record in turn, by id or name first, then by the short name. */
const asked = (f, value, records) =>
  value
    ? records.find((r) => r.type === f.to && (r.id === value || R.fold(R.titleOf(r)) === R.fold(value))) ||
      records.find((r) => r.type === f.to && f.to !== 'program' && R.shortName(R.titleOf(r)) === R.shortName(value))
    : undefined
test('a name finds the record it always found', () => {
  const kinds = [...new Set(Object.values(R.T).flatMap((t) => t.fields.filter((f) => f.to).map((f) => f.to)))],
    said = [...new Set(SAMPLE.flatMap((r) => [r.id, r.id.toLowerCase(), ...Object.values(r.values).filter((v) => typeof v === 'string')]))],
    odd = ['', null, undefined, ' ', '&', 'constructor', '__proto__', 'Harborfield & Co', 'HARBORFIELD', 'Hárborfield Partners LLC'],
    firm = (id, Firm) => ({ id, type: 'firm', values: { Firm } }),
    twins = [firm('FRM-1', 'Alder & Co'), firm('FRM-2', 'Alder'), firm('FRM-3', 'alder and co'), firm('FRM-4', 'FRM-1'), firm('FRM-5', 'Birch Partners')]
  for (const records of [SAMPLE, [...SAMPLE].reverse(), twins, [...twins].reverse(), []])
    for (const to of [...kinds, 'constructor', '__proto__'])
      for (const v of [...said, ...odd, ...twins.map((r) => r.values.Firm), 'FRM-1', 'alder', 'Birch'])
        A.equal(R.refRecord({ to }, v, records), asked({ to }, v, records), `${to} ${v}`)
})
test('a record that is added, or a new list, is found by its name at once', () => {
  const f = { to: 'firm' },
    firm = (id, Firm) => ({ id, type: 'firm', values: { Firm } }),
    l = [firm('FRM-1', 'Alder')]
  A.equal(R.refRecord(f, 'Birch', l), undefined)
  l.push(firm('FRM-2', 'Birch'))
  A.equal(R.refRecord(f, 'Birch', l).id, 'FRM-2')
  A.equal(R.refRecord(f, 'Alder', [firm('FRM-3', 'Cedar'), l[1]]), undefined)
})
/* A list asks thousands of records the same few questions, so some answers are kept. Each must be what the same records give when
   nothing has been asked of them yet. */
test('what a list answers is never older than its records, the day or the stars', () => {
  const Kit = { today: () => day, isDay: (v) => /^\d{4}-\d\d-\d\d$/.test(v), between: (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) },
    Query = new Function('Rules', 'Kit', `${src('../js/query.js')};return Query`)(R, Kit)
  let day = '2026-12-24'
  const firm = (id, Firm, more) => ({ id, type: 'firm', values: { Firm, 'Firm type': 'Elite boutique', HQ: 'Boston', ...more } }),
    program = (id, Firm, more) => ({ id, type: 'program', values: { Firm, 'Program name': 'Summer Analyst 2028', Cycle: 'Summer 2028', Region: 'US', Status: 'Opened', Deadline: '2027-01-02', Location: 'Boston', ...more } }),
    asks = [
      { type: 'program' },
      { type: 'program', sort: 'Deadline' },
      { type: 'program', sort: 'Firm group', dir: -1 },
      { type: 'program', where: { 'Firm group': ['Elite boutique'] } },
      { type: 'program', where: { Firm: ['Alder and Co'] } },
      { type: 'program', where: { Location: ['Boston, MA'] } },
      { type: 'program', where: { 'Visa sponsorship': ['Yes'] } },
      { type: 'program', where: { 'Opened last year': ['any'] } },
      { type: 'program', where: { Deadline: ['next 14 days'] } },
      { type: 'program', q: 'summer bir' },
      { type: 'firm', where: { 'Next deadline': ['any'] }, sort: 'Next deadline' },
      { type: 'firm', where: { Programs: ['0'] } },
    ],
    said = (l, stars) => [...asks, { type: 'program', stars }].map((o) => Query.run(l, o).map((r) => r.id).join()),
    now = (l, stars = ['P2']) => {
      const got = said(l, stars)
      A.deepEqual(got, said(copy(l), stars))
      for (const o of asks) A.equal(Query.count(l, o), Query.run(l, o).length)
      return Object.fromEntries(['all', 'due', 'group', 'elite', 'alder', 'boston', 'visa', 'last', 'soon', 'words', 'next', 'none', 'star'].map((k, i) => [k, got[i]]))
    }
  const alder = firm('F1', 'Alder & Co', { 'Visa sponsorship stated': 'Yes' }),
    birch = firm('F2', 'Birch', { 'Firm type': 'Private equity' }),
    p1 = program('P1', 'Alder & Co'),
    p2 = program('P2', 'Birch', { Deadline: '2027-02-01' }),
    l = [alder, birch, p1, p2],
    was = now(l)
  A.deepEqual([was.all, was.elite, was.alder, was.visa, was.last, was.soon, was.words, was.none, was.star], ['P2,P1', 'P1', 'P1', 'P1', '', 'P1', 'P2', '', 'P2'])
  // One that changed is another record in another list.
  A.equal(now([alder, birch, { ...p1, values: { ...p1.values, 'Program name': 'Summer at Birch', Deadline: '2027-03-01' } }, p2]).words, 'P2,P1')
  // The firm they name: its type, what it says of visas, its name, and none at all.
  const other = now([firm('F1', 'Alder & Co', { 'Firm type': 'Private equity' }), birch, p1, p2])
  A.deepEqual([other.elite, other.visa], ['', ''])
  A.equal(now([firm('F1', 'Cedar'), birch, p1, p2]).elite, '')
  A.equal(now([birch, p1, p2]).elite, '')
  A.equal(now(l).elite, 'P1', 'the first list still says what it said')
  // Another record of the same firm, in a new list and in this one.
  const last = program('P0', 'Birch', { 'Program name': 'Summer Analyst 2027', Cycle: 'Summer 2027', 'Opened on': '2026-02-01', Status: 'Closed' })
  A.equal(now([...l, last]).last, 'P2')
  A.equal(now([alder, birch, p2]).none, 'F1')
  // The day and the stars are of no record.
  day = '2027-01-25'
  const later = now(l, ['P1'])
  A.deepEqual([later.soon, later.next, later.star, later.due], ['P2', 'F2', 'P1', 'P2,P1'])
})
test('a day is written the same, whichever was written before it', () => {
  const says = (window) =>
    new Function('window', 'document', 'matchMedia', 'addEventListener', `${src('../js/kit.js')};return Kit`)(window, { addEventListener() {}, documentElement: {} }, () => ({ matches: false, addEventListener() {} }), () => {})
  const w = {},
    K = says(w),
    plain = (iso, o) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', ...o }),
    shapes = [undefined, { month: 'short', day: 'numeric' }, { weekday: 'long', month: 'long', day: 'numeric' }, { month: 'long', year: 'numeric' }, { month: 'short', day: 'numeric', year: '2-digit' }]
  for (const day of ['2026-12-31', '2027-01-01', '2026-12-31', '2028-02-29', '2027-02-30', 'soon', ''])
    for (const o of [...shapes, ...shapes]) A.equal(K.show(day, o), plain(day, o))
})
/* As the page found a twin before anything was kept: every saved record read again for every question. */
const searched = (type, values, records) => {
  const { fold, linkKey, clubKey, titleOf, T } = R,
    words = (x) => new Set(fold(x).split(' ').filter((w) => w.length > 1 && !['the', 'and', 'of', 'at', 'for', 'program'].includes(w))),
    alike = (a, b) => {
      const x = words(a),
        y = words(b),
        both = [...x].filter((w) => y.has(w)).length
      return x.size && y.size ? both / (x.size + y.size - both) : 0
    },
    t = T[type],
    own = records.filter((r) => r.type === type && (!t.parent || fold(r.values[t.parent]) === fold(values[t.parent])))
  const key = values[t.link] && linkKey(values[t.link])
  const link = key && records.find((r) => r.type === type && r.values[t.link] && linkKey(r.values[t.link]) === key)
  if (link && (type === 'program' || type === 'material')) return { record: link, sure: true, why: 'It has the same link.' }
  const same = own.find((r) => t.same.every((n) => fold(r.values[n]) === fold(values[n])))
  if (same) return { record: same, sure: true, why: 'It has the same name.' }
  if (type === 'firm' || type === 'school') {
    const d = values['Website domain'] && records.find((r) => r.type === type && r.values['Website domain'] === values['Website domain'])
    if (d) return { record: d, sure: true, why: 'It has the same website.' }
  }
  const key2 = type === 'club' && clubKey(values),
    again = key2 && own.find((r) => clubKey(r.values) === key2)
  if (again) return { record: again, sure: false, why: 'It may be the same club under another name.' }
  const near = own
    .filter((r) => t.same.every((n) => n === t.title || fold(r.values[n]) === fold(values[n])))
    .map((r) => [alike(titleOf(r), values[t.title]), r])
    .sort((a, b) => b[0] - a[0])[0]
  return near && near[0] >= (type === 'question' ? 0.7 : 0.6)
    ? { record: near[1], sure: false, why: type === 'question' ? 'The wording is close.' : 'The names are close.' }
    : null
}
/* A record's values, and the other ways someone could write them. */
function written(type, values) {
  const t = R.T[type],
    out = [values, {}, copy(values)]
  for (const n of new Set([...t.same, t.parent, t.title, t.link, 'Website domain'].filter(Boolean))) {
    const v = values[n] || '',
      also = [v.toUpperCase(), v.replace(/e/g, 'é'), ` ${v} & Co`, `The ${v}`, `${v} Society`, '', undefined]
    if (/^http/.test(v)) also.push(`${v}/`, `${v}?utm_source=x`, `${v}?page=2`, `${v}#top`, v.replace('://', '://www.'), 'not a link')
    for (const w of also) out.push({ ...values, [n]: w }, { [n]: w }, { ...values, [n]: w, [t.link]: '' })
  }
  return out
}
function sameTwin(type, values, records) {
  const now = R.twin(type, values, records),
    was = searched(type, values, records),
    says = `${type} ${JSON.stringify(values)}`
  A.equal(now?.record, was?.record, says)
  A.deepEqual(now && [now.sure, now.why], was && [was.sure, was.why], says)
}
test('a twin is the one it always was, and of several the same one', () => {
  /* Every sample record again under another id, some with fields left out or written another way, so that several win. */
  const near = (r, i) => {
      const values = { ...r.values }
      if (i % 3 === 0) delete values[R.T[r.type].link]
      if (i % 4 === 0) delete values[R.T[r.type].parent]
      if (i % 5 === 0) delete values[R.T[r.type].title]
      values[R.T[r.type].title] &&= values[R.T[r.type].title].toUpperCase() + (i % 2 ? ' Club' : '')
      return { ...r, id: r.id + '-2', values }
    },
    twice = [...SAMPLE, ...SAMPLE.map(near)]
  let asked = 0
  for (const records of [SAMPLE, twice, [...twice].reverse(), []])
    for (const r of SAMPLE)
      for (const v of written(r.type, r.values)) {
        sameTwin(r.type, v, records)
        asked++
      }
  A.ok(asked > 10000, `${asked}`)
})
test('a twin that is added, or in a new list, is found at once', () => {
  const club = (id, Club) => ({ id, type: 'club', values: { School: 'Hollis University', Club } }),
    ask = { School: 'Hollis University', Club: 'Birch Fund' },
    l = [club('CLB-1', 'Alder Fund')]
  A.equal(R.twin('club', ask, l), null)
  l.push(club('CLB-2', 'Birch Fund'))
  A.equal(R.twin('club', ask, l).record.id, 'CLB-2')
  A.equal(R.twin('club', ask, [club('CLB-3', 'Cedar Fund'), l[0]]), null)
  A.equal(R.twin('club', ask, [club('CLB-4', 'Birch Fund'), l[0]]).record.id, 'CLB-4')
})
test('a name changed in the preview, which keeps its own records, is asked about as it is now', async () => {
  const preview = new Function(
      `const SCHEMA=${src('../../schema.json')};${src('../js/rules.js')};const window={},Kit={today:()=>'2026-12-24',between:(a,b)=>(Date.parse(b)-Date.parse(a))/864e5,plus:(iso,n)=>new Date(Date.parse(iso)+n*864e5).toISOString().slice(0,10),show:String,store:{get:()=>null,set(){}}};
       ${src('../preview/sample.js')};${src('../preview/store.js')};return {Rules,Data:window.PreviewData}`,
    )(),
    { Rules: P, Data } = preview,
    { records } = await Data.load(),
    firm = records.find((r) => r.type === 'firm')
  const add = async (form) => (await Data.add(P.items(form, records, 'AB', '2026-12-24T00:00:00Z'), { approve: true })).results[0]
  const named = (Firm) => ({ type: 'firm', values: { ...firm.values, Firm, 'Website domain': 'other.example' } })
  A.equal((await add(named(firm.values.Firm))).result, 'known')
  A.equal((await add({ record: firm.id, values: { Firm: 'Renamed Invented Firm' } })).result, 'saved')
  A.equal((await add(named('Renamed Invented Firm'))).record, firm.id)
})
