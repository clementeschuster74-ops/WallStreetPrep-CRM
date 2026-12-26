"""One page is kept while many changes are saved. It must say what working it out again after every line says."""
import copy
import random
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
import intake  # noqa: E402
import store  # noqa: E402
from intake import Refused  # noqa: E402
from store import OWN, PUBLIC, SOURCES, Store, load, save  # noqa: E402

JOB = 'https://jobs.example/jobs/'
told = lambda page: [(r['id'], r['type'], r['values'], r.get('postings')) for r in page['records']]


class Replay(Store):
    """Works the page out again after every line, as it was done before."""
    @staticmethod
    def after(page, x):
        return None


class Checked(Store):
    """Compares the kept page with view() after every line."""
    kept = again = 0

    def change(self):
        self.reading = super().change()
        return self

    def __enter__(self):
        own, self.fresh = self.reading.__enter__()
        return own, self.fresh

    def __exit__(self, *wrong):
        return self.reading.__exit__(*wrong)

    def after(self, page, x):
        kept = super().after(page, x)
        if kept is None:
            self.again += 1
            return None
        self.kept += 1
        page = self.fresh()
        if told(kept) != told(page):
            raise AssertionError(f'after {x}')
        for (type_, near), saved in kept.get('index', {}).items():
            for r in page['records']:
                if r['type'] == type_ and saved.find(type_, r['values'])['id'] != intake.twin(type_, r['values'], page['records'], near)['id']:
                    raise AssertionError(f'{r} has another twin after {x}')
        return kept


def program(n, name, link, **k):
    return dict(id=f'PRG-{n:04d}', type='program', postings=k.pop('postings', []), values={'Firm': 'Alder', 'Program name': name, 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened', 'Application link': link, 'Location': 'New York, NY', **k})


def change(id_, field, old, value, by='you', record='PRG-0001', type_='program'):
    return dict(id=id_, kind='change', type=type_, record=record, field=field, old=old, value=value, label='x', source='', by=by, at='2027-01-01')


def new(id_, type_, by='you', **values):
    return dict(id=id_, kind='new', type=type_, values=values, label='x', source='', by=by, at='2027-01-01')


def added(id_, name, link='', **k):
    return new(id_, 'program', **{'Firm': 'Alder', 'Program name': name, 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened', 'Application link': link, **k})


POSTED = dict(link=JOB + '5555', place='', opened='', due='', src=['b'])
RESULTS = lambda said: {x['id']: x['result'] for x in said}


class Batches(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder, self.at = Path(tmp.name), 0

    def clock(self):
        return f'2027-01-{1 + self.at // 24:02d}T{self.at % 24:02d}:00:00+00:00'

    def open(self, *records, stores=(Checked, Replay)):
        self.public = dict(version=1, records=[dict(id='FRM-001', type='firm', values={'Firm': 'Alder', 'Website domain': 'alder.example'}), *copy.deepcopy(records)], activity=[], queue=[])
        self.data = Path(tempfile.mkdtemp(dir=self.folder))
        self.stores = [kind(self.data, Path(tempfile.mkdtemp(dir=self.folder)), self.clock) for kind in stores]
        save(self.data, PUBLIC, self.public)
        save(self.data, SOURCES, {'checkedAt': '', 'sources': {}})

    def board(self, record, field, value, at=None):
        """The updater saves something newer."""
        r = next(r for r in self.public['records'] if r['id'] == record)
        self.public['activity'].append(dict(id=f'w{len(self.public["activity"])}', at=at or self.clock(), by='watcher', record=record, label='x', field=field, old=r['values'].get(field, ''), value=value, source=JOB + '1', quote=''))
        r['values'][field] = value
        save(self.data, PUBLIC, self.public)

    def both(self, do):
        """The same step in both. What they answer, save and show is the same."""
        self.at += 1
        out = []
        for s in self.stores:
            try:
                out.append(do(s))
            except Refused as e:
                out.append(str(e))
        self.assertEqual(out[0], out[1])
        self.assertEqual(*(load(s.private, OWN) for s in self.stores))
        self.assertEqual(*({k: v for k, v in s.view().items() if k != 'version'} for s in self.stores))
        return out[0]

    def add(self, *items, approve=True):
        return RESULTS(self.both(lambda s: s.add(copy.deepcopy(list(items)), approve)))

    # ---- Four batches that a page kept without care gets wrong
    def test_a_new_program_joins_one_whose_link_the_board_changed_after_a_person(self):
        self.open(program(1, 'Analyst', JOB + '1111'))
        self.add(change('a', 'Application link', JOB + '1111', JOB + '2222'))
        self.at += 1
        self.board('PRG-0001', 'Application link', JOB + '3333')
        self.assertEqual(self.add(added('n', 'Other analyst', JOB + '2222', Location='Boston, MA'), change('c', 'Location', 'New York, NY', 'Chicago, IL')), {'n': 'saved', 'c': 'waiting'})

    def test_so_does_one_whose_name_or_website_it_changed(self):
        self.open(program(1, 'Analyst', JOB + '1111'))
        self.add(change('a', 'Program name', 'Analyst', 'Bond analyst'), change('b', 'Website domain', 'alder.example', 'birch.example', record='FRM-001', type_='firm'))
        self.at += 1
        self.board('PRG-0001', 'Program name', 'Stock analyst')
        self.board('FRM-001', 'Website domain', 'cedar.example')
        self.assertEqual(self.add(added('n', 'Bond analyst', Location='Boston, MA'), change('c', 'Location', 'New York, NY', 'Chicago, IL')), {'n': 'saved', 'c': 'waiting'})
        self.assertEqual(self.add(new('f', 'firm', Firm='Birch', **{'Website domain': 'birch.example'})), {'f': 'saved'})

    def test_a_board_puts_its_link_back_on_a_program_the_page_check_closed(self):
        self.open(program(1, 'Analyst', JOB + '5555', postings=[POSTED]))
        self.add(change('a', 'Application link', JOB + '5555', JOB + '2222'))
        self.assertEqual(self.add(change('b', 'Status', 'Opened', 'Closed', 'WEB'), change('c', 'Application link', JOB + '2222', JOB + '7777')), {'b': 'saved', 'c': 'waiting'})

    def test_a_listed_program_stays_open_whatever_the_page_check_says(self):
        self.open(program(1, 'Analyst', JOB + '5555', postings=[POSTED]))
        self.assertEqual(self.add(change('b', 'Status', 'Opened', 'Closed', 'WEB'), change('c', 'Status', 'Opened', 'Expected')), {'b': 'saved', 'c': 'saved'})

    def test_what_a_board_said_on_a_clock_that_is_ahead_still_wins(self):
        two = change('a', 'Location', 'Miami, FL', 'Boston, MA'), change('b', 'Location', 'Miami, FL', 'Austin, TX')
        self.open(program(1, 'Analyst', JOB + '1111'))
        self.board('PRG-0001', 'Location', 'Miami, FL', '2027-01-09T00:00:00+00:00')
        self.assertEqual(self.add(*two), {'a': 'saved', 'b': 'saved'})
        self.open(program(1, 'Analyst', JOB + '5555', Location='Miami, FL', postings=[dict(POSTED, facts={'Location': ['Miami, FL', 'q', '2027-01-09T00:00:00+00:00']})]))  # the same, said by the posting itself
        self.assertEqual(self.add(*two), {'a': 'saved', 'b': 'saved'})

    # ---- One batch
    def test_two_changes_to_one_field_and_a_refused_item_between(self):
        self.open(program(1, 'Analyst', JOB + '1111'), program(2, 'Trader', JOB + '2222'))
        said = self.add(change('a', 'Location', 'New York, NY', 'Boston, MA'), change('b', 'Location', 'New York, NY', 'Austin, TX'), added('c', 'Third', Firm='Nobody'), change('d', 'Location', 'New York, NY', 'Reno, NV', record='PRG-0002'))
        self.assertEqual(said, {'a': 'saved', 'b': 'waiting', 'c': 'waiting', 'd': 'saved'})
        self.assertEqual([r['values']['Location'] for r in self.stores[0].view()['records'][1:]], ['Boston, MA', 'Reno, NV'])

    def test_new_records_name_each_other_and_none_is_saved_twice(self):
        self.open()
        said = self.add(new('f', 'firm', Firm='Birch', **{'Website domain': 'birch.example'}), new('g', 'firm', Firm='Birch & Co', **{'Website domain': 'birch.example'}), added('p', 'Analyst', JOB + '1111', Firm='Birch'), added('q', 'Analyst two', JOB + '1111', Firm='Birch'), added('r', 'Analyst three', Firm='Birch'))
        self.assertEqual(said, {'f': 'saved', 'g': 'waiting', 'p': 'saved', 'q': 'waiting', 'r': 'saved'})
        self.assertEqual([r['id'] for r in self.stores[0].view()['records'][1:]], ['FRM-A001', 'PRG-A0001', 'PRG-A0002'])
        self.assertGreater(self.stores[0].kept, 2)

    def test_nothing_is_saved_when_saving_fails(self):
        self.open(program(1, 'Analyst', JOB + '1111'))
        s, items = self.stores[0], [change('a', 'Location', 'New York, NY', 'Boston, MA'), added('n', 'Other analyst')]
        with mock.patch.object(store, 'save', side_effect=OSError('disk full')), self.assertRaises(OSError):
            s.add(copy.deepcopy(items), True)
        self.assertEqual((load(s.private, OWN)['activity'], len(s.view()['records'])), ([], 2))
        self.assertEqual(set(self.add(*items).values()), {'saved'})

    def test_two_people_adding_at_once_lose_nothing(self):
        self.open(stores=(Store,))
        s, said = self.stores[0], []
        go = lambda who: [said.extend(s.add([added(f'{who}{n}{i}', f'{who} {n} {i}') for i in range(5)], True)) for n in range(4)]
        both = [threading.Thread(target=go, args=(who,)) for who in ('Left', 'Right')]
        for t in both:
            t.start()
        for t in both:
            t.join()
        self.assertEqual((len(said), {x['result'] for x in said}), (40, {'saved'}))
        self.assertEqual(sorted(r['id'] for r in s.view()['records'][1:]), [f'PRG-A{n:04d}' for n in range(1, 41)])

    # ---- A decision
    def test_a_yes_settles_the_other_answers_and_undo_brings_them_back(self):
        self.open(program(1, 'Analyst', JOB + '1111'))
        self.add(change('a', 'Location', 'New York, NY', 'Boston, MA'), change('b', 'Location', 'New York, NY', 'Austin, TX'), approve=False)
        one, two = (q['id'] for q in self.stores[0].view()['queue'])
        self.assertIn('link', self.both(lambda s: s.decide(one, 'approved', 'no link')))
        self.assertEqual(len(self.stores[0].view()['queue']), 2)
        self.assertEqual(self.both(lambda s: s.decide(one, 'approved', 'https://alder.example/x'))[0]['result'], 'saved')
        self.assertEqual({q['id']: q['state'] for q in load(self.stores[0].private, OWN)['queue']}, {one: 'applied', two: 'rejected'})
        self.assertEqual(self.both(lambda s: s.decide(two, 'approved')), 'That one was already decided.')
        self.both(lambda s: s.undo(s.view()['activity'][0]['id']))
        self.assertEqual([q['id'] for q in self.stores[0].view()['queue']], [one, two])

    def test_a_yes_to_what_is_out_of_date_is_refused(self):
        self.open(program(1, 'Analyst', JOB + '1111'))
        self.add(change('a', 'Location', 'New York, NY', 'Boston, MA'), approve=False)
        self.at += 1
        self.board('PRG-0001', 'Location', 'Miami, FL')
        self.assertEqual(self.both(lambda s: s.decide(s.view()['queue'][0]['id'], 'approved')), 'The saved value changed since. Look again.')
        self.assertEqual(len(self.stores[0].view()['queue']), 1)

    # ---- Undo
    def test_several_are_undone_together_or_none_is(self):
        self.open(program(1, 'Analyst', JOB + '1111'), stores=(Store,))
        s, lines = self.stores[0], lambda: {(a['record'], a['field'], a['value']): a['id'] for a in s.view()['activity']}
        s.add([change('a', 'Location', 'New York, NY', 'Boston, MA'), change('b', 'Division', '', 'Trading'), added('n', 'Other analyst')], True)
        self.at += 1
        s.add([change('c', 'Location', 'Boston, MA', 'Austin, TX')], True)
        of, kept = lines(), load(s.private, OWN)
        first, second, division, new_ = of['PRG-0001', 'Location', 'Boston, MA'], of['PRG-0001', 'Location', 'Austin, TX'], of['PRG-0001', 'Division', 'Trading'], of['PRG-A0001', '', 'Other analyst']
        for bad, why in (([division, new_, first], 'Something newer was saved there. Undo that first.'), ([division, 'nothing'], 'That was already undone.'), ([], 'There is nothing to undo in that.'), ([division, 1], 'There is nothing to undo in that.')):
            with self.assertRaises(Refused) as said:
                s.undo(bad)
            self.assertEqual((str(said.exception), load(s.private, OWN)), (why, kept))
        s.known.clear()  # as after a start: no page is known from before
        with mock.patch.object(store, 'view', side_effect=store.view) as worked:
            said = s.undo([first, division, first, second, new_])  # in any order, and one named twice
            self.assertEqual(worked.call_count, 1)
        self.assertEqual([x['id'] for x in said], [first, division, second, new_])
        r, = [r for r in s.view()['records'] if r['type'] == 'program']
        self.assertEqual((r['values']['Location'], r['values'].get('Division', '')), ('New York, NY', ''))
        self.assertRaises(Refused, s.undo, first)

    def test_undoing_several_is_undoing_each_from_the_newest_on(self):
        """The same as one call for each, when all of those work. When one of them does not, nothing is undone. The first histories have a record that
        a person added and the page shows as the updater's: once it is gone, the updater's lines stand by themselves."""
        places, names, links = ['New York, NY', 'Boston, MA', 'Austin, TX'], [f'Analyst {n}' for n in range(4)], [f'{JOB}100{n}' for n in range(4)]
        worked = refused = 0
        for seed in (398, 601, 751, 764, 785, 841, 917, 951, 1187, 1188, *range(50)):
            rng = random.Random(seed)
            self.open(program(1, names[0], links[0]), program(2, names[1], links[1]), stores=(Store, Store))

            def both(do):
                for s in self.stores:
                    try:
                        do(s)
                    except Refused:
                        pass
            for step in range(rng.randint(3, 8)):
                if rng.random() < .7:
                    self.at += 1
                if rng.random() < .4:
                    self.board(rng.choice(('PRG-0001', 'PRG-0002')), *rng.choice([('Location', rng.choice(places)), ('Program name', rng.choice(names)), ('Application link', rng.choice(links))]))
                programs = [r for r in self.stores[0].view()['records'] if r['type'] == 'program']
                items = [added(f'n{step}', rng.choice(names), rng.choice(['', *links]))] if rng.random() < .5 else []
                for i in range(2):
                    r, (field, some) = rng.choice(programs), rng.choice([('Location', places), ('Program name', names), ('Application link', links)])
                    items.append(change(f'c{step}{i}', field, r['values'].get(field, ''), rng.choice(some), record=r['id']))
                at_once = rng.random() < .8
                both(lambda s: s.add(copy.deepcopy(items), at_once))
                waiting = self.stores[0].view()['queue']
                if waiting and rng.random() < .6:
                    id_, answer = rng.choice(waiting)['id'], rng.choice(('approved', 'approved', 'rejected'))
                    both(lambda s: s.decide(id_, answer))
                if rng.random() < .3 and (shown := self.stores[0].view()['activity']):
                    id_ = rng.choice(shown)['id']
                    both(lambda s: s.undo(id_))
            one, each = self.stores
            lines, share = [a['id'] for a in each.view()['activity'] if not a['undone'] and not a.get('undoes')], rng.choice((.2, .6, 1))
            some = [i for i in lines if rng.random() < share] or lines[:1]
            if not some:
                continue
            before = load(one.private, OWN)
            self.assertEqual(before, load(each.private, OWN))
            self.at += 1
            try:
                for i in some:
                    each.undo(i)
            except Refused:
                refused += 1
                self.assertRaises(Refused, one.undo, some)
                self.assertEqual(load(one.private, OWN), before)
                continue
            worked += 1
            one.undo(rng.sample(some, len(some)))
            self.assertEqual(load(one.private, OWN), load(each.private, OWN))
            self.assertEqual(*({k: v for k, v in s.view().items() if k != 'version'} for s in self.stores))
        self.assertGreater(min(worked, refused), 10)

    # ---- Any batch
    def test_any_batch_says_what_a_full_replay_says(self):
        """Few names and few links, so that much of it collides. Boards answer again on what a person corrected, sometimes from a clock ahead."""
        rng, kept, again = random.Random(7), 0, 0
        names, links, places = [f'Analyst {n}' for n in range(5)], [f'{JOB}100{n}' for n in range(6)], ['New York, NY', 'Boston, MA', 'Austin, TX']
        choices = {'Program name': names, 'Application link': links, 'Location': places, 'Status': ['Opened', 'Closed', 'Expected'], 'Division': ['Trading', 'Mergers']}
        clubs = ['Finance Club', 'The Finance Society', 'Hill Finance Club', 'Investment Club', 'Investing Society', 'Women in Finance']
        for _ in range(25):
            posts = lambda n: [dict(POSTED, link=links[n], facts={'Division': ['Trading', 'q', f'2027-01-{rng.choice((1, 1, 1, 9)):02d}T00:00:00+00:00']})] if n % 2 else []
            self.open(dict(id='SCH-001', type='school', values={'School': 'Hill College', 'Country': 'US'}), *(program(n, names[n], links[n], postings=posts(n), **({'Division': 'Trading'} if n % 2 else {})) for n in range(4)))
            self.at = 24
            for step in range(6):
                page, items = self.stores[0].view(), []
                programs, mine = [r for r in page['records'] if r['type'] == 'program'], [x for x in load(self.stores[0].private, OWN)['activity'] if x['field'] and x['record'][4] != 'A']
                if mine and rng.random() < .5:
                    x = rng.choice(mine)
                    self.at += 1
                    self.board(x['record'], x['field'], rng.choice(choices[x['field']]), rng.choice((None, None, None, '2027-01-09T00:00:00+00:00')))
                once = [(x['field'], x[k]) for x in mine if x['field'] in ('Program name', 'Application link') for k in ('old', 'value')]
                for i in range(rng.randint(2, 7)):
                    by, id_ = rng.choice(('you', 'you', 'AB', 'AI')), f'i{step}{i}'
                    if rng.random() < .25:
                        items.append(new(id_, 'club', by, School='Hill College', Club=rng.choice(clubs)))
                    elif rng.random() < .45:
                        x = added(id_, rng.choice([*names, 'Analyst 9']), rng.choice(['', *links]))
                        if once:
                            x['values'].update([('Application link', ''), rng.choice(once)])
                        items.append(dict(x, by=by))
                    else:
                        r, field = rng.choice(programs), rng.choice([*choices, 'Program name'])
                        value = rng.choice(choices[field])
                        if field == 'Status' and rng.random() < .5:
                            by, value = 'WEB', 'Closed'
                        items.append(change(id_, field, r['values'].get(field, ''), value, by, r['id']))
                self.add(*items)
            kept, again = kept + self.stores[0].kept, again + self.stores[0].again
        self.assertGreater(min(kept, again), 60)  # both ways were taken


if __name__ == '__main__':
    unittest.main()
