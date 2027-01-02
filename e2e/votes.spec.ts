import { expect, type Page, test } from "@playwright/test";
import { sidewaysScroll } from "./pages";

// The seed has nine votes, five of the House and four of the Senate, in votes-fixtures.ts.

const rows = (page: Page) =>
  page.getByRole("list", { name: "Votes" }).getByRole("listitem");

/** Which votes the list shows, in order. */
const addresses = (page: Page) =>
  page
    .locator("a.headline")
    .evaluateAll((all) =>
      all.map((link) => link.getAttribute("href")?.replace("/votes/119/", "")),
    );

const filter = (page: Page, name: string, option: string) =>
  page
    .getByRole("navigation", { name, exact: true })
    .getByRole("link", { name: option, exact: true });

const names = (page: Page, group: string) =>
  page.getByRole("list", { name: group, exact: true }).getByRole("listitem");

/** On a phone the kinds of vote are behind a control. */
async function showKinds(page: Page) {
  const control = page.locator(".kinds summary");
  if (await control.isVisible()) await control.click();
}

for (const width of [1280, 390]) {
  test.describe(`at ${width} pixels`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the list shows every vote, newest first", async ({ page }) => {
      const response = await page.goto("/votes");
      expect(response?.status()).toBe(200);
      await expect(page).toHaveTitle(
        "Roll-call votes, 119th Congress | What DC Did",
      );
      expect(await addresses(page)).toEqual([
        "house/2/90001",
        "senate/2/90001",
        "house/2/90002",
        "senate/2/90002",
        "house/2/90003",
        "house/2/90005",
        "house/2/90004",
        "senate/2/90003",
        "senate/2/90004",
      ]);
      await expect(rows(page).first()).toHaveText(
        /Passed\s+December 10, 2026\s+House\s+Vote to pass\s+The House passed H\.R\. 90103\s+H\.R\. 90103\s+.*test data.*\s+7 yes, 3 no/i,
      );
      await expect(rows(page).nth(2)).toContainText(
        "H.Amdt. 90001, H.R. 90105",
      );
      await expect(page.locator("#list")).toContainText(
        "Titles of bills are the ones on Congress.gov. Where a Senate vote shows other text, it is the Senate's own title.",
      );
      // Its bill is not stored, so the number is no link.
      await expect(rows(page).nth(4)).toContainText("H.R. 90999");
      await expect(rows(page).nth(4).getByRole("link")).toHaveCount(1);
      await expect(page.getByRole("contentinfo")).toContainText(
        "Sources: Congress.gov, Senate.gov",
      );
      await expect(page.getByRole("main")).not.toContainText(/null|undefined/);
      expect(await sidewaysScroll(page)).toBe(0);
    });

    test("the filters keep each other", async ({ page }) => {
      await page.goto("/votes");
      await filter(page, "Chamber", "Senate").click();
      await expect(rows(page)).toHaveCount(4);
      await expect(page.locator(".matching")).toHaveText(/^\s*4\s+votes\s*$/);
      await showKinds(page);
      await filter(page, "Kind of vote", "Nomination 2").click();
      await expect(rows(page)).toHaveCount(2);
      await expect(filter(page, "Chamber", "Senate")).toHaveAttribute(
        "aria-current",
        "true",
      );
      await filter(page, "Outcome", "Failed").click();
      await expect(page).toHaveURL(
        "/votes?congress=119&chamber=senate&kind=nomination&outcome=failed",
      );
      await expect(page.getByRole("main")).toContainText(
        "This site has no votes in the 119th Congress that match these filters.",
      );
      await showKinds(page);
      await filter(page, "Kind of vote", "All kinds 1").click();
      expect(await addresses(page)).toEqual(["senate/2/90002"]);
    });

    test("the page of a passage has the numbers, the split, and the names", async ({
      page,
    }) => {
      await page.goto("/votes");
      await page
        .getByRole("link", { name: "The House passed H.R. 90103" })
        .click();
      await expect(page).toHaveURL("/votes/119/house/2/90001");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "The House passed H.R. 90103",
      );
      const main = page.getByRole("main");
      await expect(main).toContainText(
        "House · December 10, 2026 · House vote 90001, 2026",
      );
      await expect(page.locator(".numbers dd")).toHaveText([
        "7",
        "3",
        "1",
        "1",
      ]);
      await expect(page.getByRole("row")).toHaveText([
        /Party\s*Yes\s*No\s*Present\s*Did not vote/,
        /D\s+Democrat\s*1\s*3\s*0\s*1/,
        /R\s+Republican\s*6\s*0\s*0\s*0/,
        /ID\s+ID\s*0\s*0\s*1\s*0/,
        /All\s*7\s*3\s*1\s*1/,
      ]);
      await expect(main).toContainText("Recorded result: Passed");
      await expect(names(page, "Yes")).toHaveCount(7);
      await expect(
        names(page, "Yes").getByRole("link", { name: "Jared F. Golden" }),
      ).toHaveAttribute("href", "/members/G000592");
      // Not a stored member.
      const unstored = names(page, "Yes").filter({ hasText: "Test Unstored" });
      await expect(unstored).toHaveCount(1);
      await expect(unstored.getByRole("link")).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "See this vote on clerk.house.gov" }),
      ).toHaveAttribute(
        "href",
        "https://clerk.house.gov/evs/2026/roll90001.xml",
      );
      await expect(page.getByRole("contentinfo")).toContainText(
        "Source: Congress.gov",
      );
      expect(await sidewaysScroll(page)).toBe(0);
    });

    test("the names are filtered by party, vote, and state together", async ({
      page,
    }) => {
      await page.goto("/votes/119/house/2/90001");
      await expect(page.locator("#members")).toContainText(
        "Showing all 12 members.",
      );
      await filter(page, "Party", "Republican").click();
      await filter(page, "Vote", "Yes").click();
      await page
        .getByRole("combobox", { name: "State or territory" })
        .selectOption({ label: "Pennsylvania" });
      await page.getByRole("button", { name: "Show", exact: true }).click();
      await expect(page).toHaveURL(
        "/votes/119/house/2/90001?party=R&cast=yea&state=PA#members",
      );
      await expect(page.locator("#members")).toContainText(
        "Showing 2 of 12 members.",
      );
      await expect(names(page, "Yes")).toHaveText([
        /Brian K\. Fitzpatrick\s+R\s+Pennsylvania/,
        /Daniel Meuser\s+R\s+Pennsylvania/,
      ]);
      // The numbers above are those of the whole vote.
      await expect(page.locator(".numbers dd").first()).toHaveText("7");
      await page.getByRole("link", { name: "Show all" }).click();
      await expect(names(page, "Yes")).toHaveCount(7);
    });

    test("an election is counted by the name given", async ({ page }) => {
      await page.goto("/votes/119/house/2/90005");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Election of the Speaker",
      );
      await expect(page.locator(".numbers dt")).toHaveText([
        "Jeffries",
        "Buchanan",
        "Emmer",
        "Present",
      ]);
      await expect(page.locator(".numbers dd")).toHaveText([
        "5",
        "4",
        "1",
        "1",
      ]);
      await expect(page.getByRole("table")).toHaveCount(0);
      await expect(page.getByRole("main")).toContainText(
        "Recorded result: Buchanan",
      );
      await filter(page, "Vote", "Emmer").click();
      await expect(names(page, "Emmer")).toHaveText([/Dan Newhouse/]);
      expect(await sidewaysScroll(page)).toBe(0);
    });

    test("a vote on many nominations keeps its long title folded", async ({
      page,
    }) => {
      await page.goto("/votes/119/senate/2/90004");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "The Senate confirmed a group of nominations",
      );
      const last = page.getByText("90600, En Bloc");
      await expect(last).toBeHidden();
      await page.getByText("Read the whole title").click();
      await expect(last).toBeVisible();
      expect(await sidewaysScroll(page)).toBe(0);
      await page.goto("/votes?congress=119&chamber=senate");
      const row = await rows(page).last().boundingBox();
      expect(row?.height).toBeLessThan(260);
    });
  });
}

test("a tie says who broke it, on the list and on its page", async ({
  page,
}) => {
  const line =
    "The Vice President of the United States broke the tie, voting Yea.";
  await page.goto("/votes?bill=119-s-90103");
  await expect(page.getByRole("main")).toContainText(
    "Showing only votes on S. 90103.",
  );
  await expect(rows(page)).toHaveCount(1);
  // The address names no Congress, so the list is of the bill's own.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Roll-call votes in the 119th Congress",
  );
  await expect(rows(page)).toContainText("2 yes, 2 no");
  await expect(rows(page)).toContainText(line);
  await rows(page).getByRole("link", { name: "The Senate passed" }).click();
  const main = page.getByRole("main");
  await expect(main).toContainText(line);
  await expect(main).toContainText(
    "Needed to pass: more than half of those voting",
  );
  await expect(page.getByRole("contentinfo")).toContainText(
    "Sources: Congress.gov, Senate.gov",
  );
});

test("a bill of a Congress that has not begun does not limit the list", async ({
  page,
}) => {
  await page.goto("/votes?bill=120-hr-1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Roll-call votes in the 119th Congress",
  );
  await expect(page.locator(".matching")).toHaveText(/^\s*9\s+votes\s*$/);
  await expect(page.getByRole("main")).not.toContainText("Showing only votes");
});

test("an amendment shows the record's own word for a yes", async ({ page }) => {
  await page.goto("/votes/119/house/2/90002");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "On Agreeing to the Amendment",
  );
  await expect(page.locator("p.outcome")).toHaveText("Failed");
  await expect(
    page.locator("#members").getByRole("heading", { level: 3 }),
  ).toHaveText([/^\s*Yes\s+5\s+recorded as “Aye”\s*$/, /^\s*No\s+6\s*$/]);
});

test("an attendance call has no yes, no, or outcome", async ({ page }) => {
  await page.goto("/votes/119/house/2/90004");
  await expect(page.locator(".numbers dt")).toHaveText([
    "Present",
    "Did not vote",
  ]);
  await expect(page.locator("p.outcome")).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText("Nothing is decided.");
});

test("a limit from another page is named and can be removed", async ({
  page,
}) => {
  await page.goto(
    "/votes?member=H001082&from=2026-12-03&to=2026-12-09&outcome=passed",
  );
  const main = page.getByRole("main");
  await expect(main).toContainText(
    "Showing only votes whose record lists Kevin Hern.",
  );
  await expect(main).toContainText(
    "Showing only votes from December 3 to 9, 2026.",
  );
  expect(await addresses(page)).toEqual(["senate/2/90003"]);
  await page.getByRole("link", { name: "Remove this limit" }).last().click();
  await expect(page).toHaveURL(
    "/votes?congress=119&outcome=passed&member=H001082",
  );
  await expect(rows(page)).toHaveCount(3);
});

test("bad input shows the list and never fails", async ({ page }) => {
  for (const query of [
    "page=0",
    "page=x",
    "chamber=x&kind=x&outcome=x",
    "from=2026-12-10&to=2026-12-01",
    "from=2026-02-30&to=2026-12-31",
    "bill=119-hr&member=%00",
    "congress=7",
  ]) {
    const response = await page.goto(`/votes?${query}`);
    expect(response?.status(), query).toBe(200);
    await expect(rows(page), query).toHaveCount(9);
  }
  await page.goto("/votes?page=5");
  await expect(page.getByRole("main")).toContainText(
    "This list has no page 5. Its last page is page 1.",
  );
  const response = await page.goto(
    "/votes/119/house/2/90001?party=Z&state=%00&cast=x",
  );
  expect(response?.status()).toBe(200);
  await expect(page.locator("#members")).toContainText(
    "Showing all 12 members.",
  );
});

test("at 1280 pixels the links are on one row beside the name", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/votes");
  const links = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link");
  await expect(links.filter({ hasText: "Congress" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  const tops = await links.evaluateAll((all) =>
    all.map((link) => link.getBoundingClientRect().top),
  );
  expect(tops).toHaveLength(5);
  expect(new Set(tops).size).toBe(1);
  const name = await page.locator("header .name").boundingBox();
  expect(tops[0]).toBeLessThan((name?.y ?? 0) + (name?.height ?? 0));
});

test("the foot names only the source of the chamber that a member or a kind belongs to", async ({
  page,
}) => {
  for (const [query, sources] of [
    ["member=A000371", "Source: Congress.gov"],
    ["chamber=senate&kind=cloture", "Source: Senate.gov"],
    ["kind=nomination", "Source: Senate.gov"],
    ["kind=passage", "Sources: Congress.gov, Senate.gov"],
  ]) {
    await page.goto(`/votes?${query}`);
    await expect(page.getByRole("contentinfo"), query).toContainText(
      sources ?? "",
    );
  }
});
