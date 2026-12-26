"""The universities' calendars, with a stand-in for the web. Every university, firm and event here is invented."""
import datetime as dt
import io
import json
import re
import sys
import tempfile
import unittest
from email.message import Message
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
import boards  # noqa: E402
import campus  # noqa: E402
import feeds  # noqa: E402
from store import CAMPUS, Store, load, save  # noqa: E402

day = lambda n: (dt.datetime.now(dt.timezone.utc).date() + dt.timedelta(n)).isoformat()
LAKE, HILL, MILL = 'careers.lakeshore.example', 'calendar.hill.example', 'events.mill.example'
LIST = [dict(school='Lakeshore University', host=LAKE, kind='uconnect'), dict(school='Hill College', host=HILL, kind='localist'), dict(school='Mill College', host=MILL, kind='livewhale')]


def item(n, title, on, text='', made=True):
    """One event in a career office's feed."""
    link = f'https://{LAKE}/events/{on.replace("-", "/")}/event-{n}/' if on else f'https://{LAKE}/news/{n}/'
    return f'<item><title>{title}</title><link>{link}</link>{f"<dc:creator><![CDATA[Handshake #Event:{n}]]></dc:creator>" if made else ""}<content:encoded><![CDATA[<p>{text}</p>]]></content:encoded></item>'


def local(n, title, start, end='', **k):
    """One event of a whole calendar."""
    all_day = k.pop('all_day', False)
    return {'event': dict(dict(id=n, title=title, status='live', localist_url=f'https://{HILL}/event/{n}', description_text='', event_instances=[{'event_instance': dict(start=start, end=end or None, all_day=all_day)}]), **k)}


def whale(n, title, start, **k):
    return dict(dict(id=n, title=title, date_iso=start, url=f'https://{MILL}/event/{n}'), **k)


class Web(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Store(Path(tmp.name, 'data'), Path(tmp.name, 'private'))
        self.pages, self.asked, self.robots, self.n = {}, [], {}, 0
        test = self

        class Opener:
            def open(self, request, timeout=0):
                url = request.full_url
                test.asked.append(url)
                page = test.pages.get(url, 404)
                page = page.pop(0) if isinstance(page, list) else page  # a list: another answer each time
                if isinstance(page, Exception):
                    raise page
                if isinstance(page, int):
                    raise HTTPError(url, page, 'no', {}, io.BytesIO())
                answer = io.BytesIO(page.encode())
                answer.headers = Message()  # not packed
                return answer
        listed = Path(tmp.name, 'list.json')
        listed.write_text(json.dumps(LIST))
        for what in (mock.patch.object(feeds, 'OPENER', Opener()), mock.patch.object(campus, 'LIST', listed)):
            what.start()
            self.addCleanup(what.stop)
        self.feed(), self.whole(), self.search()

    def sites(self):
        return boards.Sites(fetch=lambda host: self.robots.get(host, ''), sleep=lambda _: None)

    # What each calendar answers from now on
    def feed(self, *items, page=1):
        self.pages[f'https://{LAKE}/events/feed/' + (f'?paged={page}' if page > 1 else '')] = f'<rss>{"".join(items)}</rss>'

    def whole(self, *events, page=1, of=1):
        self.pages[f'https://{HILL}/api/2/events?days={campus.FAR}&pp=100&page={page}'] = json.dumps(dict(events=events, page=dict(current=page, total=of)))

    def search(self, found=(), **by):
        for q in campus.ASK:
            self.pages[f'https://{MILL}/live/json/events/search/{quote(q)}/max/50'] = json.dumps(by.get(q.replace(' ', '_'), list(found)))


class Readers(Web):
    def read(self, which, first=False):
        src = LIST[which]
        return list(campus.KIND[src['kind']](src, boards.Client(self.sites(), 90), first))

    def test_a_career_office(self):
        self.feed(item(7, '<![CDATA[Evercrest &amp; Co. Info Session]]>', '2027-02-03', 'Open to all &amp; <b>free</b>'), item(8, 'Career Fair', '2027-02-04', made=False), item(9, 'A piece of news', ''))
        self.assertEqual(self.read(0), [
            ('hs7', 'Evercrest & Co. Info Session', '2027-02-03', '', '', f'https://{LAKE}/events/2027/02/03/event-7/', 'Open to all & free', ''),
            ('/event-8', 'Career Fair', '2027-02-04', '', '', f'https://{LAKE}/events/2027/02/04/event-8/', '', '')])  # one without a day is no event

    def test_how_far_a_career_office_is_read(self):
        ten = lambda page: [item(page * 100 + i, 'Career Fair', '2027-02-04') for i in range(10)]
        for page in range(1, 11):
            self.feed(*ten(page), page=page)
        self.assertEqual([len(self.read(0, first)) for first in (True, False)], [10 * campus.FIRST, 10 * campus.PAGES])
        self.pages[f'https://{LAKE}/events/feed/?paged=2'] = 404  # past the last page
        self.assertEqual(len(self.read(0)), 10)
        self.pages[f'https://{LAKE}/events/feed/'] = 404  # no such feed at all
        self.assertRaises(HTTPError, self.read, 0)

    def test_a_file_of_all_groups(self):
        src = dict(school='Lakeshore University', host=LAKE, kind='campusgroups', file='lake/ical_lake.ics')
        event = lambda n, title, a, b, more='': f'BEGIN:VEVENT\r\nORGANIZER;CN="Trading Society":mailto:no@lake.example\r\nDTSTART{a}\r\nDTEND{b}\r\n{more}SUMMARY;ENCODING=QUOTED-PRINTABLE:{title}\r\nURL:https://{LAKE}/rsvp?id={n}\r\nDESCRIPTION:Bring a team\\, or\r\n  come alone\\nFree\r\nEND:VEVENT\r\n'
        self.pages[f'https://{campus.STORE}/ical/lake/ical_lake.ics'] = 'BEGIN:VCALENDAR\r\n' + event(1, 'Trading Competition', ':20270403T230000Z', ':20270404T010000Z') + event(2, 'Conference', ';VALUE=DATE:20270405', ';VALUE=DATE:20270407') + event(3, 'Called off', ':20270403T230000Z', ':20270404T010000Z', 'STATUS:CANCELLED\r\n') + 'END:VCALENDAR'
        read = lambda: list(campus.KIND['campusgroups'](src, boards.Client(self.sites(), 90), False))
        self.assertEqual(read(), [
            ('1', 'Trading Competition', '2027-04-03', '2027-04-03', '7 PM to 9 PM ET', f'https://{LAKE}/rsvp?id=1', 'Bring a team, or come alone Free', 'Trading Society'),
            ('2', 'Conference', '2027-04-05', '2027-04-06', '', f'https://{LAKE}/rsvp?id=2', 'Bring a team, or come alone Free', 'Trading Society')])
        self.robots[LAKE] = 'User-agent: *\nDisallow: /ical/'  # the file is kept elsewhere, and still the school's own no counts
        self.assertRaises(boards.Blocked, read)

    def test_a_whole_calendar(self):
        self.whole(local(1, 'Case Competition', '2027-02-03T17:30:00-05:00', '2027-02-03T19:00:00-05:00', description_text='Bring a team', filters={'departments': [{'name': 'Finance Club'}, {'name': 'Dean'}]}),
                   local(2, 'Conference', '2027-02-04T00:00:00-05:00', '2027-02-06T00:00:00-05:00', all_day=True, description_text=None, description='<p>Three&nbsp;days</p>'), page=1, of=2)
        self.whole(local(3, 'Called off', '2027-02-03T17:30:00-05:00', status='canceled'), local(4, 'No day yet', '', event_instances=[]), local(5, 'Trek', '2027-07-03T09:00:00-05:00'), page=2, of=2)
        self.assertEqual(self.read(1), [
            ('1', 'Case Competition', '2027-02-03', '2027-02-03', '5:30 PM to 7 PM ET', f'https://{HILL}/event/1', 'Bring a team', 'Finance Club'),
            ('2', 'Conference', '2027-02-04', '2027-02-06', '', f'https://{HILL}/event/2', 'Three days', ''),
            ('5', 'Trek', '2027-07-03', '', '9 AM CT', f'https://{HILL}/event/5', '', '')])

    def test_a_calendar_that_is_searched(self):
        self.search(private_equity=[whale(1, 'PE &amp; You', '2027-02-03T18:00:00-08:00', date2_iso='2027-02-03T19:30:00-08:00', description='<p>Meet</p>'), whale(2, 'Off', '2027-02-03T18:00:00-08:00', is_canceled=1), whale(3, 'No day', '')],
                    career_fair={'meta': {}, 'data': [whale(4, 'Career Fair', '2027-02-04T00:00:00-08:00', date2_iso='2027-02-05T00:00:00-08:00', is_all_day=1, summary='Both days'), 'not an event']})
        self.assertEqual(self.read(2), [
            ('1', 'PE & You', '2027-02-03', '2027-02-03', '6 PM to 7:30 PM PT', f'https://{MILL}/event/1', 'Meet', ''),
            ('4', 'Career Fair', '2027-02-04', '2027-02-05', '', f'https://{MILL}/event/4', 'Both days', '')])
        self.assertEqual(len(self.asked), len(campus.ASK))

    def test_the_hours_say_whose_clock(self):
        at = dt.datetime.fromisoformat
        self.assertEqual(campus.clock_of(at('2027-01-05T12:00:00-07:00')), '12 PM MT')
        self.assertEqual(campus.clock_of(at('2027-07-05T12:05:00-04:00'), at('2027-07-06T12:05:00-04:00')), '12:05 PM ET')  # it ends on another day, which has its own field
        self.assertEqual(campus.clock_of(at('2027-01-05T12:00:00+01:00')), '')


class Rules(unittest.TestCase):
    firms = campus.callings(['American Securities', 'Citadel', 'Citadel Securities', 'Evercrest', 'KKR', 'Pell River Securities', 'Oak'])

    def check(self, want, *titles, text='', school='Lakeshore University', host=LAKE):
        for title in titles:
            with self.subTest(title):
                self.assertEqual(campus.belongs(title, text, campus.firm_in(title, self.firms), school, host), want)

    def test_which_firm_a_title_names(self):
        for title, want in (('Evercrest Info Session', 'Evercrest'), ('Coffee with Pell River', 'Pell River Securities'), ('Citadel Securities Trading Challenge', 'Citadel Securities'), ('Citadel Info Session', 'Citadel'), ('KKR Coffee Chat', 'KKR'),
                            ('The Citadel at Lakeshore', ''), ('American Red Cross Drive', ''), ('Oak Hall Tour', ''), ('Evercrested Butte Ski Trip', ''), ('evercrest', '')):
            with self.subTest(title):
                self.assertEqual(campus.firm_in(title, self.firms), want)

    def test_sports_and_colleges_are_not_firms(self):
        self.check(False, "Women's Soccer: American at Lakeshore", 'American Conference Championship', 'Tennis vs. American', 'Baseball at The Citadel', 'Golf at The Citadel', 'The Citadel Open House', 'Basketball vs Citadel', "Men's Golf at Citadel Invitational")

    def test_fairs(self):
        self.check(True, 'Spring Career & Internship Fair', 'Business Career Fair', 'Fall 2027 All-Majors Career Fair', 'Lakeshore Career Fair', 'Accounting & Finance Career Expo', 'Virtual Job & Internship Fair', 'Lakeshore Business Career Fair SP27 (UP)')
        self.check(False, 'Engineering Career Fair', 'Career Fair: Engineering', 'Spring Career Fair - Engineering Day', 'STEM Career Fair', 'Nursing Career Fair', 'Teacher Job Fair', 'Part-Time Job Fair', 'Evercrest Engineering Career Fair', 'Farmington Career Fair', 'Career Fair Volunteers')

    def test_getting_ready_is_not_an_event(self):
        self.check(False, 'Career Fair Prep', 'Investment Banking Interview Prep Workshop', 'Preparing for the Business Career Fair', 'How to Work a Career Fair', 'Resume Tips for Finance Careers', 'Evercrest Interview Prep')

    def test_finance_and_the_firms_here(self):
        self.check(True, 'Evercrest Info Session', 'Lunch with Evercrest', 'KKR Coffee Chat', 'Investment Banking Info Session', 'Stock Pitch Competition', 'Private Equity Club Coffee Chat', 'Women in Finance Conference', 'Wall Street Trek', 'Healthcare Investment Banking Panel', 'Evercrest Healthcare Investment Banking Info Session', 'Evercrest at Georgia Tech', 'Finance Club Trek to Sacramento')
        self.check(False, '', 'Bake Sale', 'Evercrest Software Engineering Info Session', 'Mill Bank Info Session', 'MBA Investment Banking Panel', 'Finance Committee Meeting', 'Personal Finance Workshop', 'Private Equity Seminar', 'Investment Banking Panel (Canceled)')

    def test_what_the_text_can_and_cannot_do(self):
        self.check(True, 'Alumni Career Panel', text='Alumni from investment banking and private equity talk about their work.')
        self.check(False, 'Alumni Career Panel', text='Alumni from investment banking talk about their work.')  # one word in passing
        self.check(False, 'Alumni Dinner', text='Alumni from investment banking and private equity talk about their work.')

    def test_a_title_without_its_day(self):
        for given, want in (('Evercrest Night (Oct 5)', 'Evercrest Night'), ('Career  Fair - March 5, 2027', 'Career Fair'), ('Career Fair | 3/5/27', 'Career Fair'), ('Register here: Career Fair (info for students)', 'Career Fair'), ('Career\u200b Fair', 'Career Fair'), ('Class of 2029 - Trek', 'Class of 2029 - Trek')):
            self.assertEqual(campus.tidy(given), want)

    def test_what_is_saved(self):
        kind = lambda title, firm='': campus.values('Hill College', '', ('1', title, '2027-02-03', '', '', '', '', ''), firm)['Type']
        self.assertEqual([kind(t) for t in ('Stock Pitch Night', 'Trading Competition', 'Wall Street Trek', 'Business Career Fair', 'Banking Coffee Chat', 'Finance Info Session', 'Finance Conference', 'Finance Club Social', 'Case Competition Deadline')],
                         ['Stock pitch competition', 'Case competition', 'Trek', 'Career fair', 'Coffee chat', 'Info session', 'Conference', 'Other', 'Other'])
        self.assertEqual(kind('Lunch with Evercrest', 'Evercrest'), 'Info session')
        self.assertEqual(campus.values('Hill College', '', ('hs1', 'Evercrest Night', '2027-02-03', '2027-02-03', '6 PM ET', 'https://hill.example/1', 'On Zoom. Open to all majors.', ''), ''), {
            'Event': 'Evercrest Night', 'School': 'Hill College', 'Type': 'Other', 'Date': '2027-02-03', 'Time': '6 PM ET', 'Event page': 'https://hill.example/1',
            'Who may attend': 'Open to all students', 'Status': 'Scheduled', 'Notes': 'Online.'})
        who = lambda text: campus.values('Hill College', '', ('1', 'Finance Night', '2027-02-03', '', '', '', text, ''), '').get('Who may attend')
        self.assertEqual([who(t) for t in ('Open to undergraduates at any university.', 'A chance for undergraduates nationwide to pitch.', 'Open to all undergraduates in the college.', 'Employers nationwide attend.')],
                         ['Students at any college', 'Students at any college', 'Open to all students', None])
        self.assertEqual(campus.values('Hill College', '', ('1', 'Conference', '2027-02-03', '2027-02-05', '', '', '', 'Finance Club'), 'Evercrest')['Ends'], '2027-02-05')

    def test_the_list_itself(self):
        """Every calendar has a reader and a place of its own."""
        listed = json.loads((Path(campus.__file__).with_name('campus.json')).read_text(encoding='utf-8'))
        for s in listed:
            self.assertEqual(set(s), {'school', 'host', 'kind', *(['file'] if s['kind'] == 'campusgroups' else [])}, s)
            self.assertIn(s['kind'], campus.KIND)
            self.assertRegex(s['host'], r'^[a-z0-9-]+(\.[a-z0-9-]+)+$')
        self.assertEqual(len({s['host'] for s in listed}), len(listed))


class Daily(Web):
    def setUp(self):
        super().setUp()
        for s, state in (('Lakeshore University', 'New York'), ('Hill College', ''), ('Mill College', '')):
            self.add('school', {'School': s, 'Country': 'United States', 'Website domain': s.split()[0].lower() + '.example', 'State': state})
        for f in ('Evercrest', 'Pell River'):
            self.add('firm', {'Firm': f, 'Website domain': f.split()[0].lower() + '.example'})

    def add(self, type_, values, by='AB', approve=True):
        self.n += 1
        said, = self.store.add([dict(id=f'n{self.n}', kind='new', type=type_, values={k: v for k, v in values.items() if v}, source='', by=by, at=day(0) + 'T00:00:00+00:00')], approve=approve)
        self.assertEqual(said['result'], 'saved' if approve else 'added', said)
        return said.get('record')

    def run_(self, every=0, **k):
        return campus.run(self.store, every, self.sites(), **k)

    def events(self):
        return [r for r in self.store.view()['records'] if r['type'] == 'event']

    def names(self):
        return sorted(r['values']['Event'] for r in self.events())

    def fair(self, on, title='Business Career Fair', n=1, **k):
        self.whole(local(n, title, on + 'T10:00:00-05:00', **k))

    def test_one_event_is_added_once(self):
        self.feed(item(1, 'Evercrest Info Session', day(20)), item(2, 'Bake Sale', day(20)))
        self.pages[f'https://{LAKE}/events/{day(20).replace("-", "/")}/event-1/'] = '<p>Time: 5:30 pm - 7:00 pm</p>'
        self.fair(day(30))
        self.search([whale(1, 'Private Equity Panel', day(9) + 'T12:00:00-05:00')])  # every search finds it
        got = self.run_()
        self.assertEqual((got['calendars'], got['added'], got['moved'], got['unread'], got['said']), (3, 3, 0, {}, []))
        self.assertEqual(self.names(), ['Business Career Fair', 'Evercrest Info Session', 'Private Equity Panel'])
        session = next(r['values'] for r in self.events() if r['values'].get('Firm'))
        self.assertEqual({k: session[k] for k in ('Firm', 'School', 'Date', 'Time')}, {'Firm': 'Evercrest', 'School': 'Lakeshore University', 'Date': day(20), 'Time': '5:30 PM to 7:00 PM ET'})
        self.assertEqual({(x['by'], x['source'][:8]) for x in self.store.view()['activity'] if x['record'].startswith('EVT')}, {('CAL', 'https://')})
        before = len(self.asked)
        again = self.run_()
        self.assertEqual((again['calendars'], again['added'], len(self.events())), (3, 0, 3))
        self.assertFalse([u for u in self.asked[before:] if 'event-1' in u])  # a page is opened once, too

    def test_two_calendars_of_one_school_and_a_person(self):
        campus.LIST.write_text(json.dumps([*LIST[:1], dict(LIST[1], school='Lakeshore University')]))
        self.add('event', {'Event': 'Stock Pitch Competition', 'School': 'Lakeshore University', 'Date': day(12)})
        self.feed(item(1, 'Spring Career &amp; Internship Fair', day(20)), item(2, 'Annual Stock Pitch Competition', day(12)))
        self.fair(day(20), 'Lakeshore Career and Internship Fair')
        self.assertEqual(self.run_()['added'], 1)
        self.assertEqual(self.names(), ['Spring Career & Internship Fair', 'Stock Pitch Competition'])

    def test_a_moved_day_moves_the_record(self):
        self.fair(day(30))
        self.run_()
        was, = self.events()
        self.fair(day(37))
        got = self.run_()
        self.assertEqual((got['added'], got['moved']), (0, 1))
        now, = self.events()
        self.assertEqual((now['id'], now['values']['Date']), (was['id'], day(37)))
        last = self.store.view()['activity'][0]
        self.assertEqual((last['by'], last['field'], last['old'], last['value'], last['source']), ('CAL', 'Date', day(30), day(37), f'https://{HILL}/event/1'))
        self.fair(day(38), 'Business Career Expo')  # its name may change as well
        self.assertEqual(self.run_()['moved'], 1)
        self.assertEqual([r['values']['Date'] for r in self.events()], [day(38)])

    def test_an_event_that_a_person_renamed_still_moves(self):
        self.fair(day(30))
        self.run_()
        r, = self.events()
        self.store.add([dict(id='c1', kind='change', type='event', record=r['id'], field='Event', old='Business Career Fair', value='Hill Business Career Fair', label='', source='', by='AB', at=day(0) + 'T00:00:00+00:00')], approve=True)
        self.fair(day(37))
        with mock.patch.object(self.store, 'add', return_value=[]):  # it could not be saved
            self.assertEqual(self.run_()['moved'], 0)
        self.assertEqual(self.run_()['moved'], 1)  # so it is tried again
        self.assertEqual([(r['values']['Event'], r['values']['Date']) for r in self.events()], [('Hill Business Career Fair', day(37))])

    def test_a_day_that_a_person_changed_stays(self):
        self.fair(day(30))
        self.run_()
        r, = self.events()
        self.store.add([dict(id='c1', kind='change', type='event', record=r['id'], field='Date', old=day(30), value=day(31), label='', source='', by='AB', at=day(0) + 'T00:00:00+00:00')], approve=True)
        self.fair(day(37))
        self.assertEqual(self.run_()['moved'], 0)
        self.assertEqual([r['values']['Date'] for r in self.events()], [day(31)])

    def test_what_moves_takes_its_hours_along(self):
        self.whole(local(1, 'Finance Conference', day(30) + 'T10:00:00-05:00', day(32) + 'T12:00:00-05:00'))
        self.run_()
        self.whole(local(1, 'Finance Conference', day(40) + 'T14:00:00-05:00', day(41) + 'T16:00:00-05:00'))
        got = self.run_()
        self.assertEqual((got['added'], got['moved']), (0, 1))
        now, = self.events()
        self.assertEqual((now['values']['Date'], now['values']['Ends']), (day(40), day(41)))
        self.assertIn('2 PM', now['values']['Time'])

    def test_one_that_comes_back_did_not_move(self):
        self.fair(day(1))
        self.run_()
        self.fair(day(1)), self.whole(local(1, 'Business Career Fair', day(1) + 'T10:00:00-05:00'), local(1, 'Business Career Fair', day(8) + 'T10:00:00-05:00'))
        self.assertEqual((self.run_()['moved'], len(self.events())), (0, 1))
        memory = load(self.store.private, CAMPUS)
        memory['seen'][HILL]['1'][0] = day(-1)  # and once its day is over
        save(self.store.private, CAMPUS, memory)
        self.fair(day(8))
        self.assertEqual((self.run_()['moved'], [r['values']['Date'] for r in self.events()]), (0, [day(1)]))

    def test_one_odd_event_does_not_hide_the_rest(self):
        self.whole({'event': {'id': 1}}, local(2, 'Half an emoji \ud83d Career Fair', 'soon'), local(3, 'Business Career Fair', day(9) + 'T10:00:00-05:00'))
        self.assertEqual((self.run_()['added'], self.names()), (1, ['Business Career Fair']))

    def test_no_internet_is_tried_again_in_an_hour(self):
        for k in list(self.pages):
            self.pages[k] = OSError('no route')
        self.assertEqual((len(self.run_(campus.DAY)['unread']), load(self.store.private, CAMPUS)['at']), (3, ''))
        self.assertEqual(self.run_(campus.DAY)['calendars'], 0)
        memory = load(self.store.private, CAMPUS)
        for x in memory['read'].values():
            x['tried'] = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=2)).isoformat(timespec='seconds')
        save(self.store.private, CAMPUS, memory)
        self.assertEqual(self.run_(campus.DAY)['calendars'], 3)

    def test_two_firms_on_one_day_are_two_events(self):
        self.add('firm', {'Firm': 'Lakeview', 'Website domain': 'lakeview.example'})
        self.feed(item(1, 'Evercrest Info Session', day(20)), item(2, 'Lakeview Info Session', day(20)))
        self.assertEqual(self.run_()['added'], 2)

    def test_what_was_taken_out_stays_out_when_another_calendar_has_it(self):
        campus.LIST.write_text(json.dumps([*LIST[:1], dict(LIST[1], school='Lakeshore University')]))
        self.whole()
        self.feed(item(1, 'Business Career Fair', day(20)))
        self.run_()
        self.store.undo(self.store.view()['activity'][0]['id'])
        self.fair(day(20))
        self.assertEqual((self.run_()['added'], self.events()), (0, []))

    def test_what_a_person_took_out_stays_out(self):
        self.fair(day(30))
        self.run_()
        self.store.undo(self.store.view()['activity'][0]['id'])
        self.assertEqual(self.events(), [])
        for on in (day(30), day(37)):  # the same, and on another day
            self.fair(on)
            got = self.run_()
            self.assertEqual((got['added'], got['moved'], self.events()), (0, 0, []))

    def test_nothing_waits_for_a_person(self):
        self.add('question', {'Question': 'Why banking?'}, approve=False)  # this one is a person's, and stays
        campus.LIST.write_text(json.dumps([dict(s, school='Hill College') for s in LIST[1:]]))
        self.fair(day(30))
        self.search([whale(1, 'Business Career Fair', day(30) + 'T10:00:00-05:00')])
        self.assertEqual(self.run_()['added'], 1)
        self.fair(day(37))
        self.search([whale(1, 'Business Career Fair', day(38) + 'T10:00:00-05:00')])  # two calendars, two answers
        self.run_()
        self.assertIn([r['values']['Date'] for r in self.events()], ([day(37)], [day(38)]))
        self.assertEqual([q['type'] for q in self.store.view()['queue']], ['question'])

    def test_what_may_not_be_saved_is_left_out(self):
        self.whole(local(1, 'Finance Career Panel with Dr. Vale', day(8) + 'T10:00:00-05:00'),  # a person's name in the title
                   local(2, 'Private Equity Panel', day(9) + 'T10:00:00-05:00', filters={'departments': [{'name': 'Office of Dr. Vale'}]}, description_text='Write to jo@hill.example'))
        got = self.run_()
        self.assertEqual((got['added'], [x['result'] for x in got['said']]), (1, ['refused']))
        self.assertEqual(self.names(), ['Private Equity Panel'])
        self.assertNotIn('Organizer', self.events()[0]['values'])
        self.assertNotIn('jo@hill.example', json.dumps(load(self.store.private, 'own.json')) + json.dumps(load(self.store.private, CAMPUS)))
        self.assertEqual(self.store.view()['queue'], [])

    def test_only_days_ahead_and_schools_that_are_saved(self):
        self.whole(*(local(n, f'Private Equity Panel {n}', day(on) + 'T10:00:00-05:00') for n, on in enumerate((-2, 0, campus.AHEAD, campus.AHEAD + 2))))
        campus.LIST.write_text(json.dumps([LIST[1], dict(LIST[2], school='Unknown College')]))
        self.assertEqual(self.run_()['calendars'], 1)
        self.assertEqual(self.names(), ['Private Equity Panel 1', 'Private Equity Panel 2'])
        self.assertFalse([u for u in self.asked if MILL in u])

    def test_a_calendar_that_is_down_does_not_stop_the_others(self):
        self.pages[f'https://{LAKE}/events/feed/'] = 500
        self.robots[MILL] = 'User-agent: *\nDisallow: /live/'
        self.fair(day(30))
        got = self.run_()
        self.assertEqual((got['calendars'], got['added'], set(got['unread'])), (3, 1, {LAKE, MILL}))
        self.assertIn('500', got['unread'][LAKE])
        self.assertIn('asks not to be read', got['unread'][MILL])
        self.assertFalse([u for u in self.asked if MILL in u])  # its no is kept to
        self.assertEqual({h: bool(x['problem']) for h, x in load(self.store.private, CAMPUS)['read'].items()}, {LAKE: True, HILL: False, MILL: True})

    def test_what_came_before_it_broke_is_kept_and_a_slow_one_is_asked_again(self):
        self.whole(local(1, 'Business Career Fair', day(30) + 'T10:00:00-05:00'), of=2)
        self.pages[f'https://{HILL}/api/2/events?days={campus.FAR}&pp=100&page=2'] = 'not json'
        page = self.pages[f'https://{LAKE}/events/feed/'].replace('</rss>', item(1, 'Evercrest Info Session', day(20)) + '</rss>')
        self.pages[f'https://{LAKE}/events/feed/'] = [TimeoutError('slow'), page]
        got = self.run_()
        self.assertEqual((got['added'], list(got['unread'])), (2, [HILL]))

    def test_it_runs_once_a_day(self):
        self.fair(day(30))
        self.assertEqual([self.run_(campus.DAY)['calendars'] for _ in range(2)], [3, 0])
        memory = load(self.store.private, CAMPUS)
        self.assertEqual(memory['at'][:10], day(0))
        for host, hours in ((HILL, 21), (MILL, 19)):  # each has a day of its own
            memory['read'][host]['at'] = memory['read'][host]['tried'] = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=hours)).isoformat(timespec='seconds')
        save(self.store.private, CAMPUS, memory)
        before = len(self.asked)
        self.assertEqual(self.run_(campus.DAY)['calendars'], 1)
        self.assertEqual({re.search('//(.*?)/', u)[1] for u in self.asked[before:]}, {HILL})

    def test_a_try_saves_nothing(self):
        self.fair(day(30))
        got = self.run_(dry=True)
        self.assertEqual(([x['values']['Event'] for x in got['items']], got['added']), (['Business Career Fair'], 0))
        self.assertEqual((self.events(), (self.store.private / CAMPUS).exists()), ([], False))

    def test_the_app_goes_on_after_a_bad_hour(self):
        class Stop(BaseException):
            pass
        with mock.patch.object(campus, 'run', side_effect=[OSError('the disk is full'), None]) as run, mock.patch.object(campus.time, 'sleep', side_effect=[None, Stop]) as sleep:
            self.assertRaises(Stop, campus.keep, self.store)
        self.assertEqual((run.call_count, sleep.call_args.args), (2, (3600,)))


class Wanted(unittest.TestCase):
    def test_audit_is_the_job_only_at_an_audit_firm(self):
        role = 'Audit Intern - Summer 2028'
        self.assertFalse(feeds.wanted({}, role))
        self.assertTrue(feeds.wanted({'audit': True}, role))
        self.assertFalse(feeds.wanted({'audit': True}, 'Marketing and Audit Intern - Summer 2028'))


if __name__ == '__main__':
    unittest.main()
