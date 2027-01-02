# Design system: colours, icons, and shared pieces

The site is being rebuilt in the poster design that Ryan chose on 2027-01-01 ([the spec](../superpowers/specs/2027-01-01-redesign/DESIGN.md), [the decision](decisions-design.md#the-poster-design)). The first stage, which this page describes, gives every page the new colours, type, header, metro line, and title. The bodies of the pages keep the structure they had, and later stages redo them. [Page frame](page-frame.md) has the layout and the type.

## Three colours for each section

| Section | Line (`--congress-line` and so on) | Text on the line | Accent, light (`--congress` and so on) | Accent, dark |
| --- | --- | --- | --- | --- |
| Congress | `#f7b917` mustard | ink | `#7a5800` | `#f7b917` |
| President | `#8d3f9e` purple | white | `#8f3d96` | `#d98af0` |
| Courts | `#ff7b2e` orange | ink | `#6a4a20` | `#ff8418` |
| Agencies | `#5cc6d0` turquoise | ink | `#16676b` | `#5cc6d0` |
| Money | `#16805a` green | white | `#10704d` | `#3fb08a` |
| None, such as the methodology page | `#dccbf4` lilac, in the dark theme `#e4cdf0` | ink | `--brand`, `#7a5800` | `#f7b917` |

**Why three.** The line colours are Ryan's choice. Mustard has a contrast of 1.6 to 1 with the page and orange 2.4, so neither can be a word, an icon, or a thin line in a chart. A line colour is therefore only ever a fill, with an edge in the ink or text on it, and the accent is a darker relative of it (in the dark theme a lighter one) for everything that has to be read. We rejected darkening the line colours, which would have lost the look, and drawing every chart in ink as the mockups do, because the darkest boxes of the party-line grid need a colour that is not the ink.

**A line has one colour in both themes**, because the colour is its name. Only its edge changes, with the ink. The lilac has another value in the dark theme because the first is 33 from the light blue of the Democrats there.

**Agencies is turquoise** because the spec left it open and the other four lines, the pink of stickers, and the parties' blue and red took the rest of the circle. It is 60 from the Democrats' blue.

**What the tests check** (`src/styles/tokens.test.ts`). Each accent has at least 4.5 to 1 on the page and on a card, and is at least 40 from the blue and the red of the parties in its theme, measured as the CIE76 distance in CIELAB. The text on each line, on pink, and on a dark block has at least 4.5 to 1. The line colours are held to 35 from the parties' colours and not 40: orange is 36 from the Republicans' red and purple 39 from the Democrats' blue, and Ryan chose both. A line never stands near a party's mark without its name, so the text is not the risk, but no nearer colour may be added. The accent of Courts is a brown for the same reason: a readable dark orange would be only 25 to 30 from that red.

**How a page gets its colours.** `sectionOf` in `src/lib/sections.ts` finds the section from the address, and the layout puts it on `body` as `data-section`. The rules in `src/styles/base.css` turn that into `--accent`, its paler `--accent-tint`, `--line`, and `--on-line`. A component uses only those and never names a section. Part of a page can belong to another section: put `data-section` on it, as each chapter of the home page does.

**Where the line colour is used:** the metro lines, the title's background in the light theme, the start of the rule under a heading, the top edge of a card, the square behind an icon, and `LineBadge`. **Where the accent is used:** icons without a square, the marks in a chart, and a page's title in the dark theme.

**Where neither is used:**

- They never say that a number is good or bad. The bar of yes and no votes has the ink and the colour of a card for that reason, because a colour could be read as approval.
- They never stand for a party. Where a party is the subject, use `--dem`, `--rep`, and `--ind`, always with a letter or a name.
- They are never the only sign of something. A chosen card also has `aria-current`, the lines of two series are whole and dashed, and the bars of the two chambers on the home page go up and down.
- Running text stays in `--ink` or `--muted`.

**Other colours.** `--highlight`, a pale gold, stands behind the thing that is chosen or pointed at. `--pink` marks the station the reader is at and is the colour of a sticker, and `--slab` is a dark block in either theme. `--line2`, a plum, is the second series of a chart, next to the first in the accent: the Senate's line beside the House's, and the money the government paid out beside what it took in. It follows the rule on distance from the parties' colours too. It is almost the president's accent in the light theme, so do not use it in a chart of that section. Green (`--law`) and amber (`--half`) mean "became law" and "passed one chamber".

## Icons

`Icon` draws one of the icons in `src/lib/icons.ts`. They are lines in a box of 24 by 24, drawn by hand for this site, so nothing comes from another host and no licence applies. An icon always stands beside words that say the same, so it is hidden from a screen reader. `tile` puts it on a small square in the colour of the section's line. To add one, add its path to the file, and choose a picture of the subject, not of a judgement: a failed vote has a crossed circle in the section's colour, and not a red cross.

## Shared pieces

- `KeyFigures` shows a few numbers, each on a card with an icon. Give a figure an `href` only if the list it leads to has exactly what the number counts.
- `card edged` is a card with the colour of the section's line along its top.
- `LineBadge` names a section in a pill of its line's colour, for a record that stands among those of other sections.
- `votes/KeepGoing` ends a page whose body has a metro line, with the next stops. `meets` names the section whose line it meets at the last one. `change` on an earlier stop draws a short piece of another line that stops there too. The page's stylesheet has to give `stretch`, `chapter`, and `metro` their places, as `votes.css` and `money.css` do.
- `ExternalLink` is for links that leave the site. [Page frame](page-frame.md#using-the-frame) says how it works.

## The metro lines

Ryan asked for a line like those of the Washington metro, because it "makes everything feel connected", and added that metro lines run at diagonals. A line therefore turns only by 45 degrees, with rounded bends, and never by a right angle.

**Across the top: `LineStrip`.** The layout draws it on every page of a section, from `stations` in `src/lib/sections.ts`. To add a page to a section, add its station there. `lineStops` marks the station the reader is at: the most exact address wins, so `/votes/parties` marks "Party votes" and one vote marks "Votes". As in the header, `aria-current` is `page` on the page itself and `true` on a page under it. The stations keep the Congress in the address. A page with filters passes `views` to the layout, the addresses from `src/lib/related-pages.ts` that keep those filters too.

- A station that belongs to another section stands at the end of the line as a capsule, and that section's line leaves it. Congress meets the president's line at "Nominations", a page of the president's section since 2027-01-02, and the president's line meets that of Agencies at "Agencies". That is also the way from the header to `/agencies`.
- Courts and Money have one page each, so their line has one station. We kept it, so that every section looks the same and has room for more.
- On a narrow screen the strip can be swiped. A fade and an arrow say so. A small script opens it at the current station and takes the arrow away at the end. Without the script it opens at its start, and the arrow stays.

**Down a page:** the class `metro` on a block, `Stop`, `MetroLane`, and `MetroBranch`, with their rules in `src/styles/metro.css`. The lists of votes and of bills, the page of a vote, the page on money, the president's page, and the courts page use `metro` and `MetroLane`, the list of members `metro` and `Stop`, and the nominations `metro`. The home page has [its own](#the-trunk-of-the-home-page). `metro` draws the line in the left margin, or the right one with `on-right`, and `starts` or `ends` cut it at the first or last stop. `MetroLane` is a free band between two such blocks, where the line changes sides. Nothing else may stand in it, because a line never crosses text or a chart.

- The mockups place these parts with CSS anchor positioning, which was tested only in Chromium. Here they are boxes and drawings of a fixed size, all measured in one unit, the edge of the line. We looked at them in Chromium and Firefox. Playwright's WebKit does not start on Ryan's machine, because a system library is missing, so Safari is still to be checked.
- The unit is rounded to whole pixels. Without that, the browser rounds the borders of a box and not the strokes of a drawing, and the line has a notch where the two meet.
- `metro` keeps the margins of its content inside. Otherwise the last paragraph's margin would leave a gap in the line.

Nothing moves but a station under the pointer, and that not for a reader who asks for less motion.

## The trunk of the home page

Four lines run down the home page beside each other. `src/lib/trunk.ts` works out every path, in hundredths of the page's width, for a phone, a tablet, and a desktop. The markup has a drawing for each, and the stylesheet shows one, so the lines are complete without scripts.

- `Chapter` is a stretch of the page on one colour, with a shaped upper edge. Its colours are the variables `--back`, `--fg`, `--second`, and `--up` in `src/styles/home.css`. In the dark theme the chapters are greys and the colour moves to the text and the marks.
- `TrunkLane` is a free band in which the lines cross to the other side. Nothing else may stand in it.
- `Leg` is a stretch with the lines down one side. Its text keeps clear of them by `--rail`.
- A chart as wide as the page stands between two legs. The lines go into the ground above it (`into`) and come out below it (`out`).
- `Branches` leave their chapter's line at 45 degrees and end at a station with a link.

`.home` is a size container, and its measures are in `cqi`, so the page keeps its proportions on a wide screen. A container cannot ask for its own width, so the variables that change with the width are set on `.home > *`.

`e2e/home.spec.ts` takes a point for every 6 pixels of each line at five widths, and fails if one is inside a line of text or a chart. Two things may cover a line, and then it runs behind them: the strip of facts and the round picture in Money.

## Blocks for one fact

Each takes its words and numbers as properties and reads no data. The home page uses all three.

- `Sticker`: "Did you know", a figure, and one sentence. Its shape grows with the text, but a paragraph does not belong in it.
- `NormTrack`: one value on a scale from zero beside the median of its group. Both numbers are text, and it ends with "The record does not say why.", because a reader will look for a reason and the site has none to give. A group of them passes `why={false}` and says it once for all.
- `Banner`: "Important to know", for one record with consequences, with its section, its date, and a link.

## Diagrams

A diagram may show only numbers and steps that the page has as text, and adds no explanation. The steps on [a bill's page](bill-page.md), [the stage chart](bills-list.md#the-stage-chart), [the result bar](votes-pages.md), and the branches from the president to "Became law" and "Vetoed" are the ones so far. Arrows between parts of a list are drawn in CSS, so the list stays a plain list for a screen reader. Give every step of a path an arrow only if the step really follows from the one before. Draw a step without bills too, because an arrow over a missing step says that one led straight to the next. Nothing leads on from a step where a bill was stopped, and a line is dotted unless the bill reached the steps at both its ends.

## What answers the pointer and the keys

These classes are in `src/styles/base.css`.

- `linked` on a card or a row, with `cover` on its one main link, makes all of it lead to that link. A second link inside stays above the first and keeps its own page. Never nest links or add a click handler for this.
- Never put `linked` on a `<tr>`. WebKit does not place anything against a table row, so the link would cover the whole table in Safari. In a table it goes on the cell that holds the link, and the rest of the row stays plain text that can be selected. CI has only Chromium, which does not show the fault, so a test checks what each link is placed against.
- A covered card or row keeps an element with a `title` above the link, so that the pointer still shows the title. The party letters need this.
- `lifts` is for a card that leads somewhere: it rises, and its arrow moves. `lights` is for a row: `--highlight` appears behind it with a line in the section's colour, and stays there on the row in force. The light is a little wider than the text, so the text keeps the page's edges.
- `segments` is the track for the choices of a filter that are links, with the one in force filled. A filter that is a form is followed by `ActiveFilters`, which names each filter in force and takes it off.
- Every change takes 0.15 seconds, and none for a reader who asks for less motion. Colours change at once, because a fade would show when the theme changes. Add a new one to the same rule.

`ChartTips` shows the numbers of a chart at the point under the pointer. CSS does that, so it works without scripts, except for a chart whose points are not evenly spaced. A script makes the chart one slider for the keyboard, because 30 stops for the Tab key would be a trap. The last input used, the pointer or the keys, decides which point shows, and Escape hides it. The name you pass says what the chart shows, such as "Documents signed, by month". The numbers must be ones that the table under the chart has too. Put it beside the drawing, in a box of the same size with `position: relative`. If the points are not evenly spaced, pass their `places`, as the chart of the debt does: its last point is the newest record and not the end of a year. The script then moves the slots, because the [`Content-Security-Policy`](security-headers.md) allows no style in the markup. Until it has, the chart shows no tips, because evenly spaced slots would name the point beside the one under the pointer. Each slot has at least half the width it would have with even spaces, so that the pointer can reach two points that are close together.

A number that is a total leads to the list it counts only if that list has exactly as many entries. The counts on `/bills/parties` of bills introduced do not, because the list also has reserved numbers. This site has no list of the bills a member cosponsored, or of the votes a member missed.

## Forced colours

A forced-colours mode such as Windows High Contrast replaces colours and removes shadows and tints. Headings get a plain border there, and icons are drawn in the text's colour. The metro lines keep their edges and lose their colour, in their boxes and in their drawings, and the strip is still readable by its stations and names. A drawing with `forced-color-adjust: none` keeps its own colours while the chapter behind it loses its, so its text, lines, and marks need `CanvasText` and `Canvas` in a `forced-colors` rule. Check a new piece with Playwright's `forcedColors: "active"`.
