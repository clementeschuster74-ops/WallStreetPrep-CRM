# The CRM's screens

Plain HTML, CSS and JavaScript. No framework and no build step. The server serves this folder as `crm/ui/`, and
`schema.json` is one level up, at `crm/schema.json`. `preview.html` is the whole thing in one file on invented
records. `python3 crm/ui/build.py` makes it; it is not in git.

| Where                                | What                                                                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema.json`                        | Every kind of record, its fields, lists, columns, filters and ready-made views. The one file to change for new fields                                    |
| `js/kit.js`                          | Safe markup, drawing without losing the cursor, dates, icons                                                                                             |
| `js/rules.js`                        | What a good value is, and what a pasted text is about. No screen code. `crm/engine/intake.py` repeats the checks                                         |
| `js/query.js`                        | One way to filter and sort, shared by lists, saved views and Ask                                                                                         |
| `js/groups.js`                       | How a list splits into groups, and which tint each value has                                                                                             |
| `js/data.js`                         | Every call to the server. Nothing else in here talks to it                                                                                               |
| `js/app.js`                          | The frame: addresses, clicks, keys, menus, messages, undo                                                                                                |
| `js/form.js`                         | The boxes for each kind of field, shared by Add, editing and Fill in blanks                                                                              |
| `js/screens/`                        | One file for each screen                                                                                                                                 |
| `css/app.css`                        | The one set of values, at the top, then the shared pieces                                                                                                |
| `css/ask.css`                        | The assistant's page and its panel, made from those values                                                                                               |
| `js/composer.js`, `css/composer.css` | The bar to write a question in, on the assistant's page and in its panel. Adapted from DeepSeek Harness (MIT): the notice at the top of both files stays |
| `preview/`                           | Only for `preview.html`: invented records, a stand-in server and a stand-in for Codex                                                                    |
| `tests/`                             | See below                                                                                                                                                |

## How it stays consistent

Every size, corner and color is a value at the top of `css/app.css`. Nothing else sets its own, and
`tests/check-design.cjs` fails when a screen does.

| Value                                                        | What it is for                                                                                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `--r` 4px, `--R` 8px                                         | Corners: controls and tags, then panels. `--R-bar` is for the bar to write a question in and `--R-menu` for its menus, and nothing else |
| `--h` 32px (44px on touch), `--bar` 48px                     | Height of every control, then of the bar at the top of a screen                                                                         |
| `--t` 13px, `--t-read` 15px, `--t-big` 20px, `--t-s` 11px    | Type: the app, text to read, one headline, the small print of the menu                                                                  |
| `--ink`, `--strong`, `--muted`, `--line`, `--page`, `--soft` | Text, lines and surfaces, light and dark together                                                                                       |
| `--brand`                                                    | The one main button on a screen, links and what is chosen                                                                               |
| `--c0` to `--c9`, `--b0` to `--b9`                           | Ten tints, for tags and for the icon of each kind of record. Never for a control                                                        |

Shared pieces, so that a new screen looks like the others:

| Piece                                                                   | What it draws                                                              |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `App.head({mark, title, after, acts})`                                  | The bar at the top: name on the left, actions on the right                 |
| `App.place(name)`, `App.tabs(label, list)`                              | The bar of a screen from its line in `PLACES`, and the tabs under it       |
| `App.grid(type, rows, by)`                                              | A table of records, with groups and colored tags                           |
| `App.mark(record)`, `App.tile(type)`                                    | A firm's logo or first letter, and a kind's colored icon                   |
| `App.star(record)`                                                      | The shortlist star, always first in its row                                |
| `App.offers.push(...)`                                                  | An action people can find by name in Search. Every new action belongs here |
| `.btn`, `.btn.main`, `.btn.quiet`, `.iconbtn`, `.seg`, `.pill`, `.tabs` | The only buttons, switches, tags and tabs                                  |

## Nothing moves

A thing on the screen moves only when the person moved it. `tests/check-still.cjs` measures every heading, tab, button and
column before and after each action, and fails on a shift of a pixel. What keeps it so:

- A column's width comes from its field, never from what is in it: `widthOf` in `js/screens/list.js`, `COLS` in the tracker.
- A row holds two lines at most, and a mark such as `App.lock` sits at the end of them, not under them. `App.fit(text)` ends a longer text after a whole word and shows the rest on hover;
  `App.several(text)` turns a long list of places into the first one and "and 5 more".
- The bar, the tabs, the filters and the line under them each have one height and never wrap.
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
- A button that comes and goes keeps its place while it is away, as "Clear filters" does.

Text, icons, buttons and tags never lie over each other; `tests/overlap.js` finds it. `tests/check-text.cjs` fills every kind of record with the longest values there are.

Home is a welcome, what to add, and cards of one size. Each card is an entry in `CARDS` in `js/screens/home.js`: its rows, its
lines, where the rest is, and what it says when it is empty. A card shows five lines at most, one for each firm. No charts.

Whatever has a heading folds: `App.foldHead(id, face)` draws the heading, `App.isShut(id)` says whether it is folded, and
`App.foldAll()` is the button for all of them. What a person folds stays folded in their browser.

The menu on the left copies the original Wall Street Prep Recruiting: 224px wide, or 84px with the round logo alone and each
name under its icon. Every page in it has an icon of its own (`icon` in `schema.json`, drawn in `js/kit.js`), and all of them
fit a window 860px high. In a lower window the middle scrolls.

Looks of a list (List, Tracker, Timeline, Board, Calendar, Practice) are chosen in `looksOf` in `js/screens/list.js`.
The tracker's columns are the lines of `COLS` in `js/screens/tracker.js`; a column nobody has filled in stays hidden. Its
order comes from `Rules.season`.

In `schema.json`, beside fields and views: `groups` is the menu on the left (`"menu": false` keeps a group out of it), `by` is
how a kind's table is grouped at first, `tags` are fields drawn as colored tags, `worked` are columns worked out from other
records, and `seasons` is the field behind the season switch.

## To add something

- **A field**: a line in `schema.json`. It appears in forms, lists, filters, record pages, sheet imports and Fill in
  blanks (`ask`: the question to put). People can also do it on the Fields page; what they add stays on their computer.
- **A kind of record**: a type in `schema.json`. It gets its own list, page, form, filters and search.
- **A screen**: a file in `js/screens/` that calls `App.screen(name, draw)`, and its name in `js/load.js`.
- **A part of an Ask answer**: one line in `PARTS` in `js/screens/ask.js`.

Always build markup with `` html`...` ``. It escapes every value, so nothing in a record can become part of the page.
A form or a menu cannot sit inside a `<p>`; the browser moves it out.

## What the server is asked

`GET /api/data`, and POST `/api/add {items, approve}`, `/api/decide {id, answer, url?}`, `/api/undo {id}`, `/api/read {url}`,
`/api/file` as in `crm/README.md`. A part whose call answers 404 is hidden, or says so:

- `/api/check {}` gives `{data}` as it is now.
- `logos: {"FRM-001": "/logos/..."}` in the data: a record's picture, by ID. A record without one shows that of its firm or university, then its first letters. Pictures are square, with their own background, and are drawn 20px wide in a list: trim the empty edge, and leave out one that can't be read at that size.
- `/api/mine {stars, views}` keeps a person's shortlist and saved views. Without it they stay in the browser.
- `me: {by, role}` in the data, only when shared. `App.may('save')` and `App.may('rule')` say what that person may do.
- `/api/people`: `GET` gives `{people: [{id, email, by, role, been}], me}`. `POST` takes `{email, by, role}`, `{id, by?, role?}` or `{id, gone: true}`.
- `/api/schema` takes one of `{type, field: {name, kind, ...}}`, `{list, term}`, `{list, terms: [...]}` or `{type, make: {...}}`, and gives `{schema}`.
- `/api/ask`: `GET` gives `{threads: [{id, title, at, messages}], memory: [{id, text}]}`. `POST {thread?, text, about?, from?}` answers with
  one JSON object on each line, as it goes. `from: n` asks again: message n of the conversation and what follows make way for this question once its answer is saved.

  | Part                                                     | What it does                                                                                        |
  | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
  | `thread: {id, title}`                                    | First. The conversation this belongs to                                                             |
  | `step: "..."`                                            | What it is doing now                                                                                |
  | `text: "..."`                                            | The next piece of the answer. Light Markdown: paragraphs, lists, `**bold**`, a table, `[name](#ID)` |
  | `records: [ids]`                                         | Records it used, drawn from saved data. An ID that is not saved draws nothing                       |
  | `view: {type, where, sort}`                              | Offers the same answer as a list                                                                    |
  | `items: [...]`                                           | Changes it proposes, in the shape of `/api/add`. A person presses Save; Ask never writes            |
  | `remembered: {id, text}`, `forgot: [ids]`, `used: [ids]` | What it now remembers, what it dropped, and which memories it used                                  |
  | `next: ["..."]`                                          | Follow-up questions to offer                                                                        |
  | `plain: {why, back}`                                     | The answer came from the records on this machine, without the assistant, which never sees it        |
  | `unseen: "..."`                                          | Says how many records were kept from the assistant, so that its answer leaves out                   |
  | `stopped`, `error` with `why` and `back`                 | How it ended, when not well. `next` then holds questions the records can answer                     |

  `why` is `limit`, `signin`, `missing`, `off`, `slow` or `failed`, and on `plain` also `held`: the answer holds records the assistant may
  not see. `back` is when the assistant answers again, or `""`.

  `POST /api/ask/thread/{id} {title}` renames a conversation and gives `{id, title}`. `POST /api/ask/memory {text}` gives `{id, text}`. `DELETE /api/ask/memory/{id}` and `DELETE /api/ask/thread/{id}`.

Also optional on a record: `from: {Field: {url, quote, at, by}}` and `postings: [{link, place, opened, due, closed, read}]`; `read` is the day the posting itself was read, which is what lets Home say that a firm gave no deadline. Without `from`,
`data.js` works it out from the activity list.

## Tests

    node --test crm/ui/tests/check-rules.cjs          what a paste means and what may be saved; no browser
    python3 crm/ui/build.py && node --test crm/ui/tests/check-flows.cjs       every flow in a real browser; needs Playwright
    node --test crm/ui/tests/check-still.cjs          nothing moves unless the person moved it, with about 4,000 records
    node --test crm/ui/tests/check-open.cjs           the page opens though the server refuses a file, whichever it is
    node --test crm/ui/tests/check-text.cjs           no text, icon or button over another, and no text cut, with the longest values, at ten widths
    node --test crm/ui/tests/check-ask.cjs            the assistant: every part of an answer, and that nothing moves while one comes in
    node --test crm/ui/tests/check-design.cjs         corners, heights, type and colors on every screen; needs the preview and Playwright

The second also opens ten screens at seven sizes, light and dark, and fails on anything that runs off the side, a control
with no name, a small target on a phone, cut text, or weak contrast. 720 by 450 stands for 200% zoom.

Format before you commit: `npx prettier --write crm/ui`, from the top of the repository. The rules are in `crm/.prettierrc.json`.

## Good to know

- Saves at once: a person's addition with an official page behind it, and anything typed about questions and material. Everything
  else goes to Updates. Every save can be undone.
- A pasted posting changes a saved program only when its link or its title matches. Otherwise it is a new program.
- A question holds one firm. If two firms ask it, the first stays.
- Files are kept, not read. Only text and CSV files are read for their contents.
- `Rules.messages` and `Rules.unpack` still make and read the pasted messages of the first add-info design. No screen uses them.
