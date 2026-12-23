"""Keeps the firms and programs up to date by itself, from the firms' own job boards. No AI and no key.

    python3 -B crm/engine/watch.py                reads the boards that are due and saves what changed
    python3 -B crm/engine/watch.py --push         the same, then commits crm/data and pushes this branch (never main)
    python3 -B crm/engine/watch.py --leads FILE   puts programs found by search in the review queue

What saves by itself: a program the firm's own board lists, its deadline, its places, and that it closed. Each change
keeps its link, the old value and an undo. What waits for a person: anything found by search, any posting whose board
does not say where it is, and any deadline the posting gives without a year or gives in two ways.

Closed needs the posting to be missing from a board that was read in full, twice, at least 20 minutes apart. A board
that suddenly lists nothing has to do so three times. A board that cannot be read changes nothing at all.
"""
import argparse
import concurrent.futures
import datetime as dt
import json
import re
import subprocess
import time
from urllib.parse import urlsplit

import boards
import intake
from intake import fold
from store import DATA, HERE, PUBLIC, SOURCES, digest, load, locked, next_id, now, save

EVERY, AGAIN, EMPTY_READS = 2.5 * 3600, 20 * 60, 3  # seconds between reads of a board, before missing is believed
BACK_OFF, LONGEST = 3 * 3600, 48 * 3600
WORKERS, STOP = 10, 480  # boards at once; seconds after which no further board is started
KINDS = {'Bulge Bracket': 'Bulge bracket', 'Elite Boutique': 'Elite boutique', 'Middle Market': 'Middle market bank', 'Regionals': 'Regional bank'}
VENDORS = re.compile(r'(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkday(jobs|site)\.com|oraclecloud\.com|tal\.net|adp\.com|ultipro\.com|clearcompany\.com|bamboohr\.com|eightfold\.ai|atsondemand\.com|activehosted\.com)$')


def seconds(at):
    return dt.datetime.fromisoformat(at).timestamp() if at else 0


# ---- Firms ----
def firms(sources):
    """[{Firm, Firm type, ...}]: the tracker's list (src/data/firms.ts), then the firms in boards.json."""
    text = (boards.ROOT / 'src/data/firms.ts').read_text(encoding='utf-8')
    out = {}
    for label, names in re.findall(r"label: '([^']+)',\s*firms: \[(.*?)\]", text, re.S):
        for a, b in re.findall(r"'([^']+)'|\"([^\"]+)\"", names):
            out[a or b] = {'Firm': a or b, 'Firm type': KINDS[label]}
    for s in sources:
        row = out.setdefault(s['firm'], {'Firm': s['firm'], 'Firm type': s.get('type', '')})
        host = re.sub(r'^www\.', '', urlsplit(s['careers']).hostname or '')
        row.setdefault('Early careers page', s['careers'])
        if not VENDORS.search(host):
            row.setdefault('Website domain', '.'.join(host.split('.')[-2:]))
    return list(out.values())


def seed(public, sources):
    """Every firm has a record. What is there already is only ever filled in, never replaced."""
    have = {r['values']['Firm']: r for r in public['records'] if r['type'] == 'firm'}
    for row in firms(sources):
        r = have.get(row['Firm'])
        if not r:
            r = dict(id=next_id('firm', public['records']), type='firm', values={})
            public['records'].append(r)
        r['values'].update({k: v for k, v in row.items() if v and not r['values'].get(k)})


# ---- Reading ----
def read(src, seen, sites, at):
    """(rows, problem). Each row is ready to compare: title, link, place, region, cycle, kind, opened, due."""
    client = boards.Client(sites)
    try:
        found = boards.read(src, client)
    except boards.Blocked as e:
        return None, str(e)
    except boards.HTTPError as e:
        return None, f'answered with error {e.code}'
    except Exception as e:  # one odd board never stops the others
        return None, str(e) if isinstance(e, boards.feeds.FeedError) else f'could not be read ({type(e).__name__})'
    rows, looked, today, shut, unread = [], seen.setdefault('looked', {}), at[:10], False, 0
    for r in found:
        program = boards.program(r['role'], src.get('type') in (None, *KINDS.values()))
        near = not program and src.get('type') in (None, *KINDS.values()) and boards.nearly(r['role'])
        if not program and not near:
            continue
        program, near = program or near, bool(near)
        due, place, page = r['deadline'], r['location'], {}
        if boards.where(place, r['role'])[0] == 'abroad':
            continue
        if looked.get(r['url']) != today and not shut:
            try:
                more = boards.detail(src, r['url'], client)
                place = more.get('place') or place
                if boards.where(place, r['role'])[0] == '' and more.get('country'):
                    place = f'{place}, {more["country"]}'.strip(', ')
                day, words, sure = boards.deadline(more['text'], today)
                due = min(filter(None, [more.get('due') or due, sure and day]), default='')  # when a page gives two, the earlier is safe
                page = dict(page=True, words=words if due and due == day else '', ends=src['provider'] == 'workday' and due == more.get('due') and due != day, maybe=[day, words] if day and not sure and not due else [], form=boards.not_yet(r['role'], more['text']))
                looked[r['url']] = today
            except (boards.Blocked, boards.HTTPError):  # the site has had enough: the rest are asked for on a later run
                shut = True
            except Exception:  # one odd page; the list still counts
                pass
        unread += looked.get(r['url']) != today
        region, places = boards.where(place, r['role'])
        rows.append(dict(title=r['role'], link=r['url'], place=places, region=region, cycle=program[0], kind=program[1], opened=r['posted'], due=due, **({'near': True} if near else {}), **page))
    links = {r['link'] for r in rows}
    seen['looked'] = {k: v for k, v in looked.items() if k in links}
    seen.update(listed=len(found), unread=unread)
    return rows, ''


# ---- Comparing ----
class Book:
    """The public records, and the only place the updater changes them."""

    def __init__(self, public, at):
        self.public, self.at, self.today = public, at, at[:10]
        self.programs = [r for r in public['records'] if r['type'] == 'program']
        self.firm = {r['values']['Firm']: r['id'] for r in public['records'] if r['type'] == 'firm'}
        self.count = {'new': 0, 'changed': 0, 'closed': 0, 'review': 0}

    def note(self, r, field, old, value, source, why='', drop='', quote=''):
        v = r['values']
        self.public['activity'].append(dict(id=digest(r['id'], field, value, self.at), at=self.at, by='watcher', record=r['id'], label=f'{v["Firm"]}, {v["Program name"]}', field=field, old=old, value=value,
                                            source=source, quote=quote, **({'why': why} if why else {}), **({'drop': drop} if drop else {})))

    def place(self, firm, row, src):
        """(program, posting) this row belongs to. Either may be None."""
        own = [r for r in self.programs if r['values']['Firm'] == firm]
        for r in own:
            for p in r['postings']:
                if p['link'] == row['link']:
                    if r['values']['Cycle'] == row['cycle']:
                        return r, p
                    p.update(closed=p.get('closed') or self.today, src=[])  # the firm put next year's program behind the same link
        r = next((r for r in own if r['values']['Cycle'] == row['cycle'] and fold(r['values']['Program name']) == fold(row['title'])), None)
        # The same posting on the firm's other board has another link, and may word its place differently.
        twin = r and next((p for p in r['postings'] if src not in p['src'] and not p.get('closed') and boards.feeds.same_place(p['place'], row['place'])), None)
        return r, twin or None

    def take(self, src, rows, first, empty):
        """One board, read in full. `first`: nobody knows when these appeared, so none is called a drop."""
        firm, sid, seen = src['firm'], src['id'], set()
        for row in rows:
            if row['region'] == 'abroad':
                continue
            r, p = self.place(firm, row, sid)
            over = row['due'] and row['due'] < self.today
            if not r and (over or not row['region'] or row.get('near')):
                if not over:
                    self.ask(src, row, 'The title does not say for certain that this is a program for students.' if row.get('near') else 'The board does not say which country this is in.')
                continue
            if not r:
                r = dict(id=next_id('program', self.public['records']), type='program', postings=[], values={'Firm': firm, 'Program name': row['title'], 'Cycle': row['cycle'], 'Region': row['region'], 'Program type': row['kind']})
                self.public['records'].append(r)
                self.programs.append(r)
                r['new'] = '' if first else 'opened'
            if not p:
                p = dict(link=row['link'], place='', opened='', due='', src=[])
                r['postings'].append(p)
            p['src'] = sorted({*p['src'], sid})
            for k in ('missing', 'closed'):
                p.pop(k, None)
            for k in ('place', 'opened'):
                if row[k]:
                    p[k] = row[k] if k != 'opened' or not p[k] else min(p[k], row[k])
            if sid == p['src'][0]:
                p['title'] = row['title']
            # What the posting's own page says goes before the list, and a deadline the page dropped is dropped. Of two boards, the earlier day counts.
            if row.get('page') or row['due'] and not p.get('read'):
                p['dues'] = {k: v for k, v in {**p.get('dues', {}), sid: row['due']}.items() if v and k in p['src']}
                was, p['due'] = p['due'], min(p['dues'].values(), default='')
                if row.get('page'):  # `maybe` is a deadline for a person to confirm, `form` says it takes no applications yet
                    p.update(read=p.get('read') or self.today, maybe=row['maybe'], form=row['form'])
                    if p['due'] == row['due']:
                        p.update(words=row['words'], ends=row['ends'])
                elif p['due'] != was:
                    p.update(words='', ends=False)
            seen.add(id(p))
        if not empty:
            for r in self.programs:
                for p in r['postings']:
                    if sid in p['src'] and id(p) not in seen and r['values']['Firm'] == firm:
                        if not p.get('missing'):
                            p['missing'] = self.at
                        elif seconds(self.at) - seconds(p['missing']) >= AGAIN:
                            p['src'].remove(sid)
                            p.pop('missing')
                            p.get('dues', {}).pop(sid, None)
                            p['due'] = min(p['dues'].values()) if p.get('dues') else p['due']
                            if not p['src']:
                                p['closed'] = self.today

    def settle_all(self):
        """Once every board is in, and also when none could be read: a deadline passes all the same."""
        for r in self.programs:
            self.settle(r)

    def settle(self, r):
        """A program's own values, worked out from its postings."""
        up = [p for p in r['postings'] if not p.get('closed') and not (p['due'] and p['due'] < self.today)]
        best = min(up, key=lambda p: (p['due'] or '9999', p['link'])) if up else None
        last = max(r['postings'], key=lambda p: (p.get('closed', ''), p['due']))
        form = up and all(p.get('form') for p in up) and up[0]['form']
        want = {'Status': 'Expected' if form else 'Opened' if up else 'Closed'}
        if up:
            want.update({'Application link': best['link'], 'Deadline': best['due'], 'Location': '; '.join(dict.fromkeys(x for p in up for x in p['place'].split('; ') if x))[:300], 'Opened on': min((p['opened'] for p in up if p['opened']), default='')})
        old, fresh = dict(r['values']), 'new' in r
        drop = r.pop('new', '')
        if len(up) == 1 and fold(up[0].get('title', '')) not in ('', fold(old['Program name'])):
            want['Program name'] = up[0]['title']
        # The link and dates it had stay as they are while one of its offices still has them.
        if up and old.get('Application link') in [p['link'] for p in up]:
            want.pop('Application link')
        if old.get('Opened on'):
            want.pop('Opened on', '')
        for field, value in want.items():
            if old.get(field, '') == value or not value and field != 'Deadline':
                continue
            r['values'][field] = value
            if not value:
                del r['values'][field]
            if fresh:
                continue
            source = (best or last)['link']
            if field == 'Status' and value == 'Closed':
                self.count['closed'] += 1
                self.note(r, field, old['Status'], value, source, f'Applications closed on {last["due"]}.' if not last.get('closed') else 'The firm’s job board no longer lists it.', 'closed')
            else:
                self.count['changed'] += 1
                said = 'The posting takes no applications yet.' if value == 'Expected' else 'The firm’s job board lists it again.' if field == 'Status' and old['Status'] == 'Closed' else 'It takes applications now.' if field == 'Status' else ''
                if field == 'Deadline' and not value:
                    said = 'The posting gives no deadline any more.'
                elif field == 'Deadline' and best.get('ends'):  # some firms' last day is the day before this one
                    said = 'The day the firm’s board takes the posting down. Apply before it.'
                quote = form if value == 'Expected' else best.get('words', '') if field == 'Deadline' and value else ''
                self.note(r, field, old.get(field, ''), value, source, said, {'Status': '' if form else 'opened again' if old.get('Status') == 'Closed' else 'opened', 'Deadline': 'changed its deadline' if old.get('Deadline') and value else ''}.get(field, ''), quote)
        if fresh:
            self.count['new'] += 1
            self.note(r, '', '', r['values']['Program name'], r['values'].get('Application link') or last['link'], drop=drop)

    def ask(self, src, row, why, by='watcher', how='job board', quote=''):
        """A person decides this one."""
        id_ = digest('ask', row['link'])
        saved = any(p['link'] == row['link'] for r in self.programs for p in r['postings'])
        if saved or any(q['id'] == id_ for q in self.public['queue']):
            return False
        values = {'Firm': src['firm'], 'Program name': row['title'], 'Cycle': row['cycle'], 'Region': row['region'], 'Location': row['place'], 'Status': 'Opened', 'Deadline': row['due'], 'Application link': row['link'], 'Program type': row['kind']}
        self.public['queue'].append(dict(id=id_, kind='new', type='program', record='', label=f'{src["firm"]}, {row["title"]}', column='', old='', new='', row={k: v for k, v in values.items() if v}, url=row['link'],
                                         quote=quote[:400] or row['title'], why=why, how=how, by=by, state='open', found=self.at))
        self.count['review'] += 1
        return True

    def tidy(self):
        """A question the boards have since answered needs no person."""
        links = {p['link'] for r in self.programs for p in r['postings']}
        known, kept = {q['id']: q for q in self.public['queue']}, [q for q in self.public['queue'] if q['kind'] == 'new' and q['url'] not in links and not (q['row'].get('Deadline') and q['row']['Deadline'] < self.today)]
        for r in self.programs:
            maybe = [(p['maybe'], p['link']) for p in r['postings'] if p.get('maybe') and not p.get('closed') and p['maybe'][0] >= self.today]
            if r['values'].get('Deadline') or r['values']['Status'] == 'Closed' or not maybe:
                continue
            (day, words), link = min(maybe)
            id_ = digest('deadline', r['id'], day)
            if id_ not in known:
                self.count['review'] += 1
            kept.append(known.get(id_) or dict(id=id_, kind='change', type='program', record=r['id'], label=f'{r["values"]["Firm"]}, {r["values"]["Program name"]}', column='Deadline', old='', new=day, row={}, url=link, quote=words,
                                               why='The posting gives this day, but it is not certain that it is the last day to apply, or of which year.', how='job board', by='watcher', state='open', found=self.at))
        self.public['queue'] = kept


# ---- One run ----
def run(sources=None, reader=read, data=DATA, at=None, every=EVERY, clock=time.monotonic):
    at, sources = at or now(), sources if sources is not None else boards.sources()
    with locked(data):
        return _run(sources, reader, data, at, every, clock)


def _run(sources, reader, data, at, every, clock):
    memory, public = load(data, SOURCES), load(data, PUBLIC)
    state = {s['id']: memory['sources'].get(s['id'], {}) for s in sources}
    before = json.dumps(public, ensure_ascii=False)
    seed(public, sources)
    due = [s for s in sources if seconds(at) >= state[s['id']].get('next', 0) and seconds(at) - seconds(state[s['id']].get('read', '')) >= every]
    due.sort(key=lambda s: state[s['id']].get('tried', ''))  # whoever has waited longest goes first
    sites, began = boards.Sites(), clock()

    def one(s):
        return reader(s, state[s['id']], sites, at) if clock() - began < STOP else None
    with concurrent.futures.ThreadPoolExecutor(WORKERS) as pool:
        got = list(zip(due, pool.map(one, due)))
    book, good, bad = Book(public, at), 0, {}
    for src, result in got:
        st = state[src['id']]
        st.update(firm=src['firm'], url=src['careers'])
        if result is None:  # out of time: next run
            continue
        rows, problem = result
        st['tried'] = at
        if rows is None:
            bad[src['id']] = problem
            st['fails'] = st.get('fails', 0) + 1
            st.update(problem=problem, next=seconds(at) + min(LONGEST, BACK_OFF * 2 ** (st['fails'] - 1)))
            continue
        had = any(src['id'] in p['src'] for r in book.programs for p in r['postings'])
        st['empty'] = st.get('empty', 0) + 1 if had and not rows else 0
        book.take(src, rows, first=not st.get('read'), empty=0 < st['empty'] < EMPTY_READS)
        good += 1
        st.update(read=at, problem='', fails=0, next=0)
    book.settle_all()
    book.tidy()
    if json.dumps(public, ensure_ascii=False) != before:
        save(data, PUBLIC, public)
    memory.update(sources=state, checkedAt=at if good else memory['checkedAt'])
    save(data, SOURCES, memory)
    return dict(at=at, due=len(due), read=good, refused=bad, **book.count, programs=len(book.programs))


def leads(found, data=DATA, at=None):
    """Programs found by search, for boards that refuse to be read: [{firm, title, place, link, deadline, quote}]."""
    at = at or now()
    with locked(data):
        public, said = load(data, PUBLIC), []
        book = Book(public, at)
        for x in found:
            title, link = str(x.get('title', '')).strip()[:200], str(x.get('link', ''))
            link, wrong = intake.read_link(link)
            program = boards.program(title)
            region, places = boards.where(str(x.get('place', '')), title)
            due = str(x.get('deadline') or '')
            why = 'its firm is not on the list' if x.get('firm') not in book.firm else wrong or 'not a program we track' if wrong or not program else 'not in the US or UK' if region in ('abroad', '') \
                else 'its deadline is not a date' if due and intake.read_date(due)[0] != due else 'its deadline has passed' if due and due < at[:10] else ''
            row = why or dict(title=title, link=link, place=places, region=region, cycle=program[0], kind=program[1], due=due)
            if not why and any(r['values']['Firm'] == x['firm'] and r['values']['Cycle'] == row['cycle'] and fold(r['values']['Program name']) == fold(title) for r in book.programs):
                why = 'saved already'
            if not why and not book.ask({'firm': x['firm']}, row, 'Found by a web search, because the firm’s board could not be read. Open the link before you approve it.', how='search', quote=str(x.get('quote', ''))):
                why = 'known already'
            said.append((title, why or 'waiting for review'))
        save(data, PUBLIC, public)
    return said


def push():
    """Commits crm/data alone and pushes the branch it is on. Refuses main."""
    git = lambda *a, ok=False: subprocess.run(['git', '-C', str(HERE.parent), *a], capture_output=True, text=True, check=not ok)
    branch = git('branch', '--show-current').stdout.strip()
    if branch in ('', 'main', 'master'):
        raise SystemExit('Not pushed: the CRM never goes to main.')
    git('add', '--', 'crm/data')
    if git('diff', '--cached', '--quiet', '--', 'crm/data', ok=True).returncode == 0:
        return 'nothing new to push'
    git('commit', '-m', 'CRM: job boards read', '--', 'crm/data')
    for _ in range(3):
        if git('push', '-u', 'origin', f'HEAD:{branch}', ok=True).returncode == 0:
            return f'pushed to {branch}'
        git('pull', '--rebase', 'origin', branch)
    raise SystemExit('Committed, but the push was refused three times.')


if __name__ == '__main__':
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument('--all', action='store_true', help='read every board, not only those that are due')
    ask.add_argument('--push', action='store_true', help='commit crm/data and push this branch')
    ask.add_argument('--leads', metavar='FILE', help='programs found by search, as JSON')
    args = ask.parse_args()
    if args.leads:
        for title, what in leads(json.load(open(args.leads, encoding='utf-8'))):
            print(f'{what:<40} {title}')
    else:
        print(json.dumps(run(every=0 if args.all else EVERY), ensure_ascii=False, indent=1))
    if args.push:
        print(push())
