"""The saved records as a SQL database (SQLite), so that a list in Ask is worked out by the database and never by the assistant.

It is made twice for a question. The assistant gets one with only what it may read (`records.db`) and writes a query on it. The
CRM then runs that query itself on the other, which holds every record. So whatever fits the query is in the answer, also what
the assistant did not notice or may not see, and none of that is sent anywhere. Both can only be read.
"""
import re
import sqlite3
import time

import lookup
from intake import TYPES

SECONDS, ROWS = 5, 60  # for one query, and shown of one that counts
MOST, LONGEST = 50_000, 10_000_000  # rows of one query, and bytes of one value: tables put together without a join would fill the memory
ALLOWED = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION, sqlite3.SQLITE_RECURSIVE}
MORE = {'program': ('Kind', 'Firm type', 'Sponsors visas')}  # columns worked out from other records, as the lists do
quoted = lambda name: '"' + name.replace('"', '""') + '"'
table_of = lambda type_: TYPES[type_]['many'].replace('-', '_')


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
    work = {'Kind': lambda r: lookup.kind(r['values']), 'Firm type': lambda r: lookup.held(r, 'Firm type', saved), 'Sponsors visas': sponsors}
    out, types = {}, seen['schema']['types'] if 'schema' in seen else TYPES  # what Ask may not see has no table and no column in its copy
    for t in types:
        names = columns(t, types)
        extra = [m for m in MORE.get(t, ()) if m in names]
        out[table_of(t)] = (['id', *names], [[r['id'], *((work[n](r) if n in extra else r['values'].get(n)) or None for n in names)] for r in saved.of[t]])
    names = ('at', 'record', 'field', 'old', 'value')
    out['changes'] = (list(names), [[x.get(n) or None for n in names] for x in seen['activity'] if not x.get('undone')])
    out['openings'] = (['firm', 'on', 'url'], [[x['firm'], x['on'], x.get('url')] for x in seen.get('openings', [])])
    return out


def make(path, tables_):
    """Writes them to a new database at `path`, or in memory."""
    db = sqlite3.connect(path)
    for name, (names, rows) in tables_.items():
        db.execute(f'CREATE TABLE {quoted(name)} ({", ".join(quoted(n) + " TEXT COLLATE NOCASE" for n in names)})')
        db.executemany(f'INSERT INTO {quoted(name)} VALUES ({", ".join("?" * len(names))})', rows)
    db.commit()
    return db


def about(types=TYPES):
    """What the assistant is told of it."""
    return ('- records.db: the same records as a SQL database (SQLite), one table for each kind: ' + ', '.join(table_of(t) for t in types)
            + '. Columns have the names of the fields, so quote them: SELECT id FROM programs WHERE "Status" = \'Opened\'. A blank is NULL, days are text like 2027-01-31, and = and LIKE ignore case. '
            'A field that holds several values, like Location or "Firm type", joins them with "; ", so match it with LIKE. programs also has "Kind" (Internship, Discovery program or Full-time), "Firm type" and "Sponsors visas" (Yes, No or Case by case: the posting\'s own answer, or the firm\'s rule where the posting has none). '
            'changes has at, record, field, old and value; openings has firm, "on" and url')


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
    return sqlite3.connect(f'{path.resolve().as_uri()}?mode=ro', uri=True)


def wrong(sql):
    """Why a query cannot be the answer, before it is run, or ''."""
    bare = re.sub(r"'(?:[^']|'')*'|\"(?:[^\"]|\"\")*\"", ' ', sql)
    return 'It must not have LIMIT or OFFSET: the person gets every record that fits.' if re.search(r'\b(limit|offset)\b', bare, re.I) else ''


def problem(db, given):
    """What the assistant has to mend in its answer, or ''. `db` holds only what it may read, and so does what this says."""
    sql = given['sql'].strip()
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


def table(names, rows):
    """Counts and the like, as the Markdown table Ask can draw."""
    cell = lambda x: 'Blank' if x is None or x == '' else f'{x:,}' if isinstance(x, int) else f'{x:,.1f}' if isinstance(x, float) else re.sub(r'[|\[\]*\s]+', ' ', str(x)).strip()[:120]
    line = lambda l: '| ' + ' | '.join(l) + ' |'
    names = [(n[:1].upper() + n[1:]).replace('_', ' ') for n in names]
    out = [line(map(cell, names)), line(['---'] * len(names)), *(line(map(cell, r)) for r in rows[:ROWS])]
    return '\n'.join(out) + (f'\n\n{len(rows) - ROWS:,} more rows are not shown.' if len(rows) > ROWS else '')


def answer(db, sql, records):
    """({ids of every record that fits, in order}, words for the person) of the assistant's query, on all the records. Raises ValueError."""
    if said := wrong(sql):
        raise ValueError(said)
    names, rows = ask(db, sql)
    at = next((i for i, n in enumerate(names) if n.lower() == 'id'), None)
    ids = list(dict.fromkeys(r[at] for r in rows if r[at] in records)) if at is not None else []
    if at is None:
        if len(rows) == 1 and len(rows[0]) == 1:
            n = rows[0][0]
            return [], f'**{n:,}**, counted over every saved record.' if isinstance(n, int) else table(names, rows)
        return [], table(names, rows) + '\n\nCounted over every saved record.' if rows else 'No saved record fits that.'
    if not ids:
        return [], 'No saved record fits that.'
    kinds = {records[i]['type'] for i in ids}
    what = lookup.kind_of(kinds.pop(), len(ids)) if len(kinds) == 1 else 'record' if len(ids) == 1 else 'records'
    mixed = lookup.kinds([records[i] for i in ids])
    return ids, f'**{len(ids):,} {what}** {"fits" if len(ids) == 1 else "fit"}{": " + mixed if mixed else ""}.' + (' All of them are listed below.' if len(ids) > 1 else '')
