"""python3 -B -m unittest discover -s crm/tests      no network; every firm, program and question here is invented"""
import contextlib
import copy
import http.server
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qsl

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
import ask  # noqa: E402
import boards  # noqa: E402
import intake  # noqa: E402
import people  # noqa: E402
import server  # noqa: E402
import store  # noqa: E402
import watch  # noqa: E402
import workbooks  # noqa: E402
from intake import Refused  # noqa: E402
from store import PUBLIC, SOURCES, Store, load, save  # noqa: E402

A = {'id': 'a', 'firm': 'Pell River', 'type': 'Elite boutique', 'careers': 'https://pell.example/careers', 'provider': 'greenhouse'}
B = {**A, 'id': 'b'}
T = '2027-01-{:02d}T{:02d}:00:00-05:00'  # New York, whose day counts for a deadline


def row(n=1, title='2028 Investment Banking Summer Analyst', **k):
    return dict(dict(title=title, link=f'https://pell.example/jobs/100{n}', place='New York, NY', region='US', cycle='Summer 2028', kind='Summer analyst', opened='', due=''), **k)


@contextlib.contextmanager
def own_schema():
    """What a test adds to the schema is gone after it."""
    before = copy.deepcopy(intake.SCHEMA)
    try:
        yield
    finally:
        for part in ('lists', 'types'):
            intake.SCHEMA[part].clear()
            intake.SCHEMA[part].update(before[part])


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.data, self.private = Path(tmp.name) / 'data', Path(tmp.name) / 'private'
        self.at = T.format(1, 0)
        self.store = Store(self.data, self.private, clock=lambda: self.at)

    def run_(self, at, *, sources=(A,), every=0, away=False, **answers):
        """One run. An answer is a list of rows, or words saying why the board could not be read."""
        self.at = at
        def read(s, seen, sites, now):
            if isinstance(answers[s['id']], str):
                if 'bot check' in answers[s['id']]:
                    seen['refused'] = now
                return None, answers[s['id']]
            return [dict(r) for r in answers[s['id']]], ''
        return watch.run(list(sources), read, self.data, at, every, away=away)

    def programs(self):
        return [r for r in self.store.view()['records'] if r['type'] == 'program']


class Watching(Base):
    def test_first_look_is_not_a_drop_and_the_next_new_one_is(self):
        self.run_(T.format(1, 0), a=[row(1)])
        self.assertEqual(self.store.view()['drops'], [])
        self.run_(T.format(1, 6), a=[row(1), row(2, '2028 Restructuring Summer Analyst', due='2027-02-01')])
        d = self.store.view()['drops']
        self.assertEqual([(x['what'], x['title'], x['due']) for x in d], [('opened', '2028 Restructuring Summer Analyst', '2027-02-01')])

    def test_every_firm_in_the_list_has_a_record_and_every_board_a_reader(self):
        listed, read = json.loads(boards.MORE.read_text(encoding='utf-8')), boards.sources()
        self.assertEqual(len({s['id'] for s in read}), len(read))
        self.assertEqual({s['provider'] for s in listed if 'provider' in s} - {s['provider'] for s in boards.feeds.load_sources()} - {'greenhouse', 'workday', 'oracle', 'ashby', 'lever'}, set())
        kinds = json.loads((store.HERE / 'schema.json').read_text(encoding='utf-8'))['lists']['Firm type']
        rows = {r['Firm']: r for r in watch.firms(read)}
        for s in listed:
            self.assertLessEqual(set(rows[s['firm']]['Firm type'].split('; ')), set(kinds), s['firm'])
            self.assertEqual('provider' in s, any(x['id'] == s['id'] for x in read), s['id'])

    def test_the_day_a_site_drops_old_postings_is_not_a_deadline(self):
        src = {'provider': 'oracle', 'host': 'x.example', 'site': 'S'}
        due = lambda a, b: boards.detail(src, 'https://x.example/job/1', type('C', (), {'json': lambda self, url: {'items': [{'ExternalPostedStartDate': a, 'ExternalPostedEndDate': b}]}})())['due']
        self.assertEqual(due('2026-09-25T20:51:37+00:00', '2027-09-25T20:51:37+00:00'), '')
        self.assertEqual(due('2026-12-01T20:00:00+00:00', '2027-01-15T05:00:00+00:00'), '2027-01-14')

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

    def test_what_another_copy_could_read_is_taken_over(self):
        """The other computer reads both boards, this one only the first. Each keeps its own numbers, and whoever read a board last is right."""
        both, one = (A, dict(A, id='b')), row(1)
        extra, late = row(2, '2028 Restructuring Summer Analyst'), row(3, '2028 Private Equity Summer Analyst')
        with tempfile.TemporaryDirectory() as folder:
            there, here = Path(folder) / 'data', self.data
            self.data = there
            self.run_(T.format(1, 0), sources=both, a=[], b=[extra])
            self.run_(T.format(1, 6), sources=both, a=[one], b=[extra, late])
            self.data = here
            self.run_(T.format(1, 0), sources=both, a=[one], b='showed a bot check')
            first = self.programs()[0]['id']
            self.assertEqual((watch.join(there, here, self.at), watch.join(there, here, self.at)), (2, 0))
            self.assertEqual([(r['id'], r['values']['Program name']) for r in self.programs()], [(first, one['title']), ('PRG-0002', extra['title']), ('PRG-0003', late['title'])])
            self.assertEqual([d['title'] for d in self.store.view()['drops']], [late['title']])
            for hour in (0, 9, 12):  # what this one cannot read stays as it was told
                self.run_(T.format(2, hour), sources=both, a=[], b='showed a bot check')
            self.assertEqual([r['values']['Status'] for r in self.programs()], ['Closed', 'Opened', 'Opened'])
            self.assertEqual(watch.join(there, here, self.at), 0)  # an older look at the first board changes nothing
            self.assertEqual(self.programs()[0]['values']['Status'], 'Closed')

    def repository(self, folder, found):
        """A repository on this computer that another copy pushed its finds to, and this app's own folder beside it."""
        there, here = Path(folder, 'there'), Path(folder, 'here', 'crm')
        (there / 'crm' / 'data').mkdir(parents=True)
        here.mkdir(parents=True)
        with mock.patch.object(watch, 'now', lambda: self.at):
            save(there / 'crm' / 'data', PUBLIC, copy.deepcopy(load(self.data, PUBLIC)))
            watch.leads(found, there / 'crm' / 'data', self.at)
        git = lambda where, *a: subprocess.run(['git', '-C', str(where), '-c', 'user.name=x', '-c', 'user.email=x@crm.invalid', *a], check=True, capture_output=True)
        for a in (('init', '-q', '-b', 'main'), ('add', '.'), ('commit', '-q', '-m', 'found')):
            git(there, *a)
        git(here.parent, 'init', '-q')
        git(here.parent, 'remote', 'add', 'origin', str(there))
        return mock.patch.object(watch, 'HERE', here), lambda: (git(there, 'add', '.'), git(there, 'commit', '-q', '-m', 'more'))

    def test_what_the_daily_search_found_arrives_and_nothing_else_does(self):
        lead = lambda n, title, **k: dict(firm='Pell River', title=title, place='New York, NY', link=f'https://pell.example/found/{n}', quote='as the page says', **k)
        self.run_(T.format(1, 0), a=[row(1)])
        with tempfile.TemporaryDirectory() as folder:
            at_home, push = self.repository(folder, [lead(1, '2028 Restructuring Summer Analyst', deadline='2027-02-01'), lead(2, '2028 Private Equity Summer Analyst') | {'place': 'Remote, US'}])
            other = load(Path(folder, 'there', 'crm', 'data'), PUBLIC)
            other['records'].append(dict(other['records'][-1], id='PRG-0099'))  # its own programs stay there
            other['queue'] += [dict(other['queue'][0], id='z', how='job board', row=other['queue'][0]['row'] | {'Program name': '2028 Credit Summer Analyst', 'Application link': 'https://pell.example/z'}), dict(other['queue'][0], id='x', row=other['queue'][0]['row'] | {'Location': ['New York, NY'], 'Program name': None}), dict(other['queue'][0], id='y', row={'Firm': 'Nobody Knows', 'Program name': '2028 Summer Analyst', 'Application link': 'https://pell.example/y'})]
            save(Path(folder, 'there', 'crm', 'data'), PUBLIC, other)
            push()
            self.store.settle_in()
            before, shipped = load(self.store.data, PUBLIC), (self.data / PUBLIC).read_bytes()
            with at_home:
                self.assertEqual(watch.found_there(self.store), ['2028 Restructuring Summer Analyst', '2028 Private Equity Summer Analyst'])
                aside = self.store.view()['aside']
                self.assertEqual([(q['how'], q['row'].get('Deadline', ''), q['quote']) for q in aside], [('search', '2027-02-01', 'as the page says'), ('search', '', 'as the page says')])
                self.assertEqual([load(self.store.data, PUBLIC)[k] for k in ('records', 'activity')], [before[k] for k in ('records', 'activity')])
                self.assertEqual((self.data / PUBLIC).read_bytes(), shipped)  # the files git keeps are left alone
                self.store.decide(aside[0]['id'], 'rejected')
                self.store.decide(aside[1]['id'], 'approved')
                self.assertEqual((watch.found_there(self.store), self.store.view()['aside']), ([], []))  # each was answered once

    def test_no_repository_and_a_broken_one_change_nothing(self):
        self.run_(T.format(1, 0), a=[row(1)])
        before = (self.data / PUBLIC).read_bytes()
        with tempfile.TemporaryDirectory() as folder:
            at_home, push = self.repository(folder, [])
            Path(folder, 'there', 'crm', 'data', PUBLIC).write_text('{"queue": [')
            push()
            with at_home, self.assertRaises(ValueError):
                watch.found_there(self.store)
            with mock.patch.object(watch, 'HERE', Path(folder)), self.assertRaises(subprocess.SubprocessError):
                watch.found_there(self.store)
        self.assertEqual((self.data / PUBLIC).read_bytes(), before)

    def test_the_updater_looks_for_finds_once_a_day_and_sooner_after_a_failure(self):
        looks, clock = [], [0]

        def run(*_, **k):
            clock[0] += 600
            if clock[0] > 27 * 3600:
                raise KeyboardInterrupt  # the loop has no end of its own
            return {'due': watch.WORKERS}

        def found_there(store):
            looks.append(clock[0])
            if len(looks) == 1:
                raise KeyError('queue')  # a file from a later version
        with mock.patch.object(watch, 'run', run), mock.patch.object(watch, 'found_there', found_there), mock.patch.object(watch.workbooks, 'bring_in'), mock.patch.object(watch.time, 'time', lambda: clock[0]), self.assertRaises(KeyboardInterrupt):
            watch.keep(self.store)
        self.assertEqual(looks, [600, 600 + 3600, 600 + 25 * 3600])

    def test_nothing_ends_the_updater(self):
        """It runs in one thread. What ended it was silent, and the page went on saying that it was watching."""
        steps, waits, said = [ValueError('a damaged file'), None, UnicodeEncodeError('utf-8', '\ud83d', 0, 1, 'surrogates not allowed'), *[OSError(28, 'No space left on device')] * 7, None, KeyboardInterrupt()], [], io.StringIO()

        def step(*_, **k):
            if x := steps.pop(0):
                raise x
            return {'due': 0}
        said.write = mock.Mock(side_effect=lambda text: 1 / 0 if 'space' in text else io.StringIO.write(said, text))  # the log is on the full disk too
        with mock.patch.object(watch, 'run', step), mock.patch.object(watch, 'found_there'), mock.patch.object(watch.workbooks, 'bring_in', lambda _: step() if len(steps) == 12 else None), mock.patch.object(watch.time, 'sleep', waits.append), mock.patch.object(watch, 'SHARED', -1), \
                mock.patch.object(watch, 'git', lambda *a, **k: mock.Mock(stdout='true')), mock.patch.object(watch, 'share', mock.Mock(side_effect=ValueError('a damaged file'))), contextlib.redirect_stdout(said), self.assertRaises(KeyboardInterrupt):
            watch.keep(self.store)
        self.assertEqual(waits, [60, 10, 60, 120, 240, 480, 960, 1920, 3600, 3600, 10])  # less often while it stays that way: each try asks the boards again
        self.assertEqual([x.split(': ')[1].split('(')[0] for x in said.getvalue().splitlines()], ['ValueError', 'UnicodeEncodeError'])

    def test_a_save_that_fails_leaves_the_file_as_it_was_and_no_other(self):
        save(self.data, PUBLIC, {'version': 1})
        for value, broken in (({'version': 'half an emoji \ud83d'}, contextlib.nullcontext()), ({'version': 2}, mock.patch.object(store.os, 'fsync', side_effect=OSError(28, 'No space left on device')))):
            with broken, self.assertRaises((OSError, UnicodeEncodeError)):
                save(self.data, PUBLIC, value)
            self.assertEqual(([f.name for f in self.data.iterdir()], load(self.data, PUBLIC)), ([PUBLIC], {'version': 1}))

    def test_a_board_that_breaks_its_reader_is_one_problem(self):
        got = watch.run([A, B], lambda s, *_: 1 / 0 if s['id'] == 'a' else ([row(1)], ''), self.data, T.format(1, 0), 0)
        self.assertEqual(got['refused'], {'a': 'could not be read (ZeroDivisionError)'})
        self.assertEqual(len(self.programs()), 1)

    def test_sharing_gives_up_on_a_repository_that_never_answers(self):
        asked = []

        def git(*a, wait=None, **k):
            asked.append((a[1], wait))
            return mock.Mock(stdout='work', returncode=1)
        with mock.patch.object(watch, 'git', git), mock.patch.object(watch, 'join', lambda *_: 1), self.assertRaises(SystemExit):
            watch.share(self.store)
        self.assertEqual({w for what, w in asked if what in ('clone', 'push', 'pull')}, {watch.GIT})

    def test_two_copies_that_each_read_one_board_better(self):
        both = (A, dict(A, id='b'))
        one, two = row(1, due='2027-02-20'), row(2, place='Boston, MA', due='2027-03-01')
        with tempfile.TemporaryDirectory() as folder:
            there, here = Path(folder) / 'data', self.data
            self.data = there
            self.run_(T.format(1, 0), sources=both, a=[one], b=[two])
            self.run_(T.format(3, 0), sources=both, a='showed a bot check', b=[dict(two, due='2027-04-01')])
            self.data = here
            self.run_(T.format(1, 0), sources=both, a=[one], b=[two])
            self.run_(T.format(2, 0), sources=both, a=[dict(one, due='2027-01-15')], b='showed a bot check')
            self.assertEqual(watch.join(there, here, self.at), 1)
            r, = self.programs()
            self.assertEqual((sorted(p['due'] for p in r['postings']), r['values']['Deadline'], r['values']['Location']), (['2027-01-15', '2027-04-01'], '2027-01-15', 'New York, NY; Boston, MA'))
            # Its page has said there since that it is a full-time job. The same posting stays one program.
            self.data = there
            self.run_(T.format(4, 0), sources=both, a='showed a bot check', b=[dict(two, title='Analyst, Summer 2027', link='https://pell.example/jobs/9', cycle='Full-time 2027')])
            self.data = here
            self.run_(T.format(3, 12), sources=both, a='showed a bot check', b=[dict(two, title='Analyst, Summer 2027', link='https://pell.example/jobs/9', cycle='Summer 2027')])
            n = len(self.programs())
            watch.join(there, here, T.format(4, 1))
            self.assertEqual((len(self.programs()), self.programs()[-1]['values']['Cycle']), (n, 'Full-time 2027'))
            ids = [x['id'] for x in load(here, PUBLIC)['activity']]
            self.assertEqual(len(ids), len(set(ids)))

    def test_a_posting_gone_before_the_other_copy_looked(self):
        both, no = (A, dict(A, id='b')), 'showed a bot check'
        with tempfile.TemporaryDirectory() as folder:
            there, here = Path(folder) / 'data', self.data
            self.run_(T.format(1, 0), sources=both, a=[row(1, due='2027-02-20')], b=[row(1, due='2027-03-01'), row(2, '2028 Restructuring Summer Analyst')])
            self.run_(T.format(4, 0), sources=both, a=no, b=[row(1, due='2027-03-01'), row(2, '2028 Restructuring Summer Analyst')])
            for n, hour in enumerate((0, 3)):
                self.data = there
                self.run_(T.format(3 + 2 * n, hour), sources=both, a=[row(1, due='2027-02-10')], b=no if not n else [row(1, due='2027-03-05')])
                self.data = here
                watch.join(there, here, self.at)
                self.assertEqual(self.programs()[0]['values']['Deadline'], '2027-02-10')  # one board from each copy
            self.assertEqual([(r['values']['Status'], 'missing' in r['postings'][0]) for r in self.programs()], [('Opened', False), ('Opened', True)])
            self.data = there
            self.run_(T.format(5, 6), sources=both, a=[row(1, due='2027-02-10')], b=[row(1, due='2027-03-05')])
            self.data = here
            watch.join(there, here, self.at)
            self.assertEqual([r['values']['Status'] for r in self.programs()], ['Opened', 'Closed'])

    def test_a_place_saved_with_its_street_is_cleaned_though_its_board_stays_away(self):
        self.run_(T.format(1, 0), a=[row(1, place='New York, NY; TX - Houston - 5847 San Felipe St Ste 3800'), row(2, '2028 Program', place='TN - Nashville - 1033 Demonbreun St', near=True)])
        saved = load(self.data, PUBLIC)
        for x in (saved['records'][-1]['postings'][0], saved['records'][-1]['values'], saved['queue'][0]['row']):  # as an older copy saved them
            k = 'place' if 'place' in x else 'Location'
            x[k] = 'TN - Nashville - 1033 Demonbreun St' if x is saved['queue'][0]['row'] else 'New York, NY; TX - Houston - 5847 San Felipe St Ste 3800'
        store.save(self.data, PUBLIC, saved)
        before = len(saved['activity'])
        self.run_(T.format(1, 6), a='showed a bot check')
        after, r = load(self.data, PUBLIC), self.programs()[0]
        self.assertEqual((r['values']['Location'], r['postings'][0]['place'], after['queue'][0]['row']['Location']), ('New York, NY; Houston, TX', 'New York, NY; Houston, TX', 'Nashville, TN'))
        self.assertEqual(len(after['activity']), before)  # the same offices, so no news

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

    def test_how_often_a_board_is_read(self):
        due = lambda at, st, firm='', sources=(A,): (save(self.data, SOURCES, {'checkedAt': '', 'sources': {'a': st}}), self.run_(at, sources=sources, every=None, a=[])['due'])[1]
        at = '2027-01-01T00:{:02d}:00+00:00'
        self.assertEqual([due(at.format(m), {'read': at.format(0)}) for m in (4, 5)], [0, 1])
        self.assertEqual([due(at.format(m), {'read': at.format(0), 'cost': 60}) for m in (9, 10)], [0, 1])  # a long board takes its share, no more
        self.assertEqual([due(at.format(m), {'read': at.format(0), 'refused': '2026-12-30T00:00:00+00:00'}) for m in (5, 59)], [0, 0])
        save(self.data, 'openings.json', [{'firm': 'Pell River', 'on': '2027-01-02', 'url': ''}])
        self.assertEqual(due(at.format(1), {'read': at.format(0)}), 1)
        self.assertEqual(self.run_(at.format(2), a='could not be read (URLError)')['refused'], {'a': 'could not be read (URLError)'})
        self.assertEqual([self.run_(at.format(m), every=None, a=[])['due'] for m in (11, 12)], [0, 1])  # a fault is tried again soon

    def test_boards_are_read_less_often_while_nobody_looks(self):
        due = lambda m, away, **st: (save(self.data, SOURCES, {'checkedAt': '', 'sources': {'a': {'read': at.format(0), **st}}}), self.run_(at.format(m), every=None, away=away, a=[])['due'])[1]
        at = '2027-01-01T00:{:02d}:00+00:00'
        self.assertEqual([due(m, True) for m in (5, 29, 30)], [0, 0, 1])
        self.assertEqual(due(29, False), 1)  # someone is back
        self.assertEqual(due(31, True, cost=300), 0)  # a long board takes its share, no more
        self.assertEqual(due(59, True, refused='2026-12-30T00:00:00+00:00'), 0)  # and a no counts as before
        save(self.data, 'openings.json', [{'firm': 'Pell River', 'on': '2027-01-02', 'url': ''}])
        self.assertEqual([due(m, True) for m in (29, 30)], [0, 1])

    def test_the_updater_notices_when_nobody_looks_and_when_someone_is_back(self):
        said, clock = [], [1000]

        def run(*_, away, **k):
            said.append(away)
            if len(said) == 4:
                raise KeyboardInterrupt  # the loop has no end of its own
            clock[0] = {1: 1000 + watch.AWAY, 2: 1001 + watch.AWAY, 3: 1001 + watch.AWAY}[len(said)]
            if len(said) == 3:
                watch.SEEN['at'] = clock[0]  # a page asks again
            return {'due': watch.WORKERS}
        with mock.patch.object(watch, 'run', run), mock.patch.object(watch, 'found_there'), mock.patch.object(watch.workbooks, 'bring_in'), mock.patch.object(watch.time, 'monotonic', lambda: clock[0]), mock.patch.dict(watch.SEEN, at=1000), self.assertRaises(KeyboardInterrupt):
            watch.keep(self.store)
        self.assertEqual((said, watch.AWAY), ([False, False, True, False], 15 * 60))

    def test_a_posting_that_takes_no_applications_yet_is_opened_every_time(self):
        posting = dict(role='2028 Investment Banking Summer Analyst', deadline='', location='New York, NY', url='https://pell.example/jobs/1001', posted='2026-08-26')
        page = {'text': 'This is not a formal application.'}
        with mock.patch.object(boards, 'read', lambda *_: [posting]), mock.patch.object(boards, 'detail', lambda *_: page):
            go = lambda m: watch.run([A], data=self.data, at=f'2027-01-01T12:{m:02d}:00+00:00', sites=object())
            go(0)
            self.assertEqual(self.programs()[0]['values']['Status'], 'Expected')
            self.assertNotIn('Opened on', self.programs()[0]['values'])  # Aug 26 is when the form went up
            page['text'] = 'Apply now.'
            self.assertEqual(go(1)['changed'], 1)  # a minute later, and its page was opened again
        self.assertEqual(self.programs()[0]['values']['Opened on'], '2027-01-01')
        self.assertEqual((self.programs()[0]['values']['Status'], self.store.view()['drops'][0]['what']), ('Opened', 'opened'))

    def test_a_posting_used_again_and_again_does_not_give_its_first_day(self):
        self.run_(T.format(1, 0), a=[row(1, opened='2024-08-15'), row(2, 'Other 2028 Summer Analyst', opened='2026-09-25')])
        self.assertEqual([p['values'].get('Opened on') for p in self.programs()], [None, '2026-09-25'])
        state = load(self.data, PUBLIC)
        next(r for r in state['records'] if r['type'] == 'program')['values']['Opened on'] = '2024-08-15'  # saved before this rule
        save(self.data, PUBLIC, state)
        self.run_(T.format(1, 6), a=[row(1, opened='2024-08-15'), row(2, 'Other 2028 Summer Analyst', opened='2026-09-25')])
        self.assertNotIn('Opened on', self.programs()[0]['values'])
        self.run_(T.format(1, 12), a=[row(1, opened='2024-08-15'), row(2, 'Other 2028 Summer Analyst', opened='2026-09-25')])
        self.assertEqual([(x['old'], x['value']) for x in self.store.view()['activity'] if x['field'] == 'Opened on'], [('2024-08-15', '')])

    def pages(self, text, title='2028 Investment Banking Summer Analyst'):
        """Reads one board whose only posting has this page."""
        posting = dict(role=title, deadline='', location='New York, NY', url='https://pell.example/jobs/1001', posted='')
        def go(at, text=text):
            with mock.patch.object(boards, 'read', lambda *_: [dict(posting)]), mock.patch.object(boards, 'detail', lambda *_: {'text': text}):
                watch.run([A], data=self.data, at=at, sites=object(), every=0)
            return self.programs()[0]['values']
        return go

    def test_the_cities_in_a_title_never_replace_the_ones_a_page_gave(self):
        """A page is opened once a day. For the rest of the day the list says "2 Locations", and the title may leave one out."""
        posting = dict(role='2028 Investment Banking Summer Internship (Chicago)', deadline='', location='2 Locations', url='https://pell.example/jobs/1001', posted='')
        def go(at, page):
            with mock.patch.object(boards, 'read', lambda *_: [dict(posting)]), mock.patch.object(boards, 'detail', page):
                watch.run([A], data=self.data, at=at, sites=object(), every=0)
            return self.programs()[0]['values'].get('Location')
        def shut(*_):
            raise boards.Blocked('showed a bot check')
        self.assertEqual(go(T.format(1, 0), shut), 'Chicago, IL')
        for hour in (3, 6):
            self.assertEqual(go(T.format(1, hour), lambda *_: {'text': '', 'place': 'WASHINGTON DC; CHICAGO, IL'}), 'Washington, DC; Chicago, IL')

    def test_the_one_city_of_a_list_never_replaces_the_ones_a_page_gave(self):
        """A page is opened once a day. The list names one city all day, and each change back and forth was a false line in the history."""
        posting = dict(role='2028 Investment Banking Summer Analyst', deadline='', location='New York, NY', url='https://pell.example/jobs/1001', posted='')
        page = {'text': '', 'place': 'New York, NY; Houston, TX; Chicago, IL'}
        with mock.patch.object(boards, 'read', lambda *_: [dict(posting)]), mock.patch.object(boards, 'detail', lambda *_: page):
            for day in (1, 2):
                for hour in (6, 7, 8):
                    watch.run([A], data=self.data, at=T.format(day, hour), sites=object(), every=0)
                    self.assertEqual(self.programs()[0]['values']['Location'], 'New York, NY; Houston, TX; Chicago, IL')
            self.assertEqual([a for a in self.store.view()['activity'] if a['field'] == 'Location'], [])
        def shut(*_):
            raise boards.Blocked('showed a bot check')
        posting['location'] = 'Boston, MA'
        with mock.patch.object(boards, 'read', lambda *_: [dict(posting)]), mock.patch.object(boards, 'detail', shut):
            for day, place in ((3, 'New York, NY; Houston, TX; Chicago, IL'), (9, 'New York, NY; Houston, TX; Chicago, IL'), (10, 'Boston, MA')):  # its page has not opened for a week, so the list counts again
                watch.run([A], data=self.data, at=T.format(day, 6), sites=object(), every=0)
                self.assertEqual(self.programs()[0]['values']['Location'], place)
        with mock.patch.object(boards, 'read', lambda *_: [dict(posting)]), mock.patch.object(boards, 'detail', lambda *_: {'text': ''}):  # and where the page names none
            posting['location'] = 'Dallas, TX'
            watch.run([A], data=self.data, at=T.format(11, 6), sites=object(), every=0)
            self.assertEqual(self.programs()[0]['values']['Location'], 'Dallas, TX')

    def test_an_anticipated_last_day_that_passed_is_said_and_closes_nothing(self):
        go, day = self.pages('Anticipated Posting Close Date:\nJan 10, 2027'), lambda v: (v['Status'], v.get('Deadline'), v.get('Announced last day'))
        self.assertEqual(day(go(T.format(9, 0))), ('Opened', '2027-01-10', None))
        for at in (T.format(11, 0), T.format(12, 0)):
            self.assertEqual(day(go(at)), ('Opened', None, '2027-01-10'))
        self.assertEqual(self.store.view()['records'][-1]['from']['Announced last day']['quote'], 'Anticipated Posting Close Date: Jan 10, 2027')

    def test_a_deadline_that_passed_stays_closed_while_the_page_still_gives_it(self):
        go = self.pages('Application deadline: January 10, 2027.')
        self.assertEqual([go(T.format(d, 0))['Status'] for d in (9, 11, 12, 13)], ['Opened', 'Closed', 'Closed', 'Closed'])
        self.assertEqual(self.programs()[0]['values']['Deadline'], '2027-01-10')

    def test_a_job_that_starts_in_summer_is_not_a_summer_program(self):
        title = 'Analyst, Investment Banking - Summer 2027 (San Francisco)'
        go = self.pages('Apply now.', title)
        self.assertEqual(go(T.format(1, 0))['Cycle'], 'Summer 2027')
        for at, text in ((T.format(2, 0), 'Bachelor’s degree from a four-year institution, required.'), (T.format(2, 6), 'not read again today')):
            v = go(at, text)
            self.assertEqual((v['Cycle'], v['Program type'], v['Status'], len(self.programs())), ('Full-time 2027', 'Full-time analyst', 'Opened', 1))
        self.assertEqual([(x['old'], x['value']) for x in self.store.view()['activity'] if x['field'] == 'Cycle'], [('Summer 2027', 'Full-time 2027')])
        self.assertFalse(boards.hires('2027 Summer Analyst', 'Bachelor’s degree required.'))
        self.assertFalse(boards.hires(title, 'Pursuing a bachelor’s degree, required. A 10-week program.'))

    def test_a_new_season_is_one_new_choice(self):
        with own_schema():
            title = '2030 Investment Banking Summer Analyst'
            self.assertIsNone(boards.program(title))
            intake.alter({'list': 'Cycle', 'term': 'Summer 2030'})
            self.assertEqual(boards.program(title), ('Summer 2030', 'Summer analyst'))
            self.assertIn('2029', next(s for s in boards.sources() if s['id'] == 'jp-morgan-analysts')['search'])

    def test_one_program_with_two_offices_stays_open_until_both_close(self):
        two = [row(1), row(2, place='Chicago, IL', due='2027-01-20')]
        self.run_(T.format(1, 0), a=two)
        p, = self.programs()
        self.assertEqual((p['values']['Location'], p['values']['Deadline'], len(p['postings'])), ('Chicago, IL; New York, NY', '2027-01-20', 2) if p['values']['Location'].startswith('C') else ('New York, NY; Chicago, IL', '2027-01-20', 2))
        self.run_(T.format(1, 6), a=two[:1])
        self.run_(T.format(1, 12), a=two[:1])
        self.assertEqual(self.programs()[0]['values']['Status'], 'Opened')
        self.assertEqual(self.programs()[0]['values']['Location'], 'New York, NY')

    def test_a_us_and_a_uk_program_of_one_name_are_two(self):
        us, uk, more = row(1, due='2027-02-20'), row(2, place='London, UK', region='UK', due='2027-01-08'), row(3, place='Chicago, IL')
        said = lambda: [(r['values']['Region'], r['values']['Location'], r['values'].get('Deadline')) for r in self.programs()]
        want = [('US', 'New York, NY; Chicago, IL', '2027-02-20'), ('UK', 'London, UK', '2027-01-08')]
        with tempfile.TemporaryDirectory() as folder:
            there, here = Path(folder) / 'data', self.data
            self.data = there
            self.run_(T.format(3, 6), a=[us, uk, more])
            self.data = here
            for order in ([uk, us, more], [us, uk, more]):
                with self.subTest(first=order[0]['region']):
                    self.data = self.store.shipped = here / order[0]['region']
                    for hour in (6, 7):
                        self.run_(T.format(1, hour), a=order)
                        self.assertEqual(sorted(said(), reverse=True), want)
                    if order[0] is us:  # another copy that read the board later knows the same two
                        watch.join(there, self.data, T.format(3, 7))
                        self.assertEqual(sorted(said(), reverse=True), want)

    def test_a_posting_moves_when_its_page_says_that_it_is_in_the_other_country(self):
        """Its list said "2 Locations" and its page did not open, so it went to the program of that name."""
        page = dict(page=True, words='', ends=False, maybe=[], form='')
        us, dim, uk = row(1, due='2027-02-20'), row(2, place='', region=''), row(2, place='London, UK', region='UK', due='2027-01-28', **page)
        said = lambda: sorted((r['values']['Region'], r['values']['Location'], r['values'].get('Deadline'), r['values']['Status'], len(r['postings'])) for r in self.programs())
        self.run_(T.format(1, 6), a=[us, dim])
        self.assertEqual(said(), [('US', 'New York, NY', '2027-02-20', 'Opened', 2)])
        for answer in (uk, dim, uk):  # and it stays there while the list names no country
            self.run_(T.format(1, 7), a=[us, answer])
            self.assertEqual(said(), [('UK', 'London, UK', '2027-01-28', 'Opened', 1), ('US', 'New York, NY', '2027-02-20', 'Opened', 1)])
        self.run_(T.format(1, 8), a=[us, uk, row(3, place='', region='')])
        self.run_(T.format(1, 9), a=[us, uk, row(3, place='Leeds, UK', region='UK', **page)])  # this time that country has its program
        self.assertEqual([(x[0], x[4]) for x in said()], [('UK', 2), ('US', 1)])

    def test_a_copy_that_has_both_countries_in_one_program_mixes_nothing_here(self):
        """An older version saved them together."""
        us, uk = row(1, due='2027-02-20'), row(2, place='London, UK', region='UK', due='2027-01-28')
        with tempfile.TemporaryDirectory() as folder:
            there, here = Path(folder) / 'data', self.data
            for self.data, two in ((there, dict(uk, region='')), (here, uk)):
                self.run_(T.format(1, 6), a=[us, two])
            self.data = there
            self.run_(T.format(2, 6), a=[us, dict(uk, region='')])
            self.data = here
            watch.join(there, here, T.format(2, 7))
            for hour in (8, 9):
                self.assertEqual(sorted((r['values']['Region'], r['values']['Status'], [p['link'][-1] for p in r['postings']]) for r in self.programs()), [('UK', 'Opened', ['2']), ('US', 'Opened', ['1'])])
                self.run_(T.format(2, hour), a=[us, uk])

    def test_a_posting_that_moved_in_another_copy_moves_here_and_is_in_one_program(self):
        us, uk, dim = row(1), row(2, place='London, UK', region='UK'), row(3, place='', region='')
        said = lambda: sorted((r['values']['Region'], r['values']['Status'], [p['link'][-1] for p in r['postings'] if not p.get('closed')]) for r in self.programs())
        with tempfile.TemporaryDirectory() as folder:
            there, here = Path(folder) / 'data', self.data
            for self.data in (there, here):
                self.run_(T.format(1, 6), a=[us, uk, dim])
            self.data = there
            self.run_(T.format(2, 6), a=[us, uk, row(3, place='Leeds, UK', region='UK', **self.page)])
            self.data = here
            watch.join(there, here, T.format(2, 7))
            for hour in (8, 9):
                self.assertEqual(said(), [('UK', 'Opened', ['2', '3']), ('US', 'Opened', ['1'])])
                self.run_(T.format(2, hour), a=[us, uk, dim])
            self.data = there  # and what closes there closes here, though this copy is turned away
            for hour in (6, 7):
                self.run_(T.format(3, hour), a=[us, dim])
            self.data = here
            watch.join(there, here, T.format(3, 8))
            self.assertEqual(said(), [('UK', 'Opened', ['3']), ('US', 'Opened', ['1'])])

    def test_a_posting_that_moved_in_another_copy_brings_its_program_along(self):
        us, dim = row(1), row(2, place='', region='')
        with tempfile.TemporaryDirectory() as folder:
            there, here = Path(folder) / 'data', self.data
            for self.data in (there, here):
                self.run_(T.format(1, 6), a=[us, dim])
            self.data = there
            self.run_(T.format(2, 6), a=[us, row(2, place='Leeds, UK', region='UK', **self.page)])
            self.data = here
            for _ in range(2):
                watch.join(there, here, T.format(2, 7))
                self.assertEqual(sorted((r['values']['Region'], r['values']['Location'], len(r['postings'])) for r in self.programs()), [('UK', 'Leeds, UK', 1), ('US', 'New York, NY', 1)])

    def test_what_closed_in_a_copy_that_mixes_the_countries_closes_here(self):
        us, uk = row(1), row(2, place='London, UK', region='UK')
        with tempfile.TemporaryDirectory() as folder:
            there, here = Path(folder) / 'data', self.data
            self.run_(T.format(1, 6), a=[us, uk])
            self.data = there
            self.run_(T.format(1, 6), a=[us, dict(uk, region='')])  # both in the US program, as an older version saved them
            for hour in (6, 7):
                self.run_(T.format(2, hour), a=[us])
            self.data = here
            watch.join(there, here, T.format(2, 8))
            self.assertEqual(sorted((r['values']['Region'], r['values']['Status']) for r in self.programs()), [('UK', 'Closed'), ('US', 'Opened')])

    def test_a_posting_does_not_move_once_its_last_day_is_over(self):
        self.run_(T.format(1, 6), a=[row(1), row(2, place='', region='', due='2027-01-05')])
        for hour in (6, 7):
            self.run_(T.format(8, hour), a=[row(1), row(2, place='London, UK', region='UK', past=('2027-01-05', 'Apply by January 5, 2027.'), facts={}, **self.page)])
        self.assertEqual([(r['values']['Region'], len(r['postings'])) for r in self.programs()], [('US', 2)])

    def test_the_same_posting_on_two_boards_is_one(self):
        self.run_(T.format(1, 0), sources=(A, B), a=[row(1)], b=[row(9, place='New York, New York, United States')])
        self.assertEqual(len(self.programs()[0]['postings']), 1)
        self.run_(T.format(1, 6), sources=(A, B), a=[], b=[row(9, place='New York, New York, United States')])
        self.assertEqual(self.programs()[0]['values']['Status'], 'Opened')

    def test_a_passed_deadline_closes_it(self):
        self.run_(T.format(1, 0), a=[row(1, due='2027-01-10')])
        self.run_(T.format(11, 0), a=[row(1, due='2027-01-10')])
        self.assertEqual(self.programs()[0]['values']['Status'], 'Closed')

    def test_the_last_day_is_whole_in_new_york(self):
        """The records' own clock is UTC, where the next day starts at 7 in the evening of New York, or at 8 in summer."""
        go = self.pages('Application deadline: January 10, 2027.')
        self.assertEqual([go(at)['Status'] for at in ('2027-01-10T12:00:00+00:00', '2027-01-11T00:05:00+00:00', '2027-01-11T04:59:00+00:00', '2027-01-11T05:00:00+00:00')], ['Opened', 'Opened', 'Opened', 'Closed'])
        self.assertEqual([watch.day_of(at) for at in ('2027-07-11T03:59:00+00:00', '2027-07-11T04:00:00+00:00')], ['2027-07-10', '2027-07-11'])
        seen = {}
        with mock.patch.object(boards, 'read', lambda *_: [dict(role='2028 Summer Analyst', deadline='', location='New York, NY', url='https://pell.example/1', posted='')]), mock.patch.object(boards, 'detail', lambda *_: {'text': 'Application deadline: January 10, 2027.'}):
            self.assertEqual([watch.read(A, seen, None, at)[0][0]['due'] for at in ('2027-01-11T04:00:00+00:00', '2027-01-11T06:00:00+00:00')], ['2027-01-10', ''])
        with mock.patch.object(watch, 'about_to_open', return_value=set()) as near:
            self.run_('2027-01-11T04:00:00+00:00', a=[])
        self.assertEqual(near.call_args[0][2], '2027-01-10')
        lead = lambda title: dict(firm='Pell River', title=title, place='New York, NY', link='https://pell.example/found/1', deadline='2027-01-12')
        self.assertEqual([watch.leads([lead('2028 Restructuring Summer Analyst')], self.data, f'2027-01-13T0{h}:00:00+00:00')[0][1] for h in (5, 4)], ['its deadline has passed', 'left aside'])

    def test_a_moved_deadline_keeps_the_old_value(self):
        self.run_(T.format(1, 0), a=[row(1, due='2027-01-10')])
        self.run_(T.format(2, 0), a=[row(1, due='2027-01-20')])
        x = self.store.view()['activity'][0]
        self.assertEqual((x['field'], x['old'], x['value'], x['by']), ('Deadline', '2027-01-10', '2027-01-20', 'watcher'))

    def test_a_deadline_without_a_year_saves_as_the_first_it_can_mean_and_a_form_is_not_open(self):
        page, words = self.page, 'Apply by January 23rd to be considered.'
        self.run_(T.format(1, 0), a=[row(1), row(2, 'Interested in our 2028 Summer Analyst Program?')])
        self.run_(T.format(2, 0), a=[row(1, **{**page, 'maybe': ['2027-01-23', words]}), row(2, 'Interested in our 2028 Summer Analyst Program?', **{**page, 'form': 'This is not a formal application.'})])
        v = self.store.view()
        self.assertEqual((v['queue'], [(x['value'], x['quote'], 'first day' in x['why']) for x in v['activity'] if x['field'] == 'Deadline']), ([], [('2027-01-23', words, True)]))
        self.assertEqual([(x['value'], x['quote']) for x in v['activity'] if x['field'] == 'Status'], [('Expected', 'This is not a formal application.')])
        self.run_(T.format(3, 0), a=[row(1), row(2, 'Interested in our 2028 Summer Analyst Program?', **page)])
        v = self.store.view()
        self.assertEqual((v['queue'], [p['values']['Status'] for p in self.programs()], v['drops'][0]['what']), ([], ['Opened', 'Opened'], 'opened'))
        self.run_(T.format(4, 0), a=[row(1, due='2027-01-20', **page), row(2, 'Interested in our 2028 Summer Analyst Program?')])  # the posting now gives the year
        self.assertEqual((self.deadline(), self.store.view()['queue']), ('2027-01-20', []))
        self.run_(T.format(24, 0), a=[row(1, **{**page, 'maybe': ['2028-01-20', words]})])  # over, and read as next year's: no deadline, and still open
        self.assertEqual((self.deadline(), self.programs()[0]['values']['Status']), ('', 'Opened'))

    page = dict(page=True, words='', ends=False, maybe=[], form='')

    def deadline(self):
        return self.programs()[0]['values'].get('Deadline', '')

    def test_a_deadline_passes_even_when_the_board_cannot_be_read(self):
        self.run_(T.format(1, 0), a=[row(1, due='2027-01-10')])
        self.run_(T.format(11, 0), a='showed a bot check')
        self.assertEqual(self.programs()[0]['values']['Status'], 'Closed')

    def test_a_deadline_goes_with_its_posting_or_when_the_page_drops_it(self):
        two = row(2, place='Chicago, IL')
        self.run_(T.format(1, 0), a=[row(1, due='2027-01-20'), two])
        for hour in (3, 6):
            self.run_(T.format(1, hour), a=[two])
        self.assertEqual((self.deadline(), self.programs()[0]['values']['Status']), ('', 'Opened'))
        self.run_(T.format(2, 0), a=[dict(two, due='2027-01-25', **self.page)])
        self.run_(T.format(2, 6), a=[two])  # the list alone says nothing about it
        self.assertEqual(self.deadline(), '2027-01-25')
        self.run_(T.format(3, 0), a=[dict(two, **self.page)])
        self.assertEqual((self.deadline(), self.store.view()['activity'][0]['why']), ('', 'The posting gives no deadline any more.'))

    def test_two_boards_with_two_deadlines_settle_on_the_earlier(self):
        self.run_(T.format(1, 0), sources=(A, B), a=[row(1, due='2027-01-20')], b=[row(1, due='2027-01-18')])
        n = len(self.store.view()['activity'])
        self.run_(T.format(1, 6), sources=(A, B), a=[row(1, due='2027-01-20')], b=[row(1, due='2027-01-18')])
        self.run_(T.format(1, 12), a=[row(1, due='2027-01-20')])
        self.assertEqual((self.deadline(), len(self.store.view()['activity'])), ('2027-01-18', n))

    def test_a_deadline_goes_with_the_board_that_took_the_posting_down(self):
        for link in (1, 9):  # one link on both boards, and two
            for order in ((A, B), (B, A)):
                with self.subTest(link=link, first=order[0]['id']), tempfile.TemporaryDirectory() as fresh:
                    self.data = self.store.shipped = Path(fresh)
                    other = row(3, '2028 Restructuring Summer Analyst')
                    self.run_(T.format(1, 0), sources=order, a=[row(1, due='2027-05-10')], b=[row(link, due='2027-03-01'), other])
                    self.run_(T.format(2, 0), sources=order, a=[row(1, due='2027-05-10')], b=[other])
                    self.assertEqual(self.deadline(), '2027-03-01')  # one look is not enough
                    self.run_(T.format(2, 6), sources=order, a=[row(1, due='2027-05-10')], b=[other])
                    self.assertEqual((self.deadline(), self.programs()[0]['values']['Status'], 'missing' in self.programs()[0]['postings'][0]), ('2027-05-10', 'Opened', False))

    def test_a_link_used_again_for_the_next_year_is_another_program(self):
        self.run_(T.format(1, 0), a=[row(1)])
        self.run_(T.format(2, 0), a=[row(1, '2029 Investment Banking Summer Analyst', cycle='Summer 2029')])
        self.assertEqual([(p['values']['Cycle'], p['values']['Status']) for p in self.programs()], [('Summer 2028', 'Closed'), ('Summer 2029', 'Opened')])
        self.run_(T.format(3, 0), a=[row(1, '2029 Investment Banking Summer Analyst, New York', cycle='Summer 2029')])
        self.assertEqual([p['values']['Program name'] for p in self.programs()][1:], ['2029 Investment Banking Summer Analyst, New York'])

    def test_a_near_miss_lies_aside(self):
        self.run_(T.format(1, 0), a=[row(1, '2028 M&A Seasonal Analyst Team', near=True)])
        self.assertEqual((self.programs(), self.store.view()['queue'], len(self.store.view()['aside'])), ([], [], 1))

    def test_a_page_that_will_not_open_is_asked_again_and_ends_the_asking(self):
        asked, answers = [], [boards.Blocked('no'), {'text': 'The application deadline is January 9, 2027.'}]
        found = [dict(role=f'2028 Summer Analyst {n}', url=f'https://pell.example/{n}', location='New York, NY', posted='', deadline='') for n in (1, 2)]

        def detail(src, url, client):
            asked.append(url)
            if isinstance(answers[0], Exception):
                raise answers.pop(0)
            return answers[0]
        with mock.patch.object(boards, 'read', lambda src, client: found), mock.patch.object(boards, 'detail', detail):
            seen = {}
            rows, _ = watch.read(A, seen, None, T.format(1, 0))
            self.assertEqual((len(asked), seen['unread'], [r.get('page') for r in rows]), (1, 2, [None, None]))
            rows, _ = watch.read(A, seen, None, T.format(1, 3))
            self.assertEqual((seen['unread'], [r['due'] for r in rows]), (0, ['2027-01-09'] * 2))
            watch.read(A, seen, None, T.format(1, 6))
            self.assertEqual(len(asked), 3)  # once a day is enough

    def test_a_page_that_always_fails_keeps_no_other_page_unread(self):
        """Its list still names it. It is asked for again after an hour, after the others, and the one that failed longest ago first."""
        for code, turns in ((404, ([0, 1, 2], [3, 4, 5], [], [0, 1, 2], [3], [0, 1, 2], [3])), (500, ([0], [1], [2], [3], [4, 5, 0], [1], [2]))):
            with self.subTest(code=code):
                found, asked, seen, bad = [dict(role=f'2028 Summer Analyst {n}', url=f'https://pell.example/{n}', location='New York, NY', posted='', deadline='') for n in range(6)], [], {}, [0, 1, 2, 3]

                def detail(src, url, client):
                    asked.append(int(url[-1]))
                    if asked[-1] in bad:
                        raise boards.HTTPError(url, code, 'no', {}, None)
                    return {'text': 'The application deadline is January 9, 2027.'}

                def look(hour, minute):
                    asked.clear()
                    rows, _ = watch.read(A, seen, None, f'2027-01-01T{hour}:{minute}:00+00:00')
                    self.assertEqual([r['title'][-1] for r in rows], list('012345'))  # in the order of the list
                    return list(asked)
                with mock.patch.object(boards, 'read', lambda src, client: found), mock.patch.object(boards, 'detail', detail):
                    self.assertEqual([look(*at) for at in ((12, '00'), (12, '20'), (12, '40'), (13, 10), (13, 30), (14, 20), (14, 40))], list(turns))
                    self.assertEqual(seen['unread'], 4)
                    bad.clear()
                    look(16, '00')
                    self.assertEqual((seen['unread'], seen['odd']), (0, {}))

    def test_a_posting_abroad_is_not_asked_about_when_only_its_page_says_so(self):
        posting, page = dict(role='2028 Investment Banking Summer Analyst', deadline='', location='2 Locations', url='https://pell.example/jobs/1001', posted=''), {'text': '', 'place': 'Singapore; Hong Kong'}
        with mock.patch.object(boards, 'read', lambda *_: [dict(posting)]), mock.patch.object(boards, 'detail', lambda *_: page):
            go = lambda day, hour: (watch.run([A], data=self.data, at=T.format(day, hour), sites=object(), every=0), [r['values']['Region'] for r in self.programs()], self.store.view()['aside'])[1:]
            self.assertEqual([go(1, hour) for hour in (6, 7, 8)], [([], [])] * 3)  # its page is opened the first time only
            page['place'] = 'London, UK; Hong Kong'  # and what it says the next day counts from then on
            self.assertEqual([go(2, hour) for hour in (6, 7)], [(['UK'], [])] * 2)

    def test_what_a_posting_says_is_saved_with_its_words(self):
        told = lambda n, visa, **k: row(n, facts={'Visa sponsorship': (visa, f'We say {visa}.'), **k}, page=True, words='', ends=False, maybe=[], form='')
        self.run_(T.format(1, 0), a=[told(1, 'No', Pay=('$110,000 a year', 'It pays.'))])
        r = self.programs()[0]
        self.assertEqual((r['values']['Visa sponsorship'], r['from']['Visa sponsorship']['quote'], r['from']['Pay']['url'], len(self.store.view()['activity'])), ('No', 'We say No.', row()['link'], 1))
        self.run_(T.format(2, 0), a=[told(1, 'Yes')])  # it says something else now: that is news, and pay is gone
        r, last = self.programs()[0], self.store.view()['activity'][0]
        self.assertEqual((r['values']['Visa sponsorship'], 'Pay' in r['values'], last['field'], last['old'], last['quote']), ('Yes', False, 'Visa sponsorship', 'No', 'We say Yes.'))
        self.run_(T.format(2, 1), a=[told(1, 'Yes'), told(2, 'No')])  # two offices disagree: neither is saved
        self.assertNotIn('Visa sponsorship', self.programs()[0]['values'])

    def test_what_a_posting_says_later_is_shown_over_a_person_s_older_answer(self):
        told = lambda visa: row(facts={'Visa sponsorship': (visa, f'We say {visa}.')} if visa else {}, page=True, words='', ends=False, maybe=[], form='')
        self.run_(T.format(1, 0), a=[told('')])
        self.at = T.format(1, 1)
        self.store.add([dict(id='v', kind='change', type='program', record=self.programs()[0]['id'], label='', field='Visa sponsorship', old='', value='Yes', source='https://pell.example/visa', by='OO', at=self.at)], approve=True)
        self.assertEqual(self.programs()[0]['values']['Visa sponsorship'], 'Yes')
        self.run_(T.format(1, 2), a=[told('No')])
        v = self.store.view()
        self.assertEqual((self.programs()[0]['values']['Visa sponsorship'], [(q['column'], q['old'], q['new'], q['quote']) for q in v['queue']]), ('No', []))
        self.assertEqual(self.programs()[0]['from']['Visa sponsorship']['quote'], 'We say No.')

    def test_no_country_lies_aside_and_abroad_is_left_out(self):
        self.run_(T.format(1, 0), a=[row(1, region='', place=''), row(2, 'London 2028 Summer Analyst', region='abroad')])
        v = self.store.view()
        self.assertEqual((len(self.programs()), len(v['queue']), len(v['aside'])), (0, 0, 1))

    def test_leads_wait_and_a_board_that_answers_later_settles_them(self):
        self.run_(T.format(1, 0), a='showed a bot check')
        lead = dict(firm='Pell River', title='2028 Investment Banking Summer Analyst', place='New York, NY', link='https://pell.example/jobs/1001', deadline='2027-01-15', quote='End date')
        said = watch.leads([lead, dict(lead, title='2028 Summer Analyst - Toronto', place='', link='https://pell.example/jobs/5'), dict(lead, firm='Nobody')], self.data, T.format(1, 1))
        self.assertEqual([w for _, w in said], ['left aside', 'not in the US or UK', 'its firm is not on the list'])
        self.assertEqual((len(self.programs()), len(self.store.view()['aside'])), (0, 1))
        self.run_(T.format(1, 6), a=[row(1)])
        self.assertEqual((len(self.programs()), len(self.store.view()['aside'])), (1, 0))

    def test_an_approved_lead_and_the_board_make_one_program(self):
        self.run_(T.format(1, 0), a='showed a bot check')
        watch.leads([dict(firm='Pell River', title='2028 Investment Banking Summer Analyst', place='New York, NY', link='https://pell.example/jobs/1001', deadline='2027-01-15')], self.data, T.format(1, 1))
        self.store.decide(self.store.view()['aside'][0]['id'], 'approved')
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
            'Class of 2027 - Financial Sponsors Group, Investment Banking - Analyst': 'Full-time 2027', '2028 Investment Banking Summer Analyst - Gaming, Lodging & Hospitality': 'Summer 2028', '2028 Investment Banking Summer Analyst, Healthcare IT': 'Summer 2028',
        }.items():
            got = boards.program(title)
            self.assertEqual(got and got[0], want, title)
        self.assertEqual(boards.nearly('2028 Analyst Program, M&A'), ('Full-time 2028', 'Full-time analyst'))
        self.assertIsNone(boards.nearly('2028 Investment Banking Summer Associate'))
        self.assertIsNone(boards.program('2028 Quantitative Research Summer Intern'))
        self.assertEqual(boards.program('2028 Research Summer Intern', bank=False)[0], 'Summer 2028')

    def test_one_wording_for_the_same_years(self):
        self.assertEqual({intake.years_in(x) for x in ('2025', '2025 to 2025', 'Class of 2025')}, {'2025'})
        self.assertEqual(intake.years_in('2024-2026'), intake.years_in('2024 to 2026'))
        self.assertEqual(intake.years_in(''), intake.years_in(None))
        self.assertEqual(len({intake.years_in(x) for x in ('2025', 'Summer 2025', 'Full-time 2025', '2024 to 2026', '2024, 2026')}), 5)
        self.assertEqual(intake.years_in('2024 to 2025'), intake.years_in('2024, 2025'))

    def test_a_season_that_is_over_is_no_new_program(self):
        self.assertIn('Summer 2026', intake.SCHEMA['lists']['Cycle'])  # for old records
        self.assertEqual([boards.program(f'{y} Investment Banking Summer Analyst') for y in (2026, 2027)], [None, ('Summer 2027', 'Summer analyst')])

    def test_only_a_page_for_students_settles_an_unclear_title(self):
        for text, want in {'Expected graduation between December 2026 and June 2027.': True, 'You are pursuing a bachelor’s degree and graduate in May 2027.': True, 'Currently enrolled at a university, class of 2027.': True,
                           'Expected graduation in 2027. 0-2 years of experience.': True, 'Over 50 years of experience. Graduating in 2027.': True,
                           'Minimum two years of investment banking experience. A graduate degree is a plus. Founded in 2005, Pell River advises companies.': False,
                           'Bachelor’s degree required, graduated in 2024 or earlier.': False, 'Expected graduation in 2024.': False, 'Graduating by 2027, with 2-3 years of relevant experience.': False}.items():
            self.assertEqual(watch.for_students(text, 'Full-time 2027'), want, text)

    def test_places(self):
        for place, title, want in [('New York, NY', '', 'US'), ('Toronto, ON', '', 'abroad'), ('', '2028 Summer Analyst Program – Toronto', 'abroad'), ('London, UK; New York, NY', '', 'US'), ('London, United Kingdom', '', 'UK'),
                                   ('Frankfurt, DE', '', 'abroad'), ('2 Locations', '2028 Summer Analyst', ''), ('Dublin, CA', '', 'US')]:
            self.assertEqual(boards.where(place, title)[0], want, (place, title))

    def test_deadlines_in_a_posting(self):
        for text, want in {
            'The application deadline for this role is December 28, 2026 at 9AM EST. More.': ('2026-12-28', True), 'Apply by January 3rd to be considered for this opportunity.': ('2027-01-03', False),
            'Posting End Date: \n24 Jan 2027': ('2027-01-24', True), 'Applications close on Sunday, January 3, at 11:59 PM PST.': ('2027-01-03', True), 'Applications close on Monday, January 3.': ('2027-01-03', False), '## Anticipated Posting Close Date:\nFeb 01, 2027\n---': ('2027-02-01', True), 'Application Deadline:\n01/03/2027\nAddress': ('2027-01-03', False), 'Applications will be accepted until 15 January 2027.': ('2027-01-15', True),
            'Apply by January 5, 2027 for New York. Apply by January 9, 2027 for Chicago.': ('2027-01-05', False), 'Ability to meet deadlines. The program starts June 7, 2027.': ('', False), 'Apply before the program begins June 7, 2027.': ('', False),
            'Applications will be accepted through January 31, 2027.': ('2027-01-31', True), 'Closing Date: 31-Jan-2027': ('2027-01-31', True),
            'Deadline for transcript upload is March 3, 2027.': ('2027-03-03', False), 'Offer deadline December 30, 2026.': ('2026-12-30', False), 'Apply by January 5, 2027.\nDeadline for transcript upload is March 3, 2027.': ('2027-01-05', True),
            'Applicants graduating by May 2028 may apply.': ('', False), 'The deadline was December 1, 2026.': ('', False), 'Programs will close once positions are filled.': ('', False),
        }.items():
            day, words, sure = boards.deadline(text, '2026-12-23')
            self.assertEqual((day, sure), want, text)
            self.assertTrue(not day or words.replace(' ', '') in text.replace('\n', '').replace(' ', ''))
        prior = 'Application Deadline:\n%s\nNote: Applications will be accepted until 11:59 PM on the day prior to the application deadline date above'
        self.assertEqual([boards.deadline(prior % d, '2026-12-23')[::2] for d in ('2027-01-01', '2026-12-24', '2026-12-23')], [('2026-12-31', True), ('2026-12-23', True), ('', False)])
        self.assertIn('day prior', boards.deadline(prior % '2027-01-01', '2026-12-23')[1])
        self.assertEqual(boards.passed(prior % '2026-12-23', '2026-12-23')[0], '2026-12-22')
        self.assertEqual([boards.last_day(x) for x in ('2027-01-15T05:00:00+00:00', '2027-01-01T06:00:00+00:00', '2027-01-16T04:59:00+00:00', '2027-01-15T23:59:00+00:00', None)], ['2027-01-14', '2026-12-31', '2027-01-15', '2027-01-15', ''])
        self.assertEqual(boards.not_yet('2028 Internship', 'Hello. Submitting your information is not a formal application, so wait. Bye.'), 'Submitting your information is not a formal application, so wait.')
        self.assertEqual(boards.told('<script type="application/ld+json">{"@type": "JobPosting", "validThrough": "2027-05-26", "description": "&lt;p&gt;Apply&lt;/p&gt;now"}</script>'), 'Apply\nnow')

    def test_one_wording_for_a_place(self):
        for given, want in {
            'HOUSTON, Texas, United States of America': 'Houston, TX', 'New York': 'New York, NY', 'New York City': 'New York, NY', 'NY-New York': 'New York, NY', 'New York New York': 'New York, NY', 'WASHINGTON DC': 'Washington, DC', 'Charlotte #2, NC': 'Charlotte, NC',
            'Minneapolis, MN - HQ': 'Minneapolis, MN', 'United States of America': 'United States', '2 Locations, United States of America': 'United States', 'Tysons Corner, VA': 'Tysons Corner, VA', 'Seattle, Washington': 'Seattle, WA',
            'New York, New York, United States, Stamford, Connecticut, United States': 'New York, NY; Stamford, CT', 'New York, NY; NEW YORK, New York, USA': 'New York, NY',
        }.items():
            self.assertEqual(boards.where(given, ''), ('US', want), given)
            self.assertEqual(boards.tidy(want), want)
        self.assertEqual(boards.named('Summer Analyst, AUSTİN and Boſton'), 'Austin, TX; Boston, MA')
        for given in ('New York, London', 'New York, NY / London', 'London or New York', 'Boston, London, Chicago, IL'):  # what is saved is tidied again on every read
            self.assertEqual(boards.tidy(boards.tidy(given)), boards.tidy(given), given)
        self.assertEqual(boards.where('London, Greater London, England, United Kingdom', ''), ('UK', 'London, UK'))
        self.assertEqual(boards.where('New York, London, or Hong Kong', ''), ('UK', 'New York, NY; London, UK'))
        self.assertEqual(boards.where('DE - Frankfurt', '')[0], 'abroad')
        self.assertEqual(boards.where('2 Locations', '2028 Summer Analyst Program - GCIB | San Francisco & Los Angeles, CA'), ('US', ''))
        self.assertEqual(boards.named('2028 Summer Analyst Program - GCIB | San Francisco & Los Angeles, CA'), 'San Francisco, CA; Los Angeles, CA')
        self.assertEqual((boards.named('2028 Summer Internship (Chicago/DC)'), boards.named('2028 Summer Analyst, London')), ('Chicago, IL; Washington, DC', ''))

    def test_a_place_has_no_street_address(self):
        for given, want in {
            'New York, NY; TX - Houston - 5847 San Felipe St Ste 3800; TN - Nashville - 1033 Demonbreun St Ste 500; IL - Chicago - One S Wacker Dr; GA - Atlanta - 3350 Riverwood Pkwy; NC - Charlotte - SouthPark; AL - Birmingham - 800 Shades Creek Pkwy':
                'New York, NY; Houston, TX; Nashville, TN; Chicago, IL; Atlanta, GA; Charlotte, NC; Birmingham, AL',
            'TX   Houston   5847 San Felipe St': 'Houston, TX', 'New York, 745 7th Avenue': 'New York, NY', 'Chicago, 190 South LaSalle Street': 'Chicago, IL', 'San Francisco, Four Embarcadero Center': 'San Francisco, CA', 'New York- 3rd Ave': 'New York, NY',
            'Harris Williams Boston - 1 Int (MA043); MA - Boston (02110)': 'Boston, MA', 'Harris Williams - San Francisco (CA233); CA - San Francisco (94104)': 'San Francisco, CA', 'Chicago Riverside Plaza; Denver Tech Center': 'Chicago, IL; Denver, CO',
            'Boston, MA; Washington DC, VA': 'Boston, MA; Washington, DC', 'New York City, Ny – U.S.': 'New York, NY',
            'New York - Park Avenue': 'New York, NY', '1 Bryant Park, New York, NY 10036': 'New York, NY', 'One Vanderbilt, New York, New York': 'New York, NY', 'New York, NY (Hybrid)': 'New York, NY', 'Newtown Square, PA': 'Newtown Square, PA', 'Winston-Salem, NC': 'Winston-Salem, NC',
        }.items():
            self.assertEqual(boards.where(given, ''), ('US', want), given)

    def test_one_spelling_for_a_city(self):
        for city, ways in {
            'McLean, VA': ('Mc Lean, VA', 'MCLEAN, VA', 'VA - McLean - 1650 Tysons Blvd'), 'St. Petersburg, FL': ('Saint Petersburg, FL', 'St Petersburg FL', 'FL - ST PETERSBURG'), 'St. Louis, MO': ('Saint Louis', 'St. Louis, Missouri', 'ST LOUIS, MO'),
            'Fort Lauderdale, FL': ('Ft Lauderdale, Florida, USA', 'Ft. Lauderdale, FL', 'FORT LAUDERDALE, FL'), 'Port St. Lucie, FL': ('Port Saint Lucie, FL',), 'Mount Laurel, NJ': ('Mt. Laurel, NJ',), "O'Fallon, MO": ('OFALLON, MO', "O'FALLON, MO"),
        }.items():
            self.assertEqual({way: boards.where(way, '')[1] for way in (city, *ways)}, dict.fromkeys((city, *ways), city))
        for title in ('2028 Summer Analyst, St Louis', '2028 Summer Analyst (Saint Louis)', '2028 Summer Analyst - St. Louis'):
            self.assertEqual(boards.named(title), 'St. Louis, MO')

    def test_several_places_in_one_line(self):
        for given, want in {
            'Boston, MA Chicago, IL Denver, CO': 'Boston, MA; Chicago, IL; Denver, CO', 'Chicago, IL, Cleveland, OH and New York, NY': 'Chicago, IL; Cleveland, OH; New York, NY', 'New York, New York - Stamford, Connecticut': 'New York, NY; Stamford, CT',
            'Chicago, New York, Seattle': 'Chicago, IL; New York, NY; Seattle, WA', 'Stamford/New York': 'Stamford, CT; New York, NY', 'New York / NY': 'New York, NY', 'NYC or Baltimore': 'New York, NY; Baltimore, MD', 'Rochester, New York': 'Rochester, NY',
            'Whippany, United States': 'Whippany', 'Portland, United States': 'Portland', 'US Remote': 'Remote', 'Baltimore, Maryland; Pennsylvania - Remote': 'Baltimore, MD; PA',  # what the board leaves out is not guessed
        }.items():
            self.assertEqual(boards.where(given, ''), ('US', want), given)

    def test_the_page_and_the_engine_check_values_alike(self):
        cases = json.loads((Path(__file__).resolve().parents[1] / 'ui/tests/cases.json').read_text(encoding='utf-8'))
        for type_, field, given, want, _ in cases['checks']:
            value, wrong = intake.check(type_, field, given, cases['today'])
            self.assertEqual((bool(wrong), value if want is not None else None), (want is None, want), (type_, field, given))
        self.assertEqual([bool(intake.check('material', 'File', n)[1]) for n in ('DCF guide (2).pdf', '../own.json', '..', 'a/b')], [False, True, True, True])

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

    def test_a_program_someone_changed_and_then_took_out_stays_out(self):
        said = lambda visa: row(1, page=True, words='', ends=False, maybe=[], form='', facts={'Visa sponsorship': (visa, 'As the posting says.')})
        self.run_(T.format(1, 1), a=[said('No')])
        self.at = T.format(2, 0)
        self.store.add([dict(id='c1', kind='change', type='program', record='PRG-0001', label='x', field='Visa sponsorship', old='No', value='Yes', source='', by='AB', at=self.at)], approve=True)
        self.assertEqual(self.programs()[0]['values']['Visa sponsorship'], 'Yes')
        for field in ('Visa sponsorship', ''):
            self.store.undo(next(a['id'] for a in self.store.view()['activity'] if a['record'] == 'PRG-0001' and a['field'] == field and not a['undone']))
        self.run_(T.format(3, 0), a=[said('Case by case')])
        self.assertEqual(self.programs(), [])
        own = load(self.private, 'own.json')  # and also while the edit itself still stands
        for x in own['activity']:
            x.pop('undone', None)
        self.assertNotIn('PRG-0001', [r['id'] for r in store.view(load(self.store.data, PUBLIC), own)['records']])

    def test_what_the_workbooks_brought_is_kept_from_ask(self):
        add = lambda by, *items: self.store.add([dict(x, by=by) for x in items], approve=True)
        change = lambda value, old, record='PRG-0001', n=1: dict(id=f'c{n}{value[:3]}', kind='change', type='program', record=record, label='x', field='Division', old=old, value=value, source='', at=self.at)
        add('XLSX', self.item('firm', {'Firm': 'Hidden Harbor', 'Website domain': 'hidden.example'}), change('Secret division', ''))
        hidden = next(r['id'] for r in self.store.view()['records'] if r['values'].get('Firm') == 'Hidden Harbor')
        add('CS', change('Mergers', 'Secret division', n=2), dict(change('Oslo', '', hidden, 3), type='firm', field='HQ'))
        self.assertEqual(self.store.view()['records'][-1]['values']['HQ'], 'Oslo')
        seen = self.store.for_ask()
        self.assertNotRegex(json.dumps(seen), 'Hidden|hidden|Secret|Oslo|XLSX')
        self.assertEqual(seen['held'], 2)
        self.assertNotIn('Mergers', json.dumps(seen))  # written over a kept value, so part of it may still be there

    def test_no_trace_of_the_workbooks_in_what_people_add_around_them(self):
        add = lambda by, item, approve=True: self.store.add([dict(item, by=by)], approve=approve)[0]['result']
        change = lambda n, field, old, value, type_='program', record='PRG-0001': dict(id=f'k{n}', kind='change', type=type_, record=record, label='x', field=field, old=old, value=value, source='', at=self.at)
        name = self.programs()[0]['values']['Program name']
        said = [add('XLSX', self.item('firm', {'Firm': 'Hidden Harbor', 'Website domain': 'hidden.example'})),
                add('XLSX', change(1, 'Division', '', 'Secret division')),
                add('CS', change(2, 'Division', '', 'Typed')),  # typed while the page still showed a blank
                add('XLSX', change(3, 'Program name', name, 'Secret 2028 Program')),
                add('CS', change(4, 'Visa sponsorship', '', 'Yes')), add('CS', change(5, 'Location', 'New York, NY', 'Boston, MA'), False),
                add('CS', self.item('question', {'Question': 'Why this firm?', 'Firm': 'Hidden Harbor'})),
                add('CS', self.item('question', {'Question': 'Why this program?', 'Program': 'Secret 2028 Program'})),
                add('CS', self.item('program', {'Program name': 'Typed Program', 'Firm': 'Hidden Harbor', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Expected'})),
                add('CS', self.item('program', {'Program name': 'Waiting Program', 'Firm': 'Hidden Harbor', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Expected'}), False),
                add('CS', self.item('question', {'Question': 'And at Pell?', 'Firm': 'Pell River'}))]
        self.assertEqual(said, ['saved', 'saved', 'waiting', 'saved', 'saved', 'added', 'saved', 'saved', 'saved', 'added', 'saved'])
        self.assertRegex(json.dumps(self.store.view()), 'Secret division here')
        seen = self.store.for_ask()
        self.assertNotRegex(json.dumps(seen), 'Hidden|hidden|Secret|XLSX')
        text = json.dumps(seen)
        for kept in (name, 'Boston, MA', 'Why this firm?', 'Typed Program', 'Waiting Program', 'Pell River'):
            self.assertIn(kept, text)
        self.assertEqual(next(r['values']['Firm'] for r in seen['records'] if r['values'].get('Question') == 'And at Pell?'), 'Pell River')

    def test_nothing_carried_over_from_the_workbooks_reaches_ask(self):
        """A workbook program the board lists later, prefilled pages, small corrections, and choices that nobody signed."""
        before = self.store.for_ask()
        add = lambda by, item, approve=True: self.store.add([dict(item, by=by)], approve=approve)[0]['result']
        n = iter(range(99))
        change = lambda field, old, value, record='PRG-0002', source='': dict(id=f'z{next(n)}', kind='change', type='program', record=record, label='SECRET label', field=field, old=old, value=value, source=source, at=self.at, note='SECRET note', quote='SECRET quote')
        with mock.patch.dict(intake.SCHEMA['lists'], copy.deepcopy(intake.SCHEMA['lists'])):
            self.store.alter({'list': 'Track', 'term': 'SECRET track'})
            self.store.alter({'list': 'Track', 'term': 'Shipping', 'by': 'CS'})
            self.assertEqual(add('XLSX', self.item('program', {'Program name': '2028 Tech Summer Analyst', 'Firm': 'Pell River', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened', 'Application link': 'https://secret.example/1', 'Division': 'SECRETDIV', 'Location': 'SECRETTOWN', 'Deadline': '2027-03-03', 'Track': 'SECRET track'}, source='https://secret.example/x')), 'saved')
            self.run_(T.format(3, 0), a=[row(1), row(2, '2028 Tech Summer Analyst')])
            self.at = T.format(3, 1)
            self.assertEqual(self.programs()[1]['values']['Division'], 'SECRETDIV')
            self.assertNotIn('PRG-A0001', [x['record'] for x in self.store.view()['activity']])  # its history goes with it
            said = [add('ED', change('Division', 'SECRETDIV', 'SECRETDIV and more', source='https://secret.example/x')), add('ED', change('Location', 'SECRETTOWN', 'Boston, MA', source='https://secret.example/1')),
                    add('ED', change('Deadline', '2027-03-03', '2027-03-09')), add('ED', change('Division', 'SECRETDIV and more', 'SECRETDIV again')), add('ED', change('Track', 'SECRET track', 'Shipping')),
                    add('ED', change('Visa sponsorship', '', 'Yes', source='https://www.secret.example/x/')), add('ED', change('Location', 'Boston, MA', 'SECRETTOWN too'), False),
                    add('ED', self.item('question', {'Question': 'What is new?', 'Program': 'Pell River, SECRETPROG'}), False)]
            self.assertEqual(said, ['saved'] * 6 + ['added'] * 2)
            seen = self.store.for_ask()
            text = json.dumps(seen)
            self.assertNotRegex(text, '(?i)secret|2027-03-03|XLSX')
            with tempfile.TemporaryDirectory() as folder:
                ask.snapshot(Path(folder), seen, {'threads': []})
                self.assertNotRegex(''.join(f.read_text(errors='replace') for f in Path(folder).iterdir()), '(?i)secret|2027-03-03|XLSX')
        values = next(r['values'] for r in seen['records'] if r['id'] == 'PRG-0002')
        self.assertEqual([values.get(k) for k in ('Deadline', 'Track', 'Visa sponsorship', 'Location')], ['2027-03-09', 'Shipping', 'Yes', 'New York, NY'])
        self.assertIn('What is new?', text)
        first = lambda page: [r for r in page['records'] if r['id'] != 'PRG-0002']
        self.assertEqual(first(seen), first(before))  # everything else is as it was

    def test_a_choice_added_to_a_kept_one_does_not_take_it_along(self):
        firm = next(r for r in self.store.view()['records'] if r['values'].get('Firm') == 'Pell River')
        change = lambda by, n, old, value: self.store.add([dict(id=f'm{n}', kind='change', type='firm', record=firm['id'], label='x', field='Firm type', old=old, value=value, source='', at=self.at, by=by)], approve=True)[0]['result']
        was = firm['values'].get('Firm type', '')
        self.assertEqual([change('XLSX', 1, was, 'Hedge fund'), change('AB', 2, 'Hedge fund', 'Hedge fund; Private credit')], ['saved', 'saved'])
        self.assertEqual(next(r for r in self.store.view()['records'] if r['id'] == firm['id'])['values']['Firm type'], 'Private credit; Hedge fund')
        seen = self.store.for_ask()
        self.assertEqual(next(r for r in seen['records'] if r['id'] == firm['id'])['values'].get('Firm type', ''), was)
        self.assertNotIn('Hedge fund', json.dumps([x for x in seen['activity'] if x['record'] == firm['id']]))
        reads = lambda: next(r for r in self.store.for_ask()['records'] if r['id'] == firm['id'])['values'].get('Firm type', '')
        self.assertEqual((change('AB', 3, 'Private credit; Hedge fund', 'Private credit'), reads()), ('saved', 'Private credit'))  # what the person put there, by itself
        self.assertEqual((change('XLSX', 4, 'Private credit', 'Merchant bank'), change('AB', 5, 'Merchant bank', 'Bulge bracket'), reads()), ('saved', 'saved', 'Bulge bracket'))  # another answer altogether

    def test_an_edit_that_waited_is_judged_by_what_its_writer_saw(self):
        firm = next(r['id'] for r in self.store.view()['records'] if r['values'].get('Firm') == 'Pell River')
        send = lambda by, n, type_, record, field, told, value: self.store.add([dict(id=f'w{n}', kind='change', type=type_, record=record, label='x', field=field, old=told, value=value, source='', at=self.at, by=by)], approve=True)[0]['result']
        reads = lambda record, field: next(r for r in self.store.for_ask()['records'] if r['id'] == record)['values'].get(field, '')
        self.assertEqual([send('XLSX', 1, 'firm', firm, 'Firm type', 'Elite boutique', 'Hedge fund'), send('CD', 2, 'firm', firm, 'Firm type', 'Hedge fund', 'Merchant bank'),
                          send('AB', 3, 'firm', firm, 'Firm type', 'Hedge fund', 'Hedge fund; Private credit')], ['saved', 'saved', 'waiting'])  # AB's page still showed the first
        self.store.decide(self.store.view()['queue'][0]['id'], 'approved')
        self.assertEqual(reads(firm, 'Firm type'), 'Merchant bank')
        self.assertEqual(send('XLSX', 4, 'program', 'PRG-0001', 'Location', 'New York, NY', 'Hushed Town'), 'saved')
        self.store.undo(self.store.view()['activity'][0]['id'])
        self.assertEqual(send('AB', 5, 'program', 'PRG-0001', 'Location', 'Hushed Town', 'Hushed Town, Boston'), 'waiting')
        self.store.decide(self.store.view()['queue'][0]['id'], 'approved')
        self.assertEqual(reads('PRG-0001', 'Location'), 'New York, NY')

    def test_a_choice_of_the_updater_or_of_a_joined_record_may_be_read(self):
        firm = next(r['id'] for r in self.store.view()['records'] if r['values'].get('Firm') == 'Pell River')
        send = lambda by, n, record, told, value: self.store.add([dict(id=f'u{n}', kind='change', type='firm', record=record, label='x', field='Firm type', old=told, value=value, source='', at=self.at, by=by)], approve=True)[0]['result']
        reads = lambda record: next(r for r in self.store.for_ask()['records'] if r['id'] == record)['values'].get('Firm type', '')
        was = lambda record: next(r for r in self.store.view()['records'] if r['id'] == record)['values'].get('Firm type', '')
        send('XLSX', 1, firm, was(firm), 'Elite boutique; Hedge fund')
        send('AB', 2, firm, was(firm), 'Elite boutique; Private credit')  # the updater says Elite boutique too
        self.assertEqual(reads(firm), was(firm))
        self.store.add([self.item('firm', {'Firm': n, 'Website domain': f'{n[:4].lower()}.example', **more}) for n, more in (('Left Partners', {'Firm type': 'Private equity'}), ('Kept Partners', {}))], approve=True)
        gone, kept = (next(r['id'] for r in self.store.view()['records'] if r['values'].get('Firm') == n) for n in ('Left Partners', 'Kept Partners'))
        self.store.merge(kept, gone)
        send('AB', 3, kept, 'Private equity', 'Private equity; Private credit')
        self.assertEqual((was(kept), reads(kept)), ('Private equity; Private credit',) * 2)

    def test_the_names_of_what_the_workbooks_added_are_kept_from_ask(self):
        """A field, a kind of record and a list, in every file the assistant gets and in what it is told. What people made is there."""
        kind = lambda name, prefix, field: {'type': fold_(name), 'make': dict(one=name, many=f'{name}s', menu=f'{name} menu', prefix=prefix, title='Title', link='Link', fields=[{'name': 'Title', 'kind': 'text'}, {'name': 'Link', 'kind': 'link'}, {'name': field, 'kind': 'text'}])}
        fold_ = lambda name: name.replace('-', '')
        with own_schema():
            for by, word, prefix in (('XLSX', 'hushed', 'HUS-'), ('AB', 'shared', 'SHA-')):
                self.store.alter({'list': f'{word} list', 'term': f'{word} choice', 'by': by})
                self.store.alter({'type': 'club', 'field': {'name': f'{word} tier', 'kind': 'list', 'list': f'{word} list'}, 'by': by})
                self.store.alter(dict(kind(f'{word}-thing', prefix, f'{word} words'), by=by))
            self.store.alter({'type': 'sharedthing', 'field': {'name': 'hushed extra', 'kind': 'text'}, 'by': 'XLSX'})
            self.store.alter({'type': 'club', 'field': {'name': 'Points at a list', 'kind': 'list', 'list': 'hushed list'}, 'by': 'AB'})
            self.store.alter({'type': 'club', 'field': {'name': 'Points at a kind', 'kind': 'ref', 'to': 'hushedthing'}, 'by': 'AB'})
            self.store.add([self.item('firm', {'Firm': 'Hushed Harbor', 'Website domain': 'hushed.example'}, by='XLSX')], approve=True)
            self.store.add([self.item('question', {'Question': 'Why us?'}, by='QZ')])
            self.store.add([self.item('question', {'Question': 'Why us?'}, by='VKJ', id='another')])
            seen = self.store.for_ask()
            with tempfile.TemporaryDirectory() as folder:
                said = ask.snapshot(Path(folder), seen, {'threads': []})
                given = said + ''.join(f.read_text(errors='replace') for f in Path(folder).iterdir())
            self.assertNotRegex(given, '(?i)hushed|XLSX|QZ|VKJ')
            for word in ('shared list', 'shared choice', 'shared tier', 'shared words', 'shared_things', 'Why us?'):
                self.assertIn(word, given)

    def test_the_workbooks_travel_by_name_to_a_copy_that_numbers_otherwise(self):
        add = lambda by, item: self.store.add([dict(item, by=by)], approve=True)[0]['result']
        n = iter(range(99))
        change = lambda type_, record, field, old, value, **k: dict(dict(id=f'w{next(n)}', kind='change', type=type_, record=record, label='x', field=field, old=old, value=value, source='', at=self.at), **k)
        pell = next(r['id'] for r in self.store.view()['records'] if r['values'].get('Firm') == 'Pell River')
        self.addCleanup(intake.SCHEMA['lists'].update, copy.deepcopy({'Track': intake.SCHEMA['lists']['Track']}))
        self.store.alter({'list': 'Track', 'term': 'Shipping'})
        said = [add('XLSX', self.item('school', {'School': 'Lake University', 'Country': 'United States', 'Website domain': 'lake.example'}, source='https://lake.example/careers')),
                add('XLSX', self.item('club', {'Club': 'Lake Capital', 'School': 'Lake University'})), add('XLSX', change('club', 'CLB-A0001', 'What it runs', '', 'Old words')), add('AB', change('club', 'CLB-A0001', 'What it runs', 'Old words', 'Words now')),
                add('XLSX', change('firm', pell, 'HQ', '', 'Oslo')), add('XLSX', change('program', 'PRG-0001', 'Track', '', 'Shipping')), add('XLSX', change('program', 'PRG-0001', 'Program name', '2028 Investment Banking Summer Analyst', '2028 Shipping Summer Analyst')),
                add('XLSX', self.item('question', {'Question': 'Why shipping?', 'Program': 'PRG-0001'})), add('XLSX', self.item('firm', {'Firm': 'Gone Partners', 'Website domain': 'gone.example'})), add('AB', self.item('question', {'Question': 'Mine alone?'}))]
        self.store.alter({'list': 'Track', 'term': 'Handmade', 'by': 'AB'})
        self.assertEqual(set(said), {'saved'}, said)
        self.store.undo(next(x['id'] for x in self.store.view()['activity'] if 'Gone' in x['label']))
        (self.private / 'logos').mkdir()
        (self.private / f'logos/{pell}.png').write_bytes(b'pell')
        with tempfile.TemporaryDirectory() as folder:
            other, there = Path(folder) / 'data', Path(folder) / 'private'
            shutil.copytree(self.data, other)
            public = json.loads((other / 'crm.json').read_text().replace(pell, 'FRM-900').replace('PRG-0001', 'PRG-0700'))
            save(other, 'crm.json', public)
            told = workbooks.export(self.store, other)
            text = (other / 'workbooks.json').read_text()
            self.assertEqual((told['records'], told['corrections'], told['logos'], told['left_out']['names_and_contacts']), (3, 3, 1, 0))
            self.assertNotRegex(text, f'Old words|Words now|Handmade|Gone|Mine|AB|{pell}|PRG-')
            copy_ = Store(other, there, lambda: self.at)
            copy_.settle_in()
            self.assertGreater(workbooks.bring_in(copy_), 0)
            self.assertEqual((workbooks.bring_in(copy_), workbooks.bring_in(Store(other, self.private, lambda: self.at))), (0, 0))  # once, and never where they came from
            page = {(r['type'], store.title_of(r)): r for r in copy_.view()['records']}
            self.assertEqual((page['firm', 'Pell River']['id'], page['firm', 'Pell River']['values']['HQ']), ('FRM-900', 'Oslo'))
            self.assertEqual((page['program', '2028 Shipping Summer Analyst']['id'], page['program', '2028 Shipping Summer Analyst']['values']['Track'], page['question', 'Why shipping?']['values']['Program']), ('PRG-0700', 'Shipping', 'PRG-0700'))
            self.assertEqual(page['club', 'Lake Capital']['values'], {'Club': 'Lake Capital', 'School': 'Lake University'})
            self.assertNotRegex(json.dumps(copy_.for_ask()['records'] + copy_.for_ask()['activity']), 'Lake|Oslo|[Ss]hipping|Words')
            self.assertEqual(workbooks.logos(other), {'firm-pell-river': 'firm-pell-river.png'})
            # The file changed since: only the difference comes in, and never over a person's own answer.
            copy_.add([change('firm', 'FRM-900', 'HQ', 'Oslo', 'Rome', by='AB')], approve=True)
            (other / 'workbooks.json').write_text(text.replace('Oslo', 'Bergen').replace('"Club": "Lake Capital"', '"Club": "Lake Capital", "What it runs": "Words later"'))
            self.assertEqual(workbooks.bring_in(copy_), 1)
            page = {(r['type'], store.title_of(r)): r['values'] for r in copy_.view()['records']}
            self.assertEqual((page['firm', 'Pell River']['HQ'], page['club', 'Lake Capital']['What it runs']), ('Rome', 'Words later'))

    def test_what_is_wall_street_preps_own_is_not_made_public(self):
        """Its relationships and club tiers stay here, whether they are a field, a text, a source or a choice. The rest of the record goes."""
        change = lambda type_, record, field, value: dict(id=f'p{field[:3]}{record}', kind='change', type=type_, record=record, label='x', field=field, old='', value=value, source='', by='XLSX', at=self.at)
        with own_schema():
            for c in ({'list': 'Club list tier', 'terms': ['Tier 7', 'Tier 8']}, {'type': 'club', 'field': {'name': 'Club list tier', 'kind': 'list', 'list': 'Club list tier'}},
                      {'type': 'school', 'field': {'name': 'Wall Street Prep relationship', 'kind': 'text'}}, {'type': 'school', 'field': {'name': 'Career office', 'kind': 'text', 'ask': 'Secret, for WSP'}},
                      {'list': 'Evidence type', 'terms': ['Employment report', 'Wall Street Prep data']}, {'list': 'Evidence type', 'term': 'WSP survey'},
                      {'type': 'hiring', 'field': {'name': 'Evidence', 'kind': 'list', 'list': 'Evidence type'}}):
                self.store.alter(dict(c, by='XLSX'))
            add = lambda type_, values, **k: self.store.add([self.item(type_, values, by='XLSX', **k)], approve=True)[0]
            said = [add('school', {'School': 'Lake University', 'Country': 'United States', 'Website domain': 'lake.example', 'Career office': 'Lake Careers', 'Wall Street Prep relationship': 'Secret licence'}),
                    add('club', {'Club': 'Lake Capital', 'School': 'Lake University', 'Club list tier': 'Tier 7', 'Notes': 'Secret: a WSP partner.'}),
                    add('hiring', {'What it shows': 'Members placed', 'School': 'Lake University', 'Firm': 'Pell River', 'Evidence': 'Employment report', 'Who may see': 'Wall Street Prep only'}),
                    add('material', {'Title': 'Lake plan', 'What it covers': 'Secret, by Wall Street Prep.'}), add('material', {'Title': 'Lake network', 'Link': 'https://network.example', 'What it covers': 'Secret, from the Wall Street Prep club list.'}),
                    add('material', {'Title': 'WSP secret plan', 'Link': 'https://plan.example'}),
                    *(add('material', {'Title': f'Lake note {n}', 'Link': f'https://note{n}.example', 'What it covers': f'Secret, by {said}.'}) for n, said in enumerate(('WallStreetPrep', 'wallstreetprep.com', 'Wall-Street-Prep', 'Wall St. Prep', 'WSP_2027', 'W.S.P', 'WSPs'))),
                    add('firm', {'Firm': 'WallStreetPrep secret', 'Website domain': 'secret.example'}),
                    add('question', {'Question': 'Why lakes?'}, quote='Secret, says WSP.')]
            self.assertEqual({x['result'] for x in said}, {'saved'}, said)
            firm = next(r['id'] for r in self.store.view()['records'] if r['values'].get('Firm') == 'Pell River')
            self.assertEqual(self.store.add([change('firm', firm, 'Notes', 'Secret, says WSP.')], approve=True)[0]['result'], 'saved')
            told = workbooks.export(self.store, self.data)
            text = (self.data / 'workbooks.json').read_text()
        self.assertNotRegex(text, r'Secret|secret|plan|WSP|Tier|tier|Wall Street Prep (?!only)')
        wrote = {r['type']: r['values'] for r in json.loads(text)['records']}
        self.assertEqual(wrote['school'], {'School': 'Lake University', 'Country': 'United States', 'Website domain': 'lake.example', 'Career office': 'Lake Careers'})
        self.assertEqual(wrote['club'], {'Club': 'Lake Capital', 'School': 'Lake University'})
        self.assertEqual((wrote['hiring']['Evidence'], wrote['hiring']['Who may see']), ('Employment report', 'Wall Street Prep only'))  # who may see it is a rule for readers, not a secret
        self.assertEqual([r['values'] for r in json.loads(text)['records'] if r['type'] == 'material'], [{'Title': 'Lake network', 'Link': 'https://network.example'}, *({'Title': f'Lake note {n}', 'Link': f'https://note{n}.example'} for n in range(7))])
        self.assertEqual(wrote['question'], {'Question': 'Why lakes?'})
        self.assertIn({'list': 'Evidence type', 'terms': ['Employment report']}, json.loads(text)['fields'])
        self.assertIn({'type': 'school', 'field': {'name': 'Career office', 'kind': 'text'}}, json.loads(text)['fields'])  # without its question, so that a copy has a place for the values
        for fine in ('Cornwall St. Prep School', 'Stonewall Street Prep', 'Wall Street, preparing students'):
            self.assertIsNone(workbooks.OURS.search(fine), fine)
        self.assertEqual(told['left_out']['wall_street_prep'], 16)

    def test_what_people_said_stays_with_them(self):
        """Out: nothing that only people added, under the workbook's names. In: a workbook row never replaces what a person typed."""
        add = lambda by, item, to=None: (to or self.store).add([dict(item, by=by)], approve=True)[0].get('record')
        change = lambda type_, record, field, old, value: dict(id=f'x{field[:3]}{value[:5]}'.replace(' ', ''), kind='change', type=type_, record=record, label='x', field=field, old=old, value=value, source='', at=self.at)
        uni = self.item('school', {'School': 'Lake University', 'Country': 'United States', 'Website domain': 'lake.example'})
        own_uni = add('AB', self.item('school', {'School': 'Mine College', 'Country': 'United States', 'Website domain': 'mine.example'}))
        lake = add('XLSX', uni)
        add('XLSX', self.item('club', {'Club': 'Lake Capital', 'School': 'Lake University', 'What it runs': 'A fund', 'Website': 'https://lakecap.example'}))
        add('XLSX', self.item('club', {'Club': 'Gone Club', 'School': 'Lake University'}))
        add('XLSX', self.item('club', {'Club': 'Stray Club', 'School': 'Mine College'}))
        add('AB', change('school', lake, 'School', 'Lake University', 'Mine Renamed'))
        (self.private / 'logos').mkdir()
        for i in (own_uni, lake):
            (self.private / f'logos/{i}.png').write_bytes(b'x')
        with tempfile.TemporaryDirectory() as folder:
            data = Path(folder) / 'data'
            shutil.copytree(self.data, data)
            told = add('XLSX', self.item('program', {'Firm': 'Pell River', 'Program name': '2028 Spring Program', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Expected', 'Expected window': 'early Jan 2027', 'Verification': 'Not confirmed. An estimate by Trackr US 2028.'}))
            workbooks.export(self.store, data)
            text = (data / 'workbooks.json').read_text()
            self.assertNotRegex(text, 'Mine|Stray|Trackr|early Jan')
            old = Store(data, self.private, lambda: self.at)  # the copy it came from keeps what it knows, whatever it has brought in
            own = load(self.private, 'own.json')
            save(self.private, 'own.json', dict(own, brought=[]))
            workbooks.bring_in(old)
            self.assertEqual({k: v for k, v in next(r for r in old.view()['records'] if r['id'] == told)['values'].items() if k in ('Expected window', 'Verification')}, {'Expected window': 'early Jan 2027', 'Verification': 'Not confirmed. An estimate by Trackr US 2028.'})
            self.assertEqual([f.name for f in (data / 'logos').iterdir()], ['school-lake-university.png'])
            copy_ = Store(data, Path(folder) / 'private', lambda: self.at)
            add('AB', uni, copy_)
            add('AB', self.item('club', {'Club': 'Lake Capital', 'School': 'Lake University', 'What it runs': 'My words'}), copy_)
            workbooks.bring_in(copy_)
            clubs = lambda: {r['values']['Club']: r['values'] for r in copy_.view()['records'] if r['type'] == 'club'}
            self.assertEqual(clubs()['Lake Capital'], {'Club': 'Lake Capital', 'School': 'Lake University', 'What it runs': 'My words', 'Website': 'https://lakecap.example'})
            copy_.undo(next(x['id'] for x in copy_.view()['activity'] if 'Gone' in x['label']))
            (data / 'workbooks.json').write_text(text.replace('"Club": "Gone Club"', '"Club": "Gone Club", "What it runs": "Later"'))
            workbooks.bring_in(copy_)
            self.assertEqual(set(clubs()), {'Lake Capital'})
            there = next(r['id'] for r in copy_.view()['records'] if r['type'] == 'club')
            add('AB', change('club', there, 'Club', 'Lake Capital', 'Lake Fund'), copy_)
            (data / 'workbooks.json').write_text(text.replace('A fund', 'Another fund').replace('https://lakecap', 'https://new.lakecap'))
            workbooks.bring_in(copy_)
            (data / 'logos/club-lake-university-lake-capital.png').write_bytes(b'x')
            self.assertEqual(workbooks.pictures(copy_.view(), data)[there], 'club-lake-university-lake-capital.png')
            self.assertEqual(clubs(), {'Lake Fund': {'Club': 'Lake Fund', 'School': 'Lake University', 'What it runs': 'My words', 'Website': 'https://new.lakecap.example'}})
        with tempfile.TemporaryDirectory() as folder:  # taking out their own does not keep the workbook's out
            copy_ = Store(self.data, Path(folder), lambda: self.at)
            (self.data / 'workbooks.json').write_text(text)
            mine = add('AB', uni, copy_)
            copy_.undo(next(x['id'] for x in copy_.view()['activity'] if x['record'] == mine))
            workbooks.bring_in(copy_)
            self.assertIn('Lake University', [r['values'].get('School') for r in copy_.view()['records'] if r['type'] == 'school'])

    def test_ask_can_be_switched_off(self):
        with mock.patch.dict(os.environ, CRM_ASK='off'), mock.patch.object(ask, 'codex', side_effect=AssertionError):
            for q, part in (('What closes next?', 'plain'), ('Draft an email', 'error')):
                said = {}
                ask.answer(self.store, {'text': q}, said.update)
                self.assertEqual((said.get('plain') or said)['why'], 'off')
                self.assertIn(part, said)

    def test_a_firm_and_its_program_together(self):
        firm = self.item('firm', {'Firm': 'Harbor Field', 'Website domain': 'harbor.example'}, id='f1', source='https://harbor.example')
        prog = self.item('program', {'Firm': 'Harbor Field', 'Program name': 'Summer Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened'}, id='p1', needs='f1', source='https://harbor.example/jobs/77')
        self.assertEqual({x['result'] for x in self.store.add([prog, firm], approve=True)}, {'saved'})

    def test_names_of_people_and_contacts_are_refused(self):
        self.assertEqual(self.store.add([self.item('question', {'Question': 'Why us?', 'Good answer': 'Ask jo@pell.example'})], approve=True)[0]['result'], 'refused')

    def change(self, value):
        old = self.programs()[0]['values'].get('Deadline', '')
        return dict(id=f'c{value}', kind='change', type='program', record='PRG-0001', label='x', field='Deadline', old=old, value=value, source='https://pell.example/dates', by='AB', at=self.at)

    def test_a_persons_answer_stays_until_the_firms_page_changes(self):
        self.store.add([self.change('2027-01-30')], approve=True)
        self.assertEqual(self.programs()[0]['values']['Deadline'], '2027-01-30')
        self.run_(T.format(3, 0), a=[row(1, due='2027-02-05')])
        self.at = T.format(3, 1)
        self.assertEqual((self.programs()[0]['values']['Deadline'], self.store.view()['queue']), ('2027-02-05', []))

    def test_what_a_person_added_first_follows_the_board_once_it_has_it(self):
        new = self.item('program', {'Firm': 'Pell River', 'Program name': '2028 Restructuring Summer Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened', 'Deadline': '2027-01-31'}, source='https://pell.example/dates')
        self.store.add([new], approve=True)
        find = lambda: next(p for p in self.programs() if 'Restructuring' in p['values']['Program name'])['values']
        self.run_(T.format(3, 0), a=[row(1), row(2, '2028 Restructuring Summer Analyst', due='2027-01-10')])
        self.assertEqual((find()['Deadline'], self.store.view()['queue']), ('2027-01-10', []))
        self.run_(T.format(4, 0), a=[row(1), row(2, '2028 Restructuring Summer Analyst', due='2027-01-12')])
        self.assertEqual(find()['Deadline'], '2027-01-12')
        for hour in (3, 6):
            self.run_(T.format(5, hour), a=[row(1)])
        self.assertEqual(find()['Status'], 'Closed')  # that part follows the board

    def test_undoing_an_approved_find_puts_it_aside_again(self):
        watch.leads([dict(firm='Pell River', title='2028 Restructuring Summer Analyst', place='New York, NY', link='https://pell.example/jobs/7')], self.data, self.at)
        q, = self.store.view()['aside']
        record = self.store.decide(q['id'], 'approved')[0]['record']
        self.assertEqual(self.store.view()['aside'], [])
        self.store.undo(self.store.view()['activity'][0]['id'])
        self.assertEqual([x['id'] for x in self.store.view()['aside']], [q['id']])
        self.assertNotIn(record, [r['id'] for r in self.programs()])
        self.store.decide(q['id'], 'approved')

    def test_two_answers_for_one_field_are_one_decision(self):
        self.store.add([dict(self.change('2027-01-30'), source=''), dict(self.change('2027-01-31'), source='', by='CD')])
        one, two = self.store.view()['queue']
        self.assertRaises(Refused, self.store.decide, one['id'], 'approved', 'not a link')
        self.store.decide(one['id'], 'approved', 'https://pell.example/dates')
        v = self.store.view()
        self.assertEqual((v['queue'], v['activity'][0]['source']), ([], 'https://pell.example/dates'))
        self.store.undo(v['activity'][0]['id'])
        self.assertEqual(len(self.store.view()['queue']), 2)

    def test_a_person_s_word_is_enough_without_a_page(self):
        self.run_(T.format(1, 0), a=[row(1)])
        r = self.programs()[0]
        said, = self.store.add([dict(id='x', type='program', kind='change', record=r['id'], label='', field='Division', old='', value='Healthcare', by='AB', at=self.at, source='')], approve=True)
        x = self.store.view()['activity'][0]
        self.assertEqual((said['result'], x['by'], x['source'], self.programs()[0]['values']['Division']), ('saved', 'AB', '', 'Healthcare'))
        self.store.undo(x['id'])
        self.assertNotIn('Division', self.programs()[0]['values'])

    def test_links_that_differ_only_after_the_question_mark(self):
        key = intake.link_key
        self.assertNotEqual(key('https://a.example/apply?job=12'), key('https://a.example/apply?job=13'))
        self.assertEqual(key('https://a.example/apply?b=2&a=1'), key('https://www.a.example/Apply/?a=1&lang=en&b=2'))
        self.assertEqual(key('https://a.example/jobs/12345?x=1'), key('https://a.example/jobs/12345'))
        self.assertNotEqual(key('https://a.example/#/job/1'), key('https://a.example/#/job/2'))

    def test_a_year_in_a_link_is_not_the_job_s_number(self):
        key = intake.link_key
        for a, b in (('jobs/2028-summer-analyst-sales/', 'jobs/2028-summer-analyst-trading/'), ('jobs/2028/sales', 'jobs/2028/trading'), ('Sales_2028-Summer', 'Trading_2028-Summer'), ('Sales_2028', 'Trading_2028')):
            self.assertNotEqual(key(f'https://a.example/{a}'), key(f'https://a.example/{b}'))
        for a, b in (('jobs/20281234-sales', 'jobs/20281234'), ('jobs/4028-sales', 'jobs/4028'), ('job/NY/Sales_2028-1234', 'job/Sales_2028-1234')):
            self.assertEqual(key(f'https://a.example/{a}'), key(f'https://a.example/{b}'))
        sales, trading = ({'Program name': f'2028 Summer Analyst, {x}', 'Firm': 'Pell', 'Application link': f'https://pell.example/jobs/2028-summer-analyst-{x}/'} for x in ('sales', 'trading'))
        self.assertIsNone(intake.twin('program', trading, [{'type': 'program', 'values': sales}]))

    def test_only_the_page_s_own_words_are_quoted(self):
        self.run_(T.format(4, 0), a=[row(1, due='2027-02-05'), row(2, 'Another 2028 Summer Analyst')])
        self.assertEqual({x['quote'] for x in self.store.view()['activity']}, {''})

    def test_a_material_needs_its_file_to_have_arrived(self):
        guide = self.item('material', {'Title': 'DCF guide', 'File': 'dcf.pdf'})
        self.assertEqual(self.store.add([guide], approve=True)[0]['result'], 'waiting')
        (self.private / 'files').mkdir()
        (self.private / 'files/dcf.pdf').write_bytes(b'x')
        self.store.decide(self.store.view()['queue'][0]['id'], 'approved')
        self.assertIn('dcf.pdf', [r['values'].get('File') for r in self.store.view()['records']])

    def test_fields_choices_and_kinds_people_add_stay(self):
        with own_schema():
            self.store.alter({'list': 'Dress code', 'terms': ['Formal', 'Casual', 'formal']})
            self.store.alter({'type': 'program', 'field': {'name': 'Dress code', 'kind': 'list', 'list': 'Dress code', 'need': True, 'junk': 1}})
            self.store.alter({'type': 'visit', 'make': {'one': 'visit', 'many': 'visits', 'menu': 'Visits', 'prefix': 'VIS-', 'title': 'Name', 'link': 'Link', 'columns': ['Link'], 'fields': [{'name': 'Name', 'kind': 'text', 'need': True}, {'name': 'Link', 'kind': 'link'}]}})
            self.assertEqual(self.store.add([self.item('visit', {'Name': 'Superday week'})], approve=True)[0]['record'], 'VIS-A0001')
            for bad in ({'type': 'program', 'field': {'name': 'deadline', 'kind': 'text'}}, {'type': 'program', 'field': {'name': 'X', 'kind': 'script'}}, {'type': 'program', 'field': {'name': '<b>', 'kind': 'text'}}, {'type': 'firm', 'make': {}}, {}):
                self.assertRaises(Refused, self.store.alter, bad)
        with own_schema():
            self.assertNotIn('visit', intake.TYPES)
            self.store.fields()  # the next time the app starts
            self.assertEqual((intake.SCHEMA['lists']['Dress code'], intake.TYPES['program']['fields'][-1]), (['Formal', 'Casual'], {'name': 'Dress code', 'kind': 'list', 'list': 'Dress code'}))
            self.assertIn('Superday week', [r['values'].get('Name') for r in self.store.view()['records']])

    def test_the_app_goes_on_from_its_own_copy(self):
        self.run_(T.format(1, 0), a=[row(1)])
        save(self.data, 'openings.json', [{'firm': 'Pell River', 'on': '2027-01-05', 'url': ''}])
        self.store.settle_in()
        own = self.private / 'data'
        self.assertEqual(self.store.data, own)
        watch.run([A], lambda *_: ([row(1), row(2, 'Another 2028 Summer Analyst')], ''), own, T.format(1, 6), 0)
        self.run_(T.format(9, 0), a=[row(1), row(3, 'A third 2028 Summer Analyst')])  # what came with the folder is newer now: still not mixed in
        self.store.settle_in()
        self.assertEqual([r['values']['Program name'] for r in self.programs()], ['2028 Investment Banking Summer Analyst', 'Another 2028 Summer Analyst'])
        self.assertEqual(self.store.view()['openings'][0]['on'], '2027-01-05')

    def test_two_people_editing_one_value(self):
        self.run_(T.format(1, 0), a=[row(1)])
        r = self.programs()[0]
        edit = lambda who, old, new, n: self.store.signed({'id': who, 'by': who}).add([dict(id=f'{who}-{n}', type='program', kind='change', record=r['id'], label='', field='Location', old=old, value=new, by='ZZ', at=self.at, source='https://pell.example/jobs/1001')], approve=True)[0]
        place = r['values']['Location']
        self.assertEqual(edit('AB', place, 'Boston', 1)['result'], 'saved')
        self.assertEqual(self.store.view()['activity'][0]['by'], 'AB')  # not what the message said
        said = edit('CD', place, 'Chicago', 1)
        self.assertEqual((said['result'], self.programs()[0]['values']['Location']), ('waiting', 'Boston'))
        self.assertIn('AB saved Boston here while CD was typing Chicago', said['why'])
        self.assertEqual(edit('CD', 'Boston', 'Chicago', 2)['result'], 'saved')  # CD has seen it now
        self.assertEqual((self.programs()[0]['values']['Location'], self.store.view()['queue']), ('Chicago', []))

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

    def test_two_records_of_one_club_become_one_and_one_undo_brings_both_back(self):
        self.store.add([self.item('school', {'School': n, 'Website domain': f'{n.split()[0].lower()}.example', 'Country': 'United States'}) for n in ('Hollis University', 'Carrow College')], approve=True)
        club = lambda name, **k: self.item('club', {'School': 'Hollis University', 'Club': name, **k}, source='https://hollis.example/' + name.split()[0].lower())
        self.store.add([club('Morrow Investment Club', Website='https://morrow.example'), club('Morrow Investments (formerly Fern Fund)', Type='Investing/Fund', **{'Year founded': '2019'}), self.item('hiring', {'What it shows': 'Members placed', 'School': 'Hollis University', 'Firm': 'Pell River'})], approve=True)
        rec = lambda kind: {r['id']: r['values'] for r in self.store.view()['records'] if r['type'] == kind}
        keep, drop = rec('club')
        h, = rec('hiring')
        self.store.add([dict(id='h1', kind='change', type='hiring', record=h, label='x', field='Club', old='', value='Morrow Investments (formerly Fern Fund)', source='', by='AB', at=self.at)], approve=True)
        before = self.store.view()['records']
        self.at = T.format(2, 1)
        self.store.merge(keep, drop, also={'Notes': 'Formerly Fern Fund.'})
        self.assertEqual(rec('club'), {keep: {'School': 'Hollis University', 'Club': 'Morrow Investment Club', 'Website': 'https://morrow.example', 'Type': 'Investing/Fund', 'Year founded': '2019', 'Notes': 'Formerly Fern Fund.'}})
        self.assertEqual(rec('hiring')[h]['Club'], 'Morrow Investment Club')
        x = next(a for a in self.store.view()['activity'] if a.get('into'))
        self.assertEqual((x['record'], x['was'], x['old']), (keep, drop, 'Morrow Investments (formerly Fern Fund)'))
        self.assertRaises(Refused, self.store.merge, keep, keep)
        self.assertRaises(Refused, self.store.merge, keep, h)
        self.at = T.format(2, 2)
        self.store.add([dict(id='c9', kind='change', type='club', record=keep, label='x', field='Status', old='', value='Active', source='', by='AB', at=self.at)], approve=True)
        self.store.undo(x['id'])  # something newer was saved, and both are back all the same
        self.assertEqual(set(rec('club')), {keep, drop})
        self.assertNotIn('Year founded', rec('club')[keep])
        self.assertEqual(rec('club')[drop], next(r['values'] for r in before if r['id'] == drop))
        self.assertEqual(rec('hiring')[h]['Club'], 'Morrow Investments (formerly Fern Fund)')  # and what named it names it again

    def two_programs(self):
        """PRG-0001 and PRG-0002, each with what its posting says. The second one's deadline moved once."""
        said = lambda n, title, due, pay: row(n, title, due=due, page=True, words='', ends=False, maybe=[], form='', facts={'Pay': (pay, f'The base salary is {pay}.')})
        for at, due in ((T.format(1, 1), '2027-04-30'), (T.format(1, 2), '2027-03-15')):
            self.run_(at, a=[said(1, '2028 Investment Banking Summer Analyst', '2027-02-01', '$110,000 a year'), said(2, '2028 Banking Summer Analyst', due, '$85,000 a year')])
        self.at = T.format(2, 0)
        return ['PRG-0001', 'PRG-0002']

    def set(self, record, field, old, value, type_='program', **k):
        return self.store.add([dict(dict(id=f'{record}{field}{value}'.replace(' ', '').replace('$', '').replace(',', '').replace('/', '')[:40], kind='change', type=type_, record=record, label='x', field=field, old=old, value=value, source='', by='AB', at=self.at), **k)], approve=True)[0]

    def test_a_joined_program_keeps_its_own_values_and_their_source(self):
        keep, drop = self.two_programs()
        self.store.add([self.item('question', {'Question': 'Why this program?', 'Firm': 'Pell River', 'Program': drop})], approve=True)
        self.assertEqual(self.set(keep, 'Location', 'New York, NY', 'Boston, MA')['result'], 'saved')
        self.at = T.format(2, 1)
        self.assertEqual(self.set(drop, 'Location', 'New York, NY', 'Chicago, IL')['result'], 'saved')
        self.at = T.format(2, 2)
        self.store.merge(keep, drop)
        page = self.store.view()
        r, = (r for r in page['records'] if r['type'] == 'program')
        self.assertEqual((r['id'], r['values']['Pay'], r['from']['Pay']['quote']), (keep, '$110,000 a year', 'The base salary is $110,000 a year.'))
        self.assertEqual([x['values']['Program'] for x in page['records'] if x['type'] == 'question'], [keep])  # it is named by its number
        moved = next(x for x in page['activity'] if x.get('was') == drop and x['field'] == 'Deadline')
        self.assertRaises(Refused, self.store.undo, moved['id'])  # that was the other one's
        self.assertEqual(self.programs()[0]['values']['Deadline'], '2027-02-01')
        self.store.undo(next(x['id'] for x in page['activity'] if x['value'] == 'Boston, MA'))  # the other one's newer edit is not in the way
        self.assertEqual(self.programs()[0]['values']['Location'], 'New York, NY')
        self.store.undo(next(x['id'] for x in page['activity'] if x.get('into')))
        self.assertEqual([x['values']['Program'] for x in self.store.view()['records'] if x['type'] == 'question'], [drop])

    def test_taking_back_the_boards_answer_brings_the_persons_again(self):
        said = lambda day, pay: row(1, due=day, page=True, words='', ends=False, maybe=[], form='', facts={'Pay': (pay, f'It pays {pay}.')} if pay else {})
        self.run_(T.format(1, 1), a=[said('2027-01-20', '')])
        self.at = T.format(2, 0)
        self.set('PRG-0001', 'Deadline', '2027-01-20', '2027-02-10')
        self.set('PRG-0001', 'Pay', '', '$90,000 a year')
        self.run_(T.format(3, 0), a=[said('2027-01-25', '$95,000 a year')])
        now = lambda: [self.programs()[0]['values'][f] for f in ('Deadline', 'Pay')]
        self.assertEqual(now(), ['2027-01-25', '$95,000 a year'])
        for field in ('Deadline', 'Pay'):  # the second comes from the posting's own words, and has a line to press as well
            self.store.undo(next(x['id'] for x in self.store.view()['activity'] if x['field'] == field and x['by'] == 'watcher' and not x['undone']))
        self.assertEqual(now(), ['2027-02-10', '$90,000 a year'])
        self.run_(T.format(4, 0), a=[said('2027-01-28', '$95,000 a year')])  # the page changed anew
        self.assertEqual(now(), ['2027-01-28', '$90,000 a year'])

    def test_a_day_that_is_only_a_guess_never_replaces_a_persons(self):
        said = row(1, page=True, words='', ends=False, form='', facts={}, maybe=['2027-01-20', 'Apply by January 20 or February 20.'])
        self.set('PRG-0001', 'Deadline', '', '2027-02-20')
        self.run_(T.format(3, 0), a=[said])
        self.assertEqual(self.programs()[0]['values']['Deadline'], '2027-02-20')
        self.store.undo(next(x['id'] for x in self.store.view()['activity'] if x['field'] == 'Deadline' and x['by'] == 'watcher'))
        self.assertEqual(self.programs()[0]['values']['Deadline'], '2027-02-20')
        self.store.undo(next(x['id'] for x in self.store.view()['activity'] if x['value'] == '2027-02-20'))
        own = load(self.private, 'own.json')
        own['decided'] = {store.digest('deadline', 'PRG-0001', '2027-01-20'): 'rejected'}  # a no from when such a day waited for a person
        save(self.private, 'own.json', own)
        self.assertNotIn('Deadline', self.programs()[0]['values'])

    def test_a_guessed_day_says_that_it_is_one(self):
        workday = dict(A, id='w', provider='workday')
        posting = dict(role='2028 Markets Summer Analyst', url='https://pell.example/w/1', location='New York, NY', posted='', deadline='')
        def look(at, text):
            self.at = at
            with mock.patch.object(boards, 'read', lambda *_: [dict(posting)]), mock.patch.object(boards, 'detail', lambda *_: {'text': text, 'due': ''}):
                watch.run([workday], watch.read, self.data, at, 0, sites=object())
            return next((x['value'], x['why'], x['quote']) for x in self.store.view()['activity'] if x['field'] == 'Deadline')
        self.assertEqual(look(T.format(3, 0), 'Apply by January 20.'), ('2027-01-20', store.GUESS, 'Apply by January 20.'))  # of a program that is new
        self.assertEqual(look(T.format(4, 0), 'Apply by January 25.'), ('2027-01-25', store.GUESS, 'Apply by January 25.'))  # and not the day the board takes it down

    def test_a_club_that_waits_because_of_its_name_can_be_approved(self):
        self.store.add([self.item('school', {'School': 'Hollis University', 'Website domain': 'hollis.example', 'Country': 'United States'})], approve=True)
        club = lambda name, by: self.store.add([self.item('club', {'School': 'Hollis University', 'Club': name}, by=by)], approve=True)[0]['result']
        self.assertEqual([club('Hollis Investment Group', 'AB'), club('Hollis Investment Club', 'AI')], ['saved', 'waiting'])
        q, = self.store.view()['queue']
        self.assertEqual(self.store.decide(q['id'], 'approved')[0]['result'], 'saved')

    def test_the_public_copy_after_two_records_became_one(self):
        out = lambda: sorted((json.loads(l.rstrip(',')) for l in (self.data / 'workbooks.json').read_text().splitlines() if l.startswith('  {"type"')), key=str)
        self.store.add([self.item('school', {'School': 'Hollis University', 'Website domain': 'hollis.example', 'Country': 'United States'}, by='XLSX')], approve=True)
        club = lambda name, by, **k: self.store.add([self.item('club', {'School': 'Hollis University', 'Club': name, **k}, by=by)], approve=True)[0]['record']
        theirs = club('Hollis Finance Society', 'AB', Type='IB', Notes='Only for us.', **{'Takes new members': 'Fall'})
        book = club('Hollis Fund', 'XLSX', Type='Investing/Fund', Notes='From the workbook.')
        hired = self.store.add([self.item('hiring', {'What it shows': 'Members placed', 'School': 'Hollis University', 'Firm': 'Pell River', 'Club': 'Hollis Fund'}, by='XLSX')], approve=True)[0]
        self.assertEqual(hired['result'], 'saved')
        workbooks.export(self.store, self.data)
        before = out()
        self.at = T.format(2, 1)
        self.store.merge(theirs, book)
        workbooks.export(self.store, self.data)
        self.assertEqual(out(), before)  # what a person wrote stays here, whichever of the two is kept
        self.store.undo(next(x['id'] for x in self.store.view()['activity'] if x.get('into')))
        self.at = T.format(2, 2)
        more = club('Morrow Club', 'XLSX', Type='General finance', Website='https://morrow.example')
        self.at = T.format(2, 3)
        self.store.merge(book, theirs)  # a person's duplicate takes nothing away
        self.store.merge(more, book)  # and two from the workbooks give one row with what either had
        workbooks.export(self.store, self.data)
        rows = {t: [r['values'] for r in out() if r['type'] == t] for t in ('club', 'hiring')}
        self.assertEqual(rows['club'], [{'School': 'Hollis University', 'Club': 'Morrow Club', 'Type': 'General finance', 'Website': 'https://morrow.example', 'Notes': 'From the workbook.'}])
        self.assertEqual([r['Club'] for r in rows['hiring']], ['Morrow Club'])
        self.assertNotIn('Only for us', (self.data / 'workbooks.json').read_text())

    def test_what_was_joined_or_taken_out_does_not_come_back_from_the_workbooks(self):
        club = lambda name, kind: dict(type='club', at=T.format(1, 0), values={'School': 'Hollis University', 'Club': name, 'Type': kind})
        school = dict(type='school', at=T.format(1, 0), values={'School': 'Hollis University', 'Website domain': 'hollis.example', 'Country': 'United States'})
        hired = dict(type='hiring', at=T.format(1, 0), values={'What it shows': 'Members placed', 'School': 'Hollis University', 'Firm': 'Pell River', 'Club': 'Hollis Fund'})
        give = lambda *rows: ((self.data / 'workbooks.json').write_text(json.dumps(dict(fields=[], records=[school, *rows]))), workbooks.bring_in(self.store))[1]
        names = lambda: [r['values']['Club'] for r in self.store.view()['records'] if r['type'] == 'club']
        self.assertEqual(give(club('Hollis Finance Society', 'IB'), club('Hollis Fund', 'IB'), club('Gone Club', 'IB')), 4)
        keep, drop, out = (r['id'] for r in self.store.view()['records'] if r['type'] == 'club')
        self.store.merge(keep, drop)
        self.store.take_out(out)
        self.assertEqual(give(club('Hollis Finance Society', 'IB'), club('Hollis Fund', 'PE/VC'), club('Gone Club', 'PE/VC'), hired), 1)
        self.assertEqual(names(), ['Hollis Finance Society'])
        self.assertEqual([r['values']['Club'] for r in self.store.view()['records'] if r['type'] == 'hiring'], ['Hollis Finance Society'])

    def test_a_record_taken_out_is_gone_and_one_undo_brings_it_back(self):
        self.store.add([self.item('school', {'School': 'Hollis University', 'Website domain': 'hollis.example', 'Country': 'United States'})], approve=True)
        self.store.add([self.item('club', {'School': 'Hollis University', 'Club': 'Morrow Club', 'Type': 'Investing/Fund'})], approve=True)
        clubs = lambda: [r for r in self.store.view()['records'] if r['type'] == 'club']
        before = clubs()
        self.at = T.format(2, 1)
        self.store.take_out(before[0]['id'], by='CRM', why='Each of its parts is saved.')
        self.assertEqual(clubs(), [])
        self.assertRaises(Refused, self.store.take_out, before[0]['id'])
        x = self.store.view()['activity'][0]
        self.assertEqual((x['label'], x['old'], x['value'], x['why']), (x['label'], 'Morrow Club', '', 'Each of its parts is saved.'))
        self.store.undo(x['id'])
        self.assertEqual(clubs(), before)

    def test_what_came_from_the_workbooks_stays_marked_when_records_are_joined(self):
        self.store.add([self.item('school', {'School': 'Hollis University', 'Website domain': 'hollis.example', 'Country': 'United States'})], approve=True)
        self.store.add([self.item('club', {'School': 'Hollis University', 'Club': 'Morrow Club'}), self.item('club', {'School': 'Hollis University', 'Club': 'Morrow Fund', 'Notes': 'Only in the workbook.'}, by='XLSX')], approve=True)
        keep, drop = (r['id'] for r in self.store.view()['records'] if r['type'] == 'club')
        self.store.merge(keep, drop)
        self.assertNotIn('Only in the workbook', json.dumps(self.store.for_ask()))
        self.assertIn(keep, [r['id'] for r in self.store.for_ask()['records']])

    def test_a_program_that_adds_a_club_again_under_another_name_is_told_so_and_a_person_is_believed(self):
        self.store.add([self.item('school', {'School': 'Hollis University', 'Website domain': 'hollis.example', 'Country': 'United States'})], approve=True)
        add = lambda name, by, **k: self.store.add([self.item('club', {'School': 'Hollis University', 'Club': name, **k}, by=by)], approve=True)[0]['result']
        self.assertEqual(add('Association of Latino Professionals For America (ALPFA)', 'AI'), 'saved')
        self.assertEqual(add('ALPFA - Hollis Chapter', 'AI'), 'waiting')
        self.assertEqual(add('Women in Finance Club', 'AI', Website='https://one.example'), 'saved')
        self.assertEqual(add('Hollis Women in Finance (WIF)', 'AI', Website='https://two.example'), 'saved')
        self.assertEqual(add('Hollis Women in Finance Society', 'AB'), 'saved')

    def test_a_damaged_file_stops_it_and_is_kept(self):
        (self.private).mkdir(exist_ok=True)
        (self.private / 'own.json').write_text('{"version": 1, "act')
        self.assertRaises(ValueError, self.store.add, [self.item('question', {'Question': 'Why?'})])
        self.assertEqual((self.private / 'own.json').read_text(), '{"version": 1, "act')


class Noticing(Base):
    """What is asked all the time is read again only when a file was written again, so no writing of one may pass unseen."""

    def setUp(self):
        super().setUp()
        self.run_(T.format(1, 0), a=[row(1)])
        for patch in (mock.patch.object(store, 'SETTLED', 0), mock.patch.dict(store._glanced, clear=True)):  # remember at once
            patch.start()
            self.addCleanup(patch.stop)

    def later(self):
        time.sleep(0.02)  # past one tick of the file's clock

    def checked(self, at):
        save(self.data, SOURCES, {'checkedAt': at, 'sources': {}})

    def test_a_file_that_has_not_changed_is_not_read_again(self):
        save(self.private / 'data', SOURCES, {'checkedAt': T.format(1, 0), 'sources': {}, 'own': True})
        self.later()
        self.store.checked()
        with mock.patch.object(store, 'load', side_effect=AssertionError('read again')):
            self.assertEqual(self.store.checked(), T.format(1, 0))

    def test_a_save_a_removal_and_a_new_file_are_noticed(self):
        seen = [self.store.version()]
        for name in (PUBLIC, 'openings.json', 'own.json', 'schema.json'):
            folder = self.private if name in ('own.json', 'schema.json') else self.data
            save(folder, name, store.EMPTY[name])
            seen.append(self.store.version())
        (self.private / 'own.json').unlink()
        seen.append(self.store.version())
        self.assertEqual(len(set(seen)), len(seen))
        self.later()
        self.assertEqual(self.store.checked(), T.format(1, 0))
        (self.data / SOURCES).unlink()
        self.assertEqual(self.store.checked(), '')
        self.checked('again')
        self.assertEqual(self.store.checked(), 'again')

    def test_what_another_program_writes_is_noticed(self):
        self.later()
        before = self.store.version(), self.store.checked()
        code = 'import sys; from pathlib import Path; from store import save\nd = Path(sys.argv[1])\nsave(d, "sources.json", {"checkedAt": "theirs", "sources": {}}); save(d, "crm.json", {})'
        subprocess.run([sys.executable, '-B', '-c', code, str(self.data)], cwd=Path(store.__file__).parent, check=True)
        self.assertNotEqual(self.store.version(), before[0])
        self.assertEqual(self.store.checked(), 'theirs')

    def test_the_same_file_written_again_with_the_same_size_and_time_is_noticed(self):
        path = self.data / SOURCES
        self.checked('one')
        self.later()
        was, version = path.stat(), store.stamp(path)
        self.assertEqual(self.store.checked(), 'one')
        self.later()
        path.write_text(path.read_text().replace('one', 'two'))  # in place: the same inode
        os.utime(path, ns=(was.st_atime_ns, was.st_mtime_ns))
        self.assertEqual((path.stat().st_ino, path.stat().st_size, path.stat().st_mtime_ns), (was.st_ino, was.st_size, was.st_mtime_ns))
        self.assertNotEqual(store.stamp(path), version)
        self.assertEqual(self.store.checked(), 'two')

    def test_a_file_written_a_moment_ago_is_read_every_time(self):
        with mock.patch.object(store, 'SETTLED', 10**18), mock.patch.object(store, 'stamp', return_value=(1, time.time_ns(), 1, 1)):  # a stamp that never moves
            for at in ('one', 'two'):
                self.checked(at)
                self.assertEqual(self.store.checked(), at)

    def test_the_updater_taking_over_is_noticed(self):
        self.later()
        self.assertEqual(self.store.data, self.data)
        self.store.settle_in()
        self.assertEqual(self.store.data, self.private / 'data')

    def test_a_page_file_changed_added_or_removed_in_any_folder_is_another_edition(self):
        ui = self.private / 'ui'
        shutil.copytree(server.UI, ui, ignore=shutil.ignore_patterns('tests', 'fonts', 'preview*'))
        with mock.patch.object(server, 'UI', ui):
            seen = [server.edition()]
            self.assertEqual(server.edition(), seen[0])

            def another():
                self.assertNotIn(server.edition(), seen)
                seen.append(server.edition())

            for name in ('index.html', 'js/app.js', 'js/screens/add.js', 'css/app.css'):
                folder = (ui / name).parent
                was = folder.stat().st_mtime_ns
                with open(ui / name, 'a') as f:  # in place: the folder keeps its time
                    f.write(' ')
                self.assertEqual(folder.stat().st_mtime_ns, was)
                another()
            (ui / 'js/screens/more').mkdir()
            for name in ('js/new.js', 'js/screens/new.js', 'js/screens/more/new.js', 'css/new.css'):
                (ui / name).write_text('1')
                another()
                (ui / name).write_text('22')
                another()
            for name in ('js/screens/more/new.js', 'js/screens/add.js', 'css/app.css', 'index.html'):
                (ui / name).unlink()
                self.later()
                now = server.edition()
                self.assertNotEqual(now, seen[-1])
                seen.append(now)
            shutil.rmtree(ui / 'js/screens')
            self.assertNotEqual(server.edition(), seen[-1])


class Serving(Base):
    def setUp(self):
        super().setUp()
        self.run_(T.format(1, 0), a=[row(1)])
        handler = type('H', (server.Handler,), {'store': self.store, 'files': self.private / 'files', 'logos': self.private / 'logos'})
        self.http = ThreadingHTTPServer(('127.0.0.1', 0), handler)
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)
        threading.Thread(target=self.http.serve_forever, args=(0.01,), daemon=True).start()
        self.root = f'http://127.0.0.1:{self.http.server_address[1]}'

    def ask(self, path, body=None, origin='own', **headers):
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode()
        head = {**({'Origin': self.root if origin == 'own' else origin} if body is not None else {}), **headers}
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request(self.root + path, data=body, headers=head)) as r:
                raw = r.read()
                return r.status, json.loads(raw) if 'application/json' in r.headers['Content-Type'] else raw
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_a_page_that_asks_for_news_tells_the_updater_that_someone_is_looking(self):
        with mock.patch.dict(server.watch.SEEN, at=0):
            self.ask('/api/data')  # a program that reads the records once is nobody looking
            self.ask('/api/changed', Host='elsewhere.example')  # and a page that is refused is not ours
            self.assertEqual(server.watch.SEEN['at'], 0)
            self.ask('/api/changed')
            self.assertGreater(server.watch.SEEN['at'], 0)

    def test_news_is_what_was_saved_last(self):
        before = self.ask('/api/changed')[1]
        save(self.private, 'campus.json', {'seen': {}, 'read': {}, 'at': 'later'})
        self.ask('/api/add', {'items': [dict(id='n1', kind='new', type='question', values={'Question': 'Why sales?'}, source='', by='AB', at=self.at)], 'approve': True})
        after = self.ask('/api/changed')[1]
        self.assertEqual((before['campusAt'], after['campusAt'], after['page']), ('', 'later', before['page']))
        self.assertNotEqual(after['version'], before['version'])

    def test_add_through_the_page(self):
        item = dict(id='q1', kind='new', type='question', values={'Question': 'Why banking?'}, source='', by='AB', at=self.at)
        code, got = self.ask('/api/add', {'items': [item], 'approve': True})
        self.assertEqual((code, got['results'][0]['result']), (200, 'saved'))
        self.assertIn('Why banking?', [r['values'].get('Question') for r in self.ask('/api/data')[1]['records']])

    def test_undo_through_the_page_takes_one_or_several(self):
        items = [dict(id=f'q{n}', kind='new', type='question', values={'Question': f'Why number {n}?'}, source='', by='AB', at=self.at) for n in range(3)]
        lines = [a['id'] for a in self.ask('/api/add', {'items': items, 'approve': True})[1]['data']['activity'] if a['by'] == 'AB']
        left = lambda got: [r['values']['Question'] for r in got['data']['records'] if r['type'] == 'question']
        code, got = self.ask('/api/undo', {'id': lines[0]})  # as a page that was opened before asks
        self.assertEqual((code, got['results'][0]['result'], len(left(got))), (200, 'undone', 2))
        self.assertEqual(self.ask('/api/undo', {'ids': lines}), (400, {'error': 'That was already undone.'}))
        for bad in ({'ids': 'x'}, {'ids': []}, {'ids': None}, {'ids': [1]}, {}):
            self.assertEqual(self.ask('/api/undo', bad)[0], 400, bad)
        self.assertEqual(len(left({'data': self.ask('/api/data')[1]})), 2)
        code, got = self.ask('/api/undo', {'ids': lines[1:]})
        self.assertEqual((code, [x['id'] for x in got['results']], left(got)), (200, lines[1:], []))

    def test_stars_and_views_of_two_computers_stand_side_by_side(self):
        view, mine = lambda name, **more: {'name': name, 'where': {}, **more}, lambda: self.ask('/api/data')[1]['mine']
        change = lambda stars={}, **views: self.ask('/api/mine', {'change': {'stars': stars, 'views': views}})[0]
        self.assertEqual(self.ask('/api/mine', {'stars': ['PRG-0001'], 'views': {'firm': [view('Near')]}})[0], 200)  # all of them, as before: a saved file looks the same
        self.assertEqual(json.loads((self.private / 'mine.json').read_text()), {'me': {'stars': ['PRG-0001'], 'views': {'firm': [view('Near')]}}})
        self.assertEqual([change({'FRM-001': True}, firm={'Far': view('Far')}), change({'FRM-002': True}, firm={'Near': view('Near', pin=False)}, club={'Fall': view('Fall')})], [200, 200])
        self.assertEqual(mine(), {'stars': ['PRG-0001', 'FRM-001', 'FRM-002'], 'views': {'firm': [view('Near', pin=False), view('Far')], 'club': [view('Fall')]}})
        self.assertEqual(change({'PRG-0001': False, 'FRM-009': False, 'FRM-001': True}, firm={'Near': None, 'Never': None}), 200)
        self.assertEqual(mine(), {'stars': ['FRM-001', 'FRM-002'], 'views': {'firm': [view('Far')], 'club': [view('Fall')]}})
        for bad in ({'stars': ['FRM-001'], 'views': {}}, {'stars': {'FRM-001': 1}, 'views': {}}, {'stars': {}, 'views': {'firm': [view('Far')]}}, {'stars': {}, 'views': {'firm': {'Far': view('Near')}}}, {'stars': {}}, [], 'x'):
            self.assertEqual(self.ask('/api/mine', {'change': bad})[0], 400, bad)
        self.assertEqual(change({}, club={'Long': view('x' * 200_001)}), 400)
        self.assertEqual(mine()['stars'], ['FRM-001', 'FRM-002'])

    def test_a_choice_from_the_workbooks_keeps_its_signature(self):
        self.addCleanup(intake.SCHEMA['lists'].update, copy.deepcopy({'Track': intake.SCHEMA['lists']['Track']}))
        self.ask('/api/schema', {'list': 'Track', 'term': 'SECRET track', 'by': 'XLSX'})
        self.ask('/api/schema', {'list': 'Track', 'term': 'Shipping'})
        self.assertEqual([c['by'] for c in load(self.private, 'schema.json')['changes']], ['XLSX', 'you'])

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

    # ---- Ask, with a stand-in for Codex that prints what the real one prints
    def codex(self, said, before=''):
        path = Path(self.private.parent) / 'codex'
        lines = [{'type': 'item.started', 'item': {'type': 'command_execution', 'command': 'wc -l programs.jsonl'}}, {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': json.dumps(said)}}, {'type': 'turn.completed'}]
        path.write_text(f'#!{sys.executable}\nimport sys, time\nasked = sys.stdin.read()\nopen({str(path) + ".asked"!r}, "w").write(asked)\n{before}\nprint({chr(10).join(map(json.dumps, lines))!r}, flush=True)\n')
        path.chmod(0o755)
        self.addCleanup(os.environ.pop, 'CRM_CODEX', None)
        os.environ['CRM_CODEX'] = str(path)
        return lambda: Path(str(path) + '.asked').read_text()

    said = dict(sql='', text='One is open.', records=['PRG-0001', 'PRG-0404'], next=[], view=None, items=[])

    def parts(self, **q):
        code, raw = self.ask('/api/ask', q)
        out = {}
        for line in raw.decode().splitlines() if code == 200 else []:
            for k, v in (json.loads(line) if line else {}).items():
                out[k] = out.get(k, '') + v if k == 'text' else v
        return out

    def test_ask_answers_with_saved_records_and_keeps_only_the_conversation(self):
        asked = self.codex(dict(self.said, view=dict(type='program', sort='Deadline', where=[dict(field='Status', values=['open'])]), items=[
            dict(type='question', record='', source='', values=[dict(field='Question', value='Walk me through a DCF.'), dict(field='Good answer', value='Project the cash flows.')]),
            dict(type='program', record='PRG-0001', source='https://made-up.example/x', values=[dict(field='Deadline', value='2027-01-15')]),
            dict(type='program', record='PRG-0001', source='', values=[dict(field='Application link', value='https://made-up.example/x')])]))
        got = self.parts(text='What is open?')
        self.assertEqual((got['records'], got['view'], got['step']), (['PRG-0001'], {'type': 'program', 'where': {'Status': ['Opened']}, 'sort': 'Deadline'}, 'Reading programs'))
        self.assertEqual([(x['kind'], x['source']) for x in got['items']], [('new', ''), ('change', '')])  # a link nobody gave is dropped
        self.assertIn('that link is not from you', got['text'])
        self.assertEqual([r['type'] for r in self.store.view()['records'] if r['type'] == 'question'], [])  # nothing is saved by asking
        self.assertEqual(self.ask('/api/add', {'items': [dict(got['items'][0], by='AB')], 'approve': True})[1]['results'][0]['result'], 'saved')
        kept = self.ask('/api/ask')[1]
        self.assertEqual(set(kept), {'by', 'threads'})
        asked_again = self.codex(self.said)
        again = self.parts(text='And now?', thread=got['thread']['id'], about='PRG-0001')
        self.assertIn('Person: What is open?', asked_again())
        self.assertEqual(again['text'], 'One is open.')
        kept = self.ask('/api/ask')[1]
        self.assertEqual((len(kept['threads']), len(kept['threads'][0]['messages'])), (1, 4))
        self.assertTrue(asked)

    def test_ask_says_plainly_why_it_cannot(self):
        self.codex({}, 'sys.exit("Error: Not logged in. Run `codex login`")')
        got = self.parts(text='Draft an email')
        self.assertIn('codex login', got['error'])
        self.assertIn('not this one', got['error'])
        self.assertEqual((got['why'], got['back'], len(got['next']), 'plain' in got), ('signin', '', 3, False))
        os.environ['CRM_CODEX'] = '/nowhere/codex'
        self.assertIn('not on this computer', self.parts(text='Draft an email')['error'])
        self.codex('not the shape')
        self.assertIn('could not be read', self.parts(text='Draft an email')['error'])
        for bad in ({'from': 'x'}, {'from': -1}, {'from': True}):
            self.assertEqual(self.ask('/api/ask', {'text': 'x', **bad})[0], 400)
        self.assertEqual(self.ask('/api/ask', {'text': ' '})[0], 400)
        self.assertEqual(self.ask('/api/ask', {'text': 'x'}, origin='https://elsewhere.example')[0], 403)

    def out(self, words='You have hit your usage limit. Try again at Dec 26th, 2099 6:01 PM.'):
        return self.codex({}, f'open({str(self.private.parent / "runs")!r}, "a").write("x"); print({json.dumps({"type": "error", "message": words})!r}, flush=True); time.sleep(30)')

    def test_the_records_answer_when_codex_is_out_and_codex_never_sees_it(self):
        self.addCleanup(setattr, ask, 'resting', None)
        self.assertEqual(self.store.add([self.item_('firm', {'Firm': 'Hidden Harbor', 'HQ': 'Oslo', 'Website domain': 'hidden.example'})], approve=True)[0]['result'], 'saved')
        runs = self.private.parent / 'runs'
        self.out()
        self.assertEqual(self.parts(text='What does Hidden Harbor have?')['plain'], dict(why='held', back=''))  # the assistant may not see it, so it is not asked
        self.assertFalse(runs.exists())
        self.assertEqual(self.parts(text='What is open?')['plain']['why'], 'limit')
        got = self.parts(text='What does Hidden Harbor have?')
        self.assertIn('Oslo', got['text'])
        self.assertEqual((got['plain']['why'], got['plain']['back'][:16], len(got['records'])), ('limit', '2099-12-26T18:01', 1))
        hidden = got['records'][0]
        self.assertNotIn('Hidden', str(self.parts(text='What is open here now?', about=hidden)['next']))
        thread = got['thread']['id']
        self.parts(text='What closes in the next 14 days?', thread=thread)
        self.assertEqual(runs.read_text(), 'x')  # what the records can answer does not wait for Codex while its limit is known
        self.assertIn('usage limit', self.parts(text='Draft an email', thread=thread)['error'])
        self.assertEqual(runs.read_text(), 'xx')
        self.assertEqual(self.ask('/api/ask')[1]['threads'][0]['messages'][1]['plain']['why'], 'limit')
        # Codex is back, and the person asks the last one again
        asked = self.codex(self.said)
        with mock.patch.object(ask, 'snapshot', side_effect=lambda folder, *a, real=ask.snapshot: (real(folder, *a), self.seen.append(''.join(f.read_text(errors='replace') for f in folder.iterdir())))[0]):
            self.seen = []
            self.assertEqual(self.parts(**{'text': 'What is open?', 'thread': thread, 'from': 4})['text'], 'One is open.')
        self.assertIn('Person: What does Hidden Harbor have?', asked())
        self.assertNotIn('Oslo', asked() + self.seen[0])
        kept = self.ask('/api/ask')[1]['threads'][0]['messages']
        self.assertEqual([m['text'] for m in kept if m['who'] == 'you'], ['What does Hidden Harbor have?', 'What closes in the next 14 days?', 'What is open?'])
        self.assertIsNone(ask.resting)
        self.assertEqual(self.ask('/api/ask', {'text': 'x', 'thread': thread, 'from': 1})[0], 400)  # that one is an answer

    def item_(self, type_, values):
        return dict(id='n1', kind='new', type=type_, values=values, source='', by='XLSX', at=self.at)

    def test_a_conversation_can_be_renamed(self):
        self.codex(self.said)
        thread = self.parts(text='What is open?')['thread']['id']
        self.assertEqual(self.ask(f'/api/ask/thread/{thread}', {'title': '  Open  now '})[1], {'id': thread, 'title': 'Open now'})
        self.assertEqual(self.ask('/api/ask')[1]['threads'][0]['title'], 'Open now')
        for id_, title in ((thread, ' '), (thread, 'x' * 121), ('gone', 'x')):
            self.assertEqual(self.ask(f'/api/ask/thread/{id_}', {'title': title})[0], 400)

    def test_a_stopped_try_that_is_saved_late_does_not_come_after_the_next_one(self):
        self.codex(self.said)
        def late(part):
            if part.get('step'):
                ask.answer(self.store, {'text': 'Again', 'thread': id_[0], 'from': 0}, lambda _: None)
                raise ConnectionError
            id_.append((part.get('thread') or {}).get('id')) if part.get('thread') else None
        id_ = []
        ask.answer(self.store, {'text': 'First'}, late)
        thread, = self.ask('/api/ask')[1]['threads']
        self.assertEqual((thread['id'], [m['text'] for m in thread['messages']]), (id_[0], ['Again', 'One is open.']))

    def test_when_codex_says_it_is_back(self):
        for said, back in {'Try again at Dec 26th, 2026 6:01 PM.': '2026-12-26T18:01', 'Please try again at 6:01 PM.': 'T18:01', 'try again in 2 days 3 hours': 'T', 'Try again later': '', 'try again at Feb 31st, 2026 6:01 PM': ''}.items():
            got = ask.back_at(said)
            self.assertIn(back, got)
            self.assertEqual(bool(back), bool(got))

    def test_stopping_ends_codex(self):
        self.codex(self.said, f'open({str(self.private.parent / "pid")!r}, "w").write(str(__import__("os").getpid()))\ntime.sleep(60)')
        request = urllib.request.Request(self.root + '/api/ask', data=b'{"text": "Hello"}', headers={'Origin': self.root})
        r = urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request)
        pid = self.private.parent / 'pid'
        for _ in range(100):
            if pid.exists() and pid.read_text():
                break
            time.sleep(0.1)
        r.close()
        for _ in range(100):
            if self.ask('/api/ask')[1]['threads']:
                break
            time.sleep(0.1)
        self.assertTrue(self.ask('/api/ask')[1]['threads'][0]['messages'][1]['stopped'])
        self.assertRaises(ProcessLookupError, os.kill, int(pid.read_text()), 0)

    def test_files_are_kept_apart(self):
        first = self.ask('/api/file', b'one', **{'X-File-Name': '../../guide.pdf'})[1]['name']
        second = self.ask('/api/file', b'two', **{'X-File-Name': 'guide.pdf'})[1]['name']
        self.assertEqual((first, second), ('guide.pdf', 'guide (2).pdf'))
        self.assertEqual(self.ask('/files/guide.pdf')[1], b'one')

    def test_logos_come_from_the_private_folder(self):
        self.assertEqual(self.ask('/api/data')[1]['logos'], {})
        (self.private / 'logos').mkdir(parents=True)
        for name in ('FRM-001.png', 'notes.txt'):
            (self.private / 'logos' / name).write_bytes(b'one')
        logos = self.ask('/api/data')[1]['logos']
        self.assertEqual(list(logos), ['FRM-001'])
        self.assertEqual(self.ask(logos['FRM-001'])[1], b'one')
        self.assertEqual(self.ask('/logos/../own.json')[0], 404)

    def test_a_picture_and_a_star_go_along_when_a_board_brings_a_firm_that_was_saved_by_hand(self):
        self.store.add([dict(id='f', kind='new', type='firm', values={'Firm': 'Otter Vale', 'Website domain': 'otter.example'}, source='', by='AB', at=self.at)], approve=True)
        old = next(r['id'] for r in self.store.view()['records'] if r['values'].get('Firm') == 'Otter Vale')
        (self.private / 'logos').mkdir(parents=True)
        (self.private / 'logos' / f'{old}.png').write_bytes(b'one')
        self.store.keep_mine({'stars': [old], 'views': {}})
        otter = {**A, 'id': 'o', 'firm': 'Otter Vale'}
        self.run_(T.format(2, 0), sources=(A, otter), a=[row(1)], o=[])
        page = self.ask('/api/data')[1]
        new = next(r['id'] for r in page['records'] if r['values'].get('Firm') == 'Otter Vale')
        self.assertNotEqual(new, old)
        self.assertEqual((page['mine']['stars'], page['logos'][new], 'same' in page), ([new], page['logos'][old], False))
        self.assertEqual(self.ask('/api/mine', {'change': {'stars': {new: False}, 'views': {}}})[0], 200)  # the page knows it by its new ID only
        self.assertEqual(self.ask('/api/data')[1]['mine']['stars'], [])


class Shared(Base):
    """The shared CRM, with a stand-in for the account page."""
    def setUp(self):
        super().setUp()
        self.run_(T.format(1, 0), a=[row(1)])
        test, self.says = self, {}

        class Accounts(http.server.BaseHTTPRequestHandler):
            def send(self, body):
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps(body).encode())

            def do_GET(self):
                self.send(dict(issuer=test.issuer, authorization_endpoint=f'{test.issuer}/ask', token_endpoint=f'{test.issuer}/token'))

            def do_POST(self):
                form = dict(parse_qsl(self.rfile.read(int(self.headers['Content-Length'])).decode()))
                test.asked = form
                self.send({'id_token': 'x.' + people.b64(json.dumps({'iss': test.issuer, 'aud': 'client', 'exp': time.time() + 60, 'email_verified': True, **test.says}).encode()) + '.x'})

            def log_message(self, *_):
                pass
        self.issuer = self.serve(Accounts)
        store = self.store

        class Handler(server.Handler):
            pass
        Handler.store, Handler.files, Handler.logos = store, self.private / 'files', self.private / 'logos'
        self.url, self.handler = self.serve(Handler), Handler
        Handler.door = people.Door(store, dict(CRM_ORIGIN=self.url, CRM_ISSUER=self.issuer, CRM_OWNER='Olive@prep.example', CRM_OWNER_INITIALS='OO', CRM_CLIENT_ID='client', CRM_CLIENT_SECRET='hush'))
        self.owner = self.sign_in('olive@prep.example')

    def serve(self, handler):
        s = ThreadingHTTPServer(('127.0.0.1', 0), handler)
        threading.Thread(target=s.serve_forever, args=(0.01,), daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        return f'http://127.0.0.1:{s.server_address[1]}'

    def call(self, path, body=None, cookie='', **headers):
        class Stay(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *_):
                return None
        head = {'Cookie': cookie, **({'Origin': self.url} if body is not None else {}), **headers}
        try:
            with urllib.request.build_opener(Stay).open(urllib.request.Request(self.url + path, json.dumps(body).encode() if body is not None else None, head)) as r:
                return r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read()

    def sign_in(self, email, sub=None, **more):
        """The cookie, or the words that say why not."""
        code, head, _ = self.call('/auth/start')
        trip, asked = head['Set-Cookie'].split(';')[0], dict(parse_qsl(head['Location'].split('?')[1]))
        self.says = {'nonce': asked['nonce'], 'email': email, 'sub': sub or email, **more}
        code, head, body = self.call(f'/auth/back?code=c&state={asked["state"]}', cookie=trip)
        return head.get_all('Set-Cookie')[0].split(';')[0] if code == 303 else body.decode()

    def seen(self, cookie):
        return json.loads(self.call('/api/data', cookie=cookie)[2])

    def person(self, email, by, role):
        code, _, body = self.call('/api/people', dict(email=email, by=by, role=role), self.owner)
        self.assertEqual(code, 200, body)
        return self.sign_in(email)

    def edit(self, cookie, old, new, **more):
        r = self.programs()[0]['id']
        code, _, body = self.call('/api/add', dict(approve=True, items=[dict(id=f'n{new}', type='program', kind='change', record=r, label='', field='Division', old=old, value=new, by='ZZ', at=self.at, source='', **more)]), cookie)
        return json.loads(body)['results'][0]['result'] if code == 200 else code

    def test_nobody_gets_in_without_being_on_the_list(self):
        for path in ('/api/data', '/api/ask', '/api/changed', '/api/people', '/schema.json', '/js/app.js', '/files/x', '/logos/FRM-001.png', '/index.html'):
            self.assertEqual(self.call(path)[0], 401, path)
        self.assertEqual((self.call('/')[0], self.call('/')[1]['Location'], self.call('/healthz')[0], self.call('/sign-in')[0]), (303, '/sign-in', 200, 200))
        self.assertEqual({self.call(p)[0] for p in re.findall(r'(?:src|href)="([^"/]\S*)"', (server.UI / 'sign-in.html').read_text()) for p in ['/' + p]}, {200}, 'what the sign-in page is drawn with')
        self.assertEqual(self.call('/api/add', {'items': []})[0], 401)
        self.assertIn('not on the list', self.sign_in('stranger@prep.example'))
        self.assertIn('not on the list', self.sign_in('olive@prep.example', email_verified=False))
        self.assertIn('not on the list', self.sign_in('olive@prep.example', sub='someone who has the address now'))
        for wrong in (dict(aud='another app'), dict(iss='https://evil.example'), dict(nonce='old'), dict(exp=1)):
            self.assertIn('could not be trusted', self.sign_in('olive@prep.example', **wrong))
        self.assertEqual(self.call('/auth/back?code=c&state=x')[0], 400)
        name, _, value = self.owner.partition('=')
        for bad in (value[:-2] + 'zz', value.split('.')[0], '', 'é', self.call('/auth/start')[1]['Set-Cookie'].split(';')[0].partition('=')[2]):  # the last is a real cookie, for something else
            self.assertEqual(self.call('/api/data', cookie=f'{name}={bad}'.encode('utf-8').decode('latin-1'))[0], 401)
        with mock.patch.object(people.time, 'time', lambda: time.monotonic() + 4e9):
            self.assertEqual(self.call('/api/data', cookie=self.owner)[0], 401)

    def test_with_microsoft_the_sign_in_name_counts_not_the_email(self):
        door = people.Door(self.store, dict(CRM_ORIGIN=self.url, CRM_ISSUER=self.issuer + '/login.microsoftonline.com', CRM_OWNER='Olive@prep.example', CRM_CLIENT_ID='client', CRM_CLIENT_SECRET='hush'))
        self.issuer = door.issuer
        with mock.patch.object(self.handler, 'door', door):
            self.assertIn('not on the list', self.sign_in('olive@prep.example', sub='x', preferred_username='someone@prep.example'))
            self.person('ed@prep.example', 'ED', 'editor')
            self.assertEqual(self.seen(self.sign_in('set to anything', sub='ed', preferred_username='Ed@prep.example'))['me']['by'], 'ED')

    def test_another_site_cannot_use_someone_s_sign_in(self):
        self.assertEqual(self.call('/api/add', {'items': []}, self.owner, Origin='https://evil.example')[0], 403)
        self.assertEqual(self.call('/api/data', cookie=self.owner, Host='evil.example')[0], 403)

    def test_what_each_role_may_do(self):
        ed, ad = self.person('ed@prep.example', 'ED', 'editor'), self.person('ad@prep.example', 'AD', 'adder')
        self.assertEqual(self.seen(ad)['me'], {'by': 'AD', 'role': 'adder'})
        self.assertEqual(self.edit(ad, '', 'Energy'), 'added')
        q, = self.seen(ed)['queue']
        self.assertEqual(q['by'], 'AD')
        self.assertEqual([self.call('/api/decide', {'id': q['id'], 'answer': 'approved'}, c)[0] for c in (ad, ed)], [403, 200])
        x = self.seen(ad)['activity'][0]
        self.assertEqual((x['by'], x['yes'], x['value']), ('AD', 'ED', 'Energy'))
        self.assertEqual([self.call('/api/undo', {'id': x['id']}, c)[0] for c in (ad, ed)], [403, 200])
        self.assertEqual(self.seen(ed)['activity'][0]['undid'], 'ED')
        for path in ('/api/people', '/api/schema'):
            self.assertEqual([self.call(path, {}, c)[0] for c in (ad, ed)], [403, 403])
        self.assertEqual(self.call('/api/people', cookie=ed)[0], 403)

    # GOOD TEST: caught a crash on a field that was missing.
    def test_a_change_is_kept_under_the_name_of_the_account(self):
        self.assertEqual(self.call('/api/people', {'email': 'maya.ortiz@prep.example', 'role': 'editor'}, self.owner)[0], 200)  # nobody chooses letters
        maya = self.sign_in('maya.ortiz@prep.example', name='Maya  Ortiz-Lund')
        self.assertEqual(self.edit(maya, '', 'Energy'), 'saved')
        seen = self.seen(self.owner)
        self.assertEqual((seen['activity'][0]['by'], seen['names']['MO']), ('MO', 'Maya Ortiz-Lund'))
        listed = json.loads(self.call('/api/people', cookie=self.owner)[2])['people']
        self.assertEqual(self.call('/api/people', {'id': listed[-1]['id'], 'gone': True}, self.owner)[0], 200)
        self.assertEqual(self.seen(self.owner)['names']['MO'], 'Maya Ortiz-Lund')
        self.call('/api/people', {'email': 'mo.oz@prep.example', 'role': 'editor'}, self.owner)  # never the letters of someone who left
        self.assertNotIn('MO', [p['by'] for p in json.loads(self.call('/api/people', cookie=self.owner)[2])['people']])

    def test_a_copied_cookie_is_no_use_after_signing_out(self):
        ed = self.person('ed@prep.example', 'ED', 'editor')
        self.assertEqual((self.call('/auth/out', {}, ed)[0], self.call('/api/data', cookie=ed)[0], self.call('/api/data', cookie=self.owner)[0]), (303, 401, 200))
        self.assertEqual(self.call('/api/data', cookie=self.sign_in('ed@prep.example'))[0], 200)

    def test_workbook_records_are_not_signed_again(self):
        item = dict(id='w1', kind='new', type='firm', values={'Firm': 'Hidden Harbor', 'Website domain': 'hidden.example'}, by='XLSX', at=self.at, source='')
        code, _, body = self.call('/api/add', {'items': [item], 'approve': True}, self.owner)
        self.assertEqual((code, 'Hidden Harbor' in json.dumps(self.store.view())), (400, False))
        self.assertIn('MAINTAINING.md', body.decode())
        self.assertEqual(self.call('/api/schema', {'list': 'Track', 'term': 'SECRET track', 'by': 'XLSX'}, self.owner)[0], 400)
        self.assertNotIn('SECRET track', intake.SCHEMA['lists']['Track'])

    def test_taking_someone_off_ends_their_sign_in_and_an_owner_stays(self):
        ed = self.person('ed@prep.example', 'ED', 'editor')
        listed = json.loads(self.call('/api/people', cookie=self.owner)[2])
        self.assertEqual([(p['by'], p['role'], p['been']) for p in listed['people']], [('OO', 'owner', True), ('ED', 'editor', True)])
        self.assertEqual(self.call('/api/people', {'id': listed['people'][1]['id'], 'gone': True}, self.owner)[0], 200)
        self.assertEqual(self.call('/api/data', cookie=ed)[0], 401)
        for bad in ({'id': listed['me'], 'gone': True}, {'id': listed['me'], 'role': 'adder'}, {'email': 'olive@prep.example', 'by': 'XX'}, {'email': 'x@prep.example', 'by': 'OO'}, {'email': 'x', 'by': 'XX'}, {'email': 'y@prep.example', 'by': 'XX', 'role': 'king'}):
            self.assertEqual(self.call('/api/people', bad, self.owner)[0], 400, bad)

    def test_letters_of_the_app_and_of_someone_who_left_are_not_given_out(self):
        self.person('jane.doe@prep.example', 'JD', 'editor')
        jane = next(p['id'] for p in json.loads(self.call('/api/people', cookie=self.owner)[2])['people'] if p['by'] == 'JD')
        self.assertEqual(self.call('/api/people', {'id': jane, 'by': 'JD', 'role': 'adder'}, self.owner)[0], 200)  # her own
        self.assertEqual(self.call('/api/people', {'id': jane, 'gone': True}, self.owner)[0], 200)
        for by in ('AI', 'CAL', 'CRM', 'WEB', 'YOU', 'XLSX', 'JD'):
            self.assertEqual(self.call('/api/people', {'email': 'jim.dunn@prep.example', 'by': by}, self.owner)[0], 400, by)
        self.assertEqual(self.call('/api/people', {'email': 'jim.dunn@prep.example'}, self.owner)[0], 200)  # given letters nobody had
        kept = load(self.private, 'people.json')
        jim = next(p for p in kept['people'] if p['email'] == 'jim.dunn@prep.example')
        jim['by'] = 'WEB'  # given out before that was refused
        save(self.private, 'people.json', kept)
        self.assertEqual(self.call('/api/people', {'id': jim['id'], 'role': 'adder'}, self.owner)[0], 200)

    def test_every_change_is_signed_by_the_account_and_crossed_edits_wait(self):
        ed = self.person('ed@prep.example', 'ED', 'editor')
        self.assertEqual((self.edit(ed, '', 'Energy'), self.seen(ed)['activity'][0]['by']), ('saved', 'ED'))
        self.assertEqual(self.edit(self.owner, '', 'Tech'), 'waiting')
        self.assertIn('ED saved Energy here while OO was typing Tech', self.seen(ed)['queue'][0]['why'])

    def test_each_person_has_their_own_conversations(self):
        ed = self.person('ed@prep.example', 'ED', 'editor')
        with mock.patch.dict(os.environ, {'CRM_CODEX': '/nowhere/codex'}):
            self.assertEqual(self.call('/api/ask', {'text': 'What closes in the next 14 days?'}, ed)[0], 200)
        kept = [json.loads(self.call('/api/ask', cookie=c)[2])['threads'] for c in (ed, self.owner)]
        self.assertEqual(([t['messages'][0]['text'] for t in kept[0]], kept[1]), (['What closes in the next 14 days?'], []))

    def test_each_person_has_their_own_stars_and_views(self):
        self.call('/api/people', {'email': 'ed@prep.example', 'by': 'ED', 'role': 'adder'}, self.owner)
        ed, mine = self.sign_in('ed@prep.example'), {'stars': ['PRG-0001'], 'views': {'program': [{'name': 'Mine', 'where': {}}]}}
        self.assertEqual(self.call('/api/mine', mine, ed)[0], 200)
        self.assertEqual(self.call('/api/mine', {'stars': 'all'}, ed)[0], 400)
        self.assertEqual([json.loads(self.call('/api/data', cookie=who)[2])['mine'] for who in (ed, self.owner)], [mine, {'stars': [], 'views': {}}])
        self.assertEqual(self.call('/api/mine', {'change': {'stars': {'FRM-001': True}, 'views': {}}}, self.owner)[0], 200)  # a save of one leaves the other's alone
        self.assertEqual([json.loads(self.call('/api/data', cookie=who)[2])['mine'] for who in (ed, self.owner)], [mine, {'stars': ['FRM-001'], 'views': {}}])

    def test_questions_have_a_daily_most_and_codex_gets_no_secrets(self):
        path = self.private.parent / 'codex'
        path.write_text(f'#!{sys.executable}\nimport os, sys\nsys.stdin.read()\nopen({str(path) + ".seen"!r}, "w").write(repr((sys.argv, dict(os.environ))))\nprint({json.dumps({"type": "error", "message": "You have hit your usage limit. Try again at Dec 26th, 2026 6:01 PM."})!r})\n')
        path.chmod(0o755)
        with mock.patch.dict(os.environ, {'CRM_CODEX': str(path), 'CRM_CLIENT_SECRET': 'hush'}), mock.patch.object(ask, 'A_DAY', 1):
            first, second = (self.call('/api/ask', {'text': q}, self.owner) for q in ('What is open?', 'Draft an email'))
            self.addCleanup(setattr, ask, 'resting', None)
        self.assertIn('"back": "2026-12-26T18:01', first[2].decode())
        self.assertIn('"plain": {"why": "limit"', first[2].decode())
        second = json.loads(second[2].decode().splitlines()[-1])
        self.assertEqual((second['why'], second['back'][10:]), ('limit', 'T00:00:00+00:00'))
        seen = Path(str(path) + '.seen').read_text()
        self.assertNotIn('hush', seen)
        self.assertIn('":root"="deny"', seen)
        self.assertNotIn('--sandbox', seen)

    def test_it_does_not_start_half_set_up(self):
        full = dict(CRM_ORIGIN='https://crm.example', CRM_OWNER='o@prep.example', CRM_CLIENT_ID='c', CRM_CLIENT_SECRET='s')
        for wrong in (dict(CRM_OWNER=''), dict(CRM_ORIGIN='http://crm.example'), dict(CRM_ISSUER='https://login.microsoftonline.com/common/v2.0')):
            self.assertRaises(SystemExit, people.Door, self.store, {**full, **wrong})


class Kept(unittest.TestCase):
    def test_a_kept_answer_is_the_plain_one(self):
        kept = (intake._fold, intake._link_key, intake._club_key, intake._years_in)
        for f in kept:
            f.cache_clear()
        cases = json.loads((Path(__file__).resolve().parents[1] / 'ui/tests/cases.json').read_text(encoding='utf-8'))
        given = [None, '', 0, False, 0.0, True, 1, [], ['2025'], {}, 'Zoë & Co', '2024 to 2026', 'Summer 2028', 'https://www.pell.example/jobs/1001?lang=en', *(c[2] for c in cases['checks'])]
        for x in given * 2:  # the second time round it comes from what was kept
            self.assertEqual(intake.fold(x), intake._fold.__wrapped__(str(x if x is not None else '')), repr(x))
            self.assertEqual(intake.link_key(x), intake._link_key.__wrapped__(str(x or '')), repr(x))
            club = intake._club_key.__wrapped__(intake.fold(x), intake.fold('Hollis University'))
            self.assertEqual(intake.club_key({'Club': x, 'School': 'Hollis University'}), club, repr(x))
            if x and not isinstance(x, str):
                self.assertRaises(TypeError, intake.years_in, x)
            else:
                self.assertEqual(intake.years_in(x), intake._years_in.__wrapped__(x), repr(x))
        self.assertEqual([intake.years_in(x) for x in (0, False, [], 0, None)], ['0', 'false', '', '0', ''])
        self.assertEqual([intake.fold(x) for x in (0, False, None, [])], ['0', 'false', '', ''])

    def test_long_text_is_not_kept(self):
        kept = (intake._fold, intake._link_key, intake._club_key, intake._years_in)
        for f in kept:
            f.cache_clear()
        long = 'Pell 2025 ' * 50
        self.assertEqual(intake.fold(long), ('pell 2025 ' * 50).strip())
        self.assertEqual(intake.link_key('https://pell.example/' + 'a' * 400), 'pell.example/' + 'a' * 400)
        self.assertEqual(intake.years_in(long), '2025')
        intake.club_key({'Club': long, 'School': 'Hollis'})
        self.assertEqual([f.cache_info().currsize for f in (intake._link_key, intake._club_key, intake._years_in)], [0, 0, 0])
        self.assertEqual(intake._fold.cache_info().currsize, 1)  # 'Hollis', and none of the long ones


class Saving(Base):
    def test_a_saved_file_has_the_bytes_json_dump_writes(self):
        value = {'name': 'Zoë Ångström – “Pell” 東京 \u2028', 'nested': {'deep': [[1, {'a': None}], []], 'none': {}}, 'empty': [], 'numbers': [0, -1, 2.5, 1e30, True, False, 10**20]}
        for name in (store.OWN, PUBLIC):
            save(self.private, name, value)
            with open(self.data.parent / 'dumped', 'w', encoding='utf-8') as out:
                json.dump(value, out, ensure_ascii=False, indent=1)
                out.write('\n')
            self.assertEqual((self.private / name).read_bytes(), (self.data.parent / 'dumped').read_bytes())


class Places(unittest.TestCase):
    def test_a_kept_place_is_the_plain_one(self):
        given = ['New York, NY', 'HOUSTON, Texas, United States of America', 'TX - Houston - 5847 San Felipe St Ste 3800', 'Boston, MA Chicago, IL', 'London, Greater London, England, United Kingdom', 'Remote', '2 Locations', 'Zoë; New York', ' ']
        watch.tidy.cache_clear()
        for place in given * 2:  # the second time round it comes from what was kept
            self.assertEqual(watch.tidy(place), boards.tidy(place), place)
            self.assertIs(type(watch.tidy(place)), str, place)  # text cannot be changed by the one who gets it
        self.assertEqual(watch.tidy.cache_info().misses, len(given))


if __name__ == '__main__':
    unittest.main()
