import { expect, test } from "vitest";
import { billPages, votePages } from "./related-pages";

test("the pages about bills keep the Congress, and the type where the page has that filter", () => {
  expect(billPages({ congress: 119, type: "hr" })).toEqual([
    { label: "List of bills", href: "/bills?congress=119&type=hr" },
    { label: "Bills by topic", href: "/topics?congress=119" },
    { label: "Bills by party", href: "/bills/parties?congress=119&type=hr" },
  ]);
});

test("the pages about votes keep the Congress, and the filters that each page has", () => {
  const list = { congress: 119, chamber: "house", kind: "passage" } as const;
  expect(votePages(list)).toEqual([
    {
      label: "List of votes",
      href: "/votes?congress=119&chamber=house&kind=passage",
    },
    {
      label: "How the parties voted",
      href: "/votes/parties?congress=119&chamber=house&kind=passage",
    },
    {
      label: "How each member voted",
      href: "/votes/members?congress=119&chamber=house",
    },
  ]);
});

test.each(["quorum", "election"] as const)(
  "the link to the parties leaves out the kind %s, which that page never counts",
  (kind) => {
    const [list, parties] = votePages({
      congress: 119,
      chamber: "house",
      kind,
    });
    expect(list.href).toBe(`/votes?congress=119&chamber=house&kind=${kind}`);
    expect(parties.href).toBe("/votes/parties?congress=119&chamber=house");
  },
);
