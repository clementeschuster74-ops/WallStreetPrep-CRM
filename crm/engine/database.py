"""The saved records as a SQL database (SQLite), so that a list in Ask is worked out by the database and never by the assistant.

It is made twice for a question. The assistant gets one with only what it may read (`records.db`) and writes a query on it. The
CRM then runs that query itself on the other, which holds every record. So whatever fits the query is in the answer, also what
the assistant did not notice or may not see, and none of that is sent anywhere. Both can only be read.
"""
import contextlib
import difflib
import re
import sqlite3
import time
from collections import Counter

import lookup
from intake import TYPES, fold, name_of, title_of

SECONDS, ROWS = 5, 25  # for one query, and shown of one that counts
MOST, LONGEST = 50_000, 10_000_000  # rows of one query, and bytes of one value: tables put together without a join would fill the memory
ALLOWED = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION, sqlite3.SQLITE_RECURSIVE}
MORE = {'program': ('Kind', 'Firm type', 'Sponsors visas', 'Pay a week')}  # columns worked out: the first three as the lists do, from other records too
A_WEEK = 'US dollars a week, a number to rank pay by: the top of a range, a year as 52 weeks and an hour as one of 40'
quoted = lambda name: '"' + name.replace('"', '""') + '"'
table_of = lambda type_: TYPES[type_]['many'].replace('-', '_')


def weekly(pay):
    """Pay in whole US dollars a week, so that it can be ranked however it is written (A_WEEK). None when it is in other money, is no wage, or has no unit that can be told."""
    said = re.split(r'(?i);|\bplus\b|\bwith\b|\bbonus', pay.replace(',', ''))[0].lower()
    if '$' not in said or 'stipend' in said or re.search(r'\bcad\b|c\$|€|£', pay.lower()):
        return None
    span = re.search(r'\b(\d{1,2})[- ]?weeks?\b', said)
    most = max((float(n) * (1000 if k else 1) for n, k, weeks in re.findall(r'(\d+(?:\.\d+)?)(k?)\b([- ]?weeks?\b)?', said) if not weeks), default=0)
    whole = span and re.search(r'total|\bfor\b', said) and 'annual' not in said  # for all of the program
    each = 40 if re.search(r'hour|\bhr', said) or most < 200 else 12 / 52 if 'month' in said else 1 / 52 if most >= 20_000 and not whole else 1 / int(span[1]) if span else 1 if 'week' in said else 0
    return round(most * each) if 100 <= most * each <= 20_000 else None


def columns(type_, types=TYPES):
    own = [f['name'] for f in types[type_]['fields']]
    return [*own, *(m for m in MORE.get(type_, ()) if m not in own)]


def tables(seen, today):
    """{table: (columns, rows)} of a view of the records, with programs past their deadline closed."""
    saved, rule = lookup.Saved(seen, today), {}

    def sponsors(r):  # what the posting says, or else the firm: the same for all of a firm's programs in a region that say nothing
        said, key = r['values'].get('Visa sponsorship', ''), (r['values'].get('Firm'), r['values'].get('Region'))
        if said not in ('', 'Not stated'):
            return said
        if key not in rule:
            rule[key] = lookup.held(r, 'Visa sponsorship', saved)
        return rule[key]
    work = {'Kind': lambda r: lookup.kind(r['values']), 'Firm type': lambda r: lookup.held(r, 'Firm type', saved), 'Sponsors visas': sponsors, 'Pay a week': lambda r: weekly(r['values'].get('Pay', ''))}
    out, types = {}, seen['schema']['types'] if 'schema' in seen else TYPES  # what Ask may not see has no table and no column in its copy
    for t in types:
        names = columns(t, types)
        extra = [m for m in MORE.get(t, ()) if m in names]
        out[table_of(t)] = (['id', *names], [[r['id'], *((work[n](r) if n in extra else r['values'].get(n)) or None for n in names)] for r in saved.of[t]])
    names = ('at', 'record', 'label', 'field', 'old', 'value', 'by')
    by = lambda x: {'watcher': 'job board', 'AI': 'assistant', 'CAL': 'university calendar', 'WEB': 'web page'}.get(x.get('by'), 'a person')  # never who
    out['changes'] = (list(names), [[by(x) if n == 'by' else x.get(n) or None for n in names] for x in seen['activity'] if not x.get('undone')])
    out['openings'] = (['firm', 'on', 'url'], [[x['firm'], x['on'], x.get('url')] for x in seen.get('openings', [])])
    if 'schema' in seen:  # only in the assistant's copy: every word in one place, and what the records leave out
        out['everything'] = (['id', 'kind', 'name', 'words'], [[r['id'], table_of(t), name_of(r), '\n'.join(f'{k}: {v}' for k, v in r['values'].items() if v)] for t in types for r in saved.of[t]])
    return out


def described(tables_, types=TYPES, choices={}):
    """What each table holds, for the assistant: how many rows, and for each column how often it is filled in and with what. So the first
    query already uses the words that are saved, and a blank is seen as a blank. It is worked out from the assistant's copy alone."""
    lists, out = {(table_of(t), f['name']): choices.get(f['list'], ()) for t in types for f in types[t]['fields'] if f['kind'] == 'list'}, []
    for name, (columns_, rows) in tables_.items():
        if name in ('everything', 'conversations'):
            continue
        out.append(f'{name}: {len(rows):,} rows')
        for i, c in enumerate(columns_):
            if c == 'id' or not rows:
                continue
            had = [r[i] for r in rows if r[i]]
            may = lambda seen=(): f'; it can also be {", ".join(l)}' if len(l := [x for x in lists.get((name, c), ()) if x not in seen]) and len(l) <= 20 else ''  # so a query can ask for what is only in the records it may not see
            if c == 'Pay a week':
                out.append(f'  "{c}" ({len(had):,} filled): {A_WEEK}. Pay has it as the posting says it')
                continue
            if not had:
                out.append(f'  "{c}": blank in your copy{may()}')
                continue
            some = Counter(x for v in had for x in str(v).split('; ')).most_common(21)
            few = (name, c) in lists or c in ('Kind', 'Firm type', 'Sponsors visas') or len(some) <= 12 and all(len(x) <= 40 for x, _ in some)
            says = ', '.join(f'{x} {n:,}' for x, n in some[:20]) + (', and others' if len(some) > 20 else '') if few else 'like ' + ' '.join(str(had[len(had) // 2]).split())[:70]
            few = few and (name, c) in lists
            out.append(f'  "{c}"' + ('' if len(had) == len(rows) else f' ({len(had):,} filled)') + f': {says}{may([x for x, _ in some]) if few else ""}')
    return '\n'.join(out)


def make(path, tables_):
    """Writes them to a new database at `path`, or in memory."""
    db = sqlite3.connect(path, check_same_thread=False)  # it is made while the assistant thinks
    for name, (names, rows) in tables_.items():
        db.execute(f'CREATE TABLE {quoted(name)} ({", ".join(quoted(n) + (" INTEGER" if n == "Pay a week" else " TEXT COLLATE NOCASE") for n in names)})')
        db.executemany(f'INSERT INTO {quoted(name)} VALUES ({", ".join("?" * len(names))})', rows)
    db.commit()
    return db


def about(types=TYPES):
    """What Codex is told of it. It also has the files."""
    return ('- records.db: the same records as a SQL database (SQLite), one table for each kind: ' + ', '.join(table_of(t) for t in types)
            + '. Columns have the names of the fields, so quote them: SELECT id FROM programs WHERE "Status" = \'Opened\'. A blank is NULL, days are text like 2027-01-31, and = and LIKE ignore case. '
            'A field that holds several values, like Location or "Firm type", joins them with "; ", so match it with LIKE. programs also has "Kind" (Internship, Discovery program or Full-time), "Firm type" and "Sponsors visas" (Yes, No or Case by case: the posting\'s own answer, or the firm\'s rule where the posting has none), and "Pay a week" (' + A_WEEK + '). '
            'changes has at, record, field, old and value; openings has firm, "on" and url')


def hint(db, sql, said='', names=()):
    """What helps to put a query right that did not run (`said`), or that found nothing. `names`: what records are called."""
    has = {t: [c[1] for c in db.execute(f'PRAGMA table_info({quoted(t)})')] for t, in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()}
    used = [t for t in has if re.search(rf'\b{t}\b', sql, re.I)]
    out = []
    if re.search('no such column', said):
        out += [f'{t} has the columns {", ".join(quoted(c) for c in has[t])}.' for t in used[:3]]
    elif re.search('no such table', said):
        out.append(f'The tables are {", ".join(has)}.')
    elif not said:
        near = {}
        for x in {x.replace("''", "'").strip('% ') for x in re.findall(r"'((?:[^']|'')*)'", sql)}:
            if len(x) > 3 and x not in names and (like := difflib.get_close_matches(x, names, 3, .75) or [n for n in names if x.lower() in n.lower()][:5]):
                near[x] = like
        out += [f'Saved names like “{x}”: {", ".join(l)}.' for x, l in near.items()]
        out.append('No row fits all of that. Before you say that nothing is saved, take the narrowest condition out and look at what is there.')
    return ' '.join(out)


def ask(db, sql):
    """(names of the columns, rows) of one query that only reads. Raises ValueError with what is wrong, in SQLite's words."""
    ends = time.monotonic() + SECONDS
    db.set_authorizer(lambda what, a, b, *_: sqlite3.SQLITE_OK if what in ALLOWED and b != 'load_extension' else sqlite3.SQLITE_DENY)
    db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, LONGEST)
    db.set_progress_handler(lambda: time.monotonic() > ends, 10_000)
    try:
        got = db.execute(str(sql).strip().rstrip(';'))
        if not got.description:
            raise ValueError('it is not a SELECT')
        rows, size = [], 0
        for r in got:
            rows.append(r)
            size += sum(len(x) for x in r if isinstance(x, (str, bytes)))
            if len(rows) > MOST or size > MOST * 1000:
                raise ValueError(f'it gives more than {MOST:,} rows, or very long ones. Is a join missing its ON?')
        return [c[0] for c in got.description], rows
    except sqlite3.Error as e:
        raise ValueError(str(e)) from None
    finally:
        db.set_authorizer(None)
        db.set_progress_handler(None, 0)


def opened(path):
    db = sqlite3.connect(f'{path.resolve().as_uri()}?mode=ro', uri=True, check_same_thread=False)
    db.setconfig(sqlite3.SQLITE_DBCONFIG_DQS_DML, False)  # otherwise a column with a letter wrong is read as a text, and the query quietly finds nothing
    return db


def wrong(sql):
    """Why a query cannot be the answer, before it is run, or ''."""
    bare = re.sub(r"'(?:[^']|'')*'|\"(?:[^\"]|\"\")*\"", ' ', sql)
    return 'It must not have LIMIT or OFFSET: the person gets every record that fits.' if re.search(r'\b(limit|offset)\b', bare, re.I) else ''


def problem(db, given):
    """What the assistant has to mend in its answer, or ''. `db` holds only what it may read, and so does what this says."""
    sql = given['sql'].strip()
    if not sql and not given['records'] and not given['view'] and 'text' not in given:
        return 'It needs a query in sql.'
    if not sql:
        return 'Give the query in sql too, for every record that fits the question, so that none is missed.' if len(given['records']) > 1 or given['view'] else ''
    if said := wrong(sql):
        return said
    try:
        names, _ = ask(db, sql)
    except ValueError as e:
        return f'The query in sql does not run: {e}'
    return ''


def of_view(view):
    """The query of a filter that ask.view_of has checked: the same records as `Open as a list`."""
    text = lambda x: "'" + x.replace("'", "''") + "'"

    def one(name, x):
        if x == '':
            return f'{name} IS NULL'
        if x == 'any':
            return f'{name} IS NOT NULL'
        if m := re.fullmatch(r'next (\d{1,3}) days', x):
            return f"{name} BETWEEN date('now', 'localtime') AND date('now', 'localtime', '+{m[1]} days')"
        if name in many:  # one of several choices, as the list finds it
            return f"'; ' || {name} || ';' LIKE {text('%; ' + re.sub(r'([%_~])', r'~' + chr(92) + '1', x) + ';%')} ESCAPE '~'"
        return f'{name} = {text(x)}'
    many = {quoted(f['name']) for f in TYPES[view['type']]['fields'] if f.get('many')}
    tests = [f'({" OR ".join(one(quoted(n), x) for x in wanted)})' for n, wanted in view['where'].items()]
    return f'SELECT id FROM {quoted(table_of(view["type"]))}' + (f' WHERE {" AND ".join(tests)}' if tests else '') + (f' ORDER BY {quoted(view["sort"])} IS NULL, {quoted(view["sort"])}' if view['sort'] in columns(view['type']) else '')


def table(names, rows, ids=()):
    """Counts and the like, as the Markdown table Ask can draw. ids: of the records the rows are about, which the first column then links to."""
    cell = lambda x: 'Blank' if x is None or x == '' else f'{x:,}' if isinstance(x, int) else f'{x:,.1f}' if isinstance(x, float) else re.sub(r'[|\[\]*\s]+', ' ', str(x)).strip()[:120]
    line = lambda l: '| ' + ' | '.join(l) + ' |'
    names = [(n[:1].upper() + n[1:]).replace('_', ' ') for n in names]
    out = [line(map(cell, names)), line(['---'] * len(names)), *(line([f'[{c}](#{ids[n]})' if ids and i == 0 else c for i, c in enumerate(map(cell, r))]) for n, r in enumerate(rows[:ROWS]))]
    return '\n'.join(out) + (f'\n\n{len(rows) - ROWS:,} more rows are not shown.' if len(rows) > ROWS else '')


def ranks(names, sql):
    """Whether a query puts records in order by a number, the most first. Then the numbers are the answer, and a plain list would leave them out."""
    order = re.search(r'(?is).*\border\s+by\s+(.+)$', sql)
    first = order[1].split(',')[0] if order else ''
    return len(names) > 2 and bool(re.search(r'(?i)\bdesc\b', first)) and not re.search(r'(?i)deadline|opened|date|^\W*(?:\w+\.)?"?at\b|starts|years?\b|checked', first)


def saved_names(db):
    """Every firm and university named in it."""
    out = set()
    for table, field in (('firms', 'Firm'), ('universities', 'School'), ('programs', 'Firm'), ('clubs', 'School')):
        with contextlib.suppress(sqlite3.Error):  # what Ask may not see has no table
            out.update(x for x, in db.execute(f'SELECT DISTINCT {quoted(field)} FROM {quoted(table)}') if x)
    return out


def nobody(db, sql):
    """For a query about a firm or a university that is not saved: a sentence that says so, with names like it. Otherwise ''."""
    names = None
    for field, said in re.findall(r"""(?i)"(Firm|School)"\s*(?:=|LIKE)\s*'%?([^'%]{3,})%?'""", sql):
        names = names or {fold(x): x for x in saved_names(db)}
        want = fold(lookup.SHORT.get(fold(said), said))
        if want and not any(want in n for n in names):
            like = [names[n] for n in difflib.get_close_matches(want, names, 3, .72)]
            return f'The CRM has no {"firm" if field.lower() == "firm" else "university"} called “{said}”.' + (f' Saved names like it: {", ".join(like)}.' if like else ' Check the spelling, or add it first.')
    return ''


def unnumbered(names, rows):
    """A table without a first column that only numbers its rows."""
    if len(names) > 2 and re.fullmatch(r'(?i)#|no\.?|rank|row|place|position', names[0].strip()) and [r[0] for r in rows] == list(range(1, len(rows) + 1)):
        return names[1:], [r[1:] for r in rows]
    return names, rows


def first_of(names, rows, known):
    """Who comes first in a table that ranks firms or universities (`known`) by its first number, in a sentence, or ''."""
    if names and names[0].lower() == 'id':
        names, rows = names[1:], [r[1:] for r in rows]
    names, rows = unnumbered(names, rows)
    whole = lambda x: x if isinstance(x, int) else int(x.replace(',', '')) if isinstance(x, str) and re.fullmatch(r'\d[\d,]*', x) else None
    at = next((i for i in range(1, len(rows[0]) if rows else 0) if None not in (n := [whole(r[i]) for r in rows]) and n == sorted(n, reverse=True) and n[0] > n[-1]), 0)  # the column it is ordered by
    if not at or len(rows) < 5 or not {r[0] for r in rows} <= known:
        return ''
    rows = [(r[0], *(whole(x) if i == at else x for i, x in enumerate(r[1:], 1))) for r in rows]
    what = names[at].replace('_', ' ')
    of = f' {what.lower()}' if re.fullmatch(r'[a-z -]{5,40}s', what, re.I) else f' ({what.lower()})'
    return f'**{nice(rows[0][0])}** {"comes first" if rows[0][at] > rows[1][at] else "is among the first"} with {rows[0][at]:,}{of}, then {nice(rows[1][0])} ({rows[1][at]:,}) and {nice(rows[2][0])} ({rows[2][at]:,}).'


SPOT = re.compile(r'\{([a-z][a-z0-9_]*)(:list)?\}')
MANY, TALL, WIDE = 12, 12, 6  # names in one sentence; rows and columns of a table between the words


def alone(text, m):
    """Whether a {name} has a line of its own."""
    return bool(re.search(r'^[\s>*-]*$', text[:m.start()].split('\n')[-1]) and re.search(r'^[\s*.]*$', text[m.end():].split('\n')[0]))


def nice(x):
    """A value as it stands in a sentence. Days stay as they are: the page writes them out."""
    return 'blank' if x is None or x == '' else f'{x:,}' if isinstance(x, int) else f'{x:,.1f}'.removesuffix('.0') if isinstance(x, float) else re.sub(r'[|\[\]*{}\s]+', ' ', str(x)).strip()


def process(steps):
    """The interview steps of one firm, as they follow on each other, or '' when these are something else."""
    if not steps or {r['type'] for r in steps} != {'interview'} or len({r['values'].get('Firm') for r in steps}) > 1:
        return ''
    groups = {}
    for r in sorted(steps, key=lambda r: str(r['values'].get('Step number') or '9').zfill(3)):
        groups.setdefault(tuple(r['values'].get(k) or '' for k in ('Region', 'Program type', 'Cycle')), []).append(r['values'])
    if len(groups) > 3:
        return ''
    out = []
    def label(v):
        step, how = (v.get('Step') or 'Other').replace('Other', ''), v.get('Format') or ''
        name = f'**{nice(step)}**' + (f' ({how.lower()})' if how and how.lower() not in step.lower() else '') if step else f'**{how}**' if how else ''
        return name and name + ': '
    for key, those in groups.items():
        said = lambda v: nice(v.get('Notes') or '') if v.get('Notes') else ', '.join(filter(None, [v.get('What it tests'), v.get('Length'), 'step not described further']))
        out += [f'**{", ".join(filter(None, key))}**' if any(key) else '', *(f'{n}. {label(v)}{said(v)}' for n, v in enumerate(those, 1)), '']
    return '\n'.join(out).strip()


GONE = '\0'


def heading(name, sql, values):
    """What stands above a column, when the query calls it `n` or `d`."""
    if name == 'id' or not name.islower() or len(name) > 3 and name != 'count':
        return name
    if all(isinstance(x, int) for x in values):
        return 'How many'
    if m := re.search(rf'"([A-Z][^"]+)"[^"]*?(?i:\s+AS)\s+"?{re.escape(name)}"?(?!\w)', sql):
        return m[1]
    return 'Day' if all(re.fullmatch(r'\d{4}-\d\d-\d\d', str(x)) for x in values) else name


def fill(text, queries, db, records):
    """`text` with every {name} in it replaced by what that query finds in `db`: a value, some names, a list or a table. A record is linked by its ID."""
    got = {}

    def found(name):
        if name not in got:
            names, rows = ask(db, queries[name])
            fit = [i for i, n in enumerate(names) if n.lower() == 'id' or not all(str(r[i] or 'http').startswith('http') for r in rows)][:WIDE + 1]  # addresses are behind the names
            fit = [i for i in fit if names[i].lower() == 'id' or len(rows) == 1 or sum(r[i] is None for r in rows) <= len(rows) / 2] or fit  # a column of blanks says nothing
            names = [heading(n, queries[name], [r[i] for r in rows[:5]]) for i, n in enumerate(names)]
            got[name] = [names[i] for i in fit] or names, [[r[i] for i in fit] or r for r in rows]
        return got[name]

    def linked(names, row):
        """The cells of a row. Its ID, when it has one, becomes the link of the first of the others."""
        at = next((i for i, n in enumerate(names) if n.lower() == 'id'), None)
        cells = [x if len(x) < 160 else x[:159].rsplit(' ', 1)[0] + '…' for x in (nice(x) for x in row)]
        cells = [x for i, x in enumerate(cells) if i != at]
        if at is not None and row[at] in records:
            cells = cells or [re.sub(r'[|\[\]]', ' ', title_of(records[row[at]]))]  # a query for nothing but IDs
            cells[0] = f'[{cells[0]}](#{row[at]})'
        return cells

    def spot(m, alone):
        names, rows = found(m[1])
        if len(rows) == 1 and len(rows[0]) == 1:
            return nice(rows[0][0]) if names[0].lower() != 'id' else (linked(names, rows[0]) or [GONE])[0]
        if not rows:
            return GONE if not alone else 'Nothing saved fits that.'
        heads = [(n[:1].upper() + n[1:]).replace('_', ' ') for n in names if n.lower() != 'id']
        if not alone:
            cells = list(dict.fromkeys(c[0] for r in rows if any(r) and (c := linked(names, r))))
            left = len(cells) - MANY
            return ', '.join(cells[:MANY]) + (f' and {left:,} more' if left > 0 else '')
        more = f'\n\nAnd {len(rows) - TALL:,} more.' if len(rows) > TALL else ''
        at = next((i for i, n in enumerate(names) if n.lower() == 'id'), None)
        if at is not None and (steps := process([x for r in rows if isinstance(x := records.get(r[at]), dict)])):
            return steps
        if m[2] and len(heads) < 4 or len(heads) < 2:
            shown = lambda c: c[0] + (': ' + ', '.join(x for x in c[1:] if x != 'blank') if any(x != 'blank' for x in c[1:]) else '')
            return '\n'.join(f'- {shown(linked(names, r))}' for r in rows[:TALL] if linked(names, r)) + more
        line = lambda l: '| ' + ' | '.join(l) + ' |'
        return '\n'.join([line(heads), line(['---'] * len(heads)), *(line(x[:1].upper() + x[1:] if x == 'blank' else x for x in linked(names, r)) for r in rows[:TALL])]) + more
    out = []
    for line in text.split('\n'):
        quote = re.match(r'(?:\s*>\s?)?', line)[0]
        m = SPOT.fullmatch(line[len(quote):].strip().strip('*-').strip())
        if m and m[1] in queries and not (len(found(m[1])[1]) == 1 and len(found(m[1])[1][0]) == 1):
            said = spot(m, True).split('\n')
            if quote:  # a text to send: it has no use for links into the CRM
                said = [quote + re.sub(r'\[([^\]]*)\]\(#[^)]*\)', r'\1', x) for x in said]
            else:  # a list needs room around it to be one
                said = ['', *said, '']
            out += said
        else:
            line = SPOT.sub(lambda m: spot(m, False) if m[1] in queries else m[0], line)
            out.append(line if GONE not in line else ' '.join(x for x in re.split(r'(?<=[.!?])\s+', line) if GONE not in x))  # a sentence about names that are none
    return re.sub(r'\n{3,}', '\n\n', '\n'.join(out)).strip()


def answer(db, sql, records):
    """({ids of every record that fits, in order}, words for the person) of the assistant's query, on all the records. Raises ValueError."""
    if said := wrong(sql):
        raise ValueError(said)
    names, rows = ask(db, sql)
    at = next((i for i, n in enumerate(names) if n.lower() == 'id'), None)
    ids = list(dict.fromkeys(r[at] for r in rows if r[at] in records)) if at is not None else []
    if at is None:
        names, rows = unnumbered(names, rows)
        if len(rows) == 1 and len(rows[0]) == 1:
            n = rows[0][0]
            return [], f'**{n:,}**, counted over every saved record.' if isinstance(n, int) else table(names, rows)
        whole = [i for i in range(len(names)) if all(type(r[i]) is int for r in rows)]
        adds = len(rows) > 1 and len(whole) == 1 and re.search(r'(?i)\bcount\(\*\)', sql) and not re.search(r'(?is)\b(join|having|with|union)\b|\bselect\b.*\bselect\b', sql)  # one count for each group: together they are all of them
        return [], table(names, rows) + (f'\n\nCounted over every saved record: {sum(r[whole[0]] for r in rows):,} in all.' if adds else '\n\nCounted over every saved record.') if rows else 'No saved record fits that.'
    if not ids:
        return [], 'No saved record fits that.'
    if ranks(names, sql):
        rows = [r for r in rows if r[at] in records]
        return [], table([n for i, n in enumerate(names) if i != at], [[x for i, x in enumerate(r) if i != at] for r in rows], [r[at] for r in rows]) + '\n\nRanked over every saved record.'
    kinds = {records[i]['type'] for i in ids}
    what = lookup.kind_of(kinds.pop(), len(ids)) if len(kinds) == 1 else 'record' if len(ids) == 1 else 'records'
    mixed = lookup.kinds([records[i] for i in ids])
    where = Counter(records[i]['values'].get('Status') for i in ids) if {records[i]['type'] for i in ids} == {'program'} else {}
    said = [f'{where[k]:,} {v}' for k, v in (('Opened', 'open now'), ('Expected', 'expected'), ('Estimated', 'estimated'), ('Closed', 'closed')) if where.get(k)]
    mixed += '' if set(where) <= {'Opened'} else f'. {", ".join(said) if where["Opened"] else "None is open now" + (": " + ", ".join(said) if said else "")}'
    return ids, f'**{len(ids):,} {what}** {"fits" if len(ids) == 1 else "fit"}{mixed if mixed[:1] == "." else ": " + mixed if mixed else ""}.' + (' All of them are listed below.' if len(ids) > 1 else '')
