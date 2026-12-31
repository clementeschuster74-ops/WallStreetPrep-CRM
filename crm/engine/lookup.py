"""Ask without Codex: common questions, answered from the saved records on this machine. No AI, and nothing is sent anywhere.

A question is read word by word into {type, how, where, span, ...}. Every word has to be known: one that is not means the
question does not fit, and the person is told which word that was. So an answer is never a guess, and it says what is blank.

To teach it more: a word for a kind of record goes in KINDS, a word for a choice in SAYS, a short name in SHORT, and a
question of its own kind is one line in OWN. The choices themselves come from schema.json, so new ones work by themselves.
"""
import calendar
import datetime as dt
import re
from collections import Counter

from intake import SCHEMA, TYPES, as_of, field_of, fold, name_of, several, title_of

KINDS = {
    'program': 'program|internship|role|job|posting|position|application|opportunity|vacancy',
    'firm': 'firm|bank|company|employer|boutique',
    'school': 'university|school|college',
    'club': 'club|society',
    'event': 'campus event|event',
    'search': 'headhunter|search firm|recruiting firm',
    'headhunter': 'headhunter event|headhunter visit|headhunter session',
    'client': 'headhunter client',
    'timing': 'timing note',
    'calendar': 'school calendar|term date|academic calendar',
    'interview': 'interview process|interview step|interview round|interview stage|interview',
    'insight': 'insight|intel',
    'question': 'interview question|question',
    'material': 'material|guide|template|video',
}
# Other words for a choice, or for several: {type: {words: (field, choices)}}
IB = 'Investment banking: M&A and coverage'
BANKS = ['Bulge bracket', 'Elite boutique', 'Merchant bank', 'Middle market bank', 'Regional bank', 'Commercial bank', 'Industry or regional boutique']
BOUTIQUES = ['Elite boutique', 'Industry or regional boutique']
EQUITY = SCHEMA['firmGroups']['Private equity']  # growth equity too, as on the page
KINDS_OF = ('Internship', 'Discovery program', 'Full-time')  # what a program is, by its season: programKind in ui/js/rules.js
SAYS = {
    'program': {
        'bank': ('Firm type', BANKS), 'investment bank': ('Firm type', BANKS), 'boutique': ('Firm type', BOUTIQUES),
        'investment banking': ('Track', [IB]), 'ib': ('Track', [IB]), 'm and a': ('Track', [IB]), 'leveraged finance': ('Track', ['Leveraged finance and private credit']),
        'private credit': ('Track', ['Leveraged finance and private credit']), 'asset management': ('Track', ['Asset management and hedge funds']), 'venture capital': ('Track', ['Venture capital and growth equity']),
        'growth equity': ('Track', ['Venture capital and growth equity']), 's and t': ('Track', ['Sales and trading']), 'pe': ('Track', ['Private equity']), 'internship': ('Kind', ['Internship']), 'intern': ('Kind', ['Internship']), 'summer analyst': ('Kind', ['Internship']), 'summer program': ('Kind', ['Internship']),
        'full time': ('Kind', ['Full-time']), 'full time job': ('Kind', ['Full-time']), 'full time role': ('Kind', ['Full-time']), 'full time program': ('Kind', ['Full-time']), 'full time analyst': ('Kind', ['Full-time']), 'spring week': ('Program type', ['Spring week or insight']), 'insight week': ('Program type', ['Spring week or insight']),
        'discovery': ('Kind', ['Discovery program']),
        'junior': ('Year of study', ['Penultimate year']), 'senior': ('Year of study', ['Final year']), 'freshman': ('Year of study', ['First year']), 'freshmen': ('Year of study', ['First year']), 'sophomore': ('Year of study', ['Second year']),
        'american': ('Region', ['US']), 'british': ('Region', ['UK']), 'canadian': ('Region', ['Canada']), 'europe': ('Region', ['UK', 'Europe']), 'european': ('Region', ['UK', 'Europe']), 'us and canada': ('Region', ['US', 'Canada']), 'north american': ('Region', ['US', 'Canada']), 'rolling basis': ('Review type', ['Rolling']),
    },
    'firm': {'bank': ('Firm type', BANKS), 'boutique': ('Firm type', BOUTIQUES), 'private equity': ('Firm type', EQUITY), 'pe': ('Firm type', EQUITY), 'pe fund': ('Firm type', EQUITY), 'private equity fund': ('Firm type', EQUITY), 'investment bank': ('Segment', ['Investment bank']), 'middle market': ('Firm type', ['Middle market bank'])},
    'club': {
        'investment banking': ('Type', ['IB']), 'investing': ('Type', ['Investing/Fund']), 'investment': ('Type', ['Investing/Fund']), 'private equity': ('Type', ['PE/VC']), 'venture capital': ('Type', ['PE/VC']), 'pe': ('Type', ['PE/VC']), 'quant': ('Type', ['Quant/Trading']), 'trading': ('Type', ['Quant/Trading']),
        'fall': ('Takes new members', ['Fall', 'Fall and spring']), 'spring': ('Takes new members', ['Spring', 'Fall and spring']),
    },
    'calendar': {'exam': ('Item', ['Fall exams', 'Winter exams', 'Spring exams', 'Summer exams']), 'final': ('Item', ['Fall exams', 'Winter exams', 'Spring exams', 'Summer exams']), 'thanksgiving': ('Item', ['Thanksgiving break'])},
}
SHORT = {'jpm': 'J.P. Morgan', 'jp morgan': 'J.P. Morgan', 'jpmorgan': 'J.P. Morgan', 'j p morgan chase': 'J.P. Morgan', 'jpmorgan chase': 'J.P. Morgan', 'gs': 'Goldman Sachs', 'goldman': 'Goldman Sachs', 'bofa': 'Bank of America', 'bank of america securities': 'Bank of America', 'citigroup': 'Citi', 'citibank': 'Citi', 'pwp': 'Perella Weinberg Partners', 'houlihan': 'Houlihan Lokey', 'rothschild': 'Rothschild & Co', 'hl': 'Houlihan Lokey',
         'upenn': 'Penn', 'university of pennsylvania': 'Penn', 'university of virginia': 'UVA', 'university of chicago': 'UChicago', 'berkeley': 'UC Berkeley', 'cal': 'UC Berkeley', 'university of texas': 'UT Austin', 'new york university': 'NYU', 'university of southern california': 'USC', 'university of north carolina': 'UNC', 'cmu': 'Carnegie Mellon', 'london school of economics': 'LSE', 'penn state university': 'Penn State', 'uva': 'UVA'}
CITIES = {'nyc': 'new york', 'new york city': 'new york', 'new york new york': 'new york', 'manhattan': 'new york', 'sf': 'san francisco', 'la': 'los angeles', 'washington dc': 'washington', 'dc': 'washington', 'd c': 'washington', 'washington d c': 'washington', 'philly': 'philadelphia'}
# Parts of a firm's name that alone do not say which firm, and words that mean something else in a question
PLAIN = set('the and of co company partners partner group capital markets market securities management advisors advisory associates investment investments investors banking bank global asset holdings equity financial services street credit private '
            'texas stone level access insight american heritage standard union regions battery summit citizens sound point first evergreen provident long ridge harrison class loop i t b m d e u s'.split())
SMALL = set('a an the what which who whom where when how is are was were be been do does did has have had having there we i you my our us it its they them their that those these this here at in of for on to by from with about as and or can could '
            'will would may me show list find give tell get see let please want need know look all any every each many much number saved save record records crm s re ll now currently right still yet also just only currently available listed there '
            'date time out up go going run running apply offer offering located based held happen happening come coming ask asked some more so far if hello hi hey thank thanks ok'.split())
NOT = ('no', 'not', 'non', 'haven', 'hasn', 'didn', 'wasn', 'weren', 'without', 'except', 'never', 'don', 'doesn', 'isn', 'aren', 'won')  # a word that turns a question around is never passed over
STATES = set(('alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada jersey carolina dakota ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia wisconsin wyoming'.split()))
MONTHS = {m.lower(): i for i in range(1, 13) for m in (calendar.month_name[i], calendar.month_abbr[i])} | {'sept': 9}
MONTH = '(' + '|'.join(sorted(MONTHS, key=len, reverse=True)) + ')'
BY_CITY = 'places are saved by city, so name a city instead of a state'
DAYS = {d.lower(): i for i, d in enumerate(calendar.day_name)}
NUMBERS = {w: i for i, w in enumerate('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen'.split())}
DATES = {'program': 'Deadline', 'event': 'Date', 'headhunter': 'Date', 'calendar': 'Starts'}
PLACES = {'program': 'Location', 'firm': 'HQ', 'school': 'City'}
EXAMPLES = ['What closes in the next 14 days?', 'What changed this week?', 'What is waiting in Updates?', 'What opens in the next 30 days?', 'Which open programs are in New York?', 'Which open programs have no deadline?', 'Which campus events are in the next 30 days?']
CLOSED = ('Closed', 'Cancelled', 'Inactive')


class NoFit(Exception):
    """The question cannot be answered this way. Its words say why, in one sentence for the person."""


# ---- Words ----
def stem(w):
    if len(w) < 4 or w in ('this', 'does', 'was', 'has', 'paris', 'texas', 'its') or w.endswith(('ss', 'us', 'is')):
        return w
    one = w[:-3] + 'y' if w.endswith('ies') else w[:-1] if w.endswith('s') else w
    return w if one in SMALL else one  # Ares is not "are"


plain = lambda text: ' '.join(map(stem, fold(text).split()))
nice = lambda day: f'{dt.date.fromisoformat(day):%b} {int(day[8:])}' + ('' if day[:4] == dt.date.today().isoformat()[:4] or abs((dt.date.fromisoformat(day) - dt.date.today()).days) < 180 else f', {day[:4]}')
some = lambda n, one, many='': f'{n:,} {one if n == 1 else many or one + "s"}'
is_day = lambda x: bool(re.fullmatch(r'\d{4}-\d\d-\d\d', x or ''))
listed = lambda l, end='and': l[0] if len(l) == 1 else f'{", ".join(l[:-1])} {end} {l[-1]}' if l else ''
link = lambda r, text='': f'[{re.sub(r"[][|]", "", text or name_of(r))}](#{r["id"]})'
words_for = lambda t: (KINDS.get(t) or f'{fold(TYPES[t]["one"])}|{fold(TYPES[t]["many"])}').split('|')  # a kind that was added later goes by its own name
kind_of = lambda t, n: TYPES[t]['one'] if n == 1 else {'calendar': 'calendar dates', 'hiring': 'hiring links', 'interview': 'interview steps', 'timing': 'timing notes'}.get(t, TYPES[t]['many'].replace('-', ' '))


class Saved:
    """The records, and the names a person may call them by."""
    def __init__(self, seen, today):
        self.seen, self.today, self.records = seen, today, as_of(seen['records'], today.isoformat())
        self.of = {t: [r for r in self.records if r['type'] == t] for t in TYPES}
        self.by_id = {r['id']: r for r in self.records}
        self.names = {}  # words: {'firm': name, 'school': name, 'place': city}
        full = {t: {plain(title_of(r)): title_of(r) for r in self.of[t]} for t in ('firm', 'school')}
        self.near = full
        for t, names in full.items():
            for words, name in names.items():
                self.called(words, t, name)
        for words, name in SHORT.items():
            for t, names in full.items():
                if name in names.values():
                    self.called(plain(words), t, name)
        for words, name in full['firm'].items():
            parts = words.split()
            while len(parts) > 1 and parts[-1] in map(stem, PLAIN):
                parts.pop()
            short = ' '.join(parts)
            if short != words and not set(parts) <= set(map(stem, PLAIN)) and not any(o != words and f'{o} '.startswith(short + ' ') for o in full['firm']):
                self.called(short, 'firm', name)
        for r in self.of['school']:
            for short in {fold(r['values'].get('Business school', '')), re.sub(r'\b(university of|university|college)\b', '', fold(title_of(r))).strip()}:
                short = plain(short)
                if short and len(short) > 3 and (len(short.split()) == 1 or short in ('kenan flagler', 'boston')) and sum(f' {short} ' in f' {o} ' for o in full['school']) <= (short in plain(title_of(r)).split()):
                    self.called(short, 'school', title_of(r))
        for t, field in PLACES.items():
            for r in self.of[t]:
                for city in cities(r['values'].get(field, '')):
                    if city:
                        self.called(plain(city), 'place', city)
        for words, city in CITIES.items():
            if plain(city) in self.names:
                self.called(plain(words), 'place', city)

    def called(self, words, kind, name):
        self.names.setdefault(words, {}).setdefault(kind, name)

    def parent(self, r, type_):
        """The record of the firm or university that this one belongs to."""
        if not hasattr(self, 'above'):
            self.above = {(t, title_of(x)): x for t in ('firm', 'school') for x in self.of[t]}
        return self.above.get((type_, r['values'].get('Firm' if type_ == 'firm' else 'School')))


def cities(text):
    """'Chicago, IL; New York, NY' is chicago and new york. A state or a country alone is not a city."""
    out = [fold(p.split(',')[0]) for p in re.split(r';| and ', text)]
    return [re.sub(r'^new york (new york|city)$', 'new york', c) for c in out if c not in ('united states', 'united kingdom', 'us', 'uk', 'england', 'remote', '')]


# ---- Reading a question ----
class Words:
    """What is left to understand. A part that is understood is taken out."""
    def __init__(self, text):
        self.text = f' {plain(text)} '

    def take(self, pattern):
        m = re.search(rf' (?:{pattern})(?= )', self.text)
        if m:
            self.text = re.sub(' +', ' ', f'{self.text[:m.start()]} . {self.text[m.end():]}')
        return m

    def has(self, pattern):
        return bool(re.search(rf' (?:{pattern})(?= )', self.text))


def span_of(w, today, back):
    """(first day, last day, how to say it), or None. `back`: the question looks at what happened, so 'this week' is the last seven days."""
    day, one = dt.timedelta(days=1), r'(\d{1,3}|a|' + '|'.join(NUMBERS) + ')'
    n = lambda x: 1 if x == 'a' else NUMBERS.get(x) if x in NUMBERS else int(x)
    size = lambda x, unit: n(x) * {'day': 1, 'week': 7, 'month': 30}[unit]
    ago = lambda d, say='': (today - d * day, today, say or f'in the last {d} days')
    ahead = lambda d, say='': (today, today + d * day, say or f'in the next {d} days')
    if m := w.take(rf'(?:in |within |over |during )?(?:the )?(?:last|past|previous) {one} (day|week|month)'):
        return ago(size(m[1], m[2]))
    if m := w.take(rf'(?:in |within |over |during )?(?:the )?(?:next|coming|following) {one} (day|week|month)') or w.take(rf'(?:in|within) (?:the )?{one} (day|week|month)'):
        return ahead(size(m[1], m[2]))
    if w.take('today|tonight'):
        return today, today, 'today'
    if w.take('tomorrow'):
        return today + day, today + day, 'tomorrow'
    if w.take('yesterday'):
        return today - day, today - day, 'yesterday'
    if w.take('(?:in |over )?(?:the )?(?:last|past) week|recently|lately|latest|recent'):
        return ago(7)
    if w.take('(?:in |over )?(?:the )?(?:last|past) month'):
        return ago(30)
    sunday = today + (6 - today.weekday()) * day
    if w.take('(?:in |during )?(?:the |this )(?:current )?week'):
        return ago(7) if back else (today, sunday, f'by Sunday, {nice(sunday.isoformat())}')
    if w.take('(?:in |during )?(?:the )?next week'):
        return sunday + day, sunday + 7 * day, f'next week, {nice((sunday + day).isoformat())} to {nice((sunday + 7 * day).isoformat())}'
    month = lambda y, m: (dt.date(y, m, 1), dt.date(y, m, calendar.monthrange(y, m)[1]))
    if w.take('(?:in |during |by |before )?(?:the )?(?:this month|end of (?:the |this )?month)'):
        a, b = month(today.year, today.month)
        return (a, today, 'this month') if back else (today, b, f'by {nice(b.isoformat())}')
    if w.take('(?:in |during )?(?:the )?next month'):
        a, b = month(today.year + today.month // 12, today.month % 12 + 1)
        return a, b, f'in {a:%B}'
    if w.take('(?:in |during |by |before )?(?:the )?(?:this year|end of (?:the |this )?year)'):
        return (dt.date(today.year, 1, 1), today, 'this year') if back else (today, dt.date(today.year, 12, 31), 'by Dec 31')
    if m := w.take(r'(?:in|during) (20\d\d)'):
        return dt.date(int(m[1]), 1, 1), dt.date(int(m[1]), 12, 31), f'in {m[1]}'
    if w.take('soon|shortly|coming up|upcoming'):
        return ahead(14)

    def date(m, d, y=None):
        try:
            if y:
                return dt.date(int(y), MONTHS[m], int(d))
            near = [dt.date(today.year + i, MONTHS[m], int(d)) for i in (-1, 0, 1)]
        except ValueError:
            raise NoFit('that date does not exist') from None
        return next(x for x in reversed(near) if x <= today) if back else next(x for x in near if x >= today)
    on = rf'{MONTH} (\d{{1,2}})(?: ?(?:st|nd|rd|th))?(?: (20\d\d))?'
    if m := w.take(rf'(?:between |from )?(?:the )?{on} (?:and|to|through|until) (?:{MONTH} )?(\d{{1,2}})(?: (20\d\d))?'):
        a, b = date(m[1], m[2], m[3]), date(m[4] or m[1], m[5], m[6])
        if b < a:
            raise NoFit('those two dates are not in order')
        return a, b, f'from {nice(a.isoformat())} to {nice(b.isoformat())}'
    if m := w.take(rf'(since|after|from|by|before|until|through|on) {on}') or w.take(rf'()(?:the )?{on}'):
        d, how = date(m[2], m[3], m[4]), m[1]
        if how in ('since', 'after', 'from'):
            a = d + day * (how == 'after')
            return (a, today, f'since {nice(d.isoformat())}') if back else (a, a + 400 * day, f'{how} {nice(d.isoformat())}')
        if how in ('', 'on'):
            return d, d, f'on {nice(d.isoformat())}'
        d -= day * (how == 'before')
        return today, d, f'by {nice(d.isoformat())}'
    if m := w.take(rf'(?:(since|on|by|before|until) )?({"|".join(DAYS)})'):
        d = today - ((today.weekday() - DAYS[m[2]]) % 7) * day if back or m[1] == 'since' else today + ((DAYS[m[2]] - today.weekday()) % 7) * day
        how = m[1] or 'on'
        if how == 'since':
            return d, today, f'since {nice(d.isoformat())}'
        d -= day * (how == 'before')
        return (d if how == 'on' else today), d, f'{"on" if how == "on" else "by"} {nice(d.isoformat())}'
    if m := w.take(rf'(?:in|during|for|this|next) {MONTH}(?: (20\d\d))?'):
        y = int(m[2]) if m[2] else today.year + (0 if back else MONTHS[m[1]] < today.month) - (back and MONTHS[m[1]] > today.month)
        a, b = month(y, MONTHS[m[1]])
        return (a, b, f'in {a:%B}' + (f' {y}' if y != today.year and abs((a - today).days) > 200 else ''))
    return None


def choices(type_):
    """{words: (field, choices)} for a kind of record: its own lists from schema.json, then SAYS."""
    out = {}
    t = TYPES[type_]
    for f in t['fields']:
        if f['kind'] != 'list' or f['list'] in ('Yes / No', 'Requirement', 'Visa sponsorship', 'Confidence', 'Who may see', 'Status', 'Club status', 'Event status', 'Stage') or f['name'] not in t['filters']:
            continue
        for value in SCHEMA['lists'][f['list']]:
            if fold(value) not in ('other', 'any', 'not stated', 'mixed', 'none', 'first', 'offer', 'club', 'program', 'programs', 'clubs', 'high', 'low', 'networking'):
                out.setdefault(plain(value), (f['name'], [value]))
        for words, value in SCHEMA['also'].get(f['list'], {}).items():
            out.setdefault(plain(words), (f['name'], [value]))
    if 'Firm type' not in [f['name'] for f in t['fields']] and any(x['name'] == 'Firm type' for x in t.get('worked', [])):
        for value in SCHEMA['lists']['Firm type']:
            if value != 'Other':
                out.setdefault(plain(value), ('Firm type', [value]))
    return out | {plain(k): v for k, v in SAYS.get(type_, {}).items() if set(v[1]) <= set(KINDS_OF if v[0] == 'Kind' and type_ == 'program' else SCHEMA['lists'].get('Firm type' if v[0] == 'Firm type' else (field_of(type_, v[0]) or {}).get('list', ''), []))}


def read(question, saved, about=None, base=None):
    """A question as {type, how, where, span, place, count}. Raises NoFit when a part of it is not understood."""
    text = re.sub(rf'\b(\d{{1,2}})(?:st|nd|rd|th)?(?: of)? {MONTH}\b', r'\2 \1', question, flags=re.I)  # 1 January
    if about:  # 'here' and 'this firm' are the record that is open
        for what, field, kind in (('firm|bank', 'Firm', 'firm'), ('university|school|college', 'School', 'school')):
            name = title_of(about) if about['type'] == kind else about['values'].get(field)
            if name:
                text = re.sub(rf'\bthis ({what})\b' + (r'|\bhere\b' if about['type'] == kind else ''), f'at {name}', text, flags=re.I)
        if re.search(r'\b(?:here|it|this(?! (?:week|month|year)))\b', text, re.I):
            raise NoFit(f'name what you mean, because it cannot be looked up from {TYPES[about["type"]]["one"]} records')
    w = Words(text)
    w.take('(?:tell|show|give|let) us')
    # Does it follow from the last answer? Not when 'they' or 'it' points back at something in the same sentence.
    kinds = '|'.join(re.escape(plain(p)) for t in TYPES if t != 'hiring' for p in words_for(t))
    names = lambda x: any(f' {n} ' in x for n, may in saved.names.items() if set(may) & {'firm', 'school'})
    start = r'^ (?:(?:and|only|just(?! open)|what about|how about|or) |which (?:one )?(?=of |is |are |do |have |close |closing |open |opened |closed |sponsor |recruit |take ))'
    refers = r' (?:those|them|these|they|their|it)(?= )|(?<= which) one(?= )'
    back = re.search(refers, w.text)
    if back and (names(w.text[:back.start() + 1]) or re.search(rf' (?:{kinds}|close|closing|open|opening|opened|closed|due|deadline) ', w.text[:back.start() + 1])):
        back = None
    m = re.search(start, w.text)
    more = bool(m and (not m[0].startswith(' which') or not w.has(kinds))) or bool(back)
    if back and not base:
        raise NoFit('name what you mean, because it does not follow from an answer of the records')
    more = more and bool(base)
    text = re.sub(r'(?<= open) one(?= )|(?<= other) one(?= )|(?<= closed) one(?= )|(?<= new) one(?= )', '', re.sub(refers, '', re.sub(start, ' ', w.text) if more else w.text))
    w = Words(text)
    if more and set(w.text.split()) <= {*SMALL, '.'}:
        raise NoFit('say what you want to know about it')
    q = dict(type='', how='', where={}, span=None, place='', firm='', school='', count=bool(w.has('how many|number of')))
    # Names first, the longest first: "Bank of America" is not a bank, and "Brown Gibbons Lang" is not Brown.
    either = []
    for words in sorted(saved.names, key=len, reverse=True):
        if f' {words} ' in w.text:
            if words in ('spring', 'summer', 'fall', 'winter') and set(saved.names[words]) == {'place'}:
                continue  # Spring is also a town, but nobody means it
            w.take(re.escape(words))
            either.append((words, saved.names[words]))
    # What it is about
    if m := w.take('close and open|open and close'):
        raise NoFit('ask about opening and closing one at a time')
    first = [(m.start(), -len(p), t, p) for t in TYPES if t != 'hiring' for p in words_for(t) if (m := re.search(rf' {plain(p)}(?= )', w.text))]
    q['type'] = min(first)[2] if first else ''
    funds = '|'.join(re.escape(plain(x)) for x in SCHEMA['lists'].get('Firm type', ()) if x != 'Other')
    if w.has(f'(?:which|what|how many|list|show|show me|show me all) (?:the )?(?:{funds})(?= (?:have|are|is|with|in|that|open|opened|opening|hire|sponsor|still|\\.) )'):
        q['type'] = 'firm'
    if q['type'] in ('interview', '') and w.take('ask|asked') and w.take('(?:in |at |during )?(?:an |the |their )?interview'):
        q['type'] = 'question'
    q['type'] = q['type'] or (base['type'] if more else '')
    ahead = w.take('next(?= deadline| to close| closing| to open| opening)|first|earliest|soonest') if w.has('close|closing|deadline|due|open|opening') else None
    if w.take('no longer open|(?:have |has |ha |already )?closed'):
        q['how'] = 'closed'
    elif w.take('(?:not|isn t|aren t)(?: yet)? open(?: yet)?|(?:haven t|hasn t|have not|has not|not)(?: yet)? opened|(?:will|about to|going to|expected to)(?: \\w+)? open|when (?:do|does|will) (?:\\. )*open|expected|opening day|opening date'):
        q['how'] = 'opens'
    elif w.text.split()[:1] and w.text.split()[0] in ('has', 'have') and w.take('opened'):
        q['how'] = 'open'
    elif w.take('when did (?:\\. )*(?:program |application )?open|(?:just |newly )?opened|newly open|just open|new(?= program| internship| role| job| posting)'):
        q['how'] = 'opened'
    elif not any('school' in e and 'place' not in e for _, e in either) and w.take('hiring|recruiting(?= .| now| for| in|$)') and not w.has('from'):
        q['how'] = 'open'
    elif w.take('hire from|recruit from|hire at|recruit at|hire|recruit on|hiring|recruit|place into|place at'):
        q['how'] = 'hires'
    elif w.take('no (?:saved |closing )?deadline|without (?:a |any )?(?:saved |closing )?deadline|(?:do not|don t|doesn t) have (?:a |any )?deadline|missing (?:a )?deadline'):
        q['how'], q['where']['Deadline'] = 'open', ['']
        w.take('open(?:ing)?')
    elif w.take('close|closing|due|deadline|expire|expiring|end|ending|cutoff|cut off|last day'):
        q['how'] = 'due'
        while w.take('open|deadline|due|close|closing|apply|application'):
            pass
    elif w.take('(?:accepting|accept|taking|take) application|open|opening|live'):
        q['how'] = 'open'
    if q['how'] == 'open' and f' {plain(question)} '.startswith((' when ', ' and when ')) or q['how'] == 'open' and ' opens ' in f' {fold(question)} ':
        q['how'] = 'opens'
    kind = q['type']
    if kind in ('club', 'event', 'calendar', 'search', 'headhunter', 'client', 'timing') and q['how'] in ('open', 'due', 'hires'):  # 'open to all', 'when does the term end' and 'clubs that recruit' are about something else
        w, ahead = Words(text), None
        for words, _ in either:
            w.take(re.escape(words))
        q['how'] = ''
    # Times
    q['span'] = span_of(w, saved.today, q['how'] in ('opened', 'closed'))
    w.take('next')  # what is next is what comes first in any answer
    if q['how'] == 'open' and q['span']:
        q['how'] = 'opens' if q['span'][1] > saved.today or q['span'][0] == saved.today else 'opened'
    # Choices
    if not kind and not q['how'] and w.has(funds):
        kind = 'firm'
    if not kind:
        for t in ('calendar', 'event', 'program'):
            if any(w.has(re.escape(p)) for p in choices(t)) and not (t == 'event' and q['how']):
                kind = t
                break
    kind = kind or ('program' if q['how'] in ('open', 'opens', 'opened', 'closed', 'due') or any('place' in e for _, e in either) and not any('firm' in e for _, e in either) else '')
    q['type'] = kind
    inner = q['inner'] = {}
    where = inner if kind == 'firm' and q['how'] in ('due', 'open', 'opens', 'opened') else q['where']
    if kind in ('program', 'firm') and q['how'] != 'hires':
        if w.take('(?:do|does)(?: not|n t) (?:offer |provide )?(?:visa )?sponsor(?:ship)?(?: visa)?|(?:no|without)(?: visa)? sponsorship|(?:don t|doesn t|not) sponsor(?: visa)?'):
            q['where']['Visa sponsorship' if kind == 'program' else 'Visa sponsorship stated'] = ['No']
        elif w.take('(?:offer |provide |with )?(?:visa )?sponsor(?:ship)?(?: for)?(?: visa)?|visa'):
            q['where']['Visa sponsorship' if kind == 'program' else 'Visa sponsorship stated'] = ['Yes']
    if kind == 'program' or where is inner:
        if w.take('(?:no|without)(?: a)? cover letter|(?:don t|do not|doesn t|does not) (?:need|ask for|require)(?: a)? cover letter'):
            where['Cover letter'] = ['Not asked']
        elif w.take('(?:need |require |ask for |with )?(?:a )?cover letter(?: required)?'):
            where['Cover letter'] = ['Required']
        for m in iter(lambda: w.take(r'(summer|spring|full time) (?:analyst |internship )?(20\d\d)|(20\d\d) (summer|spring|full time)'), None):
            season = f'{(m[1] or m[4]).capitalize().replace("Full time", "Full-time")} {m[2] or m[3]}'
            if season not in SCHEMA['lists']['Cycle']:
                raise NoFit(f'{season} is not one of the seasons saved here')
            where.setdefault('Cycle', []).append(season)
        if m := w.take(r'(?:class of )?(20\d\d)'):
            if m[0].strip().startswith('class'):
                raise NoFit('programs are saved by season, such as Summer 2028, not by graduating class')
            where['Cycle'] = [c for c in SCHEMA['lists']['Cycle'] if c.endswith(m[1])]
    if kind == 'club':
        w.take('(?:take|recruit|accept|admit)(?: new)? (?:member|student)|recruit|new member')
        if w.take('open to (?:all|everyone|anyone)'):
            q['where']['How it selects'] = ['Open to all']
    if kind in ('search', 'headhunter', 'client'):
        w.take('recruit|hire')
    if kind == 'calendar' and (m := w.take(r'(?:when (?:do|does|is) (?:the )?)?(?:\. )*(fall|winter|spring|summer) (?:term|semester|quarter|class)(?: (start|begin|end|finish))?')):
        ends = {'start': ['start'], 'begin': ['start'], 'end': ['end'], 'finish': ['end']}.get(m[2], ['start', 'end'])
        q['where']['Item'] = [f'{m[1].capitalize()} term {e}s' for e in ends]
    for k, into in ((kind, q['where']), ('program', inner)) if where is inner else ((kind, q['where']),) if kind else ():
        said = choices(k)
        for words in sorted(said, key=len, reverse=True):
            if w.has(re.escape(words)):
                w.take(re.escape(words))
                field, values = said[words]
                have = into.setdefault(field, [])
                have += [v for v in values if v not in have]
        if 'Year of study' in into and k == 'program':
            into['Year of study'].append('Any')
    if kind:
        for p in sorted(words_for(kind), key=len, reverse=True):
            while w.take(re.escape(plain(p))):
                pass
        w.take('calendar|start|begin|end') if kind == 'calendar' else None
    # Which of its meanings a name has here
    here = 'hiring' if q['how'] == 'hires' else kind
    for words, may in either:
        order = ('firm', 'place', 'school') if here in ('program', 'firm') else ('firm', 'school', 'place') if here in ('search', 'client') else ('school', 'firm', 'place') if here or 'school' in may else ('firm', 'school', 'place')
        what = 'place' if 'place' in may and here in ('program', 'firm') and re.search(rf' in (?:[^.]* (?:and|or) )?{re.escape(words)} ', f' {plain(text)} ') else next(k for k in order if k in may)  # 'in DC' is the city, 'at DC' the firm
        if what == 'place' and here not in ('program', 'firm') and f' at {words} ' in f' {plain(text)} ' and any(words in x.split() for x in saved.near['school']):
            raise NoFit(unknown([words], saved))  # 'at Miami' is a university, 'in Miami' a city
        if what == 'school' and here in ('program', 'firm') and words in STATES:
            raise NoFit(BY_CITY)
        if q[what] and q[what] != may[what]:
            q[what] = [*(q[what] if isinstance(q[what], list) else [q[what]]), may[what]]
        else:
            q[what] = may[what]
    if kind == 'search':  # which of them recruit for a firm, or came to a university, is in the clients and the events
        kind = q['type'] = 'client' if q['firm'] else 'headhunter' if q['school'] or q['span'] else kind
        w.take('work|client|use|visit|came|event') if kind != 'search' else None
    # The other words for other kinds of record it may name in passing
    for p in ('interview', 'campus', 'bank', 'firm', 'program', 'university', 'school', 'club', 'finance', 'recruiting', 'update'):
        if kind and p in {'question': ('interview',), 'event': ('campus',), 'calendar': ('university', 'school'), 'club': ('finance', 'campus'), 'firm': ('program',) if q['how'] else (), 'hiring': ()}.get(kind, ()):
            w.take(plain(p))
    if q['how'] == 'hires':
        for p in ('firm', 'company', 'university', 'school', 'college', 'student', 'most', 'graduate'):
            w.take(p)
    left = [x for x in w.text.split() if x != '.' and x not in map(stem, SMALL) and x not in SMALL]
    if left:
        raise NoFit(unknown(left, saved))
    if more:
        same = q['type'] == base['type']
        if 'Firm type' in {**q['where'], **q['inner']}:  # other firms are meant
            base = dict(base, firm='')
        for k in ('where', 'inner') if same and q['type'] in ('program', 'firm') else ():  # "and full-time?" after "summer 2028 internships": a season of the other kind does not stay, nor a kind that the new season is not
            old, new = dict(base[k]), q[k]
            if 'Kind' in new and 'Cycle' in old and 'Cycle' not in new:
                old['Cycle'] = [c for c in old['Cycle'] if kind_of_season(c) in new['Kind']]
            if 'Cycle' in new and 'Kind' in old and 'Kind' not in new:
                old['Kind'] = [x for x in old['Kind'] if x in map(kind_of_season, new['Cycle'])]
            base = {**base, k: {n: v for n, v in old.items() if v}}
        kept = base if same else {k: '' if any(q[n] for n in ('firm', 'school', 'place')) else base[k] for k in ('firm', 'school', 'place')}
        q |= {k: v for k, v in kept.items() if not q[k]} | {k: {**base[k], **q[k]} for k in ('where', 'inner') if same}
    if ahead and not q['how']:
        raise NoFit('there is no way to look up what comes first there')
    return q


def unknown(left, saved):
    for x in left:
        if x in STATES or set(left) & set(NOT) or len(x) < 3:
            continue
        like = [n for t in saved.near.values() for words, n in t.items() if x in words.split()]
        if x not in NOT and 1 <= len(like) <= 6:
            return f'“{x}” could be {listed(sorted(like), "or")}, so write the whole name'
    if set(left) & STATES:
        return BY_CITY
    if any(x in NOT for x in left):
        return 'the records can only be asked for what something is, not for what it is not'
    return f'there is no way to look up {listed([f"“{x}”" for x in left[:3]], "or")}'


# ---- Answering ----
def fits(r, field, wanted, saved, today):
    value = held(r, field, saved)
    for x in wanted:
        if m := re.fullmatch(r'next (\d+) days', x):
            if is_day(value) and today.isoformat() <= value <= (today + dt.timedelta(days=int(m[1]))).isoformat():
                return True
        elif x in several(FIRM_TYPE if field == 'Firm type' else None, value):
            return True
    return False


def kind(values):
    """What a program is. A summer internship and a full-time job are never the same thing, whatever its name says."""
    season = values.get('Cycle', '').lower()
    return 'Discovery program' if season.startswith(('early insight', 'spring')) and values.get('Program type') != 'Off-cycle' else 'Full-time' if season.startswith('full') else 'Internship'


kind_of_season = lambda season: kind({'Cycle': season})


def kinds(rows):
    """'31 internships and 12 full-time jobs', or '' when the programs are all of one kind."""
    n = Counter(kind(r['values']) for r in rows if r['type'] == 'program')
    words = {'Internship': 'internship', 'Discovery program': 'discovery program', 'Full-time': 'full-time job'}
    return listed([some(n[k], words[k]) for k in KINDS_OF if n[k]]) if len(n) > 1 else ''


FIRM_TYPE = field_of('firm', 'Firm type')


def types_for(values, types):
    """Which of its firm's types a program is for: those that its name or division says, or else those that its track fits. All of them
    when neither tells. The page does the same: typesFor in ui/js/rules.js."""
    if len(types) < 2:
        return types
    text, rules = f'{values.get("Program name", "")} {values.get("Division", "")}', SCHEMA['forType']
    says = [t for t in types if t in rules and re.search(rf'\b(?:{rules[t]["says"]})\b', text, re.I)]
    return says or [t for t in types if values.get('Track') in rules.get(t, {}).get('tracks', ())] or types


def held(r, field, saved):
    if field == 'Kind' and r['type'] == 'program':
        return kind(r['values'])
    if field == 'Firm type' and r['type'] != 'firm':
        firm = saved.parent(r, 'firm') or {'values': {}}
        return '; '.join(types_for(r['values'], several(FIRM_TYPE, firm['values'].get(field, ''))))
    v = r['values'].get(field, '')
    if field == 'Visa sponsorship' and v in ('', 'Not stated'):  # the firm's own rule stands in, as it does in the list
        v = (saved.parent(r, 'firm') or {'values': {}})['values'].get('Visa sponsorship stated', '')
        if v in ('', 'Not stated'):  # or what its other postings in the US say, when two or more speak of it and all agree
            us = [x['values'] for x in saved.of['program'] if x['values'].get('Firm') == r['values'].get('Firm') and x['values'].get('Region') == 'US'] if r['values'].get('Region') == 'US' else []
            said = [x['Visa sponsorship'] for x in us if x.get('Visa sponsorship', '') not in ('', 'Not stated')]
            v = said[0] if len(said) > 1 and len(set(said)) == 1 else ''
        return v
    return v


def narrow(q, saved, type_='', could=lambda r: r['values'].get('Status') not in CLOSED):
    """(records that fit, sentences about records left out only because something is blank, `where` for a list or None).
    `could` says which of those left out would have been in the answer."""
    kind, tests, where = type_ or q['type'], [], {}
    for field, wanted in q['where'].items():
        tests.append((field, lambda r, f=field, v=wanted: fits(r, f, v, saved, saved.today), lambda r, f=field: held(r, f, saved)))
        where[field] = wanted
    for what, field in (('firm', 'Firm'), ('school', 'School')):
        if kind == 'client' and what == 'firm':
            field = 'Client'
        if q[what] and what != kind:
            if not field_of(kind, field):
                raise NoFit(f'{kind_of(kind, 2)} are not saved by {TYPES[what]["one"]}')
            names = q[what] if isinstance(q[what], list) else [q[what]]
            tests.append((field, lambda r, f=field, v=names: r['values'].get(f) in v, lambda r: 'known'))
            where[field] = names
        elif q[what]:
            names = q[what] if isinstance(q[what], list) else [q[what]]
            tests.append((field, lambda r, v=names: title_of(r) in v, lambda r: 'known'))
            where[TYPES[kind]['title']] = names
    if q['place']:
        places = q['place'] if isinstance(q['place'], list) else [q['place']]
        if kind in PLACES:
            field, at = PLACES[kind], lambda r: r
        elif field_of(kind, 'School'):
            field, at = 'City', lambda r: saved.parent(r, 'school') or {'values': {}}
        else:
            raise NoFit(f'{kind_of(kind, 2)} are not saved by city')
        near = lambda r: any(f'{c} '.startswith(p + ' ') for c in cities(at(r)['values'].get(field, '')) for p in places)
        tests.append((field if kind in PLACES else 'city', near, lambda r: at(r)['values'].get(field, '')))
        if kind in PLACES:
            where[field] = sorted({r['values'].get(field, '') for r in saved.of[kind] if near(r)})
        else:
            where = None
    rows, short = [], Counter()
    for r in saved.of[kind]:
        failed = [t for t in tests if not t[1](r)]
        if not failed:
            rows.append(r)
        elif all(not t[2](r) and '' not in (q['where'].get(t[0]) or ()) for t in failed):
            short[failed[0][0]] += bool(could(r))
    gone = [(f, n) for f, n in short.most_common(2) if n]
    blank = [listed([f'{some(n, "more has", "more have") if not i else f"{n:,}"} “{f if f != "city" else "City"}” blank' for i, (f, n) in enumerate(gone)]) + f', so {"it" if sum(n for _, n in gone) == 1 else "they"} may fit too.'] if gone else []
    return rows, blank, where


either_of = lambda vs: 'banks' if vs == BANKS else 'boutiques' if vs == BOUTIQUES else listed([v for v in vs if v != 'Any'], 'or')


def said(q, n, adjective=''):
    """'9 open programs at Evercore in New York (Summer 2028)': how the question was understood."""
    many = lambda x: listed(x if isinstance(x, list) else [x])
    notes = [either_of(vs) for f, vs in q['where'].items() if f not in ('Deadline', 'Visa sponsorship', 'Visa sponsorship stated', 'Cover letter') and vs != ['']]
    notes += [{'Yes': 'visa sponsorship', 'No': 'no visa sponsorship'}[q['where'][f][0]] for f in ('Visa sponsorship', 'Visa sponsorship stated') if f in q['where']]
    notes += [{'Required': 'cover letter required', 'Not asked': 'no cover letter'}[q['where']['Cover letter'][0]]] if 'Cover letter' in q['where'] else []
    cased = lambda c: many([x.title() for x in (c if isinstance(c, list) else [c])])
    return f'{n or "No"} '.replace(str(n), f'{n:,}', 1) + (adjective + ' ' if adjective else '') + kind_of(q['type'], n or 2) + (f' at {many(q["firm"])}' if q['firm'] and q['type'] != 'firm' else '') + (f' at {many(q["school"])}' if q['school'] and q['type'] != 'school' else '') + (f' in {cased(q["place"])}' if q['place'] else '') + (f' ({"; ".join(notes)})' if notes else '')


def reply(text, rows=(), view=None, next_=(), split=True):
    if split and (mixed := kinds(rows)):  # a list of both says how many of each, before anything else could be read as one of them
        end = re.search(r'(?<!\b[A-Z])(?<!\bCo)(?<!\bSt)(?<!\bWm)(?<!\bInc)(?<!\bLtd)(?<!\bCorp)(?<!\bBros)\.(?=\s|$)', text)  # not the one in "J.P. Morgan"
        first, more = (text[:end.start()], text[end.end():]) if end else (text, '')
        text = f'{first}: {mixed}.{more}'
    return dict(text=text, records=[r['id'] for r in rows][:5000], view=view, next=[x for x in next_ if x][:3])


def by_day(field):
    return lambda r: (not r['values'].get(field), r['values'].get(field, ''), name_of(r))


def when(rows, field, span):
    a, b = span[0].isoformat(), span[1].isoformat()
    return sorted((r for r in rows if a <= r['values'].get(field, '') <= b), key=by_day(field))


def dates(field, rows, span, today):
    """The same days as a filter of a list."""
    return [f'next {(span[1] - today).days} days'] if span[0] == today else sorted({r['values'][field] for r in rows})


def due(q, saved):
    today = saved.today
    late = dt.timedelta(days=4000)
    span = q['span'] or (today, today + late, '')
    rows, blank, where = narrow(q, saved, could=lambda r: when([r], 'Deadline', span) and (span[1] < today or r['values'].get('Status') == 'Opened'))
    if span[1] < today:
        rows = when(rows, 'Deadline', span)
        return reply(' '.join([f'{said(q, len(rows))} had a deadline {span[2]}.', *blank]), rows, None, EXAMPLES[:2])
    live = [r for r in rows if r['values'].get('Status') == 'Opened']
    good, unsure = when(live, 'Deadline', span), when([r for r in rows if r['values'].get('Status') not in ('Opened', *CLOSED)], 'Deadline', span)
    none = [r for r in live if not r['values'].get('Deadline')]
    n = len(good)
    text = f'{said(q, n, "open")} {"closes" if n == 1 else "close"} {span[2]}.' if span[2] else f'{said(q, n, "open")} {"has" if n == 1 else "have"} a deadline ahead.'
    if good and span[0] != span[1]:
        soon = good[0]['values']['Deadline']
        same = list(dict.fromkeys(r['values']['Firm'] for r in good if r['values']['Deadline'] == soon))
        text += f' The {"first closes" if n > 1 else "deadline is"} {"on " if n > 1 else ""}{nice(soon)}{f", at {listed(same)}" if n > 1 and len(same) <= 3 and not q["firm"] else ""}.'
    if unsure:
        text += f' {some(len(unsure), "more has", "more have")} a deadline {"then" if span[2] else "ahead"}, but it is not known whether {"it is" if len(unsure) == 1 else "they are"} open.'
    if none:
        text += f' {some(len(none), "open program has", "open programs have")} no deadline saved{" that fits this" if where else ""}, so check {"it" if len(none) == 1 else "those"} too.' if not where else f' {some(len(none), "open one", "open ones")} like that {"has" if len(none) == 1 else "have"} no deadline saved.'
    view = dict(type='program', where={**where, 'Status': ['Opened'], 'Deadline': dates('Deadline', good, span, today) if span[2] else ['next 400 days']}, sort='Deadline') if where is not None and good else None
    return reply(' '.join([text, *blank]), good or none[:0], view, ['What closes in the next 30 days?' if 'next 30' not in span[2] else 'What closes in the next 14 days?', 'Which open programs have no deadline?' if none else '', 'What changed this week?'])


def opened(q, saved):
    if not q['span'] and q['firm']:
        q = dict(q, span=(dt.date(2000, 1, 1), saved.today, 'so far'))
    span = q['span'] or (saved.today - dt.timedelta(days=14), saved.today, 'in the last 14 days')
    rows, blank, where = narrow(q, saved, could=lambda r: when([r], 'Opened on', span))
    good = when(rows, 'Opened on', span)[::-1]
    unknown_ = sum(r['values'].get('Status') == 'Opened' and not r['values'].get('Opened on') for r in rows)
    shut = sum(r['values'].get('Status') == 'Closed' for r in good)
    days = [nice(d) for d in dict.fromkeys(r['values']['Opened on'] for r in good)]
    text = f'{said(q, len(good))} opened {span[2]}' + (f', {"on " + listed(days[::-1]) if len(days) < 4 else "the latest on " + days[0]}.' if good and q['firm'] else '.') + (f' {some(shut, "is", "are")} closed again.' if shut else '') + (f' {some(unknown_, "open program has", "open programs have")} no opening day saved.' if unknown_ else '')
    view = dict(type='program', where={**where, 'Opened on': sorted({r['values']['Opened on'] for r in good})}, sort='Opened on') if where is not None and good else None
    return reply(' '.join([text, *blank]), good, view, ['What closes in the next 14 days?', 'What changed this week?'])


def opens(q, saved):
    today, span = saved.today, q['span']
    rows, blank, where = narrow(q, saved, could=lambda r: r['values'].get('Status') in ('Expected', 'Estimated'))
    wait = [r for r in rows if r['values'].get('Status') in ('Expected', 'Estimated')]
    firms = {r['values'].get('Firm') for r in rows} if any((q['where'], q['place'], q['firm'])) else None
    days = sorted((x for x in saved.seen.get('openings', []) if x['on'] >= today.isoformat() and (not span or span[0].isoformat() <= x['on'] <= span[1].isoformat()) and (firms is None or x['firm'] in firms or x['firm'] == q['firm'])), key=lambda x: x['on'])
    dated = list(dict.fromkeys(f'{x["firm"]} on {nice(x["on"])}' for x in days))
    text = f'{some(len(dated), "opening day is", "opening days are")} announced{" " + span[2] if span else ""}: {listed(dated)}.' if dated else f'No opening day is announced{" " + span[2] if span else ""}{f" for {listed(q["firm"] if isinstance(q["firm"], list) else [q["firm"]])}" if q["firm"] else ""}.'
    ago = []
    if span:
        for r in wait:
            last = r['values'].get('Opened last year', '')
            if is_day(last):
                try:
                    again = dt.date.fromisoformat(last).replace(year=dt.date.fromisoformat(last).year + 1)
                except ValueError:
                    continue
                if span[0] <= again <= span[1]:
                    ago.append(r)
        if ago:
            text += f' {some(len(ago), "more program", "more programs")} not open yet opened at that time last year{": " + kinds(ago) if kinds(ago) else ""}.'
    text += f' {said(q, len(wait))} {"is" if len(wait) == 1 else "are"} expected but not open yet' + (', most without a day' if len(wait) > 5 and span else '') + (f': {kinds(wait)}.' if kinds(wait) else '.')
    now = [r for r in rows if r['values'].get('Status') == 'Opened'] if q['firm'] else []
    if now:
        text += f' {some(len(now), "is", "are")} open already{": " + kinds(now) if kinds(now) else ""}.'
    view = dict(type='program', where={**where, 'Status': ['Expected', 'Estimated']}, sort='Firm') if where is not None and wait else None
    return reply(' '.join([text, *blank]), ago or sorted(wait or now, key=by_day('Firm')), view, ['What closes in the next 14 days?', 'What opened this week?'], split=False)


def firms_with(q, saved):
    """Firms, by what their programs do: 'which banks have open programs in London'."""
    inner = dict(q, type='program', where=q['inner'])
    firm = dict(q, place='', how='')
    allowed = {title_of(r) for r in narrow(firm, saved)[0]}
    got = {'due': due, 'opened': opened, 'opens': opens, 'open': plain_list}[q['how']](inner, saved)
    n = Counter(name for i in got['records'] if (name := saved.by_id[i]['values'].get('Firm')) in allowed)
    rows = [r for r in saved.of['firm'] if title_of(r) in n]
    rows.sort(key=lambda r: (-n[title_of(r)], title_of(r)))
    does = {'due': f'a program that closes {q["span"][2]}' if q['span'] else 'a program with a deadline ahead', 'opened': f'a program that opened {(q["span"] or (0, 0, "in the last 14 days"))[2]}', 'opens': 'a program that is expected but not open yet', 'open': 'an open program'}[q['how']]
    if q['inner']:
        does += f' ({"; ".join(either_of(vs) for vs in q["inner"].values())})'
    if q['place']:
        does += f' in {listed([c.title() for c in (q["place"] if isinstance(q["place"], list) else [q["place"]])])}'
    text = f'{said(firm, len(rows))} {"has" if len(rows) == 1 else "have"} {does}.'
    if rows:
        text += f' The most: {listed([f"{title_of(r)} ({n[title_of(r)]})" for r in rows[:3]])}.'
    return reply(text, rows, None, ['What closes in the next 14 days?'])


def plain_list(q, saved):
    """Records that fit, with nothing asked about time: 'clubs at Michigan', 'open Summer 2028 programs in London'."""
    kind, today = q['type'], saved.today
    if q['how'] == 'open':
        q = dict(q, where={**q['where'], 'Status': ['Opened']})
    rows, blank, where = narrow(q, saved)
    day = DATES.get(kind)
    shown = dict(q, where={k: v for k, v in q['where'].items() if k != 'Status'})
    extra = ''
    if q['span']:
        if not day or kind == 'program':
            raise NoFit(f'say whether you mean {"what closes or what opens" if kind == "program" else "something with a date"}')
        rows = when(rows, day, q['span'])
        text = f'{said(shown, len(rows))} {"is" if len(rows) == 1 else "are"} saved {q["span"][2]}.'
        if where is not None and rows:
            where[day] = dates(day, rows, q['span'], today)
    else:
        rows = sorted(rows, key=lambda r: ((r['values'].get(day, '') < today.isoformat()) if day and r['values'].get(day) else 1, *by_day(day or TYPES[kind]['title'])(r)))
        text = f'{said(shown, len(rows), "open" if q["how"] == "open" else "")} {"is" if len(rows) == 1 else "are"} saved' + (' without a deadline.' if q['where'].get('Deadline') == [''] else '.')
        if day and kind != 'program' and rows:
            n = sum(r['values'].get(day, '') >= today.isoformat() for r in rows)
            extra = f' {some(n, "is", "are")} still ahead.' if n else ' All of them are in the past or have no date.'
        elif kind == 'program' and q['how'] != 'open' and rows:
            rows.sort(key=lambda r: r['values'].get('Status') != 'Opened')
            extra = ' ' + parts(rows, 'Status', dict(Opened='open', Expected='expected', Estimated='estimated', Closed='closed', **{'Not known': 'not known', '': 'not known'}))
        elif kind == 'program' and rows and '' not in q['where'].get('Deadline', ()):
            n = [r for r in rows if r['values'].get('Deadline', '') >= today.isoformat()]
            extra = f' {some(len(n), "has", "have") if n else "None has"} a deadline ahead' + (f', the first on {nice(min(r["values"]["Deadline"] for r in n))}.' if n else '.')
        elif rows and TYPES[kind].get('group') and TYPES[kind]['group'] not in q['where'] and len(rows) > 6:
            extra = ' ' + parts(rows, TYPES[kind]['group'])
    if day and kind != 'program' and 0 < len(rows) <= 8:  # few enough to say when
        end = 'Ends' if field_of(kind, 'Ends') else ''
        several = len({r['values'].get('School') for r in rows}) > 1
        extra += '\n\n' + '\n'.join(f'- {link(r, title_of(r))}' + (f', {r["values"].get("School", "")}' if several else '') + (f': {nice(r["values"][day])}' if is_day(r['values'].get(day)) else ': no date') + (f' to {nice(r["values"][end])}' if end and is_day(r['values'].get(end)) else '') for r in rows)
    view = dict(type=kind, where=where, sort=day or TYPES[kind].get('sort', '')) if where is not None and rows else None
    name = q['school'] or q['firm']
    more = [f'What is saved about {name}?' if name and isinstance(name, str) else '', 'What closes in the next 14 days?', 'What changed this week?']
    return reply(' '.join([text, *([extra.strip()] if extra and not extra.startswith('\n') else []), *blank]) if '\n' not in extra else ' '.join([text, *blank]) + ' ' * (extra[0] != '\n') + extra.lstrip(' '), rows, view, more)


def parts(rows, field, words=None):
    n = Counter((words or {}).get(r['values'].get(field, ''), r['values'].get(field, '')) for r in rows)
    top = [(k, c) for k, c in n.most_common(5) if k]
    if words:
        return f'{listed([f"{c:,} {k}" for k, c in top])}.'.capitalize() if len(top) > 1 else f'All are {top[0][0]}.' if len(rows) > 1 else f'It is {top[0][0]}.'
    return f'By {field[0].lower() + field[1:]}: {listed([f"{k} ({c:,})" for k, c in top])}.' if top else ''


def hires(q, saved):
    if set(q['where']) - {'Firm type'} or q['span']:
        raise NoFit('who hires where is saved by firm and university only')
    q = dict(q, type='hiring')
    if not (q['firm'] or q['school']) or q['place']:
        raise NoFit('name the firm or the university')
    rows = narrow(q, saved)[0]
    number = lambda r: int(re.sub(r'\D.*', '', r['values'].get('Hires', '').replace(',', '')) or 0)
    rows.sort(key=lambda r: (-number(r), r['values'].get('Firm', ''), r['values'].get('School', '')))
    other = 'Firm' if q['school'] else 'School'
    names = list(dict.fromkeys(r['values'][other] for r in rows if r['values'].get(other)))
    best = {}
    for r in rows:
        if number(r) and r['values'].get(other):
            best.setdefault(r['values'][other], f'{r["values"][other]} ({some(number(r), "hire")}{", " + r["values"]["Years"] if r["values"].get("Years") else ""})')
    top = list(best.values())[:3]
    here = listed([x for n in ('firm', 'school') if q[n] for x in (q[n] if isinstance(q[n], list) else [q[n]])])
    text = f'{some(len(rows), "saved link shows", "saved links show")} who hires where for {here}, across {some(len(names), "firm" if other == "Firm" else "university", "firms" if other == "Firm" else "universities")}.' if rows else f'Nothing is saved about hiring for {here}.'
    if top:
        text += f' The most hires saved: {listed(top)}.'
    return reply(text, rows, dict(type='hiring', where=narrow(q, saved)[2], sort='School') if rows and not q['where'] else None, [f'What is saved about {q["school"] or q["firm"]}?' if isinstance(q['school'] or q['firm'], str) else ''])


def closed(q, saved):
    rows, blank, where = narrow(q, saved, could=lambda r: r['values'].get('Status') == 'Closed')
    if not q['span']:
        good = [r for r in rows if r['values'].get('Status') == 'Closed']
        live = sum(r['values'].get('Status') == 'Opened' for r in rows)
        text = f'{said(q, len(good), "closed")} {"is" if len(good) == 1 else "are"} saved.' + (f' {some(live, "is", "are")} open.' if live and (q['firm'] or not good) else '')
        view = dict(type='program', where={**where, 'Status': ['Closed']}, sort='Deadline') if where is not None and good else None
        return reply(' '.join([text, *blank]), good, view, ['What closes in the next 14 days?', 'What changed this week?'])
    a, b = q['span'][0].isoformat(), min(q['span'][1], saved.today - dt.timedelta(days=1)).isoformat()
    down = {x['record'] for x in happened(saved, q['span']) if x.get('field') == 'Status' and x.get('value') == 'Closed'}
    rows = [r for r in rows if r['values'].get('Status') == 'Closed' and (r['id'] in down or a <= r['values'].get('Deadline', '') <= b)]
    return reply(f'{said(q, len(rows))} closed {q["span"][2]}: the deadline passed, or the firm took the posting down.' if rows else f'No programs that closed {q["span"][2]} are saved{f" for {listed(q["firm"] if isinstance(q["firm"], list) else [q["firm"]])}" if q["firm"] else ""}.', rows, None, ['What changed this week?', 'What closes in the next 14 days?'])


def happened(saved, span):
    local = lambda at: dt.datetime.fromisoformat(at).astimezone().date()
    return [x for x in saved.seen['activity'] if not x.get('undone') and x.get('record') in saved.by_id and span[0] <= local(x['at']) <= span[1]]


# ---- Questions of their own kind: (words, answer). Each gets the match, what is saved, and the record that is open.
def waiting(m, saved, about):
    l = saved.seen['queue']
    if not l:
        return reply('Nothing is waiting in Updates.', next_=EXAMPLES[:2])
    n = Counter(('new ' + kind_of(x['type'], 1) if x['kind'] == 'new' else f'{(x.get("column") or x.get("field") or "change")[0].lower() + (x.get("column") or x.get("field") or "change")[1:]} to check') for x in l)
    day = lambda x: (x.get('row') or x.get('values') or {}).get('Deadline', '') or (x.get('new', '') if x.get('column') == 'Deadline' else '')
    soon = sorted((x for x in l if is_day(day(x)) and day(x) >= saved.today.isoformat()), key=day)[:5]
    text = f'{some(len(l), "find waits", "finds wait")} in Updates: {listed([some(c, k, k.replace(" to check", "s to check") if k.endswith("check") else k + "s") for k, c in n.most_common(4)])}.'
    if soon:
        text += ' The first to close:\n\n' + '\n'.join(f'- {re.sub(r"[][|*]", "", x["label"])}, {nice(day(x))}' for x in soon)
    return reply(text, [saved.by_id[i] for i in dict.fromkeys(x.get('record') for x in l) if i in saved.by_id], None, ['What closes in the next 14 days?', 'What changed this week?'])


def changes(m, saved, about):
    w = Words(m.string[m.end():])
    span = span_of(w, saved.today, True) or (saved.today - dt.timedelta(days=7), saved.today, 'in the last 7 days')
    q = read(w.text.replace('.', ' '), saved, about) if [x for x in w.text.split() if x != '.' and x not in SMALL] else None
    if q and (q['how'] or q['span'] or q['type'] not in ('', 'program', 'firm')):
        raise NoFit('ask what changed, and when or at which firm')
    l = happened(saved, span)
    if q:
        inside = {r['id'] for r in narrow(q, saved, 'program')[0]} | {r['id'] for r in saved.of['firm'] if title_of(r) == q['firm']}
        l = [x for x in l if x['record'] in inside]
    loaded = {x['record'] for x in l if x['by'] == 'XLSX'}
    l = [x for x in l if x['by'] != 'XLSX']
    new = Counter(saved.by_id[x['record']]['type'] for x in l if not x.get('field'))
    was = [x for x in l if x.get('field')]
    to = lambda f, v='': len({x['record'] for x in was if x['field'] == f and (not v or x['value'] == v)})
    say = [f'{some(c, kind_of(k, 1), kind_of(k, 2))} added' for k, c in new.most_common(3)]
    say += [f'{some(n, word, many)}' for n, word, many in ((to('Status', 'Opened'), 'program opened', 'programs opened'), (to('Status', 'Closed'), 'program closed', 'programs closed'), (to('Deadline'), 'deadline saved or moved', 'deadlines saved or moved')) if n]
    rest = len(was) - sum(x['field'] in ('Status', 'Deadline') for x in was)
    say += [some(rest, 'other change')] if rest else []
    here = f' at {listed(q["firm"] if isinstance(q["firm"], list) else [q["firm"]])}' if q and q['firm'] else ''
    text = f'{listed(say)[0].upper() + listed(say)[1:]}{here} {span[2]}.' if say else f'Nothing changed{here} {span[2]}.'
    if loaded:
        text += f' {some(len(loaded), "record was", "records were")} also loaded from the workbooks.'
    moved = [x for x in was if x['field'] == 'Deadline' and is_day(x['value']) and x['value'] >= saved.today.isoformat()][:5]
    if moved:
        text += '\n\nDeadlines, newest first:\n\n' + '\n'.join(f'- {link(saved.by_id[x["record"]])}: {nice(x["value"])}' + (f', was {nice(x["old"])}' if is_day(x.get('old')) else '') for x in moved)
    order = dict.fromkeys([x['record'] for x in was] + [x['record'] for x in l])
    return reply(text, [saved.by_id[i] for i in order], None, ['What closes in the next 14 days?', 'What opened this week?', 'What is waiting in Updates?'])


def no_questions(m, saved, about):
    have = {r['values'].get('Firm') for r in saved.of['question']}
    busy = Counter(r['values'].get('Firm') for r in saved.of['program'] if r['values'].get('Status') == 'Opened')
    rows = sorted((r for r in saved.of['firm'] if title_of(r) not in have), key=lambda r: (-busy[title_of(r)], title_of(r)))
    return reply(f'{len(rows):,} of {some(len(saved.of["firm"]), "firm")} have no interview question saved. Those with the most open programs come first.', rows, None, ['Which firms have open programs?', 'How many questions are saved?'])


def missing(m, saved, about):
    if not about:
        raise NoFit('open a record first, then ask what is missing')
    gone = [f['name'] for f in TYPES[about['type']]['fields'] if not about['values'].get(f['name'])]
    return reply(f'{link(about)} has {some(len(gone), "blank")}: {listed(gone)}.' if gone else f'Nothing is blank on {link(about)}.', [about])


def hello(m, saved, about):
    return reply('Hello. I can look things up in your saved records: what closes or opens, what changed, what waits in Updates, and what is saved by firm, city, season or university.', next_=EXAMPLES[:3])


def told(m, saved, about):
    """'Tell me about X', 'what does X have', or only a name."""
    text = re.sub(r'[?.!]+\s*$', '', m.string).strip()
    name = re.sub(r'^(?:please )?(?:tell me (?:more )?about|what (?:do we (?:have|know)|is saved) (?:on|about|for)|what do you (?:have|know) (?:on|about)|summari[sz]e|give me a summary of|show me|show|who is|what is)\s+', '', text, flags=re.I)
    name = re.sub(r'^(?:what does|what do) (.+?) (?:have|do)(?: saved| here)?$', r'\1', name, flags=re.I)
    if about and re.fullmatch(r'(?:this|it|here)(?: \w+)?|what this .*', name, re.I):
        return card(about, saved)
    may = saved.names.get(plain(name), {})
    for t in ('firm', 'school'):
        if t in may:
            return card(next(r for r in saved.of[t] if title_of(r) == may[t]), saved)
    bare = lambda x: plain(re.sub(r'\(.*?\)', '', x))
    same = [r for r in saved.records if r['type'] in ('club', 'program', 'event', 'material', 'question') and plain(name) and plain(name) in (plain(title_of(r)), bare(title_of(r)), plain(name_of(r)))]
    if len(same) == 1:
        return card(same[0], saved)
    if same:
        return reply(f'{len(same)} records have that name.', same)
    return None


def card(r, saved):
    v, name = r['values'], title_of(r)
    today = saved.today.isoformat()
    if r['type'] in ('firm', 'school'):
        field = 'Firm' if r['type'] == 'firm' else 'School'
        mine = {t: [x for x in saved.of[t] if field_of(t, field) and x['values'].get(field) == name] for t in TYPES if t != r['type']}
        what = [v.get('Firm type', '').replace('; ', ', ') or v.get('Standing'), v.get('Business school'), v.get('HQ') or v.get('City')]
        text = link(r) + (f': {", ".join(x for x in what if x)}.' if any(what) else ' is saved.')
        text += ' ' + ('It has ' + listed([some(len(l), kind_of(t, 1), kind_of(t, 2)) for t, l in mine.items() if l]) + ' saved.' if any(mine.values()) else 'Nothing else is saved about it.')
        if r['type'] == 'firm':
            live = [x for x in mine['program'] if x['values'].get('Status') == 'Opened']
            ahead = sorted(x['values']['Deadline'] for x in live if x['values'].get('Deadline', '') >= today)
            if mine['program']:
                text += f' {some(len(live), "program is", "programs are")} open' + (f', and the next deadline is {nice(ahead[0])}.' if ahead else ', and no deadline ahead is saved.' if live else '.')
            days = [x['on'] for x in saved.seen.get('openings', []) if x['firm'] == name and x['on'] >= today]
            if days:
                text += f' Applications open on {nice(min(days))}, as announced.'
            rows = sorted(mine['program'], key=lambda x: (x['values'].get('Status') != 'Opened', x['values'].get('Deadline', '') < today, x['values'].get('Deadline', '')))
            return reply(text, rows or [r], dict(type='program', where={'Firm': [name]}, sort='Deadline') if rows else None, [f'What is the interview process at {name}?' if mine['interview'] else '', f'Which universities does {name} hire from?' if mine['hiring'] else '', f'What changed at {name} this week?'])
        rows = mine['club']
        return reply(text, rows or [r], dict(type='club', where={'School': [name]}, sort='Club') if rows else None, [f'Which firms hire from {name}?' if mine['hiring'] else '', f'Which campus events are at {name}?' if mine['event'] else '', f'When are exams at {name}?' if mine['calendar'] else ''])
    show = [(f['name'], v[f['name']]) for f in TYPES[r['type']]['fields'] if v.get(f['name']) and f['name'] != TYPES[r['type']]['title'] and f['kind'] != 'link']
    clean = lambda x: nice(x) if is_day(x) else re.sub(r'[][|*]', '', re.sub(r'\s+', ' ', x if len(x) <= 240 else x[:240].rsplit(' ', 1)[0] + '…'))
    gone = sum(not v.get(f['name']) for f in TYPES[r['type']]['fields'])
    return reply(f'{link(r)}\n\n' + '\n'.join(f'- **{n}**: {clean(x)}' for n, x in show[:12]) + (f'\n\n{some(gone, "field is", "fields are")} blank.' if gone else ''), [r], None, ['What is still missing here?'])


OWN = [
    (r'^(?:hello|hi|hey|good (?:morning|afternoon|evening))\b(?: there)?(?:[ ,]*how are you(?: today| doing)?)?[?.! ]*$|^(?:help|what can you (?:do|answer))\b.{0,20}$', hello),
    (r'^(?:what(?:’s|\'s| is| are)?|how many(?: finds| things)?|show me what(?:’s|\'s| is)?|which finds)\s*(?:still )?(?:is |are |finds )?(?:wait(?:s|ing)?|in updates|need(?:s)? (?:my )?(?:approval|review)|to (?:approve|review))(?: for (?:me|approval|review))?(?: in| on)?(?: the)?(?: updates)?[?.! ]*$', waiting),
    (r'^(?:so )?(?:what(?:’s|\'s| is| has| have| was)?|show me what(?:’s|\'s| has)?|anything)(?: got| been)? (?:changed?|new|updated|happened|changes)\b', changes),
    (r'^which firms (?:still )?(?:need|have no|are missing|miss|lack) (?:interview )?questions[?.! ]*$', no_questions),
    (r'^(?:what|which fields)(?:’s|\'s| is| are)? (?:still )?(?:missing|blank)(?: here| about this \w+| from this \w+| on this \w+| for this \w+)?[?.! ]*$', missing),
    (r'^.*$', told),
]


def find(q, saved):
    if q['how'] == 'hires' or q['type'] == 'hiring':
        return hires(q, saved)
    if not q['type']:
        if q['firm'] or q['school']:
            raise NoFit('say what you want to know about it, such as its open programs')
        raise NoFit('say what to look for, such as programs, firms or clubs')
    if q['type'] == 'firm' and q['how'] in ('due', 'opened', 'opens', 'open'):
        return firms_with(q, saved)
    if q['how'] and q['type'] != 'program':
        raise NoFit(f'opening and closing days are saved for programs, not for {kind_of(q["type"], 2)}')
    return {'due': due, 'opened': opened, 'opens': opens, 'closed': closed}.get(q['how'], plain_list)(q, saved)


def answer(seen, question, about=None, before=(), today=None):
    """({text, records, view, next}, '') from the records, or (None, why not). `before`: earlier questions of this conversation answered the same way."""
    saved = Saved(seen, today or dt.date.today())
    question = re.sub(r'\s+', ' ', question).strip()
    about = saved.by_id.get(about)
    if len(question) > 300:
        return None, 'it is longer than a question the records alone can answer'
    try:
        for pattern, how in OWN:
            m = re.match(pattern, question, re.I)
            got = m and how(m, saved, about)
            if got:
                return got, ''
        base = None
        for q in before[-6:]:
            try:
                base = read(q, saved, about, base)
            except NoFit:
                base = None
        return find(read(question, saved, about, base), saved), ''
    except NoFit as e:
        return None, str(e)


def nearest(question, count=3):
    """Questions that do fit, those with the most words in common first."""
    words = set(plain(question).split()) - set(map(stem, SMALL))
    return sorted(EXAMPLES, key=lambda x: -len(words & set(plain(x).split())))[:count]
