# How the parties and members voted

`/votes/parties` adds up the roll-call votes of one Congress by party, and `/votes/members` by member. Ryan asked for both on 2026-12-31: the share of votes on party lines, a heatmap, and a way to find members who always vote one way or seldom vote. The first page is made by `party-votes.ts` and the second by `member-votes.ts`, each in `src/queries/` and `src/lib/`. [The votes pages](votes-pages.md) cover the list and the page of one vote. The list and these two link to each other with [one line of links](page-frame.md#using-the-frame).

## What counts

A party-line vote is one in which more than half of the Democrats who voted yes or no voted one way and more than half of the Republicans who voted yes or no voted the other way. Attendance calls, elections, and votes in which either party cast no yes or no votes are left out. A database test checks that the votes on the page add up to the total of the list of votes for every chamber and kind.

Every figure on the first page uses the same condition for this, `isCounted`. The bars show the share of a party's yes and no votes in the votes that count that were cast the same way as more than half of the party's in that vote. "With own party" in the table compares in the same way, but takes all of the member's yes and no votes, also in a vote in which the other party cast none: it is about the member's own party only. On 2026-12-31 no stored vote made a difference between the two. The definitions left these points open:

- **An even split** has no side with more than half. Its votes stay in the total and are not in the share.
- **Independents** have no share and no bar, because they have no party to vote with. The two Independent senators disagree with each other at times, so a "majority" of them would mean nothing. Kevin Kiley (`K000401`) voted as a Republican and later as an Independent, and has none either, because the mark beside the share would be that of an Independent.
- **A member who moved between the two parties** is compared in each vote with the party its record gives.
- **The newest vote** gives the mark, and the name and state of someone who is not stored. It is the first in the order of the list of votes, `newestVote` in `src/queries/votes.ts`, because the date alone leaves two votes of one day tied. The page once ordered by the date, and a member who changed party within a day could get the older party.
- **Votes cast as an Independent** by someone who later joined a party are not in their share.
- **Fewer than 10 yes and no votes** give no share.

Shares in the table and the bars have one decimal. In whole numbers, Republicans on nominations would read 100% although 48 of their 12,800 votes went the other way. A share that is not all or none never rounds to 100.0% or 0.0%.

## What the pages show

- **The grid** counts the votes of a kind in a month that count, so that the number and the share in a box are of the same votes. The list it links to has every vote of the kind in the month and can be longer. The note above the grid says how many votes are left out, the same number as in the chamber cards together. The shades are mixed from the ink and the card's colour, so in the dark theme a larger share is lighter. The text says "shaded" and not "darker" for that reason. No shade lies between the third and the fourth, because neither text colour could be read on it, and a browser test checks the contrast of each.
- **The table names nobody in a headline** and has no words of rank. It is by name until the reader sorts it. A member's own page still makes no share of missed votes, because the record does not say why a vote was missed.
- **Names** are last name first, so that the order can be seen. Someone who is not a stored member has the name in the vote's record and no link. On 2026-12-31 that was only Matt Gaetz.
- **A senator whom the record does not link** is told apart by name and state. If other votes of the same senator are linked, there are two rows. The page says so when it has such a row. No stored vote had such a senator on that day.
- **On a phone** each row of the table becomes a block. The table's roles are written out in the markup, because a browser drops them when the rows are no longer laid out as a table.

## Speed

Measured on 2026-12-31 on the local database, with 1,744 votes and about 422,000 positions. Each time is the median of twenty calls after a first one:

| Call | Time |
| --- | --- |
| `partyVotesPage` | 4.5 ms |
| `membersVotesPage`, both chambers | 50 ms |
| `membersVotesPage`, House, Senate | 40 ms, 22 ms |

`membersVotesPage` reads the whole of `vote_positions`, and Postgres shares the work among three processes. With one process, the main query took 111 ms before the lookup of the newest vote was added, so a server that allows no parallel query will be nearer to that. The time also grows with every Congress stored. If it gets too long, the counts could be kept in a table that the ingest fills, or the page could be cached between runs.

Three things in the query keep it this fast. It groups only by the member's ID and the party letter, and reads the name and state from one record afterwards: with them in the grouping, both chambers took about 170 ms. The votes are joined as a subquery and not as a materialized `with`, which kept Postgres from using several processes. A window function in that subquery did the same, so the newest vote is looked up for each member afterwards, among the votes of the member's newest day.
