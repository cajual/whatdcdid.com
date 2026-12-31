import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";
import { type BillType, billTypes } from "../db/schema";
import {
  billLabel,
  billPath,
  billTypeName,
  congressGovUrl,
  formatCount,
  formatDate,
  formatDateRange,
  formatShortDate,
  memberTitle,
  ordinal,
  partyLetter,
  partyName,
  seat,
} from "./format";

afterEach(() => {
  vi.unstubAllEnvs();
});

test.each([
  [11, "11th"],
  [12, "12th"],
  [13, "13th"],
  [21, "21st"],
  [22, "22nd"],
  [23, "23rd"],
  [101, "101st"],
  [111, "111th"],
  [112, "112th"],
  [113, "113th"],
  [119, "119th"],
  [120, "120th"],
  [121, "121st"],
  [122, "122nd"],
  [123, "123rd"],
])("the ordinal of %i is %s", (number, expected) => {
  expect(ordinal(number)).toBe(expected);
});

const labels: Record<BillType, string> = {
  hr: "H.R. 7",
  s: "S. 7",
  hjres: "H.J.Res. 7",
  sjres: "S.J.Res. 7",
  hconres: "H.Con.Res. 7",
  sconres: "S.Con.Res. 7",
  hres: "H.Res. 7",
  sres: "S.Res. 7",
};

test.each(billTypes)("a bill of type %s has its label", (type) => {
  expect(billLabel(type, 7)).toBe(labels[type]);
});

test("a bill's path on this site", () => {
  expect(billPath(119, "hr", 1)).toBe("/bills/119/hr/1");
});

describe("a bill's address on Congress.gov", () => {
  test.each([
    ["hr", 1],
    ["hr", 139],
    ["hjres", 1],
    ["sjres", 1],
  ] as const)("is the recorded one for %s %i", (type, number) => {
    const file = new URL(
      `../../test/fixtures/congress/bill.119.${type}.${number}.json`,
      import.meta.url,
    );
    const { bill } = JSON.parse(readFileSync(file, "utf8"));
    expect(congressGovUrl(119, type, number)).toBe(bill.legislationUrl);
  });

  // No bill of these types is recorded with its address. These are stored source_url
  // values from the 119th.
  test.each([
    ["s", 1006, "senate-bill/1006"],
    ["hconres", 20, "house-concurrent-resolution/20"],
    ["sconres", 5, "senate-concurrent-resolution/5"],
    ["hres", 195, "house-resolution/195"],
    ["sres", 98, "senate-resolution/98"],
  ] as const)("has the stored form for %s %i", (type, number, end) => {
    expect(congressGovUrl(119, type, number)).toBe(
      `https://www.congress.gov/bill/119th-congress/${end}`,
    );
  });
});

describe.each([
  ["Pacific/Honolulu", 3],
  ["UTC", 4],
  ["Pacific/Kiritimati", 4],
])("in the time zone %s", (zone, localDay) => {
  test("a stored date keeps its day", () => {
    vi.stubEnv("TZ", zone);
    // Shows that the zone took effect.
    expect(new Date("2025-07-04T00:00:00Z").getDate()).toBe(localDay);

    expect(formatDate("2025-07-04")).toBe("July 4, 2025");
  });
});

test.each([
  ["house", "Representative", "Representative"],
  ["house", "Delegate", "Delegate"],
  ["house", "Resident Commissioner", "Resident Commissioner"],
  ["senate", "Senator", "Senator"],
] as const)("the title of a %s %s", (chamber, memberType, expected) => {
  expect(memberTitle(chamber, memberType)).toBe(expected);
});

test.each([
  ["D", "Democratic", "D", "Democrat"],
  ["R", "Republican", "R", "Republican"],
  ["I", "Independent", "I", "Independent"],
  // Not in the stored data.
  ["L", "Libertarian", "L", "Libertarian"],
  ["ID", "Independent Democrat", "I", "Independent Democrat"],
])("the party stored as %s, %s", (abbreviation, stored, letter, name) => {
  expect(partyLetter(abbreviation)).toBe(letter);
  expect(partyName(stored)).toBe(name);
});

test.each([
  ["TX", 19, "house", "Texas, 19th district"],
  ["VA", 1, "house", "Virginia, 1st district"],
  ["PA", null, "senate", "Pennsylvania"],
  ["WY", null, "senate", "Wyoming"],
  ["WY", null, "house", "Wyoming"],
  ["WY", 0, "house", "Wyoming"],
  // As it would be if the source left a district out.
  ["TX", null, "house", "Texas"],
  ["DC", null, "house", "District of Columbia"],
  ["GU", null, "house", "Guam"],
  ["PR", null, "house", "Puerto Rico"],
  ["ZZ", 2, "house", "ZZ, 2nd district"],
] as const)(
  "the seat of %s, district %s, in the %s",
  (state, district, chamber, expected) => {
    expect(seat(state, district, chamber)).toBe(expected);
  },
);

test("a type is named in words", () => {
  expect(billTypes.map(billTypeName)).toEqual([
    "House bill",
    "Senate bill",
    "House joint resolution",
    "Senate joint resolution",
    "House concurrent resolution",
    "Senate concurrent resolution",
    "House resolution",
    "Senate resolution",
  ]);
});

test("a count has commas between the thousands", () => {
  expect([0, 999, 1000, 21060].map(formatCount)).toEqual([
    "0",
    "999",
    "1,000",
    "21,060",
  ]);
});

test.each([
  ["2026-12-02", "2026-12-31", "December 2 to 31, 2026"],
  ["2026-11-16", "2026-12-15", "November 16 to December 15, 2026"],
  ["2026-12-05", "2027-01-03", "December 5, 2026 to January 3, 2027"],
])("%s to %s is a range that repeats nothing", (from, to, expected) => {
  expect(formatDateRange(from, to)).toBe(expected);
});

test("a day on a chart's axis is short", () => {
  expect(formatShortDate("2026-12-02")).toBe("Dec 2");
});
