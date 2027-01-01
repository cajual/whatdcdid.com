# The methodology page

`src/pages/methodology.astro` tells a reader where the data comes from and how everything the site works out is worked out. Ryan reads this page before launch.

## What it may say

It states how this site reads the record, not how Congress works. Why a bill goes to a committee is for an explainer, which needs Ryan's approval. "Pocket vetoed" is therefore named there and not explained. The seven definitions of the kinds of presidential document are an exception, and Ryan has still to approve them. The page also makes no claim to be unbiased. It describes the practice instead: fixed sentences, the same wording for both chambers, and the order of lists.

The page shows no bills, members, or votes, so it reads nothing from the database and it has no footer. It therefore stays up while the database is down, which `e2e/outage.spec.ts` checks.

## What has to change with it

The labels of the stages come from `stageLabel`, and TypeScript fails if a stage has no description. Nothing checks the rest, so change the page together with:

| Section | What it describes |
| --- | --- |
| How often it is updated | The schedule in `.railway/railway.ts` and `lastUpdated` |
| What "Waiting to be loaded" means | The two passes in [Architecture](architecture.md#loading-bills) |
| The two sections on stages | `deriveStage`, `displayStage`, and `closeEndedCongresses`, which decides what the end of a Congress changes; see [Data model](data-model.md#bill-stages) |
| How the site words things | The order of every list; see [Queries for pages](queries.md#order) |
| What the stage tracker shows | `stageSteps`; see [Words and figures on pages](page-words.md#the-stage-tracker) |
| A member's party, office, and seat | [Queries for pages](queries.md#a-member-as-of-a-congress) |
| What each number counts | The figures on every page, including the chart, the large numbers, and the seats on [the home page](home-page.md). A new figure needs an entry. The entry on the last 30 days says when the chart counts two Congresses, which `windowCongresses` decides. |
| Cost estimates | What the `bills` source stores of them, and what [the bill page](bill-page.md) says |
| Bills by the sponsor's party | `stagesAt` in `src/lib/party-bills.ts` and the conditions in `src/queries/party-bills.ts`; see [Bills by party](party-bills.md) |
| Votes | The kinds, outcomes, and casts in `src/lib/votes.ts`, and how [a senator is linked](integration-votes.md). The labels and most sentences come from the code, so they change with it. |
| How the parties and members voted | The definitions in [How the parties and members voted](party-votes.md), `voteTallies` in `src/queries/party-votes.ts` and `toMember` in `src/queries/member-votes.ts` |
| The president's documents | [What counts](president-page.md#what-counts), how the list is ordered, [what the parts about the whole term count](president-page.md#the-parts-about-the-whole-term), and the definitions in `kindDefinitions`, which come from the code |
| The Supreme Court | [What each figure counts](courts-page.md#what-each-figure-counts), what is left out, [when the site names a winner or gives the votes](courts-page.md#the-result-the-winner-and-the-votes), and the headings and labels on the cards |
| Money | [What each figure counts](money-page.md#what-each-figure-counts), what the checks of a run do when they fail ([Treasury](integration-treasury.md#when-a-run-fails)), the rule that leaves a record out of the chart, and [the callouts](money-page.md#the-callouts) |
| Nominations | [What counts](nominations-page.md#what-counts), what the shares are of, and the names of the outcomes in `stateWords`. Its meanings of the outcomes say what the Senate or the president did, and Ryan has still to approve them |
| Topics | The vocabulary, `matchTopics`, and what the numbers leave out; see [Topics](topics.md) |
| What the site does not have | Anything the site gains |
| How to report an error | It names only GitHub issues, because no contact address exists |

## Links to it

The page is in the navigation as "How this works". A bill's "No stage determined" links to `#no-stage`, the cosponsors to `#cosponsors`, the votes pages to `#votes`, the pages on the parties and members to `#party-votes`, the president's page to `#president`, the nominations page to `#nominations`, the courts page to `#courts`, the money page to `#money`, the topics pages to `#topics`, the page of bills by party to `#party-bills`, and the chart on the home page to `#counts`. A browser test fails if one of these links leads to no section.

## The links at the top

The page starts with a link to each of its sections, with an icon. The list is written by hand in the page, and `e2e/methodology.spec.ts` fails if a section is added, renamed, or moved without it.
