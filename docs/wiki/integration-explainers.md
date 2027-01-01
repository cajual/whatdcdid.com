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

One request for each opinion holds our instructions, the Court's PDF, and the case name, docket number, date, and summary from the Court's list. If `court_judgments` has the docket's entry on the judgment, that is sent too. All of it is published by the Court. Nothing about readers is sent, and the site has nothing of that kind to send.

The PDF comes from the address stored with the opinion. `src/explainers/opinion-pdf.ts` accepts only a PDF under `https://www.supremecourt.gov/opinions/`, follows no redirect, waits 1.1 seconds before each request, and stops reading at 25 MB. A PDF is never shortened. One that is over the API's limits (a request of 32 MB, 600 pages) is not sent. The pages are counted by their page objects, which the Court's files leave uncompressed. That count was the file's own number of pages in all 76 opinions on 2026-12-31. A file whose pages cannot be counted is sent, and the API then decides.

The model is `claude-opus-5-6`. It is available only to an account with 30-day data retention, so Anthropic keeps the requests and the answers for that time. With a shorter setting every request is answered with a 400, which fails the run.

The API can have a second model answer when the first one refuses. That needs the SDK's beta client, and `messages.parse` on the normal client does not accept it, so it is left out. A refusal is counted instead.

### Most of the files are encrypted

On 2026-12-31, 75 of the 76 stored opinions were preliminary prints. We looked at two of them: they open without a password, but are encrypted to forbid changes. The other 73 carry the same encryption entry. The API's documentation asks for PDFs without "passwords/encryption". Whether it accepts these files is not known. If it does not, each one is answered with a 400, the run fails and says so, and no tokens are used. The loader would then need another way to give the model the text, which is a decision to make at that point.

## How a run works

An opinion is a candidate if it has no explainer, if its explainer was written with another version of the instructions, or if what the database has on it changed. The newest decision comes first. A run tries at most five and stops at the [deadline](architecture.md#limits-on-a-run) or after three failures in a row. It then succeeds, and `waiting` says how many are left. It runs before `bills` and `votes`, which can use all the time.

`source_hash` holds two hashes with a full stop between them. The first is of what the model was given: the facts and the bytes of the PDF. The second is of what the database has: the facts, the PDF's address, and the day of the last revision. With only the first, every run would have to download every PDF to find out whether it changed. When the second differs, the run downloads the PDF, and if the first is still the same it stores the new second hash and sends nothing to the API. **A PDF that the Court replaces under the same address, without listing a revision, is not noticed.**

The answer has to match `explainerSchema` in `src/lib/explainers.ts`. The API holds the model to the shape, and the loader checks the lengths and the counts. An answer that breaks them is discarded and not shortened.

An opinion that failed is tried after all others. If the failure can pass by itself, as when the API is overloaded, the next run may try it again. Otherwise it is tried once a day, because a discarded answer costs as much as a stored one. The table has no column for failures, so the run's summary carries them to the next run. A change of the record or of the instructions ends the wait.

### When a run fails

- The API refuses the account (401, 402, 403, or 404): a bad key, no credit, or no access to the model. The run stops, because every later request would fail too.
- A request is rejected in another way, such as with a 400. The run goes on with the other opinions.

In both cases the explainers already written in the run are kept, because they have been paid for. The error gives the API's own words. The SDK's log is off, because at its most detailed level it prints whole requests.

An API that is down or limits our rate does not fail a run. It shows only in `unavailable`. That includes an account that has reached its monthly limit of spending.

### The summary

| Field | What it counts |
| --- | --- |
| `skipped` | `no key` if `ANTHROPIC_API_KEY` is not set. Then the only other field is `waiting` |
| `candidates` | Opinions that needed an explainer when the run began |
| `written` | Explainers stored |
| `unchanged` | Candidates whose PDF and facts turned out to be the same |
| `waiting` | Candidates that still need an explainer, for any reason |
| `heldBack` | Candidates not tried because they failed within the last day |
| `refused` | The model declined to answer |
| `cutOff` | The answer reached the limit of 16,000 tokens |
| `schemaFailed` | The API could not make the answer fit the schema |
| `invalid` | The answer broke a length or a count, or had an address or an unprintable character |
| `tooLarge` | The PDF is over a limit |
| `pdfFailed` | The PDF could not be downloaded, or its stored address is not allowed |
| `unavailable` | No answer from the API, a server error, or a rate limit |
| `rejected` | A request that failed in any other way |
| `requests` | Requests to the model. A retry by the SDK is not counted |
| `inputTokens`, `outputTokens`, `cacheReadTokens` | What the answers report, discarded ones included. Input read from the cache is only in the last |
| `stoppedBy` | `budget` (five were tried), `deadline`, `failures`, `account`, or null |
| `failures` | Each candidate's last failure: its key, the reason, the time, and what was tried |

## What it costs

The price of `claude-opus-5-6` on 2026-12-31 was $4 for a million input tokens and $20 for a million output tokens. The API's documentation gives 1,500 to 3,000 tokens for the text of a page and at most 1,568 for its image. We have not measured a real opinion, so these figures are estimates from the page counts of the 76 stored opinions. They leave out the output, which is at most $0.32 for each request.

| | Pages | Input |
| --- | --- | --- |
| Middle opinion | 28 | $0.34 to $0.51 |
| Longest opinion | 192 | $2.36 to $3.51 |
| All 76 | 2,774 | $34 to $51 |

An opinion is paid for again when its edited version replaces the first one, and when its docket entry arrives after its explainer was written.

Three rules limit the spending: five requests in a run, one success for each version of an opinion, and one try a day after a failure that will not pass. With runs every 30 minutes that is at most 240 requests a day. A request can cost at most about $4.32 (a full context of a million tokens, and 16,000 tokens of output), so the limit in the code is $21.60 a run and about $1,040 a day. The SDK sends a request once more if it times out, and we do not know whether the first try is billed. If it is, the limit is twice as high. Nothing near this can happen with the opinions there are. If every answer were discarded, each of the 76 would be tried once a day, for about the cost of the first load. The code has no limit in dollars, so set a monthly limit on the workspace in the Claude Console.

## Writing them again

Raise `EXPLAINER_PROMPT_VERSION` in `src/lib/explainers.ts`. Every explainer is then written again, five in a run, at the cost of a first load, and the old ones stay until then. `src/explainers/prompt.test.ts` fails if the instructions or the schema change without a new version. A page leaves out a stored text that no longer fits the schema.

To have one written again, delete its row: `delete from explainers where subject_key = '2026-3';`. Do this too when you delete an opinion to [repair the Court's numbers](integration-supreme-court.md#when-the-court-corrects-its-lists). The key has no foreign key behind it, so an opinion that later gets the same number would show the old text until its own is written.

## Instructions hidden in a document

A PDF could hold text that tries to direct the model. The instructions say to treat everything in it as material. The model has no tools, and its answer can only fill the fields of the schema, without web addresses. The page shows the fields as plain text. What is left is that a document could still make the model write something false in those fields. The documents come only from the Court's own site, so we accept this.
