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

A run lists both sessions of each covered Congress that has started. It skips a session whose list is empty or answers 404. Any other failure of a list fails the run. It then fetches two answers for each vote that is not stored, or whose `updateDate` in the list differs from the stored `list_stamp`, oldest first. Votes that failed before come after all the others, as [Failed votes](#failed-votes) explains. The limits, the concurrency of eight votes at once, and most of the handling of failures are the ones [`members` and `bills` use](architecture.md#limits-on-a-run). The budget is 2,000 requests, and a first load of the 119th Congress needs about 1,500.

A vote is replaced whole when its stamp changes: the old row goes, with its party totals and positions, and a new one with a new `id` is written. Do not use the `id` in an address.

Before its first request, a run applies the current rules to stored votes whose `rules_version` is not `VOTE_RULES_VERSION`. It works from their stored fields, 1,000 votes at a time, and commits each batch. The type of vote is not stored, but a vote has the kind `quorum` only if its type was "Quorum", so a stored quorum call stays one. A new rule that depends on the type in any other way would need a column for it.

The summary has these fields besides the ones all three sources share:

- `unchanged`: listed votes that were stored already under the same stamp.
- `pending`: listed votes that are still missing or out of date when the run ends. Failed votes are among them.
- `listRejected`: malformed entries in the lists. The run goes on without them. A list page without its `houseRollCallVotes` or `pagination` still fails the run.
- `retryLast`: the votes that failed and are still waiting, in the order in which the next run tries them.
- `reclassified`: stored votes whose kind and outcome were worked out again.
- `unmatched`: positions stored in this run without a Bioguide ID. It is always 0 for the House, whose records give an ID for every member.
- `totalsDiffer`: votes stored in this run for which the API's party totals and our count have the same number of members but divide them differently. `totalsDifferIds` names the first ten. We store our count, so that the totals always match the names. An election is not compared. The other six recorded votes agreed.

## When a vote is rejected

A rejected vote is counted as failed with the reason `invalid`, and nothing of it is stored. The others are not affected. It is asked for again in the next run. Besides an answer that does not match its schema, these are the reasons:

- A member's cast is a word we do not know, in a vote that is not an election.
- The number of members differs from the sum of the API's party totals, or the API gives no totals to compare with. Without this check, a list that is not complete yet would be stored as a complete vote. An election has no party totals, so only an empty list is caught there.
- The answer with the members names a next page. All members have come in one answer so far, and a first page alone must not be stored.
- `startDate` has an offset other than -04:00 or -05:00. We store its written day as the day in Washington, which would be wrong for another offset.
- `sourceDataURL` is not on `https://clerk.house.gov/`.

## Failed votes

The table has no column for a failure, so each successful run leaves the list `retryLast` in its summary for the next one. Votes that failed before and were not reached this time stay at the front of the list, and those that failed this time go behind them.

As long as runs succeed, this guarantees two things:

- A run tries every waiting vote that has not failed before it tries one that has.
- Among the votes that failed, each one gets its turn, because the ones just tried go to the back.

It does not guarantee how many runs that takes. Five temporary errors in a row (a 5xx, for example) stop a run, so if many of the oldest votes get one, each run moves only about five of them out of the way.

A run that fails leaves no list, and the next one starts from the list of the last successful run. A run fails if at least ten votes failed and none was stored, or if ten listed entries were malformed and none was good. We want that, because the fault then lies in the API or in our code, and a successful run would make old votes look up to date. The cost is that such a run learns nothing about which votes to try last. If the same ten or more votes failed in every run, each run that stored no other vote would fail, even when no other vote is waiting, until someone looked at them.

## Fixtures

The recordings in `test/fixtures/votes/` are cut down to a few votes and members. Its README says what was changed.
