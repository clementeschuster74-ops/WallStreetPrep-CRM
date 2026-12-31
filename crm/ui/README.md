# The CRM's screens

Plain HTML, CSS and JavaScript. No framework and no build step. The server serves this folder as `crm/ui/`, and
`schema.json` is one level up, at `crm/schema.json`. `preview.html` is the whole thing in one file on invented
records. `python3 crm/ui/build.py` makes it; it is not in git.

| Where                                | What                                                                                                                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema.json`                        | Every kind of record, its fields, lists, columns, filters and ready-made views. The one file to change for new fields                                                                                    |
| `js/kit.js`                          | Safe markup, drawing without losing the cursor, dates, icons                                                                                                                                             |
| `js/rules.js`                        | What a good value is, and what a pasted text is about. No screen code. `crm/engine/intake.py` repeats the checks                                                                                         |
| `js/query.js`                        | One way to filter and sort, shared by lists, saved views and Ask: what a filter's value means, and the cities in a place                                                                                 |
| `js/groups.js`                       | How a list splits into groups, and which tint each value has                                                                                                                                             |
| `js/shape.js`                        | What a page shows while its records load: its own outline from the last time, with gray bars in place of every record's words. Only widths are kept in the browser, never the words |
| `js/data.js`                         | Every call to the server. Nothing else in here talks to it                                                                                                                                               |
| `js/app.js`                          | The frame: addresses, clicks, keys, menus, messages, undo                                                                                                                                                |
| `js/form.js`                         | The boxes for each kind of field, shared by Add, editing and Fill in blanks                                                                                                                              |
| `js/screens/`                        | One file for each screen                                                                                                                                                                                 |
| `css/app.css`                        | The one set of values, at the top, then the shared pieces                                                                                                                                                |
| `css/ask.css`                        | The assistant's page, its menu of past chats and its panel, made from those values                                                                                                                       |
| `js/composer.js`, `css/composer.css` | The bar to write a question in, on the assistant's page and in its panel, and how an answer moves while it is on its way. Adapted from DeepSeek Harness (MIT): the notice at the top of both files stays |
| `js/motion.js`, `css/motion.css`     | How things arrive, leave and change, one part for each area of the app                                                                                                                                   |
| `team/`                              | The read-only team copy, made to open in steps: see below                                                                                                                                                |
| `preview/`                           | Only for `preview.html`: invented records, a stand-in server and a stand-in for Codex                                                                                                                    |
| `tests/`                             | See below                                                                                                                                                                                                |

## How it stays consistent

Every size, corner and color is a value at the top of `css/app.css`. Nothing else sets its own, and
`tests/check-design.cjs` fails when a screen does.

| Value                                                        | What it is for                                                                                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `--r` 6px, `--R` 12px                                        | Corners: controls and tags, then panels. `--R-bar` is for the bar to write a question in and `--R-menu` for its menus, and nothing else |
| `--h` 32px (44px on touch), `--bar` 52px, `--row` 40px       | Height of every control, of the bar at the top of a screen, and of a row of a table                                                     |
| `--t` 13px, `--t-read` 15px, `--t-big` 20px, `--t-s` 11px    | Type: the app, text to read, one headline, the small print of the menu                                                                  |
| `--ink`, `--strong`, `--muted`, `--line`, `--page`, `--soft` | Text, lines and surfaces, light and dark together                                                                                       |
| `--brand`                                                    | The one main button on a screen, links and what is chosen                                                                               |
| `--c0` to `--c9`, `--b0` to `--b9`                           | Ten tints, for tags and for the icon of each kind of record. Never for a control                                                        |

Shared pieces, so that a new screen looks like the others:

| Piece                                                                   | What it draws                                                                                        |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `App.head({mark, title, after, acts})`                                  | The bar at the top: name on the left, actions on the right. Ask is not among them: it is in the menu |
| `App.place(name)`, `App.tabs(label, list)`                              | The bar of a screen from its line in `PLACES`, and the tabs under it                                 |
| `App.grid(type, rows, by)`                                              | A table of records, with groups and colored tags                                                     |
| `App.mark(record)`, `App.tile(type)`                                    | A firm's logo or first letter, and a kind's colored icon                                             |
| `App.star(record)`                                                      | The shortlist star, always first in its row                                                          |
| `App.offers.push(...)`                                                  | An action people can find by name in Search. Every new action belongs here                           |
| `.btn`, `.btn.main`, `.btn.quiet`, `.iconbtn`, `.seg`, `.pill`, `.tabs` | The only buttons, switches, tags and tabs                                                            |

## A list

Three rows stand over the records, each of one height:

1. The page's bar: name, how many, the seasons, a search box, the layout, a "⋯" menu to import, copy and download, and
   Add.
2. `.viewbar`: the ready-made and saved views as tabs, then Group and Display, which holds the order and the columns.
3. `.filterbar`: a button for each common filter, then More, and "Clear all" while something is filtered.

The buttons come from `filters` of a kind in `schema.json`. The first six have a button of their own, with the ID `ff-`
and the field's name (`ff-visa-sponsorship`), and the others are under More (`f-more`), which can also take a list
described in words. So put the filters people use most first. The season has its place beside the name and is not
counted. In a narrow window only More stays, and it holds them all. A button keeps its width: the number of choices in
use takes the place of its arrow.

A filter shows how many records each choice would leave, with a box to find one when there are more than eight.
An event of several schools is one row. Each school's own record stays, and `Query.reach` joins those with the same firm, day, start and nearly the
same name. Its University cell says "Open" when "Who may attend" is "Students at any college", and "Multiple" otherwise, with how many schools. It opens
to the schools that list it, or to those named in "Colleges". Grouped by University, each school's record shows under its school.

Everything goes through `js/query.js`:

- **A choice**: any of the ones ticked. `''` is blank and `'any'` is filled in.
- **A firm or university**: its name, however it was typed in the record.
- **A place** (`Location` and `HQ`): each of its cities, written one way. "New York" and "New York, NY" are one, and
  "Boston, MA; Chicago, IL" is found under both.
- **A date**: one span at a time. `'next 14 days'` or `'last 14 days'`, or the days in From and To, kept as
  `'2027-01-01..2027-01-31'`. Either end can be left out.

## A record

Beside a list a record opens in the panel, with its parts under Details, Related, Sources and Activity. On a page of its own it
fits one screen: what it is on top, its details, the next steps beside them, and what belongs to it in one card with
tabs, which scrolls inside. A narrower or lower window scrolls the page instead.

The main button opens the page where one applies. `Rules.linkKind` tells a posting from a page about the program and from a
careers page, and the button says which of the three it opens. A firm's button opens its best open posting
(`Rules.openPostings`: US, internship, newest season, investment banking, soonest deadline), and all of them are listed under
it. `lead` in `schema.json` is what people look for first: those fields come first, and the first three of a program show even
when nobody knows them.

**Sources** follows each fact back. `Rules.proof` says whether it was quoted from a page, taken from one, typed in by a person or
worked out, and gives what a worked-out one rests on, each with its own source, down to a page. The mark after a value opens
it there. A fact without a page says so.

The pencil of a value opens the same editor everywhere: a small box over the page, under that value. A value says where
it came from only when that is not where most of the record came from; that is said once, under the details.

## Ask's page

The bar to write in is always at the bottom, and answers fill the room above it. A new chat starts with a greeting and
four question cards (`.opening`), each worked out from the records, so they can be answered without the assistant too. Under
them stand three things only the assistant can do (`bigger`), while it is there.

At the top right are New chat (`.newchat`), where every page has its main action, and Past chats (`.talkbar`), which opens the earlier ones (`.chats`): a menu over the
page with a search box, where a chat can also be renamed or deleted. Escape or a click beside it closes it.

Ask is in the menu, not in the bar of other pages. The key A opens the assistant beside the page, and so does
"Ask about this" under a record in the panel. With no room beside the page, it opens on its own page.

A chat stays the same from page to page and after a reload (`A.on` in `js/screens/ask.js`). Only New chat, the panel's X or
opening a past chat changes it, and the whole chat goes along with each question, up to `HISTORY` in `engine/ask.py`.

## Lists

A few keys in `schema.json` shape a kind's list:

- `each`: one row for each firm, which opens to its programs, and `listed`, the columns such a list begins with.
- `bunch`: several filters in one menu, such as Type of school.
- `split`: the switch before the filters, which parts a kind over everything else: programs and interviews by whose recruiting
  it is, schools by country. `now` is the part a list starts with, `season` the season another part is at, and `room` how many
  filter buttons the switch takes the place of. `sides` says which regions are the US and Canada and which are Europe, and
  `short` gives the names on the buttons. Clear all keeps the part. Where the parts stand together, what is not of the US and
  Canada carries a tag (`sideTag` in `app.js`).
- `shared` and `latest`: what makes several records one row, and which related records come first.
- `family` and `tab`: kinds that share one place in the menu, and the name of each one's tab. `mark`: whose logo a row shows.
- `open` on a field: it may name a firm that has no record here. `roomy`: long facts take the whole width of the panel.

The field a list is grouped by has no column of its own: the heading says it.

## Nothing moves

A thing on the screen moves only when the person moved it. `tests/check-still.cjs` measures every heading, tab, button and
column before and after each action, and fails on a shift of a pixel. What keeps it so:

- A column's width comes from its field, never from what is in it: `widthOf` in `js/screens/list.js`, `COLS` in the tracker.
- A row of a table holds one line, and a mark such as `App.lock` sits at the end of it, not under it. `App.fit(text)`
  ends a longer text where the room ends and shows the rest on hover; `App.several(text)` turns a long list of places
  into the first one and "and 5 more".
- The bar, the views and the filters each have one height and never wrap.
- An open record and the assistant lie over the page, on every screen. Messages float. Neither pushes anything.
- A new question goes to the top of the conversation and stays there while its answer fills in below. The page never follows
  the words down by itself; the arrow beside Send does.
- The bar keeps every button in its place. Its menus lie over the page and keep the height they opened with.
- What the job boards bring waits behind "Show them" in the menu until the person asks for it or goes to another screen.
- Going back returns to the same row. An open record is a step of its own, so Back closes it first (`App.openPeek`).
- A group counts every row it has, drawn or not, and "Show 200 more" only adds rows after the last (`laid` in
  `js/screens/list.js`).
- A changed row stays where it is until the list is sorted, filtered or opened again. `App.was(record)` gives the record as it
  was when the list was laid out; use it for whatever sorts or groups a table.
- The pencil of a cell has room of its own at the end of it, so it covers no text when it shows.
- A button that comes and goes keeps its place while it is away, as the arrow beside Send does, or comes last in its
  row, as "Clear all" does.

Text, icons, buttons and tags never lie over each other; `tests/overlap.js` finds it. `tests/check-text.cjs` fills every kind of record with the longest values there are.

Home is a welcome, what to add, and cards of one size. Each card is an entry in `CARDS` in `js/screens/home.js`: its rows, its
lines, where the rest is, and what it says when it is empty. A card shows five lines at most, one for each firm. No charts.

Whatever has a heading folds: `App.foldHead(id, face)` draws the heading, `App.isShut(id)` says whether it is folded,
and `App.foldAll()` is the button for all of them; in a list it is in the Group menu. What a person folds stays folded
in their browser.

The menu on the left copies the original Wall Street Prep Recruiting: 224px wide, or 68px with the icons alone
(`body.folded`). The icons stand in the same places either way, so changing the width moves none of them, and a heading
becomes a line. A name shows when its icon is pointed at. The round logo at the top is then the button that widens the
menu. Every page in it has an icon of its own (`icon` in `schema.json`, drawn in `js/kit.js`). In a low window the
middle scrolls. Adding has no button there: lists and Home have their own, and so does the bar at the bottom of a phone.
The key N adds from anywhere.

The evidence log (`#evidence`) is not in the menu. Its page still works for whoever has the address.

Looks of a list (List, Tracker, Timeline, Compare seasons, Board, Calendar, Practice) are chosen in `looksOf` in `js/screens/list.js`.
The tracker has what decides whether and when to apply, and must fit the window. Its columns are the lines of `COLS` in `js/screens/tracker.js`; a column nobody has filled in stays hidden. Its
order comes from `Rules.season`. In the Tracker a firm's American program speaks for it. It shows the kind whose tab is
open, so full-time jobs are never among the internships there either. Compare seasons (`js/screens/compare.js`) puts the last three summers side by side, or the full-time
years: when each opened and closed, and how many days the newest moved against the one before. `Rules.seasons` picks the dates: a bank's
investment banking program speaks for it, and what opens after the June before a summer is a late extra and is left out.

Firms stand by how much they matter to students: banks first (bulge bracket, elite boutique, middle market, merchant), then private equity with growth equity,
venture capital, private credit, hedge funds, asset and wealth management, consulting, tax and audit, and trading and quant firms last. `firmGroups` in `schema.json` says which types of firm are in which, and
the list `Firm group` in which order. A firm that does several things, such as private equity and private credit, holds both types
and stands in both groups; every count of firms has it once. Its program stands where it is for (`forType` in `schema.json`): by what its name or
division says, else by its track, else in all of the firm’s groups. Under the programs of each group one line opens its firms that have none, with what a search for
them found (`Student programs` in `engine/looked.json`). It stays away under a filter that is about the programs.

In `schema.json`, beside fields and views: `groups` is the menu on the left (`"menu": false` keeps a group out of it),
`by` is how a kind's table is grouped at first (`under` when that is a worked column), `now` is the season it starts on, `tags` are fields drawn as colored tags, `filters` are the filters in
order (the first six get a button), `worked` are columns worked out from other records, and `seasons` is the field
behind the season switch. `base` is what a list shows with no filter: Internships shows that `Kind`, and discovery programs
are a tab beside it. Full-time jobs are a tab of their own too, never rows among the internships, and carry a tag (`jobTag` in `app.js`) in any list that can hold both. A number of programs says how many of each (`kindsOf` in `rules.js`). The kind comes from the season (`programKind` in `rules.js`).

## To add something

- **A field**: a line in `schema.json`. It appears in forms, lists, filters, record pages, sheet imports and Fill in
  blanks (`ask`: the question to put). People can also do it on the Fields page; what they add stays on their computer.
- **A kind of record**: a type in `schema.json`. It gets its own list, page, form, filters and search.
- **A screen**: a file in `js/screens/` that calls `App.screen(name, draw)`, and its name in `js/load.js`. One that says where
  a value is from, or what changed, has `history: true`, so that the team copy draws it when the history is there.
- **A part of an Ask answer**: one line in `PARTS` in `js/screens/ask.js`.

Always build markup with `` html`...` ``. It escapes every value, so nothing in a record can become part of the page.
A form or a menu cannot sit inside a `<p>`; the browser moves it out.

## What the server is asked

`js/load.js` asks for `/api/data` first of all, while the scripts come in, and `Data.load` takes that answer the first time. Logos that are not
on the screen come 48 at a time (`pictures` in `js/app.js`), so that a press never waits behind hundreds of them.

`GET /api/data`, and POST `/api/add {items, approve}`, `/api/decide {id, answer, url?}`, `/api/undo {id}` or `{ids}`, `/api/read {url}`,
`/api/file` as in `crm/README.md`. A part whose call answers 404 is hidden, or says so:

- `/api/check {}` gives `{data}` as it is now.
- `campusAt` in the data: when the universities' calendars were last read. The foot of the menu says it.
- `logos: {"FRM-001": "/logos/..."}` in the data: a record's picture, by ID. A record without one shows that of its firm or university, then its first letters. Pictures are square, with their own background, and are drawn 20px wide in a list: trim the empty edge, and leave out one that can't be read at that size.
- `/api/mine {change: {stars: {ID: true or false}, views: {kind: {name: view or null}}}}` keeps what a person changed in their shortlist and saved
  views, and leaves the rest, which another of their computers may have added. They come back whole, as `mine: {stars, views}` in the data. Without
  it they stay in the browser.
- `me: {by, role}` in the data, only when shared. `App.may('save')` and `App.may('rule')` say what that person may do.
- `/api/people`: `GET` gives `{people: [{id, email, by, name, role, been}], me}`. `POST` takes `{email, role}`, `{id, role?}` or `{id, gone: true}`.
- `/api/schema` takes one of `{type, field: {name, kind, ...}}`, `{list, term}`, `{list, terms: [...]}` or `{type, make: {...}}`, and gives `{schema}`.
- `/api/ask`: `GET` gives `{by, threads: [{id, title, at, messages}]}`; `by` is who answers:
  `codex`, `claude`, `deepseek` or `off`. `POST {thread?, text, about?, from?}` answers with one JSON object on each
  line, as it goes. `from: n` asks again: message n of the conversation and what follows make way for this question once
  its answer is saved.

  | Part                                                     | What it does                                                                                        |
  | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
  | `thread: {id, title}`                                    | First. The conversation this belongs to                                                             |
  | `step: "..."`                                            | What it is doing now                                                                                |
  | `text: "..."`                                            | The next piece of the answer. Light Markdown: paragraphs, headings, lists in lists, `**bold**`, `*slanted*`, a table, `[name](#ID)` and links to saved pages. Lines that begin with `>` are a text to send, in a box with Copy |
  | `thought: 8`                                             | Seconds until its first word, for the line over the answer                                          |
  | `redo: true`                                             | The words so far were no answer yet: take them away. New ones follow                                |
  | `records: [ids]`                                         | Records it used, drawn from saved data. An ID that is not saved draws nothing                       |
  | `view: {type, where, sort}`                              | Offers the same answer as a list                                                                    |
  | `items: [...]`                                           | Changes it proposes, in the shape of `/api/add`. A person presses Save; Ask never writes            |
  | `next: ["..."]`                                          | Follow-up questions to offer                                                                        |
  | `plain: {why, back}`                                     | The answer came from the records on this machine, without the assistant, which never sees it        |
  | `found: "..."`                                           | What the database found on every record: how many fit, or a table. Of a long table the top is drawn, with a button for the rest |
  | `title: "..."`                                           | The name of the list, over it with its count                                                       |
  | `unseen: "..."`                                          | Says how many records were kept from the assistant, so that its answer leaves out                   |
  | `stopped`, `error` with `why` and `back`                 | How it ended, when not well. `next` then holds questions the records can answer                     |

  `why` is `limit`, `signin`, `missing`, `off`, `slow` or `failed`, and on `plain` also `held`: the answer holds records the assistant may
  not see. `back` is when the assistant answers again, or `""`.

  `POST /api/ask/thread/{id} {title}` renames a conversation and gives `{id, title}`. `DELETE /api/ask/thread/{id}` deletes it.

Also optional on a record: `from: {Field: {url, quote, at, by}}` and `postings: [{link, place, opened, due, closed, read}]`; `read` is the day the posting itself was read, which is what lets Home say that a firm gave no deadline. Without `from`,
`data.js` works it out from the activity list.

## The read-only team copy

`python3 crm/ui/team/pack.py COPY OUT` takes the finished copy (the pages, and `data/` with the records in files) and writes one
that opens in steps, with the same screens:

1. `index.html` holds the frame, the styles, the scripts Home needs and the few records it shows. So Home is there after one file. It
   counts from what the copy knew on its day, and stays right on later days. The first lines of the page (`head.js`) ask at once for the
   columns of the list of the address, and for the scripts of the lists.
2. Every record. Until then every other screen is its outline. A list that is opened meanwhile gets its own columns, and Search opens
   and keeps what is typed.
3. The logos of the screen, the other scripts and then the history. Until then so are a record's page, the panel, Updates and the
   evidence log, because without it a value would look as if it came from nowhere (`complete` in `js/app.js`).
4. The other logos, a few in a file: those a screen draws first, the rest when nothing else is left to do. A logo takes the place of
   its letters by itself (`data-logo`), so none of them draws the page again.
   Which logos share a file follows from their names (`in_packs` in `pack.py`), so when the copy is made again only the files whose own
   logos changed are new. Home's logos are also in a file of their own, which only Home asks for.

A list never shows part of something as if it were all. Whatever its columns do not hold throws when it is read (`WAIT` in `data.js`),
and the list is an outline until every record is here. A search shows nothing until then, and what is pressed is done then, unless it is
one of `LOOKS` in `js/app.js`. Which columns a list comes with stands in `LISTS` in `pack.py`; one that is missing there costs time, never
a wrong list, and `Data.WAIT.what` says which it was. The next time the browser has every record, and no list needs a file of its own.

Every name has the content in it, and the page names the files, so a browser keeps them (also in IndexedDB) and never shows
an old one. A page whose copy was renewed while it was open says so. The packer writes beside `OUT` and
swaps at the end, so a stop halfway leaves the last copy as it was. What Home reads of a record stands in `READS` in `pack.py`:
a field Home begins to show goes there too, and `tests/check-team.cjs` fails while its numbers differ.

## Tests

    node --test crm/ui/tests/check-rules.cjs          what a paste means and what may be saved; no browser
    python3 crm/ui/build.py && node --test crm/ui/tests/check-flows.cjs       every flow in a real browser; needs Playwright
    node --test crm/ui/tests/check-saving.cjs         what was typed is kept until it is saved, and nothing is said to have worked that did not
    node --test crm/ui/tests/check-still.cjs          nothing moves unless the person moved it, with about 4,000 records
    node --test crm/ui/tests/check-open.cjs           the page opens though the server refuses a file, whichever it is
    node --test crm/ui/tests/check-team.cjs           the team copy: opens in steps, never half of what is saved, and says so when a file does not come
    node --test crm/ui/tests/check-text.cjs           no text, icon or button over another, and no text cut, with the longest values, at ten widths
    node --test crm/ui/tests/check-ask.cjs            the assistant: every part of an answer, and that nothing moves while one comes in
    node --test crm/ui/tests/check-design.cjs         corners, heights, type and colors on every screen; needs the preview and Playwright

A test marked GOOD TEST has caught a real mistake: one the code was then fixed for. Keep it, also when it is slow. One without the
mark may be as good; it has not been needed yet.

The second also opens ten screens at seven sizes, light and dark, and fails on anything that runs off the side, a control
with no name, a small target on a phone, cut text, or weak contrast. 720 by 450 stands for 200% zoom.

Format before you commit: `npx prettier --write crm/ui`, from the top of the repository. The rules are in `crm/.prettierrc.json`.

## Good to know

- Saves at once: a person's addition with an official page behind it, and anything typed about questions and material. Everything
  else a person adds waits in Updates, under "Needs you". That tab is there only while something waits. Every save can be undone.
- A pasted posting changes a saved program only when its link or its title matches. Otherwise it is a new program.
- A question holds one firm. If two firms ask it, the first stays.
- A pasted sheet gives 2,000 rows at most, and the page says which were not read. It draws the first 200, and every row that needs
  the person. One save takes what the server takes in one call, and the other rows stay in the list for the next.
- Files are kept, not read. Only text and CSV files are read for their contents.
- `Rules.messages` and `Rules.unpack` still make and read the pasted messages of the first add-info design. No screen uses them.

An open tab takes a new version of the page by itself: the server says which one it serves (`edition` in `engine/server.py`), and the
tab opens again on the way to another screen, unless something typed or unfinished would be lost (`nothingToLose` in `js/app.js`).
