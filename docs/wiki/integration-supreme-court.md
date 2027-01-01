# Supreme Court

The source `supreme-court` loads the Court's opinions and its argued cases from two lists on supremecourt.gov, for the current October Term and the one before. The site has no API that we may use and needs no key. The tables are described in the [data model](data-model.md#court_opinions-court_opinion_revisions-court_arguments).

Everything here was checked against the live site on 2026-12-31, unless it says otherwise.

## The requests

| List | Address | Term in the address |
| --- | --- | --- |
| Opinions of the Court | `https://www.supremecourt.gov/opinions/slipopinion/26` | Two digits |
| Argument transcripts | `https://www.supremecourt.gov/oral_arguments/argument_transcript/2026` | Four digits |

A run sends four requests, two for each term, the term before first. `robots.txt` asks for one second between requests and closes `/rss/`, `/images/`, and `/cdn/`. The client waits 1.1 seconds and refuses every address that is not one of these two lists. The docket data in JSON is said to be under `/RSS/`, which is the closed path in capitals, so we leave it alone.

The term comes from the date in Washington: it begins on the first Monday of October (`src/supreme-court/terms.ts`). The Court's own pages are not a guide to its dates. In October 2025 the list said that the term began on October 5, which was a Sunday, and on 2026-12-31 the list for 2025 had the introduction of 2026.

## How a page is recognised

The pages are HTML made for readers. `src/supreme-court/html.ts` reads just enough of it, because the repository has no HTML parser and its XML parser is for well-formed files. `src/supreme-court/pages.ts` throws unless all of this holds:

- the title is the list's, and "Term Year:" with the right year stands over the list, once
- the page goes on to `</html>`, so it was not cut off
- every table under that label has the columns we know, and at least one row, and every row has as many cells
- the numbers of the opinions are 1, 2, 3, and so on without a gap or a repeat. This held for the five terms from 2022 to 2026. It is the only sign that the list is complete, because the page gives no total
- every author code is a justice in `src/supreme-court/justices.ts` or `PC`
- there is one table of arguments for each session that is named
- every row under the label is in one of the tables, so a table that ends too early is noticed

**A session that is missing from the list of arguments cannot be detected on a first load**, because the page gives no total and the arguments have no numbers. Later, an argument that is stored and no longer listed fails the run.

A list that does not exist is a redirect for opinions (302 to `/opinions/USReports.aspx`). For arguments it is a page with status 200, the label, no session, and no table. Only these two answers count as a list that is not there, and [only at the start of a term](#the-start-of-a-term) may one be missing.

**A new justice fails every run** until their code is added to `justices`. The Court explains its codes on its page [Table Information](https://www.supremecourt.gov/opinions/definitions.aspx).

## What the lists do that you might not expect

- **Decrees are in the list of opinions.** The list of 2025 has 74 rows: R-1 to R-73, and `D1`, *Texas v. New Mexico*, with the code `D`. The Court's explanation of `D` is "Decree in Original Case". A decree has no author and a number of its own, so it is counted in the run's summary and not stored. A row is a decree only if it has both the code and a number such as `D1`. Any other number that is not a whole number fails the run.
- **Before the first opinion** of a term the list has one row in which every cell is empty. We know this from copies in the Internet Archive of October and November 2025 and of October 2026. Only that row, and only in the current term, means that there are no opinions yet.
- **An opinion's link and citation change** when the edited version replaces the first one.
- **Revisions are removed.** On July 10, 2026, nine opinions of 2025 had a revision link, and by December 31 none did. The days are listed oldest first. A revision is stored by its day; of two on one day the newer link is kept. This is why a stored revision stays when it is no longer listed, even if its opinion still has another one.
- **A case heard in September was not under the term that followed**, in the one example we checked. *Citizens United v. FEC* (08-205) was argued again on September 9, 2009, before the first Monday of October. The Court's list for 2009, read on 2026-12-31, has 77 arguments from October 5, 2009 to April 28, 2010, and neither that day nor that docket number. So a day before the term stays unreadable for arguments too. We did not look at the list for 2008.
- **Names differ between the lists.** *Mullin v. Al Otro Lado* among the opinions is *Noem, Sec. of Homeland v. Al Otro Lado* among the arguments. Join on the docket number.
- **Only one docket number is given** for an opinion that decides several cases. *Little v. Hecox* (24-38) was argued on its own and decided with 24-43, so nothing is listed under 24-38.
- **The summary** of an opinion is in the `title` of its link. A link without one has no summary. The page does not say who writes it.

## How a run works

A run reads all four pages before it writes. It fails, and stores nothing, if one of them cannot be fetched or recognised, if a list is missing other than at the start of a term, if the list of the term before has no opinions, or if no record of a list can be read. A list with a single opinion or argument is the exception to the last rule, because early in a term the one that cannot be read can be the only one. It also fails if what it reads does not fit what is stored: a list that goes up to a lower number than one stored, an opinion with another docket number than before, or a stored argument that is gone. The next section says which of these are taken as a correction. The number is half of an opinion's key, so a number that changed its meaning would put one case's words on another.

The source runs before `bills` and `votes`, which can work until the [deadline](architecture.md#limits-on-a-run). It compares the time once, before its first request. If the deadline has passed, it sends nothing and fails, because pages take the last succeeded run as the time when the lists were last read. That is acceptable because only `heartbeat` and `members` run before it, and `members` would have to use all 20 minutes. A backlog of bills or votes cannot cause it. Once the source has begun, it finishes its four requests.

### When the Court corrects its lists

| The list now has | The run |
| --- | --- |
| Another docket number for an opinion, with the same name and day of decision | Updates it. If the name or the day differs too, it fails |
| A stored argument under another day, with the same docket number | Updates its day |
| A stored argument under the same day, with a docket number that names more or fewer cases after the same first one | Updates its docket number |
| The link of a stored revision under another day | Updates the day of the revision |
| Another link for a revision of the same day | Updates the link |
| No longer a stored revision | Keeps it, because the Court removes the links in time |
| The link of two stored revisions under one new day | Fails, because two rows cannot become one |
| No longer a stored argument | Fails |
| Two entries that could be a stored argument | Takes the one with the same transcript. If that does not decide it, it fails |
| One entry that could be two stored arguments | Fails |
| Two entries of one case and day that differ | Leaves out both and counts both, and keeps the stored one |
| No longer a stored argument, but an entry with its docket number that could not be read | Keeps it. An entry that could be its correction waits, counted in `argumentsRejected2026`, until the other can be read or is gone |

A case can be argued twice, so a second day beside the first is a second argument.

A run that fails for one of these reasons fails every time until someone repairs the stored rows. Look at the Court's list first, and make sure that it is not simply incomplete for the moment. Then delete what the list no longer has. The next run stores what it has instead. The error names the term and the record.

```sql
-- An argument that the Court has removed or replaced.
delete from court_arguments
where term = 2026 and docket_number = '25-170' and argued_on = '2026-10-05';

-- One of two revisions that the Court now lists as one.
delete from court_opinion_revisions
where term = 2026 and r_number = 3 and revised_on = '2026-12-11';

-- An opinion that the Court has withdrawn. This deletes its revisions too.
delete from court_opinions where term = 2026 and r_number = 3;
```

If the Court gives the later opinions new numbers after it withdraws one, delete every opinion of the term from that number on (`r_number >= 3`). The next run stores them again, but revisions whose links the Court has removed are lost, so note those down first. If it leaves a gap in the numbers instead, no change to the rows helps: the check that the numbers have no gap has to be changed in `src/supreme-court/pages.ts`.

### The start of a term

When a term begins, the Court may not have its lists yet. We have not seen a first day. Until both lists are there, a run stores nothing of the new term, loads the term before as always, and names what was not there in `listsMissing`. It takes the term as a whole: if only one list is missing, the other is read and checked but not stored, and it is loaded once both are there. This holds only while no record of the new term is stored. After that, a missing list fails the run.

Nothing alerts if a list stays missing. Runs then succeed without the new term, and only `listsMissing` says so.

### Records that cannot be read

An opinion without a readable day, docket number, name, or PDF is left out and counted, and so is an argument without a readable day, name, or transcript. An argument without a docket number fails the run, because nothing else says which one it is. A day has to be inside the term, and not after today in Washington. The same holds for the day of a revision, except that it can be after the term. Links have to lead to a PDF on `https://www.supremecourt.gov/`. A summary or a citation that cannot be read costs only that field, and the stored value stays; an empty one replaces it. A summary that contains a plain quotation mark counts as unreadable, because the page would give only its first part. If the plain marks are an odd number, the end of the link is not certain either, so the whole opinion is left out. Its number is in another cell, so the numbers still have no gap and the run succeeds. An opinion whose number cannot be read fails the run. A revision whose link cannot be read costs only that revision, and any other text among the revisions counts as one that could not be read.

References to characters are read as a browser reads them: the numbers 128 to 159 are the characters of Windows-1252, and a few names, such as `&amp`, need no semicolon. A name that `src/supreme-court/html.ts` does not know, or a number that is no character, makes the field unreadable.

| Field of the summary | What it counts |
| --- | --- |
| `opinionsStored`, `revisionsStored`, `argumentsStored` | Rows written because they were new or had changed, corrected ones included, in both terms |
| `requests` | Requests sent |
| `listsMissing` | The lists of a new term that were not there, such as `opinions of 2027` |
| `opinionsListed2026`, `argumentsListed2026` | Entries of the term's list, readable or not |
| `opinionsRejected2026`, `argumentsRejected2026` | Entries left out, or waiting as described above. They may be stored from an earlier run |
| `decrees2026` | Decrees in the list of opinions |
| `summariesMalformed2026`, `citationsMalformed2026`, `revisionsMalformed2026` | Summaries, citations, and revisions that could not be read |

The fields with a year are there for each term that was loaded. `src/supreme-court/summary.ts` writes them and reads them back for [the page](courts-page.md).

The first load, on 2026-12-31, stored 76 opinions, one revision, and 79 arguments. A second run wrote nothing.

## Not loaded

Opinions relating to orders, in-chambers opinions, orders, and upcoming arguments are not loaded. The first two are lists of their own with numbers of their own, so they must not go into `court_opinions`. How the justices voted is a separate decision.

## Fixtures

`test/fixtures/supreme-court/README.md` says what each recorded page is and what was removed from it.
