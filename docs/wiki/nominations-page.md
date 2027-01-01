# The nominations page

`/nominations` shows the [nominations](integration-nominations.md) of one Congress and what became of them. `nominationsPage` in `src/queries/nominations.ts` reads everything in one snapshot with four queries, and `src/lib/nominations.ts` has the words and the addresses.

## What counts

The numbers are of nominations, not of people or posts. A person who is sent again after a return counts twice, and a nomination with several posts once.

Every civilian nomination is in exactly one state, so the numbers on the left add up to all of them, and each number is the total of the list it opens:

| State | Condition | On 2026-12-31 |
| --- | --- | --- |
| Confirmed, rejected, withdrawn, returned | The stored outcome | 734, 2, 76, 91 |
| No final action recorded | The actions are loaded and give no outcome | 85 |
| Lists of people | The detail says that it is a list. Its actions are not loaded | 19 |
| Details not loaded yet | The detail was never stored | 0 |

A state with no nomination has no line. With an organization chosen, the numbers are those of the organization.

Lists are a state of their own, and not "no final action", because most of them were confirmed and the site has not loaded that. The list shows their latest action in the words of Congress.gov.

Military nominations are one number, 1,461, apart from the rest. Congress.gov marks each as a list: this held for all in two random samples of 30 and 100. In the second, 44 had one name, and the longest had 932. The page therefore does not say that they name many people.

A nomination with part 0 is left out if the same number has parts, as [the source](integration-nominations.md#how-a-run-works) explains.

## What a row shows

The titles of the posts, the organization, and the description are Congress.gov's. A person's name appears only in the description, so the page never takes one from anywhere else. The description matters for posts too: PN730-7 has one title and a description with four posts.

The roll call is a link if this site has a Senate vote with that session, number, and day. We compare the day as well because the session is worked out from it. Otherwise the number stands without a link. Senate.gov is not among the sources, because the page shows nothing from the vote.

The page does not link to Congress.gov's own page of a nomination. No response of the API gives its address.

## When the numbers may be off

`nominationNotes` gives one fixed sentence for each of these that is above zero: nominations that wait for their details, those with an update waiting, those without an outcome that have an action with a code we do not know, entries of the list that could not be read, and nominations that are no longer listed. With an organization chosen, it also counts the nominations without one. The first three are counted in the tables. The others are from the summary of the last successful run, and cover every Congress that the run read, so the sentences say "up to".

The time in the footer is that of the last successful run. Every successful run has the whole list, so it holds for the list, and the sentences on waiting details say what it does not hold for.

## What the page must not say

- That someone holds a post, took office, or is acting, or that a post is vacant. The record has none of this.
- "Rejected" for a nomination that was returned or withdrawn, or why it was.
- "Pending", or that a committee has it. "No final action recorded" is what the record shows.

## For the methodology page

Section `#nominations`, with the heading "Nominations". The page already links to it.

> The president nominates people for posts that need the Senate's approval. The nominations page has every nomination that Congress.gov lists for a Congress. It counts nominations, not people or posts: someone who is nominated again after a return counts each time, and a nomination for several posts counts once.
>
> What became of a nomination comes from the Senate's own code for each action on it. If there is more than one final action, the latest counts. "Confirmed" means that the Senate approved the nomination, "rejected" that it voted against it, "withdrawn" that the president took it back, and "returned" that the Senate sent it back to the president without confirming or rejecting it. "No final action recorded" means that the record shows none of these.
>
> The Senate can decide many nominations in one vote, so a link to a Senate vote does not mean that the vote was on one person alone. The record gives the number of a vote but not its session. We take the session from the date, and link to a vote only if its date matches too.
>
> Some nominations are lists of people, such as members of the Foreign Service, and Congress.gov records military nominations as lists of officers. The site counts both separately and does not work out what became of them.
>
> The record does not say who holds a post now, whether a confirmed person took office, or whether a post is empty. This site therefore does not say so either.
