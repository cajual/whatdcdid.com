# Redesign mockups, round 2: brief

Read `BRIEF.md` in this folder first. All its rules still hold (numbers only from the briefs, writing guide, party colours only on party marks, no photos of politicians, links that leave are marked, reduced motion, no JavaScript needed to read, 390/820/1280/2560, one self-contained file, no commit). This file adds Ryan's decisions after he saw round 1, and more data.

## What Ryan chose

- **The Poster design** (`c-poster.html`) is the base: its type, flat colour pairs, photo cut-outs and odd-shaped joins. Reuse its CSS variables, fonts and colour pairs exactly, so all round-2 pages look like one site.
- **Live Desk's data style** (`b-live-desk.html`) for the charts: each chart is large, runs the full width, is bold, and overlays or bleeds into its chapter. Not a small chart in a corner.
- **The connecting line becomes a metro line**, in the manner of a city transit map such as Washington's. He likes that it makes everything feel connected.
- **More data, plus "did you know" facts and callouts.** Call out what differs a lot from the norm, and what is important to know.
- **Keep the organisation of the live site.** Its sections and sub-pages are good. The design is new; the structure is not.
- **Little custom work.** The site fills itself: records come from government sources, and a model classifies, simplifies and ranks them. So every block must be a repeatable pattern that works for any record, with text that a program or a model can fill. Nothing hand-drawn for one case.

## The metro system (shared by every page)

A generic transit-diagram language. Do not copy any real transit map, logo or station name.

- Each part of the site is a **line** with its own colour, taken from the Poster palette: Congress, President, Courts, Money. Lines are thick (about 12 to 18 px), with rounded ends, and they bend only at 45 or 90 degrees with rounded corners.
- A **station** is a white circle with a thick ink ring, with its name beside it in bold caps. An **interchange**, where lines meet, is a white capsule across the lines.
- **Home page:** the lines run down the whole page. Each chapter is a station on its line, the lines meet at interchanges (for example Congress and President at "Nominations", Congress and Money at "Spending"), and they all arrive at a terminus at "Where to go next". The line draws itself on scroll, as the pink route line does now. It must pass beside or behind content, never through text or through a chart.
- **Inner pages:** a **line strip** under the header replaces the row of sub-page links. It is that section's line, drawn horizontally, with one station per sub-page and the current one marked "You are here". For Congress the stations are: Bills, Topics, Bills by party, Votes, Party votes, Member votes, Members, Nominations. On a phone the strip scrolls sideways with the current station in view.
- A small **line badge** (a coloured pill with the line's name) labels any card that belongs to a section, wherever it appears, so a reader always knows which line a thing is on.

## Patterns every page can use

Each is a block a program fills. Build them as reusable classes.

- **Did you know:** a round or starburst sticker with one fact in one sentence. Facts are in the data below.
- **Far from the norm:** a callout that shows one value against the usual one, always as a pair with the median drawn, for example a dot far along a track whose median is marked. It states the two numbers and never says why. Under it: "The record does not say why."
- **Important to know:** a bold banner for a thing with consequences for the reader (a new law, a ruling). One sentence, a line badge, a link.
- **From the record:** headline cards made from the site's own records, which a model will rank by importance. Each has a line badge, a date, one plain sentence, and the figures.
- **In the news:** headlines from outside news outlets about the people and topics on the page. This is not built yet and there are no real headlines to show, so draw it as clearly marked empty slots: "A headline from a news outlet goes here", with a slot for the outlet's name, a slot for a bias label, and the leave-the-site arrow. Do not write made-up headlines.
- **What it would cost:** a slot on a bill for the Congressional Budget Office's cost estimate (how the bill changes the deficit over ten years). No figures exist yet: show the layout with "Cost estimate not loaded yet". Do not write made-up amounts.
- **In plain words:** a short explainer block, with the label "Plain-language summary written by an AI model from the official record. It can be wrong: the record is the source." For the mockup, fill it only with definitions from the briefs.

## More data (from the live site on 2027-01-01, 119th Congress)

**Bills**
- 21,089 bills and resolutions introduced. By sponsor's party: Democrats 10,510, Independents 124, Republicans 10,444.
- How far they got (Democrats / Republicans): introduced 10,510 / 10,444; passed at least one chamber 553 / 1,348; passed both 100 / 289; sent to the president 94 / 270; became law 58 / 214.
- 18,248 of the 21,078 bills with a recorded sponsor are in committee.
- Bills with a cosponsor from another party: Democrats 4,407 of 10,510 (41.9%), Republicans 4,494 of 10,444 (43%).

**Topics** (bills, became law), in alphabetical order: Animals 81, 0. Arts, culture, and religion 149, 2. Banking and finance 808, 13. Budget and the economy 197, 9. Business and commerce 590, 8. Civil rights and liberties 247, 1. Congress 659, 2. Courts and law 231, 7. Crime and policing 1,239, 12. Disasters and emergencies 245, 3. Energy 548, 9. Environment 600, 10. Families 156, 0. Farming and food 826, 4. Foreign affairs 1,423, 5. Foreign trade 343, 4. Government and politics 1,549, 37. Health care 2,427, 13. Housing and communities 309, 2. Immigration 750, 4. Jobs and workers 496, 2. Military and national security 1,704, 27. Native Americans 276, 19. Public lands and natural resources 737, 47. Schools and education 800, 1. Science, technology, and communications 645, 7. Social Security and aid programs 185, 4. Sports and recreation 173, 2. Taxes 1,406, 9. Transportation and public works 797, 6. Water projects 126, 2.

**Votes**
- 1,744 roll-call votes. By kind: vote to pass 536, amendment 195, procedure 408, ending debate 327, nomination 251, veto override 4, attendance call 2, election 1, other 20.
- A party-line vote is one where most of one party voted against most of the other. Party-line votes by month, House then Senate ("none" means no votes counted):
  2025: Jan 15 of 25, 20 of 28. Feb 16 of 26, 69 of 70. Mar 19 of 32, 53 of 58. Apr 18 of 27, 66 of 71. May 22 of 33, 54 of 54. Jun 29 of 40, 72 of 72. Jul 17 of 33, 109 of 114. Aug none, 23 of 32. Sep 51 of 64, 34 of 36. Oct none, 62 of 66. Nov 17 of 23, 21 of 22. Dec 49 of 57, 33 of 36.
  2026: Jan 35 of 47, 17 of 20. Feb 25 of 30, 23 of 23. Mar 23 of 30, 25 of 31. Apr 34 of 47, 37 of 39. May 21 of 36, 16 of 17. Jun 28 of 42, 58 of 62. Jul 36 of 50, 23 of 25. Aug 0 of 2, 9 of 14. Sep 16 of 29, 17 of 25. Oct none, none. Nov 6 of 15, 24 of 24. Dec 30 of 54, 50 of 60.
- Members voting with most of their own party, all kinds of vote: Democrats 95.8%, Republicans 96.1%.
- Newest votes:
  - Dec 21, 2026, House: did not pass S. 2440 (conveying National Forest land in Franklin County, Mississippi), 159 yes, 173 no. Failed.
  - Dec 21, 2026, House: passed S. 6088, Export Controls Modernization Act of 2026, 331 yes, 0 no. Passed.
  - Dec 21, 2026, House: motion to agree to the Senate's changes to H.R. 6504 (Texas wildfire relief payments), 182 yes, 150 no. Failed; this kind of motion needs two thirds.
  - Dec 20, 2026, Senate: did not confirm Nathaniel Morris as Ambassador to Colombia, 44 yes, 54 no. Failed.
  - Dec 20, 2026, Senate: confirmed Gregory Todd Butler as a judge on the Fifth Circuit court of appeals, 51 yes, 47 no. Passed.
  - Dec 20, 2026, Senate: confirmed Peter A. Feldman to the Consumer Product Safety Commission, 51 yes, 47 no. Passed.
  - Dec 20, 2026, Senate: motion to end debate on taking up S. 4784, 56 yes, 42 no. Failed; ending debate needs 60.
  - Dec 20, 2026, Senate: agreed to the House's changes to S. 1353, 73 yes, 25 no. Passed.

**Members far from the norm** (members listed in every vote of their chamber: 745 House votes, 999 Senate votes)
- Votes missed ("did not vote"). House: the median member missed 15 of 745; 18 members missed none. Most missed: Frederica S. Wilson (D, Florida) 227, Neal P. Dunn (R, Florida) 193, Wesley Hunt (R, Texas) 160, Thomas H. Kean (R, New Jersey) 146. Senate: the median senator missed 25 of 999; 1 missed none. Most missed: Mitch McConnell (R, Kentucky) 177, Thomas Tillis (R, North Carolina) 121, Ruben Gallego (D, Arizona) 118, Christopher Murphy (D, Connecticut) 109.
- Voting with their own party. House median 97.3%. Lowest: Thomas Massie (R, Kentucky) 73.1%, Henry Cuellar (D, Texas) 75.9%, Jared F. Golden (D, Maine) 78.3%, Chip Roy (R, Texas) 78.5%. Highest: David Rouzer (R) 99.3%. Senate median 96.7%. Lowest: John Fetterman (D, Pennsylvania) 81.2%, Rand Paul (R, Kentucky) 84.1%, Susan M. Collins (R, Maine) 85.0%, Jeanne Shaheen (D, New Hampshire) 86.8%. Highest: Tim Scott (R) and Mike Crapo (R) 99.7%.
- No member of either chamber voted with their party every time.
- Always show both parties' outliers together, and state that the record does not say why a member missed a vote.

**Facts for "Did you know" stickers** (use as written or shortened without changing meaning)
- Most bills never leave committee: 18,248 of 21,078 are still there.
- About 4 in 10 bills have a cosponsor from the other party.
- Health care has the most bills of any topic, 2,427, and 13 of them became law.
- Public lands and natural resources has the most new laws of any topic: 47.
- 251 of the 1,744 roll-call votes were on the president's nominations.
- The Supreme Court decided 21 of 43 counted opinions 9 to 0, and 3 of them 5 to 4.
- The Court issued 28 of its 73 opinions in June.
- The president signed 46 executive orders in January 2025, the most of any month.
- Ending debate in the Senate takes 60 votes, so a bill can have a majority and still stop.
- No member of Congress voted with their party every time.

## Sections of the live site (keep them)

Congress: Bills, Topics, Bills by party, Votes, How the parties voted, How each member voted, Members, Nominations. President: Documents, Executive orders. Courts: terms, opinions, arguments. Money: Debt, Deficit. Agencies (not filled yet). Headlines (not built yet). How this works. Search.
