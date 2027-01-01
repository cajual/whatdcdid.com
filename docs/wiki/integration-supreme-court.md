# Supreme Court

The source `supreme-court` loads the Court's opinions and its argued cases from two lists on supremecourt.gov, for the current October Term and the one before. For each opinion it also reads the entry on the decision from the [docket page](#docket-pages) of the case, which says who won and how the justices split. The site has no API that we may use and needs no key. The tables are described in the [data model](data-model.md#court_opinions-court_opinion_revisions-court_arguments).

Everything here was checked against the live site on 2026-12-31, unless it says otherwise.

## The requests

| List | Address | Term in the address |
| --- | --- | --- |
| Opinions of the Court | `https://www.supremecourt.gov/opinions/slipopinion/26` | Two digits |
| Argument transcripts | `https://www.supremecourt.gov/oral_arguments/argument_transcript/2026` | Four digits |
| Docket of a case | `https://www.supremecourt.gov/docket/docketfiles/html/public/25-459.html` | None |

A run sends four requests for the lists, two for each term, the term before first, and then at most 20 for docket pages. `robots.txt` asks for one second between requests and closes `/rss/`, `/images/`, and `/cdn/`. The client waits 1.1 seconds and refuses every address that is not one of these lists or a docket page. The docket data in JSON is said to be under `/RSS/`, which is the closed path in capitals, so we leave it alone.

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

A run reads all four lists before it writes. It fails, and stores nothing, if one of them cannot be fetched or recognised, if a list is missing other than at the start of a term, if the list of the term before has no opinions, or if no record of a list can be read. A list with a single opinion or argument is the exception to the last rule, because early in a term the one that cannot be read can be the only one. It also fails if what it reads does not fit what is stored: a list that goes up to a lower number than one stored, an opinion with another docket number than before, or a stored argument that is gone. The next section says which of these are taken as a correction. The number is half of an opinion's key, so a number that changed its meaning would put one case's words on another.

The source runs before `bills` and `votes`, which can work until the [deadline](architecture.md#limits-on-a-run). It compares the time once, before its first request. If the deadline has passed, it sends nothing and fails, because pages take the last succeeded run as the time when the lists were last read. That is acceptable because only `heartbeat` and `members` run before it, and `members` would have to use all 20 minutes. A backlog of bills or votes cannot cause it. Once the source has begun, it finishes its four requests for the lists. The docket pages come after them and stop at the deadline.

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

-- An opinion that the Court has withdrawn. This deletes its revisions, its docket entry and
-- the justices' positions too.
delete from court_opinions where term = 2026 and r_number = 3;
```

If the Court gives the later opinions new numbers after it withdraws one, delete every opinion of the term from that number on (`r_number >= 3`). The next run stores them again and the docket entries follow, 20 in a run, but revisions whose links the Court has removed are lost, so note those down first. If it leaves a gap in the numbers instead, no change to the rows helps: the check that the numbers have no gap has to be changed in `src/supreme-court/pages.ts`.

### The start of a term

When a term begins, the Court may not have its lists yet. We have not seen a first day. Until both lists are there, a run stores nothing of the new term, loads the term before as always, and names what was not there in `listsMissing`. It takes the term as a whole: if only one list is missing, the other is read and checked but not stored, and it is loaded once both are there. This holds only while no record of the new term is stored. After that, a missing list fails the run.

Nothing alerts if a list stays missing. Runs then succeed without the new term, and only `listsMissing` says so.

### Records that cannot be read

An opinion without a readable day, docket number, name, or PDF is left out and counted, and so is an argument without a readable day, name, or transcript. An argument without a docket number fails the run, because nothing else says which one it is. A day has to be inside the term, and not after today in Washington. The same holds for the day of a revision, except that it can be after the term. Links have to lead to a PDF on `https://www.supremecourt.gov/`. A summary or a citation that cannot be read costs only that field, and the stored value stays; an empty one replaces it. A summary that contains a plain quotation mark counts as unreadable, because the page would give only its first part. If the plain marks are an odd number, the end of the link is not certain either, so the whole opinion is left out. Its number is in another cell, so the numbers still have no gap and the run succeeds. An opinion whose number cannot be read fails the run. A revision whose link cannot be read costs only that revision, and any other text among the revisions counts as one that could not be read.

References to characters are read as a browser reads them: the numbers 128 to 159 are the characters of Windows-1252, and a few names, such as `&amp`, need no semicolon. A name that `src/supreme-court/html.ts` does not know, or a number that is no character, makes the field unreadable.

| Field of the summary | What it counts |
| --- | --- |
| `opinionsStored`, `revisionsStored`, `argumentsStored` | Rows written because they were new or had changed, corrected ones included, in both terms |
| `requests` | Requests sent, docket pages included |
| `listsMissing` | The lists of a new term that were not there, such as `opinions of 2027` |
| `opinionsListed2026`, `argumentsListed2026` | Entries of the term's list, readable or not |
| `opinionsRejected2026`, `argumentsRejected2026` | Entries left out, or waiting as described above. They may be stored from an earlier run |
| `decrees2026` | Decrees in the list of opinions |
| `summariesMalformed2026`, `citationsMalformed2026`, `revisionsMalformed2026` | Summaries, citations, and revisions that could not be read |

The fields with a year are there for each term that was loaded. `src/supreme-court/summary.ts` writes them and reads them back for [the page](courts-page.md).

The first load, on 2026-12-31, stored 76 opinions, one revision, and 79 arguments. A second run wrote nothing.

## Docket pages

Ryan asked on 2026-12-31 that each opinion show who won, the split, and who voted which way. The lists have none of this. The docket page of the case has it in the entry of the day of the decision:

> Judgment REVERSED and case REMANDED. Gorsuch, J., delivered the opinion for a unanimous Court. Barrett, J., filed a concurring opinion.

The PDF of the opinion has the same sentence, but the text taken out of the edited PDFs loses letters. Oyez and the Supreme Court Database have complete votes, but their licences forbid commercial use and neither is an official record.

`src/supreme-court/docket.ts` reads the page, `src/supreme-court/judgment.ts` reads the entry, and `src/ingest/sources/supreme-court-judgments.ts` decides what to fetch and stores it.

### What is stored

Only the one entry is stored, in the Court's words, with each run of white space as one space and without the links to documents after it. The page also has the names, addresses, and telephone numbers of the lawyers. We never store those, and the fixtures do not have them.

An opinion that decides several cases has the docket number of the first one in the list, so **everything we read is about the first case as printed**. If its entry names another case with another result, the result is `mixed`. If it gives every case the same result, and sends all of them back or none, that is the result, and no winner is named: the side that brought one case can be the side brought to the Court in the next. No such entry had been seen by 2027-01-01. If the other case is only marked "VIDED", its result is not known from this entry. On 2026-12-31 we looked at the four such cases (24-38, 24-110, 24-860, and 25-1084), and each had the same result as the first. `namesOtherCases` in `src/supreme-court/judgment.ts` says from the stored entry whether it points to another case. **When it is true, a page must name the docket number beside the result**, because the result is that case's and not necessarily the others'.

The address has the number in lower case for an application, such as `26a560`. An original case such as "141, Orig." is at `22o141`. No opinion has needed that one yet.

### When a page is read

A run reads the docket page of an opinion when:

- there is no entry stored for it
- its row in `court_opinions` changed, in this run or after the entry was fetched. The stored entry is also read again at once, without waiting for the page: if the list now has another author, the positions are removed in the same run
- its day or docket number is no longer the one that the stored entry belongs to. The entry and the positions are then deleted at once, because they may be another case's

A run sends at most 20 of these requests, for the newest opinions first. Those that gave no entry in an earlier run come last, so that they cannot hold up the others, and [wait longer each time](#when-to-ask-again).

**A change that the Court makes only to the docket entry is not noticed.** In practice the row of an opinion changes when its link or citation does, as when the edited version replaces the first one, and that leads to another read. To read an entry again by hand, delete its row from `court_judgments`.

When a second request fails or finds no entry, the stored entry stays, and the page is asked for again like any other that failed.

A change of the rules needs no request. Raise `JUDGMENT_RULES_VERSION`, and the next run reads every stored entry again, those of earlier terms too. It does so first (`readStoredAgain`), before it asks the Court for anything and in a transaction of its own, because the pages show only what the current rules read: a run that then fails on the lists still leaves them with results. So does going back to an older version. There is one limit: whether the docket calls the parties petitioner or appellant is on the page and not in the entry. It is known only from an earlier `prevailing_party`. If that is null, as for every vacated judgment, and newer rules give a result with a winner, the party stays null and is counted in `partyUnread`, until the row is deleted and read anew.

### What can go wrong with a page

None of these fails the run by itself. Each one is counted, and `judgmentsUnresolved` names the opinion with the reason.

- The page is missing (404).
- The page arrives, but the day has no entry with an opinion or a judgment.
- More than one entry of the day has an opinion or a judgment, in any wording. One of them alone could be wrong about the case, so none is stored.
- The page cannot be used: another error status, a page over 1 MB, a title of another case, a page that was cut off, an entry of a form that we do not know, or a docket number that gives no address.

Two things stop the docket pages for this run. The rules for the four lists are unchanged.

- Five temporary failures (an error of the server, or no answer) with no page between them.
- Three answers in a row of 401, 403, or 429, which say that the site does not want our requests. Any other answer starts the count again.

Either way the run can still send [one more request](#when-the-docket-pages-fail-a-run), to find out whether the site works.

### When to ask again

Some pages never give an entry. Without a limit every run, one each half hour, would ask for them again. So each opinion has a count of its failures in a row, and waits longer after each one:

| Failures in a row | Asked again |
| --- | --- |
| 1 | In the next run |
| 2 | After 3 hours |
| 3 | After a day |
| 4 and more | After 7 days |

Every failure to get or read the page counts, whatever the reason. After a temporary one the wait is that of the row above, so a page that always answers with 500 is asked for in the next two runs and waits from its third failure on. The first steps are short because the entry may be put on the docket later than the opinion on the list. We have not measured how much later.

**A refusal (401, 403, or 429) does not count.** It is about us and not about the opinion, so the count stays as it was and the page is due in the next run. When the Court corrects the opinion in its list, the count starts again.

The counts are in `judgmentsUnresolved` in the run's summary, one line for each opinion: `2026-3: 404; 2; 2027-01-01T15:00:00.000Z` is the second failure in a row, not to be asked for before that time. A run that is rolled back writes no summary, so the one before it holds. The list has at most 200 lines, and two terms have about 150 opinions. If there are more, those with the earliest times are left out and counted in `judgmentsUnresolvedDropped`, and the next run asks for them as if they had not failed. To ask for a page at once, remove its line from the summary of the newest run that has the list.

### When the docket pages fail a run

The waits would also hide a docket that no longer works for us, because each run would ask for less. So every run that asks for docket pages also finds out whether the site works:

1. It does if at least one page was one that we know as the docket page of its case, with an entry or not.
2. If none was, the run asks for one more: the page of the newest opinion whose entry is stored and not due itself. That page could be read before. If it can be read now, the site works and the other pages are at fault. Nothing of it is stored. It is one of the 20 requests, and `docketKnownPage` has what came of it.
3. If that one fails too, for any reason, the run is a failed docket run.

**The third failed docket run in a row fails the run.** This notices a site that refuses us, pages that have moved, and a new layout. The run keeps what it wrote and is recorded as failed, so "last updated" on the pages that use this source stops moving, although the lists themselves are current.

Some runs are not judged and leave the count as it is: one that asked for no docket page because all of them wait, one without a stored entry to compare with, and one whose time ran out before step 2.

Once runs fail, every run fails until one finds that the site works, or until no opinion is without its entry. In the second case nothing is missing, so the count ends. A run in which all the pages wait fails too, because its success would hide the fault. While runs fail, no opinion waits longer than a day, so the source mends itself within a day after the site works again.

What this does not notice, or gets wrong:

- **While no opinion is due, nothing is asked**, so a site that stops working in the summer is noticed only after the next opinion.
- **The known page can go bad itself.** If it does, and every page that is due is at fault too, runs fail although the site works. This ends when any docket page can be read.
- **A page that we know but whose entries changed their wording** shows that the site works. The opinions are then counted in `judgmentsMissing`, and nothing alerts on them.

### The result

The whole judgment has to be in wording that the rules know, from the start of the entry to the sentence on the opinion, and no word about a result may come after it. If the judgment names a case, as in "Judgment in No. 25-250 is AFFIRMED", at least one part of it has to be about the opinion's first docket number or name none. Anything else gives null, and then nobody is placed either.

| Column | Value |
| --- | --- |
| `result` | `affirmed`, `reversed`, or `vacated` if that holds for the whole case; `dismissed` for a writ "DISMISSED as improvidently granted"; `mixed` if the entry says "in part", or gives judgments in more than one case that differ in the result or in whether the case is sent back |
| `is_remanded` | Whether the entry says "case REMANDED". With a `mixed` result it can hold for only one of the cases |
| `prevailing_party` | `petitioner` for reversed, `respondent` for affirmed. In an appeal, such as *Louisiana v. Callais* (24-109), `appellant` and `appellee`, as the docket calls them |

`prevailing_party` is null for a vacated judgment. That one is set aside and the question goes back to the court below, which need not favour the side that asked for the review. It is also null for a mixed result, a dismissal, an application, and a case in which the docket calls the first side something else, as in original cases. The same holds if the case goes back "with instructions to dismiss for lack of jurisdiction", because the side that asked for the review can then lose its case. In *Learning Resources v. Trump* (24-1287) the petitioners had brought the suit that was to be dismissed.

An application, whose docket number has an `A`, asks for an order such as a stay. There is no judgment, so it never has a result, and the site must not say that anyone won.

### Where the justices stood

`court_justice_positions` has rows for an opinion only if the entry places every justice who was on the Court that day. `src/supreme-court/justices.ts` has the day on which each one took the oath, and the last day of one who has left.

| `position` | In the entry |
| --- | --- |
| `majority` | Wrote the opinion of the Court or joined it in full, or the opinion is "for a unanimous Court" |
| `concurred-in-judgment` | Wrote or joined an opinion "concurring in the judgment" |
| `in-part` | Joined the opinion of the Court only in part, or wrote or joined an opinion that concurs only in part: "concurring in part and dissenting in part", "concurring in part and concurring in the judgment", "concurring in the judgment in part and dissenting in part", or "concurring in the judgment and dissenting in part" |
| `dissented` | Wrote a dissenting opinion or joined one in full |
| `did-not-take-part` | "took no part in the decision of the case" |

`majority_count` is the justices who voted for the judgment: those who joined the opinion of the Court and those who concurred in the judgment. It is not the number who joined the opinion, so a page must not print "a majority of 7" from it. Pages take both counts from `judgmentVotes`, which calls them `forJudgment` and `against`. `dissent_count` is the number of `dissented`. Both are null if nobody was placed, and also if any justice is `in-part`, because the split is then not a simple one. Justices who took no part are in neither count, so the two can add up to eight.

There are no rows when:

- the opinion is unsigned. Its entry names only those who wrote or disagreed, and silence is not a vote
- the case is an application. *Trump v. Cook* (25A312) is the only signed one so far. Its entry names all nine justices, but an earlier, looser parser put five of them on the wrong side
- the judgment was not recognised
- the opinion is "for a unanimous Court" and was decided after the day on which the roster was last checked (below)
- those who dissented are not fewer than those for the judgment and those in part together, because such an opinion would not be the Court's
- a name is not that of a justice, or the author is not the one in the list of opinions
- a justice is not placed. This includes one who only joined part of a dissent, as in *Watson v. Republican National Committee* (24-1260): the entry does not say what they thought of the rest
- a justice is placed twice, such as one who joined the opinion of the Court in full and also part of an opinion that concurs only in part
- the opinion of the Court is given "with respect to" or "except as to" some parts
- any other sentence or clause is not one that the rules know. "In which all other Members joined" is one, because no entry of these two terms has it

### Checking the roster

"A unanimous Court" names nobody, so the rules fill in the justices from the roster in `src/supreme-court/justices.ts`. If someone had left and the roster did not say so, they would be given a vote. `ROSTER_CHECKED_THROUGH` is the last day for which the roster was compared with the Court. A unanimous opinion decided after it gets no positions and is counted in `rosterNotChecked`. An entry that names every justice is not affected.

The day is 2026-12-09, that of *Salazar v. Paramount Global* (25-459), the newest decision among the recorded entries. **So the next unanimous opinion places nobody until someone confirms the roster:**

1. Compare it with the Court's [list of its members](https://www.supremecourt.gov/about/members_text.aspx). Give a justice who has left an `until`, and add a new one with the day of the oath.
2. Move `ROSTER_CHECKED_THROUGH` to the day of the check.
3. Raise `JUDGMENT_RULES_VERSION`, so that the stored entries are read again. `justices.test.ts` has a hash of the roster and the day for each version, and fails if one changes without the other.

### Counts

| Field of the summary | What it counts |
| --- | --- |
| `docketRequests` | Requests for docket pages |
| `judgmentsListed` | Stored opinions of the two terms. Each should have an entry |
| `judgmentsStored` | Entries written in this run, those read a second time included |
| `judgmentsReadAgain` | Stored entries read again without their page, because the rules or the opinion changed |
| `judgmentsRemoved` | Entries deleted because the opinion's day or docket number changed |
| `judgmentsMissing`, `judgmentsSeveralEntries`, `judgmentsNotFound`, `judgmentsFailed` | Pages without an entry, pages with more than one, pages that do not exist, and pages that could not be used, in this run |
| `docketFailedRuns` | [Failed docket runs](#when-the-docket-pages-fail-a-run) since the site last worked. From 3 on the run fails |
| `docketKnownPage` | What came of the page of a stored entry: null if it was not needed, `read`, `none stored`, `deadline` if there was no time for it, or the reason it failed, such as `404`, `no response`, `invalid` (over 1 MB), or `unreadable page` |
| `judgmentsPending` | Opinions whose page is due and was not asked for in this run |
| `judgmentsWaiting` | Opinions whose page failed before and is not due yet |
| `judgmentsStoppedBy` | Why the requests ended early: `budget`, `deadline`, `failures`, or `refusals` |
| `judgmentsUnresolved` | Each opinion that gave no entry when last tried, with the reason, the failures in a row, and the time before which it is not asked for |
| `judgmentsUnresolvedDropped` | Opinions left out of that list because it was full |
| `positionsPlaced`, `positionsRefused` | Opinions with an entry, with and without rows for the justices |
| `judgmentsOnApplications` | Entries on applications, which have no result |
| `resultUnread` | Other entries whose result could not be read |
| `partyUnread` | Entries that are affirmed or reversed without a `prevailing_party` |
| `rosterNotChecked` | Unanimous opinions decided after the roster was last checked |
| `signedRefused` | Signed opinions with an entry and without rows for the justices |
| `signedRefusals` | The newest 20 of those, each with a code for the reason, such as `partial-join` or `unrecognised-sentence` (`RefusalCode` in `src/supreme-court/judgment.ts` has all of them). The summary never quotes the entry: `readJudgment` gives the words that were refused. Unsigned opinions are left out, because they never have rows, so a new wording or an unknown name shows here |

The rows from `positionsPlaced` on count everything stored for the two terms, not only what this run wrote. So a run that had nothing to do still says what is not known.

The first load on 2026-12-31 took four runs. All 76 opinions got an entry. The 66 that are not on applications all have a result: 32 reversed, 18 affirmed, 11 vacated, 4 mixed, and 1 dismissed. The 50 that were reversed or affirmed have a `prevailing_party`. Of the 57 signed opinions, 49 have all nine justices placed, 44 of them with counts. The rules were written with these 76 entries at hand, so this says nothing about how many of the next ones they will read.

## Not loaded

Opinions relating to orders, in-chambers opinions, orders, and upcoming arguments are not loaded. The first two are lists of their own with numbers of their own, so they must not go into `court_opinions`.

## Fixtures

`test/fixtures/supreme-court/README.md` says what each recorded page is and what was removed from it.
