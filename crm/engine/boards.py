"""Reads the firms' own public job boards, politely, and says which program each posting is for.

feeds.py has an adapter for each kind of board (Workday, Greenhouse, Oracle and 18 more). This file does the asking:
- It says what it is. It never pretends to be a browser.
- It reads robots.txt first and keeps to it, for itself and for ClaudeBot, because Claude may be the one running it.
- It waits between requests to one site: 1.2 seconds, or longer when the site asks.
"""
import datetime as dt
import html
import json
import re
import threading
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit

import feeds
import intake

AGENT = 'recruiting-watcher/1.0'
AGENTS = ('recruiting-watcher', 'claudebot')
WAIT, LONGEST_WAIT, BUDGET = 1.2, 10, 600  # seconds: between requests, the longest a site may ask for, for one board
MORE = Path(__file__).with_name('boards.json')


class Blocked(Exception):
    """The site's robots.txt says no."""


# ---- robots.txt ----
def rules(text, agent):
    """([(allow, pattern)], seconds to wait) for one agent: its own group, or the one for everybody."""
    groups, names, fresh = {}, [], True
    for line in text.splitlines():
        key, _, value = (x.strip() for x in line.split('#')[0].partition(':'))
        key = key.lower()
        if key == 'user-agent':
            names = names if not fresh else []
            fresh = False
            names.append(value.lower())
            groups.setdefault(value.lower(), ([], [0]))
        elif key in ('allow', 'disallow', 'crawl-delay'):
            fresh = True
            for name in names:
                if key == 'crawl-delay':
                    groups[name][1][0] = float(value) if re.fullmatch(r'\d+(\.\d+)?', value) else 0
                elif value:
                    groups[name][0].append((key == 'allow', value))
    found, wait = groups.get(agent) or groups.get('*') or ([], [0])
    return found, wait[0]


def allowed(found, path):
    """The longest matching line decides, and a tie goes to Allow (RFC 9309)."""
    best = (0, True)
    for allow, pattern in found:
        end = pattern.endswith('$')
        body = '.*'.join(map(re.escape, pattern.rstrip('$').split('*')))
        if re.match(body + ('$' if end else ''), path):
            best = max(best, (len(pattern), allow))
    return best[1]


class Sites:
    """What each site allows and when it was last asked. One for a whole run. The wait is per platform, not per
    host: all of Workday's customers share one, and it answers "too many requests" when they are read side by side."""

    def __init__(self, fetch=None, sleep=time.sleep):
        self.lock, self.texts, self.platforms, self.fetch, self.sleep = threading.Lock(), {}, {}, fetch or self.robots, sleep

    @staticmethod
    def robots(host):
        try:
            with feeds.OPENER.open(feeds.Request(f'https://{host}/robots.txt', headers={'User-Agent': AGENT}), timeout=15) as r:
                return r.read(500_000).decode('utf-8', 'replace')
        except HTTPError as e:
            if e.code == 429:
                raise
            if e.code >= 500:
                raise Blocked(f'{host} could not show its robots.txt') from None
            return ''  # no such file: nothing is forbidden
        except (OSError, feeds.FeedError):
            raise Blocked(f'{host} could not show its robots.txt') from None

    def platform(self, host):
        name = '.'.join(host.split('.')[-2:])
        with self.lock:
            return self.platforms.setdefault(name, {'lock': threading.Lock(), 'next': 0.0})

    def pause(self, site, wait):
        """Waits until this platform's turn, then books the next one `wait` seconds later."""
        left = site['next'] - time.monotonic()
        if left > 0:
            self.sleep(left)
        site['next'] = time.monotonic() + wait

    def turn(self, url):
        """Waits for this site's turn, or raises Blocked."""
        u = urlsplit(url)
        site = self.platform(u.netloc)
        with site['lock']:
            if u.netloc not in self.texts:
                self.pause(site, WAIT)
                try:
                    text = self.fetch(u.netloc)
                except HTTPError as e:  # too many requests: once more, after the wait it asked for
                    challenged(e, u.netloc)
                    self.pause(site, asked_wait(e))
                    self.pause(site, WAIT)
                    try:
                        text = self.fetch(u.netloc)
                    except HTTPError:
                        raise Blocked(f'{u.netloc} said "too many requests"') from None
                self.texts[u.netloc] = text
            path, wait = u.path + ('?' + u.query if u.query else ''), WAIT
            for agent in AGENTS:
                found, asked = rules(self.texts[u.netloc], agent)
                if not allowed(found, path):
                    raise Blocked(f'{u.netloc} asks not to be read by programs like this one')
                wait = max(wait, asked)
            if wait > LONGEST_WAIT:
                raise Blocked(f'{u.netloc} asks for {wait:g} seconds between requests')
            self.pause(site, wait)
            return wait

    def slow_down(self, url, seconds):
        with (site := self.platform(urlsplit(url).netloc))['lock']:
            site['next'] = max(site['next'], time.monotonic() + seconds)


def challenged(error, host):
    """A bot check is a no. It is not worked around: the board is left alone and asked again on a later run."""
    if (error.headers or {}).get('Cf-Mitigated') == 'challenge':
        raise Blocked(f'{host} showed a bot check') from None


def asked_wait(error):
    """Seconds to wait after "too many requests": what it asked for, up to a minute."""
    asked = (error.headers or {}).get('Retry-After') or ''
    return min(int(asked), 60) if asked.isdigit() else 20


class Client(feeds.Client):
    def __init__(self, sites, budget=BUDGET):
        super().__init__(time.monotonic() + budget)
        self.sites, self.kept, self.cost = sites, {}, 0  # cost: the seconds this board's site was kept busy

    def once(self, url):
        """One answer that holds every posting is asked for once."""
        if url not in self.kept:
            self.kept[url] = self.json(url)
        return self.kept[url]

    def raw(self, url, body=None, headers=None):
        self.cost += self.sites.turn(url)
        head = {**(headers or {}), 'User-Agent': AGENT}
        try:
            return super().raw(url, body, head)
        except HTTPError as e:
            challenged(e, urlsplit(url).netloc)
            if e.code != 429:
                raise
            self.sites.slow_down(url, asked_wait(e))
        self.sites.turn(url)  # one more try, after the wait it asked for
        return super().raw(url, body, head)


# ---- The boards ----
def followed():
    """Firms in boards.json with no "provider": the CRM keeps a record of them, but there is no board it can read."""
    return [s for s in json.loads(MORE.read_text(encoding='utf-8')) if 'provider' not in s]


def sources():
    """Every board to read: the banks' in feeds.json, and the ones in boards.json."""
    out = feeds.load_sources()
    more = [s for s in json.loads(MORE.read_text(encoding='utf-8')) if 'provider' in s]
    have = {s['id'] for s in out}
    for s in more:
        if s['id'] in have or s['provider'] not in feeds.ADAPTERS:
            raise ValueError(f'Bad entry in boards.json: {s["id"]}')
    # A search that names a year is made for the two summers that recruit now, whichever year the entry was written in.
    wide = lambda s: {**s, 'search': list(dict.fromkeys(re.sub(r'20\d\d', y, t) for t in feeds.terms(s) for y in years('Summer')[-3:-1]))} if 'search' in s else s
    return [wide(s) for s in out + more if s.get('audience') != 'experienced' or 'mirror' in s]


def read(src, client):
    """feeds.collect, but the group a banker covers ("Hospitality") does not make a title another team's."""
    found, hosts = {}, feeds.link_hosts(src)
    for r in feeds.ADAPTERS[src['provider']](src, client):
        if not feeds.wanted(src, covering(r['role'])):
            continue
        parts = urlsplit(r['url'])
        if parts.scheme != 'https' or parts.netloc not in hosts or parts.username or len(r['url']) > 2000:
            raise feeds.FeedError('The board sent an unexpected link.')
        found[r['key']] = r
    return list(found.values())


def plain(markup):
    """The words of a page or a description, one line for each block."""
    x = html.unescape(str(markup or '').encode('utf-8', 'replace').decode())
    x = re.sub(r'<(script|style|noscript|svg)\b.*?</\1\s*>', ' ', x, flags=re.S | re.I)
    x = re.sub(r'</?(?:p|div|li|ul|ol|br|h\d|tr|td|section|article|header|footer)\b[^>]*>', '\n', x, flags=re.I)
    return re.sub(r'\s*\n\s*', '\n', re.sub(r'[^\S\n]+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', x)))).strip()


def told(page):
    """The description a page carries for search engines. Its validThrough is not used: many sites fill it in by themselves."""
    for found in re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', page, re.S | re.I):
        try:
            data = json.loads(found)
        except ValueError:
            continue
        for x in data if isinstance(data, list) else [data]:
            if isinstance(x, dict) and x.get('@type') == 'JobPosting':
                return plain(x.get('description'))
    return ''


def detail(src, url, client):
    """{'text', 'due', 'place', 'country', 'form'} from a posting's own page. Lists leave out most deadlines. 'form' is what
    its application form asks: [(label, required, kinds of box)]. Only Greenhouse shows that without starting an application."""
    kind, ident = src['provider'], url.rstrip('/').rsplit('/', 1)[-1]
    if kind == 'workday':
        base = f'https://{src["host"]}/recruiting/{src["tenant"]}/{src["site"]}' if src['host'].endswith('myworkdaysite.com') else f'https://{src["host"]}/{src["site"]}'
        info = client.json(f'https://{src["host"]}/wday/cxs/{src["tenant"]}/{src["site"]}{url[len(base):]}')['jobPostingInfo']
        places = [p for p in [info.get('location'), *(info.get('additionalLocations') or [])] if isinstance(p, str)]
        return {'text': plain(info.get('jobDescription')), 'due': feeds.iso_day(info.get('endDate')), 'place': '; '.join(dict.fromkeys(places)), 'country': (info.get('country') or {}).get('descriptor') or ''}
    if kind == 'greenhouse':
        info = client.json(f'https://boards-api.greenhouse.io/v1/boards/{src["board"]}/jobs/{ident}?questions=true')
        form = [(plain(q.get('label')), bool(q.get('required')), [f.get('type') for f in q.get('fields') or []]) for q in info.get('questions') or []]
        lands = {o.get('name') for o in info.get('offices') or []} & {'United States', 'Canada', 'United Kingdom'}
        return {'text': plain(info.get('content')), 'due': feeds.iso_day(info.get('application_deadline')), 'form': form, 'country': lands.pop() if len(lands) == 1 else ''}
    if kind == 'oracle':
        info = client.json(f'https://{src["host"]}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id=%22{ident}%22,siteNumber={src["site"]}')['items'][0]
        due, opened = last_day(info.get('ExternalPostedEndDate')), feeds.iso_day(info.get('ExternalPostedStartDate'))
        if due and opened and (dt.date.fromisoformat(due) - dt.date.fromisoformat(opened)).days > 180:
            due = ''  # the day the site takes old postings down by itself, not a day to apply by
        return {'text': plain('\n'.join(v for k, v in info.items() if isinstance(v, str) and ('Str' in k or 'Description' in k))), 'due': due}
    if kind == 'ashby':
        jobs = client.once(f'https://api.ashbyhq.com/posting-api/job-board/{src["board"]}')['jobs']
        return {'text': plain(next(j for j in jobs if j['id'] == ident).get('descriptionHtml'))}
    if kind == 'lever':  # its pages ask not to be read, its public list holds the same words
        job = next(j for j in client.once(f'https://api.lever.co/v0/postings/{src["board"]}?mode=json') if j['id'] == ident)
        return {'text': plain('\n'.join([job.get('description') or '', *(x.get('content') or '' for x in job.get('lists') or []), job.get('additional') or '']))}
    page = client.text(url)
    return {'text': told(page) + '\n' + plain(page)}


def last_day(moment):
    """The last full day to apply, from the moment a posting ends. Midnight at the start of Jan 15, in the US or the UK, is Jan 14."""
    try:
        return (dt.datetime.fromisoformat(moment).astimezone(dt.timezone.utc) - dt.timedelta(hours=12)).date().isoformat()
    except (TypeError, ValueError):
        return ''


# ---- What a posting says about its deadline ----
_MONTH = r'(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?'
_DAY = rf'(?P<day>{_MONTH} \d{{1,2}}(?!\d)(?:st|nd|rd|th)?(?:,? 20\d\d)?|\d{{1,2}}(?:st|nd|rd|th)? {_MONTH}(?:,? 20\d\d)?|\d{{1,2}}/\d{{1,2}}/20\d\d|20\d\d-\d\d-\d\d|\d{{1,2}}-{_MONTH}-20\d\d)'
_SOME = r"(?:[\w’'()-]+ ){0,8}?"
DEADLINE = re.compile(rf"\b(?:deadline|posting end date|clos(?:(?:ing|e) date|es?|ing)|(?:appl(?:y|ied|ications?)|submit(?:ted)?|submissions?) {_SOME}(?:by|before|until|no later than|due|(?:accepted|open) through))\b(?P<gap>:?\s{{0,3}}|[^.\n]{{0,60}}?)\b{_DAY}", re.I)
ANOTHER = re.compile(r'\b(?:transcripts?|offers?|references?|recommendations?|documents?|assessments?|tests?|visa|register|registration|enrol\w*|respond|responses?|housing)\b', re.I)  # a deadline, but maybe not the one to apply
NOT_THAT = re.compile(r'\b(?:start|begin|graduat|commenc|interview|event|session|scholarship)\w*', re.I)
EVE = re.compile(r'\buntil [^.\n]{0,24}\bthe day (?:prior to|before) the (?:application )?(?:deadline|closing date|end date)\b', re.I)
WEEKDAY = re.compile(r'\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,? (?:the )?$', re.I)
SOFT = re.compile(r'\b(?:anticipated|expected|estimated|approximate(?:ly)?|tentative(?:ly)?)\b', re.I)  # a guess at the last day, not a promise
FORM = re.compile(r'\bnot (?:a|an) (?:formal |official )?application\b', re.I)  # it takes no applications yet, and says so
FORM_TITLE = re.compile(r'\b(?:interest form|expressions? of interest|register your interest)\b', re.I)


def sentence(text, start, end):
    """The page's own words around a match."""
    a = max(text.rfind('\n', 0, start) + 1, text.rfind('. ', 0, start) + 1)
    b = min(x for x in (text.find('\n', end), text.find('. ', end) + 1 or -1, len(text)) if x >= end)
    return re.sub(r'\s+', ' ', text[a:b]).strip(' #*')[:300]


def not_yet(title, text):
    """The posting's own words, when it only collects interest."""
    m = FORM.search(text)
    return sentence(text, m.start(), m.end()) if m else title if FORM_TITLE.search(title) else ''


def eve(value, text):
    """Some pages print one date and take applications until the day before it, and say so beside it."""
    return (dt.date.fromisoformat(value) - dt.timedelta(1)).isoformat() if value and EVE.search(text) else value


def passed(text, today):
    """(day, the page's own words) of the last day it gave, when that is over and within a year. The posting may still be listed."""
    out = ('', '')
    for m in DEADLINE.finditer(text):
        value = eve(intake.read_date(m['day'].replace('.', ''))[0], text)
        if value and f'{int(today[:4]) - 1}{today[4:]}' < value < today and value > out[0] and not NOT_THAT.search(m['gap']) and not ANOTHER.search(sentence(text, m.start(), m.end())):
            out = value, sentence(text, m.start(), m.end())
    return out


def hires(title, text):
    """Whether a title such as "Analyst, M&A - Summer 2027" is a full-time job that starts that summer. Its page asks for a finished degree."""
    return bool(SUMMER.search(title) and not SUMMER_PROGRAM.search(title) and re.search(r'\bdegree\b[^.\n]{0,60}\brequired\b', text, I) and not re.search(r'\b(?:pursuing|enrolled|working towards?|\w+[- ]week)\b', text, I))


def deadline(text, today):
    """(day, the page's own words, sure). Not sure: it gives no year, it could be read two ways, or it gives several days."""
    found, doubts = {}, {}
    for m in DEADLINE.finditer(text):
        given = re.sub(r'-(?=[A-Za-z])|(?<=[A-Za-z])-', ' ', m['day'].replace('.', ''))
        value, wrong = intake.read_date(given)
        if NOT_THAT.search(m['gap']) or value and not today <= value <= f'{int(today[:4]) + 1}{today[4:]}':
            continue  # another date, or one that is over
        if not value and 'year' in wrong:
            week = WEEKDAY.search(text, max(0, m.start('day') - 14), m.start('day'))
            fits = [v for y in (0, 1) if (v := intake.read_date(f'{given}, {int(today[:4]) + y}')[0]) >= today and week and dt.date.fromisoformat(v).strftime('%a') == week[1][:3].title()]
            wrong = '' if len(fits) == 1 else wrong  # "Sunday, January 3" is in one year only
            value = fits[0] if len(fits) == 1 else min((v for y in (0, 1) if (v := intake.read_date(f'{given}, {int(today[:4]) + y}')[0]) >= today), default='')
        elif not value:  # 1/3/2027 on a US board
            value = feeds.us_day(given)
        value = eve(value, text)
        if value and value >= today:
            sure, words = not wrong, sentence(text, m.start(), m.end())
            other = ANOTHER.search(text[max(text.rfind('\n', 0, m.start()) + 1, m.start() - 25):m.end()])
            kept = doubts if other else found
            kept[value] = (value, words, sure and not other or kept.get(value, ('', '', False))[2])
    found = found or doubts
    if not found:
        return '', '', False
    day, words, sure = found[min(found)]
    late = EVE.search(text)
    words = f'{words[:180]} … {sentence(text, late.start(), late.end())}'[:300] if late else words
    return day, words, sure and len(found) == 1


# ---- Which program a title is for. The rules of Wall Street Prep's interview app, and COVERED for what they missed on 23 Dec 2026. ----
I = re.I
INSIGHT = re.compile(r'\binsights? (?:days?|week|program(?:me)?|event|series|session)s?\b|\bearly insights?\b|\bdiscovery (?:days?|program(?:me)?|series)\b|\b(?:sophomore|freshman|first[- ]year)s? (?:program(?:me)?|insight|summit|series|day|leadership)\b|\bspring (?:insight|week|program(?:me)?)\b', I)
OTHER = re.compile(r'\b(?:associate|vice president|vp|director|md|principal|(?<!rising )senior|experienced|lateral|attorney|legal|counsel|recruit\w*|talent|consultant|operations|compliance|technology(?!,? (?:(?:&|and) )?media| investment banking)|software|engineer\w*|it|data|marketing|hr|hospitality|conference|graphic|facilities|accounting|controller|audit|business development|business transformation|continuous improvement|coordinator|public relations|human (?:capital|resources)|business analytics|design|client services|shadow|mba|phd)\b', I)
BANKS = ('Bulge bracket', 'Elite boutique', 'Merchant bank', 'Middle market bank', 'Regional bank', 'Commercial bank', 'Industry or regional boutique')
NOT_BANKING = re.compile(r'\b(?:wealth|asset management|research|trading|strats?|quant\w*)\b', I)  # other teams at a bank, the work itself at a fund
NOT_NEAR = re.compile(r'\b(?:associate|vice president|vp|director|md|principal|senior|experienced|lateral|attorney|counsel|mba|phd|wealth|asset management|operations|software|engineer\w*|technology|audit|marketing|research|trading)\b', I)
SUMMER = re.compile(r'\bsummer\b', I)
SUMMER_PROGRAM = re.compile(r'\bintern(?:ship)?s?\b|\bsummer (?:20\d\d )?(?:\w+ ){0,2}(?:analyst|program(?:me)?|experience)', I)
FULL_TIME = re.compile(r'\bfull[- ]?time\b|\bnew analyst\b|\bclass of 20\d\d\b.*\banalyst\b|\bgraduate (?:program(?:me)?|analyst)\b|\bcampus analyst\b|\bfinancial analyst\b.*\bclass of\b', I)
INTERN = re.compile(r'\bintern(?:ship)?s?\b', I)
OFF_CYCLE = re.compile(r'off[- ]?cycle|seasonal|placement|long[- ]term|year[- ]round|\d+\s*[-–]?\s*months?|\bq[1-4]\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b', I)
CLASS_OF = re.compile(r'\bclass of\s*(20\d\d)\b', I)
# "Technology" after "Summer Analyst" is the group a banker covers, and "Campus Recruiting" is only how a title starts.
COVERED = re.compile(r'(\b(?:summer analyst|investment bank\w*|m&a)\b.*?)\b(?:technology|hospitality|healthcare it|data cent(?:er|re)s?)\b', I)
WORDING = re.compile(r'\bcampus recruiting\b|\bemerging talent\b', I)


def years(kind):
    """The years the Cycle choices have for "Summer", "Full-time" or "Spring". A new season is a new choice, nothing else.
    From the season before the one students apply for now (`now` in schema.json): older ones are there for old records only."""
    first = int(intake.TYPES['program']['now'].split()[-1]) - 1
    return sorted(y for c in intake.SCHEMA['lists']['Cycle'] if re.fullmatch(rf'{kind} 20\d\d', c) and int(y := c.split()[-1]) >= first)


def covering(title):
    return COVERED.sub(r'\1', WORDING.sub('', title))


def nearly(title):
    """(cycle, program type) a title may stand for when program() is not sure. Only for a person to judge."""
    said = set(re.findall(r'\b20\d\d\b', title))
    if len(said) != 1 or not feeds.INVESTMENT_BANKING.search(title) or not re.search(r'\b(?:analyst|intern(?:ship)?)s?\b', title, I) or NOT_NEAR.search(title):
        return None
    summer, year = bool(SUMMER.search(title) or INTERN.search(title)), said.pop()
    return (f'Summer {year}', 'Summer analyst') if summer and year in years('Summer') else (f'Full-time {year}', 'Full-time analyst') if not summer and year in years('Full-time') else None


def first_day(cycle):
    """No program for this season opens before this day. The earliest seen opened 21 months before June of its year."""
    year = re.search(r'20\d\d', cycle)
    return f'{int(year[0]) - 2}-06-01' if year else ''


def program(title, bank=True):
    """(cycle, program type) or None. A year is never guessed."""
    said = set(re.findall(r'\b20\d\d\b', CLASS_OF.sub('', title)))
    if INSIGHT.search(title):
        kind = 'Sophomore program' if re.search(r'sophomore', title, I) else 'Diversity program' if re.search(r'diversity', title, I) else 'Spring week or insight'
        return (f'Spring {min(said)}' if len(said) == 1 and said <= set(years('Spring')) and re.search(r'spring', title, I) else 'Early insight'), kind
    plain = covering(title)
    if not bank:
        plain = re.sub(r'\binvestment associate intern', 'intern', plain, flags=I)  # an undergraduate role at a fund
    if OTHER.search(plain) or bank and NOT_BANKING.search(plain):
        return None
    summer = bool(SUMMER.search(title)) or not FULL_TIME.search(title) and bool(INTERN.search(title)) and not OFF_CYCLE.search(title)
    if not summer and not FULL_TIME.search(title):
        return None
    graduates = CLASS_OF.findall(title)
    if not said and len(graduates) == 1:
        said = {str(int(graduates[0]) - summer)}
    year = said.pop() if len(said) == 1 else ''
    if summer:
        return (f'Summer {year}', 'Summer analyst') if year in years('Summer') else None
    return (f'Full-time {year}', 'Full-time analyst') if year in years('Full-time') else None


# ---- Where a posting is ----
_words = json.loads(Path(__file__).with_name('places.json').read_text(encoding='utf-8')).__getitem__
CODES = _words('CODES')
ABROAD = re.compile(rf'\b(?:{_words("ABROAD")})\b', I)
CITIES_ABROAD = re.compile(rf'\b(?:{_words("CITIES_ABROAD")})\b', I)
US = re.compile(rf'\b(?:United States|USA|{_words("STATES")}|{_words("US_CITIES")})\b', I)
US_CODES = re.compile(rf'\bUS\b|(?:,\s*|\s)(?:{CODES})\b|^(?:{CODES})\s*-')
SHARED = re.compile(r'(?:^|,\s*|\s)(?:DE|IN|CA|IL)\b')
NAMESAKES = re.compile(r'\b(?:Dublin|Paris|Vienna|Milan|Rome|Athens|Manchester|London|Berlin|Hamburg)\b', I)
UK = re.compile(r'\b(?:United Kingdom|U\.?K\.?|England|Scotland|Wales|London|Edinburgh|Glasgow)\b', I)


def country(text):
    """'US', 'UK', 'abroad' or '' when it does not say."""
    out = 'UK' if UK.search(text) else 'abroad'
    if ABROAD.search(re.sub(r'\bNew Mexico\b', '', text, flags=I)):
        return out
    if CITIES_ABROAD.search(text) and SHARED.search(text) and not NAMESAKES.search(text) and not US.search(text):
        return out
    if US_CODES.search(text) or US.search(text):
        return 'US'
    return out if CITIES_ABROAD.search(text) else ''


CODE = {name: code for code, name in feeds.STATES.items()}
CITY = {c.lower(): f'{c}, {code}' for code, names in _words('CITIES_BY_STATE').items() for c in names.split('|')}  # not the names two states share, such as Portland
CITY.update({'new york city': 'New York, NY', 'nyc': 'New York, NY', 'manhattan': 'New York, NY', 'st louis': 'St. Louis, MO', 'saint louis': 'St. Louis, MO'})
UK_CITIES = re.compile(r'\b(?:London|Edinburgh|Glasgow|Manchester|Birmingham|Leeds|Bristol|Belfast|Cardiff|Liverpool)\b', I)
KNOWN = re.compile(rf'\b(?:{"|".join(sorted(map(re.escape, CITY), key=len, reverse=True))})\b', I)
city = lambda found: CITY[found.lower().translate({0x307: None, 0x131: 'i', 0x17f: 's'})]  # KNOWN also finds AUSTİN and Boſton, whose small letters are others
OFFICE = re.compile(rf'\S+ \S+ .*{KNOWN.pattern}$', I)
APART = re.compile(r'\b(?:United States(?: of America)?|USA|US)\b|[;|\n&]|\s(?:and|or)\s')
ADDRESS = re.compile(r'\b(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Plaza|Parkway|Pkwy|Center|Towers?|Building|Bldg|Highway|Hwy|HQ|Headquarters|Offices?|Campus|Remote|Hybrid|On-?site)\.?$|^(?:Suite|Ste|Floor|Level|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten)\b', I)


def spell(name):
    """One spelling for a city: 'MCLEAN' and 'Mc Lean' are McLean, 'Saint Louis' is St. Louis, 'Ft Worth' is Fort Worth."""
    name = name.title() if name.isupper() and len(name) > 3 else name
    for way, one in ((r'\b(?:Saint|St)\b\.?(?= \w)', 'St.'), (r'^Ft\b\.?(?= \w)', 'Fort'), (r'^Mt\b\.?(?= \w)', 'Mount'), (r"^O[' ]?fallon$", "O'Fallon"), (r'\bMc ?(?=\w)', 'Mc')):
        name = re.sub(way, one, name, flags=I)
    return re.sub(r'\bMc[a-z]', lambda m: m[0][:2] + m[0][2].upper(), name)


def pieces(text):
    """[(piece, what came before it)] of one place: 'TX - Houston - 5847 San Felipe St' is TX, Houston. A street number ends a piece."""
    out, before = [], ''
    for i, x in enumerate(re.split(r'(\s+[-–—]\s*|\s*[-–—]\s+|-(?=\d)|[,/])', re.sub(rf'^\W*({CODES})\s*-\s*', r'\1 - ', text))):
        if i % 2:
            before = x.strip() or '-'
            continue
        x = re.sub(r'(?:^|\s+)#?\d.*$', '', x.strip()).strip(' .-')
        whole = next((c for c in CITY.values() if x.lower() == f'{c[:-4]} {feeds.STATES[c[-2:]]}'.lower()), '')  # 'New York New York'
        x = whole[:-4] + ' ' + whole[-2:] if whole else x
        first, last = re.match(rf'({CODES}) (.+)$', x), re.match(rf'(.+) ({CODES})$', x)
        if first and first[2].lower() in CITY:
            out.append((first[2], before))
        elif first and not first[2].isupper():
            out += [(first[1], before), (first[2], '-')]
        elif last:
            out += [(last[1], before), (last[2], ',')]
        elif x:
            out.append((x, before))
    return [(x if feeds.state_of(x) else spell(x), before) for x, before in out]


def one_place(text):
    """['Houston, TX'] from one place, or from several with only commas between them. A city no state is given for, and that we don't know, stays a name."""
    all_, out, state, i = pieces(text), [], '', 0
    states = [CODE.get(feeds.state_of(x), x.upper() if feeds.state_of(x) else '') for x, _ in all_]
    named = [x.lower() in feeds.CITY_NAMED_STATES for x, _ in all_]  # 'New York' and 'Washington' are a city or a state
    while i < len(all_):
        x, before = all_[i]
        known, after = CITY.get(x.lower(), ''), states[i + 1] if i + 1 < len(all_) else ''
        if after and named[i + 1] and (i + 2 < len(all_) and states[i + 2] == after or known and not known.endswith(after)):
            after = ''  # the next one is a city of its own
        if after and (known or not states[i]):
            out.append(known if known.endswith(after) else f'{x}, {after}')
            i += 1
        elif known:
            out.append(f'{known.split(",")[0]}, {state}' if state and before != ',' else known)
        elif states[i]:
            out += [state] if state else []
            state, i = states[i], i + 1
            continue
        elif not out and not state and (KNOWN.match(x) and ADDRESS.search(x) or OFFICE.match(x)):  # 'Denver Tech Center', 'Harris Williams Boston'
            out.append(city(KNOWN.search(x)[0]))
        elif ADDRESS.search(x) or not state and (out and before not in ('', ',', '/') or i + 1 < len(all_) and all_[i + 1][1] not in (',', '/') and all_[i + 1][0].lower() in CITY):
            i += 1
            continue
        else:
            if state and before == ',':
                out.append(state)
                state = ''
            out.append(f'{x}, {state}' if state else x)
        state, i = '', i + 1
    return out + ([state] if state else [])


def tidy(place):
    """tidied until it stays the same: it is run again on what is saved."""
    for _ in range(4):
        before, place = place, tidied(place)
        if place == before:
            break
    return place


def tidied(place):
    """'Houston, TX' from 'HOUSTON, Texas, United States of America' or 'TX - Houston - 5847 San Felipe St Ste 3800':
    one wording for a place, however a board writes it, and no street. Several have '; ' between them."""
    out = []
    for part in filter(str.strip, re.split(r'[;|]', place)):
        if country(part) == 'UK':
            out += [*(city(c) for c in KNOWN.findall(part)), *(f'{c.title()}, UK' for c in UK_CITIES.findall(part))] or [part.strip()]
            continue
        part = re.sub(r'\bD\.?\s?C\b\.?(?:, (?:VA|MD)\b)?', 'DC', re.sub(r'[()]', ' - ', ' '.join(part.split())))
        part = re.sub(rf'(,\s*(?:{CODES}))\s+(?=[A-Z])', r'\1; ', part)  # 'Boston, MA Chicago, IL'
        out += [x for one in APART.split(part) for x in one_place(one)] or ['Remote' if re.search('remote', part, I) else 'United States']
    return '; '.join(dict.fromkeys(out))


def where(place, title):
    """(region, the places in it). The title is asked only when the board gives no place, or one that names nothing."""
    parts = [p.strip() for p in re.split(r'[;|]', place) if p.strip()]
    kinds = [country(p) for p in parts]
    for region in ('US', 'UK'):
        if region in kinds:
            return region, tidy('; '.join(p for p, k in zip(parts, kinds) if k == region))
    if 'abroad' in kinds:
        return 'abroad', place
    return country(title), ''


def named(title):
    """The US cities in a title, for a posting whose board has not said where it is. A title may leave some out."""
    return '; '.join(dict.fromkeys(city(c) for c in KNOWN.findall(re.sub(r'\bD\.?C\b', 'Washington', title)))) if country(title) == 'US' else ''
