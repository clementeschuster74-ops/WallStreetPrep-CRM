/* What counts as a good value, what a pasted text is about, and how additions travel. No screen code here, so all of it
   can be tested on its own. The Python side (py/intake.py) makes the same checks again before anything is saved. */
const Rules = ((schema) => {
  const T = schema.types
  const fold = (x) =>
    String(x ?? '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  const fieldOf = (type, name) => Object.hasOwn(T, type) && T[type].fields.find((f) => f.name === name)
  const MONTHS = [
    'january',
    'february',
    'march',
    'april',
    'may',
    'june',
    'july',
    'august',
    'september',
    'october',
    'november',
    'december',
  ]
  const pad = (n) => String(n).padStart(2, '0')
  const DATE =
    '(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.? \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?|\\d{1,2}(?:st|nd|rd|th)? (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?(?:,? \\d{4})?)'

  function real(y, m, d) {
    const x = new Date(Date.UTC(y, m - 1, d))
    return y > 1799 && y < 2101 && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : ''
  }
  const say = (iso) =>
    new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    })
  const days = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5)

  /* A date in any common spelling. A year that was not given is never guessed, and neither is 3/4. */
  function readDate(text) {
    const t = String(text)
      .trim()
      .replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? /i, '')
    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
    if (m) return { value: real(+m[1], +m[2], +m[3]) }
    m = t.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d{2})$/)
    if (m) {
      const y = +m[3] < 100 ? 2000 + +m[3] : +m[3],
        us = real(y, +m[1], +m[2]),
        uk = real(y, +m[2], +m[1])
      return us && uk && us !== uk ? { either: [us, uk] } : { value: us || uk }
    }
    m =
      t.match(/^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/i) ||
      ((m = t.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9})\.?(?:,? (\d{4}))?$/i)) && [m[0], m[2], m[1], m[3]])
    if (!m) return {}
    const month = MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase())) + 1
    if (!month) return {}
    return m[3] ? { value: real(+m[3], month, +m[2]) } : { noYear: true }
  }

  const FORUM =
    /(^|\.)(linkedin|reddit|wallstreetoasis|glassdoor|facebook|instagram|x|twitter|tiktok|quora|discord|thestudentroom)\.(com|co\.uk|gg)$/
  function readLink(text) {
    let t = String(text).trim()
    if (/\s/.test(t)) return { problem: 'Paste one link, with nothing around it.' }
    if (!/^[a-z]+:/i.test(t) && /^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(t)) t = 'https://' + t
    let u
    try {
      u = new URL(t)
    } catch {
      return { problem: 'That is not a link. It should start with https://' }
    }
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || /["<>]/.test(t) || u.username || u.password)
      return { problem: 'That is not a link. It should start with https://' }
    if (FORUM.test(u.hostname.toLowerCase()) || CHAT.test(u.hostname + u.pathname))
      return { problem: 'Social pages, group chats and forums do not count as a source. Use the official page.' }
    for (const k of [...u.searchParams.keys()])
      if (/^(utm_|gh_src|source$|src$|ref$|fbclid|gclid|mc_)/i.test(k)) u.searchParams.delete(k)
    // The server takes no link with these letters in it, and a browser leaves them as they are. Written this way it is the same link.
    const href = u.href.replace(/[|^`{}\\]/g, encodeURIComponent)
    return { value: href.replace(/\?$/, '').replace(/^(https?:\/\/[^/]+)\/$/, '$1') }
  }
  /* What makes two links the same page: the job's number in the path, or the path with what comes after the ?.
     A year in the path (/jobs/2028-summer-analyst-sales) is part of the posting's name, not its number. */
  function linkKey(url) {
    try {
      const u = new URL(url),
        job =
          u.pathname.match(/\/jobs?\/(?!20\d\d(?!\d))(\d{4,})/) ||
          u.pathname.match(/_(?!20\d\d(?!-?\d))((?:JR|REQ|R|WD)?-?\d[\w-]*)$/i)
      const asks = u.search
          .slice(1)
          .toLowerCase()
          .split('&')
          .filter((p) => p && !/^(lang|language|locale)=/.test(p))
          .sort()
          .join('&'),
        inner = /^#!?\//.test(u.hash) ? u.hash.toLowerCase() : ''
      return (
        u.hostname.replace(/^www\./, '').toLowerCase() +
        (job ? '#' + job[1].toLowerCase() : u.pathname.replace(/\/+$/, '').toLowerCase() + (asks && '?' + asks) + inner)
      )
    } catch {
      return ''
    }
  }
  /* Two spellings of one link are not a change. */
  const equal = (type, name, a, b) =>
    (a || '') === (b || '') ||
    (fieldOf(type, name)?.kind === 'link' &&
      !!a &&
      !!b &&
      linkKey(a) === linkKey(b) &&
      new URL(a).search === new URL(b).search)
  const host = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '').toLowerCase()
    } catch {
      return ''
    }
  }

  /* No one's name, address, number or profile may be in the data. */
  const CHAT =
    /\b(?:groupme\.com|chat\.whatsapp\.com|wa\.me\/|discord\.(?:gg|com)\/|t\.me\/|telegram\.me\/|signal\.group|slack\.com|teams\.microsoft\.com\/l\/)/i
  function person(text) {
    let t = String(text)
    if (/[\w.+-]+(?:@|%40)[\w-]+\.\w+|\w ?[[(]at[\])] ?\w/i.test(t))
      return 'Take out the email address. Contact details are never saved.'
    if (
      /(?:\+\d{1,3}[ .-]?)?\(?\b[2-9]\d{2}\)?[ .-][2-9]\d{2}[ .-]\d{4}\b|\+\d{2}[ \d]{9,}|(?:^|\s)[2-9]\d{2}[2-9]\d{6}(?![\w-])/.test(
        t,
      )
    )
      return 'Take out the phone number. Contact details are never saved.'
    if (/linkedin\.com\/in\//i.test(t)) return 'Take out the profile link. People are never saved.'
    if (CHAT.test(t)) return 'Take out the group chat link. Chats are private.'
    for (const known of schema.notPeople) t = t.replaceAll(known, 'it') // firms and brands that read like a name
    if (
      /\b(?:Mr|Ms|Mrs|Mx|Dr|Prof)\.? [A-Z][a-z]+/.test(t) ||
      /\b(?:[Cc]ontact|[Aa]sk for|[Ss]peak to|[Tt]alk to|[Ee]mail|[Rr]each out to|[Pp]resident|[Cc]aptain|[Rr]ecruiter)(?: is)?:? [A-Z][a-z]+ [A-Z][a-z]+\b/.test(
        t,
      )
    )
      return 'This looks like it names a person. Take the name out.'
    return ''
  }

  function term(list, text) {
    const words = schema.lists[list],
      f = fold(text),
      also = schema.also[list] || {}
    const same = words.find((w) => fold(w) === f)
    if (same) return same
    for (const k in also) if (fold(k) === f) return also[k]
    const set = (x) => fold(x).split(' ').sort().join(' ')
    return words.find((w) => set(w) === set(text)) || ''
  }

  /* The choices in a value. A field with `many` in schema.json can hold more than one, joined by "; ". */
  const parts = (f, v) => (f?.many && v ? v.split(/;\s*/) : [v || ''])

  /* Several lines keep their line breaks. */
  const tidy = (x) =>
    String(x ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  /* One value: {value} when it can be used, {problem} when it cannot, {warn} when it can but is worth a look. */
  function check(type, name, given, today) {
    const f = fieldOf(type, name),
      raw =
        f?.kind === 'long'
          ? tidy(given)
          : String(given ?? '')
              .replace(/\s+/g, ' ')
              .trim()
    if (!f) return { problem: `${name} cannot be changed here.` }
    if (!raw)
      return f.need
        ? { value: '', problem: `${f.kind === 'ref' ? 'Choose' : 'Add'} the ${label(f).toLowerCase()}.` }
        : { value: '' }
    if (f.kind === 'list') {
      const found = parts(f, raw).filter((x) => x.trim()).map((x) => term(f.list, x)),
        value = !f.many ? term(f.list, raw) : found.every(Boolean) ? schema.lists[f.list].filter((x) => found.includes(x)).join('; ') : '' // each once, in the order of the list
      return value ? { value } : { value: raw, problem: `Choose one of: ${schema.lists[f.list].join(', ')}.` }
    }
    if (f.kind === 'date') {
      const r = readDate(raw)
      if (r.either)
        return {
          value: raw,
          either: r.either,
          problem: `Is that ${say(r.either[0]).slice(5)} or ${say(r.either[1]).slice(5)}?`,
        }
      if (r.noYear) return { value: raw, problem: 'Add the year. It is never guessed.' }
      if (!r.value) return { value: raw, problem: 'Write a date, such as Jan 15, 2027.' }
      const away = today ? days(r.value, today) : 0
      const warn =
        name === 'Deadline' && away > 300
          ? 'That is most of a year away. Check the year.'
          : name === 'Deadline' && away < 0
            ? 'That day has passed.'
            : name === 'Opened on' && away > 0
              ? 'That day has not come yet.'
              : ''
      return { value: r.value, warn }
    }
    if (f.kind === 'link') {
      const r = readLink(raw)
      return r.problem ? { value: raw, problem: r.problem } : r
    }
    if (f.kind === 'domain') {
      const r = readLink(raw)
      return r.problem
        ? {
            value: raw,
            problem: /Social/.test(r.problem) ? r.problem : 'Write its web address, such as evergreen.com.',
          }
        : { value: host(r.value) }
    }
    if (f.kind === 'year') {
      const now = +(today || '2100').slice(0, 4)
      return /^(18|19|20)\d\d$/.test(raw) && +raw <= now
        ? { value: raw }
        : { value: raw, problem: 'Write a year with four digits.' }
    }
    if (f.kind === 'long')
      return { value: raw, problem: person(raw) || (raw.length > 10000 ? 'Keep it under 10,000 characters.' : '') }
    if (f.kind === 'file')
      return /^[^/\\\x00-\x1f]{1,200}$/.test(raw) && !/^\.+$/.test(raw)
        ? { value: raw }
        : { value: raw, problem: 'That file name cannot be used.' }
    const problem = person(raw) || (raw.length > 300 ? 'Keep it under 300 characters.' : '')
    return {
      value: raw,
      problem,
      warn: !problem && f.name !== T[type].title && /;| \/ /.test(raw) ? 'One fact per field. Is this two?' : '',
    }
  }
  /* The plural of a kind in a sentence. In an address it has no spaces. */
  const many = (t) => t.many.replace(/-/g, ' ')
  const label = (f) => f.label || { School: 'University' }[f.name] || f.name
  /* A field that points at another record holds its name, or its ID for programs, whose names repeat. */
  const refValue = (r) => (r.type === 'program' ? r.id : titleOf(r))
  /* Who goes by each id and name, made once for each set of records. The first in the set wins, as with find(). A set is never
     changed where it stands: whoever has new records passes a new list. */
  const names = new WeakMap()
  function byName(records, type) {
    let all = names.get(records)
    if (all?.n !== records.length) names.set(records, (all = { n: records.length, of: Object.create(null) }))
    let x = all.of[type]
    if (x) return x
    x = { id: new Map(), title: new Map(), short: null, asked: new Map() }
    records.forEach((r, i) => {
      if (r.type !== type) return
      const t = fold(titleOf(r))
      if (!x.id.has(r.id)) x.id.set(r.id, i)
      if (!x.title.has(t)) x.title.set(t, i)
    })
    return (all.of[type] = x) // only once it is whole: a list of the team copy may stop in the middle
  }
  function refRecord(f, value, records) {
    if (!value) return undefined
    const x = byName(records, f.to)
    if (!x.asked.has(value)) x.asked.set(value, lookUp(f, value, records, x)) // many records name the same few
    return x.asked.get(value)
  }
  function lookUp(f, value, records, x) {
    const a = x.id.get(value),
      b = x.title.get(fold(value)),
      i = a === undefined ? b : b === undefined ? a : Math.min(a, b)
    if (i !== undefined) return records[i]
    if (f.to === 'program') return undefined
    if (!x.short) {
      x.short = new Map()
      for (const r of records)
        if (r.type === f.to) {
          const k = shortName(titleOf(r))
          if (!x.short.has(k)) x.short.set(k, r)
        }
    }
    return x.short.get(shortName(value))
  }
  /* Interview questions and material are the team's own, so they need no public page. */
  const needsSource = (type) => T[type].source !== 'optional'
  const lacks = (type, values) =>
    T[type].needsOneOf && !T[type].needsOneOf.some((n) => values[n])
      ? `Add one of these: ${T[type].needsOneOf.map((n) => n.toLowerCase()).join(', ')}.`
      : ''

  /* ---- Finding the record a text is about ---- */
  const titleOf = (r) => r.values[T[r.type].title]
  const nameOf = (r) => (r.type === 'program' ? `${r.values.Firm}, ${titleOf(r)}` : titleOf(r))
  const within = (hay, needle) => needle.length > 2 && (' ' + hay + ' ').includes(' ' + needle + ' ')
  const shortName = (x) =>
    fold(x).replace(/ (and co|and company|partners|capital|securities|advisors|university|college|llc|lp|inc)$/, '')
  const tokens = (x) =>
    new Set(
      fold(x)
        .split(' ')
        .filter((w) => w.length > 1 && !['the', 'and', 'of', 'at', 'for', 'program'].includes(w)),
    )
  function alike(a, b) {
    const x = tokens(a),
      y = tokens(b),
      both = [...x].filter((w) => y.has(w)).length
    return x.size && y.size ? both / (x.size + y.size - both) : 0
  }
  /* The same club is written many ways: with or without its school, its initials, "Club" or "Society". What is left is its
     name. engine/intake.py does the same: club_key. */
  const ALIKE = {
    investments: 'investment',
    investing: 'investment',
    investors: 'investment',
    womens: 'women',
    woman: 'women',
    latinos: 'latino',
    latinx: 'latino',
    latine: 'latino',
    economic: 'economics',
    traders: 'trading',
    consultants: 'consulting',
    securities: 'security',
  }
  const FILLER =
    'the of at for in and a an on s club clubs society association assoc group organization org student students undergraduate undergraduates university college school chapter pod inc llc program'.split(
      ' ',
    )
  function clubKey(values) {
    const school = fold(values.School).split(' '),
      words = fold(values.Club)
        .replace('association of latino professionals for america', 'alpfa')
        .replace('national association of black accountants', 'naba')
        .split(' '),
      first = words.map((w) => w[0]).join(''),
      bare = words
        .filter((w) => !['of', 'the', 'and', 'at', 'for', 'in', 'a'].includes(w))
        .map((w) => w[0])
        .join(''),
      drop = new Set([...FILLER, ...school, school.map((w) => w[0]).join('')])
    return [
      ...new Set(
        words
          .filter((w) => !drop.has(w) && !(w.length > 2 && (first.includes(w) || bare.includes(w))))
          .map((w) => ALIKE[w] || w),
      ),
    ]
      .sort()
      .join(' ')
  }
  /* What twin looks things up in, made once for each set of records, as names are above. A pasted sheet asks for every row,
     and reading every record each time froze the page. The first in the set wins, as with find(). */
  const twins = new WeakMap()
  const first = (m, k, r) => m.has(k) || m.set(k, r)
  const under = (t, values) => (t.parent ? fold(values[t.parent]) : '')
  const sameKey = (t, values) => JSON.stringify(t.same.map((n) => fold(values[n])))
  function twinsOf(records, type) {
    let all = twins.get(records)
    if (all?.n !== records.length) twins.set(records, (all = { n: records.length, of: Object.create(null) }))
    let x = all.of[type]
    if (x) return x
    const t = T[type]
    x = all.of[type] = { link: new Map(), site: new Map(), at: new Map() }
    for (const r of records) {
      if (r.type !== type) continue
      if (r.values[t.link]) first(x.link, linkKey(r.values[t.link]), r)
      first(x.site, r.values['Website domain'], r)
      const up = under(t, r.values)
      if (!x.at.has(up)) x.at.set(up, { own: [], same: new Map(), club: null })
      const g = x.at.get(up)
      g.own.push(r)
      first(g.same, sameKey(t, r.values), r)
    }
    return x
  }
  /* A record that is already saved, or one that is close enough to ask about. */
  function twin(type, values, records) {
    const t = T[type],
      x = twinsOf(records, type),
      g = x.at.get(under(t, values)),
      own = g?.own || []
    const key = values[t.link] && linkKey(values[t.link])
    const link = key && x.link.get(key)
    if (link && (type === 'program' || type === 'material'))
      return { record: link, sure: true, why: 'It has the same link.' }
    const same = g?.same.get(sameKey(t, values))
    if (same) return { record: same, sure: true, why: 'It has the same name.' }
    if (type === 'firm' || type === 'school') {
      const d = values['Website domain'] && x.site.get(values['Website domain'])
      if (d) return { record: d, sure: true, why: 'It has the same website.' }
    }
    const key2 = type === 'club' && clubKey(values)
    if (key2 && g && !g.club) {
      g.club = new Map()
      for (const r of own) first(g.club, clubKey(r.values), r)
    }
    const again = key2 && g?.club.get(key2)
    if (again) return { record: again, sure: false, why: 'It may be the same club under another name.' }
    const near = own
      .filter((r) => t.same.every((n) => n === t.title || fold(r.values[n]) === fold(values[n])))
      .map((r) => [alike(titleOf(r), values[t.title]), r])
      .sort((a, b) => b[0] - a[0])[0]
    return near && near[0] >= (type === 'question' ? 0.7 : 0.6)
      ? { record: near[1], sure: false, why: type === 'question' ? 'The wording is close.' : 'The names are close.' }
      : null
  }

  /* Columns nobody types: worked out from the records that point here, so they can never disagree with them. schema.json
     lists them under "worked". Gives {text: to show, value: to filter by, sort}; all three are '' when nothing is known. */
  const worksOut = (type, name) => T[type]?.worked?.find((w) => w.name === name)
  const pointing = new WeakMap() // the records array: {type: {title: [records]}}, made once for each load
  function kin(r, from, records) {
    if (!pointing.has(records)) pointing.set(records, {})
    const all = pointing.get(records),
      f = T[from].fields.find((f) => f.kind === 'ref' && f.to === r.type)?.name
    if (!all[from]) {
      const of = new Map()
      for (const x of records)
        if (x.type === from) {
          const k = x.values[f]
          of.has(k) ? of.get(k).push(x) : of.set(k, [x])
        }
      all[from] = of // only once it is whole
    }
    return all[from].get(titleOf(r)) || []
  }
  /* The shape is made once: that takes far longer than using it. */
  const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
    brief = (iso) => {
      const d = new Date(iso + 'T00:00:00Z')
      return isNaN(d) ? 'Invalid Date' : DAY.format(d)
    }
  /* What a program is, by its season: insight days and spring weeks are for finding out, the summers are internships. */
  const programKind = (v) =>
    /^(early insight|spring)/i.test(v.Cycle || '') && v['Program type'] !== 'Off-cycle'
      ? 'Discovery program'
      : /^full/i.test(v.Cycle || '')
        ? 'Full-time'
        : 'Internship'
  /* "2 internships and 1 full-time job": a number of programs never mixes what a student is hired for without saying so. */
  const KINDS = [['Internship', 'internship'], ['Discovery program', 'discovery program'], ['Full-time', 'full-time job']]
  const kindsOf = (rows) => {
    const l = KINDS.map(([k, one]) => [rows.filter((r) => programKind(r.values) === k).length, one]).filter(([n]) => n).map(([n, one]) => Kit.plural(n, one))
    return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] || ''
  }
  /* Where a choice stands in its list, as text to sort by. One the list doesn't have comes last. */
  const rank = (list, v) => String(list.includes(v) ? list.indexOf(v) : 999).padStart(3, '0')
  const partOf = (v) => (v.Country === 'Canada' ? 'Canada' : Object.keys(schema.parts).find((p) => schema.parts[p].includes(v.State)) || '') // East Coast, Midwest, by its state
  /* Whose recruiting it is: the US and Canada, or Europe, which run on other seasons. A region nobody saved is not guessed. */
  const sideOf = (v) => Object.keys(schema.sides).find((s) => schema.sides[s].includes(v.Region || '')) || 'Not known'
  /* Which of its firm's types a program is for: those that its name or division says, or else those that its track fits. All of them
     when neither tells. crm/engine/lookup.py does the same: types_for. */
  function typesFor(v, types) {
    if (types.length < 2) return types
    const rule = schema.forType,
      text = `${v['Program name'] || ''} ${v.Division || ''}`,
      says = types.filter((t) => rule[t] && new RegExp(`\\b(?:${rule[t].says})\\b`, 'i').test(text)),
      near = types.filter((t) => rule[t]?.tracks.includes(v.Track))
    return says.length ? says : near.length ? near : types
  }
  /* The types of a firm, and of a program those that it is for. */
  function typesOf(r, records) {
    const f = fieldOf('firm', 'Firm type')
    if (r.type === 'firm') return parts(f, r.values[f.name])
    return typesFor(r.values, parts(f, refRecord(fieldOf(r.type, 'Firm'), r.values.Firm, records)?.values[f.name]))
  }
  const groupsOf = (types) => [...new Set(types.map(groupOf))] // a firm stands in each of its groups
  const groupOf = (kind) => Object.keys(schema.firmGroups).find((g) => schema.firmGroups[g].includes(kind)) || (kind ? 'Other' : '')

  /* ---- Links ----
     A posting is the page where one applies. Many careers sites also have pages about a program, and pages about everything:
     the button says which of the three it opens. */
  const POSTING =
      /\/job\/|\/jobs?\/\d|\/opp\/\d|[?&]gh_jid=|\/requisitions?\/|[?&]job_?(id|req)=|\/jobdetail|\/jobs\/(?=[\w-]*\d)[\w-]{8,}|[0-9a-f]{8}-[0-9a-f]{4}-|\/careers\/(details\/|[\w-]*\d{4,})|\/\d{5,}|\/roles\/\d|\/(listings?|job-offer|opportunities|postings)\/[\w-]+|\/viewdetails|\/join-us\/jobs\//i,
    SEARCH = /[?&](q|search|keywords?|query)=|\/search-jobs\b|\/jobboard\//i,
    VAGUE = new Set('the and for of in to us u s program programs programme programmes career careers job jobs internship internships student students opportunity opportunities analyst early'.split(' '))
  function linkKind(url, name = '') {
    if (!url) return ''
    if (POSTING.test(url) && !SEARCH.test(url)) return 'posting'
    const last = fold(url.replace(/[?#].*$/, '').replace(/^https?:\/\/[^/]*/, '').split('/').filter(Boolean).at(-1) || '').split(' '),
      said = new Set(fold(name).split(' '))
    return !SEARCH.test(url) && last.some((w) => w && !VAGUE.has(w) && said.has(w)) ? 'program' : 'careers'
  }
  const banking = (v) => /^Investment banking/.test(v.Track || '') || /investment bank|\bm ?& ?a\b|coverage/i.test(`${v['Program name']} ${v.Division || ''}`)
  /* A firm's postings that take applications, the one most students want first: an investment banking summer internship of the
     newest season, the soonest deadline first. */
  function openPostings(firm, records, today = new Date().toLocaleDateString('en-CA'), cycle = '') {
    const at = (list, v) => (schema.lists[list].indexOf(v) + 1 || 99),
      rank = (x) => {
        const v = x.values
        return [
          v.Region === 'US' ? 0 : 1,
          programKind(v) === 'Internship' ? 0 : 1,
          at('Cycle', v.Cycle),
          banking(v) ? 0 : 1,
          v.Deadline || '9999',
        ]
      }
    return kin(firm, 'program', records)
      .filter(
        (x) =>
          x.values.Status === 'Opened' &&
          !over(x, today) &&
          (!cycle || x.values.Cycle === cycle) &&
          linkKind(x.values['Application link'], x.values['Program name']) === 'posting',
      )
      .map((x) => [rank(x), x])
      .sort(([a, x], [b, y]) => {
        const i = a.findIndex((v, i) => v !== b[i])
        return i < 0 ? (titleOf(x) < titleOf(y) ? -1 : 1) : a[i] < b[i] ? -1 : 1
      })
      .map(([, x]) => x)
  }

  /* ---- Where a fact comes from ----
     Every value is one of these: stated on a page (with the words), taken from a page, worked out from other values, or typed
     in by a person. A worked-out one names what it rests on, and each of those has a source of its own, down to a page. */
  function proof(r, name, records, today = new Date().toLocaleDateString('en-CA'), seen = []) {
    const f = fieldOf(r.type, name),
      w = !f && worksOut(r.type, name),
      key = r.id + '|' + name,
      base = { record: r, name, value: w ? worked(r, name, records, today).text : r.values[name] || '' }
    if (seen.includes(key) || !base.value) return { ...base, kind: 'none', why: '', from: [] }
    const rests = (x, n) => proof(x, n, records, today, [...seen, key]),
      out = (why, from) => ({ ...base, kind: 'worked', why, from: from.filter((x) => x.value) })
    if (w) {
      const to = w.through && refRecord(fieldOf(r.type, w.through), r.values[w.through], records)
      if (w.show === 'kind') return out(`A program for ${r.values.Cycle || 'no season'} is counted here.`, [rests(r, 'Cycle'), rests(r, 'Program type')])
      if (w.show === 'group')
        return out(`By what the firm does: ${typesOf(r, records).join(', ')}.`, [rests(to || r, 'Firm type'), ...(to && typesOf(to, records).length > 1 ? [rests(r, 'Track')] : [])])
      if (w.show === 'side') return out('By the region saved for it.', [rests(r, 'Region')])
      if (w.show === 'part') return out('By the state it is in.', [rests(r, 'State'), rests(r, 'Country')])
      if (w.show === 'field') return out(`The same as on the record of ${titleOf(to || r)}.`, to ? [rests(to, name)] : [])
      const its = kin(r, w.from, records).filter((x) => Object.entries(w.where || {}).every(([k, v]) => v.includes(x.values[k] || '')))
      if (w.show === 'count') return out(`Counted from the ${many(T[w.from])} saved for it.`, [])
      if (w.show === 'each') return out(`From the season of each of its ${its.length} ${many(T[w.from])}.`, [])
      if (w.show === 'next')
        return out(
          `The nearest ${name.replace(/^next /i, '')} of its ${many(T[w.from])}.`,
          its.filter((x) => x.values[w.field] === worked(r, name, records, today).value).slice(0, 1).map((x) => rests(x, w.field)),
        )
      return out(
        `From its ${many(T[w.from])} for that season.`,
        its.slice(0, 3).flatMap((x) => [rests(x, 'Status'), rests(x, 'Opened on'), rests(x, 'Deadline')]),
      )
    }
    if (r.over && name === 'Status') return out('Its deadline has passed.', [rests(r, 'Deadline')])
    const x = r.from?.[name]
    if (!x?.at) return { ...base, kind: 'none', why: '', from: [] }
    return {
      ...base,
      kind: x.url ? (x.quote ? 'stated' : 'page') : 'person',
      url: x.url || '',
      quote: x.quote || '',
      why: x.why || '',
      whole: !!x.whole, // it came in with the rest of the record, and nobody kept the words for this one alone
      at: x.at,
      by: x.by,
      from: [],
    }
  }
  /* One firm across the seasons: when its summer program opened and closed, and how much earlier or later that is than the season
     before, counted on the calendar. The earliest opening of a season speaks for it. */
  function seasons(firm, records, cycles, side = 'US and Canada', only = null) {
    const l = kin(firm, 'program', records).filter(
      (x) => sideOf(x.values) === side && (!only || only(x)) && ['', 'Summer analyst', 'Full-time analyst'].includes(x.values['Program type'] || ''),
    )
    const out = cycles.map((c) => {
      /* In the US, what opens after the spring before a summer is a late extra, not the season's own opening. In Europe the season opens then. */
      const last = side === 'US and Canada' && /^Summer/.test(c) ? `${/\d{4}/.exec(c) - 1}-06-01` : '9999',
        its = l.filter((x) => x.values.Cycle === c && (x.values['Opened on'] || x.values.Deadline || '') < last),
        bank = its.filter((x) => banking(x.values) && x.values['Opened on']),
        main = bank.length ? bank : its, // of a bank's many programs, investment banking is the one compared
        day = (f, latest) => {
          const has = main.filter((x) => x.values[f]).sort((a, b) => (a.values[f] < b.values[f] ? -1 : 1))
          return latest ? has.at(-1) : has[0]
        },
        opened = day('Opened on'),
        due = day('Deadline', true)
      return { cycle: c, its, main, opened: opened?.values['Opened on'] || '', due: due?.values.Deadline || '', from: opened, dueFrom: due, moved: null }
    })
    /* Newest first, each against the season just before it, or against none when that day is not known. A year apart is the same
       day of the season, so the year is taken off before they are compared. */
    out.forEach((x, i) => {
      const was = out[i + 1]
      if (x.opened && was?.opened && +/\d{4}/.exec(x.cycle) - +/\d{4}/.exec(was.cycle) === 1) x.moved = days(was.opened.replace(/^\d{4}/, (y) => +y + 1), x.opened)
    })
    return out
  }
  const PART = { early: '05', mid: '15', late: '25' }
  function roughly(text) {
    // "early Jan 2027" sorts between the days around it
    const m = /(?:(early|mid|late)[- ]*)?([a-z]{3,9})\.? (\d{4})/i.exec(text || ''),
      month = m ? MONTHS.findIndex((x) => x.startsWith(m[2].toLowerCase())) + 1 : 0
    return month ? `${m[3]}-${pad(month)}-${PART[m[1]?.toLowerCase()] || '15'}` : '9999'
  }
  function worked(r, name, records, today = new Date().toLocaleDateString('en-CA')) {
    const w = worksOut(r.type, name),
      none = { text: '', value: '', sort: '' },
      say = (text, value, sort = value) => ({ text, value, sort })
    if (!w) return none
    if (w.show === 'kind') return say(programKind(r.values), programKind(r.values))
    if (w.show === 'group') {
      const l = groupsOf(typesOf(r, records)).filter(Boolean)
      return say(l.join(', '), l.join('; '), l[0] && pad(schema.lists['Firm group'].indexOf(l[0])))
    } // the few groups students think in, bulge brackets and elite boutiques first
    if (w.show === 'side') {
      const s = sideOf(r.values)
      return say(s, s, pad(schema.lists[name].indexOf(s)))
    }
    if (w.show === 'part') {
      const p = partOf(r.values)
      return say(p, p, p && pad(schema.lists[name].indexOf(p)))
    }
    if (w.show === 'field') {
      const p = refRecord(fieldOf(r.type, w.through), r.values[w.through], records),
        v = name === 'Firm type' ? typesOf(r, records).join('; ') : p?.values[name] || ''
      if (p && worksOut(p.type, name)) return worked(p, name, records, today)
      return say(name === 'Firm type' ? v.replaceAll('; ', ', ') : v, v)
    } // the same field of its firm or school
    const its = kin(r, w.from, records).filter((x) =>
      Object.entries(w.where || {}).every(([f, v]) => v.includes(x.values[f] || '')),
    )
    if (w.show === 'each') {
      const has = new Set(its.map((x) => x.values[w.field]).filter(Boolean)),
        l = (schema.lists[fieldOf(w.from, w.field).list] || [...has]).filter((x) => has.has(x))
      return say(l.join(', '), l.join('; '))
    } // every season it has a program for
    if (w.show === 'count') return say(String(its.length), String(its.length), String(its.length).padStart(6, '0'))
    if (w.show === 'next') {
      const day = its
        .filter((x) => !['Closed', 'Cancelled'].includes(x.values.Status))
        .map((x) => x.values[w.field])
        .filter((d) => d >= today)
        .sort()[0]
      return day ? say(brief(day), day) : none
    }
    /* An opening. The summer analyst program speaks for the season when there is one. */
    const main = its.filter((x) => (x.values['Program type'] || 'Summer analyst') === 'Summer analyst'),
      all = main.length ? main : its,
      are = (...s) => all.filter((x) => s.includes(x.values.Status)),
      first = (l, f) =>
        l
          .map((x) => x.values[f])
          .filter(Boolean)
          .sort()[0]
    const past = (x) => x.values.Deadline && x.values.Deadline < today,
      open = are('Opened').filter((x) => !past(x)),
      shut = [...are('Closed'), ...are('Opened').filter(past)]
    if (open.length) {
      const on = first(open, 'Opened on'),
        due = first(open, 'Deadline')
      return say(
        (on ? 'Opened ' + brief(on) : 'Open') + (due ? ', closes ' + brief(due) : ''),
        'Opened',
        '1' + (on || '9999'),
      )
    }
    const waits = are('Expected')[0] ? are('Expected') : are('Estimated')
    if (waits.length) {
      const word = waits[0].values.Status,
        on = first(waits, 'Opened on'),
        when = first(waits, 'Expected window')
      return say(on ? `${word} ${brief(on)}` : when ? `${word}: ${when}` : word, word, '2' + (on || roughly(when)))
    }
    if (shut.length) {
      const due = shut
        .map((x) => x.values.Deadline)
        .filter(Boolean)
        .sort()
        .at(-1)
      return say(due ? `Closed ${brief(due)}` : 'Closed', 'Closed', '3' + (due || ''))
    }
    // Opened once, and nobody knows whether it has closed.
    const on = first(all, 'Opened on')
    return on && on <= today ? say('Opened ' + brief(on), 'Not known', '4' + on) : none
  }

  /* Whether a program sponsors visas, and who says so: its own posting, or else its firm in general, or else the firm's other postings in the
     US, when at least two of them speak of it and all say the same. A posting that was read and says nothing
     is an answer too: "Not stated". Blank means that nobody has read one. */
  function sponsors(r, records) {
    const own = r.values['Visa sponsorship'] || '',
      SILENT = 'Not stated'
    if (own && own !== SILENT) return { value: own, by: 'program' }
    const firm = refRecord({ to: 'firm' }, r.values.Firm, records),
      said = firm?.values['Visa sponsorship stated']
    if (said && said !== SILENT) return { value: said, by: 'firm', firm }
    const others = firm && r.values.Region === 'US' ? kin(firm, 'program', records).filter((x) => x.values.Region === 'US' && ![undefined, '', SILENT].includes(x.values['Visa sponsorship'])) : []
    if (others.length > 1 && new Set(others.map((x) => x.values['Visa sponsorship'])).size === 1) return { value: others[0].values['Visa sponsorship'], by: 'others', firm, n: others.length }
    return own || (r.postings || []).some((p) => p.read) ? { value: SILENT, by: 'silence' } : { value: '', by: '' }
  }
  /* The day last season's program opened: {day, from}. The record says it, or the same firm's program of the season before does
     (from), when its name differs by the year alone or it is the only one on the same track. Else {day: ''}. */
  function lastOpened(r, records) {
    const v = r.values,
      said = v['Opened last year'],
      year = /\d{4}/.exec(v.Cycle || '')?.[0]
    if (said) return { day: said }
    const firm = refRecord({ to: 'firm' }, v.Firm, records),
      noYear = (t) => fold(String(t || '').replace(/\b20\d\d\b/g, ''))
    if (!year || !firm) return { day: '' }
    const same = kin(firm, 'program', records).filter(
      (x) =>
        x.values['Opened on'] &&
        x.values.Cycle === v.Cycle.replace(year, year - 1) &&
        ['Region', 'Program type'].every((f) => (x.values[f] || '') === (v[f] || '')) &&
        // Firms still open programs for one season while the next is open. That is no guide to when a season opens.
        !(v.Status === 'Opened' && v['Opened on'] && days(v['Opened on'], x.values['Opened on']) < 180),
    )
    const own = same.length && noYear(v['Program name']),
      named = same.filter((x) => noYear(x.values['Program name']) === own),
      one = named.length ? named : same.filter((x) => v.Track && x.values.Track === v.Track)
    return one.length === 1 ? { day: one[0].values['Opened on'], from: one[0] } : { day: '' }
  }
  /* The order inside one firm type, for sort(): open programs, the newest opening first; then those not open yet, by the day
     they are expected, else by the day and month they opened last season; then closed ones, the latest first; then the rest. */
  function season(records, today = new Date().toLocaleDateString('en-CA')) {
    const seen = new Map()
    const place = (r) => {
      const v = r.values,
        on = v['Opened on'] || '',
        over = v.Status === 'Closed' || (v.Status === 'Opened' && v.Deadline && v.Deadline < today)
      if (over) return [2, v.Deadline || on, -1]
      if (v.Status === 'Opened') return [0, on, -1]
      if (!['Expected', 'Estimated'].includes(v.Status)) return [3, '', 1]
      const was = lastOpened(r, records).day,
        window = roughly(v['Expected window'])
      return [1, on >= today ? on : window !== '9999' ? window : was ? was.slice(0, 4) - -1 + was.slice(4) : '9999', 1]
    }
    const at = (r) => seen.get(r) || (seen.set(r, place(r)), seen.get(r))
    return (a, b) => {
      const [p, x, way] = at(a),
        [q, y] = at(b)
      return (
        p - q ||
        (x < y ? -way : x > y ? way : 0) ||
        String(a.values.Firm).localeCompare(String(b.values.Firm)) ||
        String(a.values['Program name']).localeCompare(String(b.values['Program name']))
      )
    }
  }

  /* What a search reads of a record. Every letter looks through every record, so it is kept until one of those words is another. */
  const SOUGHT = ['Firm', 'School', 'Cycle', 'Topic', 'HQ', 'Kind'],
    kept = new WeakMap()
  function sought(r) {
    const now = [titleOf(r), ...SOUGHT.map((n) => r.values[n])],
      had = kept.get(r)
    if (had && now.every((v, i) => v === had.of[i])) return had
    const x = { of: now, title: fold(now[0]), all: ' ' + fold(now.join(' ')) }
    kept.set(r, x)
    return x
  }
  function search(text, records, most = 6) {
    const f = fold(text),
      words = f.split(' ').filter(Boolean)
    if (!words.length) return []
    return records
      .map((r) => {
        const { title, all } = sought(r)
        if (!words.every((w) => all.includes(' ' + w))) return null
        return [
          title === f ? 0 : title.startsWith(f) ? 1 : 2,
          { firm: 0, school: 1, club: 2, program: 3 }[r.type] ?? 4,
          r,
        ]
      })
      .filter(Boolean)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .slice(0, most)
      .map((x) => x[2])
  }

  function ownerOfLink(url, records) {
    const h = host(url),
      path = fold(url)
    return (
      records
        .filter((r) => r.values['Website domain'])
        .find((r) => h === r.values['Website domain'] || h.endsWith('.' + r.values['Website domain'])) ||
      records
        .filter((r) => r.type === 'firm')
        .find(
          (r) =>
            within(path, shortName(titleOf(r))) ||
            (path.replace(/ /g, '').includes(shortName(titleOf(r)).replace(/ /g, '')) &&
              shortName(titleOf(r)).length > 5),
        )
    )
  }

  /* Facts that a text states about one kind of record, each with the words it came from. */
  function facts(type, text, today, name = '') {
    const out = {}
    for (const [name, pattern] of schema.hear[type] || []) {
      if (out[name]) continue
      const m = text.match(new RegExp(pattern.replace('@date', DATE), 'i'))
      if (!m) continue
      const fixed = schema.heard[name],
        said = m[1] ?? m[0]
      const value = typeof fixed === 'string' ? fixed : fixed?.[said.toLowerCase()] || said
      const got = check(type, name, value, today)
      if (got.problem && !got.either && !/year/.test(got.problem)) continue
      // "Does not take members in the fall" is not a fact about the fall.
      const clause = text
        .slice(Math.max(text.lastIndexOf('\n', m.index), text.lastIndexOf('. ', m.index), 0), m.index + m[0].length)
        .replace(said, ' ')
      if (typeof fixed !== 'string' && /\b(?:not|never|no longer|cannot)\b|n[’']t\b/i.test(clause)) continue
      const from = Math.max(text.lastIndexOf('\n', m.index), text.lastIndexOf('. ', m.index) + 1, 0)
      const stop = text.slice(m.index + m[0].length).search(/[.\n]/)
      out[name] = {
        ...got,
        quote: text
          .slice(from, stop < 0 ? undefined : m.index + m[0].length + stop)
          .replace(/\s*https?:\/\/\S*/g, '')
          .trim()
          .slice(0, 300),
      }
    }
    if (type === 'club' && !out['How it selects']) {
      const apply = /\bappl(?:y|ication|ications)\b/i.test(text),
        meet = /\binterviews?\b/i.test(text)
      if (apply && meet) out['How it selects'] = { value: 'Application and interview', quote: '' }
    }
    if (type === 'program') {
      const c =
        text.match(/\b(summer|spring|full[- ]time)(?:[ -](?:week|analyst|internship|program))? (20\d\d)\b/i) ||
        ((x) => x && [x[0], x[2], x[1]])(text.match(/\b(20\d\d) (?:[A-Z][\w&]* ){0,4}?(summer|spring|full[- ]time)/i))
      if (c) {
        const v = term('Cycle', `${c[1]} ${c[2]}`.replace(/full time/i, 'Full-time'))
        if (v) out.Cycle = { value: v, quote: c[0] }
      }
      const names = (k) => Object.keys(schema.places[k]).join('|'),
        uk = new RegExp(`\\b(${names('UK')}|United Kingdom|UK)\\b`).exec(text),
        us = new RegExp(`\\b(${names('US')}|United States|US)\\b`).exec(text)
      if (!uk !== !us) out.Region = { value: uk ? 'UK' : 'US', quote: (uk || us)[0] }
      // "in New York" is where the program is when somebody types a sentence. A whole page names other offices too.
      const city = `(?:${names('US')}|${names('UK')})`,
        there =
          !out.Location &&
          text.length < 300 &&
          new RegExp(
            `(?<!\\b(?:not|based|headquartered) )(?:\\bin |[(–-] ?)(${city}\\b(?:(?:, [A-Z]{2}\\b)?(?:,? (?:and|or) |[,;/] ?)${city}\\b)*)`,
          ).exec(text)
      if (there)
        out.Location = {
          value: [...new Set(there[1].match(new RegExp(city, 'g')))]
            .map((x) => schema.places.US[x] || schema.places.UK[x])
            .join('; '),
          quote: there[0].trim(),
        }
      // Its name says it best. The rest of a page has menus, such as "Insights", and other programs.
      const kind = (x) =>
          /spring week|\binsight (?:week|day|program|series|event)/i.test(x)
            ? 'Spring week or insight'
            : /sophomore/i.test(x)
              ? 'Sophomore program'
              : /summer analyst/i.test(x)
                ? 'Summer analyst'
                : '',
        type = kind(name) || kind(text)
      if (type) out['Program type'] = { value: type, quote: '' }
    }
    return out
  }

  /* A firm nobody has saved yet, when the text starts with its name: "Merritt Lane Capital summer analyst". */
  const PLAIN =
    /^(?:the|a|an|new|we|our|apply|now|hi|hello|please|investment banking|private equity|sales and trading|global markets|early|careers?|jobs?)\b/i
  function unsavedFirm(text) {
    const m = text
      .trim()
      .match(
        /^((?:[A-Z][\w&.'’-]*)(?:\s+(?:[A-Z][\w&.'’-]*|&|and|of)){0,5}?)[\s,:|–-]+(?:(?:20\d\d|[Ss]ummer|[Ss]pring|[Ff]ull[- ][Tt]ime|[Aa]nalyst|[Ii]ntern(?:ship)?|[Pp]rogram|[Ss]ophomore|[Dd]iversity)\b)/,
      )
    return m &&
      !PLAIN.test(m[1]) &&
      !/^(?:summer|spring|sophomore|analyst|intern|diversity|full)\b/i.test(m[1]) &&
      !/\b(?:and|of)$/.test(m[1])
      ? m[1]
      : ''
  }

  /* The program's own name inside a sentence, only when it is written as one: "Jefferies 2028 Summer Analyst program opens now". */
  const NAMED =
    /(?:\b20\d\d )?(?:\b[A-Z][\w&-]*,? (?:and |in |of )?){0,6}\b(?:Analyst|Internship|Intern|Spring Week|Insight (?:Week|Day|Program(?:me)?))\b(?: [Pp]rogram(?:me)?\b)?(?:,? 20\d\d\b)?/
  const nameWithin = (text, firm) =>
    (firm ? text.replace(firm, ' ') : text)
      .replace(/[^\S\n]+/g, ' ')
      .match(NAMED)?.[0]
      .trim() || ''

  /* ---- Interview questions: one, or a whole list with or without answers ---- */
  const ASKS =
    /^(?:walk me through|tell me|explain|describe|pitch|give me|name|what|what's|how|why|when|where|which|who|if|is|are|can|could|do|does|did|would|should|have you|suppose|imagine|say)\b/i
  const guess = (field, text) => (schema.guess?.[field] || []).find(([, p]) => new RegExp(p, 'i').test(text))?.[0] || ''
  function sort(q) {
    const topic = guess('Topic', q) || guess('Topic', q.replace(/[^\w\s]/g, ' ')),
      kind = /\btell me about a time|describe a (?:time|situation)\b/i.test(q)
        ? 'Behavioral'
        : schema.guess?.['Question type']?.[topic] || (topic && topic !== 'Applications' ? 'Technical' : '')
    return { ...(topic && { Topic: topic }), ...(kind && { 'Question type': kind }) }
  }
  function questions(text) {
    const out = [],
      lines = String(text).split(/\r?\n/)
    let head = '',
      now = null,
      inAnswer = false
    for (const raw of lines) {
      const bare = raw.trim()
      if (!bare) {
        if (now?.['Good answer']) now['Good answer'] += '\n'
        continue
      }
      const mark = bare.match(/^(?:(\d{1,3}[.)]|[-*•]|q(?:uestion)?\s*\d*\s*[:.)-])|(a(?:nswer)?\s*[:.)-]))\s*(.*)$/i),
        line = (mark ? mark[3] : bare).trim(),
        isA = !!mark?.[2],
        isQ =
          !isA &&
          (/^q/i.test(mark?.[1] || '') ||
            (/\?["”)]?$/.test(line) && line.length < 400) ||
            (ASKS.test(line) && line.length < 220 && (!!mark || !now || !inAnswer)))
      if (isQ) {
        now = { Question: line }
        out.push(now)
        inAnswer = false
      } else if (now) {
        now['Good answer'] = (now['Good answer'] ? now['Good answer'] + '\n' : '') + line
        inAnswer = true
      } else head += line + '\n'
    }
    return { head, list: out }
  }
  /* What a list says at the top, such as "Harborfield superday", goes on every question in it. */
  function context(text, records) {
    const f = fold(text),
      firm = records
        .filter(
          (r) =>
            r.type === 'firm' &&
            (within(f, fold(titleOf(r))) || (shortName(titleOf(r)).length > 4 && within(f, shortName(titleOf(r))))),
        )
        .sort((a, b) => titleOf(b).length - titleOf(a).length)[0]
    const round =
      schema.lists.Round?.find((w) => within(f, fold(w))) ||
      Object.entries(schema.also.Round || {}).find(([k]) => k.length > 4 && within(f, fold(k)))?.[1]
    return { ...(firm && { Firm: titleOf(firm) }), ...(round && { Round: round }) }
  }
  function readQuestions(text, records, today) {
    const { head, list } = questions(text),
      about = context(head || (list.length === 1 ? text : ''), records)
    // "Asked at Harborfield, first round" after the question is where it was asked, not an answer.
    for (const q of list)
      if (q['Good answer']) {
        const l = q['Good answer'].split('\n'),
          i = l.findIndex((x) => /^(?:asked|heard|from|source|at)\b/i.test(x) && x.length < 120)
        if (i >= 0) {
          Object.assign(q, context(l[i], records))
          l.splice(i, 1)
          q['Good answer'] = tidy(l.join('\n'))
        }
      }
    const rows = list.slice(0, 200).map((q) => {
      const sorted = sort(q.Question),
        given = { ...sorted, ...about, ...q }
      return { given, source: '', guessed: Object.keys(sorted) }
    })
    if (rows.length === 1)
      return {
        kind: 'text',
        type: 'question',
        source: '',
        facts: Object.fromEntries(
          Object.entries(rows[0].given)
            .filter(([, v]) => v)
            .map(([k, v]) => [k, { value: v, quote: '' }]),
        ),
        guessed: rows[0].guessed,
      }
    const map = T.question.fields
      .map((f) => f.name)
      .filter((n) => rows.some((r) => r.given[n]) || ['Question', 'Good answer', 'Topic'].includes(n))
    return {
      kind: 'rows',
      type: 'question',
      map,
      left: [],
      more: Math.max(0, list.length - 200),
      rows: rows.map((r) => judgeRow('question', r, records, today)),
    }
  }
  const isQuestions = (text) => {
    const lines = text
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean),
      { head, list } = questions(text)
    return (
      list.length > 0 &&
      head.split('\n').filter(Boolean).length <= 2 &&
      (list.length > 1 ||
        (/\?["”)]?$/.test(list[0].Question) && ASKS.test(list[0].Question)) ||
        /^q(?:uestion)?\s*[:.)-]/i.test(lines[0]) ||
        /^(?:walk me through|tell me about|explain|describe|pitch me)\b/i.test(list[0].Question))
    )
  }

  /* ---- Prep material ---- */
  const FILES = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|md|key|pages|numbers)$/i,
    VIDEO = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|loom\.com)$/
  const nameIn = (url) => {
    try {
      return VIDEO.test(host(url))
        ? ''
        : decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '')
            .replace(FILES, '')
            .replace(/[-_+]+/g, ' ')
            .trim()
            .replace(/^./, (c) => c.toUpperCase())
    } catch {
      return ''
    }
  }
  const kindOf = (text, url) =>
    VIDEO.test(host(url))
      ? 'Video'
      : /\btemplate\b/i.test(text)
        ? 'Template'
        : /\b(practice|worksheet|exercises|problem set)\b/i.test(text)
          ? 'Practice set'
          : /\b(guide|cheat ?sheet|primer|handbook|how to)\b/i.test(text)
            ? 'Guide'
            : /\barticle|blog\b/i.test(text)
              ? 'Article'
              : url && /\.(pdf|docx?|xlsx?|pptx?)$/i.test(url.split(/[?#]/)[0])
                ? 'File'
                : ''
  function readMaterial(text, url, records) {
    const lines = text
        .replace(URLS, ' ')
        .split(/\r?\n/)
        .map((x) => x.trim().replace(/[\s:,–-]+$/, ''))
        .filter(Boolean),
      title = lines[0] && lines[0].length <= 140 ? lines.shift() : nameIn(url || '')
    const all = text + ' ' + nameIn(url || ''),
      topic = guess('Topic', all),
      kind = kindOf(all, url || ''),
      rest = lines.join('\n')
    const out = {
      Title: title,
      Kind: kind,
      Link: url || '',
      'What it covers': rest,
      Topic: topic,
      ...context(text, records),
    }
    return Object.fromEntries(
      Object.entries(out)
        .filter(([, v]) => v)
        .map(([k, v]) => [k, { value: v, quote: '' }]),
    )
  }
  /* A file someone drops becomes material, named after the file. */
  const fileRow = (name, records, today) => {
    const title = name
        .replace(FILES, '')
        .replace(/[-_]+/g, ' ')
        .trim()
        .replace(/^./, (c) => c.toUpperCase()),
      topic = guess('Topic', title)
    return judgeRow(
      'material',
      {
        given: {
          Title: title,
          Kind: kindOf(title, '') || 'File',
          File: name,
          ...(topic && { Topic: topic }),
          ...context(title, records),
        },
        source: '',
      },
      records,
      today,
    )
  }
  const JOBISH =
    /\b(jobs?|careers?|apply|requisition|posting|internship|analyst|program(?:me)?s?|students?|campus|opportunit\w+|recruit\w*)\b/i

  const URLS = /\bhttps?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g
  /* Whatever someone pastes or types into the one box. Nothing here is saved: it fills a form that a person checks. */
  function read(text, records, today, owner) {
    // owner: whose website the text came from, when that is known
    const t = String(text).trim()
    if (!t) return { kind: 'empty' }
    if (/^\S+$/.test(t) && /^(https?:\/\/|www\.|[\w-]+(\.[\w-]+)+\/)/i.test(t)) {
      const l = readLink(t)
      if (l.problem) return { kind: 'bad link', problem: l.problem }
      const key = linkKey(l.value),
        saved = records.find((r) =>
          ['Application link', 'Website', 'Early careers page', 'Career office page', 'Link'].some(
            (h) => r.values[h] && linkKey(r.values[h]) === key,
          ),
        )
      if (saved) return { kind: 'link', url: l.value, record: saved }
      const owner = ownerOfLink(l.value, records),
        plain = decodeURIComponent(l.value.replace(/%(?![0-9a-f]{2})/gi, '')).replace(/[-_/.?=&]+/g, ' ')
      if (
        kindOf('', l.value) ||
        (!owner && !JOBISH.test(plain)) ||
        /\b(guide|template|cheat ?sheet|primer|worksheet|handbook)\b/i.test(plain)
      )
        return { kind: 'text', type: 'material', source: '', facts: readMaterial(l.value, l.value, records) }
      return { kind: 'link', url: l.value, owner, type: owner?.type === 'school' ? 'club' : 'program' }
    }
    const lines = t.split(/\r?\n/).filter((x) => x.trim())
    if (
      lines.length > 1 &&
      (lines.filter((x) => x.includes('\t')).length === lines.length || header(cells(lines[0], ','), 2))
    ) {
      const rows = readRows(t, records, today)
      if (rows) return rows
    }
    if (isQuestions(t) && !/\bhttps?:\/\//.test(t.split('\n')[0])) return readQuestions(t, records, today)
    const url = (t.match(URLS) || [])[0],
      source = url && readLink(url),
      f = fold(t.replace(URLS, ' '))
    const named = (type) =>
      records
        .filter(
          (r) =>
            r.type === type &&
            (within(f, fold(titleOf(r))) ||
              ((type === 'firm' || type === 'school') &&
                shortName(titleOf(r)).length > 4 &&
                within(f, shortName(titleOf(r))))),
        )
        .sort((a, b) => titleOf(b).length - titleOf(a).length)[0]
    const club = named('club'),
      firm =
        owner?.type === 'firm'
          ? owner
          : named('firm') ||
            (url &&
              ownerOfLink(
                url,
                records.filter((r) => r.type === 'firm'),
              )),
      school = named('school')
    const base = { kind: 'text', source: source?.value || '', badSource: source?.problem || '' }
    const programish =
      /\b(analyst|intern|internship|summer 20|20\d\d summer|spring week|insight|full[- ]time|program|role|posting)\b/i.test(
        t,
      )
    const about = t.replace(URLS, ' ')
    if (
      (!club &&
        /\b(guide|template|cheat ?sheet|primer|worksheet|handbook|practice (?:set|questions|test)|flash ?cards|study plan)\b/i.test(
          about.split('\n')[0],
        )) ||
      (url && !club && !firm && !school && (kindOf(about, url) || !JOBISH.test(t)))
    )
      return { ...base, source: '', type: 'material', facts: readMaterial(t, source?.value, records) }
    if (club) return { ...base, type: 'club', record: club, facts: facts('club', t, today) }
    if ((firm && programish) || (!firm && !school && /summer analyst|internship/i.test(t))) {
      const line = lines.find(
        (x) =>
          x.length < 200 &&
          !/^https?:/.test(x) &&
          /\b(analyst|intern|internship|spring week|insight|program)\b/i.test(x) &&
          lines.length > 1,
      )
      const got = facts('program', t, today, line)
      if (line) {
        // A page's title often goes on with the site's name: "2028 Summer Analyst Program | Careers".
        const name = (
          line
            .split(/\s*[|•·]\s*/)
            .find((x) => /\b(analyst|intern|internship|spring week|insight|program)\b/i.test(x)) || line
        )
          .replace(new RegExp(firm ? titleOf(firm).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '$^', 'i'), '')
          .replace(/^[\s,:|–-]+|[\s,:|–-]+$/g, '')
        got['Program name'] = { value: name, quote: line }
      }
      const linked =
        source?.value &&
        records.find(
          (r) =>
            r.type === 'program' &&
            r.values['Application link'] &&
            linkKey(r.values['Application link']) === linkKey(source.value),
        )
      if (linked) return { ...base, type: 'program', record: linked, facts: got }
      const mine = firm ? records.filter((r) => r.type === 'program' && r.values.Firm === titleOf(firm)) : []
      const inCycle = mine.filter((r) => !got.Cycle || r.values.Cycle === got.Cycle.value)
      // A posting has its own title, so it has to agree both ways. A firm runs many programs with near names.
      const wanted = got['Program name']?.value || t,
        has = tokens(wanted),
        scored = inCycle
          .map((r) => {
            const w = tokens(titleOf(r)),
              both = [...w].filter((x) => has.has(x)).length
            return [both / (line ? Math.max(w.size, has.size) : w.size), r]
          })
          .sort((a, b) => b[0] - a[0])
      const clear =
        scored[0] && scored[0][0] >= 0.75 && (!scored[1] || scored[1][0] < scored[0][0])
          ? scored[0][1]
          : got.Cycle && inCycle.length === 1 && !line
            ? inCycle[0]
            : null
      if (clear) return { ...base, type: 'program', record: clear, facts: got }
      const unsaved = firm ? '' : unsavedFirm(t),
        called = line ? '' : nameWithin(t.replace(URLS, ' '), firm ? titleOf(firm) : unsaved)
      if (called) got['Program name'] = { value: called, quote: '' }
      return {
        ...base,
        type: 'program',
        owner: firm,
        ...(!firm && { unsaved }),
        facts: got,
        maybe: line ? [] : inCycle.slice(0, 5),
      }
    }
    const called =
      t.match(/(?:called|named) ["“]?([A-Z][\w&' -]+?)["”]?(?:[.,;]|$| (?:takes|at|that|which|and)\b)/) ||
      t.match(/\b((?:[A-Z][\w&']+ ){1,5}(?:Club|Society|Fund|Group|Association))\b/)
    if (school && called)
      return {
        ...base,
        type: 'club',
        owner: school,
        facts: { Club: { value: called[1].trim(), quote: '' }, ...facts('club', t, today) },
      }
    if (firm) return { ...base, type: 'firm', record: firm, facts: facts('firm', t, today) }
    if (school) return { ...base, type: 'school', record: school, facts: facts('school', t, today) }
    return { ...base, matches: search(t, records) }
  }

  /* ---- Rows from a spreadsheet ---- */
  function cells(line, by) {
    if (by === '\t') return line.split('\t').map((x) => x.trim())
    const out = []
    let x = '',
      q = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (q) {
        if (c === '"' && line[i + 1] === '"') {
          x += '"'
          i++
        } else if (c === '"') q = false
        else x += c
      } else if (c === '"') q = true
      else if (c === by) {
        out.push(x.trim())
        x = ''
      } else x += c
    }
    return [...out, x.trim()]
  }
  const known = (type, head) =>
    T[type].fields.find((f) => [f.name, label(f), ...(f.also || [])].some((n) => fold(n) === fold(head)))
  function header(heads, least) {
    const best = Object.keys(T)
      .map((type) => {
        const hit = heads.map((h) => known(type, h)).filter(Boolean),
          has = (n) => hit.some((f) => f.name === n)
        return [
          new Set(hit).size + (has(T[type].title) ? 2 : 0) + (T[type].parent && has(T[type].parent) ? 1 : 0),
          type,
        ]
      })
      .sort((a, b) => b[0] - a[0])[0]
    return best[0] >= least + 1 ? best[1] : ''
  }
  const ROWS = 2000 // rows of a sheet read at once. The page says so when there are more
  function readRows(text, records, today) {
    const lines = text.split(/\r?\n/).filter((x) => x.trim()),
      by = lines[0].includes('\t') ? '\t' : ','
    const heads = cells(lines[0], by),
      type = header(heads, 1)
    if (!type)
      return by === '\t' ? { kind: 'rows', problem: 'Include the row of headings, so each column is clear.' } : null
    const used = new Set(),
      map = heads.map((h) => {
        const f = known(type, h)
        if (!f || used.has(f.name)) return null
        used.add(f.name)
        return f.name
      })
    const source = heads.findIndex((h) => fold(h) === 'source')
    const rows = lines.slice(1, ROWS + 1).map((l) => {
      const c = cells(l, by),
        given = {}
      map.forEach((n, i) => {
        if (n && c[i]) given[n] = c[i].replace(/^'(?=[=+\-@])/, '') // put there by a download, so that no sheet takes it for a formula
      })
      return { given, source: source < 0 ? '' : c[source] || '' }
    })
    return {
      kind: 'rows',
      type,
      map: [...used],
      left: heads.filter((h, i) => !map[i] && i !== source && h),
      more: Math.max(0, lines.length - 1 - ROWS),
      sheet: true, // the rest needs the line of headings again
      rows: rows.map((r) => judgeRow(type, r, records, today)),
    }
  }
  const flat = (v) => (v || '').replace(/\s+/g, ' ').trim()
  /* One row is new, or changes something that is saved, or says nothing new, or needs a fix first. */
  function judgeRow(type, row, records, today) {
    const t = T[type],
      values = {},
      problems = {}
    for (const f of t.fields) {
      const c = check(type, f.name, row.given[f.name], today)
      if (c.value) values[f.name] = c.value
      if (c.problem) problems[f.name] = c.problem
    }
    for (const f of t.fields)
      if (f.kind === 'ref' && values[f.name]) {
        const p = refRecord(f, values[f.name], records)
        if (p) values[f.name] = refValue(p)
        else if (!f.open) problems[f.name] = `“${values[f.name]}” is not saved yet. Add it first.`
      }
    if (!Object.keys(problems).length && lacks(type, values)) problems[t.needsOneOf[0]] = lacks(type, values)
    const s = row.source ? readLink(row.source) : { value: values[t.link] || '' }
    if (s.problem) problems.Source = s.problem
    const same = twin(type, values, records),
      record = same?.sure ? same.record : null
    // A list of questions fills blanks in saved ones. It never replaces an answer somebody wrote.
    // A row that matches a saved record only has to have the fields it changes.
    if (record) for (const n in problems) if (!row.given[n]) delete problems[n]
    const changes = record
      ? Object.keys(values).filter(
          (n) =>
            !fieldOf(type, n).fixed &&
            n !== t.title &&
            !(row.guessed || []).includes(n) &&
            (needsSource(type) || !record.values[n]) &&
            !equal(type, n, values[n], record.values[n]) &&
            flat(values[n]) !== flat(record.values[n]), // a sheet has each value on one line, and saying it that way changes nothing
        )
      : []
    const state = Object.keys(problems).length ? 'fix' : !record ? 'new' : changes.length ? 'change' : 'same'
    return {
      given: row.given,
      source: s.value || row.source || '',
      values,
      problems,
      record,
      changes,
      state,
      near: same && !same.sure ? same.record : null,
    }
  }

  /* ---- Additions: made from a form, carried as text, decided by a person ---- */
  let n = 0
  const newId = () => Date.now().toString(36) + (n++).toString(36) + Math.random().toString(36).slice(2, 6)
  /* The words around a fact can hold an address or a name, which the server refuses. The fact is then saved without them. */
  const quoted = (q) => (q && !person(q) ? q : '')
  /* What a form adds up to. One item for each changed cell, or one for a whole new record. */
  function items(form, records, by, at) {
    const base = { by, at, source: form.source || '', note: form.note || '' },
      group = newId()
    const out = []
    if (form.parent)
      out.push({
        ...base,
        id: newId(),
        group,
        kind: 'new',
        type: form.parent.type,
        values: form.parent.values,
        source: form.parent.source || base.source,
      })
    if (form.record) {
      const r = records.find((x) => x.id === form.record)
      for (const [name, value] of Object.entries(form.values))
        if (!equal(r.type, name, value, r.values[name]))
          out.push({
            ...base,
            id: newId(),
            group,
            kind: 'change',
            type: r.type,
            record: r.id,
            label: nameOf(r),
            field: name,
            old: r.values[name] || '',
            value,
            quote: quoted(form.quotes?.[name]),
          })
    } else
      out.push({
        ...base,
        id: newId(),
        group,
        kind: 'new',
        type: form.type,
        values: form.values,
        ...(form.parent && { needs: out[0].id }),
      })
    return out
  }
  const cellKey = (x) =>
    x.kind === 'change'
      ? `${x.record}|${x.field}`
      : `new|${x.type}|${T[x.type].same.map((f) => fold(x.values[f])).join('|')}`
  const sameThing = (a, b) => cellKey(a) === cellKey(b) && (a.kind === 'new' || a.value === b.value)
  /* Two people who say the same thing count once, and both are named. */
  function join(queue, more) {
    let added = 0,
      known = 0
    const became = {}
    for (const x of more) {
      const old =
        queue.find((q) => q.id === x.id) || queue.find((q) => ['open', 'approved'].includes(q.state) && sameThing(q, x))
      if (old) {
        became[x.id] = old.id
        if (old.id !== x.id && !old.by.split(', ').includes(x.by)) old.by += ', ' + x.by
        known++
        continue
      }
      queue.push({ ...x, ...(x.needs && { needs: became[x.needs] || x.needs }), state: 'open' })
      added++
    }
    return { added, known }
  }
  /* What a reviewer should know before saying yes. */
  function concerns(x, queue, records, today) {
    const out = []
    if (!x.source && needsSource(x.type)) out.push({ text: 'No public page backs this up yet.' })
    if (x.kind === 'change') {
      const r = records.find((y) => y.id === x.record)
      if (!r) out.push({ stop: true, text: 'That record is not in the workbooks.' })
      else if ((r.values[x.field] || '') === x.value)
        out.push({ stop: true, done: true, text: 'This is already saved.' })
      else if ((r.values[x.field] || '') !== x.old)
        out.push({ text: `The saved value changed after this was written. It is now ${r.values[x.field] || 'blank'}.` })
      const other = queue.filter(
        (y) =>
          y.id !== x.id && ['open', 'approved'].includes(y.state) && y.kind === 'change' && cellKey(y) === cellKey(x),
      )
      if (other.length)
        out.push({
          text: `Someone else says ${other.map((y) => (fieldOf(y.type, y.field).kind === 'date' ? say(y.value) : y.value)).join(' or ')}.`,
          clash: true,
        })
      const c = check(x.type, x.field, x.value, today)
      if (c.problem) out.push({ stop: true, text: c.problem })
      else if (c.warn) out.push({ text: c.warn })
    } else {
      const same = twin(x.type, x.values, records)
      if (same)
        out.push({
          stop: same.sure,
          text: `${same.sure ? 'Already saved' : 'This may already be saved'}: ${nameOf(same.record)}. ${same.why}`,
          record: same.record.id,
        })
      const t = T[x.type],
        parent = t.parent && fieldOf(x.type, t.parent)
      if (parent && !records.some((r) => r.type === parent.to && titleOf(r) === x.values[t.parent])) {
        const up = queue.find((q) => q.id === x.needs && ['open', 'approved'].includes(q.state))
        if (up?.state !== 'approved')
          out.push({ stop: true, text: up ? `Approve ${titleOf(up)} first.` : `${x.values[t.parent]} is not saved.` })
      }
      if (lacks(x.type, x.values)) out.push({ stop: true, text: lacks(x.type, x.values) })
      for (const f of t.fields) {
        const c = check(x.type, f.name, x.values[f.name], today)
        if (c.problem) out.push({ stop: true, text: `${label(f)}: ${c.problem}` })
        else if (c.warn) out.push({ text: `${label(f)}: ${c.warn}` })
      }
    }
    return out
  }
  const nextId = (type, records) => {
    const t = T[type]
    return (
      t.prefix +
      String(
        Math.max(0, ...records.filter((r) => r.type === type).map((r) => +r.id.slice(t.prefix.length))) + 1,
      ).padStart(t.digits, '0')
    )
  }

  /* A message people can read, with the same additions packed underneath. A cut-off or edited copy is refused. */
  const MARK = /WSP1\.([\w-]+)\.([0-9a-f]{8})/g
  function crc(bytes) {
    let c = ~0
    for (const b of bytes) {
      c ^= b
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
    }
    return (~c >>> 0).toString(16).padStart(8, '0')
  }
  const pipe = async (bytes, stream) =>
    new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer())
  const line = (x) =>
    x.kind === 'new'
      ? `New ${T[x.type].one}: ${nameOf({ type: x.type, values: x.values })}`
      : `${x.label}. ${x.field}: ${x.value} (was ${x.old || 'blank'})`
  async function pack(list) {
    const keep = list.map(
      ({ id, group, kind, type, record, label, field, old, value, values, source, note, quote, by, at, needs }) => ({
        id,
        group,
        kind,
        type,
        record,
        label,
        field,
        old,
        value,
        values,
        source,
        note: note || undefined,
        quote: quote || undefined,
        by,
        at,
        needs,
      }),
    )
    const bytes = await pipe(new TextEncoder().encode(JSON.stringify(keep)), new CompressionStream('deflate-raw'))
    const code = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
    return `WSP1.${code}.${crc(bytes)}`
  }
  async function messages(list, most = 3500) {
    const by = [...new Set(list.map((x) => x.by))].join(', ')
    const whole = async (part) => {
      const shown = part.slice(0, 8).map((x) => '- ' + line(x))
      if (part.length > 8) shown.push(`- and ${part.length - 8} more`)
      return `${part.length} ${part.length === 1 ? 'addition' : 'additions'} for Wall Street Prep Recruiting from ${by}\n${shown.join('\n')}\n\nTo bring in: copy this whole message, open Updates, paste.\n${await pack(part)}`
    }
    const text = await whole(list)
    if (text.length <= most || list.length < 2) return [text]
    // A new firm and its program stay in one message.
    const groups = Object.values(list.reduce((o, x) => ((o[x.group] ||= []).push(x), o), {}))
    if (groups.length < 2) return [text]
    const half = Math.ceil(groups.length / 2)
    return [
      ...(await messages(groups.slice(0, half).flat(), most)),
      ...(await messages(groups.slice(half).flat(), most)),
    ]
  }
  async function unpack(text) {
    const found = [...String(text).matchAll(MARK)]
    if (!found.length)
      return {
        problem: /WSP1\./.test(text)
          ? 'Part of the message is missing. Copy all of it, down to the last character.'
          : 'There are no additions in that text. Copy the whole message, including the long line at the end.',
      }
    const out = []
    for (const [, code, sum] of found) {
      try {
        const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
        if (crc(bytes) !== sum) throw 0
        const list = JSON.parse(new TextDecoder().decode(await pipe(bytes, new DecompressionStream('deflate-raw'))))
        for (const x of list)
          if (sound(x)) out.push(x)
          else throw 0
      } catch {
        return { problem: 'The message was changed or cut on the way. Ask for it again.' }
      }
    }
    return { items: out }
  }
  const text = (x, most = 600) => typeof x === 'string' && x.length <= most
  /* What arrives from outside is only ever this shape. Anything else is refused. */
  function sound(x) {
    if (
      !x ||
      !text(x.id, 40) ||
      !/^[\w-]+$/.test(x.id) ||
      !Object.hasOwn(T, x.type) ||
      !text(x.by, 40) ||
      !text(x.at, 40) ||
      !text(x.source, 2000) ||
      !(x.note === undefined || text(x.note)) ||
      !(x.needs === undefined || text(x.needs, 40))
    )
      return false
    if (x.source && readLink(x.source).problem) return false
    if (x.kind === 'change')
      return (
        text(x.record, 20) &&
        text(x.label) &&
        !!fieldOf(x.type, x.field) &&
        !fieldOf(x.type, x.field).fixed &&
        text(x.old, 10000) &&
        text(x.value, 10000)
      )
    return (
      x.kind === 'new' &&
      !!x.values &&
      typeof x.values === 'object' &&
      Object.entries(x.values).every(([k, v]) => fieldOf(x.type, k) && text(v, 10000))
    )
  }

  /* A page's title without the site's name at the end. */
  function pageTitle(title, url) {
    const site = fold(host(url)).replace(/ /g, '')
    let t = String(title || '').trim(),
      m
    while (
      (m = t.match(/^(.+)\s+[|•·–—-]\s+(.+?)$/)) &&
      ((last) => last.length > 3 && site.includes(last))(fold(m[2]).replace(/ /g, ''))
    )
      t = m[1]
    return t
  }
  /* A program is over once its deadline is past, whatever its status still says. */
  const over = (r, today) =>
    r.type === 'program' &&
    r.values.Status === 'Opened' &&
    /^\d{4}-/.test(r.values.Deadline || '') &&
    r.values.Deadline < today

  return {
    pageTitle,
    over,
    schema,
    T,
    fold,
    fieldOf,
    label,
    tidy,
    refValue,
    refRecord,
    needsSource,
    lacks,
    readQuestions,
    readMaterial,
    fileRow,
    readRows,
    shortName,
    check,
    person,
    readDate,
    readLink,
    linkKey,
    equal,
    host,
    say,
    days,
    titleOf,
    nameOf,
    twin,
    clubKey,
    worksOut,
    worked,
    many,
    lastOpened,
    sponsors,
    programKind,
    kindsOf,
    sideOf,
    seasons,
    linkKind,
    openPostings,
    proof,
    groupOf,
    groupsOf,
    typesOf,
    typesFor,
    parts,
    rank,
    season,
    search,
    ownerOfLink,
    facts,
    read,
    judgeRow,
    items,
    cellKey,
    join,
    concerns,
    nextId,
    line,
    messages,
    pack,
    unpack,
    sound,
  }
})(SCHEMA)
