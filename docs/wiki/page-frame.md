# Page frame and design tokens

Every page renders inside `src/layouts/Base.astro`, which holds the site's name, the navigation, the theme button, and the footer with the time of the last update. The look follows direction D in [Decisions: visual design](decisions-design.md).

## Tokens

The colours, fonts, type sizes, and spacing are custom properties in `src/styles/tokens.css`. `src/styles/base.css` styles the plain elements with them, and each component keeps its own rules in its `<style>` block. There are no utility classes.

**Themes.** Each colour is written once, as `light-dark(light value, dark value)`, and the browser picks one from `color-scheme`. The inline script in the layout sets `data-theme` on the root element before the first paint, from the reader's stored choice or else the system's setting, and `data-theme` sets `color-scheme`. A reader without scripts has no `data-theme`, so their page follows the system. We rejected a second block of dark values under `prefers-color-scheme`, because the same colours would then stand in two places. A browser older than `light-dark()`, which reached all the main ones in 2024, shows its default colours, and the page stays readable.

**Party colours.** Ryan's choice of direction set the other colours but not these. In each theme the Democratic and Republican colours have nearly the same contrast with the background, so neither party stands out more than the other. A mark in a party colour always carries a letter or a label as well.

**Fonts.** Only fonts already on the reader's device are used, so the serif differs from one system to another. Georgia comes near the end of the list because its digits vary in height, which looks uneven in bill numbers and dates.

**Headings.** An `h2` is styled as a small grey label, such as "Sources", because the text under it is meant to carry the weight.

## Using the frame

- A page passes `sources`, the names of the publishers its data comes from, and the footer shows them under the time. The home page passes none for now, because it shows no data yet.
- The navigation takes its links from `navLinks` in `src/lib/site.ts`. Add a link in the same change as its page, because a browser test requests every link and expects a 200.
- `CongressSwitch` shows nothing until a second covered Congress has started. The clock of the browser tests is inside the 119th, so they never see it. The unit tests of `startedCongresses` cover which Congresses it offers.
- `emptyListSentence` is for a list whose Congress has no records at all. It is not for a filter that matches nothing, because it would then say something untrue.

## Contrast

`e2e/home.spec.ts` reads the colours the browser resolves in each theme and fails if text or a party colour has a contrast below 4.5 to 1, the WCAG AA limit for text. It adds an element for each party colour to the page, because no page shows a party yet.
