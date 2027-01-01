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
  // The header leads to the sections, so each marks every page of its own.
  ["/bills", "/topics", "true"],
  ["/bills", "/topics/taxes", "true"],
  ["/bills", "/votes/parties", "true"],
  ["/bills", "/members", "true"],
  ["/president", "/president", "page"],
  ["/president", "/nominations", undefined],
  ["/methodology", "/methodology", "page"],
  ["/methodology", "/search", undefined],
])("the link to %s on %s is marked %s", (href, pathname, expected) => {
  expect(navMark(href, pathname)).toBe(expected);
});

test("the navigation has the sections and the methodology, in order", () => {
  expect(navLinks.map(({ label, href }) => [label, href])).toEqual([
    ["Congress", "/bills"],
    ["President", "/president"],
    ["Courts", "/courts"],
    ["Money", "/money"],
    ["How this works", "/methodology"],
  ]);
});
