# WallStreetPrep-CRM

The recruiting CRM: firms, programs, clubs and universities, with job boards it reads by itself.

- `crm/` is the app. [crm/README.md](crm/README.md) explains it, and [crm/MAINTAINING.md](crm/MAINTAINING.md) says how to run it for a team.
- `resume-builder/` and `src/data/` hold the four files the app reads from outside its folder: the job board readers and list, the firms and the US locations.

To open it on a Mac, double-click `crm/Start Recruiting CRM.command`. To run its tests:

    python3 -B -m unittest discover -s crm/tests

What people add stays in `crm/private/` on their own computer. Git leaves that folder out. Workbooks, records loaded from them and logos never go in this repository.
