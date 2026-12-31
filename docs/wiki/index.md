# Wiki index

- [Architecture](architecture.md): the web server and the ingest command, how a source runs and fails, why it fetches before it writes, the limits on a run, why eight records are fetched at once, how bills are loaded, how "last updated" is computed, what a page does when the database fails, and how to add a source.
- [Data model](data-model.md): what each table for members and bills holds and where it comes from, which columns stay empty until the detail is fetched, the rules for a bill's stage, and how the ingest decides what to fetch.
- [Congress.gov API](integration-congress-api.md): the endpoints used, how the key is sent, the limits, what a failed request does, and how the responses differ from what you might expect.
- [Infrastructure](infrastructure.md): where the repo, domain, DNS, and hosting live and how they connect.
- [Decision: hosting on Railway](decision-hosting.md): why Railway, and what was rejected.
- [Conventions](conventions.md): the rules for tests and dependencies, how the browser tests get their data and their clock, how to run the local database, and why Biome is configured as it is.
- [Design: foundation and Congress](../superpowers/specs/2026-12-30-foundation-and-congress-design.md): the approved design for project 1, with the product's purpose, the seven-project order, and the vetting rules.
- [Plan: members and bills data](../superpowers/plans/2026-12-30-members-and-bills-data.md): the next plan to build, with what was checked against the Congress.gov API before writing it.
- [Writing guide](../writing-guide.md): how prose in this repository and on the site is written, and the machine-writing habits to avoid.
- [Log](log.md): append-only record of changes to this wiki.
- [Decisions: visual design](decisions-design.md): the mockup round, the direction Ryan chose, and what he asked for with it.
- [Page frame and design tokens](page-frame.md): how the themes switch, why the party colours and fonts are what they are, and what a new page passes to the layout.
- [Words and figures on pages](page-words.md): the functions that produce the site's own text, the wording rules for stages, what the stage tracker marks, and what a member's seat says.
- [The bill page](bill-page.md): what each section shows, where it comes from and when it is left out, why the party split has one bar for each party, and how the outside HTML of a summary is made safe.
- [The bills list](bills-list.md): how the stage chart is scaled and what it leaves out, how a row marks a stage that may be behind, what the filters accept and offer, and what the page says when a list is empty.
- [The members pages](members-pages.md): who the party figures count, when a member is marked as no longer serving, what a member's page shows and leaves out, and what its counts cover.
- [Queries for pages](queries.md): which Congress a member is described as of, how the stage rule is kept the same in SQL, how lists are ordered, what the counts leave out, why each call reads from one snapshot, what a query does with a value no row can have, and what the indexes are for.
