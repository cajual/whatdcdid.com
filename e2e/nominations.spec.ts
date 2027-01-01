import { expect, type Page, test } from "@playwright/test";

const list = (page: Page) => page.locator("#list");
const rows = (page: Page) =>
  list(page).getByRole("list", { name: "Nominations" }).locator(":scope > li");
const outcomes = (page: Page) =>
  page.getByRole("navigation", { name: "Outcomes in numbers" });
const figures = (page: Page) => page.locator("dl.numbers");

test("the outcomes add up to all civilian nominations, and each leads to its list", async ({
  page,
}) => {
  await page.goto("/nominations");
  await expect(page).toHaveTitle("Nominations, 119th Congress | What DC Did");
  await expect(figures(page).locator("dd").first()).toHaveText("98");
  const parts = (
    await outcomes(page).locator(".count b").allTextContents()
  ).map(Number);
  expect(parts).toEqual([1, 1, 1, 1, 90, 1, 2, 1]);
  expect(parts.reduce((sum, count) => sum + count, 0)).toBe(98);
  await expect(list(page)).toContainText("98 civilian nominations");
  for (const [index, count] of parts.entries()) {
    await outcomes(page).getByRole("link").nth(index).click();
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

test("leads with the figures and a bar of the outcomes that this site has read", async ({
  page,
}) => {
  await page.goto("/nominations");
  await expect(
    page.getByRole("img", {
      name: /^94 civilian nominations whose outcome this site has read\. Confirmed: 1, 1\.1%\./,
    }),
  ).toBeVisible();
  await expect(figures(page)).toContainText(
    "Confirmed, 1.1% of the 94 whose outcome this site has read",
  );
  const main = page.getByRole("main");
  await expect(main).toContainText(
    "The whole bar is the 94 civilian nominations whose outcome this site has read. Not in it: 1 list of people, 2 waiting for an update, and 1 no longer listed.",
  );
  await expect(main).toContainText(
    "In the bar, “Confirmed” (1.1%), “Rejected” (1.1%), “Withdrawn” (1.1%), and “Returned” (1.1%) are drawn wider than their shares",
  );
  // No share for those whose outcome this site does not state.
  for (const name of [
    "Lists of people",
    "Waiting for an update",
    "No longer listed",
  ]) {
    await expect(
      outcomes(page).getByRole("listitem").filter({ hasText: name }),
    ).not.toContainText("%");
  }
  await page.goto("/nominations?organization=Test+Bank");
  await expect(main).not.toContainText("drawn wider");
  await expect(main).not.toContainText("Not in it");
});

test("says whose days the chart counts, without a middle for so few", async ({
  page,
}) => {
  await page.goto("/nominations");
  const days = page.locator("section").filter({
    has: page.getByRole("heading", { name: "How long a confirmation took" }),
  });
  await expect(days).toContainText("The one confirmation took 192 days.");
  await expect(days).toContainText(
    "Counts the 1 civilian nomination that this site has recorded as confirmed; lists of people are not in it, nor are 2 waiting for an update and 1 no longer listed.",
  );
  await expect(page.getByRole("main")).not.toContainText(/\bhalf\b/i);
});

test("says what the last run could not read, and no more than the page has", async ({
  page,
}) => {
  await page.goto("/nominations");
  const main = page.getByRole("main");
  await expect(main).toContainText(
    "Up to 1 entry in Congress.gov's list could not be read, counted over every Congress on this site",
  );
  await expect(main).toContainText(
    "For up to 1 of those, Congress.gov's details were behind its own list",
  );
  // None of these waits.
  await page.goto("/nominations?organization=Test+Bank");
  await expect(main).not.toContainText("behind its own list");
});

test("keeps what was chosen when nothing matches it", async ({ page }) => {
  await page.goto("/nominations?outcome=rejected&organization=Air+Force");
  await expect(list(page)).toContainText(
    "This site has no civilian nominations that match these filters.",
  );
  await expect(outcomes(page).locator("[aria-current]")).toContainText(
    "Rejected",
  );
  await expect(
    page
      .getByRole("navigation", { name: "Outcome", exact: true })
      .locator("[aria-current]"),
  ).toHaveText("Rejected");
  await expect(
    page
      .getByRole("navigation", { name: "Organization" })
      .locator("[aria-current]"),
  ).toHaveText(/Air Force\s*0/);
  await expect(
    page.getByRole("combobox", { name: /^Organization/ }),
  ).toHaveValue("Air Force");
  await expect(page.getByRole("main")).not.toContainText(/null|undefined|NaN/);
});

test("text that is no organization of the record is not shown as one", async ({
  page,
}) => {
  await page.goto("/nominations?organization=Nobody+At+All");
  const main = page.getByRole("main");
  await expect(main).toContainText("That organization is not in the record.");
  await expect(main).not.toContainText("Nobody At All");
  expect(await page.content()).not.toContain("Nobody");
  await expect(list(page)).toContainText("98 civilian nominations");
  await expect(
    page.getByRole("combobox", { name: /^Organization/ }),
  ).toHaveValue("");
  await page.goto("/nominations");
  await expect(main).not.toContainText("That organization");
});

test("one that left the list while it waited says so, without an outcome", async ({
  page,
}) => {
  await page.goto("/nominations?outcome=unlisted");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("PN90010");
  await expect(rows(page)).toContainText("No longer listed");
  await expect(rows(page)).not.toContainText("Waiting");
  await expect(outcomes(page)).toContainText(
    "No longer in Congress.gov's list. This site shows what it last loaded.",
  );
});

for (const [from, name, to = "/nominations?congress=119"] of [
  // The page on agencies reads no data, so the page it leads to chooses the Congress.
  ["/agencies", "Keep exploring", "/nominations"],
  ["/president", "Keep exploring"],
  ["/", undefined],
  ["/votes?kind=nomination", "Keep going"],
  ["/members?congress=119", "Congress line"],
] as const) {
  test(`${from} leads to the nominations`, async ({ page }) => {
    await page.goto(from);
    const where = name ? page.getByRole("navigation", { name }) : page;
    await where.getByRole("link", { name: "Nominations", exact: true }).click();
    await expect(page).toHaveURL(to);
  });
}

test("the page stands under Agencies, and the cards of the party votes do not lead to it", async ({
  page,
}) => {
  await page.goto("/nominations");
  const steps = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(steps.getByRole("listitem")).toHaveText([
    "Agencies",
    "Nominations",
  ]);
  await page.goto("/votes/parties");
  const cards = page.getByRole("navigation", { name: "Keep exploring" });
  await expect(cards.getByRole("link").first()).toBeVisible();
  await expect(
    cards.getByRole("link", { name: "Nominations", exact: true }),
  ).toHaveCount(0);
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
    .getByRole("link", { name: "Remove the filter Outcome: Returned" })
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
  await expect(outcomes(page).locator(".count b")).toHaveText(["1"]);
});

test("the choices above the list change the outcome and keep the organization", async ({
  page,
}) => {
  await page.goto("/nominations?organization=Test+Bank");
  const choices = page.getByRole("navigation", {
    name: "Outcome",
    exact: true,
  });
  await expect(choices.locator("[aria-current]")).toHaveText("All");
  await choices.getByRole("link", { name: "Returned" }).click();
  await expect(page).toHaveURL(
    "/nominations?congress=119&outcome=returned&organization=Test+Bank#list",
  );
  await expect(choices.locator("[aria-current]")).toHaveText("Returned");
});

test("the keys move through the days of the chart", async ({ page }) => {
  await page.goto("/nominations");
  const chart = page.getByRole("slider", {
    name: "Nominations confirmed, by the days it took",
  });
  await chart.focus();
  await expect(chart).toHaveAttribute(
    "aria-valuetext",
    "180 to 209 days, Confirmed: 1",
  );
  await page.keyboard.press("ArrowLeft");
  await expect(chart).toHaveAttribute(
    "aria-valuetext",
    "150 to 179 days, Confirmed: 0",
  );
});

test("pages through the list, and says when there is no such page", async ({
  page,
}) => {
  await page.goto("/nominations");
  await expect(rows(page)).toHaveCount(50);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(rows(page)).toHaveCount(48);
  await page.goto("/nominations?page=9");
  await expect(list(page)).toContainText(
    "This list has no page 9. Its last page is page 2.",
  );
  await page.goto("/nominations?organization=Air+Force");
  await expect(list(page)).toContainText(
    "This site has no civilian nominations that match these filters.",
  );
});
