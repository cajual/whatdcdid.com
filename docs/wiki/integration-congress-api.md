# Congress.gov API

Members, bills, and the House's roll-call votes come from the Congress.gov API, version 3, at `https://api.congress.gov/v3`. `src/congress/client.ts` sends the requests, and `src/congress/schemas.ts` checks each response and turns it into the values the tables store. The `members` and `bills` sources use both. The schemas for votes are in `src/congress/votes.ts`.

The facts about the API on this page were checked against the live service on 2026-12-30, unless the text says otherwise.

## Endpoints

| Path | What it gives | Schema |
| --- | --- | --- |
| `/member/congress/{congress}` | Every member of a Congress, a few fields each | `memberListPage` |
| `/member/{bioguideId}` | One member, with terms and party history | `memberDetail` |
| `/bill/{congress}` | Every bill of a Congress, a few fields each | `billListPage` |
| `/bill/{congress}/{type}/{number}` | One bill, with counts of its actions, cosponsors, and summaries, and its cost estimates | `billDetail` |
| `/bill/{congress}/{type}/{number}/actions` | The bill's actions | `billActionsPage` |
| `/bill/{congress}/{type}/{number}/cosponsors` | The bill's cosponsors | `billCosponsorsPage` |
| `/bill/{congress}/{type}/{number}/summaries` | The bill's official summaries | `billSummariesPage` |
| `/house-vote/{congress}/{session}` | Every House vote of a session, a few fields each | `houseVoteListPage` |
| `/house-vote/{congress}/{session}/{roll}` | One House vote, with its question and party totals | `houseVoteDetail` |
| `/house-vote/{congress}/{session}/{roll}/members` | How each member voted | `houseVoteMembers` |

[Roll-call votes](integration-votes.md) describes the last three. The API has no endpoint for Senate votes, which come from [the Senate's own files](integration-votes.md#the-senates-files).

Lists come in pages, except the members of a vote. The client asks for 250 results a page and follows the `pagination.next` address until a page has none. [A list can skip records](#a-list-can-skip-records) says what can go wrong and how a run notices.

## The key

The key is the environment variable `CONGRESS_API_KEY`, free from [api.congress.gov/sign-up](https://api.congress.gov/sign-up/). It is sent in an `X-Api-Key` header and never as the `api_key` query parameter, so it cannot appear in a URL. The client also refuses a `next` address on any other host and does not follow redirects, because either would send the key to someone else.

`loadIngestEnv` in `src/env.ts` requires the key, and `loadEnv`, which the web server uses, does not. Without a valid key the ingest command exits before any source runs. The command passes the key to `sanitizeError` as a secret, which removes the key's value from an error wherever it appears, before the error is stored or printed.

## Limits

The `x-ratelimit-limit` header gives our key 20,000 requests an hour. The API's documentation says 5,000. Over the limit, the API answers 429 with the code `OVER_RATE_LIMIT`. The public `DEMO_KEY` works but allows ten requests an hour.

Each client is created with a budget, the number of requests it may send. Every request counts, including one that fails, and it counts before it is sent, so calls that overlap cannot exceed the budget. When none are left, the client throws `RequestBudgetExhausted` without sending anything, so a source can stop there and leave the rest for its next run. A list is fetched whole or not at all: if a page fails or the budget runs out partway, the pages already fetched are discarded and their requests stay spent. A source's budget therefore has to cover its longest list with room to spare. The longest is the bill list of a whole Congress, about 85 pages, against a bills budget of 6,000.

Requests are fast: over 368 sent one after another, the median took 0.11 seconds and nine in ten took under 0.6 seconds. The first run of `members`, the same day, averaged 0.14 seconds a request over 500, including the time to store the results. The API can be much slower: that evening the first run of `bills` averaged 1.8 seconds a request over 655. It answers requests sent side by side without slowing down much, so the sources fetch [eight records at once](architecture.md#eight-records-at-once).

## When a request fails

The client does not retry, because the next scheduled run is the retry. It throws a `CongressApiError` that names the status and the path. Its `isTransient` is true for a 429, a 5xx, a timeout, or a lost connection, which may be gone by the next run. It is false for any other status and for a response that does not match its schema, because those need someone to look at them.

The schemas reject a bill type or a chamber they do not know instead of guessing. The member schemas reject a Bioguide ID with anything but letters and digits, because the ID becomes part of a request's path and of a link. They do not require the usual letter and six digits, which the API does not promise. They also reject a bill with two sponsors, because the table holds one and dropping the other would be wrong. We have not seen such a bill.

## What the responses do that you might not expect

**Dates**

- `fromDateTime` must look like `2026-12-30T18:00:00Z`. With milliseconds the API answers 400.
- `fromDateTime` compares exact times, although the bill list shows only a date. It appears to filter on a time later than the `updateDate` a bill shows, by up to about an hour in the bills checked. Asking for changes since an instant therefore also returns some bills stamped before it, and we saw none stamped after it that were missing.
- A bill's `updateDate` can move when its actions and cosponsors have not changed. Of four bills read twice, 28 minutes apart, two had a newer date and nothing else new in those lists. Nobody has shown that the date moves every time a bill gains an action or a cosponsor.

**Lists**

- Listing bills in the order of their update date can skip some, in either direction. One scan of 21,060 bills with the oldest update first missed 57. We put that down to bills that changed during the scan, which move to the end and shift the later ones up, but bills with the same date may also have been the cause. [A list can skip records](#a-list-can-skip-records) has the measurement with the newest first.
- The default order of the bill list is not newest first. On 2026-12-31 the list of the 119th Congress began with bills updated on 2026-09-19, 2026-03-21, and 2026-12-10, roughly in the order of their numbers. The API does not say what the order is, so it could change. The member list came with the newest update first.
- A Congress that has not started answers 200 with an empty list. The 120th did.

**Bills**

- `number` is a string of digits, and `type` is in upper case.
- A reserved number is a bill number set aside for a party leader, such as H.R. 16 of the 119th Congress. It has a sponsor and an introduced date but no latest action: `latestAction` is `null` in the list and absent from the detail. The detail also has no `actions`, `cosponsors`, `summaries`, or `policyArea`. Asking for those three lists anyway returns 200 with an empty list.
- The same event can appear twice among a bill's actions, once from the chamber and once from the Library of Congress, with different values of `actionCode`.
- `cboCostEstimates` is a list inside the bill's detail, and the key is absent when the list is empty. Each item has `title`, `description`, `pubDate`, and `url`, and no amount. The titles can hold HTML entities. The schema accepts only addresses on `www.cbo.gov`. The office's own site blocks automated readers, so nothing is read from it. The shape is taken from the recorded details of H.R. 1, which has nine, and H.J.Res. 1, which has one. Two bills prove little, so an estimate in another form is left out, and the rest of the bill still loads. The run's summary has `droppedEstimates`, how many were left out, and `droppedEstimateIds`, the first ten bills with the number for each. If that number rises at once, the API has changed the form.
- `recordedVotes` is there only when an action has a roll-call vote. Of the other action fields we store, only `actionTime` and `actionCode` were ever missing in the 1,143 actions of 240 bills read on 2026-12-30 (H.R. 1 to 120 and S. 1 to 120 of the 119th Congress). The same day, the client parsed 1,082 live responses without a failure: the current member list, 150 member records, and the details, actions, cosponsors, and summaries of about one bill in six from the first page of each bill type. An action's `text` can be missing too: the introduction of H.Res. 214 of the 119th Congress has none, and the public bill status files show 28 such bills in the 119th. The schema returns null for it and the column allows null. Inside `sourceSystem`, the Senate's actions on H.R. 1 have a name and no `code`.
- A cosponsor who withdraws stays in the list with a `sponsorshipWithdrawnDate`. The `count` leaves them out and `countIncludingWithdrawnCosponsors` includes them. For H.R. 139 the two are 34 and 35.
- Summary text is HTML. It is stored as received, so a page has to sanitize it before showing it.

**Members**

- The list of a Congress includes members who have since left it, without asking for them. Checked on 2026-12-30, by the value of the `currentMember` parameter:

  | List | No parameter | `false` | `true` |
  | --- | --- | --- | --- |
  | `/member/congress/119` | 557 | 557 | 537 |
  | `/member/congress/118` | 554 | 554 | 454 |

- A member's detail has one term for each Congress and chamber, so a member who moved from the House to the Senate within a Congress has two terms for it. Terms give years, not dates.
- `partyHistory` has one entry for each party, in no fixed order. The entries run oldest first for Kyrsten Sinema (`S001191`), whose response we recorded, and newest first for Jefferson Van Drew (`V000133`) and Kevin Kiley (`K000401`). Use `startYear` to tell which is later.

## A list can skip records

Each page of a list is a separate request for the results from some position on. When several records have the same value in the field that the API sorts by, it can put them in a different order for each page. A record at the edge between two pages can then be on both, and another on neither. The list still has as many entries as it should, so nothing looks wrong until the repeated ones are removed.

Measured on 2026-12-31, as different records read against the `pagination.count` of the list:

| List | Order | Read | `count` |
| --- | --- | --- | --- |
| Nominations of the 119th Congress | default | 2,463 | 2,468 |
| Bills updated in three days | `sort=updateDate desc` | 892 | 897 |
| Bills updated in three days | default | 897 | 897 |
| All bills of the 119th Congress, read twice | default | 21,060 | 21,060 |
| Members of the 119th Congress, read twice | default | 557 | 557 |
| House votes, first and second session, each read twice | default | 362 and 383 | 362 and 383 |

The lists that `bills`, `members`, and `votes` ask for were therefore complete, but nothing in the API promises that. The member list is the most exposed: 107 members had the same update time, across the edge of the first page. All the readings fell within 20 minutes, so they say nothing about other hours. Do not add `sort=updateDate desc` to the bill list, because that is what lost the five bills.

So the three sources read their lists with `getList`, which also gives the `count` of the first page, and a run with a list that gave fewer different records than that ends as failed. Each Congress, and each session of House votes, is checked on its own. More records than the `count` are no fault, because a record can arrive while the list is read. A list whose first page has no `count`, or one that is not a whole number from 0, is treated as short too, because nothing shows that it is whole. The rest of it is not requested. A `count` like that on any other page is ignored. For bills the failure matters most: a later run asks only for what changed since the last successful one, so a bill skipped by a run that succeeded could stay missing for good. After a failed run, the next one asks from the same time again.

**What a short list stops.** The run uses none of its records. It still does, and keeps, the work that does not depend on that list:

- `bills` stores the bills of the other Congress and fetches the details of stored bills that were waiting for one. If the Congress with the short list has ended, its unfinished bills keep their stage for now, because the list may have left out their last change, and would otherwise read as died.
- `members` stores the members of the other Congress and fetches the details of stored members that were waiting for one.
- `votes` stores the House votes of the other sessions and the Senate votes.

At the end the run is recorded as failed, with an error that names every short list. Its summary counts what the run did apart from the short lists, so `listed` leaves their records out. We first let a short list stop the whole run. That was wrong for a list that is short every time, because all the other work would have stopped with it. If something else fails the run as well, such as a request for another list, everything is rolled back as usual and the error names that fault.

The check has limits:

- It trusts `count`. It cannot find a record that the API leaves out of both the list and the `count`. A record that arrives while the list is read can also make up for one that was skipped.
- If the API skips the same record every time, every run fails until the order changes, and the time of the last update that the pages show stops moving, although the other work goes on. `bills` then asks for a longer and longer time in the other Congress's list, and each bill on it costs a request in every run. The list then has to be read in windows of update dates that each fit on one page, which is how the source for nominations is meant to read its list.
- The actions, cosponsors, and summaries of a bill are read with `getAll` and not checked. Nobody has measured whether they can skip entries. Only a bill with more than 250 of one kind has a second page.

## Why not the bulk files

The Government Publishing Office publishes each bill's status as one file, with no key needed. We rejected those files because they lag the API: the file for H.R. 1 was last changed on 2026-05-15, and the API had a summary of the same bill revised on 2026-11-09.

## Recording a fixture

Tests read recorded responses from `test/fixtures/congress/` and never call the API. To record one, put the key in `.env` and run:

```
pnpm run fixture "/bill/119/hr/139/summaries" bill.119.hr.139.summaries.json
```

The README in that folder explains how the files are named and what the unusual ones show.
