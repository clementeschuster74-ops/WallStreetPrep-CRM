"""Ask on DeepSeek, with a stand-in server that keeps every byte it is sent. All records are invented."""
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
import deepseek
from store import Store

SAID = dict(text='One is open.', records=[], used=[], remember='', forget=[], next=[], view=None, items=[])
call = lambda name, **given: dict(id=f'c{name}', type='function', function=dict(name=name, arguments=json.dumps(given)))
turn = lambda *calls, text='': dict(finish_reason='tool_calls' if calls else 'stop', message=dict(role='assistant', content=text, reasoning_content='hm', **({'tool_calls': list(calls)} if calls else {})))
LOOK = dict(file='programs.jsonl', where=[], words='', fields=[], sort='', count_by='', limit=50)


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
        self.program = next(r['id'] for r in self.store.view()['records'] if r['type'] == 'program')
        self.sent, self.turns, self.code = [], [], 200
        test = self

        class DeepSeek(BaseHTTPRequestHandler):
            def do_POST(self):
                test.sent.append((self.path, dict(self.headers), self.rfile.read(int(self.headers['Content-Length'])).decode()))
                body = json.dumps({'choices': [test.turns.pop(0)]} if test.code == 200 else {}).encode()
                self.send_response(test.code)
                if test.code == 302:
                    self.send_header('Location', '/elsewhere')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *_):
                pass
        http = HTTPServer(('127.0.0.1', 0), DeepSeek)
        self.addCleanup(http.server_close)
        self.addCleanup(http.shutdown)
        threading.Thread(target=http.serve_forever, daemon=True).start()
        self.url = f'http://127.0.0.1:{http.server_address[1]}'
        self.set(f'# Ask\nCRM_ASK=deepseek\nDEEPSEEK_API_KEY=k-invented\nCRM_DEEPSEEK_URL={self.url}\n')
        clean = mock.patch.dict(os.environ, {'NO_PROXY': '127.0.0.1', 'no_proxy': '127.0.0.1'})
        clean.start()
        self.addCleanup(clean.stop)
        for name in ('CRM_ASK', 'DEEPSEEK_API_KEY', 'CRM_DEEPSEEK_URL', 'CRM_MODEL'):
            os.environ.pop(name, None)

    def set(self, text):
        (self.private / 'ask.env').write_text(text)

    def add(self, type_, values, by):
        got = self.store.add([dict(id='n' + values.get('Program name', values['Firm'])[:3], kind='new', type=type_, values=values, source='', by=by, at=self.at)], approve=True)
        self.assertEqual(got[0]['result'], 'saved', got)

    def ask(self, text, *turns, **given):
        self.turns, out = list(turns), {}
        ask.answer(self.store, dict(text=text, **given), lambda part: out.update({k: out.get(k, '') + v if k == 'text' else v for k, v in part.items()}))
        return out

    def test_it_reads_through_look_and_answers(self):
        change = dict(type='program', record=self.program, source='', values=[dict(field='Deadline', value='2099-02-01')])
        got = self.ask('Move the deadline to Feb 1, 2099', turn(call('look', **LOOK)), turn(call('answer', **dict(SAID, records=[self.program], items=[change]))))
        self.assertEqual((got['text'], got['records'], got['step']), ('One is open.', [self.program], 'Reading programs'))
        self.assertEqual([(x['field'], x['old'], x['value']) for x in got['items']], [('Deadline', '2099-01-10', '2099-02-01')])
        self.assertEqual(next(r for r in self.store.view()['records'] if r['id'] == self.program)['values']['Deadline'], '2099-01-10')  # asking saves nothing
        messages = json.loads(self.sent[1][2])['messages']
        self.assertEqual([m['role'] for m in messages], ['user', 'assistant', 'tool'])
        self.assertEqual(messages[1]['reasoning_content'], 'hm')  # without it DeepSeek refuses the next call
        self.assertEqual(json.loads(messages[2]['content'])['total'], 1)
        follow = self.ask('And now?', turn(call('answer', **SAID)), thread=got['thread']['id'])
        self.assertIn('Move the deadline', self.sent[-1][2])
        self.assertEqual(follow['thread']['id'], got['thread']['id'])

    def test_nothing_kept_from_ask_is_sent(self):
        files = ['programs.jsonl', 'firms.jsonl', 'changes.jsonl', 'waiting.jsonl', 'boards.jsonl', 'openings.jsonl', 'conversations.jsonl', 'schema.json', '../own.json', 'ask.env', '/etc/passwd']
        plain = self.ask('Which firms are saved?')
        self.assertEqual((plain['plain']['why'], len(plain['records']), self.sent), ('held', 2, []))  # the answer holds one DeepSeek may not see, so it is not asked
        got = self.ask('Compare every firm', *(turn(call('look', **dict(LOOK, file=f))) for f in files), turn(call('answer', **dict(SAID, view=dict(type='firm', sort='', where=[])))), thread=plain['thread']['id'])
        self.assertIn('can’t see 1 firm from', got['unseen'])
        sent = ''.join(body for _, _, body in self.sent)
        self.assertIn('Pell River', sent)
        for kept in ('Hidden', 'Oslo', 'hidden.example', 'QZX', 'k-invented', 'root:'):
            self.assertNotIn(kept, sent)
        self.assertEqual({(path, head['Authorization']) for path, head, _ in self.sent}, {('/chat/completions', 'Bearer k-invented')})

    def test_what_goes_wrong_is_said_plainly(self):
        for self.code, why, words in ((401, 'signin', 'did not accept the key'), (402, 'limit', 'no money left'), (429, 'limit', 'in a minute'), (500, 'failed', 'error 500'), (302, 'failed', 'error 302')):
            got = self.ask('Draft an email')
            self.assertEqual(got['why'], why)
            self.assertIn(words, got['error'])
        self.assertNotIn('/elsewhere', [path for path, _, _ in self.sent])  # the key follows no redirect
        self.code = 200
        self.assertIn('complete', self.ask('Draft an email', dict(turn(text='half'), finish_reason='length'))['error'])
        self.assertEqual(self.ask('Draft an email', turn(call('answer', text='no shape')), turn(text='Plain words.'), turn(text='Plain words.'))['text'], 'Plain words.')
        self.assertIn('too many steps', self.ask('Draft an email', *[turn(call('look', **LOOK))] * deepseek.TURNS)['error'])
        self.set('CRM_ASK=deepseek')
        self.assertIn('no key', self.ask('Draft an email')['error'])
        self.set('CRM_ASK=deepsek')
        self.assertIn('codex, claude, deepseek or off', self.ask('Draft an email')['error'])

    def test_look(self):
        rows = [dict(id='1', City='Boston, MA; New York, NY', Due='2027-01-05', Pay='90'), dict(id='2', City='Boston, MA', Pay='100'), dict(id='3', City='Reno, NV', Due='2027-03-01')]
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, 'x.jsonl').write_text('\n'.join(map(json.dumps, rows)))
            look = lambda **k: deepseek.look(Path(tmp), 'x.jsonl', **k)
            for want, field, how, value in (('12', 'City', 'is', 'boston, ma'), ('3', 'City', 'is not', 'Boston, MA'), ('1', 'City', 'contains', 'york'), ('2', 'Due', 'blank', ''), ('13', 'Due', 'filled', ''), ('1', 'Due', 'to', '2027-02-01'), ('2', 'Pay', 'from', '95')):
                self.assertEqual(''.join(r['id'] for r in look(where=[dict(field=field, how=how, value=value)])['rows']), want, (field, how))
            self.assertEqual(look(count_by='City', limit=0), {'total': 3, 'counts': {'Boston, MA': 2, 'New York, NY': 1, 'Reno, NV': 1}, 'rows': [], 'note': '3 more rows are not shown.'})
            self.assertEqual([r['id'] for r in look(sort='-Due', fields=['Due'])['rows']], ['3', '1', '2'])
            self.assertIn('City, Due, Pay', look(sort='Nope')['error'])
            self.assertIn('There is no', deepseek.look(Path(tmp), '../x.jsonl')['error'])


if __name__ == '__main__':
    unittest.main()
