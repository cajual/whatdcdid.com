# The members pages

`/members` lists the members of one Congress, and `/members/[bioguideId]` shows one of them. Each page makes one query call, `membersListPage` or `memberPage`, and a component draws the rest (`MembersListing` and `MemberProfile`), so that tests, as for the bills list, can show a Congress the browser tests' clock cannot reach. `src/lib/members.ts` reads the list's address and writes the sentences. [Queries for pages](queries.md) says which term and party describe a member in a Congress.

## The list

The page is a stretch of the metro line of Congress, in the frame of [the votes pages](votes-pages.md) (`src/styles/votes.css`), with its own colours in `src/styles/members.css`. After the title come the figures by party, which the line passes under, then the list, then "Keep going".

- **The number in the title is that of the list**, so it follows the filters. It is more than the number of seats, because the list has everyone with a term in the Congress. While the Congress lasts, the line under the number says how many of them no longer hold the seat shown.
- **Each party has a bar of its own**, drawn by `PartyShares`, and not a part of one bar. One Independent of 437 members would have no room for a name in a shared bar.
- **The list is divided by the first letter of the last name**, with a stop for each letter and links to them above, because on a phone the whole list is about 41,000 pixels long. The members of one state are few, so they stand in one list. `MemberRow` has `lastName` for this, which is also what the query sorts by. An accent or a small letter does not start a group of its own.

**The callouts.** Two stickers are counted from the rows that the page has already read, in `src/lib/members-overview.ts`: the state with the most members of the House, and who had a term in both chambers in the same Congress. Both are about whole chambers, so they are left out with a filter in force, and while a member may be missing. No state is named on a tie, or while the seat of a member of the House is not settled. There is no "Far from the norm" for the members of a state: the callout says that the record gives no reason, and here the reason is known, because seats go by population.

**Who the party figures count.** In a Congress that has not ended, a chamber's figure counts the members whose `serving` is true. For one that has ended, `serving` says nothing about it, so the figure counts everyone who served in the chamber, and its caption says that this can be more than the number of seats. The figures ignore the filters, because they describe the chamber, and while a filter is in force the page says so. A line under them says what a bar is a share of.

[The home page](home-page.md) draws the same figures as dots. Both pages call `chamberFigures`.

**Members who may be missing.** A member has no terms until the detail is loaded, so nothing says which Congress or chamber someone who was only listed is in. The page gives their number beside the figures and the list, calls both "loaded so far", and drops the captions that speak of a whole chamber. It does the same for members with an update waiting and no stored term in the Congress. When a Congress starts, that is every returning member whose new term is not loaded yet, and one run fetches at most 500 details.

Both numbers are counted only while the Congress is in session, and are zero for one that has ended. Otherwise the new members of the 120th would make the finished list of the 119th look incomplete. The stored rows do not say which Congress's list named a member, so this is the narrowest rule they allow. It leaves a limit: a member of an ended Congress whose details never loaded is missing from its list and figures without a note. The complete fix is an [open question](queries.md#open-questions).

A member who is shown and has an update waiting is counted in one more sentence, once beside the figures and once beside the list, because the two can cover different people. `memberDetailState` in `src/congress/member-detail.ts` decides all of this, and the ingest uses the same function to choose what to fetch. A member who leaves the API's lists before the detail is loaded stays "not loaded" for good, and is counted in the list of whichever Congress is in session; see [Data model](data-model.md#how-the-ingest-decides-what-to-fetch).

**The reads.** `membersListPage` sends four queries: the Congress's terms with their members, the parties, the dates of every member, and the last update. The filtered list and the list of each chamber are then selected in memory. Someone who served in both chambers is in the list of each, but only once in a list without a chamber, under the last seat. Kevin Hern is marked "No longer serving" in the House list and counted in the Senate.

**Delegates and the Resident Commissioner** are members of the House, so the House's figure includes them. On 2026-12-31 it was 437, which is more than the 435 seats of the states. The caption gives their number so that a reader can see why.

**The mark "No longer serving"** appears only when `serving` is false and the Congress has not ended. When it is null, the records do not say whether the person is a member now, or which seat is the last one. The member is then listed without a mark, left out of the figure, and mentioned in its caption.

**Filters** follow the rules of [the bills list](bills-list.md#filters). A state code is read in either case. The list has no pages, because a Congress has about 550 members and a reader can search one page by name.

## A member's page

An ID that does not match `memberIdPattern` gets a 404 before the database is read, and so does an ID we do not have.

| Section | What it shows | Left out when |
| --- | --- | --- |
| Heading | The name, then the title, party, and seat that are known | Never; an unknown part is left out |
| Status | "As of the 119th Congress" when the seat is from a Congress other than the current one, and whether the member serves now | Neither is known or needed |
| Loading note | That the details, or an update to them, are waiting to be loaded | The details are current |
| Bills and resolutions | How many they sponsored and cosponsored, and what the counts cover | Never |
| Votes | Three numbers, the 20 newest votes with what the member cast, and a link to all of them | Never. If no stored vote lists the member, one line says so, with a link to their votes in the Congress before if there are any |
| Terms | The terms in the Congresses the site covers | There are none |
| Party history | Each entry with its first year | There are fewer than two entries |
| Sponsored bills and resolutions | The rows of the bills list, each with its Congress, because a label such as H.R. 1 repeats in every Congress | Never |
| Sources | The member's entry in the Biographical Directory | Never |

**"Serving now"** becomes "Serving as of the last full load" when an update is waiting. It is not shown when the newest term is from a Congress that has ended, because beside that seat it would say that the member still holds it. "No longer serving" is shown whenever Congress.gov does not list the person as a current member.

**What the counts cover.** They start with the 119th Congress, so the page says so. Otherwise a member with decades in Congress would seem to have sponsored a handful of bills. A bill has no sponsor or cosponsors until its detail is loaded, so while any bill is not loaded the page says how many the counts leave out. A loaded bill with an update waiting is counted with the sponsor and cosponsors of its last full load, and the page gives the number of those too. Both numbers cover every bill, because nothing says which of the bills that are not loaded are the member's.

**The votes** are those of the newest Congress in which the member has a term, the same one the seat in the heading is from, or of the current one if no term is stored. When a new Congress starts, a returning member's page therefore says that there are no votes until the first one is loaded. It then links to their votes in the Congress before, if the site covers it and has any. That takes one more query, `chambersOfMember`, which runs only for a member without votes when there is such a Congress.

- "Roll-call votes that list this member" counts exactly that, in either chamber. It does not say "while in office", because the House's record leaves out members who could not or did not take part: on 2026-12-31 it listed Delegates and the Resident Commissioner in 85 of its 745 votes, and the Speaker in 581. A line on the pages of Delegates and the Resident Commissioner says why their number is low. There is none for the Speaker, because nothing we store says who that is. Someone who moved from the House to the Senate has votes in both. A vote held before they arrived or after they left does not list them.
- "Voted" is everything but "Did not vote". It includes "Present", answers to an attendance call, and the name given in an election of the Speaker, which is stored as the cast `other`.
- There is no share, ranking, or comparison, because the record does not say why a vote was missed.
- A row shows the member's cast in place of the vote's result, in words such as "Voted no", so that it cannot be read as the result. The line on what the vote was about stays, because without it most rows of a senator would read alike.

The foot names Senate.gov only if one of the counted votes was in the Senate. If the last run stopped for a chamber, whether the foot says so goes by the chambers of the member's terms in that Congress, not by the votes found, so a senator without a stored vote gets the sentence too. A chamber in which they have a vote but no stored term counts as well, and without any term both do. If only some votes could not be loaded, the foot says how many, and only if the page shows votes of that chamber.

**The source link** is `members.source_url`. We do not link to a member's page on Congress.gov, because no response we have recorded gives its address; see the [open questions](queries.md#open-questions).
