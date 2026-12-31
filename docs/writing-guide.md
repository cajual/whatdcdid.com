# Writing guide

This guide is for any agent writing prose in this repository that a person will read: explainers and other site text, documentation, wiki pages, pull request descriptions, commit bodies, and review replies. Read it before you write, and check your draft against the section "Before you hand it over".

It exists because machine-written prose fails in four recognisable ways. It reaches for stock phrases and stock shapes. It is stiff. It says in forty words what needs fifteen. Or it goes the other way and breaks into fragments, bullets, and shorthand that only the writer can follow. Each of these makes a reader work harder or trust the text less, and this site depends on being both easy to read and trusted.

## Who you are writing for

Assume a reader who is intelligent, has not followed the story, and will read your text once. They cannot ask you what you meant. On the site, that reader votes but does not follow politics day to day, and has never heard of cloture. In a pull request, that reader is Ryan, switching in from other work, who did not watch you make the change.

Writing for this reader does not mean writing down to them. It means supplying what they are missing and leaving out what they do not need.

## Know the point first

Before writing anything longer than a paragraph, say the main point aloud in two sentences. If you cannot, the problem is not the wording, and no amount of editing will fix it. Work out what you think, then write.

Put that point first. A reader who stops after the opening sentence should leave with the most important thing: what happened, what you found, or what you need from them. Background, method, and detail follow for the readers who want them.

## Say the specific thing

A generic sentence could appear in a thousand documents and mean the same in each. A specific sentence belongs to this one. "The bill faced significant opposition" is generic. "The bill failed 47 to 53; four Republicans voted against it" is specific, and it is also shorter than most generic sentences once the padding is gone.

When you catch a generic sentence, ask what the specific version would be. Usually it is a name, a number, a date, or an example. Sometimes you find there was nothing specific to say, and the sentence should be deleted.

Name who did what. "The amendment was rejected" hides the actor; "The Senate rejected the amendment" does not. Use the passive only when the actor is unknown or beside the point.

Prefer the literal statement to the figure of speech. A metaphor makes the reader translate it back, and brings connotations you did not choose. "The bill is stuck in committee" is fine because it is the ordinary phrase. "The bill is navigating a legislative minefield" tells the reader nothing they can check.

## Write in whole sentences that connect

Reasoning lives in the words between the facts: because, so, but, although, which means. A paragraph carries those words; a list of fragments strips them out and leaves the reader to guess how the items relate. So explanations, arguments, and trade-offs go in paragraphs.

Use a list when the content is a list: steps in order, parallel items, things to scan. Use a table to compare several things on the same attributes. Use a heading when a reader would want to jump to that section. Do not put headings on a short answer, and do not turn every thought into a bullet.

Do not compress. Keep the articles and connectives. Write "which means" instead of an arrow. Do not use an abbreviation or a label you made up while working unless you explain it, because the reader was not there when you coined it. Give a number its unit and say what it measures.

Use one name for one thing. If the text says "resolution" in one sentence and "measure" in the next, the reader will wonder whether those are two things.

## Use only the words the reader needs

Start with the substance. Do not open by restating the question, announcing what you are about to do, or praising the request. End when you have said the thing. Do not close with a summary of what you just wrote, an offer of more help, or a line that restates the paragraph in a more quotable form.

Cut words that carry nothing: "it is important to note that", "in order to", "the fact that", "at this point in time", "serves to". Cut intensifiers such as "very", "really", "extremely", and "crucial"; if something matters, say why. Cut "honestly" and "frankly", which imply the rest was something less.

Hedge once, in the place the doubt applies. "This may be a caching problem" is a useful sentence. "This could potentially suggest that there may be an issue" is the same doubt stated four times. When you are sure, say it plainly.

Being brief is not the goal; being easy to read is. If cutting a sentence would force the reader to reconstruct a step, keep the sentence.

## Sound like a person talking to a person

Write the way a careful colleague would explain the thing across a table. Use the ordinary word: "use" for "utilize", "help" for "facilitate", "about" for "with regard to", "start" for "commence". Contractions are fine in documentation and pull requests; on the site, follow the surrounding text.

Let sentence length follow the content. A run of sentences with the same length and shape reads as mechanical, and so does a paragraph where every sentence is a short dramatic one.

Do not address the reader's feelings unless they raised them. Do not tell them their question was a good one.

## Patterns that mark text as written on autopilot

Readers recognise these, and once they do they stop reading charitably. If you find one in your draft, the usual cause is that you had nothing specific to say at that point.

**Shapes**

- Setting up a position nobody holds in order to correct it: "This isn't just a vote, it's a statement."
- Grouping in threes by reflex, whether or not there were three things.
- Holding back the point for effect, with a colon or a question you answer yourself: "The result? Chaos."
- A short closing line that repeats the paragraph as a slogan.
- Paragraphs that all open with "However", "Moreover", "Furthermore", or "Additionally".
- "While X, Y" as the default shape of a balanced-sounding sentence.

**Words**

- Vocabulary that sounds like writing and says little: delve, landscape, tapestry, testament, navigate, leverage, foster, robust, seamless, pivotal, underscore, realm, multifaceted.
- Announcements: "Let's dive in", "Here's the thing", "It's worth noting", "In conclusion".
- Stacked hedges and stacked intensifiers.

**Formatting**

- Bold scattered through a paragraph until nothing stands out.
- Headings in Title Case, emoji in headings, and a heading over every two sentences.
- Dashes used as an all-purpose joint between half-formed thoughts. Use a comma, a full stop, or parentheses, and keep the dash for the rare case nothing else fits.

Deleting one of these often summons its nearest relative: remove the dash and a semicolon appears in its place doing the same job. When that happens, rewrite the sentence so it no longer needs the device.

## Keep the facts exactly as they are

Editing for readability must never change what is true. Keep every number with its unit and what it counts. Keep conditions, exceptions, and negations next to the claim they limit. Keep the difference between what a record shows, what someone said about it, and what you infer.

Do not smooth over a gap. If the source does not say how two things relate, do not supply a connection because the sentence reads better with one. Say what is not known.

Do not strengthen a claim on the way through. "The study found an association" must not become "the study proved".

## Site text

The site's tone is strictly non-partisan, and wording is where partisanship slips in.

- Use neutral verbs for speech: "said", not "claimed", "admitted", "slammed", or "pointed out".
- Identify a bill by its number. Give its title as Congress.gov has it, labelled "Title on Congress.gov", because sponsors choose titles and a title is often an argument for the bill. Do not call it the official title: Congress.gov often gives the short title instead. Then describe what the bill does in the site's own words. Attribute any other characterisation to the person who made it.
- Leave out adjectives of judgment: controversial, sweeping, radical, common-sense, historic.
- Treat both parties with the same grammar. If one side "voted against", the other did not "blocked".
- Report missed votes as missed votes. Do not speculate about why.

Explain every term of procedure the first time it appears on a page, in a clause, or link it to its explainer.

The younger-reader version of an explainer carries the same facts in shorter sentences, with no assumed knowledge of civics and one concrete example. It does not use slang, jokes, or exclamation marks to seem friendly, and it does not leave out an inconvenient exception to keep things simple.

## Three rewrites

**Autopilot.** A draft explainer opening:

> In today's fast-paced political landscape, the filibuster stands as a testament to the Senate's unique traditions. It's not just a procedural tool — it's a powerful mechanism that shapes legislation, drives negotiation, and defines the chamber's character. So what exactly is it? Let's dive in.

Rewritten:

> In the Senate, a bill can be debated for as long as any senator wants to keep talking. Ending the debate so the bill can be voted on takes 60 of the 100 senators. That means a group of 41 can stop most bills from reaching a vote, and using that power is called a filibuster.

The first version says nothing a reader could repeat to someone else. The second gives the rule, the number, and the consequence.

**Fractured.** A status note:

> Ingest: Senate XML → parsed OK. LIS→bioguide map missing 2 (new members?). Not skipping their votes (totals would be wrong) → run fails until IDs added. Mapping source?

Rewritten:

> The Senate vote files parse correctly, but two senators in them are missing from our table that maps Senate LIS IDs to Bioguide IDs, possibly because they are new members. I have not skipped their votes, because the totals would be wrong. The ingest run fails until the two IDs are added. Where should the mapping come from?

**Stiff and padded.** A pull request description:

> This pull request serves to implement functionality that facilitates the derivation of bill status from the list of actions. It is important to note that in the event that the status cannot be determined, the system will utilize the latest action text as worded by Congress.gov in order to ensure that a guessed status is never displayed.

Rewritten:

> Derives each bill's status from its list of actions. When the status cannot be determined, the page shows the latest action as Congress.gov words it, so we never display a guessed status.

The second and third rewrites change the wording and nothing else: each states the same facts as its original, at the same strength. The first is a different case. Its original contained no facts, so the rewrite had to supply them, and every one of them (the 60 votes, the 100 senators) has to be looked up and sourced like any other claim on the site.

## Before you hand it over

Read the draft once as the reader described at the top, then answer these.

- Could that reader state the main point after the first two sentences?
- Is there a sentence that could appear unchanged in a different document? Make it specific or cut it.
- Is every term defined, and does each thing keep one name?
- Would any list read better as a paragraph, because its items depend on each other?
- Does the text end where the content ends?
- Is any pattern from the autopilot section still there?
- Is every number, condition, and doubt from the source still present and still attached to the right claim?
- For site text: would a reader of either party find the wording fair?

## Background

Ryan asked for this guide on 2026-12-30 and pointed to [human-readable-writing](https://github.com/JangHyun-bin/human-readable-writing) as a model. That project's emphasis on keeping facts, conditions, and uncertainty intact while editing shaped the section on facts here. The text of this guide is original to this repository.
