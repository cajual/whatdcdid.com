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

- **Full read once a day.** Treasury can correct a record of any age, and the statement of a September is the only source of a whole fiscal year by purpose. The run therefore reads the full history if the last full read was tried more than 24 hours ago, or if one of the three tables is empty. It finds that read in the summaries in `ingest_runs`. A correction to an old record can take a day to arrive. [When a run fails](#when-a-run-fails) says what happens if a full read fails.
- **Window in between.** The other runs ask for the debt from 60 days before the newest stored day, and for statements from 90 days before the newest stored one.
- **One page.** A request asks for 10,000 rows, the most the API allows; 10,001 is answered with a 404. The full history of the debt grows by about 250 rows a year and will pass 10,000 around 2033. From then on every full read fails, because the run does not ask for a second page. Corrections to old records would no longer arrive, and an empty database could not be filled, so a second page has to be added before then.
- **No `fields` parameter.** Treasury's documentation says that leaving fields out can make the API add up rows that look the same without them.

`src/treasury/client.ts` refuses any address outside the API, follows no redirect, gives up after 20 seconds, and stops reading at 10 MB. The largest answer was 2.8 MB. It does not retry, because the next scheduled run does.

## What the data does that you might not expect

- **Every value is text, and a missing one is the text `"null"`.** A JSON null, a JSON number, or an empty text in an amount fails the run.
- **The two parts of the debt** are missing together on 2,958 days, the last of them March 30, 2005. On the 5,507 days that have them they add up to the total, except on February 1, 2011, when they are three cents over it. The run therefore allows a difference of ten cents.
- **Months are restated.** 102 of the 158 months changed in a later statement. September 2026 had outlays of $584.77 billion in its own statement and $580.63 billion two statements later. Each month is stored from the newest statement that has it.
- **A month does not say its year.** The heading above it does, and `parent_id` leads to the heading. In the statement of November 2026 "October" appears twice, with the same `record_fiscal_year` on both.
- **A statement already published can change**, because Treasury reloads them. A run writes again whatever differs in the statements it reads. For a statement older than the window, that is the next full read. If Treasury gives the lines of a statement other numbers, the stored lines that the statement no longer has are deleted in the same transaction, because a purpose would otherwise count twice.
- **The sign of the deficit** is positive in table 1. In tables 2 and 3, which we do not use, a deficit is negative.
- **Units.** Tables 1 and 9 are in dollars, although Treasury's notes say millions. Tables 2 and 3 have budget estimates in millions beside fields in dollars, and the answer does not mark the difference. Read this before adding either.
- **The debt has no row for weekends and holidays.** The longest gap between two days is five days. It happened twice: from December 31, 1997 to January 5, 1998, and from February 18 to 23, 2000. The run allows seven.
- **A purpose can be below zero**, because Treasury subtracts some of the money the government takes in from it.
- **The year so far of the year before** (`prior_fytd_rcpt_outly_amt`) is not always the sum of the months in table 1 of the same statement. It differs by $47,090.69 in the statement of May 2015, and in no other. We store the field and do not check it against table 1.

## When a run fails

All three answers have to be complete and add up, or the read fails and nothing of it is stored, because a run that succeeds makes the page look up to date. A read fails if:

- an answer is empty, or the number of its different rows is not the `total-count` that the API gives;
- an amount is neither a decimal nor `"null"`, or a line that needs an amount has none;
- a statement does not have the months it should, which are the whole fiscal year before its own and its own year up to its month;
- a month's deficit is not its outlays less its receipts, or the months do not add up to `Year-to-Date`;
- the purposes do not add up to their total, or that total is not the outlays of table 1, for the month of the statement and for the year so far;
- a record is dated after the day of the run;
- a full read does not start with the debt of April 1, 1993 and the statement of March 31, 2015;
- there are more than seven days between two days of the debt, or a month between two statements has none;
- a day of the debt from March 31, 2005 on has no parts, a day has one part without the other, the parts differ from the total by more than ten cents, or the total is not above zero;
- a stored day of the debt or a stored statement is no longer listed, among those the run asked for.

All of these held for the full history on 2026-12-31: for each of the 158 months in every one of the 141 statements. A failure therefore means that the source changed and somebody has to look.

### If only the full read fails

A full read can fail on something that the window does not have, such as an old record that breaks a rule or a large answer that arrives too slowly. New days and statements must not wait for that, so the same run then reads the window. If that works, the run succeeds with `"read": "window"`, and `fullReadTriedAt` and `fullReadProblem` in its summary say when the full read was tried and why it failed. The next full read is due 24 hours after that one was tried.

**While full reads keep failing, corrections to records older than the window are not picked up.** The runs succeed all the same, and only the summary of one run a day shows it. This lists the failures:

```sql
select started_at, summary ->> 'fullReadProblem' as problem
from ingest_runs
where source = 'treasury' and summary ->> 'fullReadProblem' is not null
order by started_at desc;
```

The run fails if the window cannot be read either. It then has no summary, so the next run tries the full read again. It also fails if a table is empty, because the window would leave a gap that looks like a full history, and if the error came from the database and not from Treasury's answer.

### If a stored record is gone

The last rule can fail every run until somebody acts, if the record is inside the window. One withdrawn day of the debt also stops the months and the purposes, because the three tables are written together or not at all. We chose that because the page would otherwise show a figure Treasury no longer gives, under a fresh time.

### If Treasury withdraws a record for good

If the record is inside the window, the error of the run names the day or the statement. If it is older, the runs succeed, and `fullReadProblem` is "a stored record is no longer listed" without the day. To find it, compare the stored days and statements with the full lists of the API. Deleting stored data is the owner's decision.

1. Ask the API for that `record_date` and make sure that it has no rows. Wait a day, because Treasury may be loading the record again.
2. For a day of the debt: `delete from treasury_debt where record_date = '…';`
3. For a statement, in one transaction: `delete from treasury_outlays_by_function where statement_date = '…';` and `delete from treasury_months where statement_date = '…';`. The months have to go too, because an older statement never replaces a month that came from a newer one.
4. Run the ingest again. A full read fills in the months from the statements that are left.

This does not help if the first record of the history is gone, if a statement between two others is, or if the debt is left with a gap of more than seven days. The full read then fails on the rule for that, and the rule in `src/ingest/sources/treasury.ts` has to change.

An empty answer for the debt is a fault even after a long holiday, because the window always includes the newest stored day.

## Amounts

Amounts are text in the API and `numeric(20, 2)` in Postgres, which the database client returns as text. In between, `src/treasury/cents.ts` turns them into whole cents in a `bigint`, so that sums and comparisons are exact. They are never a JavaScript number, which is not exact to the cent above about 90 trillion dollars.

## The summary of a run

| Field | What it counts |
| --- | --- |
| `read` | `full` or `window`. What was stored came from this read |
| `fullReadTriedAt`, `fullReadProblem` | Only if a full read failed and the window was read instead: when the run started, and why the full read failed, in one of a few fixed phrases |
| `debtListed`, `debtStored` | Days of the debt in the answer, and those written because they were new or had changed |
| `statements` | Monthly statements in the answer |
| `monthsListed`, `monthsStored` | Different months in those statements, and those written |
| `linesListed`, `linesStored` | Purposes and totals in those statements, and those written |
| `linesRemoved` | Stored lines deleted because their statement no longer has them |
| `requests` | Requests sent |

No record is ever left out of a run that succeeds, so there is no count of rejected ones. The first load, on 2026-12-31, stored 8,465 days, 158 months, and 2,820 lines in 3.2 seconds. A second run right after it listed 40 days and 3 statements and wrote nothing.

## Fixtures

`test/fixtures/treasury/README.md` says what each recorded answer is.
