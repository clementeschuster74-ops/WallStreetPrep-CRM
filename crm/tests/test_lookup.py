"""python3 -B -m unittest discover -s crm/tests      Ask without Codex. Every firm, program and university here is invented."""
import datetime as dt
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
import lookup  # noqa: E402

TODAY = dt.date(2026, 12, 24)  # a Thursday


def record(id_, type_, **values):
    return dict(id=id_, type=type_, values={k.replace('_', ' '): v for k, v in values.items()})


def program(n, firm, name, status='Opened', deadline='', place='New York, NY', cycle='Summer 2028', **k):
    return record(f'PRG-{n:04}', 'program', Firm=firm, Program_name=name, Status=status, Deadline=deadline, Location=place, Cycle=cycle, Region='UK' if 'London' in place else 'US', **k)


RECORDS = [
    record('FRM-001', 'firm', Firm='Pell River Partners', Firm_type='Elite boutique', HQ='New York'),
    record('FRM-002', 'firm', Firm='Ares Vale', Firm_type='Hedge fund', HQ='Boston'),
    record('FRM-003', 'firm', Firm='Harrow Bank', Firm_type='Bulge bracket', HQ='London'),
    record('FRM-004', 'firm', Firm='Harrow Lane', Firm_type='Hedge fund'),
    program(1, 'Pell River Partners', 'Banking Analyst', deadline='2026-12-31', Track='Restructuring'),
    program(2, 'Pell River Partners', 'Advisory Analyst', deadline='2027-01-20', place='Chicago, IL; New York, NY'),
    program(3, 'Harrow Bank', 'Markets Analyst', deadline='', place='London, UK', Opened_on='2026-12-22'),
    program(4, 'Harrow Bank', 'Credit Analyst', status='Closed', deadline='2026-12-30'),
    program(5, 'Harrow Bank', 'Rates Analyst', status='Not known', deadline='2026-12-29', place=''),
    program(7, 'Harrow Bank', 'Tax Analyst', deadline='2026-12-23', place='Leeds'),  # still saved as open, a day after its deadline
    program(6, 'Ares Vale', 'Research Analyst', status='Expected', Opened_last_year='2026-01-05', Visa_sponsorship='No'),
    record('SCH-001', 'school', School='Lakeshore University', City='Boston', Business_school='Alder'),
    record('SCH-002', 'school', School='Chicago'),
    record('SCH-003', 'school', School='Miami Tech'),
    record('SCH-004', 'school', School='University of South Miami'),
    record('FRM-005', 'firm', Firm='Quill', HQ='Miami', Firm_type='Other'),
    record('FRM-006', 'firm', Firm='Quillon', HQ='Spring', Firm_type='Other'),
    record('CLB-0001', 'club', Club='Lakeshore Alpha Fund (LAF)', School='Lakeshore University', Type='Investing/Fund', Takes_new_members='Fall and spring'),
    record('CLB-0002', 'club', Club='Lakeshore Quant', School='Lakeshore University', Type='Quant/Trading'),
    record('EVT-0001', 'event', Event='Winter fair', School='Lakeshore University', Type='Career fair', Date='2027-01-08'),
    record('CAL-0001', 'calendar', Item='Fall exams', School='Lakeshore University', Starts='2026-12-10'),
    record('HIR-0001', 'hiring', What_it_shows='Hires made', School='Lakeshore University', Firm='Harrow Bank', Hires='12', Years='2025'),
    record('STP-0001', 'interview', Step='Superday', Firm='Harrow Bank'),
]
change = lambda record_, by='watcher', **k: dict(dict(id=record_, at='2026-12-22T15:00:00+00:00', by=by, record=record_, label='', undone=False), **k)
SEEN = dict(
    records=RECORDS, openings=[dict(firm='Ares Vale', on='2027-01-04', url='')],
    queue=[dict(kind='new', type='program', record='', label='Harrow Bank, Tax Analyst', column='', row=dict(Deadline='2027-01-02'))],
    activity=[change('PRG-0003'), change('PRG-0001', field='Deadline', old='', value='2026-12-31'), change('PRG-0004', field='Status', old='Opened', value='Closed'), change('PRG-0002', field='Pay', value='$1', undone=True), change('CLB-0001', by='XLSX'), change('PRG-0005', at='2026-12-01T00:00:00+00:00')])


class Asked(unittest.TestCase):
    def ask(self, question, about=None, before=()):
        return lookup.answer(SEEN, question, about, before, TODAY)

    def shows(self, question, *ids, says='', **k):
        got, no = self.ask(question, **k)
        self.assertEqual(no, '', question)
        self.assertEqual(got['records'], list(ids), question)
        self.assertIn(says, got['text'], question)
        return got

    def test_what_closes(self):
        got = self.shows('What closes in the next 14 days?', 'PRG-0001', says='1 open program closes in the next 14 days.')
        self.assertIn('1 more has a deadline then, but it is not known whether it is open', got['text'])  # PRG-0005; PRG-0004 is closed
        self.assertIn('1 open program has no deadline saved', got['text'])
        self.assertEqual(got['view'], dict(type='program', where={'Status': ['Opened'], 'Deadline': ['next 14 days']}, sort='Deadline'))
        for q in ('what is due by Jan 31', 'Deadlines in the next two months?', 'Which programs close between Dec 25 and Jan 20?', 'What closes after Dec 24?'):
            self.shows(q, 'PRG-0001', 'PRG-0002')
        self.shows('What closes in January at Pell River?', 'PRG-0002')
        self.assertNotIn('blank', self.shows('Which restructuring programs close in the next 14 days?', 'PRG-0001')['text'])  # only what closes then may fit too
        self.shows('Which restructuring programs close in January?', says='1 more has “Track” blank, so it may fit too')
        self.shows('What closes on Thursday?', says='No open programs close on Dec 24.')
        self.shows('What closes today?')
        self.shows('What closes in 2027?', 'PRG-0002')
        self.shows('Which open programs have no deadline?', 'PRG-0003')

    def test_what_opens_and_what_opened(self):
        self.assertIn('Ares Vale on Jan 4', self.shows('What opens in January?', 'PRG-0006', says='1 more program not open yet opened at that time last year')['text'])
        self.shows('When does Ares Vale open?', 'PRG-0006', says='Ares Vale on Jan 4')
        self.shows('What opened this week?', 'PRG-0003')

    def test_by_firm_city_season_and_kind(self):
        self.shows('Which open programs are in New York?', 'PRG-0001', 'PRG-0002')  # "are" is not Ares
        self.shows('And in London?', 'PRG-0003', before=['Which open programs are in New York?'])
        self.shows('Summer 2028 programs in Chicago', 'PRG-0002')
        self.shows('Which open programs are in Leeds?')
        self.shows('closed programs in Leeds', 'PRG-0007')
        self.shows('restructuring programs', 'PRG-0001', says='have “Track” blank, so they may fit too')
        self.shows('Which firms are hedge funds in Boston?', 'FRM-002', says='1 more has “HQ” blank')
        self.shows('Which bulge brackets have open programs?', 'FRM-003')
        self.shows('Do any programs sponsor visas?', says='4 more have “Visa sponsorship” blank')
        self.shows('programs that do not sponsor visas', 'PRG-0006')

    def test_a_firm_that_does_several_things(self):
        firm = record('FRM-009', 'firm', Firm='Tallow Park', Firm_type='Private equity; Private credit')
        own = [firm, program(90, 'Tallow Park', 'Summer Analyst'), program(91, 'Tallow Park', 'Private Credit Analyst', Track='Private equity'),
               program(92, 'Tallow Park', 'Analyst', Track='Private equity'), program(93, 'Tallow Park', 'Analyst', Division='Direct Lending')]
        saved = lookup.Saved(dict(SEEN, records=RECORDS + own), TODAY)
        held = lambda r: lookup.held(r, 'Firm type', saved)
        self.assertEqual([held(r) for r in own], ['Private equity; Private credit', 'Private equity; Private credit', 'Private credit', 'Private equity', 'Private credit'])
        for q, want in (('Which private equity firms do we have?', ['FRM-009']), ('Which private credit firms do we have?', ['FRM-009']), ('Which venture capital firms do we have?', []), ('Which growth equity firms do we have?', [])):
            got, no = lookup.answer(dict(SEEN, records=RECORDS + own), q, None, (), TODAY)
            self.assertEqual((no, got['records']), ('', want), q)
        growth = [*RECORDS, firm, record('FRM-010', 'firm', Firm='Wick Growth', Firm_type='Growth equity')]
        for q, want in (('Which private equity firms do we have?', ['FRM-009', 'FRM-010']), ('Which growth equity firms do we have?', ['FRM-010'])):  # growth equity is in the private equity group
            self.assertEqual(lookup.answer(dict(SEEN, records=growth), q, None, (), TODAY)[0]['records'], want, q)

    def test_whose_recruiting(self):
        where = lambda q: self.ask(q)[0]['view']['where'].get('Region')
        self.assertEqual(where('european programs'), ['UK', 'Europe'])
        self.assertEqual(where('north american programs'), ['US', 'Canada'])
        self.shows('canadian programs', says='No programs (Canada) are saved.')

    def test_how_people_put_it(self):
        self.shows('Has Pell River closed?', says='No closed programs at Pell River Partners are saved. 2 are open.')
        self.shows('Which Harrow Bank programs are closed?', 'PRG-0004', 'PRG-0007', says='2 closed programs at Harrow Bank are saved. 1 is open.')
        self.shows('What closed yesterday?', 'PRG-0007')
        self.shows('What closed this week?', 'PRG-0004', 'PRG-0007')
        self.shows('How many banks are there?', 'FRM-003', 'FRM-001', says='2 firms (banks)')
        self.shows('hedge funds', 'FRM-002', 'FRM-004')
        self.shows('The next deadline at Pell River', 'PRG-0001', 'PRG-0002', says='The first closes on Dec 31')
        for q in ('Is Pell River hiring?', 'Has Pell River opened yet?'):
            self.shows(q, 'PRG-0001', 'PRG-0002', says='2 open programs at Pell River Partners')
        self.shows('When did Harrow Bank open?', 'PRG-0003', says='on Dec 22')
        self.shows('What opens next?', 'PRG-0006', says='Ares Vale on Jan 4')
        self.shows("Which programs haven't opened?", 'PRG-0006')
        self.shows('31 December deadlines', 'PRG-0001')
        self.shows('new programs', 'PRG-0003')
        self.shows('Which banks are still open for summer 2028 in London?', 'FRM-003', says='have an open program'.replace('have', 'has'))
        self.shows('When are exams at Lakeshore?', 'CAL-0001', says='[Fall exams](#CAL-0001): Dec 10')

    def test_what_follows_from_the_last_answer(self):
        first = ['Programs at Pell River']
        for q in ('which close in January', 'which of those close in January', 'When do they close in January?'):
            self.shows(q, 'PRG-0002', before=first)
        self.shows('Which programs close this month?', 'PRG-0001', before=['Programs at Harrow Bank'])  # a whole question stands alone
        self.shows('which ones recruit in the fall', 'CLB-0001', before=['Which clubs are at Lakeshore?'])
        for q, ids in {'Show me open programs at Pell River and their deadlines': ['PRG-0001', 'PRG-0002'], 'Which programs at Pell River are open and when do they close?': ['PRG-0001', 'PRG-0002'], 'Just opened programs': ['PRG-0003'], 'What is closing this month, and which of them are in Chicago?': [], 'just opened': ['PRG-0003'],
                       'Which firms have open programs and when are they due?': ['FRM-001'], 'Which of the bulge brackets are open?': ['PRG-0003'], 'What about Pell River, and open ones?': ['PRG-0001', 'PRG-0002']}.items():
            self.shows(q, *ids, before=['Closed programs at Harrow Bank' if 'What about' not in q else 'Programs at Harrow Bank'])
        for q in ('and?', 'or', 'just', 'only', 'them', 'it?', 'what about', 'how about', 'which', '?', 'which one'):
            for before in ([], first):
                self.assertTrue(self.ask(q, before=before)[1], q)
        self.assertIn('does not follow', self.ask('When does it close?')[1])
        self.assertIn('Miami Tech or', self.ask('clubs at Miami')[1])

    def test_internships_and_full_time_jobs_are_told_apart(self):
        rows = [*RECORDS, record('FRM-020', 'firm', Firm='J.R. Tarn', Firm_type='Hedge fund', HQ='Boston'), record('FRM-021', 'firm', Firm='DC Partners', Firm_type='Other'),
                program(20, 'J.R. Tarn', 'Summer Analyst', place='Washington, DC'), program(21, 'J.R. Tarn', 'Analyst', cycle='Full-time 2028'), program(22, 'DC Partners', 'Summer Analyst'),
                program(23, 'J.R. Tarn', 'Spring Analyst', status='Expected', cycle='Spring 2029', Program_type='Off-cycle'), program(24, 'J.R. Tarn', 'Insight Day', status='Expected', cycle='Early insight 2029'), program(25, 'J.R. Tarn', 'Analyst II', status='Expected', cycle='Full-time 2029')]

        def shows(question, *ids, says='', before=()):
            got, no = lookup.answer(dict(SEEN, records=rows), question, None, before, TODAY)
            self.assertEqual((no, sorted(got['records'])), ('', sorted(ids)), question)
            self.assertIn(says, got['text'], question)
            return got['text']
        for q in ('Which hedge fund internships are open?', 'What hedge fund internships are open?'):  # "in" is not the start of "internships"
            shows(q, 'PRG-0020')
        shows('Which hedge funds are open?', 'FRM-020', says='has an open program')
        shows('and full-time?', 'PRG-0021', 'PRG-0025', before=['Summer 2028 internships at J.R. Tarn'])  # the summer season does not stay
        shows('and full-time 2028?', 'PRG-0021', before=['Internships at J.R. Tarn'])
        shows('and in Boston?', before=['Summer 2028 internships at J.R. Tarn'], says='Summer 2028')
        self.assertTrue(shows('open programs at J.R. Tarn', 'PRG-0020', 'PRG-0021').startswith('2 open programs at J.R. Tarn are saved: 1 internship and 1 full-time job.'))
        self.assertIn('expected but not open yet: 2 internships, 1 discovery program and 1 full-time job.', shows('What opens in January?', 'PRG-0006'))
        shows('discovery programs', 'PRG-0024')
        shows('Which internships are in DC?', 'PRG-0020')
        shows('internships at DC', 'PRG-0022')
        shows('internships in Chicago or DC', 'PRG-0002', 'PRG-0020')
        shows('What opens at J.R. Tarn?', 'PRG-0023', 'PRG-0024', 'PRG-0025', says='2 are open already: 1 internship and 1 full-time job.')
        shows('and which hedge funds have open full-time jobs?', 'FRM-020', before=['Which hedge funds have open Summer 2028 internships?'])
        saint = [*RECORDS, record('FRM-030', 'firm', Firm='St. Orme Park', Firm_type='Other'), program(30, 'St. Orme Park', 'Summer Analyst'), program(31, 'St. Orme Park', 'Analyst', cycle='Full-time 2028')]
        self.assertIn('at St. Orme Park are saved: 1 internship and 1 full-time job.', lookup.answer(dict(SEEN, records=saint), 'open programs at St. Orme Park', None, (), TODAY)[0]['text'])

    def test_universities(self):
        self.shows('Which clubs are at Lakeshore?', 'CLB-0001', 'CLB-0002')
        self.shows('quant clubs in Boston', 'CLB-0002')
        self.shows('Which clubs take new members in the fall?', 'CLB-0001')
        self.shows('Which clubs take new members in the spring?', 'CLB-0001')  # Quillon is in the town of Spring
        self.shows('When are exams at Alder?', 'CAL-0001')
        self.shows('Which firms hire from Lakeshore University?', 'HIR-0001', says='Harrow Bank (12 hires, 2025)')
        self.shows('Which firms hire from Chicago?', says='Nothing is saved about hiring for Chicago')  # a university here, a city for programs
        self.shows('Which campus events are in the next 30 days?', 'EVT-0001')

    def test_one_record(self):
        self.shows('What does Pell River have?', 'PRG-0001', 'PRG-0002', says='the next deadline is Dec 31')
        self.shows('Tell me about Lakeshore Alpha Fund', 'CLB-0001', says='**Type**: Investing/Fund')
        self.shows('Summarize this program', 'PRG-0004', about='PRG-0004')
        self.shows('What is still blank here?', 'PRG-0001', about='PRG-0001', says='Opened on')
        self.shows('What is open here now?', 'PRG-0001', 'PRG-0002', about='FRM-001')
        self.shows('Which clubs are saved here?', 'CLB-0001', 'CLB-0002', about='SCH-001')
        for about in ('FRM-003', 'PRG-0003'):
            self.shows('What has this firm asked in interviews?', about=about, says='No questions at Harrow Bank are saved')

    def test_changes_and_updates(self):
        got = self.shows('What changed this week?', 'PRG-0001', 'PRG-0004', 'PRG-0003', says='1 program added, 1 program closed and 1 deadline saved or moved in the last 7 days.')
        self.assertIn('[Pell River Partners, Banking Analyst](#PRG-0001): Dec 31', got['text'])
        self.assertIn('1 record was also loaded from the workbooks', got['text'])
        self.shows('What changed at Harrow Bank since Dec 20?', 'PRG-0004', 'PRG-0003')
        for q in ('What waits in Updates?', 'What is waiting in Updates?'):
            self.shows(q, says='1 find waits in Updates: 1 new program. The first to close:\n\n- Harrow Bank, Tax Analyst, Jan 2')

    def test_it_never_guesses(self):
        for q, why in {
            'What is the best firm for me?': '“best”', 'Which programs are not in New York?': 'not for what it is not', 'programs at Harrow': 'Harrow Bank or Harrow Lane', 'Which programs are in Texas?': 'a city instead of a state',
            'What closes on February 30?': 'does not exist', 'Which clubs close this week?': '“close”', 'new clubs': '“new”', 'Which programs pay the most?': '“pay”', 'Should I apply to Harrow Bank?': '“should”', 'Which programs opened before the crash?': '“before”', 'x ' * 200: 'longer',
        }.items():
            got, no = self.ask(q)
            self.assertIsNone(got, q)
            self.assertIn(why, no, q)

        self.assertIn('name what you mean', self.ask('What is open here?', 'CLB-0001')[1])

    def test_what_it_offers_it_can_answer(self):
        offered = {*lookup.EXAMPLES, *lookup.nearest('best clubs in New York')}
        for q in [*offered, 'What closes in the next 7 days?', 'What does Harrow Bank have?', 'Tell me about Lakeshore University', 'Harrow Bank programs', 'Hello, how are you?', 'Which firms still need interview questions?']:
            got, no = self.ask(q)
            self.assertEqual(no, '', q)
            offered |= set(got['next'])
        for q in offered:
            self.assertEqual(self.ask(q, 'FRM-001')[1], '', q)


if __name__ == '__main__':
    unittest.main()
