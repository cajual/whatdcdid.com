import { expect, type Page, test } from "@playwright/test";

const section = (page: Page, heading: string) =>
  page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: heading, exact: true }) });

const introduced = "Introduced, by the sponsor's party";
const laws = "Became law, by the sponsor's party";

test("the bills list leads to the page, which counts the same bills", async ({
  page,
}) => {
  await page.goto("/bills?type=hr");
  await page
    .getByRole("navigation", { name: "Congress line" })
    .getByRole("link", { name: "Bills by party" })
    .click();
  await expect(page).toHaveURL("/bills/parties?congress=119&type=hr");
  await expect(page).toHaveTitle(
    "Bills by the sponsor's party, 119th Congress | What DC Did",
  );
  await expect(
    page.getByText("72 House bills in the 119th Congress."),
  ).toBeVisible();

  await page.goto("/bills/parties");
  await expect(
    page.getByText("87 bills and resolutions in the 119th Congress."),
  ).toBeVisible();
  const values = await section(page, introduced)
    .locator(".value")
    .allTextContents();
  expect(values.reduce((sum, value) => sum + Number(value), 0)).toBe(87);
  await expect(
    page
      .getByRole("navigation", { name: "Congress line" })
      .getByRole("link", { name: "Bills", exact: true }),
  ).toHaveAttribute("href", "/bills?congress=119");
  await expect(page.getByRole("contentinfo")).toContainText("Congress.gov");
  await expect(page.getByRole("main")).not.toContainText(/null|undefined|NaN/);
});

test("a party's laws lead to the list of them", async ({ page }) => {
  await page.goto("/bills/parties");
  await section(page, laws)
    .getByRole("link", { name: /^Republicans/ })
    .click();
  await expect(page).toHaveURL(
    "/bills?congress=119&stage=became-law&party=R#list",
  );
  await expect(page.locator("#list")).toContainText(
    "1 bill or resolution sponsored by a Republican in the 119th Congress listed as “Became law, including over a veto”.",
  );
  await expect(
    page
      .getByRole("list", { name: "Bills and resolutions" })
      .getByRole("listitem"),
  ).toContainText("H.R. 1");
  // Three made-up laws have no sponsor.
  await expect(page.locator("#list")).toContainText(
    "3 more bills have no sponsor on record, or a sponsor whose party is not recorded.",
  );
  await expect(
    page
      .getByRole("combobox", { name: "Sponsor's party" })
      .locator("option:checked"),
  ).toHaveText("Republican");
});

test("the type is chosen without scripts, and an unknown one is dropped", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/bills/parties");
  await page.getByRole("combobox", { name: "Type" }).selectOption("hres");
  await page.getByRole("button", { name: "Apply filter" }).click();
  await expect(page).toHaveURL("/bills/parties?congress=119&type=hres");
  await expect(
    page.getByText("7 House resolutions in the 119th Congress."),
  ).toBeVisible();
  await expect(section(page, laws)).toHaveCount(0);

  const response = await page.goto("/bills/parties?type=nonsense&congress=7");
  expect(response?.status()).toBe(200);
  await expect(section(page, laws)).toHaveCount(1);
  await context.close();
});

test("a list by party says how many bills have a sponsor without a recorded party", async ({
  page,
}) => {
  // The sponsor of most made-up bills has no party record.
  await page.goto("/bills?party=D&type=hres");
  await expect(page.locator("#list")).toContainText(
    /\d+ more bills have no sponsor on record, or a sponsor whose party is not recorded\./,
  );
  await page.goto("/bills?type=hres");
  await expect(page.locator("#list")).not.toContainText("more bills have");
});

test("the bills that wait to be loaded cannot be listed by party", async ({
  page,
}) => {
  await page.goto("/bills?stage=not-loaded&party=D");
  const list = page.locator("#list");
  await expect(list).toContainText("so it cannot be listed by party.");
  await expect(list).not.toContainText("This site has no");
  await list.getByRole("link", { name: "Show all parties" }).click();
  await expect(page).toHaveURL("/bills?congress=119&stage=not-loaded#list");
  await expect(
    list
      .getByRole("list", { name: "Bills and resolutions" })
      .getByRole("listitem"),
  ).toContainText("H.R. 647");
});
