import { expect, type Page, test } from "@playwright/test";

const list = (page: Page) => page.locator("#list");
const rows = (page: Page) =>
  list(page).getByRole("list", { name: "Nominations" }).locator(":scope > li");
const outcomes = (page: Page) =>
  page.getByRole("navigation", { name: "Outcome" });

test("the outcomes add up to all civilian nominations, and each leads to its list", async ({
  page,
}) => {
  await page.goto("/nominations");
  await expect(page).toHaveTitle("Nominations, 119th Congress | What DC Did");
  const counts = (await outcomes(page).locator(".count").allTextContents()).map(
    Number,
  );
  const [all, ...parts] = counts;
  expect(all).toBe(58);
  expect(parts).toEqual([1, 1, 1, 1, 51, 1, 2]);
  expect(parts.reduce((sum, count) => sum + count, 0)).toBe(all);
  await expect(list(page)).toContainText("58 civilian nominations");
  for (const [index, count] of parts.entries()) {
    await outcomes(page)
      .getByRole("link")
      .nth(index + 1)
      .click();
    await expect(list(page)).toContainText(
      `${count} civilian ${count === 1 ? "nomination" : "nominations"}`,
    );
    await expect(rows(page)).toHaveCount(Math.min(count, 50));
  }
  await expect(page.getByRole("main")).not.toContainText(/null|undefined|NaN/);
  await expect(page.getByRole("contentinfo")).toContainText("Congress.gov");
});

test("keeps military nominations apart and out of the list", async ({
  page,
}) => {
  await page.goto("/nominations");
  const military = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Military nominations" }),
  });
  await expect(military.locator(".total")).toHaveText("2");
  await expect(page.getByText("PN90007")).toHaveCount(0);
});

test("a confirmation links to the vote that this site has, and no other", async ({
  page,
}) => {
  await page.goto("/nominations?outcome=rejected");
  await expect(rows(page)).toContainText("Senate vote 90999");
  await expect(rows(page).getByRole("link", { name: /vote/ })).toHaveCount(0);

  await page.goto("/nominations?outcome=confirmed");
  await expect(rows(page)).toContainText("December 10, 2026");
  await rows(page).getByRole("link", { name: "Senate vote 90001" }).click();
  await expect(page).toHaveURL("/votes/119/senate/2/90001");
  await expect(page.getByRole("main")).toContainText("Test Nominee, of Ohio");
});

test("a row has every post, and a list its people", async ({ page }) => {
  await page.goto("/nominations?outcome=returned");
  await expect(rows(page).locator(".title")).toHaveText([
    "Test Governor",
    "Test Alternate Governor",
  ]);
  await page.goto("/nominations?outcome=list");
  await expect(rows(page)).toContainText(
    "The following-named Test Members of the Service: 139 people",
  );
});

test("says how many wait for their details", async ({ page }) => {
  await page.goto("/nominations?outcome=waiting");
  await expect(page.getByRole("main")).toContainText(
    "2 nominations wait for an update",
  );
  // One of them was confirmed when it was last loaded, which can be out of date.
  await expect(rows(page)).toHaveCount(2);
  for (const row of await rows(page).all()) {
    await expect(row).toContainText("Waiting for an update");
    await expect(row).not.toContainText(/after it was received/);
  }
});

test("leads with the figures, a bar of the outcomes, and the days a confirmation took", async ({
  page,
}) => {
  await page.goto("/nominations");
  await expect(
    page.getByRole("img", {
      name: /^58 civilian nominations\. Confirmed: 1, /,
    }),
  ).toBeVisible();
  const main = page.getByRole("main");
  await expect(main).toContainText("1 confirmed by the Senate, 1.7% of them");
  await main.getByRole("link", { name: "See how long it took" }).click();
  await expect(page).toHaveURL("/nominations#days");
  await expect(
    page.getByRole("img", { name: /^Confirmations by the days they took/ }),
  ).toHaveAccessibleName(/Half of 1 took 192 days or less/);
});

test("a row leads to others with its organization or its outcome", async ({
  page,
}) => {
  await page.goto("/nominations?outcome=returned");
  await rows(page).getByRole("link", { name: "Test Bank" }).click();
  await expect(page).toHaveURL(
    "/nominations?congress=119&outcome=returned&organization=Test+Bank#list",
  );
  await page
    .getByRole("link", { name: /^Returned.*remove this limit$/ })
    .click();
  await expect(page).toHaveURL(
    "/nominations?congress=119&organization=Test+Bank#list",
  );
});

test("the page leads on to the Senate's votes on nominations", async ({
  page,
}) => {
  await page.goto("/nominations");
  await page.getByRole("link", { name: "Senate votes on nominations" }).click();
  await expect(page).toHaveURL(
    "/votes?congress=119&chamber=senate&kind=nomination",
  );
  await expect(page.getByRole("main")).toContainText("Test Nominee, of Ohio");
});

test("the filter on the organization keeps the outcome", async ({ page }) => {
  await page.goto("/nominations?outcome=returned");
  await page
    .getByRole("combobox", { name: /^Organization/ })
    .selectOption("Test Bank");
  await page.getByRole("button", { name: "Apply filter" }).click();
  await expect(page).toHaveURL(
    "/nominations?congress=119&outcome=returned&organization=Test+Bank#list",
  );
  await expect(rows(page)).toHaveCount(1);
  await expect(outcomes(page).locator(".count")).toHaveText(["1", "1"]);
});

test("pages through the list, and says when there is no such page", async ({
  page,
}) => {
  await page.goto("/nominations");
  await expect(rows(page)).toHaveCount(50);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(rows(page)).toHaveCount(8);
  await page.goto("/nominations?page=9");
  await expect(list(page)).toContainText(
    "This list has no page 9. Its last page is page 2.",
  );
  await page.goto("/nominations?organization=Nobody");
  await expect(list(page)).toContainText(
    "This site has no civilian nominations that match these filters.",
  );
});
