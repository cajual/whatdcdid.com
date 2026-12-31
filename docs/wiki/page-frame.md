# Page frame and design tokens

Every page renders inside `src/layouts/Base.astro`, which holds the site's name, the navigation, the [search](search.md) field, the theme button, and the footer with the time of the last update. The look follows mockup G in [Decisions: visual design](decisions-design.md), which replaced direction D on 2026-12-31.

## Tokens

The colours, fonts, type sizes, and spacing are custom properties in `src/styles/tokens.css`. The colours have the names and values of the mockup, apart from the two that the section on contrast gives. `src/styles/base.css` styles the plain elements with them and has the few classes that several pages share: `card`, `chip`, `button`, and `beside`, which puts a narrow column next to a wide one. Everything else is in the `<style>` block of its component.

**Themes.** The first view is light, whatever the reader's system asks for. Ryan asked for this on 2026-12-31, with a dark theme in grey and black and not in blue. The page has no `data-theme` until the reader chooses dark with the button. On later visits the inline script in the layout reads the stored choice and sets `data-theme="dark"` before the first paint, so the page does not flash. A choice stored before this change still applies. A reader without scripts always gets the light theme, and so does the 503 page. The dark values stand in the file once, and `src/styles/tokens.test.ts` fails if the dark theme leaves out a colour that the light one has, or if a style asks for the system's theme.

**Party colours.** In each theme the Democratic and Republican colours have nearly the same contrast with the background, so neither party stands out more than the other. A mark in a party colour always carries a letter or a label as well. Blue and red are used for nothing else.

**Fonts.** Headings, labels, and buttons use Archivo Narrow in weights 600 and 700. The two files in `src/assets/fonts/` are the ones its designers publish, unchanged, from `fonts/webfonts/` in `Omnibus-Type/ArchivoNarrow` on GitHub at commit `9793ec77b668`, which is also the commit that Google Fonts builds from. The licence, the SIL Open Font License 1.1, is beside them and has to stay with them. The site serves the files itself, because the [`Content-Security-Policy`](security-headers.md) allows no other host for fonts. The layout preloads both. Running text stays in the reader's own sans-serif. The serif is gone. They are under `src/` and not `public/` so that the build names each by its contents: the server then sends them with a year's cache time, as it does the stylesheets. A file in `public/` keeps its name and is checked with the server on every page, and the headings could flash in the fallback font each time.

**Type and width.** The root font size grows with the window, from 16px on a phone to 23px from about 2550px on, and nearly every length is in `rem`, so the whole page grows with it. The size is itself written in `rem`, so a reader who has set a larger text size in the browser gets a larger page. A page is at most `--page-width` (100rem) wide with its gutters, which is 2300px at the largest size. Ryan's monitor is about 2575px wide, and two earlier mockups looked there like a thin strip with small type. A media query in `rem` counts the text size set in the browser and not the root font size, so 62rem is 992px at the usual 16px.

**Every block fills its column.** No component sets a narrower width for its text. Ryan asked for this on 2026-12-31, because notes and articles that were narrower than the page wrapped short of the rules above and below them. Lines as long as this page is wide would be hard to read, so from 992px on the page has columns instead: the chart beside the list of bills, the party figures beside the list of members, the people beside a bill's history, and the text of the methodology page in two columns. The home page keeps one column until its redesign. The methodology page sets its text in two columns on a wide screen, but a section with a single block keeps the full width, so that no half of the page stands empty.

**Headings.** An `h2` is a small label in capitals with a rule under it, such as "Sources", because the text under it is meant to carry the weight.

**Navigation on a phone.** The links wrap onto more rows, so there is no menu that needs a script. Below 1120px the theme button stands beside the name, down to a width of 320px, and the links get the rows below. The button is then drawn before the links but still gets the keyboard focus after them, because the order in the markup is the one for a wide screen.

**The search field.** From 1664px on, the field stands between the links and the theme button, as in the mockup. Below that it has a row of its own under the links, as wide as the page. We measured where the change has to be: at 1504px the field fits beside the seven links but cuts off about a third of its placeholder, and at 1664px the whole placeholder shows. A new navigation link moves that point, and `e2e/search.spec.ts` then fails. At 320px the last letters of the placeholder are cut off. The label is for screen readers only. As with the theme button, the keyboard focus follows the markup, so on a narrower screen the field gets it before the button that is drawn above it.

## Using the frame

- A page passes `sources`, the names of the publishers its data comes from, and the footer shows them under the time.
- `lastUpdated` is required, so that no page leaves out the time by accident. A page that shows no data passes `undefined` and gets no footer. The 404 page, the methodology page, and the pages that are not built yet do.
- `searchQuery` puts the query in the search field and `noindex` asks search engines to leave the page out. Only the search page passes them.
- The navigation takes its links from `navLinks` in `src/lib/site.ts`. Add a link in the same change as its page, because a browser test requests every link and expects a 200. "Congress" leads to the bills list until Congress has a page of its own. A link is marked with `aria-current="page"` on its own page and `aria-current="true"` on a page under it, such as a bill's page under the bills list. ARIA gives `page` for the current page and `true` for the current item in a set, and asks for the attribute wherever a link is styled as the current one.
- The current navigation link is marked by a line that only it has. The other links have no line at all, not a transparent one, because a forced-colours mode such as Windows High Contrast draws transparent borders and every link would then look current. For the same reason the current Congress in the switch is also underlined in that mode, where its filled background is removed.
- `NotBuilt` stands for a part of the site without data, such as `/president`. It has a fixed sentence and a list of what the part will show. It must not hold a number, a date, a status, or a dash that could be read as zero. Its heading is an `h2` unless the page passes `level={1}`.
- Add a new kind of page to `e2e/pages.ts`. The tests for the policy, the themes, and sideways scrolling visit every page in it.
- `CongressSwitch` shows nothing until a second covered Congress has started. Its links keep the page's query, such as a filter, and drop only `page`, because page 7 of one Congress means nothing in another. The clock of the browser tests is inside the 119th, so they never see the switch; `src/components/components.test.ts` renders it with two Congresses.
- `emptyListSentence` is for a list whose Congress has no records at all. It is not for a filter that matches nothing, because it would then say something untrue.

## The 404 page

`src/pages/404.astro` replaces the one built into Astro, which carries Astro's logo. Astro shows it for an address that no page has, and also when a page answers 404 without a body, as the bill and member pages do. It must not run a query: Astro would then fail to render it while the database is down, and `e2e/outage.spec.ts` checks that it still appears.

## Contrast

`e2e/home.spec.ts` reads the colours the browser resolves in each theme and fails if text or a party colour has a contrast below 4.5 to 1, the WCAG AA limit for text, on the page or on a card. It adds an element for each colour the home page does not show.

Two light colours differ from the mockup. `--brand` is `#a26b1b` and not `#b7791f`, which has 3.6 to 1 on the white header. `--ind` keeps the site's earlier `#666666`. Green and amber (`--law` and `--half`) have only 4.2 to 1 on `--surface2`, so do not use them for text on a chip. `--brand` has 4.1 to 1 on the page in the light theme, so its text is for the header and white cards only. The line under a link is in that colour too, but the link's text is not.
