# Roll-call votes

The `votes` source stores roll-call votes with how each member voted. It loads the House's votes from the Congress.gov API. The Senate's votes are not loaded yet; they will come from the Senate's own files, because the API has none. No page shows votes yet.

`src/congress/votes.ts` checks the API's answers and turns a House vote into a `StoredVote`, a shape that fits both chambers. `src/congress/vote-rules.ts` holds [our own rules](data-model.md#roll-call-votes) for what a vote was about and how it ended. `storeVote` in `src/ingest/sources/votes.ts` applies the rules, counts the totals, and writes the vote.

The facts about the API on this page come from responses recorded on 2026-12-31: the whole list of the second session of the 119th Congress, five votes from the list of the first, and seven votes in full: roll calls 1, 2, and 3 of the first session and 1, 72, 74, and 123 of the second.

## The three House endpoints

| Path | What it gives | Schema |
| --- | --- | --- |
| `/house-vote/{congress}/{session}` | Every House vote of a session, a few fields each | `houseVoteListPage` |
| `/house-vote/{congress}/{session}/{roll}` | One vote, with its question and the totals of each party | `houseVoteDetail` |
| `/house-vote/{congress}/{session}/{roll}/members` | How each member voted | `houseVoteMembers` |

The members come in one answer without pages, even though there are more than the 250 that other lists give at once. The lists had 362 votes for the first session and 383 for the second.

## What the responses do that you might not expect

- For a vote on an amendment, the list leaves out the bill and the detail gives it. Roll call 123 is on H.Amdt. 175, and only its detail names H.Res. 1175. We read the bill from the detail.
- A quorum call, which only records who is present, has the result "Passed". We store that text and no outcome. Its question can be "Call of the House" or "Call By States", so only the `voteType` "Quorum" shows what it is.
- In the election of the Speaker (roll call 2 of the first session), `voteCast` is the name of a candidate, `result` is the winner's name, and the detail has totals for candidates instead of parties. The `voteType` is still "Yea-and-Nay".
- The same position is "Yea" or "Nay" in some votes and "Aye" or "No" in others.
- `startDate` carries Washington's offset, so its written day is the day in Washington. Roll call 123 was at 1:22 in the morning, so its day is not the one on which that evening's session began.
- The party totals list a party with no member in the vote, as four zeros.

## How a run works

A run lists both sessions of each covered Congress that has started. It skips a session whose list is empty or answers 404. Any other failure of a list fails the run. It then fetches two answers for each vote that is not stored, or whose `updateDate` in the list differs from the stored `list_stamp`, oldest first. Votes that the last successful run names in its `failedIds` come after all the others, so they cannot hold up newer votes. The limits, the concurrency, and the handling of failures are the ones [`members` and `bills` use](architecture.md#limits-on-a-run). The budget is 2,000 requests, and a first load of the 119th Congress needs about 1,500.

A vote is replaced whole when its stamp changes: the old row goes, with its party totals and positions, and a new one with a new `id` is written. Do not use the `id` in an address.

Before its first request, a run applies the current rules to stored votes whose `rules_version` is not `VOTE_RULES_VERSION`. It works from their stored fields, 1,000 votes at a time, and commits each batch. The type of vote is not stored, but a vote has the kind `quorum` only if its type was "Quorum", so a stored quorum call stays one. A new rule that depends on the type in any other way would need a column for it.

The summary has these fields besides the ones all three sources share:

- `unchanged`: listed votes that were stored already under the same stamp.
- `pending`: listed votes that are still missing or out of date when the run ends. Failed votes are among them.
- `reclassified`: stored votes whose kind and outcome were worked out again.
- `unmatched`: positions stored in this run without a Bioguide ID. It is always 0 for the House, whose records give an ID for every member.
- `totalsDiffer`: votes stored in this run whose party totals from the API disagree with our count. We store our count, so that the totals always match the names. An election is not compared. The other six recorded votes agreed.

## When a vote is rejected

A rejected vote is counted as failed with the reason `invalid`, and nothing of it is stored. The others are not affected. This happens when a member's cast is a word we do not know in a vote that is not an election, when `sourceDataURL` is not on `https://clerk.house.gov/`, or when the list of members is empty. An empty list would otherwise be stored as a vote of 0 to 0.

## Known limits

The table has no column for a failure, so a run knows only the failures that the last successful run named, and that is at most ten. Five temporary errors in a row (a 5xx, for example) stop a run. If ten or more of the oldest waiting votes got one in every run, the runs could take turns stopping at two groups of five and never reach the newer votes.

## Fixtures

The recordings in `test/fixtures/votes/` are cut down to a few votes and members. Its README says what was changed.
