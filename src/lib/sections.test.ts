import { expect, test } from "vitest";
import { allOf } from "./congress-param";
import { lineStops, type Section, sectionOf, stations } from "./sections";

test.each([
  ["/", undefined],
  ["/methodology", undefined],
  ["/bills", "congress"],
  ["/bills/119/hr/1", "congress"],
  ["/billspast", undefined],
  ["/votes/members", "congress"],
  ["/members/A000375", "congress"],
  ["/topics/taxes", "congress"],
  ["/president", "president"],
  ["/courts", "courts"],
  ["/agencies", "agencies"],
  ["/nominations", "president"],
  ["/money", "money"],
])("%s is in the section %s", (pathname, section) => {
  expect(sectionOf(pathname)).toBe(section);
});

/** The station that a page's line marks, with how it is marked. */
const here = (section: Section, pathname: string) =>
  lineStops(section, { pathname })
    .filter(({ current }) => current)
    .map(({ label, current }) => [label, current]);

test.each([
  ["congress", "/bills", "Bills", "page"],
  ["congress", "/bills/", "Bills", "page"],
  ["congress", "/bills/119/hr/1", "Bills", "true"],
  ["congress", "/bills/parties", "Bills by party", "page"],
  ["congress", "/topics/taxes", "Topics", "true"],
  ["congress", "/votes", "Votes", "page"],
  ["congress", "/votes/119/house/1/5", "Votes", "true"],
  ["congress", "/votes/parties", "Party votes", "page"],
  ["congress", "/votes/members", "Member votes", "page"],
  ["congress", "/members/A000375", "Members", "true"],
  ["president", "/president", "President", "page"],
  ["courts", "/courts", "Supreme Court", "page"],
  ["president", "/nominations", "Nominations", "page"],
  ["money", "/money", "Money", "page"],
] as const)(
  "on the %s line, %s is at the one station %s",
  (section, pathname, label, current) => {
    expect(here(section, pathname)).toEqual([[label, current]]);
  },
);

test("the stations keep the Congress, and the filters of the addresses given", () => {
  const hrefs = lineStops("congress", {
    pathname: "/votes",
    congresses: { ...allOf(119), members: 120 },
    views: [
      { href: "/votes?congress=119&chamber=house" },
      { href: "/votes/members?congress=119&chamber=house" },
    ],
  }).map(({ href }) => href);
  expect(hrefs).toEqual([
    "/bills?congress=119",
    "/topics?congress=119",
    "/bills/parties?congress=119",
    "/votes?congress=119&chamber=house",
    "/votes/parties?congress=119",
    "/votes/members?congress=119&chamber=house",
    "/members?congress=120",
    "/nominations?congress=119",
  ]);
  // The page on agencies has no Congress.
  expect(
    lineStops("agencies", { pathname: "/agencies", congresses: allOf(119) })[0]
      ?.href,
  ).toBe("/agencies");
});

test("a line stops at every page of its section before it meets another line", () => {
  for (const section of Object.keys(stations) as Section[]) {
    const owners = lineStops(section, { pathname: "/" }).map(
      (stop) => stop.section,
    );
    const own = owners.filter((owner) => owner === section).length;
    expect(own, section).toBeGreaterThan(0);
    expect(owners.slice(own), section).not.toContain(section);
  }
});
