export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "theme";

function isTheme(value: string | null): value is Theme {
  return value === "light" || value === "dark";
}

/** The reader's saved choice if there is a valid one, otherwise the system's preference. */
export function resolveTheme(
  stored: string | null,
  systemPrefersDark: boolean,
): Theme {
  if (isTheme(stored)) return stored;
  return systemPrefersDark ? "dark" : "light";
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
 * The script that sets the theme before the first paint. It must be inline, because importing a
 * module would delay the paint, so it repeats readStoredTheme and resolveTheme as text. The
 * tests check that it gives the same answers as they do.
 */
export function themeBootScript(): string {
  return `(() => {
  let stored = null;
  try {
    stored = window.localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
  } catch {}
  const system = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme =
    stored === "light" || stored === "dark" ? stored : system;
})();`;
}
