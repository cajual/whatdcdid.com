# Treasury fixtures

Recorded from the Fiscal Data API, `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/`, on 2026-12-31. The API needs no key. Each file is a complete answer, unchanged; the filter made it short.

- `debt.json` is `v2/accounting/od/debt_to_penny` with `filter=record_date:in:(…)` for eight days: the first on record, which has no parts, the last without them (2005-03-30) and the day after, the day whose parts are three cents off the total (2011-02-01), two days at the end of December 2025, and the two newest.
- `debt.none.json` is the same dataset with a filter on a day in June 2027, which matches nothing.
- `table-1.json` and `table-9.json` are `v1/accounting/mts/mts_table_1` and `mts_table_9` for the statements of September and November 2026. Both have the month of September 2026, with different outlays.
