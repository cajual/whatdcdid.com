# Treasury

The source `treasury` loads the national debt by day, and the government's receipts, outlays, and deficit by month, from the US Treasury's Fiscal Data API. The API needs no key, and its requests do not count against the budget for Congress.gov. The tables are described in the [data model](data-model.md#treasury_debt-treasury_months-treasury_outlays_by_function).

Everything here was checked against the live API on 2026-12-31.

## The requests

A run sends three, built in `src/treasury/schemas.ts`. All are under `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/`.

| Dataset | What it has | Rows on 2026-12-31 |
| --- | --- | --- |
| `v2/accounting/od/debt_to_penny` | The debt and its two parts for each business day since April 1, 1993 | 8,465 |
| `v1/accounting/mts/mts_table_1` | Table 1 of the Monthly Treasury Statement: receipts, outlays, and deficit by month | 3,180, in 141 statements |
| `v1/accounting/mts/mts_table_9` | Table 9: receipts by kind and outlays by purpose | 4,653, in 141 statements |

- **Window.** If a table is empty, the run asks for the full history. Otherwise it asks for the debt from 60 days before the newest stored day, and for statements from 90 days before the newest stored one. The window counts from the stored record and not from the clock, so that a stop of several months leaves no gap. The two tables of the statement are read in full if either is empty.
- **One page.** A request asks for 10,000 rows, the most the API allows; 10,001 is answered with a 404. The full history of the debt grows by about 250 rows a year and will pass 10,000 around 2033. After that the first load of an empty database fails, because the run does not ask for a second page. Later runs are not affected.
- **No `fields` parameter.** Treasury's documentation says that leaving fields out can make the API add up rows that look the same without them.

`src/treasury/client.ts` refuses any address outside the API, follows no redirect, gives up after 20 seconds, and stops reading at 10 MB. The largest answer was 2.8 MB. It does not retry, because the next scheduled run does.

## What the data does that you might not expect

- **Every value is text, and a missing one is the text `"null"`.** A JSON null, a JSON number, or an empty text in an amount fails the run.
- **The two parts of the debt** are missing together on 2,958 days, the last of them March 30, 2005. On February 1, 2011 they differ from the total by three cents, so nothing requires them to add up.
- **Months are restated.** 102 of the 158 months changed in a later statement. September 2026 had outlays of $584.77 billion in its own statement and $580.63 billion two statements later. Each month is stored from the newest statement that has it.
- **A month does not say its year.** The heading above it does, and `parent_id` leads to the heading. In the statement of November 2026 "October" appears twice, with the same `record_fiscal_year` on both.
- **A statement already published can change**, because Treasury reloads them. The run therefore writes a statement it already has again if anything in it differs.
- **The sign of the deficit** is positive in table 1. In tables 2 and 3, which we do not use, a deficit is negative.
- **Units.** Tables 1 and 9 are in dollars, although Treasury's notes say millions. Tables 2 and 3 have budget estimates in millions beside fields in dollars, and the answer does not mark the difference. Read this before adding either.
- **A purpose can be below zero**, because Treasury subtracts some of the money the government takes in from it.
- **The year so far of the year before** (`prior_fytd_rcpt_outly_amt`) is not always the sum of the months in table 1 of the same statement. It differs by $47,090.69 in the statement of May 2015, and in no other. We store the field and do not check it against table 1.

## When a run fails

All three answers have to be complete and add up, or the run fails and stores nothing. A run that succeeds makes the page look up to date. It fails if:

- an answer is empty, or the number of its different rows is not the `total-count` that the API gives;
- an amount is neither a decimal nor `"null"`, or a line that needs an amount has none;
- a statement does not have the months it should, which are the whole fiscal year before its own and its own year up to its month;
- a month's deficit is not its outlays less its receipts, or the months do not add up to `Year-to-Date`;
- the purposes do not add up to their total, or that total is not the outlays of table 1 for the year so far;
- a record is dated after the day of the run;
- a stored day of the debt, or a stored line of a statement, is inside the window and no longer listed.

All of these held for the full history on 2026-12-31: for each of the 158 months in every one of the 141 statements. A failure therefore means that the source changed and somebody has to look. The last rule can fail every run until somebody does, for example if Treasury withdraws a day for good. We chose that because the page would otherwise show a figure Treasury no longer gives, under a fresh time.

An empty answer for the debt is a fault even after a long holiday, because the window always includes the newest stored day.

## Amounts

Amounts are text in the API and `numeric(20, 2)` in Postgres, which the database client returns as text. In between, `src/treasury/cents.ts` turns them into whole cents in a `bigint`, so that sums and comparisons are exact. They are never a JavaScript number, which is not exact to the cent above about 90 trillion dollars.

## The summary of a run

| Field | What it counts |
| --- | --- |
| `debtListed`, `debtStored` | Days of the debt in the answer, and those written because they were new or had changed |
| `statements` | Monthly statements in the answer |
| `monthsListed`, `monthsStored` | Different months in those statements, and those written |
| `linesListed`, `linesStored` | Purposes and totals in those statements, and those written |
| `requests` | Requests sent |

No record is ever left out of a run that succeeds, so there is no count of rejected ones. The first load, on 2026-12-31, stored 8,465 days, 158 months, and 2,820 lines in 3.2 seconds. A second run right after it listed 40 days and 3 statements and wrote nothing.

## Fixtures

`test/fixtures/treasury/README.md` says what each recorded answer is.
