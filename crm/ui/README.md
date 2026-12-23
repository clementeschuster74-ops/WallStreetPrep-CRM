# The CRM's screens

Plain HTML, CSS and JavaScript. No framework and no build step. The server serves this folder as `crm/ui/`, and
`schema.json` is one level up, at `crm/schema.json`. `preview.html` is the whole thing in one file on invented
records. `python3 crm/ui/build.py` makes it; it is not in git.

| Where | What |
| --- | --- |
| `schema.json` | Every kind of record, its fields, lists, columns, filters and ready-made views. The one file to change for new fields |
| `js/kit.js` | Safe markup, drawing without losing the cursor, dates, icons |
| `js/rules.js` | What a good value is, and what a pasted text is about. No screen code. `crm/engine/intake.py` repeats the checks |
| `js/query.js` | One way to filter and sort, shared by lists, saved views and Ask |
| `js/data.js` | Every call to the server. Nothing else in here talks to it |
| `js/app.js` | The frame: addresses, clicks, keys, menus, messages, undo |
| `js/form.js` | The boxes for each kind of field, shared by Add, editing and Fill in blanks |
| `js/screens/` | One file for each screen |
| `preview/` | Only for `preview.html`: invented records, a stand-in server and a stand-in for Codex |
| `tests/` | See below |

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
- `me: {by, role}` in the data, only when shared. `App.may('save')` and `App.may('rule')` say what that person may do.
- `/api/people`: `GET` gives `{people: [{id, email, by, role, been}], me}`. `POST` takes `{email, by, role}`, `{id, by?, role?}` or `{id, gone: true}`.
- `/api/schema` takes one of `{type, field: {name, kind, ...}}`, `{list, term}`, `{list, terms: [...]}` or `{type, make: {...}}`, and gives `{schema}`.
- `/api/ask`: `GET` gives `{threads: [{id, title, at, messages}], memory: [{id, text}]}`. `POST {thread?, text, about?}` answers with
  one JSON object on each line, as it goes:

  | Part | What it does |
  | --- | --- |
  | `thread: {id, title}` | First. The conversation this belongs to |
  | `step: "..."` | What it is doing now |
  | `text: "..."` | The next piece of the answer, plain text |
  | `records: [ids]` | Records it used, drawn from saved data. An ID that is not saved draws nothing |
  | `view: {type, where, sort}` | Offers the same answer as a list |
  | `items: [...]` | Changes it proposes, in the shape of `/api/add`. A person presses Save; Codex never writes |
  | `remembered: {id, text}`, `forgot: [ids]`, `used: [ids]` | What it now remembers, what it dropped, and which memories it used |
  | `next: ["..."]` | Follow-up questions to offer |
  | `stopped`, `error` | How it ended, when not well |

  `POST /api/ask/memory {text}` gives `{id, text}`. `DELETE /api/ask/memory/{id}` and `DELETE /api/ask/thread/{id}`.

Also optional on a record: `from: {Field: {url, quote, at, by}}` and `postings: [{link, place, opened, due, closed, read}]`; `read` is the day the posting itself was read, which is what lets Home say that a firm gave no deadline. Without `from`,
`data.js` works it out from the activity list.

## Tests

    node --test crm/ui/tests/check-rules.cjs          what a paste means and what may be saved; no browser
    python3 crm/ui/build.py && node --test crm/ui/tests/check-flows.cjs       every flow in a real browser; needs Playwright

The second also opens ten screens at seven sizes, light and dark, and fails on anything that runs off the side, a control
with no name, a small target on a phone, cut text, or weak contrast. 720 by 450 stands for 200% zoom.

## Good to know

- Saves at once: a person's addition with an official page behind it, and anything typed about questions and material. Everything
  else goes to Updates. Every save can be undone.
- A pasted posting changes a saved program only when its link or its title matches. Otherwise it is a new program.
- A question holds one firm. If two firms ask it, the first stays.
- Files are kept, not read. Only text and CSV files are read for their contents.
- `Rules.messages` and `Rules.unpack` still make and read the pasted messages of the first add-info design. No screen uses them.
