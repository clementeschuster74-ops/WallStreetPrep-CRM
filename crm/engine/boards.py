"""Reads the firms' own public job boards, politely, and says which program each posting is for.

The adapters (Workday, Greenhouse, Oracle and 18 more) are the ones the Applications tracker already uses,
imported from ../../resume-builder/tracker_feeds.py and not changed. What is different here:
- It says what it is. It never pretends to be a browser.
- It reads robots.txt first and keeps to it, for itself and for ClaudeBot, because Claude may be the one running it.
- It waits between requests to one site: 1.2 seconds, or longer when the site asks.
"""
import json
import re
import sys
import threading
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
sys.path.append(str(ROOT / 'resume-builder'))  # last, because that folder has a store.py too
import tracker_feeds as feeds  # noqa: E402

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
        self.sites = sites

    def raw(self, url, body=None, headers=None):
        self.sites.turn(url)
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
def sources():
    """Every board to read: the tracker's, and the ones in boards.json for firms it does not cover."""
    out = feeds.load_sources()
    more = json.loads(MORE.read_text(encoding='utf-8'))
    have = {s['id'] for s in out}
    for s in more:
        if s['id'] in have or s['provider'] not in feeds.ADAPTERS:
            raise ValueError(f'Bad entry in boards.json: {s["id"]}')
    return [s for s in out + more if s.get('audience') != 'experienced' or 'mirror' in s]


def read(src, client):
    return feeds.collect(src, client)


def detail(src, url, client):
    """{'due', 'place'} from a Workday posting's own page data. Its list has no deadlines and says only '2 Locations'."""
    base = f'https://{src["host"]}/recruiting/{src["tenant"]}/{src["site"]}' if src['host'].endswith('myworkdaysite.com') else f'https://{src["host"]}/{src["site"]}'
    if src['provider'] != 'workday' or not url.startswith(base + '/'):
        return {}
    info = client.json(f'https://{src["host"]}/wday/cxs/{src["tenant"]}/{src["site"]}{url[len(base):]}').get('jobPostingInfo') or {}
    country = ((info.get('country') or {}).get('descriptor') or '')
    places = [p for p in [info.get('location'), *(info.get('additionalLocations') or [])] if isinstance(p, str)]
    return {'due': feeds.iso_day(info.get('endDate')), 'place': '; '.join(dict.fromkeys(places))[:300], 'country': country}


# ---- Which program a title is for. The rules of src/data/jobFeeds.ts, and COVERED for what they missed on 23 Dec 2026. ----
I = re.I
INSIGHT = re.compile(r'\binsights? (?:days?|week|program(?:me)?|event|series|session)s?\b|\bearly insights?\b|\bdiscovery (?:days?|program(?:me)?|series)\b|\b(?:sophomore|freshman|first[- ]year)s? (?:program(?:me)?|insight|summit|series|day|leadership)\b|\bspring (?:insight|week|program(?:me)?)\b', I)
OTHER = re.compile(r'\b(?:associate|vice president|vp|director|md|principal|(?<!rising )senior|experienced|lateral|attorney|legal|counsel|recruit\w*|talent|consultant|operations|compliance|technology(?!,? (?:(?:&|and) )?media| investment banking)|software|engineer\w*|it|data|marketing|hr|hospitality|conference|graphic|facilities|accounting|controller|audit|business development|business transformation|continuous improvement|coordinator|public relations|design|client services|shadow|mba|phd)\b', I)
NOT_BANKING = re.compile(r'\b(?:wealth|asset management|research|trading|strats?|quant\w*)\b', I)  # other teams at a bank, the work itself at a fund
SUMMER = re.compile(r'\bsummer\b', I)
FULL_TIME = re.compile(r'\bfull[- ]?time\b|\bnew analyst\b|\bgraduate (?:program(?:me)?|analyst)\b|\bcampus analyst\b|\bfinancial analyst\b.*\bclass of\b', I)
INTERN = re.compile(r'\bintern(?:ship)?s?\b', I)
OFF_CYCLE = re.compile(r'off[- ]?cycle|seasonal|placement|long[- ]term|year[- ]round|\d+\s*[-–]?\s*months?|\bq[1-4]\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b', I)
CLASS_OF = re.compile(r'\bclass of\s*(20\d\d)\b', I)
# "Technology" after "Summer Analyst" is the group a banker covers, and "Campus Recruiting" is only how a title starts.
COVERED = re.compile(r'(\b(?:summer analyst|investment bank\w*|m&a)\b.*?)\btechnology\b', I)
WORDING = re.compile(r'\bcampus recruiting\b|\bemerging talent\b', I)
SUMMERS, STARTS = ('2027', '2028', '2029'), ('2027', '2028')


def program(title, bank=True):
    """(cycle, program type) or None. A year is never guessed."""
    years = set(re.findall(r'\b20\d\d\b', CLASS_OF.sub('', title)))
    if INSIGHT.search(title):
        kind = 'Sophomore program' if re.search(r'sophomore', title, I) else 'Diversity program' if re.search(r'diversity', title, I) else 'Spring week or insight'
        return ('Spring 2027' if years == {'2027'} and re.search(r'spring', title, I) else 'Early insight'), kind
    plain = COVERED.sub(r'\1', WORDING.sub('', title))
    if not bank:
        plain = re.sub(r'\binvestment associate intern', 'intern', plain, flags=I)  # an undergraduate role at a fund
    if OTHER.search(plain) or bank and NOT_BANKING.search(plain):
        return None
    summer = bool(SUMMER.search(title)) or not FULL_TIME.search(title) and bool(INTERN.search(title)) and not OFF_CYCLE.search(title)
    if not summer and not FULL_TIME.search(title):
        return None
    graduates = CLASS_OF.findall(title)
    if not years and len(graduates) == 1:
        years = {str(int(graduates[0]) - summer)}
    year = years.pop() if len(years) == 1 else ''
    if summer:
        return (f'Summer {year}', 'Summer analyst') if year in SUMMERS else None
    return (f'Full-time {year}', 'Full-time analyst') if year in STARTS else None


# ---- Where a posting is. The same rules as src/data/usLocations.ts, which also tells the UK apart. ----
def _words(name):
    text = (ROOT / 'src/data/usLocations.ts').read_text(encoding='utf-8')
    return re.search(rf"const {name} =\s*'([^']+)'", text)[1].replace('\\\\', '\\')


CODES = _words('CODES')
ABROAD = re.compile(rf'\b(?:{_words("ABROAD")})\b', I)
CITIES_ABROAD = re.compile(rf'\b(?:{_words("CITIES_ABROAD")})\b', I)
US = re.compile(rf'\b(?:United States|USA|{_words("STATES")}|{_words("US_CITIES")})\b', I)
US_CODES = re.compile(rf'\bUS\b|(?:,\s*|\s)(?:{CODES})\b|^(?:{CODES})-')
SHARED = re.compile(r'(?:,\s*|\s)(?:DE|IN|CA|IL)\b')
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
CITY = {'new york city': 'New York, NY', **{c.split(',')[0].lower(): c for c in ('New York, NY', 'San Francisco, CA', 'Los Angeles, CA', 'Chicago, IL', 'Boston, MA', 'Houston, TX', 'Dallas, TX', 'Austin, TX', 'Atlanta, GA', 'Charlotte, NC', 'Philadelphia, PA', 'Minneapolis, MN', 'Washington, DC')}}


def tidy(place):
    """['Houston, TX'] from 'HOUSTON, Texas, United States of America': one wording for a US place, however a board writes it."""
    out = []
    for part in re.split(r'\b(?:United States(?: of America)?|USA|US)\b', place):
        part = re.sub(r'\s*#\d+|\s+-\s+HQ\b', '', part).strip(' ,-')
        part = re.sub(rf'^({CODES})-\s*(.+)$', r'\2, \1', part)
        part = re.sub(rf'^([^,]+) ({CODES})$', r'\1, \2', part)
        if not part or re.fullmatch(r'\d+ locations?', part, I):
            continue
        words = [w.strip().title() if w.isupper() and len(w.strip()) > 3 else w.strip() for w in part.split(',')]
        state = feeds.state_of(words[-1]) if len(words) > 1 else None
        out.append(', '.join([*words[:-1], CODE[state]]) if state else CITY.get(part.lower(), ', '.join(words)))
    return out or ['United States']


def where(place, title):
    """(region, the places in it). The title is asked only when the board gives no place, or one that names nothing."""
    parts = [p.strip() for p in re.split(r'[;|]', place) if p.strip()]
    kinds = [country(p) for p in parts]
    for region in ('US', 'UK'):
        if region in kinds:
            return region, '; '.join(dict.fromkeys(x for p, k in zip(parts, kinds) if k == region for x in (tidy(p) if region == 'US' else [p])))
    if 'abroad' in kinds:
        return 'abroad', place
    return country(title), ''
