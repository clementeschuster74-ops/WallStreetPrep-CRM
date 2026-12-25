"""Ask on Claude, for a computer where Claude Code is signed in. ask.py chooses it when CRM_ASK is `claude`.

Claude runs nothing here and opens nothing. Every tool of its own is off; it gets one, `look`, the same search DeepSeek gets,
over the copy of the records that ask.py wrote for this question. This file is also that tool: Claude Code starts it with the
folder as its argument and speaks to it over its input and output (Model Context Protocol). It can save nothing.
"""
import contextlib
import json
import os
import queue
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import deepseek
from deepseek import No

READ = """Read them with the tool look, several looks at once when that helps, and take every count from its `total` or `counts`, never by eye. You can only read these files, and there is no internet."""
PLACES = ('.local/bin/claude', '.claude/local/claude')


def find():
    """Where Claude Code is on this computer, or ''."""
    return shutil.which('claude') or next((str(p) for p in (Path.home() / x for x in PLACES) if p.is_file()), '')


def why_not(text):
    if re.search(r'log ?in|authenticat|api key|oauth|401', text, re.I):
        return No('signin', 'Claude is not signed in on this computer. Open Terminal, type claude, and sign in once.')
    if re.search(r'limit|quota|overloaded|429|529', text, re.I):
        return No('limit', 'Claude is at its limit for now. Ask again in a while.')
    return No('failed', 'Claude could not answer. Try again in a moment.')


def run(folder, asked, step, alive, schema, model='', seconds=300):
    """Runs one question on the files in `folder`. Returns the final message, or raises No. `alive` is called about every second."""
    program = find()
    if not program:
        raise No('missing', 'Claude Code is not on this computer. It comes from claude.com/claude-code.')
    tool = {'mcpServers': {'crm': {'command': sys.executable, 'args': ['-B', str(Path(__file__).resolve()), str(folder)]}}}
    command = [program, '-p', '--restricted', '--tools', '', '--strict-mcp-config', '--mcp-config', json.dumps(tool), '--allowedTools', 'mcp__crm__look', '--permission-mode', 'dontAsk',
               '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence', '--system-prompt', 'You answer one question about the records of a recruiting CRM. Follow the message exactly.',
               '--model', model or 'sonnet', '--effort', 'low', '--json-schema', json.dumps(schema), '--output-format', 'stream-json', '--verbose']
    keep = {k: v for k, v in os.environ.items() if not k.startswith(('CRM_', 'DEEPSEEK_', 'CODEX_', 'CLAUDE', 'ANTHROPIC_'))}
    work = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace', start_new_session=True, cwd=folder, env=keep)
    lines, looked, said, final, ends = queue.Queue(), set(), '', None, time.monotonic() + seconds

    def talk():
        try:
            with work.stdin:
                work.stdin.write(asked)
        except OSError:  # it stopped before reading the question; its own words say why
            pass
        for line in work.stdout:
            lines.put(line)
        lines.put(None)
    threading.Thread(target=talk, daemon=True).start()
    try:
        while final is None:
            alive()
            if time.monotonic() > ends:
                raise No('slow', 'That took over five minutes, so it was stopped. Ask for a smaller part of it.')
            try:
                line = lines.get(timeout=1)
            except queue.Empty:
                continue
            if line is None:
                break
            try:
                event = json.loads(line)
            except ValueError:
                said += line
                continue
            if event.get('type') == 'assistant':
                for part in event['message'].get('content', []):
                    if part.get('type') == 'tool_use' and part['name'].endswith('look'):
                        file = re.sub(r'\.\w+$', '', str(part['input'].get('file')))
                        if file not in looked and file != 'schema':
                            looked.add(file)
                            step(file)
            elif event.get('type') == 'result':
                if event.get('is_error') or not deepseek.fits(schema, event.get('structured_output')):
                    said = str(event.get('result') or event.get('errors') or '') if event.get('is_error') else ''  # its own answer is no message about what went wrong
                    break
                final = json.dumps(event['structured_output'])
    finally:
        if work.poll() is None:
            try:
                work.wait(2 if final else 0)
            except subprocess.TimeoutExpired:
                with contextlib.suppress(ProcessLookupError, PermissionError):  # it ended just now, which a Mac says as "not permitted"
                    os.killpg(work.pid, signal.SIGKILL)
                work.wait()
        work.stdout.close()
    if final is None:
        raise why_not(said[-4000:])
    return final


# ---- The tool, as Claude Code starts it ----
def serve(folder):
    spec = deepseek.tools(sorted(p.name for p in folder.iterdir()), {})[0]['function']
    for line in sys.stdin:
        ask = json.loads(line)
        what, given = ask.get('method'), ask.get('params') or {}
        if 'id' not in ask:
            continue
        if what == 'initialize':
            out = {'protocolVersion': given.get('protocolVersion', '2025-06-18'), 'capabilities': {'tools': {}}, 'serverInfo': {'name': 'crm', 'version': '1'}}
        elif what == 'tools/list':
            out = {'tools': [{'name': 'look', 'description': spec['description'], 'inputSchema': spec['parameters'], 'annotations': {'readOnlyHint': True}}]}
        elif what == 'tools/call':
            try:
                found = deepseek.look(folder, **given.get('arguments', {}))
            except (TypeError, KeyError, AttributeError):
                found = {'error': 'That look has the wrong shape.'}
            out = {'content': [{'type': 'text', 'text': found if isinstance(found, str) else json.dumps(found, ensure_ascii=False)}]}
        else:
            out = {}
        print(json.dumps({'jsonrpc': '2.0', 'id': ask['id'], 'result': out}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    serve(Path(sys.argv[1]))
