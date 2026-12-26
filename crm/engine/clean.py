"""What Ask may read, which is what goes to OpenAI, while some records are kept from it (CRM_KEPT_FROM_ASK, the workbooks).

It is built up, not blanked out: the updater's public files, and of what people did only the parts named here, each known to
be free of the kept records. So a new field, note or label stays out until someone lets it in here. In doubt, it is left out.
Words a person types themselves (a question's text, a chat) are theirs, and go as they are.
"""
import intake
from intake import SCHEMA, SHIPPED, TYPES, fold, link_key, name_of, several, title_of

WRITTEN = ('text', 'long', 'link', 'domain', 'file')  # an edit of these may keep part of what stood there; a date or a choice does not


def schema(changes, kept):
    """The fields and choices: those that ship with the CRM, and those that people added and signed."""
    shipped, signed = SHIPPED, [c for c in changes if c.get('by') and not kept(c)]
    types = {c['type'] for c in signed if 'make' in c} | set(shipped['types'])
    fields = {(c['type'], c['field']['name']) for c in signed if 'field' in c} | {(c['type'], f['name']) for c in signed if 'make' in c for f in c['make'].get('fields') or []}
    terms = {(c['list'], t) for c in signed if 'list' in c for t in (c.get('terms') or [c.get('term')])}
    lists = {*shipped['lists'], *(name for name, _ in terms)}
    ours = lambda k, f: (k, f['name']) in fields or k in shipped['types'] and any(f['name'] == x['name'] for x in shipped['types'][k]['fields'])
    return dict(lists={k: [t for t in l if t in shipped['lists'].get(k, ()) or (k, t) in terms] for k, l in SCHEMA['lists'].items() if k in lists},
                types={k: {**t, 'fields': [f for f in t['fields'] if ours(k, f) and f.get('list', next(iter(lists))) in lists and f.get('to', k) in types]} for k, t in TYPES.items() if k in types})


class Clean:
    def __init__(self, public, own, changes, kept):
        self.public, self.kept = public, kept
        self.types = schema(changes, kept)
        self.lists, self.types = self.types['lists'], self.types['types']
        self.type_of = {r['id']: r['type'] for r in public['records']}
        self.seen = {}  # {(record, field): every value it is known to have had, free of the kept records}
        self.links = set()  # the updater's own
        self.typed = {}  # {(record, field): the choices people added there}
        self.saved = intake.Saved(public['records'])
        self.same = {}  # a person's record the updater found later: its ID there
        for r in public['records']:
            for k, v in r['values'].items():
                self.saw(r['id'], k, v)
                if str(v).startswith('http'):
                    self.links.add(link_key(v))
            for p in r.get('postings', ()):
                self.links.add(link_key(p['link']))
                for k, fact in p.get('facts', {}).items():
                    self.saw(r['id'], k, fact[0])
        for x in public['activity']:
            self.saw(x['record'], x['field'], x['old'], x['value'])
            self.links.add(link_key(x['source']))
        for q in public['queue']:
            self.links.add(link_key(q['url']))
        self.ids = {x['id'] for x in public['activity']}
        hidden = [x for x in [*own['activity'], *own['queue']] if kept(x)]
        texts = [t for x in hidden for t in [*x.values(), *(x.get('values') or x.get('row') or {}).values()] if isinstance(t, str) and t.startswith('http')]
        self.told = {q['id']: q['told'] for q in own['queue'] if 'told' in q}  # what the writer saw, of an edit that waited
        self.secret = {link_key(t) for t in texts} - self.links
        self.own = {'version': 1, 'activity': [y for x in own['activity'] if not kept(x) and (y := self.line(x))], 'decided': own['decided']}
        self.own['queue'] = [y for q in own['queue'] if not kept(q) and (y := self.waiting(q))]

    def saw(self, record, field, *values):
        self.seen.setdefault((self.same.get(record, record), field), {''}).update(values)

    def field(self, type_, name):
        return next((f for f in self.types.get(type_, {}).get('fields', ()) if f['name'] == name), None)

    def value(self, type_, name, v):
        """What a person wrote or chose, or ''. Names of other records are looked at last, in refs()."""
        f = self.field(type_, name)
        if not f or f['kind'] == 'list' and not set(several(f, v)) <= set(self.lists.get(f['list'], ())) or f['kind'] == 'link' and link_key(v) in self.secret:
            return ''
        return v

    def link(self, url):
        return url if url and link_key(url) in self.links else ''

    def change(self, type_, record, field, new, *before):
        """(old, new) of an edit, or None when it was made on top of a kept value and may still hold part of it."""
        f, known = self.field(type_, field), self.seen.get((self.same.get(record, record), field), {''})
        good = all(b in known for b in before)
        if f and f.get('many') and new:  # of several choices, those a person put there are free. An edit that still holds another one of a kept value is not
            typed, stood = self.typed.setdefault((self.same.get(record, record), field), set()), {c for b in before for c in several(f, b)}
            typed |= set(several(f, new)) - stood
            if {c for b in before if b not in known for c in several(f, b) if c in several(f, new)} - typed - {c for v in known for c in several(f, v)}:
                return None
        if not f or not good and new and f['kind'] in WRITTEN:
            return None
        value = self.value(type_, field, new)
        return None if new and not value else (before[0] if good else '', value)

    def line(self, x):
        out = {k: x[k] for k in ('id', 'at', 'by', 'record', 'field', 'undone', 'undoes') if k in x} | dict(source=self.link(x['source']), quote='', label='', old='', value='')
        if x.get('undoes') and x['undoes'] not in self.ids:
            return None
        if x['field'] == '' and x.get('values') is not None:
            if x['type'] not in self.types:
                return None
            row = {k: v for k, given in x['values'].items() if (v := self.value(x['type'], k, given))}
            self.type_of[x['record']] = x['type']
            twin = self.saved.find(x['type'], row)
            if twin:
                self.same[x['record']] = twin['id']
            for k, v in row.items():
                self.saw(x['record'], k, v)
            return out | dict(type=x['type'], values=row, value=row.get(self.types[x['type']]['title'], ''))
        type_ = self.type_of.get(x['record'])  # none: it was added with the kept records
        if not type_:
            return None
        if x['field'] == '':
            if x.get('into'):  # two records made one: only when both may be read, and then without what was filled in
                if x['into'] not in self.type_of:
                    return None
                for part in (self.seen, self.typed) if not x.get('undone') else ():  # what filled its blanks is as free there
                    for (i, field), had in list(part.items()):
                        if i == self.same.get(x['record'], x['record']):
                            part.setdefault((self.same.get(x['into'], x['into']), field), set()).update(had)
                return out | dict(into=x['into'], type=type_, fills={})
            return out
        got = self.change(type_, x['record'], x['field'], x['value'], x['old'], *(self.told[i] for i in x.get('finds', [])[:1] if i in self.told))
        if not got:
            return None
        if not x.get('undone'):
            self.saw(x['record'], x['field'], got[1])
        return out | dict(old=got[0], value=got[1])

    def waiting(self, q):
        out = {k: q[k] for k in ('id', 'kind', 'type', 'by', 'state', 'found')} | dict(url=self.link(q['url']), why=f'Added by {q["by"]}.', record='', label='', column='', old='', new='')
        if q['type'] not in self.types:
            return None
        if q['kind'] == 'new':
            return out | dict(row={k: v for k, given in q['row'].items() if (v := self.value(q['type'], k, given))})
        got = self.type_of.get(q['record']) and self.change(q['type'], q['record'], q['column'], q['new'], q['old'], q['told'])
        return out | dict(record=q['record'], column=q['column'], old=got[0], new=got[1]) if got else None

    def finish(self, page):
        """Names of other records only where Ask sees that record too, and labels written from what is here."""
        known = {r['id']: r for r in page['records']}
        names = {(r['type'], fold(n)) for r in page['records'] for n in (r['id'], title_of(r), name_of(r))}

        def named(type_, field, v):
            f = self.field(type_, field)
            return v if not v or not f or f['kind'] != 'ref' or (f['to'], fold(v)) in names else ''
        row = lambda type_, values: {k: named(type_, k, v) for k, v in values.items() if self.field(type_, k)}
        for r in page['records']:
            r['values'] = row(r['type'], r['values'])
        for part in ('activity', 'queue', 'drops'):
            page[part] = [x for x in page[part] if x.get('record') in known or part == 'queue' and x['kind'] == 'new']
        for x in [*page['activity'], *page['queue']]:
            r = known.get(x.get('record'))
            if x.get('kind') == 'new':
                x['row'] = row(x['type'], x['row'])
                r = dict(type=x['type'], values=x['row'])
            x['label'] = name_of(r)
            for k in ('old', 'new', 'value'):
                if x.get(k):
                    x[k] = named(r['type'], x.get('field') or x.get('column'), x[k])
        for d in page['drops']:
            d['firm'] = known[d['record']]['values'].get('Firm', '')
        return page
