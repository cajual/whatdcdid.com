# The courts page

`/courts` shows the Supreme Court's opinions and argued cases of one October Term, from [the Court's own lists](integration-supreme-court.md). `/courts?term=2025` shows the term before the current one. Any other term in the address shows the current one, because no other is kept up to date. `courtsPage` in `src/queries/courts.ts` reads everything in one snapshot with five queries, and `src/lib/courts.ts` has the fixed words.

## What each figure counts

| Figure | Counts |
| --- | --- |
| Opinions listed by the Court | Rows of `court_opinions` for the term. Not "cases decided", because one opinion can decide several cases |
| Signed by a justice, unsigned | The same rows by `author_code`: `PC` is unsigned, and every other code is a justice. They add up to the first figure |
| Arguments with a transcript posted | Rows of `court_arguments` for the term. A case argued on two days counts twice |
| With an opinion listed, with no opinion listed | The same rows, by whether `court_opinions` has the docket number in that term or a later one. They add up to the figure above |

Each of the two large figures links to its list, which has as many rows and no further pages.

On 2026-12-31 the page showed:

| Term | Opinions | Signed | Unsigned | Arguments | With an opinion | Without |
| --- | --- | --- | --- | --- | --- | --- |
| 2026 | 3 | 1 | 2 | 21 | 1 | 20 |
| 2025 | 73 | 56 | 17 | 58 | 57 | 1 |

The one without is *Little v. Hecox* (24-38), which was decided with 24-43. That is why the page says that a case without an opinion here is not always undecided.

## What the page must not say

- How many justices agreed, "unanimous", or "split". The lists do not say, and an unsigned opinion is not a unanimous one.
- Who won, or what kind of justice or ruling it is.
- That the summary is the ruling. It is a quotation from the Court's website and labelled so, and the page does not say who wrote it, because the Court's page does not. It is a block quotation without quotation marks around it, because many summaries have such marks inside.
- That a ruling on an emergency application decides the case. Every opinion whose docket number has an `A`, such as 26A560, is labelled "Ruling on an emergency application".
- That the page has everything the Court did. It says that orders are left out and links to them.

## When something is missing

The counts come from the summary of the last successful run, in the same query as the time in the foot. There is one fixed sentence, beside the figure it concerns, for decrees, for opinions, summaries, revisions, and arguments that could not be read. An opinion that could not be read can also make an argument look as if it had none, so the arguments have a sentence for that. It counts the unreadable opinions of the next term too, because an opinion can come in a later term than the argument. Unreadable citations are not mentioned, because the page shows no citation.

"The Court's list had no opinion" appears only if the last run read the term's list and found it empty. Otherwise the page says that the lists are not loaded yet, which happens between the first Monday of October and the first run that succeeds after it.

A revision is shown by its day and without a link, because the Court removes those links.

## For the methodology page

This is the section for `src/pages/methodology.astro`, with the id `courts`:

> **The Supreme Court**
>
> The opinions and argued cases come from two lists on the Supreme Court's website: Opinions of the Court, and Argument Transcripts. The site reads both for the current October Term and the one before. A term begins on the first Monday of October and is named for the year it begins in.
>
> An opinion counts once, whatever number of cases it decides. "Signed" means that the Court's list names a justice as the author. "Unsigned" means that the list marks the opinion as per curiam, which does not say how any justice voted. The site does not show how the justices voted. Decrees in the same list are not counted, and the page gives their number.
>
> An argument counts once for each day on which a case was argued and for which the Court has posted a transcript. The site says that an opinion is listed for it if the Court's list has one under the same docket number, in that term or a later one. When one opinion decides several cases, the list gives one docket number, so the other cases are shown without an opinion.
>
> An opinion with an A in its docket number, such as 26A560, is labelled a ruling on an emergency application. The summaries are quoted from the Court's website. The Court's orders, and opinions that relate to orders, are not on the site.
