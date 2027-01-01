import { expect, test } from "vitest";
import { fromCents, toCents } from "./cents";

test.each([
  ["40902130961921.10", 4090213096192110n],
  ["-15465292145.92", -1546529214592n],
  ["-0.05", -5n],
  ["0.00", 0n],
  ["7", 700n],
  ["7.5", 750n],
  ["999999999999999999.99", 99999999999999999999n],
])("%s dollars are %s cents, and back", (dollars, cents) => {
  expect(toCents(dollars)).toBe(cents);
  expect(toCents(fromCents(cents))).toBe(cents);
});

test("an amount is written with both digits of the cents", () => {
  expect(fromCents(-5n)).toBe("-0.05");
  expect(fromCents(750n)).toBe("7.50");
  expect(fromCents(-1546529214592n)).toBe("-15465292145.92");
});

test.each(["null", "", "1.234", "1e3", "1,000", " 1", ".5", "$1", "1."])(
  "“%s” is not an amount",
  (text) => {
    expect(() => toCents(text)).toThrow(TypeError);
  },
);
