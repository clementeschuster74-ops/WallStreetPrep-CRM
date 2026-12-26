"""How an answer comes in, packed or not: a real server on this computer stands in for the boards. Nothing here is a real one."""
import contextlib
import gzip
import json
import random
import sys
import threading
import time
import tracemalloc
import unittest
from http.client import HTTPConnection, IncompleteRead
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError
from urllib.request import HTTPSHandler, ProxyHandler, build_opener

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
import boards  # noqa: E402
import feeds  # noqa: E402

HOST = 'board.example'
JOBS = json.dumps([{'id': i, 'title': f'Summer Analyst {i}', 'place': 'New York, São Paulo'} for i in range(3000)], ensure_ascii=False).encode()
PACKED = gzip.compress(JOBS)
SOON, SLOW, LATE = .25, 1.5, 1  # seconds: the client's limit, how long a slow answer goes on, and when a stop counts as late


class Board(BaseHTTPRequestHandler):
    """Sends what the test wrote for the path: (code, headers, body), where a body that is not bytes is sent piece by piece."""

    def answer(self):
        self.rfile.read(int(self.headers.get('Content-Length') or 0))
        self.server.asked.append((self.command, self.path, self.headers))
        page = self.server.pages[self.path]
        code, headers, body = page.pop(0) if isinstance(page, list) else page
        self.send_response(code)
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()  # HTTP/1.0: the end of the connection is the end of the answer
        with contextlib.suppress(OSError):  # the client has hung up, as it should
            for piece in [body] if isinstance(body, bytes) else body:
                self.wfile.write(piece)
    do_GET = do_POST = answer

    def log_message(self, *_):
        pass


class Local(HTTPSHandler):
    """Takes https://anything to the server on this computer, so that the client's own rules stay as they are."""

    def __init__(self, port):
        super().__init__()
        self.port = port

    def https_open(self, request):
        return self.do_open(lambda host, timeout: HTTPConnection('127.0.0.1', self.port, timeout=timeout), request)


def slowly(data, every=.02):
    """One byte at a time, for SLOW seconds."""
    end = time.monotonic() + SLOW
    for i in range(len(data)):
        if time.monotonic() > end:
            return
        yield data[i:i + 1]
        time.sleep(every)


def endless(piece):
    end = time.monotonic() + SLOW
    while time.monotonic() < end:
        yield piece


class Answers(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), Board)
        threading.Thread(target=cls.server.serve_forever, kwargs={'poll_interval': .01}, daemon=True).start()
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server.shutdown)

    def setUp(self):
        self.server.pages, self.server.asked = {}, []
        opener = mock.patch.object(feeds, 'OPENER', build_opener(feeds.SameHost, ProxyHandler({}), Local(self.server.server_port)))
        opener.start()
        self.addCleanup(opener.stop)

    def get(self, body, *encoding, seconds=5, most=None, headers=()):
        """What the client makes of this answer."""
        self.server.pages['/jobs'] = 200, [*headers, *(('Content-Encoding', e) for e in encoding)], body
        client = feeds.Client(time.monotonic() + seconds)
        if most is not None:
            client.most = most
        return client.raw(f'https://{HOST}/jobs')

    def refused(self, why, *args, **k):
        with self.assertRaisesRegex(feeds.FeedError, why):
            self.get(*args, **k)

    # ---- What cannot be written to a file ----
    def test_half_an_emoji_does_not_get_in(self):
        self.server.pages['/jobs'] = 200, [], rb'{"title": "Summer Analyst \ud83d", "whole": "\ud83d\ude80 S\u00e3o Paulo", "say": "C:\\ud83d"}'
        got = feeds.Client(time.monotonic() + 5).json(f'https://{HOST}/jobs')
        self.assertEqual(got, {'title': 'Summer Analyst ?', 'whole': '\U0001f680 São Paulo', 'say': 'C:\\ud83d'})
        self.server.pages['/jobs'] = 200, [], b'{"title": "Summer Analyst \xed\xa0\xbd"}'  # as bytes
        feeds.Client(time.monotonic() + 5).json(f'https://{HOST}/jobs')['title'].encode()
        self.assertEqual(feeds.whole(r'{"title": "\ud83d", "whole": "\ud83d\ude80"}'), {'title': '?', 'whole': '\U0001f680'})  # JSON in a JSON text
        self.assertEqual(boards.plain('<p>Apply \ud83d now &#55357;</p>').encode().decode(), 'Apply ? now \ufffd')

    # ---- What is asked ----
    def test_every_request_asks_once_for_gzip(self):
        client = feeds.Client(time.monotonic() + 5)
        self.server.pages = {'/jobs': (200, [('Content-Encoding', 'gzip')], PACKED), '/old': (302, [('Location', f'https://{HOST}/jobs')], b'')}
        for ask in (lambda: client.raw(f'https://{HOST}/jobs'), lambda: client.raw(f'https://{HOST}/jobs', {'page': 1}), lambda: client.raw(f'https://{HOST}/old')):
            self.assertEqual(ask(), JOBS)
        self.assertEqual([(how, path, h.get_all('Accept-Encoding')) for how, path, h in self.server.asked],
                         [('GET', '/jobs', ['gzip']), ('POST', '/jobs', ['gzip']), ('GET', '/old', ['gzip']), ('GET', '/jobs', ['gzip'])])

    def test_robots_txt_is_asked_for_as_before(self):
        self.server.pages['/robots.txt'] = 200, [], b'User-agent: *\nDisallow: /no'
        self.assertEqual(boards.Sites.robots(HOST), 'User-agent: *\nDisallow: /no')
        self.assertEqual([sorted(h.items()) for _, _, h in self.server.asked],
                         [[('Accept-Encoding', 'identity'), ('Connection', 'close'), ('Host', HOST), ('User-Agent', boards.AGENT)]])

    # ---- What comes back ----
    def test_packed_or_not_it_is_the_same(self):
        for encoding in ((), ('identity',), ('',), ('UTF-8',), ('none',), ('aws-chunked',), ('identity', 'identity')):  # some sites put a word there that packs nothing
            self.assertEqual(self.get(JOBS, *encoding), JOBS)
        for encoding in ('gzip', 'GZIP', 'x-gzip', 'X-Gzip', ' gzip '):
            with self.subTest(encoding):
                self.assertEqual(self.get(PACKED, encoding), JOBS)
        half = len(JOBS) // 2
        self.assertEqual(self.get(gzip.compress(JOBS[:half]) + gzip.compress(b'') + gzip.compress(JOBS[half:]), 'gzip'), JOBS)  # several files in one

    def test_with_a_length_and_in_chunks(self):
        chunks = lambda data, n=999: b''.join(b'%x\r\n%s\r\n' % (len(data[i:i + n]), data[i:i + n]) for i in range(0, len(data), n)) + b'0\r\n\r\n'
        for data, encoding in ((JOBS, ()), (PACKED, ('gzip',))):
            self.assertEqual(self.get(data, *encoding, headers=[('Content-Length', str(len(data)))]), JOBS)
            self.assertEqual(self.get(chunks(data), *encoding, headers=[('Transfer-Encoding', 'chunked')]), JOBS)
            with self.assertRaises(IncompleteRead):  # cut short between two chunks: packed or not, http.client says so itself
                self.get(chunks(data[:5000])[:-5], *encoding, headers=[('Transfer-Encoding', 'chunked')])

        few = gzip.compress(b'one, ') + gzip.compress(b'two')  # a byte at a time, also inside a header
        self.assertEqual(self.get(chunks(few, 1), 'gzip', headers=[('Transfer-Encoding', 'chunked')]), b'one, two')

    def test_an_empty_answer_is_empty(self):
        for encoding in ((), ('gzip',)):
            self.assertEqual(self.get(b'', *encoding), b'')
            self.server.pages['/none'] = 204, [('Content-Encoding', e) for e in encoding], b''
            self.assertEqual(feeds.Client(time.monotonic() + 5).raw(f'https://{HOST}/none'), b'')

    def test_a_damaged_answer_is_refused(self):
        wrong = bytearray(PACKED)
        wrong[-8] ^= 1  # the checksum
        middle = bytearray(PACKED)
        middle[len(middle) // 2:len(middle) // 2 + 40] = bytes(40)
        for name, body in dict(cut=PACKED[:len(PACKED) // 2], header=PACKED[:5], trailer=PACKED[:-8], half_a_trailer=PACKED[:-3], checksum=bytes(wrong),
                               middle=bytes(middle), plain=JOBS, more=PACKED + b'more', second_cut=PACKED + PACKED[:200]).items():
            with self.subTest(name):
                self.refused('damaged', body, 'gzip')

    def test_another_packing_is_refused_by_name(self):
        for encoding, name in ((('br',), 'br'), (('deflate',), 'deflate'), (('gzip, gzip',), 'gzip, gzip'), (('gzip', 'gzip'), 'gzip, gzip'), (('gzip', 'br'), 'gzip, br')):
            with self.subTest(encoding):
                self.refused(f'know: {name}[.]$', gzip.compress(PACKED), *encoding)

    # ---- Its size ----
    def test_the_size_is_held_to_as_it_comes_in_and_unpacked(self):
        noise = random.Random(1).randbytes(20_000)  # packed, it is a little larger
        self.assertGreater(len(gzip.compress(noise)), len(noise))
        for body, encoding in ((noise, ()), (gzip.compress(bytes(20_000)), ('gzip',))):
            self.assertEqual(len(self.get(body, *encoding, most=20_000)), 20_000)
            self.refused('too much data', body, *encoding, most=19_999)
        self.refused('too much data', gzip.compress(noise), 'gzip', most=20_000)  # on the wire
        with mock.patch.object(feeds, 'MAX_BODY', 19_999):  # a client that says nothing of its own
            self.refused('too much data', noise)
            self.refused('too much data', gzip.compress(bytes(20_000)), 'gzip')
        self.refused('too much data', endless(gzip.compress(b'') * 500), 'gzip', most=200_000)  # nothing ever comes out of these

    def test_a_bomb_takes_little_memory(self):
        bomb = gzip.compress(bytes(40_000_000))
        self.assertLess(len(bomb), 50_000)
        tracemalloc.start()
        try:
            self.refused('too much data', bomb, 'gzip', most=1_000_000)
            self.assertLess(tracemalloc.get_traced_memory()[1], 5_000_000)
        finally:
            tracemalloc.stop()

    # ---- Its time ----
    def test_a_slow_or_endless_answer_stops_at_the_deadline(self):
        for name, body, encoding in (('plain', slowly(JOBS), ()), ('gzip', slowly(PACKED), ('gzip',)), ('a long name', slowly(b'\x1f\x8b\x08\x08' + bytes(6) + b'a' * 1000), ('gzip',)),
                                     ('empty files', endless(gzip.compress(b'') * 500), ('gzip',))):
            with self.subTest(name):
                began = time.monotonic()
                self.refused('too long', body, *encoding, seconds=SOON, most=10 ** 9)
                self.assertLess(time.monotonic() - began, LATE)

    # ---- When the board says no ----
    def test_a_no_that_is_packed(self):
        waits, packed = [], [('Content-Encoding', 'gzip')]
        ask = lambda path: boards.Client(boards.Sites(fetch=lambda host: '', sleep=waits.append), 5).raw(f'https://{HOST}{path}')
        self.server.pages = {'/gone': (404, packed, PACKED), '/check': (403, [*packed, ('Cf-Mitigated', 'challenge')], PACKED),
                             '/busy': [(429, [*packed, ('Retry-After', '37')], PACKED), (200, packed, PACKED)]}
        with self.assertRaises(HTTPError) as no:
            ask('/gone')
        self.assertEqual(no.exception.code, 404)
        no.exception.close()
        with self.assertRaisesRegex(boards.Blocked, 'bot check'):
            ask('/check')
        waits.clear()
        self.assertEqual(ask('/busy'), JOBS)
        self.assertEqual(round(max(waits)), 37)


if __name__ == '__main__':
    unittest.main()
