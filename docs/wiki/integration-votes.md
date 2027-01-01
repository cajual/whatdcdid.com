# Roll-call votes

The `votes` source stores roll-call votes with how each member voted. It loads the House's votes from the Congress.gov API, and the Senate's from the Senate's own XML files, because the API has none. [The votes pages](votes-pages.md) show them.

The two halves of a run share the order of fetching, the handling of failures, and the storing. The sections up to [Fixtures](#fixtures) describe the House's half and what both have in common, and [The Senate's files](#the-senates-files) and the sections after it say what is different for the Senate.

`src/congress/votes.ts` checks the API's answers and turns a House vote into a `StoredVote`, a shape that fits both chambers. `src/senate/schemas.ts` does the same for the Senate's files. `src/congress/vote-rules.ts` holds [our own rules](data-model.md#roll-call-votes) for what a vote was about and how it ended. `storeVote` in `src/ingest/sources/votes.ts` applies the rules, counts the totals, and writes the vote.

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
- `legislationNumber` is text. If it is not a positive whole number, or `legislationType` is not one of the eight bill types, we store the vote without a bill. No recorded vote has such a number.
- A quorum call, which only records who is present, has the result "Passed". We store that text and no outcome. Its question can be "Call of the House" or "Call By States", so only the `voteType` "Quorum" shows what it is.
- In the election of the Speaker (roll call 2 of the first session), `voteCast` is the name of a candidate, `result` is the winner's name, and the detail has totals for candidates instead of parties. The `voteType` is still "Yea-and-Nay".
- The same position is "Yea" or "Nay" in some votes and "Aye" or "No" in others.
- `startDate` carries Washington's offset, so its written day is the day in Washington. Roll call 123 was at 1:22 in the morning, so its day is not the one on which that evening's session began.
- The party totals list a party with no member in the vote, as four zeros.
- The list of a session that has not begun answers 200 with no votes, a `count` of 0, and no `next`. On 2026-12-31 this was so for both sessions of the 120th Congress, and even for a third session of the 119th.

## How a run works

A run lists the first session of each covered Congress that has started. It lists the second one too from 1 January (UTC) of the year after the Congress started, the year in which second sessions begin. It skips a session whose list is empty or answers 404. Any other failure of a list fails the run, and so does a 404 on a later page. A list with [fewer different votes than its `count`](integration-congress-api.md#a-list-can-skip-records) is not used, and the run ends as failed but keeps the votes of the other sessions and of the Senate. For that comparison each malformed entry counts as a vote, because it may not say which one it is. One that is on two pages can therefore hide a vote that is on none. It then fetches two answers for each vote that is not stored, or whose `updateDate` in the list differs from the stored `list_stamp`, oldest first. Votes that failed before come after all the others, as [Failed votes](#failed-votes) explains. The limits, the concurrency of eight votes at once, and most of the handling of failures are the ones [`members` and `bills` use](architecture.md#limits-on-a-run). The budget is 2,000 requests, and a first load of the 119th Congress needs about 1,500.

A vote is replaced whole when its stamp changes: the old row goes, with its party totals and positions, and a new one with a new `id` is written. Do not use the `id` in an address.

Before its first request, a run applies the current rules to stored votes whose `rules_version` is not `VOTE_RULES_VERSION`. It works from their stored fields, 1,000 votes at a time, and commits each batch. The type of vote is not stored, but a vote has the kind `quorum` only if its type was "Quorum", so a stored quorum call stays one. A new rule that depends on the type in any other way would need a column for it.

The summary has these fields for the House, besides the ones all three sources share:

- `unchanged`: listed votes that were stored already under the same stamp.
- `pending`: listed votes that are still missing or out of date when the run ends. Failed votes are among them.
- `listRejected`: malformed entries in the lists. The run goes on without them. A list page without its `houseRollCallVotes` or `pagination` still fails the run.
- `retryLast`: the votes that failed and are still waiting, in the order in which the next run tries them.
- `reclassified`: stored votes whose kind and outcome were worked out again.
- `unmatched`: House positions stored in this run without a Bioguide ID. It is always 0, because the House's records give an ID for every member.
- `totalsDiffer`: votes stored in this run for which the API's party totals and our count have the same number of members but divide them differently. `totalsDifferIds` names the first ten. We store our count, so that the totals always match the names. An election is not compared. The other six recorded votes agreed.

## When a vote is rejected

A rejected vote is counted as failed with the reason `invalid`, and nothing of it is stored. The others are not affected. It is asked for again in the next run. Besides an answer that does not match its schema, these are the reasons:

- A member's cast is a word we do not know, in a vote that is not an election.
- The number of members differs from the sum of the API's party totals, or the API gives no totals to compare with. Without this check, a list that is not complete yet would be stored as a complete vote. An election has no party totals, so only an empty list is caught there.
- The answer with the members names a next page. All members have come in one answer so far, and a first page alone must not be stored.
- `startDate` has an offset other than -04:00 or -05:00. We store its written day as the day in Washington, which would be wrong for another offset.
- `sourceDataURL` is not on `https://clerk.house.gov/`.

## Failed votes

The table has no column for a failure, so each run that is not rolled back leaves the list `retryLast` in its summary for the next one. That includes a run that ends as failed because of a [short list](integration-congress-api.md#a-list-can-skip-records). Without that, ten votes that always fail would count as new in every run while another session's list stays short, and would undo the Senate's votes each time. Votes that failed before and were not reached this time, or whose own list was short, stay at the front of the list, and those that failed this time go behind them.

As long as runs are not rolled back, this guarantees two things:

- A run tries every waiting vote that has not failed before it tries one that has.
- Among the votes that failed, each one gets its turn, because the ones just tried go to the back.

It does not guarantee how many runs that takes. Five temporary errors in a row (a 5xx, for example) stop a run, so if many of the oldest votes get one, each run moves only about five of them out of the way.

A run that is rolled back leaves no list, and the next one starts from the newest list there is. A run is rolled back if at least ten votes failed for the first time and none was stored, or if ten listed entries were malformed and none was good. We want that, because the fault then lies in the API or in our code, and a successful run would make old votes look up to date. The cost is that such a run learns nothing about which votes to try last. Votes on the list do not count towards the ten. Otherwise ten votes that always fail would fail every run in which no other vote is stored, and take that run's Senate votes with them. A run can therefore succeed while many old votes keep failing, and `failed` and `failedIds` in its summary are the only sign of it.

## The Senate's files

The files are public and need no key. The facts here come from files recorded on 2026-12-31: the menus of both sessions of the 119th Congress with their 659 and 340 votes, the member data, fourteen vote files (1, 372, 524, and 616 of the first session, and 1, 299, 302, 316, 317, 331, 332, 338, 339, and 340 of the second), and the answer for a vote that does not exist. One vote of the 115th Congress was recorded later for its paired vote. A trial load on the same day stored all 999 votes of the two sessions, and none failed.

| Path under `https://www.senate.gov/legislative` | What it gives | Schema |
| --- | --- | --- |
| `/LIS/roll_call_lists/vote_menu_{congress}_{session}.xml` | Every vote of a session, a few fields each | `senateMenu` |
| `/LIS/roll_call_votes/vote{congress}{session}/vote_{congress}_{session}_{number}.xml` | One vote and how each senator voted. The number has five digits | `senateVoteFile` |
| `/LIS_MEMBER/cvc_member_data.xml` | The sitting senators, with the Senate's own ID and the Bioguide ID of each | `senateMembers` |

They do these things that you might not expect:

- For a vote that does not exist, the site answers 200 with an HTML page. We take that and a 404 to mean that there is no such file.
- For the menu of a session that has not begun, the site gave two other answers on 2026-12-31:
  - `vote_menu_120_2.xml` and `vote_menu_119_3.xml` were a redirect (302) to `https://www.senate.gov/pagelayout/general/one_item_and_teasers/file_not_found.htm`. We take a redirect to exactly that address to mean that there is no such file. Any other redirect can mean that the file has moved, so it is a fault.
  - `vote_menu_120_1.xml` was a menu, but that of the second session of the 119th Congress, which was the newest one. We therefore compare the Congress and session inside a menu with the ones we asked for.
- A vote on an amendment names it in an element inside the menu's question: `<question>On the Amendment <measure>S.Amdt. 4272</measure></question>`. This was so for 60 of the 340 votes of the second session.
- One vote can be on many nominations at once ("en bloc"). The menu then has a list of matters, each with its own issue, question, and result, and none of the three at the top. There are nine such votes in the first session and six in the second. The vote file has one question and one result, and repeats `document` and `amendment` for every nomination: 103 times in vote 331. We store one vote with no bill and no amendment, and its title says what it was on.
- A vote on an amendment has "S.Amdt." as its document type and an empty document number. The bill is in `amendment_to_document_number`, and we take it from there whenever the document is not a bill.
- `question` is short, such as "On the Nomination". `vote_question_text` adds the bill, or the number of every nomination in the vote, so we store the short one and use the long one only if the short one is empty. "On the Nomination" is asked only about nominations: 723 matters in the two menus have it, and all of them are nominations. That word therefore decides whether a vote is a nomination. The document type does not, because it is not stored, and because it is also "PN" for a decision of the chair about nominations (vote 524 of the first session), which confirms nobody.
- `question` can be no more than "On the Motion". What was moved is only in `vote_title`, which we store as the subject.
- Times are Washington's, without an offset. We store the written day and leave `voted_at` null.
- The counts leave an element empty for 0.
- `vote_cast` can have attributes. A senator who would have voted can agree with an absent colleague on the other side to withhold the vote, and the file then has `<vote_cast crp=" " pair="S375">Present, Giving Live Pair</vote_cast>`, where S375 is the colleague. We ignore the attributes and count the senator as present, as the file's own count does. The one case recorded is vote 223 of the second session of the 115th Congress. An attribute on any other field of a member makes the file invalid.
- The totals leave out the vice president, who votes only to break a tie. The file has that vote in `tie_breaker`, and the vice president is not among its members. The passage of H.R. 1 (vote 372 of the first session) is 50 to 50, with "Vice President of the United States" and "Yea" there. We store both texts in `tie_breaker_by` and `tie_breaker_cast` and count the vote in no total, so a page that shows equal totals for a vote that passed has to show them too. The menus have eight votes with equal totals and a result that means success: 15, 226, 370, 371, 372, 391, and 392 of the first session and 9 of the second. Of these we have only the file of 372.

`src/senate/client.ts` sends the requests. It refuses any address outside `https://www.senate.gov/`, follows no redirect, gives up after ten seconds, and stops reading a response at 5 MB. The largest file recorded is a menu of 0.4 MB. It starts requests at least 250 ms apart and has at most four open, which also covers the menus and the member data. The site publishes no limit; these are our choice.

The files are parsed with `fast-xml-parser`, which is set to keep every value as text. It decodes the five entities that XML defines, such as `&amp;`, and numeric references such as `&#225;`, each of them once. A reference to something that is not a character, such as `&#0;`, is dropped, and one beyond the range of Unicode is left as it is written. The option for numeric references is called `htmlEntities` and also decodes a few names from HTML, such as `&copy;`. The parser would also expand entities that a file's doctype defines, so the client refuses a file with a doctype. None of the recorded files has one. A file that was cut short is refused as well.

## How the Senate half works

After the House's requests, a run fetches the member data and the menu of the same sessions as for the House. A session has not begun if the answer is a 404, an HTML page, the redirect to the page for files not found, or the menu of another session. The run skips it, and `senateMenusMissing` lists it. If Senate votes of that session are already stored, it has begun, so the same answer stops the half instead. Until the first of its votes is stored, a run cannot tell the two cases apart.

The stamp of a Senate vote is its menu fields joined: number, date, issue, question, result, yeas, and nays, with the fields of each matter for a vote on several. A vote is fetched when it is not stored or its stamp has changed, oldest first and failed votes last, as for the House. A run fetches at most 300 vote files, so a first load of the 119th Congress takes several runs.

**Who voted.** A vote file has the Senate's own ID for each senator and no Bioguide ID. The table `senate_lis_ids` links the two. Each run adds what the member data says to it and never deletes a link, so a senator who leaves stays linked in votes fetched later. A senator whose ID is not known is matched by a fixed rule: among the stored members with a Senate term in the vote's Congress for the vote's state, if exactly one has the same last name and the same first word of the first name, that member's Bioguide ID is used and the pair is remembered in `senate_lis_ids`. Case and the space around a name do not count. "Angela D." and "Angela" agree, and "John" and "Jane" do not, even if only one stored senator has the last name. If none or more than one agrees, the vote is stored with the name, party, and state the file gives and a null `bioguide_id` and counted in `senateUnmatched`. A file's ID that is blank or not made of letters and digits goes straight to this rule and is never remembered, because two senators could share it. South Carolina shows why the first name is needed: Lindsey Graham (G000359) and Darline Graham (G000608) both have a Senate term in the 119th Congress. A senator whom the two sources give different first names, such as a nickname in one, is not matched. We prefer a missing link to a wrong one. The member data decides over a match by name if it gives the ID later. The rule needs the `members` source to have loaded that member's detail, because the terms come from it.

**When a vote is rejected.** Besides a file that does not match the schema, these are the reasons: a cast we do not know, no members, no question, no result, a tie breaker without a vote, a date in another form, or positions that do not add up to each of the file's four counts. A file for another vote fails with the reason `mismatch`.

**When the whole half stops.** The House's votes have to be kept when the Senate's files are at fault, so such a fault never fails the run. The run succeeds, and `senateStoppedBy` says what happened:

| `senateStoppedBy` | Meaning |
| --- | --- |
| null | Every vote that was needed was asked for |
| `cap` | The run fetched its 300 files, and more are waiting |
| `deadline`, `failures` | The [limits all sources share](architecture.md#limits-on-a-run): the time was up, or five temporary failures came in a row |
| `member data: …`, `menu 119-2: …` | That file could not be used, so no vote was fetched. The rest is a status, `invalid`, or `no response`. For the menu of a session with stored votes it can also be `missing` (a 404 or an HTML page) or `mismatch` (the menu of another session). A 302 is any redirect, so the file has moved or is not found |
| `menus: no usable entry` | At least ten entries were malformed and none was good |
| `fault` | The failures would have failed the run if they were the House's: ten or more new ones, and either none stored or fewer good votes than new failures. Votes that failed before do not count, so only the first such run says it. What could be read is stored |

We rejected failing the run, because the rollback would take the House's votes with it, and splitting the Senate into a source of its own, because the two halves share the table and most of the code. [Known limits](#known-limits) says what this costs.

The other fields mirror the House's with `senate` in front: `senateListed`, `senateFetched`, `senateUnchanged`, `senateFailed`, `senateFailedIds`, `senateRetryLast`, `senateListRejected`, `senatePending`, and `senateUnmatched`. The labels have the same form in both chambers, so 119-2-74 in `senateFailedIds` is the Senate's vote 74. `senateListed`, `senateUnchanged`, and `senatePending` are null when the half stopped before it knew which votes there are. It then passes `senateRetryLast` on unchanged, because the next run reads the list of the last run that kept one.

## Known limits

- **A succeeded run does not prove that the votes are current.** A page that says when they were last updated must read the run's summary as well as its status. In the latest succeeded run, the House's half stopped if `stoppedBy` is anything but null (`cap` and `deadline` included), and any number of votes may then be missing. It is incomplete if `stoppedBy` is null but `pending` or `listRejected` is above zero, and those numbers say how many it left out. The same holds for the Senate with `senateStoppedBy`, `senatePending`, and `senateListRejected`. A vote that failed is among the pending ones, so `failed` needs no check of its own. The two are kept apart because one vote can fail in every run, and it must not make all the others look old. [Architecture](architecture.md#how-last-updated-is-computed) says what the page then shows.
- **A fault in the House half that fails the run loses the Senate votes fetched in it.** Both halves are written in one transaction. The next run fetches those files again, up to 300 of them, and as long as the House's fault lasts, no Senate vote is stored.
- **A Senate vote stored with a null ID keeps it**, even if the senator's ID becomes known later, until the vote's stamp changes.
- **The check for files that were cut short uses a deprecated argument.** `fast-xml-parser` 5.12.2 offers it only as the second argument of `XMLParser.parse` or as `XMLValidator`, and marks both as deprecated in favour of the package `fast-xml-validator`. Without the check, the parser accepts such a file. We kept the argument to avoid another dependency, so look at it when you upgrade.
- **A session's menu that is wrong from its first day looks like a session that has not begun.** Until one of its Senate votes is stored, the run only lists it in `senateMenusMissing`. Look there if a session that has begun shows no Senate votes.

## Fixtures

The recordings in `test/fixtures/votes/` are cut down to a few votes and members. Its README says what was changed.
