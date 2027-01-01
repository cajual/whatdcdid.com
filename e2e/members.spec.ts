import { expect, type Locator, type Page, test } from "@playwright/test";
import { sidewaysScroll, storeThemeChoice } from "./pages";

// The seed has 14 members with a term in the 119th Congress: 11 Representatives who serve
// now, one who left (Test Former), Kevin Hern, who moved to the Senate, and Test Senator. A
// fifteenth, "Listed, Test", has no term.

const rows = (page: Page) =>
  page.getByRole("list", { name: "Members" }).getByRole("listitem");

const names = (page: Page) => rows(page).getByRole("link").allTextContents();

const chosen = (page: Page, name: "Chamber" | "State or territory") =>
  page.getByRole("combobox", { name }).locator("option:checked");

function section(page: Page, name: string): Locator {
  return page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
}

const chamberSplit = (page: Page, name: "House" | "Senate") =>
  page
    .locator(".chamber")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });

const sponsored = (page: Page) =>
  page
    .getByRole("list", { name: "Sponsored bills and resolutions" })
    .getByRole("listitem");

test("the list shows members by last name, with title, party, and seat", async ({
  page,
}) => {
  const response = await page.goto("/members");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("Members, 119th Congress | What DC Did");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Members of the 119th Congress",
  );
  expect(await names(page)).toEqual([
    "Pete Aguilar",
    "Jodey C. Arrington",
    "Vern Buchanan",
    "Brian K. Fitzpatrick",
    "Test Former",
    "Jared F. Golden",
    "Kevin Hern",
    "Hakeem S. Jeffries",
    "Test Member",
    "Daniel Meuser",
    "Dan Newhouse",
    "Test Senator",
    "Darren Soto",
    "Thomas R. Suozzi",
  ]);
  await expect(
    page.getByText(
      "This site has so far loaded 14 members of the 119th Congress.",
    ),
  ).toBeVisible();
  await expect(rows(page).nth(1)).toHaveText(
    /^\s*Jodey C\. Arrington\s+Representative, Republican, Texas, 19th district\s*$/,
  );
  await expect(rows(page).nth(6)).toHaveText(
    /^\s*Kevin Hern\s+Senator, Republican, Oklahoma\s*$/,
  );
  // No party record, so none is named.
  await expect(rows(page).nth(8)).toHaveText(
    /^\s*Test Member\s+Representative, Wyoming\s*$/,
  );
  await expect(
    page.getByRole("navigation", { name: "Congress line" }).getByRole("link", {
      name: "You are here Members",
    }),
  ).toHaveAttribute("aria-current", "page");
});

test("the split of each chamber counts those who serve in it now", async ({
  page,
}) => {
  // The filters change the list and not the split.
  for (const query of ["", "?chamber=senate&state=WY"]) {
    await page.goto(`/members${query}`);
    const house = chamberSplit(page, "House");
    await expect(house.locator(".count")).toHaveText(
      "11 members loaded so far",
    );
    await expect(house.getByRole("listitem")).toHaveText([
      /5 Democrats/,
      /5 Republicans/,
      /1 whose party is not known/,
    ]);
    await expect(house).toContainText(
      "Members this site has loaded who serve in the House now, according to Congress.gov.",
    );
    const senate = chamberSplit(page, "Senate");
    await expect(senate.locator(".count")).toHaveText(
      "2 members loaded so far",
    );
    await expect(senate.getByRole("listitem")).toHaveText([
      /1 Independent/,
      /1 Republican/,
    ]);
  }
});

test("the chamber filter works, and marks who no longer holds the seat", async ({
  page,
}) => {
  await page.goto("/members?chamber=senate");
  expect(await names(page)).toEqual(["Kevin Hern", "Test Senator"]);
  await expect(page.getByRole("main")).not.toContainText("No longer serving");
  await expect(chosen(page, "Chamber")).toHaveText("Senate");

  await page.goto("/members?chamber=house");
  await expect(rows(page)).toHaveCount(13);
  await expect(rows(page).filter({ hasText: "No longer serving" })).toHaveText([
    /Test Former\s+Representative, Test Data Party, Wyoming\s+No longer serving/,
    /Kevin Hern\s+Representative, Republican, Oklahoma, 1st district\s+No longer serving/,
  ]);
  await expect(
    page.getByText(
      "This site has so far loaded 13 members of the House in the 119th Congress.",
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "2 members listed here no longer hold the seat shown and are marked “No longer serving”.",
    ),
  ).toBeVisible();
});

test("the page says which members it leaves out and which may be out of date", async ({
  page,
}) => {
  await page.goto("/members");
  const figures = section(page, "Members by party");
  // "Listed, Test" was never loaded, and Test Senator has an update waiting.
  await expect(figures).toContainText(
    "This site has not yet loaded the details of 1 member. The figures leave that member out, so they may not show a whole chamber.",
  );
  await expect(figures).toContainText(
    "The details of 1 member counted here are from the last full load, because an update is waiting.",
  );
  await expect(figures).toContainText(
    "Each bar shows a party's share of the members counted in its chamber.",
  );
  await expect(figures).not.toContainText("filters");
  const list = page.locator("#list");
  await expect(list).toContainText(
    "This site has not yet loaded the details of 1 member, so this list leaves that member out.",
  );
  await expect(list).toContainText(
    "The details of 1 member listed here are from the last full load, because an update is waiting.",
  );

  await page.goto("/members?state=PA");
  await expect(list).toContainText("1 member, so this list");
  await expect(list).not.toContainText("an update is waiting");
});

test("with a filter in force, the figures say that it does not change them", async ({
  page,
}) => {
  await page.goto("/members?state=WY");
  await expect(section(page, "Members by party")).toContainText(
    "The filters change the list and not these figures.",
  );
  await expect(chamberSplit(page, "House").locator(".count")).toHaveText(
    "11 members loaded so far",
  );
});

test("a state code filters in either case", async ({ page }) => {
  for (const state of ["PA", "pa"]) {
    await page.goto(`/members?state=${state}`);
    expect(await names(page)).toEqual([
      "Brian K. Fitzpatrick",
      "Daniel Meuser",
    ]);
    await expect(chosen(page, "State or territory")).toHaveText("Pennsylvania");
    await expect(
      page.getByText(
        "This site has so far loaded 2 members of the 119th Congress representing Pennsylvania.",
      ),
    ).toBeVisible();
  }
});

test("the form filters without scripts, and can be cleared", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/members?congress=119");
  await page
    .getByRole("combobox", { name: "State or territory" })
    .selectOption({ label: "Wyoming" });
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL("/members?congress=119&chamber=&state=WY#list");
  expect(await names(page)).toEqual([
    "Test Former",
    "Test Member",
    "Test Senator",
  ]);
  await page.getByRole("combobox", { name: "Chamber" }).selectOption("senate");
  await page.getByRole("button", { name: "Apply filters" }).click();
  expect(await names(page)).toEqual(["Test Senator"]);
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page).toHaveURL("/members?congress=119#list");
  await expect(rows(page)).toHaveCount(14);
  await context.close();
});

test("a filter that matches nobody says so", async ({ page }) => {
  await page.goto("/members?chamber=senate&state=GU");
  await expect(rows(page)).toHaveCount(0);
  await expect(
    page.getByText(
      "This site has so far loaded no members of the Senate in the 119th Congress representing Guam.",
    ),
  ).toBeVisible();
});

for (const query of [
  "chamber=nonsense",
  "state=nonsense",
  "state=ZZ",
  "chamber=",
  "state=",
  "state=%00",
  "congress=120",
  "congress=7",
]) {
  test(`?${query} shows every member of the 119th`, async ({ page }) => {
    const response = await page.goto(`/members?${query}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "119th Congress",
    );
    await expect(rows(page)).toHaveCount(14);
    await expect(chosen(page, "Chamber")).toHaveText("Both chambers");
    await expect(chosen(page, "State or territory")).toHaveText(
      "All states and territories",
    );
  });
}

test("each row leads to its member's page", async ({ page }) => {
  await page.goto("/members");
  for (const link of await rows(page).getByRole("link").all()) {
    const href = (await link.getAttribute("href")) ?? "";
    expect(href).toMatch(/^\/members\/[A-Z]\d{6}$/);
    expect((await page.request.get(href)).status(), href).toBe(200);
  }
});

test("a member's page shows the seat, the terms, the counts, and the bills", async ({
  page,
}) => {
  const response = await page.goto("/members/A000375");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("Jodey C. Arrington | What DC Did");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Jodey C. Arrington",
  );
  await expect(page.locator(".office")).toHaveText(
    "Representative, Republican, Texas, 19th district",
  );
  await expect(page.locator(".serving")).toHaveText("Serving now");
  // The seat is from the Congress in session, so it needs no qualification.
  await expect(page.getByText(/^As of the/)).toHaveCount(0);
  await expect(page.locator(".waiting")).toHaveCount(0);

  await expect(section(page, "Terms").getByRole("listitem")).toHaveText([
    /119th Congress\s+Representative, Texas, 19th district\s+From 2025/,
  ]);
  await expect(section(page, "Terms")).toContainText(
    "This site covers Congress from the 119th on, so any earlier terms are not listed.",
  );
  await expect(section(page, "Party history")).toHaveCount(0);

  const counts = section(page, "Bills and resolutions");
  await expect(counts.locator("dl")).toHaveText(
    /^\s*Sponsored\s+1\s+Cosponsored\s+0\s*$/,
  );
  await expect(counts).toContainText(
    "Both counts start with the 119th Congress, which began on January 3, 2025. The cosponsored count leaves out bills and resolutions the member stopped cosponsoring.",
  );
  await expect(counts).toContainText(
    "This site has not yet loaded the details of 1 of 87 bills and resolutions, so the counts leave it out. 2 others have an update waiting and are counted as of their last full load.",
  );

  await expect(sponsored(page)).toHaveText([
    /^\s*H\.R\. 1\s+119th Congress\s+An act to provide for reconciliation.*\s+Became law\s+Latest action: July 4, 2025\s*$/,
  ]);
  await sponsored(page).getByRole("link").click();
  await expect(page).toHaveURL("/bills/119/hr/1");

  await page.goto("/members/A000375");
  await expect(
    section(page, "Sources").getByRole("link", {
      name: "Jodey C. Arrington in the Biographical Directory of the United States Congress",
    }),
  ).toHaveAttribute("href", "https://bioguide.congress.gov/search/bio/A000375");
  await expect(
    page.getByRole("navigation", { name: "Congress line" }).getByRole("link", {
      name: "You are here Members",
    }),
  ).toHaveAttribute("aria-current", "true");
});

test("a cosponsor who withdrew is not counted", async ({ page }) => {
  for (const [id, count] of [
    ["S001200", 1],
    ["N000189", 0],
  ] as const) {
    await page.goto(`/members/${id}`);
    await expect(
      section(page, "Bills and resolutions").locator("dl"),
    ).toHaveText(new RegExp(`Cosponsored\\s+${count}\\s*$`));
  }
  await expect(page.getByRole("main")).toContainText(
    "This site has no bills or resolutions sponsored by Dan Newhouse.",
  );
});

for (const width of [1280, 390]) {
  test(`at ${width} pixels a member's page shows how they voted, and leads to the rest`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/members/A000371");
    const votes = section(page, "Votes");
    await expect(votes.locator("dl")).toHaveText(
      /^\s*Roll-call votes that list this member\s+5\s+Voted\s+4\s+Did not vote\s+1\s*$/,
    );
    const rows = votes.getByRole("listitem");
    await expect(rows).toHaveText([
      /^\s*December 10, 2026\s+House\s+The House passed H\.R\. 90103\s.*\sDid not vote\s*$/s,
      /On Agreeing to the Amendment\s.*\sVoted yes\s*$/s,
      /On Motion to Suspend the Rules and Pass\s.*\sVoted no\s*$/s,
      /Election of the Speaker\s+Voted for Jeffries\s*$/,
      /Call of the House\s+Voted present\s*$/,
    ]);
    expect(await sidewaysScroll(page)).toBe(0);
    // Every vote here was in the House.
    await expect(page.getByRole("contentinfo")).not.toContainText("Senate");

    await votes
      .getByRole("link", { name: "All of Pete Aguilar's votes" })
      .click();
    await expect(page).toHaveURL("/votes?congress=119&member=A000371");
    const listed = page
      .getByRole("list", { name: "Votes" })
      .getByRole("listitem");
    await expect(listed).toHaveCount(5);
    await expect(listed.first()).toContainText("Did not vote");
    await expect(listed.nth(1)).toContainText("Voted yes");
    expect(await sidewaysScroll(page)).toBe(0);
  });
}

test("a senator's page names the Senate as a source", async ({ page }) => {
  await page.goto("/members/H001082");
  await expect(section(page, "Votes").locator("dl")).toHaveText(
    /list this member\s+4\s+Voted\s+4\s+Did not vote\s+0\s*$/,
  );
  await expect(page.getByRole("contentinfo")).toContainText(
    "Sources: Congress.gov, Senate.gov",
  );
});

test("a member who changed chambers has both terms", async ({ page }) => {
  await page.goto("/members/H001082");
  await expect(page.locator(".office")).toHaveText(
    "Senator, Republican, Oklahoma",
  );
  await expect(section(page, "Terms").getByRole("listitem")).toHaveText([
    /119th Congress\s+Representative, Oklahoma, 1st district\s+2025 to 2026/,
    /119th Congress\s+Senator, Oklahoma\s+From 2026/,
  ]);
});

test("a party history with more than one entry is shown by year", async ({
  page,
}) => {
  await page.goto("/members/X009003");
  await expect(page.locator(".office")).toHaveText(
    "Senator, Independent, Wyoming",
  );
  // Also has an update waiting.
  await expect(page.locator(".status")).toHaveText(
    "Serving as of the last full load",
  );
  await expect(page.locator(".waiting")).toHaveText(
    "An update to this member's details is waiting to be loaded. The office, party, and terms on this page are as of the last full load.",
  );
  await expect(section(page, "Party history").getByRole("listitem")).toHaveText(
    [/Test Data Party\s+From 2021/, /Independent\s+From 2025/],
  );
});

test("a member who left is marked, with the years of the term", async ({
  page,
}) => {
  await page.goto("/members/X009004");
  await expect(page.locator(".serving")).toHaveText("No longer serving");
  await expect(section(page, "Terms").getByRole("listitem")).toHaveText([
    /Representative, Wyoming\s+2025$/,
  ]);
});

test("a member who was only listed is shown by name alone", async ({
  page,
}) => {
  const response = await page.goto("/members/X009005");
  expect(response?.status()).toBe(200);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(
    "Listed, Test",
  );
  await expect(page.locator(".office, .serving")).toHaveCount(0);
  await expect(page.locator(".waiting")).toHaveText(
    "This member's details are waiting to be loaded. Until then this page cannot show an office, a party, or terms.",
  );
  await expect(main.getByRole("heading", { level: 2 })).toHaveText([
    "Bills and resolutions",
    "Votes",
    "Sponsored bills and resolutions",
    "Sources",
  ]);
  await expect(section(page, "Votes")).toContainText(
    "This site has no roll-call votes recorded for Listed, Test in the 119th Congress.",
  );
  await expect(page.getByRole("contentinfo")).toContainText(
    "Source: Congress.gov",
  );
});

test("the bills a member sponsored are paged, and a stage that may be behind says so", async ({
  page,
}) => {
  await page.goto("/members/X009002");
  await expect(sponsored(page)).toHaveCount(50);
  await expect(sponsored(page).filter({ hasText: "H.Res. 9003" })).toHaveText(
    /In committee as of the last full load\s+Latest action: April 2, 2025\s*$/,
  );
  // The bills list shows these two the same way.
  for (const [label, stage] of [
    ["H.Res. 9004", "No actions recorded as of the last full load"],
    ["H.Res. 9007", "No stage determined"],
  ] as const) {
    const row = sponsored(page).filter({ hasText: label });
    await expect(row.locator(".status > span").first()).toHaveText(stage);
  }
  const pages = page.getByRole("navigation", { name: "Pages" });
  await expect(pages).toContainText("Page 1 of 2");
  await pages.locator("[rel=next]").click();
  await expect(page).toHaveURL("/members/X009002?page=2#sponsored");
  await expect(sponsored(page)).toHaveCount(17);

  await page.goto("/members/X009002?page=3");
  await expect(
    page.getByText("This list has no page 3. Its last page is page 2."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Go to page 1" }).click();
  await expect(page).toHaveURL("/members/X009002#sponsored");

  for (const query of ["99999999999999999999", "0", "x", ""]) {
    await page.goto(`/members/X009002?page=${query}`);
    await expect(pages).toContainText("Page 1 of 2");
  }
});

for (const path of [
  "/members/X999999",
  "/members/a000375",
  "/members/A-1",
  "/members/A000375%00",
  "/members/%20",
  `/members/${"A".repeat(500)}`,
]) {
  test(`${path.slice(0, 40)} is not found`, async ({ request }) => {
    expect((await request.get(path)).status()).toBe(404);
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`the members' pages are well formed at 320 pixels in the ${theme} theme`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.setViewportSize({ width: 320, height: 800 });
    for (const path of [
      "/members",
      "/members?chamber=house",
      "/members/A000375",
      "/members/H001082",
      "/members/X009002",
      "/members/X009003",
      "/members/X009004",
      "/members/X009005",
    ]) {
      await page.goto(path);
      const levels = await page
        .locator("h1, h2, h3, h4")
        .evaluateAll((all) => all.map(({ tagName }) => Number(tagName[1])));
      expect(
        levels.filter((level) => level === 1),
        path,
      ).toHaveLength(1);
      for (const [index, level] of levels.entries()) {
        expect(level - (levels[index - 1] ?? 0), path).toBeLessThanOrEqual(1);
      }
      const text = await page.locator("body").innerText();
      expect(text, path).not.toMatch(/\b(null|undefined|NaN)\b/);
      const overflow = await page.evaluate(() => {
        const { scrollWidth, clientWidth } = document.documentElement;
        return scrollWidth - clientWidth;
      });
      expect(overflow, path).toBe(0);
    }
  });
}
