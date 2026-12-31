"""The last look at an answer before a person reads it: every sentence, as soon as it is whole.

The assistant reads a part of the records, and the person has all of them. So its words hold no counts of its own: it writes {name}, the
name of one of its looks, and the CRM puts in what that query finds on every record. What it still says of the whole from its part (a
count, the only one, the most, none) is measured against every record here, and goes when it does not hold. That happens sentence by
sentence, so the words still reach the page while the rest is being written. A check may fill in a sentence, weaken what it claims or take
it out. It never turns it into another claim: what is doubtful stays as it was written.

`told` is the same answer with only what the assistant could see. It is what a later question gives back to it.
"""
import contextlib
import datetime as dt
import functools
import re
import traceback

import database
import intake

WORD = {w: n for n, w in enumerate('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split())} | {'a dozen': 12}
MONTH = {m: n for n, m in enumerate('jan feb mar apr may jun jul aug sep oct nov dec'.split(), 1)}
THING = '(?:program|internship|job|role|posting|opening|firm|bank|club|event|universit(?:y|ie)|school|headhunter|record|track|deadline|cutoff)'
KIND = THING.replace('|track|deadline|cutoff', '')
NUMBER = '(?:' + '|'.join(w for w, n in WORD.items() if n > 1) + ')'
UNLIKE = r"(?!(?:day|week|month|year|hour|minute|round|interview|student|week)s?\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)[\w.&/'’-]+"
COUNTED = re.compile(  # a number of records: "7 open programs", "nine banks close", "12 of them", "those 23", "(31)"
    rf"(?P<the>\b(?:the|these|those|all|all of the|its|their|other|[\w.&]+['’]s) )?(?P<b>\*\*)?(?<![\w.,:$£€/#-])(?P<n>(?!(?:19|20)\d\d\b)\d[\d,]*|{NUMBER})\b(?P<e>\*\*)?(?=\s+(?:{UNLIKE}\s+){{0,6}}?{THING}s\b|\s+of (?:them|these|those|which)\b)"
    rf"|(?P<those>\b(?:of the|of these|of those|these|those|all)) (?:\d{{1,4}}|{NUMBER})(?= (?:says?|are|is|have|has|ask|need|close|take|still)\b|[,.;:?])"
    r'|[ \t]\((?P<alone>\d{1,3})\)', re.I)
# A rule of a firm counts nothing: "up to three programs a year", "pick two of these"
RULE = re.compile(r"\b(?:[Uu]p to|[Aa]t (?:most|least)|[Nn]o more than|[Mm]aximum|[Mm]ax|[Mm]inimum of|[Ll]imit(?:s|ed)?)\b[^;:,]*$")
LEAVE = re.compile(r"\b(?:may|must|(?<!\bI )can|[Aa]llow(?:s|ed)?|[Rr]ank|[Cc]hoose|[Ss]elect|(?<![Mm]y )[Pp]ick)\b[^;:,]*$")  # so may these, but not of what is open: "you can apply to nine open roles"
STATE = re.compile(r"(?:\s+[\w.&/'’-]+){0,8}?\s+(?:open|opened|saved|listed|expected|closed|closing|closes?|available)\b", re.I)
A_YEAR = re.compile(r"(?:\s+[\w.&/'’-]+){1,7}?\s+(?:an?|per|each|every) (?:year|cycle|season|semester|candidate|student|applicant|person)\b", re.I)
LEADS = re.compile(r'\b(?:leads(?! to\b)|lead (?:the|with|by|here)|tops (?:the|with|this)|top the|heads? the|comes? (?:first|next|second|third)|ranks? (?:first|second|third|fourth|fifth|highest|lowest|above|below|ahead|behind|just|#|no\b|\d)|is (?:first|second|third)|(?:just|close) (?:below|outside|behind|under)|ties?|tied|(?:has|have|with) (?:the )?(?:most|largest|biggest|fewest))\b', re.I)
ONLY = re.compile(rf'\bthe only (?:[\w-]+ ){{0,4}}?(?:one|{KIND}s?)\b(?!-)(?! I can)|(?<![\w-])no (?:[\w-]+ ){{0,4}}?{KIND}s?\b(?! I can)(?= (?:is|are|has|have|says?|asks?|closes?|takes?|states?)\b)', re.I)
REST = re.compile(r'\b(?:the rest|all others|the others|everything else)(?: of [\w ]+)? (?:is|are|has|have) (?:closed|not)\b', re.I)
NONE = re.compile(r"\b(?:no|none|nothing|not any|not one|neither|without|zero)\b|n[’']t (?:have|any)|\bnot (?:saved|recorded|listed|have)\b", re.I)
INSIDE = re.compile(r'(?:kept|hidden|withheld) from (?:me|you)\b|\bon your side\b|came back for me|as the CRM (?:runs|fills)|the CRM (?:runs|fills in|then puts)|\brecords\.db\b|\bSQL\b', re.I)
# What a "no" can be about, for each kind of record, and what is not a record at all
CALLED = dict(programs='program|internship|job|role|posting|opening|position', firms='firm|bank|employer', universities='university|universitie|school|college', clubs='club|societie|society', events='event|session|workshop|webinar|fair', headhunters='headhunter|recruiter')
FIELD = re.compile(r'\b(?:gpa|minimum|pay|salary|visas?|sponsor\w*|deadlines?|dates?|times?|letters?|rules?|limits?|policy|steps?|interviews?|contacts?|requirements?|locations?|cit(?:y|ies)|tracks?|class|reasons?|need|notes?)\b', re.I)
UNSEEN = re.compile(r"\bif (?:there are )?any\b|\bI (?:can(?:not|[’']t| not)|do(?: not|n[’']t)) (?:see|have)\b|\bin (?:what|the part) I can (?:see|read)\b", re.I)
TWICE = re.compile(r'(?P<name>[^\s\[\]()*][^\[\]()*\n]{2,}?)(?P<b>\*{0,2}) \(\[(?P=name)\]\((?P<to>#[^)\s]+)\)\)', re.I)
PRONOUN = re.compile(r'(?:It|They|Its|Their|Those|These|Both|Of (?:these|those|them))\b')
TODAY = re.compile(r'\b((?:is|are|closes?|closed|due|ends?|expires?)) today\b(?=,? \(?(?:on )?(?:20\d\d-\d\d-\d\d|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(?:,? 20\d\d)?)(?:[*]*[.;:)!?](?!\d)|[*]*$))(?:, )?', re.I)  # the day belongs to it: nothing else follows
NOT = re.compile(r"\b(?:not|no|never|nor|neither|skip|avoid|unlike|instead|too (?:late|early|old|young)|rather than|than|cannot|before|after|until)\b|n[’']t\b", re.I)
CLASS = re.compile(r"\b(?:current|today[’']s|this year[’']s) juniors?\b", re.I)
DATE = re.compile(r'\b(20\d\d)-(\d\d)-(\d\d)\b|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (\d{1,2})\b')
# A sentence ends at a mark with a space after it and a beginning behind that. Not after an initial or a short form.
END = re.compile(r'(?<=[.!?])(?<!\b[A-Z]\.)(?<!\b[a-z]\.[a-z]\.)(?<!\bvs\.)(?<!\bSt\.)(?<!\bNo\.)(?<!\bInc\.)(?<!\bCo\.)(?<!\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.)(?:\*{1,2})?[ \t]+(?=[A-Z0-9*“"\[{$£€(])')
MARK = re.compile(r'[ \t]*(?:[-*•][ \t]+|\d+[.)][ \t]+|>[ \t]?)*')
LIMIT = re.compile(r'(?is)(?:\s+LIMIT\s+\d+)?\s*;?\s*$')
# Words that say which records a number is about, beside the names of firms, regions and seasons
WHICH = {'european': 'europe', 'american': 'us', 'british': 'uk', 'canadian': 'canada', 'internship': 'internship', 'internships': 'internship', 'full time': 'full time', 'discovery': 'discovery program', 'open': 'opened', 'opened': 'opened', 'closed': 'closed', 'expected': 'expected'}
TABLES = 2  # of the CRM between the words
none_of = lambda found: not found[1] or len(found[1]) == 1 and all(x in (0, None) for x in found[1][0])


def named_all(ids, found, records):
    """The answer in the CRM's own words: how many there are, and which, or the first of them."""
    few = len(ids) <= 6
    names = [f'[{re.sub(r"[][|]", " ", intake.title_of(records[i]))}](#{i})' for i in ids[:6 if few else 3]]
    head = 'It is' if len(ids) == 1 else 'They are' if few else 'The first are'
    return f'{found.replace(" All of them are listed below.", "")} {head} {" and ".join(filter(None, [", ".join(names[:-1]), names[-1]]))}.'


def denies(x, sql):
    """Whether a sentence says that there is none of the records a query reads. "No GPA minimum" is no word about events."""
    table = m[1].lower() if (m := re.search(r'(?i)\bFROM\s+"?(\w+)', sql)) else ''
    kind = rf'(?:{CALLED.get(table) or re.escape(table.rstrip("s") or "record")}|record)s?\b'
    between = r"(?:(?!(?:for|in|at|on|of|with|and|or|to|from|by|that|is|are|has|have)\b)[\w.&/'’-]+\s+){0,6}?"
    if re.search(rf"(?:\b(?:no|not any|not one|zero|without)|n[’']t (?:have|any|an?)(?: (?:any|an?))?)\s+{between}{kind}", x, re.I):
        return True
    return bool(re.search(r"\b(?:none|nothing|neither)\b|\bnot (?:saved|recorded|listed)\b", x, re.I)) and not FIELD.search(x) and bool(re.search(rf'\b{kind}', x, re.I) or not re.search(rf'\b{THING}s?\b', x, re.I))


class Checked:
    """both: every record and the assistant's part, as databases. held: whether anything is kept from it. laid: what the person has in front
    of them (ask.answer). question: its numbers may stand. brief: what it was told of the firms in it, whose counts hold unless about() says that there is more."""
    def __init__(self, both, held, laid, question='', brief='', about=lambda: (False, '')):
        self.both, self.held, self.laid, self.looks, self.sqls, self.got = both, held, laid, {}, [], {}
        self.question, self.words = question, None
        self.brief, self.about = brief, functools.cache(about)
        self.may = {int(x.replace(',', '')) for x in re.findall(r'\d[\d,]*', question)} | {n for w, n in WORD.items() if re.search(rf'\b{w}\b', question, re.I)}
        self.again()

    def again(self):
        """From the beginning: what it wrote so far was no answer."""
        self.left, self.told, self.wait, self.mark, self.new, self.lost, self.gone, self.tables, self.any, self.said, self.kind, self.had = '', '', [], '', True, False, False, 0, False, set(), '', False

    def terms(self, text):
        """The firms, regions, seasons, kinds and states that a text names."""
        if self.words is None:
            self.words = dict(WHICH)
            for r in self.both.records.values():
                for v in ((r['values'].get(k) or '') for k in ('Firm', 'Region', 'Cycle', 'Status') if r['type'] in ('firm', 'program')):
                    if len(v := intake.fold(v)) > 1:
                        self.words[v] = v
        text = intake.fold(text).split()
        return {self.words[w] for i in range(len(text)) for n in range(1, 7) if (w := ' '.join(text[i:i + n])) in self.words}

    def soften(self, x, links=0):
        """The words without a number of records that the assistant counted by itself and that every record does not bear out. '' when nothing is left to say."""
        spots = [(m.start(), m.end()) for m in COUNTED.finditer(x)]
        gone, these = [], lambda word: re.sub('(?i)^all( of the)?', lambda m: 'These' if m[0][0] == 'A' else 'these', word)

        def about(m):
            """What is said beside this number, up to the next one, with what stands before the first."""
            end = next((a for a, _ in spots if a >= m.end()), len(x))
            return x[:spots[0][0]] + ' ' + x[m.start():end]

        def put(m):
            if m['n'] and re.match(r'\s+tracks\b|\s+[\w-]+ tracks\s*:', x[m.end():]):  # "two tracks: M&A and restructuring" is how a program is made, and it names them
                return m[0]
            said = m['n'] or m['alone'] or re.search(rf'\d+|{NUMBER}', m[0], re.I)[0]
            n = int(said.replace(',', '')) if said[0].isdigit() else WORD[said.lower()]
            before = x[:m.start('n')] if m['n'] else x[:m.start()]
            if n == links or RULE.search(before) or LEAVE.search(before) and not STATE.match(x[m.end():]) or m['n'] and A_YEAR.match(x[m.end():]) or self.holds(n, about(m), x):
                return m[0]
            if m['those']:
                return 'of them' if m['those'].lower().startswith('of') else these(m['those'])
            if m['alone']:
                return ''
            if n < 2 or re.search(r'(?i)\b(?:(?:only|just|exactly|total of|in all,?) \**|in all )$', x[:m.start('n')]):  # the number is what it says
                gone.append(n)
                return m[0]
            if m['the'] and (m['n'][0].isdigit() or m['the'].lower().strip() not in ('the', 'these', 'those', 'other')):
                return these(m['the']) + ('\0' if not m['b'] or m['e'] else '**')  # the noun follows
            if m['the']:  # "the three programs" are those it has just named
                return m[0]
            word = 'several' if n > 2 else 'some'
            return f"{m['b'] or ''}{word.capitalize() if not x[:m.start()].strip(' *') else word}{m['e'] or ''}"
        x = re.sub('\0\\s*', '', COUNTED.sub(put, x))
        return '' if gone else x

    def look(self, given):
        """One look of the assistant. Its name, when it has one, can stand in the answer."""
        sql = given['sql'].strip()
        self.sqls.append(sql)
        if re.fullmatch('[a-z][a-z0-9_]*', name := given.get('name', '').strip()):
            self.looks[name] = sql

    # ---- What the records say ----
    def found(self, sql):
        """What a query finds, as (on every record, in the assistant's part). None where it does not run."""
        if sql not in self.got:
            out = []
            for db in (self.both.full(), self.both.part):
                try:
                    out.append(database.ask(db, sql))
                except ValueError:
                    out.append(None)
            self.got[sql] = out
        return self.got[sql]

    def holds(self, n, near, whole):
        """Whether a number it counted itself is one that every record bears out: a look has to count the same thing as the words `near` it."""
        if n in self.may or n in {int(x.replace(',', '')) for x in re.findall(r'\d[\d,]*', self.laid.get('found', ''))}:
            return True
        if n in {int(x) for line in self.brief.split('\n') if line[:1].isdigit() for x in re.findall(r'\d+', line.split('.')[0])} and self.about()[0] and not self.about()[1]:
            return True
        for sql in dict.fromkeys(LIMIT.sub('', x) for x in self.sqls):  # with a LIMIT, 12 rows say nothing
            full, part = self.found(sql)
            if not full or not part or not (n == len(full[1]) == len(part[1]) or full[1] == part[1] and any(n in r for r in full[1][:200])):
                continue
            says, reads = self.terms(near), self.terms(' . '.join(re.findall(r"'([^']*)'", sql)))
            if reads - {'opened'} <= self.terms(f'{whole} . {self.question}') and (
                    n == len(full[1]) == len(part[1]) and says <= reads or full[1] == part[1] and any(says <= reads | self.terms(' . '.join(map(str, r))) for r in full[1][:200] if any(type(x) is int and x == n for x in r))):
                return True
        return False

    def wrong_none(self, x):
        """The CRM's own sentence for a "there is none" that every record does not bear out, or ''."""
        words = f' {intake.fold(x)} '
        for sql in dict.fromkeys(self.sqls):
            full, part = self.found(sql)
            if not full or not part or not none_of(part) or none_of(full) or not denies(x, sql):
                continue
            said = [w for y in re.findall(r"'([^']+)'", sql) if len(w := intake.fold(y.strip('%'))) > 3 and not re.fullmatch(r'[\d ]+|opened|expected|closed|internship|full time|(?:summer|spring|full time) \d+', w)]
            if not said or not all(f' {w} ' in words for w in said[:2]):
                continue
            with contextlib.suppress(ValueError):
                ids, found = database.answer(self.both.full(), LIMIT.sub('', sql), self.both.records)
                if ids:
                    return named_all(ids, found, self.both.records)
            return ' '  # there is something, and no list of it
        return ''

    # ---- One sentence ----
    def fit(self, x):
        """fitted, and nothing at all of a sentence that a check breaks on: the others still come."""
        try:
            return self.fitted(x)
        except (LookupError, TypeError, AttributeError):
            traceback.print_exc()
            return '', ''

    def fitted(self, x):
        """(what the person gets of it, the same as the assistant may read it again). Two empty strings when it does not hold."""
        names = [m[1] for m in database.SPOT.finditer(x)]
        if any(n not in self.looks or not self.found(self.looks[n])[0] for n in names) or re.search(r'\{[^{}\n]*\}', database.SPOT.sub('', x)) or INSIDE.search(x):
            return '', ''
        if self.laid.get('stands', True) is None and not names:  # it saw next to nothing of the numbers: only what the CRM puts in is known
            return '', ''
        looks = {n: self.looks[n] for n in names}
        for m in re.finditer(rf"\{{([a-z][a-z0-9_]*)\}}\*{{0,2}}\s+(?:{UNLIKE}\s+){{0,6}}?{THING}s?\b", x):  # a list where a number belongs
            if len(self.found(looks[m[1]])[0][1]) > 1:
                looks[m[1]] = f'SELECT count(*) AS n FROM ({LIMIT.sub("", looks[m[1]])})'
        if any(q in self.said for q in looks.values()):  # the same names twice
            return '', ''
        self.said.update(q for q in looks.values() if len(self.found(q)[0][1]) > 1)
        if names:
            x = re.sub(r',? in the part I can (?:see|read),?| (?:that )?I can (?:see|read)\b', '', x)
        if self.held:
            x = self.soften(x, len(re.findall(r'\]\(#', x)))
            if not x:
                return '', ''
            bare = re.sub(r'\]\([^)]*\)', ']', database.SPOT.sub('', x))
            if NONE.search(bare):
                if any(none_of(self.found(q)[1] or ((), ())) and not none_of(self.found(q)[0]) for q in looks.values()):
                    return '', ''
                if instead := self.wrong_none(bare):
                    once = instead not in self.said and not self.laid.get('blind')  # of a list it saw nothing of, the CRM has spoken already
                    self.said.add(instead)
                    return (instead.strip() if once else ''), ''
            if self.laid.get('blind') and (UNSEEN.search(bare) or PRONOUN.match(bare) and NONE.search(bare) or denies(bare, self.laid.get('sql', ''))):  # it saw none of what is in the list
                return '', ''
            if REST.search(bare) or self.laid.get('stands', True) is False and LEADS.search(bare):
                return '', ''
            if not names and not re.search(r'\b(?:can|could) (?:see|read)\b', x):
                x = ONLY.sub(lambda m: m[0] + ' I can see', x, count=1)
        x = self.dates(x)
        if not x:
            return '', ''
        if not names:
            return x, x
        put = lambda db, records: database.fill(x, looks, db, records)
        return put(self.both.full(), self.both.records), put(self.both.part, self.both.mine) if all(self.found(q)[1] for q in looks.values()) else ''

    def dates(self, x):
        """A day that is not today is not called so. '' for a sentence that gives the summer after the next to this year's juniors. Some firms take sophomores for the next one, so that stands."""
        today, days = dt.date.today(), [(int(m[2]), int(m[3])) if m[1] else (MONTH[m[4].lower()], int(m[5])) for m in DATE.finditer(x)]
        if len(set(days)) == 1 and days[0] != (today.month, today.day):
            x = re.sub('  +', ' ', TODAY.sub(r'\1 ', x))
        summers, y = set(re.findall(r'\bSummer (20\d\d)\b', x)), today.year + (today.month > 6)
        return '' if summers == {str(y + 1)} and CLASS.search(x) and not NOT.search(x) and not re.search(r'\b(?:senior|sophomore|freshm[ae]n)', x, re.I) else x

    # ---- Putting them together again ----
    def out(self, full, told, kind='', always=False):
        """What goes on the page now, with what waited for it. `kind`: list, table, quote or ''."""
        if self.lost and kind == '':
            self.wait = [w for w in self.wait if w[0] != 'lead']  # what announced a list that is gone
        before, mine = (re.sub(r'\n{3,}', '\n\n', ''.join(w[i] for w in self.wait)) for i in (1, 2))
        before = before if self.any else before.lstrip('\n')
        self.wait, self.lost, self.any = [], False, True
        self.told += mine + told if told or not full else ''
        return before + full

    def unit(self, x, ends):
        """One sentence, or a whole line. ends: whether the line ends with it."""
        if self.new and not x.strip():
            return ''
        if self.new:
            self.mark, self.new, self.gone, self.had = MARK.match(x)[0], False, False, False
            x = x[len(self.mark):]
            self.kind = 'table' if x.lstrip().startswith('|') else 'quote' if '>' in self.mark else 'list' if self.mark.strip() else ''
            if not x.strip() and self.kind == 'quote':  # room between the parts of a text to send
                self.wait.append(('nl', self.mark.rstrip(), self.mark.rstrip()))
                self.had = True
        if not x.strip():
            return ''
        kind = self.kind
        text, space = x.rstrip(' \t'), x[len(x.rstrip(' \t')):]
        text = TWICE.sub(lambda m: f"[{m['name']}]({m['to']}){m['b']}", text)
        if re.match(r'\s*#{1,6} ', text) or re.fullmatch(r'\*\*[^*]+[^*.!?]\*\*:?', text.strip()) and ends and not kind:  # a heading waits for what stands under it
            head, mine = self.fit(text)
            self.wait = [w for w in self.wait if w[0] == 'nl'] + ([('head', head, mine)] if head else [])
            self.had = True
            return ''
        if re.fullmatch(r'\*\*[^*]+\*\*', text.strip()) and not ends and len(text.split()) < 5:  # so does a label
            full, told = self.fit(text)
            if full:
                self.wait.append(('label', self.mark + full + space, self.mark + told + space if told else ''))
                self.mark = ''
            return ''
        alone = database.SPOT.fullmatch(text.strip().strip('*').rstrip('.').strip())
        if kind == 'quote':
            text = re.sub(r'\[([^\]\n]+)\]\(#[^)\s]*\)', r'\1', text)
        if self.gone and PRONOUN.match(text):  # it goes on about what went
            full = told = ''
        elif alone and self.mark == '' and alone[1] in self.looks and self.found(self.looks[alone[1]])[0]:
            many = len(self.found(self.looks[alone[1]])[0][1]) > 1
            self.tables += many
            full, told = self.fit(alone[0]) if not many or self.tables <= TABLES else ('', '')
            kind = 'table'
        else:
            full, told = self.fit(text)
        self.gone = not full
        if not full:
            self.lost = True
            return ''
        self.had = True
        mark, self.mark = self.mark, ''
        if ends and text.endswith(':') and kind != 'table':
            self.wait.append(('lead', mark + full, mark + told if told else ''))
            self.lost = False
            return ''
        return self.out(mark + full + space, mark + told + space if told else '', kind)

    def line_end(self):
        if self.new:  # an empty line
            self.wait.append(('nl', '\n', '\n'))
        else:
            self.wait = [w for w in self.wait if w[0] != 'label']
            if self.had:
                self.wait.append(('nl', '\n', '\n'))
        self.new, self.mark = True, ''

    def add(self, piece):
        """What can be shown now."""
        self.left += piece
        out = ''
        while True:
            whole = self.new and re.match(r'[ \t]*(?:\||#|\{|$|[-*•>\d][ \t]?$)', self.left)  # a row, a heading and a list of the CRM are read as a line
            nl, m = self.left.find('\n'), None if whole else END.search(self.left)
            if m and (nl < 0 or m.end() <= nl):
                now, self.left = self.left[:m.end()], self.left[m.end():]
                if self.new and MARK.fullmatch(now):  # "1. " is no sentence
                    rest = END.search(self.left)
                    if not rest and nl < 0:
                        self.left = now + self.left
                        return out
                    end = rest.end() if rest and (self.left.find('\n') < 0 or rest.end() <= self.left.find('\n')) else self.left.find('\n')
                    now, self.left = now + self.left[:end], self.left[end:]
                out += self.unit(now, False)
            elif nl >= 0:
                now, self.left = self.left[:nl], self.left[nl + 1:]
                out += self.unit(now, True)
                self.line_end()
            else:
                return out

    def end(self):
        now, self.left = self.left, ''
        out = self.unit(now, True) if now.strip() else ''
        tail = ''.join(w[1] for w in self.wait if w[0] == 'lead') if not self.lost else ''  # a last line that ends with a colon
        return out + (self.out('', '') if tail and not out else '')
