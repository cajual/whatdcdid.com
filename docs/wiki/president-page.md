# The president's page

`/president` shows what the current president has signed, from the [Federal Register](integration-federal-register.md), and how the bills of one Congress ended. `presidentPage` in `src/queries/president.ts` reads everything in one snapshot, and `src/lib/president.ts` has the fixed words and the addresses.

## What counts

A document counts if its day is on or after `TERM_START` and the current president signed it. Its day is the signing date, or the publication date if there is no signing date.

The current president is the one with the newest signing date. Publication dates decide only if no document has a signing date, because a document of the president before can be published weeks into a new term. If two presidents signed last on the same day, which can happen on the first day of a term, it is the one whose first signing date in the table is later. We do not take the name from a constant, because it would have to change at the same moment as the data. The first day of a term can have documents of both presidents, so the date alone is not enough: with it, the outgoing president's orders of January 20 would count for the new one. The page gives the name, which is an exception to [the wording rules](page-words.md#wording-rules), because the reader has to know whose documents these are.

The home page's tracker uses the same function, so its number is always the total of the list it links to.

On 2026-12-31 the page showed 689 documents of Donald Trump:

| Kind | Documents |
| --- | --- |
| Executive orders | 298, numbered 14147 to 14444 without a gap |
| Proclamations | 201 |
| Memorandums | 38 |
| Determinations | 39 |
| Notices | 84 |
| Presidential orders | 3 |
| Other documents | 26 |

## The parts

**The kinds** are links that filter the list. Their counts and the chart cover every kind, whatever the filter.

**The chart** has one bar for each month from the start of the term, also for a month without a document. A bar has three parts, because seven shades of grey could not be told apart. The table under it has every kind in numbers. The parts use the ink, line, and dot colours and no party colour.

**The list** has 50 documents a page, newest first. Documents of one day are in order of their executive order number, highest first, and then of their document number. Titles and notes are the Federal Register's words. Notes of more than 200 characters are folded.

**The bills** are those of the Congress in the address, or the newest that has begun, because the bills data goes by Congress and not by a president's term. The numbers are the totals of the lists that the stage filters give. "Became law" includes laws without a signature and laws over a veto, so the page does not say that the president signed them. "Pocket vetoed" appears only if a bill has that stage, because the term still waits for its explainer.

Until the first run of `presidential-documents` has succeeded, the page says that it has no documents yet, and its footer covers only `bills`. If it is the other way round and only the documents were ever loaded, the footer has their time and names only the Federal Register. The home page does the same.

## When the numbers may be off

A run of the loader succeeds even if it could not read every document. `documentsFreshness` reads the [counts of the run](integration-federal-register.md#how-a-run-works) from the last successful one, in the same query as the time of the last update. For each of these that is above zero there is one fixed sentence under the kinds and one under the home page's trackers, from `documentGapSentences`:

- documents that could not be read (`rejected`)
- kinds, signing dates, and presidents that could not be read (the three `malformed` counts together)
- stored documents that are no longer listed (`unlisted`)
- documents of a kind we do not know (`unknownSubtypes`)
- documents that name no president (`withoutPresident`)

A malformed link to a PDF, note, or order number changes no number, so it is only in the run's summary. The sentences stand beside the numbers and not in the foot, because they qualify those numbers and not the age of the page.

Each says "may be" and "up to", because the run does not know more. An unreadable document may already be stored from an earlier run, a malformed field may have kept its stored value, and a document that is no longer listed may be the previous president's. One document can have several malformed fields, so their number is the most documents that they can affect.

## Where the sentences on the kinds come from

| Kind | Source |
| --- | --- |
| Executive order, proclamation | The Office of the Federal Register's [tutorial](https://www.archives.gov/federal-register/tutorial/online-html.html). It says that executive orders are "directed at Executive agencies to manage operations" and numbered, and that proclamations "designate special observances" or "usually relate to international trade, export controls, tariffs; reservation of Federal lands". It says that both must be published. |
| Memorandum | The Congressional Research Service's report [RS20846](https://www.everycrsreport.com/reports/RS20846.html), which says that presidents use memorandums to direct the executive branch and that one is published only when the president decides that it has "general applicability and legal effect". |
| Determination | Report 98-611 of the same service, which says that determinations began as findings that the conditions of a law had been met. The example of refugee admissions is from the titles of the documents. |
| Notice | The same tutorial, which lists notices that continue national emergencies. 82 of the 84 notices of this term are of that kind. |
| Presidential order, other | The documents themselves. We found no official definition, so the sentences say only how the Federal Register lists them. Most of the other documents are permits for pipelines and border crossings. |

The Federal Register's own site has pages on these kinds too. It sends automated requests to a page that asks for a human, so we have not read them, and someone should compare the sentences with them in a browser.
