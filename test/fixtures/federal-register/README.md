# Federal Register fixtures

Recorded from `https://www.federalregister.gov/api/v1/documents.json` on 2026-12-31, with `conditions[type][]=PRESDOCU`, `conditions[publication_date][gte]=2025-01-20`, `order=newest`, and the fields the ingest asks for. The API needs no key.

- `documents.shortened.json` was requested with `per_page=1000`. It keeps 12 of the 693 documents, and `count` was changed to match. Among them are one of each `subtype`, an executive order and its reprint (`2026-03829` and `R1-2026-03829`), a document without a signing date (`2026-25681`), an order with a long list of notes, one whose notes are an empty text and not null (`2025-09796`), and an order that the president before signed on January 19, 2025 (`2025-01759`).
- `documents.per-page-400.p1.json` and `.p2.json` are the two pages of the same list with `per_page=400`. Each keeps its first two documents. `count` and the addresses of the other page are as recorded.
- `documents.none.json` is the whole answer to a request with a date in June 2027. It has no `results`.
