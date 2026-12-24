# WallStreetPrep-CRM

Wall Street Prep's recruiting CRM: firms, programs, clubs, universities, interview questions and prep material. It reads
the firms' own job boards by itself, and Ask answers questions about what is in it.

    git clone https://github.com/clementeschuster74-ops/WallStreetPrep-CRM.git
    cd WallStreetPrep-CRM
    python3 -B crm/engine/server.py

Then open http://127.0.0.1:4310. On a Mac you can double-click `crm/Start Recruiting CRM.command` instead: it
opens the page, and the CRM keeps running until you double-click `crm/Stop Recruiting CRM.command`. It needs Python 3.12 or
later, and nothing else to install. Ask also needs Codex, signed in once with `codex login`, or a DeepSeek key.

- [crm/README.md](crm/README.md): what is where, the rules, and how to add a field, a firm or a job board.
- [crm/MAINTAINING.md](crm/MAINTAINING.md): how to run it for a team, look after it and hand it over.

This repository is public. It holds the code, public job postings, and the records and logos from Wall Street Prep's own
workbooks. What people add in the app stays in `crm/private/` on their own computer, which git leaves out.
