"""What Ask hands its assistant before the first look: all that is saved about the firms and universities a question names.

Most questions name a firm, and an assistant that has to look for it first spends a round on its spelling and three more on its
programs, its interviews and what was learned. Here that is one lookup by name on this machine, from only what the assistant may read.
"""
import difflib
import re
from collections import Counter

import lookup
from intake import fold, several, title_of

MOST, LONG = 4, 16_000  # firms or universities for one question, and characters about each
NEAR = {'firm': ('interview', 'insight', 'hiring', 'client', 'event'), 'school': ('club', 'event', 'insight', 'hiring', 'calendar', 'headhunter')}  # which records say something about one, after its programs
WHEN = {'event': 'Date', 'calendar': 'Starts'}  # of these only what is still to come


def named(text, saved):
    """[(kind, name)] that a text names, also with a letter wrong or left out."""
    words, out = lookup.plain(text), []
    left = f' {words} '
    for name in sorted(saved.names, key=len, reverse=True):
        may = {k: v for k, v in saved.names[name].items() if k in NEAR}
        if may and f' {name} ' in left:
            left = left.replace(f' {name} ', ' . ')
            out += [(k, v) for k, v in may.items()][:1]
    said = left.split()
    common = {*map(lookup.stem, lookup.PLAIN), *lookup.SMALL, *lookup.STATES, *lookup.MONTHS, *(w for l in lookup.KINDS.values() for p in l.split('|') for w in p.split())}
    known = [n for n, may in saved.names.items() if set(may) & set(NEAR) and len(n) > 4]
    for size in (3, 2, 1):
        for i in range(len(said) - size + 1):
            part = said[i:i + size]
            words = ' '.join(part)
            if '.' in part or len(words) < 6 or all(w in common for w in part):
                continue
            if like := difflib.get_close_matches(words, known, 1, .87):
                out.append(next((k, v) for k, v in saved.names[like[0]].items() if k in NEAR))
                said[i:i + size] = ['.'] * size
    return list(dict.fromkeys(out))[:MOST]


def line(r, *without):
    return f'- {r["id"]}: ' + '; '.join(f'{k}: {" ".join(v.split())[:400]}' for k, v in r['values'].items() if v and k not in without)


def about(kind, name, saved, openings=()):
    """What is saved about one firm or university, in lines."""
    field, today = 'Firm' if kind == 'firm' else 'School', saved.today.isoformat()
    own = next((r for r in saved.of[kind] if title_of(r) == name), None)
    out = [f'{name}', line(own) if own else '- it has no record of its own']
    if kind == 'firm':
        programs = [r for r in saved.of['program'] if r['values'].get('Firm') == name]
        now = sorted((r for r in programs if r['values'].get('Status') != 'Closed'), key=lambda r: (r['values'].get('Status') != 'Opened', r['values'].get('Deadline') or '9'))
        out += [f'- {x["firm"]} said that applications open on {x["on"]} ({x.get("url", "")})' for x in openings if x['firm'] == name]
        out.append(f'{len(programs)} programs: ' + (', '.join(f'{n} {k.lower()} {s.lower()}' for (k, s), n in Counter((lookup.kind(r['values']), r['values'].get('Status', 'no status')) for r in programs).most_common()) or 'none') + '. Those that are not closed:')
        out += [line(r, 'Firm', 'Verification', 'Checked on', 'Application link' if len(now) > 12 else '') + f'; Kind: {lookup.kind(r["values"])}' for r in now]
    for t in NEAR[kind]:
        f = 'Client' if t == 'client' else field
        rows = [r for r in saved.of.get(t, ()) if name in several(None, r['values'].get(f, '')) and (t not in WHEN or r['values'].get(WHEN[t], '') >= today)]
        if rows:
            rows.sort(key=lambda r: r['values'].get(WHEN.get(t) or 'Step number', '') or '9')
            out += [f'{len(rows)} {lookup.kind_of(t, len(rows))}{" to come" if t in WHEN else ""}:', *(line(r, f) for r in rows)]
        else:
            out.append(f'No {lookup.kind_of(t, 2)}{" to come" if t in WHEN else ""} in your copy.')
    text, n = '', 0
    for x in out:
        if len(text) + len(x) > LONG:
            return text + f'({len(out) - n} more lines are left out. Look them up.)'
        text, n = text + x + '\n', n + 1
    return text.rstrip()


def brief(question, seen, today, record=None):
    """All of it for one question. `record`: the one that is open beside it."""
    saved = lookup.Saved(seen, today)
    values = record['values'] if record else {}
    them = named(question, saved)
    own = [(k, v) for k, v in (('firm', values.get('Firm')), ('school', values.get('School'))) if v and (k, v) not in them]
    return '\n\n'.join(about(k, v, saved, seen.get('openings', [])) for k, v in [*own, *them][:MOST])
