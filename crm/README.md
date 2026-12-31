# Recruiting CRM

Firms, programs, clubs, universities, interview questions and prep material. Programs keep themselves up to date from
the firms' own job boards, campus events come in from the universities' own calendars, and Ask answers questions about
all of it. Everything it needs is in this folder.

    python3 -B crm/engine/server.py                      the app, at http://127.0.0.1:4310
                                                         (on a Mac, double-click Start Recruiting CRM.command; it runs until
                                                         you double-click Stop Recruiting CRM.command, so after an update
                                                         stop it and start it again)
    python3 -B crm/engine/watch.py                       read the job boards that are due (add --push to commit and push)
    python3 -B crm/engine/watch.py --share               push what the app on this computer read, job postings only
    python3 -B crm/engine/watch.py --leads FILE          put programs found by search in the review queue
    python3 -B crm/engine/campus.py                      read the universities' calendars that were not read today
                                                         (--all reads every one now, --try only shows what it would add)
    python3 -B crm/engine/workbooks.py                   write this copy's workbook records and logos into data/
    python3 -B -m unittest discover -s crm/tests         the engine's tests; no network

Needs Python 3.12 or later. Ask also needs Codex on this computer, signed in once with `codex login`, or Claude Code
signed in, or a DeepSeek key (see Ask, below).

While the app is open it reads the job boards itself, into its own copy of the records in `private/data/`: each board
every 5 minutes, a firm that is about to open every minute, and a board that turned it away in the last week every 2.5
hours. While nobody has looked at a page for 15 minutes, all but those last ones are read every 30 minutes, and at full
pace again as soon as someone does. Some boards answer one computer and not another. After `git config crm.share true` the app puts what it read into
`data/` on GitHub every 3 hours, so that new copies start with it. Only job postings go, never what people added. Once a
day it also reads the universities' calendars (see Campus events, below).

| Where                                              | What                                                                                                                            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `schema.json`                                      | Every kind of record, its fields and its lists. The forms, checks and imports read this one file                                |
| `ui/`                                              | The page                                                                                                                        |
| `engine/boards.py`                                 | Reads job boards politely, and says which program and country a posting is for                                                  |
| `engine/boards.json`                               | Job boards, one entry for each firm. `engine/feeds.json` has more, in the same format; an entry here wins                       |
| `engine/watch.py`                                  | The updater: compares, saves, asks when unsure                                                                                  |
| `engine/campus.py`                                 | Reads the universities' own event calendars once a day and adds the finance events                                              |
| `engine/campus.json`                               | Those calendars, one entry for each: the university, the site and its kind                                                      |
| `engine/pages.py`                                  | Opens the pages behind programs that no job board lists, once a day, and looks whether they still say what is saved             |
| `engine/gaps.py`                                   | What is still missing, from fixed rules. Updates shows it                                                                       |
| `engine/store.py`                                  | What people add, approve and undo                                                                                               |
| `engine/intake.py`                                 | Checks everything a person adds, and the fields they make                                                                       |
| `engine/ask.py`                                    | Ask: one Codex run for each question, and the checks on what it answers                                                         |
| `engine/claude.py`                                 | Ask on Claude instead, through the Claude Code on this computer, with the same search as DeepSeek                               |
| `engine/deepseek.py`                               | Ask on DeepSeek instead: what it is sent, its three tools, and its words handed on as they come                                 |
| `engine/checked.py`                                | The last look at an answer, sentence by sentence: puts in the counts of every record, and takes out what does not hold          |
| `engine/brief.py`                                  | What is saved about the firms and universities a question names, given to the assistant with the question                       |
| `engine/database.py`                               | The records as a SQL database, made for each question. The assistant writes a query, and the CRM runs it on every record        |
| `engine/lookup.py`                                 | Ask without Codex: simple questions answered from the records, with no AI. Teach it a word in `SAYS`, `KINDS` or `SHORT`        |
| `engine/server.py`                                 | The server and its calls                                                                                                        |
| `engine/ready.py`                                  | Keeps what every page loads first written out and packed until it changes. Nothing of one person is in what it keeps            |
| `Dockerfile`, `compose.yaml`, `server.env.example` | The shared CRM, packed for a server. `MAINTAINING.md` says how to run it                                                        |
| `engine/people.py`                                 | Only when shared: who may use it, and signing them in                                                                           |
| `data/`                                            | Written by the updater. **Public**: job postings, and what came from the original workbooks                                     |
| `private/`                                         | Written by the app: what people add, uploaded files, conversations. Not in git, only on this computer, so back it up            |

`engine/feeds.py` has one reader for each kind of job board, `firms.json` the firms and the names they go by, and
`places.json` the words that tell a posting's country. `engine/clean.py` decides what Ask may read.

## The original workbooks

`data/workbooks.json` and `data/logos/` hold what came from Wall Street Prep's own workbooks. A copy loads what it lacks when it starts, signs
it `XLSX`, and never puts it over a person's answer. Records are matched by name, not by number, so the updater can add
firms and programs meanwhile. To publish a change made on a copy that has the workbooks: close the app there, run
`workbooks.py`, look through what it wrote, and commit it. It leaves out names and contact details of people, chat invite links,
what people added, all history, and what is Wall Street Prep's own: its relationships with schools and clubs, its club list, and any
text that mentions Wall Street Prep. It says how many it left out, and lists words that could be a name for you to read first.

## Campus events

`engine/campus.py` reads the event calendars that universities publish, with no AI and no key. While the app is open it
does so by itself, once a day, and soon after a start when the last time was longer ago. The foot of the menu says when.
What it finds is saved in `private/`, signed `CAL`, with a link to the event's page and an undo.

- **What it reads**: the calendars in `engine/campus.json`, for the universities that are saved here. Many career
  offices show what they have in Handshake on such a page, so an event that a firm posts there comes in too.
- **What it adds**: career fairs that business students can go to, and events about finance or by a firm that is saved
  here, up to a year ahead. It saves the name, day, hours, kind, organizer, firm and link. The event's own text only
  helps it decide.
- **Once**: it adds an event one time. One that a person takes out stays out, and one that is already here on that day
  is not added again. When the university moves an event, its day is moved here, unless a person changed that day.
- **What it never does**: sign in anywhere, go around a no, or take an event out. It keeps to robots.txt and waits
  between requests, as the job board reader does. An event that is called off stays here until a person changes it. It
  cannot see the sites of clubs, or anything behind a sign-in. What would have to wait for a person is left out, so
  nothing of it is in Updates.

`--try` reads every calendar and prints what it would add and which calendars did not answer. It saves nothing. To
switch the daily reading off in one copy, start the app with `CRM_CAMPUS=off`.

## What is missing

`engine/gaps.py` works out what the CRM still lacks: ten things for each of the first 31 firms and each core target school,
from the "done when" lists of the Select guide of December 7, 2026, and a list of records to fix. It uses no AI, no key and
no internet: the same records always give the same list. Updates shows it under What's missing, and it is worked out again
whenever something is saved. To change a rule, change its line in `gaps.py`. `engine/looked.json` names what was looked for and is
not public, with the day and the pages: it is shown as that and not counted for 60 days, then somebody should look again.

A school's Standing has four tiers. Core target is the published list of 20. Semi-target is the first 60 of the 100 schools in
the rareliquid count of analysts at 18 top banks, or a school another published list names as one. Non-target is any other
school that a published count of bankers, or its own pages, shows at the banks. Super non-target means none of them does, not
that nobody ever got in. Placement rank and Analysts at top banks hold that count. Canadian schools go by lists for Canada.
The kind of school, public or private, and whether undergraduates can earn a business degree come from the U.S. Department of
Education's records for 2021 to 2023. The part of the country goes by the state (`parts` in `schema.json`). Clubs, events,
calendars, headhunter visits and hiring can be narrowed by all of these under Type of school (`bunch` in `schema.json`).

Recruiting in the US and Canada and recruiting in Europe, the UK included, are kept apart (`sides` in `schema.json`), because they
run on other seasons. It goes by the region saved for a program. A blank one is shown as not known.

`engine/pages.py` opens the page behind each open or expected program that no job board lists, once a day, and looks for the
saved quote, letter for letter. A program whose page is gone, or lost its words, is listed under Records to fix. An open
program whose link to apply is gone on two days in a row is saved as closed, signed `WEB`, with an undo. When the
link is the posting itself, what it says about sponsoring visas is saved with its words, or "Not stated" when it says nothing.
An answer that is saved already stays. Nothing else is changed by it. `CRM_CAMPUS=off` switches it off too.

Whether a program sponsors visas comes from its own posting. Where that says nothing, the firm's own rule stands in, and where
there is none, what two or more of its other postings in the US say when all agree. The list marks those with "firm". Lists,
filters and Ask all go by `sponsors` in `ui/js/rules.js` and `held` in `engine/lookup.py`, so change both together. "Not
stated" means the posting was read and is silent; a dash means nobody has read one.

    python3 -B crm/engine/gaps.py            how far each firm and school is
    python3 -B crm/engine/pages.py           open the pages that were not opened today

## One club, saved once

A program that adds a club is stopped when the club is there under another name: with or without its school, its initials,
"Club" or "Society". It then waits in Updates. A person is shown the one that is close, and decides. Two records that
turn out to be one are joined with `Store.merge(keep, drop)`: the one that stays keeps what it says, its blanks are filled
from the other, and one undo in Updates brings both back.

## Rules

- This repository is public. The records and logos from the original workbooks are in it because their owner chose so on
  December 24, 2026. The workbooks themselves, names and contact details of people, keys, and anything people add stay out.
- A person's own word is enough: what someone confirms is saved under their name, with a page behind it or without.
- Saves by itself: what a firm's own board says, and events from a university's own calendar. A deadline given without a
  year, or in two ways, is saved as the first day it can mean, and its history says so. A title that leaves open whom it
  is for is settled by its posting's page. Every change keeps its link, old value and an undo.
- Nothing from the updater waits for a person. What is not clear enough to save lies aside under "Left out" in Updates:
  anything found by search, a posting with no country, and one that may not be for students.
- A scheduled task searches the web once a day for firms whose boards refuse, and pushes its finds to `data/`. When it
  starts and once a day after that, an app that runs from a git clone takes over the new ones from GitHub, and nothing
  else from there. A link a person said no to stays away.
- A person's answer stays until the firm's own page changes after it. Then the page's newer answer is shown, with its link.
- robots.txt is followed, for this program and for ClaudeBot. A bot check is a no: the board is left alone for 3 hours,
  doubling to 2 days, and never worked around. The program says what it is and never poses as a browser.
- No names or contact details of people.
- Ask sends the saved records and the conversation to the company behind the assistant: OpenAI for Codex, Anthropic for
  Claude, or DeepSeek. What `XLSX` signed stays out, and so does any name only those records gave. Keep Red Book and
  Blue Book text out of the records for that reason. The assistant can only read, cannot look anything up on the
  internet, and saves nothing: a person presses Save. Records it names must exist, and links it gives must come from the
  person or from saved records.
- `lookup.py` answers instead, from all the records, when the assistant is at its limit, signed out or switched off, and when
  the answer holds records the assistant may not see. With DeepSeek that last rule is only for a firm, university or club
  the assistant knows nothing of: every other list is worked out on all records anyway. It answers only when it knows every
  word of the question. Those answers stay here: the assistant never gets them. An answer of the assistant says how many
  records it could not see. When it could see fewer than half the rows of a table of numbers, its words are left out.

## Ask

**A list is never the assistant's own.** For any question about more than one record it writes a SQL query. The CRM runs
that query on a database of every saved record, also those the assistant may not see, and makes the count and the list
from it. The query is among the steps of the answer. So nothing that fits the query is missed. What can still go wrong is
the query itself, when it reads the question another way than was meant, so it is there to check.

**Nor is a number in its words.** The assistant reads a part of the records, so it writes `{name}` where a number belongs,
the name of one of its queries, and the CRM puts in what that finds on every record. `engine/checked.py` reads each sentence
before it is shown. A count of its own, "the only one", "there is none" or who leads a table goes, or is put right, when
every record does not bear it out. What it may read again later (`told`) holds only the numbers it could see.

**Pay is compared on one scale.** Postings write it by the hour, month, year or for the whole program. `weekly` in
`engine/database.py` turns each into US dollars a week, `Pay a week`, which only Ask sees. Other money is left out.

A summer internship and a full-time job are never mixed. `Kind` says which a program is, worked out from its `Cycle` by
`programKind` in `ui/js/rules.js` and `kind` in `engine/lookup.py`; change both together. An answer that holds both says how
many of each.

Codex answers unless you choose otherwise. The choice is a line in `crm/private/ask.env`, which git leaves out. The next
question uses it; nothing has to be started again. Take the line out to go back to Codex, or write `CRM_ASK=off` for no
AI at all. Whoever answers gets the same records and nothing more.

**Claude**, through Claude Code on this computer:

    CRM_ASK=claude

It needs no key. Install Claude Code from claude.com/claude-code, type `claude` in Terminal and sign in once. Questions
count toward that account's own limits. All of Claude's own tools are off. It gets one, `look`, which searches the copy
of the records made for that question. It is one person's sign-in, so it answers only in a CRM on your own computer,
never in the shared one.

**DeepSeek**, with a key:

    CRM_ASK=deepseek
    DEEPSEEK_API_KEY=your key

It works in steps: it looks things up, puts a list or a table in front of you, and then writes. Its words appear as it
writes them. `EFFORT` in `engine/deepseek.py` says how hard it thinks. `low` for everything was faster and made more mistakes
when both were tried. So only a plain question, one that asks for no judgment, no text and not who may apply (`WEIGH` in
`engine/ask.py`), is looked up with little thought (`QUICK`). Once its list is there, the answer is written with all of it.

The records then go to DeepSeek, a company in China, and it is paid for by use: questions tried in December 2026 cost
well under a cent each.

`CRM_MODEL` in the same file names another model than `sonnet` for Claude or `deepseek-flash` for DeepSeek. Take it out
when you change from one to the other.

## Shared

One copy can serve several people, on a machine that is always on. `MAINTAINING.md` says how to start it there, keep it
running and hand it over. These settings go in `server.env`:

| Name                                 | What                                                                                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CRM_ORIGIN`                         | `https://...`, the only address it answers to. This turns sign-in on                                                                                                                                  |
| `CRM_OWNER`                          | The first owner's work email                                                                                                                                                                          |
| `CRM_CLIENT_ID`, `CRM_CLIENT_SECRET` | From Google or Microsoft. The redirect address is `CRM_ORIGIN/auth/back`                                                                                                                              |
| `CRM_ISSUER`                         | Only for Microsoft: `https://login.microsoftonline.com/TENANT-ID/v2.0`                                                                                                                                |
| `CODEX_API_KEY`                      | An OpenAI key for Ask. Set a monthly limit for it at OpenAI                                                                                                                                           |
| `CRM_KEPT_FROM_ASK`                  | Letters whose additions Ask never reads, so they never leave the server. `XLSX`, the load of the original workbooks, unless set. Set it empty to let Ask read everything                              |
| `CRM_ASK`, `DEEPSEEK_API_KEY`        | `codex` unless set. `deepseek` needs a key of DeepSeek. With `off` nothing goes to either, and Ask answers simple questions from the records. `claude` is only for a CRM on one person's own computer |
| `CRM_CAMPUS`                         | `off` when this copy should not read the universities' calendars                                                                                                                                      |
| `CRM_MODEL`, `CRM_ASKS_A_DAY`        | If wanted: the model Ask uses, and questions a day for each person (60)                                                                                                                               |

There are no passwords. An owner keeps the list on the People page: _adder_ (additions wait in Updates), _editor_ (saves,
approves, undoes) or _owner_ (also people and fields). The server checks every call, records every change
under the name of the account, and when two people change one value it keeps both and asks. Everything is in `private/`: one server at a time,
on a disk that stays, with a backup. To move a CRM from a Mac to the server, move that folder.

## To add

- **A field, a list term or a kind of record**: a line in `schema.json`. A column under `worked` is counted from the records
  that point at it (programs, next deadline, a season's opening, the group of a firm, the seasons it recruits for) and never typed. `groups` is the menu.
  `many` on a list field lets it hold several choices, joined by "; " in the order of the list. Which of its firm's types a program is for is
  worked out twice, for the page (`typesFor` in `ui/js/rules.js`) and for Ask (`types_for` in `engine/lookup.py`): change both.
- **A firm's job board**: an entry in `engine/boards.json`. `provider` is one of the readers in `feeds.py`.
  Without a `provider` the firm has a record and is followed by search and by people, because there is no board we may read.
- **A university's calendar**: an entry in `engine/campus.json`. `school` is the name as it is saved here, letter for
  letter (one that is not saved is passed over), `host` the calendar's address without `https://`, and `kind` what the
  calendar runs on: `uconnect` (a career office's site, with a page `/events/feed/`), `localist` (it answers at
  `/api/2/events`), `livewhale` (it answers under `/live/json/events/`) or `campusgroups` (its page `/ics_helper` gives a
  file for everyone, which goes in `file`). Then run `campus.py --try` and look for the
  host under `unread`: when it is not there, the calendar was read. Another kind of calendar is a function in
  `campus.py` and its name in `KIND`.
- **A detail read from postings** (visa, GPA, pay, tests, cover letter...): a rule in `engine/facts.py`. Raise `EDITION` there and
  every posting is read again. A detail is saved with the posting's own words, only when all its offices agree. What it says after a
  person gave another answer is shown in place of it.

## Calls

`GET /api/data` gives `{records, queue, drops, activity, sources, checkedAt, campusAt, openings, gaps}`; `gaps` is what is missing; `campusAt` is when
the calendars were last read. POST, JSON in and out: `/api/add {items, approve}` or `{message}`,
`/api/decide {id, answer: approved|rejected, url?}`, `/api/undo {id}` or `{ids: [...]}` (all of them or none), `/api/read {url}`, `/api/file` (raw bytes, name in `X-File-Name`),
`/api/check {}`, `/api/schema`, `/api/ask`, `/api/people`, `/api/mine {change}` (one person's own stars and
views, back as `mine` in the data). `GET /api/changed` gives `{version, checkedAt}`, and the page loads again when `version` moves. Schema,
Ask and People are described in `ui/README.md`. Errors are `{error}`, in plain words.

The server works out `/api/data` when it starts and about three seconds after the last change, before anyone asks (`keep_ready` in `server.py`), and reads
the job boards only after the first time. What one person starred or saved, who is signed in and when the boards were read is added to each
answer. A connection stays open for the next file, except after a call with a body. When the CRM is shared, every answer closes its connection.
