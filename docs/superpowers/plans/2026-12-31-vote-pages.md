# Vote Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the stored roll-call votes: a list, a page for each vote with the party split and every member, votes on bill and member pages, and the two vote cards on the home page.

**Architecture:** Read-only queries in `src/queries/votes.ts`, each page in one snapshot like the others. Words come from fixed tables in `src/lib/votes.ts`, keyed by the stored `kind`, `outcome`, and `cast`. Pages are Astro, server-rendered, with no script; filters are links and query parameters.

**Tech Stack:** As the site. No new dependency, no migration.

**Spec:** `docs/superpowers/specs/2026-12-31-roll-call-votes-design.md`, section "Pages", with the decisions below where they differ. Ryan's words that this serves: "i want to be able to drill into details too, like who voted how, party split, etc; i want to make this FULL transparency about everything going on, in the simplest format with meaningful diagrams and visuals and summaries of activities so lay people can quickly grok what is going on".

## Global Constraints

- Everything in the Global Constraints of `docs/superpowers/plans/2026-12-31-redesign.md` (light default, grey/black dark theme, no full-width colour bands, use wide screens, consistent block edges, not stark, not text-heavy, screenshots at 2560, 1280, and 390 light and 2560 dark, looked at).
- No machine-written prose: every sentence is a fixed template filled from stored fields. Never state more than the record shows. A question, result, subject, or name from a source is shown as text, as stored.
- Non-partisan: parties in alphabetical order by name (Democrat, Independent, Republican, then any other letter as the source gives it); party colours only as the party marks already in `src/lib/parties.ts`; yea and nay are never coloured as good and bad (use the neutral ink and a pattern or position, and the existing green only where the site already uses it for "became law").
- One snapshot for a page. No inline `style` attributes or scripts. `now` is injected.
- The footer's "Data last updated" names a source only on pages that show its data: "Congress.gov" for House votes, "Senate.gov" for Senate votes. A freshness line must not claim more than is known: the `votes` run's summary has `stoppedBy` for the House and `senateStoppedBy` for the Senate; when the latest succeeded run has any reason there other than null (`cap`, `deadline`, and `budget` included, because votes were left for a later run), a page that shows that chamber's votes says when they were last loaded without a stop, by a fixed sentence, and if that cannot be known from stored data, says only that they may be behind. With no reason but pending votes or rejected list entries for that chamber, it says only how many could not be loaded or read.
- A member is linked only when their Bioguide ID is a stored member; otherwise the name is plain text.
- No tables wider than the page at 390; lists reflow.
- Tests: no network, no wall clock; the e2e seed gains votes without changing any number an existing test asserts (if it must, stop and report).
- Wiki in the same commit: a new `docs/wiki/votes-pages.md`, `queries.md` (with measured query times on the local database, which holds all 1,744 votes of the 119th), `page-words.md`, `methodology-page.md`, `index.md`, `log.md`.

## Words (fixed; `src/lib/votes.ts`)

- Kind labels: `passage` "Vote to pass", `amendment` "Amendment", `procedural` "Procedure", `cloture` "Ending debate", `nomination` "Nomination", `veto-override` "Veto override", `quorum` "Attendance call", `election` "Election", `other` "Other".
- One sentence for each kind, shown on the vote's page under the heading "What kind of vote this is":
  - passage: "A vote on whether the chamber passes or agrees to the measure itself."
  - amendment: "A vote on a proposed change to a measure, not on the measure itself."
  - procedural: "A vote on how the chamber handles a measure, such as whether to take it up, set it aside, or send it back to a committee."
  - cloture: "A vote on whether to end debate on a matter so that the Senate can vote on it." When the requirement is 3/5, also: "It usually needs 60 of the 100 senators."
  - nomination: "A vote on whether the Senate confirms a person the president has named to a post." For a vote on a group: "A vote on whether the Senate confirms people the president has named to posts."
  - veto-override: "A vote on whether a bill becomes law although the president rejected it. It needs two thirds of those voting in each chamber."
  - quorum: "A call to record which members are present. Nothing is decided."
  - election: "A vote in which each member names a person for an office, such as Speaker of the House."
  - other: none.
- Outcome words: `passed` "Passed", `failed` "Failed", null: the source's `result_text`. The source's own `result_text` is always shown as well ("Recorded result: …").
- Cast labels: `yea` "Yes", `nay` "No", `present` "Present", `not-voting` "Did not vote", `other`: the `cast_text`. Where the source's `cast_text` differs from the label in more than case ("Aye", "Guilty", "Present, Giving Live Pair"), the page shows it beside the name.
- Chamber: "House", "Senate". A vote's short name: "House vote 74, 2026" / "Senate vote 339, 2026" (number and the year of the session, which is not always that of `voted_on`: a session can run into the next January).
- Headline of a vote, by first rule that fits, all from stored fields:
  1. kind `passage` with a stored bill and an outcome: "The {House|Senate} {passed|did not pass} {bill's short name}" (the bill's short name as the bills pages write it, e.g. "H.R. 1").
  2. kind `nomination` with an outcome: "The Senate {confirmed|did not confirm} a nomination".
  3. kind `election`: the `question` as stored.
  4. otherwise: the `question` as stored, followed on its own line by the outcome word.
  The `subject` and the bill's title, when present, are shown under the headline as text.
- Requirement line when `requirement` is stored: "Needed to pass: {requirement} of those voting", except "3/5", which reads "Needed to pass: three fifths of all senators". Tie line when `tie_breaker_by` is stored: "{tie_breaker_by} broke the tie, voting {tie_breaker_cast}."

## Review Focus

- A vote whose bill is not stored: the bill's number is shown as text with no link, and nothing errors.
- The Speaker's election: no yes/no bar; a tally by `cast_text`, largest first, and the members grouped by the name they gave.
- An en bloc Senate vote with a very long `subject` (thousands of characters): the page stays readable (the subject is clamped behind a native `details` element) and nothing overflows at 390.
- A vote with zero in a party column, a party letter outside D, I, R, and a tie: the bar and the table still add up to the totals shown.
- The members list of 435: no query per member; filters by party, state, and cast are query parameters that keep each other.
- Paging and filters on `/votes` with bad input (`page=0`, `chamber=x`, a `from` after `to`): the same lenient handling as the bills list, never a 500.

---

### Task 1: The list of votes and the page of one vote

**Files:**
- Create: `src/queries/votes.ts` + `votes.db.test.ts`, `src/lib/votes.ts` + tests, `src/lib/vote-params.ts` + tests, `src/pages/votes/index.astro`, `src/pages/votes/[congress]/[chamber]/[session]/[number].astro`, components `VoteRows.astro`, `VoteBar.astro` (yes/no bar split by party), `VotePartyTable.astro`, `VoteMembers.astro`, tests in `src/components/components.test.ts`, `e2e/votes.spec.ts`
- Modify: `e2e/seed.ts` (votes of both chambers: a passage with a stored bill, a failed amendment, a nomination, a cloture vote, a tie with a tie-breaker, an election, a quorum call, an en bloc vote, a vote whose bill is not stored, a member not stored, a party letter "ID"), `src/components/SiteNav.astro` or its data (see below), `src/components/LastUpdated.astro`/`Sources.astro` and the freshness query for the new sources, `src/pages/methodology.astro` (a section "Votes": what a roll-call vote is, where each chamber's come from, what each kind and each cast means, that voice votes are not here, how a former senator is linked), `src/lib/site.ts` paths, wiki

**Interfaces:**
- Produces: `votePath({ congress, chamber, session, number }): string`, `votesPath(filters): string` in the paths module; `votesListPage(db, { congress, chamber?, kind?, outcome?, bill?, member?, window?, page }, now)`; `votePage(db, key, { party?, state?, cast? })`; the word tables above. Task 2 and Task 3 use `votesPath`, `votePath`, `VoteRows.astro`, and the word tables.

Decisions:
- `/votes`: newest first by `voted_on`, then chamber, then number descending; 50 a page; the Congress switch as on the bills list (default the current Congress). Filters as links above the list: chamber (All, House, Senate), kind (All and the nine labels, each with its count in the current Congress and chamber), outcome (All, Passed, Failed). `bill=119-hr-1`, `member=<bioguide>`, `from`/`to` are accepted from links elsewhere and shown as a removable "Showing only…" line, like the bills list's event filter. Above the list on wide screens, a small summary: how many votes the filters match, and a stacked count by kind (reuse `StageChart`'s pattern if it fits; no new chart type unless it does not).
- A row: date; chamber; the headline's first line (as the rules above), linked to the vote; the bill's short name linked to the bill when stored; kind label; outcome word; "{yeas} yes, {nays} no" and a small two-part bar. No party colours in the row.
- The vote's page, top to bottom: breadcrumb to `/votes`; small label "{Chamber} · {date} · {short name}"; the headline; subject and bill title; the big numbers Yes, No, Present, Did not vote; `VoteBar`: one horizontal bar for Yes and one for No, each divided by party in alphabetical order with the party marks and counts, on a common scale, with a text alternative; `VotePartyTable`: parties as rows, the four casts as columns, with totals; requirement and tie lines; "What kind of vote this is"; "Recorded result"; then "How each member voted": groups in the order Yes, No, Present, Did not vote (for an election: by name given, largest first), each member as name (linked when stored), party mark, state, and the source's cast when it differs; filter links for party, state (a native `select` in a GET form with a submit button is fine), and cast; a count of how many are shown; then a link "See this vote on {clerk.house.gov|senate.gov}" to `source_url`, which is rendered only if it starts with `https://clerk.house.gov/` or `https://www.senate.gov/`.
- A vote address that is malformed or not stored is a 404 with the site's 404 page.
- Navigation: add "Votes" to the header nav after "Congress" if the header still fits on one row at 1280 with the search field below it as now; test it. If it does not fit, do not add it; link `/votes` from the bills list's heading area and from "New here?" on the home page, and report.
- Query cost: the vote page reads the vote, its party totals, and its positions joined once to `members` for the stored flag. Measure on the local database and record in `queries.md`. If the list's count by kind is slow, say so rather than adding an index (no migration in this plan; report what index would help).

- [ ] **Step 1:** Failing tests for the queries (every filter, paging, bad input, the Review Focus cases), the word rules (every kind, outcome, cast, headline rule, requirement and tie lines), the components, and browser tests for both pages at 1280 and 390 including the filters, the election, the en bloc vote, and a 404.
- [ ] **Step 2:** Run: FAIL. **Step 3:** Implement. **Step 4:** Run: PASS.
- [ ] **Step 5:** Screenshots of `/votes` and four vote pages (a House passage, a Senate tie, the election, the en bloc vote) at the four sizes, run against the local database through the built site, looked at; `npm run check`, `npm run e2e`; commit `feat: add pages for roll-call votes`.

### Task 2: Votes on a bill's page and a member's page

**Files:**
- Modify: `src/queries/bills.ts` or `votes.ts` (the bill's votes in the bill page's snapshot), the bill page and its components; `src/queries/members.ts` or `votes.ts`, `MemberProfile.astro`; tests; `e2e/bills.spec.ts`, `e2e/members.spec.ts`; `src/pages/methodology.astro`; wiki (`bill-page.md`, `members-pages.md`)

**Interfaces:**
- Consumes: `votesPath`, `votePath`, `VoteRows.astro`, the word tables, from Task 1.

Decisions:
- Bill page: a section "Roll-call votes" after the stage tracker and before the history, only when the bill has stored votes: `VoteRows` for them, oldest first, with one fixed sentence above: "Votes in which each member's position was recorded. Any voice votes are in the history below." When there are none, no section (the history already tells the story), unless the last run stopped for a chamber: then the section says that the site has none on the bill, with the fixed sentence for each such chamber.
- Member page: a section "Votes" for the Congress shown: three numbers in the site's stat style: "Roll-call votes that list this member" (votes in that Congress in which they have a position), "Voted" (positions that are yea, nay, or present), "Did not vote"; no percentage ranking, no adjectives, no comparison with other members. Under them the 20 newest votes as rows: date, the headline's first line linked to the vote, and how they voted ("Voted yes", "Voted no", "Voted present", "Did not vote", "Voted for" and a name). A link "All of {name}'s votes" to `votesPath({ member })`. If the member has no positions stored: one fixed line, "This site has no roll-call votes recorded for {name} in the {nth} Congress."
- `/votes?member=`: each row also shows that member's cast.
- A member's page must stay within its present number of queries plus two; measure and record.

- [ ] **Step 1:** Failing tests (queries, components, browser). **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Screenshots of one bill page with votes and one member page at the four sizes against the local database, looked at; both suites; commit `feat: show roll-call votes on bill and member pages`.

### Task 3: The home page's vote cards

**Files:**
- Modify: `src/queries/home.ts`, `src/lib/home.ts`, `HomeActivity.astro`/`ActivityCards.astro`, tests, `e2e/home.spec.ts`, `src/pages/methodology.astro`, wiki (`home-page.md`)

**Interfaces:**
- Consumes: `votesPath` with `from`/`to`/`chamber`, from Task 1.

Decisions:
- "Roll-call votes" becomes a real card, key `votes`: total votes of both chambers in the window, trend line by day, "{n} in the 30 days before", chart lines "House votes" and "Senate votes". It counts by date across Congresses on the default page exactly as the bill cards do (`counted`), and one Congress when named. Its list links go to `/votes` with the window (one per counted Congress, as for bills).
- "Members voting" becomes a real card, key `voting`: for each chamber and day, the share of positions that are yea, nay, or present among all positions of that day's votes, excluding quorum calls and elections; the card's headline number is that share over the whole window for both chambers together, as a whole percentage with a "%" sign; the comparison line reads "{n}% in the 30 days before"; the chart's lines are "House" and "Senate", its axis runs 0 to 100, and a day without votes has no point (the line breaks; it does not drop to zero). With no votes in the window the card shows "No votes" and no percentage. The note under the chart: "Of all the votes members could have cast in roll-call votes in these days, the share in which they voted yes, no, or present." It has no list link of bills; its link goes to `/votes` for the window.
- "Days in session" stays "Not built yet".
- The headline above the cards for these two: "{n} roll-call votes" and "{n}% of possible votes cast".
- The loading notes about bills do not show for these two cards. When the latest succeeded `votes` run stopped the House or the Senate half, the note of both cards says, by a fixed sentence for each chamber, that its votes may be behind, and when it only could not load some votes, how many.
- `homePage` must stay one snapshot; measure it before and after on the local database and record both.

- [ ] **Step 1:** Failing tests: totals and days for both cards with votes in both chambers and both Congresses, named and default; the share with quorum calls and elections present; a day with no votes; no votes at all; the component's states; browser tests of both cards and their links. **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Screenshots of `/?show=votes` and `/?show=voting` at the four sizes against the local database, looked at; both suites; commit `feat: count roll-call votes and members voting on the home page`.
