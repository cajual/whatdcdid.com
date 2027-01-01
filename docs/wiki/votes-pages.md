# The votes pages

`/votes` lists the roll-call votes of one Congress, and `/votes/119/house/2/74` is the page of one vote: Congress, chamber, session, number. `votesPath` and `votePath` in `src/lib/site.ts` build the addresses. The queries are in `src/queries/votes.ts`, and [Roll-call votes](integration-votes.md) says where the data comes from. `/votes/parties` and `/votes/members` add the votes up, and have [a page of their own](party-votes.md).

## The list

- **The chart of kinds is also the filter.** Each bar's label is a link. The counts follow every filter except the kind, so they say what a click would show.
- **A row has a line on what the vote was about.** Without it, nearly all of the 251 votes on nominations of the 119th Congress would read "The Senate confirmed a nomination" or "did not confirm". The line is cut to fit, and the vote's page has all of it. For a House vote and a vote to pass it is the bill's title on Congress.gov, and for any other Senate vote the Senate's own title. The note above the rows, from `titlesNote`, says which of the two the rows show.
- **A House vote on an amendment names the amendment.** The question is the same for all of them, so several on one bill would otherwise read alike. In the Senate, the title names it.
- **Rows show no parties.** The split needs numbers and labels to be read fairly, and there is no room for them in a row.
- `bill`, `member`, `from`, and `to` have no control on the page. Other pages link with them, and the list then says which limit applies and offers to remove it. With `bill`, the list is of the bill's Congress, whatever `congress` says, because no other Congress votes on that bill. A bill of a Congress that has not begun counts as no limit, like any other value that names no bill of the site. The links that switch the Congress drop `bill`. If they kept it, the list for the other Congress would be empty under a line that says it shows the votes on the bill.
- A parameter that cannot be read is ignored, as on [the bills list](bills-list.md).

- **With `member`, each row also says what that member cast**, as "Voted yes", "Did not vote", or "Voted for" and a name. Beside the outcome, a bare "No" could be read as the result. `castSentence` has the words, for a member's page too.

`VoteRows` draws the rows, also on [a member's page](members-pages.md#a-members-page), which leaves out what it already says. [A bill's page](bill-page.md) draws its votes larger, with a component of its own. It lays itself out by the width it is given and not by the window, so it also fits in a column.

## The page of a vote

| Part | Left out when |
| --- | --- |
| Outcome word under the heading | The heading already says it, or the vote has no outcome |
| Title in the Senate's record, title of the bill | There is none. A long title is folded after 160 characters |
| Numbers and bars | Never. An attendance call has only "Present" and "Did not vote", and an election has one bar for each name given |
| Party table | The vote is an election or an attendance call, where it would repeat the bars |
| What was needed to pass | The record does not say. The House's never does, except for two thirds |
| Tie-breaking vote | Nobody broke a tie |
| Every member's vote | Never |

**The bars** share one scale, so their lengths can be compared, and each is divided by party. Parties are in alphabetical order. Yes and no have no colours of their own, because green and red would say which is good. A party's colour always comes with its letter and count.

**The result bar** above them sets yes against no, with a line at the share that was needed. Without a stored requirement it has no line. A requirement of `3/5` is a share of all senators, so the bar then stands for everyone in the vote's record, with a gap for those who did neither, which the bar names. `1/2` and `2/3` are shares of those voting yes or no. It is drawn in the ink and a grey, so that no colour judges a side, and only the line has the accent. The line has an edge in the card's colour, because the accent alone can hardly be seen on the ink in the dark theme. Every number in it is in the cards above, and the sentence beside it says what was needed, so a screen reader skips it. `src/lib/result-bar.ts` works it out.

**The numbers are counted from the names** and not read from `vote_party_totals`. The page needs the names anyway, the two cannot disagree, and the totals table does not hold who was named in an election.

**Party and state** are those in the record of the vote and not the member's current ones. A letter that is not D, R, or I is shown as it stands in the record.

**The names in each group** are by last name. The Senate's record is in that order already, so senators keep their place in it, stored or not. The House's data is not: in all 745 votes loaded by 2026-12-31 it is in the order of the members' Bioguide IDs, or close to it, with Arrington (`A000375`) before Alford (`A000379`). Representatives are therefore sorted by the name in the member list, such as "De La Cruz, Monica". One who is not stored comes last in the group. We do not guess the last name from the last word, which would put Chris Van Hollen under H. On that day this applied to one name, Matt Gaetz in the first vote of 2025.

**The source's own word** stands beside a name only if it says more than the site's label, such as a paired vote. If a whole group has the same one, such as "Aye", it stands once beside the group's heading.

## Words

All of them are in `src/lib/votes.ts`.

- For a resolution the heading says "agreed to" and not "passed", by [the rule for bills](page-words.md#wording-rules).
- A vote on passing a measure is a "Vote to pass" and not a "final vote", because a chamber can vote on the same measure again, such as on the other chamber's changes or after a veto.
- Votes to pass and votes on nominations get a sentence of the site's own as their heading. All others, including veto overrides, use the recorded question. A sentence such as "The Senate ended debate" would claim more than the record of one vote says.
- The year in a vote's short name is that of its session, not of the day it was held. The numbers start again with each session, and a session can run into the next January: vote 292 of the 119th Congress's second session is "Senate vote 292, 2026" even if it is held on January 2, 2027. The date beside it is the real day.
- The requirement `1/2` is "more than half of those voting". The words "half of those voting" would be wrong: Senate vote 358 of 2025 was 50 to 50 and failed.
- The sentence that ending debate usually needs 60 votes appears only if the vote's requirement is `3/5`. For 244 of the 327 such votes in the 119th Congress it was `1/2`.
- A vote on many nominations is "a group of nominations", and the sentence about its kind speaks of people and posts. It is recognised by "En Bloc" or "Calendar Nos" in the title.
- An attendance call has no outcome. The House records "Passed" for it, although nothing was decided. The page still shows the recorded result.

## The foot

The foot names Congress.gov, Senate.gov, or both, depending on what the page shows. The list goes by the chambers its filters allow and not by the votes it found, because votes that are missing may be the reason why it is empty. Votes on nominations and on ending debate are only held in the Senate. A list of one member's votes goes by the chambers in which the site has any vote of theirs in that Congress, so that the list of a House member does not name Senate.gov. If it has none, it goes by both. It names Congress.gov for the sake of a bill only if a row shows the bill's title. [Architecture](architecture.md#how-last-updated-is-computed) says how the time is found when the House's or the Senate's half of a run stopped.
