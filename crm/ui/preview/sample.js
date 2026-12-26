/* Invented records for the preview. No firm, university, club, program, link or date here is real.
   Dates are counted from today, so the preview never goes stale. Not part of the app. */
const SAMPLE = (() => {
  const d = (n) => Kit.plus(Kit.today(), n),
    stamp = (n, h = 9, m = 0) => new Date(Date.parse(d(n) + 'T00:00:00') + h * 36e5 + m * 6e4).toISOString()
  const records = [],
    add = (type, prefix, digits, rows, make) =>
      rows.forEach((x, i) =>
        records.push({
          id: prefix + String(i + 1).padStart(digits, '0'),
          type,
          values: Object.fromEntries(Object.entries(make(x)).filter(([, v]) => v)),
          from: {},
        }),
      )
  const web = {
    'Harborfield & Co': 'harborfield',
    'Calder Row Partners': 'calderrow',
    'Northgate Securities': 'northgate',
    'Ashcombe Capital': 'ashcombe',
    'Tarrant Street Advisors': 'tarrantstreet',
    'Pell River Capital': 'pellriver',
    'Merrow Lane Partners': 'merrowlane',
    'Stonevale Bank': 'stonevale',
    'Kestrel Point Capital': 'kestrelpoint',
    'Oakhurst Merchant Group': 'oakhurstmerchant',
    'Quayside Markets': 'quaysidemarkets',
    'Brackwater Partners': 'brackwater',
    'Lantern Hill Advisors': 'lanternhill',
    'Summit Ferry Asset Management': 'summitferry',
  }
  const F = Object.keys(web)
  add(
    'firm',
    'FRM-',
    3,
    [
      ['Elite boutique', 'New York', 1, 'Generalist', 'No', 'One office only'],
      ['Middle market bank', 'Chicago', 1, 'Healthcare', '', ''],
      ['Bulge bracket', 'New York', 1, 'Generalist', 'Yes', 'Several offices allowed'],
      ['Middle market bank', 'London', 0, '', '', ''],
      ['Elite boutique', 'Houston', 1, 'Technology', '', ''],
      ['Private equity', 'Boston', 0, 'Technology', 'Case by case', ''],
      ['Elite boutique', 'London', 1, 'Generalist', 'Yes', 'One office only'],
      ['Bulge bracket', 'Charlotte', 1, 'Generalist', 'Yes', 'Several offices allowed'],
      ['Private equity; Private credit', 'New York', 1, 'Generalist', 'No', ''],
      ['Regional bank', 'Minneapolis', 1, 'Generalist', '', 'Several offices allowed'],
      ['Bulge bracket', 'London', 1, 'Generalist', 'Yes', 'Several offices allowed'],
      ['Hedge fund', 'New York', 0, 'Generalist', '', ''],
      ['Elite boutique', 'San Francisco', 1, 'Technology', 'No', 'One office only'],
      ['Asset manager', 'Boston', 1, 'Generalist', 'Case by case', ''],
    ].map((x, i) => [F[i], ...x]),
    (x) => ({
      Firm: x[0],
      'Firm type': x[1],
      'Website domain': web[x[0]] + '.example',
      HQ: x[2],
      'Early careers page': x[3] && `https://${web[x[0]]}.example/students`,
      'Sector focus': x[4],
      'Visa sponsorship stated': x[5],
      'Office rule': x[6],
    }),
  )
  const pace = (R) => R.schema.lists['How fast to apply'],
    SEG = { 'Private equity': 'Private markets', 'Hedge fund': 'Hedge fund', 'Asset manager': 'Asset manager' }
  records.forEach((r, i) =>
    Object.assign(r.values, {
      Segment: SEG[r.values['Firm type']] || 'Investment bank',
      'How fast to apply': i % 5 === 3 ? '' : pace(Rules)[[1, 0, 1, 2, 3][i % 5]],
    }),
  )
  for (const r of records) for (const k in r.values) if (!r.values[k]) delete r.values[k]
  add(
    'school',
    'SCH-',
    3,
    [
      ['Hollis University', 'United States', 'Hollis', 'hollis', 'Semester', 'Private', 1, 'Handshake'],
      ['Westmark University', 'United States', 'Westmark', 'westmark', 'Quarter', 'Public', 1, ''],
      ['Carrow College', 'United States', 'Carrow', 'carrow', '', 'Private', 0, 'Handshake'],
      ['Larkin State University', 'United States', 'Larkin', 'larkinstate', 'Semester', 'Public', 0, ''],
      ['University of Eastmoor', 'United Kingdom', 'Eastmoor', 'eastmoor', 'Trimester', 'Public', 1, ''],
      ['Penhallow Institute', 'United States', 'Penhallow', 'penhallow', 'Semester', 'Private', 1, 'Handshake'],
      ['Northmere University', 'Canada', 'Northmere', 'northmere', 'Semester', 'Public', 1, '12twenty'],
      ['Aldergate College', 'United States', 'Aldergate', 'aldergate', 'Semester', 'Private', 1, 'Symplicity'],
    ],
    (x) => ({
      School: x[0],
      Country: x[1],
      City: x[2],
      'Website domain': x[3] + '.example',
      'Term system': x[4],
      'Public or private': x[5],
      'Career office page': x[6] && `https://careers.${x[3]}.example`,
      'Recruiting platform': x[7],
    }),
  )
  add(
    'club',
    'CLB-',
    4,
    [
      ['Hollis University', 'Hollis Finance Society', 'General finance', 'hollisfinance', '', '', '', '', '1998'],
      [
        'Hollis University',
        'Hollis Investment Fund',
        'Investing/Fund',
        'hollisfund',
        'Fall',
        'Application and interview',
        '',
        'Yes',
        '',
      ],
      [
        'Hollis University',
        'Women in Banking at Hollis',
        'IB',
        'wib-hollis',
        'Fall and spring',
        '',
        'Any year',
        'No',
        '2011',
      ],
      ['Westmark University', 'Westmark Banking Club', 'IB', 'westmarkbanking', '', 'Application', '', '', ''],
      ['Westmark University', 'Westmark Private Equity Group', 'PE/VC', 'westmarkpe', 'Fall', '', '', '', ''],
      ['Carrow College', 'Carrow Investment Group', 'Investing/Fund', '', '', '', '', 'Yes', ''],
      ['Carrow College', 'Carrow Street Society', 'IB', 'carrowstreet', 'Spring', 'Open to all', '', '', ''],
      [
        'Larkin State University',
        'Larkin Finance Association',
        'General finance',
        'larkinfinance',
        '',
        'Open to all',
        'Any year',
        'No',
        '',
      ],
      [
        'University of Eastmoor',
        'Eastmoor Trading Society',
        'Investing/Fund',
        'eastmoortrading',
        'Rolling',
        'Open to all',
        '',
        '',
        '2006',
      ],
      [
        'Penhallow Institute',
        'Penhallow Student Fund',
        'Investing/Fund',
        'penhallowfund',
        'Fall',
        'Application and interview',
        'First and second years',
        'Yes',
        '1987',
      ],
      [
        'Penhallow Institute',
        'Penhallow Banking Group',
        'IB',
        'penhallowbanking',
        'Fall',
        'Application',
        'First years',
        'No',
        '',
      ],
      [
        'Northmere University',
        'Northmere Capital Club',
        'General finance',
        'northmerecapital',
        'Fall and spring',
        'Open to all',
        'Any year',
        '',
        '',
      ],
      [
        'Aldergate College',
        'Aldergate Investment Club',
        'Investing/Fund',
        'aldergateinvest',
        'Fall and spring',
        'Application',
        '',
        'Yes',
        '2003',
      ],
      [
        'Aldergate College',
        'Aldergate Women in Finance',
        'General finance',
        'aldergatewif',
        'Spring',
        'Open to all',
        'Any year',
        'No',
        '2014',
      ],
    ],
    (x) => ({
      School: x[0],
      Club: x[1],
      Type: x[2],
      Website: x[3] && `https://${x[3]}.example`,
      'Takes new members': x[4],
      'How it selects': x[5],
      'Class years it recruits': x[6],
      'Runs a student investment fund?': x[7],
      'Year founded': x[8],
      Status: 'Active',
    }),
  )

  const U = records.filter((r) => r.type === 'school'),
    ST = ['Core target', 'Semi-target', 'Non-target']
  U.forEach((r, i) =>
    Object.assign(r.values, {
      Standing: ST[[0, 0, 2, 2, 1, 0, 1, 1][i % 8]],
      'Business school': i % 3 ? '' : r.values.School.split(' ')[0] + ' School of Business',
    }),
  )
  for (const r of U) for (const k in r.values) if (!r.values[k]) delete r.values[k]
  const u = (i) => U[i % U.length].values.School
  add(
    'event',
    'EVT-',
    4,
    [
      [0, 'Hollis Spring Finance Night', 'Career fair', 28, '', 'Open to all students'],
      [5, 'Penhallow Investment Banking Panel', 'Info session', 15, 2, 'Open to all students'],
      [1, 'Westmark Career Expo', 'Career fair', 41, '', 'Open to all students'],
      [5, 'Penhallow Student Fund applications close', 'Club application deadline', 22, '', 'Not stated'],
      [7, 'Coffee chats with Harborfield', 'Coffee chat', 19, 0, 'Club members'],
      [3, 'Larkin Finance Association kickoff', 'Club event', 26, '', 'Open to all students'],
      [4, 'Quayside Markets on campus', 'Firm interview day', 34, 10, 'Invited'],
      [0, 'Hollis Winter Resume Drop', 'Resume drop', -9, '', 'Open to all students'],
    ],
    (x) => ({
      Event: x[1],
      School: u(x[0]),
      Type: x[2],
      Date: d(x[3]),
      Firm: x[4] === '' ? '' : F[x[4]],
      'Who may attend': x[5],
      Status: x[3] < 0 ? 'Done' : 'Scheduled',
    }),
  )
  add(
    'search',
    'SRF-',
    4,
    [
      ['Alder Search', 'Private equity, on-cycle', 'New York, NY'],
      ['Birchline Partners', 'Hedge funds', 'New York, NY'],
      ['Cedar and Vale', 'Real estate', 'Chicago, IL'],
    ],
    (x) => ({ Headhunter: x[0], Focus: x[1], HQ: x[2], 'Recruits for': 'Private equity and credit funds', Website: 'https://example.com/' }),
  )
  add(
    'client',
    'HHC-',
    4,
    [
      [F[0], 'Alder Search', 'Current client list', '2026'],
      [F[1], 'Alder Search', 'Guide or press', '2022'],
      [F[0], 'Birchline Partners', 'Guide or press', '2022'],
      ['Sable Point Capital', 'Cedar and Vale', 'Logo only', '2026'],
    ],
    (x) => ({ Client: x[0], Headhunter: x[1], 'How we know': x[2], 'As of': x[3], 'Source page': 'https://example.com/clients' }),
  )
  add(
    'timing',
    'RTM-',
    4,
    [
      ['On-cycle began', 'January 5, 2026', '2026', 'On-cycle start', '2027 associates', ''],
      ['Wrote to first-year analysts', 'March 2022', '2022', 'Headhunters reach out', '2023 associates', 'Alder Search'],
      ['Wrote to first-year analysts', 'March 2022', '2022', 'Headhunters reach out', '2023 associates', 'Birchline Partners'],
    ],
    (x) => ({ 'What happened': x[0], When: x[1], Year: x[2], Kind: x[3], For: x[4], Headhunter: x[5], 'Source page': 'https://example.com/timing' }),
  )
  add(
    'headhunter',
    'HDH-',
    4,
    [
      ['Alder Search', 5, 'Panel', 24, 'Announced', 'Club website'],
      ['Alder Search', 0, 'Webinar', -30, 'Recap', 'Club newsletter'],
      ['Birchline Partners', 0, 'Coffee chats', 36, 'Promoted', 'Club newsletter'],
      ['Cedar and Vale', 1, 'Resume book', -52, 'Named', 'Search firm website'],
    ],
    (x) => ({
      'Search firm': x[0],
      School: u(x[1]),
      Format: x[2],
      Date: d(x[3]),
      'What the source shows': x[4],
      'Source type': x[5],
    }),
  )
  add(
    'calendar',
    'CAL-',
    4,
    [0, 1, 4, 5, 7].flatMap((i) => [
      [i, 'Winter break', -4 + (i % 3), 18 + (i % 4)],
      [i, 'Spring term starts', 20 + i, ''],
      [i, 'Spring break', 78 + i, 85 + i],
    ]),
    (x) => ({
      Item: x[1],
      School: u(x[0]),
      Starts: d(x[2]),
      Ends: x[3] === '' ? '' : d(x[3]),
      'Academic year': '2026 to 2027',
      'Applies to': 'All undergraduates',
    }),
  )
  /* Marks for the invented firms and universities, drawn here. In the app a record's picture comes from the server. */
  const SHAPES = [
      'M6 26 16 6l10 20z',
      'M7 7h18v18H7z',
      'M16 5a11 11 0 1 0 0 22 11 11 0 0 0 0-22',
      'M6 9h20v4H6zM6 19h20v4H6z',
      'M16 4 28 16 16 28 4 16z',
      'M7 25V7l9 11 9-11v18z',
      'M6 6h9v20H6zM18 14h8v12h-8z',
      'M6 16 16 6l10 10v10H6z',
    ],
    INKS = ['#14365c', '#0c6b4f', '#7a1f3d', '#1f5fae', '#3d2c6b', '#b2551a', '#20242b', '#0b7285']
  const logos = Object.fromEntries(
    records
      .filter((r) => ['firm', 'school'].includes(r.type))
      .concat(records.filter((r, i) => r.type === 'search' || (r.type === 'club' && i % 4 === 0)))
      .map((r, i) => [
        r.id,
        'data:image/svg+xml,' +
          encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path fill="${INKS[(i * 3) % 8]}" d="M0 0h32v32H0z"/><path fill="#fff" transform="translate(4.8 4.8) scale(.7)" d="${SHAPES[(i + (i >> 3) * 3) % 8]}"/></svg>`,
          ),
      ]),
  )

  // firm, name, cycle, region, status, deadline in days, opened days ago, type, place, review, visa
  const S = 'Summer 2028',
    sa = 'Summer analyst'
  add(
    'program',
    'PRG-',
    4,
    [
      [0, '2028 Summer Analyst, Investment Banking', S, 'US', 'Opened', 23, 2, sa, 'New York', 'Rolling', 'No'],
      [0, '2028 Summer Analyst, Restructuring', S, 'US', 'Expected', '', '', sa, 'New York', '', ''],
      [
        1,
        '2028 Investment Banking Summer Analyst, Healthcare',
        S,
        'US',
        'Opened',
        16,
        12,
        sa,
        'Chicago',
        'Fixed window',
        '',
      ],
      [2, '2028 Global Markets Summer Analyst', S, 'US', 'Opened', 3, 34, sa, 'New York', 'Fixed window', 'Yes'],
      [2, '2028 Investment Banking Summer Analyst', S, 'US', 'Opened', '', 6, sa, 'New York', 'Rolling', 'Yes'],
      [
        2,
        'Spring Insight Week',
        'Spring 2027',
        'UK',
        'Closed',
        -23,
        70,
        'Spring week or insight',
        'London',
        'Fixed window',
        '',
      ],
      [3, '2027 Summer Internship', 'Summer 2027', 'UK', 'Opened', 30, 20, sa, 'London', 'Rolling', ''],
      [4, '2028 Technology Banking Summer Analyst', S, 'US', 'Expected', '', '', sa, 'Houston', '', ''],
      [6, '2028 Advisory Summer Analyst', S, 'UK', 'Opened', 9, 15, sa, 'London', 'Rolling', 'Yes'],
      [
        6,
        'First Year Insight Program',
        'Early insight',
        'UK',
        'Opened',
        37,
        4,
        'Spring week or insight',
        'London',
        'Fixed window',
        'Yes',
      ],
      [
        7,
        '2028 Corporate and Investment Banking Summer Analyst',
        S,
        'US',
        'Opened',
        12,
        21,
        sa,
        'Charlotte, New York',
        'Rolling',
        'Yes',
      ],
      [7, '2028 Markets Summer Analyst', S, 'US', 'Opened', 12, 21, sa, 'Charlotte', 'Rolling', 'Yes'],
      [
        7,
        'Sophomore Leadership Program',
        S,
        'US',
        'Opened',
        44,
        1,
        'Sophomore program',
        'Charlotte',
        'Fixed window',
        '',
      ],
      [8, '2028 Private Equity Summer Analyst', S, 'US', 'Opened', 5, 26, sa, 'New York', 'Rolling', 'No'],
      [9, '2028 Investment Banking Summer Analyst', S, 'US', 'Opened', 51, 3, sa, 'Minneapolis', 'Rolling', ''],
      [10, '2028 Sales and Trading Summer Analyst', S, 'UK', 'Opened', 19, 9, sa, 'London', 'Rolling', 'Yes'],
      [10, '2028 Investment Banking Summer Analyst', S, 'UK', 'Opened', 19, 9, sa, 'London', 'Rolling', 'Yes'],
      [10, '2028 Investment Banking Summer Analyst, Americas', S, 'US', 'Expected', '', '', sa, 'New York', '', 'Yes'],
      [11, '2028 Research Summer Analyst', S, 'US', 'Estimated', '', '', sa, 'New York', '', ''],
      [12, '2028 Technology M&A Summer Analyst', S, 'US', 'Opened', 28, 0, sa, 'San Francisco', 'Rolling', 'No'],
      [13, '2028 Investment Summer Analyst', S, 'US', 'Opened', 33, 14, sa, 'Boston', 'Fixed window', 'Case by case'],
      [
        13,
        'Full-Time Analyst Program',
        'Full-time 2027',
        'US',
        'Closed',
        -11,
        80,
        'Full-time analyst',
        'Boston',
        'Fixed window',
        'Case by case',
      ],
      [
        2,
        'Diversity Summer Analyst Program',
        S,
        'US',
        'Closed',
        -4,
        60,
        'Diversity program',
        'New York',
        'Fixed window',
        'Yes',
      ],
      [
        10,
        'Spring Week',
        'Spring 2027',
        'UK',
        'Closed',
        -15,
        75,
        'Spring week or insight',
        'London',
        'Fixed window',
        '',
      ],
      [
        1,
        '2028 Investment Banking Summer Analyst, Industrials',
        S,
        'US',
        'Opened',
        16,
        12,
        sa,
        'Chicago',
        'Fixed window',
        '',
      ],
    ],
    (x) => ({
      Firm: F[x[0]],
      'Program name': x[1],
      Cycle: x[2],
      Region: x[3],
      Status: x[4],
      Deadline: x[5] === '' ? '' : d(x[5]),
      'Application link':
        x[4] === 'Opened' || x[4] === 'Closed'
          ? `https://jobs.${web[F[x[0]]]}.example/jobs/${44000 + F.indexOf(F[x[0]]) * 131 + x[1].length * 7 + (x[5] || 0)}`
          : '',
      'Program type': x[7],
      Location: x[8],
      'Opened on': x[6] === '' ? '' : d(-x[6]),
      'Review type': x[9],
      'Visa sponsorship': x[10],
    }),
  )

  /* What the tracker shows beside the dates. Every value is made up, and some are left out, as in life. */
  records
    .filter((r) => r.type === 'program')
    .forEach((r, i) => {
      const x = r.values,
        set = (n, l, skip) => {
          if (i % skip) x[n] = l[i % l.length]
        }
      set('Cover letter', ['Required', 'Optional', 'Not asked'], 4)
      set('Transcript', ['Optional', 'Required'], 3)
      set('Test provider', ['HireVue', 'Suited', 'SHL', 'Pymetrics'], 3)
      set('Graduating class', ['Dec 2028 to Jun 2029'], 5)
      if (x.Status === 'Opened' && Kit.between(x['Opened on'], Kit.today()) > 12)
        set('Latest stage', ['Online test', 'First round', 'Video interview', 'Superday'], 5)
      if (i % 4) x['Opened last year'] = Kit.plus(x['Opened on'] || d(20 + i), -365 + ((i * 5) % 17) - 8)
      if (x['Program type'] === 'Diversity program') x['Eligibility focus'] = 'Diversity program'
    })

  // question, answer, topic, type, difficulty, firm, round
  const T = 'Technical',
    B = 'Behavioral'
  add(
    'question',
    'QUE-',
    4,
    [
      [
        'Walk me through a DCF.',
        'Project unlevered free cash flow for five to ten years.\nEstimate a terminal value with a growth rate or an exit multiple.\nDiscount both at WACC to get enterprise value.\nSubtract net debt to reach equity value, then divide by diluted shares.',
        'DCF',
        T,
        'Easy',
        0,
        'First round',
      ],
      [
        'How does $10 of depreciation flow through the three statements at a 25% tax rate?',
        'Pre-tax income falls by $10 and net income by $7.50.\nOn the cash flow statement, add back $10, so cash rises by $2.50.\nOn the balance sheet, cash is up $2.50 and PP&E down $10. Retained earnings are down $7.50, so it balances.',
        'Accounting',
        T,
        'Medium',
        2,
        'First round',
      ],
      [
        'Why would two companies with the same growth trade at different EV/EBITDA multiples?',
        'Margins, capital intensity, risk and quality of earnings can all differ.\nThe one that turns more EBITDA into free cash flow usually earns the higher multiple.',
        'Valuation',
        T,
        'Medium',
        '',
        '',
      ],
      [
        'Walk me through a basic LBO.',
        'Set the purchase price and split it into debt and equity.\nProject cash flow and use it to pay down debt.\nAssume an exit multiple and year, then work out the equity left.\nCompare it with the equity put in for the IRR and multiple of money.',
        'LBO',
        T,
        'Medium',
        8,
        'Superday',
      ],
      [
        'What makes a good LBO candidate?',
        'Steady cash flow, modest capital needs, room to cut cost, a strong position in its market, and a clear way to exit.',
        'LBO',
        T,
        'Easy',
        8,
        'First round',
      ],
      [
        'A company with a P/E of 20 buys one with a P/E of 12 using only stock. Is it accretive?',
        'Yes, before any synergies or deal costs. The buyer pays 12 times earnings with stock the market values at 20 times, so earnings per share rise.',
        'M&A',
        T,
        'Medium',
        6,
        'Superday',
      ],
      [
        'Why do you subtract cash to get from equity value to enterprise value?',
        'Cash is not part of the operating business, and a buyer could use it to pay part of the price.',
        'Enterprise and equity value',
        T,
        'Easy',
        '',
        '',
      ],
      [
        'Tell me about a time you had to change a decision under pressure.',
        'Pick one real moment. Say what changed, what you did in the first hour, and what the result was. End with what you do differently now.',
        'Story and fit',
        B,
        'Medium',
        0,
        'Superday',
      ],
      ['Why investment banking, and why this firm?', '', 'Story and fit', 'Behavioral', 'Easy', 0, 'First round'],
      [
        'Pitch me a stock.',
        'Name the company and your view in one line. Give two reasons the market is wrong, what would prove it, a rough value, and the main risk.',
        'Markets and news',
        'Market',
        'Hard',
        11,
        'Superday',
      ],
      [
        'If interest rates rise, what happens to the price of a bond you already hold?',
        'It falls, because new bonds pay more. Longer maturities fall further.',
        'Capital markets',
        T,
        'Easy',
        10,
        'Phone screen',
      ],
      [
        'What happens to enterprise value if a company issues $100 of debt and holds the cash?',
        'Nothing changes. Debt and cash both rise by $100, so net debt is the same.',
        'Enterprise and equity value',
        T,
        'Medium',
        2,
        'Superday',
      ],
      [
        'When would you use precedent transactions over trading comparables?',
        'When you are valuing a sale of control. Precedents include the premium a buyer paid, and trading multiples do not.',
        'Valuation',
        T,
        'Medium',
        '',
        '',
      ],
      [
        'How do you calculate WACC?',
        'Weight the cost of equity and the after-tax cost of debt by their share of the capital structure at market value.',
        'DCF',
        T,
        'Easy',
        '',
        '',
      ],
      ['How many tennis balls fit in this room?', '', 'Brain teasers', 'Brain teaser', 'Medium', 10, 'First round'],
      [
        'What is the difference between a covenant-lite loan and one with maintenance covenants?',
        '',
        'Restructuring',
        T,
        'Hard',
        0,
        'Superday',
      ],
      [
        'What did you read about the markets this week?',
        'Choose one story. Say what happened, why it matters to clients, and what you would watch next.',
        'Markets and news',
        'Market',
        'Medium',
        2,
        'Phone screen',
      ],
      [
        'Which is the cheaper source of capital, debt or equity, and why?',
        'Debt, up to a point. Lenders are paid first and interest is tax-deductible. Too much debt raises the cost of both.',
        'Capital markets',
        T,
        'Easy',
        '',
        '',
      ],
    ],
    (x) => ({
      Question: x[0],
      'Good answer': x[1],
      Topic: x[2],
      'Question type': x[3],
      Difficulty: x[4],
      Firm: x[5] === '' ? '' : F[x[5]],
      Round: x[6],
      'Asked on': x[5] === '' ? '' : d(-20 - x[0].length),
    }),
  )
  add(
    'material',
    'MAT-',
    4,
    [
      [
        'Paper LBO in five minutes',
        'Guide',
        '',
        '',
        'A way to run a simple LBO by hand: price, debt, cash flow, exit, return.\nPractice until you can do it without a pen.',
        'LBO',
        '',
        '',
      ],
      [
        'Three statement links, drawn',
        'Guide',
        'https://prep.example/three-statements',
        '',
        'One page that shows how net income, cash and debt connect.',
        'Accounting',
        '',
        '',
      ],
      [
        'DCF practice set',
        'Practice set',
        '',
        'DCF practice set.xlsx',
        'Six short cases with answers on the second tab.',
        'DCF',
        '',
        '',
      ],
      [
        'Harborfield superday: what to expect',
        'Guide',
        '',
        '',
        'Four interviews of 30 minutes. Two technical, one on your story, one on markets.',
        'Applications',
        0,
        'Superday',
      ],
      [
        'Networking email template',
        'Template',
        '',
        'Networking email template.docx',
        'A short first email and one follow-up.',
        'Applications',
        '',
        '',
      ],
      [
        'How bond prices move',
        'Video',
        'https://prep.example/watch/bonds',
        '',
        'Eleven minutes on yield, price and duration.',
        'Capital markets',
        '',
        '',
      ],
      [
        'Northgate markets day notes',
        'Article',
        'https://northgate.example/students/markets-day',
        '',
        '',
        'Markets and news',
        2,
        '',
      ],
      ['Accretion and dilution worksheet', 'Practice set', '', 'Accretion and dilution.xlsx', '', 'M&A', '', ''],
    ],
    (x) => ({
      Title: x[0],
      Kind: x[1],
      Link: x[2],
      File: x[3],
      'What it covers': x[4],
      Topic: x[5],
      Firm: x[6] === '' ? '' : F[x[6]],
      Round: x[7],
    }),
  )

  const find = (type, words) =>
      records.find((r) => r.type === type && Object.values(r.values).join(' ').includes(words)),
    P = (firm, name) =>
      records.find((r) => r.type === 'program' && r.values.Firm === firm && r.values['Program name'].includes(name))
  for (const r of records.filter((r) => r.type === 'program' && r.values['Application link']))
    for (const n of ['Status', 'Deadline', 'Opened on'])
      if (r.values[n])
        r.from[n] = {
          url: r.values['Application link'],
          at: stamp(0, 7),
          by: 'watcher',
          quote:
            n === 'Deadline'
              ? `Applications close on ${Kit.show(r.values.Deadline, { month: 'long', day: 'numeric', year: 'numeric' })}.`
              : '',
        }
  let n = 0
  const act = (r, field, old, value, by, days, h, quote) => ({
    id: 'a' + ++n,
    at: stamp(-days, h, n % 50),
    by,
    record: r.id,
    label:
      r.type === 'program'
        ? `${r.values.Firm}, ${r.values['Program name']}`
        : Object.values(r.values)[r.type === 'club' ? 1 : 0],
    field,
    old,
    value,
    source: r.values['Application link'] || r.values.Website || r.values.Link || '',
    quote: quote || '',
  })
  const opened = records
    .filter((r) => r.type === 'program' && r.values.Status === 'Opened' && r.values['Opened on'] >= d(-10))
    .sort((a, b) => (a.values['Opened on'] < b.values['Opened on'] ? 1 : -1))
  const activity = [
    ...opened.map((r) => act(r, '', '', '', 'watcher', Kit.between(r.values['Opened on'], Kit.today()), 7)),
    act(
      P(F[2], 'Global Markets'),
      'Deadline',
      d(1),
      P(F[2], 'Global Markets').values.Deadline,
      'watcher',
      1,
      7,
      'We have extended the deadline.',
    ),
    act(P(F[2], 'Diversity'), 'Status', 'Opened', 'Closed', 'watcher', 4, 13),
    act(P(F[8], 'Private Equity'), 'Review type', '', 'Rolling', 'watcher', 5, 7),
    act(find('club', 'Penhallow Student Fund'), 'How it selects', '', 'Application and interview', 'AB', 2, 15),
    act(find('question', 'covenant-lite'), '', '', '', 'DK', 2, 11),
    act(find('material', 'Harborfield superday'), '', '', '', 'CS', 3, 16),
    act(P(F[13], 'Full-Time'), 'Status', 'Opened', 'Closed', 'watcher', 11, 7),
  ].sort((a, b) => (a.at < b.at ? 1 : -1))
  const wait = (x, i) => ({ id: 'q' + i, state: 'open', found: stamp(-(i % 3), 8, i), ...x })
  const pe = P(F[2], 'Investment Banking'),
    club = find('club', 'Carrow Investment Group'),
    pg = find('club', 'Westmark Private Equity'),
    re = P(F[0], 'Restructuring')
  const queue = [
    {
      kind: 'change',
      type: 'program',
      record: pe.id,
      column: 'Deadline',
      old: '',
      new: d(20),
      by: 'watcher',
      url: pe.values['Application link'],
      quote: `Please apply by ${Kit.show(d(20), { month: 'long', day: 'numeric' })}.`,
      why: 'Two pages of the firm give different days.',
    },
    {
      kind: 'change',
      type: 'program',
      record: pe.id,
      column: 'Deadline',
      old: '',
      new: d(27),
      by: 'AB',
      url: 'https://northgate.example/early-careers',
      quote: '',
      why: 'Two pages of the firm give different days.',
    },
    {
      kind: 'change',
      type: 'program',
      record: re.id,
      column: 'Status',
      old: 'Expected',
      new: 'Opened',
      by: 'watcher',
      url: 'https://jobs.harborfield.example/jobs/45210',
      quote: '2028 Analyst Opportunities, Restructuring and Special Situations',
      why: 'The title on the job board is close to this one, but not the same.',
    },
    {
      kind: 'change',
      type: 'club',
      record: club.id,
      column: 'Takes new members',
      old: '',
      new: 'Fall',
      by: 'DK',
      url: '',
      quote: '',
      why: 'No public page backs this up yet.',
    },
    {
      kind: 'change',
      type: 'club',
      record: pg.id,
      column: 'How it selects',
      old: '',
      new: 'Application and interview',
      by: 'AB',
      url: 'https://westmarkpe.example/join',
      quote: 'After the written application, finalists meet the committee.',
      why: 'Sent by a colleague.',
    },
    {
      kind: 'new',
      type: 'program',
      record: '',
      row: {
        Firm: F[4],
        'Program name': '2028 Energy Summer Analyst',
        Cycle: S,
        Region: 'US',
        Status: 'Opened',
        Deadline: d(41),
        'Application link': 'https://jobs.tarrantstreet.example/jobs/47719',
        'Program type': sa,
        Location: 'Houston',
      },
      by: 'watcher',
      url: 'https://jobs.tarrantstreet.example/jobs/47719',
      quote: '',
      why: 'It may be the Technology Banking program under a new name.',
    },
  ].map(wait)
  const sources = F.map((firm, i) => ({
    firm,
    name: `jobs.${web[firm]}.example`,
    read: i === 11 ? stamp(-3, 7) : new Date(Date.now() - (12 + i * 17) * 6e4).toISOString(),
    listed: records.filter((r) => r.type === 'program' && r.values.Firm === firm && r.values.Status === 'Opened')
      .length,
    problem: i === 11 ? 'The site asked us to stop for now. The next try is in four days.' : '',
  })).filter((_, i) => i !== 5)
  const openings = [
    { firm: F[0], record: re.id, on: d(9), url: 'https://harborfield.example/students' },
    { firm: F[4], record: P(F[4], 'Technology').id, on: d(13), url: 'https://tarrantstreet.example/students' },
    { firm: F[10], record: P(F[10], 'Americas').id, on: d(26), url: 'https://quaysidemarkets.example/students' },
  ]
  /* What "Check now" finds, and the page behind a pasted link. */
  const next = {
    type: 'program',
    values: {
      Firm: F[5],
      'Program name': '2028 Summer Analyst, Private Equity',
      Cycle: S,
      Region: 'US',
      Status: 'Opened',
      Deadline: d(37),
      'Application link': 'https://pellriver.example/jobs/5512099',
      'Program type': sa,
      Location: 'Boston',
      'Opened on': d(0),
      'Review type': 'Rolling',
    },
  }
  const nice = (x) => Kit.show(x, { month: 'long', day: 'numeric', year: 'numeric' })
  const pages = {
    'https://summitferry.example/jobs/5512098': `Summit Ferry Asset Management\n2028 Summer Analyst, Real Assets\nBoston, MA\nSummit Ferry is accepting applications for its 2028 Summer Analyst class.\nApplications close on ${nice(d(37))}. A cover letter is optional. Applications are read on a rolling basis.\nWe are unable to sponsor visas for this role.`,
  }
  const tries = [
    ['A job posting link', 'https://summitferry.example/jobs/5512098'],
    [
      'Questions from an interview',
      'Merrow Lane first round\n1. How do you value a company with no profits?\nLook at revenue multiples, a DCF with a long forecast, or what similar companies sold for.\n2. Walk me through a merger model.\n3. Tell me about a time you worked with a difficult teammate.\n4. Walk me through a DCF.',
    ],
    [
      'A guide',
      'Restructuring primer https://prep.example/restructuring-primer.pdf\nThe order creditors are paid in, and how Chapter 11 works.',
    ],
    [
      'A sentence',
      'Hollis Finance Society takes new members in the fall and spring, open to all. https://hollisfinance.example/join',
    ],
    [
      'Rows from a sheet',
      'University\tClub\tType\tWebsite\tTakes new members\nCarrow College\tCarrow Quant Club\tInvesting/Fund\thttps://carrowquant.example\tspring and fall\nWestmark University\tWestmark Banking Club\tIB\thttps://westmarkbanking.example\tFall\nLarkin State University\tLarkin Women in Finance\tGeneral finance\thttps://larkinwif.example\tSummer\nHollis University\tHollis Investment Fund\tInvesting/Fund\thttps://hollisfund.example\tFall',
    ],
  ]
  return {
    records,
    logos,
    activity,
    queue,
    sources,
    openings,
    next,
    pages,
    tries,
    stamp,
    checkedAt: new Date(Date.now() - 12 * 6e4).toISOString(),
  }
})()
