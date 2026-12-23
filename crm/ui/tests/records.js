/* Invented records. No firm, university, club, link or date here is real. */
const TODAY = '2026-12-23';
const SAMPLE = (() => {
  const out = [], add = (type, id, values) => out.push({ type, id, values: Object.fromEntries(Object.entries(values).filter(([, v]) => v)) });
  [['Harborfield & Co', 'Elite boutique', 'harborfield.example', 'New York', 'https://harborfield.example/students', 'Generalist', 'No', 'One office only'],
   ['Calder Row Partners', 'Middle market bank', 'calderrow.example', 'Chicago', 'https://calderrow.example/careers/campus', 'Healthcare', '', ''],
   ['Northgate Securities', 'Bulge bracket', 'northgate.example', 'New York', 'https://northgate.example/early-careers', 'Generalist', 'Yes', 'Several offices allowed'],
   ['Ashcombe Capital', 'Middle market bank', 'ashcombe.example', 'London', '', '', '', ''],
   ['Tarrant Street Advisors', 'Elite boutique', 'tarrantstreet.example', 'Houston', 'https://tarrantstreet.example/join', 'Technology', '', ''],
   ['Pell River Capital', 'Middle market bank', 'pellriver.example', 'Boston', '', 'Technology', 'Case by case', '']]
    .forEach((x, i) => add('firm', 'FRM-' + String(i + 1).padStart(3, '0'), { Firm: x[0], 'Firm type': x[1], 'Website domain': x[2], HQ: x[3], 'Early careers page': x[4], 'Sector focus': x[5], 'Visa sponsorship stated': x[6], 'Office rule': x[7] }));
  [['Hollis University', 'United States', 'Hollis', 'hollis.example', 'Semester', 'Private', 'https://careers.hollis.example', 'Handshake'],
   ['Westmark University', 'United States', 'Westmark', 'westmark.example', 'Quarter', 'Public', 'https://westmark.example/career-center', ''],
   ['Carrow College', 'United States', 'Carrow', 'carrow.example', '', 'Private', '', 'Handshake'],
   ['Larkin State University', 'United States', 'Larkin', 'larkinstate.example', 'Semester', 'Public', '', ''],
   ['University of Eastmoor', 'United Kingdom', 'Eastmoor', 'eastmoor.example', 'Trimester', 'Public', 'https://eastmoor.example/careers', '']]
    .forEach((x, i) => add('school', 'SCH-' + String(i + 1).padStart(3, '0'), { School: x[0], Country: x[1], City: x[2], 'Website domain': x[3], 'Term system': x[4], 'Public or private': x[5], 'Career office page': x[6], 'Recruiting platform': x[7] }));
  [['Hollis University', 'Hollis Finance Society', 'General finance', 'https://hollisfinance.example', '', '', '', '', '1998'],
   ['Hollis University', 'Hollis Investment Fund', 'Investing/Fund', 'https://hollisfund.example', 'Fall', 'Application and interview', '', 'Yes', ''],
   ['Hollis University', 'Women in Banking at Hollis', 'IB', 'https://wib-hollis.example', 'Fall and spring', '', 'Any year', 'No', '2011'],
   ['Westmark University', 'Westmark Banking Club', 'IB', 'https://westmarkbanking.example', '', 'Application', '', '', ''],
   ['Westmark University', 'Westmark Private Equity Group', 'PE/VC', 'https://westmarkpe.example', 'Fall', '', '', '', ''],
   ['Carrow College', 'Carrow Investment Group', 'Investing/Fund', '', '', '', '', 'Yes', ''],
   ['Carrow College', 'Carrow Street Society', 'IB', 'https://carrowstreet.example', 'Spring', 'Open to all', '', '', ''],
   ['Larkin State University', 'Larkin Finance Association', 'General finance', 'https://larkinfinance.example', '', 'Open to all', 'Any year', 'No', ''],
   ['University of Eastmoor', 'Eastmoor Trading Society', 'Investing/Fund', 'https://eastmoortrading.example', 'Rolling', 'Open to all', '', '', '2006']]
    .forEach((x, i) => add('club', 'CLB-' + String(i + 1).padStart(4, '0'), { School: x[0], Club: x[1], Type: x[2], Website: x[3], 'Takes new members': x[4], 'How it selects': x[5], 'Class years it recruits': x[6], 'Runs a student investment fund?': x[7], 'Year founded': x[8], Status: 'Active' }));
  [['Harborfield & Co', '2028 Summer Analyst, Investment Banking', 'Summer 2028', 'US', 'Opened', '2027-01-15', 'https://jobs.harborfield.example/jobs/448120', 'Summer analyst'],
   ['Harborfield & Co', '2028 Summer Analyst, Restructuring', 'Summer 2028', 'US', 'Expected', '', '', 'Summer analyst'],
   ['Calder Row Partners', '2028 Investment Banking Summer Analyst, Healthcare', 'Summer 2028', 'US', 'Opened', '2027-01-08', 'https://calderrow.example/jobs/20418', 'Summer analyst'],
   ['Northgate Securities', '2028 Global Markets Summer Analyst', 'Summer 2028', 'US', 'Opened', '2026-12-31', 'https://northgate.example/jobs/77120', 'Summer analyst'],
   ['Northgate Securities', '2028 Investment Banking Summer Analyst', 'Summer 2028', 'US', 'Opened', '', 'https://northgate.example/jobs/77121', 'Summer analyst'],
   ['Northgate Securities', 'Spring Insight Week', 'Spring 2027', 'UK', 'Closed', '2026-11-30', 'https://northgate.example/jobs/70402', 'Spring week or insight'],
   ['Ashcombe Capital', '2027 Summer Internship', 'Summer 2027', 'UK', 'Opened', '2027-01-22', 'https://ashcombe.example/jobs/11207', 'Summer analyst'],
   ['Tarrant Street Advisors', '2028 Technology Banking Summer Analyst', 'Summer 2028', 'US', 'Expected', '', '', 'Summer analyst']]
    .forEach((x, i) => add('program', 'PRG-' + String(i + 1).padStart(4, '0'), { Firm: x[0], 'Program name': x[1], Cycle: x[2], Region: x[3], Status: x[4], Deadline: x[5], 'Application link': x[6], 'Program type': x[7] }));
  return out;
})();

/* What the app on the Mac would read from these addresses. In the real app the daily check's page reader does this. */
const PAGES = {
  'https://pellriver.example/jobs/5512098': 'Pell River Capital\n2028 Summer Analyst, Private Equity\nBoston, MA\nPell River Capital is accepting applications for its 2028 Summer Analyst class.\nApplications close on January 29, 2027. A cover letter is optional. Applications are read on a rolling basis.\nWe are unable to sponsor visas for this role.',
};
const TRIES = [
  ['A posting link', 'https://pellriver.example/jobs/5512098'],
  ['A sentence', 'Hollis Finance Society takes new members in the fall and spring, open to all. https://hollisfinance.example/join'],
  ['Rows from a sheet', 'University\tClub\tType\tWebsite\tTakes new members\nCarrow College\tCarrow Quant Club\tInvesting/Fund\thttps://carrowquant.example\tspring and fall\nWestmark University\tWestmark Banking Club\tIB\thttps://westmarkbanking.example\tFall\nLarkin State University\tLarkin Women in Finance\tGeneral finance\thttps://larkinwif.example\tSummer\nHollis University\tHollis Investment Fund\tInvesting/Fund\thttps://hollisfund.example\tFall'],
  ['A closed program', 'Calder Row Partners healthcare summer analyst is closed https://calderrow.example/jobs/20418'],
];
