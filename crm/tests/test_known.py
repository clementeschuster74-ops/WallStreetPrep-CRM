"""What the server knows from the call before must never be older than what is saved. Every answer is compared with one worked out from the files alone."""
import copy
import gzip
import json
import os
import random
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'engine')]
import intake  # noqa: E402
import ready  # noqa: E402
import server  # noqa: E402
import store  # noqa: E402
from intake import Refused  # noqa: E402
from store import CAMPUS, OPENINGS, OWN, PUBLIC, SOURCES, Store, load, save  # noqa: E402
from test_batch import JOB, POSTED, added, change, new, program  # noqa: E402

text = lambda x: json.dumps(x, ensure_ascii=False)


class Sealed(Store):
    """Looks whether anybody changed what held(), folded() or page() returned: all of it, down to the last value and the order it stands in."""
    def __init__(self, *a):
        super().__init__(*a)
        self.seals = []

    def seal(self, x):
        self.look()
        if not any(x is y for y, _ in self.seals):
            self.seals = [*self.seals[-7:], (x, text(x))]
        return x

    def look(self):
        for x, said in self.seals:
            if text(x) != said:
                raise AssertionError('somebody changed what the server keeps')

    def held(self, *a):
        return self.seal(super().held(*a))

    def folded(self, *a):
        return self.seal(super().folded(*a))

    def page(self):
        page = super().page()
        self.seal(dict(page))  # the outermost dict is the caller's own
        return page


class Known(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root, self.at, self.n = Path(tmp.name), 0, 0
        schema = copy.deepcopy(intake.SCHEMA)
        self.addCleanup(lambda: (intake.SCHEMA.update(schema), intake.TYPES.clear(), intake.TYPES.update(schema['types']), intake.SCHEMA.update(types=intake.TYPES)))
        self.open()

    def clock(self):
        return f'2027-01-{1 + self.at // 24:02d}T{self.at % 24:02d}:00:00+00:00'

    def open(self):
        folder = Path(tempfile.mkdtemp(dir=self.root))
        self.data, self.private = folder / 'data', folder / 'private'
        posts = lambda n: [dict(POSTED, link=f'{JOB}100{n}', facts={'Division': ['Trading', 'q', '2027-01-01T00:00:00+00:00']})] if n % 2 else []
        self.public = dict(version=1, activity=[], queue=[dict(id='q-aside', kind='change', type='program', record='PRG-0002', column='Location', old='New York, NY', new='Reno, NV', by='watcher', label='x', url=JOB + '1', quote='', state='open')], records=[
            dict(id='FRM-001', type='firm', values={'Firm': 'Alder', 'Website domain': 'alder.example'}), dict(id='SCH-001', type='school', values={'School': 'Hill College', 'Country': 'US', 'Standing': 'Core target'}),
            *(program(n, f'Analyst {n}', f'{JOB}100{n}', postings=posts(n), **({'Division': 'Trading'} if n % 2 else {})) for n in range(1, 5))])
        save(self.data, PUBLIC, self.public)
        save(self.data, SOURCES, {'checkedAt': '', 'sources': {'b': {'firm': 'Alder', 'url': '', 'read': '2027-01-01', 'problem': ''}}})
        (self.data / 'logos').mkdir()
        for name in ('firm-alder.png', 'firm-birch.png', 'club-hill-college-finance-club.png'):
            (self.data / 'logos' / name).write_bytes(b'x')
        self.store = Sealed(self.data, self.private, self.clock)

    def answer(self, store_, me=None):
        h = server.Handler.__new__(type('H', (server.Handler,), {'logos': self.private / 'logos'}))
        h.store, h.me = store_.signed(me) if me else store_, me
        h.door = mock.Mock(names=lambda: {'AB': 'Ann'}) if me else None
        return h

    def right(self, me=None):
        """The same, byte for byte, as a server that starts now would answer from the files."""
        fresh = Store(self.data, self.private, self.clock)
        self.assertEqual(text(self.store.page()), text(fresh.view()))
        self.assertEqual(text(self.store.held(self.private, OWN)), text(load(self.private, OWN)))
        for who in (me,) if me else (None, dict(by='AB', id='a', role='owner'), dict(by='CD', id='c', role='adder')):
            view = self.answer(self.store, who).view()
            self.assertEqual(text(view), text(self.answer(fresh, who).view()))
            sent = ready.plain(self.store.known, view)
            self.assertEqual(json.loads(sent), json.loads(text(view)))  # and so is what goes to the page
            self.assertEqual(gzip.decompress(ready.packed(self.store.known, view)), sent)

    def add(self, *items):
        self.at += 1
        self.n += 1
        return self.store.add([dict(x, id=f'{x["id"]}-{self.n}') for x in items], True)

    def board(self, record, field, value, **more):
        r = next(r for r in self.public['records'] if r['id'] == record)
        self.public['activity'].append(dict(dict(id=f'w{len(self.public["activity"])}', at=self.clock(), by='watcher', record=record, label='x', field=field, old=r['values'].get(field, ''), value=value, source=JOB + '1', quote=''), **more))
        r['values'][field] = value
        save(self.data, PUBLIC, self.public)

    # ---- It is used at all
    def test_a_save_works_the_page_out_once(self):
        with mock.patch.object(store, 'view', side_effect=store.view) as worked:
            self.store.page()
            self.assertEqual(worked.call_count, 1)
            self.add(change('a', 'Location', 'New York, NY', 'Boston, MA'), new('f', 'firm', Firm='Birch', **{'Website domain': 'birch.example'}))
            self.assertEqual(worked.call_count, 1)  # judged by the page that was shown
            self.store.page()
            self.store.page()
            self.assertEqual(worked.call_count, 2)
        self.right()

    def test_nobody_changes_what_is_kept(self):
        """Each kind of call, one by one. right() has looked by itself after every step of the other tests as well."""
        lines = lambda **k: [a['id'] for a in self.store.page()['activity'] if all(a.get(x) == v for x, v in k.items())]
        self.board('PRG-0002', 'Deadline', '2027-02-01', drop='moved')
        self.store.page()
        calls = [
            lambda: self.add(change('a', 'Location', 'New York, NY', 'Boston, MA'), added('n', 'Other analyst'), new('c', 'club', School='Hill College', Club='Finance Club'), new('d', 'club', School='Hill College', Club='Investment Club')),
            lambda: self.store.add([change('w', 'Location', 'Boston, MA', 'Austin, TX', by='AB'), change('v', 'Location', 'Boston, MA', 'Reno, NV', by='CD')]),
            lambda: self.store.add([change('u', 'Location', 'Boston, MA', 'Austin, TX', by='EF')]),
            lambda: self.store.decide(self.store.page()['queue'][0]['id'], 'approved', 'https://pages.example/x'),
            lambda: self.store.decide('q-aside', 'approved', 'https://pages.example/x'),
            lambda: self.store.undo(lines(record='PRG-0002', by='you')[0]),
            lambda: self.store.undo(lines(record='PRG-0002', by='watcher')[0]),
            lambda: self.store.undo(lines(record='PRG-0001')[:2]),
            lambda: self.store.merge('PRG-0004', 'PRG-0003', also={'Division': 'Trading'}),
            lambda: self.store.undo(next(a['id'] for a in self.store.page()['activity'] if a.get('into'))),
            lambda: self.store.take_out('PRG-0003'),
            lambda: self.store.keep_mine({'change': {'stars': {'PRG-0001': True, 'PRG-0002': False}, 'views': {}}}),
            lambda: self.store.alter({'type': 'club', 'field': {'name': 'Room', 'kind': 'text'}, 'by': 'you'}),
            lambda: self.answer(self.store).view(), lambda: self.answer(self.store, dict(by='AB', id='a', role='owner')).view(),
            self.store.view, self.store.for_ask, self.store.settle_in]
        for n, call in enumerate(calls):
            with self.subTest(n):
                call()
                self.store.look()
                self.right()

    # ---- What each kept thing depends on, changed between two calls
    def test_a_file_written_by_hand_is_seen_even_with_its_old_time_and_size(self):
        self.add(change('a', 'Location', 'New York, NY', 'Boston, MA'))
        self.right()
        for folder, name, old, now_ in ((self.private, OWN, 'Boston, MA', 'Austin, TX'), (self.data, PUBLIC, 'Analyst 2', 'Analyst 9'), (self.data, SOURCES, 'Alder', 'Birch'), (self.private, OWN, 'Austin, TX', 'Denver, CO')):
            path = folder / name
            was = path.stat()
            path.write_text(path.read_text().replace(old, now_))
            os.utime(path, ns=(was.st_atime_ns, was.st_mtime_ns))
            self.assertEqual((was.st_size, was.st_mtime_ns, was.st_ino), (path.stat().st_size, path.stat().st_mtime_ns, path.stat().st_ino))
            self.assertIn(now_, text(self.store.page()))
            self.right()
        self.add(change('b', 'Location', 'Denver, CO', 'Reno, NV'))  # the next save goes on from what the hand wrote
        self.right()
        self.assertEqual([x['value'] for x in load(self.private, OWN)['activity']], ['Denver, CO', 'Reno, NV'])
        (self.private / OWN).unlink()
        self.right()
        self.add(change('c', 'Location', 'New York, NY', 'Reno, NV'))
        self.right()

    def test_the_updater_and_the_openings_and_the_calendars(self):
        self.add(change('a', 'Location', 'New York, NY', 'Boston, MA'))
        self.right()
        self.at += 1
        self.board('PRG-0001', 'Location', 'Miami, FL')  # it says something else after a person did
        self.assertEqual(self.store.page()['records'][2]['values']['Location'], 'Miami, FL')
        self.right()
        self.board('PRG-0002', 'Deadline', '2027-02-01', drop='moved')
        self.right()
        self.add(change('b', 'Deadline', '2027-02-01', '2027-02-09', record='PRG-0002'))
        self.assertEqual(self.store.page()['drops'][0]['due'], '2027-02-09')
        self.right()
        save(self.data, SOURCES, {'checkedAt': '2027-01-01T09:00:00+00:00', 'sources': {}})
        save(self.data, OPENINGS, [{'firm': 'Alder', 'on': '2027-01-05', 'url': ''}])
        save(self.private, CAMPUS, {'seen': {}, 'read': {}, 'at': '2027-01-01'})
        self.assertEqual(self.store.page()['openings'][0]['on'], '2027-01-05')
        self.right()
        self.store.settle_in()  # from here on it reads its own copy
        save(self.data, PUBLIC, dict(self.public, records=[]))
        self.assertEqual(len(self.store.page()['records']), 6)
        self.right()

    def test_the_day_turns(self):
        self.board('FRM-001', 'Firm', 'Alder')
        self.add(new('e', 'event', Event='Visit', School='Hill College', Date='2027-01-02'))
        ahead = lambda: 'Coming events' in text(self.answer(self.store).view()['gaps'])
        self.right()
        one = ahead()
        self.at = 24 * 5
        self.right()
        self.assertEqual((one, ahead()), (False, True))

    def test_the_schema_changes(self):
        self.board('PRG-0002', 'Program name', 'Analyst 1')
        self.add(added('n', 'Other analyst', **{'Location': 'Boston, MA'}))
        self.right()
        self.store.alter({'type': 'club', 'field': {'name': 'Room', 'kind': 'text'}, 'by': 'you'})
        self.right()
        twins = len(self.store.page()['records'])
        with mock.patch.dict(intake.TYPES['program'], same=['Firm', 'Region']):  # another idea of what makes two records one
            self.assertLess(len(self.store.page()['records']), twins)
            self.right()
        self.assertEqual(len(self.store.page()['records']), twins)

    def test_who_asks(self):
        ann, cid = dict(by='AB', id='a', role='owner'), dict(by='CD', id='c', role='adder')
        self.store.signed(ann).keep_mine({'stars': ['FRM-001'], 'views': {}})
        got = {p['by']: self.answer(self.store, p).view() for p in (ann, cid, ann, cid)}
        self.assertEqual({k: (v['me'], v['mine']['stars']) for k, v in got.items()}, {'AB': ({'by': 'AB', 'role': 'owner'}, ['FRM-001']), 'CD': ({'by': 'CD', 'role': 'adder'}, [])})
        self.assertNotIn('me', self.answer(self.store).view())
        self.store.signed(cid).add([change('a', 'Location', 'New York, NY', 'Boston, MA', by='ZZ')], True)
        self.assertEqual(self.answer(self.store, ann).view()['activity'][0]['by'], 'CD')
        self.right()

    def test_what_is_kept_for_everyone_holds_nothing_of_one_person(self):
        ann, cid = dict(by='AB', id='a', role='owner'), dict(by='CD', id='c', role='adder')
        self.right(ann)
        kept = self.store.known['ready']
        self.store.signed(ann).keep_mine({'stars': ['FRM-001'], 'views': {'firm': [{'name': 'Only for Ann'}]}})
        told = {who['by']: ready.plain(self.store.known, self.answer(self.store, who).view()).decode() for who in (ann, cid)}
        self.assertEqual({k: 'Only for Ann' in v for k, v in told.items()}, {'AB': True, 'CD': False})
        self.assertIs(self.store.known['ready'], kept)  # a star or a view writes none of it again
        self.assertEqual(sorted(json.loads(kept['text'] + b'}')), sorted(ready.PARTS))
        self.assertNotIn('Only for Ann', text([str(v) for k, v in self.store.known.items() if k != self.private / 'mine.json']))
        self.add(change('a', 'Location', 'New York, NY', 'Boston, MA'))
        self.right()
        self.assertIsNot(self.store.known['ready'], kept)

    def test_a_picture_put_in_place_of_another(self):
        logos = lambda: self.answer(self.store).view()['logos']
        self.right()
        (self.private / 'logos').mkdir(parents=True)
        self.right()
        for name in ('FRM-001.png', 'SCH-001.svg', 'notes.txt'):
            (self.private / 'logos' / name).write_bytes(b'one')
        self.right()
        self.assertTrue(logos()['FRM-001'].startswith('/logos/FRM-001.png?v='))
        self.assertNotIn('notes', logos())
        was = logos()['FRM-001']
        os.utime(self.private / 'logos' / 'FRM-001.png', ns=(1, 1))  # the folder says nothing of it, only the file does
        self.assertNotEqual(logos()['FRM-001'], was)
        self.right()
        (self.private / 'logos' / 'FRM-001.png').unlink()
        self.assertIn('/logos/came/firm-alder.png', logos()['FRM-001'])
        self.right()

    def test_what_is_missing_is_worked_out_once_until_something_it_goes_by_changes(self):
        with mock.patch.object(server.gaps, 'gaps', side_effect=server.gaps.gaps) as worked:
            again = lambda: (self.answer(self.store).view(), worked.call_count)[1]
            self.assertEqual((again(), again()), (1, 1))
            sources = load(self.data, SOURCES)
            save(self.data, SOURCES, {**sources, 'checkedAt': '2027-01-01T09:00:00+00:00'})  # as every few seconds, while the boards are read
            self.assertEqual(again(), 1)
            sources['sources']['b']['problem'] = 'It turned the reader away'
            save(self.data, SOURCES, sources)
            self.assertEqual(again(), 2)
            save(self.private, store.PAGES, {'read': {'PRG-0001': {'state': 'gone', 'at': '2027-01-01'}}, 'at': ''})
            self.assertEqual(again(), 3)
        self.right()

    def test_pictures(self):
        self.right()
        self.add(change('a', 'Firm', 'Alder', 'Birch', record='FRM-001', type_='firm'))
        self.assertIn('firm-birch.png', self.answer(self.store).view()['logos']['FRM-001'])
        self.right()
        (self.data / 'logos' / 'firm-birch.png').unlink()
        self.right()  # the one it came with
        os.utime(self.data / 'logos' / 'firm-alder.png', ns=(1, 1))
        self.right()
        shutil.rmtree(self.data / 'logos')
        self.assertEqual(self.answer(self.store).view()['logos'], {})
        self.right()

    def test_what_is_refused_halfway_leaves_nothing(self):
        self.add(change('a', 'Location', 'New York, NY', 'Boston, MA'), change('b', 'Division', '', 'Trading', record='PRG-0002'))
        self.right()
        before, lines = (self.private / OWN).read_bytes(), {a['field']: a['id'] for a in self.store.page()['activity']}
        self.assertRaises(Refused, self.store.undo, [lines['Location'], 'nothing'])
        with mock.patch.object(store, 'save', side_effect=OSError('the disk is full')):
            self.assertRaises(OSError, self.add, change('c', 'Location', 'Boston, MA', 'Reno, NV'))
            self.assertRaises(OSError, self.store.undo, lines['Division'])
        self.assertEqual((self.private / OWN).read_bytes(), before)
        self.right()

    # ---- Corrections that reach further than their own record
    def test_a_correction_of_what_the_updater_said_from_a_clock_ahead(self):
        self.board('PRG-0002', 'Location', 'Miami, FL', at='2027-01-09T00:00:00+00:00')
        self.right()
        self.add(change('a', 'Location', 'Miami, FL', 'Boston, MA', record='PRG-0002'))
        self.assertEqual(self.store.page()['records'][3]['values']['Location'], 'Miami, FL')
        self.right()

    def test_a_correction_of_what_a_posting_says(self):
        self.assertIn('Division', self.store.page()['records'][2]['from'])
        self.add(change('a', 'Division', 'Trading', 'Mergers'))
        self.assertNotIn('from', self.store.page()['records'][2])
        self.right()

    def test_a_correction_of_what_a_posting_will_say(self):
        self.public['records'][2]['postings'][0]['facts']['Division'][2] = '2027-01-09T00:00:00+00:00'
        save(self.data, PUBLIC, self.public)
        shown = lambda: self.store.page()['records'][2]['values']['Division']
        self.add(change('a', 'Division', 'Trading', 'Mergers'))
        self.store.undo(self.store.page()['activity'][0]['id'])
        self.assertEqual(shown(), 'Mergers')
        self.add(change('b', 'Division', 'Mergers', 'Trading'))
        self.add(change('c', 'Division', 'Trading', 'Mergers'))
        self.assertEqual(shown(), 'Trading')  # the posting's answer is the newer one again
        self.right()

    def test_a_correction_of_a_record_that_is_two(self):
        self.store.merge('PRG-0002', 'PRG-0001')
        self.assertIn('Division', self.store.page()['records'][2]['from'])
        self.add(change('a', 'Division', 'Trading', 'Mergers', record='PRG-0002'))
        self.right()
        self.add(change('b', 'Division', 'Mergers', 'Trading', record='PRG-0002'))  # what a posting of the other one says
        self.assertIn('Division', self.store.page()['records'][2]['from'])
        self.right()

    def test_a_correction_of_a_program_that_was_dropped(self):
        self.board('PRG-0002', 'Status', 'Closed', drop='closed')
        self.right()
        self.add(change('a', 'Program name', 'Analyst 2', 'Bond analyst', record='PRG-0002'))
        self.assertEqual(self.store.page()['drops'][0]['title'], 'Bond analyst')
        self.right()

    def test_a_correction_on_a_clock_that_went_back(self):
        self.at = 30
        self.add(change('a', 'Location', 'New York, NY', 'Boston, MA'))
        self.right()
        self.at = 3
        self.add(change('b', 'Location', 'New York, NY', 'Reno, NV', record='PRG-0002'))
        self.assertEqual([x['value'] for x in self.store.page()['activity']], ['Boston, MA', 'Reno, NV'])
        self.right()

    # ---- Anything, in any order
    def test_any_calls_in_any_order(self):
        places, names, links = ['New York, NY', 'Boston, MA', 'Austin, TX'], [f'Analyst {n}' for n in range(5)], [f'{JOB}100{n}' for n in range(6)]
        choices = {'Program name': names, 'Application link': links, 'Location': places, 'Status': ['Opened', 'Closed', 'Expected'], 'Division': ['Trading', 'Mergers'], 'Deadline': ['2027-02-01', '2027-03-01'], 'Cycle': ['Summer 2028', 'Summer 2027']}
        for seed in range(30):
            rng = random.Random(seed)
            self.open()
            for step in range(14):
                self.at += rng.random() < .7
                page = self.store.page()
                programs, clubs = ([r for r in page['records'] if r['type'] == t] for t in ('program', 'club'))

                def some(i):
                    if rng.random() < .2:
                        return new(f'k{i}', 'club', School='Hill College', Club=rng.choice(['Finance Club', 'Hill Finance Club', 'Women in Finance']))
                    if rng.random() < .2:
                        return added(f'n{i}', rng.choice(names), rng.choice(['', *links]))
                    r, field = rng.choice(programs), rng.choice([*choices])
                    return change(f'c{i}', field, r['values'].get(field, '') if rng.random() < .9 else 'x', rng.choice(choices[field]), rng.choice(('you', 'AB', 'WEB')), r['id'])
                lines, waits = [a['id'] for a in page['activity'] if not a['undone']] or ['none'], [q['id'] for q in page['queue'] + page['aside']] or ['none']
                do = rng.choice([
                    *[lambda: self.add(some(0))] * 5, lambda: self.add(*map(some, range(rng.randint(2, 6)))), lambda: self.store.add([some(0)]), lambda: self.store.decide(rng.choice(waits), rng.choice(('approved', 'rejected'))),
                    *[lambda: self.store.undo(rng.choice(lines))] * 2, lambda: self.store.undo(rng.sample(lines, min(2, len(lines)))), lambda: self.board(f'PRG-000{rng.randint(1, 4)}', *(lambda f: (f, rng.choice(choices[f])))(rng.choice([*choices]))),
                    *([lambda: self.store.merge(*(r['id'] for r in rng.sample(programs, 2))), lambda: self.store.take_out(rng.choice(programs + clubs)['id'])] if len(programs) > 2 else [])])
                try:
                    do()
                except Refused:
                    pass
                self.right()
                self.store.look()


if __name__ == '__main__':
    unittest.main()
