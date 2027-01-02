import { expect, type Page, test } from "@playwright/test";

// The seed has 87 bills in the 119th Congress. 62 are made up and in committee, and the 14 with
// the newest actions are those of the last 30 days on the home page and of the days before.

const rows = (page: Page) =>
  page
    .getByRole("list", { name: "Bills and resolutions" })
    .getByRole("listitem");

const bars = (page: Page) =>
  page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: / at each stage$/ }) })
    .getByRole("listitem");

const chosen = (page: Page, name: "Stage" | "Type" | "Sponsor's party") =>
  page.getByRole("combobox", { name }).locator("option:checked");

async function chartTotal(page: Page): Promise<number> {
  const counts = await bars(page).locator(".count").allTextContents();
  return counts.reduce((sum, count) => sum + Number(count), 0);
}

test("the list shows bills by their newest action, with a reserved number last", async ({
  page,
}) => {
  const response = await page.goto("/bills");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(
    "Bills and resolutions, 119th Congress | What DC Did",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Bills and resolutions in the 119th Congress",
  );
  // Only one covered Congress has started, so there is nothing to choose between.
  await expect(
    page.getByRole("navigation", { name: "Choose a Congress" }),
  ).toHaveCount(0);
  await expect(
    page.getByText("87 bills and resolutions in the 119th Congress."),
  ).toBeVisible();

  await expect(rows(page)).toHaveCount(50);
  const labels = await rows(page).getByRole("link").allTextContents();
  // The rows after these are made-up bills in committee, in order of their dates.
  expect(labels.slice(0, 26)).toEqual([
    "S. 90101",
    "H.R. 90102",
    "H.R. 90103",
    "H.R. 90104",
    "S. 90102",
    "H.R. 90105",
    "S. 90103",
    "S. 90105",
    "S. 90104",
    "H.R. 90101",
    "H.R. 90106",
    "S. 90107",
    "S. 90106",
    "H.R. 90107",
    "H.R. 139",
    "H.R. 647",
    "H.R. 1",
    "H.Res. 9004",
    "H.Res. 9003",
    "H.Res. 9007",
    "H.Res. 9002",
    "H.Res. 9005",
    "H.Res. 214",
    "H.Res. 9001",
    "H.Con.Res. 9006",
    "H.R. 90028",
  ]);
  await expect(rows(page).nth(16)).toHaveText(
    /^\s*H\.R\. 1\s+An act to provide for reconciliation pursuant to title II of H\. Con\. Res\. 14\.\s+Became law\s+Latest action: July 4, 2025\s*$/,
  );

  await page.goto("/bills?page=2");
  await expect(rows(page)).toHaveCount(37);
  // A reserved number has no action, so its row has no date.
  await expect(rows(page).last()).toContainText("H.R. 16");
  await expect(rows(page).last()).toContainText("No actions recorded");
  await expect(rows(page).last()).not.toContainText("Latest action");
  await expect(page.getByRole("main")).not.toContainText(/null|undefined/);
});

test("a stage in a row has the verb for the bill's type", async ({ page }) => {
  await page.goto("/bills?type=hconres");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Agreed to by the House");

  // The chart, the form, and the count say the same once the type is known.
  await page.getByRole("link", { name: /^Agreed to by the House/ }).click();
  await expect(chosen(page, "Stage")).toHaveText("Agreed to by the House");
  await expect(
    page.getByText(
      "1 House concurrent resolution in the 119th Congress listed as “Agreed to by the House”.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("Passed the House");
});

test("a row qualifies the stage of a loaded bill with an update waiting", async ({
  page,
}) => {
  await page.goto("/bills?type=hres");
  const row = (label: string) => rows(page).filter({ hasText: label });
  await expect(row("H.Res. 9003")).toHaveText(
    /In committee as of the last full load\s+Latest action: April 2, 2025\s*$/,
  );
  // It has had an action since, but had none when it was loaded.
  await expect(row("H.Res. 9004")).toHaveText(
    /No actions recorded as of the last full load\s+Latest action: April 3, 2025\s*$/,
  );
  await expect(row("H.Res. 9007")).toHaveText(
    /No stage determined\s+Latest action: March 15, 2025\s*$/,
  );
  await expect(row("H.Res. 9001")).toHaveText(
    /Introduced\s+Latest action: March 11, 2025\s*$/,
  );
  // Never loaded, so there is no last full load.
  await page.goto("/bills?stage=not-loaded");
  await expect(rows(page)).toContainText("H.R. 647");
  await expect(rows(page)).not.toContainText("last full load");
});

test("each row leads to its bill's page", async ({ page }) => {
  for (const address of ["/bills", "/bills?page=2"]) {
    await page.goto(address);
    for (const link of await rows(page).getByRole("link").all()) {
      const href = (await link.getAttribute("href")) ?? "";
      expect(href).toMatch(/^\/bills\/119\/[a-z]+\/\d+$/);
      expect((await page.request.get(href)).status(), href).toBe(200);
    }
  }
  await page.goto("/bills");
  await rows(page).getByRole("link", { name: "H.R. 139", exact: true }).click();
  await expect(page).toHaveURL("/bills/119/hr/139");
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("link", {
      name: "Congress",
    }),
  ).toHaveAttribute("aria-current", "true");
});

test("the chart counts every bill once, and says how many are loaded", async ({
  page,
}) => {
  await page.goto("/bills");
  await expect(bars(page)).toHaveText([
    /^\s*Introduced\s+8\s*$/,
    /^\s*In committee\s+62\s*$/,
    /^\s*Passed the House\s+3\s*$/,
    /^\s*Passed the Senate\s+1\s*$/,
    /^\s*Passed the House and the Senate\s+0\s*$/,
    /^\s*Sent to the president\s+0\s*$/,
    /^\s*Became law\s+4\s*$/,
    /^\s*Failed a House vote\s+2\s*$/,
    /^\s*Failed a Senate vote\s+1\s*$/,
    /^\s*Agreed to\s+1\s*$/,
    /^\s*No stage determined\s+2\s*$/,
    /^\s*No actions recorded\s+2\s*$/,
  ]);
  // Each arrow is placed against its own row, also in a row without bills, which is no link.
  const arrows = await bars(page).evaluateAll((items) =>
    items
      .filter((item) => item.classList.contains("on"))
      .map((item) => {
        const row = item.querySelector(".row");
        if (!row) return null;
        const offset = Number.parseFloat(getComputedStyle(row, "::after").left);
        const isPlacedOnRow = getComputedStyle(row).position === "relative";
        const from = isPlacedOnRow ? row : item;
        return Math.round(from.getBoundingClientRect().left + offset);
      }),
  );
  expect(arrows).toHaveLength(5);
  expect(new Set(arrows).size).toBe(1);

  // The chart leaves out the one bill whose detail is not loaded.
  expect(await chartTotal(page)).toBe(86);
  const loading =
    "This site has loaded the details of 86 of the 87 bills and resolutions in the 119th Congress so far, and 1 is still waiting to be loaded.";
  await expect(page.getByText(loading)).toBeVisible();

  // With a type, the chart and the sentence both cover that type.
  await page.goto("/bills?type=hr");
  await expect(
    page.getByText("72 House bills in the 119th Congress."),
  ).toBeVisible();
  expect(await chartTotal(page)).toBe(71);
  await expect(
    page.getByText(
      "This site has loaded the details of 71 of the 72 House bills in the 119th Congress so far, and 1 is still waiting to be loaded.",
    ),
  ).toBeVisible();

  await page
    .getByRole("link", { name: "1 is still waiting to be loaded" })
    .click();
  await expect(page).toHaveURL(
    "/bills?congress=119&stage=not-loaded&type=hr#list",
  );
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("H.R. 647");
  await expect(chosen(page, "Stage")).toHaveText("Waiting to be loaded");

  // Every resolution is loaded, so there is nothing to say.
  await page.goto("/bills?type=hres");
  await expect(bars(page)).toHaveCount(5);
  await expect(page.getByText("waiting to be loaded.")).toHaveCount(0);
});

test("a bar filters the list, and keeps the type and the other bars", async ({
  page,
}) => {
  await page.goto("/bills?type=hr&page=2");
  await page.getByRole("link", { name: /^Passed the House/ }).click();
  await expect(page).toHaveURL(
    "/bills?congress=119&stage=passed-house&type=hr#list",
  );
  await expect(rows(page).getByRole("link")).toHaveText([
    "H.R. 90103",
    "H.R. 139",
  ]);
  await expect(
    page.getByText(
      "2 House bills in the 119th Congress listed as “Passed the House”.",
    ),
  ).toBeVisible();
  expect(await chartTotal(page)).toBe(71);
  await expect(bars(page).locator("[aria-current=true]")).toHaveText(
    /Passed the House/,
  );
  await expect(chosen(page, "Stage")).toHaveText("Passed the House");
  await expect(chosen(page, "Type")).toHaveText("House bills (H.R.)");

  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(rows(page)).toHaveCount(50);
});

test("the form filters without scripts, and starts again at page 1", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/bills?congress=119&page=2");
  await page.getByRole("combobox", { name: "Type" }).selectOption("hres");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(
    "/bills?congress=119&stage=&type=hres&party=#list",
  );
  await expect(rows(page)).toHaveCount(7);

  await page
    .getByRole("combobox", { name: "Stage" })
    .selectOption({ label: "No stage determined" });
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(rows(page).getByRole("link")).toHaveText([
    "H.Res. 9007",
    "H.Res. 9002",
  ]);
  await context.close();
});

test("a link to every bill that became law shows its filter in the form", async ({
  page,
}) => {
  await page.goto("/bills");
  await expect(
    page.getByRole("option", { name: "Became law, including over a veto" }),
  ).toHaveCount(0);
  await page.goto("/bills?stage=became-law");
  await expect(rows(page).getByRole("link")).toHaveText([
    "H.R. 90104",
    "S. 90104",
    "S. 90107",
    "H.R. 1",
  ]);
  await expect(chosen(page, "Stage")).toHaveText(
    "Became law, including over a veto",
  );
});

test("the pages of a filtered list lead to each other", async ({ page }) => {
  await page.goto("/bills?stage=in-committee");
  const pages = page.getByRole("navigation", { name: "Pages" });
  await expect(pages).toContainText("Page 1 of 2");
  await expect(pages.locator("[rel=prev]")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(50);
  const first = await rows(page).getByRole("link").allTextContents();

  await pages.locator("[rel=next]").click();
  await expect(page).toHaveURL(
    "/bills?congress=119&stage=in-committee&page=2#list",
  );
  await expect(pages).toContainText("Page 2 of 2");
  await expect(pages.locator("[rel=next]")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(12);
  const second = await rows(page).getByRole("link").allTextContents();
  expect(new Set([...first, ...second]).size).toBe(62);

  await pages.locator("[rel=prev]").click();
  await expect(pages).toContainText("Page 1 of 2");
});

test("a page past the end says so and leads to page 1 of the same list", async ({
  page,
}) => {
  const response = await page.goto("/bills?type=hr&page=9999");
  expect(response?.status()).toBe(200);
  await expect(rows(page)).toHaveCount(0);
  await expect(
    page.getByText("This list has no page 9,999. Its last page is page 2."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Go to page 1" }).click();
  await expect(page).toHaveURL("/bills?congress=119&type=hr#list");
  await expect(rows(page)).toHaveCount(50);
});

test("a filter that matches nothing says so", async ({ page }) => {
  await page.goto("/bills?stage=vetoed&type=s");
  await expect(rows(page)).toHaveCount(0);
  await expect(
    page.getByText(
      "This site has no Senate bills in the 119th Congress listed as “Vetoed”.",
    ),
  ).toBeVisible();
  await expect(chosen(page, "Stage")).toHaveText("Vetoed");
  await expect(page.getByRole("navigation", { name: "Pages" })).toHaveCount(0);
});

for (const query of [
  "stage=nonsense",
  "type=nonsense",
  "stage=",
  "type=",
  "party=",
  "party=X",
  "stage=%00",
  "page=99999999999999999999",
  "page=0",
  "page=",
  "congress=120",
  "congress=7",
]) {
  test(`?${query} shows the whole list of the 119th from page 1`, async ({
    page,
  }) => {
    const response = await page.goto(`/bills?${query}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "119th Congress",
    );
    await expect(
      page.getByText("87 bills and resolutions in the 119th Congress."),
    ).toBeVisible();
    await expect(rows(page).first()).toContainText("S. 90101");
    await expect(chosen(page, "Stage")).toHaveText("All stages");
    await expect(chosen(page, "Type")).toHaveText("All types");
  });
}

for (const query of ["", "?page=2", "?type=hres"]) {
  test(`/bills${query} fits a screen 320 pixels wide`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`/bills${query}`);
    // The first page has the title with a word far wider than the screen.
    await expect(page.getByText("testdatatestdata")).toHaveCount(
      query === "" ? 1 : 0,
    );
    const overflow = await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    });
    expect(overflow).toBe(0);
  });
}

test("the page's headings follow its sections", async ({ page }) => {
  await page.goto("/bills");
  const headings = page.getByRole("main").locator("h1, h2, h3, h4");
  await expect(headings).toHaveText([
    "Bills and resolutions in the 119th Congress",
    "Bills and resolutions at each stage",
    "Bills and resolutions",
    "The most cosponsors",
    "H.R. 139",
    "Keep going",
    "Bills by topic",
    "Roll-call votes",
    "Nominations",
    "Sources",
  ]);
  await expect(page.getByRole("main").locator("h2")).toHaveCount(5);
});

const updateWaiting = (subject: string) =>
  `${subject} an update waiting, so ${/ have$/.test(subject) ? "their stage is as of their" : "its stage is as of its"} last full load.`;

// H.Res. 9003 is in committee and H.Res. 9004 had no actions. Both have an update waiting.
for (const [query, inChart, inList] of [
  [
    "",
    "2 of the bills and resolutions counted here have",
    "2 of the bills and resolutions counted here have",
  ],
  [
    "?type=hres",
    "2 of the House resolutions counted here have",
    "2 of the House resolutions counted here have",
  ],
  [
    "?stage=in-committee",
    "2 of the bills and resolutions counted here have",
    "1 of the bills and resolutions counted here has",
  ],
  [
    "?stage=no-actions",
    "2 of the bills and resolutions counted here have",
    "1 of the bills and resolutions counted here has",
  ],
  [
    "?type=hres&stage=no-actions",
    "2 of the House resolutions counted here have",
    "The House resolution counted here has",
  ],
  ["?stage=law", "2 of the bills and resolutions counted here have", null],
  ["?type=hr", null, null],
] as const) {
  test(`/bills${query} says how many stages wait for an update`, async ({
    page,
  }) => {
    await page.goto(`/bills${query}`);
    const all = page.getByText(/an update waiting, so /);
    const list = page.locator("#list").getByText(/an update waiting, so /);
    await expect(all).toHaveCount(Number(!!inChart) + Number(!!inList));
    await expect(list).toHaveCount(Number(!!inList));
    if (inChart)
      await expect(all.first()).toContainText(updateWaiting(inChart));
    if (inList) await expect(list).toHaveText(updateWaiting(inList));
  });
}

const windowQuery = "event=introduced&from=2026-11-16&to=2026-12-15";

test("a list limited to dates says so, and keeps them with the other filters", async ({
  page,
}) => {
  await page.goto(`/bills?congress=119&${windowQuery}`);
  const sentence =
    "This list is limited to bills and resolutions introduced from November 16 to December 15, 2026.";
  await expect(page.getByText(sentence)).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  await expect(
    page.getByText(
      "4 bills and resolutions in the 119th Congress within the dates of this list.",
    ),
  ).toBeVisible();
  // The chart has only the bills of these dates.
  expect(await chartTotal(page)).toBe(4);

  await page
    .getByRole("combobox", { name: "Type" })
    .selectOption({ label: "Senate bills (S.)" });
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(
    `/bills?congress=119&${windowQuery}&stage=&type=s&party=#list`,
  );
  await expect(rows(page).getByRole("link")).toHaveText([
    "S. 90101",
    "S. 90102",
  ]);

  await page.getByRole("link", { name: /^Introduced/ }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByText(sentence)).toBeVisible();

  await page.getByRole("link", { name: "Show all dates" }).click();
  await expect(page).toHaveURL(
    "/bills?congress=119&stage=introduced&type=s#list",
  );
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByText("This list is limited")).toHaveCount(0);
});

test("the pages of a list limited to dates keep the dates", async ({
  page,
}) => {
  const dates = "event=introduced&from=2025-02-01&to=2025-02-28";
  await page.goto(`/bills?${dates}`);
  await expect(rows(page)).toHaveCount(50);
  await page.locator("[rel=next]").click();
  await expect(page).toHaveURL(`/bills?congress=119&${dates}&page=2#list`);
  await expect(rows(page)).toHaveCount(11);
});

test("a list by action has a bill that has moved again since", async ({
  page,
}) => {
  // H.R. 90105 also had an action in December, which its row shows.
  await page.goto("/bills?event=moved&from=2026-10-17&to=2026-11-15");
  await expect(rows(page).getByRole("link")).toHaveText([
    "H.R. 90105",
    "H.R. 90106",
    "S. 90107",
    "S. 90106",
  ]);
  await expect(rows(page).first()).toContainText("December 9, 2026");
  await expect(page.locator("#list")).toContainText(
    "bills and resolutions that had an action from October 17 to November 15, 2026.",
  );
  await expect(page.locator("#list")).toContainText("1 bill is left out");
});

test("a list by a date that only loaded bills have says how many it leaves out", async ({
  page,
}) => {
  const address = "/bills?event=law&from=2026-11-16&to=2026-12-15";
  const list = page.locator("#list");
  const sentence =
    "1 bill is left out of this list, because its dates are not loaded yet.";
  await page.goto(address);
  await expect(rows(page)).toHaveCount(2);
  await expect(list).toContainText(sentence);

  // The bill is H.R. 647, which a list of Senate bills would never hold.
  await page.goto(`${address}&type=hr`);
  await expect(list).toContainText(sentence);
  await page.goto(`${address}&type=s`);
  await expect(rows(page)).toHaveCount(1);
  await expect(list).not.toContainText("left out");
});

for (const query of [
  "event=law&from=2026-02-30&to=2026-12-15",
  "event=nonsense&from=2026-11-16&to=2026-12-15",
  "from=2026-11-16&to=2026-12-15",
]) {
  test(`?${query} limits the list to no dates`, async ({ page }) => {
    const response = await page.goto(`/bills?${query}`);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByText("87 bills and resolutions in the 119th Congress."),
    ).toBeVisible();
  });
}
