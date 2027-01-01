# Federal Register

The source `presidential-documents` loads what the president has signed from the Federal Register, the government's daily journal of official documents. Its API needs no key. What the page does with the documents is in [The president's page](president-page.md), and the table is described in the [data model](data-model.md#presidential_documents).

Everything here was checked against the live API on 2026-12-31.

## The request

`documentsUrl` in `src/federal-register/schemas.ts` builds the one address we use, `https://www.federalregister.gov/api/v1/documents.json`. It asks for presidential documents (`conditions[type][]=PRESDOCU`) published on or after `TERM_START`, the day the current presidential term began. That constant must move at the next inauguration, on January 20, 2029.

- A page can have up to 2,000 documents; 2,001 is answered with a 400. We ask for 2,000. The term so far had 693, which is one request and 0.4 MB, so all four years should fit.
- `next_page_url` is present only when there is another page. An empty answer has `count: 0` and no `results`.
- A field name that does not exist is a 400. `presidential_document_type` can be used as a condition but not as a field; the kind is in `subtype`.

`src/federal-register/client.ts` refuses any address outside the API, follows no redirect, gives up after 20 seconds, and stops reading at 10 MB. It does not retry, because the next scheduled run does.

## What the documents do that you might not expect

- **Some are the previous president's.** Three documents published after the inauguration were signed by Joseph R. Biden Jr. on January 17 and 19, 2025. They are stored, so a page that counts the current president's documents has to leave them out.
- **A correction is a document of its own.** Executive Order 14388 was printed again as `R1-2026-03829`, with the same title, number, and signing date, and `correction_of` names the first one. We do not store such a document, because it would count one order twice. The first version's notes mention the reprint. The field is null, or the address of the document corrected as text. A value of any other shape rejects the document, so a change in the field cannot mark every document as a correction unnoticed.
- **The signing date can be missing.** One memorandum of the 693 (`2026-25681`) has none.
- **A signing date can be wrong.** None was later than the publication date on 2026-12-31, but the schema treats such a date as malformed. A mistake of one year would otherwise put a document in a month to come.
- **A publication date can be wrong too.** A document published more than a day after the run's start is rejected, because the date is required and a wrong one could put the document in a month to come. The day of room is for the next issue and for time zones.
- **A missing value can be null or an empty text.** `disposition_notes` was null on most documents without notes and `""` on one, Executive Order 14299. The first live run rejected that order. The schema now reads both as no value in every field that a document can lack. Notes have line breaks and some are very long.
- **The PDF is on another site.** Every `html_url` is on `https://www.federalregister.gov/` and every `pdf_url` on `https://www.govinfo.gov/`, the site of the Government Publishing Office. The pages link to both, so the schema accepts no other address. A document whose page is elsewhere is rejected, and a PDF that is elsewhere counts as a malformed field. No other address is stored.
- **Publication comes later.** The middle value was 5 days after the signing. Nine in ten were published within 9 days, and the longest gap was 48.

The subtypes were Executive Order, Proclamation, Memorandum, Determination, Notice, Presidential Order, and Other. A subtype we do not know is stored as `other` and counted in the summary.

## How a run works

A run fetches the whole list, then writes the documents that are new or changed. `fetched_at` moves only for those. A document that is no longer listed stays.

The run compares the number of different document numbers in the list, readable documents or not, with the `count` that its last page gives, and fails if there are fewer. A document on two pages counts once, because it could otherwise hide one that is missing. If any entry has no number we can read, the run fails, because nothing else tells whether another page has the same document. The check relies on `count` being right, so it cannot find a document that the Federal Register leaves out of both.

The run fails, and writes nothing, if the list is empty, has fewer different documents than its own `count`, has more than 20 pages, has an entry without a readable number, holds only corrections, has no document we can read, or is still incomplete at the [deadline](architecture.md#limits-on-a-run). A run that succeeds makes the pages look up to date, so a list with a gap must not succeed. Most other sources succeed when they stop at the deadline, because they keep a list of what is waiting and go on from there. This one keeps none and starts at the first page each time, so the last pages might never be loaded.

A failed run leaves the stored documents as they are, and the time of the last update stays that of the last run that succeeded.

| Field of the summary | What it counts |
| --- | --- |
| `listed` | Documents in the list, each once, also those that could not be read |
| `stored`, `unchanged` | Documents written, and those that were the same as before |
| `rejected` | Documents left out because a field that every document needs could not be read: the title, the publication date, the address, or whether it is a correction |
| `malformedFields` | Fields of stored documents that had a value we could not read. For a new document the field is stored as null, so a malformed signing date looks like a missing one, and a malformed president leaves the document out of the counts |
| `malformedSubtypes`, `malformedSigningDates`, `malformedPresidents` | How many of those fields were the kind, the signing date, or the president. Only these three can change a number on a page |
| `corrections` | Corrections and reprints, which are not stored |
| `unlisted` | Stored documents of the term that the list no longer has, or now calls a correction. They stay, and pages still count them |
| `unknownSubtypes` | Documents stored as `other` because we do not know their subtype. One without a subtype is counted too. One whose subtype could not be read is in `malformedSubtypes` instead, and one without a president is not counted here, because it counts on no page |
| `withoutPresident` | Documents that name no president, which cannot be counted for one. One whose president could not be read is in `malformedPresidents` instead |
| `requests` | Requests sent |

A `rejected` above zero means that a count of the stored documents can be too low, and an `unlisted` above zero that it can be too high. The home page and the president's page have a sentence for each count that can change a number, as long as the last successful run has it: [what the page says](president-page.md#when-the-numbers-may-be-off).

The first complete load, on 2026-12-31, stored 692 of 693 listed documents; the other was the reprint.

## When the president changes

`TERM_START` does not move by itself, and three things follow at the next change of president:

- **Until someone moves it**, a run goes on loading both presidents' documents. The pages change to the new president with the second document that president signs and the Federal Register publishes, by [the rule on the current president](president-page.md#what-counts). They then say "since the term began on" with the old date, which is wrong, so the constant has to move on that day. If a vice president takes over during a term, the date stays right, because the term is the same one.
- **After it is moved**, a run fails as long as the list is empty, which is until the first presidential document is published on or after the new date. That can be one of the president before, and the runs then succeed.
- **In between**, the pages count only documents signed since the new date. They can say that there are none yet, or show the president before if that president signed something on the last day, until the new president's documents take over by the same rule. They take over at once if the president before has no more documents in the term than the new one.

## Fixtures

`test/fixtures/federal-register/README.md` says what each recorded answer is and what was shortened.

## A value that can no longer be read

An optional field that is malformed costs the field and not the document, and is counted in `malformedFields`. For a document stored before, the run keeps the stored value of that field (`keepStoredValues`): null means "the document has none", and writing it over a value that was read correctly would make the record say less than the Federal Register did. A stored signing date later than the document's new publication date is not kept. A field that comes back empty does replace the stored value, because that is the Federal Register saying the document has none. A new document with a malformed field is stored with null there. The run reads the stored rows only when some listed document has a malformed field, so it usually costs no query.
