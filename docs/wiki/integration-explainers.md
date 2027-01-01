# Explainers written by a model

The source `explainers` has a model explain each opinion of the Supreme Court in plain language, through the Claude API, and stores the result in the table [`explainers`](data-model.md#explainers). Ryan decided this on 2026-12-31: a reader should learn what an opinion means for them, and which rule it sets, without waiting for someone to write it by hand.

**No real request has been sent yet**, because no key was available when this was built on 2026-12-31. The tests use the real SDK with made-up answers. Before the texts are shown, run the source with a key for a few opinions and read each text against its opinion. Look first at the question under [Most of the files are encrypted](#most-of-the-files-are-encrypted).

## An exception, and its limits

All other text that the site writes about a record comes from [fixed templates](page-words.md), which can say only what a field of the record says. An opinion has no such fields for what it means, so this text is the one exception. These limits go with it:

- `src/components/Explainer.astro` always shows the label that an AI model wrote the text and that it can be wrong, with the model, the time, and a link to the opinion. Show the text only through this component.
- The instructions in `src/explainers/prompt.ts` allow only what the supplied documents say. They forbid judgement, politics, predictions, and saying who won. The docket's own line says what happened to the judgment.
- Nobody reads a text before it is published.

A reader can rely on the label, the link, and the shape of the text. That a sentence is true to the opinion is the model's work, and no code checks it. Nor does code check the names under `overruled` or the words in `termsExplained` against the PDF.

## What is sent

One request for each opinion holds our instructions, the Court's PDF, and the case name, docket number, date, and summary from the Court's list. The docket's entry on the judgment is left out on purpose. It can arrive after the explainer was written, and each opinion would then be paid for twice. The page can show it beside the explainer. All of what is sent is published by the Court. Nothing about readers is sent, and the site has nothing of that kind to send.

The PDF comes from the address stored with the opinion. `src/explainers/opinion-pdf.ts` accepts only a PDF under `https://www.supremecourt.gov/opinions/`, follows no redirect, waits 1.1 seconds before each request, and stops reading at 25 MB. A PDF is never shortened. One of more than 120 pages is not sent, because the number of pages decides what a request costs. Neither is one that would make the request larger than the API's 32 MB. The pages are counted by their page objects, which the Court's files leave uncompressed. That count was the file's own number of pages in all 76 opinions on 2026-12-31. If no page can be counted, a file over 600,000 bytes counts as too large. The Court's files of 50 pages and more had at least 5,200 bytes a page, so that is at most about 115 pages.

Two of the 76 opinions have more than 120 pages and get no explainer: R-66 of 2025, with 192, and R-12 of 2025, with 164.

The model is `claude-opus-5-6`. It is available only to an account with 30-day data retention, so Anthropic keeps the requests and the answers for that time. With a shorter setting every request is answered with a 400, which looks the same as [a rejected document](#rejected-documents).

The API can have a second model answer when the first one refuses. That needs the SDK's beta client, and `messages.parse` on the normal client does not accept it, so it is left out. A refusal is counted instead.

### Most of the files are encrypted

On 2026-12-31, 75 of the 76 stored opinions were preliminary prints. We looked at two of them: they open without a password, but are encrypted to forbid changes. The other 73 carry the same encryption entry. The API's documentation asks for PDFs without "passwords/encryption". Whether it accepts these files is not known. If it does not, each one is answered with a 400 and counted in `rejected`, and no explainer is written.

The fallback to build then is to send the text of the opinion in place of the PDF. The files allow their text to be copied, so a library can extract it. That needs a new dependency and a check that footnotes, page headings, and separate opinions stay apart in the text. It has not been built.

## How a run works

An opinion is a candidate if it has no explainer, if its explainer was written with another version of the instructions, or if what the database has on it changed. The newest decision comes first. A run tries at most five. It also stops at the [deadline](architecture.md#limits-on-a-run), after three failures in a row, and when 30 requests were sent in the last 24 hours. In all these cases it succeeds, and `waiting` says how many are left. It runs before `bills` and `votes`, which can use all the time.

The requests of the last 24 hours are added up from the summaries of this source's runs in `ingest_runs`. A run that crashed or was killed left no summary and may have sent its five, so it counts as five. Requests that failed count too, so an outage of the API of about five hours uses up the day. So does a bad key after 30 runs, and the runs after that succeed with `daily cap`. Deleting rows from `ingest_runs` weakens the limit, and also makes the source forget what failed.

`source_hash` holds two hashes with a full stop between them. The first is of what the model was given: the facts and the bytes of the PDF. The second is of what the database has: the facts, the PDF's address, and the day of the last revision. With only the first, every run would have to download every PDF to find out whether it changed. When the second differs, the run downloads the PDF, and if the first is still the same it stores the new second hash and sends nothing to the API. **A PDF that the Court replaces under the same address, without listing a revision, is not noticed.**

The answer has to match `explainerSchema` in `src/lib/explainers.ts`. The API holds the model to the shape, and the loader checks the lengths and the counts. An answer that breaks them is discarded and not shortened.

What happens after a failure depends on its kind:

| Failure | Tried again |
| --- | --- |
| `unavailable`, or a PDF that the Court's site could not deliver for the moment | In the next run, after all others |
| A PDF that is not there or is not a PDF, or a fault in our code | After a day |
| `refused`, `cutOff`, `schemaFailed`, `invalid`, `tooLarge`, `rejected` | Only when the PDF or the facts change, or the version of the instructions is raised |

The last kind would fail again and cost as much. The table has no column for failures, so the summary of a run carries them to the next, in `failures`. Each entry has the version and the start of both hashes, so a new address for the same file costs a download and no request.

**To try such an opinion again, raise `EXPLAINER_PROMPT_VERSION`.** That writes every explainer again.

### When a run fails

- The API refuses the account (401, 402, 403, or 404): a bad key, no credit, or no access to the model. The run stops, because every later request would fail too, and the opinion does not count as failed.
- Our own code has a fault, counted in `unexpected`. The run stops.

In both cases the explainers already written in the run are kept, because they have been paid for. The SDK's log is off, because at its most detailed level it prints whole requests.

### Rejected documents

A 400 does not fail the run, because it can be about one document. The run goes on with the others, and `firstRejection` gives the API's words. **A setting of the account can cause a 400 too**, such as too short a data retention, and then every opinion is rejected and the runs still succeed. Read `firstRejection` after the first runs with a new key. Once the cause is gone, the rejected opinions are tried again only after the version is raised.

An API that is down or limits our rate does not fail a run. It shows only in `unavailable`. That includes an account that has reached its monthly limit of spending.

### The summary

| Field | What it counts |
| --- | --- |
| `skipped` | `no key` if `ANTHROPIC_API_KEY` is not set. Then the only other field is `waiting` |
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
| `unavailable` | No answer from the API, a server error, or a rate limit |
| `rejected` | The API did not accept the request, as with a 400 |
| `unexpected` | A fault in our code |
| `requests` | Requests to the model. The SDK's own retries are off, so this is all of them |
| `inputTokens`, `outputTokens`, `cacheReadTokens` | What the answers report, discarded ones included. Input read from the cache is only in the last |
| `stoppedBy` | `budget` (five were tried), `daily cap`, `deadline`, `failures`, `account`, `error` (a fault in our code), or null |
| `firstRejection` | The first rejected opinion of the run, with the API's words, or null |
| `failures` | Each candidate's last failure: its key, the reason, the time, the version, and the start of both hashes |

## What it costs

The price of `claude-opus-5-6` on 2026-12-31 was $4 for a million input tokens and $20 for a million output tokens. The API's documentation gives 1,500 to 3,000 tokens for the text of a page and at most 1,568 for its image. We have not measured a real opinion, so every figure here is an estimate from the page counts of the stored opinions. The input figures leave out the output, which is at most $0.32 for each request.

| | Pages | Input |
| --- | --- | --- |
| Middle opinion | 28 | $0.34 to $0.51 |
| Longest that is sent | 120 | $1.47 to $2.19 |
| The 74 opinions of up to 120 pages | 2,418 | $30 to $44 |

An opinion costs one request, unless its PDF or its facts change. The edited version that replaces the first one is such a change, so most opinions are paid for twice in the end.

**The most that a day can cost is about $76**: 30 requests of 120 pages with the longest answer, at $2.52 each. A run can cost at most about $13. If a page held far more text than the documentation says, a request could fill the model's context of a million tokens and cost $4.32, which would make $130 a day. An ordinary day without a backlog costs what its new opinions cost. The first load of the 74 takes three days.

The limits are on requests and pages, and not on dollars. A monthly limit on the workspace in the Claude Console is still worth setting.

## Writing them again

Raise `EXPLAINER_PROMPT_VERSION` in `src/lib/explainers.ts`. Every explainer is then written again, five in a run, at the cost of a first load, and the old ones stay until then. `src/explainers/prompt.test.ts` fails if the instructions or the schema change without a new version. A page leaves out a stored text that no longer fits the schema.

To have one written again, delete its row: `delete from explainers where subject_key = '2026-3';`. Do this too when you delete an opinion to [repair the Court's numbers](integration-supreme-court.md#when-the-court-corrects-its-lists). The key has no foreign key behind it, so an opinion that later gets the same number would show the old text until its own is written.

## Instructions hidden in a document

A PDF could hold text that tries to direct the model. The instructions say to treat everything in it as material. The model has no tools, and its answer can only fill the fields of the schema, without web addresses. The page shows the fields as plain text. What is left is that a document could still make the model write something false in those fields. The documents come only from the Court's own site, so we accept this.
