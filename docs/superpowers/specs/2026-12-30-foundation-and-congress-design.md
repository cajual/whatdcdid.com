# What DC Did: foundation and Congress (project 1 of 7)

Status: approved by Ryan on 2026-12-30. The section "Rules the records force" was added the same day after review; it refines the approved design and does not change its shape.

## Why this exists

Politics is fractured, people do not have the patience to dig, and the context that explains an event is scattered. People react to a headline without the rule or procedure behind it. Ryan's example: an appointment to a Senate committee made people angry, when the outcome followed from seniority and from how a caucus removes a member from a committee.

What DC Did shows what the federal government did, in plain language, and next to each event supplies the piece people are missing: why it works that way. Every claim links to its primary source.

Readers: people who vote but do not follow politics day to day, and younger readers aged about 15 to 20. The tone is strictly non-partisan.

## The whole product, and where this project sits

The product covers all three branches. It is seven projects, built in this order, each live before the next starts:

1. **Foundation and Congress** (this document).
2. Plain-language summaries of bills, machine-written, with automated checks against the source text.
3. Executive: executive orders, then travel and meetings with foreign governments.
4. Supreme Court: cases heard, decisions, how each justice voted. Lower courts later.
5. Agencies: who leads each one, acting officials, terms, vacancies, then activity.
6. News about members and officials, with bias labels on each article.
7. A younger-readers section: a front door for readers aged 15 to 20.

Congress is first because its data is official, structured, and free, so the format is proven on facts that are easy to get right.

## The format: three layers

Every item on the site has three layers, in this order:

```
WHAT HAPPENED          One or two plain sentences.
WHY IT WORKS THIS WAY  The rule or procedure behind it, from the explainer library.
SOURCES                The primary record. (News coverage with bias labels arrives in project 6.)
```

## Goals for project 1

- whatdcdid.com is live, with a light and dark theme toggle.
- **Bills:** every bill and resolution of the 119th and 120th Congresses, both chambers, with where it stands, its history, sponsors and cosponsors, the official Congressional Research Service summary where one exists, and a link to the record on Congress.gov. "Proposals" in the pitch is read as introduced bills and resolutions.
- **Votes:** every roll-call vote in both chambers for those Congresses: the question, the result, the party breakdown, and how each member voted.
- **Members:** everyone who served in a covered Congress, with current members marked: party, state, district, how they voted, the bills they sponsored, and their missed votes. This includes the six non-voting members of the House (the delegates and Puerto Rico's resident commissioner).
- **Explainers:** a first library of about ten, linked from the events they explain, each with a standard version and a younger-reader version.
- A methodology page that says where every number comes from and how it is computed.
- A home page that shows what Congress did recently, newest first.

## Non-goals for project 1

Machine-written summaries, news, bias labels, the executive, the courts, the agencies, accounts, comments, notifications, full-text search, committee pages, amendments as their own pages, and Congresses before the 119th.

## Anti-goals

These would make the site a failure even if it works:

- Any partisan framing, in wording, ordering, or colour.
- Any fact shown without a link to its primary source.
- Any explanation of a rule published without Ryan's approval.
- Stale data presented as current. Every page shows when its data was last updated.
- A number whose definition the reader cannot find. "Missed votes" is the example: there is no official attendance record, so the site counts roll-call votes where the member is recorded as "Not Voting", says so, and never calls it attendance.

## Approaches considered

- **A. Database-backed site (chosen).** A scheduled job pulls the official feeds into Postgres; the site renders from the database. It keeps history, survives a feed being down, and gives later projects (summaries, news, bias scans) a place to store results.
- **B. Static site with no database.** Rebuild everything from the feeds on a timer. Cheaper today, but it has nowhere to keep history or review state, so project 2 would rebuild it as A.
- **C. Fetch from the feeds on each page view.** No ingest job, but pages are slow, the 5,000 requests an hour limit becomes the visitors' problem, and nothing works when a feed is down.

Ryan deferred the choice; A is Claude's call.

## Vetting rules

Ryan deferred these; they are Claude's calls.

- **Facts publish automatically.** Counts, statuses, and positions come from official records and are shown as recorded.
- **Sentences about facts come from templates.** "The Senate passed S. 123, 62 to 38" is filled in from the data by code. The verb and the outcome come from the recorded question and result, never from the counts. No model writes text in project 1.
- **Explainers go live only when Ryan merges them.** Claude drafts each one with citations to the primary rule (chamber rules, the Constitution, Congressional Research Service reports, the chambers' own glossaries). `content/` is added to the list of paths in `CLAUDE.md` that Claude does not merge, and that change to `CLAUDE.md` is the first step of the build, before any file lands in `content/`. This is a written rule, not a machine check: Claude's pull requests are opened from Ryan's GitHub account, so GitHub cannot tell the two apart and a required-reviewer rule would block Ryan as well.
- **When the code cannot classify something, it shows the official text instead of guessing.** A bill whose stage cannot be derived shows its latest action verbatim.

## Data sources

All verified on 2026-12-30.

| Data | Source | Notes |
|---|---|---|
| Bills, actions, sponsors, cosponsors, CRS summaries, members | Congress.gov API v3 | Free key from `api.congress.gov/sign-up`; 5,000 requests an hour as documented, 20,000 by the API's own header for our key; 250 results a page; `fromDateTime`/`toDateTime` filters for incremental sync |
| House roll-call votes | House Clerk XML, `clerk.house.gov/evs/{year}/roll{NNN}.xml` | Every vote, each member's position including "Not Voting"; members keyed by Bioguide ID. `{year}` is the year the session began, not the date of the vote: a roll call held on 2 January can sit in the previous year's folder. Congress and session are read from the file's own fields, never from the vote's date |
| Senate roll-call votes | Senate XML, `senate.gov/legislative/LIS/roll_call_votes/vote{congress}{session}/vote_{congress}_{session}_{NNNNN}.xml`, with a per-session list | Each senator's position including "Not Voting"; senators keyed by LIS member ID, not Bioguide ID |

The Congress.gov API also has a House vote endpoint, but it was labelled beta and its coverage is described inconsistently, and there is no Senate equivalent. Both chambers' own XML is used so the two are handled the same way.

Things to verify at plan time, because the documentation read was incomplete or contradictory:

- A source that maps Senate LIS member IDs to Bioguide IDs. A senator whose vote cannot be mapped must fail the ingest run, not be dropped.
- The exact semantics of `fromDateTime`.
- Whether member party in the API reflects party changes; the documentation says it does not.
- Reuse terms. The API README asks for no attribution but suggests a citation; the House Clerk says its information is public and may be copied with citation; the Congress.gov page on offsite use could not be read. The site cites every source regardless.
- Member photographs carry their own attribution in the API and may be under copyright. Project 1 shows no photographs unless the terms are confirmed.

## Architecture

One repository, one language, two processes on Railway sharing one Postgres database.

- **Web service.** Renders pages on the server from Postgres. It never calls the feeds.
- **Ingest job.** Runs on a schedule. For each source it fetches what changed, validates every response against a schema, and upserts by natural key (bill: congress, type, number; vote: chamber, congress, session, number; member: Bioguide ID). The unit of failure is one source in one run: a scheduled run writes each source in a single transaction, so a response that fails validation, or a senator who cannot be mapped, rolls back that source's whole run and leaves the other sources alone. Bad data never reaches a page, and a problem with Senate votes does not stop bills or House votes. The one-off backfill is too large for one transaction; it runs in resumable batches, each its own transaction. Each run records what it fetched and when, and whether it succeeded. "Last updated" on a page reads the latest successful run of each source the page draws on, and a page built from several sources shows the oldest of those times, so a failed run never makes old data look fresh. That record, and the error when a run fails, is written outside the source's transaction so a rollback cannot erase it. A failed run exits with an error and stays on record. There are no alerts for now: Ryan decided on 2026-12-30 that a side project does not need them yet.
- **Provenance.** Every stored record keeps the URL it came from.
- **Derived facts are code with tests.** A bill's stage is derived from its actions by a fixed rule set, missed-vote rates are computed from stored positions, and template sentences are pure functions of the data. The rules these must follow are in "Rules the records force" below.
- **Backfill.** The 119th Congress is loaded once, paced to stay under the rate limit. The 120th, which convenes on 2027-01-03, is followed from its start.

### Rules the records force

The official records have cases that a simple model gets wrong. The builder completes these rules, with a recorded fixture for each case, and confirms each field name and value against real responses.

**Bill stages**

- Bills and ordinary joint resolutions follow the path to becoming law: introduced, in committee, passed one chamber, passed both, to the president, law, vetoed, veto overridden.
- "Passed both" means both chambers agreed to the same text. When each chamber has passed a different version, the stage is "chambers disagree", which links to the explainer on settling differences.
- A passage vote that fails shows "failed in the House" or "failed in the Senate".
- A joint resolution proposing a constitutional amendment never goes to the president. It has its own path, which needs two thirds of each chamber and ends at "sent to the states".
- Simple and concurrent resolutions have their own shorter path and end at "agreed to".
- A measure that had not finished when its Congress ended is shown as "died when the Congress ended", never as still in progress. That applies to nearly every unfinished 119th Congress measure from 2027-01-03. A measure both chambers had passed in the same text but that had not yet been sent to the president when the Congress ended stays at "passed both", because it can still be presented and signed (added 2026-12-30, from the review of the members and bills plan). A measure both chambers had passed when the record does not say whether the texts were the same has no stage, before or after its Congress ends, and the page shows its latest action as Congress.gov words it. Calling it "died" could be false, because it may be about to go to the president (added 2026-12-30, from the review of the stage rules). The third exception is a measure already sent to the president: it stays at "to the president" until it is signed, becomes law without a signature, is vetoed, or is pocket-vetoed, because the president can still sign it after the Congress ends. A measure that becomes law without a signature maps to the "law" stage. "Pocket vetoed" is its own final stage.

**Roll calls**

- Not every numbered roll is a yes-or-no vote. The House sequence includes quorum calls, where members are recorded as present or not, and the election of the Speaker, where each position is a candidate's name and the totals are per candidate. Every roll is stored with its type.
- Only yes-or-no questions get a party breakdown, an outcome sentence, and a place in missed-vote counts. Quorum calls and elections are shown as what they are.
- Most yes-or-no roll calls are not votes on passing a bill. They include nominations, cloture motions that need three fifths, and motions to table, where the motion carrying defeats the measure. So the outcome sentence takes its verb and its result from the recorded question and result text, never from comparing the counts, and when no template fits the question the page shows the official result verbatim.
- The set of position values differs by chamber and by roll type. It is taken from the records, and a value the schema does not know fails validation instead of being coerced.
- When the vice president breaks a tie in the Senate, that vote is recorded apart from the senators' positions. It is stored as its own field and is not one of the positions summed. The sentence uses the figures the Senate records and adds the tie-break: "confirmed 50 to 50, with the vice president voting yea to break the tie", with the verb taken from the recorded question as above. It never prints a count the record does not contain, such as "51 to 50". The fixtures include a tie-broken vote from 2025.

**Members**

- A missed-vote rate is the share of yes-or-no roll calls a member was recorded as "Not Voting", counted only over the roll calls held while that member was in office.
- The delegates and the resident commissioner cannot vote on final passage. Whether they vote in the Committee of the Whole is decided by each Congress's House rules, and the 120th adopts its rules on 2027-01-03, so nothing is assumed: their positions are stored whenever the records carry them, any rate is computed only over roll calls that list them, and their page says "cannot vote on final passage in the House". The fixtures include a roll call from a Congress in which delegates voted.
- By custom the Speaker of the House rarely votes. A bare rate would show the Speaker missing nearly every vote, so the dates of each speakership are stored, roll calls held while a member was Speaker are left out of that member's rate, and the page shows a note explaining the custom. A member who was Speaker for only part of their service keeps a rate for the rest of it. The builder confirms against a real roll call how the Speaker is recorded.
- A member with no roll calls yet shows no rate.

**Cosponsors**

- A member who withdrew as a cosponsor is listed separately with the date of withdrawal and is not counted as a cosponsor.

### Explainers

- Markdown files in `content/explainers/`, one per topic. Frontmatter is validated at build time: title, one-sentence summary, at least one primary source URL, date last reviewed, and the body of the younger-reader version.
- An event whose explainer has not been merged yet simply shows no middle layer; the mapping tolerates missing topics.
- Events link to explainers through a fixed mapping table in code, from features of the data to explainer topics: a Senate vote whose question is a cloture motion links to the cloture explainer; a bill at the committee stage links to the committee explainer. No model chooses the links.
- First set, about ten: how a bill becomes law; types of bills and resolutions; committees and how members get their seats; seniority; roll-call, voice, and unanimous-consent votes; the filibuster and cloture; passing a bill under suspension of the rules; "Not Voting" and "Present"; how the two chambers settle differences; vetoes and overrides.
- The younger-reader version is the same facts with shorter sentences, no assumed civics knowledge, and a concrete example. A reader switches between versions on the explainer; the choice is remembered. The dedicated section is project 7.

### Pages

Home (recent activity); bills list and bill page (a stage tracker, history, sponsors, summary, source link); votes list and vote page (result, party breakdown chart, every member's position); members list and member page; explainers index and explainer page; methodology.

### Look

Editorial and typography-led, in the manner of data journalism: restrained palette, generous white space, simple charts drawn as SVG on the server. Party colours follow convention and are never the only cue, so the charts work for colour-blind readers and in both themes. The visual design gets a mockup round with Ryan before the interface is built.

The mockup round happened on 2026-12-30. Ryan chose direction D: the Broadsheet's typography and layout, carrying the Ledger's figures. He asked for three things with it: a reader can drill into the detail (who voted how, the party split); diagrams and short summaries let a lay reader take in what happened quickly; and the prose is plain and does not read as machine-written. `docs/wiki/decisions-design.md` has the record.

## Stack

Claude's calls, since Ryan deferred the how. Exact versions are pinned at plan time from the registry.

- Node 26 (the current LTS), pinned in `.tool-versions`; TypeScript in strict mode; npm with a committed lockfile.
- Astro with its Node adapter for the site: it is built for content-heavy, read-mostly sites, ships almost no JavaScript to the reader, and validates Markdown frontmatter against a schema at build time. Next.js was the alternative; it offers more for interactive applications than this site needs.
- Postgres on Railway; Drizzle for the schema and committed SQL migrations.
- Zod schemas at every boundary where outside data enters.
- Vitest for tests, with recorded responses from the real feeds as fixtures. Tests never touch the network or the clock.
- Biome for lint and format.
- GitHub Actions running typecheck, lint, tests, and build, added to the `protect-main` ruleset as required checks.
- Postgres in a rootless podman container for local development.

## Operations

- Secrets (the Congress.gov key, the database URL) are Railway variables; `.env.example` lists the names.
- The web service deploys from `main`. The ingest job is a second Railway service on a cron schedule.
- **The build is not public until launch.** During the build the site is reachable only at the address Railway generates, which is not linked from anywhere. `whatdcdid.com` and `www` are attached last, when Ryan says to launch; Ryan then adds the records Railway issues to Cloudflare.
- **Launch waits for the first set of explainers.** The middle layer is the point of the product, so the explainers are drafted first, as the item with the longest lead time, and Ryan's review of them runs alongside the build.
- **Merging.** Pull requests follow the review-and-merge workflow in `CLAUDE.md` (pull request 2): Claude reviews, fixes findings, and merges what it is allowed to; Ryan merges changes to rules, checks, deploy configuration, and `content/`.
- Ryan signs up for the Congress.gov API key; it needs an email address.

## Who builds it

Ryan's decision, 2026-12-30: planning is done on Fable; implementation is delegated to subagents on Opus 5.6 by default, with Sonnet 5.6 for mechanical tasks whose plan leaves nothing to decide. This goes into the project `CLAUDE.md` with the build commands.

## Left to the builder

File layout, table design, the ingest schedule, caching, the driver, how the backfill is paced, and the order of work, within the rules above.

## Done means

- The first set of explainers is merged, each in both versions.
- The site is live at whatdcdid.com over HTTPS in both themes.
- For a sample of bills, votes, and members chosen before the build, the site matches Congress.gov, the House Clerk, and the Senate exactly, and each page links to the record it came from.
- An ingest run of one source, fed a malformed response, commits nothing from that source and changes no page.
- For every yes-or-no roll call, the stored positions sum to the chamber's recorded totals, and a tie broken by the vice president is reported as such, with the vice president's vote kept out of that sum.
- A failed ingest run leaves a record of the failure.
- CI is required on `main` and passes.
