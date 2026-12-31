"""What the server keeps ready, over a real connection.  python3 -B -m unittest discover -s crm/tests -p "test_ready.py"      no network, invented records"""
import gzip
import json
import socket
import sys
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1] / 'engine')]
import server  # noqa: E402
from store import OWN, SOURCES, load, save  # noqa: E402
from test_crm import Base, T, row  # noqa: E402


class Ready(Base):
    def setUp(self):
        super().setUp()
        self.run_(T.format(1, 0), a=[row(1)])
        handler = type('H', (server.Handler,), {'store': self.store, 'files': self.private / 'files', 'logos': self.private / 'logos'})
        self.http = ThreadingHTTPServer(('127.0.0.1', 0), handler)
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)
        threading.Thread(target=self.http.serve_forever, args=(0.01,), daemon=True).start()
        self.port = self.http.server_address[1]
        self.line = HTTPConnection('127.0.0.1', self.port, timeout=10)
        self.addCleanup(self.line.close)

    def ask(self, method, path, body=None, **headers):
        self.line.request(method, path, body, {'Origin': f'http://127.0.0.1:{self.port}', **headers})
        r = self.line.getresponse()
        raw = r.read()
        return r, json.loads(gzip.decompress(raw) if r.headers.get('Content-Encoding') == 'gzip' else raw)

    def test_packed_or_not_it_says_the_same_and_a_save_shows_at_once(self):
        r, one = self.ask('GET', '/api/data', **{'Accept-Encoding': 'gzip'})
        self.assertEqual((r.headers['Content-Encoding'], 'program' in {x['type'] for x in one['records']}), ('gzip', True))
        self.assertEqual(one, self.ask('GET', '/api/data')[1])
        firm = dict(id='f1', kind='new', type='firm', values={'Firm': 'Birch', 'Website domain': 'birch.example'}, source='', by='AB', at=self.at)
        said = self.ask('POST', '/api/add', json.dumps({'items': [firm], 'approve': True}))[1]
        self.assertEqual((said['results'][0]['result'], 'Birch' in json.dumps(said['data']['records'])), ('saved', True))
        two = self.ask('GET', '/api/data', **{'Accept-Encoding': 'gzip'})[1]
        self.assertEqual((two, two['version'] != one['version']), (said['data'], True))
        self.ask('POST', '/api/undo', json.dumps({'id': two['activity'][0]['id']}))
        self.assertNotIn('Birch', json.dumps(self.ask('GET', '/api/data', **{'Accept-Encoding': 'gzip'})[1]['records']))

    def test_many_files_come_over_one_connection(self):
        self.ask('GET', '/healthz')
        way = self.line.sock
        for path in ('/schema.json', '/api/changed', '/api/data', '/healthz'):
            r, _ = self.ask('GET', path)
            self.assertEqual((r.status, r.headers['Connection']), (200, None))
            self.assertIs(self.line.sock, way)

    def test_what_is_left_of_a_call_is_never_read_as_the_next_one(self):
        """A proxy sends the calls of several people over one connection."""
        host = f'Host: 127.0.0.1:{self.port}'
        hidden = f'GET /healthz HTTP/1.1\r\n{host}\r\n\r\n'
        size = f'Content-Length: {len(hidden)}'
        for first in (f'GET /api/changed HTTP/1.1\r\n{host}\r\n{size}', f'POST /auth/out HTTP/1.1\r\n{host}\r\n{size}', f'POST /api/add HTTP/1.1\r\nHost: elsewhere.example\r\n{size}',
                      f'GET /api/changed HTTP/1.1\r\n{host}\r\nContent-Length: 0\r\n{size}', f'GET /api/changed HTTP/1.1\r\n{host}\r\nTransfer-Encoding: chunked', f'DELETE /api/ask/none HTTP/1.1\r\n{host}\r\n{size}',
                      # Lines that Python does not read as headers, though a proxy may
                      f'GET /api/changed HTTP/1.1\r\n{host}\r\nno colon\r\n{size}', f'GET /api/changed HTTP/1.1\r\n{host}\r\n{size.replace(":", " :")}', f'GET /api/changed HTTP/1.1\r\n{host}\r\nX: a\r\r\n{size}',
                      f'GET /api/changed HTTP/1.1\r\n{host}\r\nContent-Type: multipart/mixed; boundary=b\r\nX: a\r\r\n{size}'):
            with self.subTest(first), socket.create_connection(('127.0.0.1', self.port), timeout=2) as line:
                line.sendall(f'{first}\r\n\r\n{hidden}'.encode())
                got = b''
                try:
                    while part := line.recv(65536):
                        got += part
                except (ConnectionResetError, TimeoutError):  # it closed with words left unread, or waits for more, which it may not
                    pass
                self.assertLessEqual(got.count(b'HTTP/1.1 '), 1)
                self.assertNotIn(b'"ok"', got)

    def test_when_shared_every_answer_closes_its_connection_and_says_so(self):
        """A proxy keeps idle connections of its own accord. One that the server closes at that moment would lose the save sent over it."""
        ann = dict(by='AB', id='a', role='owner')
        door = mock.Mock(origin=f'http://127.0.0.1:{self.port}', issuer='https://accounts.google.com', who=lambda cookie: ann if cookie else None, names=lambda: {'AB': 'Ann'})
        door.start.return_value = 'https://sign-in.example', 'note'
        with mock.patch.object(self.http.RequestHandlerClass, 'door', door):
            for method, path, cookie, code in (('GET', '/healthz', '', 200), ('GET', '/', '', 303), ('GET', '/auth/start', '', 303), ('GET', '/sign-in', '', 200), ('GET', '/api/data', '', 401),
                                               ('GET', '/api/data', '__Host-crm-stay=a', 200), ('POST', '/auth/out', '__Host-crm-stay=a', 303)):
                with self.subTest(path, cookie=cookie):
                    self.line.request(method, path, headers={'Origin': door.origin, 'Cookie': cookie})
                    r = self.line.getresponse()
                    r.read()
                    self.assertEqual((r.status, r.headers['Connection'], self.line.sock), (code, 'close', None))

    def keep(self, turns, then=None):
        """keep_ready for so many turns, and what happens between them."""
        left = iter(turns)

        def sleep(_):
            for do in left:
                return do()
            raise KeyboardInterrupt
        with mock.patch.object(server.time, 'sleep', sleep), self.assertRaises(KeyboardInterrupt):
            server.keep_ready(self.store, then)

    def test_it_is_ready_before_anyone_asks(self):
        order, packed = [], server.ready.packed
        with mock.patch.object(server.ready, 'packed', side_effect=lambda *a: (order.append('ready'), packed(*a))[1]):
            wait = [lambda: None] * server.STILL
            self.keep([lambda: None, lambda: self.run_(T.format(2, 0), a=[row(1, due='2027-02-01')]), *wait, lambda: None], then=lambda: order.append('boards'))
        self.assertEqual(order, ['ready', 'boards', 'ready'])  # the first, then the job boards, then once more for the one change
        kept = self.store.known['ready']
        self.assertIn('2027-02-01', json.dumps(self.ask('GET', '/api/data', **{'Accept-Encoding': 'gzip'})[1]['records']))
        self.assertIs(self.store.known['ready'], kept)

    def test_many_changes_in_a_row_are_worked_out_once(self):
        """As when the calendars bring hundreds of events, ten at a time."""
        turns = [lambda n=n: self.run_(T.format(n, 0), a=[row(1, due=f'2027-02-0{n}')]) for n in range(2, 8)]
        with mock.patch.object(server.ready, 'packed', side_effect=server.ready.packed) as packed:
            self.keep([*turns, *[lambda: None] * (server.STILL + 2)])
        self.assertEqual(packed.call_count, 2)  # at the start, and when the last of them had stood for a moment
        self.assertIn(b'2027-02-07', self.store.known['ready']['text'])

    def test_a_damaged_file_stops_neither_the_boards_nor_the_next_time(self):
        started, good = [], load(self.private, OWN)
        (self.private / OWN).parent.mkdir(exist_ok=True)
        (self.private / OWN).write_text('{')
        self.keep([lambda: save(self.private, OWN, good), *[lambda: None] * server.STILL], then=lambda: started.append(1))
        self.assertEqual((started, 'packed' in self.store.known['ready']), ([1], True))
        sources = (self.data / SOURCES).read_text()
        (self.data / SOURCES).write_text('{')
        self.keep([lambda: (self.data / SOURCES).write_text(sources)], then=lambda: started.append(2))
        self.assertEqual(started, [1, 2])


if __name__ == '__main__':
    unittest.main()
