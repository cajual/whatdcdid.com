# The nominations page

`/nominations` shows the [nominations](integration-nominations.md) of one Congress and what became of them. `nominationsPage` in `src/queries/nominations.ts` reads everything in one snapshot with five queries, and a sixth when the address names an organization that the Congress does not have, and `src/lib/nominations.ts` has the words and the addresses.

## What counts

The numbers are of nominations, not of people or posts. A person who is sent again after a return counts twice, and a nomination with several posts once.

Every civilian nomination is in exactly one state, so the numbers of the outcomes add up to all of them, and each number is the total of the list it opens:

| State | Condition | On 2026-12-31 |
| --- | --- | --- |
| Confirmed, rejected, withdrawn, returned | The stored outcome, if it is current | 734, 2, 76, 91 |
| No final action recorded | The outcome is current, and there is none | 85 |
| Lists of people | The detail says that it is a list, and nothing waits. Its actions are not loaded | 19 |
| Waiting for an update | `needs_detail` is set, whether a detail is stored or not, and the last run does not name it as unlisted | 0 |
| No longer listed | `needs_detail` is set, and the last successful run names it in `unlistedIds` | 0 |

“Current” is `outcomeIsCurrent` in `src/db/nominations.ts`. While an update waits, the page shows neither the stored outcome nor its date or vote, because any of them can be old. The latest action in the words of Congress.gov stays, because it comes from the list. After a bulk update of the list, many nominations can wait for a run or two.

A run asks only for what the list has, so a nomination that leaves the list while it waits would wait for good. The page therefore shows those that the run names as a state of their own, without an outcome. The run names at most ten, over every Congress. If there are more, the note on waiting nominations says that up to that many of them will not be updated. One that left the list after its outcome was read keeps its outcome.

An organization in the address counts only if a stored nomination of any Congress, military ones included, has exactly that name. Otherwise the page shows everything, says that the organization is not in the record, and does not repeat the text.

A state with no nomination has no card, unless it is the one that is chosen. The query returns the chosen outcome and the chosen organization with a count of 0, so that the cards, the track, the list of organizations, and the form still show what is in force when nothing matches. With an organization chosen, the numbers are those of the organization.

Lists are a state of their own, and not "no final action", because most of them were confirmed and the site has not loaded that. The list shows their latest action in the words of Congress.gov.

Military nominations are one number, 1,461, apart from the rest. Congress.gov marks each as a list: this held for all in two random samples of 30 and 100. In the second, 44 had one name, and the longest had 932. The site does not load the details of military nominations, so the page only says that.

A nomination with part 0 is left out if the same number has parts, as [the source](integration-nominations.md#how-a-run-works) explains. If Congress.gov ever took a split back, this would be wrong: the page would go on showing the old parts and hide the whole one. No column says which rows the latest list had, so the query cannot tell, and we do not guess. The parts would then be among the nominations that are no longer listed, which the page names. We have not seen this happen.

## The drawings

Everything above the list comes from the same counts as the list, so no drawing can say something else.

- **Three figures** (`KeyFigures`): all civilian nominations, the confirmed ones, and the number of days within which half of those were confirmed, if there are at least five. The first two lead to the lists they count. The days have no list, so they have no link. There are no arrows between the three, because the days are not a step after the confirmations.
- **The shares** are of the nominations whose outcome the site has read, 988 on 2026-12-31, and not of all 1,007. Lists, waiting nominations, and those no longer listed have no outcome here, so a share of all would count them as not confirmed, although most of the lists were. `readCounts` has the rule.
- **The bar** is of the same 988, and the line under it says so and how many of those three are not in it. Each other state has a part as wide as its share. A part below 1.2% is drawn at 1.2%, or the two rejected ones would not be seen on a phone. The others then share the rest. A sentence under the bar names each part that is wider than its share (`thinPartsSentence`), and there is none when no part is. Pointing at the card of an outcome picks out its part. The parts are in the ink, its greys, and patterns (`NominationMark.astro`), and not in the accent or in green and red, because [no colour may judge an outcome](design-system.md#a-colour-for-each-section).
- **How long a confirmation took** counts the days from `received_on` to `outcome_on` of the confirmed nominations whose outcome is current, in groups of 30. It follows the organization, and not the outcome. The middle is the fewest days within which at least half were confirmed: 127 on 2026-12-31, when the longest took 350. With fewer than five there is no middle, because it would say little. A nomination confirmed before its receipt would be left out, and the page would say so; there was none. Nominations that are not confirmed are not in it, so it does not say how long a nomination takes.
- **The organizations** are the eight with the most nominations, each with the number of its list. They follow the outcome that is chosen. One that is chosen and not among the eight is added. The form below has all of them. They are numbers of nominations and not of posts.

The page is in the section Agencies, so the rest of it has that accent. The outcome can be chosen on the cards, which explain each one, and again on the track above the list, for a reader who is already there. `ActiveFilters` takes each filter off. The numbers over the chart of days are those of the table under it.

The outcome and the organization of a row lead to the others that have the same. A row has several links and no page of its own, so the whole row is not a link. The cards at the foot come from `afterNominations` in `src/lib/next-pages.ts`.

## What a row shows

The titles of the posts, the organization, and the description are Congress.gov's. A person's name appears only in the description, so the page never takes one from anywhere else. The description matters for posts too: PN730-7 has one title and a description with four posts.

The roll call is a link if this site has a Senate vote with that session, number, and day. We compare the day as well because the session is worked out from it. Otherwise the number stands without a link. Senate.gov is not among the sources, because the page shows nothing from the vote.

The page does not link to Congress.gov's own page of a nomination. No response of the API gives its address.

## When the numbers may be off

`nominationNotes` gives one fixed sentence for each of these that is above zero: nominations that wait for an update, those among them whose details [lag](integration-nominations.md#how-a-run-works) behind the list, those without an outcome that have an action with a code we do not know, or a latest action that reads like an outcome, those with an unknown code after their outcome, entries of the list that could not be read, and nominations that are no longer listed, by name as far as the run names them. `organizationNotes` adds the nominations without an organization and those whose organization could not be read, under the list of organizations.

The first, the third, and the nominations without an organization are counted in the tables. The others are from the summary of the last successful run, which covers every Congress that the run read. So each says "up to", and is never more than the page has of what it is about: the lagging ones are at most those that wait, for example. At zero the sentence is left out. Entries that could not be read are not on the page, so nothing limits them, and that sentence says that it covers every Congress.

The time in the footer is that of the last successful run. Every successful run has the whole list, so it holds for the list, and the sentences on waiting details say what it does not hold for.

## What the page must not say

- That someone holds a post, took office, or is acting, or that a post is vacant. The record has none of this.
- "Rejected" for a nomination that was returned or withdrawn, or why it was.
- "Pending", or that a committee has it. "No final action recorded" is what the record shows.

## Links to the page

It has no link in the header, because it belongs to Agencies. It is a station on the lines of Agencies, Congress, and the president. `/agencies`, `/president`, and `/votes` with the filter on nominations have a card for it at the foot, and the home page has their number, how many were confirmed, and a link in its chapter on the president. [The methodology page](methodology-page.md) explains it under `#nominations`.
