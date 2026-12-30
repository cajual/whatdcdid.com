export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "theme";

/** The reader's saved choice if there is a valid one, otherwise the system's preference. */
export function resolveTheme(
  stored: string | null,
  systemPrefersDark: boolean,
): Theme {
  if (stored === "light" || stored === "dark") return stored;
  return systemPrefersDark ? "dark" : "light";
}

export function nextTheme(current: Theme): Theme {
  return current === "light" ? "dark" : "light";
}

export function readStoredTheme(
  storage: Pick<Storage, "getItem"> | undefined,
): string | null {
  try {
    return storage?.getItem(THEME_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

/** Does nothing when the browser blocks storage; the choice then lasts until the next page load. */
export function storeTheme(
  storage: Pick<Storage, "setItem"> | undefined,
  theme: Theme,
): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Blocked or full storage must not stop the page from switching.
  }
}
