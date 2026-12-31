# The bill page

`src/pages/bills/[congress]/[type]/[number].astro` shows one bill, at an address such as `/bills/119/hr/1`. Everything on it comes from one call to `getBill`; see [Queries for pages](queries.md). The site's own words come from the functions described in [Words and figures on pages](page-words.md).

## Addresses

`parseBillParams` in `src/lib/bill-params.ts` accepts one spelling of each address: a covered Congress, a type in lower case, and a number from 1 to 99,999 without leading zeros. Anything else gets a 404 before the database is read. A well-formed address of a bill we do not have gets a 404 too.

## Sections

| Section | What it shows | Left out when |
| --- | --- | --- |
| Heading | The label, the Congress, the stage's label, and the title | Never |
| Pending note | That an update is waiting, and what on the page may be behind it | `needsDetail` is false |
| Stage tracker | The steps from `stageSteps` | The stage gives no steps |
| What happened | The sentence from `whatHappened`, then the latest action as recorded | There is neither, as for a reserved number |
| What it does | The newest summary by the Congressional Research Service (CRS) | There is no summary, or it has no text once it is sanitized |
| Sponsor | The name, title, party, and seat that are known | Congress.gov gives no sponsor, or the detail is not loaded |
| Cosponsors | The count, the party split, and the names | The detail is not loaded, because we then do not know whether there are any |
| History | Every stored action, newest first | There are no actions |
| Sources | The bill on Congress.gov | Never |

**A bill with an update waiting.** The bill list replaces a bill's title and latest action at once, while the stage, the actions, and everything else wait for the full load. In between, a page could say "H.R. 5 is in committee." above a latest action that records its passage. If the bill was loaded in full before, the page therefore says which parts are from the last full load, and repeats "as of the last full load" beside the stage, in the tracker, and above the sentence. We kept the stage instead of leaving it out, because a bill whose stage is undetermined has no sentence, and the page has to say so somewhere. The note says that the latest action "may be newer", not that it is, because Congress.gov also marks bills as updated when nothing in them changed. It gives no date, because no column holds the time of the last full load: `detail_version` starts with Congress.gov's own update time, and `list_update_date` moves with the list.

**A reserved number that has just been used** has a latest action from the list but no stored actions, and its stored stage is `introduced`. Nothing was introduced at the last full load, so `stageAtLastLoad` makes the page say "No actions recorded as of the last full load". The bills list and the stage chart still count such a bill as introduced until its detail loads. We left that because their rule is in SQL and does not read a bill's actions, and because the next full load corrects it.

**The title** is labelled "Title on Congress.gov" and never "Official title". The API gives one `title` for each bill, and it is often the short title, such as "Sunshine Protection Act of 2025". For a reserved number it is a note, such as "Reserved for the Minority Leader."

**The date of a summary** is the date of the version it describes, not the day CRS wrote it. The page therefore says "Version summarized", with the version's name as Congress.gov gives it.

**A long summary** is folded. The final summary of H.R. 1 is over 170,000 characters of HTML, which would put the sponsor and the history far out of reach. When the text of a summary is longer than 1,500 characters, `splitSummary` leaves the first blocks in view, up to the one that brings the text to 600 characters, and puts the rest in a `details` element. A block is a paragraph or a whole list, and is never cut, so a summary that is one long block is shown in full. The split comes after the sanitizing, which closes every tag, so both parts are complete HTML.

**Names of members** are plain text for now, because the members' pages do not exist yet and a link would lead to a 404. `MemberName` makes the name a link when it is given `link`. The change that adds the members' pages will pass it.

**Members who withdrew** are in the list of names, marked with the date, but not in the count or the split.

## The party split

`PartySplit` draws one bar for each party on a shared scale, where the full width is everyone counted. We chose this over a single bar cut into segments because every coloured mark needs a letter or a label beside it, and the segment for 1 member in 100 is too narrow to hold one. Widening it to fit would misstate the share. Parties are in alphabetical order, whatever the counts. Members whose party the query leaves open come last, as "whose party is not known". This is not worded as "no party", because `getBill` also gives no party when two records conflict.

## Outside HTML

CRS summaries are the only outside text the site renders as HTML. `sanitizeSummary` in `src/lib/sanitize-summary.ts` keeps `p`, `ul`, `ol`, `li`, `b`, `strong`, `i`, `em`, and `br`, all without attributes. It removes every other tag and keeps its text, except that `script` and `style` lose their text as well.

Links are not on the list, so a link to a CRS report, as in some summaries of H.R. 1, becomes plain text. With no attributes allowed at all, there is no address to check and no handler to miss.

The work is done by `sanitize-html`, which parses the HTML and writes it out again from an allowlist. It was added for this page, pinned like every other dependency. `parse5` would have been smaller, but it only parses, and we would have had to write and maintain the filter ourselves.
