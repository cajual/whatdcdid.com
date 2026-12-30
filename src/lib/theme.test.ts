import { expect, test } from "vitest";
import { nextTheme, readStoredTheme, resolveTheme, storeTheme } from "./theme";

test.each([
  ["light", false, "light"],
  ["light", true, "light"],
  ["dark", false, "dark"],
  ["dark", true, "dark"],
  [null, true, "dark"],
  [null, false, "light"],
  ["purple", true, "dark"],
  ["", false, "light"],
])("stored %s with system dark %s gives %s", (stored, systemDark, expected) => {
  expect(resolveTheme(stored, systemDark)).toBe(expected);
});

test("a storage that throws reads as nothing stored and does not stop a write", () => {
  const blocked = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("SecurityError");
    },
  };
  expect(readStoredTheme(blocked)).toBeNull();
  expect(readStoredTheme(undefined)).toBeNull();
  expect(() => storeTheme(blocked, "dark")).not.toThrow();
});

test("nextTheme flips", () => {
  expect(nextTheme("light")).toBe("dark");
  expect(nextTheme("dark")).toBe("light");
});
