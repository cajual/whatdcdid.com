# The home page

`src/pages/index.astro` makes one call, `homePage(db, { congress, now, named })` in `src/queries/home.ts`, and passes the result to `src/components/home/Home.astro`, which draws the page. That split lets `src/components/home/home.test.ts` check the words of every state without a database. `src/lib/home.ts` has the fixed words and the addresses. The design follows `d-home.html` in [the spec of the redesign](../superpowers/specs/2027-01-01-redesign), which Ryan chose.

The page is a row of chapters, each on its own colour, with four metro lines running down it. Every number is from the database. The mockup decides the look, and the stored data decides what is there.

| Chapter | Shows | Left out or replaced when |
| --- | --- | --- |
| Opening | The name, one line, the dome, and a badge with the newest law | The badge, when no law has a date |
| From the record | A banner for the newest law and the six newest roll-call votes | One sentence without a vote |
| Top headlines | `NotBuilt` | The site has no news source |
| Congress | New laws, "Halfway there", the 30 days, branches | A number, while it could be too low to be a true zero |
| Bills by topic | The topics that have a bill | No bill has a topic |
| Far from the norm | The member furthest from the median, for each chamber and measure | No votes are stored |
| President | Executive orders, documents, the orders by month, nominations | `noPresidentSentences` gives the reason |
| Courts | The last complete term, the current one, the splits, the results | The dots without a count of votes, and the banner without a reversal. The words of a number, if [the site has only a part of the term](#the-terms-of-the-court) |
| Money | The debt, the deficit, the debt by year | One sentence before the first load |
| Who is in Congress | The two seat charts | As on [the members list](members-pages.md#the-list) |
| Where to go next | A search field and five doors | Never |

**The footer's time** covers every source the page shows, and is the oldest of their times. A source that has never succeeded is not named until it has, so a site with bills and members does not say that no data is loaded. The time of `nominations` counts too. It adds no name, because its records are from Congress.gov.

## The newest law and the newest votes

If two laws have the same newest date, the badge says "One of the newest laws", because the record does not order them. The votes are the first six of [the list of votes](votes-pages.md), in its order. A phone shows three of them, with the link to the rest. Their sentences, results, and requirements are the ones of that list. Passed and failed are a word and a mark, never a colour. A vote on a nomination also has the president's badge.

## The 30 days

**The window** is the 30 days that end on the UTC day of `now`, both ends included. The chart counts a bill once on each day it had an action, so its days can add up to more than the total of its list. It goes by the stored actions and not by `latest_action_date`, which holds only the newest one. House bills go up and Senate bills down, with the words "up" and "down" in the key, so the two are told apart without colour. The same numbers are in a table under it.

The link under the chart opens [the bills list](bills-list.md#dates) for the same event and dates. Both use `happenedIn`, and tests compare the two.

Bills still loading have no stored actions. A sentence says how many the chart leaves out, and how many it counts as of the last full load.

The earlier page had eight cards here, chosen with `?show=`. The redesign has one chart. An old address with `show` opens the page as if it were not there.

## The start and end of a Congress

The chart counts by date, across a change of Congress. If it counted one Congress only, the page would show almost nothing for the first weeks of a new one. Every other part is of one Congress, the newest of which the site holds [records of its kind](queries.md#which-congress-a-page-shows). After January 3, 2027 the laws, votes, topics, outliers, seats, and nominations therefore stay with the 119th, and each moves over when the first of its own arrive. One sentence under the switch names the kinds that are still from before, and each part names its Congress.

The chart's "counts two Congresses" rule is older, and goes by the calendar. An earlier version of this page rejected keeping the old Congress for another 30 days, because the home page would then have disagreed with every other page. The rule here goes by records and holds on every page, so that objection does not apply.

`windowCongresses(now)` gives the covered Congresses that have begun and had not ended at 00:00 UTC on the first of the 30 days. A Congress ends at noon in Washington, 17:00 UTC, so its last day still counts. The 119th is counted with the 120th from then until the end of February 1, 2027. While two are counted, a sentence names both, there is a link for each with its number of bills, and the switch marks neither. A Congress in the address is counted alone, with a note on when it began or ended.

A bills list across Congresses would need only one link, but bill numbers repeat between Congresses, so every row and filter would have to name one.

**After a Congress ends**, the first successful ingest moves the bills that one chamber passed to `died`. "Halfway there" would fall to about zero and suggest that the chambers passed nothing, so the page shows "Unfinished when it ended" in its place. `isClosed` decides by whether any bill is at `died` and not by the clock, because the ingest closes the Congress some time after noon. A bill with an update waiting keeps its stage, and a note says how many do (`stillPassed`).

## Zero and unknown

While bills are loading, a count of zero can be a number that is missing. New laws and "Halfway there" then say "No number to show yet." A zero shows only once every bill is loaded. The strip and the stickers leave out a fact without a number.

## Far from the norm

`furthestFromNorm` in `src/lib/norms.ts` takes the tallies that [the page on how each member voted](party-votes.md) has, from the same query. It compares only members listed in every vote of their chamber. It names the member furthest from the median in either direction. Of several equally far it takes the first by name and says how many more there are. `aroundMedian` in the same file compares the distances in whole numbers, because shares as floating-point numbers can differ where the counts are equally far on either side of the median. [The courts page](courts-page.md) uses it too. A measure on which nobody differs is left out. The first votes of a Congress can leave nobody far from the median. The members are then from the Congress before, and the chapter says so, unless the reader chose the Congress. The page gives no reason, and says that the record has none.

## The terms of the Court

"The last complete term" has ended, but this site can have only a part of it: the lists may have been read last before its end, or an opinion could not be read. `hasWholeTerm` decides that, as on [the courts page](courts-page.md#what-each-figure-counts). Without the whole term the large figure, the sticker, and the strip count the opinions "this site has so far from" it, and the branch says "so far". `courtsSummary` gets the time of the last read in the query it already had.

One run reads both terms, so the day of an old read is given once for both. It is there only if a number can still grow: the current term has one, or the last term was read before its end. A rejected opinion alone does not count, because no later one is added to a term that has ended. An opinion of the current term that could not be read is named beside that term's number, because under the large figure it would seem to be missing from the last term. A term whose list was read, but none of its opinions could be, is not called "not loaded". While the current term has no number, a sentence that names the term says why, also beside the number of the last one. The splits and the results count "on this site" and "this site has read", which holds for a part of a term too.

## Explanations

A few fixed sentences say what a word means or why a vote matters. Ryan approved them on 2027-01-01. `src/lib/home-explanations.ts` has those with a condition on the stored fields:

| Sentence on | Shown when |
| --- | --- |
| a joint resolution | the newest law is an H.J.Res. or an S.J.Res. It speaks of this one only, because a resolution that proposes a constitutional amendment does not go to the president. |
| ending debate | the vote's kind is `cloture` |
| ambassadors | the vote is on one nomination, and the Senate's title says "to be Ambassador". For another post, or for one with only the rank of ambassador, a general sentence stands there. A vote on several at once, or without a title, has none. |
| agreeing on one text | the vote is on a motion to concur, and names an H.R. or an S. bill |
| three fifths | a vote to end debate needed `3/5`, and failed with more yes than no votes. It takes the place of the line on what was needed. |
| a deficit | the last complete fiscal year has one and not a surplus |

"An action is", "The median is", and "An opinion is" stand with the numbers they explain and go with them. The mockup also had a sticker saying that ending debate takes 60 votes. It is left out, because most votes to end debate are on nominations and need a majority.

## Facts

`src/lib/home-facts.ts` makes the "Did you know" stickers and the strip from what the page has already read. A sticker that says "No other month has as many" is left out when two are equal. The strip moves, and stops under the pointer and while a link in it has the focus. For a reader who asks for less motion it stands still and wraps. Its second copy, which fills the gap, has no links and is hidden from a screen reader.

## The lines

[Design system](design-system.md#the-trunk-of-the-home-page) says how they are drawn. The sides of the page alternate, so a chapter that is left out would bring the lines to the wrong side. Bills by topic and Far from the norm therefore cross only if both are there.

## Photographs

They are Carol M. Highsmith's photographs from the Library of Congress. The brief of the redesign says that they are in the public domain, and the footer credits them. The sources are in the spec's `img/` folder. `src/assets/photos/` has copies of 300 to 1,600 pixels in WebP, 1.2 MB together, in two tones. Each was made with ImageMagick: cropped, turned to grey, resized, and mapped through a table of 256 colours with `-clut`, then saved with `-quality 72 -define webp:method=6 -strip`. The colours are in the files so the page needs no filter, which the mockup uses for them. `supreme-court.jpg` and `capitol-dome-close.jpg` are too small to use.

Every picture is decorative and has an empty `alt`. `Photo` sets the width and the height, and loads all but the dome lazily.

## Order and size

The keyboard goes through the page in the order it reads. The page is at most about 12,500 pixels long at 1,280 wide and 15,500 at 390. To keep to that, a phone shows three votes and ten topics, each with a link to the rest, and no stickers.
