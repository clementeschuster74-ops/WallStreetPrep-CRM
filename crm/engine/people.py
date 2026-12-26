"""Who may use the CRM when several people share one, and signing them in.

Nobody has a password here. People sign in with their work account, at Google or at Microsoft, through OpenID Connect.
Only the addresses on the list get in. The list is private/people.json; an owner keeps it on the People page.

Set in the server's environment (README.md, "Shared"):
  CRM_ORIGIN         https://crm.example.com, the only address it answers to. Setting it turns sign-in on
  CRM_OWNER          the first owner's work email
  CRM_ISSUER         https://accounts.google.com (when left out), or https://login.microsoftonline.com/TENANT-ID/v2.0
  CRM_CLIENT_ID, CRM_CLIENT_SECRET   from that account's console. The redirect address is CRM_ORIGIN/auth/back
"""
import base64
import hashlib
import hmac
import itertools
import json
import os
import re
import secrets
import string
import sys
import time
from urllib.error import URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from intake import Refused
from store import KEPT_FROM_ASK, PEOPLE, load, locked, now, save

STAY, TRY = 14 * 86400, 600  # seconds a sign-in lasts, and how long the trip to the account page may take
ROLES = ('owner', 'editor', 'adder')  # an adder's additions wait in Updates; an editor saves, approves and undoes; an owner also keeps people and fields
APP = ('AI', 'CAL', 'CRM', 'WEB', 'YOU')  # letters the app itself signs with
MAY = {'save': ('owner', 'editor'), 'rule': ('owner',)}

b64 = lambda b: base64.urlsafe_b64encode(b).decode().rstrip('=')
unb64 = lambda s: base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))


def called(p):
    """A person's name: as the account says it, or read from the address until the first sign-in."""
    return p.get('name') or ' '.join(w.capitalize() for w in re.split(r'[._-]+', p['email'].split('@')[0]) if w)


def letters(kept, email):
    """Two to four letters nobody else has or had. Changes are kept under these, and shown under the name."""
    parts = [w for w in (re.sub(r'[^A-Z]', '', w) for w in re.split(r'[._-]+', email.upper().split('@')[0])) if w]
    first = (parts[0][0] + parts[-1][0] if len(parts) > 1 else (''.join(parts) + 'XX')[:2])
    taken = {p.get('by') for p in kept['people']} | set(kept.get('gone', {})) | {*APP, *KEPT_FROM_ASK}
    return next(x for n in range(3) for more in itertools.product(string.ascii_uppercase, repeat=n) if (x := first + ''.join(more)) not in taken)


def make_owner(kept, email, by=None):
    p = next((p for p in kept['people'] if p['email'] == email), None)
    if p:
        p['role'] = 'owner'
    else:
        kept['people'].append(dict(id=secrets.token_hex(6), email=email, by=by if by and by not in {*APP, *KEPT_FROM_ASK} and all(p['by'] != by for p in kept['people']) else letters(kept, email), role='owner', at=now()))


class Door:
    def __init__(self, store, env=os.environ):
        self.store, self.env, self.found = store, env, None
        self.origin = env.get('CRM_ORIGIN', '').rstrip('/')
        self.issuer = env.get('CRM_ISSUER', 'https://accounts.google.com').rstrip('/')
        if not self.origin:
            return
        missing = [n for n in ('CRM_OWNER', 'CRM_CLIENT_ID', 'CRM_CLIENT_SECRET') if not env.get(n)]
        if missing:
            raise SystemExit(f'Not started: set {", ".join(missing)} too. Without them nobody could sign in.')
        for what, url in (('CRM_ORIGIN', self.origin), ('CRM_ISSUER', self.issuer)):
            u = urlsplit(url)
            if u.scheme != 'https' and u.hostname not in ('localhost', '127.0.0.1'):
                raise SystemExit(f'Not started: {what} has to start with https://')
        if re.search(r'microsoftonline\.com/(common|organizations|consumers)\b', self.issuer):
            raise SystemExit('Not started: CRM_ISSUER needs your own tenant’s ID. With “common”, any company could give out your colleagues’ addresses.')
        with locked(store.private):
            key = store.private / 'secret'
            if not key.exists():
                with open(os.open(key, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'w') as f:
                    f.write(secrets.token_hex(32))
            self.key = key.read_text().strip().encode()
            kept = load(store.private, PEOPLE)
            owner = env['CRM_OWNER'].strip().lower()
            if not any(p['role'] == 'owner' for p in kept['people']):
                make_owner(kept, owner, env.get('CRM_OWNER_INITIALS'))
                save(store.private, PEOPLE, kept)

    # ---- Cookies nobody else can write
    def seal(self, what, **values):
        body = b64(json.dumps({**values, 'for': what, 'at': int(time.time())}).encode())
        return f'{body}.{b64(hmac.new(self.key, body.encode(), hashlib.sha256).digest())}'

    def unseal(self, what, text, most):
        body, _, mark = str(text or '').partition('.')
        if not hmac.compare_digest(mark.encode(), b64(hmac.new(self.key, body.encode(), hashlib.sha256).digest()).encode()):
            return None
        got = json.loads(unb64(body))
        return got if got['for'] == what and 0 <= time.time() - got['at'] <= most else None

    # ---- Signing in
    def ask(self, url, form=None, **headers):
        try:
            with urlopen(Request(url, data=urlencode(form).encode() if form else None, headers={'Accept': 'application/json', **headers}), timeout=15) as r:
                return json.loads(r.read(1_000_000))
        except (URLError, OSError, ValueError):
            raise Refused('The account page did not answer. Try again in a moment.') from None

    def places(self):
        if not self.found:
            found = self.ask(f'{self.issuer}/.well-known/openid-configuration')
            if found.get('issuer') != self.issuer:
                raise Refused('The account page is not the one this CRM expects.')
            self.found = found
        return self.found

    def start(self):
        """(where to send the browser, the note it brings back)."""
        note = dict(state=secrets.token_urlsafe(24), nonce=secrets.token_urlsafe(24), proof=secrets.token_urlsafe(48))
        ask = dict(client_id=self.env['CRM_CLIENT_ID'], response_type='code', scope='openid email profile', redirect_uri=f'{self.origin}/auth/back', state=note['state'], nonce=note['nonce'],
                   code_challenge=b64(hashlib.sha256(note['proof'].encode()).digest()), code_challenge_method='S256', prompt='select_account')
        return f'{self.places()["authorization_endpoint"]}?{urlencode(ask)}', self.seal('trip', **note)

    def back(self, query, note):
        """The person who came back, or Refused."""
        note = self.unseal('trip', note, TRY)
        if not note or not query.get('state') or not hmac.compare_digest(query['state'].encode(), note['state'].encode()):
            raise Refused('That took too long, or began in another window. Sign in again.')
        if not query.get('code'):
            raise Refused('The sign-in was stopped. Try again.')
        got = self.ask(self.places()['token_endpoint'], dict(grant_type='authorization_code', code=query['code'], redirect_uri=f'{self.origin}/auth/back', client_id=self.env['CRM_CLIENT_ID'], client_secret=self.env['CRM_CLIENT_SECRET'], code_verifier=note['proof']))
        try:  # it came straight from the issuer over TLS, which is what vouches for it (OpenID Connect Core 3.1.3.7)
            said = json.loads(unb64(got['id_token'].split('.')[1]))
            aud = said['aud'] if isinstance(said['aud'], list) else [said['aud']]
            good = said['iss'] == self.issuer and aud == [self.env['CRM_CLIENT_ID']] and said['exp'] > time.time() - 60 and said['nonce'] == note['nonce']
        except (KeyError, IndexError, ValueError, TypeError):
            good = False
        if not good:
            raise Refused('The account page’s answer could not be trusted. Sign in again.')
        # Microsoft's `email` can be set to anything, so there the sign-in name counts, which only the tenant gives out.
        email = said.get('preferred_username', '') if 'microsoftonline' in self.issuer else said.get('email', '') if said.get('email_verified') in (True, 'true') else ''
        with locked(self.store.private):
            kept = load(self.store.private, PEOPLE)
            p = next((p for p in kept['people'] if p['email'] == email.strip().lower()), None) if email else None
            if not p or p.get('sub', said['sub']) != said['sub']:  # an address given to someone else is not the same person
                raise Refused('That account is not on the list. Ask an owner of the CRM to add its address, or choose another account.')
            name = ' '.join(str(said.get('name') or '').split())[:60] or p.get('name', '')
            if 'sub' not in p or name != p.get('name', ''):
                p.update(sub=said['sub'], name=name)
                save(self.store.private, PEOPLE, kept)
        return self.seal('stay', id=p['id'], turn=p.get('turn', 0))

    def who(self, cookie):
        """The person, looked up again on every call, so that someone taken off the list is out at once."""
        got = self.unseal('stay', cookie, STAY)
        return next((p for p in load(self.store.private, PEOPLE)['people'] if got and (p['id'], p.get('turn', 0)) == (got['id'], got.get('turn', 0))), None)

    def leave(self, me):
        """Signs someone out everywhere: a copy of their cookie is no use from now on."""
        with locked(self.store.private):
            kept = load(self.store.private, PEOPLE)
            for p in kept['people']:
                if p['id'] == me['id']:
                    p['turn'] = p.get('turn', 0) + 1
            save(self.store.private, PEOPLE, kept)

    # ---- The People page
    def names(self):
        """{letters: name} of everyone who is or was on the list, for the page to say who made a change."""
        kept = load(self.store.private, PEOPLE)
        return kept.get('gone', {}) | {p['by']: called(p) for p in kept['people']}

    def list(self):
        return [{k: p[k] for k in ('id', 'email', 'by', 'role')} | {'name': called(p), 'been': 'sub' in p} for p in load(self.store.private, PEOPLE)['people']]

    def change(self, me, given):
        """{email, role, by?} adds, {id, by?, role?} changes, {id, gone: true} takes off."""
        with locked(self.store.private):
            kept = load(self.store.private, PEOPLE)
            p = next((p for p in kept['people'] if p['id'] == given.get('id')), None)
            if given.get('id') and not p:
                raise Refused('That person is not on the list any more.')
            if p and p['id'] == me['id'] and (given.get('gone') or given.get('role', 'owner') != 'owner'):
                raise Refused('Ask another owner to change your own access, so that someone always keeps the list.')
            if given.get('gone') is True and p:
                kept['people'].remove(p)
                kept.setdefault('gone', {})[p['by']] = called(p)  # what they saved keeps their name
            else:
                if not p:
                    email = str(given.get('email') or '').strip().lower()
                    if not re.fullmatch(r'[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}', email):
                        raise Refused('Write their work email address.')
                    if any(x['email'] == email for x in kept['people']):
                        raise Refused('That address is on the list already.')
                    p = dict(id=secrets.token_hex(6), email=email, at=now())
                    kept['people'].append(p)
                by, role = str(given.get('by') or p.get('by') or letters(kept, p['email'])).strip().upper(), given.get('role', p.get('role', 'editor'))
                if not re.fullmatch(r'[A-Z]{2,4}', by) or by in {'AI', *KEPT_FROM_ASK} or by in APP and by != p.get('by'):  # who has some already keeps them
                    raise Refused('Give them two to four letters to sign with.')
                if any(x is not p and x.get('by') == by for x in kept['people']):
                    raise Refused(f'{by} is someone else already. Use other letters.')
                if by in kept.get('gone', {}) and by != p.get('by'):  # what they saved is shown under their name
                    raise Refused(f'{by} was {kept["gone"][by]}, who is no longer on the list. Use other letters.')
                if role not in ROLES:
                    raise Refused('Choose what they may do.')
                p.update(by=by, role=role)
            save(self.store.private, PEOPLE, kept)
        return self.list()


if __name__ == '__main__':  # python3 crm/engine/people.py EMAIL: makes that account an owner, for when no owner is left
    from store import PRIVATE
    if len(sys.argv) != 2 or '@' not in sys.argv[1]:
        raise SystemExit('Give one email address.')
    with locked(PRIVATE):
        kept = load(PRIVATE, PEOPLE)
        make_owner(kept, sys.argv[1].strip().lower())
        save(PRIVATE, PEOPLE, kept)
    print('That account is an owner now.')
