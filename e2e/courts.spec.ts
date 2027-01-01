import { expect, type Page, test } from "@playwright/test";

// The seed has the recorded lists: 3 opinions and 21 arguments of the term of 2026, and 73
// opinions, a decree, and 58 arguments of the term of 2025.

const opinions = (page: Page) =>
  page.getByRole("list", { name: /^Opinions of / }).getByRole("listitem");
const argued = (page: Page) =>
  page.getByRole("list", { name: "Arguments" }).getByRole("listitem");

for (const width of [1280, 390]) {
  test.describe(`at ${width} pixels`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the page has the current term's opinions and arguments, newest first", async ({
      page,
    }) => {
      const response = await page.goto("/courts");
      expect(response?.status()).toBe(200);
      await expect(page).toHaveTitle("Courts | What DC Did");
      await expect(page.getByRole("main")).toContainText(
        "October Term 2026 is the Court's year that began on October 5, 2026.",
      );
      await expect(
        page.getByRole("navigation").getByRole("link", { name: "Courts" }),
      ).toHaveAttribute("aria-current", "page");
      await expect(opinions(page)).toHaveCount(3);
      await expect(opinions(page).first()).toContainText(
        "Opinion by Justice Gorsuch",
      );
      await expect(opinions(page).first()).toContainText(
        "Revised December 10, 2026",
      );
      await expect(opinions(page).nth(1)).toContainText(
        "Ruling on an application",
      );
      await expect(argued(page)).toHaveCount(21);
      await expect(argued(page).first()).toContainText("December 9, 2026");
      await expect(page.getByRole("contentinfo")).toContainText(
        "Source: Supreme Court",
      );
    });
  });
}

test("the figures of both terms are the lengths of their lists, and their parts add up", async ({
  page,
}) => {
  for (const [path, total, heard] of [
    ["/courts", 3, 21],
    ["/courts?term=2025", 73, 58],
  ] as const) {
    await page.goto(path);
    for (const [href, rows, count] of [
      ["#opinions", opinions(page), total],
      ["#arguments", argued(page), heard],
    ] as const) {
      const card = page.locator(".card", {
        has: page.locator(`a[href="${href}"]`),
      });
      await expect(card.locator("b")).toHaveText(String(count));
      await expect(rows).toHaveCount(count);
      const parts = await card.locator("strong").allTextContents();
      expect(parts.reduce((sum, part) => sum + Number(part), 0)).toBe(count);
    }
    const without = argued(page).filter({
      hasText: "No opinion listed under this docket number",
    });
    await expect(
      page.locator('.card:has(a[href="#arguments"]) strong').last(),
    ).toHaveText(String(await without.count()));
  }
});

test("the switch leads to the term before, which also says that a decree is not counted", async ({
  page,
}) => {
  await page.goto("/courts");
  await page.getByRole("link", { name: "2025", exact: true }).click();
  await expect(page).toHaveURL("/courts?term=2025");
  await expect(
    page.getByRole("link", { name: "2025", exact: true }),
  ).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("main")).toContainText(
    "The Court's list also has 1 decree, which is not counted here.",
  );
  // Argued on its own, and decided under the number of another case.
  await expect(
    argued(page).filter({ hasText: "Little v. Hecox" }),
  ).toContainText("No opinion listed under this docket number");
  // A term that is not loaded shows the current one, says so, and points at none of its opinions.
  await page.goto("/courts?term=1999#opinion-1999-3");
  await expect(opinions(page)).toHaveCount(3);
  await expect(page.getByRole("main")).toContainText(
    "This site does not hold October Term 1999. Showing October Term 2026.",
  );
  await expect(page.locator(":target")).toHaveCount(0);
});

test("the bar of a month leads to its opinions, and the bars add up", async ({
  page,
}) => {
  await page.goto("/courts?term=2025");
  const bars = page.getByRole("list", { name: "Opinions by month" });
  await expect(bars.getByRole("listitem")).toHaveCount(12);
  const values = await bars.locator("text").allTextContents();
  expect(values.reduce((sum, value) => sum + Number(value), 0)).toBe(73);
  const signed = page.getByRole("list", { name: "Signed opinions by justice" });
  const counts = await signed.locator("b").allTextContents();
  expect(counts).toHaveLength(9);
  expect(counts.reduce((sum, value) => sum + Number(value), 0)).toBe(56);

  const june = bars.getByRole("link", { name: /^June 2026: / });
  const count = Number(await june.locator("text").textContent());
  await june.click();
  await expect(page).toHaveURL("/courts?term=2025#opinions-2025-2026-06");
  const month = page.locator("#opinions-2025-2026-06");
  await expect(month).toBeInViewport();
  await expect(month.getByRole("listitem")).toHaveCount(count);
});

test("a month shows its numbers to the pointer and the keys", async ({
  page,
}) => {
  await page.goto("/courts?term=2025");
  const june = page.getByRole("link", { name: /^June 2026: / });
  const words = june.getByText(/^June 2026: \d+ opinions, \d+ signed/);
  const width = async () => (await words.boundingBox())?.width ?? 0;
  expect(await width()).toBe(1);
  await june.hover();
  expect(await width()).toBeGreaterThan(100);
  await page.mouse.move(0, 0);
  expect(await width()).toBe(1);
  await page.keyboard.press("Tab");
  await june.focus();
  expect(await width()).toBeGreaterThan(100);
});

test("the earlier term has a way back to the current one", async ({ page }) => {
  await page.goto("/courts?term=2025");
  const steps = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(steps.getByRole("listitem")).toHaveText([
    "Courts",
    "October Term 2025",
  ]);
  await steps.getByRole("link", { name: "Courts" }).click();
  await expect(page).toHaveURL("/courts");
  await expect(steps).toHaveCount(0);
});

test("an argument leads to its opinion", async ({ page }) => {
  await page.goto("/courts");
  await argued(page)
    .filter({ hasText: "Salazar v. Paramount Global" })
    .getByRole("link", { name: "Opinion listed, December 9, 2026" })
    .click();
  await expect(page).toHaveURL("/courts?term=2026#opinion-2026-3");
  await expect(page.locator("#opinion-2026-3")).toBeInViewport();
});
