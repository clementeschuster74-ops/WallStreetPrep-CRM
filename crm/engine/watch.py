"""Keeps the firms and programs up to date by itself, from the firms' own job boards. No AI and no key.

    python3 -B crm/engine/watch.py                reads the boards that are due and saves what changed
    python3 -B crm/engine/watch.py --push         the same, then commits data/ and pushes this branch
    python3 -B crm/engine/watch.py --share        puts what the app on this computer read into the repository, and pushes it
    python3 -B crm/engine/watch.py --leads FILE   puts programs found by search in the review queue

While the app is open it does this by itself, without a pause (keep): see `pace` for how often each board is read.

What saves by itself: a program the firm's own board lists, its deadline, its places, and that it closed. Each change
keeps its link, the old value and an undo. A deadline given without a year, or in two ways, saves as the first day it
can mean, and says so. Nothing waits for a person: what was found by search, and a posting that does not say where it is
or whom it is for, lies aside under "Left out" in Updates.

Closed needs the posting to be missing from every full read of a board for at least 20 minutes. A board that suddenly
lists nothing has to do so for 6 hours. A board that cannot be read changes nothing at all.
"""
import argparse
import contextlib
import concurrent.futures
import datetime as dt
import functools
import json
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import boards
import facts
import intake
import workbooks
from intake import fold
from store import DATA, GUESS, HERE, OPENINGS, PUBLIC, SOURCES, Store, digest, load, locked, next_id, now, save

EVERY, HOT, SLOW = 5 * 60, 60, 2.5 * 3600  # seconds between reads of a board: most, one that is about to open, one that said no lately
FINISH = re.compile(r'\b(?:graduating|(?:expected|anticipated|planned) (?:to graduate|graduation)|graduation (?:date|year)|(?:will|to|must|who) graduate|graduate (?:in|by|between)|class of|on track to receive|(?:pursuing|enrolled)\b[^\n]{0,80}?\b(?:degree|bachelor|program|universit|college)\w*)\b(?=([^\n]{0,100}))', re.I)  # what a posting for students says before the year they finish
WORKED = re.compile(r'(?<!0[-–])(?<!0 to )\b(?:[1-9]|one|two|three|four|five|six|seven|eight|nine|ten)\b\+?(?:\s*(?:[-–]|to|or)\s*\w+\+?)?\s+years?\b[^\n.]{0,60}\bexperience\b', re.I)  # what one for people with a job says. A firm's own history is longer
QUIET, AWAY = 30 * 60, 15 * 60  # seconds between reads while nobody has the CRM open, and since a page last asked before that is so
SEEN = {'at': time.monotonic()}  # when a page last asked for news (server.py): it does so every 10 seconds while someone can see it
SHARE, LATELY = 10, 7 * 86400  # no site is kept busy for more than a tenth of the time; how long a no is remembered
WEEK = 7  # days for which a page that will not open any more still counts for more than the list
AGAIN, EMPTY = 20 * 60, 6 * 3600  # seconds before one missing posting is believed, and a whole empty board
BACK_OFF, LONGEST = 3 * 3600, 48 * 3600  # after a no
FINDS, FINDS_AGAIN = 24 * 3600, 3600  # between two looks for what the daily search found, and after a look that failed
GIT = 300  # seconds for one exchange with the repository, or a dead connection would hold up the updater
SHARED = 3 * 3600  # between two shares of what this copy read, on a computer where `git config crm.share true` was set
RETRY, RETRY_LONGEST = 10 * 60, 3600  # after a fault: no internet, or a broken answer
GONE, ODD, LATER = (404, 410), 3, 3600  # answers for a page that is not there, how many of those end the asking, and seconds until a page that failed is asked for again
NO = (401, 403, 429)  # answers that mean: not now, not you
WORKERS, STOP = 10, 480  # boards at once; seconds after which no further board is started
VENDORS = re.compile(r'(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkday(jobs|site)\.com|oraclecloud\.com|tal\.net|adp\.com|ultipro\.com|clearcompany\.com|bamboohr\.com|eightfold\.ai|atsondemand\.com|activehosted\.com)$')


def day_of(at):
    """The day it is in New York at that moment. By the clock the records use (UTC) a deadline would be over at 7 or 8 in the evening before."""
    return dt.datetime.fromisoformat(at).astimezone(ZoneInfo('America/New_York')).date().isoformat()


def seconds(at):
    return dt.datetime.fromisoformat(at).timestamp() if at else 0


# ---- Firms ----
def firms(sources):
    """[{Firm, Firm type, ...}]: the banks in firms.json, by standing, then the firms in boards.json."""
    banks = json.loads((HERE / 'engine/firms.json').read_text(encoding='utf-8'))
    out = {firm: {'Firm': firm, 'Firm type': kind} for kind, names in banks.items() for firm in names}
    for s in [*sources, *boards.followed()]:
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


# ---- How often ----
def about_to_open(public, openings, today):
    """Firms whose program has a page but takes no applications yet, or that announced an opening day around now."""
    near = [(dt.date.fromisoformat(today) + dt.timedelta(n)).isoformat() for n in (-2, 3)]
    return {r['values']['Firm'] for r in public['records'] if r['type'] == 'program' and r['values'].get('Status') == 'Expected'} | {o['firm'] for o in openings if near[0] <= o['on'] <= near[1]}


def pace(src, st, at, hot, away=False):
    """Seconds between two reads of one board. `away`: nobody has the CRM open."""
    if st.get('refused') and seconds(at) - seconds(st['refused']) < LATELY:
        return SLOW
    return max(QUIET if away else HOT if src['firm'] in hot else EVERY, SHARE * st.get('cost', 0))


# ---- Reading ----
def for_students(text, cycle):
    """Whether a page settles that a posting is for students: it names the year they finish, that season's or a later one, and asks for no years at work."""
    return not WORKED.search(text) and any(int(y) >= int(cycle.split()[-1]) for m in FINISH.finditer(text) for y in re.findall(r'\b20\d\d\b', m[1]))


def read(src, seen, sites, at):
    """(rows, problem). Each row is ready to compare: title, link, place, region, cycle, kind, opened, due."""
    client = boards.Client(sites)
    try:
        found = boards.read(src, client)
    except boards.Blocked as e:
        seen['refused'] = at
        return None, str(e)
    except boards.HTTPError as e:
        if e.code in NO:
            seen['refused'] = at
        return None, f'answered with error {e.code}'
    except Exception as e:  # one odd board never stops the others
        return None, str(e) if isinstance(e, boards.feeds.FeedError) else f'could not be read ({type(e).__name__})'
    rows, looked, today, shut, unread = [], seen.setdefault('looked', {}), day_of(at), False, 0
    odd, failed = dict(seen.get('odd', {})), 0  # {page that failed: when}. Asked for after the others and the longest ago first, or one of them could keep the rest unread for good
    regions = dict(seen.get('regions', {}))  # {posting: region} from its page, where the list only says "2 Locations"
    done = f'{today} {facts.EDITION}'
    forms = seen.get('forms', [])  # postings that took no applications yet: their pages are read every time, the others once a day
    jobs = set(seen.get('jobs', []))  # postings whose page is for a full-time job, though the title only says "Summer 2027"
    for n, r in sorted(enumerate(found), key=lambda x: odd.get(x[1]['url'], '')):
        program = boards.program(r['role'], src.get('type') in (None, *boards.BANKS))
        near = not program and src.get('type') in (None, *boards.BANKS) and boards.nearly(r['role'])
        if not program and not near:
            continue
        program, near = program or near, bool(near)
        due, place, page = r['deadline'], r['location'], {}
        if boards.where(place, r['role'])[0] == 'abroad':
            continue
        if (r['url'] in forms or looked.get(r['url']) != done and seconds(at) - seconds(odd.get(r['url'])) >= LATER) and not shut:
            try:
                more = boards.detail(src, r['url'], client)
                place = more.get('place') or place
                if boards.where(place, r['role'])[0] == '' and more.get('country'):
                    place = f'{place}, {more["country"]}'.strip(', ')
                day, words, sure = boards.deadline(more['text'], today)
                due = min(filter(None, [more.get('due') or due, sure and day]), default='')  # when a page gives two, the earlier is safe
                page = dict(page=True, words=words if due and due == day else '', ends=src['provider'] == 'workday' and bool(due) and due == more.get('due') and due != day, maybe=[day, words] if day and not sure and not due else [], form=boards.not_yet(r['role'], more['text']),
                            facts=facts.facts(r['role'], more['text'], more.get('form') or (), boards.where(place, r['role'])[1]))
                if not due:
                    page['past'] = boards.passed(more['text'], today)
                if near and for_students(more['text'], program[0]):  # the title leaves it open, and its page settles it
                    near = False
                (jobs.add if boards.hires(r['role'], more['text']) else jobs.discard)(r['url'])
                looked[r['url']] = done
                odd.pop(r['url'], None)
            except (boards.Blocked, boards.HTTPError) as e:
                odd[r['url']] = at
                failed += 1
                shut = isinstance(e, boards.Blocked) or e.code not in GONE or failed >= ODD  # the site has had enough: the rest are asked for on a later run
                if isinstance(e, boards.Blocked) or e.code in NO:
                    seen['refused'] = at
            except Exception:  # one odd page; the list still counts
                pass
        unread += looked.get(r['url']) != done
        region, places = boards.where(place, r['role'])
        if page and not boards.where(r['location'], r['role'])[0]:
            regions[r['url']] = region
        region = region or regions.get(r['url'], '')
        long = not page and '' < looked.get(r['url'], '')[:10] < (dt.date.fromisoformat(today) - dt.timedelta(days=WEEK)).isoformat()  # its page was read once, and not in the last week
        if r['url'] in jobs:
            program = program[0].replace('Summer', 'Full-time'), 'Full-time analyst'
        rows.append(dict(n=n, title=r['role'], link=r['url'], place=places, region=region, cycle=program[0], kind=program[1], opened=r['posted'], due=due, **({'near': True} if near else {}), **({'long': True} if long else {}), **page))
    rows.sort(key=lambda r: r.pop('n'))  # in the order of the list again
    links = {r['link'] for r in rows}
    seen['looked'] = {k: v for k, v in looked.items() if k in links}
    seen.update(listed=len(found), unread=unread, cost=round(client.cost), forms=[r['link'] for r in rows if (r['form'] if r.get('page') else r['link'] in forms)], jobs=sorted(jobs & links), regions={k: v for k, v in regions.items() if v and k in links}, odd={k: v for k, v in odd.items() if k in links})
    return rows, ''


# ---- Comparing ----
# Every run reads the same few places again. Only the text decides the answer, which is text too, so it is kept.
tidy = functools.lru_cache(4096)(boards.tidy)


def plain_places(public):
    """Places saved before boards.tidy read their wording, or read by a copy that has an older one."""
    for x in (*(p for r in public['records'] if r['type'] == 'program' for p in r['postings']), *(r['values'] for r in public['records'] if r['type'] == 'program'), *(q['row'] for q in public['queue'])):
        for k in ('place', 'Location'):
            if x.get(k):
                x[k] = tidy(x[k])


def gone(p, board, at):
    """A full read of one board without this posting. True once that has lasted 20 minutes. Each board counts for itself."""
    since = p['missing'] if isinstance(p.get('missing'), dict) else {}  # it was one time for all boards before
    p['missing'] = {board: at, **since}
    return seconds(at) - seconds(p['missing'][board]) >= AGAIN


def listed_by(p, board):
    """That board lists it, or no longer counts for it."""
    left = {k: v for k, v in p['missing'].items() if k != board} if isinstance(p.get('missing'), dict) else {}
    p.pop('missing', None)
    if left:
        p['missing'] = left


def one_region(r, region):
    """A US and a UK program of one name are two: each has its own offices and deadline."""
    return not region or r['values'].get('Region', region) == region


class Book:
    """The public records, and the only place the updater changes them."""

    def __init__(self, public, at):
        plain_places(public)
        self.public, self.at, self.today = public, at, day_of(at)
        self.programs = [r for r in public['records'] if r['type'] == 'program']
        self.firm = {r['values']['Firm']: r['id'] for r in public['records'] if r['type'] == 'firm'}
        self.count = {'new': 0, 'changed': 0, 'closed': 0, 'review': 0}

    def note(self, r, field, old, value, source, why='', drop='', quote=''):
        v = r['values']
        self.public['activity'].append(dict(id=digest(r['id'], field, value, self.at), at=self.at, by='watcher', record=r['id'], label=f'{v["Firm"]}, {v["Program name"]}', field=field, old=old, value=value,
                                            source=source, quote=quote, **({'why': why} if why else {}), **({'drop': drop} if drop else {})))

    def place(self, firm, row, src):
        """(program, posting) this row belongs to. Either may be None."""
        own, moved = [r for r in self.programs if r['values']['Firm'] == firm], None
        for r in own:
            for p in r['postings']:
                if p['link'] == row['link']:
                    if r['values']['Cycle'] == row['cycle']:
                        if row.get('page') and not one_region(r, row['region']) and len(r['postings']) > 1 and not row.get('near') and not (row['due'] and row['due'] < self.today) and (row.get('past') or [''])[0] not in p.get('dues', {}).values():
                            moved, was = p, r  # saved before its page said that it is in the other country
                            break
                        if moved:
                            was['postings'].remove(moved)
                        return r, p
                    p.update(closed=p.get('closed') or self.today, src=[])  # the firm put next year's program behind the same link
        r = next((r for r in own if r['values']['Cycle'] == row['cycle'] and one_region(r, row['region']) and fold(r['values']['Program name']) == fold(row['title'])), None)
        # The same posting on the firm's other board has another link, and may word its place differently.
        twin = r and next((p for p in r['postings'] if src not in p['src'] and not p.get('closed') and boards.feeds.same_place(p['place'], row['place'])), None)
        if moved:
            was['postings'].remove(moved)
            if r and not twin:
                r['postings'].append(moved)
        return r, twin or moved

    def take(self, src, rows, first, empty):
        """One board, read in full. `first`: nobody knows when these appeared, so none is called a drop."""
        firm, sid, seen = src['firm'], src['id'], set()
        for row in rows:
            if row['region'] == 'abroad':
                continue
            for r in self.programs if row['kind'] == 'Full-time analyst' else ():  # saved as a summer program before its page was read
                if r['values']['Cycle'] == row['cycle'].replace('Full-time', 'Summer') and any(p['link'] == row['link'] and p.get('title') == row['title'] for p in r['postings']):
                    for field, value in (('Cycle', row['cycle']), ('Program type', row['kind'])):
                        self.note(r, field, r['values'].get(field, ''), value, row['link'], 'Its page describes a full-time job that starts that summer.')
                        r['values'][field] = value
            r, p = self.place(firm, row, sid)
            day, words = row.pop('past', None) or ('', '')
            if day and p and day in p.get('dues', {}).values():  # the last day we saved is over, and the page still gives it
                row.update(due=day, words=words)
            elif day:
                row['facts'] = {**row['facts'], 'Announced last day': (day, words)}
            over = row['due'] and row['due'] < self.today
            if not r and (over or not row['region'] or row.get('near')):
                if not over:
                    self.ask(src, row, 'The title does not say for certain that this is a program for students.' if row.get('near') else 'The board does not say which country this is in.')
                continue
            if not r:
                r = dict(id=next_id('program', self.public['records']), type='program', postings=[], values={'Firm': firm, 'Program name': row['title'], 'Cycle': row['cycle'], 'Region': row['region'], 'Program type': row['kind']})
                self.public['records'].append(r)
                self.programs.append(r)
                r['new'] = '' if first or p else 'opened'
                r['postings'] += [p] if p else []
            if not p:
                p = dict(link=row['link'], place='', opened='', due='', src=[])
                r['postings'].append(p)
            p['src'] = sorted({*p['src'], sid})
            listed_by(p, sid)
            p.pop('closed', None)
            for k in ('place', 'opened'):
                if row[k] and (k != 'place' or row.get('page') or row.get('long') or not p.get('read')):  # what its own page said goes before the list
                    p[k] = row[k] if k != 'opened' or not p[k] else min(p[k], row[k])
            p['place'] = p['place'] or boards.named(row['title'])
            if sid == p['src'][0]:
                p['title'] = row['title']
            # What the posting's own page says goes before the list, and a deadline the page dropped is dropped. Of two boards, the earlier day counts.
            if row.get('page') or row['due'] and not p.get('read'):
                p['dues'] = {k: v for k, v in {**p.get('dues', {}), sid: row['due']}.items() if v and k in p['src']}
                was, p['due'] = p['due'], min(p['dues'].values(), default='')
                if row.get('page'):  # `maybe` is a deadline that leaves something open, `form` says it takes no applications yet
                    p.update(read=p.get('read') or self.today, maybe=row['maybe'], form=row['form'])
                    if p['due'] == row['due']:
                        p.update(words=row['words'], ends=row['ends'])
                elif p['due'] != was:
                    p.update(words='', ends=False)
            if 'facts' in row:  # each with its words, and since when it says so
                was = p.get('facts', {})
                p['facts'] = {f: was[f] if f in was and was[f][0] == value else [value, words, self.at] for f, (value, words) in row['facts'].items()}
            seen.add(id(p))
        if not empty:
            for r in self.programs:
                for p in r['postings']:
                    if sid in p['src'] and id(p) not in seen and r['values']['Firm'] == firm:
                        if gone(p, sid, self.at):
                            p['src'].remove(sid)
                            listed_by(p, sid)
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
        began = r['values'].get('Opened on', '')
        for x in (*r['postings'], r['values']):  # a firm that uses one posting again and again: its first day is from another season
            name = 'Opened on' if x is r['values'] else 'opened'
            if x.get(name) and x[name] < boards.first_day(r['values']['Cycle']):
                x[name] = ''
        r['values'] = {k: v for k, v in r['values'].items() if v}
        def day(p):
            """The last day to apply. Without a sure one, the first day the posting can mean, unless that is most of a year away: then it is over."""
            maybe = (p.get('maybe') or [''])[0]
            return p['due'] or (maybe if self.today <= maybe <= (dt.date.fromisoformat(self.today) + dt.timedelta(270)).isoformat() else '')
        for p in r['postings']:  # an "anticipated" last day closes nothing while the firm still lists the posting
            if not p.get('closed') and p['due'] and p['due'] < self.today and boards.SOFT.search(p.get('words', '')):
                p.setdefault('facts', {})['Announced last day'] = [p['due'], p['words'], self.at]
                p.update(due='', dues={}, words='')
        up = [p for p in r['postings'] if not p.get('closed') and not (p['due'] and p['due'] < self.today)]
        best = min(up, key=lambda p: (day(p) or '9999', p['link'])) if up else None
        last = max(r['postings'], key=lambda p: (p.get('closed', ''), p['due']))
        form = up and all(p.get('form') for p in up) and up[0]['form']
        want = {'Status': 'Expected' if form else 'Opened' if up else 'Closed'}
        if up:
            want.update({'Application link': best['link'], 'Deadline': day(best), 'Location': '; '.join(dict.fromkeys(x for p in up for x in p['place'].split('; ') if x))[:300], 'Opened on': min((p['opened'] for p in up if p['opened']), default='')})
        old, fresh = dict(r['values']), 'new' in r
        drop = r.pop('new', '')
        if len(up) == 1 and fold(up[0].get('title', '')) not in ('', fold(old['Program name'])):
            want['Program name'] = up[0]['title']
        # The link and dates it had stay as they are while one of its offices still has them.
        if up and old.get('Application link') in [p['link'] for p in up]:
            want.pop('Application link')
        if form:  # the day a form to register interest went up is not an opening day
            want.pop('Opened on')
            if old.get('Opened on', self.today) <= self.today:
                r['values'].pop('Opened on', '')
        elif up and old.get('Status') == 'Expected':  # it opened between two looks, whatever day the form is from
            days = [p['opened'] for p in up if p['opened'] >= (dt.date.fromisoformat(self.today) - dt.timedelta(days=7)).isoformat()]
            want.pop('Opened on')
            r['values']['Opened on'] = min(days, default=self.today)
        elif old.get('Opened on'):
            want.pop('Opened on', '')
        if began and not fresh and up and not r['values'].get('Opened on') and not want.get('Opened on'):
            self.note(r, 'Opened on', began, '', best['link'], 'That was the day a form to register interest went up.' if form else 'That day is from an earlier season. The firm uses one posting again and again.')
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
                    said = 'The last day it gave has passed, and the firm still lists it.' if 'Announced last day' in best.get('facts', {}) else 'The posting gives no deadline any more.'
                elif field == 'Deadline' and best.get('ends'):  # some firms' last day is the day before this one
                    said = 'The day the firm’s board takes the posting down. Apply before it.'
                elif field == 'Deadline' and not best['due']:
                    said = GUESS
                quote = form if value == 'Expected' else best['maybe'][1] if field == 'Deadline' and value and not best['due'] else best.get('words', '') if field == 'Deadline' and value else ''
                self.note(r, field, old.get(field, ''), value, source, said, {'Status': '' if form else 'opened again' if old.get('Status') == 'Closed' else 'opened', 'Deadline': 'changed its deadline' if old.get('Deadline') and value else ''}.get(field, ''), quote)
        # What its postings say about themselves, where all that say it agree. Filling a blank is not news; a new answer is.
        for field in facts.FIELDS if any('facts' in p for p in up) else ():
            told = [(*p['facts'][field], p['link']) for p in up if field in p.get('facts', {})]
            was = r['values'].pop(field, '')
            if len({t[0] for t in told}) != 1:
                continue
            r['values'][field] = told[0][0]
            if was and was != told[0][0] and not fresh:
                self.count['changed'] += 1
                self.note(r, field, was, told[0][0], told[0][3], quote=told[0][1])
        if fresh:
            self.count['new'] += 1
            if want.get('Deadline') and not best['due']:
                self.note(r, 'Deadline', '', want['Deadline'], best['link'], GUESS, quote=best['maybe'][1])
            self.note(r, '', '', r['values']['Program name'], r['values'].get('Application link') or last['link'], drop=drop)

    def ask(self, src, row, why, by='watcher', how='job board', quote=''):
        """Not sure enough to save. It lies aside."""
        id_ = digest('ask', row['link'])
        saved = any(p['link'] == row['link'] for r in self.programs for p in r['postings'])
        if saved or any(q['id'] == id_ for q in self.public['queue']):
            return False
        values = {'Firm': src['firm'], 'Program name': row['title'], 'Cycle': row['cycle'], 'Region': row['region'], 'Location': row['place'] or boards.named(row['title']), 'Status': 'Opened', 'Deadline': row['due'], 'Application link': row['link'], 'Program type': row['kind'], 'Opened on': row.get('opened', '')}
        self.public['queue'].append(dict(id=id_, kind='new', type='program', record='', label=f'{src["firm"]}, {row["title"]}', column='', old='', new='', row={k: v for k, v in values.items() if v}, url=row['link'],
                                         quote=quote[:400] or row['title'], why=why, how=how, by=by, state='open', found=self.at))
        self.count['review'] += 1
        return True

    def tidy(self):
        """A question the boards have since answered needs no person."""
        links = {p['link'] for r in self.programs for p in r['postings']}
        self.public['queue'] = [q for q in self.public['queue'] if q['kind'] == 'new' and q['url'] not in links and not (q['row'].get('Deadline') and q['row']['Deadline'] < self.today)]


# ---- One run ----
def run(sources=None, reader=read, data=DATA, at=None, every=None, clock=time.monotonic, sites=None, most=None, away=False):
    """Reads the boards whose turn it is. `every`: seconds between reads, instead of each board's own pace. `most`: boards in one go. `away`: as in pace."""
    at, sources = at or now(), sources if sources is not None else boards.sources()
    with locked(data):
        return _run(sources, reader, data, at, every, clock, sites or boards.Sites(), most, away)


def _run(sources, reader, data, at, every, clock, sites, most, away):
    memory, public = load(data, SOURCES), load(data, PUBLIC)
    state = {s['id']: memory['sources'].get(s['id'], {}) for s in sources}
    before = json.dumps(public, ensure_ascii=False)
    seed(public, sources)
    hot = about_to_open(public, load(data, OPENINGS), day_of(at))
    due = [s for s in sources if seconds(at) >= state[s['id']].get('next', 0) and seconds(at) - seconds(state[s['id']].get('read', '')) >= (pace(s, state[s['id']], at, hot, away) if every is None else every)]
    due = sorted(due, key=lambda s: (s['firm'] not in hot, state[s['id']].get('tried', '')))[:most]  # then whoever has waited longest
    began = clock()

    def one(s):
        try:
            return reader(s, state[s['id']], sites, at) if clock() - began < STOP else None
        except Exception as e:  # one odd board never stops the others
            return None, f'could not be read ({type(e).__name__})'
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
            first, longest = (BACK_OFF, LONGEST) if st.get('refused') == at else (RETRY, RETRY_LONGEST)
            st.update(problem=problem, next=seconds(at) + min(longest, first * 2 ** (st['fails'] - 1)))
            continue
        had = any(src['id'] in p['src'] for r in book.programs for p in r['postings'])
        st['empty'] = (st.get('empty') or at) if had and not rows else ''
        book.take(src, rows, first=not st.get('read'), empty=bool(st['empty']) and seconds(at) - seconds(st['empty']) < EMPTY)
        good += 1
        st.update(read=at, problem='', fails=0, next=0)
    book.settle_all()
    book.tidy()
    if json.dumps(public, ensure_ascii=False) != before:
        save(data, PUBLIC, public)
    memory.update(sources=state, checkedAt=at if good else memory['checkedAt'])
    save(data, SOURCES, memory)
    return dict(at=at, due=len(due), read=good, refused=bad, **book.count, programs=len(book.programs))


def keep(store):
    """For as long as the app runs. A run takes the ten boards that have waited longest, so an opening shows as soon as those are in."""
    sources, sites, since, shared, finds, wrong, wait = [], boards.Sites(), time.monotonic(), time.monotonic(), 0, '', 0
    while True:
        if time.monotonic() - since > 6 * 3600:  # what robots.txt says is looked up again
            sites, since = boards.Sites(), time.monotonic()
        try:
            if not sources:
                store.settle_in()
                workbooks.bring_in(store)
                sources = boards.sources()
            found, wrong, wait = run(sources, data=store.data, sites=sites, most=WORKERS, away=time.monotonic() - SEEN['at'] > AWAY), '', 0
        except Exception as e:  # a full disk, say: the next run may do better. This thread is the only one, so nothing may end it
            if wrong != ascii(e):  # said once, not at every try
                wrong = ascii(e)
                with contextlib.suppress(Exception):  # what is printed goes to a file on that disk
                    print(f'The job boards could not be read, and are tried again: {wrong}', flush=True)
            wait = min(2 * wait or 60, 3600)  # the boards were asked each time, so less often if it stays that way
            time.sleep(wait)
            continue
        if time.time() >= finds:  # the clock on the wall, which goes on while the computer sleeps
            finds = time.time() + FINDS_AGAIN
            with contextlib.suppress(Exception):  # no git, no internet, or a file this version cannot read, which must not stop the updater: next time
                found_there(store)
                finds = time.time() + FINDS
        if time.monotonic() - shared > SHARED:
            shared = time.monotonic()
            with contextlib.suppress(Exception, SystemExit):  # no git, no internet, or a file there that cannot be read: next time
                if git(HERE, 'config', '--type=bool', 'crm.share', ok=True).stdout.strip() == 'true':
                    print(f'What this copy read, for the repository: {share(store)}', flush=True)
        if found['due'] < WORKERS:
            time.sleep(10)


def leads(found, data=DATA, at=None):
    """Programs found by search, for boards that refuse to be read: [{firm, title, place, link, deadline, opened, quote}]."""
    at = at or now()
    with locked(data):
        public, said = load(data, PUBLIC), []
        book = Book(public, at)
        for x in found:
            title, link = str(x.get('title', '')).strip()[:200], str(x.get('link', ''))
            link, wrong = intake.read_link(link)
            program = boards.program(title)
            region, places = boards.where(str(x.get('place', '')), title)
            due, opened = str(x.get('deadline') or ''), str(x.get('opened') or '')
            why = 'its firm is not on the list' if str(x.get('firm')) not in book.firm else wrong or 'not a program we track' if wrong or not program else 'not in the US or UK' if region in ('abroad', '') \
                else 'its deadline is not a date' if due and intake.read_date(due)[0] != due else 'its opening day is not a date' if opened and intake.read_date(opened)[0] != opened else 'its deadline has passed' if due and due < book.today else ''
            row = why or dict(title=title, link=link, place=places, region=region, cycle=program[0], kind=program[1], due=due, opened=opened)
            if not why and any(r['values']['Firm'] == x['firm'] and r['values']['Cycle'] == row['cycle'] and fold(r['values']['Program name']) == fold(title) for r in book.programs):
                why = 'saved already'
            if not why and not book.ask({'firm': x['firm']}, row, 'Found by a web search, because the firm’s board could not be read.', how='search', quote=str(x.get('quote', ''))):
                why = 'known already'
            said.append((title, why or 'left aside'))
        save(data, PUBLIC, public)
    return said


# ---- What another copy read ----
def join(there, data=DATA, at=None):
    """Takes over each posting that another copy's updater saw more recently than this one. Returns how many programs that changed.

    Some boards answer one computer and turn another away. Two copies number their programs differently, so a program is
    found by its postings or its name, and keeps the number it has here. What people added is not in these files."""
    with locked(data):
        public, memory, other, seen = load(data, PUBLIC), load(data, SOURCES), load(there, PUBLIC), load(there, SOURCES)['sources']
        when = lambda sources, id_: sources.get(id_, {}).get('read', '')
        book, new, changed = Book(public, at or now()), {}, set()
        plain_places(other)

        def fresher(firm, *postings):
            """Whether that copy read every board that has the posting at least as late as this one, and one of them later."""
            ids = {i for p in postings for i in p['src']} or {i for i, s in seen.items() if s.get('firm') == firm}
            return all(when(seen, i) >= when(memory['sources'], i) for i in ids) and any(when(seen, i) > when(memory['sources'], i) for i in ids)
        for x in (r for r in other['records'] if r['type'] == 'program' and r['values']['Firm'] in book.firm):
            v = x['values']
            own = [r for r in book.programs if r['values']['Firm'] == v['Firm']]
            open_ = lambda r: {p['link'] for p in r['postings'] if not p.get('closed')}
            links, up = {p['link'] for p in x['postings']}, open_(x)
            same = [r for r in own if r['values']['Cycle'] == v['Cycle']]
            linked, near = [r for r in same if any(p['link'] in links for p in r['postings'])], [r for r in same if one_region(r, v.get('Region'))]
            r = next((r for r in linked if r in near), None) or next((r for r in near if fold(r['values']['Program name']) == fold(v['Program name'])), None) \
                or next((r for r in linked if len(r['postings']) < 2 or not any(p['link'] in {q['link'] for q in r['postings']} and boards.where(p['place'], '')[0] == v.get('Region') for p in x['postings'])), None) \
                or next((r for r in own if open_(r) and open_(r) <= up), None)  # one of the two has since read which season it is
            moved = bool(r) and r['values']['Cycle'] != v['Cycle']
            here = {p['link']: p for p in r['postings']} if r else {}
            for p in x['postings']:  # on two boards, and each copy read another of them last: each board's deadline from whoever read it last
                q, late = here.get(p['link']), [i for i in p['src'] if when(seen, i) > when(memory['sources'], i)]
                if not q or not late or fresher(v['Firm'], p, q):
                    continue
                was = json.dumps(q)
                q['src'] = sorted({*q['src'], *late})
                q['dues'] = {i: day for i, day in {**q.get('dues', {}), **{i: p.get('dues', {}).get(i, '') for i in late}}.items() if day}
                q['due'], before = min(q['dues'].values(), default=''), q['due']
                if q['due'] != before:
                    q.update(words=p.get('words', '') if q['due'] == p['due'] else '', ends=q['due'] == p['due'] and p.get('ends', False))
                if json.dumps(q) != was:
                    changed.add(r['id'])
            apart = set()  # postings that a program of the other country has here: an older copy mixed the two. Each stays there and is brought up to date
            for o in own:
                if o is r or o['values']['Cycle'] != v['Cycle'] or one_region(o, v.get('Region')):
                    continue
                for n, q in enumerate(o['postings']):
                    p = next((p for p in x['postings'] if p['link'] == q['link'] and boards.where(p['place'], '')[0] != v.get('Region')), None)
                    if p:
                        apart.add(p['link'])
                        if p != q and fresher(v['Firm'], p, q):
                            o['postings'][n] = p
                            changed.add(o['id'])
            take = [p for p in x['postings'] if p['link'] not in apart and (moved or p != here.get(p['link'])) and fresher(v['Firm'], p, *filter(None, [here.get(p['link'])]))]
            if not take:
                continue
            if not r:
                r = dict(id=next_id('program', public['records']), type='program', values=dict(v), postings=[])
                public['records'].append(r)
                book.programs.append(r)
                new[x['id']] = r['id']
            for field in ('Cycle', 'Program type'):
                if r['values'].get(field) != v.get(field) and v.get(field):
                    book.note(r, field, r['values'].get(field, ''), v[field], take[0]['link'], 'Its page says so.')
                    r['values'][field] = v[field]
            taken = {p['link'] for p in take}
            r['postings'] = [p for p in r['postings'] if p['link'] not in taken] + take
            for o in own:  # one posting of a program turned out to be another program
                if o is r or o['values']['Cycle'] != v['Cycle'] and r['id'] not in new.values():
                    continue
                if left := [p for p in o['postings'] if p.get('closed') or p['link'] not in taken]:
                    o['postings'] = left
            changed.add(r['id'])
        listed = {(r['values']['Firm'], p['link']) for r in other['records'] if r['type'] == 'program' for p in r['postings']}
        named = {(r['values']['Firm'], r['values']['Cycle'], fold(r['values']['Program name']), i) for r in other['records'] if r['type'] == 'program' for p in r['postings'] for i in p['src']}
        for r in book.programs:  # what that copy never saw on a board it read later is missing there, as in take()
            f = r['values']['Firm']
            for p in r['postings']:
                if not p['src'] or (f, p['link']) in listed or not fresher(f, p) or any(seen[i].get('empty') or (f, r['values']['Cycle'], fold(r['values']['Program name']), i) in named for i in p['src']):
                    continue
                if all([gone(p, i, when(seen, i)) for i in p['src']]):
                    p.pop('missing')
                    p.update(src=[], closed=book.today)
                changed.add(r['id'])
        public['activity'] += [dict(a, record=new[a['record']], id=digest(new[a['record']], a['field'], a['value'], a['at'])) for a in other['activity'] if a['record'] in new]
        public['activity'].sort(key=lambda a: a['at'])
        book.settle_all()
        asked = {q['id'] for q in public['queue']}
        public['queue'] += [q for q in other['queue'] if q['kind'] == 'new' and q['id'] not in asked and q['row'].get('Firm') in book.firm]
        book.tidy()
        for id_, s in seen.items():
            if when(seen, id_) > when(memory['sources'], id_):  # when to try again is each copy's own
                memory['sources'].setdefault(id_, {}).update({k: v for k, v in s.items() if k in ('firm', 'url', 'read', 'listed', 'looked', 'unread', 'forms', 'jobs', 'regions', 'empty')})
        save(data, PUBLIC, public)
        save(data, SOURCES, memory)
    return len(changed)


def found_there(store):
    """Takes over what the daily search found and pushed to the repository, for this CRM's own "Left out" list. Returns the titles that are new here.
    Only its finds, and each goes through the same checks as on the computer that found it: `join` would also bring that copy's programs."""
    origin = git(HERE, 'remote', 'get-url', 'origin').stdout.strip()
    with tempfile.TemporaryDirectory() as folder:
        alone = ('-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=60', '-c', 'credential.interactive=false')  # gives up by itself, and opens no sign-in window
        git(folder, 'clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', *alone, origin, 'repo', wait=120)  # that one file, not the rest
        there = json.loads(git(Path(folder) / 'repo', 'show', f'HEAD:{HERE.name}/data/{PUBLIC}', wait=120).stdout)
    rows = [q['row'] | {'quote': q.get('quote', '')} for q in there['queue'] if q.get('how') == 'search' and q.get('kind') == 'new' and all(isinstance(v, str) for v in q['row'].values())]  # one odd find never keeps the others out
    place = lambda r, said: said if boards.where(said, r.get('Program name', ''))[0] else f"{said}, {r.get('Region', '')}"  # "Remote" names no country
    said = leads([dict(firm=r.get('Firm'), title=r.get('Program name', ''), place=place(r, r.get('Location', '')), link=r.get('Application link', ''), deadline=r.get('Deadline', ''), opened=r.get('Opened on', ''), quote=r['quote']) for r in rows], store.data)
    return [title for title, what in said if what == 'left aside']


def git(where, *a, ok=False, wait=None):
    who = ('-c', 'user.name=Recruiting CRM', '-c', 'user.email=updater@crm.invalid')  # never the name and address of whoever runs it
    return subprocess.run(['git', '-C', str(where), *who, *a], capture_output=True, text=True, check=not ok, timeout=wait, env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'})


def share(store):
    """Puts what this copy's updater read into the repository it came from, and pushes it. Job postings only: nothing that people added.
    It works in a copy of its own, so the files this app runs from stay as they are."""
    origin = git(HERE, 'remote', 'get-url', 'origin').stdout.strip()
    with tempfile.TemporaryDirectory() as folder:
        git(folder, 'clone', '-q', '--depth', '5', origin, 'repo', wait=GIT)
        crm = Path(folder) / 'repo' / HERE.name
        return push(crm) if join(store.data, crm / 'data') else 'nothing new to push'


def push(crm=HERE):
    """Commits data/ alone and pushes the branch it is on. Never to main of the interview prep app."""
    branch, where = git(crm, 'branch', '--show-current').stdout.strip(), git(crm, 'remote', 'get-url', 'origin', ok=True).stdout
    if not branch or branch == 'main' and 'wsp-career-prep' in where:  # that repository is the interview prep app's
        raise SystemExit('Not pushed: the CRM never goes to main there.')
    git(crm, 'add', '--', 'data')
    if git(crm, 'diff', '--cached', '--quiet', '--', 'data', ok=True).returncode == 0:
        return 'nothing new to push'
    git(crm, 'commit', '-m', 'CRM: job boards read', '--', 'data')
    for _ in range(3):
        if git(crm, 'push', '-u', 'origin', f'HEAD:{branch}', ok=True, wait=GIT).returncode == 0:
            return f'pushed to {branch}'
        git(crm, 'pull', '--rebase', 'origin', branch, wait=GIT)
    raise SystemExit('Committed, but the push was refused three times.')


if __name__ == '__main__':
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument('--all', action='store_true', help='read every board, not only those that are due')
    ask.add_argument('--push', action='store_true', help='commit data/ and push this branch')
    ask.add_argument('--leads', metavar='FILE', help='programs found by search, as JSON')
    ask.add_argument('--share', action='store_true', help='put what the app on this computer read into the repository')
    args = ask.parse_args()
    if args.share:
        raise SystemExit(print(share(Store())))
    where = DATA if args.push else Store().data
    if args.leads:
        for title, what in leads(json.load(open(args.leads, encoding='utf-8')), where):
            print(f'{what:<40} {title}')
    else:
        print(json.dumps(run(data=where, every=0 if args.all else None), ensure_ascii=False, indent=1))
    if args.push:
        print(push())
