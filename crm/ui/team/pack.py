"""Makes the read-only team copy open fast: python3 crm/ui/team/pack.py COPY OUT

COPY is the finished copy: the pages of crm/ui/ with js/ask/, data/records.json, data/activity.json, data/rest.json and the
logos beside them. OUT is the same copy in files that come in the order a person needs them (data.js here says which):

  index.html        the frame, the styles, the scripts Home needs and what it shows
  js/list-*.js      the scripts of the lists
  js/more-*.js      the other scripts
  data/programs-*   the columns that this list shows, and so for each list
  data/records-*    every record, as one list for each field
  data/history-*    what changed and where each value came from, without what the records say already
  data/logos-*      the logos, a few together

Nothing is left out: OUT opens to the same screens as COPY. Each of these names has the content in it, so a browser may keep the
files, and never shows an old one with a new page. The page and COPY have to be of one version of crm/ui/.
"""
import base64
import datetime as dt
import hashlib
import json
import re
import shutil
import sys
from collections import Counter
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parents[1] / 'engine')]
from intake import fold

# What Home and the frame are made of. Every other script of js/load.js comes after them.
FIRST = ('kit', 'motion', 'rules', 'query', 'data', 'shape', 'app', 'screens/timeline', 'screens/home', 'screens/find')
LIST = ('groups', 'screens/list', 'screens/tracker', 'screens/compare')
# What Home reads of a record. Of any other field of an event it only has to know that it is filled in.
READS = {
    'program': ('Firm', 'Program name', 'Cycle', 'Program type', 'Status', 'Deadline', 'Opened on', 'Region'),
    'event': ('Event', 'Firm', 'School', 'Date', 'Time', 'Status', 'Who may attend', 'Colleges'),
    'firm': ('Firm', 'Firm type', 'HQ'),
    'school': ('School', 'City'),
}
# What each list reads of the records before anybody touches it. A list that reads anything else waits until every record is here (WAIT in
# data.js), so a field missing here costs time and never makes a list wrong; tests/check-team.cjs says which list waits.
FIRM = ('Firm', 'Firm type', 'HQ', 'Visa sponsorship stated')
PROGRAM = ('Firm', 'Program name', 'Cycle', 'Program type', 'Status', 'Region', 'Deadline', 'Opened on', 'Expected window', 'Opened last year', 'Division', 'Track', 'Location', 'Visa sponsorship')
EVENT = ('Event', 'Firm', 'School', 'Date', 'Ends', 'Time', 'Type', 'Status', 'Who may attend', 'Colleges')
SEARCH = {
    'firm': FIRM,
    'search': ('Headhunter', 'HQ', 'Focus', 'Sign-up page', 'When it reaches out'),
    'headhunter': ('Search firm', 'Club or channel', 'Date', 'Format', 'Period', 'School', 'Who it was for'),
    'client': ('Headhunter', 'Client', 'As of', 'How we know', 'Level'),
    'timing': ('Headhunter', 'What happened', 'When', 'For', 'Kind', 'Year'),
}
INSIGHT = ('Firm', 'School', 'Topic', 'What we learned', 'Where it came from', 'Confidence', 'Who may see')
LISTS = {
    'program': {'firm': FIRM, 'search': ('Headhunter', 'HQ'), 'program': PROGRAM},
    'firm': {'firm': (*FIRM, 'Early careers page'), 'program': ('Firm', 'Cycle', 'Program type', 'Status', 'Region', 'Deadline', 'Opened on', 'Expected window')},
    'school': {'school': ('School', 'City', 'State', 'Country', 'Standing', 'Placement rank', 'Career office page'), 'club': ('School', 'Club'), 'event': EVENT},
    'club': {'school': ('School',), 'club': ('School', 'Club', 'Type', 'Kind', 'Status', 'Website', 'How it selects', 'Takes new members')},
    'event': {'firm': FIRM, 'school': ('School',), 'event': EVENT},
    'search': SEARCH,
    'headhunter': dict(SEARCH, school=('School',)),
    'client': SEARCH,
    'timing': SEARCH,
    'calendar': {'school': ('School',), 'calendar': ('Item', 'School', 'Academic year', 'Applies to', 'Starts', 'Ends')},
    'interview': {'firm': FIRM, 'interview': ('Firm', 'Format', 'Program type', 'Region', 'Step', 'Step number', 'What it tests'), 'insight': INSIGHT},
    'insight': {'firm': FIRM, 'school': ('School',), 'insight': INSIGHT, 'interview': ('Firm', 'Step')},
    'hiring': {'firm': FIRM, 'school': ('School',), 'club': ('School', 'Club'), 'hiring': ('Firm', 'School', 'Club', 'Role', 'Hires', 'Years', 'What it shows')},
}
ROWS = 8  # lines of a card on Home whose logos come with the page. It shows five, and tomorrow the first may be gone
PACK = 60_000  # bytes of logos in one file at most, unless it has only a few: a file is not cut into parts of fewer than FEW
FEW = 4
small = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
inside = lambda x: small(x).replace('<', '\\u003c')  # in the page, where "</script" would end it


def records(all_, types):
    """Every record: for each kind, the ids and one list for each field, with 0 where a record has none."""
    order, out, more = [], {}, {}
    for r in all_:
        for f, x in r['values'].items():
            if f == '__proto__' or type(x) in (int, float) and not x:
                sys.exit(f'{r["id"]}, {f}: the copy cannot hold {x!r} there')
        if not order or order[-1][0] != r['type']:
            order.append([r['type'], 0])
        order[-1][1] += 1
        if len(r) > 3:
            more[r['id']] = {k: v for k, v in r.items() if k not in ('id', 'type', 'values')}
    for type_ in dict.fromkeys(r['type'] for r in all_):
        rows = [r for r in all_ if r['type'] == type_]
        fields = [f['name'] for f in types[type_]['fields']]
        fields += [f for f in dict.fromkeys(f for r in rows for f in r['values']) if f not in fields]
        ways, way = {}, {}  # a record whose fields stand in an order of their own keeps it
        for i, r in enumerate(rows):
            own = tuple(fields.index(f) for f in r['values'])
            if list(own) != sorted(own):
                way[i] = ways.setdefault(own, len(ways))
        out[type_] = dict(ids=[r['id'] for r in rows], fields=fields, columns=[[r['values'].get(f, 0) for r in rows] for f in fields], ways=list(ways), way=way)
    return dict(order=order, types=out, more=more)


def history(activity, all_, types):
    """Every change, newest first. 0 stands for what the record says itself: its name, the value it has now, its own link. A 1 for a
    source is that of the change before, and a number for the words of a page points at the change that has them, from 1.
    A change that does not fit this, such as one whose record is gone, stands in `more` as it is."""
    at = {r['id']: i for i, r in enumerate(all_)}
    names, words, out, last = [], {}, {k: [] for k in ('at', 'by', 'record', 'label', 'field', 'old', 'value', 'source', 'quote')}, 0
    day = link = ''
    known = {'id', *out}
    more = {}
    for i, a in enumerate(activity):
        if a['record'] not in at or not all(isinstance(a.get(k, '' if k == 'quote' else None), str) for k in out) or not all(a.get(k) for k in ('at', 'by', 'label')):
            more[i] = {k: x for k, x in a.items() if k != 'id'}
            for k, l in out.items():
                l.append(1 if k == 'source' else '' if k == 'quote' else 0)
            continue
        r = all_[at[a['record']]]
        t, v = types[r['type']], r['values']
        title = v.get(t['title'])
        name = f"{v.get('Firm')}, {title}" if r['type'] == 'program' else title
        if a['by'] not in names:
            names.append(a['by'])
        out['at'].append(0 if a['at'] == day else a['at'])
        out['by'].append(names.index(a['by']))
        out['record'].append(at[a['record']] - last)
        last = at[a['record']]
        out['label'].append(0 if a['label'] == name else a['label'])
        out['field'].append(a['field'])
        out['old'].append(a['old'])
        out['value'].append(0 if a['value'] == (v.get(a['field']) if a['field'] else title) else a['value'])
        out['source'].append(1 if a['source'] == link else 0 if a['source'] == v.get(t['link']) else a['source'])
        day, link = a['at'], a['source']
        q = a.get('quote', '')
        out['quote'].append(words[q] if q in words else q)
        if q:
            words.setdefault(q, i + 1)
        if set(a) - known:
            more[i] = {k: x for k, x in a.items() if k not in known}
    return dict(out, names=names, more=more)


def for_home(all_, activity, rest, types, logo_of):
    """What Home shows, on this day and on the days after, when nobody has made the copy again: every open program with a day ahead or
    opened in the last two weeks, every event ahead, and the records of the last changes, with the firms and schools they name.
    So its numbers are the right ones. Returns that, and the logos of its first lines."""
    day = dt.date.fromisoformat((rest.get('checkedAt') or dt.datetime.now(dt.timezone.utc).isoformat())[:10]) - dt.timedelta(1)  # it is yesterday still somewhere
    since, day = str(day - dt.timedelta(14)), str(day)
    by_id = {r['id']: r for r in all_}
    of = lambda type_: [r for r in all_ if r['type'] == type_]
    v = lambda r, f: r['values'].get(f) or ''
    programs = [r for r in of('program') if v(r, 'Status') == 'Opened' and (v(r, 'Deadline') >= day or v(r, 'Opened on') >= since)]
    events = [r for r in of('event') if v(r, 'Date') >= day]
    lines, latest = [], []
    for a in activity:
        if a.get('undone'):
            continue
        lines.append(a)
        if a['record'] in by_id and a['record'] not in latest:
            latest.append(a['record'])
            if len(latest) == 5:
                break
    latest = [by_id[i] for i in latest]
    # One that several search firms or schools list is a line that names or counts them all.
    beside = lambda r: (r['type'], v(r, 'Date'), v(r, 'Period'))
    days = {beside(r) for r in latest if r['type'] in ('headhunter', 'event')}
    shared = [r for r in all_ if beside(r) in days]
    short = lambda x: re.sub(r' (and co|and company|partners|capital|securities|advisors|university|college|llc|lp|inc)$', '', fold(x))  # as in rules.js
    named = {}
    for r in all_:
        if r['type'] in ('firm', 'school'):
            t = v(r, types[r['type']]['title'])
            for k in {fold(t), short(t)}:
                named.setdefault((r['type'], k), []).append(r)
    refs = lambda r: [x for f in types[r['type']]['fields'] if f.get('kind') == 'ref' and v(r, f['name']) for k in (fold(v(r, f['name'])), short(v(r, f['name']))) for x in named.get((f['to'], k), [])]
    mine = [*programs, *events, *latest, *shared]
    ids = {r['id'] for r in mine} | {x['id'] for r in mine for x in refs(r)}
    reads = lambda r: [*READS.get(r['type'], r['values']), types[r['type']]['title']]
    cut = lambda r: dict(id=r['id'], type=r['type'], values={k: x if k in reads(r) else 1 for k, x in r['values'].items() if k in reads(r) or r['type'] == 'event'})
    # The logos of the first lines of each card, in the order of the page.
    first = lambda rows, key: list({v(r, 'Firm'): r for r in sorted(rows, key=key, reverse=True)}.values())[::-1][:ROWS]
    shown = [
        *first([r for r in programs if v(r, 'Deadline') >= day], lambda r: (v(r, 'Deadline'), v(r, 'Firm'))),
        *latest, *sorted(events, key=lambda r: v(r, 'Date'))[:ROWS],
        *sorted(sorted(programs, key=lambda r: v(r, 'Firm')), key=lambda r: v(r, 'Opened on'), reverse=True)[:3 * ROWS]]
    logos = list(dict.fromkeys(logo_of[x['id']] for r in shown for x in (r, *refs(r)) if x['id'] in logo_of))
    return dict(records=records([cut(r) for r in all_ if r['id'] in ids], types), activity=[{k: a[k] for k in ('id', 'at', 'record')} for a in lines], checkedAt=rest.get('checkedAt', ''), campusAt=rest.get('campusAt', ''), names=rest.get('names', {})), logos


def for_list(all_, rest, types, reads):
    """The records of one list with the columns it shows, and the names of what they lack: reading one of those waits. A field that no
    record has is blank there, as it will be."""
    day = lambda r: (fold(r['values'].get('Firm')), r['values'].get('Date'))
    twice = {k for k, n in Counter(day(r) for r in all_ if r['type'] == 'event').items() if n > 1}

    def cut(r):
        out = dict(id=r['id'], type=r['type'], values={k: v for k, v in r['values'].items() if k in reads[r['type']]})
        if r.get('postings'):  # a list says whether they were read
            out['postings'] = [{k: p[k] for k in ('read', 'closed') if k in p} for p in r['postings']]
        if r['type'] == 'event' and day(r) in twice:  # of several that are one, the fullest stands for all
            out['filled'] = sum(map(bool, r['values'].values()))
        return out

    wait = {}
    for r in all_:
        if r['type'] not in reads:
            wait[r['type']] = dict(away=True, own=['id', 'values', 'whole'], values=[], posting=[])
            continue
        w = wait.setdefault(r['type'], dict(own={'whole': 0}, values={}, posting={}))
        w['own'].update(dict.fromkeys(k for k in r if k not in ('id', 'type', 'values', 'postings')))
        w['values'].update(dict.fromkeys(k for k in r['values'] if k not in reads[r['type']]))
        w['posting'].update(dict.fromkeys(k for p in r.get('postings') or [] for k in p if k not in ('read', 'closed')))
    wait = {t: {k: v if v is True else list(v) for k, v in w.items()} for t, w in wait.items()}
    return dict(records=records([cut(r) for r in all_ if r['type'] in reads], types), wait=wait, checkedAt=rest.get('checkedAt', ''), campusAt=rest.get('campusAt', ''), names=rest.get('names', {}))


def in_order(all_, types, schema, logo_of):
    """The logos as lists show them: firms with programs first, by kind of firm, then the other firms, the schools, and the rest by name."""
    groups = [t for g in schema.get('firmGroups', {}).values() for t in g]
    busy = {fold(r['values'].get('Firm')) for r in all_ if r['type'] == 'program'}
    kinds = ['firm', 'school', *types]

    def place(r):
        v = r['values']
        name, kind = fold(v.get(types[r['type']]['title'])), v.get('Firm type')
        return kinds.index(r['type']), r['type'] == 'firm' and name not in busy, groups.index(kind) if kind in groups else len(groups), name, logo_of.get(r['id'], '')  # the last one, so that the order of the records says nothing

    return list(dict.fromkeys(logo_of[r['id']] for r in sorted(all_, key=place) if r['id'] in logo_of))


def in_packs(names, size):
    """The logos in files of a few, in this order. A file that is too full is cut in two before the logo whose name has the lowest hash.
    So a logo that is new or gone changes its own file and hardly ever another, and a browser keeps the rest when the copy is made again."""
    if sum(size(n) for n in names) <= PACK or len(names) < 2 * FEW:
        return [names] if names else []
    at = min(range(FEW, len(names) - FEW + 1), key=lambda i: hashlib.sha256(names[i].encode()).digest())
    return in_packs(names[:at], size) + in_packs(names[at:], size)


def pack(copy, out):
    """Written beside OUT, which it replaces when all of it is there."""
    copy, out = Path(copy).resolve(), Path(out).resolve()
    if copy == out or copy in out.parents or out in copy.parents:
        sys.exit('OUT has to be a folder apart from COPY')
    page = out / 'index.html'
    if out.exists() and any(out.iterdir()) and ((out / '.git').exists() or not page.is_file() or not re.search(r'type="application/json" id="(home|first)"', page.read_text(encoding='utf-8'))):  # first: made before lists had files of their own
        sys.exit(f'{out} holds something else')
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=f'.{out.name}-', dir=out.parent) as t:
        new, old = Path(t) / 'new', Path(t) / 'old'
        write(copy, new)
        if out.exists():
            out.rename(old)
        try:
            new.rename(out)
        except BaseException:
            if old.exists():
                old.rename(out)
            raise


def write(copy, out):
    """Every file of the copy that opens fast, in OUT, a new folder."""
    read = lambda n: (copy / n).read_text(encoding='utf-8')
    load = lambda n: json.loads(read(n))
    schema, all_, activity, rest = load('schema.json'), load('data/records.json'), load('data/activity.json'), load('data/rest.json')
    types = schema['types']
    for a in activity:
        if not a.get('record'):
            sys.exit(f'The change of {a.get("at")} names no record')
    out.mkdir()

    def put(name, text):
        """A file with its content in its name."""
        stem, end = name.rsplit('.', 1)
        path = f'{stem}-{hashlib.sha256(text.encode()).hexdigest()[:10]}.{end}'
        (out / path).parent.mkdir(parents=True, exist_ok=True)
        (out / path).write_text(text, encoding='utf-8')
        return path

    # What opens as it is: pictures, the letters, and what Ask loads with the first question.
    for f in sorted(copy.rglob('*')):
        n = f.relative_to(copy).as_posix()
        if f.is_file() and not re.match(r'index\.html$|schema\.json$|css/|data/|js/(?!ask/(sql-asm|engine))', n):
            (out / n).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f, out / n)

    # The logos. A record keeps the name of its picture, and several may share one.
    pictures = {n: (kind, b64) for p in rest.pop('packs', []) for n, kind, b64 in load(p)}
    logo_of = {i: n for i, n in rest.pop('logoOf', {}).items() if n in pictures}
    whose = {}
    for i, n in logo_of.items():
        whose.setdefault(n, []).append(i)
    home, first = for_home(all_, activity, rest, types, logo_of)
    # Those of Home have a file of their own, which is another one as the days pass. They stand in the others too, so that these stay.
    packs = in_packs(in_order(all_, types, schema, logo_of), lambda n: len(pictures[n][1]) * 3 // 4)
    folded = lambda l: '[' + ',\n'.join(small(pictures[n]) for n in l) + ']'
    all_rest = dict(records(all_, types), rest=dict(rest, latest=home['activity']))
    has = {r['type'] for r in all_}

    # The scripts, in the order of js/load.js.
    order = re.findall(r"'([\w/-]+)'", re.search(r'SCRIPTS = \[(.*?)\]', read('js/load.js'), re.S)[1])
    code = {n: (HERE / 'data.js').read_text(encoding='utf-8') if n == 'data' else read(f'js/{n}.js') for n in order}
    if any('</script' in x or '<!--' in x for x in code.values()):
        sys.exit('A script holds words that would end it inside a page')
    if 'ask/asker' in code and (copy / 'data/ask.json').is_file():
        path, asker = put('data/ask.json', read('data/ask.json')), code['ask/asker']
        call = "get('data/ask.json', 'json')"
        if asker.count(call) != 1 or asker.count("'data/ask.json'") != 1:
            sys.exit('js/ask/asker.js does not load data/ask.json once')
        asker = asker.replace(call, f"Data.forAsk('{path}', get('{path}', 'json'))")
        # One that brings nothing for 15 seconds is given up and asked for again, so that no question waits for a load that died before it.
        asker = asker.replace('fetch(path)', 'Data.get(path).then((file) => new Response(file, { status: file ? 200 : 404 }))')
        # What the first question waits for can come while it is typed. An asker.js without these lines goes on as before.
        opens = re.compile(r"^( *)ask: \{\n(?= *load: async \(\))", re.M)
        if len(opens.findall(asker)) == 1 and 'async function know(step)' in asker and 'async function run(k, name, sql)' in asker:
            asker = opens.sub(lambda m: f"{m[0]}{m[1]}  ready: async () => void (await run(await know(() => {{}}), 'seen', 'SELECT 1')),\n", asker)
            # A question that finds them still on their way says so, as the one that asks for them does.
            asker = re.sub(r"^( *)if \(!loading\) \{\n *(step\(.*\))\n", r"\1if (!known) \2\n\1if (!loading) {\n", asker, count=1, flags=re.M)
        else:
            print('js/ask/asker.js has another shape: Ask gets ready only with the first question', file=sys.stderr)
        code['ask/asker'] = asker
    lists, later = [n for n in order if n in LIST], [n for n in order if n not in FIRST and n not in LIST]
    joined = lambda l: '\n'.join(f'/* {n} */\n{code[n]}' for n in l)
    screens = lambda l, more='': {m[1] for n in l for m in re.finditer(r"\bscreen\(\s*'(\w+)'(.*?)(?=\bscreen\(|\Z)", code[n], re.S) if more in m[2]}
    files = dict(
        records=put('data/records.json', small(all_rest)),
        history=put('data/history.json', small(history(activity, all_, types))),
        first={types[t]['many']: put(f"data/{types[t]['many']}.json", small(for_list(all_, rest, types, reads))) for t, reads in LISTS.items() if t in has},
        logos=[[put('data/logos.json', folded(l)), [whose[n] for n in l]] for l in (first, *packs)],
        scripts=dict(list=put('js/list.js', joined(lists) + "\nApp.here('list')\n"), more=put('js/more.js', joined(later))),
        screens=dict(list=sorted(screens(lists)), more=sorted(screens(later))),
        told=sorted(screens([*lists, *later], 'history: true')),
    )

    page = read('index.html')
    styles = re.findall(r'\s*<link rel="stylesheet" href="([^"]+)" />', page)
    page = re.sub(r'\s*<link rel="stylesheet" href="[^"]+" />', '', page)
    css = re.sub(r'/\*.*?\*/', '', '\n'.join(read(n) for n in styles), flags=re.S).replace('url(../', 'url(')
    script = '<script src="js/load.js"></script>'
    if not styles or page.count(script) != 1 or '</style' in css:
        sys.exit('index.html is not the page this was made for')
    head = (HERE / 'head.js').read_text(encoding='utf-8').replace('/* files */', inside(files))
    page = page.replace('<link rel="icon"', f'<script>\n{head}</script>\n    <link rel="icon"', 1)
    page = page.replace('</head>', f'<style>\n{css}</style>\n  </head>').replace(script, f'''<script>
const SCHEMA = {inside(schema)}
{joined(n for n in order if n in FIRST)}
{(HERE / 'first.js').read_text(encoding='utf-8')}</script>
    <script type="application/json" id="home">{inside(home)}</script>''')
    (out / 'index.html').write_text(page, encoding='utf-8')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    pack(*sys.argv[1:])
    print(sum(f.is_file() for f in Path(sys.argv[2]).rglob('*')), 'files in', sys.argv[2])
