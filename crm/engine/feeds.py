"""How each kind of job board is read: one small adapter for each provider, all strict, so that a board that changes its
format fails instead of showing wrong openings. feeds.json lists the banks' boards, boards.json the ones added since.
boards.py does the asking: who it says it is, robots.txt, and the wait between requests. Standard library only.
"""
from datetime import date, datetime, timedelta, timezone
from html import unescape
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
import gzip
import io
import json
import re
import time
import xml.etree.ElementTree as ET
import zlib

MAX_BODY = 4_000_000
TIMEOUT = 10  # Seconds for one request.
MAX_PAGES = 100
PACKINGS = {'gzip', 'x-gzip', 'deflate', 'compress', 'x-compress', 'br', 'zstd', 'dcb', 'dcz'}  # Only gzip is asked for and read.
SOURCES_FILE = Path(__file__).resolve().parent / 'feeds.json'


class FeedError(Exception):
    """A board answered in a shape this module does not know."""


def need(value, kind):
    if not isinstance(value, kind) or (isinstance(value, bool) and kind is not bool):
        raise FeedError('The board changed format.')
    return value


# ---- Fetching ----------------------------------------------------------------------------------

class SameHost(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        old, new = urlsplit(req.full_url), urlsplit(newurl)
        if new.scheme != 'https' or new.netloc.lower() != old.netloc.lower():
            raise FeedError('The board redirected elsewhere.')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


OPENER = build_opener(SameHost)


class Wire(io.RawIOBase):
    """An answer as it comes in, held to the time and the size at every read, also the ones GzipFile makes by itself."""

    def __init__(self, response, deadline, most):
        self.response, self.deadline, self.most, self.size = response, deadline, most, 0

    def readable(self):
        return True

    def readinto(self, room):
        if time.monotonic() > self.deadline:
            raise FeedError('The board took too long.')
        chunk = self.response.read1(len(room))  # What is there now: read() would wait until the room is full, however slowly.
        self.size += len(chunk)
        if self.size > self.most:
            raise FeedError('The board answered with too much data.')
        room[:len(chunk)] = chunk
        return len(chunk)


def whole(raw):
    """What a JSON answer says. Half an emoji, which cannot be written to a file, becomes a question mark."""
    out = json.loads(raw)
    if re.search(r'\\u[dD][89a-fA-F]', raw) if isinstance(raw, str) else re.search(rb'\\u[dD][89a-fA-F]|\xed[\xa0-\xbf]|\0', raw):  # written out, as bytes, or in UTF-16
        out = json.loads(json.dumps(out, ensure_ascii=False).encode('utf-8', 'replace'))
    return out


class Client:
    """One board's requests: https only, never off the board's host, capped in size and time."""

    def __init__(self, deadline):
        self.deadline = deadline  # time.monotonic() value
        self.today = datetime.now(timezone.utc).date()

    def raw(self, url, body=None, headers=None):
        if not url.startswith('https://'):
            raise FeedError('Boards are read over https only.')
        head = {'Accept': '*/*', 'Accept-Language': 'en-US,en;q=0.9', 'Accept-Encoding': 'gzip', **(headers or {})}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            head['Content-Type'] = 'application/json'
        left = self.deadline - time.monotonic()
        if left <= 0:
            raise FeedError('The board took too long.')
        got, most = bytearray(), getattr(self, 'most', MAX_BODY)
        with OPENER.open(Request(url, data=data, headers=head), timeout=min(TIMEOUT, left)) as response:
            answer = io.BufferedReader(Wire(response, self.deadline, most))  # GzipFile takes half a header for a bad one.
            packed = ', '.join(response.headers.get_all('Content-Encoding') or []).strip().lower()  # Packed twice may be two headers.
            if packed in ('gzip', 'x-gzip'):
                answer = gzip.GzipFile(fileobj=answer, mode='rb')
            elif PACKINGS & set(re.split(r'[\s,]+', packed)):  # Any other word ("utf-8") packs nothing: the answer is read as it is.
                raise FeedError(f'The board packed its answer in a way this module does not know: {packed[:40]}.')
            try:
                while chunk := answer.read(65536):
                    got += chunk
                    if len(got) > most:  # Counted again once unpacked: a small answer can hold a huge one.
                        raise FeedError('The board answered with too much data.')
            except (EOFError, gzip.BadGzipFile, zlib.error):
                raise FeedError('The board sent a damaged answer.') from None
        return bytes(got)

    def json(self, url, body=None, headers=None):
        return whole(self.raw(url, body, headers))

    def text(self, url, headers=None):
        return self.raw(url, None, headers).decode('utf-8', 'replace')


# ---- Reading values ----------------------------------------------------------------------------

MONTHS = {m: i for i, m in enumerate(('jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'), 1)}


def ymd(year, month, day):
    try:
        return date(int(year), int(month), int(day)).isoformat()
    except (ValueError, TypeError):
        return ''


def iso_day(value):
    """'2026-10-23' from an ISO date or timestamp the board wrote; '' for anything else."""
    m = re.match(r'(\d{4})-(\d{2})-(\d{2})', value) if isinstance(value, str) else None
    return ymd(*m.groups()) if m else ''


def epoch_day(value):
    if not isinstance(value, (int, float)) or isinstance(value, bool) or value <= 0:
        return ''
    try:
        return datetime.fromtimestamp(value / 1000 if value > 1e11 else value, timezone.utc).date().isoformat()
    except (ValueError, OverflowError, OSError):
        return ''


def named_day(value):
    """'2026-11-15' from '15 Nov 2026 11:55 PM EST', 'Dec 31, 2026' or an RFC 2822 date."""
    if not isinstance(value, str):
        return ''
    m = re.search(r'\b(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})\b', value)
    if m and m[2].lower() in MONTHS:
        return ymd(m[3], MONTHS[m[2].lower()], m[1])
    m = re.search(r'\b([A-Za-z]{3})[a-z]* (\d{1,2}), (\d{4})\b', value)
    return ymd(m[3], MONTHS[m[1].lower()], m[2]) if m and m[1].lower() in MONTHS else ''


def us_day(value):
    m = re.fullmatch(r'(\d{1,2})/(\d{1,2})/(\d{4})', value.strip()) if isinstance(value, str) else None
    return ymd(m[3], m[1], m[2]) if m else ''


def workday_day(value, today):
    """Workday says 'Posted Today', 'Posted Yesterday' or 'Posted 3 Days Ago'; '30+' is not a date."""
    text = value.strip().lower() if isinstance(value, str) else ''
    if text == 'posted today':
        return today.isoformat()
    if text == 'posted yesterday':
        return (today - timedelta(days=1)).isoformat()
    m = re.fullmatch(r'posted (\d{1,2}) days? ago', text)
    return (today - timedelta(days=int(m[1]))).isoformat() if m else ''


def clean(value, limit=300):
    """Plain text, on one line, from a value that may hold tags and entities (entity-encoded tags too:
    entities are decoded first, so no tag comes out of the decoding)."""
    if value is None:
        return ''
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]*>', ' ', unescape(str(value)))).strip()[:limit]


def row(key, role, url, location='', posted='', deadline=''):
    role = clean(role, 200)
    if not role or not isinstance(url, str) or key is None or not str(key):  # No ID: its link would end in /None.
        raise FeedError('The board sent an unreadable posting.')
    return {'key': str(key), 'role': role, 'url': url, 'location': clean(location), 'posted': posted, 'deadline': deadline}


def terms(src):
    value = src.get('search') or ['']
    return [value] if isinstance(value, str) else value


def xml_root(text):
    if re.search(r'<!(?:DOCTYPE|ENTITY)', text, re.I):  # No entity tricks from a board.
        raise FeedError('The board sent unexpected XML.')
    return ET.fromstring(text)


def paged(fetch, step=None):
    """Calls fetch(offset) -> (items, total) page after page; fewer items than the total is an error."""
    items, offset, total = [], 0, 0
    for _ in range(MAX_PAGES):
        page, count = fetch(offset)
        total = max(total, count)  # Workday gives the total on its first page only.
        items += page
        offset += step or len(page)
        if not page or len(items) >= total:
            break
    else:
        raise FeedError('The board has too many pages.')
    if len(items) < total:
        raise FeedError('The board returned an incomplete list.')
    return items


# ---- Adapters: one per provider, each returns row()s ------------------------------------------

def workday(src, c):
    host, tenant, site = src['host'], src['tenant'], src['site']
    api = f'https://{host}/wday/cxs/{tenant}/{site}/jobs'
    base = f'https://{host}/recruiting/{tenant}/{site}' if host.endswith('myworkdaysite.com') else f'https://{host}/{site}'
    rows = {}
    for term in terms(src):
        def page(offset):
            data = need(c.json(api, {'appliedFacets': src.get('facets', {}), 'limit': 20, 'offset': offset, 'searchText': term}), dict)
            total = need(data.get('total'), int)
            if total > 2000:
                raise FeedError('The board is too wide; narrow its facets.')
            return need(data.get('jobPostings'), list), total
        for p in paged(page):
            path = need(need(p, dict).get('externalPath'), str)
            if not re.fullmatch(r'/[\w.~%/-]{1,2000}', path) or '..' in path:
                raise FeedError('The board sent an unreadable link.')
            where = p.get('locationsText')
            parts = path.split('/')
            if not where and len(parts) > 3 and parts[1] == 'job':
                where = parts[2].replace('-', ' ')  # Some tenants leave the location out; the link carries it.
            rows[path] = row(path, p.get('title'), base + path, where, workday_day(p.get('postedOn'), c.today))
    return list(rows.values())


def greenhouse(src, c):
    board, view = src['board'], src.get('view', 'jobs')
    data = need(c.json(f'https://boards-api.greenhouse.io/v1/boards/{board}/{view}'), dict)
    jobs = need(data.get('jobs'), list) if view == 'jobs' else [j for d in need(data.get('departments'), list) for j in need(need(d, dict).get('jobs'), list)]
    rows = {}
    for j in jobs:
        j = need(j, dict)
        ident = need(j.get('id'), int)
        where = j.get('location')
        # first_published is when it went live; updated_at is only the last edit, so it is not used.
        rows[ident] = row(ident, j.get('title'), f'https://job-boards.greenhouse.io/{board}/jobs/{ident}',
                          where.get('name') if isinstance(where, dict) else '', iso_day(j.get('first_published')),
                          iso_day(j.get('application_deadline')))
    return list(rows.values())


def lever(src, c):
    board = src['board']
    rows = []
    for p in need(c.json(f'https://api.lever.co/v0/postings/{board}?mode=json'), list):
        p = need(p, dict)
        ident = need(p.get('id'), str)
        categories = p.get('categories')
        rows.append(row(ident, p.get('text'), need(p.get('hostedUrl'), str),
                        categories.get('location') if isinstance(categories, dict) else '', epoch_day(p.get('createdAt'))))
    return rows


def ashby(src, c):
    board = src['board']
    if src.get('view') == 'graphql':
        query = ('query ApiJobBoardWithTeams($organizationHostedJobsPageName: String!) { jobBoard: jobBoardWithTeams('
                 'organizationHostedJobsPageName: $organizationHostedJobsPageName) { jobPostings { id title locationName } } }')
        data = c.json('https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobBoardWithTeams', {
            'operationName': 'ApiJobBoardWithTeams', 'variables': {'organizationHostedJobsPageName': board}, 'query': query})
        posts = need(need(need(need(data, dict).get('data'), dict).get('jobBoard'), dict).get('jobPostings'), list)
        return [row(need(p, dict).get('id'), p.get('title'), f'https://jobs.ashbyhq.com/{board}/{p.get("id")}', p.get('locationName')) for p in posts]
    rows = []
    for p in need(need(c.json(f'https://api.ashbyhq.com/posting-api/job-board/{board}'), dict).get('jobs'), list):
        p = need(p, dict)
        if not isinstance(p.get('isListed'), bool):
            raise FeedError('The board changed format.')
        if p['isListed']:
            rows.append(row(p.get('id'), p.get('title'), f'https://jobs.ashbyhq.com/{board}/{p.get("id")}', p.get('location'), iso_day(p.get('publishedAt'))))
    return rows


def oracle(src, c):
    host, site = src['host'], src['site']
    link = f'https://{host}/hcmUI/CandidateExperience/en/sites/{src.get("path", site)}/job/'
    rows = {}
    for term in terms(src):
        def page(offset):
            extra = (f',keyword={quote(term)}' if term else '') + (',' + src['facets'] if src.get('facets') else '')
            data = need(c.json(f'https://{host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList'
                               f'&finder=findReqs;siteNumber={site},limit=25,offset={offset},sortBy=POSTING_DATES_DESC{extra}'), dict)
            block = need(need(data.get('items'), list)[0], dict)
            return need(block.get('requisitionList'), list), need(block.get('TotalJobsCount'), int)
        for r in paged(page):
            r = need(r, dict)
            ident = need(r.get('Id'), str)
            rows[ident] = row(ident, r.get('Title'), link + ident, r.get('PrimaryLocation'), iso_day(r.get('PostedDate')), iso_day(r.get('PostingEndDate')))
    return list(rows.values())


ATOM = '{http://www.w3.org/2005/Atom}'


def oleeo(src, c):
    """The Atom feed Oleeo (tal.net) boards publish; the posting's deadline is in its text."""
    root = xml_root(c.text(src['feed']))
    if root.tag != ATOM + 'feed':
        raise FeedError('The board changed format.')
    rows = []
    for e in root.findall(ATOM + 'entry'):
        links = [x.get('href') for x in e.findall(ATOM + 'link') if x.get('rel') == 'alternate']
        content = ' '.join(e.find(ATOM + 'content').itertext()) if e.find(ATOM + 'content') is not None else ''
        deadline = re.search(r'(?:Application|Registration) Deadline:\s*([^\n]*)', content)
        if len(links) != 1 or not links[0]:
            raise FeedError('The board changed format.')
        url = links[0].split('?')[0]  # Without ?instant=apply.
        rows.append(row(url, e.findtext(ATOM + 'title'), url, '', iso_day(e.findtext(ATOM + 'published')), named_day(deadline[1]) if deadline else ''))
    return rows


def rss(src, c):
    """RSS 2.0: Avature and Cegid boards. 'strip' removes a reference number from titles, 'cap' is the
    most items the board sends, so a full feed may be cut short and is not trusted."""
    root = xml_root(c.text(src['feed']))
    if root.tag != 'rss' or root.find('channel') is None:
        raise FeedError('The board changed format.')
    items = root.findall('channel/item')
    if len(items) >= src.get('cap', 10 ** 9):
        raise FeedError('The feed may be cut short.')
    rows = []
    for it in items:
        link, title = it.findtext('link'), it.findtext('title') or ''
        if src.get('strip'):
            title = re.sub(src['strip'], '', title)
        cats = [x.text for x in it.findall('category')]
        rows.append(row(link, title, link, cats[-1] if src.get('location') == 'category' and cats else '', named_day(it.findtext('pubDate'))))
    return rows


def eightfold(src, c):
    host, domain = src['host'], src['domain']
    pcsx = src.get('api') == 'pcsx'
    extra = ''.join(f'&{k}={quote(v)}' for k, v in (src.get('params') or {}).items())
    rows = {}
    for term in terms(src):
        def page(start):
            data = need(c.json(f'https://{host}/api/{"pcsx/search" if pcsx else "apply/v2/jobs"}?domain={domain}&start={start}&num=10&query={quote(term)}{extra}'), dict)
            if pcsx:
                data = need(data.get('data'), dict)
            return need(data.get('positions'), list), need(data.get('count'), int)
        for p in paged(page):
            p = need(p, dict)
            ident = str(need(p.get('id'), (int, str)))
            if pcsx:
                where = '; '.join(need(p.get('locations'), list))
                rows[ident] = row(ident, p.get('name'), f'https://{host}{need(p.get("positionUrl"), str)}', where, epoch_day(p.get('postedTs')))
            else:
                rows[ident] = row(ident, p.get('name'), need(p.get('canonicalPositionUrl'), str), p.get('location'), epoch_day(p.get('t_create')))
    return list(rows.values())


def radancy(src, c):
    """Radancy (TalentBrew) 'search-jobs' pages: JSON with the result list as HTML inside. 'cities' keeps only
    the postings whose link names one of those cities, for boards that ignore their location filter."""
    host = src['host']
    rows = {}
    for term in terms(src):
        listed, page_no, pages, total = set(), 1, 1, 0
        while page_no <= pages:
            if page_no > MAX_PAGES:
                raise FeedError('The board has too many pages.')
            data = need(c.json(f'https://{host}{src["results"]}?' + src['query'].format(page=page_no, kw=quote(term))), dict)
            html = need(data.get('results'), str)
            found = re.search(r'data-total-job-results="(\d+)"', html) or re.search(r'data-total-results="(\d+)"', html)
            count = re.search(r'data-total-pages="(\d+)"', html)
            if not found or not count:
                raise FeedError('The board changed format.')
            total, pages = int(found[1]), int(count[1])
            anchors = list(re.finditer(r'<a [^>]*href="(/[^"]+)"[^>]*data-job-id="(\d+)"[^>]*>(.*?)</a>', html, re.S))
            for i, m in enumerate(anchors):
                title = re.search(r'<(?:h2|strong)[^>]*>(.*?)</(?:h2|strong)>', m[3], re.S)
                segment = html[m.start(): anchors[i + 1].start() if i + 1 < len(anchors) else len(html)]
                where = re.search(r'class="[^"]*job-location[^"]*"[^>]*>(.*?)</', segment, re.S)
                slug = re.search(r'/job/([^/]+)/', m[1])
                listed.add(m[2])
                if not src.get('cities') or (slug and slug[1] in src['cities']):
                    rows[m[2]] = row(m[2], title[1] if title else m[3], f'https://{host}{m[1]}', where[1] if where else '')
            page_no += 1
        if len(listed) < total:
            raise FeedError('The board returned an incomplete list.')
    return list(rows.values())


def phenom(src, c):
    """Phenom People career sites: one JSON endpoint, /widgets, behind the site's own search."""
    host = src['host']
    rows = {}
    for term in terms(src):
        def page(offset):
            data = need(c.json(f'https://{host}/widgets', {
                'lang': src['lang'], 'deviceType': 'desktop', 'country': src['country'], 'pageName': 'search-results',
                'ddoKey': 'refineSearch', 'sortBy': '', 'subsearch': '', 'from': offset, 'jobs': True, 'counts': True,
                'all_fields': ['category', 'country', 'state', 'city', 'type'], 'size': 20, 'clearAll': False,
                'jdsource': 'facets', 'isSliderEnable': False, 'pageId': 'page11', 'siteType': 'external', 'keywords': term,
                'global': True, 'selected_fields': src.get('facets', {}), 'locationData': {}}), dict)
            found = need(need(data.get('refineSearch'), dict).get('data'), dict)
            return need(found.get('jobs'), list), need(data['refineSearch'].get('totalHits'), int)
        for p in paged(page):
            p = need(p, dict)
            seq = need(p.get('jobSeqNo'), str)
            where = p.get('cityStateCountry') or ', '.join(x for x in (p.get('city'), p.get('state')) if x)
            slug = re.sub(r'[^A-Za-z0-9]+', '-', clean(p.get('title'))).strip('-')
            rows[seq] = row(seq, p.get('title'), f'https://{host}/{src["page"]}/job/{seq}/{slug}', where, iso_day(p.get('postedDate')))
    return list(rows.values())


def bamboohr(src, c):
    host = src['host']
    data = need(c.json(f'https://{host}/careers/list', headers={'Accept': 'application/json'}), dict)
    rows = []
    for p in need(data.get('result'), list):
        p = need(p, dict)
        place = p.get('location') if isinstance(p.get('location'), dict) else {}
        rows.append(row(p.get('id'), p.get('jobOpeningName'), f'https://{host}/careers/{p.get("id")}', ', '.join(x for x in (place.get('city'), place.get('state')) if x)))
    return rows


def adp(src, c):
    """ADP Workforce Now; the public link takes the posting's ExternalJobID, not its itemID."""
    cid, cc = src['cid'], src.get('ccid', '19000101_000001')
    api = 'https://workforcenow.adp.com/mascsr/default/careercenter/public/events/staffing/v1/job-requisitions'
    def page(skip):
        data = need(c.json(f'{api}?cid={cid}&ccId={cc}&lang=en_US&locale=en_US&$top=20&$skip={skip}'), dict)
        return need(data.get('jobRequisitions'), list), need(need(data.get('meta'), dict).get('totalNumber'), int)
    rows = []
    for p in paged(page):
        p = need(p, dict)
        fields = need(p.get('customFieldGroup'), dict).get('stringFields') or []
        ext = next((f.get('stringValue') for f in fields if isinstance(f, dict) and (f.get('nameCode') or {}).get('codeValue') == 'ExternalJobID'), None)
        if not ext:
            raise FeedError('The board changed format.')
        rows.append(row(ext, p.get('requisitionTitle'), f'https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid={cid}&ccId={cc}&jobId={ext}&lang=en_US',
                        '', iso_day(p.get('postDate'))))
    return rows


def ukg(src, c):
    """UKG Pro Recruiting (UltiPro) job boards."""
    base = f'https://{src["host"]}/{src["tenant"]}/JobBoard/{src["board"]}/'
    rows = {}
    for term in terms(src):
        def page(skip):
            filters = [{'t': 'TermsSearchFilterDto', 'fieldName': n, 'extra': None, 'values': []} for n in (4, 5, 6)]
            data = need(c.json(base + 'JobBoardView/LoadSearchResults', {
                'opportunitySearch': {'Top': 20, 'Skip': skip, 'QueryString': term, 'Filters': filters,
                                      'OrderBy': [{'Value': 'postedDateDesc', 'PropertyName': 'PostedDate', 'Ascending': False}]},
                'matchCriteria': {'PreferredJobs': [], 'Educations': [], 'LicenseAndCertifications': [], 'Skills': [], 'hasNoLicenses': False, 'SkippedSkills': []}}), dict)
            return need(data.get('opportunities'), list), need(data.get('totalCount'), int)
        for p in paged(page):
            p = need(p, dict)
            ident = need(p.get('Id'), str)
            places = [x.get('Address') or {} for x in p.get('Locations') or [] if isinstance(x, dict)]
            where = '; '.join(', '.join(str(v) for v in (a.get('City'), (a.get('State') or {}).get('Code'), (a.get('Country') or {}).get('Name')) if v) for a in places)
            rows[ident] = row(ident, p.get('Title'), f'{base}OpportunityDetail?opportunityId={ident}', where, iso_day(p.get('PostedDate')))
    return list(rows.values())


def jtable(src, c):
    """Activate/Talentegy jTable boards (Huntington): a JSON string holding JSON, every field in <span>s."""
    host = src['host']
    def page(start):
        data = c.json(f'https://{host}/Search/SearchResults?Keyword=&jtStartIndex={start}&jtPageSize=20&FamilyID={src["family"]}')
        data = need(whole(data) if isinstance(data, str) else data, dict)
        if data.get('Result') != 'OK':
            raise FeedError('The board changed format.')
        return need(data.get('Records'), list), need(data.get('TotalRecordCount'), int)
    rows = []
    for p in paged(page):
        p = need(p, dict)
        title = clean(p.get('Title'), 200)
        slug = re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-')
        where = clean(p.get('CityStateDataAbbrev'), 300)
        rows.append(row(need(p.get('ID'), str), title, f'https://{host}/search/jobdetails/{slug}/{p["ID"]}', where,
                        iso_day(p.get('PostedDateRaw')), iso_day(p.get('ExpirationDate'))))
    return rows


def atsondemand(src, c):
    """ATS OnDemand (Wedbush): the list is a plain HTML table, one <tr> per posting."""
    host, cid = src['host'], src['cid']
    html = c.text(f'https://{host}/index.cfm?frame=1&cid={cid}')
    if 'id="psjobstable"' not in html:
        raise FeedError('The board changed format.')
    rows = []
    for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', html.split('id="psjobstable"', 1)[1], re.S):
        if '<th' in tr:
            continue
        link = re.search(r'JID=(\d+)"\s+title="([^"]*)"\s+class="joblink"', tr)
        cells = re.findall(r'<td class="list_pereless">(.*?)</td>', tr, re.S)
        if not link or len(cells) < 2:
            raise FeedError('The board changed format.')
        rows.append(row(link[1], link[2], f'https://{host}/index.cfm?fuseaction={cid}.viewjobdetail&CID={cid}&JID={link[1]}&frame=1', cells[1]))
    return rows


def clearcompany(src, c):
    api = f'https://careers-api.clearcompany.com/v1/{src["site"]}'
    def page(index):
        data = need(c.json(f'{api}?pageIndex={index}&pageSize=50&source=CJB-0'), dict)
        return need(data.get('results'), list), need(data.get('totalCount'), int)
    rows = []
    for p in paged(page, step=1):  # pageIndex counts pages, not postings.
        p = need(p, dict)
        rows.append(row(need(p.get('id'), str), p.get('positionTitle'), re.sub(r'/apply(?:\?.*)?$', '/', need(p.get('applyLink'), str)), p.get('location'), iso_day(p.get('postedDate'))))  # The posting, not its apply form.
    return rows


def natixis(src, c):
    host = src['host']
    def page(offset):
        data = need(need(c.json(f'https://{host}/app/wp-json/bpce/v1/search/jobs', {
            'lang': 'en', 'keyword': '', 'tax_sector': '', 'tax_contract': '', 'tax_place': src['place'], 'tax_job': '', 'tax_experience': '',
            'tax_degree': '', 'tax_brands': '', 'tax_department': '', 'tax_city': '', 'tax_country': '', 'tax_channel': '', 'jobcode': '',
            'tax_community_job': '', 'external': False, 'userID': '', 'from': offset, 'size': 20}), dict).get('data'), dict)
        return need(data.get('items'), list), need(data.get('total'), int)
    rows = []
    for p in paged(page):
        p = need(p, dict)
        rows.append(row(p.get('post_id'), p.get('title'), f'https://{host}{need(need(p.get("link"), dict).get("url"), str)}', p.get('localisation'), iso_day(p.get('date'))))
    return rows


def goldman(src, c):
    """Goldman Sachs: the GraphQL API behind higher.gs.com (the only part its robots.txt leaves open)."""
    query = ('query GetRoles($searchQueryInput: RoleSearchQueryInput!) { roleSearch(searchQueryInput: $searchQueryInput) '
             '{ totalCount items { roleId jobTitle locations { city country } status division externalSource { sourceId } } } }')
    def page(number):
        data = need(c.json('https://api-higher.gs.com/gateway/api/v1/graphql', {'query': query, 'variables': {'searchQueryInput': {
            'page': {'pageSize': 100, 'pageNumber': number}, 'sort': {'sortStrategy': 'POSTED_DATE', 'sortOrder': 'DESC'},
            'filters': [{'filterCategoryType': 'LOCATION', 'filters': [{'filter': src.get('country', 'United States'), 'subFilters': []}]}],
            'experiences': src['experiences'], 'searchTerm': ''}}}), dict)
        if data.get('errors'):
            raise FeedError('The board changed format.')
        found = need(need(data.get('data'), dict).get('roleSearch'), dict)
        return need(found.get('items'), list), need(found.get('totalCount'), int)
    rows = []
    for p in paged(page, step=100):
        p = need(p, dict)
        if p.get('status') != 'POSTED':
            continue
        ident = need(need(p.get('externalSource'), dict).get('sourceId'), str)
        where = '; '.join(', '.join(v for v in (x.get('city'), x.get('country')) if v) for x in need(p.get('locations'), list) if isinstance(x, dict))
        rows.append(row(ident, p.get('jobTitle'), f'https://higher.gs.com/roles/{ident}', where))
    return rows


def morganstanley(src, c):
    """Morgan Stanley's career service: programs (resultset.json) and events such as Early Insights."""
    base = 'https://www.morganstanley.com/web/career_services/webapp/service/careerservice/'
    where = quote(src.get('location', 'Americas_United States of America'))
    events = src.get('kind') == 'events'
    data = need(c.json(f'{base}{"eventdetails" if events else "resultset"}.json?{"category" if events else "opportunity"}=sg&location={where}&lang=en'), dict)
    items = need(data.get('eventResults' if events else 'resultSet'), list)
    if str(data.get('status')) != '200' or int(need(data.get('totalResults'), (int, str))) != len(items):
        raise FeedError('The board did not return its complete list.')
    rows = []
    for p in items:
        p = need(p, dict)
        ident = str(need(p.get('eventId' if events else 'jobNumber'), str))
        if not re.fullmatch(r'\d+', ident):
            raise FeedError('The board sent an unreadable link.')
        rows.append(row(ident, p.get('eventTitle' if events else 'jobTitle'), f'https://morganstanley.tal.net/vx/candidate/so/pm/1/pl/{2 if events else 1}/opp/{ident}',
                        p.get('eventCountry') if events else p.get('location'), '', '' if events else named_day(p.get('applicationDate'))))
    return rows


def bankofamerica(src, c):
    """Bank of America's campus job servlet; it cannot filter by country, so the US rows are kept here."""
    def page(start):
        data = need(c.json(f'https://careers.bankofamerica.com/services/campusjobssearchservlet?start={start}&rows=50&search=getAllJobs'), dict)
        return need(data.get('jobsList'), list), need(data.get('totalMatches'), int)
    rows = []
    for p in paged(page):
        p = need(p, dict)
        if p.get('country') != 'United States':
            continue
        ident = need(p.get('jobRequisitionId'), str)
        where = ', '.join(x for x in (p.get('city'), p.get('state'), 'United States') if x)
        rows.append(row(ident, p.get('postingTitle'), 'https://careers.bankofamerica.com' + need(p.get('jcrURL'), str), where, us_day(p.get('postedDate')), named_day(p.get('applyByDate'))))
    return rows


def deutschebank(src, c):
    """Deutsche Bank's graduate search API; country 231 is the United States."""
    def page(first):
        data = need(c.json('https://api-deutschebank.beesite.de/graduatesearch/', {'LanguageCode': 'en', 'SearchParameters': {
            'FirstItem': first + 1, 'CountItem': 50, 'Sort': [{'Criterion': 'PublicationStartDate', 'Direction': 'DESC'}],
            'MatchedObjectDescriptor': ['ID', 'PositionTitle', 'PositionURI', 'PositionLocation.CityName', 'PublicationStartDate']},
            'SearchCriteria': [{'CriterionName': 'PositionLocation.Country', 'CriterionValue': ['231']}]}), dict)
        found = need(data.get('SearchResult'), dict)
        return need(found.get('SearchResultItems'), list), need(found.get('SearchResultCountAll'), int)
    rows = []
    for p in paged(page):
        p = need(p, dict)
        d = need(p.get('MatchedObjectDescriptor'), dict)
        place = (d.get('PositionLocation') or [{}])[0]
        rows.append(row(p.get('MatchedObjectId'), d.get('PositionTitle'), need(d.get('PositionURI'), str), f'{place.get("CityName", "")}, United States', iso_day(d.get('PublicationStartDate'))))
    return rows


ADAPTERS = {f.__name__: f for f in (workday, greenhouse, lever, ashby, oracle, oleeo, rss, eightfold, radancy, phenom, bamboohr, adp, ukg,
                                    jtable, atsondemand, clearcompany, natixis, goldman, morganstanley, bankofamerica, deutschebank)}
# Where a posting's link may point besides the board's own host.
LINK_HOSTS = {'greenhouse': {'job-boards.greenhouse.io'}, 'lever': {'jobs.lever.co'}, 'ashby': {'jobs.ashbyhq.com'}, 'adp': {'workforcenow.adp.com'},
              'goldman': {'higher.gs.com'}, 'morganstanley': {'morganstanley.tal.net'}, 'deutschebank': {'db.recsolu.com'},
              'bankofamerica': {'careers.bankofamerica.com'}}


# ---- Which titles count -----------------------------------------------------------------------

# Campus programs and early-insight programs, broadly; the app sorts them into programs afterwards.
INSIGHT = r'(?:insights?|spring week|first[- ]year|sophomores?|freshm[ae]n|discovery|diversity|ascend|possibilities|launch ?pad|summit)'
CAMPUS = re.compile(r'\b(?:interns?|internships?|summer|analyst programs?|analyst programmes?|(?:full[- ]?time|new|campus|graduate) analyst|class of'
                    r'|graduate (?:programs?|programmes?|talent)|campus|insights? (?:days?|weeks?|programs?|programmes?|events?|series|sessions?)|(?:early|spring|summer) insights?'
                    r'|early (?:careers?|id|identification|talent)|sophomores?|freshm[ae]n|first[- ]year|discovery (?:days?|programs?|programmes?|series|weeks?|events?)'
                    r'|launch ?pad|shadow (?:days?|weeks?|programs?)|spring weeks?|diversity (?:programs?|programmes?|days?|summit|leadership)|ascend|possibilities'
                    r'|undergraduate|off[- ]?cycle|rotational|co-?op|trainee)\b', re.I)
YEAR_ANALYST = re.compile(r'\b202[6-9]\b.*\banalyst\b|\banalyst\b.*\b202[6-9]\b', re.I)
# Other teams that share a bank's board.
OTHER_TEAMS = re.compile(r'\b(?:wealth|private (?:bank|client)\w*|branch|teller|mortgage|software|developers?|engineer\w*|cyber\w*|data scien\w*|audit|human resources'
                         r'|recruiters?|marketing|legal|paralegal|law clerk|facilities|hospitality|social media|fiduciary|operations'
                         r'|(?:retail|consumer|digital|regional|community|commercial) (?:and \w+ )?banking)\b', re.I)
INVESTMENT_BANKING = re.compile(r'invest\w* bank|\bbanking\b|capital markets|\bm&a\b|mergers|advisory|restructuring|corporate finance|leveraged|financial (?:sponsors?|institutions?)'
                                r'|coverage|strats', re.I)
EARLY = re.compile(r'\b' + INSIGHT + r'\b|\bearly (?:careers?|id|identification|talent)\b', re.I)


def wanted(src, role):
    others = OTHER_TEAMS.search(re.sub(r'\baudit\b', '', role, flags=re.I) if src.get('audit') else role)  # at an audit firm that is the job itself
    if not (CAMPUS.search(role) or YEAR_ANALYST.search(role)) or others:
        return False
    scope = src.get('scope')
    if (scope == 'early' and not EARLY.search(role)) or (scope == 'ib' and not (INVESTMENT_BANKING.search(role) or EARLY.search(role))):
        return False
    if src.get('keep') and not re.search(src['keep'], role, re.I):
        return False
    return not (src.get('drop') and re.search(src['drop'], role, re.I))


def link_hosts(src):
    own = {urlsplit(src[k]).netloc for k in ('feed',) if k in src} | ({src['host']} if 'host' in src else set())
    return own | LINK_HOSTS.get(src['provider'], set()) | set(src.get('hosts', []))


# ---- Registry ---------------------------------------------------------------------------------

def load_sources(path=SOURCES_FILE):
    sources = json.loads(Path(path).read_text())
    seen = set()
    for s in sources:
        if (not re.fullmatch(r'[a-z0-9-]{2,60}', s.get('id', '')) or s['id'] in seen or s.get('provider') not in ADAPTERS
                or not s.get('firm') or not str(s.get('careers', '')).startswith('https://')):
            raise ValueError(f'Invalid tracker source: {s.get("id")}')
        seen.add(s['id'])
    for s in sources:
        if s.get('mirror') and s['mirror'] not in seen:
            raise ValueError(f'Unknown mirror: {s["id"]}')
    return sources


def norm(text):
    return re.sub(r'[^a-z0-9]+', ' ', text.lower()).strip()


NOT_PLACES = {'united', 'states', 'america', 'usa', 'locations', 'location', 'office', 'street', 'avenue', 'south', 'north', 'east', 'west', 'main'}


def place_words(text):
    return [w for w in re.findall(r'[a-z]{3,}', text.lower()) if w not in NOT_PLACES]


STATES = {
    'AL': 'alabama', 'AK': 'alaska', 'AZ': 'arizona', 'AR': 'arkansas', 'CA': 'california', 'CO': 'colorado',
    'CT': 'connecticut', 'DE': 'delaware', 'DC': 'district of columbia', 'FL': 'florida', 'GA': 'georgia',
    'HI': 'hawaii', 'ID': 'idaho', 'IL': 'illinois', 'IN': 'indiana', 'IA': 'iowa', 'KS': 'kansas',
    'KY': 'kentucky', 'LA': 'louisiana', 'ME': 'maine', 'MD': 'maryland', 'MA': 'massachusetts', 'MI': 'michigan',
    'MN': 'minnesota', 'MS': 'mississippi', 'MO': 'missouri', 'MT': 'montana', 'NE': 'nebraska', 'NV': 'nevada',
    'NH': 'new hampshire', 'NJ': 'new jersey', 'NM': 'new mexico', 'NY': 'new york', 'NC': 'north carolina',
    'ND': 'north dakota', 'OH': 'ohio', 'OK': 'oklahoma', 'OR': 'oregon', 'PA': 'pennsylvania', 'RI': 'rhode island',
    'SC': 'south carolina', 'SD': 'south dakota', 'TN': 'tennessee', 'TX': 'texas', 'UT': 'utah', 'VT': 'vermont',
    'VA': 'virginia', 'WA': 'washington', 'WV': 'west virginia', 'WI': 'wisconsin', 'WY': 'wyoming',
}
STATE_NAMES = set(STATES.values())
CITY_NAMED_STATES = {'new york', 'washington'}  # Alone, bank boards mean the city, not the state.
STATE_ONLY_NAMES = STATE_NAMES - CITY_NAMED_STATES


def state_of(part):
    """'NY', 'New York' and ' new  york ' all name New York; anything else is None."""
    words = ' '.join(re.findall(r'[a-z]+', part.lower()))
    return STATES.get(part.strip().upper()) or (words if words in STATE_NAMES else None)


def same_place(a, b):
    """Boards word one location differently ('New York, 745 7th Avenue', 'NEW YORK, New York, United States'),
    so two are the same place when the city one names first (its first part with a place word) is in the
    other, or when either is missing. Later parts that name a state ('NY', 'New York') count only as the
    state: 'Albany, New York' is not New York City, and two states that differ are two places. A shared
    state or word alone ('North Carolina', 'New') is not enough; a location that is only a state matches
    any city in it, except 'New York' and 'Washington' alone, which name the city."""
    places = []
    for x in (a, b):
        parts = [p for p in re.split(r'[,;|]', x) if p.strip()]
        first = next((i for i, p in enumerate(parts) if place_words(p)), None)
        city = ' '.join(place_words(parts[first])) if first is not None else ''
        rest = [p for i, p in enumerate(parts) if i != first]
        states = {state_of(p) for p in rest} - {None}
        words = [w for p in rest if not state_of(p) for w in place_words(p)]
        only_state = city in STATE_ONLY_NAMES and not rest
        places.append((city, f' {" ".join([city, *words])} ', states, only_state))
    (city_a, all_a, states_a, only_a), (city_b, all_b, states_b, only_b) = places
    if not city_a or not city_b:
        return True
    if states_a and states_b and not states_a & states_b:
        return False
    if only_a or only_b:
        return city_a == city_b or (only_a and city_a in states_b) or (only_b and city_b in states_a)
    return f' {city_a} ' in all_b or f' {city_b} ' in all_a
