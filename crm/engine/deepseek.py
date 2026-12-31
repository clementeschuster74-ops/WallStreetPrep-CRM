"""Ask on DeepSeek, for a CRM that does not use Codex. ask.py chooses it when CRM_ASK is `deepseek`.

DeepSeek runs nothing here. It gets the question and one tool, `look`, which searches the copy of the records that ask.py wrote
for this question, and it ends with `answer`, in the same shape as Codex. So it sees only that copy, and it can save nothing.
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
from intake import fold

URL, MODEL = 'https://api.deepseek.com/beta', 'deepseek-flash'  # beta is where a tool call is held to its schema
TURNS, LAST, ROWS, LONG = 16, 3, 200, 60_000  # calls for one question, of which the last ones can only answer; rows, and characters, for one look
HOW = ('is', 'is not', 'contains', 'blank', 'filled', 'from', 'to')
READ = """Read them with the tool look, several looks at once when that helps, and take every count from its `total` or `counts`, never by eye. You can only read these files, and there is no internet. When you know enough, call answer once; what you write anywhere else is not shown."""


class No(Exception):
    """why: limit, signin, slow or failed, and what to tell the person."""


def matches(row, field, how, value):
    has = row.get(field, '')
    has = has if isinstance(has, str) else json.dumps(has, ensure_ascii=False)
    if how in ('blank', 'filled'):
        return bool(has) == (how == 'filled')
    if how in ('from', 'to'):  # days as 2027-01-31, or numbers
        try:
            a, b = float(has), float(value)
        except ValueError:
            a, b = has, value
        return bool(has) and (a >= b if how == 'from' else a <= b)
    parts, want = {fold(has), *map(fold, has.split(';'))}, fold(value)  # 'Boston, MA; New York, NY' is both
    return want in fold(has) if how == 'contains' else (want in parts) == (how == 'is')


def files_in(folder):
    """What `look` may open by name. The database is asked with sql instead."""
    return sorted(p.name for p in folder.iterdir() if p.suffix != '.db')


def query(folder, sql, limit):
    try:
        names, rows = database.ask(database.opened(folder / 'records.db'), sql)
    except (ValueError, database.sqlite3.Error) as e:
        return {'error': f'That query does not run: {e}'}
    out, size = {'total': len(rows), 'columns': names, 'rows': []}, 0
    for r in rows[:max(0, min(limit, ROWS))]:
        size += len(json.dumps(r, ensure_ascii=False))
        if size > LONG:
            break
        out['rows'].append(r)
    if len(out['rows']) < len(rows):
        out['note'] = f'{len(rows) - len(out["rows"])} more rows are not shown.'
    return out


def look(folder, file='', where=(), words='', fields=(), sort='', count_by='', limit=50, sql='', doing=''):
    """What `look` answers: a dict, or text for a file that is not rows. `doing` is for the person who waits (said_of)."""
    if sql:
        return query(folder, sql, limit)
    path = next((folder / n for n in files_in(folder) if n == file), None)  # one of these files, never a path
    if not path:
        return {'error': f'There is no {file}. There are: {", ".join(files_in(folder))}'}
    if path.suffix != '.jsonl':
        return path.read_text(encoding='utf-8')[:LONG]
    rows = [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]
    known = {k for r in rows for k in r}
    if odd := [n for n in (*(w['field'] for w in where), *fields, sort.lstrip('-'), count_by) if n and n not in known]:
        return {'error': f'No row here has {", ".join(odd)}. The filled fields are: {", ".join(sorted(known))}'}
    rows = [r for r in rows if all(matches(r, w['field'], w['how'], w['value']) for w in where) and all(x in fold(json.dumps(r, ensure_ascii=False)) for x in fold(words).split())]
    out = {'total': len(rows)}
    if count_by:
        counts = {}
        for r in rows:
            for x in str(r.get(count_by, '')).split('; '):
                counts[x or '(blank)'] = counts.get(x or '(blank)', 0) + 1
        out['counts'] = dict(sorted(counts.items(), key=lambda x: -x[1])[:ROWS])
    if sort:
        by = sort.lstrip('-')
        rows = sorted((r for r in rows if r.get(by)), key=lambda r: str(r[by]), reverse=sort[0] == '-') + [r for r in rows if not r.get(by)]
    out['rows'], size = [], 0
    for r in rows[:max(0, min(limit, ROWS))]:
        r = {k: v for k, v in r.items() if k == 'id' or not fields or k in fields}
        size += len(json.dumps(r, ensure_ascii=False))
        if size > LONG:
            break
        out['rows'].append(r)
    if len(out['rows']) < len(rows):
        out['note'] = f'{len(rows) - len(out["rows"])} more rows are not shown.'
    return out


def looked_at(given):
    """What a look reads, for the line the person sees: the name of a file without its ending, or ''."""
    if given.get('sql'):
        return next((t.replace('_', '-') for t in re.findall(r'(?i)\b(?:from|join)\s+"?(\w+)', str(given['sql']))), '')
    name = re.sub(r'\.\w+$', '', str(given.get('file')))
    return '' if name == 'schema' else name


def said_of(given):
    """What it says that a look is for, for the same line. '' when that is no plain sentence, or tells what the person does not know, like a file or an ID."""
    says = ' '.join(str(given.get('doing') or '').split()).strip(' .…')
    odd = re.search(r'\w_\w|\.(?:jsonl?|db)\b|\b[A-Z]{3}-\d|(?i:\bselect\b.*\bfrom\b|\b(?:sql|jsonl?|databases?|quer(?:y|ies)|schemas?|tables?|filters?|fields?|rows?|columns?|files?)\b)|[<>{}`\[\]]', says)
    return '' if odd or not 8 <= len(says) <= 70 or not re.match(r'\w+ing\b', says) else says[0].upper() + says[1:]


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


def tools(files, answer):
    text, words = {'type': 'string'}, {'type': 'array', 'items': {'type': 'string'}}
    shape = lambda **p: {'type': 'object', 'properties': p, 'required': list(p), 'additionalProperties': False}
    note = lambda schema, says: dict(schema, description=says)
    tool = lambda name, says, parameters: {'type': 'function', 'function': dict(name=name, description=says, strict=True, parameters=parameters)}
    return [tool('look', 'Runs a query on records.db, or finds rows in one of the files. total counts every row that fits, also those not shown.', shape(
        doing=note(text, 'What you are finding out with this look, in 3 to 8 plain words that begin with a verb, such as "Checking which London programs are open" or "Comparing deadlines at the big banks". The person reads it while they wait: name what they asked about, never a file, table, field or ID, and nothing you do not know yet.'),
        sql=note(text, 'One SELECT on records.db, or "". With it, only limit is used of the rest.'),
        file={'type': 'string', 'enum': files},
        where={'type': 'array', 'description': 'Each has to be true. from and to compare days (2027-01-31) or numbers and leave blanks out. value is "" for blank and filled.', 'items': shape(field=text, how={'type': 'string', 'enum': list(HOW)}, value=text)},
        words=note(text, 'Words that all have to appear somewhere in the row, or "".'), fields=note(words, 'The fields to return. Empty for all of them. id always comes.'),
        sort=note(text, 'A field, or -field for the largest first, or "".'), count_by=note(text, 'A field to count the rows by, or "".'),
        limit={'type': 'integer', 'description': f'How many rows to return, 0 to {ROWS}.'})),
        tool('answer', 'Gives the answer to the person and ends.', answer)]


class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):  # the key goes to no other address
        return None


def post(url, key, body, seconds):
    """The message that came back, or No."""
    ask = urllib.request.Request(url + '/chat/completions', json.dumps(body).encode(), {'Content-Type': 'application/json', 'Authorization': f'Bearer {key}'})
    try:
        with urllib.request.build_opener(Stay).open(ask, timeout=seconds) as r:
            choice = json.loads(r.read())['choices'][0]
    except urllib.error.HTTPError as e:
        e.close()
        raise No(*{401: ('signin', 'DeepSeek did not accept the key.'), 402: ('limit', 'The DeepSeek account has no money left. Its owner can top it up at platform.deepseek.com.'),
                   429: ('limit', 'DeepSeek is taking no more questions for the moment. Ask again in a minute.')}.get(e.code, ('failed', f'DeepSeek could not answer (error {e.code}). Try again in a moment.'))) from None
    except TimeoutError:
        raise No('slow', 'DeepSeek took too long, so it was stopped. Try again in a moment.') from None
    except (OSError, ValueError, KeyError, IndexError):
        raise No('failed', 'DeepSeek could not be reached. Check the internet connection, then ask again.') from None
    if choice.get('finish_reason') not in ('stop', 'tool_calls'):
        raise No('failed', 'DeepSeek stopped before its answer was complete. Ask for a smaller part of it.')
    return choice['message']


def run(folder, asked, step, alive, key, schema, model='', url='', seconds=300, problem=lambda given: ''):
    """Runs one question on the files in `folder`. Returns the final message, or raises No. `alive` is called about every second.
    `problem` says what has to be mended in an answer, or ''. It is asked twice at most; then the answer goes as it is."""
    files, ends, looked, nudged, mended = files_in(folder), time.monotonic() + seconds, set(), False, 0
    messages = [{'role': 'user', 'content': asked}]
    for n in range(TURNS):
        if n == TURNS - LAST:  # an answer that says what is missing is worth more than none
            messages.append({'role': 'user', 'content': 'There is no time for more looks. Call answer now with what you found, and say in text what you could not find.'})
        came, left = queue.Queue(), ends - time.monotonic()
        body = dict(model=model or MODEL, messages=messages, tools=tools(files, schema)[n >= TURNS - LAST:], reasoning_effort='low', max_tokens=32_000)

        def call():
            try:
                came.put(post(url or URL, key, body, max(1, min(left, 120))))
            except Exception as e:
                came.put(e)
        threading.Thread(target=call, daemon=True).start()
        while True:
            alive()
            if time.monotonic() > ends:
                raise No('slow', 'That took over five minutes, so it was stopped. Ask for a smaller part of it.')
            try:
                said = came.get(timeout=1)
                break
            except queue.Empty:
                continue
        if isinstance(said, Exception):
            raise said
        messages.append({k: said[k] for k in ('role', 'content', 'reasoning_content', 'tool_calls') if said.get(k) is not None})  # its own reasoning has to go back with it
        calls = said.get('tool_calls') or []
        if not calls:
            if nudged:
                return json.dumps({k: said.get('content') or '' if k == 'text' else None if k == 'view' else '' if s == {'type': 'string'} else [] for k, s in schema['properties'].items()})
            nudged = True
            messages.append({'role': 'user', 'content': 'Give that to the person with the tool answer.'})
        asks = []
        for c in calls:
            try:
                asks.append(json.loads(c['function']['arguments']))
            except ValueError:
                asks.append(None)
        for line in steps_of([g for c, g in zip(calls, asks) if c['function']['name'] == 'look' and isinstance(g, dict)], looked):
            step(*line)
        for c, given in zip(calls, asks):
            name = c['function']['name']
            if name == 'answer' and len(calls) == 1 and fits(schema, given):
                said = problem(given) if mended < 2 else ''
                if not said:
                    return json.dumps(given)
                mended += 1
                out = {'error': said}
            elif name == 'look' and isinstance(given, dict):
                try:
                    out = look(folder, **given)
                except (TypeError, KeyError, AttributeError):
                    out = {'error': 'That look has the wrong shape.'}
            else:
                out = {'error': 'Read what the looks found first, then call answer by itself.' if name == 'answer' and len(calls) > 1 else 'That has the wrong shape. Call it again.'}
            messages.append({'role': 'tool', 'tool_call_id': c['id'], 'content': out if isinstance(out, str) else json.dumps(out, ensure_ascii=False)})
    raise No('slow', 'That took too many steps, so it was stopped. Ask for a smaller part of it.')
