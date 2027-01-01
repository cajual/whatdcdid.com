# Data model

The tables for members of Congress, bills, roll-call votes, and the president's documents are defined in `src/db/schema.ts`. The `members` source fills `members`, `member_terms`, and `member_parties`. The `bills` source fills `bills`, `bill_actions`, `bill_cosponsors`, `bill_summaries`, and `bill_cost_estimates`. The `votes` source fills `votes`, `vote_party_totals`, and `vote_positions`. It also fills `senate_lis_ids`. These three read the Congress.gov API, and `votes` also reads the Senate's own files. The `presidential-documents` source fills `presidential_documents` from the [Federal Register](integration-federal-register.md).

`ingest_runs`, the table that records each ingest run, is described in [Architecture](architecture.md).

## Listed first, detailed later

The API has a list endpoint, which returns a few fields for many records at once, and a detail endpoint, which returns one record in full and so costs at least one request per record. The ingest reads the list first and then fetches details for as long as its request allowance and time last. A member or a bill can therefore be stored for some hours with only its list fields, and a page must not treat the empty columns as facts. A bill with no sponsor stored, for example, may only be waiting for its detail.

| Table | Null or empty until the detail is fetched |
| --- | --- |
| `members` | `first_name`, `last_name`, `direct_order_name`, `current_member`, `detail_synced_update_date` |
| `bills` | `sponsor_bioguide_id`, `policy_area`, `laws` (an empty list), `stage`, `source_url`, `detail_version`, the five [milestone dates](#milestone-dates), `milestones_version` |

The tables that hang off a member or a bill have no rows for it until then.

## Update dates are text

`list_update_date` holds the API's `updateDate` exactly as the list gave it. The member list gives a time (`2026-12-29T18:25:59Z`) and the bill list gives only a day (`2026-12-30`). A timestamp column would have to invent a time of day for bills. For members, the ingest only asks whether the value is the same string as last time, and keeping the original text makes that comparison exact. Both forms still sort in date order as text.

## How the ingest decides what to fetch

For a member, `detail_synced_update_date` is the `list_update_date` that was current when the detail was last fetched. The detail is fetched again whenever the two differ. `memberDetailState` holds that rule for the ingest and for the pages. If the detail cannot be fetched, is not valid, or is rejected by Postgres, the member is skipped: the list fields are updated, the detail columns, terms, and parties stay as they were, and the next run tries again.

`detail_failed_at` is the start time of the latest run in which that happened, and storing a detail sets it back to null. A member that has it is asked for after every member that does not, as [Architecture](architecture.md#limits-on-a-run) explains. The columns from an earlier detail are still there, so a page can show them, but they may be out of date.

Only members in the current run's lists are fetched. A member who is no longer in any list keeps the stored row, and if the detail was still waiting to be fetched, it never is, so the empty columns stay empty. We accept that because such a member's detail may no longer exist, and every run would ask for it and fail to get it.

That comparison would miss changes to bills, because a bill can change twice in a day and the list shows the same date both times. Bills use two columns instead:

- `needs_detail` is true for a new row, and the ingest sets it again on every bill the API lists as changed. It is cleared once the detail has been dealt with, so a bill where it is true may have a change that is not stored yet.
- `detail_version` records what the detail looked like at the last full fetch: its own update time, joined with its counts of actions, cosponsors (including those who withdrew), and summaries. When a bill needs its detail, the ingest fetches the detail and compares. If the version is the same, nothing changed and `needs_detail` is cleared. If it differs, the actions, cosponsors, and summaries are fetched and replaced.

The counts are in the version because nobody has shown that a bill's update time moves every time it gains an action or a cosponsor.

Pages also read one part of it. When its count of actions is 0, the last full load held no actions, and pages do not use `stage`. It is then `introduced`, although nothing stored shows an introduction, or `died` once the Congress has ended. What they say depends on two other columns:

| `latest_action_date` | `needs_detail` | What pages say |
| --- | --- | --- |
| Null | Either | "No actions recorded" |
| Set | True | "No actions recorded", as of the last full load. The bill list gives a reserved number its first action before the detail is fetched again. |
| Set | False | "No stage determined". There is an action, but none is stored to work a stage out from. |

The last case arises when the detail has a latest action but no actions, or when it still answers with the old version after the list gave a new action. On 2026-12-31 the count in `detail_version` matched the number of stored actions for all 2,911 loaded bills in the local database, and the format has not changed since the first version of the ingest. If it changes, `displayStage` and `displayStageSql` have to change too; tests of the ingest and of the queries fail if they do not.

`detail_failed_at` works for bills as it does for members. A bill that has it also has `needs_detail` set, and keeps the detail, actions, cosponsors, and summaries stored before the failure. Unlike a member, a bill that still needs its detail stays in the queue until it succeeds, whether or not the current run's list has it. `newer_detail_seen` says that a fetch got a detail other than the stored one and could not store it, so the stored actions are not all of them. Only [closing a bill](architecture.md#loading-bills) reads it.

## Rows are keyed by position

Terms, parties, actions, cosponsors, summaries, and cost estimates are lists in the API. Each row's key is its member or bill plus `position`, the row's index in the API's order. No combination of the other fields has been shown to be unique, and a unique constraint that a real record broke would stop the whole source. A member can leave a chamber and return within one Congress, for example, which gives two terms with the same Congress and chamber.

Deleting a member deletes its terms and parties, and deleting a bill deletes its actions, cosponsors, summaries, and cost estimates. A member who sponsored or cosponsored a stored bill cannot be deleted.

## members

One row per person, keyed by Bioguide ID, the identifier Congress gives each member. It comes from the member list and the member's detail. `inverted_order_name` is the list's `name`, such as "Hern, Kevin". `source_url` is the member's page on bioguide.congress.gov.

## member_terms

One row per term in the member's detail, which has a separate term for each Congress and chamber the member served in. Only terms in the Congresses the site covers, the 119th and 120th, are kept. `position` counts the terms left out too, so a member's first stored term often has a position above 0. Terms carry years, not dates. `end_year` is null when the record gives none, and `district` is null for senators.

## member_parties

One row per entry in the detail's party history, with the year the member's time in that party started. A member who changes party has more than one row, and `position` does not say which is newer, because the API gives some histories newest first. [Queries for pages](queries.md#a-member-as-of-a-congress) has the rule for choosing one.

## bills

One row per bill or resolution, identified by Congress, type, and number together. "Bill" in this schema covers all eight types the API uses, including resolutions. It comes from the bill list and the bill's detail. Both give the title and the latest action. Storing the detail overwrites the list's, so that they match the actions stored with them.

`latest_action_date` and `latest_action_text` are null for a reserved number, which is a bill number set aside for a party leader and has no actions until it is used. The text alone is null when the latest action is one the API sends without its text. `laws` lists the laws the bill became, such as Public Law 119-21. `stage` is worked out from the bill's actions and its list of laws by our own rules and is not a field in the API. [Bill stages](#bill-stages) lists the rules. It stays null after the detail is fetched if they do not settle the stage. `source_url` is the bill's page on www.congress.gov.

## Bill stages

`deriveStage` in `src/congress/bill-stage.ts` works out a bill's stage from its actions, its laws, and whether its Congress has ended. It reads the actions from oldest to newest. The Library of Congress records an event under a numeric code, and the chamber usually records the same event again, in the House under a code that starts with H and in the Senate with no code. Reading both records changes nothing. In almost every case either one alone gives the same stage. The exceptions are events the rules read only from the Library's record, such as the House passing a bill through the terms of another resolution, the House's vote on a conference report, and the House's vote to override a veto.

| Stage | What produces it |
| --- | --- |
| `introduced` | No actions, or only an introduction (`1000`, `1025`, `10000`, `10025`, `Intro-H`, `Intro-S`) or a sponsor's remarks (`B00100`) |
| `in-committee` | The latest step before any vote is a referral, or a committee's hearing, markup, or order to report |
| `passed-house` | `8000`, or `H37100` or `H37300` with "Passed" or "Agreed to" in the text |
| `passed-senate` | `17000`, or the Senate's own record, such as "Passed Senate without amendment" |
| `failed-house` | `9000`, or `H37100` or `H37300` with "Failed" in the text |
| `failed-senate` | `18000`, or the Senate's own record, such as "Failed of passage in Senate by Yea-Nay Vote" |
| `chambers-disagree` | Both chambers passed the bill, in different texts |
| `passed-both` | Both chambers passed the bill, in the same text |
| `to-president` | `28000` or `E20000` |
| `law` | An entry in `laws`, or `36000`, `41000` (a private law), `E40000`, or `E30000` with "Signed" or "unsigned" |
| `vetoed` | `31000`, or `E30000` with "Vetoed" |
| `veto-overridden` | Both `32000` (the House) and `34000` (the Senate), even though the bill is then also a law |
| `pocket-vetoed` | `30000`, or `E30000` with "Pocket Vetoed" |
| `sent-to-states` | A constitutional amendment both chambers passed in the same text |
| `agreed-to` | A simple resolution its own chamber passed, or a concurrent resolution both chambers passed in the same text |
| `died` | The Congress ended and the bill was not finished, sent to the president, or passed by both chambers in the same text. A bill that failed a vote keeps `failed-house` or `failed-senate`, because that stays true. A stored bill with a change waiting keeps its stage until the detail is stored; [Architecture](architecture.md#loading-bills) says when a bill that needs its detail is closed all the same |

A later passage replaces a failed vote, because the House can bring back a bill that failed under a two-thirds rule and pass it by a majority.

The rules match only wording we have seen in recorded actions. When the two chambers' replies to each other use wording the rules do not know, the stage is null, never `passed-both`.

**Actions taken back.** Each of these cancels what it names:

- "Senate vitiated previous passage" cancels the Senate's passage.
- "Senate vitiated previous action" makes it unknown whether the two texts are the same, because it does not say which action it means. The one that mattered (S. 3084 of the 116th) took back the Senate's acceptance of the House's version.
- "Senate vitiated previous adoption of the conference report" cancels the Senate's agreement to the report and leaves the House's standing. The stage is null until the Senate agrees again, as it did a day later for H.R. 889 of the 109th.
- "VITIATION OF EARLIER PROCEEDINGS", when the House vacates a bill's passage, cancels the House's passage. We have one example, H.J.Res. 28 of the 116th. "Proceedings on H.R. 397 are considered vacated" is different and cancels nothing: it withdraws a demand for a recorded vote on a bill the House passes the same day.
- An agreed motion to reconsider a failed vote cancels the failure, so the bill goes back to where it was before that vote: `passed-house` for H.R. 5371 of the 119th, and null for S. 2882, which no chamber had passed. A motion that was only made or entered, or that was tabled, changes nothing. The Senate's record names the vote. The House's does not, so there the motion counts only while a failed vote on the bill stands.

We found no example of a chamber agreeing to reconsider a passage, so there is no rule for one, and such a bill would keep its passed stage.

**Same text or different.** No code says whether the second chamber changed the bill, so this comes from the wording of that chamber's passage. The bill's type says which chamber came first, so the order in which the API lists two passages on one day does not matter. If the first chamber passes the bill again on a later day, the stage is null until something settles it, because the House has accepted the Senate's changes that way (H.R. 5641 of the 117th). The Senate says "without amendment" or "with an amendment". The House says ", as amended" when it changes a bill under suspension of the rules, and leaves it out when it does not. After that, `19500`, `20500`, and `H41610` record a chamber accepting, changing, or rejecting the other's version, and a conference report settles it once both chambers agree to it (`21000` and `23000`). If a second report is filed (`20900` or `H25200`), or a chamber changes the bill again, any agreement to the first report no longer counts. A failed vote to accept the other chamber's changes leaves the bill at `chambers-disagree`.

**Constitutional amendments** are joint resolutions with a title such as "Proposing an amendment to the Constitution". Members also write "Proposing a balanced budget amendment to the Constitution" and "proposing amendments to the Constitution", and the rule accepts those too. A title that says none of this is not recognised. A measure with an entry in `laws` is `law` whatever its title says.

The stage is null in these cases:

- A committee has reported or been discharged from the bill, or the bill is on a calendar, and no chamber has voted. It is no longer in committee, and there is no stage for waiting on a vote.
- The latest step before any vote is one the rules do not cover, such as a motion to proceed or a change of sponsor.
- A chamber has taken back the only passage, or agreed to reconsider a failed vote on a bill that no chamber has passed.
- Both chambers have passed the bill and the record does not say whether in the same text. The usual case is a Senate bill the House passed with the words "On passage Passed", which it uses for changed and unchanged bills alike. Unfamiliar wording in a chamber's reply, or an acceptance taken back, has the same effect. A message "House amendment to Senate bill" or the bill's presentment to the president settles it. This is the one null that remains after the Congress ends, because the bill may still reach the president and "died" could be false. The page then shows the latest action as Congress.gov words it.

**How we checked.** On 2026-12-30 we ran the rules against the public bill status files, which the Government Publishing Office offers for download, for the 116th to the 119th Congresses. For the 116th and 117th we used bills and joint resolutions only, without the simple and concurrent resolutions. The script is not in this repository. With the list of laws hidden, the actions alone gave `law` or `veto-overridden` for 1,149 of the 1,150 bills that became law; the files record no signing for the other, H.R. 766 of the 119th. We then ran them on the 108th to the 115th, without Senate simple resolutions, and all 3,184 bills that became law gave one of the two stages.

## bill_actions

One row per entry in the bill's action list. The same event can appear twice, recorded once by the chamber and once by the Library of Congress, and both rows are stored as received. Code that counts events has to allow for that. `text` is null on the few introductions the API sends without one. `source_system_code` and `source_system_name` say who recorded the row. `recorded_votes` holds the API's references to the roll-call votes linked to the action, and is an empty list when there are none.

## bill_cosponsors

One row per entry in the bill's cosponsor list. A cosponsor who withdraws stays in the list, so a row with a `withdrawn_date` is not a current cosponsor and must be left out of a count of current ones. The sponsor is not in this table; it is `bills.sponsor_bioguide_id`.

## bill_summaries

One row per official summary of the bill, taken from its summaries list. A bill can have several, written at different points in its progress. `text_html` is HTML stored as received, so a page must sanitize it before sending it to a browser.

## bill_cost_estimates

One row per cost estimate of the Congressional Budget Office that the bill's detail lists: its title, the office's description, when it was published, and its address. The record has no amount. `title` is stored as received and can hold HTML entities, such as `CBO&#039;s`, so a page reads it with `plainText`. `description` is most often the version of the bill that the estimate is for, such as "As passed by the Senate on July 1, 2025". One of the nine on H.R. 1 is a remark instead, so a page does not call it a version.

The rows of a bill are replaced as a set each time its detail is fetched, even when `detail_version` is the same. The version has no count of estimates, and nobody has shown that the update time moves when one is added. A bill that is otherwise unchanged is stored in a savepoint of its own too. If Postgres rejects one of its estimates, the bill keeps its old rows, counts as failed, and is tried again.

`bills.cost_estimates_loaded` is true only after a fetch has stored the whole list. The table came after about 2,900 bills were stored, and a bill's page must not say that the office has no estimate when this site has not looked. Such a bill gets its estimates when Congress.gov next lists it as changed. A bill that never changes again needs its `needs_detail` set once by hand, which costs one request for each bill.

An estimate in a form that the schema does not accept is left out, and the column is then false. The bill's other estimates are stored, and a page shows them and says that there are others. The column does not tell this case from a list that was never read, so the sentence for a bill without a stored estimate is true of both.

## Milestone dates

Five columns on `bills` hold the dates on which a bill passed each chamber, failed a vote, or became law, so that a page can count those events by day in SQL. `billMilestones` in `src/congress/bill-stage.ts` works them out from the bill's type, title, laws, and actions. It reads the actions with the same function as `deriveStage`, and it gives a bill a law date only when `deriveStage` makes it `law` or `veto-overridden`. An event therefore counts for a date exactly when it counts for the stage, except that failed votes are kept for each chamber separately, as the first case below explains. Each date is the action's date as Congress.gov gives it, with no time zone conversion.

| Column | The date it holds |
| --- | --- |
| `passed_house_on`, `passed_senate_on` | The passage that stands in that chamber, or for a resolution the agreement to it. A passage the chamber took back does not count, and if the chamber passed the bill again, the later date replaces the earlier one. A simple resolution has a date only in its own chamber's column |
| `failed_house_on`, `failed_senate_on` | The latest failed vote on passage in that chamber. It is null if the chamber passed the bill later or agreed to reconsider the vote |
| `became_law_on` | The first action that says the bill became law: the president's signature, or the record that it became law unsigned. For a law over a veto, it is the day the second chamber voted to override |

A date is null when no such event stands. These cases may surprise a reader of the table:

- A bill can have a passage date in one chamber and a failed date in the other. The stage has room for one of them only: a failed vote hides an earlier passage, and a passage in either chamber replaces a failed vote. A failed date goes away only when the same chamber passes the bill or agrees to reconsider, and it does so even if the stage had already moved on.
- A bill can be `law` with a null `became_law_on`. An entry in `laws` is enough for the stage, but it carries no date, so the column stays null until an action says that the bill became law. That is the only way a law can lack the date: if the presentment to the president is listed after the signing, the entry in `laws` makes the bill `law` and the signing gives the date.
- A bill that is `died` keeps its dates. The end of a Congress changes the stage, but the bill still passed the House on the day it did.

The dates are written together with the bill's detail and stage. `milestones_version` is the value of `MILESTONES_VERSION` at that time. When it is null or another number on a bill with a stored detail, the next ingest run fills the dates again from the stored actions, as [Architecture](architecture.md#loading-bills) describes. A change to the rules in `bill-stage.ts` that can change a date therefore has to raise `MILESTONES_VERSION`, or the bills already stored keep their old dates.

Rolling back to code from before these columns existed needs the same care. That code replaces a bill's actions and stage but leaves its dates and `milestones_version` as they were, so the dates go stale while the version still looks current. When rolling forward again, raise `MILESTONES_VERSION`, or set `milestones_version` to null on every bill, so that the next run fills them again.

All six columns are null on a bill whose detail was never stored. A bill whose stored detail has no actions has a `milestones_version` and no dates.

## Roll-call votes

`votes` has one row per roll-call vote, identified by Congress, chamber, session, and number together. A session is one of the two years of a Congress, and the numbers start again in each. A vote is stored in full or not at all, so none of its columns is waiting for a detail. [Roll-call votes](integration-votes.md) describes the sources and how a run decides what to fetch.

- `voted_on` is the day in Washington as the record writes it, and `voted_at` the exact time. `voted_at` is null for the Senate, whose files give no offset.
- `question` and `result_text` are the record's own words.
- `requirement` is "2/3" for a House vote that needed two thirds, and otherwise null. For a Senate vote it is what the file gives, such as "1/2" or "3/5".
- `bill_congress`, `bill_type`, and `bill_number` name the bill, which may not be stored. All three are null if the record names none, or names something that is not a bill.
- `amendment` is a short name such as "H.Amdt. 175". `subject` is always null for House votes. For a Senate vote it is the title of the vote, such as "Confirmation: Keith Bass, of Texas, to be an Assistant Secretary of Defense", or the title of the document if the vote has none.
- `yeas`, `nays`, `present`, and `not_voting` are counted from the positions, never copied from the source's totals. A candidate named in an election is in none of them, so an election has 0 yeas and 0 nays.
- `tie_breaker_by` and `tie_breaker_cast` say who broke a tie in the Senate and how, in the file's words. They are null for every other vote. That vote is in none of the counts and has no row in `vote_positions`.
- `list_stamp` is what the list said when the vote was stored: the `updateDate` for the House, and the joined fields of the menu for the Senate.

`vote_party_totals` has the same four counts for each party letter in the vote, and they add up to the vote's own.

`vote_positions` has one row for each member in the vote's record, in the record's order. `name`, `party`, and `state` are what that record gives, so a member who changes party later keeps the old letter here. `bioguide_id` is stored as the source gives it and is not a foreign key, so it can name a member who is not in `members`. A page has to check before it links to one. It is null only when the source gives no ID, or for a senator whose Senate ID is not in `senate_lis_ids` and who [cannot be matched by name](integration-votes.md#how-the-senate-half-works). `cast` is one of five values, and `cast_text` the record's word: "Yea", "Aye", and "Guilty" are `yea`, and "Nay", "No", and "Not Guilty" are `nay`. "Present, Giving Live Pair", the Senate's word for a [paired vote](integration-votes.md#the-senates-files), is `present`. In an election, `other` is a named candidate, and `cast_text` has the name.

`senate_lis_ids` links the Senate's own ID for a senator to the Bioguide ID. The `votes` source adds to it in each run and never deletes from it. [How the Senate half works](integration-votes.md#how-the-senate-half-works) says why.

### Kind and outcome

`kind` and `outcome` are not in the source. `voteKind` and `voteOutcome` in `src/congress/vote-rules.ts` choose them from the words of the question and the result, and `rules_version` records which version of the rules did. The first rule that matches sets the kind:

| Kind | What the question says |
| --- | --- |
| `quorum` | Anything, if the House's type of vote is "Quorum" |
| `election` | It starts with "Election of", as for the Speaker |
| `veto-override` | "overriding the veto", or "objections of the President" |
| `cloture` | "cloture", which is a Senate vote to end debate |
| `other` | "concur" or "concurring" (for a Senate vote whose question is only "On the Motion", a title that starts with "Motion to Concur"), or agreeing to "the Senate amendment" or "the House amendment", in the singular or the plural |
| `amendment` | It starts with "On the Amendment" or "On Agreeing to the Amendment", or the plural |
| `passage` | It starts with "On Passage", "On Agreeing to the Resolution", "On Motion to Suspend the Rules and Pass", or a similar phrase for passing or agreeing to a bill, a resolution, or a conference report |
| `procedural` | "motion", "previous question", "point of order", "decision of the chair", "appeal", or "journal", or it starts with "On Consideration of" |
| `nomination` | "nomination" |
| `amendment` | "amendment" or "amendments", or the vote names an amendment |
| `other` | Anything else |

The order matters in three places. Most cloture votes are on a nomination, and they end debate without confirming anyone. A motion to table an amendment sets it aside, so a vote that agrees to the motion must not read as an amendment that passed. A vote to concur in the other chamber's amendment accepts that chamber's text. That is neither procedure nor a vote on an amendment, so it is `other` in every wording, including "On Motion to Suspend the Rules and Concur in the Senate Amendment".

A motion to refer or table a veto message is `procedural`, because it does not override the veto.

`outcome` is `failed` if the result says that the vote was rejected, failed, was defeated, or has "not" directly before one of the words for `passed`, and `passed` if it says passed, agreed to, confirmed, overridden, sustained, or well taken. It is null for other wording, for every quorum call, and for every election, whose result is the winner's name.

Raise `VOTE_RULES_VERSION` with every change that can give a stored vote another kind or outcome. The next run then [classifies the stored votes again](integration-votes.md#how-a-run-works).

## presidential_documents

One row for each document that the president signed and the Federal Register published since the current term began, with the Federal Register's document number as the key. Corrections and reprints [are not stored](integration-federal-register.md#what-the-documents-do-that-you-might-not-expect).

`subtype` is the Federal Register's own word for the kind, and `kind` is the site's value for it. An unknown word gives `other`, so the row keeps the word. `executive_order_number` is null for every other kind, and for an order whose number cannot be read. `signed_on` can be null, and `president_id` too. The table can hold documents of the previous president, so a query that counts has to [go by the president and the day](president-page.md#what-counts).

## Tables that no source fills yet

Migrations `0012` to `0014` add the tables for three parts of the site before their sources exist, so that the three can be built side by side without each writing a migration. Until a source is merged its tables are empty and no page reads them. Each source's own wiki page will say how it fills them; this section says what the tables are meant to hold and why they have this shape.

### treasury_debt, treasury_months, treasury_outlays_by_function

From the Treasury's Fiscal Data API. `treasury_debt` has one row for each business day with a published figure: the total public debt outstanding and its two parts, which are null together for most days before April 2005. `treasury_months` has one row for each calendar month from the Monthly Treasury Statement's table 1. Treasury restates months in later statements, so a row holds the figures of the newest statement that contains the month and `statement_date` names that statement; what a month was first reported as is not kept. `deficit` is outlays less receipts, so a surplus is negative, and a check constraint holds the three together. On 2026-12-31 that held to the cent for every month the API returned, back to October 2013, so a month that breaks it means the source changed, and its run should fail. `treasury_outlays_by_function` has one row for each purpose in a statement's table 9 and one for their total, with Treasury's line number and wording. Table 9 also lists receipts by source and has heading lines; those are not stored, which is why every amount is required. Amounts are `numeric(20, 2)`, dollars to the cent, and never a float.

### court_opinions, court_opinion_revisions, court_arguments

From the Supreme Court's own lists for an October Term. `court_opinions` holds only the list "Opinions of the Court". The Court numbers its other lists, such as opinions relating to orders, separately, so they would need a table or a column of their own. The key of an opinion is the term and the Court's "R-" number. `author_code` is the Court's code as given; the names of the justices live in code, and an unknown code should fail a run instead of guessing a name. `docket_number` is text as printed, and a list entry gives only the lead docket number of consolidated cases. `court_summary` is the Court's own sentence, not the site's. A revision stays after the Court removes its link. Its key is the day it was made and not the link, because the Court can rename a file, and a renamed link would otherwise count as a second revision. Two revisions made on one day are therefore one row, holding the newer link. The site shows the days on which an opinion was revised, not a count of revisions, so that stays true; a page that wants to count revisions would need another key. On 2026-12-31 the Court's lists for the two terms showed one revision in all. An argument's key includes the day, because a case can be argued again.

These three tables hold no votes. What the Court's docket says about them is in [`court_judgments` and `court_justice_positions`](#court_judgments-court_justice_positions).

### nominations, nomination_actions

From the Congress.gov API. A nomination is known by its Congress, number and part; `part_number` is 0 when the Senate has not split it. One nomination can name a list of people, mostly military, which `is_list` records once the detail is loaded. `nomination_positions` has one row for each post the detail names, which Congress.gov calls `nominees`: a nomination can name one person to several posts, and a list has one entry with the number of people. `latest_action_on`, `latest_action_text` and an action's `text` can be null, because Congress.gov leaves them out of some records, as it does for bills. `outcome` is read from the codes of the actions and is null while a nomination is pending; `outcome_on` is null exactly then. `outcome_vote_session` and `outcome_vote_number` are the session and number of the roll call the action names, which together with the Congress are the key of a Senate vote. They are not a foreign key, because the vote may not be stored, and are null together. `list_update_date` is Congress.gov's `updateDate` as text, for the reason given under [Update dates are text](#update-dates-are-text). `needs_detail` marks a nomination whose detail has to be loaded again, `detail_failed_at` one whose detail could not be, and `rules_version` the version of the rules that read its outcome.

There is no table of agencies or of who holds a post. No official source found so far says who holds a post today.

## court_judgments, court_justice_positions

Migration `0015` adds them for Ryan's request of 2026-12-31 that an opinion show who won and how each justice voted. The Court's docket page for a case has an entry on the day of the decision, such as "Judgment REVERSED and case REMANDED. Roberts, C. J., delivered the opinion of the Court, in which ... joined." `court_judgments` keeps that entry word for word for each opinion. The entry is the record. `result`, `is_remanded`, `prevailing_party` and the two counts are the site's reading of it, and each is null where the rules do not recognise the wording, so a null never means "none". It means "not read", or that no value fits: an application for an order has no result, and a vacated judgment or a mixed result has no prevailing party. `majority_count` is the justices who voted for the judgment: those who joined the opinion of the Court and those who concurred in the judgment. It is not the number who joined the opinion. [Supreme Court](integration-supreme-court.md#docket-pages) has every value and every rule.

`court_justice_positions` has rows for an opinion only when the entry places every justice who was on the Court that day. A looser reading once put five justices on the wrong side of one case, and an unsigned opinion often names only the justices who disagreed, so silence is not a vote. Because only the simple cases get rows, a figure such as "how often two justices agree" would be biased, and the site must not publish one from this table.

## explainers

Also migration `0015`. On 2026-12-31 Ryan decided that "what this means" for a court opinion is written by a model through an API when the opinion is loaded, not by hand. It is the one kind of text on the site that is not a fixed template. A row keeps the model, the version of the instructions and a hash of the source text, so that the page can say where the text came from and the loader can tell when to write it again. `body` is JSON in the shape `src/lib/explainers.ts` defines. The table is keyed by kind and record so that other records can get explainers later without another table. [Explainers written by a model](integration-explainers.md) says how `source_hash` is made and why it has two parts.
