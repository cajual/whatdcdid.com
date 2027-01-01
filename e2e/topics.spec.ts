import { expect, type Page, test } from "@playwright/test";
import { sidewaysScroll } from "./pages";

// In the seed, 61 made-up bills have the policy area "Education", H.R. 1 has "Economics and
// Public Finance", and it became law. 87 bills are in the 119th Congress, one of them not loaded.

const cards = (page: Page) =>
  page.getByRole("list", { name: "Topics" }).getByRole("listitem");

const rows = (page: Page) =>
  page
    .getByRole("list", { name: "Bills and resolutions" })
    .getByRole("listitem");

test("the bills list leads to every topic, by label, with its numbers", async ({
  page,
}) => {
  await page.goto("/bills");
  await page.getByRole("link", { name: "Topics", exact: true }).click();
  await expect(page).toHaveURL("/topics?congress=119");
  await expect(page).toHaveTitle("Topics, 119th Congress | What DC Did");
  await expect(cards(page)).toHaveCount(32);
  await expect(cards(page).first()).toContainText("Animals");
  const card = (label: string) => cards(page).filter({ hasText: label });
  await expect(card("Schools and education")).toHaveText(
    /61 bills\s+0 of these became law/,
  );
  await expect(card("Budget and the economy")).toHaveText(
    /1 bill\s+1 of these became law/,
  );
  await expect(page.getByRole("main")).toContainText(
    /\d+ of the 87 bills and resolutions in the 119th Congress have no topic on this site yet, and 1 of those is waiting to be loaded\./,
  );
  await expect(page.getByRole("contentinfo")).toContainText("Congress.gov");

  await card("Schools and education").getByRole("link").click();
  await expect(page).toHaveURL("/topics/schools-and-education?congress=119");
});

test("a topic's page lists its bills, 50 to a page, and can be limited to a stage", async ({
  page,
}) => {
  await page.goto("/topics/schools-and-education");
  await expect(page).toHaveTitle(
    "Schools and education, 119th Congress | What DC Did",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Schools and education",
  );
  const main = page.getByRole("main");
  await expect(main).toContainText(
    "The Library of Congress calls this policy area “Education”.",
  );
  await expect(main).toContainText(
    "61 bills and resolutions in the 119th Congress labeled “Schools and education”.",
  );
  await expect(rows(page)).toHaveCount(50);
  await expect(rows(page).first()).toContainText("H.R. 90028");
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(
    "/topics/schools-and-education?congress=119&page=2#list",
  );
  await expect(rows(page)).toHaveCount(11);

  await main.getByRole("link", { name: /^In committee/ }).click();
  await expect(main).toContainText("and listed as “In committee”.");
  await page.getByRole("link", { name: "Show all stages" }).click();
  await expect(page).toHaveURL(
    "/topics/schools-and-education?congress=119#list",
  );
});

test("a topic without bills says so, and an unknown one is not a page", async ({
  page,
}) => {
  await page.goto("/topics/animals");
  await expect(page.getByRole("main")).toContainText(
    "This site has no bills or resolutions in the 119th Congress labeled “Animals”.",
  );
  for (const path of ["/topics/education", "/topics/Taxes", "/topics/%00"]) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(404);
    expect(await response.text(), path).toContain("Page not found");
  }
});

test("a bill's page links to its topic, and says nothing without one", async ({
  page,
}) => {
  await page.goto("/bills/119/hr/1");
  await expect(page.getByRole("main")).toContainText(
    "Topic: Budget and the economy",
  );
  await page
    .getByRole("main")
    .getByRole("link", { name: "Topic: Budget and the economy" })
    .click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("H.R. 1");
  await page.goto("/bills/119/hres/9002");
  await expect(page.getByRole("main")).not.toContainText("Topic:");
});

for (const path of ["/topics", "/topics/schools-and-education"]) {
  test(`${path} is no wider than a phone's screen`, async ({ page }) => {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      expect(await sidewaysScroll(page)).toBe(0);
    }
  });
}
