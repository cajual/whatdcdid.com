# The members pages

`/members` lists the members of one Congress, and `/members/[bioguideId]` shows one of them. Each page makes one query call, `membersListPage` or `memberPage`, and a component draws the rest (`MembersListing` and `MemberProfile`), so that tests, as for the bills list, can show a Congress the browser tests' clock cannot reach. `src/lib/members.ts` reads the list's address and writes the sentences. [Queries for pages](queries.md) says which term and party describe a member in a Congress.

## The list

**Who the party figures count.** In a Congress that has not ended, a chamber's figure counts the members whose `serving` is true. For one that has ended, `serving` says nothing about it, so the figure counts everyone who served in the chamber, and its caption says that this can be more than the number of seats. The figures ignore the filters, because they describe the chamber.

**Three calls to `listMembers`.** Someone who served in both chambers is in the list of each, but only once in a list without a chamber, under the last seat. `membersListPage` therefore asks for each chamber apart from the filtered list. Kevin Hern is marked "No longer serving" in the House list and counted in the Senate.

**Delegates and the Resident Commissioner** are members of the House, so the House's figure includes them. On 2026-12-31 it was 437, which is more than the 435 seats of the states. The caption gives their number so that a reader can see why.

**The mark "No longer serving"** appears only when `serving` is false and the Congress has not ended. When it is null, the records do not say which seat is the last one. The member is then listed without a mark, left out of the figure, and mentioned in its caption.

**Filters** follow the rules of [the bills list](bills-list.md#filters). A state code is read in either case. The list has no pages, because a Congress has about 550 members and a reader can search one page by name.

## A member's page

An ID that does not match `memberIdPattern` gets a 404 before the database is read, and so does an ID we do not have.

| Section | What it shows | Left out when |
| --- | --- | --- |
| Heading | The name, then the title, party, and seat that are known | Never; an unknown part is left out |
| Status | "As of the 119th Congress" when the seat is from a Congress other than the current one, and whether the member serves now | Neither is known or needed |
| Bills and resolutions | How many they sponsored and cosponsored, and what the counts cover | Never |
| Terms | The terms in the Congresses the site covers | There are none |
| Party history | Each entry with its first year | There are fewer than two entries |
| Sponsored bills and resolutions | The rows of the bills list, each with its Congress, because a label such as H.R. 1 repeats in every Congress | Never |
| Sources | The member's entry in the Biographical Directory | Never |

**"Serving now"** is not shown when the newest term is from a Congress that has ended, because beside that seat it would say that the member still holds it. "No longer serving" is shown whenever Congress.gov does not list the person as a current member.

**What the counts cover.** They start with the 119th Congress, so the page says so. Otherwise a member with decades in Congress would seem to have sponsored a handful of bills. A bill has no sponsor or cosponsors until its detail is loaded, so while any bill is not loaded the page says how many the counts leave out. A loaded bill with an update waiting is counted with the sponsor and cosponsors of its last full load, and the page gives the number of those too. Both numbers cover every bill, because nothing says which of the bills that are not loaded are the member's.

**The source link** is `members.source_url`. We do not link to a member's page on Congress.gov, because no response we have recorded gives its address; see the [open questions](queries.md#open-questions).
