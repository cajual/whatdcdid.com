# Roll-call vote fixtures

House votes recorded from `https://api.congress.gov/v3` on 2026-12-31 and then shortened. `house-vote.119.2.74.members.json` is `/house-vote/119/2/74/members`, and `house-vote-list.119.2.p1.json` is the first page of `/house-vote/119/2`.

- The two pages of the second session's list keep only some of their votes. The first keeps the four recorded in full, and the second keeps one for each combination of result, type of vote, and whether there is an amendment. `pagination` is as recorded, so its `count` is the full 383.
- `house-vote-list.119.1.limit5.json` was requested with `limit=5` and is complete.
- Each members file keeps the first two members for each cast and party, or the only one.
- `votePartyTotal` in each detail file, including the candidates' totals of the election, was recounted from the members that were kept.

In the first session, roll call 1 is a quorum call, 2 is the election of the Speaker, and 3 is on the previous question. In the second, roll call 1 is a quorum call, 72 failed under a two-thirds rule, 74 agreed to a resolution, and 123 rejected an amendment. The files hold no API key.
