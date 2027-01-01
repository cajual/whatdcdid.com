# Treasury fixtures

Recorded from the Fiscal Data API, `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/`, on 2026-12-31. The API needs no key. Each file is a complete answer, unchanged; the filter made it short.

- `debt.json` is `v2/accounting/od/debt_to_penny` with `filter=record_date:in:(…)` for eight days: the first on record, which has no parts, the last without them (2005-03-30) and the day after, the day whose parts are three cents off the total (2011-02-01), two days at the end of December 2025, and the two newest.
- `debt.first-parts.json` is the same dataset for 2005-03-28 to 2005-04-01. The API has four days there, the first three without parts.
- `debt.october-to-december.json` is the same dataset for 2026-10-20 to 2026-12-30, every day in between.
- `debt.none.json` is the same dataset with a filter on a day in June 2027, which matches nothing.
- `table-1.json` and `table-9.json` are `v1/accounting/mts/mts_table_1` and `mts_table_9` for the statements of September and November 2026. Both have the month of September 2026, with different outlays.
- `table-1.august-and-october.json` and `table-9.august-and-october.json` are the same two datasets for the statements of August and October 2026. With the two files above they make four statements in a row.
- `debt.by-year.json` is the debt on the last day on record of each year from 1993 to 2025, and on December 12, 2025 and December 11 and 14, 2026. The clock of the browser tests is at December 15, 2026.
