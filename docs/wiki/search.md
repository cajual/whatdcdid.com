# Search

A reader can search for a bill by its number or its title, and for a member by name. The field is in the header of every page, and the results are at `/search?q=`. `src/lib/search.ts` reads the query and writes the page's sentences, `searchPage` in `src/queries/search.ts` does the search, and `SearchResults` draws what it found.

## What a search covers

**Bills** are those of one Congress. It is the one in the page's `?congress=`, which the form passes on, or else the newest [of which the site holds a bill](queries.md#which-congress-a-page-shows). A bill's own page has its Congress in the path and not in the query, so a search from there covers the newest one. The results page names the Congress, and the switch on it repeats the search in another.

**Members** are those of every Congress the site covers that has started. A member is described as of the newest of these in which they have a stored term, and a seat from an earlier Congress is marked "As of the 119th Congress", as on the member's page. Someone without a stored term is not found, because no members list can show them either. The page therefore says that it searches the members it has loaded.

## How a query is read

The query is trimmed, runs of white space become one space, and control and invisible characters are removed, among them NUL, which Postgres rejects. It is then cut to 100 characters. If nothing is left, the page says what can be searched, which includes the topics, reads nothing from the database, and so has no footer with an update time.

A word of nothing but accents is dropped, because it would match every name once accents are left out.

Only the first 8 words are used. When a query has more, the results page says so, unless the query named a bill.

- **A bill's number** can be written "hr 1", "H.R. 1", or "hr1", and the same way for the other seven types. The number has the limits of a bill's address, 1 to 99,999. If the bill exists in the Congress searched, the page shows that bill alone and nothing else is searched. If it does not, the query is searched for as words, like any other. We first showed matching titles under the bill too, but a short number matches many by accident: on 2026-12-31, "hr 1" matched 185 titles and "s 5" 4,079 of 21,060.
- **A title** matches if it contains every word, in any order and in either case. A word also matches inside a longer one, so "tax" finds "taxpayer".
- **A name** matches if the stored forms of it together contain every word. The first name and the name Congress.gov displays can differ: it has "Bernie" as a first name and "Bernard Sanders" as the full name, and a search finds both.

Words go to the database as bound parameters in `ILIKE` patterns, with `%`, `_`, and `\` escaped. Two differences in spelling are ignored, because readers type one form and the data has the other:

- A straight apostrophe and a curly one are equal, in titles and in names. An apostrophe matches nothing else, so "veterans'" does not find "Department of Veterans Affairs". On 2026-12-31, 454 titles had a curly one and 479 a straight one, and phones type the curly one. Postgres replaces the curly ones with `translate`, only for a word that has an apostrophe: doing it for every word more than doubled the time, and 8 common words then took 48 ms.
- Accents are ignored in the names of members, so "sanchez" finds Linda Sánchez. Eight members had an accent in their name. Postgres does this with `normalize`, which is built in; the extension `unaccent` is not needed.

We decided not to ignore accents in titles, which are compared as written. Titles on Congress.gov are in English, so leaving accents out of every title would cost time for little gain.

## What the page shows

[Topics](topics.md#in-a-search) that the query names come first, in a group of their own. They come from a fixed list in the code, so they add no query, and they do not change which bills and members are found. Below them, a named bill is shown alone. Otherwise the bills whose title matches come first, newest action first, and then the members by last name. On a wide screen the members stand beside the bills. A group without results is left out. Each group shows at most 20 and gives the full count in its heading. There are no further pages, so a reader with too many results has to add a word.

The rows are `BillRows` and `MemberRows`, which the lists use too. Search pages carry `noindex`, because every query would otherwise be one more page for a search engine.

## Speed

We ran `explain analyze` on 2026-12-31 against the local database, with 21,060 bills and 557 members, and give the median of nine runs:

| Query | Time |
| --- | --- |
| Bills by title: the rows, for a word that few titles have | 9 to 11 ms |
| Bills by title: the rows, for a word that many titles have | under 1 ms |
| Bills by title: the total | 9 to 11 ms |
| Bills by title with 8 common words: the rows, then the total | 17 ms and 18 ms |
| Bills by title with an apostrophe in the only word: the rows, then the total | up to 27 ms and 23 ms |
| Bills by title with 8 apostrophes as words: the rows, then the total | 0.8 ms and 33 ms |
| Members by name: the rows, then the total | 1.1 to 1.4 ms and 1.1 to 1.5 ms |

The total reads the whole table. The rows of a common word are quick because Postgres walks the index in the list's order and stops at 20. We set 50 ms as the limit above which a query gets an index, and none reached it. If the table grows until one does, the index that helps `ILIKE '%word%'` is a trigram index, which needs the extension `pg_trgm`.
