# Running and maintaining the shared CRM

For whoever looks after the CRM on a server. No one person's computer or account is needed once the list under
"Accounts" is done. `README.md` says how the code is laid out.

## Start it

Needs a Linux server that is always on, with Docker and its Compose plugin, about 2 GB of memory and 5 GB of disk, and
an https address that only this app uses.

1. Copy `crm/server.env.example` to `crm/server.env` and fill it in. `README.md`, "Shared", says what each line means.
2. For Microsoft accounts (Outlook at work): in the Microsoft Entra admin center, App registrations, New registration.
   Choose the single-tenant account type, and add the redirect address `https://YOUR-ADDRESS/auth/back` for the platform
   Web. Its Overview page has the client ID and the tenant ID; make a client secret there too. With Google accounts,
   register a web application with the same redirect address.
3. From the top folder of the repository: `docker compose -f crm/compose.yaml up -d --build`
4. Have your web server pass that https address to `http://127.0.0.1:4310`, with the `Host` header unchanged and no
   buffering (Ask answers as it goes), and allow 6 minutes for an answer. In nginx: `proxy_set_header Host $host;
proxy_buffering off; proxy_read_timeout 360s; client_max_body_size 50m;`
5. Check Ask: `docker compose -f crm/compose.yaml exec crm python crm/engine/ask.py`. It says whether Ask can work, and
   whether its commands are kept away from everything but the records. On Ubuntu 23.10 or later it may say that Codex
   cannot close off its commands. Then the server has to allow unprivileged user namespaces
   (`kernel.apparmor_restrict_unprivileged_userns=0`), or go without Ask.

The server needs to reach the job boards, the universities' calendars, Google or Microsoft, and OpenAI or DeepSeek.
Nothing needs to reach the server but its web server. There is one container, no database, and one copy at a time.

## Day to day

| To do                                              | How                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add or remove a person, or change what they may do | People page, by an owner. Keep two owners                                                                                                                                                                                                                                           |
| See whether it runs                                | `/healthz` answers `{"ok": true}`. `docker compose -f crm/compose.yaml logs crm` has the rest                                                                                                                                                                                       |
| See which job boards answer                        | Updates page                                                                                                                                                                                                                                                                        |
| See which university calendars answer              | `docker compose -f crm/compose.yaml exec crm python crm/engine/campus.py --try` reads them all and saves nothing. The ones that did not answer are under `unread`. The foot of the menu says when they were last read                                                               |
| Stop reading those calendars and programs' pages   | `CRM_CAMPUS=off` in `server.env`, then the start command again                                                                                                                                                                                                                      |
| Give a firm its logo                               | Name the picture after the record's ID, `logos/FRM-001.png` (or svg, jpg, webp), then `tar -cz logos \| docker compose -f crm/compose.yaml exec -T crm tar -C crm/private -xz`. Without one, its first letter is drawn                                                              |
| Back up, every night                               | `docker compose -f crm/compose.yaml exec -T crm flock crm/private/.lock tar -C crm/private -cz . > crm-$(date +%F).tgz`, kept on another machine. It holds everything, so guard it like the CRM                                                                                     |
| Bring a backup back                                | `docker compose -f crm/compose.yaml down`, then `docker compose -f crm/compose.yaml run --rm -T crm tar -C crm/private -xz < FILE`, then `up -d`                                                                                                                                    |
| Move a CRM from someone's Mac here                 | Close it there. `tar -C crm/private -czf mac.tgz .` on the Mac, then bring it back here as above, once, before anyone uses this one                                                                                                                                                 |
| Bring in the original workbooks                    | Nothing to do: they are in `crm/data/` and load at the first start, signed `XLSX`, which Ask does not read. To add a newer workbook, load it on a Mac copy, run `python3 -B crm/engine/workbooks.py` there, commit, then update here. The shared page refuses records signed `XLSX` |
| Update it                                          | `git pull`, then the start command again. The records are in the volume `recruiting-crm_private` and stay                                                                                                                                                                           |

Never run `docker compose down -v`: `-v` deletes the records.

## Changing the code

- Work on a branch and push it. Its tests run by themselves; merge when they pass.
- The repository is public, and a commit shows the address of its author for good. Give commits a `noreply` address:
  `git config user.email` with the one GitHub shows under Settings, Emails. A check fails any other address.
- GitHub signs the merge button, and the test merge it makes for every open pull request, with the address of the person,
  unless "Keep my email addresses private" is on there. Without that, open no pull request and merge on your computer:
  `git merge --no-ff BRANCH`, check `git log -1 --format='%ae %ce'`, then push.
- The history was rewritten on 24 December 2026. A copy from before that is cloned afresh, never merged; the check fails it.

## Each year

- **A new season**: an owner adds `Summer 2030` and `Full-time 2029` to the Cycle choices on the Fields page (or in
  `schema.json`). The updater recognizes that year in titles from then on, and searches move along with it.
  Then change the seasons in the two opening columns on Firms: `worked`, under `firm` in `schema.json`.
  When students start to apply for a later summer, change `now` under `program` there. The updater takes new postings from the
  season before that one on. Older seasons stay in the choices for the records that have them.
- **Sign-in secret**: Microsoft's run out after 24 months at most. Put the new one in `server.env` and start again.

## When something stops

| What you see                                         | What it is                                                                                                                                      |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| A board says it turned the reader away               | The site shows a bot check. It tries again later by itself. Do not work around it: check that firm by hand                                      |
| One board has an error for days                      | The firm changed its careers site. Find its new board and change its entry in `engine/boards.json` or `engine/feeds.json`                       |
| A university's events stop coming                    | It changed its calendar. Find the new address and change its entry in `engine/campus.json`. `README.md`, "To add", says what goes in one        |
| Ask says Claude answers only on your own computer    | `CRM_ASK` is `claude`, which uses one person's sign-in. Set it to `codex` or `deepseek`                                                         |
| Ask says it has no working key, or reached its limit | The key in `server.env`, or the limit or balance at OpenAI or DeepSeek                                                                          |
| Ask fails after an update of Codex                   | The version is in `Dockerfile`. Go back to the last one that worked                                                                             |
| Nobody can sign in                                   | The secret ran out, or the redirect address at Google or Microsoft is not exactly `CRM_ORIGIN/auth/back`                                        |
| The only owner left the company                      | `docker compose -f crm/compose.yaml exec crm python crm/engine/people.py NEW@ADDRESS` makes that account an owner, who then removes the old one |

## Changing it

Python's own library and plain JavaScript: nothing to install and no build. Run the tests before every change goes out
(`README.md` and `ui/README.md` list them); they use invented records and no network. Most changes are one line in
`schema.json` (a field, a choice, a filter, a kind of record), one entry in `engine/boards.json` (a job board) or one in
`engine/campus.json` (a university's calendar).

### With Claude Code

Written for Claude Opus 5.6 in December 2026. Any other way of changing the code works too.

- **Say what has to be true at the end, not the steps**: what is wrong or missing, how to tell that it is fixed, and what
  must stay as it is. For something slow, ask for the time before and after.
- **For a screen, give the picture itself**, a screenshot or a sketch, and ask what in it does not match the app. Use
  invented records: a picture of the real ones shows people's details.
- **Say how much to test.** This model checks its work more than earlier ones, which takes longer. While it works, the tests
  for what changed are enough; all of them run once, before the change goes out. For a small fix, say so. For anything
  that touches how records are saved (`engine/store.py`) or who may do what, ask for more.
- **For a screen people will use, ask for a second look** by a fresh agent, two rounds at most. Then look at it yourself:
  the tests find overlap and movement, not whether it looks right.
- **Start at medium effort.** Go lower for small things that are quick to check.
- **Put a rule that always holds in a file**, here or in a `CLAUDE.md`, not in one conversation.

This is about changing the code. Which model answers in Ask is a separate setting, `CRM_MODEL` (`README.md`).

## Code from others

| What                                                                                                             | From                                                                                                                                                                                                                                 | License                                                                                            |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| The bar to write a question in, and how an answer moves while it is on its way: `composer.js` and `composer.css` | The input bar, the turning ring, the shimmer, the marks beside a conversation and the button to its end of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), version 0.3.0-rc.5, rewritten by hand without its framework. None of its name, logo or brand artwork is used | MIT, Copyright (c) 2026 DeepSeek. The notice is at the top of both files and has to stay with them |

## Accounts

What has to belong to the company, and not to a person:

| What                                    | Now                                                                                                                                              | Has to become                                                                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| The code                                | The public repository WallStreetPrep-CRM on one person's GitHub                                                                                  | A repository of the company. GitHub can transfer this one: Settings, General, Transfer ownership. The name, address and history stay |
| Reading the job boards                  | The server does it by itself. A scheduled task on one person's Claude account also writes `crm/data/`, which fills a new CRM the first time. After that only its web-search finds are taken over, once a day, where the app runs from a git clone | Turn that task off once the server runs                                                                                              |
| Reading the universities' calendars     | The server does it by itself, with no account                                                                                                    | Nothing to do                                                                                                                        |
| Ask                                     | On one computer, that person's Codex or Claude sign-in                                                                                           | An OpenAI key of the company, with a monthly limit, or a DeepSeek key if the company agrees to that                                  |
| Sign-in                                 | None on one computer                                                                                                                             | An application in the company's Google or Microsoft account                                                                          |
| The address, the server and the backups | None                                                                                                                                             | The company's                                                                                                                        |

The tests run on GitHub with every change (`.github/workflows/tests.yml`). To take only the CRM somewhere else, copy the
folder `crm/` without `crm/private/`: it needs nothing outside it.
