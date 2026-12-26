"""The records of the original workbooks (signed XLSX), and the logos, as files that come with the CRM.

    python3 -B crm/engine/workbooks.py      on the copy that has them: writes data/workbooks.json and data/logos/

A copy that starts brings in what it does not have yet (bring_in), still signed XLSX, so Ask stays shut out of it. Two copies
number their records differently, so nothing here goes by number: a record is named by the fields that tell it from others.
What people added, their corrections, chats and sign-ins are never written out, nor what is Wall Street Prep's own (OURS).
"""
import contextlib
import json
import re
import shutil
from collections import Counter

import intake
from intake import Refused, TYPES, fold
from store import DATA, FIELDS, OWN, PRIVATE, PUBLIC, Store, digest, load, locked, renames, save, view

FILE, BY, PICTURES = 'workbooks.json', 'XLSX', ('.png', '.jpg', '.webp', '.svg')


def name_of(type_, values):
    """The fields that tell a record from the others of its kind."""
    t = TYPES[type_]
    return {n: values[n] for n in dict.fromkeys([*t['same'], *([t['link']] if type_ == 'program' else []), *(['Website domain'] if type_ in ('firm', 'school') else [])]) if values.get(n)}


def logo_name(r):
    return '-'.join([r['type'], *(fold(r['values'].get(n)).replace(' ', '-') for n in TYPES[r['type']]['same'])])[:150]


def logos(folder):
    """{name: file name} of the pictures that came with the CRM."""
    return {f.stem: f.name for f in sorted((folder / 'logos').glob('*')) if f.suffix in PICTURES}


def pictures(page, folder):
    """{record: file name}. A record that someone renamed keeps the picture it came with."""
    came, saved = logos(folder), {r['id']: r for r in page['records']} if (folder / 'logos').exists() else {}
    out = {i: came[n] for i, r in saved.items() if (n := logo_name(r)) in came}
    for x in page['activity'] if came else ():
        r = saved.get(x['record'])
        if r and r['id'] not in out and x['field'] in TYPES[r['type']]['same'] and (n := logo_name(dict(r, values={**r['values'], x['field']: x['old']}))) in came:
            out[r['id']] = came[n]
    return out


# ---- Out
ELSEWHERE = re.compile(r'\btrackr\b', re.I)  # another service's own listing: what only it said is not made public

# Wall Street Prep's own: its relationships with schools and clubs, and its club list. The repository is public, so a field with
# such a name and a text that mentions it stay here. Who may see a record is a rule for its readers, and goes along.
OURS = re.compile(r'(?<![a-z0-9])W\.?S\.?Ps?(?![a-z])|(?<![a-z])wall(?:%20|[\W_])*st(?:reet|r)?(?:%20|[\W_])*prep(?!ar)|^Club list tier$', re.I)


def published(record, values):
    """The values as they are written out. A program that only another service reported goes without that service's name and dates."""
    if not any(ELSEWHERE.search(v) for v in [*record['values'].values(), *values.values()]):
        return values
    dates = ('Opened on', 'Deadline', 'Deadline time', 'Expected window')
    return {k: 'Not confirmed.' if ELSEWHERE.search(v) else v for k, v in values.items() if k not in dates}


def look_at(rows):
    """What a person should read before it is made public: a handle, a profile, or two words that could be a name."""
    words = lambda t: re.findall(r'[^\W\d_]+', t)
    texts = [(r['type'], k, v) for r in rows for k, v in r['values'].items() if isinstance(v, str)]
    often = Counter(w for _, _, v in texts for w in set(words(v)))
    usual = {w for w, n in often.items() if n > 5} | {w for v in [*intake.SCHEMA['notPeople'], *(t for terms in intake.SCHEMA['lists'].values() for t in terms)] for w in words(v)}
    out = {}
    for type_, k, v in texts:
        pairs = [] if v.startswith('http') else re.findall(r"\b[A-Z][a-z'’]+ (?:[A-Z]\. )?[A-Z][a-zA-Z'’-]+", v)
        for m in [*re.findall(r'(?<![\w/.])@\w{3,}|(?:instagram|facebook|twitter|linkedin|tiktok)\.com/\S+', v), *(p for p in pairs if not usual & set(words(p)))]:
            out.setdefault(m, f'{type_}, {k}: {v[:160]}')
    return out


def export(store, out=DATA):
    """Writes each record and field that the workbooks gave, with the value it has now. No history, nothing removed, nothing waiting.
    A value that a person gave since is left out; a record they renamed goes under the workbook's name. So does nothing that only they added.
    Of two records that became one, each value still belongs to the record it was given for: what a person wrote on either stays here."""
    own, public, seen = load(store.private, OWN), {r['id']: r for r in load(store.data, PUBLIC)['records']}, store.view()
    page, at = {r['id']: r for r in seen['records']}, {x['id']: x['record'] for x in seen['activity']}  # at: where a line's record is by now
    left, made, sets, theirs, gave, followed = dict(names_and_contacts=0, wall_street_prep=0, added_by_people=0), {}, {}, set(), {}, set()
    was = {x['id']: x['was'] for x in seen['activity'] if x.get('was')}  # the record a line was for, when that became part of another
    joins = [x for x in own['activity'] if x.get('into') and not x.get('undone')]
    named_anew, parts = {y['id'] for x in joins for y in renames(x, own)}, {}
    lines = [(x, page[at[x['id']]], was.get(x['id'], at[x['id']])) for x in own['activity'] if not x.get('undone') and not x.get('undoes') and not x.get('into') and at.get(x['id']) in page]
    lines.sort(key=lambda l: l[2] != l[1]['id'])  # what the record that stayed was given comes first
    for x, r, i in lines:
        mine = BY in x['by'].split(', ')
        for k, v in (x['values'] if x['field'] == '' and x.get('values') else {x['field']: x['value']}).items():
            if x['id'] in named_anew:  # nobody's answer: what it names has another name now, and clean() finds that
                followed.add((i, k))
                continue
            (theirs.discard if mine else theirs.add)((i, k))
            if mine:
                gave.setdefault(i, {})[k] = v
                if i != r['id'] and i not in public:
                    parts.setdefault(r['id'], {}).setdefault(k, v)
        if mine and x['field'] == '':
            made[r['id']] = {}
    plain = lambda r: {**parts.get(r['id'], {}), **public.get(r['id'], {'values': {}})['values'], **gave.get(r['id'], {})}  # without what people said
    ours = {i: dict(r, values=plain(r)) for i, r in page.items() if i in public or i in made}
    named = {(r['type'], fold(intake.title_of(r))) for r in ours.values()}
    only_theirs = {(r['type'], fold(intake.title_of(r))) for i, r in page.items() if i not in ours and TYPES[r['type']]['book'] is not None} - named  # a search firm is named by the workbooks and has a record only here
    kept = {}  # {what names a record that became part of another: the one that stayed}
    for x in joins:
        r = ours.get(at.get(x['id']))
        if r:
            up = TYPES[r['type']].get('parent')
            kept[x['record']] = kept[r['type'], fold(r['values'].get(up)) if up else '', fold(x['old'])] = r

    def private(text):
        why = '' if not text else 'names_and_contacts' if intake.person(text) else 'wall_street_prep' if OURS.search(text) else ''
        if why:
            left[why] += 1
        return bool(why)

    def clean(type_, values, of):
        """Without a value that reaches someone, or names what only people added. None when the record makes no sense without it."""
        out, named_by = {}, {**of, **values}
        for k, v in values.items():
            f = intake.field_of(type_, k)
            if not f or not v:
                continue
            r = (ours.get(v) or kept.get(v)) if f['kind'] == 'ref' else None
            if f['kind'] == 'ref' and not r:
                up = TYPES[f['to']].get('parent')
                stayed = kept.get((f['to'], fold(named_by.get(up)) if up else '', fold(v)))
                v = intake.title_of(stayed) if stayed else v
            if private(k) or k != 'Who may see' and private(intake.title_of(r) if r else v) or f['kind'] == 'ref' and not r and (v in page or (f['to'], fold(v)) in only_theirs):
                if f.get('need') or k in TYPES[type_]['same'][:2]:
                    return None
                continue
            out[k] = {'of': name_of(r['type'], r['values'])} if r else v  # a record that is named by its number is written out by name
        one = TYPES[type_].get('needsOneOf', ())
        return None if not of and any(values.get(n) for n in one) and not any(out.get(n) for n in one) else out
    made = {}
    for x, r, i in lines:
        if BY not in x['by'].split(', '):
            left['added_by_people'] += 1
            continue
        new = x['field'] == '' and bool(x.get('values'))
        needed = {*name_of(r['type'], r['values']), *(f['name'] for f in TYPES[r['type']]['fields'] if f.get('need'))}
        now = {k: gave[i][k] if (i, k) in theirs or (i, k) in followed or i != r['id'] or not gave[i][k] else r['values'].get(k, '') for k in (x['values'] if new else [x['field']]) if (i, k) not in theirs or new and k in needed}
        now = published(r if i == r['id'] else dict(r, values=gave[i]), now)
        same = now == (x['values'] if new else {x['field']: x['value']})
        base = dict(type=r['type'], at=x['at'], **{k: x[k] for k in ('source', 'quote') if x.get(k) and (same or new and k == 'source') and not ELSEWHERE.search(x[k]) and not private(x[k])})
        if i != r['id'] and i in public:  # a copy that starts has that record of the updater's by itself
            if now:
                sets[i, x['field']] = dict(base, of=name_of(r['type'], public[i]['values']), values=now)
        elif i != r['id'] and r['id'] in public and r['id'] not in made:  # it filled blanks of the updater's record
            for k, v in now.items():
                if v and r['values'].get(k) == v and not public[r['id']]['values'].get(k):
                    sets[r['id'], k] = dict(base, of=name_of(r['type'], public[r['id']]['values']), values={k: v})
        elif i != r['id'] and r['id'] in made:
            to = made[r['id']]['values']
            to.update({k: v for k, v in now.items() if v and not to.get(k) and not (r['id'] in gave and (r['id'], k) in theirs)})
        elif new:
            made[r['id']] = dict(base, values=now)
        elif r['id'] in made:
            made[r['id']]['values'].update(now)
        elif r['id'] in public and now:
            sets[r['id'], x['field']] = dict(base, of=name_of(r['type'], public[r['id']]['values']), values=now)
    rows = [y for r in [*made.values(), *sets.values()] if (y := dict(r, values=clean(r['type'], r['values'], r.get('of', {}))))['values']]
    with locked(store.private):  # this copy has them all, and never brings them in again
        own = load(store.private, OWN)
        own['brought'] = sorted({*own.get('brought', ()), *map(mark, rows)})
        save(store.private, OWN, own)

    def used(c):
        """A field, a choice or a kind of record that people made goes along only when something written here is in it."""
        if not c.get('by') or BY in c['by'].split(', '):
            return True
        if 'list' in c:
            terms = {fold(t) for t in c.get('terms') or [c.get('term')]}
            return any(fold(v) in terms for r in rows for k, v in r['values'].items() if isinstance(v, str) and intake.field_of(r['type'], k).get('list') == c['list'])
        return any(r['type'] == c['type'] and ('field' not in c or c['field']['name'] in r['values']) for r in rows)
    inside = lambda c: any(OURS.search(x) for x in (c.get('list', ''), c.get('term', ''), c.get('field', {}).get('name', '')))
    asks = lambda f: {k: v for k, v in f.items() if k != 'ask' or not OURS.search(v)}  # its question goes, and the field stays: its values are written out
    fields = [{k: [t for t in v if not OURS.search(t)] if k == 'terms' else asks(v) if k == 'field' else v for k, v in c.items() if k != 'by'} for c in load(store.private, FIELDS)['changes'] if used(c) and not inside(c)]
    line = lambda x: '  ' + json.dumps(x, ensure_ascii=False)
    (out / FILE).write_text('{\n "fields": [\n' + ',\n'.join(map(line, fields)) + '\n ],\n "records": [\n' + ',\n'.join(map(line, rows)) + '\n ]\n}\n', encoding='utf-8')
    (out / 'logos').mkdir(exist_ok=True)
    pictures = 0
    for f in sorted((store.private / 'logos').glob('*')):
        if f.suffix in PICTURES and f.stem in ours and not OURS.search(intake.title_of(ours[f.stem])):
            shutil.copyfile(f, out / 'logos' / (logo_name(ours[f.stem]) + f.suffix))
            pictures += 1
    return dict(records=len(made), corrections=len(sets), fields=len(fields), logos=pictures, left_out=left, look_at=look_at(rows))


# ---- In
def mark(row):
    return digest(json.dumps(row, sort_keys=True, ensure_ascii=False))


def bring_in(store):
    """Adds what this copy does not have yet. A person's own answer is never replaced. Returns how many lines it wrote."""
    if not (store.shipped / FILE).exists():
        return 0
    given = json.loads((store.shipped / FILE).read_text(encoding='utf-8'))
    have = set(load(store.private, OWN).get('brought', ()))
    todo = [r for r in given['records'] if mark(r) not in have]
    if not todo:
        return 0
    for change in given['fields']:
        with contextlib.suppress(Refused):  # it is here by now
            store.alter(change)
    with locked(store.private):
        own, public = load(store.private, OWN), load(store.data, PUBLIC)
        page, wrote, done = view(public, own), [], own.setdefault('brought', [])
        at = {x['id']: x['record'] for x in page['activity']}  # a record that the updater has too goes by its number
        was = {x['id']: x['was'] for x in page['activity'] if x.get('was')}
        lines = [(x, at.get(x['id'], x['record'])) for x in own['activity'] if not x.get('undoes') and not x.get('into')]
        ours = {i for x, i in lines if x['field'] == '' and x.get('values')}
        gone = intake.Saved([dict(type=x['type'], values=x['values']) for x, _ in lines if x.get('undone') and BY in x['by'].split(', ') and x['field'] == '' and x.get('values')])
        # What a person joined with another, or took out, does not come back either. What names the first names the one that stayed.
        first = {**{r['id']: r for r in public['records']}, **{x['record']: x for x in own['activity'] if x['field'] == '' and x.get('values')}}
        ended = [x for x in own['activity'] if x['field'] == '' and x.get('values') is None and not x.get('undoes') and not x.get('undone') and x['record'] in first]
        away = intake.Saved([dict(id=at.get(x['id']) if x.get('into') else '', type=first[x['record']]['type'], values=first[x['record']]['values']) for x in ended])
        saved, before = {r['id']: r for r in page['records']}, {}  # before: what a record was called until someone renamed it
        for x in reversed(own['activity']):
            r = before.get(at.get(x['id']), [saved.get(at.get(x['id']))])[-1]
            if r and x['id'] not in was and x['field'] in TYPES[r['type']]['same']:
                before.setdefault(r['id'], []).append(dict(r, values={**r['values'], x['field']: x['old']}))
        before = intake.Saved([r for rs in before.values() for r in rs])

        def find(type_, values):
            return here.find(type_, values) or (r := before.find(type_, values)) and saved[r['id']]
        here, last = intake.Saved(page['records']), {}
        theirs = {(i, k) for x, i in lines if BY not in x['by'].split(', ') and not x.get('undone') for k in ([k for k, v in x['values'].items() if v] if x['field'] == '' and x.get('values') else [x['field']])}
        for r in [*page['records'], *({'id': x['record']} for x in own['activity'])]:
            head, _, n = r['id'].rpartition('-A')
            if head and n.isdigit():
                last[head] = max(last.get(head, 0), int(n))

        def stayed(type_, values):
            r = away.find(type_, values)
            return r and saved.get(r['id'])

        def named(type_, values):
            """The values as they are written here, or None while a record they name is not here yet."""
            out = {}
            for k, v in values.items():
                f = intake.field_of(type_, k)
                if not f:
                    continue
                if isinstance(v, dict):
                    r = find(f['to'], v['of']) or stayed(f['to'], v['of'])
                    if not r:
                        return None
                    v = r['id']
                elif f['kind'] == 'ref' and v:
                    to = TYPES[f['to']]
                    name = {to['title']: v, **({to['parent']: values.get(to['parent'])} if to.get('parent') else {})}
                    r = not find(f['to'], name) and stayed(f['to'], name)
                    v = intake.title_of(r) if r else v
                out[k] = v
            return out
        waiting = todo
        while waiting:  # a record that names another comes after it
            later = []
            for row in waiting:
                t, values = TYPES.get(row['type']), None
                if t:
                    values = named(row['type'], row['values'])
                if values is None:
                    later.append(row)
                    continue
                found = find(row['type'], row.get('of') or values)
                if not found and (gone.find(row['type'], row.get('of') or values) or away.find(row['type'], row.get('of') or values)):  # someone took it out here
                    done.append(mark(row))
                    continue
                if 'of' in row and not found:
                    later.append(row)
                    continue
                base = dict(at=row['at'], by=BY, source=row.get('source', ''), quote=row.get('quote', ''))
                if 'of' in row or found and found['id'] in ours:
                    for k, v in values.items():
                        old = found['values'].get(k, '')
                        if old != v and (found['id'], k) not in theirs and published(found, {k: old}).get(k) != v:  # what was published may say less than this copy
                            wrote.append(dict(base, id=digest(BY, found['id'], k, v), record=found['id'], label=intake.name_of(found), field=k, old=old, value=v))
                            found['values'][k] = v
                            here.put(found)
                else:
                    head = t['prefix'].rstrip('-')
                    last[head] = last.get(head, 0) + 1
                    new = dict(id=f'{head}-A{last[head]:0{t["digits"]}d}', type=row['type'], values=values)
                    wrote.append(dict(base, id=digest(BY, new['id'], row['at']), record=new['id'], type=row['type'], label=intake.name_of(new), field='', old='', value=intake.title_of(new), values=dict(values)))
                    if not found:  # else the updater has it too, and view() makes them one
                        ours.add(new['id'])
                        here.put(new)
                done.append(mark(row))
            if len(later) == len(waiting):
                print(f'{len(later)} workbook rows name a record that is not here. They are tried again at the next start.', flush=True)
                break
            waiting = later
        own['activity'] += wrote
        save(store.private, OWN, own)
    return len(wrote)


if __name__ == '__main__':
    from pathlib import Path
    store = Store()
    store.fields()
    print(json.dumps(export(store), indent=1))
    print(f'Written to {Path(DATA) / FILE} and {Path(DATA) / "logos"}. Look at both before you push them.')
