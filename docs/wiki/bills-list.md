# The bills list

`src/pages/bills/index.astro` shows the bills and resolutions of one Congress at `/bills`, 50 to a page. `src/lib/bills-list.ts` reads the address and writes the page's sentences. The order of the list and the counts come from [Queries for pages](queries.md).

## The stage chart

**Scale.** Every bar in the chart uses one linear scale that starts at zero, and the largest count fills the width. Most bills are in committee or waiting to be loaded, so the bar for a stage with a few bills can be too thin to see. We left it that way, because a logarithmic scale, a cut axis, or a minimum width would make a small count look larger than it is. The count is written beside every bar, and a thin line marks where the bars start.

**Order.** The stages follow a bill's path, in the order of `billStages`. "No stage determined", "No actions recorded", and "Waiting to be loaded" come last, under a rule, because they are not stages. A stage without bills has no bar.

**What it counts.** The chart follows the type filter and ignores the stage filter, so a reader can go from one stage to another and see each count against the rest. The sentence under it, which says how many bills are loaded, always covers the whole Congress and names it.

**Drawing.** The widths are `width` attributes on SVG `rect` elements and not inline styles, because the `Content-Security-Policy` that is planned forbids those.

## Filters

The form uses `GET` and needs no script. It sends a filter that is not chosen as an empty value, and the page drops an empty or unknown value before it calls a query. Every link the page writes names the Congress, so that page 2 of a list stays in the same Congress when a new one starts.

The stage filter offers only the stages at which the Congress has bills, whatever the type, plus the one in force. `became-law`, which covers `law` and `veto-overridden`, is offered only while it is in force. It is there for links from other pages, and beside "Became law" it would be hard to tell apart.

The chart and the filter use the general wording of a stage, and a row uses the wording for its type. A concurrent resolution filtered by "Passed the House" therefore reads "Agreed to by the House"; see [Words and figures on pages](page-words.md).

The bars, the form, and the page links lead to `#list`, so that a reader who follows one sees the list and not the chart again.

## When there is nothing to list

| Case | What the page says |
| --- | --- |
| The Congress has no bills at all | `emptyListSentence`, without a chart or filters |
| No bill matches the filters | That this site has none, with the filters named |
| The page is past the end | Which page is the last, with a link to page 1 |

`emptyListSentence` is not used for the last two, because it says that the site has no records from the Congress.
