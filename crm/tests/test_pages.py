"""python3 -B -m unittest discover -s crm/tests -p "test_pages.py"      no network; every firm and page here is invented"""
import datetime as dt
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
import gaps  # noqa: E402
import pages  # noqa: E402
from store import PAGES, PUBLIC, Store, load, save  # noqa: E402

PAGE, LINK = 'https://pell.example/dates', 'https://pell.example/jobs/48213'
QUOTE = 'Applications for the 2028 program close on January 30, 2027'


class Pages(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.at = '2027-01-02T10:00:00+00:00'
        self.store = Store(Path(tmp.name) / 'data', Path(tmp.name) / 'private', clock=lambda: self.at)
        self.store.add([dict(id='f1', kind='new', type='firm', values={'Firm': 'Pell River', 'Website domain': 'pell.example'}, source='', by='AB', at=self.at)], approve=True)
        self.store.add([dict(id='p1', kind='new', type='program', values={'Firm': 'Pell River', 'Program name': '2028 Summer Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened', 'Deadline': '2027-01-30', 'Application link': LINK}, source=PAGE, quote=QUOTE, by='AB', at=self.at)], approve=True)
        self.id = next(r['id'] for r in self.store.view()['records'] if r['type'] == 'program')

    def look(self, page, link='<p>Apply</p>', day=2, same=True):
        self.at = f'2027-01-{day:02d}T10:00:00+00:00'
        def text(client, url, headers=None):
            got = page if url == PAGE else link
            if isinstance(got, int):
                raise HTTPError(url, got, 'no', {}, None)
            return got
        before = self.store.view()
        with mock.patch.object(pages.boards.Client, 'text', text), mock.patch.object(pages, 'now', lambda: self.at), mock.patch.object(pages.time, 'time', lambda: dt.datetime.fromisoformat(self.at).timestamp()):
            pages.run(self.store, every=0, sites=object())
        if same:
            self.assertEqual(self.store.view(), before)  # it changes no record
        return load(self.store.private, PAGES)['read'][self.id]['state']

    def listed(self):
        return next(c['records'] for c in gaps.now_of(self.store)['checks'] if 'no longer says' in c['what'])

    def test_a_page_that_loses_its_words_is_listed_and_one_that_gets_them_back_is_not(self):
        self.assertEqual(self.look(f'<p>{QUOTE.replace(" on ", " <b>on</b>&nbsp;")}.</p>'), 'says')
        self.assertEqual(self.listed(), [])
        self.assertEqual(self.look('<p>Applications are closed.</p>'), 'changed')
        self.assertEqual(self.listed(), [self.id])
        self.assertEqual(self.look(f'<p>{QUOTE}</p>'), 'says')
        self.assertEqual(self.listed(), [])

    def test_a_page_that_never_showed_them_or_is_down_accuses_nobody(self):
        self.assertEqual(self.look('<script>draw()</script>'), 'unread')
        self.assertEqual(self.look(503), 'unread')
        self.assertEqual(self.listed(), [])

    def test_a_link_that_is_gone_is_listed(self):
        self.assertEqual(self.look(f'<p>{QUOTE}</p>', link=404), 'gone')
        self.assertEqual(self.listed(), [self.id])

    def test_an_open_program_whose_link_is_gone_on_two_days_is_closed_and_can_be_undone(self):
        status = lambda: next(r['values']['Status'] for r in self.store.view()['records'] if r['id'] == self.id)
        self.look(503, link=404)
        self.look(503, day=3)  # it was down for a moment
        self.look(503, link=404, day=4)
        self.assertEqual(status(), 'Opened')
        self.look(503, link=404, day=5, same=False)
        self.assertEqual(status(), 'Closed')
        x = self.store.view()['activity'][0]
        self.assertEqual((x['by'], x['source'], x['old']), ('WEB', LINK, 'Opened'))
        self.store.undo(x['id'])
        for day in (6, 7, 8):  # a person is believed
            self.look(503, link=404, day=day)
            self.assertEqual(status(), 'Opened')
        self.look(503, day=9)  # until the page was back and went away anew
        self.look(503, link=404, day=10)
        self.look(503, link=404, day=11, same=False)
        self.assertEqual(status(), 'Closed')

    def test_a_new_link_is_given_two_days_of_its_own(self):
        r = lambda: next(r['values'] for r in self.store.view()['records'] if r['id'] == self.id)
        self.look(503, link=404)
        self.store.add([dict(id='c1', kind='change', type='program', record=self.id, label='x', field='Application link', old=LINK, value='https://pell.example/jobs/59999', source='', by='AB', at=self.at)], approve=True)
        self.look(503, link=404, day=3)
        self.assertEqual((r()['Application link'], r()['Status']), ('https://pell.example/jobs/59999', 'Opened'))
        self.look(503, link=404, day=4, same=False)
        self.assertEqual(r()['Status'], 'Closed')

    def test_a_new_link_where_the_last_look_did_not_say_which_link_it_read(self):
        def forget():
            read = load(self.store.private, PAGES)
            read['read'][self.id].pop('link')
            save(self.store.private, PAGES, read)
        status = lambda: next(r['values']['Status'] for r in self.store.view()['records'] if r['id'] == self.id)
        self.look(503, link=404)
        forget()
        self.at = '2027-01-02T12:00:00+00:00'
        self.store.add([dict(id='c2', kind='change', type='program', record=self.id, label='x', field='Application link', old=LINK, value='https://pell.example/jobs/59999', source='', by='AB', at=self.at)], approve=True)
        self.look(503, link=404, day=3)
        self.assertEqual(status(), 'Opened')
        forget()
        self.look(503, link=404, day=4, same=False)  # nothing changed since: it is the same link
        self.assertEqual(status(), 'Closed')

    def test_a_board_that_lists_a_closed_program_opens_it(self):
        self.look(503, link=404)
        self.look(503, link=404, day=3, same=False)
        there = 'https://pell.example/jobs/1'
        public = load(self.store.data, PUBLIC)
        public['records'].append(dict(id='PRG-0001', type='program', values={'Firm': 'Pell River', 'Program name': '2028 Summer Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened', 'Application link': there}, postings=[dict(link=there, place='', opened='', due='', src=['a'])]))
        public['activity'].append(dict(id='w1', at='2027-01-05T00:00:00+00:00', by='watcher', record='PRG-0001', label='x', field='', old='', value='2028 Summer Analyst', source=there, quote=''))
        save(self.store.data, PUBLIC, public)
        r, = (r for r in self.store.view()['records'] if r['type'] == 'program')
        self.assertEqual((r['values']['Status'], r['values']['Application link'], r['from']['Status']['url']), ('Opened', there, there))

    def test_what_a_posting_says_about_visas_is_saved_and_silence_is_told_apart(self):
        said = lambda: next(r['values'].get('Visa sponsorship', '') for r in self.store.view()['records'] if r['id'] == self.id)
        posting = lambda more: '<h1>2028 Summer Analyst</h1><p>What you will do</p>' + '<p>Requirements: a degree and an eye for detail in all that you write.</p>' * 20 + more
        self.look(503, link='<p>Apply</p>')  # not the posting
        self.look(503, link=posting('<p>Our counsel helps interns with visas in ways that vary.</p>'), day=3)  # words that no rule reads are not silence
        self.assertEqual(said(), '')
        self.look(503, link=posting(''), day=4, same=False)
        self.assertEqual(said(), 'Not stated')
        words = 'Our 2028 private credit analyst internship. ' + 'You will apply what you learn. Responsibilities and qualifications follow. ' * 30
        self.assertEqual([pages.on_visas('2028 Private Credit Analyst', words, 'https://pell.example/' + x) for x in ('careers/', 'private-credit-analyst')], [None, ('Not stated', '')])
        self.look(503, link=posting('<p>We will not sponsor applicants for work visas.</p>'), day=5, same=False)
        self.assertEqual((said(), self.store.view()['activity'][0]['quote']), ('No', 'We will not sponsor applicants for work visas.'))
        self.look(503, link=posting('<p>We offer visa sponsorship to interns.</p>'), day=6)  # an answer that is saved is not changed from here

    def test_words_are_compared_letter_for_letter(self):
        self.assertTrue(pages.says('We open “Early Insight” –\n in May 2027', '"Early Insight" - in May 2027'))
        self.assertFalse(pages.says('Applications close January 31, 2027', 'Applications close January 30, 2027'))
        self.assertFalse(pages.says('Open now', 'Open'))


if __name__ == '__main__':
    unittest.main()
