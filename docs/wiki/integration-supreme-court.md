# Supreme Court

The source `supreme-court` loads the Court's opinions and its argued cases from two lists on supremecourt.gov, for the current October Term and the one before. The site has no API that we may use and needs no key. The tables are described in the [data model](data-model.md#court_opinions-court_opinion_revisions-court_arguments).

Everything here was checked against the live site on 2026-12-31, unless it says otherwise.

## The requests

| List | Address | Term in the address |
| --- | --- | --- |
| Opinions of the Court | `https://www.supremecourt.gov/opinions/slipopinion/26` | Two digits |
| Argument transcripts | `https://www.supremecourt.gov/oral_arguments/argument_transcript/2026` | Four digits |

A run sends four requests, two for each term. `robots.txt` asks for one second between requests and closes `/rss/`, `/images/`, and `/cdn/`. The client waits 1.1 seconds and refuses every address that is not one of these two lists. The docket data in JSON is said to be under `/RSS/`, which is the closed path in capitals, so we leave it alone.

The term comes from the date in Washington: it begins on the first Monday of October (`src/supreme-court/terms.ts`). The Court's own pages are not a guide to its dates. In October 2025 the list said that the term began on October 5, which was a Sunday, and on 2026-12-31 the list for 2025 had the introduction of 2026.

## How a page is recognised

The pages are HTML made for readers. `src/supreme-court/html.ts` reads just enough of it, because the repository has no HTML parser and its XML parser is for well-formed files. `src/supreme-court/pages.ts` throws unless all of this holds:

- the title is the list's, and "Term Year:" with the right year stands over the list, once
- the page goes on to `</html>`, so it was not cut off
- every table under that label has the columns we know, and at least one row, and every row has as many cells
- the numbers of the opinions are 1, 2, 3, and so on without a gap or a repeat. This held for the five terms from 2022 to 2026. It is the only sign that the list is complete, because the page gives no total
- every author code is a justice in `src/supreme-court/justices.ts` or `PC`
- there is one table of arguments for each session that is named

A list that does not exist is a redirect for opinions (302 to `/opinions/USReports.aspx`). For arguments it is a page with status 200, the label, and no table. Neither can be read as a term without opinions.

**A new justice fails every run** until their code is added to `justices`. The Court explains its codes on its page [Table Information](https://www.supremecourt.gov/opinions/definitions.aspx).

## What the lists do that you might not expect

- **Decrees are in the list of opinions.** The list of 2025 has 74 rows: R-1 to R-73, and `D1`, *Texas v. New Mexico*, with the code `D`. The Court's explanation of `D` is "Decree in Original Case". A decree has no author and a number of its own, so it is counted in the run's summary and not stored. A row is a decree only if it has both the code and a number such as `D1`. Any other number that is not a whole number fails the run.
- **Before the first opinion** of a term the list has one row in which every cell is empty. We know this from copies in the Internet Archive of October and November 2025 and of October 2026. Only that row, and only in the current term, means that there are no opinions yet.
- **An opinion's link and citation change** when the edited version replaces the first one.
- **Revisions are removed.** On July 10, 2026, nine opinions of 2025 had a revision link, and by December 31 none did. The days are listed oldest first. A revision is stored by its day; of two on one day the newer link is kept.
- **Names differ between the lists.** *Mullin v. Al Otro Lado* among the opinions is *Noem, Sec. of Homeland v. Al Otro Lado* among the arguments. Join on the docket number.
- **Only one docket number is given** for an opinion that decides several cases. *Little v. Hecox* (24-38) was argued on its own and decided with 24-43, so nothing is listed under 24-38.
- **The summary** of an opinion is in the `title` of its link. The page does not say who writes it.

## How a run works

A run reads all four pages before it writes. It fails, and stores nothing, if one of them cannot be fetched or recognised, if the list of the term before has no opinions, if no record of a list can be read, or if the [deadline](architecture.md#limits-on-a-run) passes between two pages. It also fails if what it reads does not fit what is stored: an opinion with another docket number than before, or a list that goes up to a lower number than one stored. The number is half of an opinion's key, so a number that changed its meaning would put one case's words on another.

On the first day of a term the list of arguments has no table until the first transcript is posted, so runs fail for some hours. Transcripts come the same day.

An opinion without a readable day, docket number, name, or PDF is left out, and so is an argument without a readable day, name, or transcript. An argument without a docket number fails the run, because nothing else says which one it is. A day has to be inside the term. Links have to lead to a PDF on `https://www.supremecourt.gov/`. A summary or a citation that cannot be read costs only that field, and the stored value stays; an empty one replaces it. A summary that contains a plain quotation mark counts as unreadable, because the page would give only its first part.

| Field of the summary | What it counts |
| --- | --- |
| `opinionsStored`, `revisionsStored`, `argumentsStored` | Rows written because they were new or had changed, in both terms |
| `requests` | Requests sent |
| `opinionsListed2026`, `argumentsListed2026` | Entries of the term's list, readable or not |
| `opinionsRejected2026`, `argumentsRejected2026` | Entries left out. They may be stored from an earlier run |
| `decrees2026` | Decrees in the list of opinions |
| `summariesMalformed2026`, `citationsMalformed2026`, `revisionsMalformed2026` | Summaries, citations, and revisions that could not be read |
| `argumentsUnlisted2026` | Stored arguments that the list no longer has. They stay, and pages still count them |

The fields with a year are there for each of the two terms. `src/supreme-court/summary.ts` writes them and reads them back for the page.

The first load, on 2026-12-31, stored 76 opinions, one revision, and 79 arguments. A second run wrote nothing.

## Not loaded

Opinions relating to orders, in-chambers opinions, orders, and upcoming arguments are not loaded. The first two are lists of their own with numbers of their own, so they must not go into `court_opinions`. How the justices voted is a separate decision.

## Fixtures

`test/fixtures/supreme-court/README.md` says what each recorded page is and what was removed from it.
