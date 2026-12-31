# Roll-call votes: design

Date: 2026-12-31. Decided by Claude under Ryan's standing deferral ("I defer to your recommendations unless I see something wrong", 2026-12-31).

## Why

Ryan's pitch lists votes and attendance, and on 2026-12-30 he asked for drill-down: "who voted how, party split, etc ... FULL transparency ... in the simplest format with meaningful diagrams and visuals". The home page has three cards that say "Not built yet": roll-call votes, members voting, days in session. This work fills the first two, gives every vote a page, and puts votes on bill and member pages.

## Goals

- Every roll-call vote of both chambers in the covered Congresses, with the question, the result, the totals by party, and how each member voted.
- A page for each vote that a reader with no background can read in ten seconds: what was asked, what happened, a picture of the split, then the names.
- A list of votes, newest first, with filters for chamber and for bills.
- On a bill's page, the roll-call votes on it. On a member's page, how they voted lately and how often they voted.
- The home page's "Roll-call votes" and "Members voting" cards, with real numbers, trend lines, and charts, by the same rules as the other cards.

## Non-goals

- Voice votes and unanimous consent. They have no record of who voted how. The bill's history already shows them.
- Scoring members (party loyalty, "missed votes" rankings). The site shows counts and never ranks or judges.
- Explaining what a vote means beyond fixed words for each kind of question. No machine-written prose.
- Days in session. No source gives it cleanly yet; the card stays "Not built yet". (A day with a roll-call vote is not the same as a day in session, and saying so would state more than the record shows.)
- Committee votes, nominations as their own pages, amendments as their own pages.

## Sources (checked live on 2026-12-31)

**House: the Congress.gov API**, already used, same key and client.

- `/house-vote/{congress}/{session}`: a list. Each item has `rollCallNumber`, `sessionNumber`, `startDate` (with offset), `updateDate`, `result` ("Passed", "Failed", "Agreed to"), `voteType` ("Yea-and-Nay", "2/3 Yea-And-Nay", "Recorded Vote", "Quorum"), `legislationType` and `legislationNumber` when the vote is on a bill, `amendmentNumber` on some, and `sourceDataURL` (the Clerk's XML). 362 in session 1 and 383 in session 2 of the 119th.
- `/house-vote/{congress}/{session}/{roll}`: adds `voteQuestion` and `votePartyTotal` (yea, nay, present, not voting for each party).
- `/house-vote/{congress}/{session}/{roll}/members`: `results[]` of `bioguideID`, `voteCast` ("Aye"/"Yea", "No"/"Nay", "Present", "Not Voting"), `voteParty`, `voteState`.

There is no `/senate-vote` (404).

**Senate: the Senate's own XML files** at www.senate.gov, public and free, no key.

- `/legislative/LIS/roll_call_lists/vote_menu_{congress}_{session}.xml`: every vote of a session: number, date, issue, question, result, yeas, nays, title. About 240 KB.
- `/legislative/LIS/roll_call_votes/vote{congress}{session}/vote_{congress}_{session}_{number, five digits}.xml`: one vote: `vote_date`, `modify_date`, `vote_question_text`, `question`, `vote_title`, `vote_result`, `majority_requirement`, `document` (type and number: a bill, or `PN` for a nomination), `amendment`, `count`, and `members` (each with `lis_member_id`, names, party, state, `vote_cast`: "Yea", "Nay", "Present", "Present, Giving Live Pair", "Not Voting", and for impeachment "Guilty"/"Not Guilty").
- `/legislative/LIS_MEMBER/cvc_member_data.xml`: the 100 sitting senators with both `lis_member_id` and `bioguideId`. This is the link to our `members` table.

A senator who has left is not in that file. A senator whose ID is not known is matched by a fixed rule: among the stored members with a Senate term in the vote's Congress for the vote's state, if exactly one has the same last name and the same first word of the first name, that member's Bioguide ID is used and the pair is remembered in `senate_lis_ids`. Case and the space around a name do not count. "Angela D." and "Angela" agree, and "John" and "Jane" do not, even if only one stored senator has the last name. If none or more than one agrees, the vote is stored with the name, party, and state the file gives and a null `bioguide_id`, and the page shows them as text.

Senate times are written in Washington time without an offset ("December 20, 2026, 03:01 AM"). The day of a vote is that written day. House `startDate` carries its offset; the day is the day in that offset. Both are the day in Washington, which is the day the chambers themselves record.

## Approaches

1. **House from the API, Senate from senate.gov XML (chosen).** Official source for each chamber, and the House path reuses the client, budget, and schema checks. Cost: an XML parser and a second fetch path with its own politeness rules.
2. Both chambers from their own XML (clerk.house.gov and senate.gov). One kind of parsing, but drops the API's ready party totals and bill links, and adds a third host for no gain.
3. A third-party collection (GovTrack, ProPublica, voteview). Not the primary source; the site's rule is primary sources with a link to each.

## Data model (add-only migration `0008_votes.sql`)

The tables are in `src/db/schema.ts`; this is what they hold.

- `votes`: one roll-call vote, unique on `congress`, `chamber`, `session`, `number`. `voted_on` is the day in Washington; `voted_at` the instant when the source gives one. `question` and `result_text` are the source's words. `kind` and `outcome` (`passed`, `failed`, or null when the result is neither, such as a quorum call) come from our fixed rules, with `rules_version`. `requirement` is the majority needed, when given. `bill_congress`, `bill_type`, `bill_number` name the bill voted on, with no foreign key, because a vote can name a bill that is not stored. `amendment` and `subject` (the Senate's title for the vote) are text. `yeas`, `nays`, `present`, `not_voting` are counted from the positions. `source_url` is the chamber's own page or file for the vote. `list_stamp` is what the source's list said when the vote was stored; a change means fetch again.
- `vote_party_totals`: the four counts for each party letter of a vote, counted from the positions.
- `vote_positions`: one row for each member in the vote's record, in the record's order: `bioguide_id` (null when not matched to a stored member), `name`, `party`, `state` as the record gives them, `cast` (`yea`, `nay`, `present`, `not-voting`), and `cast_text` in the source's words ("Aye", "Guilty").
- `senate_lis_ids`: the Senate's ID for a senator and the Bioguide ID, kept as learned, so a senator who leaves stays linked in votes fetched later.

`kind` comes from fixed rules on the question, and for a Senate vote "On the Motion" on its title: `passage`, `amendment`, `procedural` (rule, previous question, motion to proceed, table, recommit), `cloture`, `nomination`, `veto-override`, `quorum`, `other`. Unknown wording is `other`, never guessed. The rules are versioned like the stage rules.

## Ingest

A new source `votes` after `bills`. Each run, for each started covered Congress and each session that has begun:

- House: list the session; for each vote that is new or whose `updateDate` changed, fetch the detail and the members (2 requests a vote). A first load of the 119th is about 745 votes, 1,500 requests; within one run's budget and deadline, but the source stops at its deadline and resumes like `bills`.
- Senate: fetch the menu; fetch `cvc_member_data.xml` once a run; for each vote that is new or whose menu line changed, fetch its file. At most 4 at once, a 250 ms gap between starts, a plain identifying User-Agent with no personal details, 10 s timeout, and a cap on Senate files per run (300) so a first load takes a few runs. The response must be XML with the expected root element and matching congress, session, and number, or the vote is skipped and counted as failed. This matters: the Senate answers 200 with an HTML page for a file that does not exist.
- XML is parsed with `fast-xml-parser` (pinned), with entity expansion off, then checked by zod schemas like the API's responses. The files are data from outside: nothing in them is trusted as markup, and text is stored as text.
- Stored in the source's transaction, one vote replaced whole (vote row, party totals, positions).

Freshness: the footer names "Congress.gov" for House votes and "Senate.gov" for Senate votes, only on pages that show them.

## Pages

- **`/votes`**: newest first, 50 a page. Each row: date, chamber, the question in plain fixed words with the bill's number and title when there is one, the result, and a small yea/nay bar. Filters: chamber, kind, result, Congress; `bill=` for one bill's votes.
- **`/votes/{congress}/{chamber}/{session}/{number}`**: headline in fixed words ("The House passed H.R. 1" where the rules can say so; otherwise the question as given with the result). Then: the big numbers; a bar split by party for yeas and nays, parties in alphabetical order, party colours only as party marks; what was needed to pass, if given; one fixed sentence explaining the kind of vote (from `content/`-free fixed strings in code, like stage words); then every member grouped by position, with party and state, each linked to their page, filterable by party and state without script (query parameters). A link to the source's own page for the vote.
- **Bill page**: a "Roll-call votes" section listing the votes on the bill, each with date, question, result, and counts, linking to the vote page. The history is unchanged.
- **Member page**: "Votes" section: how many roll-call votes their chamber held while they were a member in this Congress as far as our records show, how many they voted in, and the last 20 with their position; a link to all of them (`/votes?member=`). Counts only, no ranking and no adjectives.
- **Home**: "Roll-call votes" card = votes in the window, lines for House and Senate, links to `/votes` for the window. "Members voting" card = the average, over the window's roll-call votes, of the share of members who cast a yea, nay, or present, shown as a percentage, with a line for each chamber by day; the neutral comparison with the 30 days before, by the same rule. The methodology page defines both. Nav gains "Votes" under Congress only if the header has room at 1280; otherwise it is linked from the bills page, the home card, and "New here?".
- **Search**: no change now.
- **Teen/plain explainers**: not in this work.

## Rules that carry over

No machine-written prose; never state more than the record shows; alphabetical party order; one snapshot per page; no inline styles or scripts; footer names only the sources shown; add-only migration; `now` injected; no network in tests (fixtures recorded from the live sources, trimmed, with no key in them).

## Risks

- senate.gov blocks or changes format: the Senate half stops, counted as failures in the run summary; House votes and the rest of the site are unaffected; pages say Senate votes are loading or stale by the usual freshness line.
- The API's party totals and the positions disagree: store positions, compute totals from them, and count the mismatch in the run summary; the page shows computed totals.
- "Members voting" could be read as attendance. The label stays "Members voting", and the definition is one click away.

## Order of work

1. Schema, parsers, `votes` source for the House; fixtures; wiki.
2. Senate half of the source.
3. `/votes` list and vote page.
4. Bill and member page sections.
5. Home cards, methodology, nav.
6. Live check after the first full load.
