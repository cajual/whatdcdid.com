# The bill page

`src/pages/bills/[congress]/[type]/[number].astro` shows one bill, at an address such as `/bills/119/hr/1`. Everything on it comes from one call to `billPage`; see [Queries for pages](queries.md). The site's own words come from the functions described in [Words and figures on pages](page-words.md).

## Addresses

`parseBillParams` in `src/lib/bill-params.ts` accepts one spelling of each address: a covered Congress, a type in lower case, and a number from 1 to 99,999 without leading zeros. Anything else gets a 404 before the database is read. A well-formed address of a bill we do not have gets a 404 too.

## Chapters

The page is a row of chapters, each a band as wide as the page in its own colour. `src/styles/bill.css` has their look, and `src/components/bill/` their parts.

| Chapter | What it shows | Left out when |
| --- | --- | --- |
| Head | The label, a link to the bill's [topic](topics.md), the Congress, the stage's label, the title, and the sentence from `whatHappened` | Never; the topic, when the bill has no policy area; the sentence, when the stage has none |
| Pending note, in the head | That an update is waiting, and what on the page may be behind it | `needsDetail` is false |
| Where this bill is | The steps from `stageSteps` as a metro line, then the latest action as recorded. Without steps the heading is "What happened". | There is neither, as for a reserved number |
| What it does | The newest summary by the Congressional Research Service (CRS) | There is no summary, or it has no text once it is sanitized. If the page cannot show it faithfully, the section says so. |
| How they voted | The stored votes that name the bill, at most ten, whatever their kind | No stored vote names it, and the last run stopped for neither chamber |
| What it would cost | The cost estimates that Congress.gov lists, newest first | The detail is not loaded |
| Who is behind it | The sponsor, then the count, the party split, and the names of the cosponsors | The detail is not loaded, because we then do not know whether there are any |
| For scale | How many bills are at this stage, became law, and have the same topic | The bill has no stage, or its stage is `died` or not loaded; each fact, when the counts do not support it |
| History | Every stored action, newest first | There are no actions |
| Keep exploring | The links from `afterBill`, and the bill on Congress.gov | Never |

**The steps** are the ones of [the stage tracker](page-words.md#the-stage-tracker), from the same function. `journeySteps` in `src/lib/bill-page.ts` adds the day and the words to a step the stage shows as reached, and only if the day is stored. The day a bill went to the president and the day of a veto have no column, so `presidentDates` reads them from the stored actions with the rules of `deriveStage`. "Committee" has no day, because a bill can be referred to several committees on several days.

The mockup draws a dashed "Committee" on a bill that passed without one. The page has no such station: a later stage does not say whether the bill went to a committee, so the step is left out, as it always was.

**The line** runs down one side of each chapter and crosses to the other side in an empty band at the start of the next. It is drawn with CSS boxes for the straight parts and SVG for the bends, so it needs no script and no anchor positioning. Where a chart is as wide as the page, the line enters a tunnel before it and leaves it after. Below 1,100 pixels the steps stand on the page's own line. The line then goes on below the last step, empty after a step that was not reached. Browser tests check at six widths that it touches no text or chart, and that it has no gap between chapters.

**The large title.** `titleWidths` estimates how wide a label is in parts of its type size, and the stylesheet has a rule for each half step. A `style` attribute would be simpler, but [the Content-Security-Policy](security-headers.md) forbids it. The letters are taller than their line, so what stands above the title needs a `z-index`. Without it, the title took the clicks of the topic link.

**Cost estimates** come from [Congress.gov](integration-congress-api.md), which gives a title, a description, a date, and an address, and no amount. The office's own pages refuse automated readers, so the page says that the amount is in the estimate itself. The description says which version of the bill the estimate is for. The page says "lists no cost estimate" only if `cost_estimates_loaded` is true. Otherwise it says that it has not loaded every estimate that Congress.gov may list. If one of several could not be read, the page shows the others, says that some are missing, and calls none of them the newest.

**For scale** uses one read that counts the bills of the Congress by stage. A bill left unfinished when its Congress ended has no such chapter, because that stage does not say how far the bill got. On the pages of other bills it can be the stage where most are. The counts have measures of every type, so the chapter uses the label of a stage without a type, as [the stage chart](bills-list.md#the-stage-chart) does. On a concurrent resolution the head says "Agreed to by the House" and this chapter "Passed the House". "Most" is said only of more than half of all bills, those that wait to be loaded included. The dots stand for the bills with the same topic: one for each up to 400, and above that one for each ten, with a part of ten rounded up so that no group disappears. Fewer than 40 dots do not fill a row, so they stand beside the line and need no tunnel.

**A bill with an update waiting.** The bill list replaces a bill's title and latest action at once, while the stage, the actions, and everything else wait for the full load. In between, a page could say "H.R. 5 is in committee." above a latest action that records its passage. If the bill was loaded in full before, the page therefore says which parts are from the last full load, and repeats "as of the last full load" with the stage, the tracker, the sentence, the summary, the cosponsors, and the history. We kept the stage instead of leaving it out, because a bill whose stage is undetermined has no sentence, and the page has to say so somewhere. The note says that the latest action "may be newer", not that it is, because Congress.gov also marks bills as updated when nothing in them changed. It gives no date, because no column holds the time of the last full load: `detail_version` starts with Congress.gov's own update time, and `list_update_date` moves with the list.

The votes on the page are not from the last full load, because the `votes` source loads them on its own. The note says so when the page has the section on them.

**Roll-call votes** come before the history because they tell how each member voted, and the history does not. The last vote to pass the bill is the large one, and the others follow, oldest first. Each has the same [result bar](votes-pages.md) as its own page, drawn from `resultScale`, with the parties along the bar. The parties are left out when their totals do not add up to the result. A House vote on an amendment shows the amendment's number instead, since the question is the same for all of them. The sentence about voice votes "in the history below" is left out while the page has no history. A bill with more than ten votes shows ten, because H.R. 1 has 47 and its history would start far down the page. `billVotesShown` takes the votes to pass the bill and to override a veto first, and fills up with the newest others. A line says so, and a link leads to all of them on `/votes`. On 2026-12-31 this applied to 17 bills, and each had a vote to pass it. The foot names Senate.gov if any vote on the bill was in the Senate, also one that is not shown.

When the last run stopped before it had all votes of a chamber, the foot says so on every bill's page, whichever votes are stored, because one that is missing could be on this bill. A bill without a stored vote then gets the section too, with a line that the site has none and a sentence for each such chamber. If the run did not stop and only some votes could not be loaded, a bill without votes says nothing, and one with votes of that chamber says how many in the foot. [Architecture](architecture.md#how-last-updated-is-computed) has the rule.

**A reserved number that has just been used** has a latest action from the list but no stored actions, and its stored stage is `introduced`. Nothing was introduced at the last full load, so the page says "No actions recorded as of the last full load". The bills list, the stage chart, and the stage filter say the same, because `displayStage` reads whether the last full load held any actions. If no update is waiting and there are still no stored actions, all of them say "No stage determined"; see [Data model](data-model.md#how-the-ingest-decides-what-to-fetch).

**The title** is labelled "Title on Congress.gov" and never "Official title". The API gives one `title` for each bill, and it is often the short title, such as "Sunshine Protection Act of 2025". For a reserved number it is a note, such as "Reserved for the Minority Leader."

**The date of a summary** is the date of the version it describes, not the day CRS wrote it. The page therefore says "Version summarized", with the version's name as Congress.gov gives it.

**A long summary** is folded. The final summary of H.R. 1 is over 170,000 characters of HTML, which would put the sponsor and the history far out of reach. When the text of a summary is longer than 1,500 characters, `splitSummary` leaves the first blocks in view, up to the one that brings the text to 600 characters, and puts the rest in a `details` element. A block is a paragraph or a whole list, and is never cut, so a summary that is one long block is shown in full. The split comes after the sanitizing, which closes every tag, so both parts are complete HTML.

**The names of more than 12 cosponsors, and a history of more than 10 entries,** are in a closed `details` element, which opens without scripts. Shorter ones are open.

**Names of members**, of the sponsor and of every cosponsor, link to [their pages](members-pages.md).

**Members whose details are not current.** A sponsor or cosponsor can have an update waiting, or be known only from the member list. `billPage` gives the state of each, by the rule the [members pages](members-pages.md) use. A sentence under "Sponsor" or "Cosponsors" says how many of the members named there this applies to. A member who withdrew is named but not counted, so the party split can have different numbers. Only then does it get a sentence of its own.

**Links to definitions.** "No stage determined" in the heading and a line under the cosponsors link to the [methodology page](methodology-page.md).

**Members who withdrew** are in the list of names, marked with the date, but not in the count or the split.

## The party split

`PartySplit` draws one bar for each party on a shared scale, where the full width is everyone counted. We chose this over a single bar cut into segments because every coloured mark needs a letter or a label beside it, and the segment for 1 member in 100 is too narrow to hold one. Widening it to fit would misstate the share. Parties are in alphabetical order, whatever the counts. Members whose party the query leaves open come last, as "whose party is not known". This is not worded as "no party", because `getBill` also gives no party when two records conflict.

## Outside HTML

CRS summaries are the only outside text the site renders as HTML. `readSummary` in `src/lib/sanitize-summary.ts` puts every tag in one of three classes:

| Class | Tags | What happens |
| --- | --- | --- |
| Shown | `p`, `ul`, `ol`, `li`, `b`, `strong`, `i`, `em`, `br` | Kept, without attributes |
| Removed safely | `a`, `span`, `font`, `u`; `script` and `style` | The first four are dropped and their text stays, so a link to a CRS report becomes plain text. `script` and `style` go with their contents. |
| Everything else | Tables, headings, `div`, `sup`, `img`, and any tag we do not know | The summary is not shown. The page says that Congress.gov has it and links there. |

The third class exists because dropping a tag can change what the text says. The cells of a table run together, and 10<sup>6</sup> becomes 106. A summary with such a tag is unsafe to quote even though its HTML is harmless.

On 2026-12-31 the local database had 800 summaries, from 2,911 loaded bills. They used every tag of the first class except `ol`, no other tag, and no attributes. The recorded summaries of H.R. 1 also have links. So no summary we have seen is hidden. If Congress.gov starts to use another tag, decide whether the page can draw it as it is, and if so add it to the first class.

Attributes follow the same rule, because all of them are dropped. `class`, `id`, `lang`, and `title` are harmless on any tag, and so are `href`, `target`, `rel`, and `name` on a link. Any other attribute hides the summary: without `type="a" start="3"`, a list that the text calls (c) would start at 1, and without `hidden` a reader would see text that was meant to stay out of sight. The attributes of `script` and `style` do not count, because those elements are removed.

A summary with more than 32 elements open at once is hidden too. `sanitize-html` stops reading when 1,000 are open and drops the rest of the text without saying so, so a page could show half a summary as if it were whole. Real summaries nest two or three deep. We found no other limit of this kind in version 2.19.0 that a summary we show can reach; check again when upgrading.

With no attributes allowed at all, there is no address to check and no handler to miss.

The work is done by `sanitize-html`, which parses the HTML and writes it out again from an allowlist. It was added for this page, pinned like every other dependency. `parse5` would have been smaller, but it only parses, and we would have had to write and maintain the filter ourselves.
