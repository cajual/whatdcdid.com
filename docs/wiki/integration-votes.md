# Roll-call votes

The `votes` source stores roll-call votes with how each member voted. It loads the House's votes from the Congress.gov API. The Senate's votes are not loaded yet; they will come from the Senate's own files, because the API has none. No page shows votes yet.

`src/congress/votes.ts` checks the API's answers and turns a House vote into a `StoredVote`, a shape that fits both chambers. `src/congress/vote-rules.ts` holds [our own rules](data-model.md#roll-call-votes) for what a vote was about and how it ended. `storeVote` in `src/ingest/sources/votes.ts` applies the rules, counts the totals, and writes the vote.

The facts about the API on this page come from responses recorded on 2026-12-31: the whole list of the second session of the 119th Congress, five votes from the list of the first, and roll calls 1, 72, 74, and 123 of the second in full.

## The three House endpoints

| Path | What it gives | Schema |
| --- | --- | --- |
| `/house-vote/{congress}/{session}` | Every House vote of a session, a few fields each | `houseVoteListPage` |
| `/house-vote/{congress}/{session}/{roll}` | One vote, with its question and the totals of each party | `houseVoteDetail` |
| `/house-vote/{congress}/{session}/{roll}/members` | How each member voted | `houseVoteMembers` |

The members come in one answer without pages, even though there are more than the 250 that other lists give at once. The lists had 362 votes for the first session and 383 for the second.

## What the responses do that you might not expect

- For a vote on an amendment, the list leaves out the bill and the detail gives it. Roll call 123 is on H.Amdt. 175, and only its detail names H.Res. 1175. We read the bill from the detail.
- The result of a quorum call, which only records who is present, is "Passed". We store that text and no outcome.
- The same position is "Yea" or "Nay" in some votes and "Aye" or "No" in others.
- `startDate` carries Washington's offset, so its written day is the day in Washington. Roll call 123 was at 1:22 in the morning, so its day is not the one on which that evening's session began.
- The party totals list a party with no member in the vote, as four zeros.

## How a run works

A run lists both sessions of each covered Congress that has started. It skips a session whose list is empty or answers 404. Any other failure of a list fails the run. It then fetches two answers for each vote that is not stored, or whose `updateDate` in the list differs from the stored `list_stamp`, oldest first. The limits, the concurrency, and the handling of failures are the ones [`members` and `bills` use](architecture.md#limits-on-a-run). The budget is 2,000 requests, and a first load of the 119th Congress needs about 1,500.

A vote is replaced whole when its stamp changes: the old row goes, with its party totals and positions, and a new one with a new `id` is written. Do not use the `id` in an address.

The summary has these fields besides the ones all three sources share:

- `unchanged`: listed votes that were stored already under the same stamp.
- `pending`: listed votes that are still missing or out of date when the run ends. Failed votes are among them.
- `unmatched`: positions stored in this run without a Bioguide ID, because the member is not in `members`.
- `totalsDiffer`: votes stored in this run whose party totals from the API disagree with our count. We store our count, so that the totals always match the names. All four recorded votes agreed.

## When a vote is rejected

A rejected vote is counted as failed with the reason `invalid`, and nothing of it is stored. The others are not affected. This happens when a member's cast is a word we do not know, when `sourceDataURL` is not on `https://clerk.house.gov/`, or when the list of members is empty. An empty list would otherwise be stored as a vote of 0 to 0.

An election of the Speaker would be rejected, because members then name a candidate instead of voting yea or nay. None is among the recorded votes. Each such vote costs two requests in every run and keeps `failed` above zero.

## Known limits

- The table has no column for a failure, so a vote that failed before keeps its place in the order instead of moving to the back. If the five oldest votes that are waiting all got temporary errors (a 5xx, for example) in every run, each run would stop there and never reach the newer ones.
- A position stored without a Bioguide ID stays that way until the vote's stamp changes, even if the member is stored later. `votes` runs after `members`, which stores every listed member before their details, so this needs a member whom the vote names and the member list does not.
- Nothing recalculates the kind and the outcome of stored votes when `VOTE_RULES_VERSION` is raised.

## Fixtures

The recordings in `test/fixtures/votes/` are cut down to a few votes and members. Its README says what was changed.
