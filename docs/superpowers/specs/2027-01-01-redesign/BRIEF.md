# Redesign mockups: brief

Ryan asked on 2027-01-01 for a more engaging design. In his words: the site is "starting to be overwhelming with the amount of pages/text", and he wants "large (open source) imagery, bold titles, highlighting the most important details, animations and thematic elements, bold color contrasts, unique design flows and designs that feel more fluid than a series of tables/columns/boxes". It must work on phone, tablet and desktop. He asked for three versions that go in three different directions.

Each mockup is one self-contained HTML file in this folder: a new home page for What DC Did, built as one scrolling story. A reader who does not follow politics should get the most important fact of each part of the government in one screen each, and see where to go for more.

## What every mockup has

In this order, as chapters of one page:

1. **Opening.** The name "What DC Did", one line on what the site is ("What the federal government did, from its own records"), and the single newest fact.
2. **Congress.** "Makes the laws."
3. **President.** "Carries them out."
4. **Courts.** "Decide what they mean."
5. **Money.**
6. **Who is in Congress.** The seats of both chambers.
7. **Where to go next.** Five doors: Congress, President, Courts, Money, How this works. Also a search field.

Each chapter has exactly: one very large number or fact, one plain sentence that says what it means, one visual made from the data, and one link that leads deeper ("See every law", "All 689 documents"). Two or three smaller supporting figures are fine. No tables, and no paragraphs longer than two sentences.

The navigation has five links, not the ten the site has now: Congress, President, Courts, Money, How this works, and a search button.

## Rules that hold for all three

- **Numbers:** use only the figures in "Data" below, exactly as written. Do not invent a figure, a headline, a quote, a name or a trend. Do not say why something happened.
- **Words:** read `docs/writing-guide.md` first and check your text against its last section. Plain words, whole sentences, no slogans, no exclamation marks, no "unlock", "dive", "journey".
- **Parties:** blue (#1f5fae) and red (#b8322a) appear only on the dots or bars that stand for Democrats and Republicans. They are never a theme colour. Independents are grey. Nothing in the design may lean to a party.
- **People:** no photos of politicians. Buildings and places only.
- **Photos:** only the files in `img/`. They are Carol M. Highsmith's photographs from the Library of Congress, which are in the public domain. Put a small credit in the footer: "Photographs: Carol M. Highsmith Archive, Library of Congress".
- **Links that leave the site** carry an arrow (↗), the site's name, and open in a new tab. Links inside the site do not.
- **Motion:** it must add meaning or delight, never block reading. Use CSS and `IntersectionObserver`; no library, no framework, no build step. With `prefers-reduced-motion: reduce`, nothing moves and everything is visible at once. Content must also be visible if JavaScript does not run.
- **Responsive:** design it for 390, 820, 1280 and 2560 pixels wide. On a phone nothing scrolls sideways unless it is a deliberate swipe rail with a visible cue. At 2560 the page must use the width and not sit as a narrow column in the middle.
- **Accessible:** real headings in order, alt text on photos that carry meaning (empty alt on decoration), text contrast of at least 4.5 to 1 also over photos, visible focus, links and buttons at least 44 pixels high on a phone.
- **Theme:** light is the default. Do not make the page ground dark blue. (Photos with a dark overlay under white type are fine.)
- **Fonts:** you may load open-licence fonts from Google Fonts for the mockup. Name them in a comment at the top of the file, because the real site will host them itself.
- **One file:** CSS in a `<style>`, JavaScript in a `<script>` at the end. The real site forbids inline code, so keep both tidy enough to move into files later.

## Data (from the live site on 2027-01-01)

**Congress, 119th Congress**
- 272 bills have become law.
- 809 bills have passed one chamber and wait on the other.
- Newest law: H.J.Res. 210, became law December 30, 2026.
- Bills with an action, by day, December 3, 2026 to January 1, 2027 (House, Senate): Dec 3 71/45, Dec 4 17/0, Dec 5 0/0, Dec 6 0/0, Dec 7 1/17, Dec 8 97/53, Dec 9 142/81, Dec 10 91/59, Dec 11 45/35, Dec 12 1/0, Dec 13 0/0, Dec 14 63/23, Dec 15 73/39, Dec 16 120/81, Dec 17 75/47, Dec 18 85/86, Dec 19 1/7, Dec 20 17/17, Dec 21 90/31, Dec 22 73/11, Dec 23 4/0, Dec 24 17/0, Dec 25 0/0, Dec 26 0/0, Dec 27 0/0, Dec 28 22/1, Dec 29 0/0, Dec 30 55/51, Dec 31 72/0, Jan 1 0/0.

**President**
- 298 executive orders signed since the term began on January 20, 2025, and published in the Federal Register.
- 689 documents of all kinds in the same time.
- Executive orders by month: 2025: Jan 46, Feb 30, Mar 33, Apr 34, May 14, Jun 9, Jul 15, Aug 17, Sep 11, Oct 1, Nov 7, Dec 8. 2026: Jan 10, Feb 8, Mar 10, Apr 4, May 5, Jun 6, Jul 2, Aug 7, Sep 11, Oct 4, Nov 1, Dec 5.
- Newest: Executive Order 14444, signed December 11, 2026.
- 1,007 civilian nominations sent to the Senate in the 119th Congress; 734 recorded as confirmed.

**Supreme Court, October Term 2025** (October 6, 2025 to October 4, 2026; the last complete term)
- 73 opinions: 56 signed by a justice, 17 unsigned.
- Results read for 65 of them: 31 reversed, 18 affirmed, 11 vacated, 4 mixed, 1 dismissed.
- How the justices split, for the 43 opinions with a count: 9 to 0: 21, 8 to 0: 1, 8 to 1: 6, 7 to 2: 2, 6 to 3: 10, 5 to 4: 3.
- Opinions by month: Oct 0, Nov 2, Dec 1, Jan 8, Feb 5, Mar 8, Apr 6, May 10, Jun 28, Jul 0, Aug 2, Sep 3.
- Current term (began October 5, 2026): 3 opinions so far, 21 arguments with a transcript.
- "Reversed" means the Court overturned the judgment of the court below. "Affirmed" means it left that judgment in place.

**Money**
- National debt: $40.90 trillion on December 30, 2026.
- Debt at the end of each year, in trillions of dollars: 1995 4.99, 2000 5.66, 2005 8.17, 2010 14.03, 2015 18.92, 2016 19.98, 2017 20.49, 2018 21.97, 2019 23.20, 2020 27.75, 2021 29.62, 2022 31.42, 2023 34.00, 2024 36.22, 2025 38.51, 2026 40.90.
- Deficit in fiscal year 2026: $1.99 trillion. A deficit is what the government paid out beyond what it took in.
- Amounts are not adjusted for inflation; say so near the chart.

**Who is in Congress**
- House: 216 Democrats, 1 Independent, 220 Republicans (437 members, which includes 5 Delegates and 1 Resident Commissioner from places that are not states).
- Senate: 46 Democrats, 2 Independents, 52 Republicans (100 members).

## Photos in `img/` (2560 pixels wide)

- `capitol-dome.jpg`: the Capitol dome against a blue sky with clouds.
- `capitol-dome-close.jpg`: the top of the dome, close, warm light.
- `capitol-rotunda.jpg`: inside the dome looking up, with a statue in silhouette.
- `capitol-blossoms.jpg`: the Capitol through cherry branches, black and white.
- `white-house-aerial.jpg`: the White House and its grounds from the air, autumn.
- `supreme-court.jpg`: the Supreme Court building, front view, deep blue sky.
- `supreme-court-pediment.jpg`: the pediment and columns, close ("Equal Justice Under Law").
- `treasury.jpg`: the Treasury building, front view with a statue.
- `mall-aerial.jpg`: Washington from the air, with the Washington Monument and the river.

## The site's own colours, if you want them

Congress #0f766e, President #6d28d9, Courts #7d5a00, Agencies #64432b, Money #4d6b10, ink #17181a. Headings on the live site are set in Archivo Narrow. You do not have to keep any of these.

## Checking your work

`node docs/superpowers/specs/2027-01-01-redesign/shot.mjs <file.html> <out.png> <width> [reduce]` takes a full-page screenshot at a width. With `reduce` it asks for reduced motion, so everything should be visible in it. Without it, the script scrolls the page slowly first so that scroll animations have run. Look at your screenshots at 390, 820, 1280 and 2560 and fix what you see: overlapping text, text that is hard to read over a photo, empty bands, a narrow column on a wide screen, anything cut off. Put screenshots in the scratchpad folder you are given, not in the repository.

Do not commit, push, or touch any file outside this folder.
