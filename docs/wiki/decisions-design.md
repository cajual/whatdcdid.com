# Decisions: visual design

The spec asked for a mockup round with Ryan before any page was built. It happened on 2026-12-30, and the site was built in direction D. On 2026-12-31 Ryan rejected that look and approved another, mockup G, which the section on it describes. On 2027-01-01 he chose the poster design, described in the last section, which is being built in stages. The requirements under "What Ryan chose" still hold; the colours do not.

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

## Colours of direction D

Replaced by those of mockup G. Light: background `#ffffff`, text `#111111`, muted `#555555`, rules `#cfcfcf`. Dark: background `#141414`, text `#f2f2f2`, muted `#b0b0b0`, rules `#444444`. Party colours follow convention and are never the only cue.

## Not decided here

Board E belongs to the votes plan. Ryan has not commented on it yet.

## Mockup G

Ryan's objections to the first look were that it was "way too stark/contrasting", that text ran in a narrow column with everything stacked, and that full-width bands of colour are "NOT good". He asked for a light theme by default and a dark one in grey and black, "not blue". Of [mockup G](../superpowers/specs/2026-12-31-home-mockup-g.html) he said "this new design is much better". It has a warm off-white page with white cards, a narrow bold typeface for headings, type that grows with the window, and sections side by side. How the site applies it is in [Page frame and design tokens](page-frame.md).

## The poster design

Ryan found the site "starting to be overwhelming" and chose a new design from mockups on 2027-01-01, then left the remaining decisions to Claude. [The spec](../superpowers/specs/2027-01-01-redesign/DESIGN.md) has the design, what else was shown, and why it lost. It lifts one of his earlier corrections: a page's title now stands on a full-width field of colour. Light by default and a dark theme in grey and black still hold.

The first stage gives every page the new look without touching its body, so that the site is whole at each step. What it settled beyond the spec is in [Design system](design-system.md) (a readable accent beside each line colour, turquoise for Agencies, where the lines meet) and in [Page frame](page-frame.md) (one font file under two names, the title in the dark theme, the search field in the header).
