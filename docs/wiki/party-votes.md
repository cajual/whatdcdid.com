# How the parties voted

`/votes/parties` adds up the roll-call votes of one Congress by party. Ryan asked on 2026-12-31 for the share of votes on party lines and for a heatmap. The queries are in `src/queries/party-votes.ts` and the figures and words in `src/lib/party-votes.ts`. [The votes pages](votes-pages.md) cover the list and the page of one vote.

## What counts

A party-line vote is one in which more than half of the Democrats who voted yes or no voted one way and more than half of the Republicans who voted yes or no voted the other way. Attendance calls, elections, and votes in which either party cast no yes or no votes are left out. A database test checks that the votes on the page add up to the total of the list of votes for every chamber and kind.

Every figure on the page uses the same condition for this, `isCounted`. The bars show the share of a party's yes and no votes in the votes that count that were cast the same way as more than half of the party's in that vote. The definition left two points open:

- **An even split** has no side with more than half. Its votes stay in the total and are not in the share.
- **Independents** have no bar, because they have no party to vote with.

The bars have one decimal. In whole numbers, Republicans on nominations would read 100% although 48 of their 12,800 votes went the other way.

## What the page shows

- **The grid** counts the votes of a kind in a month that count, so that the number and the share in a box are of the same votes. The list it links to has every vote of the kind in the month and can be longer. The note above the grid says how many votes are left out, the same number as in the chamber cards together. The shades are mixed from the ink and the card's colour, so in the dark theme a larger share is lighter. The text says "shaded" and not "darker" for that reason. No shade lies between the third and the fourth, because neither text colour could be read on it, and a browser test checks the contrast of each.

## Speed

On 2026-12-31, with 1,744 votes in the local database, `partyVotesPage` took 4.5 ms, the median of twenty calls after a first one. It reads the totals of each party and not the positions.
