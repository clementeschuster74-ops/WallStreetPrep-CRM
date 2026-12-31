"""Ask on DeepSeek, with a stand-in server that keeps every byte it is sent. All records are invented."""
import datetime as dt
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / 'engine')]
import ask
import brief
import checked
import database
import deepseek
import store
from store import Store

SAID = 'One is open.'
call = lambda tool, **given: (tool, json.dumps(given))
turn = lambda *calls, text='', end='': dict(text=text, calls=calls, end=end or ('tool_calls' if calls else 'stop'))
look = lambda sql='SELECT id, "Program name" FROM programs', doing='Checking which programs are open', limit=50, name='': call('look', doing=doing, name=name, sql=sql, limit=limit)
show = lambda sql, records=(), view=None, title='': call('show', sql=sql, title=title, records=list(records), view=view)


def stream(t):
    """A turn the way DeepSeek sends it: in small pieces, with a comment and empty lines between."""
    say = lambda delta, end=None: b'data: ' + json.dumps({'choices': [dict(index=0, delta=delta, finish_reason=end)]}).encode() + b'\n\n'
    yield b': keep-alive\n\n' + say(dict(role='assistant', content='', reasoning_content='h')) + say(dict(reasoning_content='m'))
    for i in range(0, len(t['text']), 7):
        yield say(dict(content=t['text'][i:i + 7]))
    for i, (name, given) in enumerate(t['calls']):
        yield say(dict(tool_calls=[dict(index=i, id=f'c{i}', type='function', function=dict(name=name, arguments=''))]))
        for j in range(0, len(given), 9):
            yield say(dict(tool_calls=[dict(index=i, function=dict(arguments=given[j:j + 9]))]))
    if t['end'] != 'cut':
        yield say({}, t['end']) + b'data: {"choices": [], "usage": {}}\n\ndata: [DONE]\n\n'


class Asked(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        data, private = Path(tmp.name, 'data'), Path(tmp.name, 'private')
        data.mkdir(), private.mkdir()
        self.private, self.at = private, '2026-12-01T00:00:00+00:00'
        self.store = Store(data, private, lambda: self.at)
        self.add('firm', {'Firm': 'Pell River', 'Website domain': 'pell.example'}, 'QZX')
        self.add('program', {'Firm': 'Pell River', 'Program name': 'Banking Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened', 'Deadline': '2099-01-10'}, 'QZX')
        self.add('firm', {'Firm': 'Hidden Harbor', 'HQ': 'Oslo', 'Website domain': 'hidden.example'}, 'XLSX')
        self.pell = next(r['id'] for r in self.store.view()['records'] if r['values'].get('Firm') == 'Pell River')
        self.program = next(r['id'] for r in self.store.view()['records'] if r['type'] == 'program')
        self.sent, self.turns, self.code, self.codes = [], [], 200, []  # codes: of the next calls, before code holds
        test = self

        class DeepSeek(BaseHTTPRequestHandler):
            def do_POST(self):
                test.sent.append((self.path, dict(self.headers), self.rfile.read(int(self.headers['Content-Length'])).decode()))
                code = test.codes.pop(0) if test.codes else test.code
                self.send_response(code)
                if code == 302:
                    self.send_header('Location', '/elsewhere')
                self.end_headers()
                for piece in stream(test.turns.pop(0)) if code == 200 else ():
                    self.wfile.write(piece)

            def log_message(self, *_):
                pass
        http = HTTPServer(('127.0.0.1', 0), DeepSeek)
        self.addCleanup(http.server_close)
        self.addCleanup(http.shutdown)
        threading.Thread(target=http.serve_forever, args=(0.01,), daemon=True).start()
        self.url = f'http://127.0.0.1:{http.server_address[1]}'
        self.set(f'# Ask\nCRM_ASK=deepseek\nDEEPSEEK_API_KEY=k-invented\nCRM_DEEPSEEK_URL={self.url}\n')
        clean = mock.patch.dict(os.environ, {'NO_PROXY': '127.0.0.1', 'no_proxy': '127.0.0.1'})
        clean.start()
        self.addCleanup(clean.stop)
        quick = mock.patch.object(deepseek, 'WAITS', (0, 0))
        quick.start()
        self.addCleanup(quick.stop)
        for name in ('CRM_ASK', 'DEEPSEEK_API_KEY', 'CRM_DEEPSEEK_URL', 'CRM_MODEL'):
            os.environ.pop(name, None)

    def set(self, text):
        (self.private / 'ask.env').write_text(text)

    def add(self, type_, values, by):
        got = self.store.add([dict(id='n' + (values.get('Program name') or next(iter(values.values())))[:3], kind='new', type=type_, values=values, source='', by=by, at=self.at)], approve=True)
        self.assertEqual(got[0]['result'], 'saved', got)

    def ask(self, text, *turns, **given):
        self.turns, out, self.parts = list(turns), {}, []

        def emit(part):
            self.parts += [part] if part else []
            if part.get('redo'):
                out.pop('text', None)
            out.update({k: out.get(k, '') + v if k == 'text' else v for k, v in part.items()})
        ask.answer(self.store, dict(text=text, **given), emit)
        return out

    def told(self, n=-1):
        """What the tools gave back, as DeepSeek read it in a call."""
        return [json.loads(m['content']) for m in json.loads(self.sent[n][2])['messages'] if m['role'] == 'tool']

    def test_it_looks_prepares_a_change_and_writes_the_answer(self):
        change = dict(type='program', record=self.program, source='', values=[dict(field='Deadline', value='2099-02-01')])
        got = self.ask('Move the deadline to Feb 1, 2099', turn(look()), turn(call('propose', items=[dict(change, values=[dict(field='Deadline', value='soon')])])), turn(call('propose', items=[change])), turn(text=f'[Banking Analyst](#{self.program}) is ready to move to Feb 1.\n\nNext: What closes first? | Who else is open?'))
        self.assertEqual((got['text'], got['step']), (f'[Banking Analyst](#{self.program}) is ready to move to Feb 1.', 'Checking which programs are open'))
        self.assertEqual(got['next'], ['What closes first?', 'Who else is open?'])
        self.assertEqual([(x['field'], x['old'], x['value']) for x in got['items']], [('Deadline', '2099-01-10', '2099-02-01')])
        self.assertEqual(next(r for r in self.store.view()['records'] if r['id'] == self.program)['values']['Deadline'], '2099-01-10')  # asking saves nothing
        self.assertEqual((self.told()[0]['total'], self.told()[1]['ready'], self.told()[2]), (1, 0, {'ready': 1, 'left out': []}))
        self.assertIn('Deadline', self.told()[1]['left out'][0])  # it hears what cannot be saved, and puts it right
        body = json.loads(self.sent[1][2])
        self.assertEqual([m['role'] for m in body['messages']], ['system', 'user', 'assistant', 'tool'])
        self.assertEqual(body['messages'][2]['reasoning_content'], 'hm')  # without it DeepSeek refuses the next call
        self.assertEqual((body['stream'], body['reasoning_effort']), (True, 'high'))
        follow = self.ask('And now?', turn(text=SAID), thread=got['thread']['id'])
        self.assertIn('Move the deadline', self.sent[-1][2])
        self.assertEqual(follow['thread']['id'], got['thread']['id'])
        first, last = json.loads(self.sent[0][2]), json.loads(self.sent[-1][2])
        self.assertEqual((first['messages'][0], first['tools']), (last['messages'][0], last['tools']))  # what comes first stays the same, so DeepSeek reads it once

    def test_the_answer_comes_as_it_is_written(self):
        words = 'Pell River is the one to go for, because it is open now and its deadline is known. ' * 12 + f'See [its program](#{self.program}).'
        got = self.ask('Which firm would you go for?', turn(text=words))
        self.assertEqual(got['text'], words)
        pieces = [p['text'] for p in self.parts if 'text' in p]
        self.assertGreater(len(pieces), 10)
        self.assertTrue(all(p.count('[') == p.count(')') for p in pieces), pieces)  # a link never comes in halves
        self.assertEqual([k for p in self.parts for k in p][:3], ['thread', 'thought', 'text'])
        kept = ask.load(self.store)['threads'][0]['messages'][-1]
        self.assertEqual((kept['text'], 'redo' in kept), (words, False))

    def test_what_it_says_on_the_way_is_no_answer(self):
        got = self.ask('Which firm would you go for?', turn(look(), text='Let me check the programs first.'), turn(text=SAID))
        self.assertEqual((got['text'], 'redo' in got), (SAID, False))  # a short remark is not even shown
        got = self.ask('Which firm would you go for?', turn(look(), text='A long thought that looked like an answer at first. ' * 5), turn(text=SAID))
        self.assertEqual((got['text'], got['redo']), (SAID, True))
        self.assertEqual(ask.load(self.store)['threads'][0]['messages'][-1]['text'], SAID)
        self.assertTrue(all('write all of it there' in t['note'] for t in self.told()[-1:]))  # so that a draft it wrote too early is written again
        got = self.ask('Which firm would you go for?', turn(text='Half an answer, and then the line went dead on the way. ' * 5, end='cut'), turn(text=SAID))
        self.assertEqual((got['text'], got['redo']), (SAID, True))

    def test_an_answer_that_came_with_its_list_is_not_written_twice(self):
        words = f'[Pell River](#{self.pell}) is open now, and it is the one to go for because its deadline is known. ' * 2 + 'Send yours this week, while there is room, and keep a copy of what you sent.'
        listed, whole = show('SELECT id FROM programs', title='Open'), words + '\n\nNext: What closes first?'
        got = self.ask('Which should I pick?', turn(look()), turn(listed, text=whole), turn(text='A third call. ' * 20))
        self.assertEqual((got['text'], got['next'], got['records'], len(self.sent)), (words, ['What closes first?'], [self.program], 2))
        kept = ask.load(self.store)['threads'][0]['messages'][-1]
        self.assertEqual((kept['text'], kept['told']), (words, words))
        for text, calls in ((words, [listed]), (whole, [listed, look()]), (whole, [show('SELECT nothing FROM programs')])):  # it may not be all of it, it looks further, or there is no list
            self.sent.clear()
            got = self.ask('Which should I pick?', turn(*calls, text=text), turn(text=SAID))
            self.assertEqual((got['text'], len(self.sent)), (SAID, 2))
        self.sent.clear()
        self.assertEqual(self.ask('Which are open?', turn(listed, text=whole), turn(text=SAID))['text'], SAID)  # that was written with little thought
        self.add('program', {'Firm': 'Hidden Harbor', 'Program name': 'Harbor Analyst', 'Cycle': 'Full-time 2027', 'Region': 'US', 'Status': 'Opened'}, 'XLSX')
        self.sent.clear()
        got = self.ask('Which job should I pick?', turn(show("SELECT id FROM programs WHERE \"Kind\" = 'Full-time'"), text=whole), turn(text='Look at the list first.'))
        self.assertEqual(len(self.sent), 2)  # it saw nothing of that list when it wrote

    def test_a_plain_question_is_looked_up_quickly_and_answered_with_care(self):
        effort = lambda: [json.loads(x[2])['reasoning_effort'] for x in self.sent]
        self.ask('Which programs are open?', turn(look()), turn(look('SELECT id FROM firms')), turn(show('SELECT id FROM programs', title='Open')), turn(text=SAID))
        self.assertEqual(effort(), ['low', 'low', 'low', 'high'])
        self.assertEqual(['time' in t for t in self.told()], [False, True, False])  # it is told once that someone waits, and not when its list is there
        self.sent.clear()
        self.ask('Which programs should I apply to?', turn(look()), turn(look('SELECT id FROM firms')), turn(text=SAID))
        self.assertEqual((effort(), ['time' in t for t in self.told()]), (['high'] * 3, [False, False]))
        self.sent.clear()
        self.ask('Which programs are open?', *[turn(look(f'SELECT id FROM programs LIMIT {n}')) for n in range(1, 7)], turn(text=SAID))
        self.assertEqual(effort(), ['low'] * 5 + ['high'] * 2)  # one that is not so plain after all
        for q in ('What closes this week?', 'Tell me about Pell River', 'Do most programs ask for a cover letter?', 'How many firms have a full-time job open?'):
            self.assertTrue(ask.plain(q), q)
        for q in ('Compare Pell River and Hidden Harbor', 'Why did it close?', 'Write a note about what closes', 'What is open for sophomores?', 'Is a second-year eligible?', 'Set the deadline to Jan 5', 'Which one is best? ' * 9):
            self.assertFalse(ask.plain(q), q)

    def test_early_words_stay_until_there_are_others(self):
        self.ask('Which firm would you go for?', turn(look(), text='A long thought that looked like an answer at first. ' * 5), turn(look('SELECT id FROM firms')), turn(text=SAID))
        keys = [k for p in self.parts for k in p]
        at = keys.index('redo')
        self.assertEqual((keys.count('redo'), keys[at + 1:at + 3]), (1, ['thought', 'text']))
        self.assertIn('step', keys[keys.index('text'):at])  # it looked further, and nothing went blank meanwhile
        got = self.ask('Which firm would you go for?', turn(look(), text='A long thought that looked like an answer at first. ' * 5), turn(end='cut'), turn(end='cut'), turn(end='cut'))
        self.assertEqual((got['plain']['why'], got['text']), ('failed', '2 firms are saved.'))  # nor do they stand when it never comes to an answer

    def test_a_call_that_fails_on_the_way_is_made_again(self):
        self.codes = [503, 429]
        self.assertEqual(self.ask('Draft an email', turn(text=SAID))['text'], SAID)
        self.assertEqual(len(self.sent), 3)

    def test_nothing_kept_from_ask_is_sent(self):
        self.add('firm', {'Firm': 'Sheltered Cove', 'HQ': 'Bergen', 'Website domain': 'cove.example'}, 'GSHT')
        self.assertIn('GSHT', store.KEPT_FROM_ASK)
        plain = self.ask('Which programs does Hidden Harbor have?')
        self.assertEqual((plain['plain']['why'], self.sent), ('held', []))  # it could say nothing about that one, so it is not asked
        sqls = ['SELECT * FROM firms', 'SELECT * FROM everything', 'SELECT * FROM changes', 'SELECT * FROM waiting', 'SELECT * FROM boards', 'SELECT * FROM openings', 'SELECT * FROM conversations', 'SELECT name, sql FROM sqlite_master', "SELECT id FROM firms WHERE \"Firm\" = 'Hidden Harbour'", 'SELECT readfile("/etc/passwd")', "ATTACH '../own.json' AS x"]
        got = self.ask('Compare every firm to Hidden Harbor', turn(*map(look, sqls)), turn(show('SELECT id FROM firms ORDER BY "Firm"')), turn(text=SAID), thread=plain['thread']['id'])
        self.assertEqual((len(got['records']), got['found']), (3, '**3 firms** fit. All of them are listed below.'))  # the database lists those DeepSeek never saw
        self.assertIn('2 of these come from the original workbooks', got['unseen'])
        self.assertIn('The CRM answered this one itself', sent := self.sent[0][2])
        self.assertNotIn(plain['text'][:40], sent)
        self.ask('Draft an email about them', turn(text=SAID), thread=plain['thread']['id'])
        sent = ''.join(body for _, _, body in self.sent).replace('Hidden Harbor', '').replace('Hidden Harbour', '')  # the person and the query wrote those
        self.assertIn('Pell River', sent)
        for kept in ('Hidden', 'Oslo', 'hidden.example', 'Sheltered', 'Bergen', 'cove.example', 'QZX', 'XLSX', 'GSHT', 'k-invented', 'root:', 'fit. All', *(i for i in got['records'] if i != self.pell)):
            self.assertNotIn(kept, sent)
        self.assertEqual({(path, head['Authorization']) for path, head, _ in self.sent}, {('/chat/completions', 'Bearer k-invented')})

    def test_what_goes_wrong_is_said_plainly(self):
        for self.code, why, words in ((401, 'signin', 'did not accept the key'), (402, 'limit', 'no money left'), (429, 'limit', 'in a minute'), (500, 'failed', 'error 500'), (302, 'failed', 'error 302')):
            got = self.ask('Draft an email')
            self.assertEqual(got['why'], why)
            self.assertIn(words, got['error'])
        self.assertNotIn('/elsewhere', [path for path, _, _ in self.sent])  # the key follows no redirect
        self.code = 200
        self.assertIn('complete', self.ask('Draft an email', turn(text='half', end='length'))['error'])
        self.assertEqual(self.ask('Draft an email', turn(('look', '{"sql"')), turn(call('look', sql='no shape')), turn(call('nope')), turn(), turn(text='Plain words.'))['text'], 'Plain words.')
        self.assertEqual([next(iter(t)) for t in self.told()], ['error'] * 3)
        self.assertIn('no answer', self.ask('Draft an email', turn(), turn())['error'])
        self.assertIn('too many steps', self.ask('Draft an email', *[turn(look())] * deepseek.TURNS)['error'])
        self.set('CRM_ASK=deepseek')
        self.assertIn('no key', self.ask('Draft an email')['error'])
        self.set('CRM_ASK=deepsek')
        self.assertIn('codex, claude, deepseek or off', self.ask('Draft an email')['error'])

    def test_a_list_is_worked_out_by_the_database(self):
        for n in range(3):
            self.add('program', {'Firm': 'Hidden Harbor', 'Program name': f'No{n} Hidden Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened', 'Deadline': f'2099-01-1{n}', 'Location': 'Boston, MA; New York, NY'}, 'XLSX')
        opened = 'SELECT id FROM programs WHERE Status = \'opened\' ORDER BY "Deadline"'
        got = self.ask('Which of the open ones suit me?', turn(show('')), turn(show('SELECT id FROM programs LIMIT 1')), turn(show('SELECT title FROM waiting')), turn(show(opened, [self.program])), turn(text=SAID))
        said = self.told()
        self.assertIn('needs a query', said[0]['error'])
        self.assertIn('must not have LIMIT', said[1]['error'])
        self.assertIn('error', said[2])
        self.assertEqual((said[3]['total'], said[3]['records'][0]['Firm']), (1, 'Pell River'))  # what it hears is about its own copy
        self.assertEqual((len(got['records']), got['records'][0], got['found'], got['text']), (4, self.program, '**4 programs** fit. All of them are listed below.', SAID))
        self.assertIn('3 of these come from the original workbooks', got['unseen'])
        self.assertIn('Searched every saved record: SELECT id', got['step'])
        view = dict(type='program', sort='Deadline', where=[dict(field='Status', values=['Opened'])])
        self.assertEqual(self.ask('Best open ones?', turn(show(opened, view=view)), turn(text=SAID))['view']['where'], {'Status': ['Opened']})
        self.assertNotIn('view', self.ask('Best open ones?', turn(show(opened, view=dict(view, where=[dict(field='Status', values=['Opened']), dict(field='Region', values=[''])]))), turn(text=SAID)))
        self.assertIn('**4**', self.ask('Best count?', turn(show('SELECT count(*) FROM programs')), turn(text=SAID))['found'])
        got = self.ask('Best in Reno?', turn(show('SELECT id FROM programs WHERE "Location" LIKE \'%Reno%\'')), turn(text='None is saved.'))
        self.assertEqual((got['text'], 'No saved record fits' in got['found']), ('None is saved.', True))
        self.assertNotIn('Hidden', ''.join(body for _, _, body in self.sent))

    def test_numbers_of_its_own_never_stand_beside_the_real_ones(self):
        for n in range(3):
            self.add('program', {'Firm': 'Hidden Harbor', 'Program name': f'No{n} Hidden Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened'}, 'XLSX')
        count = turn(show('SELECT "Firm", count(*) AS "Open programs" FROM programs GROUP BY "Firm" ORDER BY 2 DESC'))
        got = self.ask('Best firm by open ones?', count, turn(text='Only 7 programs are open. Start with the firm that has the most. Apply by Jan 10.'))
        self.assertEqual(got['found'], '| Firm | Open programs |\n| --- | --- |\n| Hidden Harbor | 3 |\n| Pell River | 1 |\n\nCounted over every saved record: 4 in all.')
        self.assertEqual(got['text'], 'Apply by Jan 10.')  # 7 is in no row of the full table, and who has the most may be another one there
        self.assertIn('Its words are about the ones it can', got['unseen'])
        for n, many in ((1, 'Lower'), (2, 'Upper'), (3, 'Outer')):
            self.add('school', {'School': f'{many} Quay College', 'Analysts at top banks': str(n * 10), 'Country': 'United States', 'Website domain': f'{many.lower()}.example'}, 'XLSX' if n > 1 else 'QZX')
        rank = 'SELECT id, "School", "Analysts at top banks" FROM universities ORDER BY CAST("Analysts at top banks" AS INTEGER) DESC'
        total = 'SELECT "Firm", n AS "Open" FROM (SELECT "Firm", count(*) AS n FROM programs GROUP BY "Firm" UNION ALL SELECT \'All\', count(*) FROM programs) ORDER BY 2 DESC'
        self.assertNotIn('in all', self.ask('Best firm by open ones?', turn(show(total)), turn(text=SAID))['found'])  # with the sum as a row, a sum would count all twice
        got = self.ask('Which school is best?', turn(show(rank)), turn(text='Lower Quay is first with 10. Look at the top of the table.'))
        self.assertRegex(got['found'], r'\| \[Outer Quay College\]\(#SCH-\w+\) \| 30 \|\n\| \[Upper Quay College\]\(#SCH-\w+\) \| 20 \|\n\| \[Lower Quay College\]\(#SCH-\w+\) \| 10 \|\n\nRanked over every')
        self.assertNotIn('Upper', self.sent[-1][2])
        self.assertIn('call none of them the most', self.told()[0]['shown'])
        self.assertEqual((got.get('text', ''), 'can’t see 2 of these 3 rows' in got['unseen']), ('', True))  # what is true of one row is not true of the table
        quays = look('SELECT "School" FROM universities WHERE "School" LIKE \'%Quay%\' ORDER BY 1', name='quays')
        got = self.ask('Which school is best?', turn(show(rank)), turn(quays), turn(text='Lower Quay is first. The ones by the water: {quays}.'))
        self.assertEqual(got['text'], 'The ones by the water: Lower Quay College, Outer Quay College, Upper Quay College.')  # what the CRM fills in is known
        self.assertNotIn('Upper', self.sent[-1][2])
        got = self.ask('Best firm by its events?', turn(show('SELECT count(*) AS n FROM calendar')), turn(text='There are 0, which 7 people asked about.'))
        self.assertEqual((got['text'], 'unseen' in got), ('There are 0, which 7 people asked about.', False))  # nothing is hidden there, so they stand

    def test_words_beside_a_table_keep_whole_sentences(self):
        self.assertEqual(ask.in_line('D. E. Shaw pays 5. Two at J.P. Morgan 5. 9 more pay less. So go.\n| a | 8 |', '| D. E. Shaw | 5 |'), 'D. E. Shaw pays 5. Two at J.P. Morgan 5. So go.')

    def test_what_the_person_has_and_the_assistant_lacks_is_said_to_the_person(self):
        self.add('program', {'Firm': 'Pell River', 'Program name': 'Quiet Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened'}, 'XLSX')
        got = self.ask('What do you make of Pell River?', turn(text=SAID))
        self.assertEqual(got['unseen'], 'The assistant can’t see 1 program about Pell River from the original workbooks. Open the record to read them.')
        self.assertNotIn('Quiet', self.sent[-1][2])
        got = self.ask('What do you make of Pell River?', turn(show('SELECT id FROM programs'), show('SELECT id FROM questions')), turn(text=SAID))
        self.assertNotIn('taken the place', self.told()[-1]['shown'])
        self.assertEqual(len(got['records']), 2)  # a second list that finds nothing takes the first one not away

    def test_a_link_with_another_name_on_it_is_only_words(self):
        w = ask.Words({'PRG-0001': dict(id='PRG-0001', type='program', values={'Firm': "Pell River", 'Program name': 'Summer Analyst'})}, '')
        for words, stays in (('Pell River’s', 1), ("**PellRiver**", 1), ('its program', 1), ('M&A', 1), ('Suited', 0), ('Quay Harbor', 0)):
            self.assertEqual(w.clean(f'[{words}](#PRG-0001)'), f'[{words}](#PRG-0001)' if stays else words)

    def test_it_is_told_with_what_it_finds_that_it_reads_a_part(self):
        self.ask('Which firm would you go for?', turn(look()), turn(text=SAID))
        self.assertIn('highest I can see', self.told()[-1]['remember'])

    def test_a_second_list_takes_the_place_of_the_first_and_it_is_told(self):
        got = self.ask('Which firm would you go for?', turn(show('SELECT "Firm", count(*) AS "Open programs" FROM programs GROUP BY "Firm"')), turn(show('SELECT id FROM programs')), turn(text=SAID))
        self.assertNotIn('Open programs', got['found'])
        self.assertEqual(['taken the place' in t['shown'] for t in self.told()], [False, True])

    def test_a_heading_waits_for_what_stands_under_it(self):
        w = ask.Words({}, '')
        self.assertEqual(w.add('It is open.\n\n### What to do\n') + '|' + w.add('Apply now. ') + '|' + w.add('\n\n### And then\n\nNext: Who else?') + w.end(), 'It is open.|\n\n### What to do\nApply now.|')
        self.assertEqual(w.next, ['Who else?'])

    def test_links_ids_and_the_last_line(self):
        records = {r['id']: r for r in self.store.for_ask()['records']}

        def said(text, size=5):
            w = ask.Words(records, 'see pell.example/apply here')
            return ''.join([*(w.add(text[i:i + size]) for i in range(0, len(text), size)), w.end()]), w.next
        p = self.program
        for text, want in (
                (f'Go for [Pell](#{p}) now.', f'Go for [Pell](#{p}) now.'), (f'[Pell]({p}) is one.', f'[Pell](#{p}) is one.'), ('[Gone](#PRG-9999) is not.', 'Gone is not.'),
                ('[Apply](https://pell.example/apply) or [there](https://bad.example/x)', '[Apply](https://pell.example/apply) or there'), ('[x](javascript:alert)', 'x'),
                (f'It is open ({p}, PRG-9999). Yes.', 'It is open. Yes.'), (f'[{p}](#{p}) is open.', f'[Banking Analyst](#{p}) is open.'), ('It asks [a lot] of you.', 'It asks [a lot] of you.'),
                ('One — two', 'One, two'), ('| a | — |', '| a | — |')):
            for size in (1, 5, 400):
                self.assertEqual(said(text, size)[0], want, (text, size))
        for text in ('Yes.\n\nNext: What closes? | Who is new?', 'Yes.\n\n**Next:** What closes? | Who is new?', 'Yes.\nNext:\n- What closes?\n- Who is new?'):
            for size in (1, 5, 400):
                self.assertEqual(said(text, size), ('Yes.', ['What closes?', 'Who is new?']), (text, size))
        self.assertEqual(said('First.\n\nNext week two open.')[0], 'First.\n\nNext week two open.')

    def test_what_is_saved_about_a_named_firm_comes_with_the_question(self):
        self.ask('What do you make of pel river?', turn(text=SAID))  # a letter is missing
        asked = json.loads(self.sent[-1][2])['messages'][1]['content']
        self.assertIn('Banking Analyst', asked)
        self.assertIn('1 internship opened', asked)
        self.ask('What do you make of hidden harbor?', turn(text=SAID))
        self.assertNotIn('Oslo', self.sent[-1][2])
        saved = brief.lookup.Saved(self.store.for_ask(), dt.date(2026, 12, 26))
        self.assertEqual(brief.named('Which programs close this week in the river north area?', saved), [])

    def more(self):
        """Three open programs of a firm that the assistant can't see, and one of the firm it can."""
        for n in range(3):
            self.add('program', {'Firm': 'Hidden Harbor', 'Program name': f'No{n} Hidden Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened', 'Location': 'Boston, MA', 'Deadline': f'2099-01-1{n}'}, 'XLSX')

    def test_a_number_in_the_words_counts_every_record(self):
        self.more()
        named = lambda sql, name: turn(look(sql, name=name))
        got = self.ask('Draft a word on what is open', named('SELECT count(*) AS n FROM programs', 'all_open'), turn(text='In all, in the part I can read, **{all_open}** programs are open. Go for {nothing} first. Apply early.'))
        self.assertEqual(got['text'], 'In all **4** programs are open. Apply early.')  # a name that no look has says nothing
        self.assertEqual(ask.load(self.store)['threads'][0]['messages'][-1]['told'], 'In all **1** programs are open. Apply early.')
        self.ask('And then?', turn(text=SAID), thread=got['thread']['id'])
        self.assertIn('**1** programs are open', self.sent[-1][2])  # what it reads again holds only what it could see
        self.assertNotIn('**4**', self.sent[-1][2])
        table = turn(look('SELECT id, "Program name", "Deadline" FROM programs ORDER BY "Deadline" DESC LIMIT 3', name='last'))
        got = self.ask('Draft a word on what is open', table, turn(text='These close last:\n\n{last}\n\nApply early.'))
        self.assertRegex(got['text'], r'^These close last:\n\n+\| Program name \| Deadline \|\n\| --- \| --- \|\n\| \[No2 Hidden Analyst\]\(#PRG-\w+\) \| 2099-01-12 \|\n(.*\n){2}\n+Apply early\.$')
        got = self.ask('Which are open?', turn(show('SELECT id FROM programs', title='Open now')), turn(text='{count} are open, all of them in 2028.'))
        self.assertEqual((got['text'], got['title']), ('4 are open, all of them in 2028.', 'Open now'))
        self.assertNotIn('Hidden', ''.join(body for *_, body in self.sent))

    def test_what_it_may_not_see_stays_out_of_what_it_reads_again(self):
        self.more()
        names, kept = turn(look('SELECT "Program name" FROM programs', name='open_ones')), lambda: ask.load(self.store)['threads'][0]
        for text in ('Open now: {open_ones}. Apply early to these.', '### Now {open_ones}\n\nApply early.', '**{open_ones}** Apply early.', 'Look at {open_ones}:\n\n- Apply early.', 'Look at {open_ones}:'):
            got = self.ask('Draft a word on what is open', names, turn(text=text))
            self.assertIn('Hidden', got['text'], text)
            self.ask('And then?', turn(text=SAID), thread=got['thread']['id'])
            self.assertNotIn('Hidden', ''.join(body for *_, body in self.sent), text)

            def gone(part):  # the person presses Stop at the first words
                if part.get('text'):
                    raise BrokenPipeError
            self.turns = [names, turn(text=text)]
            ask.answer(self.store, dict(text='Draft a word on what is open'), gone)
            self.assertIn('Hidden', kept()['messages'][-1]['text'])
            self.ask('And then?', turn(text=SAID), thread=kept()['id'])
            self.assertNotIn('Hidden', ''.join(body for *_, body in self.sent), text)
        k = ask.load(self.store)  # an answer from before the CRM kept both
        k['threads'][0]['messages'][1].pop('told')
        self.assertNotIn('Hidden', ask.told(k['threads'][0]['messages'][1], 1))
        self.assertIn('Hidden', ask.told(k['threads'][0]['messages'][1], 0))

    def test_a_sentence_in_bold_is_checked_too(self):
        self.more()
        got = self.ask('Which are open?', turn(show('SELECT id FROM programs')), turn(text='**{count} programs are open for the summer.** Apply early. **Only 7 banks have as many, by far.** So apply.'))
        self.assertEqual(got['text'], '**4 programs are open for the summer.** Apply early. So apply.')
        got = self.ask('Which would you take?', turn(look()), turn(text='**Pell River has 13 open programs, the only bank with that many.** Apply early.'))
        self.assertEqual(got['text'], '**Pell River has several open programs, the only bank I can see with that many.** Apply early.')

    def test_a_no_about_something_else_stands(self):
        self.more()
        boston = 'SELECT id FROM programs WHERE "Firm" = \'Hidden Harbor\''
        for text in ('Hidden Harbor states no GPA minimum, so a 3.3 is worth sending.', 'Hidden Harbor has no rule on visas for its programs.', 'No cover letter is needed at Hidden Harbor.'):
            self.assertEqual(self.ask('Draft a word on it', turn(look(boston)), turn(text=text))['text'], text)
        for text in ('Hidden Harbor has no open programs.', 'Nothing is saved for Hidden Harbor.', 'Hidden Harbor doesn’t have any internships.'):
            self.assertRegex(self.ask('Draft a word on it', turn(look(boston)), turn(text=text))['text'], r'^\*\*3 programs\*\* fit', text)

    def test_a_list_it_saw_nothing_of_is_told_by_the_crm(self):
        self.more()
        got = self.ask('Which would you take?', turn(show('SELECT id FROM programs WHERE "Location" LIKE \'%Boston%\'')), turn(text='I can see no program in Boston. If any Boston programs exist, they are not in what I can see. No GPA minimum is stated. Apply early.'))
        self.assertRegex(got['text'], r'^\*\*3 programs\*\* fit.* They are \[No0 Hidden Analyst\].*\n\nNo GPA minimum is stated\. Apply early\.$')
        self.assertNotIn('Hidden', ask.load(self.store)['threads'][0]['messages'][-1]['told'])

    def test_a_rule_of_a_firm_is_no_count(self):
        self.more()
        for text in ('Pell takes up to three programs a year.', 'There is a maximum of 2 roles.', 'Pick two of these.', 'You may rank three groups and at most 4 roles.', 'It hires into two groups: banking and markets.', 'It allows two jobs per season.', 'Pell considers three roles per candidate.', 'You may hold up to three open roles at once.'):
            self.assertEqual(self.ask('Draft a word on it', turn(look()), turn(text=text))['text'], text)
        for text, reads in (('You can apply to nine open roles at Pell now.', 'You can apply to several open roles at Pell now.'), ('Students can choose from 40 open programs in London.', 'Students can choose from several open programs in London.'),
                            ('Sophomores may find 12 programs open in Boston.', 'Sophomores may find several programs open in Boston.')):
            self.assertEqual(self.ask('Draft a word on it', turn(look()), turn(text=text))['text'], reads)
        got = self.ask('Draft a word on it', turn(look()), turn(text='Several programs close today, and all four are still open. Go to Pell River ([Pell River](#%s)).' % self.pell))
        self.assertEqual(got['text'], 'Several programs close today, and these are still open. Go to [Pell River](#%s).' % self.pell)

    def test_a_look_for_nothing_but_ids_is_told_by_name(self):
        for more in (False, True):
            if more:
                self.more()
            for text, reads in (('Look at {open_ones} first.', r'^Look at \[[^\]]*Analyst[^\]]*\]\(#PRG-\w+\).* first\.$'), ('These:\n\n{open_ones}\n\nApply early.', r'(?s)^These:.*\[[^\]]*Analyst[^\]]*\]\(#PRG-\w+\).*Apply early\.$')):
                got = self.ask('Draft a word on it', turn(look('SELECT id FROM programs', name='open_ones')), turn(text=text))
                self.assertRegex(got['text'], reads)
                self.assertNotRegex(got['text'], r'(?<!#)PRG-')
        with mock.patch.object(database, 'fill', side_effect=IndexError), mock.patch('traceback.print_exc'):  # a check that breaks takes one sentence with it
            self.assertEqual(self.ask('Draft a word on it', turn(look('SELECT id FROM programs', name='open_ones')), turn(text='Look at {open_ones}. Apply early.'))['text'], 'Apply early.')

    def test_a_number_stands_only_beside_what_was_counted(self):
        for n in range(5):
            self.add('program', {'Firm': 'Pell River', 'Program name': f'Eur{n} Analyst', 'Cycle': 'Summer 2028', 'Region': 'Europe', 'Status': 'Opened'}, 'QZX')
        self.add('firm', {'Firm': 'Quay Bank', 'Website domain': 'quay.example'}, 'QZX')
        self.more()
        where = 'FROM programs WHERE "Firm" = \'Pell River\' AND "Status" = \'Opened\''
        europe, by = f'SELECT id {where} AND "Region" = \'Europe\'', f'SELECT "Region", count(*) AS n {where} GROUP BY 1'
        for sql, text, reads in (
                (europe, 'Pell River has 5 European roles open.', ''), (by, 'Pell River has 5 European roles open.', ''),
                (europe, 'Quay Bank has 5 open roles.', 'Quay Bank has several open roles.'), (europe, 'Pell River has 5 US roles open.', 'Pell River has several US roles open.'), (by, 'Pell River has 5 US roles open.', 'Pell River has several US roles open.'),
                (europe, 'Pell River has 5 open roles.', 'Pell River has several open roles.'), (europe, 'Pell River has 5 closed European roles.', 'Pell River has several closed European roles.'),
                ('SELECT "Program name" FROM programs WHERE "Firm" = \'Pell River\' ORDER BY 1 LIMIT 4', 'Pell River has 4 US roles and 4 European roles.', 'Pell River has several US roles and several European roles.')):
            self.assertEqual(self.ask('Draft a word on it', turn(look(sql)), turn(text=text))['text'], reads or text, sql)

    def test_a_ranking_says_who_leads_and_offers_no_braces(self):
        for n, by in enumerate(('QZX', 'QZX', 'QZX', 'QZX', 'XLSX', 'XLSX')):
            self.add('firm', {'Firm': f'{("Alder", "Birch", "Cedar", "Dogwd", "Elmwd", "Firth")[n]} Bank', 'Website domain': f'b{n}.example'}, by)
            for i in range(6 - n):
                self.add('program', {'Firm': f'{("Alder", "Birch", "Cedar", "Dogwd", "Elmwd", "Firth")[n]} Bank', 'Program name': f'P{n}{i} Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened'}, by)
        ranked = 'SELECT row_number() OVER (ORDER BY count(*) DESC, "Firm") AS "Rank", "Firm", count(*) AS programs FROM programs GROUP BY "Firm" ORDER BY 1'
        got = self.ask('Which firm would you take?', turn(show(ranked)), turn(text='A good start.\n\nWhat matters is time.\n\nNext: Which of {open_ones} is first? | Who is new?'))
        self.assertTrue(got['found'].startswith('| Firm | Programs |'), got['found'])
        self.assertEqual(got['text'], '**Alder Bank** comes first with 6 programs, then Birch Bank (5) and Cedar Bank (4).\n\nA good start.\n\nWhat matters is time.')
        self.assertEqual(got['next'], ['Who is new?'])

    def test_what_it_says_of_the_whole_holds_for_the_whole(self):
        self.more()
        boston = 'SELECT id FROM programs WHERE "Location" LIKE \'%Boston%\' AND "Program name" LIKE \'%Analyst%\''
        for sql, wrote, reads in (
                ('SELECT id FROM programs', 'There are 1 open programs to see. Apply early.', 'Apply early.'),
                ('SELECT id FROM firms WHERE "Firm" = \'Pell River\'', 'In all 9 firms fit. It is a lot. Apply early.', 'Apply early.'),  # and what goes on about it
                ('SELECT id FROM programs', 'Seven open programs close soon. **All 7 programs** are rolling, and those 7 ask for 12 lines (7).', 'Several open programs close soon. **These programs** are rolling, and those ask for 12 lines.'),
                ('SELECT id FROM programs', 'Pell’s six New York roles close soon, and most of the 23 are rolling. No deadline is saved.', 'Pell’s New York roles close soon, and most of them are rolling. No deadline is saved.'),
                ('SELECT id FROM programs', 'No firm asks for it.', 'No firm I can see asks for it.'),
                ('SELECT id FROM programs', 'Pell River has the only open program. Apply early.', 'Pell River has the only open program I can see. Apply early.'),
                ('SELECT id FROM programs', '### In short\n\n- Only 7 open programs fit.\n- Just 8 open programs do not.\n\n### What to do\n\nApply early.', '### What to do\n\nApply early.'),
                ('SELECT id FROM programs', 'Look at these:\n\n- Only 7 open programs fit.\n\nApply early.', 'Apply early.'),
                ('SELECT id FROM programs', 'Look at these:\n\n- **When.** Only 7 open programs close.\n- **Where.** New York.\n', 'Look at these:\n\n- **Where.** New York.'),
                ('SELECT id FROM programs', 'Two firms stand out: [Pell](#{0}) and [Pell River](#{0}).', 'Two firms stand out: [Pell](#{0}) and [Pell River](#{0}).')):
            self.assertEqual(self.ask('Draft a word on it', turn(look(sql)), turn(text=wrote.format(self.pell)))['text'], reads.format(self.pell), wrote)
        got = self.ask('Draft a word on Boston', turn(look(boston)), turn(text='I can see no analyst program in Boston. Apply early.'))
        self.assertRegex(got['text'], r'^\*\*3 programs\*\* fit\. They are \[No0 Hidden Analyst\]\(#PRG-\w+\), .* Apply early\.$')
        self.assertNotIn('Hidden', ask.load(self.store)['threads'][0]['messages'][-1]['told'])
        got = self.ask('Draft a word on it', turn(look()), turn(text='There are only 7 open programs.'), turn(text='Apply early.'))
        self.assertEqual((got['text'], 'got none of that' in self.sent[-1][2]), ('Apply early.', True))  # nothing of it could stand, so it writes again

    def test_none_open_and_nobody_by_that_name(self):
        self.store.add([dict(id='c1', kind='change', type='program', record=self.program, label='', field='Status', old='Opened', value='Closed', source='', by='QZX', at=self.at)], approve=True)
        got = self.ask('Which would you take?', turn(show('SELECT id FROM programs WHERE "Status" = \'Opened\'')), turn(text='Take the next one.'))
        self.assertEqual((got['records'], got['found']), ([self.program], 'None is open now. **1 program** fits otherwise, 1 closed.'))
        got = self.ask('Which would you take?', turn(show('SELECT id FROM programs WHERE "Firm" LIKE \'%Pele Rivers%\'')), turn(text='Take another.'))
        self.assertEqual((got.get('records'), got['found']), (None, 'The CRM has no firm called “Pele Rivers”. Saved names like it: Pell River.'))

    def test_days_and_classes_are_put_right(self):
        today = dt.date.today()
        y = today.year + (today.month > 6)
        c = checked.Checked(None, False, {})
        say = lambda x: c.again() or c.add(x) + c.end()
        soon, now = today + dt.timedelta(3), today.isoformat()
        self.assertEqual(say(f'It closes today, {soon}. It closes today, {now}.'), f'It closes {soon}. It closes today, {now}.')
        self.assertEqual(say(f'Pell’s Summer {y} program is for current sophomores.'), f'Pell’s Summer {y} program is for current sophomores.')  # some are
        self.assertEqual(say(f'Current juniors apply for Summer {y + 1}. Current juniors apply for Summer {y}.'), f'Current juniors apply for Summer {y}.')

    def test_what_is_true_comes_through_as_it_was_written(self):
        today = dt.date.today()
        y, on = today.year + (today.month > 6) + 1, lambda n: (today + dt.timedelta(n)).strftime('%b %-d')
        for text in (f'It is not for current juniors: Summer {y} is a year later.', f'Current juniors should skip Summer {y} and go for full-time roles.', f'Unlike Summer {y}, which current juniors are too late for, this one is open to them.',
                     f'The first one closes today, {on(4)} is the next.', f'Nobody is closing today, {on(1)} is the next busy day.', 'Lazard states no GPA minimum, so a 3.3 is worth sending.', 'You can hold only 2 internships in one summer.',
                     'The program has two tracks: M&A and restructuring.', 'Interns rotate through two groups.', 'Send the only one-page resume you have.', 'Read the top row first.', 'Goldman ranks candidates after the first round.', 'That leads to an offer.',
                     'There is no need to wait for a date.', 'Not known is not a no.', 'Lazard is not a bulge bracket bank.', 'This is not a program for juniors.', 'They take up to three programs a year.', 'Leave lead time for the cover letter.'):
            for laid in ({}, dict(stands=False, found=''), dict(blind=True, sql='SELECT id FROM programs', first='3 programs fit.')):
                c = checked.Checked(None, True, laid)
                self.assertEqual(c.add(text) + c.end(), text, laid)
        c = checked.Checked(None, True, {})
        self.assertEqual(c.add('Three open programs fit: A, B and C.') + c.end(), 'Several open programs fit: A, B and C.')
        c = checked.Checked(None, True, dict(stands=False, found=''))
        self.assertEqual(c.add('Penn ranks first. Yale leads. Boston tops the table. Apply early.') + c.end(), 'Apply early.')

    def test_the_words_are_the_same_however_they_come(self):
        text = 'Go to J.P. Morgan at 5.30 p.m. first. **Why.** It pays.\n\n### Then\n\n1. Apply now. It helps.\n2. Wait\n   for it.\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n> Hi all. See [it](#PRG-0001).\n>\n> Bye.\n\nLast words:'
        for size in (1, 3, 8, 1000):
            c = checked.Checked(None, False, {})
            self.assertEqual(''.join([*(c.add(text[i:i + size]) for i in range(0, len(text), size)), c.end()]), text.replace('[it](#PRG-0001)', 'it'), size)

    def test_pay_is_put_on_one_scale(self):
        for pay, a_week in (('$110,000 a year', 2115), ('$90,000 to $104,000 annualized', 2000), ('$40 to $60 an hour', 2400), ('$22-$25/hr; Summer Bonus: $5,000', 1000), ('$100,000 total for the 10-week program', 10000), ('$25,000 a month', 5769),
                            ('Minimum $2,115 weekly', 2115), ('$2,115 a week', 2115), ('$125,000 annualized, prorated for 10 weeks, plus housing stipend', 2404), ('$100k-115k annual salary pro rata', 2212),
                            ('CAD 125,000 a year', None), ('€30,000', None), ('$52.00 Hourly (CAD)', None), ('Unpaid', None), ('$1,000 stipend for attending', None), ('', None)):
            self.assertEqual(database.weekly(pay), a_week, pay)

    def test_the_database_can_only_be_read(self):
        db = database.make(':memory:', database.tables(self.store.view(), dt.date(2026, 12, 26)))
        for sql in ('DELETE FROM programs', 'DROP TABLE programs', "ATTACH '/tmp/x' AS x", 'PRAGMA table_info(programs)', 'SELECT 1; SELECT 2', "SELECT load_extension('x')", 'CREATE TABLE x (y)', 'VACUUM', '', 'SELECT nope FROM programs'):
            self.assertRaises(ValueError, database.ask, db, sql)
        with mock.patch.object(database, 'SECONDS', .2):
            self.assertRaises(ValueError, database.ask, db, 'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT count(*) FROM n')
        self.assertEqual(len(database.ask(db, 'SELECT id FROM programs;')[1]), 1)
        with mock.patch.object(database, 'MOST', 1):  # two tables put together without a join
            self.assertRaisesRegex(ValueError, 'missing its ON', database.ask, db, 'SELECT a.id FROM firms a, programs b, firms c')
        self.assertRaises(ValueError, database.ask, db, 'SELECT length(zeroblob(900000000))')
        self.assertRaisesRegex(ValueError, 'very long', database.ask, db, 'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT zeroblob(9000000) FROM n LIMIT 300')
        self.assertEqual(database.wrong("SELECT id FROM firms WHERE \"Notes\" LIKE '% limit %'"), '')

    def test_a_filter_finds_a_firm_that_does_several_things(self):
        for name, does in (('One', 'Private equity'), ('Two', 'Private credit; Private equity'), ('Three', 'Hedge fund'), ('Four', '')):
            self.add('firm', {'Firm': f'{name} Partners', 'Website domain': f'{name.lower()}.example', 'Firm type': does}, 'AB')
        seen = self.store.view()
        db = database.make(':memory:', database.tables(seen, dt.date(2026, 12, 26)))
        name = {r['id']: r['values'].get('Firm') for r in seen['records']}
        found = lambda *types: {name[r[0]] for r in database.ask(db, database.of_view(dict(type='firm', sort='', where={'Firm type': list(types)})))[1]}
        self.assertEqual(found('Private equity'), {'One Partners', 'Two Partners'})
        self.assertEqual(found('Hedge fund', 'Private credit'), {'Two Partners', 'Three Partners'})
        self.assertIn('Four Partners', found(''))
        self.assertEqual(found('Private'), set())  # a part of a choice is none

    def test_it_says_what_it_is_doing_once_for_each_round(self):
        said, steps = lambda doing: look(doing=doing), []
        self.turns = [turn(said('Reading programs.jsonl'), said('checking which programs are open…'), said('Checking firms')), turn(said('Checking which programs are open')), turn(said('Listing the tables'), said('I look at PRG-0001')), turn(text=SAID)]
        ask.answer(self.store, dict(text='Write a plan'), lambda part: 'step' in part and steps.append(part['step']))
        self.assertEqual(steps, ['Checking which programs are open', 'Reading programs'])

    def test_when_it_looks_for_long_it_has_to_answer_with_what_it_found(self):
        got = self.ask('Draft an email', *[turn(look())] * (deepseek.TURNS - 1), turn(text=SAID))
        self.assertEqual(got['text'], SAID)
        self.assertEqual([deepseek.OVER in json.loads(body)['messages'][-1]['content'] or deepseek.OVER in body for *_, body in self.sent].index(True), deepseek.TURNS - deepseek.LAST)
        self.assertEqual((self.told()[-1], len({json.dumps(json.loads(body)['tools']) for *_, body in self.sent})), ({'error': deepseek.OVER}, 1))

    def test_a_look_that_finds_nothing_says_what_is_near(self):
        got = self.ask('Which would you take?', turn(look('SELECT id FROM programs WHERE "Firm" = \'Pel River\'')), turn(look('SELECT "Dedline" FROM programs')), turn(look('SELECT * FROM program')), turn(look(limit=0)), turn(text=SAID))
        near, column, table, none = self.told()
        self.assertIn('Pell River', near['note'])
        self.assertIn('Deadline', column['error'])
        self.assertIn('programs', table['error'])
        self.assertEqual((none['total'], none['rows'], none['note']), (1, [], '1 more rows are not shown.'))
        self.assertEqual(got['text'], SAID)

    def test_what_the_tables_hold_is_told_before_the_first_look(self):
        self.ask('Which would you take?', turn(text=SAID))
        told = json.loads(self.sent[-1][2])['messages'][0]['content']
        self.assertRegex(told, r'"?Status"?[^\n]*Opened')
        self.assertNotIn('Hidden', told)


if __name__ == '__main__':
    unittest.main()
