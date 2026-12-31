import { expect, test } from "@playwright/test";
import { e2ePort } from "./ports";

test("the ports start at 4329 unless E2E_PORT names another", () => {
  expect(e2ePort(0, {})).toBe(4329);
  expect(e2ePort(2, { E2E_PORT: "" })).toBe(4331);
  expect(e2ePort(0, { E2E_PORT: "4349" })).toBe(4349);
  expect(e2ePort(1, { E2E_PORT: "4349" })).toBe(4350);
});

test("a value that is not a usable port is refused", () => {
  for (const value of ["abc", "80", "4329.5", "70000"]) {
    expect(() => e2ePort(0, { E2E_PORT: value })).toThrow(
      /E2E_PORT must be a whole number/,
    );
  }
});
