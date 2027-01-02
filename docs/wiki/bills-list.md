# The bills list

`src/pages/bills/index.astro` shows the bills and resolutions of one Congress at `/bills`, 50 to a page. The page makes one call, to `billsListPage`, and `BillsListing` draws everything between the title and "Keep going". They are apart so that a test can show the list of a Congress without bills, which the browser tests' clock cannot reach. `BillStops` draws the rows as stops of the metro line. The topics, a [member's page](members-pages.md), and [the search page](search.md) still have the plain rows of `BillRows`. `src/lib/bills-list.ts` reads the address and writes the page's sentences. The order of the list and the counts come from [Queries for pages](queries.md).

The [line of links](page-frame.md#using-the-frame) at the top leads to [the topics](topics.md) of the same Congress, whose pages use the chart too, and to [the bills by party](party-bills.md), which keeps the type filter.

## The poster design

The page was rebuilt in the [poster design](design-system.md) on 2027-01-02. `src/styles/bills.css` imports `votes.css`, whose stretches, chapters, and openings of the line it uses, and adds its own colours. From the top the page has the number of bills that the list holds, with the Congress they are of because the site covers several, the stage chart, the filters with the first eight rows, the bill with the most cosponsors, the other rows, and the next stops.

**The large number** stands on neither the picture nor its words. Beside the picture, or above it on a phone, it has a column of its own, and its size follows the width of that column, so that five digits with a comma fit on one line. The comma hangs below the line, and the space under the number is for it. The browser tests put counts of four and five digits there, because the count in the test data is too short to show either fault.

**The chart stands beside the line, without a tunnel.** The stages on the way to becoming law are stations of the page's metro line, so the chart needs no opening for the line to go into. Stages off that way have no station. `StageChart` draws this when it gets `wide`; the topics and the bills by party keep the card.

**Marks.** A law has a filled circle with a check, and a bill that failed a vote or was vetoed has a diamond with a cross. Every other stage has an empty circle. The stage is always a word too.

**The parts about the whole Congress** are on the first page of the list without a filter, because beside the bills of one type or party they would be read as being about those.

- "Did you know" has the number of laws among the loaded bills. It comes from the counts of the chart, and is left out below two.
- "Far from the norm" has the bill with the most cosponsors beside the median of every loaded bill, from `cosponsorNorm`. Both numbers leave out cosponsors who withdrew. It is left out if two bills share the most, if fewer than ten bills are loaded, or if the most is not far from the median. Far has the meaning it has for [the deficit](money-page.md): at least a quarter of the median away, by `isFarFrom` in `src/lib/norms.ts`. Nothing is far from a median of zero, so early in a Congress, when most bills have no cosponsor, one bill with a single cosponsor is not called far from the norm. It says how many bills are loaded, because one that is still waiting could have more. Without it the line stays on its side, and the rows after the eighth still start a new stretch if the page has the other fact, so that the sticker does not stand after the last row.

**The next stops** are the topics, the votes, and the nominations, where the line meets the president's. If the reader named the newest Congress, the links name none, because that Congress can have bills and no vote or nomination yet. Those pages then choose the newest Congress that has some.

## The stage chart

**Scale.** Every bar uses one linear scale that starts at zero, and the largest count fills the width. We rejected a logarithmic scale and a cut axis, because both make a small count look closer to a large one than it is. Most bills are in committee, so a stage with a few bills would have a bar too thin to see. Every bar is therefore at least 2 pixels wide, and two short bars can look the same although their counts differ. The number beside the bar carries the exact value.

**Order.** The stages on the way to becoming law come first, in the order of `billStages`, each with a dot, or a station of the line, and an arrow to the next. The two chambers share a place, because a bill can start in either, so the line between them has no arrow. The stages that stop a bill or end elsewhere, such as "Failed a House vote" and "Agreed to", follow under a rule without arrows. "No stage determined" and "No actions recorded" come last, under a rule, because they are not stages. A stage on the way without bills shows 0, with no bar and no link, so that an arrow never skips a stage. Any other stage without bills is left out. The chart of one type of resolution that no president signs has no such way, so it shows only the stages that have bills.

**What it counts.** The chart follows the type filter, the party filter, and the [dates](#dates) and ignores the stage filter, so a reader can go from one stage to another and see each count against the rest. The sentence under it, which says how many bills are loaded, covers the same bills as the bars and names the type in force. When all of them are loaded there is no sentence, even if bills of other types are still waiting.

**Bills waiting to be loaded** have no bar. They are not at a stage, and on 2026-12-31 the local database had 18,149 of them against 2,776 in committee, so their bar made the others hard to compare. The sentence under the chart gives their number instead and links to them. The link keeps the type filter. The bars therefore add up to the first number in the sentence, the bills that are loaded, and not to the total above the list.

**Drawing.** The widths are `width` attributes on SVG `rect` elements and not inline styles, because the [`Content-Security-Policy`](security-headers.md) forbids those.

## Bills with an update waiting

A row shows "as of the last full load" after the stage of a loaded bill with an update waiting, as the bill's own page does; the words come from `stageAsOf` in `src/lib/stages.ts`. The latest action in the row can be newer than the stage. [The bill page](bill-page.md) explains this.

The chart and the count above the list include such bills under their old stage. A sentence under each therefore says how many of the bills counted there have an update waiting. The one above the list covers every bill that matches the filters, not only the 50 on the page. Both come from `stageCounts`, and `updateWaitingSentence` writes them.

## Filters

The form uses `GET` and needs no script. It sends a filter that is not chosen as an empty value, and the page drops an empty or unknown value before it calls a query. Every link the page writes names the Congress, so that page 2 of a list stays in the same Congress when a new one starts.

The stage filter offers only the stages at which the Congress has bills, whatever the type, plus the one in force. `became-law`, which covers `law` and `veto-overridden`, is offered only while it is in force. It is there for links from other pages, and beside "Became law" it would be hard to tell apart.

With a type in force, the chart, the filter, and the count above the list use the wording of a stage for that type, as every row does. Without one they use the general wording, so a concurrent resolution under "Passed the House" reads "Agreed to by the House" in its row; see [Words and figures on pages](page-words.md).

`passed-one-chamber`, which covers `passed-house` and `passed-senate`, follows the same rule as `became-law`. The home page's "Halfway there" links to it.

The bars, the form, and the page links lead to `#list`, so that a reader who follows one sees the list and not the chart again.

**Sponsor's party.** `party` takes `D`, `I`, or `R` and limits the list to bills whose sponsor was in that party in the Congress of the list. The laws on [the page of bills by party](party-bills.md) link to it. The filter leaves out every bill that is not loaded, because its sponsor is not known yet. The sentence under the chart therefore ignores the party and counts the bills of every party, and it says why. A loaded bill without a stored sponsor, or whose sponsor has no known party in that Congress, is left out too, and so is one whose sponsor is in a party without a filter. Two sentences beside the count say how many there are of each.

A bill that no party's list has is in one sentence only. This matters for a list by a date. If the dates of a loaded bill are not current, it is in the sentence on dates when its sponsor is in the party of the list. When its sponsor is in no party with a filter, it is in one of the two sentences on parties instead, because loading its dates would not put it in the list. A bill that waits to be loaded lacks both its dates and its sponsor. It is in the sentence on dates or, for an event that goes by a date every bill has, in the one under the chart. A database test adds up the three parties' lists and these counts for every event and compares the sum with the list of all parties.

## Dates

Three parameters limit the list to bills to which something happened in a range of days. The chart on the home page links to such a list.

| Parameter | Value |
| --- | --- |
| `event` | `moved`, `introduced`, `passed`, `law`, or `failed` |
| `from`, `to` | Days as `YYYY-MM-DD`, both included |

| Event | Counts a bill on |
| --- | --- |
| `moved` | Each day it had an action |
| `introduced` | The day it was introduced |
| `passed` | The day a chamber passed it |
| `law` | The day it became law |
| `failed` | The day of a failed vote |

`moved` goes by the stored actions. A reserved number has an introduction date although nothing was introduced, so `introduced` leaves it out until it has an action. The last three go by the [milestone dates](data-model.md#milestone-dates). A date filled by an older version of the rules is not counted until the ingest has filled it again. A bill that a chamber passed twice, or that failed twice in one, is counted on the later date only, because its row has room for one.

They work only together. If one is missing or wrong, or `from` is after `to`, the page ignores all three, as it does an unknown stage. The form has no fields for them but sends them along, and the bars and page links keep them. A sentence above the list gives the event and the dates, with a link that drops them and keeps the other filters. A list by `moved` has every bill with an action in the range. Its rows still show the latest action, and the order goes by it, so a row can show a date after the range. "Clear filters" drops everything.

The other sentences say "within the dates of this list", because without that they would claim a count for the whole Congress. A list by any event but `introduced` also says how many bills it leaves out: for `moved` those without a stored detail, which have no stored actions, and for `passed`, `law`, and `failed` those without milestone dates. That sentence counts only bills that the type and the stage filter allow, as the one under the chart does for the type. A list of Senate bills does not mention a House bill that is waiting, and one by a stage such as "Became law" does not mention bills that are not at that stage.

## When there is nothing to list

| Case | What the page says |
| --- | --- |
| The Congress has no bills at all | `emptyListSentence`, without a number, a chart, filters, or a source |
| No bill matches the filters | That this site has none, with the filters named |
| A party is chosen with "Waiting to be loaded" | That such a bill has no sponsor yet, with a link that drops the party. The address keeps both, because dropping the party without a word would show a reader a list they did not ask for |
| The page is past the end | Which page is the last, with a link to page 1 |

`emptyListSentence` is used only for the first, because it says that the site has no records from the Congress.
