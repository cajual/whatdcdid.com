import { expect, type Locator, type Page, test } from "@playwright/test";
import { sidewaysScroll } from "./pages";

// A window has a fraction of a CSS pixel at most zoom levels, such as 699.33 pixels at 150%. A
// limit of 699 pixels beside one of 700 leaves such a width without either layout.
// src/styles/breakpoints.test.ts keeps such pairs out of the source.

/**
 * Runs the test in a window of this width, which Playwright's own viewport would round. The scale
 * of the screen is a little over 1 and such that the width is a whole number of its pixels.
 */
const atWidth = (
  width: number,
  path: string,
  run: (page: Page) => Promise<void>,
) =>
  test(`${path} at ${width} pixels has one layout`, async ({
    playwright,
    baseURL,
  }) => {
    const pixels = Math.round(width * 1.05);
    const browser = await playwright.chromium.launch({
      args: [
        `--force-device-scale-factor=${pixels / width}`,
        `--window-size=${Math.floor(width)},900`,
      ],
    });
    try {
      const context = await browser.newContext({ viewport: null });
      const page = await context.newPage();
      await page.goto(new URL(path, baseURL).href);
      // The queries see the fraction, or the test would prove nothing.
      const isBetween = await page.evaluate(
        ([below, above]) =>
          matchMedia(`(${below}px < width) and (width < ${above}px)`).matches,
        [width - 0.03, width + 0.03],
      );
      expect(isBetween).toBe(true);
      await run(page);
      expect(await sidewaysScroll(page)).toBe(0);
    } finally {
      await browser.close();
    }
  });

const shown = (all: Locator) =>
  all.evaluateAll(
    (elements) =>
      elements.filter((element) => element.getClientRects().length > 0).length,
  );

for (const [width, size] of [
  [699.5, "phone"],
  [1099.5, "tablet"],
] as const) {
  atWidth(width, "/", async (page) => {
    // Each part of the lines, and the chart of splits, is drawn once for each of three sizes.
    const sizes = await page
      .locator(".home :is(.lane, .rail, .branches, .splits)")
      .evaluateAll((all) =>
        all.map((element) => {
          const drawn = [
            ...element.querySelectorAll("svg:is(.phone, .tablet, .desktop)"),
          ].filter((svg) => getComputedStyle(svg).display !== "none");
          const names = ["phone", "tablet", "desktop"];
          return names
            .filter((name) => drawn.some((svg) => svg.matches(`.${name}`)))
            .join(" and ");
        }),
      );
    expect(sizes.length).toBeGreaterThan(10);
    expect(sizes).toEqual(sizes.map(() => size));
  });

  atWidth(width, "/bills/119/hr/90105", async (page) => {
    expect(await shown(page.locator(".bill-page .journey"))).toBe(1);
    const headings = page.getByRole("main").locator("h1, h2");
    expect(await shown(headings)).toBe(await headings.count());
  });
}

for (const width of [699.9, 767.9]) {
  atWidth(width, "/votes", async (page) => {
    const kinds = page.locator(".kinds");
    // The name of the filter is on the control, or above the links.
    expect(await shown(kinds.locator("> .name, summary"))).toBe(1);
    expect(await shown(kinds.locator("summary, ul"))).toBe(1);
  });
}

for (const width of [479.9, 799.9, 1199.9]) {
  atWidth(width, "/bills", async (page) => {
    const banner = page.getByRole("banner");
    expect(await shown(banner.getByRole("search"))).toBe(1);
    expect(
      await shown(
        banner.getByRole("navigation", { name: "Main" }).getByRole("link"),
      ),
    ).toBe(5);
    // The arrow says that there are more stations than fit, and stands there only then.
    const strip = page.locator(".strip.long");
    const isCut = await strip
      .locator("nav")
      .evaluate((track) => track.scrollWidth > track.clientWidth + 8);
    if (isCut) await expect(strip.locator(".cue")).toBeVisible();
  });
}
