import type { Page } from "@playwright/test";
import { THEME_STORAGE_KEY, type Theme } from "../src/lib/theme";

/**
 * Every kind of page: H.R. 1 has a summary, H.R. 139 has cosponsors too, H.Res. 9005 has a
 * note about members' details, H.R. 90105 and S. 90103 have votes, and the members list draws
 * the most party bars.
 */
export const pagePaths = [
  "/",
  "/?show=passed",
  "/bills",
  "/bills?event=law&from=2026-11-16&to=2026-12-15",
  "/bills?party=D",
  "/bills/parties",
  "/bills/parties?type=sres",
  "/bills/119/hr/1",
  "/bills/119/hr/139",
  "/bills/119/hres/9005",
  "/bills/119/hr/90105",
  "/bills/119/s/90103",
  "/members",
  "/members/A000375",
  "/members/H001082",
  "/topics",
  "/topics/schools-and-education",
  "/topics/animals",
  "/votes",
  "/votes?chamber=senate&member=H001082",
  "/votes/119/house/2/90001",
  "/votes/119/house/2/90005",
  "/votes/119/senate/2/90003",
  "/votes/119/senate/2/90004",
  "/votes/parties",
  "/votes/parties?kind=passage",
  "/votes/members",
  "/money",
  "/president",
  "/president?kind=executive-order",
  "/courts",
  "/courts?term=2025",
  "/agencies",
  "/methodology",
  "/nominations",
  "/nominations?outcome=list",
  "/search",
  "/search?q=test",
  "/search?q=school",
  "/search?q=nothing-has-this-in-it",
];

/** Opens the pages that follow as a reader who has chosen this theme before. */
export async function storeThemeChoice(page: Page, theme: Theme) {
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    THEME_STORAGE_KEY,
    theme,
  ] as const);
}

/** How far the page can be scrolled sideways, in pixels. */
export function sidewaysScroll(page: Page): Promise<number> {
  return page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
}
