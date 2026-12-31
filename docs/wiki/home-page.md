# The home page

`src/pages/index.astro` shows one Congress: four figures, then the 30 bills and resolutions with the newest latest actions. It makes one call, to `homePage` in `src/queries/home.ts`, and `HomeFeed` draws everything under the first lines, apart from the page for the same reason as [the bills list](bills-list.md). `src/lib/home.ts` works out the figures and their sentence. The time in the footer is that of the `bills` source alone, as on the bills list, because the page shows nothing about members; see [Architecture](architecture.md#how-last-updated-is-computed).

## The figures

Each figure is a link to the bills list, filtered to exactly the bills it counts. The figure and the total of that list come from the same rule in SQL, `displayStageSql`, and a browser test follows every link and compares the two.

**The labels** are those of the bills list and its stage filter. The plan called two of the figures "passed the House and waiting on the Senate" and the reverse. The stage shows only the passage, so the page says "Passed the House" and "Passed the Senate". A sentence under the figures says that they leave out bills that later reached another stage, because a reader could otherwise take them for every bill a chamber ever passed. Another says that a resolution only one chamber votes on is under "Agreed to".

**After a Congress ends**, the first successful ingest moves the bills at those two stages to `died`, except those with an update waiting, so their figures would fall to about zero and suggest that the chambers passed nothing. The page then shows one figure in their place, "Unfinished when the Congress ended". There is no figure for the bills among them that one chamber had passed, because the stage no longer says so. A bill with an update waiting keeps its stage until the update is loaded, because it may have gone further since. If any is still at one of the two stages, the note says how many and links to them (`stillPassed`). The note does not say that the bills "moved", because one whose update was waiting can go from "Passed the Senate" straight to "Became law". `isClosed` decides by whether any bill is at `died` and not by the clock. The Congress ends at noon, the ingest closes it some time later, and in between the old figures are still the right ones.

**While bills are waiting to be loaded**, only the first figure counts them. The page says so with the bills list's own sentence, from `loadingSentence`, and a different ending. `updateWaitingSentence` adds how many loaded bills have an update waiting. Its number covers every bill, as it does under the chart on the bills list.

## The latest actions

These come from the bill's row, which the bill list updates at once, so an action here can be newer than the bill's stage. The rows therefore show no stage. The action is in the words of Congress.gov, and the note above the list says so.

The list stops at 30, and bills with one date are in order of type and number. On a busy day some are therefore missing, and when the list is full the note says that and links to the bills list.

A bill without a latest action, such as an unused reserved number, is not in the list. If no bill has one, the section is left out.
