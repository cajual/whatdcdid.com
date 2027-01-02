# Log

## [2026-12-30] create | Wiki started

Added the index, the infrastructure page, and the hosting decision.

## [2026-12-30] update | Railway project and Cloudflare DNS

Recorded the Railway project and Postgres service, and the nameserver move to Cloudflare, in the infrastructure page.

## [2026-12-30] decision | Design for project 1 approved

Ryan approved the foundation and Congress design. Indexed it here; it records the stack choice and the alternatives rejected.

## [2026-12-30] create | Writing guide

Added `docs/writing-guide.md` at Ryan's request and indexed it. `CLAUDE.md` now tells agents to read it before writing prose.

## [2026-12-30] create | Conventions

Added the conventions page along with the toolchain, the empty Astro site, and CI.

## [2026-12-30] decision | Claude merges pull requests

Ryan decided that Claude merges pull requests on Ryan's behalf, including ones that change project rules, CI, or deploy configuration. Explainer content, and any change that touches auth or payments or deletes data, still needs Ryan's approval before it merges. The full rule is in `CLAUDE.md`.

## [2026-12-30] update | Database tests and local database

Described the two test projects, the local Postgres container, and how scripts read `.env` in the conventions page.

## [2026-12-30] create | Architecture

Added the architecture page along with the ingest framework, and noted in the conventions page that `ingest` reads `.env`.

## [2026-12-30] update | Request timeout for sources

Added to the architecture page that sources must use `ctx.fetch`, which gives up on a request after 30 seconds.

## [2026-12-30] update | Failed pages

Added to the architecture page why every query runs in a page's own frontmatter, which failures become a 503 or a 500, and what an invalid `DATABASE_URL` does.

## [2026-12-30] update | Railway web and ingest services

Created the `web` and `ingest` services and recorded how they are configured on the infrastructure page. The settings are declared in `.railway/railway.ts`, because Railway is retiring `railway.json`.

## [2026-12-30] plan | Members and bills data

Wrote the plan for ingesting members and bills. The pages are a separate plan, written after the mockup round. Recorded six API responses as fixtures. The bulk bill-status files were considered as a source and rejected because they lag the API.

## [2026-12-30] update | API questions settled, domain attached, CI required

Answered the plan's open questions about the Congress.gov API with a real key and wrote them into the members and bills plan. Three changed the plan: reserved bill numbers lack a latest action but have a sponsor and a date, an ascending list scan skips bills, and Congress.gov stamps unchanged bills again, which raised the bills request budget to 6,000 a run. Added `npm run fixture`. Attached `whatdcdid.com` to the `web` service, set `CONGRESS_API_KEY` on `ingest`, and made the `ci` job a required check.

## [2026-12-30] create | Data model

Added the data model page along with the tables for members and bills, and removed the "not written yet" note from the index. The ingest sources that fill the tables are not built yet.

## [2026-12-30] create | Congress.gov API

Added a page for the Congress.gov API along with the client and the response schemas, and copied into it the facts checked for the members and bills plan. The architecture page now points sources to the client. The conventions page no longer says that there are no recorded responses. No source calls the client yet.

## [2026-12-30] update | Merges deploy, and the domain is live

Railway's GitHub App was given access to the repository, and the merge of the API client deployed both services without help. The Cloudflare records for `whatdcdid.com` now point at Railway, and the site answers there.

## [2026-12-30] update | Bill stages

Added the rules for a bill's stage to the data model page along with the code that applies them, and noted on the Congress.gov API page that an action can have no text. The response schema and the `bill_actions` table now accept such an action; migration `0002` makes the column nullable.

## [2026-12-30] update | Bill stages after review

Tightened the stage rules so that only recorded wording settles a stage, and added rules for actions a chamber took back. Added to the data model page what those do, why a failed bill does not become `died`, and how the rules were checked.

## [2026-12-30] update | Bill stages after the code review

Added to the data model page what a second conference report does, when a House motion to reconsider counts, and the check against the 108th to the 115th Congresses. The design now names the third kind of bill that does not become "died" when its Congress ends: one both chambers passed when the record does not say whether in the same text.

## [2026-12-30] update | Members source

Added to the architecture page the limits on a run's requests and time, and how the `members` source behaves at each, along with the source itself. The ingest command now needs `CONGRESS_API_KEY`. The data model and Congress.gov API pages no longer say that nothing fills the member tables or calls the client.

## [2026-12-30] update | Members source stops at a passing API failure

Changed on the architecture page what `members` does when a request for a detail times out or gets a 429 or a 5xx: it keeps what it fetched and succeeds, where it used to fail. Added `stoppedBy`, the field of the run's summary that says why a run stopped.

## [2026-12-30] update | Members source after review

Added to the architecture page the two summary fields that name the member and the HTTP status a run of `members` stopped at. Added to the data model page that only listed members get their detail fetched, and what that leaves empty.

## [2026-12-30] update | Sources fetch before they write, and members skips a bad record

Added to the architecture page the rule that a source makes every request before it touches a table, and what it means for a migration that runs during an ingest. The `members` source now skips a member whose detail fails and stops only after five failures in a row, so the summary fields `stoppedAt` and `stoppedStatus` are replaced by `failed` and `failedIds`. Noted that nothing alerts on a record that fails in every run, which has to be closed before launch.

## [2026-12-30] update | Members source and broken records

Changed on the architecture page which failures stop the `members` source: only temporary ones count, so broken records cannot stall the queue. A detail that Postgres rejects is now skipped too, where it used to fail the run.

## [2026-12-30] update | Members source fails when most details fail

Added to the architecture page that a run of `members` fails when at least ten details fail and they outnumber the ones stored, so that a fault in every record shows as failed runs.

## [2026-12-30] update | Members source remembers failures

Added `detail_failed_at` to the data model page with migration `0003`, and rewrote on the architecture page the order in which `members` fetches details, what it skips, and what fails a run. Recorded on the Congress.gov API page that the member list of a Congress includes former members, and which Bioguide IDs the schemas accept.

## [2026-12-30] update | Bills source

Added to the architecture page how the `bills` source lists and fetches bills, what its summary holds, and how long a first load takes, with the numbers of its first live run. The rules for a record that fails now cover members and bills together, as the code does in `src/ingest/details.ts`. Added `detail_failed_at` for bills to the data model page with migration `0004`, and the slow evening to the Congress.gov API page.

## [2026-12-30] update | Sources fetch eight records at once

Added to the architecture page why `members` and `bills` fetch eight details at the same time, with the measurements behind it, and what that changes in the rules for stopping. The estimate for the first load of bills is now about 6 hours, from a live run at that setting.

## [2026-12-30] update | Outages at eight records at once, and stages with a change waiting

Changed on the architecture page what happens to records behind the fifth temporary failure, and added the limit on how far ahead of a slow record the sources fetch. A bill that still needs its detail no longer becomes `died` when its Congress ends; the data model page says so too.

## [2026-12-30] update | Unchanged bills count as good

Corrected on the architecture page which details the new failures of a run are compared with: for `bills`, unchanged bills now count along with the stored ones.

## [2026-12-30] change | The ingest log carries each run's summary

Each line the ingest command prints now ends with the run's summary as JSON, for example `bills succeeded {"listed":340,...,"pending":18149}`. Production's database has no public address, so the service log is the only place to read `pending` and the request counts without a shell on the service.

## [2026-12-31] decision | Visual direction D, and the plan for the pages

Recorded the mockup round and Ryan's choice of direction D in `decisions-design.md` and in the spec's "Look" section. Added the plan for the members and bills pages, `docs/superpowers/plans/2026-12-31-members-and-bills-pages.md`.

## [2026-12-31] ops | First production runs of both sources

The `members` source filled production in two scheduled runs on 2026-12-30. The first `bills` run, at 05:00 UTC on 2026-12-31, listed 21,060 bills and stored 660 before its deadline, with 2,057 requests. Four bills got no response and were marked to be tried again. The API was slow at that hour, about 2 to 3 seconds a request.

## [2026-12-31] change | Browser tests against a seeded database

Added a section on the browser tests to the conventions page: their separate database, what the seed holds and where it differs from the real record, and how the server's clock is fixed. Added `npm run e2e` and `npm run e2e:install` to `CLAUDE.md`.

## [2026-12-31] ci | Browser tests run in CI

Added the `e2e` job to `.github/workflows/ci.yml`: its own Postgres service, the Chromium that Playwright downloads, and `npm run e2e`. A failed run uploads the Playwright report. `e2e` is a required status check in the `protect-main` ruleset beside `ci`.

## [2026-12-31] update | Stricter checks around the browser tests' database

The conventions page now says that the browser tests' database name must end in `_e2e_test`, that the run stops if Vitest uses a database of the same name, and that `E2E_NOW` must never be set on a deployed service. The seed's bill without action text is now a made-up resolution, H.Res. 9001, instead of an altered H.Res. 213. Fixed the order of two sentences about CI on the infrastructure page.

## [2026-12-31] change | The page frame and design tokens

Added `page-frame.md`: how the themes switch, the reasons for the party colours and the fonts, and what a new page passes to the layout.

## [2026-12-31] update | Component tests, and themes without light-dark()

The page frame page now says why the dark colours are written twice, what the Congress switch keeps, and how a navigation link is marked. The conventions page describes the new `components` test project.

## [2026-12-31] create | Words and figures on pages

Added `page-words.md` along with the functions that write the labels, dates, seats, stage tracker, and the sentence about a bill: the wording rules and the reasons behind them.

## [2026-12-31] update | No explanations of rules in labels and sentences

The page on words and figures now says that a label or a sentence does not explain a rule, that "pocket vetoed" waits for its explainer, and that a stage's label depends on the bill's type.

## [2026-12-31] update | Stage labels without a type, and the tracker for amendments

The page on words and figures now says when to leave the bill's type out of a stage label, and that the tracker keeps "States" still to come after both chambers pass a constitutional amendment.

## [2026-12-31] update | Seats without "at large", and two sentences about stages

The page on words and figures now says why a member without a district gets only the state's name, when a sentence may name a chamber, and why the sentence for an unfinished bill says "without" and not "before".

## [2026-12-31] fix | The tracker when only the second chamber's passage stands

Corrected the page on words and figures, which treated a House bill at `passed-senate` as impossible. It can happen when the House takes back its passage, and the page now says what the tracker shows then.

## [2026-12-31] decision | What a tracker step still to come claims

A review asked that the tracker never show a chamber as to come when its passage stands. The tracker is built from the stage alone, and a stage cannot say which other passages stand, so the page on words and figures now says what such a step means and what it does not. The alternative, passing the tracker every standing passage, would make every list query read a bill's actions for a case no recorded bill has.

## [2026-12-31] create | Queries for pages

Added `queries.md` with the functions in `src/queries/`: which Congress a member is described as of, the order of each list, and the two new indexes on `bills` with their measurements. Corrected the Congress.gov API page, which suggested that `partyHistory` runs oldest first: for two current members it runs newest first. The data model page now says that `position` does not give the order of a member's parties.

## [2026-12-31] update | No guessed party, and one snapshot for each query call

The page on queries now says that a member has no party when two different ones start in the same year, that terms also go by their start year, that a function with several reads takes them from one snapshot, and why `bill_cosponsors` has an index on the member. Added the open question of storing a party record's `endYear`. The entry above speaks of two indexes on `bills`; the same migration now also adds this third one.

## [2026-12-31] update | Terms of the same year, and numbers out of range

The page on queries now says how the last of two terms that start in one year is chosen, that a member has no title or seat when the years do not settle it, when `serving` is null, and what a query does with a page, a Congress, or a bill number that Postgres would reject.

## [2026-12-31] update | Text values no row can have

The page on queries now says what a query does with a member ID, bill type, stage, chamber, or state that cannot exist, and why it does not ignore such a filter.

## [2026-12-31] create | The bill page

Added `bill-page.md` along with the first page that shows loaded data: its sections, the party split, and the allowlist for the HTML of summaries, with the new dependency `sanitize-html`. The conventions page now lists the second made-up resolution in the browser tests' data.

## [2026-12-31] fix | The label of a bill's title, and folding a summary

The bill page, the writing guide, and the plan no longer call a bill's title official, because Congress.gov's `title` is often the short title. The bill page now also says that a long summary is folded after whole blocks, lists included.

## [2026-12-31] fix | Names on the bill page are not links yet

The bill page now shows members' names as plain text until the members' pages exist. The plan's members task turns them into links. Its last page task gains a 404 page and a `Content-Security-Policy` header.

## [2026-12-31] fix | A stage that may be behind the latest action

The bill page now says which parts are from the last full load when an update is waiting, because the bill list replaces the latest action before the stage is worked out again. The page on the bill page explains the wording and why it has no date. A summary or an action whose text is blank is now treated as having none.

## [2026-12-31] fix | A reserved number that has just been used

The bill page no longer calls such a bill introduced before its detail loads. The page on the bill page says why the list and the chart still count it as introduced.

## [2026-12-31] decision | A summary is shown faithfully or not at all

Dropping a tag from a summary can change what it says, as when the cells of a table run together. The bill page now shows a summary only if every tag in it can be shown or removed without changing the words, and otherwise links to Congress.gov. No summary stored so far is affected. The page on the bill page lists the tags.

## [2026-12-31] create | The bills list

Added `bills-list.md` along with the page at `/bills`: the scale and order of the stage chart, the filters, and the sentences for a list with nothing on it. The conventions page now lists the made-up bills that give the browser tests a second page.

## [2026-12-31] update | The stage chart compares loaded bills only

Bills waiting to be loaded no longer have a bar, because theirs dwarfed the rest, and a bar is now at least 2 pixels wide. The page on the bills list says how to read the chart after this. A row now marks the stage of a loaded bill with an update waiting, with the same words as the bill page.

## [2026-12-31] fix | A reserved number that has been used has one stage everywhere

The bills list and the chart called such a bill introduced until its detail loaded, while its own page said "No actions recorded". The rule now reads the count of actions in `detail_version`, so all of them say the latter. The data model page explains the rule, and the bill page no longer has one of its own. Under a type filter, the sentence about loaded bills now counts that type, as the bars do.

## [2026-12-31] fix | Counts of stages that may be behind, and made-up bills with real numbers

The bills list now says how many of the bills it counts have an update waiting, and uses the wording for the type in force. The page on queries has new measurements, taken after the stage rule began to read `detail_version`. The made-up House bills of the browser tests had numbers that real bills have, so they moved to 90001 and up; the conventions page says how to choose a number.

## [2026-12-31] fix | A latest action without any stored actions

A bill could read "No actions recorded" beside the date of its latest action, with nothing to say that an update was waiting. Such a bill now reads "No stage determined". The data model page has the three cases, and the page on queries has a new open question about how the ingest gets into this state.

## [2026-12-31] fix | One snapshot for each page

The bills list made four calls and the bill page two, so an ingest that committed between them could give one page numbers that disagree. Each page now makes one call that reads everything in one snapshot, and the page on queries says so.

## [2026-12-31] create | The members pages

Added `members-pages.md` along with the list at `/members` and the page of each member. It says who the party figures count, how someone who changed chambers is shown, and what a member's counts of bills cover. The names on the bill page are now links, and the conventions page lists the members added to the browser tests' data.

## [2026-12-31] fix | The members' pages read once and say what their counts miss

Each of the members' pages now makes one call that reads everything in one snapshot. The sentence about a member's counts also covers loaded bills with an update waiting. The page on queries has a new open question about the address of a member's page on Congress.gov.

## [2026-12-31] fix | Members who are missing from the list or out of date

The members list showed the members loaded so far as if they were the whole chamber. It now says how many are not loaded and how many have an update waiting, and a member's own page says the same about that member. The members pages' wiki page explains when this happens and gives the number of queries.

## [2026-12-31] fix | Waiting updates to members, in ended Congresses and on bills

An update waiting for a member of a new Congress no longer makes the list of an ended one look incomplete. The bill page now says when a sponsor or cosponsor has an update waiting or was never loaded.

## [2026-12-31] fix | One note about cosponsors' details unless the numbers differ

The bill page repeated the note about members whose details are waiting under the party split. It now does so only when a member who withdrew makes the numbers differ.

## [2026-12-31] fix | Members never loaded count only in the Congress in session

New members of a Congress whose details are not loaded yet no longer make the list of an ended one look incomplete. The members pages' wiki page gives the limit this leaves, and the page on queries has the complete fix as an open question.

## [2026-12-31] create | The home page, the methodology page, and the 404 page

Added `home-page.md` and `methodology-page.md` along with the pages. The page on the frame now describes the 404 page and says when a page passes no time of the last update. The architecture page no longer says that the home page reads `heartbeat`.

## [2026-12-31] create | Security headers

Added `security-headers.md` along with the `Content-Security-Policy` header. It says why the middleware sets it, how the hash of the theme script is kept right, and which responses go without.

## [2026-12-31] fix | The methodology page on members whose details are waiting

The page now says that a bill's page also marks such members, that a cosponsor who is not loaded is still counted, and which members a chamber's number leaves out.

## [2026-12-31] fix | What the end of a Congress changes on the home and methodology pages

When a Congress ends, the home page now shows the bills left unfinished in place of the two figures that would fall to zero. The methodology page says which bills keep their stage then, defines each stage by the votes that stand, and gives the exact order of every list. The wiki pages on both explain the choices.

## [2026-12-31] fix | Bills with an update waiting when a Congress ends

The home and methodology pages said that every bill one chamber had passed becomes unfinished when the Congress ends. The ingest leaves out bills with an update waiting, so both pages now say so, and the home page counts and links those still at the two stages.

## [2026-12-31] fix | Each page's update time comes from the data it shows

The home page also read the time of the `members` source, so a failure there would have made current bills look old. It now reads `bills` alone. The methodology page shows no data and no longer gives a time. Architecture has the rule and a table of what each page reads.

## [2026-12-31] fix | One width for every page

Text blocks no longer set their own narrower widths, so paragraphs, lists, and rules share the page's edges. The page on the frame records the rule and why.

## [2026-12-31] update | The policy allows Cloudflare Web Analytics

The page on security headers says which two hosts the policy now allows and why.

## [2026-12-31] update | The look of mockup G

The page on the frame now describes the light first view, the font and its licence, type and width that grow with the window, and the pages that are not built yet. The page on design decisions records why the first look was replaced. Conventions says why Biome leaves out the mockups.

## [2026-12-31] fix | What the review of the new frame found

The page on the frame now says that type follows the text size set in the browser, that a page without data has no footer, where the brand colour may be used for text, and in which order the header is focused on a narrow screen.

## [2026-12-31] fix | The current link in forced colours, and one-paragraph sections

The page on the frame says why only the current navigation link has a line, and that a methodology section with one block keeps the full width.

## [2026-12-31] fix | The fonts are named by their contents

The page on the frame says why the font files moved from `public/` to `src/assets/`.

## [2026-12-31] add | Search for bills and members

A new page says what a search covers, how a query is read and matched, and how long the queries take. The page on the frame says where the field stands in the header and why it moves at 1664px. Queries and Architecture have the new function and the sources of its update time.

## [2026-12-31] fix | A bill's number finds that bill alone

The page about search says that nothing else is searched when the query names a stored bill, and why. Architecture has the source of the update time in that case.

## [2026-12-31] fix | What the review of search found

The page about search now says that an apostrophe matches only an apostrophe, that accents are ignored in names and not in titles, and why, and that the results page says when only the first 8 words were used. Its query times were measured again. Architecture says why the update time covers both sources when one group is empty.

## [2026-12-31] update | The dates a bill passed each chamber and became law

Data model says what each of the five new dates means, when one is null although the stage suggests otherwise, and when to raise `MILESTONES_VERSION`. Architecture says how a run fills the dates of bills stored earlier, why those batches are committed on their own, and how long it took.

## [2026-12-31] fix | What the review of the milestone dates found

Data model says that a law has a date whenever an action carries one, how the dates and the stage can differ on failed votes, and what to do about the dates after a rollback. Architecture says which locks a batch of milestone dates holds and why it skips a bill that is being written.

## [2026-12-31] update | The home page as the front page for all three branches

The page about the home page is new: the last 30 days in eight cards and a chart, the trackers, a column for each branch, and the seats, with the reasons for what differs from the mockup. The bills list has a section on its dates, and Queries says where the meaning of each event is written. The methodology page, the members pages, the page on the frame, the table of footer sources in Architecture, and the conventions on the test data follow the change.

## [2026-12-31] update | Corrections from the review of the home page

The home page's page says which count each loading note uses, why only the number of laws is green, and how long the note on a new Congress stays. The bills list's page says which bills the sentence on missing dates counts.

## [2026-12-31] fix | Bills with an action are counted from their stored actions

The first card of the home page went by each bill's latest action, so its count for the 30 days before was too low. The home page's page gives the new rule, which bills the card leaves out, and what a second passage does to the other cards. The bills list's page says why a row can show a date after the range, and Queries has the measurements for the new index.

## [2026-12-31] fix | Dates from older rules are not counted

The page on the home page says that the cards and the bills list count only dates filled by the current version of the rules.

## [2026-12-31] check | The redesign and the first full load, on the live site

Every bill of the 119th Congress was loaded by the run that ended at 16:52 UTC, with none waiting and none failed. The run at 16:30 UTC had filled the milestone dates of 20,970 bills.

After the home page went live at 17:15 UTC we checked it in a browser at 2560, 1280, and 390 pixels wide, and at 2560 in the dark theme. Nothing scrolled sideways and the browser reported no breach of the Content-Security-Policy. For each of the five cards, the number on the page was the total of the list its link opens: 1,198 bills with an action, 786 introduced, 332 passed a chamber, 121 became law, and 11 failed a vote, for December 2 to 31. The bills list held 272 laws with a date since January 3, 2025, and 272 bills at a law stage, so no law lacks its date. The tracker showed the same 272.

We also compared a sample of pages with the Congress.gov API. For ten bills (H.R. 1, H.R. 139, H.J.Res. 93, H.Con.Res. 14, H.Res. 214, S. 1077, S.J.Res. 33, S.Con.Res. 22, S.Res. 29, H.Res. 713) the title, the latest action and its date, the sponsor, and the number of cosponsors who have not withdrawn agreed, and for the two we looked at more closely every action's text was on the page. For eleven members (F000479 and every sixtieth of the 557 on the list, by Bioguide ID) the name, party, state, and chamber agreed. The API's count of sponsored bills covers a member's whole career, so we counted its entries for the 119th Congress for four members, and each equalled the page: 30, 13, 148, and 47.

Not checked: Safari, a screen reader, and a forced-colours mode.

## [2026-12-31] update | The last 30 days across a change of Congress

The home page's cards and chart now count both Congresses for the first 60 days of a new one, unless the address names a Congress. The home page's page gives the exact rule, the links to a list for each Congress, and the alternatives we rejected. The methodology page has the rule for readers. Conventions describes the second database and the later clock of one browser test.

## [2026-12-31] fix | What the review of the two-Congress count found

The home page's page says that every counted Congress has a link, that the switch marks none while two are counted, and which late actions the rule stops counting. Page frame says when the switch marks no Congress, and Conventions that the two databases of the browser tests must differ.

## [2026-12-31] add | The House's roll-call votes

A new source, `votes`, loads them from the Congress.gov API. The new page Roll-call votes describes it. Data model has the three tables and the rules for a vote's kind and outcome, Congress.gov API has the three endpoints, and Architecture says how the source shares the limits and the handling of failures with `members` and `bills`. Nothing has been loaded from the live API yet.

## [2026-12-31] update | Elections, member IDs, and failed votes

Roll-call votes says how the election of the Speaker is stored, that votes which failed in the last run are fetched last, and that stored votes are classified again when the rules change. Data model has the kind `election` and the cast `other`, and says that a position keeps its Bioguide ID when the member is not stored. Architecture names the second source that writes before its first request.

## [2026-12-31] update | Incomplete and malformed votes

Roll-call votes lists every reason for rejecting a vote, including a list of members that does not match the API's totals, and says what is and is not guaranteed about votes that keep failing. Data model has the tighter rules for vetoes, for accepting the other chamber's text, and for negated results. Architecture says when a run of `votes` fails.

## [2026-12-31] add | The Senate's roll-call votes

The `votes` source now also reads the Senate's XML files. Roll-call votes describes the three files, how a run fetches them, how senators are linked to members, and why a fault in them does not fail the run. Data model says what the columns hold for a Senate vote, and Architecture names the limits that differ. Nothing has been loaded from the live site yet.

## [2026-12-31] fix | Amendment votes, votes on many nominations, and senators who have left

Checked against files recorded after the first version. Roll-call votes says where the bill of an amendment vote comes from, what the file of a vote on many nominations looks like, which of the two questions is stored, and by what rule a senator who has left is matched by name. It has a new section on known limits. Data model has the changes to the rules for a vote's kind, which are now version 2.

## [2026-12-31] update | Tied votes, moved menus, and blank IDs

Roll-call votes says where a tie-breaking vote is stored and which votes were tied, when a missing menu stops the Senate half, which references in a file are decoded, how large a response may be, that a blank ID never links a senator, and that the first name decides between two senators of one state with the same last name. Data model has the two new columns and the narrower rule for motions to concur.

## [2026-12-31] fix | Paired votes, first names, and votes that keep failing

Roll-call votes says how the Senate writes a paired vote, that a senator's first name is always compared when matching by name, that only votes failing for the first time can fail a run that stores none, and that a House vote whose legislation number is not a bill's number is stored without a bill. Data model has the paired vote among the casts, and Architecture the changed rule for failures.

## [2026-12-31] fix | Sessions that have not begun

Roll-call votes says what both sources answer for a session that has not begun, from which day a second session is asked for, which answers for a Senate menu skip a session, and when the same answers stop the Senate half.

## [2026-12-31] add | The votes pages

The new page describes the list of votes and the page of one vote. Queries for pages has the order of votes and the measured times. Architecture says how the time in the foot is found when the Senate's half of a run stopped. Page frame has the new width at which the search field joins the links, because "Votes" is now in the navigation. The methodology page has a section on votes, and Conventions says where the votes of the browser tests come from.

## [2026-12-31] update | Votes on the pages of bills and members

The bill page has the section on roll-call votes, and says why the note about a waiting update excepts them. The members pages have the section on a member's votes: which Congress it covers, what "Voted" includes, and why there is no share. The votes pages say how a list limited to a member shows what the member cast. Queries for pages has the order of a bill's votes, the number of queries for both pages, and the measured times.

## [2026-12-31] fix | The words and sources of the votes pages

The votes pages have the new label "Vote to pass", the sentence for a vote on several nominations, and where the text in a row comes from. They no longer say that veto overrides get a heading of the site's own, which was wrong. They also say which Congress a list for a bill shows, and that its foot goes by the chambers the filters allow. Words and figures on pages has the rule against "final vote".

## [2026-12-31] update | Votes on the home page

The home page has what the cards "Roll-call votes" and "Members voting" count, why the share is worked out from sums, and why its line has gaps. Its footer now covers votes too. Queries for pages has the new number of queries and the times before and after, and the methodology page has an entry for each card.

## [2026-12-31] fix | Votes on the pages of bills and members

The bill page says which ten votes it shows when there are more. The members pages have the new label "Roll-call votes that list this member" and why the old one was wrong, the line for Delegates and the Resident Commissioner, and the link to the votes of the Congress before. The votes pages say how a member's cast is worded, which chambers the foot goes by for a member or a kind, and which Congress a list for a bill shows. The methodology page says whom the House's record lists.

## [2026-12-31] fix | The year of a vote, the Congress of a bill's votes, and House votes that may be behind

The votes pages say that the year in a vote's short name is its session's, that a bill always decides the Congress of a list of its votes, and that the switch leaves the bill out, which Page frame says too. Architecture says that either half of a run of `votes` may be behind, and that every reason to stop counts, the cap included. Before, only the Senate's half was read and its cap was not counted. Roll-call votes, the home page, and the methodology page say the same.

## [2026-12-31] fix | Late votes on the pages of bills and members, and the order of names in a vote

The bill page, the members pages, and Architecture say that a chamber whose votes may be behind is named whichever votes are stored, and that a bill without a stored vote then has the section on votes. The votes pages say in which order the names in a vote are and why the House's need sorting, and so does the methodology page. Conventions says that the last run in the second database of the browser tests stopped early.

## [2026-12-31] fix | Votes of two sessions on one day, and pending votes

Queries for pages says that the newer session comes before the higher number on one day. Roll-call votes says exactly what makes a chamber's votes count as behind: a stop, a pending vote, or an entry of the list that could not be read. Before, a run that nothing stopped counted as complete although a vote had failed in it. The sentence in the foot now says "last loaded in full" and not "without a stop", because a run without a stop can leave votes out. Architecture and the methodology page say the same.

## [2026-12-31] fix | One failing vote no longer marks a whole chamber as behind

Architecture and Roll-call votes now tell two cases apart. If a chamber's half of the last run stopped, the pages say that its votes may be behind, as before. If it only could not load some votes, only pages that show votes of that chamber say so, with the number, and their time does not change. The time of a page without votes no longer depends on them. The bill page, the members pages, the home page, and the methodology page say the same.

## [2026-12-31] fix | A stop is dated from the last run without one

Architecture says that the time given after a stop is that of the last run in which that chamber's half did not stop, even if it left a few votes out. The sentence in the foot says "last loaded without a stop" again, because such a run is not always "in full". The methodology page says the same.

## [2026-12-31] fix | The home page before votes are loaded, and the link under "Members voting"

The home page says that its footer leaves votes out until a run of `votes` has succeeded, and why the links under "Members voting" say that they list all roll-call votes. Architecture has the first in its table of sources.

## [2026-12-31] fix | What a votes list is missing, and bills of a Congress that has not begun

The votes pages say that a `bill` of a Congress that has not begun is no limit. Before, the list of the current Congress was empty under a line that named the bill. A Congress without stored votes has a sentence about votes only, because the site can have its bills and members. Architecture says that the pages give both the votes that could not be loaded and the entries that could not be read.

## [2026-12-31] update | pnpm and worktrees

Conventions says that pnpm is the package manager and where its version is pinned, how install scripts are allowed, how `E2E_PORT` moves the browser tests' ports, and how worktrees get their own test databases and what stays out of them. Infrastructure says how Railway installs with pnpm and why the start commands still use npm.

## [2026-12-31] check | Vote pages live

After pull request 37 was deployed: `/votes`, two vote pages, three filtered lists, a bill's page, a member's page, and the methodology page answered 200. The home page, the votes list, a vote, a bill, and a member were opened at 2560 and 390 pixels wide with no sideways scroll and no console error. `/votes` counts 1,744 votes, the 745 House and 999 Senate votes the loader stored. The first load in production took four runs for the Senate, from 15:00 to 16:30 local time; 29 Senate votes failed in the third run and were stored in the fourth. The dark theme, Safari, and screen readers were not checked on the live site.

## [2026-12-31] update | The first pnpm deploy

Infrastructure says what the build log of the first pnpm deploy shows: where Railpack takes pnpm's version from and the install command it runs. Both services built and started, and five pages answered 200 afterwards. `scripts/worktree.sh` was run for the first time after the merge: the worktree it made passed `pnpm run check` and `pnpm run e2e` while using its own databases and ports.

## [2026-12-31] add | Topics

Topics is new: 32 plain labels, one for each of the Library of Congress's policy areas, the pages `/topics` and `/topics/<slug>`, and the topics a search finds. Search, The bills list, The bill page, The methodology page, and Queries for pages say where they appear.

## [2026-12-31] update | How the parties voted

A new wiki page covers `/votes/parties`: the definition of a party-line vote, the choices the definition left open, and the measured time. The methodology page has a section with the definitions.

## [2026-12-31] update | Bills by the sponsor's party

Bills by party is a new page on `/bills/parties`. The bills list says how its new filter by the sponsor's party works and why the sentence on bills waiting ignores it. Queries for pages names the function that gives every member's party in a Congress. The methodology page has a section on what the new page counts.

## [2026-12-31] update | How each member voted

The page on how the parties voted now also covers `/votes/members`: why Independents have no share, how members are told apart, the layout on a phone, and the measured times. The methodology page has the definitions. It no longer says that the site makes no share of a member's votes, only that a member's own page makes none.

## [2026-12-31] fix | The newest vote of a member

The page on how the parties and members voted now says which of two votes on one day is the newer, that votes cast as an Independent are not in a share, that a share of nearly all votes is never shown as 100.0%, and that the page mentions rows of senators without an ID.

## [2026-12-31] add | The Federal Register

Federal Register is new: its API and the source `presidential-documents`, which loads what the president signed. The data model has the new table, and architecture the fifth source. The first complete load into the development database stored 692 documents.

## [2026-12-31] fix | What a run of the Federal Register loader may claim

Federal Register says that a run fails at the deadline and why the other sources do not, that the check for a gap counts each document once, which fields a document can lack, and what the new counts `malformedFields` and `unlisted` mean. Architecture names the exception to its rule on the deadline.

## [2026-12-31] update | The president's page

The president's page is new: `/president`, with what counts and the source of each definition. The home page has the tracker of executive orders, and architecture the sources of both pages. Of the 692 documents in the development database, 689 are the current president's. The wording rules now let the president's page give the president's name.

## [2026-12-31] update | When the numbers of documents may be off

The president's page says what the notes on unreadable and unlisted documents mean and why they stand beside the numbers. Queries for pages now also names `partyVotesPage` and its file.

## [2026-12-31] fix | What the president's page may claim

The president's page says how the current president is chosen, which doubts about the numbers get a sentence, how the parts of the chart differ, and that the definitions of the kinds wait for Ryan's approval. Federal Register says what happens when the president changes, and corrects the claim that runs fail until the new president's first document. The home page's President column now says what the president's page has. Words and figures and the methodology page name the exception for the definitions.

## [2026-12-31] update | Links to the topic and party pages

"Topics" is in the header, and the home page's Congress column links to the bills by topic and by party and to how the parties and each member voted. Page frame describes the line of links that the pages about bills and the pages about votes now share, and why the gaps in the header are smaller and its lower breakpoint moved from 1120px to 1200px. The wiki pages on the home page, the bills list, topics, and the party votes say where the links are, and the search page's text now names topics. The 404 page marks no navigation link, and the Congress column without a bill says that the site has no bills, not that it has no records.

## [2026-12-31] add | Tables for money, courts, and nominations

Data model has a section on eight tables that migration 0012 adds before their sources exist, so that three sources can be built side by side: what each holds, and why the courts tables have no votes and there is no table of agencies.

## [2026-12-31] fix | A list that skips records fails the run

The Congress.gov API page has a new section on lists that skip records: what was measured, that a run of `bills`, `members`, or `votes` now ends as failed when a list has fewer different records than its `count`, which work it still keeps, and what that check cannot find. It no longer says that the bill list comes newest first or that its default order cannot skip a bill. Architecture describes `IncompleteRun`, which commits what a source wrote and records the run as failed with a summary, and the page on roll-call votes says when a list fails a run.

## [2026-12-31] fix | Who is president, and what the pages say without one

The president's page says that only signing dates in the term decide who is president and which case is left, that a date which is too early cannot be detected, and what both pages say when no stored document names a president. Federal Register says that a publication date in the future rejects the document. The source table no longer says that CRS report 98-611 explains what a determination is for.

## [2026-12-31] fix | One document cannot change the president

The president's page says when the newest signing date decides who is president and when the number of documents does, why two documents are needed, and which mistakes are still not caught. Federal Register says when the pages change to a new president.

## [2026-12-31] fix | Undated documents that name another president

The president's page says that such a document always gets the sentence on other presidents, also after a real change of president, and why.

## [2026-12-31] update | Links that leave the site

Page frame says how a page links to another host, and which test fails on a link that does not say it leaves the site.

## [2026-12-31] add | Design system

Design system is new: a colour for each section of the site, where colour may and may not be used, the icons, and the shared pieces. Page frame and the home page no longer describe black rules and a grey line for the Senate.

## [2026-12-31] update | Where a page leads

Page frame describes the breadcrumb, the cards under "Keep exploring", and how to choose them. The links between related pages are now cards.

## [2026-12-31] update | What answers the pointer and the keys

Design system says how cards, rows, filters, and charts react, and when a number may be a link.

## [2026-12-31] update | Diagrams

The stage tracker and the stage chart have arrows, a vote's page has a bar with the share that was needed, and the president's page draws the bills that became law or were vetoed as branches. The bills list, page words, votes pages, and design system say what each may show. The methodology page starts with links to its sections, and a test keeps them the same as its headings.

## [2026-12-31] fix | The trail keeps the Congress

Page frame says that the trail's first step keeps the Congress of the page.

## [2026-12-31] fix | Links that cover a row

Design system says why a link never covers a table row, and why a title stays above the link that covers a card or row.

## [2026-12-31] fix | Colours of the sections, and arrows that skip a step

Design system has new colours for Agencies and for the president in the dark theme, with the measured distance from the parties' colours. It also says which steps a diagram draws and how a chart reacts to the keys. The bills list, votes pages, and page frame say what changed in the stage chart, the result bar, and the cards.

## [2026-12-31] add | Who won and how the justices voted

Supreme Court has a section on the Court's docket pages: what is stored, when a page is read, the values of the result and the positions, every reason for a null, the counts of a run, and how to confirm the roster of justices. Data model and Architecture say what changed for them. The index now has a line for Supreme Court.

## [2026-12-31] fix | A worktree slot can be taken only once

Conventions says that `scripts/worktree.sh` now refuses a slot another worktree has, and why.

## [2027-01-01] fix | Docket pages that never give an entry

Supreme Court says how long an opinion waits after each failed request for its docket page, when a run stops asking, and how it finds out whether the site or the pages are at fault. Architecture names that failure too.

## [2027-01-01] add | Explainers

Explainers is new: the source that has a model explain each Supreme Court opinion. It needs `EXPLAINERS=on` and a key, stores each paid answer as it arrives, fails the run for a fault of the account instead of marking opinions, and takes nothing for its API client from the environment. Architecture names it as the second source that writes outside the run's transaction, and infrastructure names its two variables.

## [2026-12-31] update | The money page is part of the site

The money page has a link in the navigation, a part of the home page, cards on the president's page and the budget topic, and a section on the methodology page. Its wiki page says where the definitions come from, when the chart leaves a record out, and why no fiscal year is called "so far". Page frame has the new spacing of the links, and design system the new dark value of `--line2`. The index now lists the money page and Treasury.

## [2026-12-31] add | The courts page

The courts page is new: what it counts, what it must not say, how the bench is drawn, and what to change when the Court's membership changes. The home page describes the Courts column and the tracker of the Supreme Court's opinions, the methodology page lists its new section, and architecture gives the sources of both pages.

## [2027-01-01] fix | The courts page and a run that failed after it stored the lists

The courts page says which run its counts and its months go by, which is the last one that stored the lists, also if it then failed, and why the time in the foot stays that of the last success.

## [2026-12-31] feature | The nominations page

New page on `/nominations`: what counts, what the shares are of, and when a number may be off. The methodology page has a section for it, and the home page a link under Agencies. The index now also lists the page on the nominations source.

## [2027-01-01] update | Results and votes on the courts page

The courts page says what a card shows for each thing the docket's entry does not give, why a winner is named only "at the Supreme Court", and why the chart of splits does not describe a whole term. The home page has the result of the newest opinions, and the methodology page its rules.

## [2027-01-01] fix | Several cases with one result, and readings of older rules

Supreme Court says that an entry which gives several cases the same result has that result and no winner, which is version 3 of the rules. The courts page says that it shows only what the rules of this release read.

## [2027-01-01] fix | Two sentences on a card that did not hold in every case

The courts page says which cases the sentence on a result without a winner covers, and that a card has no reading until the next run has read the stored entries again, which it does first. Supreme Court says why that step has a transaction of its own.

## [2027-01-01] update | The first stage of the poster design

Every page has the new colours, type, header, title, and the metro line of its section. Design system is rewritten for the line colours and their readable accents and has new sections on the metro lines and on the blocks for one fact. Page frame has the font, the header with five links, the title on colour, and how filters pass along the line, which replaced the row of related pages. Decisions records the choice, and the pages on the home page and the nominations are brought into line.

## [2027-01-01] update | The home page in the poster design

The home page is rebuilt as chapters with four metro lines. The home page is rewritten: the eight cards with `?show=`, the trackers, and the three columns are gone, and the newest votes, the topics, the members far from the norm, the orders by month, the justices' splits, and the debt by year are new. Design system has a section on the trunk of the home page. The days that an event counts moved to the bills list, whose filter still uses them. Queries has the new number of reads, 21, and the time.

## [2027-01-01] update | A page shows the newest Congress with records

On January 3, 2027 most pages would have said that the site has no records. Each kind of record now moves to the new Congress when its first record arrives, on every page, and a sentence says so until then. [Queries](queries.md#which-congress-a-page-shows) has the rule, and [the home page](home-page.md#the-start-and-end-of-a-congress) how its parts use it.

## [2027-01-01] update | Explanations on the home page

The home page explains a few words and votes in fixed sentences that Ryan approved. [The home page](home-page.md#explanations) says when each is shown, and why the mockup's sticker on 60 votes is left out.

## [2027-01-01] update | The list of votes in the poster design

`/votes` is rebuilt as a stretch of the line of Congress. The votes pages say how the band, the phone's control for the kinds, and the stops work, and when the callouts, the stickers, and the months of party-line votes are shown. Queries has the new number of reads, 6, and the time. Conventions counts the servers that the browser tests start.

## [2027-01-01] update | Cost estimates of bills

The `bills` source stores the Congressional Budget Office's estimates that Congress.gov lists on a bill, in the new table `bill_cost_estimates`. [Data model](data-model.md#bill_cost_estimates) says why a bill also records whether the list was read.

## [2027-01-01] update | The bill page in the poster design

The page of one bill is rebuilt as chapters along one metro line, with the bill's steps as stations. The bill page is rewritten for the new chapters, how the line is drawn, the cost estimates, and the counts under "For scale". Queries has the new number of reads, and Words and figures on pages says how the steps are drawn now. The methodology page has an entry on cost estimates.

## [2027-01-01] fix | Cost estimates that cannot be read, and the counts on a bill's page

A cost estimate in an unexpected form no longer keeps its bill from loading, and one that Postgres rejects no longer stops a run. Data model says what `cost_estimates_loaded` means for such a bill, Integration with the Congress.gov API and Architecture name the new fields of a run's summary, and The bill page says what the reader sees. The bill page also says which label a stage has under "For scale", and that a bill left unfinished has no such chapter.

## [2027-01-01] update | One reload of bill details for cost estimates

Migration `0017_reload_cost_estimates` marks every bill loaded before cost estimates were stored to have its details loaded once more, because a bill that Congress.gov never lists as changed again would otherwise never get its estimates. Ryan approved the reload on 2027-01-01. Until a bill is loaded again, its page has the note that an update is waiting, and an unfinished bill of an ended Congress keeps its last stage.

## [2027-01-01] update | The page on money in the poster design

`/money` is rebuilt as stops on the line of Money, with the debt and the fiscal years as charts as wide as the page. The money page says what each callout compares, when it is left out, and how a surplus and a deficit are told apart. Page frame and design system have "Keep going" as a piece that two pages share, and the methodology page explains the median and the change of the debt for each day.

## [2027-01-01] fix | Widths between two layouts

At a width such as 699.33 pixels the home page had none of its lines, and at 767.9 pixels the list of votes showed both the phone's control for the kinds and the open list of links. Conventions has the rule for queries on a width.

## [2027-01-01] update | The president's page in the poster design

`/president` is rebuilt as a stretch of the president's line. [The president's page](president-page.md#the-parts) says how the filter changes the chart, where `#list` leads, and when the parts about the whole term are shown. Queries has the new number of reads, 6 on the first page and 5 on others. The methodology page says what the new figures count.

## [2027-01-01] fix | The president's page in the built site, in forced colours, and with few documents

[The president's page](president-page.md#the-parts) says why `president.css` imports `votes.css`, what its hollow shapes show, and why the parts about the whole term keep all three stretches of the list. It also says which documents the stickers and the shares compare. Conventions has the ports of the browser tests' servers.

## [2027-01-01] update | The courts page in the poster design

`/courts` is rebuilt as a stretch of the line of the courts, with an opinion at each stop. The courts page says in which order its parts come, when each callout is shown, and how the justices stand in groups by position, which replaced the drawing of the bench. It now shows the explainers that are stored, so Explainers says that a text is public once it is stored. Queries has the new number of reads, 7, and Conventions the sixth server of the browser tests.

## [2027-01-01] fix | The courts page in forced colours and with few records

The drawings of the courts page have the colours of the system in forced colours, and what is hollow in them has the colour behind it. The courts page says this, which queries are left out for an empty list, when a justice is left out of the shares, and which sources are shown.

## [2027-01-01] fix | Months without a number, and styles that do not depend on their order

The key of the chart by month on the courts page says why a month has no number. The courts page also says that its styles may not compete with those of the components.

## [2027-01-01] fix | The order of the styles of the courts page

The courts page says why `courts.css` imports `votes.css`, and that the colours of its parts are checked in the built site.

## [2027-01-01] fix | Ties on either side of a median

Two shares equally far above and below the median did not count as a tie, because their distances were compared as floating-point numbers. The courts page then named one justice, and the home page and the page on votes did not count the other member. [The home page](home-page.md#far-from-the-norm) says how distances are compared now.

## [2027-01-01] fix | No explainer of another text under an opinion

The courts page showed whatever explainer was stored under an opinion's number, also after the Court had revised the opinion, after the instructions had a new version, and for another case that got the number. [Explainers](integration-explainers.md#when-a-text-is-shown) says when a text is shown now, and which texts that are still right this hides for a time.

## [2027-01-01] fix | The day of the last read in a term without an opinion

The courts page gave the day of an old last read only beside the chart by month, which a term without an opinion does not have. The courts page says where the sentence stands then.

## [2027-01-01] fix | The courts page leads to nominations of judges only if there are any

"Keep going" on the courts page led to the nominations under "The Judiciary" even if the Congress shown had none. The courts page says where it leads then, and that this takes one read more.

## [2027-01-01] fix | No part of a term counted as the whole of it

Several places on the courts page gave the number of opinions the site has as the number in the term or on the Court's list, also when the last read was before the end of the term or an opinion could not be read. The courts page has the rule for every number about a term.

## [2027-01-01] fix | The home page does not count a part of the Court's term as the whole

The home page gave the number of opinions the site has as the number in the last complete term, also when the lists were last read before its end or an opinion could not be read. [The home page](home-page.md#the-terms-of-the-court) says what it says instead.

## [2027-01-02] fix | A short outage of a feed is not reported as a crash

Congress.gov did not answer for about 90 minutes in the night of 2027-01-02, and Railway reported three runs as crashes. [Architecture](architecture.md#the-exit-code) says which failures of a source now leave the exit code at 0, why the limit is 6 hours, and which outages still give 1.

## [2027-01-02] update | The list of members in the poster design

The list of members has the look of the other rebuilt pages, with its members divided by letter and two callouts. [The members pages](members-pages.md#the-list) says what each part counts, when the callouts are left out, and why there is none on how far a state is from the median.

## [2027-01-02] update | The page of a vote in the poster design

`/votes/119/house/2/74` and the other pages of one vote are rebuilt as a stretch of the line of Congress. The votes pages say in which order the parts come, when the line goes under the result bar, when the page says that a vote was a party-line vote, and where "Keep going" leads at the start of a Congress.

## [2027-01-02] update | The nominations page in the poster design, on the president's line

`/nominations` is rebuilt as a stretch of the president's line and moved from the section Agencies to the president's. [The nominations page](nominations-page.md#the-line) says where the line goes into the ground, how the marks show the colour behind them, when the two stickers are shown, and where the last stop leads in a Congress without a Senate vote on a nomination. Design system, the votes pages, and the president's page say where the lines meet now. Conventions says which ports the browser tests use.

## [2027-01-02] fix | Twenty ports for each worktree's browser tests

`scripts/worktree.sh` now spaces the slots twenty ports apart. The specs of the list of bills and of nominations use offsets 10 and 11, which were the first two ports of the next slot, so the browser tests of two neighbouring worktrees could answer each other. See [conventions](conventions.md).

## [2027-01-02] update | The list of bills in the poster design

`/bills` is rebuilt as a stretch of the line of Congress, with the stages of the chart as its stations and a bill at each stop. The bills list says when its two facts are shown, why the chart has no tunnel, and where the next stops lead in a new Congress. The last of them is the nominations, where the line meets the president's. Queries has the number of reads.

## [2027-01-02] update | When the most cosponsors are far from the norm

The list of bills called any bill that alone had the most cosponsors far from the norm, even one cosponsor beside a median of zero. It now follows the rule of the page on money, which both share in `isFarFrom`. Recorded it in the bills list and money pages.

## [2027-01-02] fix | The number of bills covers neither its words nor the picture

With a count of five digits the comma covered a letter of the words under it, and on a phone the digits stood on the photograph. [The bills list](bills-list.md#the-poster-design) says how the number gets its place and size.
