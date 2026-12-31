"""What /api/data answers, without writing it out and packing it again for every visit.

Nearly all of the answer is the records and their history: 14 MB that are the same for whoever asks, and that change a few
times a day. That part is written and packed once, and kept for as long as store.py hands out the very same lists. The rest
is small and is written anew each time: what one person starred, who is signed in, when the boards were read. So nothing of
one person is ever in what is kept, and a change shows in the next answer.
"""
import json
import threading
import zlib

PARTS = ('records', 'queue', 'aside', 'activity', 'drops')  # what view() in store.py works out. Nobody may put anything of one person in these
ONE = threading.Lock()  # what is not ready yet is worked out by one call, and the others wait for it


def _kept(known, data):
    """The lists of PARTS, what they say as JSON without the last brace, and that packed."""
    was = known.get('ready')
    if not was or any(a is not data[k] for a, k in zip(was['of'], PARTS)):
        was = known['ready'] = {'of': [data[k] for k in PARTS], 'text': json.dumps({k: data[k] for k in PARTS}, ensure_ascii=False)[:-1].encode()}
    return was


def _rest(data):
    return b', ' + json.dumps({k: v for k, v in data.items() if k not in PARTS}, ensure_ascii=False).encode()[1:]


def plain(known, data):
    """`data` as JSON. known: where the store keeps things from one call to the next."""
    return _kept(known, data)['text'] + _rest(data)


def packed(known, data):
    """The same as one gzip file. The packing stands still after the part that is kept, and each answer goes on from a copy of it."""
    was = _kept(known, data)
    if 'packed' not in was:
        press = zlib.compressobj(4, zlib.DEFLATED, 31)
        was['packed'] = press.compress(was['text']) + press.flush(zlib.Z_SYNC_FLUSH), press
    begun, press = was['packed']
    press = press.copy()
    return begun + press.compress(_rest(data)) + press.flush()
