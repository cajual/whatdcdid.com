# The president's page

`/president` shows what the current president has signed, from the [Federal Register](integration-federal-register.md), and how the bills of one Congress ended. `presidentPage` in `src/queries/president.ts` reads everything in one snapshot, and `src/lib/president.ts` has the fixed words and the addresses.

## What counts

A document counts if its day is on or after `TERM_START` and the current president signed it. Its day is the signing date, or the publication date if there is no signing date.

The current president is the one with the newest signing date, on two conditions: that president has at least two signing dates in the term, and no other president has one later than the first of them. In a real change of president, everything the old one signed comes on or before the new one's first day. If a condition fails, it is the president with more documents in the term, and both pages say how many documents name another president and are not counted. Without this, one document with a wrong president, or with a wrong date of the president before, would replace the whole list. We need two documents because a single newest one looks the same whether it is a mistake or the first of a new president. A real new president therefore appears with the second document, and until then the sentence counts the first.

After a change of president, the dated documents of the one before get no sentence, because the dates show whose they are. A document of another president without a signing date does get it, also if that president really was the one before. Nothing in the record shows whether it was signed before the change or names the wrong president, and the site counts it on its publication day, which is in the term. So the sentence can stay for a late document that is rightly the previous president's. We accept that, because it says "may be", and leaving a document out without a word is worse.

Two mistakes are not caught. Two documents that wrongly name the same president, both newer than all others, take over the page. And if a change of president happens during a term, one later document that wrongly names the president before brings that president back while they have more documents.

Publication dates decide only if no document has a signing date, because a document of the president before can be published weeks into a new term. Only signing dates in the term count, so one document without a date does not bring in the older ones of the president before. If two presidents signed last on the same day, which can happen on the first day of a term, it is the one without a signing date before the term. One case is left: if the president before signed something on the first day and every document of the new president lacks a signing date, the page shows the president before at least until the first dated document of the new one. We do not take the name from a constant, because it would have to change at the same moment as the data. The first day of a term can have documents of both presidents, so the date alone is not enough: with it, the outgoing president's orders of January 20 would count for the new one. The page gives the name, which is an exception to [the wording rules](page-words.md#wording-rules), because the reader has to know whose documents these are.

The home page uses the same function, so its number is always the total of the list it links to.

A signing date later than the publication date is treated as malformed, and so is a publication date more than a day after the run. A signing date that is wrong in the other direction cannot be detected: nothing in the record contradicts it, and we set no limit on the days between signing and publication, because a real document can take weeks. Such a document counts in the wrong month, or not at all if the date is before the term. The methodology page says so.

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

**The chart** has one bar for each month from the start of the term, also for a month without a document. A bar has three parts, because seven shades of grey could not be told apart. The table under it has every kind in numbers. The parts are solid, hatched, and empty, each with an outline in the ink, so that they differ by more than a shade and use no party colour. The hatching is a `pattern` in the markup, because the content security policy allows no inline style. A month is named only if at least five bars, or six in a chart of more than 24, are left for its label. In a forced-colours mode the chart uses the system colours. The bars always add up to "All kinds", because both count the same rows and the chart reaches the last month that has a document.

**The list** has 50 documents a page, newest first. Documents of one day are in order of their executive order number, highest first, and then of their document number. Titles are the documents' own, as the president issued them, and the notes are the Federal Register's. The page says so, because some titles contain judgements that the site does not make. A document without a signing date in the table says "no signing date on this site". That is true both if the Federal Register gives none and if the date could not be read. Notes of more than 200 characters are folded.

**The bills** are those of the Congress in the address, or the newest with [a bill that became law](queries.md#which-congress-a-page-shows), because the bills data goes by Congress and not by a president's term. A fixed line beside the switch says that these are not the bills of the whole term. The numbers are the totals of the lists that the stage filters give. "Became law" includes laws without a signature and laws over a veto, so the page does not say that the president signed them. "Pocket vetoed" appears only if a bill has that stage, because the term still waits for its explainer. They are drawn as branches from the president's icon, because each of them is what came of a bill that had reached the president. The icon has no number, because the site does not show how many bills were sent.

Until the first run of `presidential-documents` has succeeded, the page says that it has no documents yet, and its footer covers only `bills`. If it is the other way round and only the documents were ever loaded, the footer has their time and names only the Federal Register. As soon as any other source of the page has run, but not all of them, the footer says that no data is loaded and names them all, as on the other pages. The home page does the same.

## When the numbers may be off

A run of the loader succeeds even if it could not read every document. `documentsFreshness` reads the [counts of the run](integration-federal-register.md#how-a-run-works) from the last successful one, in the same query as the time of the last update. For each of these that is above zero there is one fixed sentence under the kinds and one in the home page's chapter on the president, from `documentGapSentences`:

- documents that could not be read (`rejected`)
- kinds, signing dates, and presidents that could not be read (the three `malformed` counts together)
- stored documents that are no longer listed, or are now listed as a correction of another (`unlisted`)
- documents that have a president, but no kind or one we do not know (`unknownSubtypes`)
- documents that name no president (`withoutPresident`)
- documents of the term that name another president, unless the dates show [a change of president](#what-counts) (`otherPresident`, which the query counts and not the run)

The home page shows only executive orders, so its sentence on unknown kinds speaks of those and not of "Other documents", which that page does not have.

Without a president there is no number that could be off, and "has none yet" would be false if documents are stored. Both pages then say how many documents of the term are stored without a usable president, and how many could not be read (`noPresidentSentences`).

A malformed link to a PDF, note, or order number changes no number, so it is only in the run's summary. The sentences stand beside the numbers and not in the foot, because they qualify those numbers and not the age of the page.

Each says "may be" and "up to", because the run does not know more. An unreadable document may already be stored from an earlier run, a malformed field may have kept its stored value, and a document that is no longer listed or has an unknown kind may be the previous president's. One document can have several malformed fields, so their number is the most documents that they can affect.

## Where the sentences on the kinds come from

The definitions are in `kindDefinitions` in `src/lib/president.ts`, which the methodology page uses too. They explain a rule of government, which [the wording rules](page-words.md#wording-rules) leave to an explainer, and they are an exception that waits for Ryan's approval. They say "usually" or "often" wherever the source or the documents have exceptions.

| Kind | Source |
| --- | --- |
| Executive order, proclamation | The Office of the Federal Register's [tutorial](https://www.archives.gov/federal-register/tutorial/online-html.html). It says that executive orders are "directed at Executive agencies to manage operations" and numbered, and that proclamations "designate special observances" or "usually relate to international trade, export controls, tariffs; reservation of Federal lands". It says that both must be published. "Deals with" is used because a proclamation on trade or land does not always set a policy. |
| Memorandum | The Congressional Research Service's report [RS20846](https://www.everycrsreport.com/reports/RS20846.html), which says that presidents use memorandums to direct the executive branch and that one is published only when the president decides that it has "general applicability and legal effect". |
| Determination | Report [98-611](https://www.everycrsreport.com/reports/98-611.html) of the same service, which says that determinations are a type of administrative order and first appeared in the Federal Register in 1964. It does not say what a determination is for. The sentence therefore rests on the titles of this term's 39 determinations, many of which name the section of a law they are made under. It says "often", because others name none. The link is to a copy on the same independent site as the one above, because we did not find an address on congress.gov. |
| Notice | The same tutorial, which lists notices that continue national emergencies. 82 of the 84 notices of this term are of that kind. |
| Presidential order, other | The documents themselves. We found no official definition. The first sentence says only how the Federal Register lists these orders. The second has to be true of a document whose kind we do not know too, so it does not say that the Federal Register lists them as other. Most of the other documents are permits for pipelines and border crossings. |

The Federal Register's own site has pages on these kinds too. It sends automated requests to a page that asks for a human, so we have not read them, and someone should compare the sentences with them in a browser.
