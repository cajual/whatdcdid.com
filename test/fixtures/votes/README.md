# Roll-call vote fixtures

## The House

House votes recorded from `https://api.congress.gov/v3` on 2026-12-31 and then shortened. `house-vote.119.2.74.members.json` is `/house-vote/119/2/74/members`, and `house-vote-list.119.2.p1.json` is the first page of `/house-vote/119/2`.

- The two pages of the second session's list keep only some of their votes. The first keeps the four recorded in full, and the second keeps one for each combination of result, type of vote, and whether there is an amendment. `pagination` is as recorded, so its `count` is the full 383.
- `house-vote-list.119.1.limit5.json` was requested with `limit=5` and is complete.
- `house-vote-list.120.1.unbegun.json` is the complete list of a session that had not begun, `/house-vote/120/1`.
- Each members file keeps the first two members for each cast and party, or the only one.
- `votePartyTotal` in each detail file, including the candidates' totals of the election, was recounted from the members that were kept.

In the first session, roll call 1 is a quorum call, 2 is the election of the Speaker, and 3 is on the previous question. In the second, roll call 1 is a quorum call, 72 failed under a two-thirds rule, 74 agreed to a resolution, and 123 rejected an amendment. The files hold no API key.

## The Senate

XML files recorded from `https://www.senate.gov/legislative` on 2026-12-31 and then shortened. `senate-vote.119.2.1.xml` is `/LIS/roll_call_votes/vote1192/vote_119_2_00001.xml`.

- `senate-menu.119.2.xml` keeps 30 of the menu's 340 votes: those recorded in full, one for each combination of question and result, one with an `&amp;` in its title, and two on many nominations at once (124 and 331), with the first two of their matters.
- `senate-menu.119.1.xml` keeps 4 of the first session's 659 votes: 1, 372, 524, and 616. 524 has the first three of its 48 matters.
- `senate-vote.119.2.331.xml` and `senate-vote.119.1.524.xml` are votes on many nominations. They keep the last three of their 103 and 48 documents and amendments, which are the first three named in `vote_question_text` and `vote_document_text`. Both texts were cut to match.
- Each vote file keeps the first two members for each cast and party, or the only one. `count` was recounted from them. A result can therefore disagree with the counts: 338 was confirmed and has 2 yeas and 4 nays here.
- `senate-vote.119.1.372.xml`, a tie that the vice president broke, keeps six Yeas instead of two, so that it is still a tie.
- `senate-vote.115.2.223.xml` has a paired vote ("Present, Giving Live Pair"). There is no recorded menu of the 115th Congress.
- `senate-members.xml` keeps the senators who are in one of the shortened vote files, with their ID, name, party, state, and Bioguide ID.
- `senate-vote-missing.txt` is the start of the HTML page that the site sends with status 200 for a vote that does not exist.
