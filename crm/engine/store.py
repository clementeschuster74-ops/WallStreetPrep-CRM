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
import time
from pathlib import Path

import intake
from clean import Clean
from intake import Refused, TYPES, field_of, name_of, title_of

HERE = Path(__file__).resolve().parents[1]
DATA, PRIVATE = HERE / 'data', HERE / 'private'
PUBLIC, OWN, SOURCES, OPENINGS, FIELDS, ASK, PEOPLE, MINE, CAMPUS, PAGES = 'crm.json', 'own.json', 'sources.json', 'openings.json', 'schema.json', 'ask.json', 'people.json', 'mine.json', 'campus.json', 'pages.json'
EMPTY = {PUBLIC: {'version': 1, 'records': [], 'activity': [], 'queue': []}, OWN: {'version': 1, 'activity': [], 'queue': [], 'decided': {}}, SOURCES: {'checkedAt': '', 'sources': {}}, OPENINGS: [], PEOPLE: {'version': 1, 'people': []}, FIELDS: {'version': 1, 'changes': []},
         ASK: {'version': 1, 'threads': []}, MINE: {}, CAMPUS: {'seen': {}, 'read': {}, 'at': ''}, PAGES: {'read': {}, 'at': ''}}

# Ask sends what it reads to OpenAI. What these letters sign stays out of it: XLSX is the load of the original workbooks,
# and GSHT what came from the team's Google Sheets, which no setting opens to it.
KEPT_FROM_ASK = {*filter(None, os.environ.get('CRM_KEPT_FROM_ASK', 'XLSX').split(',')), 'GSHT'}


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')


def load(folder, name):
    """A missing file is an empty one. A damaged file is an error: it is never replaced with an empty one."""
    try:
        return json.loads((folder / name).read_text(encoding='utf-8'))
    except FileNotFoundError:
        return copy.deepcopy(EMPTY[ASK if name.startswith('ask-') else name])


def stamp(path):
    """What tells one writing of a file from the next, without reading it. '' when there is no file."""
    try:
        s = os.stat(path)
    except FileNotFoundError:
        return ''
    return s.st_mtime_ns, s.st_ctime_ns, s.st_ino, s.st_size  # ctime: nobody can put it back, as they can mtime


_glanced = {}
SETTLED = 2_000_000_000  # ns. A file written again this soon can keep its stamp, so what it says is not remembered until then


def glance(folder, name, key):
    """One entry of a file, for what is asked all the time. The file is read again only when it was written again."""
    path = f'{folder}/{name}'
    at, was = stamp(path), _glanced.get((path, key))
    if at and was and was[0] == at:
        return was[1]
    value = load(folder, name).get(key)
    if at and time.time_ns() - at[1] > SETTLED:
        _glanced[path, key] = at, value
    return value


def save(folder, name, value):
    """Whole or not at all."""
    folder.mkdir(parents=True, exist_ok=True)
    out = tempfile.NamedTemporaryFile('w', dir=folder, prefix='.', suffix='.tmp', delete=False, encoding='utf-8')
    try:
        with out:
            out.write(json.dumps(value, ensure_ascii=False, indent=1))  # json.dump writes the same bytes piece by piece, which takes far longer
            out.write('\n')
            out.flush()
            os.fsync(out.fileno())
        os.chmod(out.name, 0o600 if folder.name == 'private' else 0o644)
        os.replace(out.name, folder / name)
    except BaseException:  # half a file is no use, and the updater tries again every minute
        with contextlib.suppress(OSError):
            os.unlink(out.name)
        raise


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


GUESS = 'The posting does not say this in full, a year for example. This is the first day it can mean.'  # why a day was saved that no posting states


def unsure(r):
    """Whether a program's Deadline is only the first day that its posting can mean."""
    day, posts = r['values'].get('Deadline'), r.get('postings', ())
    return bool(day) and not any(p.get('due') == day for p in posts) and any((p.get('maybe') or [''])[0] == day for p in posts)


def renames(merge, own):
    """The lines that made what named one record name the other, when the two became one."""
    return [y for y in own['activity'] if y['field'] and (y.get('with') == merge['id'] or 'with' not in y and (y['at'], y['old'], y['value']) == (merge['at'], merge['old'], merge['value']))]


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
    guessed = {r['id'] for r in records if r['type'] == 'program' and unsure(r)}
    for i in guessed:
        if own['decided'].get(digest('deadline', i, by[i]['values']['Deadline'])) == 'rejected':  # a person said no to that day before
            del by[i]['values']['Deadline']
    undone = {x['undoes'] for x in own['activity'] if x.get('undoes') and not x.get('undone')}
    mine, clashes, same, joined, learned, saved = {}, {}, {}, set(), [], intake.Saved(records)
    against = {}  # {a line of the updater: the clash it makes with a person's answer}
    for x in own['activity']:  # oldest first
        if x.get('undone'):
            continue
        if x['field'] == '':
            if x.get('values') is not None:
                r = dict(id=x['record'], type=x['type'], values=dict(x['values']))
                twin = saved.find(r['type'], r['values'])
                if twin:  # the updater found it too, later: one record, and what the person wrote fills its blanks
                    # What they wrote stays, too. Only whether it is open follows the board, because that changes by itself.
                    for k, v in r['values'].items():
                        theirs = twin['values'].get(k, '')
                        if k == 'Status' and theirs:
                            continue
                        if theirs and not intake.equal(r['type'], k, v, theirs) and field_of(r['type'], k)['kind'] in ('date', 'list') and not (k == 'Deadline' and twin['id'] in guessed):
                            found = next((a for a in reversed(public['activity']) if a['record'] == twin['id'] and a['field'] in ('', k)), None)
                            learned.append(dict(found, id=digest(twin['id'], k, theirs), field=k, value=theirs, quote='') if found else {})
                        twin['values'][k] = v
                        mine[twin['id'], k] = dict(x, value=v)
                    same[r['id']] = twin['id']
                    r = twin
                else:
                    records.append(r)
                by[x['record']] = r
                saved.put(r)
            elif x.get('into') in by and x['record'] in by and by[x['into']] is not by[x['record']]:  # two records of one thing: the other's history, and what only it had, go to the one that stays
                kept, gone = by[x['into']], by[x['record']]
                saved.drop(gone)
                records.remove(gone)
                for k, v in x['fills'].items():
                    kept['values'][k] = kept['values'].get(k) or v
                for i in [i for i, r in by.items() if r is gone]:
                    by[i], same[i] = kept, kept['id']
                    joined.add(i)
                saved.put(kept)
            elif x['record'] in by and not x.get('into'):  # a record the updater added and a person took out
                saved.drop(by[x['record']])
                records.remove(by.pop(x['record']))
        elif x['record'] in by:
            r = by[x['record']]
            if x['field'] == 'Status' and x['by'] == 'WEB' and r.get('postings'):  # the page check closed it, and since then a board lists it: the board knows better, and has a link that works
                up = next((p['link'] for p in r['postings'] if not p.get('closed')), '')
                found = next((a['at'] for a in reversed(public['activity']) if a['record'] == r['id'] and a['field'] in ('', 'Status')), x['at'])
                r.setdefault('from', {})['Status'] = dict(url=up or r['postings'][0]['link'], quote='', at=found, by='watcher')
                if up:
                    r['values']['Application link'], r['from']['Application link'] = up, r['from']['Status']
                continue
            r['values'][x['field']] = x['value']
            saved.put(by[x['record']])
            mine[x['record'], x['field']] = x
    for (id_, field), s in stated.items():
        if id_ not in by or id_ in joined and by[id_]['values'].get(field) != s['value']:  # someone took the record out, or it became part of one that says something else
            continue
        if (id_, field) in mine:
            v = by[id_]['values']
            learned.append(dict(id=digest(id_, field, s['value']), at=s['at'], record=id_, label=f'{v["Firm"]}, {v["Program name"]}', field=field, value=s['value'], source=s['url'], quote=s['quote']))
        else:
            by[id_].setdefault('from', {})[field] = {k: v for k, v in s.items() if k != 'value'}
    for x in [*filter(None, learned), *public['activity']]:  # what the updater learned after a person gave their own answer
        his = mine.get((x['record'], x['field']))
        if his and x['record'] in by and x['record'] not in joined and not his.get('undoes') and x['at'] > his['at']:
            against[x['id']] = digest('clash', x['id'], his['id'])
            if x['field'] == 'Deadline' and x.get('why') == GUESS:  # no answer to what a person read there
                continue
            clashes.pop((x['record'], x['field']), None)
            if x['value'] in ('', his['value']):  # it agrees, or says nothing any more
                continue
            clashes[x['record'], x['field']] = (dict(id=against[x['id']], line=x['id'], kind='change', type=by[x['record']]['type'], record=x['record'], label=x['label'], column=x['field'], old=his['value'], new=x['value'],
                                url=x['source'], quote=x['quote'], why=f'{his["by"].capitalize() if his["by"] == "you" else his["by"]} saved another answer on {his["at"][:10]}. The firm’s board now says this.', by='watcher', state='open', found=x['at']))
    for (id_, field), c in clashes.items():  # the firm's own page changed after that: its newer answer is shown, and taking it back brings the person's again
        if own['decided'].get(c['id']) != 'rejected':
            by[id_]['values'][field] = c['new']
            by[id_].setdefault('from', {})[field] = dict(url=c['url'], quote=c['quote'], at=c['found'], by='watcher')
    # Nobody has to answer the updater. What it could not be sure of lies aside, to be looked at or not.
    aside = [q for q in public['queue'] if own['decided'].get(q['id'], q['state']) == 'open']
    queue = own['queue']
    lines = {x['id'] for x in public['activity']}  # what a posting says about itself has no line of its own: it gets one here, to be taken back by
    shown = [dict(id=c['line'], at=c['found'], by='watcher', record=c['record'], label=c['label'], field=c['column'], old=c['old'], value=c['new'], source=c['url'], quote=c['quote']) for c in clashes.values() if c['line'] not in lines]
    activity = [dict({k: v for k, v in x.items() if k not in ('values', 'type', 'finds', 'with')}, undone=bool(x.get('undone')) or x['id'] in undone or own['decided'].get(against.get(x['id'])) == 'rejected', **({'clash': against[x['id']]} if x['id'] in against else {}))
                for x in [*public['activity'], *shown, *own['activity']]]
    for x in activity:
        if x['record'] in joined:
            x['was'] = x['record']  # the page tells what each of two records that became one had, and from where
        while x['record'] in same:
            x['record'] = same[x['record']]
    activity.reverse()  # so that of two changes in the same second, the later one still comes first
    activity.sort(key=lambda x: x['at'], reverse=True)
    values = lambda x: by.get(x['record'], {}).get('values', {})
    drops = [dict(at=x['at'], what=x['drop'], firm=values(x).get('Firm', ''), title=values(x).get('Program name', x['label']), link=x['source'], due=values(x).get('Deadline', ''), record=x['record']) for x in activity if x.get('drop') and not x['undone']]
    out = dict(records=records, queue=[q for q in queue if q['state'] == 'open'], aside=aside, activity=activity, drops=drops[:200], openings=list(openings), same=same)
    return out if sources is None else {**out, **boards(sources)}


def boards(sources):
    return dict(checkedAt=sources['checkedAt'], sources=[dict(id=k, **{n: s.get(n, '') for n in ('firm', 'url', 'read', 'problem', 'listed', 'unread')}) for k, s in sources['sources'].items()])


class Store:
    who, id, ask = '', 'me', ASK  # with sign-in: the initials every change is signed with, that person's ID, and that person's own conversations

    def __init__(self, data=DATA, private=PRIVATE, clock=now):
        self.shipped, self.private, self.clock = Path(data), Path(private), clock
        self.known = {}  # see held() and folded(). Shared by everyone who is signed in: nothing in it depends on who asks

    def signed(self, person):
        """The same store, in one person's hands."""
        mine = copy.copy(self)
        mine.who, mine.id, mine.ask = person['by'], person['id'], f'ask-{person["id"]}.json'
        return mine

    @property
    def data(self):
        """The updater's files: this app's own copy once it has one. Both number new records, so the two are never mixed."""
        own = self.private / 'data'
        return own if glance(own, SOURCES, 'own') else self.shipped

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
        data = self.data
        return digest(*map(stamp, (data / PUBLIC, data / OPENINGS, self.private / OWN, self.private / FIELDS)))

    # ---- What each person starred, and the views they saved
    def mine(self):
        return load(self.private, MINE).get(self.id, {'stars': [], 'views': {}})

    def keep_mine(self, given):
        """{change: {stars: {ID: true or false}, views: {kind: {name: the view, or null when it is gone}}}}. The rest stays, such as what the same
        person did on another computer. Or {stars, views}, all of them, as a page sends that was opened before this."""
        change = given.get('change')
        part = change if isinstance(change, dict) else given
        stars, views = part.get('stars'), part.get('views')
        good = isinstance(views, dict) and (isinstance(stars, dict) and all(isinstance(on, bool) for on in stars.values()) and all(isinstance(l, dict) and all(v is None or isinstance(v, dict) and v.get('name') == name for name, v in l.items()) for l in views.values())
                                            if part is change else isinstance(stars, list) and all(isinstance(x, str) for x in stars) and all(isinstance(v, list) for v in views.values()))
        with locked(self.private):
            kept = load(self.private, MINE)
            if good and part is change:
                stars, views = self.changed_mine(kept.get(self.id, {'stars': [], 'views': {}}), stars, views)
            if not good or len(json.dumps([stars, views])) > 200_000:
                raise Refused('Your stars and views could not be saved.')
            save(self.private, MINE, {**kept, self.id: {'stars': stars, 'views': views}})

    def changed_mine(self, mine, stars, views):
        had, gone = mine['stars'], {i for i, on in stars.items() if not on}
        same = self.view()['same'] if gone - set(had) else {}  # the star of a record that became part of another shows on that one, and goes with it
        all_ = dict(mine['views'])
        for type_, change in views.items():
            l = all_.get(type_, [])
            names = [v.get('name') for v in l]
            all_[type_] = [change.get(name) or v for name, v in zip(names, l) if name not in change or change[name]] + [v for name, v in change.items() if v and name not in names]
        return [i for i in had if i not in gone and same.get(i, i) not in gone] + [i for i, on in stars.items() if on and i not in had], all_

    # ---- Fields
    def fields(self):
        """Puts the fields people added back in, when the app starts."""
        for change in load(self.private, FIELDS)['changes']:
            with contextlib.suppress(Refused):  # crm/schema.json has it by now
                intake.alter(change)

    def sign(self, x):
        """Signed by whoever is signed in, whatever the message says. Alone on one computer, by whoever it says."""
        if not self.who:
            return x
        if KEPT_FROM_ASK & set(str(x.get('by', '')).split(', ')):  # signed again, Ask would read it
            raise Refused('That came from the original workbooks, and Ask may not read it. Bring it in on the server itself: crm/MAINTAINING.md says how.')
        return {**x, 'by': self.who}

    def alter(self, change):
        change = self.sign(change)
        with locked(self.private):
            saved = load(self.private, FIELDS)
            if intake.alter(change):
                saved['changes'].append(change)
                save(self.private, FIELDS, saved)

    def checked(self):
        return glance(self.data, SOURCES, 'checkedAt')

    # ---- What is kept from one call to the next. Nobody may change anything in what these three return: tests/test_known.py looks after every kind of call.
    def held(self, folder, name):
        """What a file says. It is read every time, whoever wrote it, and only taken apart again when one byte of it is another."""
        path = folder / name
        try:
            raw = path.read_bytes()
        except FileNotFoundError:
            raw = None
        was = self.known.get(path)
        if was and was[0] == raw:
            return was[1]
        value = copy.deepcopy(EMPTY[name]) if raw is None else json.loads(raw.decode('utf-8'))
        self.known[path] = raw, value
        return value

    def folded(self, public, own):
        """view(public, own), kept for as long as both are the very objects held() returned and the schema says the same. Nothing else decides what view() says."""
        schema, was = json.dumps(intake.SCHEMA), self.known.get('page')
        if was and was[0] is public and was[1] is own and was[2] == schema:
            return was[3]
        page = view(public, own)
        self.known['page'] = public, own, schema, page
        return page

    def page(self):
        """What view() says, sooner."""
        version, data = self.version(), self.data  # before reading, as in view()
        page = self.folded(self.held(data, PUBLIC), self.held(self.private, OWN))
        return {**page, 'openings': list(self.held(data, OPENINGS)), **boards(self.held(data, SOURCES)), 'version': version}

    def view(self):
        version = self.version()  # before reading: what changes meanwhile is then fetched again
        return dict(view(load(self.data, PUBLIC), load(self.private, OWN), load(self.data, SOURCES), load(self.data, OPENINGS)), version=version)

    def for_ask(self):
        """What Ask may read: nothing signed with letters in KEPT_FROM_ASK, and nothing that may come from it (clean.py)."""
        public, own, page = load(self.data, PUBLIC), load(self.private, OWN), (load(self.data, SOURCES), load(self.data, OPENINGS))
        kept = lambda x: bool(KEPT_FROM_ASK & set(x.get('by', '').split(', ')))
        held = sum(map(kept, own['activity']))
        if not held and not any(map(kept, own['queue'])):
            return dict(view(public, own, *page), schema=intake.SCHEMA, held=0)
        clean = Clean(public, own, load(self.private, FIELDS)['changes'], kept)
        return dict(clean.finish(view(public, clean.own, *page)), schema=dict(types=clean.types, lists=clean.lists), held=held)

    @contextlib.contextmanager
    def change(self):
        """(own, what the page sees). Saved only when nothing went wrong."""
        with locked(self.private):
            was = self.held(self.private, OWN)
            own = {k: [dict(x) for x in v] if k in ('activity', 'queue') else copy.copy(v) for k, v in was.items()}

            def seen():
                public = self.held(self.data, PUBLIC)
                dates = [x['at'] for x in public['activity']] + [at for r in public['records'] for p in r.get('postings', ()) for *_, at in p.get('facts', {}).values()]
                if own != was:
                    page = view(public, own)
                else:  # nothing is said yet in this call. What the caller writes into is a copy
                    page = self.folded(public, was)
                    page = {**page, 'records': [{**r, 'values': dict(r['values'])} for r in page['records']], 'activity': [dict(x) for x in page['activity']], 'queue': [q for q in own['queue'] if q['state'] == 'open']}
                return {**page, 'aside': [dict(q) for q in page['aside']], 'newest': max(dates, default='')}  # `newest`: when the updater last learned something
            yield own, seen
            save(self.private, OWN, own)

    @staticmethod
    def after(page, x):
        """The page with one more saved line in it, which is what view() would say from the start. None when only view() can tell."""
        records, new = page['records'], x['field'] == ''
        if 'by' not in page:
            page['by'] = {r['id']: r for r in records}
            # Kinds with a record whose name, link or website is the board's newer answer. view() tells twins by the person's answer under it, which is not on the page.
            page['covered'] = {r['type'] for a in page['activity'] if a.get('clash') and not a['undone'] and (r := page['by'].get(a['record'])) and a['field'] in (*TYPES[r['type']]['same'], TYPES[r['type']]['link'], 'Website domain')}
        if x['at'] < page['newest'] or new and x['type'] in page['covered']:  # what the updater learned on a clock that is ahead still wins over this line
            return None
        if new:
            r = page['by'][x['record']] = dict(id=x['record'], type=x['type'], values=dict(x['values']))
            records.append(r)
        else:
            r = page['by'][x['record']]
            if x['field'] == 'Status' and x['by'] == 'WEB' and r.get('postings'):  # there the board may know better
                return None
            r['values'][x['field']] = x['value']
        for (type_, _), saved in page.get('index', {}).items():
            if type_ == r['type']:
                saved.put(r)
        return page

    # ---- What people do
    def add(self, items, approve=False):
        """Checks every item and puts it in the queue. With approve, the person at the app saves it in the same step."""
        if not isinstance(items, list) or not items or len(items) > 2000 or not all(isinstance(x, dict) for x in items):
            raise Refused('There is nothing to add in that.')
        items = [self.sign(x) for x in items]
        with self.change() as (own, seen):
            page = seen()  # worked out once. Each line saved below is then written into it, because working it out again takes far longer
            said = intake.receive(items, page['records'], own['queue'], self.clock())
            if approve:
                self.crossed(own, page, said)
            if approve:
                sent = {s: q for q in own['queue'] if q['state'] == 'open' for s in q['sent']}
                for line in sorted(said, key=lambda s: sent.get(s['id'], {}).get('kind') != 'new' or bool(TYPES[sent[s['id']]['type']].get('parent'))):
                    q = sent.get(line['id'])
                    if q and line['result'] in ('added', 'known') and q['state'] == 'open' and not q.get('crossed'):
                        try:
                            page = page or seen()
                            line.update(result='saved', record=self.apply(own, page, q))
                            page = self.after(page, own['activity'][-1])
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
            page = seen()
            q = next((q for q in (*page['queue'], *page['aside']) if q['id'] == id_), None)
            if not q:
                raise Refused('That one was already decided.')
            if url:
                q['url'], wrong = intake.read_link(url)
                if wrong:
                    raise Refused(wrong)
            # Two answers for one field are one decision: saying yes to one says no to the others.
            others = [x['id'] for x in page['queue'] if q['kind'] == x['kind'] == 'change' and (x['record'], x['column']) == (q['record'], q['column']) and x['id'] != id_] if answer == 'approved' else []
            record = self.apply(own, page, q, [id_, *others]) if answer == 'approved' else ''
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
            if f['kind'] == 'ref' and value and not f.get('open') and not any(r['type'] == f['to'] and value in (r['id'], title_of(r)) for r in records):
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
            kind = q['type'], not finds and bool({'AI', 'CAL'} & set(by.split(', ')))  # near: a person was shown the one that is close, and said it is another
            index = seen.setdefault('index', {})
            if kind not in index:
                index[kind] = intake.Saved((r for r in records if r['type'] == kind[0]), kind[1])
            same = index[kind].find(q['type'], row)
            if same:
                raise Refused(f'{name_of(same)} is saved already.')
            last = seen.setdefault('last', {})  # the number given to the one before, so that only the first looks through them all
            record = last[q['type']] = next_id(q['type'], [{'id': last[q['type']]}] if q['type'] in last else [*records, *({'id': x['record']} for x in own['activity'])], own=True)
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

    def merge(self, keep, drop, by='you', why='', source='', also=None):
        """Two records of one thing become one. The one that stays keeps what it says, and its blanks are filled from the other.
        `also`: more to fill in, like a former name. What names the other one names this one from now on. One undo brings both back."""
        with self.change() as (own, seen):
            page = seen()['records']
            one, two = (next((r for r in page if r['id'] == i), None) for i in (keep, drop))
            if not one or not two or one is two or one['type'] != two['type']:
                raise Refused('Those are not two records of one kind.')
            t, today, now_ = TYPES[one['type']], self.clock()[:10], self.clock()
            fills = {k: v for k, v in {**two['values'], **(also or {})}.items() if v and not one['values'].get(k) and k not in ('Verification', 'Checked on')}  # how the other one was checked says nothing about this one
            for k, v in fills.items():
                good, wrong = intake.check(one['type'], k, v, today)
                if wrong or good != v:
                    raise Refused(f'{k}: {wrong or "it is not written the way it is saved here."}')
            hidden = lambda i: [y['by'] for y in own['activity'] if y['record'] == i and y['field'] == '']
            signed = ', '.join(dict.fromkeys(s for part in (by, *(hidden(drop) if fills else ())) for s in part.split(', ')))  # what came from the workbooks stays marked so
            old, new = title_of(two), title_of(one)
            id_ = digest('merge', keep, drop, now_, len(own['activity']))
            own['activity'].append(dict(id=id_, at=now_, by=signed, source=source, quote='', label=new, record=drop, into=keep, type=one['type'], field='', old=old, value=new, fills=fills, **({'why': why} if why else {})))
            for r in page:  # what names the one that goes, by its number or by its name
                near = not t.get('parent') or r['values'].get(t['parent']) == two['values'].get(t['parent'])  # else a club of that name at another school
                for f in TYPES[r['type']]['fields']:
                    said = r['values'].get(f['name'])
                    if f['kind'] == 'ref' and f['to'] == one['type'] and said and (said == drop or near and said == old != new):
                        own['activity'].append(dict(id=digest(r['id'], f['name'], now_, len(own['activity'])), at=now_, by=by, source='', quote='', label=name_of(r), record=r['id'], field=f['name'], old=said, value=keep if said == drop else new, **{'with': id_}))
        return keep

    def take_out(self, id_, by='you', why='', source=''):
        """A record that stands for nothing of its own goes, such as a firm's general line once each of its postings is saved. One undo brings it back."""
        with self.change() as (own, seen):
            r = next((r for r in seen()['records'] if r['id'] == id_), None)
            if not r:
                raise Refused('That record is not saved.')
            own['activity'].append(dict(id=digest('out', id_, self.clock(), len(own['activity'])), at=self.clock(), by=by, source=source, quote='', label=name_of(r), record=id_, type=r['type'], field='', old=title_of(r), value='', **({'why': why} if why else {})))
        return id_

    def undo(self, ids):
        """Takes back one change by its ID, or a list of them, whoever made them: all, or none when one of them can't be. The lines stay and are marked."""
        ids = [ids] if isinstance(ids, str) else ids
        if not isinstance(ids, list) or not 0 < len(ids) <= 2000 or not all(isinstance(i, str) for i in ids):
            raise Refused('There is nothing to undo in that.')
        done, lines = {}, {}
        with self.change() as (own, seen):
            lines.update((y['id'], y) for y in own['activity'])

            def read():
                """The lines, newest first, where each one is, those of each record, and what the updater said something about."""
                rows, place, of = seen()['activity'], {}, {}
                for n, y in enumerate(rows):
                    place.setdefault(y['id'], n)
                    of.setdefault(y['record'], []).append(n)
                return rows, place, of, {(y['record'], y['field']) for y in rows if y['id'] not in lines}
            rows, place, of, theirs = read()  # worked out once: doing that again for every line takes far longer
            stale = set()  # but whether a line of the updater stands depends on what a person said over it
            for id_ in sorted(set(ids), key=lambda i: place.get(i, -1)):  # the newest first, so nothing newer is in the way of an older one
                x = rows[place[id_]] if id_ in place else None
                if x and any(r == x['record'] and x['field'] in (f, '') for r, f in stale):
                    (rows, place, of, theirs), stale = read(), set()
                    x = rows[place[id_]] if id_ in place else None
                if not x or x['undone']:
                    raise Refused('That was already undone.')
                if x.get('was') and not x.get('into'):
                    raise Refused('That belongs to a record that became part of this one. Undo “Joined with” first.')
                newer = (y for n in of[x['record']] if n < place[id_] for y in [rows[n]] if not (y.get('was') and not y.get('into')) and not y['undone'] and not y.get('undoes') and (y['field'] == x['field'] or not x['field']))
                if not x.get('into') and any(newer):
                    raise Refused('Something newer was saved there. Undo that first.')
                mine = lines.get(id_)
                if mine:
                    for y in (mine, *(renames(mine, own) if mine.get('into') else ())):
                        y.update(undone=True, **({'undid': self.who} if self.who else {}))
                    for find in mine.get('finds', []):  # it waits for an answer again
                        own['decided'].pop(find, None)
                        for q in own['queue']:
                            if q['id'] == find:
                                q['state'] = 'open'
                elif x.get('clash'):  # a person's own answer is under it, and shows again
                    own['decided'][x['clash']] = 'rejected'
                else:
                    own['activity'].append(dict(id=digest('undo', id_, self.clock()), undoes=id_, at=self.clock(), by=self.who or 'you', record=x['record'], label=x['label'], field=x['field'], old=x['value'], value=x['old'], source='', quote=''))
                done[id_], x['undone'] = x['record'], True
                if x.get('into') or mine and not x['field'] and mine['record'] != x['record']:
                    rows, place, of, theirs = read()  # two records again, or one that a person added is gone and what the updater says of it stands by itself
                elif (x['record'], x['field']) in theirs:
                    stale.add((x['record'], x['field']))
        return [dict(id=i, result='undone', record=done[i]) for i in dict.fromkeys(ids)]
