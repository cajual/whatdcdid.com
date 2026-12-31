# The 30 Days Across Two Congresses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the home page's 30-day view showing the work of the last 30 days when a new Congress has just begun.

**Architecture:** The cards and the chart count by date. When the reader has not chosen a Congress, they count the bills of every Congress that existed on a day of the two windows; the rest of the page stays with one Congress. The bills list stays one Congress to a list, so each card links to one list for each Congress it counted.

**Tech Stack:** As the site: Astro, TypeScript, Postgres, Drizzle, Vitest, Playwright. No new dependency, no migration.

**Spec:** This section. The redesign's plan, `2026-12-31-redesign.md`, still binds: its Global Constraints apply here unchanged.

## Design

Why: Ryan asked for the centre of the home page to be "dynamic and load all the changes in congress for the last 30 days (rolling window) ... to showcase actual work". The 119th Congress ends at noon on January 3, 2027, and the default Congress becomes the 120th. The cards count one Congress, so from that moment the default page would show almost nothing for a month, while December's work sat at `?congress=119`. Ryan deferred the decision on 2026-12-31 ("I defer to your recommendations"); the recommendation he was given was to count by date across both.

Approaches considered:

1. **Count across Congresses on the default page, link to one list for each Congress (chosen).** The cards answer "what happened in the last 30 days", which is what the page says they show. The bills list and every other page keep their rule of one Congress. Cost: a card can have two list links for a month every two years.
2. A bills list across Congresses. One link for each card, but bill numbers repeat between Congresses, every row and filter would need the Congress, and it changes a page that works.
3. Keep the default at the old Congress for 30 days. No new code paths, but every other page would then disagree with the home page about which Congress is current.

Rules:

- A page whose address names a Congress (`?congress=119`) is unchanged: every number on it is of that Congress.
- On the default page, the five cards, their trend lines, their "in the 30 days before" figures, and the large chart count the bills of every covered Congress that had started by the end of the window and had not ended before the first day of the 30 days before it. Most of the time that is one Congress and nothing changes.
- The trackers, the Congress column, and the seat charts stay with the default Congress and say which it is, as now.
- While the cards count more than one Congress, the centre says so in one fixed sentence that names them, and the note about a Congress that began inside the windows does not appear, because the comparison is then like for like.
- Under the chart there is one link for each Congress counted, oldest first, each naming its Congress and each opening that Congress's bills list for the window and the card. The totals of those lists add up to the card's total. With one Congress the link is as it is now.
- The loading notes under the cards count the bills of the same Congresses the cards count.
- The methodology page says this in its definition of the cards.

## Global Constraints

- Everything in the Global Constraints of `docs/superpowers/plans/2026-12-31-redesign.md`.
- One snapshot for the page. No migration. `now` is injected; no test reads the wall clock.
- Dates in tests: the 119th Congress ends and the 120th begins at `2027-01-03T17:00:00Z`.

## Review Focus

- At `2027-01-03T16:59:59Z` the default page counts the 119th alone; at `17:00:00Z` it counts both, and December's bills are still in the cards.
- On `2027-02-01` and `2027-03-04` (the last day on which the 30 days before still touch the 119th, and the first on which they do not) the set of Congresses changes on the right day.
- `?congress=120` on `2027-01-10` counts the 120th alone and shows the note about a Congress that began inside the windows.
- A bill of the 119th and a bill of the 120th with the same type and number are two bills, in the totals, the days, and the lists.

---

### Task 1: Count the default page's cards across Congresses

**Files:**
- Modify: `src/queries/home.ts`, `src/queries/home.db.test.ts`, `src/lib/home.ts`, `src/lib/home.test.ts`, `src/pages/index.astro`, `src/components/HomeActivity.astro` and its tests in `src/components/components.test.ts`, `src/pages/methodology.astro`, `e2e/home.spec.ts`, `src/queries/page-reads.db.test.ts`
- Wiki: `docs/wiki/home-page.md`, `methodology-page.md`, `log.md`

**Interfaces:**
- Produces: `windowCongresses(now: Date): number[]` in `src/lib/home.ts` (the covered Congresses the two windows touch, oldest first; never empty). `homePage(db, { congress, now, named })`, where `named: boolean` says the address chose the Congress; its result gains `counted: number[]` (the Congresses the cards count: `[congress]` when named, else `windowCongresses(now)`), and each card gains `byCongress: { congress: number; total: number }[]` in the order of `counted`.

- [ ] **Step 1:** Tests first, for every line of the Review Focus and the Rules: `windowCongresses` at the boundaries; `homePage` with bills in both Congresses, named and not; each card's `byCongress` totals adding up to its total and equalling `billsListPage` for that Congress, window, and event; same type and number in two Congresses; the loading counts; the component's links and sentence with one Congress and with two; a browser test of the default page with the clock after the boundary, which needs its own seeded bills in the 120th and must not disturb the existing tests at `2026-12-15T12:00:00Z`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Screenshots of the home page at 2560 light and dark and 390 light with the clock at `2027-01-10T12:00:00Z`, looked at. `npm run check`, `npm run e2e`, commit as `feat: count the last 30 days across a change of Congress`.
