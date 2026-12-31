# Page frame and design tokens

Every page renders inside `src/layouts/Base.astro`, which holds the site's name, the navigation, the theme button, and the footer with the time of the last update. The look follows direction D in [Decisions: visual design](decisions-design.md).

## Tokens

The colours, fonts, type sizes, and spacing are custom properties in `src/styles/tokens.css`. `src/styles/base.css` styles the plain elements with them, and each component keeps its own rules in its `<style>` block. There are no utility classes.

**Themes.** The inline script in the layout sets `data-theme` on the root element before the first paint, from the reader's stored choice or else the system's setting. A reader without scripts has no `data-theme`, so their page follows `prefers-color-scheme`. The dark values stand in the file twice, once for each case, and `src/styles/tokens.test.ts` fails if the two copies differ or if the dark theme leaves out a colour the light one has. CSS's `light-dark()` would need each colour only once, but we dropped it: a browser from before 2024 does not know the function and would lose every colour, including the outline that shows a keyboard user where the focus is.

**Party colours.** Ryan's choice of direction set the other colours but not these. In each theme the Democratic and Republican colours have nearly the same contrast with the background, so neither party stands out more than the other. A mark in a party colour always carries a letter or a label as well.

**Fonts.** Only fonts already on the reader's device are used, so the serif differs from one system to another. Georgia comes near the end of the list because its digits vary in height, which looks uneven in bill numbers and dates.

**Width.** Every page has one column width, `--page-width` (64rem), and every block fills it. `body` adds its gutters to that number, because its `max-width` counts the padding. No component sets a narrower width for its text. Ryan asked for this on 2026-12-31: notes capped at 45rem and articles at 58rem inside a 75rem page made paragraphs wrap short of the rules above and below them. The party bars keep their own width because they are a chart. 64rem is the intended measure, chosen for alignment over line length: at a 1280px window a small note runs to about 145 characters a line and a serif paragraph beside a section label to about 115, both above the usual ceiling of about 80 for running text. The answer to long lines is less running text on a page, not a narrower block inside the column.

**Headings.** An `h2` is styled as a small grey label, such as "Sources", because the text under it is meant to carry the weight.

## Using the frame

- A page passes `sources`, the names of the publishers its data comes from, and the footer shows them under the time.
- `lastUpdated` is required, so that no page leaves out the time by accident. A page that shows no data passes `undefined`, and its footer has no line about it. The 404 page and the methodology page do.
- The navigation takes its links from `navLinks` in `src/lib/site.ts`. Add a link in the same change as its page, because a browser test requests every link and expects a 200. A link is marked with `aria-current="page"` on its own page and `aria-current="true"` on a page under it, such as a bill's page under the bills list. ARIA gives `page` for the current page and `true` for the current item in a set, and asks for the attribute wherever a link is styled as the current one.
- `CongressSwitch` shows nothing until a second covered Congress has started. Its links keep the page's query, such as a filter, and drop only `page`, because page 7 of one Congress means nothing in another. The clock of the browser tests is inside the 119th, so they never see the switch; `src/components/components.test.ts` renders it with two Congresses.
- `emptyListSentence` is for a list whose Congress has no records at all. It is not for a filter that matches nothing, because it would then say something untrue.

## The 404 page

`src/pages/404.astro` replaces the one built into Astro, which carries Astro's logo. Astro shows it for an address that no page has, and also when a page answers 404 without a body, as the bill and member pages do. It must not run a query: Astro would then fail to render it while the database is down, and `e2e/outage.spec.ts` checks that it still appears.

## Contrast

`e2e/home.spec.ts` reads the colours the browser resolves in each theme and fails if text or a party colour has a contrast below 4.5 to 1, the WCAG AA limit for text. It adds an element for each party colour to the page, because the home page shows no party.
