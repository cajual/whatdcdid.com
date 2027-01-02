# The courts page

`/courts` shows the Supreme Court's opinions and argued cases of one October Term, from [the Court's own lists](integration-supreme-court.md). `/courts?term=2025` shows the term before the current one. Any other term in the address shows the current one, because no other is kept up to date, and the page says that it does not hold the term that was asked for. The ids of opinions and months have the term in them, as in `opinion-2026-3`, so that an old link never marks another term's opinion. A link to one of them always has `?term=`, also for the current term, because it would otherwise break when the next term begins. `courtsPage` in `src/queries/courts.ts` reads everything in one snapshot with seven queries, the last of them for the explainers. It leaves out those that belong to an empty list, so it makes six without an argument, four without an opinion, and three without either, and `src/lib/courts.ts` has the fixed words. The judgment and the justices' positions come from [the docket pages](integration-supreme-court.md#docket-pages), in the same query as their opinion, so they add no read. `src/lib/court-results.ts` has the words for them.

## What each figure counts

| Figure | Counts |
| --- | --- |
| Opinions listed by the Court | Rows of `court_opinions` for the term. Not "cases decided", because one opinion can decide several cases |
| Signed by a justice, unsigned | The same rows by `author_code`: `PC` is unsigned, and every other code is a justice. They add up to the first figure |
| Arguments with a transcript posted | Rows of `court_arguments` for the term. A case argued on two days counts twice |
| With an opinion listed, with no opinion listed | The same rows, by whether `court_opinions` has one of the docket numbers in that term or a later one, decided on the day of the argument or after it. They add up to the figure above |

The large figure in the title links to the opinions, and each list has as many cards as its figure says and no further pages.

The bars by month count the same opinions by the day they were decided, and each bar leads to the cards of its month. A month that has not begun has no number, because a 0 would say that the Court decided nothing in it. Neither has a month that began after the last run that stored the lists, or any month without an opinion if that run did not read the term. Every month keeps its place in the chart, with a broken line where it has no number, and the key says why. The words of a month that was not read are "not read yet", and a sentence under the chart gives the day of the last read. If that read is more than a day old, the sentence is there unless the term had ended by then, and the month it fell in has its number only "to December 1", because a bare 0 would stand for the whole month. A term without an opinion has no chart, so the sentence on an old read then stands under "Opinions". A term can end a few days into a second October, which gets a bar only if it has an opinion. The scale goes up to at least five, so that a single opinion does not fill the chart. The chart has no `ChartTips`, because those would lie over the bars, which are links. Each bar shows its own words to the pointer and the focus instead. If an opinion of the term could not be read, the sentence on that stands beside the chart too, because a month can then show too few. The opinions by justice add up to the signed ones.

**No number may pass for the whole term when the site has only a part of it.** That is so in three cases: the term is in progress, the last read was before its end, or the Court's list had opinions that could not be read. So the parts count "of 73 on this site" and not "of 73 listed", and these places say how old an old read is: the figure in the title, the chart by month, the cards of the month it fell in ("3 opinions to June 10"), and the arguments (`argumentsReadSentence`). After a term has ended no transcript is added to it, but a case that waits can get its opinion in the next term, so the arguments still say it then if any case waits.

Two more parts count what the docket says. They are about different opinions, so each one says how many it is about and how many the site has:

- **How the cases came out** (`CourtResults.astro`) counts opinions with a `result`. It is also where each result is explained, once for the page, so all five rows are always there. It says how many of the others are on applications, which have no result, and how many are not known.
- **How the justices split** counts opinions for which `judgmentVotes` gives both numbers. Opinions without them are left out, and those are not a random part: every unsigned opinion is among them, and so is each one in which a justice agreed only in part. So the part says that it does not describe the whole term, and the site must not say from it how often the justices agree.

Neither part is there without an opinion to count. The colours of the band of results only keep its pieces apart, because no result is good or bad. Each piece with a tenth or more of the results has its word and shape in it, and the list under the band has all of them.

An argued case with one opinion on the site is a card that leads to it.

## The order of the page

The page is a stretch of the line of the courts, in the frame of [the votes pages](votes-pages.md) (`src/styles/votes.css`) with its own colours in `src/styles/courts.css`. After the title come the splits, the months, and the results, each a chart as wide as the window, which the line passes under. Then come the opinions, with a stop for each month and each opinion. The part on the justices stands between two stretches of them, after the first whole months that have at least five opinions together (`opinionStretches`), so that a long term has a break near its start. The arguments follow, first those with no opinion listed and then those with one. The heading does not call the first group undecided, for the reason given at the end of [When the Court's membership changes](#when-the-courts-membership-changes). "Keep going" leads to the other term, to the nominations listed under "The Judiciary", and to the money page. A new Congress can have nominations before it has one of a judge, so the page asks for one first (`hasNominationsUnder`, a read of its own beside those of `courtsPage`), and without one it leads to all nominations.

The rules of those two files can have the same weight as one in a component, and then the order of the files in the build decides. So a page rule may not set what a component's rule sets with the same weight. A browser test compares the page with its own rules first and last. `courts.css` imports `votes.css` itself, because the build puts two files that a page imports in an order of its own. Its rules for the colours of the parts also weigh more than those of `votes.css`, and the browser tests check the colours in the built site, where a wrong order would show and the dev server would hide it.

## The callouts

All of them are worked out in `src/lib/courts-overview.ts` from what the page has already read. None is there for a term with fewer than ten opinions to count (`ENOUGH`), because one opinion would decide it.

- **The most common split** is left out if two are tied.
- **With no vote against, and at 6 to 3 or 5 to 4** count the same opinions as the chart of splits. "With no vote against the judgment" includes an 8 to 0. The page does not call these unanimous, because a justice who voted for the judgment may not have joined the opinion.
- **The month with the most opinions** is the fact that the home page shows for the last complete term. It counts "the opinions in October Term 2025" only if `hasWholeTerm` holds: the last run read the term after its end and could read every opinion. Otherwise, as in the term in progress, it counts "the opinions this site has so far".
- **Reversed: N of M results** is there whether or not it is the most frequent result.
- **In the majority** gives for each justice the share of opinions in which the stored position is `majority`. Only opinions with every position read are counted, and for each justice only those they took part in. A justice who agreed with the outcome alone, or in part, is not counted as in the majority, and the page says so. A justice with fewer than ten is left out, and the page then says so. That can leave an even number of justices, so the sentence on the median covers both cases. The justice furthest from the median is named only if there is no tie, on one side of the median or across it, and "Far from the norm" is there only with a name. The page says which opinions it covers, that the others can differ, and that the record does not say why.

The page of the earlier term has a breadcrumb back to the current one, and the current term has none because the section starts there.

## The card of an opinion

The parts always come in the same order: the result with the day and the number, the case, who won, what the result means, how the justices voted with who wrote it, "Summary on the Court's website", the explainer, and the links. An opinion without a summary does not have that part.

The transcripts on a card are those stored under the opinion's docket number from its day or before. A docket number is stored as printed and can name several cases, as in "25-1 and 25-2", so an argument and an opinion match if they have any number in common (`shareDocket`). Only two terms are stored, so a case argued earlier shows no transcript, and the card does not say that there was no argument.

`JusticeRow.astro` shows the justices as seats in groups, one group for each position, with the name under each seat and a pointer over the one who wrote the opinion. It is there only if the positions are stored. Without them the card names the author, or says "Unsigned opinion (per curiam)", and gives the sentence on why there are no positions. Until 2027-01-01 a drawing of the bench showed nine seats for every signed opinion, with dots for the unknown ones. The groups replaced it, because a reader had to match each seat with a list of names under it.

A position is a shape and not only a colour: `majority` is solid, `concurred-in-judgment` has only the head filled, `in-part` has the left half filled, `dissented` is hollow, and `did-not-take-part` is a broken outline. `BenchKey.astro` is the key. It lists only the positions that the term's opinions use (`positionsIn`) and says what each one means. The seats show no party and no president.

What is hollow in a drawing has the colour behind it, in both themes: the page's, or the one that the block sets as `--ground`. White would look like a third kind of mark. In forced colours every drawing has only the colours of the system, which `e2e/courts.spec.ts` checks for all of them.

The result is a word in a box, and a shape on the line beside it (`OutcomeMark.astro`). Each result has a shape of its own, and an opinion without a result has a plain circle.

If an [explainer](integration-explainers.md) is stored for the opinion and [up to date](integration-explainers.md#when-a-text-is-shown), `Explainer.astro` stands before the links with its label. Only its first sentence is open, because a term has up to 73 cards and the whole text is longer than the rest of a card. Nothing is there otherwise.

### The result, the winner, and the votes

Everything here is from `court_judgments` and `court_justice_positions`. What is null there gets a fixed sentence on the card or nothing, never a guess:

| What is stored | What the card says |
| --- | --- |
| No entry | One sentence that the docket entry was not read, for the result and the votes together |
| No `result`, on an application | That an application asks for an order and has no such result. Nothing about a winner |
| No `result` otherwise | That the site could not read it. Nothing about a winner |
| `prevailing_party` | "Who won at the Supreme Court" with the name of the side, and what petitioner, respondent, appellant, or appellee means |
| A result without `prevailing_party` | For vacated and mixed, why the site names no winner. For dismissed, that the Court did not decide for either side. For affirmed and reversed, that the site's rules cannot settle which side it favours. That covers a docket that does not say who brought the case, a case sent back with instructions to dismiss, and several cases with one result, so the sentence must not blame the docket alone |
| Both counts | "6 to 3", with the words "voted for the judgment" and "against it" |
| Positions without counts | That at least one justice agreed with only part of the Court's opinion or of the outcome, which is the only reason for it |
| No positions | One of three sentences, by what is stored: unsigned, an application, or not read |

The heading says "at the Supreme Court" because most cases go back to the court below, where the other side can still win. The name is a part of `case_name`: the Court puts the side that brought the case there first, and the name is left out if it does not have exactly two sides. A name such as "Trump" can stand for an office, and the page does not explain that.

The page shows a judgment only if the rules of this release read it (`rules_version`). After a change of the rules, every card says that the site has no reading yet, which holds for an entry that is not stored and for one that only older rules have read. That lasts until a run has read the stored entries again. The reading needs no request and is the first step of the next run, in a transaction of its own, so it does not wait for the Court's lists to be readable. What the old rules read can be the very thing the change corrects.

If `namesOtherCases` is true of the entry, the card says which docket number the result is from. A `mixed` result is different: the mix can be between the cases, so "Mixed result in No. 25-406" would be untrue. The card then says that the entry can cover several cases. `mixed` also stands for a judgment reversed only in part, as in 24-5774, so no sentence may say that there were several results.

### When the Court's membership changes

1. Add the new justice's code, title, and name to `justices` in `src/supreme-court/justices.ts`. Until then a run fails on the first opinion the justice writes. Keep a justice who left for as long as the site loads a term with their opinions.
2. Add an entry to `benches` in `src/lib/courts.ts` with the first term of the new nine and their seats. The seats go by the time served, so most of the others move. Earlier terms keep their own entry.
3. If the change comes in the middle of a term, that term still has one bench. Choose the nine who sat for most of it. An opinion by the justice who is not among them still names them and shows the positions, and that justice is counted after the nine in "Who signed the opinions".

On 2026-12-31 the page showed:

| Term | Opinions | Signed | Unsigned | Arguments | With an opinion | Without |
| --- | --- | --- | --- | --- | --- | --- |
| 2026 | 3 | 1 | 2 | 21 | 1 | 20 |
| 2025 | 73 | 56 | 17 | 58 | 57 | 1 |

The one without is *Little v. Hecox* (24-38), which was decided with 24-43. That is why the page says that a case without an opinion here is not always undecided.

## What the page must not say

- How many justices agreed if the docket's entry does not place all of them. An unsigned opinion is not a unanimous one. Say "voted for the judgment" and never "a majority of 7", because a justice who voted for it may not have joined the opinion.
- That anyone won a case that was vacated, dismissed, or had a mixed result, or an application. Nor what kind of justice or ruling it is.
- How often justices agree with each other. Only the opinions that could be read have positions. The share of each justice in the majority is a count of those opinions alone, and the page says so beside it.
- That the summary is the ruling. It is a quotation from the Court's website and labelled so, and the page does not say who wrote it, because the Court's page does not. The card heads it "Summary on the Court's website". It was "What the Court decided" at first, which claimed more than a summary by an unknown author supports. It is a block quotation without quotation marks around it, because many summaries have such marks inside.
- That a ruling on an application decides the case, or that the application was an emergency. Every opinion whose first docket number has an `A`, such as 26A560, is labelled "Ruling on an application". `isApplication` decides it here and in the loader. The list does not say what was applied for.
- That the page has everything the Court did. It says that orders are left out and links to them.

## When something is missing

The counts come from the summary of the last run that stored the lists, in the same query as the time in the foot. That run can be one that is recorded as failed: once the source has stored the lists it reads the Court's pages on single cases, and a failure there fails the run but keeps the lists ([Supreme Court](integration-supreme-court.md)). Such a run has `opinionsStored` in its summary, which is how the query tells it from a run that stored nothing. The time in the foot stays that of the last run that succeeded, so the page says that its data is getting old, while the months and the sentence on the last read go by the run that stored the lists. Otherwise the page would date an opinion it shows to before it was decided. A bar of a term that has ended names no day that its number goes up to, because a read after the end of the term has all of it. There is one fixed sentence, beside the figure it concerns, for decrees, for opinions, summaries, revisions, and arguments that could not be read. An opinion that could not be read can also make an argument look as if it had none, so the arguments have a sentence for that. It counts the unreadable opinions of the next term too, because an opinion can come in a later term than the argument. Unreadable citations are not mentioned, because the page shows no citation.

"The Court's list had no opinion" appears only if the last run read the term's list and found it empty. If the list had opinions and none could be read, the page says that. If the run did not read the term, it says only that the site has none yet. In both cases there is no figure, because "0 opinions listed by the Court" would be untrue. Arguments have the same three cases (`noneSentence` and `knownCount`).

If the site has nothing at all from the term and the last run found that the Court had not posted a list of the term yet (`listsMissing`), the page says which one. Otherwise it says that the lists are not loaded yet, which happens between the first Monday of October and the first run that succeeds after it.

The sources at the end of the page are only the lists that the site has read, so there are none if it has neither.

A revision is shown by its day and without a link, because the Court removes those links.

## On other pages

[The home page](home-page.md) has the number of opinions in the last complete term and in the current one, the justices' splits as dots, and how many results were reversed and affirmed. It uses `resultCounts`, `splitCounts`, and the sentences of this page on what they leave out. [The methodology page](methodology-page.md) has the definitions in its section `courts`, which this page links to. Change them together.
