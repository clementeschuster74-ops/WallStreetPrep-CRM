"""What people add, checked again here and turned into something the Updates page can approve.

The page (src/rules.js) checks a value while someone types. That is a convenience. This file is the control: it reads the
same schema.json, repeats every check, and never trusts what a message says about the saved data.

  read_message(text)                    the additions packed in a pasted message
  receive(items, records, queue, now)   puts them in the queue, in the shape the queue already uses

Nothing here opens a file other than the schema: store.py is the only writer.
`records` is [{id, type, values}], the same list the page is built from.
"""
import base64
import copy
import datetime as dt
import functools
import hashlib
import json
import re
import unicodedata
import zlib
from pathlib import Path
from urllib.parse import unquote_plus, urlsplit

HERE = Path(__file__).resolve().parent
SCHEMA = json.loads((HERE.parent / 'schema.json').read_text(encoding='utf-8'))
SHIPPED = copy.deepcopy(SCHEMA)  # as it came, before anyone here added fields or choices
TYPES = SCHEMA['types']
MOST = 2_000_000  # bytes a message may unpack to
LONG = 10_000  # characters in an answer or a summary
A = re.ASCII
SPACE = '[\\s\ufeff]'
LIVE = ('open', 'approved')


class Refused(Exception):
    """Says in plain words why nothing was done."""


# ---- Checking one value. Each of these has the same name and the same answers in src/rules.js; tests/cases.json holds both to it.

# A view folds the same few thousand names and links many times over. Only what goes in decides what comes out, so the answer
# is kept. Only for text, so that 0 and False never share an answer, and not for long text, so that what is kept stays small.
def fold(x):
    t = str(x if x is not None else '')
    return _fold(t) if len(t) <= 400 else _fold.__wrapped__(t)


@functools.lru_cache(65536)
def _fold(t):
    t = unicodedata.normalize('NFKD', t)
    t = re.sub('[\u0300-\u036f]', '', t).lower().replace('&', ' and ')
    return re.sub(r'[^a-z0-9]+', ' ', t).strip()


def field_of(type_, name):
    return next((f for f in TYPES[type_]['fields'] if f['name'] == name), None) if type_ in TYPES else None


MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']


def real(y, m, d):
    try:
        return dt.date(int(y), int(m), int(d)).isoformat() if 1800 <= int(y) <= 2100 else ''
    except ValueError:
        return ''


def read_date(text):
    """(value, problem). A year that was not given is never guessed, and neither is 3/4."""
    bad = 'Write a date, such as Jan 15, 2027.'
    t = re.sub(r'^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? ', '', text, flags=re.I)
    m = re.fullmatch(r'(\d{4})-(\d{1,2})-(\d{1,2})', t, A)
    if m:
        v = real(*m.groups())
        return v, '' if v else bad
    m = re.fullmatch(r'(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d{2})', t, A)
    if m:
        y = int(m[3]) + (2000 if int(m[3]) < 100 else 0)
        us, uk = real(y, m[1], m[2]), real(y, m[2], m[1])
        if us and uk and us != uk:
            return '', f'That could be {us} or {uk}. Write the month as a word.'
        return us or uk, '' if us or uk else bad
    m = re.fullmatch(r'([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?', t, A | re.I)
    word, day, year = m.groups() if m else ('', '', '')
    if not m:
        m = re.fullmatch(r'(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9})\.?(?:,? (\d{4}))?', t, A | re.I)
        if m:
            day, word, year = m.groups()
    month = next((i for i, x in enumerate(MONTHS, 1) if word and x.startswith(word.lower())), 0)
    if not month:
        return '', bad
    if not year:
        return '', 'Add the year. It is never guessed.'
    v = real(year, month, day)
    return v, '' if v else bad


FORUM = re.compile(r'(^|\.)(linkedin|reddit|wallstreetoasis|glassdoor|facebook|instagram|x|twitter|tiktok|quora|discord|thestudentroom)\.(com|co\.uk|gg)$')
TRACK = re.compile(r'(utm_|gh_src|source$|src$|ref$|fbclid|gclid|mc_)', re.I)
NOT_A_LINK = 'That is not a link. It should start with https://'


def read_link(text):
    """(value, problem)."""
    t = str(text).strip()
    if re.search(SPACE, t):
        return '', 'Paste one link, with nothing around it.'
    if not re.match(r'[a-z]+:', t, re.I) and re.match(r'[\w-]+(\.[\w-]+)+([/?#]|$)', t, A):
        t = 'https://' + t
    if not re.fullmatch(r'https?://[^\s<>"\\^`{|}\x00-\x1f\x7f]+', t, re.I):
        return '', NOT_A_LINK
    try:
        u = urlsplit(t)
        host, port = (u.hostname or '').lower(), u.port
    except ValueError:
        return '', NOT_A_LINK
    if '@' in u.netloc or not re.fullmatch(r'[a-z0-9_-]+(\.[a-z0-9_-]+)+', host, A) or re.search(r'\.\d+$', host, A):
        return '', NOT_A_LINK
    if FORUM.search(host) or CHAT.search(f'{host}{u.path}'):
        return '', 'Social pages, group chats and forums do not count as a source. Use the official page.'
    scheme = u.scheme.lower()
    query = '&'.join(p for p in u.query.split('&') if p and not TRACK.match(unquote_plus(p.split('=')[0])))
    out = f'{scheme}://{host}' + (f':{port}' if port and port != {'http': 80, 'https': 443}[scheme] else '')
    path = '' if u.path == '/' and not query and not u.fragment else u.path or ('/' if query or u.fragment else '')
    return out + path + ('?' + query if query else '') + ('#' + u.fragment if u.fragment else ''), ''


def link_key(url):
    t = str(url or '')
    return _link_key(t) if len(t) <= 400 else _link_key.__wrapped__(t)


@functools.lru_cache(16384)
def _link_key(url):
    """What makes two links the same page: the job's number in the path, or the path with what comes after the ?.
    A year in the path (/jobs/2028-summer-analyst-sales) is part of the posting's name, not its number."""
    try:
        u = urlsplit(url)
    except ValueError:
        return ''
    if not u.hostname:
        return ''
    job = re.search(r'/jobs?/(?!20\d\d(?!\d))(\d{4,})', u.path, A) or re.search(r'_(?!20\d\d(?!-?\d))((?:JR|REQ|R|WD)?-?\d[\w-]*)$', u.path, A | re.I)
    asks = '&'.join(sorted(p for p in u.query.lower().split('&') if p and not re.match(r'(lang|language|locale)=', p)))
    inner = '#' + u.fragment.lower() if re.match(r'!?/', u.fragment) else ''  # some sites keep the page's address there
    return re.sub(r'^www\.', '', u.hostname).lower() + ('#' + job[1].lower() if job else u.path.rstrip('/').lower() + ('?' + asks if asks else '') + inner)


def several(f, value):
    """The choices in a value. A field with `many` in schema.json can hold more than one, joined by "; "."""
    return re.split(r';\s*', value) if f and f.get('many') and value else [value]


def equal(type_, name, a, b):
    a, b = a or '', b or ''
    if a == b:
        return True
    f = field_of(type_, name)
    return bool(f and f['kind'] == 'link' and a and b and link_key(a) == link_key(b) and urlsplit(a).query == urlsplit(b).query)


CHAT = re.compile(r'\b(?:groupme\.com|chat\.whatsapp\.com|wa\.me/|discord\.(?:gg|com)/|t\.me/|telegram\.me/|signal\.group|slack\.com|teams\.microsoft\.com/l/)', A | re.I)  # a way into a private group


def person(text):
    """Why a text may not be saved: it holds a way to reach someone, or names them."""
    if re.search(r'[\w.+-]+(?:@|%40)[\w-]+\.\w+|\w ?[\[(]at[\])] ?\w', text, A | re.I):
        return 'Take out the email address. Contact details are never saved.'
    if re.search(r'(?:\+\d{1,3}[ .-]?)?\(?\b[2-9]\d{2}\)?[ .-][2-9]\d{2}[ .-]\d{4}\b|\+\d{2}[ \d]{9,}|(?:^|\s)[2-9]\d{2}[2-9]\d{6}(?![\w-])', text, A):
        return 'Take out the phone number. Contact details are never saved.'
    if re.search(r'linkedin\.com/in/', text, re.I):
        return 'Take out the profile link. People are never saved.'
    if CHAT.search(text):
        return 'Take out the group chat link. Chats are private.'
    for known in SCHEMA['notPeople']:  # firms and brands that read like a name
        text = text.replace(known, 'it')
    if re.search(r'\b(?:Mr|Ms|Mrs|Mx|Dr|Prof)\.? [A-Z][a-z]+', text, A) or re.search(r'\b(?:[Cc]ontact|[Aa]sk for|[Ss]peak to|[Tt]alk to|[Ee]mail|[Rr]each out to|[Pp]resident|[Cc]aptain|[Rr]ecruiter)(?: is)?:? [A-Z][a-z]+ [A-Z][a-z]+\b', text, A):
        return 'This looks like it names a person. Take the name out.'
    return ''


def term(name, text):
    words, f, also = SCHEMA['lists'][name], fold(text), SCHEMA['also'].get(name, {})
    same = next((w for w in words if fold(w) == f), '') or next((v for k, v in also.items() if fold(k) == f), '')
    parts = lambda x: sorted(fold(x).split())
    return same or next((w for w in words if parts(w) == parts(text)), '')


def check(type_, name, given, today=''):
    """(value, problem). A value with a problem may not be saved."""
    f = field_of(type_, name)
    raw = re.sub(SPACE + '+', ' ', str(given if given is not None else '')).strip()
    if not f:
        return raw, f'{name} cannot be changed here.'
    if f['kind'] == 'long':  # line breaks are part of an answer or a summary
        raw = re.sub(r'\n{3,}', '\n\n', re.sub(r'[ \t\ufeff]+', ' ', str(given or '').replace('\r\n', '\n'))).strip()
        problem = person(raw) or (f'Keep it under {LONG:,} characters.' if len(raw) > LONG else '')
        return raw, problem or (f'Add the {name.lower()}.' if f.get('need') and not raw else '')
    called = 'University' if name == 'School' else name
    if not raw:
        return '', f'{"Choose" if f["kind"] == "ref" else "Add"} the {called.lower()}.' if f.get('need') else ''
    if f['kind'] == 'list':
        if f.get('many'):  # each of them once, in the order of the list
            words, found = SCHEMA['lists'][f['list']], [term(f['list'], x) for x in several(f, raw) if x.strip()]
            value = '; '.join(sorted(set(found), key=words.index)) if found and all(found) else ''
        else:
            value = term(f['list'], raw)
        return value or raw, '' if value else f'Choose one of: {", ".join(SCHEMA["lists"][f["list"]])}.'
    if f['kind'] == 'date':
        value, problem = read_date(raw)
        return value or raw, problem
    if f['kind'] in ('link', 'domain'):
        value, problem = read_link(raw)
        if f['kind'] == 'link':
            return value or raw, problem
        if problem:
            return raw, problem if problem.startswith('Social') else 'Write its web address, such as evergreen.com.'
        return re.sub(r'^www\.', '', urlsplit(value).hostname), ''
    if f['kind'] == 'year':
        ok = re.fullmatch(r'(18|19|20)\d\d', raw, A) and int(raw) <= int((today or '2100')[:4])
        return raw, '' if ok else 'Write a year with four digits.'
    if f['kind'] == 'file':
        return raw, '' if re.fullmatch(r'[^/\\\x00-\x1f]{1,200}', raw) and raw.strip('.') else 'That file name cannot be used.'
    return raw, person(raw) or ('Keep it under 300 characters.' if len(raw) > 300 else '')


# ---- New fields, choices and kinds of record, made on the Fields page

KINDS = ('text', 'long', 'list', 'date', 'link', 'year', 'ref')
word = lambda x, most: isinstance(x, str) and 0 < len(x) <= most and x == re.sub(SPACE + '+', ' ', x).strip() and not re.search(r'[<>"\x00-\x1f]', x) and bool(fold(x))


def new_field(given, types, lists):
    """The field, holding only what a field may hold."""
    f = given if isinstance(given, dict) else {}
    if not word(f.get('name'), 60) or f.get('kind') not in KINDS or f.get('ask') and not word(f['ask'], 160):
        raise Refused('Give the field a name and say what goes in it.')
    if f['kind'] == 'list' and f.get('list') not in lists or f['kind'] == 'ref' and f.get('to') not in types:
        raise Refused(f'{f["name"]} points at something that is not here.')
    return {k: f[k] for k in ('name', 'kind', 'ask', *({'list': ['list'], 'ref': ['to']}.get(f['kind'], []))) if f.get(k)} | {k: True for k in ('need', 'first') if f.get(k) is True}


def alter(p):
    """Changes the schema in place: {list, term}, {list, terms}, {type, field} or {type, make}. False when it was so already."""
    lists = SCHEMA['lists']
    if 'list' in p:
        terms = p['terms'] if isinstance(p.get('terms'), list) else [p.get('term')]
        if not word(p['list'], 90) or not terms or len(terms) > 200 or not all(word(t, 120) for t in terms):
            raise Refused('Write the new choice, up to 120 characters.')
        have = lists.setdefault(p['list'], [])
        fresh = [t for i, t in enumerate(terms) if fold(t) not in map(fold, [*have, *terms[:i]])]
        have += fresh
        return bool(fresh)
    key, make = p.get('type'), p.get('make')
    if 'field' in p and key in TYPES:
        f = new_field(p['field'], TYPES, lists)
        if any(fold(x['name']) == fold(f['name']) for x in [*TYPES[key]['fields'], *TYPES[key].get('worked', [])]):
            raise Refused(f'There is a field called {f["name"]} already.')
        TYPES[key]['fields'].append({k: v for k, v in f.items() if k != 'need'})  # what is saved already would lack it
        return True
    if not isinstance(make, dict) or not re.fullmatch(r'[a-z0-9]{1,24}', str(key)):
        raise Refused('That could not be read.')
    if key in TYPES or any(make.get(k) == t[k] for t in TYPES.values() for k in ('one', 'many', 'menu', 'prefix')):
        raise Refused('That name is taken.')
    fields = [new_field(f, TYPES, lists) for f in make.get('fields') or []]
    names = [f['name'] for f in fields]
    title, link = make.get('title'), make.get('link')
    if not all(word(make.get(k), 60) for k in ('one', 'many', 'menu')) or not re.fullmatch(r'[a-z0-9-]+', make['many']) or not re.fullmatch(r'[A-Z0-9]{2,4}-', str(make.get('prefix'))) \
            or len(set(map(fold, names))) != len(names) or title not in names or link not in names:
        raise Refused('That could not be read.')
    TYPES[key] = {**{k: make[k] for k in ('one', 'many', 'menu', 'prefix', 'title', 'link')}, 'icon': 'other', 'book': None, 'sheet': make['menu'], 'id': f'{make["one"].capitalize()} ID', 'digits': 4, 'same': [title],
                  'source': 'optional', 'columns': [n for n in make.get('columns') or [] if n in names], 'filters': [], 'sort': title, 'views': [], 'fields': fields}
    return True


# ---- Finding what is already saved

def title_of(x):
    return x['values'].get(TYPES[x['type']]['title'], '')


def name_of(x):
    return f'{x["values"].get("Firm", "")}, {title_of(x)}' if x['type'] == 'program' else title_of(x)


def as_of(records, today):
    """The day after its deadline a program counts as closed, even before the updater has said so. The screens do the same: `over` in rules.js."""
    past = lambda r: r['type'] == 'program' and r['values'].get('Status') == 'Opened' and re.match(r'\d{4}-', r['values'].get('Deadline', '')) and r['values']['Deadline'] < today
    return [{**r, 'values': {**r['values'], 'Status': 'Closed'}} if past(r) else r for r in records]


# The same club is written many ways: with or without its school, its initials, "Club" or "Society". What is left is its name.
ALIKE = {'investments': 'investment', 'investing': 'investment', 'investors': 'investment', 'womens': 'women', 'woman': 'women', 'latinos': 'latino', 'latinx': 'latino', 'latine': 'latino', 'economic': 'economics', 'traders': 'trading', 'consultants': 'consulting', 'securities': 'security'}
FILLER = set('the of at for in and a an on s club clubs society association assoc group organization org student students undergraduate undergraduates university college school chapter pod inc llc program'.split())
KNOWN = {'association of latino professionals for america': 'alpfa', 'national association of black accountants': 'naba'}


def years_in(text):
    # Only text is looked up: 0, False and a list each go through as they came.
    return _years_in(text) if type(text) is str and len(text) <= 400 else _years_in.__wrapped__(text)


@functools.lru_cache(4096)
def _years_in(text):
    """"2025", "2025 to 2025" and "Class of 2025" are the same years. "Summer 2025" is not, and "2024 to 2026" has 2025 in it."""
    said = {int(y) for y in re.findall(r'20\d\d', text or '')}
    for a, b in re.findall(r'(20\d\d)\s*(?:-|–|to|through|until)\s*(?=(20\d\d))', text or '', re.I):
        said |= set(range(int(a), int(b)))
    when = re.findall(r'summer|spring|fall|autumn|winter|full time', fold(text))
    return ' '.join([*sorted(set(when)), *map(str, sorted(said))]) if said else fold(text)


def club_key(values):
    """The words that tell a club from the others at its school. The page does the same: clubKey in rules.js."""
    name, school = fold(values.get('Club')), fold(values.get('School'))
    return _club_key(name, school) if len(name) + len(school) <= 400 else _club_key.__wrapped__(name, school)


@functools.lru_cache(16384)
def _club_key(name, school):
    school = school.split()
    for long, short in KNOWN.items():
        name = name.replace(long, short)
    words = name.split()
    first = ''.join(w[0] for w in words)
    bare = ''.join(w[0] for w in words if w not in ('of', 'the', 'and', 'at', 'for', 'in', 'a'))
    drop = FILLER | set(school) | {''.join(w[0] for w in school)}
    left = [ALIKE.get(w, w) for w in words if w not in drop and not (len(w) > 2 and (w in first or w in bare))]
    return ' '.join(sorted(set(left)))


class Saved:
    """Finds the saved record that a new one would repeat, without going through them all."""
    def __init__(self, records, near=False):
        """near: also a club whose name is only written another way. Asked before something is saved, never to join what is saved."""
        self.at, self.place, self.near = {}, {}, near
        for r in records:
            self.put(r)

    def keys(self, type_, values):
        """What two records of a kind share when they are one: first the link, then the name or the website."""
        t = TYPES[type_]
        link = link_key(values.get(t['link'])) if type_ == 'program' and values.get(t['link']) else ''
        site = values.get('Website domain') if type_ in ('firm', 'school') else ''
        club = club_key(values) if self.near and type_ == 'club' else ''
        return [(type_, 'link', link)] if link else [], [(type_, 'same', *(years_in(values.get(n)) if n == 'Years' else fold(values.get(n)) for n in t['same'])), *([(type_, 'site', site)] if site else []), *([(type_, 'club', fold(values.get('School')), club)] if club else [])]

    @staticmethod
    def apart(k, one, two):
        """Two clubs with nearly one name, each with a page of its own, are two clubs until a person says otherwise."""
        a, b = one.get('Website'), two.get('Website')
        return k[1] == 'club' and bool(a and b) and link_key(a) != link_key(b)

    def put(self, r):
        """A new record, or one whose values changed."""
        self.place.setdefault(id(r), len(self.place))
        for k in sum(self.keys(r['type'], r['values']), []):
            if r not in (l := self.at.setdefault(k, [])):
                l.append(r)

    def drop(self, r):
        self.place.pop(id(r), None)

    def find(self, type_, values):
        for n, keys in enumerate(self.keys(type_, values)):
            found = [r for k in keys for r in self.at.get(k, ()) if id(r) in self.place and k in self.keys(type_, r['values'])[n] and not self.apart(k, values, r['values'])]
            if found:
                return min(found, key=lambda r: self.place[id(r)])
        return None


def twin(type_, values, records, near=False):
    """The saved record that a new one would repeat, or None. near: also a club whose name is only written another way."""
    return Saved((r for r in records if r['type'] == type_), near).find(type_, values)


# ---- A pasted message

def sound(x):
    """What arrives from outside is only ever this shape. Anything else is refused."""
    text = lambda k, most, must=True: (k in x or not must) and (x.get(k) is None and not must or isinstance(x.get(k), str) and len(x[k]) <= most)
    if not isinstance(x, dict) or not all((text('id', 40), text('type', 24), text('kind', 10), text('by', 40), text('at', 40), text('source', 2000), text('note', 600, False), text('quote', 600, False), text('needs', 40, False), text('group', 40, False))):
        return False
    if not re.fullmatch(r'[\w-]+', x['id'], A) or x['type'] not in TYPES or x['source'] and read_link(x['source'])[1]:
        return False
    if x['kind'] == 'change':
        f = field_of(x['type'], x.get('field'))
        return bool(f) and not f.get('fixed') and text('record', 20) and text('label', 600) and text('old', LONG) and text('value', LONG)
    v = x.get('values')
    return x['kind'] == 'new' and isinstance(v, dict) and all(field_of(x['type'], k) and isinstance(s, str) and len(s) <= LONG for k, s in v.items())


def read_message(text):
    """Every addition in the text, or Refused. A message that lost its end or was edited is refused whole."""
    text = str(text)
    found = re.findall(r'WSP1\.([\w-]+)\.([0-9a-f]{8})', text, A)
    if not found:
        raise Refused('Part of the message is missing. Copy all of it, down to the last character.' if 'WSP1.' in text else 'There are no additions in that text. Copy the whole message, including the long line at the end.')
    out = []
    for code, crc in found:
        try:
            packed = base64.urlsafe_b64decode(code + '=' * (-len(code) % 4))
            if f'{zlib.crc32(packed):08x}' != crc:
                raise ValueError
            z = zlib.decompressobj(-15)
            raw = z.decompress(packed, MOST)
            if not z.eof:
                raise ValueError
            items = json.loads(raw.decode('utf-8'))
            if not isinstance(items, list) or not all(map(sound, items)):
                raise ValueError
        except (ValueError, zlib.error, RecursionError):
            raise Refused('The message was changed or cut on the way. Ask for it again.') from None
        out += items
    return out


# ---- Into the queue

def key_of(x):
    """The same fact from two people has one key."""
    if x['kind'] == 'change':
        parts = [x['type'], x['record'], x['field'], x['value']]
    else:
        parts = ['new', x['type'], *(fold(x['values'].get(n)) for n in TYPES[x['type']]['same'])]
    return hashlib.sha256('|'.join(['person', *parts]).encode()).hexdigest()[:16]


def initials(by):
    if by == 'you':  # on one's own computer nobody signs in
        return by
    out = re.sub(r'[^A-Z]', '', str(by).upper())
    if not 1 <= len(out) <= 4:
        raise Refused('Sign with your initials, up to four letters.')
    return out


def receive(items, records, queue, now):
    """Adds to `queue` and says what happened to each item. A bad item is refused with its reason; the rest go in."""
    today, saved, twins = now[:10], {r['id']: r for r in records}, functools.cache(lambda: Saved(records))  # only what is new is looked for among them all
    ids, said = {}, []
    # A firm comes before the program that needs it, whatever order they were sent in.
    for x in sorted(items, key=lambda x: bool(x.get('needs'))):
        what = x.get('label') or x.get('values', {}).get(TYPES[x['type']]['title'], '') if x.get('type') in TYPES else ''
        note = lambda result, why='': said.append(dict(id=x.get('id'), label=what, result=result, why=why))
        if not sound(x):
            note('refused', 'It is not in a shape this page can read.')
            continue
        try:
            by = initials(x['by'])
        except Refused as e:
            note('refused', str(e))
            continue
        problem = person(x.get('note') or '') or person(x.get('quote') or '')
        t, source = TYPES[x['type']], read_link(x['source'])[0] if x['source'] else ''
        read_on = x['at'][:10] if real(*(x['at'][:10].split('-') + ['', ''])[:3]) and x['at'][:10] <= today else today
        entry = dict(origin='person', by=by, book=t['book'], sheet=t['sheet'], type=x['type'], url=source, quote=x.get('quote') or '', verbatim=False, how='Added by hand', read=read_on,
                     why=' '.join(filter(None, [f'Added by {by}.', x.get('note')])), verification='reported' if source else '')
        if x['kind'] == 'change':
            r = saved.get(x['record'])
            if not r or r['type'] != x['type']:
                note('refused', 'That record is not saved here.')
                continue
            value, wrong = check(x['type'], x['field'], x['value'], today)
            problem = problem or wrong or ('' if value else 'A value can be corrected here, not emptied.')
            old = r['values'].get(x['field'], '')
            if not problem and equal(x['type'], x['field'], value, old):
                note('saved already')
                continue
            entry.update(kind='change', record=r['id'], label=name_of(r), firm=r['values'].get(t.get('parent'), title_of(r)), column=x['field'], old=old, new=value)
            # `told` is what the writer saw. The page warns when it differs from what is saved now.
            entry.update(told=x['old'])
            entry['id'] = key_of(dict(x, value=value))
        else:
            row = {}
            for f in t['fields']:
                value, wrong = check(x['type'], f['name'], x['values'].get(f['name']), today)
                problem = problem or wrong and f'{f["name"]}: {wrong}'
                if value:
                    row[f['name']] = value
            same = None if problem else twins().find(x['type'], row)
            if same:
                note('saved already', f'{name_of(same)} is {same["id"]}.')
                ids[x['id']] = ''
                continue
            entry.update(kind='new', record='', label=name_of(dict(type=x['type'], values=row)), firm=row.get(t.get('parent'), row.get(t['title'], '')), row=row)
            entry['id'] = key_of(dict(x, values=row))
            if x.get('needs') and ids.get(x['needs']):
                entry['needs'] = ids[x['needs']]
        what = entry['label'] if not problem else what
        if problem:
            note('refused', problem)
            continue
        ids[x['id']] = entry['id']
        old = next((q for q in queue if q['id'] == entry['id']), None)
        if old and x['id'] in old['sent']:  # the same message, pasted twice. A no stays a no.
            note('known')
            continue
        entry['sent'] = [x['id'], *(old['sent'] if old else [])]
        if old and old['state'] in LIVE:
            old['sent'] = entry['sent']
            if x['kind'] == 'change':  # what is saved, and what this writer saw, may have moved since the first one
                old.update(old=entry['old'], told=entry['told'])
            if by not in old['by'].split(', '):
                old['by'] += ', ' + by
            if source and not old['url']:
                old.update(url=source, verification='reported', read=read_on)
            note('known')
        elif old:
            # Sent again after a no, or after the saved value moved on. The reviewer sees that, and so does the sender.
            before = f'It was {old["state"]} on {(old.get("decided") or old.get("applied") or old["found"])[:10]}.'
            old.clear()
            old.update(entry, state='open', found=now, last_seen=now, again=before)
            note('added', before)
        else:
            queue.append(dict(entry, state='open', found=now, last_seen=now))
            note('added')
    return said
