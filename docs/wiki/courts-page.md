# The courts page

`/courts` shows the Supreme Court's opinions and argued cases of one October Term, from [the Court's own lists](integration-supreme-court.md). `/courts?term=2025` shows the term before the current one. Any other term in the address shows the current one, because no other is kept up to date, and the page says that it does not hold the term that was asked for. The ids of opinions and months have the term in them, as in `opinion-2026-3`, so that an old link never marks another term's opinion. A link to one of them always has `?term=`, also for the current term, because it would otherwise break when the next term begins. `courtsPage` in `src/queries/courts.ts` reads everything in one snapshot with six queries, and `src/lib/courts.ts` has the fixed words.

## What each figure counts

| Figure | Counts |
| --- | --- |
| Opinions listed by the Court | Rows of `court_opinions` for the term. Not "cases decided", because one opinion can decide several cases |
| Signed by a justice, unsigned | The same rows by `author_code`: `PC` is unsigned, and every other code is a justice. They add up to the first figure |
| Arguments with a transcript posted | Rows of `court_arguments` for the term. A case argued on two days counts twice |
| With an opinion listed, with no opinion listed | The same rows, by whether `court_opinions` has one of the docket numbers in that term or a later one, decided on the day of the argument or after it. They add up to the figure above |

Each of the two large figures links to its list, which has as many cards and no further pages.

The bars by month count the same opinions by the day they were decided, and each bar leads to the cards of its month. A month that has not begun has no number, because a 0 would say that the Court decided nothing in it. Neither has a month that began after the last run that stored the lists, or any month without an opinion if that run did not read the term. Its words are "not read yet", and a sentence under the chart gives the day of the last read. If that read is more than a day old, the sentence is there unless the term had ended by then, and the month it fell in has its number only "to December 1", because a bare 0 would stand for the whole month. A term can end a few days into a second October, which gets a bar only if it has an opinion. The scale goes up to at least five, so that a single opinion does not fill the chart. The chart has no `ChartTips`, because those would lie over the bars, which are links. Each bar shows its own words to the pointer and the focus instead. The opinions by justice add up to the signed ones.

The two figure cards use `Icon` and not `KeyFigures`, because the parts, the drawing, and the sentence on what was left out have to stand with the number they belong to. An argued case with one opinion on the site is a card that leads to it.

The page of the earlier term has a breadcrumb back to the current one, and the current term has none because the section starts there.

## The card of an opinion

The parts always come in the same order: the case and its day, the result, "Summary on the Court's website", who wrote it, and the links. The Court's lists do not have the result, so the card leaves that part out without a word. An opinion without a summary does not have that part.

The transcripts on a card are those stored under the opinion's docket number from its day or before. A docket number is stored as printed and can name several cases, as in "25-1 and 25-2", so an argument and an opinion match if they have any number in common (`shareDocket`). Only two terms are stored, so a case argued earlier shows no transcript, and the card does not say that there was no argument.

`JusticeBench.astro` draws the nine seats and marks the author with a colour and a pointer. An unsigned opinion has no drawing until positions are known, because nine dots would say nothing. A sentence above the cards says that the drawing does not show how the justices voted. It can take each justice's position in `sides`, with the values that `court_justice_positions` stores, which nothing gives it yet. A position is a shape and not only a colour: `majority` is solid, `concurred-in-judgment` has only the head filled, `in-part` has the left half filled, `dissented` is hollow and lower, and `did-not-take-part` is a broken outline. A seat whose position is not known is a dot and not a figure, because a hollow figure is a dissent. The text for a screen reader and the title of each seat say the position in words. `BenchKey.astro` is the key. Give it the same drawings, and it lists only the marks they use. When the page gets positions, pass them to both, and change the sentence above the cards. The seats show no party and no president.

### When the Court's membership changes

1. Add the new justice's code, title, and name to `justices` in `src/supreme-court/justices.ts`. Until then a run fails on the first opinion the justice writes. Keep a justice who left for as long as the site loads a term with their opinions.
2. Add an entry to `benches` in `src/lib/courts.ts` with the first term of the new nine and their seats. The seats go by the time served, so most of the others move. Earlier terms keep their own entry.
3. If the change comes in the middle of a term, that term still has one bench. Choose the nine who sat for most of it. An opinion by the justice who is not among them has no drawing, and that justice is counted after the nine in "Who signed the opinions".

On 2026-12-31 the page showed:

| Term | Opinions | Signed | Unsigned | Arguments | With an opinion | Without |
| --- | --- | --- | --- | --- | --- | --- |
| 2026 | 3 | 1 | 2 | 21 | 1 | 20 |
| 2025 | 73 | 56 | 17 | 58 | 57 | 1 |

The one without is *Little v. Hecox* (24-38), which was decided with 24-43. That is why the page says that a case without an opinion here is not always undecided.

## What the page must not say

- How many justices agreed, "unanimous", or "split". The lists do not say, and an unsigned opinion is not a unanimous one.
- Who won, or what kind of justice or ruling it is.
- That the summary is the ruling. It is a quotation from the Court's website and labelled so, and the page does not say who wrote it, because the Court's page does not. The card heads it "Summary on the Court's website". It was "What the Court decided" at first, which claimed more than a summary by an unknown author supports. It is a block quotation without quotation marks around it, because many summaries have such marks inside.
- That a ruling on an application decides the case, or that the application was an emergency. Every opinion whose docket number has an `A`, such as 26A560, is labelled "Ruling on an application", also if several numbers are printed. The list does not say what was applied for.
- That the page has everything the Court did. It says that orders are left out and links to them.

## When something is missing

The counts come from the summary of the last run that stored the lists, in the same query as the time in the foot. That run can be one that is recorded as failed: once the source has stored the lists it reads the Court's pages on single cases, and a failure there fails the run but keeps the lists ([Supreme Court](integration-supreme-court.md)). Such a run has `opinionsStored` in its summary, which is how the query tells it from a run that stored nothing. The time in the foot stays that of the last run that succeeded, so the page says that its data is getting old, while the months and the sentence on the last read go by the run that stored the lists. Otherwise the page would date an opinion it shows to before it was decided. A bar of a term that has ended names no day that its number goes up to, because a read after the end of the term has all of it. There is one fixed sentence, beside the figure it concerns, for decrees, for opinions, summaries, revisions, and arguments that could not be read. An opinion that could not be read can also make an argument look as if it had none, so the arguments have a sentence for that. It counts the unreadable opinions of the next term too, because an opinion can come in a later term than the argument. Unreadable citations are not mentioned, because the page shows no citation.

"The Court's list had no opinion" appears only if the last run read the term's list and found it empty. If the list had opinions and none could be read, the page says that. If the run did not read the term, it says only that the site has none yet. In both cases there is no figure, because "0 opinions listed by the Court" would be untrue. Arguments have the same three cases (`noneSentence` and `knownCount`).

If the site has nothing at all from the term and the last run found that the Court had not posted a list of the term yet (`listsMissing`), the page says which one. Otherwise it says that the lists are not loaded yet, which happens between the first Monday of October and the first run that succeeds after it.

A revision is shown by its day and without a link, because the Court removes those links.

## On other pages

[The home page](home-page.md#the-courts-column) has the two large figures and the newest opinions. [The methodology page](methodology-page.md) has the definitions in its section `courts`, which this page links to. Change them together.
