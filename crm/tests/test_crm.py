"""python3 -B -m unittest discover -s crm/tests      no network; every firm, program and question here is invented"""
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
import boards  # noqa: E402
import server  # noqa: E402
import watch  # noqa: E402
from intake import Refused  # noqa: E402
from store import PUBLIC, SOURCES, Store, load  # noqa: E402

A = {'id': 'a', 'firm': 'Pell River', 'type': 'Elite boutique', 'careers': 'https://pell.example/careers', 'provider': 'greenhouse'}
B = {**A, 'id': 'b'}
T = '2027-01-{:02d}T{:02d}:00:00+00:00'


def row(n=1, title='2028 Investment Banking Summer Analyst', **k):
    return dict(dict(title=title, link=f'https://pell.example/jobs/100{n}', place='New York, NY', region='US', cycle='Summer 2028', kind='Summer analyst', opened='', due=''), **k)


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.data, self.private = Path(tmp.name) / 'data', Path(tmp.name) / 'private'
        self.at = T.format(1, 0)
        self.store = Store(self.data, self.private, clock=lambda: self.at)

    def run_(self, at, *, sources=(A,), **answers):
        """One run. An answer is a list of rows, or words saying why the board could not be read."""
        self.at = at
        read = lambda s, seen, sites, now: (None, answers[s['id']]) if isinstance(answers[s['id']], str) else ([dict(r) for r in answers[s['id']]], '')
        return watch.run(list(sources), read, self.data, at, 0)

    def programs(self):
        return [r for r in self.store.view()['records'] if r['type'] == 'program']


class Watching(Base):
    def test_first_look_is_not_a_drop_and_the_next_new_one_is(self):
        self.run_(T.format(1, 0), a=[row(1)])
        self.assertEqual(self.store.view()['drops'], [])
        self.run_(T.format(1, 6), a=[row(1), row(2, '2028 Restructuring Summer Analyst', due='2027-02-01')])
        d = self.store.view()['drops']
        self.assertEqual([(x['what'], x['title'], x['due']) for x in d], [('opened', '2028 Restructuring Summer Analyst', '2027-02-01')])

    def test_a_quiet_run_writes_no_change(self):
        self.run_(T.format(1, 0), a=[row(1)])
        before = (self.data / PUBLIC).read_bytes()
        self.run_(T.format(1, 6), a=[row(1)])
        self.assertEqual((self.data / PUBLIC).read_bytes(), before)

    def test_closed_takes_two_looks_and_a_comeback_reopens(self):
        self.run_(T.format(1, 0), a=[row(1), row(2, 'Other 2028 Summer Analyst')])
        self.run_(T.format(1, 6), a=[row(2, 'Other 2028 Summer Analyst')])
        self.assertEqual(self.programs()[0]['values']['Status'], 'Opened')
        self.run_(T.format(1, 12), a=[row(2, 'Other 2028 Summer Analyst')])
        self.assertEqual(self.programs()[0]['values']['Status'], 'Closed')
        self.run_(T.format(1, 18), a=[row(1), row(2, 'Other 2028 Summer Analyst')])
        self.assertEqual(self.programs()[0]['values']['Status'], 'Opened')
        self.assertEqual([x['what'] for x in self.store.view()['drops']], ['opened again', 'closed'])

    def test_a_board_that_fails_or_goes_blank_closes_nothing(self):
        self.run_(T.format(1, 0), a=[row(1)])
        for h, answer in ((3, 'showed a bot check'), (6, []), (9, [])):
            self.at = T.format(1, h)
            state = load(self.data, SOURCES)
            state['sources']['a']['next'] = 0
            (self.data / SOURCES).write_text(json.dumps(state))
            self.run_(self.at, a=answer)
            self.assertEqual(self.programs()[0]['values']['Status'], 'Opened', h)

    def test_a_board_that_refuses_is_left_alone_longer_each_time(self):
        self.run_(T.format(1, 0), a='showed a bot check')
        self.assertEqual(self.run_(T.format(1, 2), a=[row(1)])['due'], 0)
        self.assertEqual(self.run_(T.format(1, 4), a='showed a bot check')['due'], 1)
        self.assertEqual(self.run_(T.format(1, 8), a=[row(1)])['due'], 0)
        self.assertEqual(self.run_(T.format(1, 11), a=[row(1)])['new'], 1)

    def test_one_program_with_two_offices_stays_open_until_both_close(self):
        two = [row(1), row(2, place='Chicago, IL', due='2027-01-20')]
        self.run_(T.format(1, 0), a=two)
        p, = self.programs()
        self.assertEqual((p['values']['Location'], p['values']['Deadline'], len(p['postings'])), ('Chicago, IL; New York, NY', '2027-01-20', 2) if p['values']['Location'].startswith('C') else ('New York, NY; Chicago, IL', '2027-01-20', 2))
        self.run_(T.format(1, 6), a=two[:1])
        self.run_(T.format(1, 12), a=two[:1])
        self.assertEqual(self.programs()[0]['values']['Status'], 'Opened')
        self.assertEqual(self.programs()[0]['values']['Location'], 'New York, NY')

    def test_the_same_posting_on_two_boards_is_one(self):
        self.run_(T.format(1, 0), sources=(A, B), a=[row(1)], b=[row(9, place='New York, New York, United States')])
        self.assertEqual(len(self.programs()[0]['postings']), 1)
        self.run_(T.format(1, 6), sources=(A, B), a=[], b=[row(9, place='New York, New York, United States')])
        self.assertEqual(self.programs()[0]['values']['Status'], 'Opened')

    def test_a_passed_deadline_closes_it(self):
        self.run_(T.format(1, 0), a=[row(1, due='2027-01-10')])
        self.run_(T.format(11, 0), a=[row(1, due='2027-01-10')])
        self.assertEqual(self.programs()[0]['values']['Status'], 'Closed')

    def test_a_moved_deadline_keeps_the_old_value(self):
        self.run_(T.format(1, 0), a=[row(1, due='2027-01-10')])
        self.run_(T.format(2, 0), a=[row(1, due='2027-01-20')])
        x = self.store.view()['activity'][0]
        self.assertEqual((x['field'], x['old'], x['value'], x['by']), ('Deadline', '2027-01-10', '2027-01-20', 'watcher'))

    def test_no_country_means_a_person_decides_and_abroad_is_left_out(self):
        self.run_(T.format(1, 0), a=[row(1, region='', place=''), row(2, 'London 2028 Summer Analyst', region='abroad')])
        v = self.store.view()
        self.assertEqual((len(self.programs()), len(v['queue'])), (0, 1))

    def test_leads_wait_and_a_board_that_answers_later_settles_them(self):
        self.run_(T.format(1, 0), a='showed a bot check')
        lead = dict(firm='Pell River', title='2028 Investment Banking Summer Analyst', place='New York, NY', link='https://pell.example/jobs/1001', deadline='2027-01-15', quote='End date')
        said = watch.leads([lead, dict(lead, title='2028 Summer Analyst - Toronto', place='', link='https://pell.example/jobs/5'), dict(lead, firm='Nobody')], self.data, T.format(1, 1))
        self.assertEqual([w for _, w in said], ['waiting for review', 'not in the US or UK', 'its firm is not on the list'])
        self.assertEqual((len(self.programs()), len(self.store.view()['queue'])), (0, 1))
        self.run_(T.format(1, 6), a=[row(1)])
        self.assertEqual((len(self.programs()), len(self.store.view()['queue'])), (1, 0))

    def test_an_approved_lead_and_the_board_make_one_program(self):
        self.run_(T.format(1, 0), a='showed a bot check')
        watch.leads([dict(firm='Pell River', title='2028 Investment Banking Summer Analyst', place='New York, NY', link='https://pell.example/jobs/1001', deadline='2027-01-15')], self.data, T.format(1, 1))
        self.store.decide(self.store.view()['queue'][0]['id'], 'approved')
        self.assertEqual(len(self.programs()), 1)
        self.run_(T.format(1, 6), a=[row(1)])
        p, = self.programs()
        self.assertEqual((p['id'], p['values']['Deadline']), ('PRG-0001', '2027-01-15'))


class Rules(unittest.TestCase):
    def test_titles(self):
        for title, want in {
            '2028 Summer Analyst - Boston Technology': 'Summer 2028', 'Banking - Investment Banking, Summer Analyst, San Francisco Technology - US, 2028': 'Summer 2028',
            'Campus Recruiting – 2028 Investment Banking Summer Analyst – Chicago, IL': 'Summer 2028', '2027 Technology Intern': None, '2028 Technology Summer Analyst': None,
            '2027 Investment Banking Summer Associate Program': None, 'July 2027 - M&A Internship - Generalist team': None, 'Investment Banking Summer Analyst': None,
            '2028 IB Summer Analyst (for class of 2029)': 'Summer 2028', '2027 Full Time Analyst - Governance': 'Full-time 2027', 'Sophomore Insight Series': 'Early insight',
        }.items():
            got = boards.program(title)
            self.assertEqual(got and got[0], want, title)
        self.assertIsNone(boards.program('2028 Quantitative Research Summer Intern'))
        self.assertEqual(boards.program('2028 Research Summer Intern', bank=False)[0], 'Summer 2028')

    def test_places(self):
        for place, title, want in [('New York, NY', '', 'US'), ('Toronto, ON', '', 'abroad'), ('', '2028 Summer Analyst Program – Toronto', 'abroad'), ('London, UK; New York, NY', '', 'US'), ('London, United Kingdom', '', 'UK'),
                                   ('Frankfurt, DE', '', 'abroad'), ('2 Locations', '2028 Summer Analyst', ''), ('Dublin, CA', '', 'US')]:
            self.assertEqual(boards.where(place, title)[0], want, (place, title))

    def test_robots(self):
        tal = 'User-agent: *\nDisallow: /*/ats/\nCrawl-delay: 10\n\nUser-agent: Bytespider\nUser-agent: ClaudeBot\nDisallow: /\n'
        self.assertTrue(boards.allowed(boards.rules(tal, 'recruiting-watcher')[0], '/jobs'))
        self.assertFalse(boards.allowed(boards.rules(tal, 'claudebot')[0], '/jobs'))
        eight = 'User-agent: *\nDisallow: /\nAllow: /$\nAllow: /api/apply\n'
        self.assertEqual([boards.allowed(boards.rules(eight, 'x')[0], p) for p in ('/', '/api/apply/v2', '/admin')], [True, True, False])
        sites = boards.Sites(fetch=lambda host: tal, sleep=lambda s: None)
        self.assertRaises(boards.Blocked, sites.turn, 'https://x.tal.net/feed')


class People(Base):
    def setUp(self):
        super().setUp()
        self.run_(T.format(1, 0), a=[row(1)])
        self.at = T.format(2, 0)

    def item(self, type_, values, **k):
        return dict(dict(id=f'n{abs(hash(json.dumps(values)))}', kind='new', type=type_, values=values, source='', by='AB', at=self.at), **k)

    def test_a_question_and_a_guide_take_one_step(self):
        q = self.item('question', {'Question': 'Walk me through a DCF.', 'Good answer': 'Line one.\n\nLine two.', 'Topic': 'dcf', 'Firm': 'Pell River', 'Program': 'PRG-0001'})
        m = self.item('material', {'Title': 'DCF guide', 'Kind': 'Guide', 'What it covers': 'The five steps.'})
        self.assertEqual([x['result'] for x in self.store.add([q, m], approve=True)], ['saved', 'saved'])
        got = {r['type']: r['values'] for r in self.store.view()['records']}
        self.assertEqual((got['question']['Good answer'], got['question']['Topic']), ('Line one.\n\nLine two.', 'DCF'))

    def test_what_is_missing_is_said_and_nothing_is_lost(self):
        said = self.store.add([self.item('material', {'Title': 'Empty', 'Kind': 'Guide'}), self.item('question', {'Question': 'Why us?', 'Firm': 'Nobody Partners'})], approve=True)
        self.assertEqual({x['result'] for x in said}, {'waiting'})
        self.assertEqual(len(self.store.view()['queue']), 2)

    def test_a_firm_and_its_program_together(self):
        firm = self.item('firm', {'Firm': 'Harbor Field', 'Website domain': 'harbor.example'}, id='f1', source='https://harbor.example')
        prog = self.item('program', {'Firm': 'Harbor Field', 'Program name': 'Summer Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened'}, id='p1', needs='f1', source='https://harbor.example/jobs/77')
        self.assertEqual({x['result'] for x in self.store.add([prog, firm], approve=True)}, {'saved'})

    def test_names_of_people_and_contacts_are_refused(self):
        self.assertEqual(self.store.add([self.item('question', {'Question': 'Why us?', 'Good answer': 'Ask jo@pell.example'})], approve=True)[0]['result'], 'refused')

    def change(self, value):
        old = self.programs()[0]['values'].get('Deadline', '')
        return dict(id=f'c{value}', kind='change', type='program', record='PRG-0001', label='x', field='Deadline', old=old, value=value, source='https://pell.example/dates', by='AB', at=self.at)

    def test_a_persons_answer_wins_and_a_later_clash_is_asked(self):
        self.store.add([self.change('2027-01-30')], approve=True)
        self.assertEqual(self.programs()[0]['values']['Deadline'], '2027-01-30')
        self.run_(T.format(3, 0), a=[row(1, due='2027-02-05')])
        self.assertEqual(self.programs()[0]['values']['Deadline'], '2027-01-30')
        q, = self.store.view()['queue']
        self.assertEqual((q['old'], q['new']), ('2027-01-30', '2027-02-05'))
        self.at = T.format(3, 1)
        self.store.decide(q['id'], 'approved')
        self.assertEqual((self.programs()[0]['values']['Deadline'], self.store.view()['queue']), ('2027-02-05', []))

    def test_undo_for_people_and_for_the_updater(self):
        self.store.add([self.change('2027-01-30')], approve=True)
        self.store.undo(self.store.view()['activity'][0]['id'])
        self.assertNotIn('2027-01-30', self.programs()[0]['values'].values())
        self.run_(T.format(4, 0), a=[row(1, due='2027-02-05')])
        self.at = T.format(4, 1)
        x = next(x for x in self.store.view()['activity'] if x['by'] == 'watcher' and x['field'] == 'Deadline')
        self.store.undo(x['id'])
        self.assertEqual(self.programs()[0]['values']['Deadline'], '')
        self.assertRaises(Refused, self.store.undo, x['id'])
        added = next(x for x in self.store.view()['activity'] if x['field'] == '' and not x['undone'])
        self.store.undo(added['id'])
        self.assertEqual(self.programs(), [])

    def test_a_damaged_file_stops_it_and_is_kept(self):
        (self.private).mkdir(exist_ok=True)
        (self.private / 'own.json').write_text('{"version": 1, "act')
        self.assertRaises(ValueError, self.store.add, [self.item('question', {'Question': 'Why?'})])
        self.assertEqual((self.private / 'own.json').read_text(), '{"version": 1, "act')


class Serving(Base):
    def setUp(self):
        super().setUp()
        self.run_(T.format(1, 0), a=[row(1)])
        handler = type('H', (server.Handler,), {'store': self.store, 'files': self.private / 'files'})
        self.http = ThreadingHTTPServer(('127.0.0.1', 0), handler)
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.root = f'http://127.0.0.1:{self.http.server_address[1]}'

    def ask(self, path, body=None, origin='own', **headers):
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode()
        head = {**({'Origin': self.root if origin == 'own' else origin} if body is not None else {}), **headers}
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request(self.root + path, data=body, headers=head)) as r:
                raw = r.read()
                return r.status, json.loads(raw) if 'json' in r.headers['Content-Type'] else raw
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_add_through_the_page(self):
        item = dict(id='q1', kind='new', type='question', values={'Question': 'Why banking?'}, source='', by='AB', at=self.at)
        code, got = self.ask('/api/add', {'items': [item], 'approve': True})
        self.assertEqual((code, got['results'][0]['result']), (200, 'saved'))
        self.assertIn('Why banking?', [r['values'].get('Question') for r in self.ask('/api/data')[1]['records']])

    def test_other_sites_and_odd_paths_are_refused(self):
        self.assertEqual(self.ask('/api/add', {'items': []}, origin='https://elsewhere.example')[0], 403)
        self.assertEqual(self.ask('/api/data', Host='elsewhere.example')[0], 403)
        self.assertEqual(self.ask('/files/../own.json')[0], 404)
        self.assertEqual(self.ask('/files/%2e%2e%2fown.json')[0], 404)
        for bad in ([], {'items': 'x'}, {'items': [1]}):
            self.assertEqual(self.ask('/api/add', bad)[0], 400)

    def test_a_private_address_is_never_fetched(self):
        for url in ('https://127.0.0.1/', 'https://localhost/', 'http://example.com/', 'https://169.254.169.254/latest', 'https://10.0.0.1/'):
            self.assertRaises(Refused, server.public_host, url)

    def test_files_are_kept_apart(self):
        first = self.ask('/api/file', b'one', **{'X-File-Name': '../../guide.pdf'})[1]['name']
        second = self.ask('/api/file', b'two', **{'X-File-Name': 'guide.pdf'})[1]['name']
        self.assertEqual((first, second), ('guide.pdf', 'guide (2).pdf'))
        self.assertEqual(self.ask('/files/guide.pdf')[1], b'one')


if __name__ == '__main__':
    unittest.main()
