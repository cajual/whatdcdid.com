import { expect, test } from "vitest";
import { siteName } from "./outside";

test.each([
  ["https://www.congress.gov/bill/119th-congress/house-bill/1", "Congress.gov"],
  ["https://www.govinfo.gov/content/pkg/a.pdf", "GovInfo.gov"],
  ["https://www.example.org/page", "example.org"],
])("%s is on %s", (href, name) => {
  expect(siteName(href)).toBe(name);
});
