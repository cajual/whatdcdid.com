# Queries for pages

Each page about bills, members, votes, or the president calls a function in `src/queries/`, which reads the database and returns plain objects. `bills.ts`, `party-bills.ts`, `members.ts`, `home.ts`, `president.ts`, `search.ts`, `votes.ts`, `party-votes.ts`, and `topics.ts` hold the functions that pages call. `explainers.ts` is ready for the courts page and no page calls it yet. `bill-rows.ts`, `as-of.ts`, `snapshot.ts`, and `bounds.ts` hold what those nine share. The functions leave dates as stored, and the page formats them.

## A member as of a Congress

A member can change party or move from the House to the Senate, and an old bill must not read differently because its sponsor did so later. A query therefore describes a member as they were in one Congress:

| Function | Congress used | Term used when the member has two in that Congress |
| --- | --- | --- |
| `getBill` | The bill's | The one in the chamber where the bill started, or the last one if none is in that chamber |
| `listMembers` | The one asked for | The last one, or the last in the chamber asked for |
| `getMember` | The newest one the member has a stored term in | The last one |
| `searchPage` | The newest one that has started and that the member has a stored term in | The last one |

The party is the last one that started before the year in which the next Congress starts. For the 119th Congress that means 2026 or earlier. Congress.gov gives only the year of a change, so a member who changed party on January 1 or 2, 2027, would still be shown in the 119th under the old party.

`partiesDuring` applies this rule to every stored member at once, for [the page of bills by party](party-bills.md) and the party filter of the bills list. The rule exists only in TypeScript, so those queries are given its result.

For terms and parties alike, "last" goes by the start year and not by the stored position, because Congress.gov does not keep to one order. It gives the party history of Kyrsten Sinema oldest first. For Jefferson Van Drew (`V000133`) and Kevin Kiley (`K000401`), the two stored members with more than one party on 2026-12-31, it gives the newest first. When different parties start in the newest year that counts, nothing we store says which came last, so the query returns no party and the page shows the member without one. `partyHistory` keeps such records in their stored order, which does not say which came first. On 2026-12-31 no stored member had two parties that started in one year.

For two terms that start in the same year, the one with the later end year is the last, and a term with no end year comes after one that has it, because it is still open. If both years are the same and the terms are for different seats, the last term is unknown and the query returns no title, chamber, state, or seat. In `listMembers` such a member is still in the list of each chamber they served in, with the title and seat they had there. We have not seen such a record. The one stored member with two terms in a Congress, Kevin Hern (`H001082`), has a House term from 2025 to 2026 and then a Senate term from 2026 with no end year.

A member without a term in a Congress is left out of its list, because nothing else says which Congress they served in. If a member has no stored term at all, `getMember` still returns them, with no title or seat and with the newest party in their history.

`serving` in `listMembers` is true when Congress.gov lists the person as a member now and the seat shown is from their last term in the Congress asked for. It is null for a current member whose last term is unknown and when nothing stored says whether the person is a member now, and a page must not mark that member as "No longer serving". It says nothing about a Congress that has ended, so a page must check `congressEnded` before using it.

## One snapshot for each call

A function that reads more than once does so in one read-only transaction at the isolation level `repeatable read`, through `inSnapshot`. Every read then sees the database as it was at the first one. Without this, an ingest that commits between two reads could give a page the old row of a bill with its new actions. Each page makes one call, because two calls could see different states. `homePage`, `billsListPage`, `partyBillsPage`, `billPage`, `membersListPage`, `memberPage`, `searchPage`, `votesListPage`, `votePage`, `partyVotesPage`, `presidentPage`, `topicsPage`, `topicPage`, and `moneyPage` therefore gather everything their page shows, including the time of the last update in the footer. The functions they call use `inSnapshot` too, which joins a snapshot that is already open.

## Values no row can have

A page checks its parameters before it calls a query, and the queries are also safe without that check, because Postgres rejects a number that does not fit its `integer` type and any text with a NUL character. A Congress or a bill number that no row could hold gives null or an empty list. A page number is cut to a whole number from 1 to `MAX_PAGE` (10,000), and one that is not a finite number is read as page 1. The rules for numbers and member IDs are in `bounds.ts`.

A member's ID must match the pattern the ingest requires, `memberIdPattern`, and have at most 20 characters. Otherwise `getMember` returns null and `listSponsored` an empty page. A bill type, stage, chamber, or state that does not exist, including an empty string, gives null or an empty result. The query does not ignore such a filter, because a list of everything would look like the answer to the question asked. Falling back to no filter is the page's choice, made before it calls the query.

`searchPage` takes any text as its query and cleans it itself; [Search](search.md#how-a-query-is-read) has the rules. A query of which nothing is left finds nothing.

## Stages

Every bill a query returns carries `displayStage`, worked out by the function of that name in `src/lib/stages.ts`. Counting and filtering need the same rule in SQL, which is `displayStageSql` in `bill-rows.ts`. A database test stores a bill for every combination of the columns the rule reads and fails if the two disagree, so a change to one has to be made in the other.

The filter `became-law` covers both `law` and `veto-overridden`, and `passed-one-chamber` covers `passed-house` and `passed-senate`.

## Events by day

`eventDays` in `bills.ts` says which columns hold the day of each event the home page counts, and which chamber it belongs to. The exception is `moved`, which goes by the days in `bill_actions`, because a bill can have an action on many days. `happenedIn` turns an event and two dates into a condition. `listBills`, `stageCounts`, and the totals in `homePage` all use it, so a card and its list cannot disagree. For votes, `voteDays` and the list share the condition on `voted_on`. Change what an event means only there. A date that Postgres could not read, such as 30 February, matches nothing.

## Order

Every list has a complete order, so a bill cannot appear on two pages or on none because of a tie. Bills go by the date of the latest action, newest first, then by type and number. `listSponsored` covers several Congresses, so it puts the newer Congress first before comparing type and number. A reserved number has no latest action. It comes last in a list.

The two short lists on the home page go by the day of the event that put the bill at its stage, newest first, then by type and number.

Votes go by day, newest first, then the House before the Senate, then the newer session, and then the higher number first. The session comes before the number because numbers start again in each session, and one day can be in both. The time of a vote is not used, because it is not stored for the Senate. `billVotes` is the exception: it goes by day, oldest first, then the House before the Senate, then the older session, and then the lower number first.

## Counts

- `sponsoredCount` equals the total of `listSponsored`, so it includes reserved numbers, which Congress.gov records with a sponsor.
- `stageCounts` gives two numbers for each stage: the bills at it, and `awaitingUpdate`, how many of those were loaded and have an update waiting. A bill that was never loaded is not in the second, because it has no stage that could be out of date.
- `cosponsoredCount` leaves out the bills a member withdrew from.
- A bill has a sponsor and cosponsors only after its detail is fetched. Until every bill's detail is stored, both counts are too low. An update that is waiting can change them as well. `loadCounts` gives the number of bills in each of those two states, for the sentence that says so.

## Indexes

We ran `explain analyze` on 2026-12-31 against a local database with 21,060 bills. Without an index, Postgres read the whole `bills` table for every page of a list. Reading a member's page also meant reading all of `bill_cosponsors` to count the bills they cosponsored. Three indexes stop that:

| Index | Serves | Before | After |
| --- | --- | --- | --- |
| `bills_congress_latest_action_idx` | `listBills`, first page | 5.8 ms | 0.01 ms |
| `bills_sponsor_bioguide_id_idx` | `listSponsored` | 0.8 ms | 0.03 ms |
| `bill_cosponsors_bioguide_id_idx` | The cosponsored count in `getMember` | 0.75 ms | 0.03 ms |

The first index has the list's exact order, including `nulls last`. If the order in the query changes, the index has to change with it.

Some queries still read the whole table. We measured these the same day, after the stage rule started to read `detail_version`, and give the median of nine runs:

| Query | Plan | Time |
| --- | --- | --- |
| The total for `listBills`, no filter | Sequential scan | 1.2 ms |
| `listBills` for `failed-house`, which has 2 bills: the rows, then the total | Sequential scan for each | 1.3 ms and 1.3 ms |
| `listBills` for `in-committee`, which has 2,776 bills: the rows, then the total | Sequential scan for each | 1.8 ms and 1.4 ms |
| `listBills`, last page (422), no filter: the rows | Index scan over all 21,060 entries | 2.9 ms |
| `stageCounts` | Sequential scan and hash aggregate | 2.9 ms |
| `stageCounts` for House bills | Sequential scan and hash aggregate | 2.1 ms |

Each is fast enough without an index of its own. `homePage` took about 37 ms on the same database on 2026-12-31, the usual time of twelve calls, with the first at 54 ms. It reads the whole `bills` table several times. `bill_cosponsors` had 14,928 rows when we measured, with the detail of 2,911 bills stored, and will grow as the rest load. The times of the search queries are on [the page about search](search.md#speed).

**Actions by day.** `bill_actions_date_bill_idx`, on the date and then the bill, serves the `moved` card and its list. That database had no action within the 60 days, so we also measured with 21,000 made-up bills and 168,000 actions, 13,088 of them in the window. Every query on a range of days read those actions by this index: 6.6 ms for the totals, 9.0 ms for the days, and 3.4 ms for the list's total. The first page of the list took 0.06 ms with the list's own index and the primary key of `bill_actions`. `homePage` took about 45 ms. While the home page counts two Congresses, these queries read both in the same pass, with `congress in (…)`. The condition is `id in (select …)` and not a correlated `exists`, so that the totals read each window's actions once and not once for every bill.

**Votes.** We measured the queries on 2026-12-31 against the local database with 1,744 votes. Each time is the median of nine calls after a first one, and includes opening the snapshot and the time of the last update:

| Call | Time |
| --- | --- |
| `votesListPage`, first page, no filter | 3.3 ms |
| `votesListPage`, last page (35) | 3.5 ms |
| `votesListPage`, one kind | 1.8 ms |
| `votesListPage`, one bill | 1.7 ms |
| `votesListPage`, one member of the House, one of the Senate | 3.5 ms, 2.8 ms |
| `votesListPage`, 30 days | 1.5 ms |
| `votePage`, 432 names in the House, 100 in the Senate | 1.4 ms, 1.0 ms |

The votes on the pages of a bill and a member were measured the same way:

| Call | Before | With the votes |
| --- | --- | --- |
| `billPage`, H.R. 1 with 47 votes | 0.7 ms | 1.7 ms |
| `memberPage`, A000055 with 745 votes | 2.7 ms | 7.0 ms |
| `memberPage`, S000033 with 999 votes | 2.5 ms | 5.4 ms |

Each page makes one query more than before: 6 for a bill, or 9 if anyone is named on it, and 10 for a member. A member without votes in a new Congress takes one more, 11, for the link to those in the one before. `/votes` with `member` and no chamber also makes one more, for the chambers of that member, and took 5.2 ms for a member of the House and 4.4 ms for one of the Senate. `page-reads.db.test.ts` holds these numbers. `memberVotes` gets the rows and the counts from one query, with window functions that count before the limit applies. `votesFreshness` is one query as well. No new index is needed.

The two cards on votes add one query to `homePage`, which then made 12 instead of 11. The president's documents and the two figures on money came later, and it makes 15 now. `voteDays` gets the votes of both windows by Congress, day, and chamber from the 153 rows of 60 days, in 0.5 ms. It adds up the totals stored on each vote, so it does not read the positions, of which there are about 426,000. The time of the last update is still one query. We measured `homePage` before and after on the same database, as the median of twenty calls after a first one:

| Call | Before | With the votes |
| --- | --- | --- |
| December 31, 2026 | 48.1 ms | 49.8 ms |
| January 10, 2027, counting two Congresses | 40.6 ms | 41.5 ms |
| January 10, 2027, the 119th named | 48.3 ms | 49.4 ms |

The list reads the whole `votes` table and sorts it. The table is small, so an index in the list's order would save little, and we added none. A member's votes come from `vote_positions_bioguide_id_idx`, and the names in a vote from the primary key of `vote_positions`.

## Open questions

- Nothing stored says which Congress's list named a member. A member of an ended Congress whose details never loaded is therefore missing from [that Congress's list](members-pages.md#the-list) without a note, and a member of the current one cannot be told from them. The complete fix is to store the Congress whose list named the member, which needs a schema change and a change to the ingest.
- No response we have recorded gives the address of a member's page on Congress.gov, so a member's page links only to the Biographical Directory. The recorded details of two members and the member list hold the API's own addresses, the address of a photograph on www.congress.gov, and in one detail the member's own site.
- Congress.gov gives an `endYear` on a party record that has finished, and the ingest does not store it. Storing it would settle which of two parties that start in the same year came last.
- When the bill list shows a newer latest action than the detail holds and the detail still answers with the old version, the ingest clears `needs_detail`. The bill is then not fetched again until the list next has it as changed. A fix belongs in the ingest.
