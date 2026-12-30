import { expect, test } from "vitest";
import {
  nextTheme,
  readStoredTheme,
  resolveTheme,
  storeTheme,
  themeBootScript,
} from "./theme";

function fakeStorage(entries: Record<string, string> = {}) {
  const items = new Map(Object.entries(entries));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
  };
}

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

test("a stored theme is written under its key and read back", () => {
  const storage = fakeStorage();
  storeTheme(storage, "dark");
  expect([...storage.items]).toEqual([["theme", "dark"]]);
  expect(readStoredTheme(storage)).toBe("dark");
});

test("a stored value that is not a theme reads as nothing stored", () => {
  expect(readStoredTheme(fakeStorage({ theme: "purple" }))).toBeNull();
});

const blockedStorage = {
  getItem: (): string | null => {
    throw new Error("SecurityError");
  },
};

test.each([
  ["stored light", fakeStorage({ theme: "light" }), true, "light"],
  ["stored dark", fakeStorage({ theme: "dark" }), false, "dark"],
  ["stored junk", fakeStorage({ theme: "purple" }), true, "dark"],
  ["nothing stored, system dark", fakeStorage(), true, "dark"],
  ["nothing stored, system light", fakeStorage(), false, "light"],
  ["storage throwing", blockedStorage, true, "dark"],
])(
  "the script that runs before paint agrees with resolveTheme: %s",
  (_name, localStorage, systemDark, expected) => {
    const document = { documentElement: { dataset: { theme: "" } } };
    const window = {
      document,
      localStorage,
      matchMedia: (query: string) => ({
        matches: query === "(prefers-color-scheme: dark)" && systemDark,
      }),
    };
    new Function("window", "document", "localStorage", themeBootScript())(
      window,
      document,
      localStorage,
    );
    const { theme } = document.documentElement.dataset;
    expect(theme).toBe(resolveTheme(readStoredTheme(localStorage), systemDark));
    expect(theme).toBe(expected);
  },
);
