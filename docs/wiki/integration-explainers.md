# Explainers written by a model

The source `explainers` has a model explain each opinion of the Supreme Court in plain language, through the Claude API, and stores the result in the table [`explainers`](data-model.md#explainers). Ryan decided this on 2026-12-31: a reader should learn what an opinion means for them, and which rule it sets, without waiting for someone to write it by hand.

**No real request has been sent yet**, because no key was available when this was built on 2026-12-31. The tests use the real SDK with made-up answers. [The courts page](courts-page.md#the-card-of-an-opinion) shows every stored text that is [up to date](#when-a-text-is-shown), since 2027-01-01, so a text is public as soon as a run has stored it. Run the source with a key for a few opinions on a local database first, and read each text against its opinion. Look first at the question under [Most of the files are encrypted](#most-of-the-files-are-encrypted).

## An exception, and its limits

All other text that the site writes about a record comes from [fixed templates](page-words.md), which can say only what a field of the record says. An opinion has no such fields for what it means, so this text is the one exception. These limits go with it:

- `src/components/Explainer.astro` always shows the label that an AI model wrote the text and that it can be wrong, with the model, the time, and a link to the opinion. The label and the first sentence are always open, and the rest opens with "Read the whole summary". Show the text only through this component.
- The instructions in `src/explainers/prompt.ts` allow only what the supplied documents say. They forbid judgement, politics, predictions, and saying who won. The docket's own line says what happened to the judgment.
- Nobody reads a text before it is published.

A reader can rely on the label, the link, and the shape of the text. That a sentence is true to the opinion is the model's work, and no code checks it. Nor does code check the names under `overruled` or the words in `termsExplained` against the PDF.

## What is sent

One request for each opinion holds our instructions, the Court's PDF, and the case name, docket number, date, and summary from the Court's list. The docket's entry on the judgment is left out on purpose. It can arrive after the explainer was written, and each opinion would then be paid for twice. The page can show it beside the explainer. All of what is sent is published by the Court. Nothing about readers is sent, and the site has nothing of that kind to send.

The PDF comes from the address stored with the opinion. `src/explainers/opinion-pdf.ts` accepts only a PDF under `https://www.supremecourt.gov/opinions/`, follows no redirect, waits 1.1 seconds before each request, and stops reading at 25 MB. A PDF is never shortened. One with too many pages is not sent, because the number of pages decides what a request costs. A file is too large if any of these is true:

- **More than 120 pages are counted.** The loader counts the page objects that it can read in the file. The Court's files leave them uncompressed, and the count was the file's own number of pages in all 76 opinions on 2026-12-31. Another file could compress some of them, which makes the count too low, or keep old copies of changed pages, which makes it too high.
- **It has more than 1,250,000 bytes**, whatever the count says. The API allows 32 MB and 600 pages in a request, which is far more than we want to pay for, so this limit comes from the Court's files. The largest one with up to 120 pages had 1,208,669 bytes.
- **It has more than 600,000 bytes and more than 60,000 for each page counted.** Then pages are missing from the count. The Court's files had between 5,223 and 50,292 bytes a page. A file of up to 600,000 bytes has at most about 115 pages at the lowest of these, so its count does not matter.

These figures are from the 76 files of 2026-12-31. A file can still have up to about 240 pages if its count is too low but not so low that the last rule notices. An opinion with much artwork could be over the limit of bytes with few pages, and would get no explainer.

Two of the 76 opinions have more than 120 pages and get no explainer: R-66 of 2025, with 192 and 1,549,488 bytes, and R-12 of 2025, with 164 and 856,735 bytes. The limits on bytes exclude no other.

The model is `claude-opus-5-6`. It is available only to an account with 30-day data retention, so Anthropic keeps the requests and the answers for that time. With a shorter setting every request is answered with a 400, which [fails the run](#when-a-run-fails).

The API can have a second model answer when the first one refuses. That needs the SDK's beta client, so it is left out. A refusal is counted instead.

### Most of the files are encrypted

On 2026-12-31, 75 of the 76 stored opinions were preliminary prints. We looked at two of them: they open without a password, but are encrypted to forbid changes. The other 73 carry the same encryption entry. The API's documentation asks for PDFs without "passwords/encryption". Whether it accepts these files is not known. If it does not, each one is answered with a 400. The first run then [fails](#when-a-run-fails), and no explainer is written.

The fallback to build then is to send the text of the opinion in place of the PDF. The files allow their text to be copied, so a library can extract it. That needs a new dependency and a check that footnotes, page headings, and separate opinions stay apart in the text. It has not been built.

## Turning it on

The source does nothing unless two variables are set where the ingest runs: `EXPLAINERS=on` and `ANTHROPIC_API_KEY`. In production, set both on the `ingest` service with `railway variable set`. The next scheduled run then starts to write. To turn it off, remove `EXPLAINERS` or set it to anything else. The explainers already stored stay, and each is shown until its opinion changes.

The key alone is not enough, because a shell often has one for another tool, and a local run would then spend money. Without `EXPLAINERS=on` the key is not even read.

The SDK also reads other variables that a shell can have for another tool, such as `ANTHROPIC_BASE_URL`, which would send the key and the PDFs to another host. The client in `src/explainers/model.ts` sets each of these options itself. `ANTHROPIC_CUSTOM_HEADERS` has no such option, so the source is skipped while that variable is set. When the SDK is upgraded, check whether it reads any new ones.

**The limit of 30 requests a day is for each database.** It is counted from `ingest_runs`, so a local database and production can each send 30. Turn the source on in one place only.

## How a run works

An opinion is a candidate if it has no explainer, if its explainer was written with another version of the instructions, or if what the database has on it changed. The newest decision comes first. A run tries at most five. It also stops nine minutes before the [deadline](architecture.md#limits-on-a-run), after three failures in a row, and when 30 requests were sent in the last 24 hours. In all these cases it succeeds, and `waiting` says how many are left. It runs before `bills` and `votes`, which can use all the time.

Each explainer is stored as soon as its answer arrives, in a statement of its own outside the [run's transaction](architecture.md#fetch-first-write-last). A run that is killed therefore loses at most the answer it was waiting for. It also forgets which opinions failed in it, because it leaves no summary, so those are sent once more.

The answer is streamed, because a connection on which nothing arrives for minutes can be dropped. A request is given up after eight minutes, or when nothing arrives for five. The SDK expects an answer of 16,000 tokens to take at most 7.5 minutes. Only an answer that had begun, or a request that had the whole eight minutes, counts as `timedOut`.

An opinion is started only if nine minutes are left before the deadline: eight for the request and one for the download. If the download takes longer, the request gets only the time that is left. So the source ends by the deadline, and starts nothing once 11 of the 20 minutes are over.

The requests of the last 24 hours are added up from the summaries of this source's runs in `ingest_runs`. A run that crashed or was killed left no summary and may have sent its five, so it counts as five. Requests that failed count too, so an outage of the API of about five hours uses up the day. So does a bad key or an empty credit balance after 30 runs, and the runs after that succeed with `daily cap`. Deleting rows from `ingest_runs` weakens the limit, and also makes the source forget what failed.

`source_hash` holds two hashes with a full stop between them. The first is of what the model was given: the facts and the bytes of the PDF. The second is of what the database has: the facts, the PDF's address, and the day and the link of each revision. With only the first, every run would have to download every PDF to find out whether it changed. When the second differs, the run downloads the PDF, and if the first is still the same it stores the new second hash and sends nothing to the API. **A PDF that the Court replaces under the same address, without listing a revision, is not noticed.**

The answer has to match `explainerSchema` in `src/lib/explainers.ts`. The API holds the model to the shape, and the loader checks the lengths and the counts. An answer that breaks them is discarded and not shortened.

### When a text is shown

The page shows an explainer only if it was written with the current `EXPLAINER_PROMPT_VERSION` and the second part of its `source_hash` is that of the opinion as it is stored now. Any other text can be wrong under the case where it would stand: the Court may have revised the opinion, or another case may have got the number. Nothing stands in its place, and the row stays stored until a run writes it again. The loader finds its candidates with the same function, `isCurrent` in `src/explainers/record.ts`, so what the page hides is exactly what the loader would write again. The query of the page is in `src/queries/explainers.ts`.

This hides some texts that are still right. If only the PDF's address or a fact such as the Court's summary changed, the text is hidden until a run has looked at the opinion again. If the source is off, or the new document is held back, it stays hidden. We accept that, because the page cannot tell such a change from one of substance. It also cannot see a PDF that was replaced under the same address without a listed revision, which the loader does not notice either.

### What happens after a failure

| Reason | Counts against the opinion | Tried again | What frees it |
| --- | --- | --- | --- |
| `pdfUnavailable`: the Court's site gave no answer, a 429, or a server error | No | In the next run, after those that have not failed | Nothing needed |
| `unavailable`: no connection to the API, an answer that broke off, a 408, 409, 429, or server error, or a request cut short by the run's deadline | No | In the next run, after those that have not failed | Nothing needed |
| `pdfFailed`: the PDF is not there, is not a PDF, or has an address that is not allowed | No | After a day | The day, or a change in the record |
| `unexpected`: a fault in our code, or an explainer that could not be stored. The run fails | No | After a day | The day, or a change in the record |
| `timedOut`, `cutOff`, `schemaFailed`, `invalid`, the first time | Once. Another try can end differently | In the next run, after those that have not failed | Nothing needed |
| One of these four again with the same PDF and facts. The reason then ends in `Twice` | Yes | No | Another PDF or other facts |
| `refused`, `tooLarge`, or `rejected` with a [code that names the document](#rejected-documents) | Yes | No | Another PDF or other facts |
| `rejected` with `inferred`: a second [400 without a code](#a-400-without-a-code), and the API gave a clear answer about another opinion | Yes | No | Another PDF or other facts |
| `rejected` with `suspected`: the same, but the API then refused the next opinion too | Yes, until the account is known to be fine | No | Any clear answer of the API about any opinion, another PDF, or other facts |
| None: the run stopped at the opinion because the API refused the account or the request, because it was the second of two rejected documents, or because its download used up the time | No | In the next run, in its usual place | Nothing needed |

A new version of the instructions frees every opinion. The record is what the database has on the opinion. If it changes, the PDF is downloaded again, and an opinion that is held back stays so if the PDF and the facts are the same.

The opinions that are held back would fail again and cost as much. The table has no column for failures, so the summary of a run carries them to the next, in `failures`. Each entry has the version and the start of both hashes, so a new address for the same file costs a download and no request. An entry also keeps the last reason that was about the document itself, with the hash it was about. A failure that does not count against the opinion does not replace those, so the same document is not paid for again afterwards.

**To try such an opinion again, raise `EXPLAINER_PROMPT_VERSION`.** That writes every explainer again.

### When a run fails

- The API refuses the account or the request: a bad key, no credit, no access to the model, or a 400 that is [not about the document](#rejected-documents). The run stops, because every later request would fail too, and the opinion does not count as failed.
- The first two requests of the run are both answered with a rejected document. Two bad documents in a row are less likely than a fault in the account or in what we send. The run stops with `rejections`. Only the first of the two counts as failed, so the next run tries the second again. If every document is rejected, each run therefore fails and holds back one more opinion.
- Our own code has a fault, or an explainer cannot be stored. Both are counted in `unexpected`, and the run stops.

In all these cases the explainers already written in the run are kept, because they have been paid for. The SDK's log is off, because at its most detailed level it prints whole requests.

### Rejected documents

The API answers with a 400 both when it cannot use a document and when something is wrong with the account or the request. The loader tells them apart by the error's code (`error.details.error_code`) and never by its words. Only two codes count as `rejected`:

- `media_processing_failed`: a document "is corrupt, is not the kind of file that the block takes, or cannot be rendered", in the words of the SDK's types.
- `document_text_limit_exceeded`: the PDFs in the request hold too much text.

A request has one document, so it is the one that the code is about. The run goes on with the others, and `firstRejection` gives the status, type, and code. The API's words are only in the error of a run that fails. Every other 400 fails the run, and [what happens next](#a-400-without-a-code) depends on the run after it. This is what the documentation said on 2026-12-31:

| Cause | Answer | Source |
| --- | --- | --- |
| A limit on spending that we set ourselves | 400 `invalid_request_error`, and the message starts with `You have reached your specified API usage limits` | [Rate limits](https://platform.claude.com/docs/en/api/rate-limits#setting-your-own-spend-limit) |
| Data retention that is too short | 400 `invalid_request_error` | [Errors](https://platform.claude.com/docs/en/api/errors#data-retention-required) |
| "An issue with your billing or payment information" | 402 `billing_error` | [Errors](https://platform.claude.com/docs/en/api/errors#http-errors) |
| An empty credit balance | `Your credit balance is too low to access the Anthropic API`. The page does not give the status | [API credits](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers#when-credits-run-out) |

Two things are assumptions until a real request shows them. An empty credit balance fails the run whether it comes as a 400 or a 402, unless it carries one of the two codes, which nothing suggests. And we expect an encrypted PDF that the API cannot read to have the code `media_processing_failed`. If it has no code, the next section applies.

### A 400 without a code

Such a 400 can be about the account, the request, or the document. The summary keeps where the run stopped in `stoppedAt`: the opinion, the version, and the answer's status, type, and code. If the next run that asks about this opinion gets the same answer, the opinion gets the blame, and the run goes on:

- If the API then accepts another opinion, or has accepted one before in the run, the opinion is held back as `rejected`, and `rejectedInferred` is 1.
- If the next opinion is refused too, the run fails. The first is held back, but only as `suspected`, and the second is not.
- If no other opinion gets a clear answer, for example because it is the only one that waits, nothing is held back and the run fails as before.

A fault in the account that lasts therefore holds back one more opinion in most runs. This is undone: once the API accepts any opinion, or rejects one with a code that names the document, the account is fine, and all `suspected` opinions are tried again. One that is refused again then is held back for good as `inferred`, if the API gives a clear answer about another opinion in the same run. Those are not freed by later answers. Otherwise a document that the API cannot read would be asked about again after every new opinion, and would fail a run each time.

`stoppedAt` is cleared when the API says something else about that opinion, or when the opinion is held back for another reason.

The answers 401, 402, 403, and 404 are always about the account and never hold an opinion back.

An API that is down or limits our rate does not fail a run. It shows only in `unavailable`. That includes an account that has reached its monthly limit of spending.

### The summary

| Field | What it counts |
| --- | --- |
| `skipped` | `off` if `EXPLAINERS` is not `on`, `no key` if only the key is missing, or `ANTHROPIC_CUSTOM_HEADERS is set`. Then the only other field is `waiting` |
| `candidates` | Opinions that needed an explainer when the run began |
| `written` | Explainers stored |
| `unchanged` | Candidates whose PDF and facts turned out to be the same |
| `waiting` | Candidates that still need an explainer, for any reason |
| `heldBack` | Candidates not sent because an earlier failure still stands |
| `refused` | The model declined to answer |
| `cutOff` | The answer reached the limit of 16,000 tokens |
| `schemaFailed` | The API could not make the answer fit the schema |
| `invalid` | The answer broke a length or a count, or had an address or an unprintable character |
| `tooLarge` | The PDF is over our limit of pages or the API's limit of size |
| `pdfFailed` | The PDF could not be downloaded, or its stored address is not allowed |
| `unavailable` | No answer from the API, an answer that broke off, a server error, or a rate limit |
| `timedOut` | Requests whose answer stopped arriving, or that we gave up after eight minutes. They can be billed, and their tokens are in no count |
| `rejected` | The API said that it cannot use the document, or two runs stopped at it |
| `rejectedInferred` | How many of `rejected` are of the second kind |
| `unexpected` | A fault in our code, or an explainer that could not be stored |
| `requests` | Requests to the model. The SDK's own retries are off, so this is all of them |
| `inputTokens`, `outputTokens`, `cacheReadTokens` | What the answers report, discarded ones included. Input read from the cache is only in the last |
| `stoppedBy` | `budget` (five were tried), `daily cap`, `deadline` (too little time for one more), `failures`, `account` (or a fault in the request), `rejections`, `error` (counted in `unexpected`), or null |
| `stoppedAt` | The opinion at which this run or an earlier one stopped with a [400 without a code](#a-400-without-a-code), and the answer without its words, or null |
| `firstRejection` | The first rejected opinion of the run, with the answer's status, type, and code, or null |
| `failures` | Each candidate's last failure: its key, the reason, the time, the version, the start of the record's hash, and the hash and the reason of the last document that was turned down |

## What it costs

The price of `claude-opus-5-6` on 2026-12-31 was $4 for a million input tokens and $20 for a million output tokens. The API's documentation gives 1,500 to 3,000 tokens for the text of a page and at most 1,568 for its image. We have not measured a real opinion, so every figure here is an estimate from the page counts of the stored opinions. The input figures leave out the output, which is at most $0.32 for each request.

| | Pages | Input |
| --- | --- | --- |
| Middle opinion | 28 | $0.34 to $0.51 |
| Longest that is sent | 120 | $1.47 to $2.19 |
| The 74 opinions of up to 120 pages | 2,418 | $30 to $44 |

An opinion costs one request, or two if the first failed in a way that can be chance, unless its PDF or its facts change. The edited version that replaces the first one is such a change, so most opinions are paid for twice in the end.

**The most that a day can cost is about $76**: 30 requests of 120 pages with the longest answer, at $2.52 each. A run can cost at most about $13. If a page held far more text than the documentation says, or a file had many more pages than were counted, a request could fill the model's context of a million tokens and cost $4.32, which would make $130 a day. An ordinary day without a backlog costs what its new opinions cost. The first load of the 74 takes three days.

The limits are on requests, pages, and bytes, and not on dollars. A monthly limit on the workspace in the Claude Console is still worth setting.

## Writing them again

Raise `EXPLAINER_PROMPT_VERSION` in `src/lib/explainers.ts`. Every explainer is then written again, five in a run, at the cost of a first load. Until then [the page hides the old ones](#when-a-text-is-shown), so for about three days after a change of the version most opinions of a full term have no explainer. `src/explainers/prompt.test.ts` fails if the instructions or the schema change without a new version. A page leaves out a stored text that no longer fits the schema.

To have one written again, delete its row: `delete from explainers where subject_key = '2026-3';`. The key has no foreign key behind it, so the row of an opinion that was deleted to [repair the Court's numbers](integration-supreme-court.md#when-the-court-corrects-its-lists) stays. An opinion that later gets the same number does not show that text, because [the record differs](#when-a-text-is-shown), and its own replaces the row.

## Instructions hidden in a document

A PDF could hold text that tries to direct the model. The instructions say to treat everything in it as material. The model has no tools, and its answer can only fill the fields of the schema, without web addresses. The page shows the fields as plain text. What is left is that a document could still make the model write something false in those fields. The documents come only from the Court's own site, so we accept this.
