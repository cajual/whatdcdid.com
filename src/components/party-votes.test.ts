import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import type { VoteTally } from "../queries/party-votes";
import PartyVotes from "./PartyVotes.astro";

const container = await AstroContainer.create();

const render = (
  component: Parameters<typeof container.renderToString>[0],
  props: Record<string, unknown>,
) => container.renderToString(component, { props });

/** The text of the HTML, with each run of white space as one space. */
const textOf = (html: string) =>
  html
    .replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const hrefs = (html: string) =>
  [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map(([, href]) =>
    href?.replaceAll("&#38;", "&").replaceAll("&amp;", "&"),
  );

const now = new Date("2025-03-15T12:00:00Z");

const tally = (fields: Partial<VoteTally>): VoteTally => ({
  month: "2025-01",
  chamber: "house",
  kind: "passage",
  votes: 4,
  counted: 4,
  partyLine: 3,
  ...fields,
});

const page = (request: object, tallies: VoteTally[], splits: object[] = []) =>
  render(PartyVotes, {
    request: { congress: 119, ...request },
    now,
    tallies,
    splits,
  });

test("each chamber has its figure, and the months without votes break its line", async () => {
  const html = await page({}, [
    tally({}),
    tally({ month: "2025-03", votes: 3, counted: 2, partyLine: 1 }),
    tally({
      chamber: "senate",
      kind: "cloture",
      votes: 1,
      counted: 1,
      partyLine: 0,
    }),
  ]);
  const text = textOf(html);
  expect(text).toContain("House 4 of 6 votes (67%) 1 more vote is left out.");
  expect(text).toContain("Senate 0 of 1 vote (0%)");
  expect(text).toContain("February 2025 No votes counted No votes counted");
  // Three lone months, so no line but three points.
  expect(html.match(/<circle/g)).toHaveLength(3);
  expect(html).not.toMatch(/NaN|style=/);
});

test("the first month of a Congress is drawn without failing", async () => {
  const html = await render(PartyVotes, {
    request: { congress: 119 },
    now: new Date("2025-01-20T12:00:00Z"),
    tallies: [tally({})],
    splits: [],
  });
  expect(html.match(/<circle/g)).toHaveLength(1);
  expect(html).not.toMatch(/NaN|Infinity/);
});

test("a cell of the grid says its numbers, and leads to the votes it counts", async () => {
  const html = await page({ chamber: "house" }, [tally({})]);
  const grid = html.slice(html.indexOf('class="grid'));
  expect(hrefs(grid)).toEqual([
    "/votes?congress=119&chamber=house&kind=passage&from=2025-01-01&to=2025-01-31",
  ]);
  expect(html).toContain(
    'aria-label="4 votes, 75% party-line: Vote to pass, January 2025"',
  );
  expect(html).toMatch(/<td[^>]*class="[^"]*shade-3/);
});

test("a box counts only the votes that its share is of, and the note says how many are left out", async () => {
  const html = await page({}, [
    tally({ votes: 3, counted: 2, partyLine: 1 }),
    tally({ month: "2025-02", votes: 1, counted: 0, partyLine: 0 }),
    tally({ kind: "quorum", votes: 2, counted: 0, partyLine: 0 }),
  ]);
  const text = textOf(html);
  expect(text).toContain(
    "Each box has the number of votes that count and the share of them that were party-line.",
  );
  // The same four that the card of the House leaves out.
  expect(text).toContain("House 1 of 2 votes (50%) 4 more votes are left out.");
  expect(text).toContain("4 votes are left out of the boxes.");
  expect(text).toContain("January 2025 1 of 2 votes (50%)");
  expect(text).toMatch(/Jan 2025 2 50% Feb 2025 0 Mar 2025 0/);
  const labels = [...html.matchAll(/aria-label="([^"]*: Vote to pass[^"]*)"/g)];
  expect(labels.map(([, label]) => label)).toEqual([
    "2 votes, 50% party-line: Vote to pass, January 2025",
    "0 votes that count: Vote to pass, February 2025",
  ]);
  // The list also has the vote left out.
  expect(hrefs(html)).toContain(
    "/votes?congress=119&kind=passage&from=2025-02-01&to=2025-02-28",
  );
  expect(textOf(await page({}, [tally({})]))).not.toContain(
    "left out of the boxes",
  );
});

test("each kind has one bar for each party, in the order of their names", async () => {
  const split = { chamber: "house", kind: "passage", cast: 200 };
  const text = textOf(
    await page(
      { kind: "passage" },
      [tally({})],
      [
        { ...split, party: "R", withParty: 190 },
        { ...split, party: "D", withParty: 100 },
        { ...split, chamber: "senate", party: "D", withParty: 200 },
      ],
    ),
  );
  expect(text).toMatch(/Vote to pass D 75\.0% R 95\.0%/);
  expect(text).not.toContain("All kinds D");
});

test("with nothing to count, one sentence stands in for the figures", async () => {
  const html = await page({ kind: "quorum" }, [
    tally({}),
    tally({ kind: "quorum", votes: 2, counted: 0, partyLine: 0 }),
  ]);
  expect(textOf(html)).toContain(
    "The 2 votes that match these filters are all left out.",
  );
  expect(html).not.toContain("<table");
  expect(textOf(await page({ kind: "cloture" }, [tally({})]))).toContain(
    "This site has no votes in the 119th Congress that match these filters.",
  );
  expect(textOf(await page({}, []))).toBe(
    "This site has no roll-call votes from the 119th Congress yet.",
  );
});
