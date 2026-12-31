"""Ask on Claude, with a stand-in for Claude Code that keeps what it was given and says what the real one says. All records are invented."""
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent / 'engine')]
import ask
import claude
import database
from store import Store

SAID = dict(title='', sql='', numbers=[], text='One is open.', records=[], next=[], view=None, items=[])
LOOK = dict(doing='', sql='SELECT * FROM programs', limit=50)
looks = lambda *tables: dict(type='assistant', message=dict(content=[dict(type='text', text='Let me see.'), *(dict(type='tool_use', name='mcp__crm__look', input=dict(LOOK, sql=f'SELECT * FROM {t}')) for t in tables)]))
result = lambda said=None, **k: dict(dict(type='result', is_error=False, result='', structured_output=said), **k)

# It starts the tool it was offered, as the real one does, and keeps every byte that came to it.
PROGRAM = """#!{python}
import json, os, subprocess, sys, time
kept = dict(args=sys.argv[1:], env=dict(os.environ), cwd=os.getcwd(), pid=os.getpid(), asked='', tool=[])
keep = lambda: open({seen!r}, 'w').write(json.dumps(kept))
keep()
{first}
kept['asked'] = sys.stdin.read()
tool = json.loads(sys.argv[sys.argv.index('--mcp-config') + 1])['mcpServers']['crm']
calls = [dict(jsonrpc='2.0', id=i, method='tools/call', params=dict(name='look', arguments=x)) for i, x in enumerate({calls!r})]
if calls:
    kept['tool'] = subprocess.run([tool['command'], *tool['args']], input=''.join(json.dumps(x) + chr(10) for x in calls), capture_output=True, text=True).stdout.splitlines()
keep()
print({lines!r}, flush=True)
{last}
"""


class Asked(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp, data, private = Path(tmp.name), Path(tmp.name, 'data'), Path(tmp.name, 'private')
        data.mkdir(), private.mkdir(), Path(tmp.name, 'bin').mkdir()
        self.private, self.at = private, '2026-12-01T00:00:00+00:00'
        self.store = Store(data, private, lambda: self.at)
        self.add('firm', {'Firm': 'Pell River', 'Website domain': 'pell.example'}, 'QZX')
        self.add('program', {'Firm': 'Pell River', 'Program name': 'Banking Analyst', 'Cycle': 'Summer 2028', 'Region': 'US', 'Status': 'Opened', 'Deadline': '2099-01-10'}, 'QZX')
        self.add('firm', {'Firm': 'Hidden Harbor', 'HQ': 'Oslo', 'Website domain': 'hidden.example'}, 'XLSX')
        self.program = next(r['id'] for r in self.store.view()['records'] if r['type'] == 'program')
        (private / 'ask.env').write_text('CRM_ASK=claude\nDEEPSEEK_API_KEY=k-invented\n')
        clean = mock.patch.dict(os.environ, {'PATH': f'{self.tmp / "bin"}:{os.environ["PATH"]}'})
        clean.start()
        self.addCleanup(clean.stop)
        for name in ('CRM_ASK', 'CRM_MODEL', 'DEEPSEEK_API_KEY'):
            os.environ.pop(name, None)

    def add(self, type_, values, by):
        got = self.store.add([dict(id='n' + values.get('Program name', values['Firm'])[:3], kind='new', type=type_, values=values, source='', by=by, at=self.at)], approve=True)
        self.assertEqual(got[0]['result'], 'saved', got)

    def claude(self, *lines, calls=(), first='', last=''):
        """What the program says from now on. A line is an event, or plain words. first and last: code of its own."""
        path = self.tmp / 'bin' / 'claude'
        path.write_text(PROGRAM.format(python=sys.executable, seen=str(self.tmp / 'seen'), calls=list(calls), lines='\n'.join(x if isinstance(x, str) else json.dumps(x) for x in lines), first=first, last=last))
        path.chmod(0o755)

    def seen(self):
        return json.loads((self.tmp / 'seen').read_text())

    def gone(self):
        """The program does not run any more."""
        self.assertRaises(ProcessLookupError, os.kill, self.seen()['pid'], 0)

    def ask(self, text, store=None, **given):
        out, self.steps = {}, []
        def emit(part):
            self.steps += [part['step']] if 'step' in part else []
            out.update({k: out.get(k, '') + v if k == 'text' else v for k, v in part.items()})
        ask.answer(store or self.store, dict(text=text, **given), emit)
        return out

    def test_how_it_is_started(self):
        self.claude(result(SAID))
        self.ask('Draft an email')
        seen = self.seen()
        args = seen['args']
        after = lambda name: args[args.index(name) + 1]
        self.assertEqual(args[0], '-p')
        self.assertEqual((after('--tools'), after('--allowedTools'), after('--permission-mode'), after('--setting-sources'), after('--model')), ('', 'mcp__crm__look', 'dontAsk', '', 'sonnet'))
        for alone in ('--restricted', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence'):
            self.assertIn(alone, args)
        self.assertFalse([a for a in args if 'dangerously' in a or 'bypass' in a or a == '--add-dir'])
        tool, = json.loads(after('--mcp-config'))['mcpServers'].values()
        self.assertEqual(tool, dict(command=sys.executable, args=['-B', str(Path(claude.__file__).resolve()), seen['cwd']]))
        self.assertEqual(json.loads(after('--json-schema')), ask.ANSWER)
        self.assertEqual(Path(seen['cwd']).name, 'records')
        self.assertFalse(Path(seen['cwd']).exists())  # the copy goes when the question is answered
        self.assertIn('Draft an email', seen['asked'])
        self.assertIn(claude.READ, seen['asked'])
        self.assertNotIn('Draft an email', ' '.join(args))  # any program on this computer can read a command line
        with mock.patch.dict(os.environ, CRM_MODEL='opus'):
            self.ask('Draft an email')
        self.assertEqual(self.seen()['args'][args.index('--model') + 1], 'opus')

    def test_it_gets_no_settings_and_no_keys_of_this_app(self):
        self.claude(result(SAID))
        with mock.patch.dict(os.environ, dict(CRM_CLIENT_SECRET='hush-1', DEEPSEEK_API_KEY='hush-2', CODEX_API_KEY='hush-3', CLAUDECODE='hush-4', CLAUDE_CODE_ENTRYPOINT='hush-5', PLAIN='kept')):
            self.assertEqual(self.ask('Draft an email')['text'], 'One is open.')
        env = self.seen()['env']
        self.assertFalse([k for k in env if k.startswith(('CRM_', 'DEEPSEEK_', 'CODEX_', 'CLAUDE'))])
        self.assertNotIn('hush', json.dumps(self.seen()))
        self.assertEqual((env['PLAIN'], env['HOME']), ('kept', os.environ['HOME']))  # its sign-in is found from there

    def test_nothing_kept_from_ask_is_passed_on(self):
        sqls = [*(f'SELECT * FROM {t}' for t in ('programs', 'firms', 'everything', 'changes', 'waiting', 'boards', 'openings', 'conversations', 'sqlite_master')), "ATTACH '../own.json' AS x", "SELECT readfile('/etc/passwd')", 'SELECT * FROM "../../private/own.json"', 'PRAGMA database_list']
        self.claude(result(SAID))
        plain = self.ask('Which firms are saved?')
        self.assertEqual((plain['plain']['why'], len(plain['records']), (self.tmp / 'seen').exists()), ('held', 2, False))  # the answer holds one Claude may not see, so it is not asked
        self.claude(looks('firms'), result(dict(SAID, view=dict(type='firm', sort='', where=[]))), calls=[dict(LOOK, sql=q) for q in sqls])
        got = self.ask('Compare every firm', thread=plain['thread']['id'])
        self.assertEqual((len(got['records']), got['found']), (2, '**2 firms** fit. All of them are listed below.'))  # its filter is run on every record
        self.assertIn('1 of these comes from the original workbooks', got['unseen'])
        seen = self.seen()
        self.assertEqual(len(seen['tool']), len(sqls))
        self.assertTrue(all('does not run' in line for line in seen['tool'][-4:]))  # nothing beside the copy opens
        passed = json.dumps([seen['args'], seen['asked'], seen['tool']])
        self.assertIn('Pell River', passed)
        for kept in ('Hidden', 'Oslo', 'hidden.example', 'QZX', 'k-invented', 'root:'):
            self.assertNotIn(kept, passed)

    def test_it_reads_the_answer_and_saves_nothing(self):
        change = dict(type='program', record=self.program, source='', values=[dict(field='Deadline', value='2099-02-01')])
        self.claude('A line that is no event', dict(type='system', subtype='init'), looks('programs', 'choices'), looks('programs'), looks('firms'), dict(type='user', message=dict(content=[])),
                    result(dict(SAID, records=[self.program, 'PRG-0404'], items=[change])), calls=[LOOK])
        got = self.ask('Move the deadline to Feb 1, 2099')
        self.assertEqual((got['text'], got['records'], self.steps), ('One is open.', [self.program], ['Reading programs', 'Reading firms']))
        self.assertEqual([(x['field'], x['old'], x['value']) for x in got['items']], [('Deadline', '2099-01-10', '2099-02-01')])
        self.assertEqual(next(r for r in self.store.view()['records'] if r['id'] == self.program)['values']['Deadline'], '2099-01-10')
        self.assertEqual(json.loads(json.loads(self.seen()['tool'][0])['result']['content'][0]['text'])['total'], 1)
        self.assertEqual(ask.load(self.store)['threads'][0]['messages'][1]['by'], 'claude')
        self.ask('And now?', thread=got['thread']['id'])
        self.assertIn('Move the deadline', self.seen()['asked'])

    def test_it_does_not_wait_for_a_program_that_stays_after_its_answer(self):
        self.claude(result(SAID), last='time.sleep(60)')
        began = time.monotonic()
        self.assertEqual(self.ask('Draft an email')['text'], 'One is open.')
        self.assertLess(time.monotonic() - began, 20)
        self.gone()

    def test_what_goes_wrong_is_said_plainly(self):
        for lines, why, words in (
            (['Invalid API key · Please run /login'], 'signin', 'type claude, and sign in once'),
            ([result(is_error=True, result='Failed to authenticate. API Error: 401')], 'signin', 'not signed in'),
            ([result(is_error=True, result='You have reached your session limit')], 'limit', 'at its limit'),
            ([result(is_error=True, result='API Error: 529 Overloaded')], 'limit', 'at its limit'),
            ([result(is_error=True, result='', errors=['Something broke'])], 'failed', 'could not answer'),
            ([result(dict(text='no shape'))], 'failed', 'could not answer'),
            ([result(None, result='Plain words.')], 'failed', 'could not answer'),
            ([''], 'failed', 'could not answer'),
        ):
            with self.subTest(lines):
                self.claude(*lines)
                got = self.ask('Draft an email')
                self.assertEqual((got['why'], got.get('text')), (why, None))
                self.assertIn(words, got['error'])
        self.claude(first='sys.exit("Not logged in. Please run /login")')  # it says so before it reads the question
        self.assertEqual(self.ask('Draft an email ' + 'x ' * 9000)['why'], 'signin')
        with mock.patch.dict(os.environ, PATH='/nowhere'), mock.patch.object(claude, 'PLACES', ()):
            got = self.ask('Draft an email')
        self.assertEqual(got['why'], 'missing')
        self.assertIn('not on this computer', got['error'])

    def test_where_the_program_is(self):
        with mock.patch.dict(os.environ, PATH='/nowhere'), mock.patch.object(Path, 'home', return_value=self.tmp):
            self.assertEqual(claude.find(), '')
            path = self.tmp / claude.PLACES[0]
            path.parent.mkdir(parents=True)
            path.write_text('')
            self.assertEqual(claude.find(), str(path))

    def test_a_slow_one_is_stopped(self):
        self.claude(first='time.sleep(60)')
        with mock.patch.object(ask, 'LONGEST', 2):
            got = self.ask('Draft an email')
        self.assertEqual(got['why'], 'slow')
        self.gone()

    def test_stopping_ends_it(self):
        self.claude(looks('programs'), last='time.sleep(60)')
        def emit(part):
            if 'step' in part:
                raise ConnectionError  # the person pressed Stop
        ask.answer(self.store, dict(text='Draft an email'), emit)
        self.gone()
        self.assertTrue(ask.load(self.store)['threads'][0]['messages'][1]['stopped'])

    def test_one_person_s_sign_in_does_not_answer_for_others(self):
        self.claude(result(SAID))
        got = self.ask('Draft an email', self.store.signed(dict(by='AB', id='ab')))
        self.assertEqual((got['why'], (self.tmp / 'seen').exists()), ('off', False))
        self.assertIn('only in a CRM that runs on your own computer', got['error'])

    def test_the_tool(self):
        folder = self.tmp / 'records'
        folder.mkdir()
        database.make(folder / 'records.db', {'places': (['id', 'City'], [['1', 'Réno']])}).close()
        call = lambda id_, **given: dict(id=id_, method='tools/call', params=dict(name='look', arguments=given))
        asked = [dict(id=1, method='initialize', params=dict(protocolVersion='2025-03-26')), dict(method='notifications/initialized'), dict(id=2, method='tools/list'),
                 call(3, **dict(LOOK, sql='SELECT * FROM places')), call(4, sql='SELECT * FROM etc'), call(5, nonsense=1), call(6, folder='/', sql='SELECT 1'), dict(id=7, method='ping')]
        ran = subprocess.run([sys.executable, '-B', claude.__file__, str(folder)], input=''.join(json.dumps(x) + '\n' for x in asked), capture_output=True, text=True, encoding='utf-8', timeout=30)
        self.assertEqual((ran.returncode, ran.stderr), (0, ''))
        said = {x['id']: x['result'] for x in map(json.loads, ran.stdout.splitlines())}
        self.assertEqual(list(said), [1, 2, 3, 4, 5, 6, 7])  # a notice gets no answer
        self.assertEqual((said[1]['protocolVersion'], said[7]), ('2025-03-26', {}))
        tool, = said[2]['tools']  # one, and it only reads
        self.assertEqual((tool['name'], tool['annotations'], list(tool['inputSchema']['properties'])), ('look', {'readOnlyHint': True}, ['doing', 'sql', 'limit']))
        text = lambda n: said[n]['content'][0]['text']
        self.assertEqual(json.loads(text(3)), {'total': 1, 'columns': ['id', 'City'], 'rows': [['1', 'Réno']]})
        self.assertIn('The tables are places', text(4))
        self.assertIn('does not run', text(5))
        self.assertIn('wrong shape', text(6))  # it looks in its own folder, whatever it is told


if __name__ == '__main__':
    unittest.main()
