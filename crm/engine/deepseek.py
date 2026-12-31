"""Ask on DeepSeek, for a CRM that does not use Codex. ask.py chooses it when CRM_ASK is `deepseek`.

DeepSeek runs nothing here. It gets the question and three tools: `look` queries the copy of the records that ask.py made for
this question, `show` puts a list or a count in front of the person, worked out by the CRM on every record, and `propose` prepares changes for the
person to save. So it sees only that copy, and it can save nothing. Then it writes the answer in plain Markdown, which reaches the person as it is written.

That order, tools first and then free writing, and more thinking than the least there is, is how DeepSeek Harness gets good answers
out of the same model (github.com/deepseek-ai/deepseek-harness, MIT). None of its code or words is here.
https://api-docs.deepseek.com
"""
import json
import queue
import re
import threading
import time
import urllib.error
import urllib.request

import database

URL, MODEL = 'https://api.deepseek.com/beta', 'deepseek-flash'  # beta is where a tool call is held to its schema
EFFORT, QUICK, SOON = 'high', 'low', 5  # how hard it thinks; and for the first SOON calls of a plain question, until its list is there
TURNS, LAST, LATE, ROWS, LONG = 12, 2, 45, 200, 40_000  # calls for one question, of which the last ones can only answer, as can any after LATE seconds; rows, and characters, for one look
HOLD = 140  # characters before the first are shown: what it says on its way to another look is shorter, and is no answer
WAITS = (1, 4)  # seconds before a call that failed on the way is made again
READ = """They are in a database, records.db (SQLite), which you read with the tool look: one SELECT for each look, several looks at once whenever they do not need each other. You can only read, and there is no internet. Take every number from a query, never by eye."""
HURRY = 'The person is waiting. If you have what the question asks for, call show now with the query that finds all of it, or write the answer when it needs no list. Look again only for something the answer cannot do without.'
OVER = 'There is no time for more looks. Write the answer now with what you found, and say what you could not find.'


class No(Exception):
    """why: limit, signin, slow or failed, and what to tell the person."""


def look(folder, sql='', limit=50, names=(), **_):
    """What `look` answers. `doing`, which it also gets, is for the person who waits (said_of)."""
    db = database.opened(folder / 'records.db')
    try:
        columns, rows = database.ask(db, sql)
    except (ValueError, database.sqlite3.Error) as e:
        return {'error': f'That query does not run: {e}. {database.hint(db, str(sql), str(e))}'.strip()}
    finally:
        db.close()
    out, size = {'total': len(rows), 'columns': columns, 'rows': []}, 0
    for r in rows[:max(0, min(limit, ROWS))]:
        size += len(json.dumps(r, ensure_ascii=False))
        if size > LONG:
            break
        out['rows'].append(r)
    if len(out['rows']) < len(rows):
        out['note'] = f'{len(rows) - len(out["rows"])} more rows are not shown.'
    if not rows or len(rows) == 1 and set(rows[0]) <= {0, None}:
        db = database.opened(folder / 'records.db')
        out['note'] = database.hint(db, str(sql), names=names)
        db.close()
    return out


def said_of(given):
    """What it says that a look is for, for the line the person sees. '' when that is no plain sentence, or tells what the person does not know, like a file or an ID."""
    says = ' '.join(str(given.get('doing') or '').split()).strip(' .…')
    odd = re.search(r'\w_\w|\.(?:jsonl?|db)\b|\b[A-Z]{3}-\d|(?i:\bselect\b.*\bfrom\b|\b(?:sql|jsonl?|databases?|quer(?:y|ies)|schemas?|tables?|filters?|fields?|rows?|columns?|files?)\b)|[<>{}`\[\]]', says)
    return '' if odd or not 8 <= len(says) <= 70 or not re.match(r'\w+ing\b', says) else says[0].upper() + says[1:]


def looked_at(given):
    """What a look reads, when it does not say it well: the name of a table, or ''."""
    found = re.findall(r'(?i)\b(?:from|join)\s+"?(\w+)', str(given.get('sql')))
    return next((t.replace('_', '-') for t in found if t not in ('everything', 'choices')), '')


def steps_of(looks, told):
    """The lines for looks that were asked for together, as (file, words). They are one thought, so one sentence is enough; without any, each file is named."""
    says = next((s for s in map(said_of, looks) if s and s not in told), '')
    out = [('', says)] if says else [] if any(map(said_of, looks)) else [(f, '') for f in dict.fromkeys(map(looked_at, looks)) if f and f not in told]
    told.update(a or b for a, b in out)
    return out


def fits(schema, x):
    """Whether x has the shape the schema asks for."""
    if 'anyOf' in schema:
        return any(fits(s, x) for s in schema['anyOf'])
    if schema['type'] == 'object':
        return isinstance(x, dict) and all(k in x and fits(s, x[k]) for k, s in schema['properties'].items())
    if schema['type'] == 'array':
        return isinstance(x, list) and all(fits(schema['items'], y) for y in x)
    return isinstance(x, {'string': str, 'integer': int, 'null': type(None)}[schema['type']])


def tools(answer):
    """The three tools. `answer`: the shape of an answer in ask.py, whose parts `show` and `propose` share."""
    text, parts = {'type': 'string'}, answer['properties']
    shape = lambda **p: {'type': 'object', 'properties': p, 'required': list(p), 'additionalProperties': False}
    note = lambda schema, says: dict(schema, description=says)
    tool = lambda name, says, parameters: {'type': 'function', 'function': dict(name=name, description=says, strict=True, parameters=parameters)}
    return [
        tool('look', 'Runs one SELECT on records.db and gives back its rows. total counts every row that fits, also those not shown.', shape(
            doing=note(text, 'What you are finding out with this look, in 3 to 8 plain words that begin with a verb, such as "Checking which London programs are open" or "Comparing deadlines at the big banks". The person reads it while they wait: name what they asked about, never a file, table, field or ID, and nothing you do not know yet.'),
            name=note(text, 'A short name in small letters, such as open_jobs, when you will write what this finds into your answer as {open_jobs}. Otherwise "".'),
            sql=note(text, 'One SELECT on records.db.'),
            limit={'type': 'integer', 'description': f'How many rows to return, 0 to {ROWS}.'})),
        tool('show', 'Puts a list of records, or a table of numbers, in front of the person, with your text. The CRM runs the query on every saved record, also those that are not in your copy, so the list and its count are complete. Only one stands there: a second call takes the place of the first. You get back what your own copy gives.', shape(
            sql=note(text, 'One SELECT on records.db. For a list: SELECT id, in the most useful order, for every record that fits, with no LIMIT. For numbers: the names and counts themselves, with no id, and a plain name for each column (AS "Open programs").'),
            title=note(text, 'What the list holds, in 2 to 7 words, such as "Closing in the next 14 days". No number. "" for a table of numbers.'),
            records=note(parts['records'], 'IDs of the few you will write about, most useful first. The rest of the list follows them. Empty when none stands out.'),
            view=note(parts['view'], 'When the list is a simple filter of one type, the same filter, so the person can open it as a list: type is the type of record; each `where` names a field and the values it may have. A value can also be "" (blank), "any" (filled in), or for a date "next 14 days" with any number. sort is a field name or "". Otherwise null.'))),
        tool('propose', 'Prepares records to add or change. The person sees them under your answer, the old value beside the new, and saves them with a button. Nothing is saved by you. You get back what cannot be saved as it is, and why; then call it again with everything put right.', shape(
            items=note(parts['items'], 'A new record has record "" and its fields in values; a change has the record\'s ID and only the fields that change. A field that names a firm or a university holds its name, not its ID. source is the public page that says so, and only one the person gave or that is saved already; otherwise "".')))]


class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):  # the key goes to no other address
        return None


def post(url, key, body, seconds, heard, gone):
    """The whole message, or No. `heard(piece)` gets the words as they come, and heard(None) says that it asks for a tool. `gone()`: nobody waits any more."""
    ask = urllib.request.Request(url + '/chat/completions', json.dumps(body).encode(), {'Content-Type': 'application/json', 'Authorization': f'Bearer {key}'})
    said, calls, end = dict(role='assistant', content='', reasoning_content=''), {}, ''
    try:
        with urllib.request.build_opener(Stay).open(ask, timeout=seconds) as r:
            for line in r:
                if gone():
                    return None  # leaving closes the connection, and DeepSeek stops writing
                if not line.startswith(b'data:') or line.strip() == b'data: [DONE]':  # the rest are blank lines and comments that keep it open
                    continue
                piece = json.loads(line[5:])
                if not piece.get('choices'):
                    if piece.get('error'):
                        raise ValueError
                    continue
                choice, delta = piece['choices'][0], piece['choices'][0].get('delta') or {}
                said['reasoning_content'] += delta.get('reasoning_content') or ''
                for c in delta.get('tool_calls') or ():
                    if c['index'] not in calls:
                        calls[c['index']] = dict(id=c.get('id') or f'call{c["index"]}', type='function', function=dict(name='', arguments=''))
                        heard(None)
                    for k, v in (c.get('function') or {}).items():
                        calls[c['index']]['function'][k] += v or ''
                if delta.get('content'):
                    said['content'] += delta['content']
                    heard(delta['content'])
                end = choice.get('finish_reason') or end
    except urllib.error.HTTPError as e:
        e.close()
        raise No(*{401: ('signin', 'DeepSeek did not accept the key.'), 402: ('limit', 'The DeepSeek account has no money left. Its owner can top it up at platform.deepseek.com.'),
                   429: ('limit', 'DeepSeek is taking no more questions for the moment. Ask again in a minute.')}.get(e.code, ('failed', f'DeepSeek could not answer (error {e.code}). Try again in a moment.')), e.code == 429 or e.code >= 500) from None
    except TimeoutError:
        raise No('slow', 'DeepSeek took too long, so it was stopped. Try again in a moment.', True) from None
    except (OSError, ValueError, KeyError, IndexError):
        raise No('failed', 'DeepSeek could not be reached. Check the internet connection, then ask again.', True) from None
    if end not in ('stop', 'tool_calls'):
        raise No('failed', 'DeepSeek stopped before its answer was complete. Ask for a smaller part of it.', not end)
    return said | ({'tool_calls': [calls[i] for i in sorted(calls)]} if calls else {})


def run(folder, asked, do, alive, key, schema, model='', url='', seconds=300, names=(), plain=False):
    """Runs one question on the database in `folder`. Returns the text of the answer, or raises No. `alive` is called about every second.
    `do` has what happens on the way: step(file, words), say(next words of the answer, or None when they were none), and show(given) and
    propose(given), which give back what the assistant is told; look(given), for a look that ran; stays(text): whether words that came with a list are the whole answer; and ended(), once all is written: what is wrong with it, or ''. do.listed() says whether a list or a table is there. do.part is a reminder that goes with what it finds, or ''. `names`: what records are called, for a query that finds nothing.
    `plain`: a question that only has to be looked up. Then it thinks little until it writes."""
    began, looked, nudged, left = time.monotonic(), set(), False, threading.Event()
    messages = [{'role': 'system', 'content': asked[0]}, {'role': 'user', 'content': asked[1]}]
    does, over, again = tools(schema), False, False
    try:
        for n in range(TURNS):
            if not over and (n >= TURNS - LAST or n and time.monotonic() - began > LATE):  # an answer that says what is missing is worth more than none
                over = True
                messages.append({'role': 'user', 'content': OVER})
            quick = plain and n < SOON and not over and not do.listed()
            body = dict(model=model or MODEL, messages=messages, reasoning_effort=QUICK if quick else EFFORT, max_tokens=32_000, stream=True, tools=does)  # the same tools to the end: DeepSeek keeps what it has read by how a call begins
            said = turn(body, url or URL, key, began + seconds, do.say, alive, left)
            messages.append({k: v for k, v in said.items() if v or k in ('role', 'content')})  # its own reasoning has to go back with it
            calls = said.get('tool_calls') or []
            if not calls:
                if said['content'].strip() or nudged:
                    if (wrong := do.ended()) and not again and not over:
                        again = True
                        messages.append({'role': 'user', 'content': wrong})
                        continue
                    return said['content']
                nudged = True
                messages.append({'role': 'user', 'content': 'Write the answer for the person now.'})
                continue
            asks = []
            for c in calls:
                try:
                    asks.append(json.loads(c['function']['arguments']))
                except ValueError:
                    asks.append(None)
            for line in steps_of([g for c, g in zip(calls, asks) if c['function']['name'] == 'look' and isinstance(g, dict)], looked):
                do.step(*line)
            for c, given in zip(calls, asks):
                name = c['function']['name']
                spec = next((t['function']['parameters'] for t in does if t['function']['name'] == name), None)
                if over and name == 'look':
                    out = {'error': OVER}
                elif not spec or not fits(spec, given):
                    out = {'error': 'That has the wrong shape. Call it again.' if spec else f'There is no tool {name}.'}
                else:
                    out = look(folder, names=names, **given) if name == 'look' else do.show(given) if name == 'show' else do.propose(given)
                if name == 'look' and 'error' not in out:
                    do.look(given)
                if len(said['content']) > HOLD and c is calls[-1]:
                    out = out | {'note': 'The person has not seen the words you wrote before this call. Your answer is only what you write after your last call: write all of it there, also any draft or note they asked for.'}
                if plain and n and name == 'look' and c is calls[-1] and not over and not do.listed():
                    out = out | {'time': HURRY}
                if do.part and c is calls[-1] and name == 'look' and 'error' not in out:
                    out = out | {'remember': do.part}
                messages.append({'role': 'tool', 'tool_call_id': c['id'], 'content': json.dumps(out, ensure_ascii=False)})
            if not quick and all(c['function']['name'] == 'show' for c in calls) and 'error' not in out and len(said['content']) > HOLD and do.stays(said['content']):
                return said['content']  # the answer and its list came together
        raise No('slow', 'That took too many steps, so it was stopped. Ask for a smaller part of it.')
    finally:
        left.set()


def turn(body, url, key, ends, say, alive, left):
    """One call, made again when it failed on the way. Its words are handed on as they come, once they are more than a remark."""
    for wait in (*WAITS, None):
        came, held, out, tool = queue.Queue(), '', False, False

        def call(came=came):
            try:
                came.put((True, post(url, key, body, max(1, min(ends - time.monotonic(), 120)), lambda piece: came.put((False, piece)), left.is_set)))
            except Exception as e:
                came.put((True, e))
        threading.Thread(target=call, daemon=True).start()
        beat = 0
        while True:
            if time.monotonic() - beat > 1:
                beat = time.monotonic()
                alive()
            if time.monotonic() > ends:
                raise No('slow', 'That took over five minutes, so it was stopped. Ask for a smaller part of it.')
            try:
                done, got = came.get(timeout=1)
            except queue.Empty:
                continue
            if done:
                break
            tool = tool or got is None
            if not tool:
                held += got
                if out or len(held) > HOLD:
                    out, held = True, say(held) or ''
        if out and (tool or isinstance(got, Exception)):
            say(None)
        if not isinstance(got, Exception):
            if held and not tool:
                say(held)
            return got
        if wait is None or not (isinstance(got, No) and got.args[2:] == (True,)):
            raise No(*got.args[:2]) if isinstance(got, No) else got
        for _ in range(round(wait * 2)):
            alive()
            time.sleep(.5)
