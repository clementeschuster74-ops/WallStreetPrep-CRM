"""The CRM on this computer:  python3 -B crm/engine/server.py [port]      then open http://127.0.0.1:4310

Only this computer can reach it, and only its own page may write. The page is crm/ui/; see README.md for the calls.
While it runs it also reads the job boards (watch.keep): each every few minutes while someone has a page open, and every
30 minutes otherwise.

With CRM_ORIGIN set it is the shared CRM instead: it answers on that address only, everyone signs in with a work account
(people.py), and every change is signed by the account that made it.
"""
import contextlib
import gzip
import hashlib
import html
import ipaddress
import json
import os
import re
import shutil
import socket
import sys
import threading
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

import ask
import campus
import gaps
import intake
import pages
import ready
import watch
import workbooks
from intake import Refused
from people import MAY, STAY, TRY, Door
from store import CAMPUS, HERE, PRIVATE, Store, glance, load, stamp

PORT, UI = 4310, HERE / 'ui'
MOST, FILE_MOST, SPARE = 5_000_000, 50_000_000, 300_000_000  # bytes: a call, a file, and what stays free on the disk for the records
TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2'}
POLICY = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"


# ---- Reading a link someone pasted. The server fetches it, so it may only reach public sites. ----
def public_host(url):
    u = urlsplit(url)
    if u.scheme != 'https' or not u.hostname or u.username or u.port not in (None, 443):
        raise Refused('Only an https link to a public page can be read.')
    try:
        found = {a[4][0] for a in socket.getaddrinfo(u.hostname, 443, proto=socket.IPPROTO_TCP)}
    except OSError:
        raise Refused('That site could not be found.') from None
    if not found or not all(ipaddress.ip_address(a.split('%')[0]).is_global for a in found):
        raise Refused('Only an https link to a public page can be read.')


SHIPPED = json.dumps(intake.SHIPPED, sort_keys=True).encode()


def edition():
    """Which version of the page is served: another one as soon as a file it is made of changes. See `newer` in ui/js/app.js."""
    # Looked for every time, so nothing has to notice a new or a removed one. os.walk costs a fraction of what rglob does.
    files = sorted(f'{folder}/{name}' for top in ('js', 'css') for folder, _, names in os.walk(UI / top) for name in names if name.endswith(f'.{top}'))
    return hashlib.sha256(SHIPPED + repr([(f, stamp(f)) for f in (f'{UI}/index.html', *files)]).encode()).hexdigest()[:16]


def files_in(folder):
    """{name: when it was written}, in the order of the names."""
    try:
        with os.scandir(folder) as found:
            return dict(sorted((f.name, f.stat().st_mtime_ns) for f in found))
    except FileNotFoundError:
        return {}


class Public(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        public_host(urljoin(req.full_url, newurl))
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def read_link(url):
    """{'title', 'text'} of a public page, or {'unread': True} when it has nothing a program can read."""
    url, wrong = intake.read_link(url)
    if wrong:
        raise Refused(wrong)
    public_host(url)
    try:
        with build_opener(Public).open(Request(url, headers={'User-Agent': 'recruiting-watcher/1.0', 'Accept': 'text/html'}), timeout=15) as r:
            if 'html' not in r.headers.get('Content-Type', ''):
                return {'unread': True}
            page = r.read(3_000_000).decode('utf-8', 'replace')
    except (OSError, ValueError):
        return {'unread': True}
    title = re.search(r'<title[^>]*>(.*?)</title>', page, re.S | re.I)
    plain = lambda x: re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', re.sub(r'<(script|style|noscript|svg)\b.*?</\1>', ' ', x, flags=re.S | re.I)))).strip()
    text = plain(re.sub(r'<title.*?</title>', ' ', page, flags=re.S | re.I))
    return {'title': plain(title[1])[:300] if title else '', 'text': text[:20_000]} if len(text) > 40 else {'unread': True}


# ---- Files for materials ----
def keep_file(folder, name, body):
    name = re.sub(r'[^\w .()-]+', '_', Path(name.replace('\\', '/')).name).strip(' .')[:120]
    if not name or not body:
        raise Refused('Choose a file.')
    folder.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(folder).free < SPARE + len(body):
        raise Refused('There is no room for that file. Nothing was saved.')
    stem, dot, end = name.rpartition('.') if '.' in name else (name, '', '')
    for n in range(1, 1000):
        path = folder / (name if n == 1 else f'{stem} ({n}){dot}{end}')
        try:
            with open(path, 'xb') as f:  # never over another file
                f.write(body)
            return path.name
        except FileExistsError:
            if path.read_bytes() == body:
                return path.name
    raise Refused('There are too many files with that name.')


class Handler(BaseHTTPRequestHandler):
    store, files, logos, door, me = Store(), PRIVATE / 'files', PRIVATE / 'logos', None, None  # door: only when shared. me: who is signed in
    server_version, sys_version, timeout = 'CRM', '', 120
    protocol_version, disable_nagle_algorithm = 'HTTP/1.1', True  # one connection for many files: a page asks for hundreds, and each took a connection and a thread of its own

    def parse_request(self):
        good = super().parse_request()
        # After a call with a body the connection closes. So what is left of one that was turned away is never read as the next call.
        # Python stops at a line that is no header and says so in `defects`, or only keeps the rest as the payload: a proxy may have seen a body announced there.
        body = lambda h: h.get('Transfer-Encoding') or any(n != '0' for n in h.get_all('Content-Length', ())) or h.defects or h.get_payload()
        # When shared it closes after every call. A proxy sends the next person's save over a connection that was idle, and would lose it if this end closed just then.
        if good and (self.door or body(self.headers)):
            self.close_connection = True
        return good

    def zips(self):
        return 'gzip' in self.headers.get('Accept-Encoding', '')

    def reply(self, code, body, kind='application/json', **headers):
        body = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode()
        plain = kind.startswith(('text/', 'application/json'))
        if plain and len(body) > 10_000 and self.zips() and 'Content-Encoding' not in headers:  # 4,000 records are 3.4 MB, and a tenth of that packed
            body, headers = gzip.compress(body, 4), {**headers, 'Content-Encoding': 'gzip'}
        self.send_response(code)
        for k, v in {'Content-Type': f'{kind}; charset=utf-8' if plain else kind, 'Content-Length': len(body), 'Cache-Control': 'no-store',
                     'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': POLICY, **({'Connection': 'close'} if self.close_connection else {}), **headers}.items():
            self.send_header(k, str(v))
        self.end_headers()
        self.wfile.write(body)

    def ours(self):
        """Another site open in the browser must not be able to read or write here."""
        port = self.server.server_address[1]
        origins = {self.door.origin} if self.door else {f'http://127.0.0.1:{port}', f'http://localhost:{port}'}
        origin = self.headers.get('Origin')
        return self.headers.get('Host') in {o.split('://')[1] for o in origins} and (origin is None and self.command == 'GET' or origin in origins)

    def let_in(self, need=''):
        """Whether this call may go on. It has already been answered when not."""
        if not self.ours():
            self.reply(403, {'error': 'Open the CRM from its own address.'})
        elif not self.door:
            return True
        else:
            self.me = self.door.who(self.cookie('stay'))
            if not self.me:
                self.reply(401, {'error': 'You are signed out. Sign in again; what you typed is still here.'})
            elif need and self.me['role'] not in MAY[need]:
                self.reply(403, {'error': 'Your account can add things, and someone else saves them.' if need == 'save' else 'Only an owner of the CRM can do that.'})
            else:
                self.store = type(self).store.signed(self.me)
                return True

    # ---- Signing in
    def cookie(self, name):
        try:
            found = SimpleCookie(self.headers.get('Cookie', '')).get(f'__Host-crm-{name}')
        except ValueError:
            return ''
        return found.value if found else ''

    @staticmethod
    def bake(name, value, stay):
        return f'__Host-crm-{name}={value}; Path=/; Max-Age={stay}; Secure; HttpOnly; SameSite=Lax'

    def go(self, where, *cookies):
        self.send_response(303)
        for k, v in [('Location', where), ('Content-Length', '0'), ('Cache-Control', 'no-store'), ('Referrer-Policy', 'no-referrer'), *([('Connection', 'close')] if self.close_connection else []), *(('Set-Cookie', c) for c in cookies)]:
            self.send_header(k, v)
        self.end_headers()

    def sign_in(self, path):
        """The pages someone sees before they are signed in."""
        if path == '/auth/start':
            where, note = self.door.start()
            return self.go(where, self.bake('trip', note, TRY))
        if path == '/auth/back':
            stay = self.door.back(dict(parse_qsl(urlsplit(self.path).query)), self.cookie('trip'))
            return self.go('/', self.bake('stay', stay, STAY), self.bake('trip', '', 0))
        self.page('')

    def page(self, wrong, code=200):
        text = (UI / 'sign-in.html').read_text(encoding='utf-8').replace('<!-- WHY -->', html.escape(wrong)).replace('<!-- WITH -->', 'Microsoft' if 'microsoft' in self.door.issuer else 'Google' if 'google' in self.door.issuer else 'your work account')
        self.reply(code, text.encode(), 'text/html')

    def pictured(self, page):
        """{record: the address of its picture}, worked out again when a record or one of the files is another."""
        # A picture for a record is a file named after its id, private/logos/FRM-001.png. A new picture gets a new address, so the old one is not kept.
        came, at = self.store.shipped / 'logos', lambda files, name: f'{name}?v={files[name]}'
        mine, theirs = files_in(self.logos), files_in(came)
        was = self.store.known.get('logos')
        if was and was[0] is page['records'] and was[1] is page['activity'] and was[2] == (mine, theirs):
            return was[3]
        logos = {Path(n).stem: f'/logos/{at(mine, n)}' for n in mine if TYPES.get(Path(n).suffix, '').startswith('image/')}
        logos = {**{i: f'/logos/came/{at(theirs, n)}' for i, n in workbooks.pictures(page, self.store.shipped).items() if n in theirs}, **logos}
        # One search firm visits many schools, and a picture of it on one of those records is a picture for them all.
        firm = {r['id']: r['values']['Search firm'].strip().lower() for r in page['records'] if r['values'].get('Search firm')}
        one = {name: logos[i] for i, name in firm.items() if i in logos}
        logos = {**{i: one[name] for i, name in firm.items() if name in one}, **logos}
        for i, to in page['same'].items():  # a record that became part of another brings its picture along
            if i in logos:
                logos.setdefault(to, logos[i])
        self.store.known['logos'] = page['records'], page['activity'], (mine, theirs), logos
        return logos

    def tell(self, results=None):
        """All that view() says, sooner: see ready.py. With `results`, what a change did stands beside it."""
        with ready.ONE:
            data, known = self.view(), self.store.known
            if results is None and self.zips():
                body, how = ready.packed(known, data), {'Content-Encoding': 'gzip'}
            else:
                body, how = ready.plain(known, data), {}
        if results is not None:
            body = b'{"results": ' + json.dumps(results, ensure_ascii=False).encode() + b', "data": ' + body + b'}'
        self.reply(200, body, **how)

    def view(self):
        me = {'me': {'by': self.me['by'], 'role': self.me['role']}, 'names': self.door.names()} if self.me else {}
        page = self.store.page()
        logos = self.pictured(page)
        same, mine = page.pop('same'), self.store.mine()  # records that became part of another, as when a job board brings a firm that was saved by hand: the star goes along, as the picture does
        mine = {**mine, 'stars': list(dict.fromkeys(same.get(i, i) for i in mine['stars']))}
        return {**page, 'watching': True, 'campusAt': load(self.store.private, CAMPUS)['at'], 'gaps': gaps.now_of(self.store, page), 'mine': mine, 'logos': logos, 'page': edition(), **me}

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path == '/healthz':  # for the host: says nothing about what is inside
            return self.reply(200, {'ok': True})
        if self.door and self.ours():
            if path.startswith('/auth/') or path == '/sign-in':
                try:
                    return self.sign_in(path)
                except Refused as e:
                    return self.page(str(e), 400)
            if path == '/' and not self.door.who(self.cookie('stay')):
                return self.go('/sign-in')
            if path in ('/logo.svg', '/logo-dark.svg', '/favicon.png', '/css/app.css', '/fonts/inter-latin.woff2'):  # what the sign-in page is drawn with
                return self.reply(200, (UI / path[1:]).read_bytes(), TYPES[Path(path).suffix])
        if not self.let_in('rule' if path == '/api/people' else ''):
            return
        if path == '/api/data':
            return self.tell()
        if path == '/api/changed':
            watch.SEEN['at'] = time.monotonic()  # someone is looking: the boards are read at full pace
            return self.reply(200, {'version': self.store.version(), 'page': edition(), 'checkedAt': self.store.checked(), 'campusAt': glance(self.store.private, CAMPUS, 'at')})
        if path == '/api/people' and self.door:
            return self.reply(200, {'people': self.door.list(), 'me': self.me['id']})
        if path == '/schema.json':
            return self.reply(200, intake.SCHEMA)
        if path == '/api/ask':
            return self.reply(200, {'by': ask.who(self.store.private), **{k: v for k, v in ask.load(self.store).items() if k == 'threads'}})
        root, name = (self.files, path[7:]) if path.startswith('/files/') else (self.store.shipped / 'logos', path[12:]) if path.startswith('/logos/came/') else (self.logos, path[7:]) if path.startswith('/logos/') else (UI, path.lstrip('/') or 'index.html')
        file = (root / name).resolve()
        if not file.is_relative_to(root.resolve()) or not file.is_file():
            return self.reply(404, {'error': 'There is nothing at that address.'})
        if root is self.files:  # someone's upload: saved to disk, never run as a page of this app
            return self.reply(200, file.read_bytes(), 'application/octet-stream', **{'Content-Disposition': 'attachment'})
        self.reply(200, file.read_bytes(), TYPES.get(file.suffix, 'application/octet-stream'), **({'Cache-Control': 'private, max-age=604800'} if path.startswith('/logos/') else {}))

    def do_DELETE(self):
        if not self.let_in():
            return
        what, _, id_ = urlsplit(self.path).path.removeprefix('/api/ask/').partition('/')
        if what == 'thread':
            ask.drop_thread(self.store, unquote(id_))
        else:
            return self.reply(404, {'error': 'There is nothing at that address.'})
        self.reply(200, {})

    def answer(self, given):
        """One JSON object on each line, as it goes. An empty line only finds out whether the page is still there."""
        started = False

        def emit(part):
            nonlocal started
            if not started:
                started = True
                self.send_response(200)
                for k, v in {'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Connection': 'close'}.items():
                    self.send_header(k, v)
                self.end_headers()
            self.wfile.write((json.dumps(part, ensure_ascii=False) + '\n' if part else '\n').encode())
        try:
            ask.answer(self.store, given, emit)
        except ConnectionError:
            pass

    def do_POST(self):
        path, size = urlsplit(self.path).path, self.headers.get('Content-Length', '')
        if not self.let_in({'/api/decide': 'save', '/api/undo': 'save', '/api/schema': 'rule', '/api/people': 'rule'}.get(path, '')):
            return
        if path == '/auth/out' and self.door:
            self.door.leave(self.me)
            return self.go('/sign-in', self.bake('stay', '', 0))
        most = FILE_MOST if path == '/api/file' else MOST
        if not size.isdigit() or int(size) > most:
            self.close_connection = True
            return self.reply(413, {'error': f'That is over {most // 1_000_000} MB.'})
        body = self.rfile.read(int(size))
        try:
            if path == '/api/file':
                return self.reply(200, {'name': keep_file(self.files, unquote(self.headers.get('X-File-Name', '')), body)})
            try:
                given = json.loads(body)
            except ValueError:
                given = None
            if not isinstance(given, dict):
                raise Refused('That could not be read.')
            if path == '/api/add':
                items = intake.read_message(given['message']) if isinstance(given.get('message'), str) else given.get('items')
                results = self.store.add(items, approve=given.get('approve') is True and 'message' not in given and (not self.me or self.me['role'] in MAY['save']))
            elif path == '/api/decide':
                results = self.store.decide(str(given.get('id')), given.get('answer'), str(given.get('url') or ''))
            elif path == '/api/undo':
                results = self.store.undo(given['ids'] if 'ids' in given else str(given.get('id')))
            elif path == '/api/read':
                return self.reply(200, read_link(str(given.get('url', ''))))
            elif path == '/api/people' and self.door:
                return self.reply(200, {'people': self.door.change(self.me, given), 'me': self.me['id']})
            elif path == '/api/schema':
                self.store.alter({**given, 'by': str(given.get('by') or 'you')})  # what nobody signed is kept from Ask with the workbooks
                return self.reply(200, {'schema': intake.SCHEMA})
            elif path == '/api/mine':
                self.store.keep_mine(given)
                return self.reply(200, {})
            elif path == '/api/ask':
                return self.answer(given)
            elif path.startswith('/api/ask/thread/'):
                return self.reply(200, ask.rename(self.store, unquote(path[16:]), given.get('title')))
            else:
                return self.reply(404, {'error': 'There is nothing at that address.'})
            self.tell(results)
        except Refused as e:
            self.reply(400, {'error': str(e)})

    def log_message(self, *_):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size = 128  # a page asks for hundreds of files at once; with the usual 5 waiting, some are refused and the page stays blank


STILL = 3  # seconds without another change before keep_ready begins: the calendars bring hundreds of events, ten at a time


def keep_ready(store, then=None):
    """Works out what the page loads when the server starts and a moment after the last change, whoever made it, so that no page waits for that.
    A page that asks before then has it worked out for itself, and never gets an older one.
    `then`: what may start once the first is ready, and would only slow it down."""
    h, was, seen, still = Handler.__new__(Handler), None, None, 0
    h.store = store
    while True:
        with contextlib.suppress(Exception):  # a file that cannot be read is told to whoever asks for the page
            now = store.version()
            seen, still = now, still + 1 if now == seen else 0
            if now != was and (was is None or still >= STILL):
                was = now
                with ready.ONE:
                    ready.packed(store.known, h.view())
        if then:
            then()
            then = None
        time.sleep(1)


if __name__ == '__main__':
    Handler.store.fields()
    if os.environ.get('CRM_ORIGIN'):
        Handler.door = Door(Handler.store)
    readers = [watch] if os.environ.get('CRM_CAMPUS') == 'off' else [watch, campus, pages]  # off: this copy leaves the schools' calendars and the programs' pages to another
    begin = lambda: [threading.Thread(target=r.keep, args=(Handler.store,), daemon=True).start() for r in readers]
    threading.Thread(target=keep_ready, args=(Handler.store, begin), daemon=True).start()
    port = int(sys.argv[1]) if len(sys.argv) > 1 else PORT
    with Server(('0.0.0.0' if Handler.door else '127.0.0.1', port), Handler) as server:
        print(f'The CRM is at {Handler.door.origin if Handler.door else f"http://127.0.0.1:{port}"}  (Control-C stops it)', flush=True)
        with contextlib.suppress(KeyboardInterrupt):
            server.serve_forever()
