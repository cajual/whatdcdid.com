import { expect, test } from "vitest";
import { sectionOf } from "./sections";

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
  ["/nominations", "agencies"],
  ["/money", "money"],
])("%s is in the section %s", (pathname, section) => {
  expect(sectionOf(pathname)).toBe(section);
});
