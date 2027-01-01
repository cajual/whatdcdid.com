# Words and figures on pages

The text the site writes about a bill or a member comes from pure functions, so a page only lays it out. `src/lib/format.ts` has the names, addresses, dates, titles, and seats. `src/lib/stages.ts` has the stage labels, the steps of the stage tracker, and the one sentence about what happened to a bill. `src/lib/votes.ts` has the words for votes, which [their own page](votes-pages.md#words) covers.

## What a page calls a stage

A page gets a `DisplayStage` from `displayStage` and never reads `bills.stage` itself. The stored stage cannot tell apart a bill waiting for its detail and a bill whose actions settle nothing, because it is null for both. It also says `introduced` for a reserved number, although nothing was introduced. `displayStage` calls that `no-actions`, or `none` if the bill has a latest action and no update is waiting. It reads the count of actions in `detail_version`; [Data model](data-model.md#how-the-ingest-decides-what-to-fetch) has the rule.

## Wording rules

These apply to every label and sentence, on top of the [writing guide](../writing-guide.md).

- Say what the record shows and no more, with no adjectives of judgement and the same construction for both chambers.
- The chambers pass a bill or a joint resolution. They agree to a concurrent or simple resolution. For one bill, give `stageLabel` the type, so that the label and the sentence use the same verb. The stage chart and the stage filter pass the type that the list is filtered by. Without one they cover every type at once, so they leave it out and get the general wording, "Passed the House". Do not pass `hr` to mean "no type".
- Do not explain a rule in a label or a sentence. That is the job of an explainer, which Ryan has to approve before it is published. The definitions of [the kinds of presidential document](president-page.md#where-the-sentences-on-the-kinds-come-from) are an exception that still waits for that approval. "Pocket vetoed" is a term most readers will not know, and it waits for its explainer.
- A bill "became law". It was not "enacted".
- Write "the president", in lower case and without a name. Only [the president's page](president-page.md#what-counts) gives the name, to say whose documents it lists.
- A vote on passing a measure is a "vote to pass", and not a "final vote". The chamber can vote on the measure again later.
- A bill "failed a vote". It was not "voted down" or "voted against", because some votes in the House need two-thirds and can fail with a majority in favour.
- When the Congress ends first, say so. Do not say the bill was killed or failed. For a joint resolution, the sentence says that the two chambers had not passed the same version. "Without becoming law" would mislead for a constitutional amendment, which never becomes a law, and the sentence does not know the title. Write "without" and not "before", because "ended before it became law" can be read as saying that it became law later.
- Name a chamber only when the stage or the bill's type settles it. The type says where a bill was introduced, so that sentence names the chamber. The stage `in-committee` does not say whose committee has the bill, so that sentence names none.
- The stage `sent-to-states` comes from the two chambers' votes and not from a record of the sending. The site therefore says that Congress passed the proposed amendment, and does not say that it was sent to the states.
- The sentence carries no date. A bill's row holds only the date of its latest action, which is often another event: the latest action of H.R. 139 is the Senate receiving it, weeks after the House passed it.

## The stage tracker

On [a bill's page](bill-page.md) the steps are stations on a metro line, which is filled between two steps that were reached and empty to one that was not. The line is the usual order and not a record of what happened.

The current step is the last one the record shows the bill reached, not the one it is waiting for. A bill the House passed is therefore at "House", with "Senate" still to come. A constitutional amendment that both chambers passed is at the second chamber, with "States" still to come, because the record shows only the two votes.

"Committee" is a step only while the stage is `introduced` or `in-committee`. Some measures are voted on without going to a committee, as many Senate resolutions are, and a later stage does not say whether this one went. A filled "Committee" could be false.

A step before the current one can still be to come. If a House bill passes both chambers and the House then takes back its passage, only the Senate's stands and the stage is `passed-senate`. The tracker is then at "Senate", with "House" to come. The rules for a bill's stage allow this, but we have not seen it in a recorded bill.

A step shown as still to come means only that the stage does not show it as reached. It does not say the step never happened. A stage names one thing, so a rare history can leave a standing passage out of the picture: if the House passes a bill, the Senate passes it, the House takes back its passage and then fails a new vote, the stage is `failed-house` and the tracker shows "Senate" as to come, though the Senate's passage stands. The tracker is a picture of the stage; the History list under it is the record. For the same reason the bill page draws such a step plainly, with no words like "not yet".

A filled step has the matching limit. It means the stage puts the measure past that step on the usual path, not that the record was checked for it. At `failed-senate` a House bill shows "House" filled, because the Senate votes on a House bill after the House has passed it. If the House had passed the bill and then taken back its passage before the Senate's failed vote, the filled step would be wrong. We accept this because the tracker has only the stage to go on, marking "House" as to come would be wrong for every ordinary bill that failed in the Senate, and no recorded bill has that history.

There is no tracker when the stage does not say how far the bill got (`died`), or when a measure of that type cannot have the stage, as with a simple resolution at `law`.

## Seats

A House member whose district is null gets the state's name alone, such as "Wyoming". Congress.gov gives no district when the state has one seat, and gives none to the five Delegates and the Resident Commissioner. We checked this on 2026-12-31 against all 557 stored members of the 119th Congress; no district is 0. The site does not add "at large", because if the source left out the district of a member from a larger state, the page would then say something false.
