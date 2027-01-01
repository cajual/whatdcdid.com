import { expect, test } from "@playwright/test";

test("the page shows the newest record, its date, and when it was loaded", async ({
  page,
}) => {
  await page.goto("/money");
  await expect(page).toHaveTitle(
    "The federal government's money | What DC Did",
  );
  const main = page.getByRole("main");
  await expect(main).toContainText("$40.81 trillion");
  await expect(main).toContainText(
    "$2.47 trillion more than on December 12, 2025",
  );
  await expect(main).not.toContainText(/null|undefined|NaN/);
  const foot = page.getByRole("contentinfo");
  await expect(foot).toContainText(
    "Data last updated December 15, 2026 at 11:30 AM UTC",
  );
  await expect(foot).toContainText("Source: US Treasury");
});

test("the page leads with three figures, each a way to its section", async ({
  page,
}) => {
  await page.goto("/money");
  const figures = page
    .getByRole("navigation", { name: "The main figures" })
    .getByRole("link");
  await expect(figures).toHaveCount(3);
  await figures.nth(2).click();
  await expect(
    page.getByRole("heading", {
      name: /^The first 2 months of fiscal year 2027/,
    }),
  ).toBeInViewport();
});

test("the months since the last full year have a bar for each figure and for each year", async ({
  page,
}) => {
  await page.goto("/money");
  const bars = page.locator("#so-far svg rect");
  await expect(bars).toHaveCount(6);
  const widthOf = async (index: number) =>
    (await bars.nth(index).boundingBox())?.width ?? 0;
  // Receipts, outlays, deficit: this year and the year before.
  expect(await widthOf(2)).toBeGreaterThan(await widthOf(3));
  expect(await widthOf(2)).toBeGreaterThan(await widthOf(0));
});

test("the line of each tip goes through the point that it tells of", async ({
  page,
}) => {
  await page.goto("/money");
  const offsets = await page.locator("#debt .box").evaluate((box) => {
    const middle = (element?: Element) => {
      const { left = 0, width = 0 } = element?.getBoundingClientRect() ?? {};
      return left + width / 2;
    };
    const points = [...box.querySelectorAll("circle")];
    return [...box.querySelectorAll<HTMLElement>(".slot")].map(
      (slot, index) => {
        // Where the browser draws the line, which is the left border of a box after this margin.
        const { marginLeft } = getComputedStyle(slot, "::before");
        const line =
          slot.getBoundingClientRect().left +
          Number.parseFloat(marginLeft) +
          0.5;
        return Math.abs(line - middle(points[index]));
      },
    );
  });
  expect(offsets).toHaveLength(34);
  expect(Math.max(...offsets)).toBeLessThan(1);
});

test("without scripts the chart of the debt shows no tip, which could name another point", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/money");
  const chart = page.locator("#debt .chart");
  await chart.hover();
  await expect(chart.locator(".tip")).toHaveCount(34);
  await expect(chart.locator(".tip:visible")).toHaveCount(0);
  await context.close();
});

test("in forced colours the deficit and the line at zero have the colour of text", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
  await page.goto("/money");
  const ink = await page
    .locator("h1")
    .evaluate((heading) => getComputedStyle(heading).color);
  await expect(page.locator("#so-far .gap .now")).toHaveCSS("fill", ink);
  await expect(page.locator("#purposes line").first()).toHaveCSS("stroke", ink);
});

test("the table under the chart has every point of it", async ({ page }) => {
  await page.goto("/money");
  const chart = page.getByRole("img", {
    name: /^Line chart of the national debt/,
  });
  await expect(chart.locator("circle")).toHaveCount(34);
  await page.getByText("Every point in numbers").click();
  const rows = page
    .getByRole("table")
    .filter({ hasText: "Exact amount" })
    .getByRole("row");
  // And the heads of the columns.
  await expect(rows).toHaveCount(35);
  await expect(rows.nth(1)).toContainText("December 14, 2026");
});

test("every purpose has a bar inside the card, and one below zero ends where the others start", async ({
  page,
}) => {
  await page.goto("/money");
  const bars = page.locator("#purposes").getByRole("listitem");
  await expect(bars).toHaveCount(19);
  const box = async (name: string) => {
    const rect = await bars
      .filter({ hasText: name })
      .locator("rect")
      .boundingBox();
    if (!rect) throw new Error(`no bar for ${name}`);
    return rect;
  };
  const [most, below] = [
    await box("Social Security"),
    await box("Undistributed Offsetting Receipts"),
  ];
  expect(Math.abs(below.x + below.width - most.x)).toBeLessThan(2);
  const list = await bars.first().boundingBox();
  expect(most.x + most.width).toBeLessThanOrEqual(
    (list?.x ?? 0) + (list?.width ?? 0),
  );
});

test("the header, the home page, the president, and the budget topic lead to the page", async ({
  page,
}) => {
  for (const [path, where] of [
    ["/votes", page.getByRole("navigation", { name: "Main" })],
    ["/president", page.getByRole("navigation", { name: "Keep exploring" })],
    [
      "/topics/budget-and-the-economy",
      page.getByRole("navigation", { name: "Keep exploring" }),
    ],
  ] as const) {
    await page.goto(path);
    await where.getByRole("link", { name: "Money", exact: true }).click();
    await expect(page, path).toHaveURL("/money");
  }
});

test("the home page has the debt with its date and the last full year's deficit", async ({
  page,
}) => {
  await page.goto("/");
  const section = page.locator('main section[data-section="money"]');
  await expect(section.getByRole("heading")).toHaveText("Money");
  for (const [label, value, hash] of [
    ["National debt on December 14, 2026", "$40.81 trillion", "#debt"],
    ["Deficit in fiscal year 2026", "$1.99 trillion", "#year"],
  ] as const) {
    await page.goto("/");
    await expect(
      section.locator(".figure").filter({ hasText: label }),
    ).toContainText(value);
    await section.getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(`/money${hash}`);
    await expect(page.locator(hash)).toContainText(
      hash === "#year" ? value : "December 14, 2026",
    );
  }
  await page.goto("/");
  await section.getByRole("link", { name: "Money page" }).click();
  await expect(page).toHaveURL("/money");
});
