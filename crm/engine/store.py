"""Where the CRM's records live, and every way they can change.

data/crm.json       written only by the updater: firms, programs, what it changed, what it is unsure about. In git, so public.
private/data/       this app's own copy of data/, which it keeps up to date itself from then on (watch.keep)
private/own.json    written only by this app: what people added, corrected, approved or undid. Never in git.
private/schema.json the fields, choices and kinds of record people added here, on top of crm/schema.json
private/ask.json    conversations with Ask, and what it remembers (ask.py). With sign-in, one for each person: ask-ID.json

The page sees both as one (view). A person's value always wins over the updater's. When the firm's board later says
something else, the page is told, and the person decides. Nothing is ever lost: undo adds a line, it removes none.
"""
import contextlib
import copy
import datetime as dt
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path

import intake
from intake import Refused, TYPES, field_of, fold, name_of, title_of

HERE = Path(__file__).resolve().parents[1]
DATA, PRIVATE = HERE / 'data', HERE / 'private'
PUBLIC, OWN, SOURCES, OPENINGS, FIELDS, ASK, PEOPLE, MINE = 'crm.json', 'own.json', 'sources.json', 'openings.json', 'schema.json', 'ask.json', 'people.json', 'mine.json'
EMPTY = {PUBLIC: {'version': 1, 'records': [], 'activity': [], 'queue': []}, OWN: {'version': 1, 'activity': [], 'queue': [], 'decided': {}}, SOURCES: {'checkedAt': '', 'sources': {}}, OPENINGS: [], PEOPLE: {'version': 1, 'people': []}, FIELDS: {'version': 1, 'changes': []},
         ASK: {'version': 1, 'threads': [], 'memory': []}, MINE: {}}

# Ask sends what it reads to OpenAI. What these letters sign stays out of it: XLSX is the load of the original workbooks.
KEPT_FROM_ASK = set(filter(None, os.environ.get('CRM_KEPT_FROM_ASK', 'XLSX').split(',')))


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')


def load(folder, name):
    """A missing file is an empty one. A damaged file is an error: it is never replaced with an empty one."""
    try:
        return json.loads((folder / name).read_text(encoding='utf-8'))
    except FileNotFoundError:
        return copy.deepcopy(EMPTY[ASK if name.startswith('ask-') else name])


def save(folder, name, value):
    """Whole or not at all."""
    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile('w', dir=folder, prefix='.', suffix='.tmp', delete=False, encoding='utf-8') as out:
        json.dump(value, out, ensure_ascii=False, indent=1)
        out.write('\n')
        out.flush()
        os.fsync(out.fileno())
    os.chmod(out.name, 0o600 if folder.name == 'private' else 0o644)
    os.replace(out.name, folder / name)


@contextlib.contextmanager
def locked(folder):
    """One writer at a time, across programs."""
    import fcntl
    folder.mkdir(parents=True, exist_ok=True)
    with open(folder / '.lock', 'w') as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


def digest(*parts):
    return hashlib.sha256('|'.join(map(str, parts)).encode()).hexdigest()[:16]


def next_id(type_, records, own=False):
    """PRG-0001. What people add here is PRG-A0001, so it never meets a number the updater gives out."""
    t = TYPES[type_]
    head = t['prefix'] + ('A' if own else '')
    last = max((int(m[1]) for r in records if (m := re.fullmatch(re.escape(head) + r'(\d+)', r['id']))), default=0)
    return f'{head}{last + 1:0{t["digits"]}d}'


# ---- What the page sees ----
def view(public, own, sources=None, openings=()):
    records = copy.deepcopy(public['records'])
    by = {r['id']: r for r in records}
    stated = {}  # what a posting says about itself: {(record, field): where it says so}
    for r in records:
        for p in r.get('postings', ()):
            for field, (value, quote, at) in p.pop('facts', {}).items():
                if r['values'].get(field) == value:
                    stated.setdefault((r['id'], field), dict(value=value, url=p['link'], quote=quote, at=at, by='watcher'))
    undone = {x['undoes'] for x in own['activity'] if x.get('undoes') and not x.get('undone')}
    mine, clashes, same, learned = {}, [], {}, []
    for x in own['activity']:  # oldest first
        if x.get('undone'):
            continue
        if x['field'] == '':
            if x.get('values') is not None:
                r = dict(id=x['record'], type=x['type'], values=dict(x['values']))
                twin = intake.twin(r['type'], r['values'], records)
                if twin:  # the updater found it too, later: one record, and what the person wrote fills its blanks
                    # What they wrote stays, too. Only whether it is open follows the board, because that changes by itself.
                    for k, v in r['values'].items():
                        theirs = twin['values'].get(k, '')
                        if k == 'Status' and theirs:
                            continue
                        if theirs and not intake.equal(r['type'], k, v, theirs) and field_of(r['type'], k)['kind'] in ('date', 'list'):
                            found = next((a for a in reversed(public['activity']) if a['record'] == twin['id'] and a['field'] in ('', k)), None)
                            learned.append(dict(found, id=digest(twin['id'], k, theirs), field=k, value=theirs, quote='') if found else {})
                        twin['values'][k] = v
                        mine[twin['id'], k] = dict(x, value=v)
                    r, same[r['id']] = twin, twin['id']
                else:
                    records.append(r)
                by[x['record']] = r
            elif x['record'] in by:  # a record the updater added and a person took out
                records.remove(by.pop(x['record']))
        elif x['record'] in by:
            by[x['record']]['values'][x['field']] = x['value']
            mine[x['record'], x['field']] = x
    for (id_, field), s in stated.items():
        if (id_, field) in mine:
            v = by[id_]['values']
            learned.append(dict(id=digest(id_, field, s['value']), at=s['at'], record=id_, label=f'{v["Firm"]}, {v["Program name"]}', field=field, value=s['value'], source=s['url'], quote=s['quote']))
        elif id_ in by:
            by[id_].setdefault('from', {})[field] = {k: v for k, v in s.items() if k != 'value'}
    for x in [*filter(None, learned), *public['activity']]:  # what the updater learned after a person gave their own answer
        his = mine.get((x['record'], x['field']))
        if his and not his.get('undoes') and x['at'] > his['at']:
            clashes = [c for c in clashes if (c['record'], c['column']) != (x['record'], x['field'])]
            if x['value'] in ('', his['value']):  # it agrees, or says nothing any more
                continue
            clashes.append(dict(id=digest('clash', x['id'], his['id']), kind='change', type=by[x['record']]['type'], record=x['record'], label=x['label'], column=x['field'], old=his['value'], new=x['value'],
                                url=x['source'], quote=x['quote'], why=f'{his["by"].capitalize() if his["by"] == "you" else his["by"]} saved another answer on {his["at"][:10]}. The firm’s board now says this.', by='watcher', state='open', found=x['at']))
    queue = [dict(q, state=own['decided'].get(q['id'], q['state'])) for q in [*public['queue'], *clashes]] + own['queue']
    activity = [dict({k: v for k, v in x.items() if k not in ('values', 'type', 'finds')}, undone=bool(x.get('undone')) or x['id'] in undone) for x in [*public['activity'], *own['activity']]]
    for x in activity:
        x['record'] = same.get(x['record'], x['record'])
    activity.reverse()  # so that of two changes in the same second, the later one still comes first
    activity.sort(key=lambda x: x['at'], reverse=True)
    values = lambda x: by.get(x['record'], {}).get('values', {})
    drops = [dict(at=x['at'], what=x['drop'], firm=values(x).get('Firm', ''), title=values(x).get('Program name', x['label']), link=x['source'], due=values(x).get('Deadline', ''), record=x['record']) for x in activity if x.get('drop') and not x['undone']]
    out = dict(records=records, queue=[q for q in queue if q['state'] == 'open'], activity=activity, drops=drops[:200], openings=list(openings))
    if sources is not None:
        out.update(checkedAt=sources['checkedAt'], sources=[dict(id=k, **{n: s.get(n, '') for n in ('firm', 'url', 'read', 'problem', 'listed', 'unread')}) for k, s in sources['sources'].items()])
    return out


class Store:
    who, id, ask = '', 'me', ASK  # with sign-in: the initials every change is signed with, that person's ID, and that person's own conversations

    def __init__(self, data=DATA, private=PRIVATE, clock=now):
        self.shipped, self.private, self.clock = Path(data), Path(private), clock

    def signed(self, person):
        """The same store, in one person's hands."""
        mine = copy.copy(self)
        mine.who, mine.id, mine.ask = person['by'], person['id'], f'ask-{person["id"]}.json'
        return mine

    @property
    def data(self):
        """The updater's files: this app's own copy once it has one. Both number new records, so the two are never mixed."""
        own = self.private / 'data'
        return own if (own / SOURCES).exists() and load(own, SOURCES).get('own') else self.shipped

    def settle_in(self):
        """From now on this app reads the job boards itself. It goes on from what came with this folder."""
        own = self.private / 'data'
        if self.data != own:
            save(own, PUBLIC, load(self.shipped, PUBLIC))
            first = load(self.shipped, SOURCES)
            for s in first['sources'].values():  # a board that turned another machine away may well answer this one
                for k in ('next', 'refused', 'fails'):
                    s.pop(k, None)
            save(own, SOURCES, {**first, 'own': True})  # last: it says that the copy is whole
        save(own, OPENINGS, load(self.shipped, OPENINGS))  # written by hand, so it always comes from there

    def version(self):
        """Changes whenever something the page shows has. When the boards were last read is not part of it."""
        files = [self.data / PUBLIC, self.data / OPENINGS, self.private / OWN, self.private / FIELDS]
        return digest(*((f.stat().st_mtime_ns, f.stat().st_size) if f.exists() else '' for f in files))

    # ---- What each person starred, and the views they saved
    def mine(self):
        return load(self.private, MINE).get(self.id, {'stars': [], 'views': {}})

    def keep_mine(self, given):
        stars, views = given.get('stars'), given.get('views')
        if not isinstance(stars, list) or not all(isinstance(x, str) for x in stars) or not isinstance(views, dict) or not all(isinstance(v, list) for v in views.values()) or len(json.dumps(given)) > 200_000:
            raise Refused('Your stars and views could not be saved.')
        with locked(self.private):
            save(self.private, MINE, {**load(self.private, MINE), self.id: {'stars': stars, 'views': views}})

    # ---- Fields
    def fields(self):
        """Puts the fields people added back in, when the app starts."""
        for change in load(self.private, FIELDS)['changes']:
            with contextlib.suppress(Refused):  # crm/schema.json has it by now
                intake.alter(change)

    def alter(self, change):
        with locked(self.private):
            saved = load(self.private, FIELDS)
            if intake.alter(change):
                saved['changes'].append(change)
                save(self.private, FIELDS, saved)

    def checked(self):
        return load(self.data, SOURCES)['checkedAt']

    def view(self):
        version = self.version()  # before reading: what changes meanwhile is then fetched again
        return dict(view(load(self.data, PUBLIC), load(self.private, OWN), load(self.data, SOURCES), load(self.data, OPENINGS)), version=version)

    def for_ask(self):
        """What Ask may read, which is what goes to OpenAI: nothing signed with letters in KEPT_FROM_ASK, and no trace of it."""
        own = load(self.private, OWN)
        kept = lambda x: bool(KEPT_FROM_ASK & set(x.get('by', '').split(', ')))
        hidden = [x for x in own['activity'] if kept(x)]
        told = {(x['record'], x['field'], x.get('value')) for x in hidden} | {(x['record'], k, v) for x in hidden for k, v in (x.get('values') or {}).items()}
        ids = {x['id'] for x in hidden}
        blank = lambda x, field, *names: {**x, **{n: '' for n in names if (x.get('record'), x.get(field), x.get(n)) in told}}
        own = {**own, 'activity': [blank(x, 'field', 'old') for x in own['activity'] if not kept(x) and x.get('undoes') not in ids],
               'queue': [blank(q, 'column', 'old', 'told') for q in own['queue'] if not kept(q)]}
        seen, whole = view(load(self.data, PUBLIC), own, load(self.data, SOURCES), load(self.data, OPENINGS)), self.view()
        known = {r['id']: r for r in seen['records']}
        # What people add may point at a firm, school or program by a name that only the workbooks gave.
        titles, all_ = {(r['type'], fold(title_of(r))) for r in seen['records']}, {r['id']: r for r in whole['records']}
        secret = {(r['type'], fold(title_of(r))) for r in whole['records']}
        for x in hidden:
            type_ = x.get('type') or all_.get(x['record'], known.get(x['record'], {})).get('type')
            if type_:
                secret.add((type_, fold((x.get('values') or {x['field']: x['value']}).get(TYPES[type_]['title'], ''))))
        secret -= titles

        def open_(type_, name, value):
            f = field_of(type_, name)
            return '' if value and f and f['kind'] == 'ref' and ((f['to'], fold(value)) in secret or value in all_ and value not in known) else value
        clean = lambda type_, values: {k: open_(type_, k, v) for k, v in values.items()}
        for r in seen['records']:
            r['values'] = clean(r['type'], r['values'])
        for part in ('activity', 'queue', 'drops'):  # lines about a record that is kept back would name it
            seen[part] = [x for x in seen[part] if not x.get('record') or x['record'] in known]
        for x in [*seen['activity'], *seen['queue']]:  # labels and reasons are written with everything in view, so here they are written again
            r = known.get(x.get('record')) or dict(type=x['type'], values=clean(x['type'], x['row']))
            if x.get('row'):
                x['row'] = r['values']
            x['label'] = name_of(r)
            name = x.get('field') or x.get('column')
            x.update({k: open_(r['type'], name, x[k]) for k in ('old', 'told', 'new', 'value') if name and x.get(k)})
        for q in seen['queue']:
            q.pop('firm', None)
            if q.get('by', 'watcher') != 'watcher':
                q['why'] = f'Added by {q["by"]}.'
        for d in seen['drops']:
            d['firm'] = known[d['record']]['values'].get('Firm', '')
        return dict(seen, held=len(hidden))

    @contextlib.contextmanager
    def change(self):
        """(own, what the page sees). Saved only when nothing went wrong."""
        with locked(self.private):
            own = load(self.private, OWN)
            yield own, lambda: view(load(self.data, PUBLIC), own)
            save(self.private, OWN, own)

    # ---- What people do
    def add(self, items, approve=False):
        """Checks every item and puts it in the queue. With approve, the person at the app saves it in the same step."""
        if not isinstance(items, list) or not items or len(items) > 2000 or not all(isinstance(x, dict) for x in items):
            raise Refused('There is nothing to add in that.')
        if self.who:  # signed by whoever is signed in, whatever the message says
            if any(KEPT_FROM_ASK & set(str(x.get('by', '')).split(', ')) for x in items):  # signed again, Ask would read it
                raise Refused('Those records came from the original workbooks, and Ask may not read them. Bring them in on the server itself: crm/MAINTAINING.md says how.')
            items = [{**x, 'by': self.who} for x in items]
        with self.change() as (own, seen):
            said = intake.receive(items, seen()['records'], own['queue'], self.clock())
            if approve:
                self.crossed(own, seen(), said)
            if approve:
                sent = {s: q for q in own['queue'] if q['state'] == 'open' for s in q['sent']}
                for line in sorted(said, key=lambda s: sent.get(s['id'], {}).get('kind') != 'new' or bool(TYPES[sent[s['id']]['type']].get('parent'))):
                    q = sent.get(line['id'])
                    if q and line['result'] in ('added', 'known') and q['state'] == 'open' and not q.get('crossed'):
                        try:
                            line.update(result='saved', record=self.apply(own, seen(), q))
                        except Refused as e:
                            line.update(result='waiting', why=str(e))
        return said

    def crossed(self, own, seen, said):
        """Someone else saved another value while this one was being typed. Neither is lost: a person picks one."""
        added = {line['id']: line for line in said if line['result'] in ('added', 'known')}
        for q in own['queue']:
            line = next((added[s] for s in q['sent'] if s in added), None)
            if not line or q['kind'] != 'change' or q['state'] != 'open':
                continue
            q.pop('crossed', None)
            if q['told'] == q['old']:
                continue
            r = next(r for r in seen['records'] if r['id'] == q['record'])
            if q['column'] == 'Status' and q['told'] == 'Closed' and '' < r['values'].get('Deadline', '') < self.clock()[:10]:
                continue  # the page itself shows a program as closed the day after its deadline
            last = next((x for x in seen['activity'] if x['record'] == q['record'] and x['field'] in (q['column'], '') and not x['undone']), None)
            them = 'The job board check' if last and last['by'] == 'watcher' else last['by'] if last and last['by'] != 'you' else 'Someone'
            q['why'] = f'{them} saved {q["old"] or "a blank"} here while {q["by"]} was typing {q["new"]}.'
            q['crossed'] = True
            line.update(result='waiting', why=q['why'] + ' Pick one in Updates.')

    def decide(self, id_, answer, url=''):
        if answer not in ('approved', 'rejected'):
            raise Refused('Approve it or say no.')
        with self.change() as (own, seen):
            q = next((q for q in seen()['queue'] if q['id'] == id_), None)
            if not q:
                raise Refused('That one was already decided.')
            if url:
                q['url'], wrong = intake.read_link(url)
                if wrong:
                    raise Refused(wrong)
            # Two answers for one field are one decision: saying yes to one says no to the others.
            others = [x['id'] for x in seen()['queue'] if q['kind'] == x['kind'] == 'change' and (x['record'], x['column']) == (q['record'], q['column']) and x['id'] != id_] if answer == 'approved' else []
            record = self.apply(own, seen(), q, [id_, *others]) if answer == 'approved' else ''
            for x in [id_, *others]:
                state = 'applied' if record and x == id_ else 'rejected'
                mine = next((m for m in own['queue'] if m['id'] == x), None)
                if mine:
                    mine.update(state=state, decided=self.clock())
                else:
                    own['decided'][x] = state
        return [dict(id=id_, result='saved' if record else 'rejected', record=record)]

    def apply(self, own, seen, q, finds=()):
        """Turns one queue item into saved values. Returns the record's ID. `finds`: what waits again if this is undone."""
        t, records, today = TYPES[q['type']], seen['records'], self.clock()[:10]
        row = dict(q['row']) if q['kind'] == 'new' else {q['column']: q['new']}
        for name, value in row.items():
            good, wrong = intake.check(q['type'], name, value, today)
            if wrong or good != value:
                raise Refused(f'{name}: {wrong or "it is not written the way it is saved here."}')
            f = field_of(q['type'], name)
            if f['kind'] == 'ref' and value and not any(r['type'] == f['to'] and value in (r['id'], title_of(r)) for r in records):
                raise Refused(f'{value} is not saved yet. Save that {TYPES[f["to"]]["one"]} first.')
            if f['kind'] == 'file' and value and not (self.private / 'files' / value).is_file():
                raise Refused(f'The file {value} did not arrive. Choose it again.')
        source = q.get('url') or row.get(t['link'], '')
        by = q['by'] if q.get('by', 'watcher') != 'watcher' else self.who or 'you'  # a find a person said yes to is that person's
        base = dict(at=self.clock(), by=by, **({'yes': self.who} if self.who and self.who not in by.split(', ') else {}),
                     source=source, quote=q.get('quote', ''), label=q['label'], **({'finds': list(finds)} if finds else {}))
        if q['kind'] == 'new':
            missing = [f['name'] for f in t['fields'] if f.get('need') and not row.get(f['name'])]
            if missing:
                raise Refused(f'It still needs: {", ".join(missing)}.')
            if t.get('needsOneOf') and not any(row.get(n) for n in t['needsOneOf']):
                raise Refused(f'Add one of these: {", ".join(t["needsOneOf"])}.')
            same = intake.twin(q['type'], row, records)
            if same:
                raise Refused(f'{name_of(same)} is saved already.')
            record = next_id(q['type'], [*records, *({'id': x['record']} for x in own['activity'])], own=True)
            own['activity'].append(dict(base, id=digest(record, base['at']), record=record, type=q['type'], field='', old='', value=title_of(dict(type=q['type'], values=row)), values=row))
        else:
            r = next((r for r in records if r['id'] == q['record']), None)
            if not r:
                raise Refused('That record is not saved here any more.')
            if r['values'].get(q['column'], '') != q['old']:
                raise Refused('The saved value changed since. Look again.')
            record = r['id']
            own['activity'].append(dict(base, id=digest(record, q['column'], base['at'], len(own['activity'])), record=record, field=q['column'], old=q['old'], value=q['new']))
        q['state'] = 'applied'
        return record

    def undo(self, id_):
        """Takes back one change, whoever made it. The line stays and is marked."""
        with self.change() as (own, seen):
            rows = seen()['activity']  # newest first
            x = next((x for x in rows if x['id'] == id_), None)
            if not x or x['undone']:
                raise Refused('That was already undone.')
            newer = [y for y in rows if y['record'] == x['record'] and not y['undone'] and y['at'] >= x['at'] and y['id'] != id_ and not y.get('undoes') and (y['field'] == x['field'] or not x['field'])]
            if any(y['at'] > x['at'] or rows.index(y) < rows.index(x) for y in newer):
                raise Refused('Something newer was saved there. Undo that first.')
            mine = next((y for y in own['activity'] if y['id'] == id_), None)
            if mine:
                mine.update(undone=True, **({'undid': self.who} if self.who else {}))
                for find in mine.get('finds', []):  # it waits for an answer again
                    own['decided'].pop(find, None)
                    for q in own['queue']:
                        if q['id'] == find:
                            q['state'] = 'open'
            else:
                own['activity'].append(dict(id=digest('undo', id_, self.clock()), undoes=id_, at=self.clock(), by=self.who or 'you', record=x['record'], label=x['label'], field=x['field'], old=x['value'], value=x['old'], source='', quote=''))
        return [dict(id=id_, result='undone', record=x['record'])]
