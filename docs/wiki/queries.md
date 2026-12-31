# Queries for pages

Each page about bills or members calls a function in `src/queries/`, which reads the database and returns plain objects. `bills.ts`, `members.ts`, and `home.ts` hold the functions that pages call. `bill-rows.ts` and `as-of.ts` hold what those three share. The functions leave dates as stored, and the page formats them.

## A member as of a Congress

A member can change party or move from the House to the Senate, and an old bill must not read differently because its sponsor did so later. A query therefore describes a member as they were in one Congress:

| Function | Congress used | Term used when the member has two in that Congress |
| --- | --- | --- |
| `getBill` | The bill's | The one in the chamber where the bill started, or the last one if none is in that chamber |
| `listMembers` | The one asked for | The last one, or the last in the chamber asked for |
| `getMember` | The newest one the member has a stored term in | The last one |

The party is the last one that started before the year in which the next Congress starts. For the 119th Congress that means 2026 or earlier. Congress.gov gives only the year of a change, so a member who changed party on January 1 or 2, 2027, would still be shown in the 119th under the old party.

"Last" goes by the start year and not by the stored position, because Congress.gov does not keep to one order. It gives the party history of Kyrsten Sinema oldest first. For Jefferson Van Drew (`V000133`) and Kevin Kiley (`K000401`), the two stored members with more than one party on 2026-12-31, it gives the newest first. If two records start in the same year, the one with the higher position counts as the later. We have not seen that case, and the choice could be wrong.

A member without a term in a Congress is left out of its list, because nothing else says which Congress they served in. If a member has no stored term at all, `getMember` still returns them, with no title or seat and with the last party in their history.

`serving` in `listMembers` is true when Congress.gov lists the person as a member now and the seat shown is from their last term in the Congress asked for. It says nothing about a Congress that has ended, so a page must check `congressEnded` before using it.

## Stages

Every bill a query returns carries `displayStage`, worked out by the function of that name in `src/lib/stages.ts`. Counting and filtering need the same rule in SQL, which is `displayStageSql` in `bill-rows.ts`. A database test stores a bill for every combination of the columns the rule reads and fails if the two disagree, so a change to one has to be made in the other.

The filter `became-law` covers both `law` and `veto-overridden`.

## Order

Every list has a complete order, so a bill cannot appear on two pages or on none because of a tie. Bills go by the date of the latest action, newest first, then by type and number. `listSponsored` covers several Congresses, so it puts the newer Congress first before comparing type and number. A reserved number has no latest action. It comes last in a list and is left out of `recentActivity`.

## Counts

- `sponsoredCount` equals the total of `listSponsored`, so it includes reserved numbers, which Congress.gov records with a sponsor.
- `cosponsoredCount` leaves out the bills a member withdrew from.
- A bill has a sponsor and cosponsors only after its detail is fetched. Until every bill's detail is stored, both counts are too low.

## Indexes

We ran `explain analyze` on 2026-12-31 against a local database with 21,060 bills. Without an index, Postgres read the whole `bills` table for every page of a list. Two indexes stop that:

| Index | Serves | Before | After |
| --- | --- | --- | --- |
| `bills_congress_latest_action_idx` | `listBills`, first page | 5.8 ms | 0.02 ms |
| `bills_congress_latest_action_idx` | `recentActivity` | 3.7 ms | 0.01 ms |
| `bills_sponsor_bioguide_id_idx` | `listSponsored` | 0.8 ms | 0.03 ms |

The first index has the list's exact order, including `nulls last`. If the order in the query changes, the index has to change with it.

Some queries still read every bill of a Congress: the total for `listBills`, `stageCounts`, and a filter on a stage that few bills have. Each took under 3 ms, so they have no index of their own. Counting a member's cosponsored bills reads all of `bill_cosponsors`. That took 0.7 ms with 14,928 rows, when 2,911 of the 21,060 bills had their detail, and will take longer as the rest load.
