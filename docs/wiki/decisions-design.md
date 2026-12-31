# Decisions: visual design

The spec asked for a mockup round with Ryan before any page was built. It happened on 2026-12-30.

## What was shown

Five boards on one canvas, each the same bill (H.R. 1 of the 119th Congress) so they could be compared:

- **A, Broadsheet.** Typography-led, one column, like a newspaper article.
- **B, Ledger.** Denser, built around figures: vote totals, dates, counts.
- **C, Field guide.** Friendlier, with more explanation written around the facts.
- **D, Combined.** The Broadsheet's look carrying the Ledger's figures. Made after Ryan's first reaction.
- **E, Vote detail.** What a reader reaches from D by following a vote: the result, a bar for each party, and the members who voted against their party.

The canvas is at https://claude.ai/artifact/2cAfj7tyrobJNVDj1XDCQn.

## What Ryan chose, and why not the others

Direction D. His words on the first three: "Broadsheet is nice visually but ledger has better info; field guide sounds too 'AI'". On D: "mockup D looks good; i want to be able to drill into details too, like who voted how, party split".

Three requirements came with the choice:

- **Drill-down.** A summary figure leads to the detail behind it.
- **Diagrams and short summaries**, so a lay reader can take in what happened quickly. He described the aim as full transparency in the simplest format.
- **Plain prose.** He said all the prose needed a second look, except text copied from a source. The pages therefore write sentences only from fixed templates and stored fields, and show a source's text as the source wrote it. `docs/writing-guide.md` governs the rest.

## Colours

Light: background `#ffffff`, text `#111111`, muted `#555555`, rules `#cfcfcf`. Dark: background `#141414`, text `#f2f2f2`, muted `#b0b0b0`, rules `#444444`. Party colours follow convention and are never the only cue.

## Not decided here

Board E belongs to the votes plan. Ryan has not commented on it yet.
