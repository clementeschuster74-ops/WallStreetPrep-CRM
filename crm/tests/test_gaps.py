"""python3 -B -m unittest discover -s crm/tests -p "test_gaps.py"      no network; every firm and school here is invented"""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
import intake  # noqa: E402
from gaps import gaps  # noqa: E402

DAY = '2027-01-10'


def rec(id_, type_, **values):
    return dict(id=id_, type=type_, values={k.replace('_', ' '): v for k, v in values.items()})


class Gaps(unittest.TestCase):
    def setUp(self):
        self.records = [rec('FRM-001', 'firm', Firm='Pell River'), rec('FRM-090', 'firm', Firm='Later'), rec('SCH-A001', 'school', School='Hollis', Standing='Core target'), rec('SCH-A002', 'school', School='Carrow'),
                        rec('PRG-1', 'program', Firm='Pell River', Program_name='Summer Analyst', Cycle='Summer 2028', Region='US', Status='Opened', Verification='Open on the firm’s own page on Jan 1, 2027', Checked_on='2027-01-01')]

    def of(self, part='firms', **k):
        return gaps(self.records, DAY, **{'calendars': (), **k})[part]

    def lacks(self, part='firms', **k):
        return {m['what']: m['records'] for m in self.of(part, **k)[0]['missing']}

    def test_the_same_records_give_the_same_list_in_any_order_and_nothing_is_changed(self):
        before = copy.deepcopy(self.records)
        one = gaps(self.records, DAY, calendars=())
        self.assertEqual(gaps(self.records, DAY, calendars=()), one)
        self.assertEqual(gaps(self.records[::-1], DAY, calendars=()), one)
        self.assertEqual(self.records, before)

    def test_only_the_first_firms_and_the_core_schools_are_followed(self):
        self.assertEqual(([x['name'] for x in self.of()], [x['name'] for x in self.of('schools')]), (['Pell River'], ['Hollis']))

    def test_a_date_is_checked_again_after_a_week_unless_the_board_is_read(self):
        page = 'Every current program checked on the firm’s own page'
        self.assertEqual(self.lacks()[page], ['PRG-1'])
        self.records[-1]['values']['Checked on'] = '2027-01-05'
        self.assertNotIn(page, self.lacks())
        self.records[-1]['values'].update({'Checked on': '2026-01-05'})
        self.records[-1]['postings'] = [{'link': 'https://pell.example/1'}]
        self.assertNotIn(page, self.lacks())
        self.assertIn('Its job board, read every day', self.lacks())
        self.assertNotIn('Its job board, read every day', self.lacks(boards=['Pell River']))

    def test_what_is_filled_in_leaves_the_list(self):
        was = self.of('schools')[0]
        self.records[2]['values'].update({'Career office page': 'https://hollis.example/careers', 'Employment report': 'https://hollis.example/report', 'Report year': '2026'})
        now = self.of('schools', calendars=['Hollis'])[0]
        self.assertEqual((was['done'] + 3, was['of']), (now['done'], now['of']))

    def test_three_facts_need_two_sources(self):
        what = '3 facts about it, from two sources'
        for n in range(3):
            self.records.append(rec(f'INS-{n}', 'insight', Firm='Pell River', Source_page='https://one.example'))
        self.assertIn(what, self.lacks())
        self.records[-1]['values']['Source page'] = 'https://two.example'
        self.assertNotIn(what, self.lacks())

    def test_a_club_saved_twice_is_named(self):
        self.records += [rec('CLB-1', 'club', School='Hollis', Club='Women in Finance Club'), rec('CLB-2', 'club', School='Hollis', Club='Hollis Women in Finance (WIF)'), rec('CLB-3', 'club', School='Carrow', Club='Women in Finance')]
        self.assertEqual(next(c['records'] for c in self.of('checks') if c['what'] == 'Clubs saved twice'), ['CLB-2'])

    def test_club_names(self):
        key = lambda club, school='Hollis University': intake.club_key({'School': school, 'Club': club})
        self.assertEqual(key('ALPFA - Hollis Chapter'), key('Association of Latino Professionals For America (ALPFA)'))
        self.assertNotEqual(key('Real Estate Club'), key('Real Estate Finance Club'))


if __name__ == '__main__':
    unittest.main()
