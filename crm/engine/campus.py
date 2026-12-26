"""Reads the universities' own event calendars once a day and adds the finance events. No AI and no key.

    python3 -B crm/engine/campus.py          reads the calendars that were not read today
    python3 -B crm/engine/campus.py --all    reads every calendar now
    python3 -B crm/engine/campus.py --try    shows what it would add, and saves nothing

While the app is open it does this by itself (keep). campus.json lists the calendars: a school, a site, and its kind.
Career offices on uConnect show what they have in Handshake, so an event a firm posts there comes in the same day.

What it adds: career fairs that business students can go to, and events about finance or by a firm that is saved here.
It adds an event once. One that a person took out stays out, and one that its school moves to another day is moved here.
What it cannot see: clubs' own sites, and anything that asks for a sign-in. A calendar that says no is left alone.
"""
import argparse
import concurrent.futures
import contextlib
import datetime as dt
import hashlib
import html
import json
import re
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, unquote, urlsplit
from zoneinfo import ZoneInfo

import boards
import feeds
import intake
from intake import fold
from store import CAMPUS, Store, load, now, save

LIST = Path(__file__).with_name('campus.json')
DAY, WORKERS, PAGES, FIRST, MOST, FAR, AHEAD, BY = 20 * 3600, 12, 3, 8, 60, 150, 370, 'CAL'  # PAGES: of a career office's feed each day, and FIRST: the first time. MOST: pages of a whole calendar, and FAR: its days
AGAIN, PAUSE = 3600, .05
ASK = ('investment banking', 'private equity', 'career fair', 'finance career', 'stock pitch', 'trading competition')

MONEY = re.compile(r'investment bank|private equity|hedge fund|venture capital|sales (?:and|&|\+) trading|(?:asset|wealth|investment) management|capital markets|equity research|stock pitch|wall street|'
                   r'trading (?:competition|game|challenge|firm)|quant(?:itative)? (?:finance|trad|research)|private credit|investment (?:competition|conference|club|firm)|financial services|\bfinance\b|\bIB\b|\bPE/VC\b|m&a\b', re.I)
SURE = re.compile(r'investment bank|private equity|hedge fund|sales (?:and|&) trading|stock pitch|equity research|quantitative trading|private credit', re.I)
WORK = re.compile(r'career|recruit|intern|info(?:rmation)? ?session|coffee chat|network|panel|trek|site visit|competition|challenge|conference|symposium|summit|fair\b|expo\b|resume|interview|spotlight|office hours|'
                  r'analyst|insight|breaking into|meet |employer|presents|program|webinar|club|workshop|industry', re.I)
FAIR = re.compile(r'\b(?:career|internship|job|employer|industry|business|recruiting)\b.*\b(?:fair|expo|showcase)\b|\bcareer (?:days?|night)\b', re.I)
OTHER = re.compile(r'engineer|\bstem\b|\btech|nurs|health|medic|teach|educat|school district|hospitality|\blaws?\b|legal|govern|non-?profit|public (?:service|interest|sector)|sustainab|environment|scienc|architect|construct|museum|social work|'
                   r'communicat|media|agricultur|\bag\b|part-time|on-campus|student employment|graduate (?:school|program)|veteran|\barts?\b|design|music|theat|sport|summer camp|computing|cyber|data|biotech|pharma|chemi|account|\btax\b|audit|supply chain|retail|hotel|real property|consulting|\btrades?\b|insurance|cultural|climate|start-?up|criminal|aviation', re.I)
NOT = re.compile(r'\bMBA|master.?s|\bM[SF]F?in\b|ph\.?d|doctoral|graduate students? only|alumni (?:only|reunion)|law students?|financial aid|financial literacy|personal finance|financial wellness|seminar|colloquium|lecture|dissertation|faculty|'
                 r'employer registration|for employers|recruiter registration|register to recruit|\bprep\b|prepar|how to (?:work|navigate|make)|cancel+ed|postponed|high school|k-12|\bpre-?college|campus finance|finance committee|finance office|board of|budget|\bMS\b|maximiz|\btips\b|ready week|study hall|\bcram\b|drop-in|coaching|\bq ?& ?a\b|get ready|succeed at|portfolio|reverse career|pop-up|kick-?off|volunteer|study abroad|\bvs\.?\b|basketball|tennis|lacrosse|soccer|baseball|softball|volleyball|football|hockey|\bgolf|wrestling|rugby|swimming|track and field|invitational|championship|orchestra|concert|blood drive|headshot|master of|wealth management major|research workshop|book talk|exhibit|gallery|\btenure|\bRPT\b|\bfaculty', re.I)
KINDS = (('Stock pitch competition', r'(?:stock|investment|equity|deal) pitch'), ('Case competition', r'case comp|case challenge|trading comp|trading challenge|investment comp'), ('Trek', r'\btreks?\b|site visit|career trip'),
         ('Career fair', FAIR.pattern), ('Resume drop', r'resume (?:drop|collection)'), ('Coffee chat', r'coffee chat'), ('Firm interview day', r'interview (?:day|schedule)|on-campus interview'),
         ('Info session', r'info(?:rmation)?(?:al)? ?session|spotlight|office hours|presents|meet (?:the|with)|presentation'), ('Conference', r'conference|summit|symposium|forum'))
PLAIN = set('a an and the of for at in on to with all majors major undergraduate undergrad business finance financial accounting accountancy liberal arts career careers internship internships intern job jobs fair fairs expo exposition showcase night day days week co op '
            'spring fall winter summer annual st nd rd th virtual person online campus wide university college school schools student students employer employers industry networking connection diversity inclusion inclusive community info information '
            'january february march april may june july august september october november december jan feb mar apr jun jul aug sep oct nov dec part full time'.split())
LETTERS = {'PJT', 'KKR', 'TPG', 'UBS', 'CVC', 'EQT', 'DRW', 'RBC', 'BMO', 'TCW', 'AQR', 'PwC', 'EY', 'BCG', 'BDO', 'RSM', 'FTI'}
VAGUE = {'american', 'national', 'northern', 'pacific', 'the citadel', 'first capital', 'columbia', 'cambridge', 'fidelity', 'principal', 'barings', 'first reserve', 'point72 academy', 'huntington', 'accel', 'citizens', 'stripes', 'insight', 'general', 'advent', 'summit', 'harvest', 'vista', 'bridge', 'point', 'stephens', 'baird', 'apollo', 'ares', 'atlas', 'siris', 'onex', 'kelso', 'argosy', 'harmony', 'frontier', 'pear vc', 'squarepoint', 'stout', 'huron', 'andersen', 'province', 'secretariat', 'ryan', 'weaver', 'accordion', 'crowe', 'kearney', 'anchin', 'aprio', 'wipfli'}
ZONES = {'ET': 'America/New_York', 'CT': 'America/Chicago', 'MT': 'America/Denver', 'PT': 'America/Los_Angeles'}
STATES = {'ET': 'Connecticut Delaware District-of-Columbia Georgia Maine Maryland Massachusetts New-Hampshire New-Jersey New-York North-Carolina Ohio Pennsylvania Rhode-Island South-Carolina Vermont Virginia West-Virginia',
          'CT': 'Alabama Arkansas Illinois Iowa Louisiana Minnesota Mississippi Missouri Oklahoma Wisconsin', 'MT': 'Colorado Montana New-Mexico Utah Wyoming', 'PT': 'California Washington'}
ZONE_OF = {s.replace('-', ' '): z for z, l in STATES.items() for s in l.split()}
words = lambda markup: ' '.join(html.unescape(re.sub(r'<[^>]+>', ' ', re.sub(r'(?is)<(script|style).*?</\1>', ' ', html.unescape(markup or '')))).encode('utf-8', 'ignore').decode().split())  # half an emoji cannot be saved


# ---- The calendars. Each gives (key, title, day, last day, time, link, text, who runs it) ----
def text_of(client, url):
    return client.raw(url)[:3_000_000].decode('utf-8', 'replace')


def uconnect(src, client, first):
    for n in range(1, (FIRST if first else PAGES) + 1):
        try:
            page = text_of(client, f'https://{src["host"]}/events/feed/' + (f'?paged={n}' if n > 1 else ''))
        except HTTPError as e:
            if n > 1 and e.code == 404:  # past the last page
                return
            raise
        items = re.findall(r'(?s)<item>(.*?)</item>', page)
        for x in items:
            got = lambda tag: (m := re.search(rf'(?s)<{tag}>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</{tag}>', x)) and m[1].strip() or ''
            link, made = got('link'), re.search(r'#Event:(\d+)', got('dc:creator'))
            day = re.search(r'/events/(20\d\d)/(\d\d)/(\d\d)/', link)
            if day:
                yield (f'hs{made[1]}' if made else '/' + urlsplit(link).path.strip('/').rsplit('/', 1)[-1]), words(got('title')), '-'.join(day.groups()), '', '', link, words(got('content:encoded') or got('description')), ''
        if len(items) < 10:
            return


def clock_of(a, b=None):
    """'5:30 PM ET' from two moments with their zone, or '' when the zone is not one of ours."""
    name = next((k for k, z in ZONES.items() if a.astimezone(ZoneInfo(z)).utcoffset() == a.utcoffset()), '')
    say = lambda t: t.strftime('%-I:%M %p').replace(':00', '')
    return f'{say(a)}{" to " + say(b) if b and b.date() == a.date() and b > a else ""} {name}' if name else ''


ODD = KeyError, TypeError, ValueError, AttributeError, IndexError  # one event written oddly is left out, and the rest of its calendar is read


def localist(src, client, first):
    """The whole list, page by page: robots.txt keeps programs out of its search. 100 to a page is the most Localist gives, and with 50 a big school can run out of time."""
    for n in range(1, MOST + 1):
        found = client.json(f'https://{src["host"]}/api/2/events?days={FAR}&pp=100&page={n}')
        for x in found.get('events', []):
            with contextlib.suppress(*ODD):
                e = x['event']
                when = [i['event_instance'] for i in e.get('event_instances', [])]
                if not when or e.get('status') not in (None, 'live'):
                    continue
                a = dt.datetime.fromisoformat(when[0]['start'])
                b = dt.datetime.fromisoformat(when[0]['end']) if when[0].get('end') else None
                yield str(e['id']), words(e['title']), a.date().isoformat(), b.date().isoformat() if b else '', '' if when[0].get('all_day') else clock_of(a, b), e['localist_url'], words(e.get('description_text') or e.get('description')), \
                    ', '.join(d['name'] for d in (e.get('filters') or {}).get('departments', [])[:1])
        if n >= (found.get('page') or {}).get('total', 1):
            return


def livewhale(src, client, first):
    for q in ASK:
        found = client.json(f'https://{src["host"]}/live/json/events/search/{quote(q)}/max/50')
        for e in found if isinstance(found, list) else found.get('data', []):
            with contextlib.suppress(*ODD):
                if e.get('is_canceled') or not e.get('date_iso'):
                    continue
                a, b = dt.datetime.fromisoformat(e['date_iso']), e.get('date2_iso') and dt.datetime.fromisoformat(e['date2_iso'])
                yield str(e['id']), words(e['title']), a.date().isoformat(), b.date().isoformat() if b else '', '' if e.get('is_all_day') else clock_of(a, b or None), e['url'], words(e.get('description') or e.get('summary')), ''


STORE = 'static-prod-us-east-1.campusgroups.com'  # where CampusGroups keeps the calendar files that its schools' own addresses lead to


def campusgroups(src, client, first):
    """One file with everything the school's groups have put up for anyone to see. Its hours are in UTC."""
    client.sites.turn(f'https://{src["host"]}/ical/{src["file"]}')  # the school's own site has to allow it as well
    zone, client.most = ZoneInfo(ZONES[src.get('zone', 'ET')]), 12_000_000  # Yale's file is 6 MB
    page = client.raw(f'https://{STORE}/ical/{src["file"]}').decode('utf-8', 'replace')
    clean = lambda t: words(re.sub(r'\\([,;\\])', r'\1', t.replace('\\n', ' ')))
    for x in re.findall(r'(?s)BEGIN:VEVENT(.*?)END:VEVENT', re.sub(r'\r?\n[ \t]', '', page)):
        with contextlib.suppress(*ODD):
            got = lambda k: (m := re.search(rf'(?m)^{k}(?:;[^:\r\n]*)?:(.*?)\r?$', x)) and m[1].strip() or ''
            if got('STATUS') == 'CANCELLED':
                continue

            def when(t):
                return dt.datetime.strptime(t, '%Y%m%dT%H%M%SZ').replace(tzinfo=dt.timezone.utc).astimezone(zone) if 'T' in t else dt.datetime.strptime(t, '%Y%m%d')
            a, whole = when(got('DTSTART')), 'T' not in got('DTSTART')
            b = when(got('DTEND')) if got('DTEND') else None
            if whole and b:
                b -= dt.timedelta(1)  # a file of this kind gives the day after the last one
            if m := re.search(r'[?&]id=(\d+)', got('URL')):
                yield m[1], clean(got('SUMMARY')), a.date().isoformat(), b.date().isoformat() if b else '', '' if whole else clock_of(a, b), got('URL'), clean(got('DESCRIPTION')), \
                    (o := re.search(r'(?m)^ORGANIZER;CN="([^"]+)"', x)) and clean(o[1]) or ''


KIND = {'uconnect': uconnect, 'localist': localist, 'livewhale': livewhale, 'campusgroups': campusgroups}


# ---- Which events belong here ----
def callings(names):
    """[(what a title may call it, the saved name)], longest first. "Truist" is Truist Securities. Everyday words and short letters name nobody."""
    out = {n: n for n in names}
    for n in names:
        short = re.sub(r' (?:Securities|Capital Markets|Investment Bank(?:ing)?)$', '', n)
        out.setdefault(short, n)
        if n.split()[0] in LETTERS:
            out.setdefault(n.split()[0], n)  # "PJT" is PJT Partners
    return sorted(((k, n) for k, n in out.items() if k.lower() not in VAGUE and (len(k) > 3 or k in LETTERS)), key=lambda x: -len(x[0]))


def firm_in(title, firms):
    title = title.replace('The Citadel', '')  # a college
    return next((n for k, n in firms if k in title and re.search(rf'(?<![\w&]){re.escape(k)}(?![\w&])', title)), '')


def own_fair(title, school, host):
    """A fair of the school's own that takes business students: its name says nothing else."""
    if OTHER.search(title) and not re.search(r'business|financ|all[- ]majors|liberal arts', title, re.I) or re.search(r'[-–:] *(?:engineer|stem|tech)', title, re.I):
        return False
    said = re.findall(r"[a-z]+", re.sub(r"['’]s\b|\b(?:sp|fa|wi|su)(?=\d\d\b)|\(up\)", '', title.lower()))  # "SP27 (UP)" is spring at University Park
    names = {*re.findall('[a-z]+', school.lower()), host.split('.')[-2]}
    left = [w for w in said if w not in PLAIN and w not in names]
    mine = bool(names & (set(said) - PLAIN))
    return not left or len(left) == 1 and (mine or bool(re.search(r'(?:spring|fall|winter)(?: 20\d\d)? (?:career|internship)', title, re.I)) and not re.search(r'university|college', title, re.I))


def belongs(title, text, firm, school='', host='x.x'):
    if NOT.search(title) or not title:
        return False
    title = re.sub(r'\b(?:Virginia|Georgia|Texas|Louisiana|Michigan|Tennessee|Arkansas|Montana|Indiana) Tech\b', '', title)  # schools, not the trade
    if FAIR.search(title):
        return own_fair(title, school, host)
    if OTHER.search(title) and not SURE.search(title):
        return False
    if firm:
        return True
    return bool(MONEY.search(title) and WORK.search(title) or SURE.search(text) and re.search(r'career|recruit|info(?:rmation)? ?session|coffee chat|network|trek|competition|analyst|breaking into', title, re.I) and len(set(m.lower() for m in MONEY.findall(text))) > 1)


ANYONE = r'(?:open to|for) (?:all )?(?:undergraduates?|(?:undergraduate |college )?students) (?:at|from|in) (?:any|all) (?:u\.?s\.? )?(?:colleges?|universit(?:y|ies)|schools?)\b|\bundergraduates? (?:students? )?(?:nationwide|worldwide)|at any university\b'


def values(school, state, got, firm):
    key, title, day, last, at, link, text, runs = got
    kind = next((k for k, p in KINDS if re.search(p, title, re.I)), 'Info session' if firm else 'Other')
    online = re.search(r'\bvirtual|\bonline\b|\bzoom\b', title + ' ' + text[:600], re.I)
    if re.search(r'deadline', title, re.I):
        kind = 'Other'
    out = {'Event': title[:200], 'School': school, 'Type': kind, 'Date': day, 'Ends': last if last > day else '', 'Time': at, 'Organizer': runs, 'Event page': link, 'Firm': firm,
           'Who may attend': 'Students at any college' if re.search(ANYONE, text, re.I) else 'Open to all students' if re.search(r'open to all (?:students|majors|undergrad)', text, re.I) else '', 'Status': 'Scheduled', 'Notes': 'Online.' if online else ''}
    return {k: v for k, v in out.items() if v}


def more(src, client, state, got):
    """A career office's feed gives the day alone. The event's own page has the hours, and a last day when there is one."""
    with contextlib.suppress(Exception):  # the day is enough
        page = words(text_of(client, got[5]))
        m = re.search(r'Time: (\d{1,2}(?::\d\d)?) ?([ap]m) ?(?:-|–|to) ?(\d{1,2}(?::\d\d)?) ?([ap]m)', page, re.I)
        if m and m[1] + m[2] != m[3] + m[4]:
            zone = ZONE_OF.get(state, '')
            return (*got[:4], f'{m[1]} {m[2].upper()} to {m[3]} {m[4].upper()}{" " + zone if zone else ""}', *got[5:])
    return got


def tidy(title):
    """Without the day at its end: the record has that."""
    title = re.sub(r'[\u200b-\u200f\ufeff]', '', title)
    title = re.sub(r'^Register here: *| *\(info for students\)$', '', title, flags=re.I)
    return re.sub(r'\s*[|(–—-]\s*(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(?:, 20\d\d)?|\d{1,2}/\d{1,2}(?:/\d\d(?:\d\d)?)?)\)?\s*$', '', ' '.join(title.split())).strip()


EVERY = set('info information informational session sessions coffee chat chats panel night event virtual online with'.split())


def alike(a, b, firms=('', '')):
    """Whether two titles at one school on one day are one event. Two firms' sessions are two."""
    if all(firms) and firms[0] != firms[1]:
        return False
    x, y = (set(re.findall(r'[a-z0-9]+', fold(t))) - {'the', 'of', 'and', 'for', 'a', 'in', 'at', 'to', '2026', '2027', '2028', 'spring', 'fall', 'university'} for t in (a, b))
    if x - EVERY and y - EVERY:  # "info session" alone makes no two events one
        x, y = x - EVERY, y - EVERY
    return bool(x and y) and len(x & y) / min(len(x), len(y)) >= .6


def read(src, sites, known, firms, state, today):
    """(events for the CRM, what was wrong)"""
    client, out, last = boards.Client(sites, 90), {}, (dt.date.fromisoformat(today) + dt.timedelta(AHEAD)).isoformat()
    try:
        for got in KIND[src['kind']](src, client, not known):
            got = (got[0], tidy(got[1]), *got[2:])
            key, title, day, text = got[0], got[1], got[2], got[6]
            firm = firm_in(title, firms)
            if key in out:
                out[key][2].add(day)
            elif today <= day <= last and belongs(title, text, firm, src['school'], src['host']):
                out[key] = (more(src, client, state, got) if src['kind'] == 'uconnect' and known.get(key, [''])[0] != day else got), firm, {day}
    except Exception as e:  # one calendar that is down does not stop the others
        return out, f'{type(e).__name__}: {e}'[:200]
    return out, ''


# ---- Once a day ----
def run(store, every=DAY, sites=None, dry=False):
    memory, today, began = load(store.private, CAMPUS), now()[:10], now()
    page = store.view()
    schools = {r['values']['School']: r['values'].get('State', '') for r in page['records'] if r['type'] == 'school'}
    firms = callings([r['values']['Firm'] for r in page['records'] if r['type'] == 'firm'])
    held, called = {}, {}  # called: what an event was named before a person changed that
    for a in page['activity']:
        if a['field'] == 'Event':
            called.setdefault(a['record'], set()).add(a['old'])
    for r in page['records']:
        if r['type'] == 'event':
            held.setdefault((r['values']['School'], r['values'].get('Date', '')), []).append(r)
    calendars = json.loads(LIST.read_text(encoding='utf-8'))
    told = {}  # what each school's calendars have listed before, so that an event a person took out stays out when another of them has it too
    for s in calendars:
        for day, name in memory['seen'].get(s['host'], {}).values():
            told.setdefault((s['school'], day), []).append((name, firm_in(name, firms)))
    since = lambda at: time.time() - dt.datetime.fromisoformat(at or '2000-01-01T00:00:00+00:00').timestamp()

    def old(s):
        """Once a day. One that could not be reached is asked again in an hour, and one that said no in a day."""
        last = memory['read'].get(s['host'], {})
        no = re.match(r'Blocked|HTTPError: HTTP Error 4', last.get('problem', ''))
        return since(last.get('at')) >= every and since(last.get('tried')) >= min(every, DAY if no else AGAIN)
    due = [s for s in calendars if s['school'] in schools and old(s)]
    sites, items = sites or boards.Sites(), []
    ask = lambda s: read(s, sites, memory['seen'].get(s['host'], {}), firms, schools[s['school']], today)
    with concurrent.futures.ThreadPoolExecutor(WORKERS) as pool:
        got = list(zip(due, pool.map(ask, due)))
    with concurrent.futures.ThreadPoolExecutor(3) as pool:  # many share a server, which is slow for a while when all are asked at once
        again = [s for s, (_, wrong) in got if re.match('TimeoutError|Blocked: .*could not show', wrong)]
        better = dict(zip([s['host'] for s in again], pool.map(ask, again)))
    got = [(s, ({**g[0], **b[0]}, b[1]) if (b := better.get(s['host'])) else g) for s, g in got]
    moves = {}  # {item: what to remember once it is saved}
    for src, (events, wrong) in got:
        seen = memory['seen'].setdefault(src['host'], {})
        memory['read'][src['host']] = {'at': memory['read'].get(src['host'], {}).get('at', '') if wrong else began, 'tried': began, 'problem': wrong}
        for key, (e, firm, days) in events.items():
            title, day, link = e[1], e[2], e[5]
            tag = hashlib.sha1(f'{src["host"]} {key}'.encode()).hexdigest()[:20]
            if key in seen:
                was, name = seen[key]
                if was in days:  # on several days, and still on that one
                    continue
                # A day that is over did not move: this is the next time of something that comes back.
                r = next((r for r in held.get((src['school'], was), []) if name == r['values']['Event'] or name in called.get(r['id'], ())), None) if was >= today else None
                if r:  # with the hours and the last day it has now
                    row = values(src['school'], schools[src['school']], e, firm)
                    if '' < r['values'].get('Ends', '') < day:
                        row.setdefault('Ends', day)
                    for i, f in enumerate(('Date', 'Ends', 'Time')):
                        a, b = r['values'].get(f, ''), row.get(f, '')
                        if b and a != b and not intake.check('event', f, b, today)[1]:
                            items.append(dict(id=f'm{tag}-{day}{i or ""}', type='event', kind='change', by=BY, at=began, source=link, quote='', record=r['id'], field=f, old=a, value=b, label=name))
                    moves[f'm{tag}-{day}'] = seen, key, [day, name]
                else:  # a person gave it another day, or took it out
                    seen[key] = [day, name]
                continue
            seen[key] = [day, title[:200]]
            if any(alike(title, r['values']['Event'], (firm, r['values'].get('Firm', ''))) for r in held.get((src['school'], day), [])) or any(alike(title, name, (firm, whose)) for name, whose in told.get((src['school'], day), [])):
                continue
            row = values(src['school'], schools[src['school']], e, firm)
            for k in ('Notes', 'Organizer', 'Time'):
                if k in row and intake.check('event', k, row[k], today)[1]:
                    del row[k]
            held.setdefault((src['school'], day), []).append({'id': '', 'values': row})
            items.append(dict(id=f'c{tag}', type='event', kind='new', by=BY, at=began, source=link, quote='', values=row))
    said = []
    if items and not dry:
        for n in range(0, len(items), 10):  # a few at a time, so that a person who saves meanwhile does not wait
            said += store.add(items[n:n + 10], approve=True)
            time.sleep(PAUSE)
        for line in said:
            if line['id'] in moves and line['result'] == 'saved':
                seen, key, now_ = moves[line['id']]
                seen[key] = now_
        for line in said:  # nothing here waits for a person: what does not fit is left out
            if line['result'] == 'waiting':
                q = next((q for q in store.view()['queue'] if q['label'] == line['label'] and q['by'] == BY), None)
                if q:
                    store.decide(q['id'], 'rejected')
    if not dry:
        if any(not wrong for _, (_, wrong) in got):
            memory['at'] = began
        save(store.private, CAMPUS, memory)
    done = lambda kind: sum(x['result'] == 'saved' and x['id'].startswith(kind) for x in said)
    return dict(calendars=len(due), added=done('c'), moved=len({x['id'][:21] for x in said if x['id'][0] == 'm' and x['result'] == 'saved'}), unread={s['host']: w for s, (_, w) in got if w}, items=items if dry else [], said=[x for x in said if x['result'] != 'saved'])


def keep(store):
    """For as long as the app runs: once a day, and at once when the last time was longer ago."""
    while True:
        with contextlib.suppress(Exception):  # a full disk, no internet: tried again in an hour
            run(store)
        time.sleep(3600)


if __name__ == '__main__':
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument('--all', action='store_true', help='read every calendar now')
    ask.add_argument('--try', dest='dry', action='store_true', help='show what it would add, and save nothing')
    args = ask.parse_args()
    store = Store()
    store.fields()  # with the kinds and fields people added
    print(json.dumps(run(store, every=0 if args.all or args.dry else DAY, dry=args.dry), ensure_ascii=False, indent=1))
