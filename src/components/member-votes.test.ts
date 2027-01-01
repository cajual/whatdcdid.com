import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import MemberVotesTable from "./MemberVotesTable.astro";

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

const member = (number: number, fields: object = {}) => ({
  bioguideId: `M${number}`,
  isStored: true,
  name: `Name ${String(number).padStart(3, "0")}`,
  party: "D",
  state: "OH",
  votes: 1200,
  yes: 1000,
  no: 100,
  present: 0,
  notVoting: 100,
  withParty: { part: 990, whole: 1100 },
  ...fields,
});

const table = (members: object[], fields: object = {}) =>
  render(MemberVotesTable, {
    request: {
      congress: 119,
      sort: { column: "name", descending: false },
      page: 1,
      ...fields,
    },
    members,
  });

test("a member's row has every number, and a link only to a stored member", async () => {
  const html = await table([
    member(1),
    member(2, { isStored: false, withParty: null }),
  ]);
  expect(textOf(html)).toMatch(/Name 001 D Ohio 1,200 1,000 100 0 100 90\.0%/);
  expect(hrefs(html)).toContain("/members/M1");
  expect(hrefs(html)).not.toContain("/members/M2");
  expect(textOf(html)).toContain("2 members");
});

test("the head of each column leads to its order, and says which one is in force", async () => {
  const html = await table([member(1)], {
    chamber: "house",
    sort: { column: "no", descending: true },
  });
  expect(html.match(/aria-sort="[^"]*"/g)).toEqual(['aria-sort="descending"']);
  const links = hrefs(html);
  expect(links).toContain("/votes/members?congress=119&chamber=house");
  expect(links).toContain("/votes/members?congress=119&chamber=house&sort=no");
  expect(links).toContain(
    "/votes/members?congress=119&chamber=house&sort=-with-party",
  );
});

test("a page has 50 members and keeps the order in its links", async () => {
  const members = Array.from({ length: 101 }, (_, index) => member(index + 1));
  const html = await table(members, {
    page: 3,
    sort: { column: "name", descending: true },
  });
  expect(textOf(html)).toContain("Name 001");
  expect(textOf(html)).not.toContain("Name 002");
  expect(hrefs(html)).toContain(
    "/votes/members?congress=119&sort=-name&page=2#list",
  );
  expect(textOf(await table(members, { page: 4 }))).toContain(
    "This list has no page 4. Its last page is page 3.",
  );
});

test("rows without an ID are named as such, because a senator can then have two", async () => {
  const note = "for a senator whom the record does not link to a member";
  const one = textOf(
    await table([member(1), member(2, { bioguideId: null, isStored: false })]),
  );
  expect(one).toContain(
    `1 row is ${note}. Other votes of the same senator can be in a row of their own.`,
  );
  const two = [2, 3].map((number) =>
    member(number, { bioguideId: null, isStored: false }),
  );
  expect(textOf(await table(two))).toContain("2 rows are each for a senator");
  expect(textOf(await table([member(1)]))).not.toContain(note);
});

test("a chamber without votes gets one sentence", async () => {
  expect(textOf(await table([]))).toContain(
    "This site has no roll-call votes from the 119th Congress yet.",
  );
  expect(textOf(await table([], { chamber: "senate" }))).toContain(
    "This site has no roll-call votes of the Senate from the 119th Congress yet.",
  );
});
