# Redesign: poster look, full-width charts, metro lines

Ryan chose this design on 2027-01-01 from mockups, and left the remaining decisions to Claude. The mockups in this folder are the reference for how it looks: `d-home.html`, `d-congress.html` (a section hub), `d-votes.html` (a list page) and `d-bill.html` (a detail page). `BRIEF.md` and `BRIEF-2.md` hold the rules and the figures the mockups were built from. The round-1 files (`a-`, `b-`, `c-`) are kept to show what was considered.

## Why

The site had grown into many pages of text and tables, and Ryan found it "starting to be overwhelming". He asked for large open-licence imagery, bold titles, the most important detail highlighted, animation and thematic elements, bold colour contrast, and flows "more fluid than a series of tables/columns/boxes". It must work on phone, tablet and desktop. The site's organisation stays, because he finds it good. The site must stay mostly automatic, so nothing in the design may need hand work for a single record.

## Approaches considered

1. **Cinematic** (`a-cinematic.html`): full-screen photographs with white type over them. Strong imagery, but dark, heavy to load, and the charts become secondary.
2. **Live desk** (`b-live-desk.html`): flooded colour and large animated charts, almost no photographs. The best data visuals.
3. **Poster** (`c-poster.html`): stacked heavy type, flat colour pairs, tinted photo cut-outs, joins that are not straight bands, one drawn line down the page.

Ryan picked 3 as the base, with the chart style of 2, and the drawn line turned into metro lines.

## The design

**Look.** One typeface, Archivo, in its heavy and condensed widths for titles and figures. Each section has a flat colour pair. Photographs are public-domain pictures of buildings, shown as tinted cut-outs, never as rectangles and never of politicians. Chapters join along curves, diagonals and stepped edges. Light theme is the default.

**Charts.** Large, full width, bold, in the chapter's colours, with labels on the marks. Every chart has a text alternative.

**Metro lines.** Four lines, one per section: Congress `#f7b917`, President `#8d3f9e`, Courts `#ff7b2e`, Money `#16805a`. A fifth colour is needed when Agencies is filled.
- Lines change side and level on 45 degree diagonals with rounded bends. No right-angle corners.
- A stop is a white circle with an ink ring and a name. An interchange, where lines meet, is a white capsule.
- On the home page the four lines run together as a trunk and each leaves into its own chapter. Short branches leave at 45 degrees and end at a station that links to a sub-page. All lines end at "Where to go next".
- On an inner page, the row of sub-page links is that section's line drawn across the top, one station per sub-page, with "You are here" on the current one. The line then travels down through the page with a stop at each block.
- A line never crosses text or a chart. At a full-width chart it goes into an opening above and comes out below.
- Lines are plain markup and CSS, complete without JavaScript. Script only adds the drawing on scroll, and nothing moves under reduced motion.

**Structure.** The sections and sub-pages of the live site are unchanged. The main navigation drops to five links (Congress, President, Courts, Money, How this works) and search; the sub-pages are reached through each section's line strip and hub. The home page is one story with a chapter per section; the deeper Congress blocks live on the Congress hub.

**Repeatable blocks.** Each is filled by a program from stored fields:
- *From the record*: cards for the newest records, with a line badge, a date, one sentence and the figures.
- *Important to know*: a banner for one record with consequences.
- *Far from the norm*: one value against the median, with both numbers stated and "The record does not say why."
- *Did you know*: one fact in one sentence, from a query.
- *In plain words*: the model-written explainer with its label.
- *In the news*: headlines from outside outlets, with outlet, bias label and the leave-the-site mark. Not built. Ryan decided on 2027-01-01 that the source is a wire service or similar outlet with an RSS feed or a low-cost API key (he named AP and Reuters as examples); which feeds is still to be settled from what they offer and allow.
- *What it would cost*: the Congressional Budget Office's estimate for a bill. Not built; Ryan agreed on 2027-01-01 to add the estimates as a data source.

## What a model does, and what it does not

Arithmetic decides the numeric callouts: a value far from the median needs no model. A model is used for three things, one request per new record under the existing daily cap: plain-language summaries (running for court opinions since 2027-01-01), topic labels for records that have none, and an importance score that orders "From the record". A model never writes a figure, a name or a date shown as a record.

## Goals, and what this is not

- Goals: a reader gets the main fact of each section in one screen, sees what is unusual, and always sees where to go next. Every page works at 390, 820, 1280 and 2560 pixels wide.
- Not in this change: new data sources (news, cost estimates, agencies), new queries beyond what the blocks above need, or a change to any URL.
- It would be a failure if: a party colour became a theme colour, a block showed a figure the record does not hold, a page needed JavaScript to be read, or the site's inline-code rule (CSP) were loosened to make the design work.

## Constraints for the build

- The live site forbids inline styles and scripts. The mockups use both; the build must use classes, data attributes and stylesheet rules, and `public/` scripts.
- Fonts and photographs are served from the site itself. Photographs need smaller sizes per width; the mockup files are about 0.3 to 1.1 MB each. Two of the nine (`supreme-court.jpg`, `capitol-dome-close.jpg`) are low resolution and need better masters.
- The vertical line stretches in the mockups use CSS anchor positioning, tested only in Chromium. The build needs a layout that also works in Firefox and Safari.
- Dark theme: the mockups have none. The build keeps the toggle, with a grey and black dark theme derived from the same pairs.
- Definitions shown to readers need Ryan's approval, as before. The mockups reuse the live site's wording where it exists.

## Known rough spots in the mockups

- `d-bill.html` on phone and tablet: the page line stops at the end of the journey map and restarts with a gap, and the President line meets the journey at a right angle.
- `d-home.html` is about 12,300 px tall at 1280 and 14,900 at 390, slightly over the target at 1280. "Did you know" stickers are hidden on phones.
- Links between mockups are partial; many point to a block on the same page.

## Left to the builder

The order of work (suggested: shared tokens and line components first, then home, then one section at a time), how the line geometry is computed, and image sizes.
