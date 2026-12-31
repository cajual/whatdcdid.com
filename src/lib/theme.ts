export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "theme";

function isTheme(value: string | null): value is Theme {
  return value === "light" || value === "dark";
}

/** Light unless the reader chose dark earlier. What the system asks for does not count. */
export function resolveTheme(stored: string | null): Theme {
  return stored === "dark" ? "dark" : "light";
}

export function nextTheme(current: Theme): Theme {
  return current === "light" ? "dark" : "light";
}

/** Null when nothing valid is stored or the browser blocks storage. */
export function readStoredTheme(
  storage: Pick<Storage, "getItem"> | undefined,
): string | null {
  try {
    const stored = storage?.getItem(THEME_STORAGE_KEY) ?? null;
    return isTheme(stored) ? stored : null;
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

/**
 * The script that sets a stored dark theme before the first paint. It must be inline, because
 * importing a module would delay the paint, so it repeats readStoredTheme and resolveTheme as
 * text. The tests check that it gives the same answers as they do.
 */
export function themeBootScript(): string {
  return `(() => {
  try {
    if (window.localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}) === "dark") {
      document.documentElement.dataset.theme = "dark";
    }
  } catch {}
})();`;
}
