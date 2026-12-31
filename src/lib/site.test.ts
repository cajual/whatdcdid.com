import { expect, test } from "vitest";
import { navMark, SITE_NAME } from "./site";

test("site name is the product name", () => {
  expect(SITE_NAME).toBe("What DC Did");
});

test.each([
  ["/bills", "/bills", "page"],
  ["/bills", "/bills/", "page"],
  ["/bills", "/bills/119/hr/1", "true"],
  ["/bills", "/billspast", undefined],
  ["/bills", "/", undefined],
  ["/", "/", "page"],
  ["/", "/bills", undefined],
])("the link to %s on %s is marked %s", (href, pathname, expected) => {
  expect(navMark(href, pathname)).toBe(expected);
});
