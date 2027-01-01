# Design system: colours, icons, and shared pieces

Ryan asked on 2026-12-31 for colour, arrows, and drawings that break up the black and white, and for pages that feel connected. His earlier corrections still hold: no full-width bands of colour, light by default, a dark theme in grey and black, and nothing stark. Colour therefore appears only as lines, icons, and marks in a chart. [Page frame](page-frame.md) has the layout and the type.

## A colour for each section

| Token | Section | Light | Dark |
| --- | --- | --- | --- |
| `--congress` | Bills, votes, members, and topics | `#0f766e` teal | `#4fd1c0` |
| `--president` | The president's page | `#6d28d9` violet | `#d98af0` orchid |
| `--courts` | Courts | `#7d5a00` gold | `#e6c04c` |
| `--agencies` | Agencies | `#64432b` brown | `#a58c50` |
| `--money` | The [page on money](money-page.md) | `#4d6b10` olive | `#b3cf5d` |

Each has a contrast of at least 4.5 to 1 on the page and on a card in its theme, which `src/styles/tokens.test.ts` checks. Each is also at least 40 from the blue and the red of the parties in its theme, measured as the CIE76 distance in CIELAB, which the same test checks, and so is the brand's gold. That is why the president's violet turns to orchid in the dark theme, where a pale violet is near the pale blue of the Democrats. Agencies is brown because an orange is near the Republicans' red, and an amber far enough from that red is almost the gold of Courts.

**How a page gets its colour.** `sectionOf` in `src/lib/sections.ts` finds the section from the address, and the layout puts it on `body` as `data-section`. The rules in `src/styles/base.css` turn that into `--accent` and the paler `--accent-tint`. A component uses only those two and never names a section. Outside every section, as on the methodology page, the accent is the brand's gold. Part of a page can belong to another section: put `data-section` on it, as each column of the home page does.

**Where the accent is used:** the start of the rule under a heading, the line under the current link in the header, the top edge of a card with a figure or a link, icons, and the marks in a chart.

**Where it is not:**

- It never says that a number is good or bad. The bar of yes and no votes stays in the ink and a grey for that reason, because teal could be read as approval.
- It never stands for a party. Where a party is the subject, use `--dem`, `--rep`, and `--ind`, always with a letter or a name.
- It is never the only sign of something. A chosen card also has `aria-current`, and the two chambers' lines are whole and dashed.
- Running text stays in `--ink` or `--muted`.

**Other colours.** `--highlight`, a pale gold, stands behind the thing that is chosen or pointed at. `--line2`, a plum, is the second series of a chart, next to the first in the accent: the Senate's line beside the House's, and the money the government paid out beside what it took in. It follows the rule on distance from the parties' colours too. In the dark theme it was 38 from the blue of the Democrats until it became a large fill, and it is now 42 from both. Green (`--law`) and amber (`--half`) mean "became law" and "passed one chamber", and the trackers on the home page use them in place of the accent.

## Icons

`Icon` draws one of the icons in `src/lib/icons.ts`. They are lines in a box of 24 by 24, drawn by hand for this site, so nothing comes from another host and no licence applies. An icon always stands beside words that say the same, so it is hidden from a screen reader. `tile` puts it on a small square in the accent's tint. To add one, add its path to the file, and choose a picture of the subject, not of a judgement: a failed vote has a crossed circle in the section's colour, and not a red cross.

## Shared pieces

- `KeyFigures` shows a few numbers, each on a card with an icon. Give a figure an `href` only if the list it leads to has exactly what the number counts.
- `card edged` is a card with the accent along its top.
- `ExternalLink` is for links that leave the site. [Page frame](page-frame.md#using-the-frame) says how it works.

## Diagrams

A diagram may show only numbers and steps that the page has as text, and adds no explanation. The stage tracker, [the stage chart](bills-list.md#the-stage-chart), [the result bar](votes-pages.md), and the branches from the president to "Became law" and "Vetoed" are the ones so far. Arrows between parts of a list are drawn in CSS, so the list stays a plain list for a screen reader. Give every step of a path an arrow only if the step really follows from the one before. Draw a step without bills too, because an arrow over a missing step says that one led straight to the next. Nothing leads on from a step where a bill was stopped, and a line is dotted unless the bill reached the steps at both its ends.

## What answers the pointer and the keys

These classes are in `src/styles/base.css`.

- `linked` on a card or a row, with `cover` on its one main link, makes all of it lead to that link. A second link inside stays above the first and keeps its own page. Never nest links or add a click handler for this.
- Never put `linked` on a `<tr>`. WebKit does not place anything against a table row, so the link would cover the whole table in Safari. In a table it goes on the cell that holds the link, and the rest of the row stays plain text that can be selected. CI has only Chromium, which does not show the fault, so a test checks what each link is placed against.
- A covered card or row keeps an element with a `title` above the link, so that the pointer still shows the title. The party letters need this.
- `lifts` is for a card that leads somewhere: it rises, and its arrow moves. `lights` is for a row: `--highlight` appears behind it with a line in the accent, and stays there on the row in force. The light is a little wider than the text, so the text keeps the page's edges.
- `segments` is the track for the choices of a filter that are links, with the one in force filled. A filter that is a form is followed by `ActiveFilters`, which names each filter in force and takes it off.
- Every change takes 0.15 seconds, and none for a reader who asks for less motion. Colours change at once, because a fade would show when the theme changes. Add a new one to the same rule.

`ChartTips` shows the numbers of a chart at the point under the pointer. CSS does that, so it works without scripts, except for a chart whose points are not evenly spaced. A script makes the chart one slider for the keyboard, because 30 stops for the Tab key would be a trap. The last input used, the pointer or the keys, decides which point shows, and Escape hides it. The name you pass says what the chart shows, such as "Documents signed, by month". The numbers must be ones that the table under the chart has too. Put it beside the drawing, in a box of the same size with `position: relative`. If the points are not evenly spaced, pass their `places`, as the chart of the debt does: its last point is the newest record and not the end of a year. The script then moves the slots, because the [`Content-Security-Policy`](security-headers.md) allows no style in the markup. Until it has, the chart shows no tips, because evenly spaced slots would name the point beside the one under the pointer. Each slot has at least half the width it would have with even spaces, so that the pointer can reach two points that are close together.

A number that is a total leads to the list it counts only if that list has exactly as many entries. The counts on `/bills/parties` of bills introduced do not, because the list also has reserved numbers. This site has no list of the bills a member cosponsored, or of the votes a member missed.

## Forced colours

A forced-colours mode such as Windows High Contrast replaces colours and removes shadows and tints. Headings get a plain border there, and icons are drawn in the text's colour. Check a new piece with Playwright's `forcedColors: "active"`.
