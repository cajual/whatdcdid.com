# The home page

`src/pages/index.astro` is the front page for the three branches of government. Congress is drawn from stored data. The Money part has two figures from the US Treasury. The President column has the number of executive orders that the tracker also shows, and a fixed text on what the president's page holds. The Courts column has the Supreme Court's current term. Every other section is in its place and says that it is not built yet. The arrangement follows [mockup G](../superpowers/specs/2026-12-31-home-mockup-g.html), third version, which Ryan approved on 2026-12-31. It has the colours and the type of the [poster design](decisions-design.md#the-poster-design), and a later stage replaces the arrangement.

The page makes one call, `homePage(db, { congress, now, named })` in `src/queries/home.ts`, which reads everything in one snapshot. `src/lib/home.ts` has the fixed words and the addresses. The footer's time covers `bills`, `members`, and `votes`, because the page shows all three. Until a run of `votes` has succeeded, it covers the other two and names only Congress.gov, so that a site with bills and members does not say that no data is loaded. That takes one more query. It comes from `votesFreshness`, so the footer names Senate.gov too and says when the House's or the Senate's half of the last run stopped. The president's documents are treated in the same way: once their source has succeeded, the footer names the Federal Register, and its time is the older of the two. So are the Supreme Court's lists, which take one query for everything the page shows of them. The US Treasury is treated in the same way, for the part on money.

| Part | Component | Data |
| --- | --- | --- |
| The last 30 days, with the page's heading | `HomeActivity`, `ActivityCards`, `TrendLine`, `DayChart` | Real for seven of the eight cards |
| Top headlines | `NotBuilt` | None |
| Trackers | `Trackers` | Real for four of the five |
| Congress, President, Courts | `CongressColumn`, `PresidentColumn`, `CourtsColumn`, `BranchHeading` | Real for Congress and the courts, and one number with a fixed text for the president |
| Money | `MoneyPart`, `KeyFigures` | Real |
| Agencies | `NotBuilt` | None, with a link to [the nominations](nominations-page.md) of the Congress shown |
| Who is in Congress | `SeatCharts`, `SeatChart` | Real |

## The last 30 days

**The window** is the 30 days that end on the UTC day of `now`, both ends included. The line under each count compares it with the 30 days before those. It has no colour and no word such as "up", because more bills is neither good nor bad.

**The cards on bills.** Each real card is a link, `?show=<key>`, and the server draws the page again, so the page needs no script. `parseShow` reads an unknown value as `moved`. The link leads to `#activity`, so the reader stays at the cards, and it keeps `congress` when the address has one.

| Key | Counts a bill on | Its line |
| --- | --- | --- |
| `moved` | Each day it had an action | The chamber where it started |
| `introduced` | The day it was introduced | The chamber where it started |
| `passed` | The day a chamber passed it | The chamber that voted |
| `law` | The day it became law | The chamber where it started |
| `failed` | The day of a failed vote | The chamber that voted |

`moved` goes by the stored actions and not by `latest_action_date`, which holds only the newest one. By that column, a bill with an action in each of the two windows would count in the current one alone, so the 30 days before would nearly always look quieter than they were. A bill counts once in the total and once on each day it had an action. A bill that both chambers passed in the window is in both lines and counts once in the total. The days of `moved`, `passed`, and `failed` can therefore add up to more than the total. A reserved number has an introduction date although nothing was introduced, so `introduced` leaves it out until it has an action. The last three go by the [milestone dates](data-model.md#milestone-dates). A bill passed twice by a chamber is counted on the later date only, because its row has room for one, and so is one that failed twice. The count for the 30 days before can lose a bill that way.

**The cards on votes.** Both count the votes that the list of votes has for the same days and Congresses, and both link to that list.

- `votes` counts every roll-call vote on the day it was held. Attendance calls and elections are among them, because the list has them.
- `voting` is a share: the positions that are yes, no, or present, out of all positions in the record. Attendance calls and elections are not in it. It is worked out from sums over all the days and both chambers, and is not the mean of the daily shares, which would give a day with one vote as much weight as a day with fourteen. The House therefore weighs about four times as much as the Senate for each vote. It is a whole percentage with a half rounded up, worked out in whole numbers.

Both cards come from one query, `voteDays`, which reads the four totals on the row of each vote and not the positions. The totals are counted from the positions when a vote is stored, and on 2026-12-31 they agreed for all 1,744 votes but the election, which the share leaves out.

Without a vote to count, `voting` has no share (null), and the card says "No votes". A 0% would say that nobody voted. A day without such a vote reads "no votes" in the table for the same reason, also when an attendance call was held on it.

The notes about loading do not show for these two, because they are about bills. If the House's or the Senate's half of the last run stopped, a note says that the votes of that chamber may be behind. If it only could not load some votes, the note says how many.

**The number in the heading** is in the ink, and only "became law" has it in green. The mockup has every one in green, but green means a law on this page, so "2 bills failed a vote" was in the colour of a law.

**The link under the chart** opens the bills list with the same event and dates. The card's total and the list use one condition in SQL, `happenedIn`, and tests compare the two; see [the bills list](bills-list.md#dates). While the cards count two Congresses there is a link for each, as the next section says.

**What is missing.** Every card but `introduced` needs a bill's detail: `moved` its stored actions, and `passed`, `law`, and `failed` its milestone dates. The sentences under the chart say how many bills these cards leave out:

- **Bills still loading** have no detail, and all four cards leave them out. They are the bills whose `displayStageSql` is `not-loaded`. The note under the trackers goes by the same stage, so the two notes give the same number whenever the cards and the trackers cover the same Congress.
- **Loaded bills whose dates are not filled in yet** have a detail, and a `milestones_version` that is null or not the current `MILESTONES_VERSION`. A date filled by an older version of the rules is not counted until the ingest has filled it again, so that raising the version never leaves old dates in the cards without a note. Only `passed`, `law`, and `failed` leave these out, because their actions are stored. Between a deploy and the first ingest after it, that can be every loaded bill. The trackers go by stage and do count these bills, so their note does not mention them.

Another sentence gives the bills with an update waiting, which the four cards count as of the last full load. The bills with the newest actions are the ones likely to be waiting, so the last days of the chart can be too low until the next ingest has loaded them. While many bills are still loading, `introduced` can be higher than `moved`, although every introduction is an action.

**The card without data** (days in session) needs the days on which each chamber met, which the site does not have. It has no figure, dash, line, or link, because any of those could be read as data. "Members voting" is the name because Congress records who voted and not who attended.

**The chart** has a line for the House in the colour of Congress and a dashed one for the Senate in `--line2`, a plum. The mockup used amber for the Senate, but amber means "halfway there" on this page. A sentence above the lines says so when the card has no bill on any of the 30 days. The dashes show both lines where they meet, and tell them apart without colour. Positions are percentages, and only the lines are in a drawing that stretches, so the labels stay readable on a phone. The text alternative names the busiest day with both counts. The same numbers are in a table inside a `<details>`, open to every reader.

The chart of `voting` always runs from 0% to 100%, so that a drop from 97% to 93% does not look like a collapse. Its lines have a gap on days without votes, because a line down to zero would show weekends as days on which nobody voted, and one drawn across them would show votes that were not held. A day with no votes on either side of it is a dot, filled for the House and hollow for the Senate, because a line through one point is invisible. The text alternative gives the number of days with votes and the lowest and highest share for each chamber, since a busiest day means nothing there.

## The start and end of a Congress

The cards, their lines, the chart, and the loading notes count by date, across a change of Congress. If they counted one Congress only, the default page would show almost nothing for the first weeks of a new one, although the page is there to show the work of the last 30 days. Everything else on the page is of one Congress, the newest that has begun.

**Which Congresses count.** `windowCongresses(now)` gives the covered Congresses that have begun by `now` and had not ended at 00:00 UTC on the first day of the 30 days before the window. A Congress ends at noon in Washington, 17:00 UTC, so the day on which it ends still counts as one of its days. The 119th is therefore counted alone until 16:59:59 UTC on January 3, 2027, together with the 120th from 17:00 UTC until the end of March 3, and not at all from March 4. For the rest of its two years a Congress is counted alone.

The rule has a known limit. An action can be dated after its Congress ended, such as the signing on January 8, 2027 of a bill of the 119th. It stops being counted in "the 30 days before" on March 4, when the 119th leaves the counted set, although January 8 is still one of those days.

**While two are counted**, a sentence under the heading names both. It does not say that the 30 days span both, because from February 2 only the 30 days before reach back to the old one. Under the chart is one link for each Congress, oldest first, with the number of bills in its list. `byCongress` on each card holds those numbers, and they add up to the card's total. The links of `voting` have no number and say "List all roll-call votes", also with one Congress, because the list includes the attendance calls and elections that the share leaves out. A Congress without a bill in the window has its link too, such as "List 0 bills from the 120th Congress", so that the links always show everything the card counted. The switch marks neither Congress, because the page is not that of one. Before the new Congress has a stored bill, the cards still show those of the old one, while the Congress column says that the site has none from the new one.

**A Congress in the address** is counted alone, for instance after a click on the switch. The page treats any `congress` parameter as a choice, also one with a value it does not know, which shows the newest Congress. The label then names the Congress, and a note says when it began, or when it ended if it is the old one. The note on the beginning stays until day 59, because the line under each count compares with 30 days that reach back to before it began, and it says on how many of them the Congress existed. When none of the counted Congresses has a stored bill, or a vote on the 60 days, one sentence stands in place of the cards. The trackers of a Congress without a bill are left out too, because a zero would look like a record of nothing.

**Alternatives we rejected.** A bills list across Congresses would need only one link for each card, but bill numbers repeat between Congresses, so every row and filter would have to name one. Keeping the old Congress as the default for another 30 days would make the home page disagree with every other page about which Congress is current.

## The trackers

"New laws" and "Halfway there" count the whole Congress by [stage](page-words.md#what-a-page-calls-a-stage), and each is the total of the list it links to. "Halfway there" covers the stages `passed-house` and `passed-senate`, which the filter `passed-one-chamber` puts together.

**After a Congress ends**, the first successful ingest moves the bills at those two stages to `died`, except those with an update waiting, so "Halfway there" would fall to about zero and suggest that the chambers passed nothing. The page then shows "Unfinished when it ended" in its place. A bill with an update waiting keeps its stage until the update is loaded, because it may have gone further since. If any is still at one of the two stages, a note says how many and links to them (`stillPassed`). `isClosed` decides by whether any bill is at `died` and not by the clock. The Congress ends at noon, the ingest closes it some time later, and in between "Halfway there" is still right.

"Executive orders" counts the orders that the current president has signed since the term began, whichever Congress the page shows. It is the total of [the list](president-page.md#what-counts) it links to. Without a document from the current term it says so and gives no number. If documents are stored but none names a president, a note under the trackers says that instead. It does not say "not loaded", because right after a change of president the documents can be loaded and none be from the new term. A note under the trackers says when [the number may be off](president-page.md#when-the-numbers-may-be-off).

"Supreme Court opinions" counts the opinions in the Court's list for its current term, whichever Congress the page shows. It is the first figure of [the courts page](courts-page.md#what-each-figure-counts), where it links to. It does not say "rulings" or "cases decided", because one opinion can decide several cases and the Court also rules by orders, which the site does not have. Without the term it gives no number, and a note says how many opinions could not be read.

The last tracker has a name and one line on what it will count.

## The Congress column

It shows the three newest laws and the two newest bills that one chamber passed, by the day of that event. A law without a recorded date comes last and shows none, and so does one whose date an older version of the rules filled, as for the cards. Those without a date are in order of their latest action, newest first. Titles stop after three lines, because some run to a paragraph.

Under the list are links to the bills by topic and by party, and to how the parties and each member voted, in the Congress of the column. They show also when the column has no bill. They stand here and not under the chart because they cover the whole Congress and not the last 30 days.

## The Courts column

It has two figures from the Supreme Court's current term, the opinions listed and the arguments with a transcript, and the three newest opinions. Each figure leads to the list it counts on [the courts page](courts-page.md), and each opinion to its card. An opinion with a result has it in a word, such as "Reversed", and with the docket number if the entry points to another case. A figure is left out if the site has none and the Court's list is not known to have none. Before the first successful run of a term, the column says why it is empty, with the same sentence as the courts page. It says nothing about who won or how the justices voted, which is on the card.

## Money

It shows the national debt with the day of its newest record, and the deficit or the surplus of the newest fiscal year that has all twelve months. Each links to its section of [the money page](money-page.md). `moneySummary` reads both, and the time of the last run of `treasury`, in one query. Before anything is loaded the part shows no number and says so.

It is not a tracker. Those count things that Congress or the president did, and the column for their numbers is too narrow for "$40.81 trillion". It stands below the three branches, because the money is not the work of one of them.

## The seats

There is one dot for each member that [the members list](members-pages.md#the-list) counts. Both pages get their figures and notes from `chamberFigures`, so the notes on members who are not loaded are the same. The parties run from left to right by name, and members whose party is not known come last, as rings, because an independent is a grey dot. A dot's place is not a member's real seat.

## Order

The centre comes first in the markup, so that the page starts with its `h1` and a phone shows data before a panel that is not built. On a wide screen the grid puts the headlines on its left. The keyboard order still matches what a reader sees, because that panel has no links. When headlines get links, look at this again.

## Parts that are not built

What each will hold is in `src/lib/not-built.ts`, which `/agencies` reads too. The president has [a page](president-page.md) already, so that column does not use `NotBuilt`. `PresidentColumn` says what the page lists and counts, or will once there is something to show, and that the president's travel and meetings with foreign leaders are not on the site yet. Change the text when the page gains one of those. There are no tiles for named agencies, although the mockup has them, because a status beside a real agency's name could be read as fact.
