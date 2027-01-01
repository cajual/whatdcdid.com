import { expect, type Page, test } from "@playwright/test";

// The seed has 11 recorded documents: 10 of the current president, of which 4 are executive
// orders, and an order that the president before signed the day before the term began.

const rows = (page: Page) =>
  page.getByRole("list", { name: "Documents" }).getByRole("listitem");
const kinds = (page: Page) =>
  page.getByRole("navigation", { name: "Kind of document" });

for (const width of [1280, 390]) {
  test.describe(`at ${width} pixels`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the page has the president's documents, newest first, with their links and notes", async ({
      page,
    }) => {
      const response = await page.goto("/president");
      expect(response?.status()).toBe(200);
      await expect(page).toHaveTitle("President | What DC Did");
      await expect(page.getByRole("main")).toContainText(
        "This page lists the documents that President Donald Trump has signed since the term began on January 20, 2025 and that the Federal Register, the government's daily journal of official documents, has published. It also counts the bills of one Congress that became law or were vetoed.",
      );
      await expect(rows(page)).toHaveCount(10);
      // One without a signing date goes by the day it was published.
      await expect(rows(page).first()).toHaveText(
        /Published\s+December 16, 2026\s+\(no signing date on this site\)\s*Memorandum/,
      );
      await expect(rows(page).nth(1)).toHaveText(
        /Signed\s+December 11, 2026\s*Executive Order 14444\s+Providing for the Closing/,
      );
      await expect(
        rows(page)
          .nth(1)
          .getByRole("link", { name: /^PDF on GovInfo\.gov: Providing/ }),
      ).toHaveAttribute("href", /^https:\/\/www\.govinfo\.gov\//);
      // The reprint of this order and the order of the president before are not there.
      await expect(
        rows(page).filter({ hasText: "Executive Order 14388" }),
      ).toHaveCount(1);
      await expect(
        rows(page).filter({ hasText: "Partial Revocation" }),
      ).toHaveCount(0);
      const notes = rows(page).last().getByText("Revokes: EO 13985");
      await expect(notes).toBeHidden();
      await rows(page).last().locator("summary").click();
      await expect(notes).toBeVisible();
      await expect(page.getByRole("contentinfo")).toContainText(
        "Sources: Congress.gov, Federal Register",
      );
    });
  });
}

test("each kind's count is the total of its list", async ({ page }) => {
  await page.goto("/president");
  const links = kinds(page).getByRole("link");
  await expect(links).toHaveText([
    /All kinds\s+10/,
    /Executive orders\s+4/,
    /Proclamations\s+1/,
    /Memorandums\s+1/,
    /Determinations\s+1/,
    /Notices\s+1/,
    /Presidential orders\s+1/,
    /Other documents\s+1/,
  ]);
  await links.nth(1).click();
  await expect(page).toHaveURL("/president?kind=executive-order#list");
  await expect(links.nth(1)).toHaveAttribute("aria-current", "true");
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator("#list .total")).toHaveText("4 executive orders");
  // An unknown kind is no filter.
  await page.goto("/president?kind=decree");
  await expect(rows(page)).toHaveCount(10);
});

test("the chart is described in words and in a table with every month", async ({
  page,
}) => {
  await page.goto("/president");
  await expect(
    page.getByRole("img", { name: /^Bar chart of the documents/ }),
  ).toHaveAttribute(
    "aria-label",
    /from January 2025 to December 2026\. .* The month with the most was December 2026, with 4: executive orders 1, proclamations 1, all other kinds 2\.$/,
  );
  await page.getByText("Every month in numbers").first().click();
  const months = page.getByRole("table").locator("tbody tr");
  await expect(months).toHaveCount(24);
  await expect(months.first()).toHaveText(
    /December 2026\s*4\s*1\s*1\s*1\s*1\s*0\s*0\s*0\s*$/,
  );
});

test("the numbers of bills lead to lists of as many", async ({ page }) => {
  for (const name of ["Became law", "Vetoed"]) {
    await page.goto("/president");
    const link = page.getByRole("main").getByRole("link", { name });
    const count = await link.locator("b").textContent();
    await link.click();
    if (count === "0") {
      await expect(page.locator("#list")).toContainText(
        "This site has no bills or resolutions",
      );
    } else {
      await expect(page.locator("#list .total")).toHaveText(
        new RegExp(`^${count} `),
      );
    }
  }
});

for (const [name, options] of [
  ["the light theme", {}],
  ["the dark theme", { dark: true }],
  ["forced colours", { forced: true }],
] as const) {
  test(`in ${name} the parts of a bar differ in fill, and the legend has the same`, async ({
    page,
  }) => {
    if ("forced" in options) {
      await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
    }
    await page.goto("/president");
    if ("dark" in options) {
      await page.getByRole("button", { name: "Dark theme" }).click();
    }
    const styleOf = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const { fill, stroke } = getComputedStyle(element);
          return { fill, stroke };
        });
    const chart = page.locator("svg.chart");
    await expect(chart).toBeVisible();
    const parts = ["orders", "proclamations", "others"];
    const inChart = await Promise.all(
      parts.map((part) => styleOf(`svg.chart .part.${part}`)),
    );
    const inLegend = await Promise.all(
      parts.map((part) => styleOf(`[aria-label^="Parts of"] .part.${part}`)),
    );
    expect(inLegend).toEqual(inChart);
    expect(new Set(inChart.map(({ fill }) => fill)).size).toBe(3);
    const [solid, hatched, empty] = inChart;
    expect(hatched?.fill).toContain("#hatch");
    // All have the one outline, which shows on the card where a part is empty.
    expect(new Set(inChart.map(({ stroke }) => stroke)).size).toBe(1);
    expect(empty?.stroke).toBe(solid?.fill);
    expect(empty?.stroke).not.toBe(empty?.fill);
    // The hatching is made of the other two.
    expect((await styleOf("#hatch .stripe")).fill).toBe(solid?.fill);
    expect((await styleOf("#hatch .paper")).fill).toBe(empty?.fill);
    const card = await chart
      .locator("xpath=ancestor::*[contains(@class, 'card')][1]")
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(empty?.fill).toBe(card);
  });
}
