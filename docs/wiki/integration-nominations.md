# Nominations

The source `nominations` loads what the president sent to the Senate for its consent, and what became of it, from the [Congress.gov API](integration-congress-api.md). The tables are described in the [data model](data-model.md#nominations-nomination_actions).

Everything here was checked against the live API on 2026-12-31.

## Endpoints

| Path | What it gives | Schema in `src/congress/nominations.ts` |
| --- | --- | --- |
| `/nomination/{congress}` | Every nomination of a Congress, with its latest action | `nominationListPage` |
| `/nomination/{congress}/{number}-{part}` | One nomination, with its posts | `nominationDetail` |
| `/nomination/{congress}/{number}-{part}/actions` | Its actions, newest first | `nominationActionsPage` |

The part is left out of the address of a nomination that was not split. The names of the people under a post have an address of their own, which we do not request.

## What the responses do that you might not expect

- **Paging by offset loses nominations.** Nominations that were updated in the same second come in an order that differs from one page to the next. Read by offset, the 119th Congress gave 2,468 entries, as many as its `count`, but five nominations were on two pages and five others on none. Two passes lost the same five. The next section says how we read the list instead. The bill and member lists are still paged by offset.
- **The number alone can name something else.** When the Senate splits a nomination into parts, the list has the parts, and the address without a part answers with a leftover. `/nomination/119/937` describes one of the people and has no actions. A run only asks for what the list has.
- **A nomination can be for several posts, or many people.** Congress.gov calls the entries of `nominees` nominees, but each is a post, or a list of people for one. Civilian nominations can be lists too: PN1473 names 139 members of the Foreign Service.
- **The latest action does not say what became of a nomination.** PN11-22 was confirmed, and its latest action is a later motion to reconsider. So the outcome comes from the codes of all its actions.
- **The title and the description can differ.** PN937-3 is for "Assistant Secretary of Health and Human Services" in its post and "Assistant Secretary for Preparedness and Response" in its description. We store both.
- **The organization is where Congress.gov files the post.** District judges of the District of Columbia are under "The Judiciary" and posts in the Army under "Department of Defense". It is missing on 24 military nominations.
- **`isCivilian` as a parameter does nothing**, and a `limit` above 250 gives 250.
- **The update time moves without news.** On 2026-12-30 it moved for 265 nominations within a few minutes. A day later the details had moved with it: all 415 that we compared had the time the list gave, among them the 115 civilian ones updated since that day. We have not seen how long a detail takes to follow.
- **The list's latest action is one of the actions**, with the same day and text. That was so for all 988 nominations whose actions we had stored.
- **A Congress without nominations has an empty list**, not a 404. `/nomination/120` gave that on 2026-12-31, and so did `/nomination/999`.

## Reading the list without a gap

The list is in the order of its update times, newest first. Each request asks for the nominations updated up to the time at which the page before it ended, with `toDateTime`, which includes that second. All nominations of that second are therefore in the next answer again, whatever their order. The reading ends with an answer that holds everything it counts. A nomination that changes during the reading moves to the top and is missing further down, so the run then asks for everything updated since the newest time of the first page, with `fromDateTime`, and pages through that in the same way. If that takes more than one page, something can have changed between those pages too, so the run asks again from the newest time it then saw, until one answer holds everything or nothing is new. The number of nominations alone would not show such a gap, because new ones can arrive in the meantime. The 119th Congress takes 11 or 12 requests.

When a page is all of one second and that second has more, its time cannot lead any further. The run then reads that second on its own by offset, up to five times and with smaller pages each time, until it has seen as many different nominations as the second has, and goes on with the second before. The size changes because what an offset loses depends on it: of a second with 21 nominations, pages of 5 lost one that pages of 6, 7, 8 and 10 had. If five readings are not enough, the run fails. We have not seen this happen: the most that shared a second was 21, and a page holds 250.

All this relies on the order. A run checks it, and that no page has a nomination twice. It also compares the number of different nominations with the `count` of the first answer and fails if there are fewer.

We read the whole list in every run, and not only what changed since the last one. That costs about ten requests more, and lets each run check that nothing is missing and notice a nomination that the list no longer has.

## How a run works

The list gives everything we store about a military nomination. A civilian one also needs its detail and its actions, which are two requests. No nomination that we saw has more than 21 actions. One with more than the 250 of a page would take another request. A list of people needs only the first, because we do not load what became of lists. `needs_detail` is set when a civilian nomination is new, was military before, or has another update time or latest action than the stored one, and stays set until the detail is stored. The latest action counts because nobody has shown that the update time moves with every action. A civilian nomination that becomes military loses its posts, its actions, and its outcome.

A run sends at most 500 requests, so the first load took five runs. After that, a run needs the list and two requests for each civilian nomination that changed. The source runs before `bills` and `votes`, because those two can work until the deadline that all sources share, and a source after them would then load no details in a run that still succeeds. A roll call that a nomination names can therefore be stored one run before the vote is. Together with it, runs every 30 minutes can send at most 18,000 requests an hour, and the API's header allows 20,000.

Like `bills`, and unlike `presidential-documents`, a run succeeds when it stops at its budget, at the deadline, or after five temporary failures in a row. The list is then complete, and `needs_detail` says what the next run goes on with: the oldest change first, so that newer changes cannot hold it up, and nominations that failed or lagged before at the end. [Limits on a run](architecture.md#limits-on-a-run) has the rules, which this source shares with `bills`.

A detail counts as failed, and is asked for again, if its request fails, it cannot be read, or it is about another nomination.

A detail counts as lagging, and not as failed, if its actions are not complete: there are none, their number is not the one that the detail and the page of actions say, the latest action of the list is not among them, or an action is on two pages and a second reading with smaller pages does not have the same actions. An offset can give one action twice and lose another, but two actions can also be equal. If the list gives the latest action without words, any action of that day could be an earlier one. The newest action must then be of that day. If the list's latest action is not the stored one, there must also be more actions than we have stored, and otherwise at least as many. Until such a detail is stored, the row keeps the latest action it had, or the next run could not tell that the list has a new one. Without an action, a confirmed nomination could look unfinished. A lagging detail is not stored, `needs_detail` stays set, and what was stored before stays. It never fails a run: after a bulk update most details can lag at once, and a failed run would take back the list, as would every run after it. Like a failure it sets `detail_failed_at`, so the next run asks for it after all others. So a detail that lags and then fails is not a new failure, and does not count towards failing the run. Lagging details count as good ones there, because the API answered them without a fault.

The update time of the detail does not decide. A detail with complete actions is stored even if its time is older than the list's, and is not asked for again until the list changes. If we waited for the time, a detail that never follows would be asked for in every run and never stored. A list of people is stored without this check, because we do not load its actions. So its posts can be those from before the change, until the list changes again.

A malformed field of a post is stored as null, unlike one of the list. Posts are only known by their place in the nomination, so the value stored there before can be that of another post.

The run fails, and writes nothing, if the list has a gap, is out of order, is empty, has an entry without a readable number, part, or update time, or has no entry we can read. The list of a Congress that has just begun may be empty, or a 404, as long as none of its nominations are stored.

| Field of the summary | What it counts |
| --- | --- |
| `listed`, `military` | Nominations in the lists, and the military ones among those we could read |
| `fetched` | Nominations whose detail was stored |
| `failed`, `newFailures`, `failedIds`, `stoppedBy` | As for the other sources |
| `lagging`, `laggingIds` | Details that had not caught up with the list, and the first ten with the reason |
| `pending` | Listed nominations that still wait for their detail |
| `rejected` | Entries left out because their citation, kind, or date could not be read. A version stored before stays |
| `malformedOrganizations`, `malformedDescriptions`, `malformedLatestActions` | Fields of the list that could not be read. The stored value stays |
| `malformedPositionFields` | Fields of the posts that could not be read, in the details that this run fetched. They are stored as null |
| `outcomesRead` | Listed nominations whose outcome is current, as [Outcomes](#outcomes) says. The next two count among these |
| `unknownAfterOutcome` | Those with an action of an unknown code after the one that gave the outcome |
| `outcomeOnlyInText` | Those without an outcome whose latest action reads like one |
| `split` | Stored nominations that the list no longer has because it has their parts |
| `unlisted`, `unlistedIds` | Other stored nominations that the list no longer has, and the first ten of them |

Nothing is deleted. Pages have to leave out a nomination with part 0 if the same number has parts, or the same people would count twice. The row of a nomination that vanished from the list for another reason stays too, and no query can leave it out: nothing in the table says when the list last had it. That would take a column for it. Until then, `unlistedIds` is the only place that names them, and it has at most ten. A nomination that leaves the list while `needs_detail` is set is never asked for again, so the flag stays set for good. [The page](nominations-page.md#what-counts) tells those that the run names apart from the ones that wait, and can only give an upper limit for the rest. A later change should add the column and have the loader mark every unlisted row.

## Outcomes

`nominationOutcome` in `src/congress/nomination-outcome.ts` takes the latest action with one of these codes:

| Code | Outcome | Words of the record |
| --- | --- | --- |
| `S05310` | `confirmed` | "Confirmed by the Senate by Voice Vote." |
| `S05315` | `rejected` | "Nomination disapproved by the Senate by Yea-Nay Vote." |
| `S05330` | `withdrawn` | "Received message of withdrawal of nomination from the President." |
| `S05335` | `returned` | "Returned to the President under the provisions of Senate Rule XXXI, …" |

The words of an action never decide. A code we do not know gives no outcome.

**No outcome does not mean pending.** `outcome` is always null for lists and military nominations, whose actions are not loaded. While `needs_detail` is set, a row has the new data of the list next to an outcome that can be out of date. `outcome` only says something where `rules_version is not null and not needs_detail`, and null then means that the nomination has no final action so far. `outcomeIsCurrent` in `src/db/nominations.ts` is that condition, and every query that reads or counts outcomes should use it.

**An outcome that is undone would stay.** The Senate can reconsider a vote. We have not seen that undo an outcome, so we do not know the code it would have, and the rules have none for it. `knownActionCodes` has the 26 codes we have seen. `S05360` is among them, a motion to reconsider: all we saw after an outcome was one that the Senate tabled. Two fields of the summary are how an unknown code would show, `unknownAfterOutcome` and `outcomeOnlyInText`. They would not show a motion to reconsider that the Senate agrees to, if that also has the code `S05360`.

**The roll call** is the "Record Vote Number" in the words of that action. If they name more than one, we store none. The record gives no session, and the numbers start again in each, so the session comes from the day of the action: the second begins on January 3 of the year after the Congress starts. On that one day the first can go on until noon: PN379-2 was returned on 2026-01-03, at its end. So for an outcome of that day we store no roll call, and the nomination shows its outcome without a link to the vote. The source of votes goes by the year alone, because it only asks which sessions can have begun.

Raise `NOMINATION_RULES_VERSION` with every change that can give another outcome. The next run then reads the outcomes again from the stored actions.

On 2026-12-31, after the first load, the 1,007 civilian nominations of the 119th Congress had 10,499 actions with 26 different codes, all of them in `knownActionCodes`. None of those without an outcome had a latest action that reads like one. All 720 roll calls named were stored in `votes`, with the same day.
