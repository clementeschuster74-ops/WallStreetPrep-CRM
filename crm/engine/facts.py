"""What a posting says about itself: visa, rolling review, cover letter, tests, class year, GPA and pay.

facts(title, text, form, place) gives {field: (value, the posting's own words)}. A field is there only when the posting
states it. When it says two things, or something these rules cannot read, the field is left out: blank means "the
posting does not say", never "no". To teach it a new wording, add it here and to test_facts.py.
"""
import re

import boards

EDITION = 6  # one higher when the rules change: every posting is then read again at its board's next turn
FIELDS = ('Review type', 'Visa sponsorship', 'Graduating class', 'Year of study', 'Minimum GPA', 'Pay', 'Deadline time', 'Announced last day', 'Cover letter', 'Transcript', 'Written questions', 'Online test', 'Test provider', 'Track', 'Eligibility focus')
I = re.I
MONTH = r'(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?'
MUST = re.compile(r'\b(?:required|must|mandatory|will (?:receive|need|be (?:asked|invited|sent))|need(?:s|ed)? to|please (?:include|submit|upload|attach|provide)|not (?:be )?(?:considered|complete))\b', I)
NOT_MUST = re.compile(r'\b(?:optional|not (?:required|necessary|mandatory)|encouraged?|welcome|if you (?:wish|like))\b', I)


def sentences(text):
    """The text in sentences. "U.S." and "Dec." do not end one."""
    return [s.strip(' *•-–\t') for line in text.split('\n') for s in re.split(r'(?<=[a-z0-9)]{2}[.!?])(?<!Dec\.)(?<!Jan\.)(?<!approx\.)\s+(?=[A-Z*•"“(])', line) if 3 < len(s) < 1500]


def said(s):
    return re.sub(r'\s+', ' ', s)[:300]


def one(found):
    """The value all of them agree on."""
    return found[0] if found and len({v for v, _ in found}) == 1 else None


# ---- One function for each kind of fact ----
SPONSOR = r'(?:sponsorship|sponsor work authori[sz]ation|sponsor (?:\w+ ){0,3}?(?:applicants?|candidates?|visas?|individuals|employees|interns|you)|visa sponsor\w*)'
AT_WORK = re.compile(r'visa|immigration|work authori[sz]|authori[sz]ed to work|work permi|employ|require|hiring|applicants?|candidates?', I)
CASE = re.compile(r'case[- ]by[- ]case', I)
NO_VISA = re.compile(rf"\b(?:not|unable|cannot|without|no|never)\b|n['’]t\b", I)
SOME_VISA = re.compile(r'\b(?:who|that) (?:are|do|is|does) not (?:\w+ ){0,3}?(?:enrolled|graduat\w+|pursuing|hold\w*|have)\b(?:(?!\b(?:authori[sz]\w*|visas?|status|permits?|citizen\w*|residen\w*)\b)[^;]){0,200}\b(?:degree|stem|field of study)\b', I)  # refused only to those without a certain degree
ABLE = re.compile(r'\b(?:has|have) the ability to sponsor (?:work authori[sz]ation|(?:work )?visas?)', I)
YES_VISA = re.compile(rf'\b(?:we|will|can|do|does|is able to|are able to|offers?|provides?)\b (?:\w+ ){{0,4}}?{SPONSOR}', I)


FORM = re.compile(r'\?|\b(?:answer|select|choose|tick|check)\b[^.]{0,30}["“‘\'](?:yes|no)\b', I)  # a question of the application form, and how to answer it


def visa(text):
    found = []
    for s in sentences(text):
        if not re.search(SPONSOR, s, I) or not AT_WORK.search(s) or FORM.search(s):
            continue
        if ABLE.search(s):
            found.append(('Yes', said(s)))
        elif CASE.search(s):
            found.append(('Case by case', said(s)))
        elif NO_VISA.search(s) and SOME_VISA.search(s):
            found.append(('Case by case', said(s)))
        elif NO_VISA.search(s):
            found.append(('No', said(s)))
        elif YES_VISA.search(s) and not re.search(r'\b(?:require|need|if|whether)\w*\b', s, I):
            found.append(('Yes', said(s)))
    return one(found)


ON_VISAS = re.compile(r'\b(?i:sponsorship|visas?|H-?1B|work authori[sz]ation)\b|\bOPT\b(?!-)|\bCPT\b')


def silent_on_visas(text):
    """Whether a posting says nothing on the subject. A question of its form and a heading are no answer. Any other words on it, which the rules
    could not read, are not silence."""
    return not any(ON_VISAS.search(s) and not FORM.search(s) and len(s.split()) > 3 for s in sentences(text))


def review(text):
    for s in sentences(text):
        if re.search(r'\bnon-? ?rolling\b|\bnot (?:be )?(?:\w+ing |\w+ed )?(?:\w+ )?(?:on )?(?:a )?rolling (?:basis|review)\b', s, I):
            return 'Fixed window', said(s)
        if re.search(r'\brolling (?:basis|review|admissions?|applications?|deadline)\b|\breview\w*\b[^.]{0,40}\brolling\b|\bdeadline:? rolling\b', s, I):
            return 'Rolling', said(s)
        if re.search(r'\b(?:review|consider)\w*\b[^.]{0,40}\bafter the (?:application )?(?:deadline|window|period)\b', s, I):
            return 'Fixed window', said(s)


def asked_for(text, name):
    """Whether a document is asked for, from sentences that say so right beside its name."""
    found = []
    for s in sentences(text):
        for m in re.finditer(name, s, I):
            near = s[max(0, m.start() - 70):m.end() + 50]
            if NOT_MUST.search(near):
                found.append(('Optional', said(s)))
            elif MUST.search(near):
                found.append(('Required', said(s)))
    return one(found)


def on_form(form, name):
    """The same, from the application form itself: [(label, required, kinds of box)]."""
    hits = [(label, need) for label, need, _ in form if re.search(name, label, I)]
    if not hits:
        return 'Not asked', 'The application form does not ask for it.'
    label, need = max(hits, key=lambda x: x[1])
    return ('Required' if need else 'Optional'), said(f'On the application form: {label.strip()}{"" if need else " (optional)"}')


NOT_WRITING = re.compile(r'^(?:if|do|does|did|are|have|has|will|would|is|can)\b|\bif (?:yes|so|other|applicable|you answered)\b|\bdetails\b|accommodat|specify|\bnames?\b|\blist\b|address|certify|referr|how did you|gpa|\bsat\b|major|school|universit|linkedin|languages|salary', I)


def writing(form):
    own = [(label, need) for label, need, boxes in form if 'textarea' in boxes and 'input_file' not in boxes and not NOT_WRITING.search(label)]
    if not own:
        return 'Not asked', 'The application form asks no written questions.'
    label, need = max(own, key=lambda x: x[1])
    return ('Required' if need else 'Optional'), said(f'On the application form: {label.strip()}')


PROVIDERS = {'HireVue': r'\bHire ?Vue\b', 'Pymetrics': r'\bPymetrics\b', 'SHL': r'\bSHL\b', 'Codility': r'\bCodility\b',
             'Suited': r'(?:[Aa]ssessment|[Tt]est)[^.]{0,30}\bSuited\b|\bSuited\b[^.]{0,20}(?:[Aa]ssessment|[Tt]est)'}
TEST = re.compile(r'\b(?:online|aptitude|numerical|math|cognitive|pre-interview|psychometric|situational judge?ment|video) (?:tests?|assessments?|interviews?)\b', I)


def tests(text):
    out, who = {}, []
    for s in sentences(text):
        names = [(n, said(s)) for n, p in PROVIDERS.items() if re.search(p, s, 0 if n in ('Suited', 'SHL') else I)]
        who += names
        if (names or TEST.search(s)) and MUST.search(s) and not NOT_MUST.search(s):
            out.setdefault('Online test', ('Required', said(s)))
    if provider := one(who):
        out['Test provider'] = provider
    return out


WHEN = rf'(?:(?:{MONTH}(?:\s?/\s?{MONTH})?(?: \d{{1,2}}(?:st|nd|rd|th)?,?)?|Winter|Spring|Summer|Fall|Autumn),? (?:of )?)?20\d\d'
JOIN = r'(?:[\s,;/()–—-]|(?:and|or|to|through|thru|until|by|but|no|not|later|earlier|before|after|than|between|the|of|end|as|late|early)\b)'  # words that make two dates one answer
GRADUATES = re.compile(rf'\bgraduat\w*\b(?! programs?\b)[^.\n]{{0,60}}?(?P<span>{WHEN}(?:{JOIN}{{1,30}}{WHEN})?)', I)
CLASS_OF = re.compile(r'\bclass of (20\d\d)\b', I)


def graduates(title, text):
    for s in [title, *sentences(text)]:
        if m := GRADUATES.search(re.sub(r'\b(Dec|Jan|Jun|Jul|Aug|Sept?|Oct|Nov|Feb|Mar|Apr)\.', r'\1', s)):
            span = m['span']
            if re.search(r'\bbetween\b', m[0], I):
                span = re.sub(r'\s+and\s+', ' to ', span)
            span = re.sub(r'\s*[-–—]\s*|\s+through\s+', ' to ', span)[:80]
            return f'Class of {span}' if span.isdigit() else span[0].upper() + span[1:], said(s)
        if m := CLASS_OF.search(s):
            return f'Class of {m[1]}', said(s)


YEARS = {'Penultimate year': r'\brising seniors?\b|\bpenultimate[- ]year\b|\bpenultimate\b', 'Second year': r'\brising juniors?\b|\bsophomore (?:program|summit|series)\b', 'First year': r'\brising sophomores?\b|\bfreshm[ae]n (?:program|summit|series)\b', 'Final year': r'\bfinal[- ]year (?:student|undergraduate)s?\b'}


def year_of_study(title, text):
    return one([(year, said(s)) for s in [title, *sentences(text)] for year, p in YEARS.items() if re.search(p, s, I)])


def gpa(text):
    for s in sentences(text):
        for m in re.finditer(r'\bGPA\b', s):
            near = s[max(0, m.start() - 45):m.end() + 45]
            for n in re.findall(r'(?<![\d.$/])([234]\.\d{1,2})(?![\d%])(?!\s*(?:scale|/))', re.sub(r'(?:/|out of|on an?)\s*4\.0+(?:\s*scale)?', '', near)):
                if 2.5 <= float(n) < 4:
                    value = f'{float(n):g}'
                    return (value + ('' if '.' in value else '.0') + (' preferred' if re.search(r'\bpreferred\b|\bopen to all\b', s, I) else '')), said(s)


AMOUNT = r'[$£]\s?\d[\d,]*(?:\.\d+)?(?![\d,.]*\s*(?:billion|million|trillion|bn|[bmk]\b))'
PAY = re.compile(rf'(?P<a>{AMOUNT})(?:\s*(?:/ ?(?:hr|hour)|USD)?\s*(?:-|–|—|to|and)\s*(?P<b>[$£]?\s?\d[\d,]*(?:\.\d+)?))?', I)
PAID = re.compile(r'\b(?:salary|pay|paid|compensation|hourly|wage|annuali[sz]ed|pro-?rated|per (?:hour|year|month|week|annum)|weekly|monthly)\b|/ ?(?:hr|hour)\b', I)
NOT_PAY = re.compile(r'\b(?:sign[- ]?on|signing|stipend|housing|relocat\w*|tuition|401|insurance|prize|win|aum|assets|transactions?|revenue|deals?)\b', I)


STATES = dict(zip(boards.CODES.split('|'), boards._words('STATES').split('|')))
BY_PLACE = re.compile(r'(?P<label>[A-Z][^$£:]{1,60}):\s*(?=[$£]\s?\d)')
A_PLACE = re.compile(rf'\b(?:{boards.CODES}|NYC|{"|".join(STATES.values())})\b')


def is_for(label, place):
    """Whether "Virginia Range" or "NY (New York)" is for one of "Richmond, VA; New York, NY"."""
    capital = re.search(r'\bD\.?C\b|District of Columbia', label)
    for one_place in place.split('; '):
        city, _, code = one_place.rpartition(', ')
        if code == 'DC' or capital:
            if code == 'DC' and capital:
                return True
        elif code in STATES and re.search(rf'\b(?:{re.escape(city)}|(?<!West ){STATES[code]}|{code}{"|NYC" if code == "NY" else ""})\b', label):
            return True
    return False


def pay(text, place=''):
    lines = [(m['label'], s) for s in sentences(text) if (m := BY_PLACE.match(s)) and A_PLACE.search(m['label']) and PAY.search(s)]
    if lines:  # one amount for each place: the program's own, or none
        told = [x for label, s in lines if (not place or is_for(label, place)) and (x := amount(s, PAY.search(s)))]
        return told[0] if len({value for value, _ in told}) == 1 else None
    for s in sentences(text):
        m = re.fullmatch(rf'{PAY.pattern}(?: ?USD| ?GBP)?', s, I) or PAID.search(s) and not NOT_PAY.search(s) and PAY.search(s)
        if m:
            return amount(s, m)


def amount(s, m):
    number = lambda x: float(re.sub(r'[^\d.]', '', x).rstrip('.'))
    low, high, mark = number(m['a']), number(m['b']) if m['b'] else 0, m['a'][0]
    per = 'an hour' if re.search(r'hour|/ ?hr\b', s, I) or low < 200 else 'a month' if re.search(r'\bmonth', s, I) and low < 40_000 else 'a week' if re.search(r'per week|weekl ?y|/ ?(?:week|wk)\b', s, I) else 'a year' if low >= 60_000 or re.search(r'salary|annual|per year', s, I) and low >= 20_000 else 'in all' if re.search(r'stipend|lump|one[- ]time|\btotal\b|for the (?:\w+ )?(?:summer|internship|program)', s, I) else ''
    if not per:  # an amount with no period says nothing a student can use
        return None
    show = lambda n: mark + (f'{n:,.0f}' if n == int(n) else f'{n:,.2f}')
    return (f'{show(low)} to {show(high)}' if high > low else show(low)) + f' {per}', said(s)


def closing_time(text):
    for s in sentences(text):
        if re.search(r'\b(?:deadline|appl(?:y|ications?)\b[^.]{0,60}\b(?:by|until|close))', s, I) and (m := re.search(r'\b\d{1,2}(?::\d\d)? ?[ap]\.?m\b\.?(?: ?\(?(?:E[SD]?T|C[SD]?T|P[SD]?T|GMT|BST|Eastern|Central|Pacific)\b)?', s, I)):
            return re.sub(r'\s*\(', ' ', m[0]).upper().replace('.', '').replace('EASTERN', 'Eastern').replace('CENTRAL', 'Central').replace('PACIFIC', 'Pacific'), said(s)


# The first that fits. A bank's "Real Estate" is a group its bankers cover, so banking is asked before the sectors.
TRACKS = [('Restructuring', r'restructuring'), ('Leveraged finance and private credit', r'leveraged finance|private (?:credit|debt)|direct lending|\bcredit\b'), ('Equity research', r'equity research'),
          ('Investment banking: M&A and coverage', r'invest\w* bank|\bm&a\b|mergers|\badvisory\b'), ('Venture capital and growth equity', r'venture|growth equity'), ('Private equity', r'private equity|\bbuyouts?\b|secondaries'),
          ('Real estate', r'real estate'), ('Sales and trading', r'\btrading\b|\btrader\b|global markets'), ('Asset management and hedge funds', r'asset management|hedge fund|investment (?:analyst|associate|management)|\bfundamental\b'), ('Corporate finance and FP&A', r'corporate finance|\bfp&a\b')]
FOCUS = {'Women': r'\bwom[ae]n', 'Veterans': r'\bveterans?\b', 'First-generation': r'\bfirst[- ]gen', 'Diversity program': r'\bdiversity\b'}


def by_title(title, choices):
    return next(((name, title) for name, p in choices if re.search(p, title, I)), None)


def facts(title, text, form=(), place=''):
    form = [x for x in form if x[0]]
    cover, script = asked_for(text, r'cover letters?'), asked_for(text, r'transcripts?')
    out = {
        'Review type': review(text), 'Visa sponsorship': visa(text), 'Graduating class': graduates(title, text), 'Year of study': year_of_study(title, text), 'Minimum GPA': gpa(text), 'Pay': pay(text, place), 'Deadline time': closing_time(text),
        'Cover letter': cover or (on_form(form, r'cover letter') if form else None), 'Transcript': script or (on_form(form, r'transcript') if form else None), 'Written questions': writing(form) if form else None,
        'Track': by_title(title, TRACKS), 'Eligibility focus': by_title(title, FOCUS.items()), **tests(text),
    }
    return {k: v for k, v in out.items() if v}
