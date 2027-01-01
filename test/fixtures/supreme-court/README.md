# Supreme Court fixtures

Pages of `https://www.supremecourt.gov`, recorded with `curl` on 2026-12-31. Each keeps its title and everything from the page's heading to the end of the list, with every row as recorded. The navigation, the footer, scripts, styles, comments, form fields, indentation, and empty lines were removed.

- `opinions.2026.html` is `/opinions/slipopinion/26`: three opinions, of which one has a revision.
- `opinions.2025.html` is `/opinions/slipopinion/25`: 73 opinions in two tables, and one decree, `D1`. Its introduction names October Term 2026, as on the site.
- `opinions.2025.before-the-first.html` is the same page as the Internet Archive saved it on October 23, 2025 (`web.archive.org/web/20251023181103`), a month before the term's first opinion. Its one row has nothing in it.
- `arguments.2026.html` and `arguments.2025.html` are `/oral_arguments/argument_transcript/2026` and `/2025`: 21 arguments in three sessions, and 58 in seven.
- `docket.25-459.html`, `docket.25-1083.html`, `docket.26a560.html`, and `docket.24-109.html` are pages of `/docket/docketfiles/html/public/`. Of the entries only the first, those of the day of the decision, and the last were kept. The list of lawyers was removed.
- `docket-entries.json` has the entry of the decision for each of the 76 opinions in the two lists, as `readDocket` took it from the recorded page, with the day, docket number, and author from the list. `filer` is what the page calls the side that brought the case.
- `arguments.2027.before-the-first.html` is the page for a term that has not started. It has no session.
