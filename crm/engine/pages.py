"""Opens the pages behind open and expected programs once a day and looks whether they still say what is saved. No AI and no key.

    python3 -B crm/engine/pages.py          opens the pages that were not opened today
    python3 -B crm/engine/pages.py --all    opens every page now

The job boards are read by watch.py. This is for programs that no job board lists: each saved date has a quote, and the quote
is looked for on its page. A page that lost its words, or is gone, is listed in Updates under What's missing. An open
program whose link to apply is gone on two days is saved as closed, with an undo. What the posting says about visas is
saved with its words, and "Not stated" when it says nothing. It changes nothing else.
While the app is open it does this by itself (keep).
"""
import argparse
import concurrent.futures
import contextlib
import datetime as dt
import json
import re
import time
import unicodedata
from collections import defaultdict
from urllib.error import HTTPError
from urllib.parse import urlsplit

import boards
import facts
from store import PAGES, Store, load, now, save

DAY, WORKERS, BUDGET, BY = 20 * 3600, 10, 120, 'WEB'
MARKS = str.maketrans({'‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '‑': '-', '−': '-', '…': '...'})
flat = lambda text: ' '.join(re.sub(r'[*_#|`\\]+|\]\([^)]*\)|[\[\]]', ' ', unicodedata.normalize('NFKC', text or '').translate(MARKS)).casefold().split())
tight = lambda text: re.sub(r'\s+', '', flat(text))  # a page breaks its lines, and puts its spaces, where it likes


def says(page, quote):
    """Whether these words are on the page, letter for letter. How it draws quotation marks, dashes and spaces does not matter."""
    return len(tight(quote)) > 11 and tight(quote) in tight(page)


def asked(page):
    """{record: {'link', 'said': {(page, quote)}}} for programs that are open or expected and that no job board lists."""
    left = {r['id']: r for r in page['records'] if r['type'] == 'program' and r['values'].get('Status') in ('Opened', 'Expected', 'Estimated') and not r.get('postings')}
    out = {i: dict(link=r['values'].get('Application link', ''), said=set()) for i, r in left.items()}
    seen = set()
    for a in page['activity']:  # the newest first
        if a['record'] not in left or a.get('undone') or a.get('undoes') or a.get('into') or (a['record'], a['field']) in seen:
            continue
        seen.add((a['record'], a['field']))
        if a.get('source') and a.get('quote') and (not a['field'] or left[a['record']]['values'].get(a['field']) == a.get('value')):
            out[a['record']]['said'].add((a['source'], a['quote']))
    return {i: x for i, x in out.items() if x['link'] or x['said']}


POSTING = re.compile(r'qualifi|requirement|responsib|you will|eligib|we are looking for', re.I)
YEARS = re.compile(r'\b(?:20\d\d|summer|analyst|internship|intern|program|programme|the|and|of|for|in)\b')


def on_visas(title, words, link):
    """(answer, the posting's words) on sponsoring visas, or None when this page is not that posting or cannot be told. Words about visas that
    the rules cannot read are never called silence, and neither is a careers page: only the program's own address can be silent."""
    name = set(re.findall(r'[a-z]{3,}', YEARS.sub(' ', flat(title)))) or set(re.findall(r'[a-z0-9]{4,}', flat(title)))
    if not name or sum(w in flat(words) for w in name) / len(name) < .75 or len(words) < 1200 or not POSTING.search(words):
        return None
    path = flat(urlsplit(link).path + ' ' + urlsplit(link).query)
    own = re.search(r'\d{4,}', link) or sum(w in path for w in set(re.findall(r'[a-z]{4,}', flat(title)))) > 1
    return facts.visa(words) or (('Not stated', '') if own and facts.silent_on_visas(words) else None)


def look(urls, sites):
    """{url: (words, problem)} for the pages of one site, one after the other."""
    client, out = boards.Client(sites, BUDGET), {}
    for url in urls:
        try:
            markup = client.text(url)
            out[url] = (boards.told(markup) + '\n' + boards.plain(markup), '')
        except HTTPError as e:
            out[url] = ('', 'gone' if e.code in (404, 410) else f'It answered {e.code}')
        except Exception as e:  # one site that is down does not stop the others
            out[url] = ('', f'{type(e).__name__}: {e}'[:160])
    return out


def run(store, every=DAY, sites=None):
    memory, began, page = load(store.private, PAGES), now(), store.view()
    since = lambda at: time.time() - dt.datetime.fromisoformat(at or '2000-01-01T00:00:00+00:00').timestamp()
    want = asked(page)
    due = {i: x for i, x in want.items() if since(memory['read'].get(i, {}).get('tried')) >= every}
    hosts = defaultdict(set)
    for x in due.values():
        for url in {x['link'], *(u for u, _ in x['said'])} - {''}:
            if url.startswith('https://'):
                hosts[urlsplit(url).netloc].add(url)
    sites, got = sites or boards.Sites(), {}
    with concurrent.futures.ThreadPoolExecutor(WORKERS) as pool:
        for part in pool.map(lambda l: look(sorted(l), sites), hosts.values()):
            got.update(part)
    moved = {a['record']: a['at'] for a in reversed(page['activity']) if a['field'] == 'Application link'}
    for i, x in due.items():
        was = memory['read'].get(i, {})
        here = sorted(q for u, q in x['said'] if says(got.get(u, ('', ''))[0], q))
        lost = [q for u, q in x['said'] if q not in here and q in was.get('quotes', ()) and got.get(u, ('', ''))[0]]  # it was there before. One never found may be on a page that only a browser can draw
        dead = [u for u in {x['link'], *(u for u, _ in x['said'])} if got.get(u, ('', ''))[1] == 'gone']
        state = 'gone' if dead else 'changed' if lost else 'says' if here else 'unread'
        problem = next((p for u, p in (got.get(u, ('', '')) for u in sorted({x['link'], *(u for u, _ in x['said'])})) if p), '')
        shut = got.get(x['link'], ('', ''))[1] == 'gone' and ((was['link'] == x['link'] if 'link' in was else moved.get(i, '') < was.get('tried', '')) and was.get('shut') or began)
        memory['read'][i] = dict(tried=began, state=state, link=x['link'], at=began if state == 'says' else was.get('at', ''), quotes=sorted({*here, *(q for q in was.get('quotes', ()) if q in {q for _, q in x['said']})}), problem=problem, **({'shut': shut} if shut else {}))
    acted = {}  # {(program, link): when this check closed it for that}, undone or not
    for a in page['activity']:
        if BY in a['by'].split(', ') and a['field'] == 'Status' and a['value'] == 'Closed':
            acted[a['record'], a['source']] = max(a['at'], acted.get((a['record'], a['source']), ''))
    # Since when its page is gone is kept while it is closed: a person who opens it again is believed until the page was back and went away anew.
    memory['read'] = {i: x for i, x in memory['read'].items() if i in want or x.get('shut') and any(i == j for j, _ in acted)}
    memory['at'] = began
    save(store.private, PAGES, memory)
    now_ = {r['id']: r for r in page['records']}
    closed = [i for i in due if (shut := memory['read'][i].get('shut')) and since(shut) >= DAY and acted.get((i, want[i]['link']), '') < shut and now_[i]['values']['Status'] == 'Opened']
    told = []
    for i, x in due.items():
        v = now_[i]['values']
        if v.get('Region') == 'US' and v.get('Visa sponsorship', '') in ('', 'Not stated') and (found := on_visas(v['Program name'], got.get(x['link'], ('', ''))[0], x['link'])) and found[0] != v.get('Visa sponsorship'):
            told.append(dict(id=f'v{i}-{began[:10]}', kind='change', type='program', record=i, field='Visa sponsorship', old=v.get('Visa sponsorship', ''), value=found[0], source=x['link'], quote=found[1], by=BY, at=began, label=v['Program name']))
    for n in range(0, len(told), 10):
        store.add(told[n:n + 10], approve=True)
    if closed:
        store.add([dict(id=f'w{i}-{began[:10]}', kind='change', type='program', record=i, field='Status', old='Opened', value='Closed', source=want[i]['link'], quote='', by=BY, at=began,
                        label=now_[i]['values']['Program name'], note=f'Its page has been gone since {memory["read"][i]["shut"][:10]}.') for i in closed], approve=True)
    count = defaultdict(int)
    for x in memory['read'].values():
        count[x['state']] += 1
    return dict(opened=len(got), programs=len(due), closed=len(closed), visas=len(told), **count)


def keep(store):
    """For as long as the app runs: once a day, and at once when the last time was longer ago."""
    while True:
        with contextlib.suppress(Exception):  # a full disk, no internet: tried again in an hour
            run(store)
        time.sleep(3600)


if __name__ == '__main__':
    ask = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ask.add_argument('--all', action='store_true', help='open every page now')
    args, store = ask.parse_args(), Store()
    store.fields()
    print(json.dumps(run(store, every=0 if args.all else DAY), ensure_ascii=False))
