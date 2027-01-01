import { expect, test } from "vitest";
import { navLinks, navMark, SITE_NAME } from "./site";

test("site name is the product name", () => {
  expect(SITE_NAME).toBe("What DC Did");
});

test.each([
  ["/bills", "/bills", "page"],
  ["/bills", "/bills/", "page"],
  ["/bills", "/bills/119/hr/1", "true"],
  ["/bills", "/billspast", undefined],
  ["/bills", "/", undefined],
  ["/bills", "/bills/parties", "true"],
  ["/bills", "/topics", undefined],
  ["/topics", "/topics", "page"],
  ["/topics", "/topics/taxes", "true"],
  ["/votes", "/votes/parties", "true"],
  ["/votes", "/votes/members", "true"],
  ["/", "/", "page"],
  ["/", "/bills", undefined],
])("the link to %s on %s is marked %s", (href, pathname, expected) => {
  expect(navMark(href, pathname)).toBe(expected);
});

test("the navigation covers each branch, in order", () => {
  expect(navLinks.map(({ label, href }) => [label, href])).toEqual([
    ["Home", "/"],
    ["Congress", "/bills"],
    ["Votes", "/votes"],
    ["Members", "/members"],
    ["Topics", "/topics"],
    ["President", "/president"],
    ["Courts", "/courts"],
    ["Agencies", "/agencies"],
    ["Money", "/money"],
    ["How this works", "/methodology"],
  ]);
});
