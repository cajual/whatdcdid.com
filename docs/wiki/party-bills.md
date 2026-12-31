# Bills by party

`src/pages/bills/parties.astro` shows the bills of one Congress by the party of their sponsor at `/bills/parties`. Ryan asked on 2026-12-31 for the bills introduced by party, those that passed each step, and those that became law. The page makes one call, to `partyBillsPage`, and `PartyBillsListing` draws everything under the heading. It has the type filter of [the bills list](bills-list.md), which links to it. There is no filter by chamber, because the bills list has none and the type already says where a bill started.

## Who a bill counts for

The party is the sponsor's in the Congress of the bill, by the rule in [Queries for pages](queries.md#a-member-as-of-a-congress). `partiesDuring` works it out in TypeScript and the queries get the result as JSON, so the rule is not written a second time in SQL.

A database test checks that the rows add up to the total of the bills list for every type. Two rows make that hold:

- **Sponsor's party not recorded** has the bills without a stored sponsor and those whose sponsor has no known party. A bill has no sponsor until its detail is loaded, so while loading is under way this row can be the largest by far. It has no bar, for the reason that bills waiting have none in [the stage chart](bills-list.md#the-stage-chart).
- **Reserved numbers, not introduced** has the bills without a latest action, as in the home page's count of introductions. The bills list can be limited to a party and then includes that party's reserved numbers, so its total can be higher than the number here. The note on the page says so.

The list and this page decide a party the same way, by its stored name, with `sponsorPartyOf`. The first letter would not do: "Independent Democrat", should Congress.gov give it, has a row of its own here, and its letter would have put those members among the Independents in the list. The list has no filter for such a party, so its laws have no link. On 2026-12-31 every party stored was Democratic (`D`), Independent (`I`), or Republican (`R`).

The percentages leave out both rows. A share of all bills would say more about how far the loading has come than about the parties.

## The steps

Not every stage lies on one path, so the page does not have a column for each. It has five steps: introduced, passed at least one chamber, passed both, sent to the president, and became law. `stagesAt` in `src/lib/party-bills.ts` lists the stages that count for each. A type that cannot reach a step does not show it.

The stage names one thing and can hide an earlier passage, for example once the Congress has ended. The step for one chamber therefore also counts a bill with a [passage date](data-model.md#milestone-dates) that stands.

A date counts only if the current rules filled it, as on the home page. After `MILESTONES_VERSION` is raised, the dates stay out of use until the ingest has filled them again, and the step is then too low for bills at the stages in `stagesHidingPassage`: a failed vote, `died`, or none. `undated` counts those among the loaded bills, and the note says how many may be missing. Bills at other stages are not in it, because their stage settles whether a chamber has passed them. On 2026-12-31 it was 0 in the local database.

The other steps go by the stage alone, because two passage dates do not say whether the text was the same.

**No step for committees.** The stages after `in-committee` do not say whether a bill went to a committee, which is also why [the stage tracker](page-words.md#the-stage-tracker) drops that step. The note gives the number of bills in committee now. It says "most of the bills of every party" only when that is true of each party shown.

**What the note leaves out.** Nothing in this wiki or in the design supports a sentence on how the majority in a chamber decides what reaches the floor, so the page has none. It belongs in an explainer, which Ryan has to approve.

**Scale.** In the cards a full bar is all the bills of that party, so the bars compare shares and the numbers give the counts. On one scale of counts, the few bills of Independents would have no visible bar.

## Cosponsors from another party

A bill counts if a cosponsor who has not withdrawn has a known party that differs from the sponsor's. An Independent differs from a Democrat and a Republican, although the record does not say which party the member works with. The cosponsors are stored with a bill's detail, so the count covers every bill whose sponsor is known.

## Speed

On 2026-12-31 the whole page took about 20 ms on the local database, with 2,911 of 21,060 bills loaded. The query for cosponsors took 9 ms of that and reads all of `bill_cosponsors`, which had 14,928 rows. It will take longer as the rest load, and we have not measured it with every bill loaded.
