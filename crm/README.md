# Recruiting CRM

Firms, programs, clubs, universities, interview questions and prep material. Programs keep themselves up to date from
the firms' own job boards, and Ask answers questions about all of it. Everything it needs is in this folder.

    python3 -B crm/engine/server.py                      the app, at http://127.0.0.1:4310
                                                         (on a Mac, double-click Start Recruiting CRM.command; it runs until
                                                         you double-click Stop Recruiting CRM.command, so after an update
                                                         stop it and start it again)
    python3 -B crm/engine/watch.py                       read the job boards that are due (add --push to commit and push)
    python3 -B crm/engine/watch.py --share               push what the app on this computer read, job postings only
    python3 -B crm/engine/watch.py --leads FILE          put programs found by search in the review queue
    python3 -B crm/engine/workbooks.py                   write this copy's workbook records and logos into data/
    python3 -B -m unittest discover -s crm/tests         the engine's tests; no network

Needs Python 3.12 or later. Ask also needs Codex on this computer, signed in once with `codex login`, or a DeepSeek key (see Ask, below). While the app is
open it reads the job boards itself, into its own copy of the records in `private/data/`: each board every 5 minutes, a
firm that is about to open every minute, and a board that turned it away in the last week every 2.5 hours. Some boards
answer one computer and not another. After `git config crm.share true` the app puts what it read into `data/` on GitHub
every 3 hours, so that new copies start with it. Only job postings go, never what people added.

| Where                                              | What                                                                                                                            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `schema.json`                                      | Every kind of record, its fields and its lists. The forms, checks and imports read this one file                                |
| `ui/`                                              | The page                                                                                                                        |
| `engine/boards.py`                                 | Reads job boards politely, and says which program and country a posting is for                                                  |
| `engine/boards.json`                               | Job boards, one entry for each firm. `engine/feeds.json` has more, in the same format; an entry here wins                       |
| `engine/watch.py`                                  | The updater: compares, saves, asks when unsure                                                                                  |
| `engine/store.py`                                  | What people add, approve and undo                                                                                               |
| `engine/intake.py`                                 | Checks everything a person adds, and the fields they make                                                                       |
| `engine/ask.py`                                    | Ask: one Codex run for each question, its memory, and the checks on what it answers                                             |
| `engine/deepseek.py`                               | Ask on DeepSeek instead: what it is sent, and the one search it can use                                                         |
| `engine/lookup.py`                                 | Ask without Codex: simple questions answered from the records, with no AI. Teach it a word in `SAYS`, `KINDS` or `SHORT`        |
| `engine/server.py`                                 | The server and its calls                                                                                                        |
| `Dockerfile`, `compose.yaml`, `server.env.example` | The shared CRM, packed for a server. `MAINTAINING.md` says how to run it                                                        |
| `engine/people.py`                                 | Only when shared: who may use it, and signing them in                                                                           |
| `data/`                                            | Written by the updater. **Public**: job postings, and what came from the original workbooks                                     |
| `private/`                                         | Written by the app: what people add, uploaded files, conversations and memory. Not in git, only on this computer, so back it up |

`engine/feeds.py` has one reader for each kind of job board, `firms.json` the firms and the names they go by, and
`places.json` the words that tell a posting's country. `engine/clean.py` decides what Ask may read.

## The original workbooks

`data/workbooks.json` and `data/logos/` hold what came from Wall Street Prep's own workbooks. A copy loads what it lacks when it starts, signs
it `XLSX`, and never puts it over a person's answer. Records are matched by name, not by number, so the updater can add
firms and programs meanwhile. To publish a change made on a copy that has the workbooks: close the app there, run
`workbooks.py`, look through what it wrote, and commit it. It leaves out names and contact details of people, chat invite links,
what people added, and all history. It says how many it left out, and lists words that could be a name for you to read first.

## Rules

- This repository is public. The records and logos from the original workbooks are in it because their owner chose so on
  December 24, 2026. The workbooks themselves, names and contact details of people, keys, and anything people add stay out.
- A person's own word is enough: what someone confirms is saved under their letters, with a page behind it or without.
- Saves by itself: what a firm's own board says. Waits for a person: anything found by search, any posting with no
  country, a deadline the posting gives without a year or in two ways, a title that may not be a program, and any answer
  that clashes with one a person gave. A blank deadline says whether the posting gave none or could not be opened yet. Every change keeps its link, old value and an undo.
- A person's answer always wins over the updater's.
- robots.txt is followed, for this program and for ClaudeBot. A bot check is a no: the board is left alone for 3 hours,
  doubling to 2 days, and never worked around. The program says what it is and never poses as a browser.
- No names or contact details of people.
- Ask sends the saved records and the conversation to OpenAI through Codex, except what `XLSX` signed and any name only those records gave. Keep Red Book and Blue Book text out of the
  records for that reason. Codex can only read, has no internet, and saves nothing: a person presses Save. Records it
  names must exist, and links it gives must come from the person or from saved records.
- `lookup.py` answers instead, from all the records, when the assistant is at its limit, signed out or switched off, and when
  the answer holds records the assistant may not see. It answers only when it knows every word of the question. Those answers
  stay here: the assistant never gets them. An answer of the assistant says how many records it could not see.

## Ask

Codex answers unless you choose otherwise. To use DeepSeek, put these lines in `crm/private/ask.env`, which git leaves out:

    CRM_ASK=deepseek
    DEEPSEEK_API_KEY=your key

The next question uses it; nothing has to be started again. Take the lines out to go back to Codex, or write `CRM_ASK=off`
for no AI at all. DeepSeek gets what Codex gets and nothing more, but it goes to DeepSeek, a company in China, and is paid
for by use: questions tried in December 2026 cost well under a cent each. `CRM_MODEL` names another model than
`deepseek-flash`.

## Shared

One copy can serve several people, on a machine that is always on. `MAINTAINING.md` says how to start it there, keep it
running and hand it over. These settings go in `server.env`:

| Name                                 | What                                                                                                                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CRM_ORIGIN`                         | `https://...`, the only address it answers to. This turns sign-in on                                                                                                     |
| `CRM_OWNER`, `CRM_OWNER_INITIALS`    | The first owner's work email, and the letters that person signs with                                                                                                     |
| `CRM_CLIENT_ID`, `CRM_CLIENT_SECRET` | From Google or Microsoft. The redirect address is `CRM_ORIGIN/auth/back`                                                                                                 |
| `CRM_ISSUER`                         | Only for Microsoft: `https://login.microsoftonline.com/TENANT-ID/v2.0`                                                                                                   |
| `CODEX_API_KEY`                      | An OpenAI key for Ask. Set a monthly limit for it at OpenAI                                                                                                              |
| `CRM_KEPT_FROM_ASK`                  | Letters whose additions Ask never reads, so they never leave the server. `XLSX`, the load of the original workbooks, unless set. Set it empty to let Ask read everything |
| `CRM_ASK`, `DEEPSEEK_API_KEY`        | `codex` unless set. `deepseek` needs a key of DeepSeek. With `off` nothing goes to either, and Ask answers simple questions from the records                             |
| `CRM_MODEL`, `CRM_ASKS_A_DAY`        | If wanted: the model Ask uses, and questions a day for each person (60)                                                                                                  |

There are no passwords. An owner keeps the list on the People page: _adder_ (additions wait in Updates), _editor_ (saves,
approves, undoes) or _owner_ (also people and fields). The server checks every call, signs every change with the account's
letters, and when two people change one value it keeps both and asks. Everything is in `private/`: one server at a time,
on a disk that stays, with a backup. To move a CRM from a Mac to the server, move that folder.

## To add

- **A field, a list term or a kind of record**: a line in `schema.json`. A column under `worked` is counted from the records
  that point at it (programs, next deadline, a season's opening) and never typed. `groups` is the menu.
- **A firm's job board**: an entry in `engine/boards.json`. `provider` is one of the readers in `feeds.py`.
  Without a `provider` the firm has a record and is followed by search and by people, because there is no board we may read.
- **A detail read from postings** (visa, GPA, pay, tests, cover letter...): a rule in `engine/facts.py`. Raise `EDITION` there and
  every posting is read again. A detail is saved with the posting's own words, only when all its offices agree, and never over
  a person's answer: that is asked in Updates.

## Calls

`GET /api/data` gives `{records, queue, drops, activity, sources, checkedAt, openings}`. POST, JSON in and out:
`/api/add {items, approve}` or `{message}`, `/api/decide {id, answer: approved|rejected, url?}`, `/api/undo {id}`,
`/api/read {url}`, `/api/file` (raw bytes, name in `X-File-Name`), `/api/check {}`, `/api/schema`, `/api/ask`, `/api/people`, `/api/mine {stars, views}` (one person's own, back as `mine` in the data). `GET
/api/changed` gives `{version, checkedAt}`, and the page loads again when `version` moves. Schema, Ask and People are described in `ui/README.md`. Errors are `{error}`, in plain words.
