# Members and Bills Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The ingest command keeps every member, bill, and resolution of the 119th and 120th Congresses in Postgres, each bill with its actions, cosponsors, official summaries, and a stage derived by tested rules.

**Architecture:** Two new ingest sources, `members` and `bills`, read the Congress.gov API through one small client that validates every response with Zod and counts its requests. The bills source works in two passes: a cheap list pass records which bills changed, and a detail pass fetches as many changed bills as the hour's request allowance permits, so the first load and every later update are the same code. A bill's stage is a pure function of its stored actions.

**Tech Stack:** As the foundation plan, with no new runtime dependency. The Congress.gov API returns JSON, so no XML parser is needed until the votes plan.

**Spec:** `docs/superpowers/specs/2026-12-30-foundation-and-congress-design.md`. Read "Vetting rules", "Data sources", "Architecture", and "Rules the records force" before starting any task.

## Where this plan sits

The foundation plan listed plan 2 as "Members and bills: Congress.gov ingest, bill stages, and their pages", starting with the mockup round. That plan is split in two, because the data does not depend on the visual design and Ryan has to be present for the mockup round:

- **2a. Members and bills data** (this plan).
- **2b. Members and bills pages:** the mockup round with Ryan, Playwright for interface checks, then the home, bills, and members pages. Written after the mockup round.

## What was checked before writing this plan

Recorded on 2026-12-30 against the live services. The responses are in `test/fixtures/congress/`.

- **The API is the source for bills, as the spec says.** The Government Publishing Office's bulk bill-status files were considered, because they need no key and hold a whole bill in one file. They were rejected: the file for H.R. 1 was last changed on 2026-05-15, while the API showed an official summary revised on 2026-11-09. The site has to match Congress.gov.
- **A bill needs up to four requests:** `/bill/{congress}/{type}/{number}`, then `/actions`, `/cosponsors`, and `/summaries` under it. The list endpoint `/bill/{congress}` carries only the title, the latest action, and `updateDate`.
- **A bill list's `updateDate` is a date with no time** (`"2026-12-30"`); the detail's is a timestamp. A bill can change twice in one day, so the list's date cannot decide whether a bill is up to date. Instead, every bill the list returns for the window since the last run is marked as needing its detail, and the detail's own timestamp decides whether the rest is fetched. A member list's `updateDate` is a timestamp, so comparing it is safe.
- **The 120th Congress already answers.** On 2026-12-30, `/bill/120` and `/member/congress/120` both returned 200 with an empty list. Both responses are fixtures.
- **Actions repeat.** The same event is recorded once by the chamber and once by the Library of Congress, with different `actionCode` values and the same date. Stage rules must not count an event twice. `actionCode` is absent on some Senate actions.
- **A member's detail carries `terms` (one per Congress, with chamber, state, district, and years) and `partyHistory` (party with a start year).** That answers the spec's question about party changes: the history is in the detail record. Terms carry years, not dates.
- **Summary text is HTML.** It is stored as received and is never sent to a browser without sanitizing. Sanitizing belongs to the page that shows it, in plan 2b.
- **`fromDateTime` compares real timestamps, although the list shows only dates.** On 2026-12-30, `/bill/119` returned 496 bills with `fromDateTime=2026-12-30T00:00:00Z` and 358 with `2026-12-30T18:00:00Z`. So a window that starts an hour before the last run returns far fewer bills than the whole day. Task 0 found the filter is looser than that sentence first claimed; see below.
- **Over the limit, the API answers 429** with a JSON body whose `code` is `OVER_RATE_LIMIT`. That response is a fixture.
- **The public `DEMO_KEY` answers but allows ten requests an hour.** Production and the recording of more fixtures need Ryan's key.

Task 0 then settled the open questions with Ryan's key, on the same day:

- **The key is sent in an `X-Api-Key` header.** A request with the header and no `api_key` parameter returned 200, so the key never appears in a URL. The API's `x-ratelimit-limit` header gives the key's allowance as 20,000 requests an hour, not the 5,000 its documentation states.
- **`fromDateTime` rejects milliseconds.** `2026-12-30T18:00:00.000Z` returned 400 with the message that it does not match `%Y-%m-%dT%H:%M:%SZ`. That response is a fixture.
- **Reserved numbers have a sponsor and an introduced date. What they lack is a latest action.** The 119th Congress has 11 of them, such as H.R. 3, "Reserved for the Speaker." In the list their `latestAction` is `null`; in the detail it is absent, and so are `actions`, `cosponsors`, `summaries`, and `policyArea`. Asking for H.R. 16's actions, cosponsors, or summaries anyway returns 200 with an empty list. A scan of all 21,060 measures of the 119th Congress found every other list field present on every entry, and no measure without a latest action except those 11.
- **Listing in ascending order skips bills.** That scan asked for `sort=updateDate+asc` and saw 57 bills twice and missed 57 others, because a bill that changes during the scan moves to the end and shifts every later bill up one place. In the default order, newest first, a changed bill moves to the front, which can only repeat a bill and never skip one. The list pass uses the default order and treats a repeat as a normal upsert.
- **`fromDateTime` runs ahead of the stamp a bill shows.** At 23:14 UTC, a list from 23:00 returned 327 bills, and the ones checked carried `updateDate` values from 22:05 to 23:05. A list from 23:30, sixteen minutes in the future, returned none. So the list is filtered on some time that is later than the detail's `updateDate`, by up to about an hour in this sample. That direction is safe: asking for changes since an instant returns bills stamped before it, and nothing was seen stamped after an instant yet missing from its list. How long a change takes to appear at all could not be measured, because no new bill appeared during a 25-minute watch that evening. The one-hour overlap stays, and Task 6 checks it against production.
- **Congress.gov stamps bills again without changing them.** Of four bills read at 22:49 and again at 23:17, two had a newer `updateDate` and the same actions and cosponsors. About 330 bills were in the changed set at the time. Each one costs four requests when its stamp moves, so an ordinary run can spend about 1,300 requests on bills that did not change. The budget below allows for that.
- **The detail's `updateDate` moves for more than actions.** Eight bills stamped within the hour had newest actions between two weeks and eight months old. Whether every new action or cosponsor moves the stamp could not be shown in one session, so the version in Task 5 keeps the three counts beside the stamp.
- **A withdrawn cosponsor stays in the list,** once, with a `sponsorshipWithdrawnDate`. H.R. 139 has 34 cosponsors and 35 rows. No bill was found where one member appears twice; the tables do not depend on that either way.
- **Requests are fast.** Over 368 sequential requests the median took 0.11 seconds and nine in ten took under 0.6 seconds.
- **The same key works on GovInfo, Regulations.gov, and the FEC API,** which later projects will use.

## Global Constraints

Everything in the foundation plan's Global Constraints still binds. In addition:

- The API key is the environment variable `CONGRESS_API_KEY`. Only the ingest command reads it. The web service starts without it. The key never appears in a log line, an error, a stored URL, or a fixture.
- Every response is parsed with a Zod schema before any field is used. A response that does not match fails the run. A value the schema does not know (a bill type, a chamber name) fails validation; it is never coerced.
- Every stored record keeps the public URL it came from: a bill's `legislationUrl`, a member's `https://bioguide.congress.gov/search/bio/{bioguideId}`. API URLs are not shown to readers.
- One run stays under 6,500 requests: 6,000 for `bills` and 500 for `members`. The key allows 20,000 an hour and runs are 30 minutes apart, so the worst hour is 13,000. A local run with the same key spends the same hour's allowance, so do not run the ingest locally with the production key while production is doing its first load.
- A run finishes well inside the 30-minute schedule. Both sources stop fetching details 20 minutes after the ingest command started, measured on the injected clock, whatever allowance remains.
- A sponsor or cosponsor whose `bioguideId` is not in `members` fails the run. It is never dropped. A bill whose detail has an empty or missing `sponsors` is stored with a null sponsor. None has been seen: the four reserved numbers whose details were read (H.R. 3, 6, 11, and 16) each name the Speaker or the Minority Leader as sponsor. But only the detail carries sponsors, so the scan of the list could not rule it out, and the schema accepts it. The column is also null until the detail is fetched.
- **One bill that cannot be stored stops the whole bills source, on purpose.** The spec makes one source in one run the unit of failure, so that bad data never reaches a page. The failing bill stays first in line, so every later run fails the same way until the cause is fixed. The error must therefore name the bill (`119 hr 1`). Until plan 2b gives bills a page, the only signs are the failed run records and the service log. There are no alerts yet; this is the first thing an alert should cover.
- **The key reaches Railway before the code that needs it.** Task 4 makes the ingest command require `CONGRESS_API_KEY`. Merging deploys, so Task 4's pull request is not merged until Ryan has set the variable on the `ingest` service. Tasks 1 to 3 do not change what production runs.
- **A merge deploys.** Since Railway's GitHub App was given access to the repository on 2026-12-30, a merge to `main` deploys both services by itself; the merge of Task 2 was the first. After merging, check that both deployments succeeded and that `/healthz` answers. `railway service redeploy --service <name> --from-source --yes` deploys by hand if one does not.
- `test/fixtures/` is excluded from Biome, so recorded responses stay byte for byte as received.
- Stage names, and every sentence built from data, follow the spec's non-partisan rules and `docs/writing-guide.md`.
- Database tests truncate only the tables they use, in `beforeEach`.

## Review Focus

Conditions the spec implies that no single task's happy path exercises. Each is pinned by a test in the task named.

1. **The same event recorded twice.** A bill whose passage appears once from the chamber and once from the Library of Congress has passed that chamber once. Task 3.
2. **A Congress that has ended.** An unfinished 119th Congress bill reads "died when the Congress ended" from 2027-01-03, except one already sent to the president. Task 3.
3. **A run that cannot finish.** With more changed bills than the request allowance or the 20 minutes allow, the run writes what it fetched and the next run continues; no bill is skipped and none is fetched twice without cause. Task 5.
4. **A new Congress with no bills yet.** On 2027-01-03 the 120th Congress has an empty list. That is a successful run with nothing to do, not an error. Task 5.
5. **Two changes in one day.** A bill fetched in the morning that passes a chamber in the afternoon is fetched again, although the list shows the same date. Task 5.
6. **A bill larger than the allowance left.** A bill whose requests run out partway is dropped from that run and finished by the next; one too large for a whole allowance is marked failed and tried last, so it never stops the source. Task 5.
7. **A key that is missing or wrong.** The ingest exits with one line naming `CONGRESS_API_KEY`, and a 403 from the API is reported without the key. Task 2.

---

### Task 0: Settle the open questions about the API

**Lead.** Done by the planning session, with Ryan's key. No other task starts before it, because its answers can change the tables and the client.

**Done on 2026-12-30.** The answers are in "What was checked before writing this plan". The key is in the local `.env`, which is git-ignored, and every command that needs it gets it from Node's `--env-file-if-exists=.env`. A session that needs the key and finds none stops and reports; it does not write a fixture by hand.

**Files:**
- Create: `scripts/record-fixture.ts`; modify `package.json` (script `fixture`), `test/fixtures/congress/README.md`
- Modify: this plan, `docs/wiki/log.md`

- [x] **Step 1: Write `scripts/record-fixture.ts`,** run as `npm run fixture -- <api path with query> <file name>`. It sends one GET to `https://api.congress.gov/v3` with `format=json`, sends the key from the environment, writes the body unedited to `test/fixtures/congress/<file name>`, prints the status and the remaining allowance, and refuses to write a body that contains the key. Replace the `curl` command in the fixtures README with it, so no documented command puts the key in a URL or in shell history.
- [x] **Step 2: How the key is sent.** Does a request with the key in an `X-Api-Key` header and no `api_key` parameter return 200? If so the client and the script send the header only.
- [x] **Step 3: The `fromDateTime` format.** Send `2026-12-30T18:00:00Z` and `2026-12-30T18:00:00.000Z` and compare `pagination.count`. Record whether milliseconds are accepted, ignored, or rejected.
- [x] **Step 4: Publication delay.** For five bills from a `fromDateTime` list, compare each detail's `updateDate` with the instant asked for. Record whether a change can be listed later than its stamp, and by how much; the overlap in Task 5 must exceed it.
- [x] **Step 5: A reserved number.** Record the list entry and the detail of a reserved bill number (H.R. 3 of the 119th Congress, if it is one). Record which fields are missing.
- [x] **Step 6: Does the detail's `updateDate` move** when a bill gains an action or a cosponsor? Find a bill updated today, record its detail, and compare `updateDate` with its newest action and cosponsor dates.
- [x] **Step 7: A cosponsor who came back.** Find a bill whose cosponsors page has `countIncludingWithdrawnCosponsors` above `count`, record it, and note how a withdrawn member is listed and whether one member can appear twice.
- [x] **Step 8: Time per request.** Note the wall time of twenty sequential requests.
- [x] **Step 9: Write the answers into "What was checked before writing this plan",** change any task they contradict, and open a pull request for the plan change with the new fixtures.

---

### Task 1: Tables for members and bills

**Files:**
- Modify: `src/db/schema.ts`
- Create: the migration `drizzle-kit generate` writes under `drizzle/`
- Create: `src/db/congress.db.test.ts`
- Create: `docs/wiki/data-model.md`; modify `docs/wiki/index.md`, `docs/wiki/log.md`

**Interfaces:**
- Consumes: `ingestRuns` and the Drizzle setup from the foundation.
- Produces, all exported from `src/db/schema.ts`:
  - `members`: `bioguideId` (text, primary key), `invertedOrderName` (the list's `name`), `sourceUrl`, `listUpdateDate` (text, as the list gave it), `detailSyncedUpdateDate` (text, nullable), and four columns that are null until the detail is fetched, because the list does not carry them: `firstName`, `lastName`, `directOrderName`, `currentMember` (boolean).
  - `memberTerms`: `bioguideId` (references `members`, cascade), `position` (integer, the term's index in the API's order), `congress` (integer), `chamber` (`"house" | "senate"`), `memberType` (text, as recorded), `stateCode`, `district` (integer, nullable), `startYear`, `endYear` (nullable). Primary key `bioguideId`, `position`. There is no unique constraint on Congress and chamber: a member can leave a chamber and return in the same Congress, and the table stores what the record says.
  - `memberParties`: `bioguideId` (cascade), `position`, `partyAbbreviation`, `partyName`, `startYear`. Primary key `bioguideId`, `position`.
  - `bills`: `id` (identity primary key), `congress`, `type` (one of `billTypes`), `number` (integer), unique on those three; `title`, `originChamber` (`"house" | "senate"`), `introducedDate` (date), `sponsorBioguideId` (nullable, references `members`), `policyArea` (nullable), `laws` (jsonb, default `[]`), `latestActionDate` (date, nullable), `latestActionText` (nullable; both are null for a reserved number, which has no actions), `stage` (nullable, one of `billStages`), `sourceUrl` (nullable), `listUpdateDate` (text), `needsDetail` (boolean, default true), `detailVersion` (text, nullable: what the detail looked like at the last full fetch, as Task 5 defines it). The list carries `title`, `originChamber`, `introducedDate`, and the latest action, so those are set from the first list pass. `sponsorBioguideId`, `policyArea`, `laws`, `stage`, and `sourceUrl` are null or empty until the detail is fetched.
  - `billActions`: `billId` (references `bills`, cascade), `position` (integer, the action's index in the API's order), `actionDate` (date), `actionTime` (text, nullable), `text`, `type` (nullable), `actionCode` (nullable), `sourceSystemCode` (integer, nullable), `sourceSystemName` (nullable), `recordedVotes` (jsonb, default `[]`). Primary key `billId`, `position`.
  - `billCosponsors`: `billId`, `position` (the row's index in the API's order), `bioguideId` (references `members`), `sponsorshipDate` (date), `isOriginalCosponsor` (boolean), `withdrawnDate` (date, nullable). Primary key `billId`, `position`, so a member who withdrew and later cosponsored again can have two rows.
  - `billSummaries`: `billId`, `position`, `versionCode`, `actionDate` (date), `actionDesc`, `textHtml`, `updateDate` (text). Primary key `billId`, `position`. Every list that hangs off a member or a bill is keyed by its position in the API's order, as `billActions` is, because no combination of its fields has been shown to be unique and a rejected row would stop the whole source.
  - `billTypes = ["hr", "s", "hjres", "sjres", "hconres", "sconres", "hres", "sres"] as const` and `type BillType`.
  - `billStages` and `type BillStage`, with exactly these values: `"introduced"`, `"in-committee"`, `"passed-house"`, `"passed-senate"`, `"failed-house"`, `"failed-senate"`, `"chambers-disagree"`, `"passed-both"`, `"to-president"`, `"law"`, `"vetoed"`, `"veto-overridden"`, `"pocket-vetoed"`, `"sent-to-states"`, `"agreed-to"`, `"died"`.

Text columns with a fixed set of values get a `CHECK` constraint, as `ingest_runs.status` has.

- [ ] **Step 1: Write the failing tests** in `src/db/congress.db.test.ts`:
  - a member, a term, and a party insert and read back;
  - two terms for one member with the same `congress` and `chamber` both insert, at different positions, and a second row at the same position is rejected by the primary key, asserted by constraint name;
  - a bill with `type: "hb"` is rejected by its check constraint, asserted by name;
  - a second bill with the same `congress`, `type`, and `number` is rejected;
  - a bill whose `sponsorBioguideId` names no member is rejected by the foreign key;
  - deleting a bill deletes its actions, cosponsors, and summaries;
  - a member and a bill insert with only the fields their list endpoints carry;
  - one member can have two cosponsor rows on one bill, and one bill can have two summaries with the same `versionCode`.
- [ ] **Step 2: Run** `npm test -- src/db/congress.db.test.ts`. Expected: FAIL, the tables are not exported.
- [ ] **Step 3: Add the tables** to `src/db/schema.ts` and run `npm run db:generate`. Read the generated SQL: it must only create tables, indexes, and constraints.
- [ ] **Step 4: Run** `npm run db:migrate`, then the test file. Expected: PASS.
- [ ] **Step 5: Write `docs/wiki/data-model.md`:** one short section per table saying what a row is and where it comes from, why `listUpdateDate` is text, which columns are empty until the detail is fetched, and how `needsDetail` and `detailVersion` decide what is fetched. Remove the "Not written yet: data model" line from the index.
- [ ] **Step 6:** `npm run check`, then commit as `feat: add tables for members and bills`.

---

### Task 2: The Congress.gov client and its schemas

**Files:**
- Modify: `src/env.ts`, `src/env.test.ts`, `.env.example`, `src/ingest/run.ts` (redaction), `src/ingest/run.db.test.ts`
- Create: `src/congress/client.ts`, `src/congress/client.test.ts`, `src/congress/schemas.ts`, `src/congress/schemas.test.ts`
- Modify: `docs/wiki/architecture.md`, `docs/wiki/log.md`; create `docs/wiki/integration-congress-api.md`

**Interfaces:**
- Consumes: `withTimeout`, `sanitizeError`, `EnvError`, `loadEnv`.
- Produces:
  - `src/env.ts`: `type IngestEnv = Env & { CONGRESS_API_KEY: string }` and `loadIngestEnv(source): IngestEnv`. `loadEnv` is unchanged, so the web service still starts without the key.
  - `src/congress/client.ts`:
    ```ts
    export class CongressApiError extends Error {      // message: status and path, never the key
      readonly status: number | null;                  // null when no response arrived
      readonly isTransient: boolean;                   // 429, 5xx, timeout, network error
    }
    export class RequestBudgetExhausted extends Error {}
    export interface CongressClient {
      /** One GET, parsed with `schema`. Throws RequestBudgetExhausted before sending if none remain. */
      get<T>(path: string, schema: z.ZodType<T>, params?: Record<string, string>): Promise<T>;
      /** Follows `pagination.next` until it is absent, 250 results a page. */
      getAll<Item>(path: string, pageSchema: z.ZodType<{ items: Item[]; next?: string }>, params?: Record<string, string>): Promise<Item[]>;
      readonly remaining: number;
    }
    export function createCongressClient(options: { fetch: typeof fetch; apiKey: string; budget: number }): CongressClient;
    ```
  - `src/congress/schemas.ts`: Zod schemas and their inferred types for `memberListPage`, `memberDetail`, `billListPage`, `billDetail`, `billActionsPage`, `billCosponsorsPage`, `billSummariesPage`. Each page schema transforms the response into `{ items, next }`. Each schema keeps only the fields Task 1's tables store, and is strict about the values that drive behaviour: bill `type`, `originChamber`, a term's `chamber`.
  - `sanitizeError` also replaces the literal key value: `sanitizeError(text: string, secrets?: string[]): string`. Nothing calls `loadIngestEnv` or passes a secret yet: Task 4 changes `main.ts`, so production keeps running without the key until then.

- [ ] **Step 1: Write the failing schema tests.** Each fixture in `test/fixtures/congress/` parses with its schema, and the parsed value has the expected fields: H.R. 1 has `type: "hr"`, `number: 1`, one sponsor `A000375`, one law `119-21`; its actions page has 59 items, and the item with `actionCode: "H41610"` has one recorded vote with `rollNumber: 190`; S. 5's cosponsor page has 20 items and a `next`; member `H001082` has terms in both chambers. A bill detail with `type: "HB"` fails to parse. There is no summaries fixture yet, because H.R. 1's is 600 KB: record a short bill's `/summaries` response per the fixtures README, and assert its version codes and that the text is kept as received.
- [ ] **Step 2: Run** the test file. Expected: FAIL, `./schemas` does not exist.
- [ ] **Step 3: Write `src/congress/schemas.ts`.** The API upper-cases bill types (`"HR"`) and names chambers in words (`"House of Representatives"`); the schemas map those to the stored values and reject anything else.
- [ ] **Step 4: Write the failing client tests,** with a fake `fetch` that records each request:
  - the request goes to `https://api.congress.gov/v3` plus the path, with `format=json`, and the key is sent the way Step 5 settles;
  - `getAll` follows `next` across three pages and returns the items in order, asking for `limit=250`;
  - the budget counts every request, `remaining` falls, and the call after the last one throws `RequestBudgetExhausted` without calling `fetch`;
  - a 403 throws `CongressApiError` whose message has the status and the path and does not contain the key;
  - `CongressApiError` carries `status`, and `isTransient` is true for a 429 (the recorded fixture), any 5xx, a timeout, and a network error, and false for a 400, a 403, a 404, and a body that fails its schema;
  - a 200 whose body does not match the schema throws, and the message names the path;
  - a `next` URL that points at another host is refused.
- [ ] **Step 5: Send the key in the `X-Api-Key` header only,** as Task 0 found to work, so it can never appear in a URL.
- [ ] **Step 6: Write `src/congress/client.ts`.** No retries: a failed request fails the run, and the next scheduled run is the retry.
- [ ] **Step 7: Env and redaction.** Tests first: `loadIngestEnv` rejects a missing or empty `CONGRESS_API_KEY` with a message naming it; `loadEnv` still accepts an environment without it; `sanitizeError("x abc123 y", ["abc123"])` contains no `abc123`. Then implement, and add `CONGRESS_API_KEY=` to `.env.example` with a comment giving `https://api.congress.gov/sign-up/`. Do not change `main.ts`.
- [ ] **Step 8: Record the lists that could repeat,** with `npm run fixture`: a `/summaries` response with several summaries, and the detail of a member who served in both chambers or changed party. Check each parses, along with Task 0's reserved-number and returning-cosponsor fixtures.
- [ ] **Step 9: Write `docs/wiki/integration-congress-api.md`:** the endpoints used, the limits, how the key is sent, how to record a fixture, and the facts under "What was checked before writing this plan".
- [ ] **Step 10:** `npm run check`, then commit as `feat: add the Congress.gov API client and response schemas`.

---

### Task 3: Bill stages

**Files:**
- Create: `src/congress/congresses.ts`, `src/congress/congresses.test.ts`
- Create: `src/congress/bill-stage.ts`, `src/congress/bill-stage.test.ts`
- Create: fixtures under `test/fixtures/congress/` for each case below
- Modify: `docs/wiki/data-model.md`, `docs/wiki/log.md`

**Interfaces:**
- Consumes: `BillType`, `BillStage` from Task 1; the action shape from Task 2's `billActionsPage`.
- Produces:
  ```ts
  // src/congress/congresses.ts
  export const coveredCongresses = [119, 120] as const;
  /** A Congress runs from noon on 3 January of an odd year to noon on 3 January two years later. */
  export function congressStarted(congress: number, now: Date): boolean;
  export function congressEnded(congress: number, now: Date): boolean;

  // src/congress/bill-stage.ts
  export interface StageInput {
    type: BillType;
    title: string;
    actions: { actionDate: string; text: string; type: string | null; actionCode: string | null; sourceSystemCode: number | null }[];
    laws: { type: string; number: string }[];
    congressEnded: boolean;
  }
  /** Returns null when the actions fit no rule and the Congress is still sitting; the page then shows the latest action verbatim. */
  export function deriveStage(input: StageInput): BillStage | null;
  ```

The rules are the "Bill stages" list in the spec's "Rules the records force". Derive from `actionCode` where the Library of Congress records one, because those codes are the documented vocabulary; fall back to `null`, never to matching free text you have not seen in a fixture. Count an event once however many source systems record it.

- [ ] **Step 1: Record a fixture for each case** from the 119th Congress with `npm run fixture`, and name the bill in the test. Needed: a bill that became law (H.R. 1, present); one still in committee; one that passed one chamber only; one whose passage vote failed; one where each chamber passed a different text; one vetoed; one whose veto was overridden, if the 119th has one; two joint resolutions proposing a constitutional amendment, one `hjres` and one `sjres`, at whatever point each reached; a simple resolution agreed to; a concurrent resolution agreed to; a bill that became law without a signature and one pocket-vetoed, if the 119th has them. Where the 119th has no example, use the most recent Congress that does, and say so in the test. This step needs the key in `.env`; if `npm run fixture` reports that there is none, stop and report.
- [ ] **Step 2: Write the failing tests,** one per fixture, each asserting the stage, plus:
  - the same event recorded twice counts once. Take H.R. 1's actions up to and including 2025-05-22, with `laws: []`: the House passage appears as a chamber row (`H37100`) and a Library of Congress row (`8000`). The stage is `"passed-house"` with both rows present, with the chamber row removed, and with the Library of Congress row removed. The full fixture cannot test this, because its `laws` entry gives `"law"` whatever the actions say;
  - an in-committee bill with `congressEnded: true` gives `"died"`; a bill at `"to-president"` with `congressEnded: true` stays `"to-president"`, and so does one at `"passed-both"`, because a bill both chambers passed in a Congress's last days is still presented to the president after it ends;
  - a constitutional amendment that passed both chambers gives `"sent-to-states"`, never `"to-president"`;
  - an empty action list gives `"introduced"`; actions that fit no rule give `null` while the Congress is sitting, and `"died"` once it has ended, because the spec never shows an unfinished measure of an ended Congress as still in progress;
  - both amendment fixtures are recognised, although their titles are worded differently (see Step 4);
  - `congressEnded(119, new Date("2027-01-03T16:59:59Z"))` is false and one second later is true (noon Eastern is 17:00 UTC in January), and `congressStarted(120, ...)` is false and then true at the same two instants.
- [ ] **Step 3: Run** the test files. Expected: FAIL, the modules do not exist.
- [ ] **Step 4: Implement** `congresses.ts` and `bill-stage.ts`. A constitutional amendment is recognised by its type (`hjres` or `sjres`) and a title that contains "proposing an amendment to the Constitution", compared without regard to case. House titles begin with those words; Senate titles begin with the kind of measure ("A joint resolution proposing an amendment to the Constitution ..."). Confirm both wordings against the two fixtures.
- [ ] **Step 5: Run** the tests. Expected: PASS.
- [ ] **Step 6: Add a "Bill stages" section** to `docs/wiki/data-model.md`: each stage, the action codes that produce it, and the cases that return `null`.
- [ ] **Step 7:** `npm run check`, then commit as `feat: derive a bill's stage from its actions`.

---

### Task 4: The members source

**Files:**
- Create: `src/ingest/sources/members.ts`, `src/ingest/sources/members.db.test.ts`
- Modify: `src/ingest/registry.ts`, `src/ingest/types.ts`, `src/ingest/run.ts`, `src/ingest/main.ts` (this is where the command starts to require the key)
- Modify: `docs/wiki/architecture.md`, `docs/wiki/log.md`

**Interfaces:**
- Consumes: `CongressClient`, the member schemas, `coveredCongresses`, `congressStarted`, the member tables, `loadIngestEnv`, `sanitizeError`'s `secrets`.
- **Merge gate:** this pull request is not merged until `CONGRESS_API_KEY` is set on the Railway `ingest` service. Without it every scheduled run exits before any source runs. It was set on 2026-12-30.
- Produces:
  - `SourceContext` gains `congress: CongressClient`, `clock: () => Date`, and `deadline: Date`. `RunDeps` gains `createCongressClient: (budget: number) => CongressClient`, `secrets: string[]`, and `deadline: Date`, which `main.ts` sets to 20 minutes after the command starts, so the limit covers `members` and `bills` together. `Source` gains an optional `requestBudget: number`; `runSource` builds the source's client with it (0 when absent, so a source that should make no requests cannot make one). `runSource` passes `secrets` to `sanitizeError` wherever it sanitizes, because that is where the stored error is written; `main.ts` passes the same list for what it prints. Tests pass a client built on a fake `fetch`.
  - `export const members: Source` with `id: "members"`, registered before any source that references members.
  - `members.requestBudget` is 500. Run summary: `{ listed, fetched, requests }`.

Behaviour: `main.ts` calls `loadIngestEnv` and passes the key to `sanitizeError` on every line it prints or stores. For each covered Congress that has started, list `/member/congress/{congress}`. Upsert each member's list fields. Fetch `/member/{bioguideId}` for every member whose `listUpdateDate` differs from `detailSyncedUpdateDate`, replace that member's terms and parties with the detail's (only terms in covered Congresses are kept), and set `detailSyncedUpdateDate`. If the budget runs out, stop fetching details and return normally: what was fetched is committed, and the next run continues. A Congress whose list is empty is not an error.

- [ ] **Step 1: Write the failing tests** with a fake `fetch` serving the fixtures:
  - a first run stores the listed members with their terms and parties;
  - a second run with unchanged `updateDate` values makes list requests only;
  - a member whose list `updateDate` changed is fetched again, and a term that the new detail no longer carries is gone;
  - a member listed under both Congresses is stored once;
  - with a budget that covers the lists and one detail, one member is complete, the rest have `detailSyncedUpdateDate` null, the run succeeds, and the next run fetches the rest;
  - a detail response that fails validation fails the run and leaves no member rows from that run;
  - a Congress that has not started is not requested at all, and one that has started with an empty list (the `member-list.congress120` fixture) succeeds;
  - a source that throws an error containing the bare key value, with no `api_key=` in front of it, ends with a stored error and a returned error that do not contain the key.
- [ ] **Step 2: Run** the test file. Expected: FAIL.
- [ ] **Step 3: Thread the client through** `types.ts`, `run.ts`, and `main.ts`. Existing run tests keep passing with a stub client.
- [ ] **Step 4: Stop at the deadline.** Test first: with a clock past `ctx.deadline` after the first detail, the members source stops fetching details and succeeds. Then implement.
- [ ] **Step 5: Implement** `members.ts` and register it.
- [ ] **Step 6: Run** the tests, then `npm run ingest` against the local database with a real key if one is in `.env`. Expected: `members succeeded`. Record in the report how long the run took and how many requests it made, so the time per request is known before Task 5. If there is no key, say so in the report.
- [ ] **Step 7:** `npm run check`, then commit as `feat: ingest members of the covered Congresses`.

---

### Task 5: The bills source

**Files:**
- Create: `src/ingest/sources/bills.ts`, `src/ingest/sources/bills.db.test.ts`
- Modify: `src/ingest/registry.ts`
- Modify: `docs/wiki/architecture.md`, `docs/wiki/data-model.md`, `docs/wiki/log.md`

**Interfaces:**
- Consumes: `CongressClient`, the bill schemas, `deriveStage`, `congressEnded`, `coveredCongresses`, the bill tables, `ctx.now`.
- Produces: `export const bills: Source` with `id: "bills"` and `requestBudget: 6000`, registered after `members`. Run summary: `{ listed, fetched, unchanged, failed, newFailures, failedIds, pending, requests, stoppedBy }`, where `failedIds` holds the first ten entries and never an error's text.

Behaviour: fetch first, write last, as `members` does and as `docs/wiki/architecture.md` requires of every source. No table is touched through `tx` until every request has been made, so a run holds no table lock while it waits on the network. This replaces the first version of this task, which fetched inside a savepoint; the review of Task 4 showed why that blocks a migration. The rules for a record that fails are the ones `members` settled, and code that is the same in both sources is shared, not copied.

**Files, in addition to those above:** `src/db/schema.ts` and a generated migration that only adds a nullable `bills.detail_failed_at` (timestamp with time zone, `detailFailedAt`), set when a bill's fetch or write fails and cleared when its detail is stored.

1. **List (requests only).** For each covered Congress that has started, list `/bill/{congress}` in the API's default order, newest first, and never ascending: Task 0 found that an ascending scan skips bills. The same bill can come back twice in one pass; keep it once. When `ctx.since` is null, list everything: about 80 pages for the 119th. Otherwise ask only for bills updated since `ctx.since` minus one hour, with `fromDateTime` formatted as `YYYY-MM-DDTHH:MM:SSZ` and no milliseconds, which the API rejects. A failure here fails the run.
2. **Choose (reads through `ctx.db`).** The candidates are the bills just listed plus the stored bills with `needsDetail`. Bills that have not failed come first, oldest `listUpdateDate` first, then by `congress`, `type`, `number`. Bills with a `detailFailedAt` come after all of them, oldest failure first.
3. **Fetch (requests only, into memory).** For each candidate:
   - Stop if fewer than four requests remain (`stoppedBy: "budget"`), or if `ctx.clock()` has reached `ctx.deadline` (`"deadline"`).
   - Fetch the detail and compute its version: its `updateDate` joined with `actions.count`, the cosponsors' `countIncludingWithdrawnCosponsors`, and `summaries.count` (a missing count is 0). If that equals the stored `detailVersion`, the bill is unchanged: it costs one request.
   - Otherwise fetch actions, cosponsors, and summaries. Request a sub-list only when the detail's count for it is above zero; for cosponsors the count is `countIncludingWithdrawnCosponsors`. A reserved number therefore costs one request.
   - If the allowance runs out partway through a bill (`RequestBudgetExhausted`), drop what was fetched for that bill, leave it pending, and stop with `stoppedBy: "budget"`. If that bill was the first of the fetch phase, a full allowance was not enough for it: count it as failed with the entry `119 hr 1: too large`, so it goes to the back of the queue and cannot stop every run.
   - A `CongressApiError` on any of the bill's requests, a response that fails its schema, or a detail for a different bill than the one asked for skips the bill and counts it in `failed`, with an entry such as `119 hr 1: 500`, `invalid`, `no response`, or `mismatch`. Five temporary failures in a row (a 429, a 5xx, no response) stop the fetching with `stoppedBy: "failures"`; a permanent failure neither counts towards the five nor resets it.
4. **Write (through `tx`, no requests).** Upsert the listed bills (`congress`, `type`, `number`, `title`, `originChamber`, `introducedDate`, the latest action, `listUpdateDate`) with `needsDetail` true. For an unchanged bill, clear `needsDetail` and `detailFailedAt`. For each fetched bill, inside a savepoint: replace the stored actions, cosponsors, and summaries, set the detail fields and `sourceUrl`, derive and store `stage`, set `detailVersion`, clear `needsDetail` and `detailFailedAt`. Withdrawn cosponsors are stored with their `withdrawnDate`. A Postgres error of class 22 or 23 in the savepoint, such as a cosponsor who is not in `members`, skips the bill with the entry `119 hr 1: not stored (23503)`; any other error fails the run. For each failed bill, set `detailFailedAt` to `ctx.now` and leave `needsDetail` set.
5. **A fault that affects most records fails the run:** at least 10 failures that are new in this run (bills with no `detailFailedAt` before it), and more of them than bills whose detail was read without a fault, stored or unchanged.

After the write phase, in the same transaction, re-derive the stage of every stored bill whose stored detail is up to date (`needsDetail` is false), belongs to a Congress that has ended, and has a stage that is null or not final, so "died when the Congress ended" appears without waiting for the API to touch the bill. A bill at `to-president` or `passed-both` is left as it is. A bill that has only been listed is left alone: it has no actions yet, and would wrongly read as died. So is a fetched bill with a change waiting, because that change may be a passage in the last days of the Congress; it keeps its stage until the change is loaded, and plan 2b shows a note on it. The cost is that a bill whose detail always fails never reads as died. This reads the stored actions and makes no requests. Final stages are `law`, `vetoed`, `veto-overridden`, `pocket-vetoed`, `sent-to-states`, `agreed-to`, `failed-house`, `failed-senate`, and `died`.

`pending` is the number of bills with `needsDetail` when the run ends. A run keeps what it fetched in memory until the write phase, which at 6,000 responses is well within the service's memory, and a run that dies before writing loses only that run's requests. The first load of the 119th Congress, 21,060 measures at up to four requests each, therefore takes about 14 runs, or 7 hours, if a run's 6,000 requests fit in 20 minutes. At Task 0's median of 0.11 seconds a request they take 11 minutes; at 0.6 seconds they do not fit, and the deadline ends the run early with the rest left pending. It needs no separate backfill command.

**A run that stops early is recorded as succeeded, so the run record alone does not say a bill is current.** `needsDetail` does: a bill with it set is known to have a change that has not been loaded. This plan has no pages, so nothing is shown yet. Plan 2b must show a note on any bill with `needsDetail` set, and must not present that bill as up to date. Until plan 2b, the home page's "Data last updated" reads only the `heartbeat` source, so the signs that `members` or `bills` is failing are the run records and the service log.

- [ ] **Step 1: Write the failing tests** with a fake `fetch` serving fixtures and small hand-built list pages:
  - a first run lists three bills and stores full detail for each, with actions in the API's order and the stage set;
  - a second run with nothing changed makes list requests only, and with `ctx.since` at `2027-01-05T10:30:00.123Z` each carries exactly `fromDateTime=2027-01-05T09:30:00Z`;
  - a bill the list returns again with the same date and a newer detail `updateDate` is fetched in full, and an action that the new response no longer carries is gone;
  - a bill the list returns again whose detail `updateDate` is unchanged costs one request and is no longer pending;
  - with an allowance that runs out on a bill's second page of cosponsors, the run succeeds with `stoppedBy: "budget"`, that bill is still pending with none of its new rows stored, the bills before it are stored, and the next run finishes it;
  - when the first bill of the fetch phase exhausts a full allowance, the run succeeds, the bill is counted as failed with the entry `too large`, and the next run asks for it after every bill that has not failed;
  - with a clock that reaches the deadline after the second bill, the run stops there and succeeds;
  - a 503 on the second bill's actions skips that bill, stores the first and the third, and reports the second in `failedIds`; five 503s in a row stop with `stoppedBy: "failures"`; a 404 or an invalid detail is skipped without counting towards the five;
  - ten new failures and nine stored fails the run and stores nothing; ten bills that failed in an earlier run and no other change succeeds;
  - a stored detail clears `detailFailedAt`, and a bill that failed last run is asked for after one that has not;
  - while a detail request is in flight, a second connection can take `lock table bills in access exclusive mode nowait` (the test `members` has, for this table);
  - an error in the savepoint that is not of class 22 or 23 fails the run;
  - a detail whose `updateDate` is unchanged but whose cosponsor count grew is fetched in full;
  - a reserved number, whose list entry has a null `latestAction` and whose detail has no `actions`, `cosponsors`, `summaries`, or `policyArea`, is stored with a null latest action, its sponsor, and no child rows, after one detail request and no sub-list requests (Task 0's fixtures: the test parses `bill-list.119.hr.reserved.limit3.json`, drops its third entry, H.R. 110, which has no detail fixture, and serves the two reserved entries as the answer to the list request the pass makes; the details are `bill.119.hr.16.reserved.json` and `bill.119.hr.19.reserved.json`; the fake fetch answers only those paths, so a request for a reserved number's actions fails the test);
  - a detail with an empty `sponsors` list, made by editing a copy of a fixture in the test, is stored with a null sponsor;
  - a list page that repeats a bill from the page before stores it once;
  - with a budget that finishes one bill, one bill is complete, `pending` is 2, the run succeeds, and the next run finishes the rest without fetching the first again;
  - a Congress with an empty list (the `bill-list.120` fixture) succeeds with `listed: 0`, and a Congress that has not started is not requested;
  - a bill with a cosponsor whose `bioguideId` is not in `members` is skipped with the entry `not stored (23503)`, none of its new rows are stored, and the other bills of the run are;
  - a cosponsor with `sponsorshipWithdrawnDate` is stored with `withdrawnDate`;
  - a bill whose detail says `cosponsors: { count: 0, countIncludingWithdrawnCosponsors: 1 }` has its cosponsors requested, and the withdrawn row is stored;
  - a stored in-committee bill of an ended Congress becomes `"died"` on a run that fetches nothing, a `"to-president"` bill and a `"passed-both"` bill do not, a fetched bill whose stage was null becomes `"died"`, and a bill that has only been listed keeps a null stage;
  - `sourceUrl` is the bill's `legislationUrl`, a `www.congress.gov` address.
- [ ] **Step 2: Run** the test file. Expected: FAIL.
- [ ] **Step 3: Implement** `bills.ts` and register it.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Document** the two passes, the budget, and how long a first load takes in `docs/wiki/architecture.md`.
- [ ] **Step 6:** `npm run check`, then commit as `feat: ingest bills with actions, cosponsors, summaries, and stages`.

---

### Task 6: Load production

**Lead.** This task changes Railway and is not delegated. It needs Ryan's API key.

- [x] **Step 1:** The key is set on the Railway `ingest` service (done on 2026-12-30), which Task 4's merge gate needs.
- [ ] **Step 2:** Confirm `web` and `ingest` both run the merged commit (`railway deployment list --service <name>`), redeploying by hand if not, and that the `web` deploy log shows the migration. Then trigger a run and read its log. Expected: `members succeeded`, then `bills succeeded` with a `pending` count.
- [ ] **Step 3:** After the scheduled runs have brought `pending` to 0, compare a sample chosen beforehand against Congress.gov: ten bills across all eight types, including H.R. 1, with their stage, sponsor, cosponsor count, and latest action; and ten members with their party, state, and chamber. Record the sample and the result in `docs/wiki/log.md`.
- [ ] **Step 4:** Check the request counts in the run summaries stay within 500 for `members` and 6,000 for `bills`, and that each run finished inside 30 minutes.

## What this plan leaves for later plans

- Every page that shows this data, the mockup round, Playwright, and HTML sanitizing for summaries: plan 2b. Two requirements carry over to it: each page's "Data last updated" reads the sources it draws on (`members`, `bills`), and a bill with `needsDetail` set shows a note that an update is waiting to be loaded.
- Roll-call votes, the Senate member ID mapping, missed votes, and the Speaker's dates: plan 3.
- Member photographs: not stored until the reuse terms are confirmed.
