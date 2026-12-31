# Members and bills pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the members and bills the ingest has loaded: a home page of recent activity, a bills list, a page for each bill, a members list, a page for each member, and a methodology page.

**Architecture:** Astro pages rendered on the server for each request. A page calls one query function, which reads Postgres through Drizzle and returns plain data; pure functions turn that data into the words and figures shown; components only lay them out. No client-side framework: the only script is the theme toggle that exists already. Diagrams are HTML and SVG drawn on the server.

**Tech Stack:** Astro 7.5.5 with `@astrojs/node`, TypeScript, Drizzle, Postgres 18, Vitest, Playwright (added in Task 1), plain CSS with custom properties.

**Spec:** `docs/superpowers/specs/2026-12-30-foundation-and-congress-design.md`. This is plan 2b of project 1. Plan 2a (`2026-12-30-members-and-bills-data.md`) loaded the data. Votes are plan 3 and explainers plan 4, so this plan builds no vote page and no explainer page.

## Global Constraints

- **The three layers, in this order:** WHAT HAPPENED, WHY IT WORKS THIS WAY, SOURCES. The middle layer is left out when no approved explainer exists, which is every page in this plan. Do not write a stand-in for it.
- **No machine-written prose about what a bill does or means.** A sentence the site writes is built from a fixed template and stored fields only (a stage, a date, a name, a count). Text from Congress.gov (titles, action text, CRS summaries) is shown as it came, and labelled as theirs. The site does not reword an action.
- **An action with no text.** Congress.gov records some actions without text, so `bill_actions.text` and `bills.latestActionText` can be null. Wherever an action is shown, a null text is shown as the muted phrase "Congress.gov recorded no text for this action", never as an empty entry and never as the word "null".
- **What a page calls a bill's stage** is one of four things, worked out in one function, `displayStage(bill)`, and never by a page: `not-loaded` when the detail has not been fetched (`detailVersion` is null), shown as "Waiting to be loaded"; `no-actions` when the detail is stored and Congress.gov records no action for it (a reserved number: `deriveStage` gives these `introduced`, but nothing was introduced, so the stored stage is not used), shown as "No actions recorded"; the stored stage; or `none` when the stored stage is null, shown as "No stage determined". The first, second, and last get no `whatHappened` sentence and no tracker. Charts, figures, and the `stage` filter use the same four, so a bill that is waiting to be loaded is never counted as one whose record settles nothing. While any bill of the Congress shown is `not-loaded`, the home page and the bills list say how many are still being loaded, next to the figures.
- **A stage that is null is never filled in.** The page says "No stage determined" and shows the latest action as Congress.gov words it. Never infer a stage in a page.
- **Every fact links to its primary source.** A bill page links to `bills.sourceUrl`; a member page to `members.sourceUrl`. A bill whose detail has not been fetched has no `sourceUrl`: build the Congress.gov address from Congress, type, and number in one function, and test it against stored `sourceUrl` values.
- **No partisan framing in wording, ordering, or colour.** Lists order by date, number, or name, never by party. Party colours follow convention (Democratic blue, Republican red, others grey) and are never the only cue: every coloured mark also carries a letter or a label. Both parties' marks pass WCAG AA contrast against the background in both themes.
- **Stale data is never presented as current.** Every page shows "Data last updated" from the sources it draws on (`members`, `bills`), through the existing `lastUpdated(db, sources)`. A bill with `needsDetail` set shows a note that an update is waiting to be loaded.
- **Look:** direction D from the mockup round, which Ryan chose on 2026-12-30: the Broadsheet's typography and layout with the Ledger's figures. Colours from the mockup: light `bg #ffffff`, `fg #111111`, `muted #555555`, `rule #cfcfcf`; dark `bg #141414`, `fg #f2f2f2`, `muted #b0b0b0`, `rule #444444`. Ryan also asked for drill-down into the detail and for diagrams and short summaries a lay reader can take in quickly.
- **Plain words.** Read `docs/writing-guide.md` before writing any text a reader sees, including labels, and check it against "Before you hand it over". Say "Representative" and "Senator", "the House" and "the Senate", "became law", not "enacted".
- **Dates** are shown as `July 4, 2025`, in UTC for timestamps and as the calendar date for stored dates (a stored date has no time zone and must not shift by a day).
- **Security:** CRS summaries are HTML from an outside source. They are sanitized to an allowlist before `set:html` (Task 5). No other outside text is rendered as HTML. Address and query parameters are validated with zod before they reach a query, with bounds on every one: the Congress in a bill's address must be a covered Congress (404 otherwise), a bill number is from 1 to 99,999, and a page, on any paged list, is from 1 to 10,000, both far above anything real and far below what a Postgres `integer` holds. An invalid one gives a 404 or the default, never an error page.
- **Tests** do not depend on wall-clock time, randomness, network, or order. Pages take the time from one injectable place.
- **Dependencies** are pinned exactly, with the lockfile committed. Each task that adds one says so in its report.
- **Which Congress a page shows.** A list or a figure is for one Congress. The address carries it as `?congress=119`, validated against the covered Congresses that have started; without it, or with a value that is not one of them, the page shows the newest covered Congress that has started, by `now()`. Every such page names the Congress in its heading and, once more than one covered Congress has started, has a visible switch between them. A Congress with no bills yet (the 120th in its first days) shows an empty list with a sentence saying so, not an error. `currentCongress(now)` lives beside `coveredCongresses` in `src/congress/congresses.ts`.
- **Errors.** A page runs its queries in its own frontmatter, as the home page does, so that the existing `handleRequest` in `src/lib/unavailable.ts` can turn a database that cannot be reached into a 503. Any other error stays a 500: do not wrap queries so that a bug is reported as an outage.

## Review Focus

1. **A bill that has only been listed** (no detail yet: no sponsor, no actions, null stage, null `sourceUrl`). Its page must render, say an update is waiting, and link to Congress.gov. Task 5.
2. **A reserved bill number** (no actions at all, null latest action). Its page must render with "No actions recorded", no sentence saying it was introduced, no tracker, and no empty history heading; the chart counts it apart. Tasks 4 and 5.
3. **A member with no party record or no term in a covered Congress** (detail failed or not yet fetched). Their page must render with what is known and no "undefined"; the list leaves them out, because without a term they cannot be placed in a Congress. Tasks 4 and 7.
4. **A summary carrying markup outside the allowlist** (a script, an event handler, a link with a `javascript:` address). It must come out inert. Task 5.
5. **A page number or filter that does not exist** (`?page=9999`, `?stage=nonsense`, `/bills/119/xx/1`, `/bills/119/hr/0`). 404 or the default list, never a 500. Tasks 5 and 6.

---

### Task 0: Record the chosen direction

**Files:**
- Modify: `docs/superpowers/specs/2026-12-30-foundation-and-congress-design.md` (the "Look" section)
- Create: `docs/wiki/decisions-design.md`; modify `docs/wiki/index.md`, `docs/wiki/log.md`

- [x] **Step 1:** In the spec's "Look" section, add that the mockup round happened on 2026-12-30, that Ryan chose direction D, and what he asked for with it (drill-down, diagrams, short summaries, plain prose that does not read as machine-written). Done in the commit that adds this plan.
- [x] **Step 2:** Write `docs/wiki/decisions-design.md`: the five directions shown, which was chosen and why the others were not (in Ryan's words where he gave them), the colours, and the address of the canvas. Done in the same commit.

### Task 1: Browser tests and a seeded database

**Files:**
- Create: `playwright.config.ts`, `e2e/home.spec.ts`, `e2e/seed.ts`, `e2e/fixtures.ts`
- Modify: `package.json` (`@playwright/test`, scripts `e2e` and `e2e:install`), `.github/workflows/ci.yml` (a second job, `e2e`), `.gitignore`, `CLAUDE.md` (the command), `docs/wiki/conventions.md`

**Interfaces:**
- Produces: `npm run e2e` builds the site, starts it against the test database on a fixed port with the clock fixed by `E2E_NOW` at `2026-12-15T12:00:00Z`, inside the 119th Congress, for every spec (what a page does once the 120th has started is covered by unit tests of `currentCongress` and of the function that picks the empty-list sentence, because one server has one clock), seeds that database, and runs the specs in Chromium. `seedDatabase(db)` in `e2e/seed.ts` empties the data tables and loads a small fixed set: at least H.R. 1 with its actions, a bill that has only been listed, a reserved number, a resolution that was agreed to, a bill with a CRS summary and cosponsors from both parties, a bill whose newest action has no text, the members those bills name, and one succeeded `ingest_runs` row each for `heartbeat`, `members`, and `bills` with a fixed `finishedAt`, so "Data last updated" has a time to show. Bill rows, actions, and summaries come from the recorded fixtures in `test/fixtures/congress/` where one exists, parsed through the real schemas. The fixtures do not cover everything: only two member details are recorded and neither is named by a seeded bill, and H.Res. 214 has its actions but no detail. Those rows (every seeded member with a party and a term, and that resolution's bill row) are hand-built in `e2e/fixtures.ts`, with real names and IDs. Later tasks add rows to it.
- Produces: the browser tests' own database. `E2E_DATABASE_URL` (added to `.env.example`) names a database separate from the one Vitest uses, because both empty their tables and would delete each other's rows if run together. The e2e setup creates that database if it is missing, applies the migrations with `applyMigrations`, then seeds.
- Produces: `src/lib/now.ts` exporting `now(): Date`, which returns `new Date(process.env.E2E_NOW)` when that is set and the real time otherwise. Pages call it; nothing else reads the clock.

- [ ] **Step 1:** Add `@playwright/test`, pinned. Read its installed docs for `webServer`, `use.baseURL`, and `colorScheme` before configuring.
- [ ] **Step 2:** Write `e2e/home.spec.ts`: the home page answers 200, has the site name as its `h1`, shows "Data last updated" with the exact time the seed set, and the theme toggle switches `data-theme` and survives a reload. Run it. Expected: FAIL until the config and the seed exist.
- [ ] **Step 3:** Write the config and the seed. The server is `npm run build && npm start` with `DATABASE_URL` set to `E2E_DATABASE_URL`. The e2e run must refuse to touch a database whose name does not end in `_test`.
- [ ] **Step 4:** Run `npm run e2e`. Expected: PASS.
- [ ] **Step 5:** Add the `e2e` job to CI (its own Postgres service, `npx playwright install --with-deps chromium`, upload the report on failure) and add `e2e` to the `protect-main` ruleset as a required status check, as `CLAUDE.md` requires for a new job. This step is the lead's, not a subagent's.
- [ ] **Step 6:** `npm run check`, commit as `test: add browser tests against a seeded database`.

### Task 2: The page frame and the design tokens

**Files:**
- Create: `src/styles/tokens.css`, `src/styles/base.css`, `src/components/SiteNav.astro`, `src/components/Sources.astro`, `src/components/PendingNote.astro`, `src/components/CongressSwitch.astro`, `src/lib/congress-param.ts` and its test
- Modify: `src/layouts/Base.astro`, `src/components/LastUpdated.astro`, `src/congress/congresses.ts` and its test, `e2e/home.spec.ts`

**Interfaces:**
- Produces: CSS custom properties `--bg`, `--fg`, `--muted`, `--rule`, `--party-d`, `--party-r`, `--party-other`, with the Global Constraints' values, switched by `[data-theme]` and by `prefers-color-scheme` when no choice is stored. A type scale and spacing scale as properties. `Base.astro` props: `title: string`, `description?: string`, `lastUpdated: Date | null`, `sources: string[]` (names shown beside "Data last updated", such as "Congress.gov").
- Produces: `<Sources items={{ label: string; href: string }[]} />`, the third layer, rendered as a list under the heading "Sources". `<PendingNote />`, the sentence shown on a bill with an update waiting.
- Produces: `currentCongress(now: Date): number` in `src/congress/congresses.ts`, the newest covered Congress that has started. `congressFromParam(value: string | null, now: Date): number` in `src/lib/congress-param.ts`, which returns the value when it is a covered Congress that has started and `currentCongress(now)` otherwise. `<CongressSwitch current={number} now={Date} />`, links to the same page for each covered Congress that has started, keeping every query parameter except `page`, with the one shown marked; it renders nothing when only one has started. `emptyListSentence(congress, now)`, the sentence a list shows when its Congress has no rows yet. `SiteNav` takes its links from one list in `src/lib/site.ts`, which starts with the home page only: **each later task adds the link for the page it builds**, so no commit has a link to a page that does not exist.

- [ ] **Step 1:** Write unit tests: `currentCongress` is 119 one second before the 120th starts and 120 at its start; `congressFromParam` for `"119"`, `"120"` before and after its start, `"7"`, `"abc"`, and null. Extend the browser test: every nav link answers 200; the page has one `h1`, a `main`, and a skip link; text and party marks meet AA contrast in both themes (compute the ratio in the test from the resolved colours). Run it. Expected: FAIL.
- [ ] **Step 2:** Build the tokens, the base styles, and the components. System font stacks only: a serif stack for headings and body, a sans stack for labels and figures. No web font request.
- [ ] **Step 3:** Run `npm run e2e` and `npm run check`. Commit as `feat: add the page frame and design tokens`.

### Task 3: Words and figures

**Files:**
- Create: `src/lib/format.ts`, `src/lib/format.test.ts`, `src/lib/stages.ts`, `src/lib/stages.test.ts` (with `displayStage` and its four cases, including a stored `introduced` with no latest action giving `no-actions`)

**Interfaces:**
- Produces, all pure:
  - `billLabel(type: BillType, number: number): string`: `H.R. 1`, `S. 5`, `H.J.Res. 93`, `S.J.Res. 33`, `H.Con.Res. 14`, `S.Con.Res. 22`, `H.Res. 214`, `S.Res. 29`.
  - `billPath(congress, type, number): string`: `/bills/119/hr/1`. `congressGovUrl(congress, type, number): string`: the bill's address on `www.congress.gov`, in the form stored `sourceUrl` values have.
  - `formatDate(date: string): string` for a stored `YYYY-MM-DD`, giving `July 4, 2025` with no time-zone shift.
  - `ordinal(n: number): string`: `119th`, `121st`, `122nd`, `123rd`, `111th`.
  - `memberTitle(chamber, memberType): string`: `Representative`, `Senator`, `Delegate`, `Resident Commissioner`. `partyLetter(abbreviation): string` and `partyName`. `seat(stateCode, district | null, chamber): string`: `Texas, 19th district`, `Pennsylvania`, and the name alone, `Wyoming`, for a House member with no district.
  - `stageLabel(stage: BillStage): string`, one short plain phrase for each value of `billStages`. `veto-overridden` reads as a bill that became law over a veto.
  - `stageSteps(kind: { type: BillType; isAmendment: boolean }, stage: DisplayStage): { label: string; state: "done" | "current" | "todo" | "ended" }[]`: the steps a measure of that kind goes through (a simple resolution has no second chamber and no president; a concurrent resolution has no president; a constitutional amendment goes to the states and not to the president), with the current one marked. `isAmendment` comes from the rule `deriveStage` already uses on the title: export it from `src/congress/bill-stage.ts` as `isConstitutionalAmendment(type, title)` and call that, so the page and the stage cannot disagree. `DisplayStage` is what `displayStage` returns (Task 4 defines it; it lives in this file, so build it here), and callers pass that, never the stored stage. `none`, `not-loaded`, and `no-actions` return an empty list, so the page shows no tracker. A stage that ends the path at a known step (`failed-house`, `failed-senate`, `vetoed`, `pocket-vetoed`) marks that step as `ended`. `died` returns an empty list: the stage does not say how far the bill got, so the page shows the stage label and no tracker. When only the second chamber's passage stands (`passed-senate` for a House measure, because the House took back its own), that chamber is `current` and the first chamber is `todo`, so a `todo` step can come before the current one. A `todo` step means only that the stage does not show the step as reached; it is not a claim that the step did not happen. A stage names one thing, so a rare history can leave a standing passage unshown (a first chamber that vacated its passage and then failed a new vote, while the second chamber's passage stands, gives `failed-house` with the Senate `todo`). The tracker is a picture of the stage, and the History list under it is the record. A stage that is not on the path of the kind given also returns an empty list, with one exception that follows `deriveStage`: `law` and `veto-overridden` on a measure whose title reads as an amendment use the ordinary joint-resolution path, because a law number outranks the title rule.
  - `whatHappened(bill: { type, number, laws }, stage: DisplayStage): string | null`: one sentence from a fixed template per stage, such as `H.R. 1 became law.` or `H.Res. 214 was agreed to by the House.` Null for `none`, `not-loaded`, and `no-actions`, so a reserved number, whose stored stage is `introduced`, gets no sentence. `stageLabel` takes a `DisplayStage` too and has a label for all of its values. **The sentence carries no date.** The only dated action a bill row holds is the latest one, which is often not the event the stage names: H.R. 139's latest action is the Senate receiving it, weeks after the House passed it. The page shows the introduction date and the latest action, each with its own date and label, beside the sentence. Templates use only the fields named.

- [ ] **Step 1:** Write the tests: every value of `billTypes` and `billStages` has a label (iterate the arrays, so a new value fails the test until it has one); the examples above; `formatDate("2025-07-04")` is `July 4, 2025` whatever `TZ` the test runs under; `stageSteps` for each type and each stage, including null, the four early endings, `died` (empty), a stage off the path (empty), an amendment-titled resolution at `law` (the ordinary path), and a joint resolution that proposes a constitutional amendment at `in-committee` (its steps end at the states and have no president); `whatHappened` for each stage; `congressGovUrl` equals the `legislationUrl` in three recorded bill fixtures of different types.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** `npm run check`, commit as `feat: add labels, dates, and stage steps for pages`.

The stage labels and the `whatHappened` templates are text a reader sees. The report lists every one, so Ryan can read them in one place.

### Task 4: Queries

**Files:**
- Create: `src/queries/bills.ts`, `src/queries/members.ts`, `src/queries/home.ts`, and a `*.db.test.ts` beside each

**Interfaces:**
- Consumes: `displayStage(bill: { stage, detailVersion, latestActionDate }): DisplayStage` from Task 3's `src/lib/stages.ts`, where `DisplayStage` is `BillStage | "none" | "not-loaded" | "no-actions"`. Every row a query returns carries its `displayStage`, so no page works it out.
- Produces: the same grouping in SQL for the counts and the filter, with a database test that the two agree on a seeded bill of each kind.
- Produces, each taking `db: Db` first and returning plain objects (no Drizzle types leak out):
  - `getBill(db, { congress, type, number }): Promise<BillPage | null>`: the bill, its sponsor (name, party letter, state, chamber, or null), actions newest first each with `sourceSystemName`, cosponsors in the order stored with name, party, state, and withdrawn date, the newest summary, and `pending: boolean` from `needsDetail`. "Newest summary" is the one with the latest `actionDate`, ties broken by the higher `position`; `updateDate` is not used, because CRS revises old summaries (in the recorded H.R. 1, the committee version was updated months after the passed version).
  - `listBills(db, { congress, stage?, type?, page }): Promise<{ items: BillRow[]; total: number; page: number; pages: number }>`: 50 a page, newest latest action first with bills that have no latest action last (`nulls last`: Postgres puts nulls first in a descending sort, and a reserved number has none), then by type and number so the order is total. `stage` accepts a stage, `"none"`, `"not-loaded"`, `"no-actions"`, or `"became-law"`, which is `law` and `veto-overridden` together: a bill passed over a veto became law too, and `deriveStage` gives it the more specific stage.
  - `stageCounts(db, { congress, type? }): Promise<{ stage: BillStage | "none" | "not-loaded" | "no-actions"; count: number }[]>`, grouped as `displayStage` groups, with the same `type` filter as the list, so the chart and the list always describe the same bills.
  - `listMembers(db, { congress, chamber?, state? }): Promise<MemberRow[]>`: name, title, party, seat, `currentMember`, ordered by last name then first name. A member belongs to a Congress through `member_terms`, and the title and seat come from the member's last term **in the Congress asked for**, so a Representative of the 119th who becomes a Senator in the 120th is a Representative in the 119th list. The `chamber` and `state` filters apply to that term. A member with no stored term (the detail failed or has not been fetched) cannot be placed in a Congress and is left out of the list; their own page still renders.
  - `getMember(db, bioguideId): Promise<MemberPage | null>`: the member, terms in covered Congresses, party history, and counts of bills sponsored and cosponsored. The cosponsored count leaves out rows with a `withdrawnDate`, as `docs/wiki/data-model.md` requires of a current count, so it agrees with the bill pages. `listSponsored(db, bioguideId, page)`.
  - `recentActivity(db, { congress, limit }): Promise<ActivityRow[]>`: the bills of that Congress by latest action date, newest first, with the action text as stored. A bill with no latest action date is left out. The text can be null while the date is set; the row is kept and the text stays null.
- **A member is described as of the Congress in question.** `partyDuring(parties, congress)` is the last entry of `memberParties` whose `startYear` is before the year the next Congress starts (for the 119th, which sat from 2025, a `startYear` of 2025 or 2026; a record starting in 2027 belongs to the 120th, although stored terms give the 119th an end year of 2027). The chamber and seat are from a term in that Congress: where the member has more than one, as a Representative who moved to the Senate in mid-Congress does (the recorded `member.H001082.json` has two 119th terms), `getBill` takes the term whose chamber is the bill's `originChamber` and falls back to the last term only when none matches, and `listMembers` takes the last term, or under a `chamber` filter the term in that chamber. `listMembers` uses the Congress asked for; `getBill` uses the bill's Congress for the sponsor and every cosponsor, so a member who later changes chamber or party does not change how an earlier bill reads. On the member's own page they are as of the newest covered Congress the member has a term in.
- Every list has a total order. `recentActivity` breaks ties on the date by type and number, as `listBills` does. `listSponsored` spans Congresses and can hold reserved numbers, so it orders by latest action date, newest first with nulls last, then Congress (newest first), type, and number.

- [ ] **Step 1:** Write the database tests with hand-built rows: each function's happy path; `getBill` for a listed-only bill, a reserved number, a bill whose sponsor has no party record, a sponsor who changed chamber and party after the bill's Congress, a sponsor with a House term and then a Senate term in the bill's own Congress (a House bill reads Representative), a party record that starts in the year the next Congress starts (not used for the earlier Congress), and two summaries whose `updateDate` order is the reverse of their `actionDate` order; `recentActivity` and `listSponsored` with tied dates, twice, giving the same order; `listSponsored` with the same type and number in two Congresses on one date, and with a reserved number (last); `listBills` paging (page beyond the end returns no items and the right `pages`), each filter, and a stable order when dates tie; `listMembers` leaves out a member with no terms, and gives a member who changed chamber between two Congresses the title and seat of the Congress asked for, under the right `chamber` filter; a member with a House term then a Senate term in the Congress in session is `serving` under `chamber=senate` and not under `chamber=house`; `listBills` and `recentActivity` with a reserved number (last in the first, absent from the second) and with an action whose text is null; `getMember`'s cosponsored count leaves out a withdrawn row; `getMember` for an unknown ID (null).
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement, with one query per function where a join does it, and no query inside a loop. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Run `explain analyze` on `listBills` and `recentActivity` against the local database (about 21,000 bills) and add an index in a migration if either scans the table for a page of 50. Record the plans before and after in the report.
- [ ] **Step 6:** `npm run check`, commit as `feat: add queries for bill and member pages`.

### Task 5: The bill page

**Files:**
- Create: `src/pages/bills/[congress]/[type]/[number].astro`, `src/components/StageTracker.astro`, `src/components/PartySplit.astro`, `src/lib/sanitize-summary.ts`, `src/lib/sanitize-summary.test.ts`, `e2e/bill.spec.ts`
- Modify: `e2e/seed.ts`

**Interfaces:**
- Consumes: `getBill`, `stageSteps`, `whatHappened`, the labels, `Sources`, `PendingNote`.
- Produces: `sanitizeSummary(html: string): string`, which keeps only `p`, `ul`, `ol`, `li`, `b`, `strong`, `i`, `em`, and `br`, with no attributes, drops every other tag while keeping its text, and drops `script` and `style` with their contents. Use a maintained sanitizer library, pinned, configured to that allowlist; do not write a parser. `<PartySplit counts={{ party: string; count: number }[]} />`, a horizontal bar with a labelled count for each party, used for cosponsors here and for votes in plan 3.

The page, top to bottom: the bill's label, Congress, and stage label; the title, labelled "Title on Congress.gov:" (not "official title", because the API often gives the short title, or a note such as "Reserved for the Minority Leader."); the stage tracker, which shows each step by its own `state` and never by its place relative to the current step, because a step still to come can stand before it, and draws a `todo` step plainly, with no words such as "not yet" or "pending" that would claim it did not happen; **What happened** (the `whatHappened` sentence, then the latest action with its date, labelled "Latest action, as recorded by Congress.gov"); **What it does** (the newest CRS summary, sanitized, labelled "Summary by the Congressional Research Service" with its date; left out when there is none); the sponsor, linked to the member page; **Cosponsors** (the count, the party split, and the list in a `details` element, with withdrawn cosponsors marked and counted apart); **History** (every stored action, newest first, each with its date, its text as recorded or the phrase for an action with no text, and in muted type who recorded it, from `sourceSystemName`). Congress.gov lists many events more than once, sometimes from two recorders and sometimes from the same one: H.R. 1's history begins with "Became Public Law No: 119-21." two times, both recorded by the Library of Congress. The page shows every entry, does not merge them, and says only that in one sentence above the list: Congress.gov often lists the same event more than once, and every entry is shown as recorded. The sentence makes no claim about who recorded what; **Sources**. A pending bill shows `PendingNote` under the heading.

- [ ] **Step 1:** Write `sanitize-summary.test.ts`: a recorded summary's paragraphs and lists survive; `<script>`, `onclick`, `<a href="javascript:...">`, `<img onerror>`, `<iframe>`, and `<style>` come out inert or gone; text inside a dropped tag other than `script` and `style` is kept; malformed markup does not throw.
- [ ] **Step 2:** Write `e2e/bill.spec.ts` against the seed: H.R. 1 shows its label, title, stage, tracker with the right step current, sponsor link, a history whose first entry is the newest action, with the sentence about events recorded twice and the recorder named on each entry, and a Congress.gov link; a listed-only bill shows the pending note, no tracker, no history heading, and a Congress.gov link; a reserved number shows "No actions recorded", no sentence, no tracker, and no history heading; a bill with a null stage shows the label "No stage determined", no sentence, and no tracker, and does show its latest action; `/bills/119/xx/1`, `/bills/119/hr/0`, `/bills/119/hr/abc`, `/bills/119/hr/99999999999`, `/bills/99999999999/hr/1`, `/bills/7/hr/1`, and a bill that does not exist answer 404; the page has no accessibility violations that Playwright's own checks can assert (one `h1`, headings in order, every link has text); the summary's markup is the sanitized form.
- [ ] **Step 3:** Run both. Expected: FAIL. **Step 4:** Implement. **Step 5:** Run. Expected: PASS, in both themes.
- [ ] **Step 6:** `npm run check`, `npm run e2e`, commit as `feat: add the bill page`.

### Task 6: The bills list

**Files:**
- Create: `src/pages/bills/index.astro`, `src/components/StageChart.astro`, `src/components/Pagination.astro`, `e2e/bills.spec.ts`

- Consumes: `listBills`, `stageCounts`, the labels, `congressFromParam`, `CongressSwitch`, `emptyListSentence`. Adds the Bills link to the nav.
- The page: a heading with the Congress; a chart of how many bills are at each stage (`StageChart`, horizontal bars with the count written on each, in the path's order, then "No stage determined", "No actions recorded", and "Waiting to be loaded"), each bar a link that filters the list and keeps the type filter in force; filters for stage and type as plain links or a `GET` form that works without scripts; 50 rows a page, each with the label, the title (called the title on Congress.gov wherever it is labelled, never the official title), the stage label, and the latest action date; pagination with the page count.

- [ ] **Step 1:** Write `e2e/bills.spec.ts`: the list shows the seeded bills newest action first, with the reserved number last; the heading names the 119th Congress and there is no switch, because only one covered Congress has started at `E2E_NOW` (the switch with two is covered by a unit test of the list of Congresses it is given); `?congress=120` (not started at `E2E_NOW`) and `?congress=7` fall back to the default; a stage filter narrows it and the chart's counts add up to the total, with and without a type filter; `?page=9999` gives an empty list with a message and `?page=99999999999999999999` falls back to page 1, neither an error (reading a real second page is covered by the `listBills` database test, since the seed is smaller than a page); `?stage=nonsense` and `?type=nonsense` fall back to no filter; each row links to its bill page.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** `npm run check`, `npm run e2e`, commit as `feat: add the bills list`.

### Task 7: Members list and member page

**Files:**
- Create: `src/pages/members/index.astro`, `src/pages/members/[bioguideId].astro`, `e2e/members.spec.ts`
- Modify: `e2e/seed.ts`

- Consumes: `listMembers`, `getMember`, `listSponsored`, the labels, `PartySplit`, `congressFromParam`, `CongressSwitch`. Adds the Members link to the nav.
- What the queries leave unknown, the pages leave unsaid. A row's `title`, `chamber`, `state`, `seat`, and `party` can each be null, and `serving` is `boolean | null`: the page shows "No longer serving" only for `false`, shows nothing for null, and renders a member with no title or seat by name alone. `serving` means nothing for a Congress that has ended, so the page checks `congressEnded` first. Sponsored and cosponsored counts are low until every bill's detail is loaded: while any bill of a covered Congress is waiting, the member page says the counts cover only the bills loaded so far. `pages` is 0 for an empty list. Page numbers are clamped by `clampPage` from `src/queries/bounds.ts` (`MAX_PAGE`), which the pages use too.
- The list: a party split for each chamber, filters for chamber and state, and the members by name with title, party, and seat. For the Congress in session a member is serving in a chamber only when the term shown is their last in that Congress and `currentMember` is true; `listMembers` returns that as `serving`. The split counts those, the caption says so, and the others are listed and marked "No longer serving" (so a Representative who moved to the Senate in mid-Congress is marked so in the House list and counted in the Senate's split). For a Congress that has ended, `currentMember` says nothing about that Congress, so the split counts everyone who served in it, the caption says that (and that it can exceed the number of seats), and nobody is marked. `congressEnded` decides which.
- The member page: name, title, party, and seat; whether they serve now; terms in the covered Congresses; party history when there is more than one entry; the bills they sponsored, paged, each with its Congress and its stage label, because this list spans Congresses and a label such as H.R. 1 repeats in each; the count they cosponsored; **Sources** (the Biographical Directory link). Votes and missed votes are plan 3: the page says nothing about them.

- [ ] **Step 1:** Write `e2e/members.spec.ts`: the list shows seeded members by name; the chamber filter works; a member page shows title, party, seat, and sponsored bills linking to bill pages; the page of a member with no party record or no term renders with what is known and no "undefined" or "null" anywhere in its text; an unknown ID and a malformed one answer 404; `?chamber=nonsense` and `?state=nonsense` on the list fall back to no filter, and `?page=99999999999999999999` on a member's sponsored bills falls back to page 1.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** `npm run check`, `npm run e2e`, commit as `feat: add the members list and member page`.

### Task 8: Home and methodology

**Files:**
- Modify: `src/pages/index.astro`, `e2e/home.spec.ts`
- Create: `src/pages/methodology.astro`, `e2e/methodology.spec.ts`

- Home: one line saying what the site is; the figures for the Congress shown, each a count that links to the list filtered to exactly the bills it counts: bills and resolutions (the whole list, which the methodology page says includes reserved numbers), became law (`stage=became-law`, which the methodology page defines as signed, or passed over a veto), passed the House and waiting on the Senate (`stage=passed-house`), passed the Senate and waiting on the House (`stage=passed-senate`). Each number equals the total of the list behind its link; the latest actions in the Congress shown, newest first, 30 of them, each with the bill's label, title, date, and the action as recorded, linking to the bill page; "Data last updated" from `members` and `bills`.
- Methodology: where each thing on these pages comes from (Congress.gov's API, the Biographical Directory), how often it is fetched, how a stage is worked out and that it is left blank when the record does not settle it, what "cosponsor" counts and that withdrawn ones are shown apart, and what the site does not have yet. Every number on the site that is computed has its definition here.

- [ ] **Step 1:** Extend the tests: the home page lists seeded actions newest first with links, an action with no text shows the phrase for it, and each figure equals the total shown on the list its link opens; the methodology page has a section for stages and for cosponsors and links to its sources; the nav links to it.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** `npm run check`, `npm run e2e`, commit as `feat: add the home feed and the methodology page`.

The methodology page is prose about how the site works. It is not under `content/`, but Ryan reads it before launch: the pull request says so.

### Task 9: Check production

**Lead.** Not delegated.

- [ ] **Step 1:** After the merge deploys, load the home page, the bills list, H.R. 1, a listed-only bill if any remain, the members list, and one member, in both themes, with a browser. Record response times.
- [ ] **Step 2:** Compare three bill pages and three member pages with Congress.gov by eye and record the result in `docs/wiki/log.md`.
- [ ] **Step 3:** Hand over to Ryan for the visual check, with the list of labels and templates from Task 3 and the methodology text.

## What this plan leaves for later plans

- Vote pages, the party breakdown of a vote, how each member voted, and missed votes: plan 3. `PartySplit` is built here so that plan can use it.
- Explainers, the middle layer, and the younger-reader version: plan 4.
- Search, committee pages, amendments: not in project 1.
- An alert on failed runs or a growing `failed` count, and a `www` redirect: plan 5 (launch).
