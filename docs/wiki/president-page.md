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

The page is one stretch of the president's metro line in [the poster design](design-system.md), with each document as a stop. `PresidentListing` puts the parts in order, and each is in `src/components/president/`. The stretches, the chapters, and the openings of the line are those of [the list of votes](votes-pages.md#the-list), so the page has its class `votes-page`. `president.css` imports `votes.css` and adds the colours of this page's own chapters. It is an `@import` because the rules of the two have the same weight. When the page imported both files, the build loaded them in the other order, and every chapter lost its colour in the built site but not in the dev server. A browser test loads the stylesheets of the built page in the other order and compares every style. We did not copy the rules, because the two would drift apart.

**The large number** in the title is that of the executive orders, whatever the filter, and leads to their list.

**The kinds** are links that filter the list and the chart. Their counts cover every kind, whatever the filter. Each kind has a shape (`KindMark`), which stands beside its name in the links, in the rows, and in the shares. A hollow shape shows what is behind it, which `--behind` names on a part with its own colour. The definitions are in the shares when the page has them, and otherwise behind "What each kind is". With a filter, that kind's definition also stands over the chart.

**The address `#list`** leads to the kinds and the chart on the first page, so that a reader who chooses a kind sees the chart change. On a later page it leads to the rows, so that "Next page" does not lead to the same chart again.

**The chart** has one tower for each month from the start of the term, also for a month without a document. Without a filter a tower has three parts, because seven shades could not be told apart. The parts are solid, hatched, and empty, each with an outline, so that they differ by more than a shade. The hatching is a `pattern` in the markup, because the content security policy allows no inline style. With a kind, a tower has a floor for each document, as on the home page. The table under it has every kind in numbers, whatever the filter. On a phone only the largest month has its number, and after 30 months the letters of the months are left out there too. A year under the chart ends at the edge of the page if it has no room to the right of its January. The markup has the years once for a phone and once for a wide page, because the room is a share of the width. The newest month has no zero while it has no document, because one can be signed and not yet published. In a forced-colours mode the chart uses the system colours. The towers always add up to "All kinds", because both count the same rows and the chart reaches the last month that has a document.

**The list** has 50 documents a page, newest first. Documents of one day are in order of their executive order number, highest first, and then of their document number. Titles are the documents' own, as the president issued them, and the notes are the Federal Register's. The page says so, because some titles contain judgements that the site does not make. A document without a signing date in the table says "no signing date on this site". That is true both if the Federal Register gives none and if the date could not be read. Notes of more than 200 characters are folded. A whole row leads to the document's page in the Federal Register, which opens in a new tab like every outside link.

**The bills** are those of the Congress in the address, or the newest with [a bill that became law](queries.md#which-congress-a-page-shows), because the bills data goes by Congress and not by a president's term. A fixed line beside the switch says that these are not the bills of the whole term. The numbers are the totals of the lists that the stage filters give. "Became law" includes laws without a signature and laws over a veto, so the page does not say that the president signed them. "Pocket vetoed" appears only if a bill has that stage, because the term still waits for its explainer. They are drawn as branches of the line, because each of them is what came of a bill that had reached the president. They stand after the list, and a link in the introduction leads to them.

The introduction says that the page counts bills only if the site has a bill of that Congress. Congress.gov is named as a source once a run on bills has finished or a bill is stored, so the page names no source before anything is loaded.

**"Keep going"** has Nominations, where the lines of Congress and Agencies meet this one, then Agencies, and then Courts, the next chapter of the home page. It replaced "Keep exploring", and with it the cards for the laws, for Money, and for the methodology page. The laws are a branch of the page, and the other two are in the header.

Until the first run of `presidential-documents` has succeeded, the page says that it has no documents yet, and its footer covers only `bills`. If it is the other way round and only the documents were ever loaded, the footer has their time and names only the Federal Register. As soon as any other source of the page has run, but not all of them, the footer says that no data is loaded and names them all, as on the other pages. The home page does the same.

### The parts about the whole term

These are on the first page without a filter only, by `coversTerm`. Beside the documents of one kind they would be read as being about those. `src/lib/president-overview.ts` works them out, and `termFacts` reads what the counts by month do not hold, in one query that is not made on other pages. All three stretches of the list are then there, also one without rows, because the line goes into the ground at the end of the second and comes out in the third.

- **Far from the norm** sets a few months beside the median month: the one furthest from it, the newest finished one, and the month that is not over. Only finished months count for the median and the distance, because the number of a month that is not over says nothing yet about it. It is left out while it has no document. A finished month can still grow too, because a document is published days or weeks after it is signed, and the page says so. The first month counts as finished although it began on the 20th, and a sentence beside it says so. With fewer than three finished months, or if all are equal, the part is left out. We did not compare only the current month with the median, as first planned: in the first days of a month that would always look far from the norm.
  On a phone a number stands over its mark, because three digits beside the largest would run into the line of the page.
- **What gets signed** has the share of each kind and its definition.
- **The stickers** name the month and the day with the most documents, unless two have as many, and count two things. The notices that continue a national emergency are those whose title begins with "Continuation of the National Emergency" or "Emergencies". The executive orders that revoke an earlier document are those with a note that begins with "Revokes" or "Revokes in part". Other words, such as "Supersedes" and "Rescinds", are not counted. Each of the two needs at least two documents.

The month's sticker says that documents "are from" the month and not that they were signed in it, because one without a signing date counts in the month it was published. The day's sticker goes by signing dates alone. Both compare with the other months and days "on this page" and not "of this term", and the shares are of "the documents that this page counts", because a document of the term that names another president is not counted.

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
