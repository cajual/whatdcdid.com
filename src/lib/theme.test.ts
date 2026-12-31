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
  ["light", "light"],
  ["dark", "dark"],
  [null, "light"],
  ["purple", "light"],
  ["", "light"],
])("stored %s gives %s", (stored, expected) => {
  expect(resolveTheme(stored)).toBe(expected);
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
  ["stored light", fakeStorage({ theme: "light" }), "light"],
  ["stored dark", fakeStorage({ theme: "dark" }), "dark"],
  ["stored junk", fakeStorage({ theme: "purple" }), "light"],
  ["nothing stored", fakeStorage(), "light"],
  ["storage throwing", blockedStorage, "light"],
])(
  "the script that runs before paint agrees with resolveTheme: %s",
  (_name, localStorage, expected) => {
    const dataset: { theme?: string } = {};
    const document = { documentElement: { dataset } };
    // It has no matchMedia, so a script that asked for the system's setting would throw.
    const window = { document, localStorage };
    new Function("window", "document", "localStorage", themeBootScript())(
      window,
      document,
      localStorage,
    );
    // Without the attribute the page is light.
    const theme = dataset.theme ?? "light";
    expect(theme).toBe(resolveTheme(readStoredTheme(localStorage)));
    expect(theme).toBe(expected);
  },
);
