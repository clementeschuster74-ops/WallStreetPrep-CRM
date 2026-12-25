"""What the CRM still lacks, worked out from what is saved. No AI, no key and no internet: the same records give the same list.

    python3 -B crm/engine/gaps.py            how far each firm and school is
    python3 -B crm/engine/gaps.py --json     all of it, for another program

The rules are the "done when" lists of the Select guide on campus and firm intelligence (December 7, 2026). The firms that come
first are FRM-001 to FRM-031 and the schools are the core targets. Updates shows this list, and it is worked out again
whenever anything is saved: what the job boards and the calendars bring in every day takes itself off it.
"""
import argparse
import datetime as dt
import json
import re
from collections import defaultdict
from pathlib import Path

import intake
from store import PAGES, Store, load

FIRMS, CYCLE, BEFORE, YEARS = 31, 'Summer 2028', 'Summer 2027', ('2026-27', '2027-28')
WEEK, FACTS, CLUBS = 7, 3, 3  # days until a date that no job board confirms is checked again; facts about each; clubs with their intake
FINANCE = {'General finance', 'Investing/Fund', 'IB', 'PE/VC', 'Quant/Trading', 'Real estate', 'Diversity in finance', 'Fintech/Crypto', 'Latino in business and finance'}
RULES = ('Applications allowed', 'Office rule', 'Division rule', 'How fast to apply', 'Application rules')
OWN_PAGE = re.compile(r'(?:Confirmed on an official|Open on the firm|Closed on the firm)')
SITES = Path(__file__).with_name('campus.json')


def gaps(records, today, boards=(), calendars=None, pages=None):
    """{'firms': [...], 'schools': [...], 'checks': [...]}. boards: names of the firms whose job board is read. calendars: schools whose calendar is.
    pages: what pages.py found behind the programs that no job board lists."""
    pages = pages or {}
    calendars = {s['school'] for s in json.loads(SITES.read_text(encoding='utf-8'))} if calendars is None else set(calendars)
    kinds, of = defaultdict(list), defaultdict(list)
    for r in sorted(records, key=lambda r: r['id']):  # so that their order never matters
        kinds[r['type']].append(r)
        for k in ('Firm', 'School'):
            if r['type'] not in ('firm', 'school') and r['values'].get(k):
                of[r['type'], k, r['values'][k]].append(r)
    has = lambda r, *names: all(r['values'].get(n) for n in names)
    old = (dt.date.fromisoformat(today) - dt.timedelta(WEEK)).isoformat()

    def confirmed(p):
        """On the firm's own page: its job board is read every day, or someone opened the page in the last week."""
        page = pages.get(p['id'], {})
        if page.get('state') in ('gone', 'changed'):
            return False
        return bool(p.get('postings')) or page.get('at', '')[:10] >= old or bool(OWN_PAGE.match(p['values'].get('Verification', ''))) and (p['values'].get('Status') == 'Closed' or p['values'].get('Checked on', '') >= old)

    def standing(r, rows):
        """rows: (what it needs, whether it has it, the records that lack it)."""
        return dict(record=r['id'], name=intake.title_of(r), done=sum(bool(ok) for _, ok, _ in rows), of=len(rows), missing=[dict(what=w, records=[x['id'] for x in l]) for w, ok, l in rows if not ok])

    def firm(r):
        name = r['values']['Firm']
        own = of['program', 'Firm', name]
        now = [p for p in own if p['values'].get('Cycle') == CYCLE and p['values'].get('Region') == 'US']
        told = of['insight', 'Firm', name]
        steps = of['interview', 'Firm', name]
        lack = lambda good: [p for p in now if not good(p)]
        return standing(r, [
            (f'A US program for {CYCLE}', now, []),
            ('Every current program checked on the firm’s own page', now and not lack(confirmed), lack(confirmed)),
            ('A link to apply for every current program', now and not lack(lambda p: has(p, 'Application link')), lack(lambda p: has(p, 'Application link'))),
            ('The cities of every current program', now and not lack(lambda p: has(p, 'Location')), lack(lambda p: has(p, 'Location'))),
            ('The interview steps, each with its source', len(steps) >= 2 and all(has(s, 'Source page') for s in steps), [s for s in steps if not has(s, 'Source page')]),
            ('How many applications it allows, and its rules', any(has(r, n) for n in RULES), []),
            ('What it says about visa sponsorship', has(r, 'Visa sponsorship stated') or any(has(p, 'Visa sponsorship') for p in now), []),
            (f'When its {BEFORE} programs opened and closed', any(p['values'].get('Cycle') == BEFORE and p['values'].get('Region') == 'US' and has(p, 'Opened on', 'Deadline') for p in own), []),
            (f'{FACTS} facts about it, from two sources', len(told) >= FACTS and len({x['values'].get('Source page') or x['values'].get('Where it came from') for x in told}) > 1, []),
            ('Its job board, read every day', name in boards, []),
        ])

    def school(r):
        name = r['values']['School']
        days, hires = of['calendar', 'School', name], of['hiring', 'School', name]
        clubs = [c for c in of['club', 'School', name] if c['values'].get('Type') in FINANCE and c['values'].get('Status') not in ('Inactive', 'Merged', 'Not found')]
        ahead = [e for e in of['event', 'School', name] if (e['values'].get('Ends') or e['values'].get('Date', '')) >= today]
        return standing(r, [
            ('The career office’s page', has(r, 'Career office page'), []),
            ('The recruiting platform and the kind of terms', has(r, 'Recruiting platform', 'Term system'), []),
            *((f'Term dates for {y}', any(d['values'].get('Academic year') in (y, y.replace('-', '-20')) for d in days), []) for y in YEARS),
            ('Its latest employment report', has(r, 'Employment report', 'Report year'), []),
            ('Which firms hire there', hires, []),
            (f'When {CLUBS} finance clubs take members, and how', sum(has(c, 'Takes new members', 'How it selects') for c in clubs) >= CLUBS, [c for c in clubs if not has(c, 'Takes new members', 'How it selects')][:12]),
            (f'{FACTS} facts about it', len(of['insight', 'School', name]) >= FACTS, []),
            ('Something ahead on its calendar', ahead, []),
            ('Its events calendar, read every day', name in calendars, []),
        ])

    first = [r for r in sorted(kinds['firm'], key=lambda r: r['id']) if re.fullmatch(r'FRM-\d+', r['id']) and int(r['id'][4:]) <= FIRMS]
    core = [r for r in sorted(kinds['school'], key=lambda r: r['id']) if r['values'].get('Standing') == 'Core target']
    live = [p for p in kinds['program'] if p['values'].get('Status') in ('Opened', 'Expected', 'Estimated')]
    checks = [
        ('Open programs with no link to apply', [p for p in live if p['values']['Status'] == 'Opened' and not has(p, 'Application link')]),
        ('Programs whose page is gone, or no longer says what is saved', [p for p in live if pages.get(p['id'], {}).get('state') in ('gone', 'changed')]),
        ('Programs past their expected opening that nobody confirmed', [p for p in live if p['values']['Status'] != 'Opened' and '' < p['values'].get('Opened on', '') < today]),
        ('Headhunter visits with no source page', [h for h in kinds['headhunter'] if not has(h, 'Source page')]),
        ('Treks and competitions without who runs them', [e for e in kinds['event'] if e['values'].get('Type') in ('Trek', 'Stock pitch competition', 'Case competition') and not has(e, 'Organizer')]),
        ('Schools with no finance club', [s for s in kinds['school'] if not any(c['values'].get('Type') in FINANCE for c in of['club', 'School', s['values']['School']])]),
        ('Clubs saved twice', twice(kinds['club'])),
    ]
    return dict(firms=[firm(r) for r in first], schools=[school(r) for r in core], checks=[dict(what=w, count=len(l), records=[r['id'] for r in l[:200]]) for w, l in checks])


def twice(clubs):
    """Records of a club that is saved already under nearly the same name."""
    saved, out = intake.Saved([], near=True), []
    for c in clubs:
        if saved.find('club', c['values']):
            out.append(c)
        saved.put(c)
    return out


def now_of(store, page=None):
    """The list for what is saved at this moment."""
    page = page or store.view()
    return gaps(page['records'], store.clock()[:10], boards_of(page), pages=load(store.private, PAGES)['read'])


def boards_of(page):
    return {s['firm'] for s in page.get('sources', ()) if s.get('read') and not s.get('problem')}


if __name__ == '__main__':
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument('--json', action='store_true', help='all of it, for another program')
    args, store = ask.parse_args(), Store()
    store.fields()
    out = now_of(store)
    if args.json:
        print(json.dumps(out, ensure_ascii=False, indent=1))
    else:
        for part in ('firms', 'schools'):
            print(f'\n{part.capitalize()}: {sum(x["done"] for x in out[part])} of {sum(x["of"] for x in out[part])}')
            for x in out[part]:
                print(f'  {x["done"]:2}/{x["of"]}  {x["name"]}: ' + ('; '.join(m['what'] + (f' ({len(m["records"])})' if m['records'] else '') for m in x['missing']) or 'done'))
        print('\nEverywhere')
        for c in out['checks']:
            print(f'  {c["count"]:4}  {c["what"]}')
