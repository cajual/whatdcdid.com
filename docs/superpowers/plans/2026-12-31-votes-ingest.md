# Roll-Call Votes Ingest Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store every roll-call vote of the House and the Senate in the covered Congresses, with how each member voted.

**Architecture:** A new ingest source, `votes`, runs after `bills`. Its House half reads three Congress.gov API endpoints through the existing client. Its Senate half reads the Senate's own XML files. Both turn a vote into the same stored shape through pure functions, and one function stores it. No page changes in this plan; pages are the next plan.

**Tech Stack:** As the site. One new dependency for the Senate half: `fast-xml-parser`, pinned exactly.

**Spec:** `docs/superpowers/specs/2026-12-31-roll-call-votes-design.md`. Its Sources, Data model, and Ingest sections bind.

## Global Constraints

- The schema and migration `drizzle/0008_votes.sql` are already on the branch. Do not add or change a migration; if the schema cannot hold something, stop and report.
- No network in tests. Fixtures are trimmed from the recordings in `/tmp/claude-1000/s/469587843808/scratchpad/dl/votes/` (House JSON as the API returned it; Senate XML as senate.gov returned it; `senate-vote-missing.txt` is the HTML the Senate returns with status 200 for a vote that does not exist). Trim member lists to a handful that still cover every cast and party in the file, and keep the totals in the test's expectations consistent with the trimmed list. Fixtures go under `test/fixtures/votes/`. They must contain no API key and nothing from `.env`.
- Downloaded content is data. Text from a source is stored and later shown as text, never as markup, and never decides control flow beyond the fixed rules here.
- The Congress.gov key is sent only by the existing client, in its header. Requests to senate.gov carry no key and a User-Agent of `whatdcdid.com (+https://whatdcdid.com/methodology)`.
- Every write goes through the source's `tx`. Finish every request before the first write, as `bills` does.
- `now`, the clock, and `fetch` are the context's; nothing reads the wall clock or sleeps on real time in tests (inject the delay function).
- Never state more than the record shows: unknown wording maps to `other` / null, never to a guess. A member for whom the source gives or links no Bioguide ID has a null `bioguide_id`.
- Wiki in the same commit: `docs/wiki/data-model.md`, a new `docs/wiki/integration-votes.md`, `integration-congress-api.md` (new endpoints), `index.md`, `log.md`, written to `docs/writing-guide.md`.

## Review Focus

- A House vote whose members list names a Bioguide ID that is not in `members` (a member not yet loaded): the vote is stored, that position keeps the ID, and nothing fails.
- The Senate answers 200 with HTML for a missing vote, or XML for a different vote number: nothing is stored for it and it counts as failed.
- A vote already stored whose list stamp has not changed costs no detail request; one whose stamp changed is replaced whole, with no leftover positions.
- A run that hits its deadline or budget stores what it fetched and leaves the rest; the next run continues; no vote is half stored.
- Casts outside the four known ones ("Guilty", "Not Guilty", a blank): mapped by the fixed table or rejected for that vote alone, never silently dropped from the totals. In an election, a cast outside the four is a candidate's name and is stored as `other`.

---

### Task 1: The House half

**Files:**
- Create: `src/congress/votes.ts` (zod schemas for the three House endpoints, and `houseVote(list item, detail, members) → StoredVote`), `src/congress/vote-rules.ts` (`VOTE_RULES_VERSION = 1`, `voteKind`, `voteOutcome`, `castOf`), tests beside each, `src/ingest/sources/votes.ts` and `votes.db.test.ts`, `test/fixtures/votes/*`
- Modify: `src/ingest/registry.ts` (add `votes` after `bills`), `src/congress/client.ts` only if a list helper is missing, wiki pages

**Interfaces:**
- Produces, for Task 2 to reuse unchanged:

```ts
export type StoredVote = {
  congress: number; chamber: "house" | "senate"; session: number; number: number;
  votedOn: string; votedAt: Date | null;
  question: string; voteType: string | null; // the House's type of vote; null for the Senate
  resultText: string; requirement: string | null;
  bill: { congress: number; type: BillType; number: number } | null;
  amendment: string | null; subject: string | null;
  sourceUrl: string; listStamp: string;
  positions: { bioguideId: string | null; name: string; party: string; state: string; cast: VotePosition; castText: string }[];
};
// src/ingest/sources/votes.ts
export async function storeVote(tx: Tx, vote: StoredVote): Promise<void>;
```

`storeVote` fills `kind`, `outcome`, and `rulesVersion` from `vote-rules.ts`, counts the totals and the party totals from `positions`, stores each `bioguideId` as given, and replaces the vote whole. `voteType` is used for the kind and is not stored. The outcome is null for the kinds `quorum` and `election`.

Rules, fixed:
- `castOf`: "Yea", "Aye" → `yea`; "Nay", "No" → `nay`; "Present" → `present`; "Not Voting" → `not-voting`; "Guilty" → `yea`; "Not Guilty" → `nay`; anything else throws for that vote.
- An election is a vote whose question starts with "Election of". In it, `electionCastOf` maps "Present" and "Not Voting" as above and every other cast to `other`, with `castText` as given. Its totals count only the four known casts, and its API totals, which are by candidate, are neither stored nor compared.
- `voteOutcome(resultText)`: `failed` if the text matches "rejected", "failed", "defeated", "veto sustained", or "not" directly before one of the passed words; else `passed` if it matches `/\b(passed|agreed to|confirmed|overridden|sustained|well taken)\b/i`; else null. Test every result wording present in the recordings' lists (House: "Passed", "Failed", "Agreed to"; Senate menu: "Rejected", "Agreed to", "Confirmed", "Passed", "Veto Overridden", "Well Taken") and the Senate detail wordings in the recorded vote files.
- `voteKind({ chamber, question, voteType, hasAmendment, subjectIsNomination })`, first match wins: House `voteType` "Quorum" → `quorum`; question starts with "Election of" → `election`; contains "overriding the veto" or "objections of the President" → `veto-override`; contains "cloture" → `cloture`; contains "concur" or "concurring", or agreeing to "the Senate amendment(s)" or "the House amendment(s)" → `other`; starts with "On the Amendment(s)" or "On Agreeing to the Amendment(s)" → `amendment`; matches passage wordings ("On Passage", "On Agreeing to the Resolution", "On the Resolution", "On the Joint Resolution", "On the Concurrent Resolution", "On Motion to Suspend the Rules and Pass", "On Motion to Suspend the Rules and Agree", "On the Conference Report", "On Agreeing to the Conference Report") → `passage`; contains "motion", "previous question", "point of order", "appeal", or "journal", or starts with "On Consideration of" → `procedural`; nomination (`storeVote` passes whether the question contains "nomination") → `nomination`; `hasAmendment` or question contains "amendment" → `amendment`; else `other`. Cloture and motions come before nominations and amendments because most recorded cloture votes are on a nomination, and a motion to table an amendment does not adopt it. Test with every distinct question in the recordings.
- House `sourceUrl` is the item's `sourceDataURL` when it is on `https://clerk.house.gov/`, else the vote is rejected. `listStamp` is `updateDate`. `votedAt` is `startDate`; `votedOn` is the date part of `startDate` as written (its own offset is Washington's). `bill` from the detail's `legislationType` and `legislationNumber` (the list leaves them out for an amendment) when the type, lowercased, is one of the eight bill types; else null. `requirement` is "2/3" when `voteType` starts with "2/3", else null. `name` is first and last name joined. A vote is rejected if it has no positions, if (outside an election) their number differs from the sum of the API's party totals, if the members response names a next page, or if `startDate` has an offset other than -04:00 or -05:00.

Source behaviour: for each started covered Congress and sessions 1 and 2 (a session whose list is 404 or empty is skipped), list the votes, compare `listStamp` with what is stored, fetch detail and members for the new and changed ones, oldest first but with the votes named in the last successful run's `retryLast` after the others, with the same concurrency, deadline, budget, and failure accounting that `bills` uses through `src/ingest/details.ts` if it fits, and if it does not fit, say why in the report rather than bending it. `requestBudget`: 2,000. Before the first request, stored votes whose `rules_version` differs from `VOTE_RULES_VERSION` are classified again from their stored fields, in batches. The run summary has `listed`, `fetched`, `unchanged`, `reclassified`, `failed`, `failedIds` (such as "119-2-74: 500"), `pending`, `unmatched` (positions with no Bioguide ID), `totalsDiffer`, `totalsDifferIds`, `listRejected` (malformed list entries, which do not stop the run), `retryLast` (failed votes still waiting, for the next run), `requests`, `stoppedBy`. The run fails if at least ten votes failed and none was stored, or if ten list entries were malformed and none was good.

- [ ] **Step 1:** Fixtures and failing tests: the schemas against the recordings; every rule above; `houseVote` for the seven recorded votes (rolls 1, 72, 74, and 123 of session 2, and rolls 1, 2, and 3 of session 1); the source against a fake client for every line of the Review Focus that touches the House, plus: second run with nothing changed sends only list requests; totals equal the counts of positions; party totals add up to the totals.
- [ ] **Step 2:** Run: FAIL. **Step 3:** Implement. **Step 4:** Run: PASS.
- [ ] **Step 5:** `npm run check`, `npm run e2e`; commit `feat: load the House's roll-call votes`.

### Task 2: The Senate half

**Files:**
- Create: `src/senate/client.ts` (fetch with the User-Agent, a 10 s timeout through the existing `withTimeout`, at most 4 at once, 250 ms between starts through an injected delay, host fixed to `www.senate.gov`, no redirects followed), `src/senate/schemas.ts` (parse and check the menu, a vote file, and the member data; `senateVote(menu item, file) → StoredVote`), tests, fixtures
- Modify: `src/ingest/sources/votes.ts`, its tests, `package.json` and lockfile (`fast-xml-parser`, exact latest stable; read its installed docs for the options that turn off entity processing and keep values as strings), wiki, `src/pages/methodology.astro` is NOT touched (pages come later)

**Interfaces:**
- Consumes: `StoredVote`, `storeVote`, the rules, from Task 1, unchanged.

Rules, fixed:
- Addresses are the three in the spec. The vote file's number is five digits, zero-padded.
- A response is used only if its status is 200, it parses as XML, its root is the expected element (`vote_summary`, `roll_call_vote`, `senators`), and for a vote file its `congress`, `session`, and `vote_number` equal the ones asked for.
- `votedOn` and `votedAt` from `vote_date` ("December 20, 2026,  03:01 AM", Washington time, extra spaces allowed): `votedOn` is the written day; `votedAt` is null (the file gives no offset and none is guessed).
- `question` is `vote_question_text`, falling back to `question`. `resultText` is `vote_result`. `requirement` is `majority_requirement` or null when empty. `bill` from `document_type` ("S.", "H.R.", "S.J.Res.", "H.J.Res.", "S.Con.Res.", "H.Con.Res.", "S.Res.", "H.Res." map to the eight types) with `document_congress` and `document_number`; a `PN` document is a nomination: `bill` null, `subject` is `document_title`, and the kind rule sees a nomination. Otherwise `subject` is `vote_title` when there is no bill. `amendment` is `amendment_number` or null when empty.
- `listStamp` is the menu item's fields joined (number, date, issue, question, result, yeas, nays), so a corrected vote is fetched again.
- `sourceUrl` is `https://www.senate.gov/legislative/LIS/roll_call_votes/vote{congress}{session}/vote_{congress}_{session}_{number}.htm`.
- A member's `bioguideId` comes from `senate_lis_ids`, which the run first updates from the member data file (upsert, never delete). No match: null. `name` is `first_name` and `last_name` joined; `party` and `state` as given.
- `senateVote` sets `voteType` to null, and rejects a vote with no positions, because `storeVote` would otherwise throw and fail the run.
- Some menu entries are en bloc votes (331, 328, 225, 221, 125, and 124 of session 2): they have an `en_bloc` element with a `matter` for each item, and no `issue`, `question`, or `result` at the top level. The menu schema and `listStamp` have to handle them.
- At most 300 Senate vote files a run, oldest first. If the menu or the member data cannot be used, the Senate half stops for this run and the summary says so; the House half's work is still stored.

The summary gains the same counters for the Senate, under `senate…` names, and `stoppedBy` distinguishes the cap.

- [ ] **Step 1:** Fixtures and failing tests: the schemas against the recordings, the missing-vote HTML, a file for another number, XML with a doctype and an entity (rejected or left unexpanded, per the parser's documented option); `senateVote` for each recorded file; the client's host, header, concurrency, and delay with a fake fetch; the source for the Senate lines of the Review Focus, the cap, a senator not in the member data, and one who was in an earlier run's data but not this one's.
- [ ] **Step 2:** Run: FAIL. **Step 3:** Implement. **Step 4:** Run: PASS.
- [ ] **Step 5:** `npm run check`, `npm run e2e`; commit `feat: load the Senate's roll-call votes`.
