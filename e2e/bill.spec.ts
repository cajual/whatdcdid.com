import { expect, type Locator, type Page, test } from "@playwright/test";
import { sidewaysScroll, storeThemeChoice } from "./pages";

const recordedTwice =
  "Congress.gov often lists the same event more than once, and every entry is shown as recorded.";

function section(page: Page, name: string): Locator {
  return page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
}

const tracker = (page: Page) =>
  page.getByRole("list", { name: /^Progress of / });

test("H.R. 1 shows what happened, who sponsored it, and its history", async ({
  page,
}) => {
  const response = await page.goto("/bills/119/hr/1");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("H.R. 1, 119th Congress | What DC Did");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("H.R. 1");

  const main = page.getByRole("main");
  await expect(main.getByText("119th Congress", { exact: true })).toBeVisible();
  await expect(main.getByText("Became law", { exact: true })).toBeVisible();
  await expect(
    main.locator("p").filter({ hasText: "Title on Congress.gov" }),
  ).toHaveText(
    /^Title on Congress\.gov:\s+An act to provide for reconciliation pursuant to title II of H\. Con\. Res\. 14\.$/,
  );

  await expect(tracker(page).getByRole("listitem")).toHaveText([
    /Introduced/,
    /House/,
    /Senate/,
    /President/,
    /Law/,
  ]);
  await expect(tracker(page).locator("[aria-current=step]")).toHaveText(
    /^\s*Law\s+Latest step reached\s*$/,
  );

  const happened = section(page, "What happened");
  await expect(happened).toContainText("H.R. 1 became law.");
  await expect(happened).toContainText(
    "Latest action, as recorded by Congress.gov",
  );
  await expect(happened).toContainText("July 4, 2025");
  await expect(happened).toContainText("Became Public Law No: 119-21.");

  const sponsor = section(page, "Sponsor");
  await expect(
    sponsor.getByRole("link", { name: "Jodey C. Arrington", exact: true }),
  ).toHaveAttribute("href", "/members/A000375");
  await expect(sponsor).toContainText(
    "Representative, Republican, Texas, 19th district",
  );
  await expect(section(page, "Cosponsors")).toContainText(
    "Congress.gov lists no cosponsors for H.R. 1.",
  );

  const history = section(page, "History");
  await expect(history.getByText(recordedTwice)).toHaveCount(1);
  const entries = history.getByRole("listitem");
  await expect(entries).toHaveCount(59);
  for (const entry of [entries.nth(0), entries.nth(1)]) {
    await expect(entry).toContainText("July 4, 2025");
    await expect(entry).toContainText("Became Public Law No: 119-21.");
    await expect(entry).toContainText("Recorded by: Library of Congress");
  }
  await expect(history.getByText(/^Recorded by: ./)).toHaveCount(59);

  await expect(
    section(page, "Sources").getByRole("link", {
      name: "H.R. 1 on Congress.gov",
    }),
  ).toHaveAttribute(
    "href",
    "https://www.congress.gov/bill/119th-congress/house-bill/1",
  );
  await expect(page.getByRole("contentinfo")).toContainText(
    "Data last updated December 15, 2026 at 11:30 AM UTC",
  );
  await expect(page.getByRole("contentinfo")).toContainText(
    "Source: Congress.gov",
  );
});

const recordedPositions = "Votes in which each member's position was recorded.";

for (const width of [1280, 390]) {
  test(`at ${width} pixels a bill's page shows its roll-call votes before its history`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/bills/119/hr/90105");
    const votes = section(page, "Roll-call votes");
    await expect(votes).toContainText(
      `${recordedPositions} Any voice votes are in the history below.`,
    );
    const rows = votes.getByRole("listitem");
    await expect(rows).toHaveText([
      /^\s*December 9, 2026\s+House\s+On Agreeing to the Amendment\s+H\.Amdt\. 90001\s+Failed\s+Amendment\s+5 yes, 6 no\s*$/,
    ]);
    const headings = page.getByRole("main").getByRole("heading", { level: 2 });
    const names = await headings.allTextContents();
    expect(names.indexOf("History")).toBe(names.indexOf("Roll-call votes") + 1);
    // The only vote was in the House, whose votes come from Congress.gov.
    await expect(page.getByRole("contentinfo")).not.toContainText("Senate");
    expect(await sidewaysScroll(page)).toBe(0);
    await rows.getByRole("link").click();
    await expect(page).toHaveURL("/votes/119/house/2/90002");
  });
}

test("a bill with a Senate vote names both sources, and one without votes has no section", async ({
  page,
}) => {
  await page.goto("/bills/119/s/90103");
  await expect(section(page, "Roll-call votes")).toContainText(
    "The Vice President of the United States broke the tie, voting Yea.",
  );
  await expect(page.getByRole("contentinfo")).toContainText(
    "Sources: Congress.gov, Senate.gov",
  );
  await expect(section(page, "Roll-call votes")).toContainText(
    "The text under a Senate vote is the Senate's own title for it.",
  );
  await page.goto("/bills/119/hr/139");
  await expect(section(page, "Roll-call votes")).toHaveCount(0);
});

test("a long summary starts with its first paragraph and opens to the rest", async ({
  page,
}) => {
  await page.goto("/bills/119/hr/1");
  const summary = section(page, "What it does");
  await expect(summary).toContainText(
    "Summary by the Congressional Research Service",
  );
  await expect(summary).toContainText(
    "Version summarized: Public Law, July 4, 2025",
  );
  await expect(summary.getByText(/^This act reduces taxes/)).toBeVisible();
  const list = summary.locator("details ul").first();
  await expect(list).toBeHidden();
  await summary.getByText("Read the rest of the summary").click();
  await expect(list).toBeVisible();
});

test("H.R. 139 shows its cosponsors by party, and the one who withdrew apart", async ({
  page,
}) => {
  await page.goto("/bills/119/hr/139");
  await expect(page.locator(".title")).toHaveText(
    "Title on Congress.gov: Sunshine Protection Act of 2025",
  );
  await expect(tracker(page).locator("[aria-current=step]")).toContainText(
    "House",
  );
  await expect(section(page, "What happened")).toContainText(
    "The House passed H.R. 139.",
  );
  await expect(section(page, "What it does")).toContainText(
    "This bill makes daylight saving time the new, permanent standard time.",
  );

  const cosponsors = section(page, "Cosponsors");
  await expect(cosponsors).toContainText("5 cosponsors");
  await expect(cosponsors).toContainText(
    "1 member withdrew and is not counted.",
  );
  await expect(cosponsors).toContainText("3 Democrats");
  await expect(cosponsors).toContainText("2 Republicans");

  const newhouse = cosponsors
    .locator("details li")
    .filter({ hasText: "Dan Newhouse" });
  await expect(newhouse).toBeHidden();
  await cosponsors
    .getByText("Names of cosponsors, including 1 who withdrew")
    .click();
  await expect(newhouse).toBeVisible();
  await expect(newhouse).toContainText("Withdrew July 14, 2026");
  await expect(cosponsors.locator("details li")).toHaveCount(6);
  await expect(cosponsors.getByText(/^Withdrew /)).toHaveCount(1);
  await expect(
    cosponsors.getByRole("link", { name: "Darren Soto", exact: true }),
  ).toBeVisible();
  await expect(cosponsors.locator("details").getByRole("link")).toHaveCount(6);
  await cosponsors
    .getByRole("link", { name: "How cosponsors are counted" })
    .click();
  await expect(page).toHaveURL("/methodology#cosponsors");
});

for (const [role, bill, name, id] of [
  ["sponsor", "hr/1", "Jodey C. Arrington", "A000375"],
  ["cosponsor", "hr/139", "Darren Soto", "S001200"],
  // Has no party record.
  ["sponsor", "hres/9002", "Test Member", "X009002"],
  // Has no term, because only the member list is loaded.
  ["cosponsor", "hres/9005", "Listed, Test", "X009005"],
] as const) {
  test(`the ${role} of ${bill} leads to the page of ${name}`, async ({
    page,
  }) => {
    await page.goto(`/bills/119/${bill}`);
    if (role === "cosponsor")
      await page.getByText("Names of cosponsors").click();
    const link = section(page, role === "sponsor" ? "Sponsor" : "Cosponsors");
    const [response] = await Promise.all([
      page.waitForResponse((answer) => answer.url().endsWith(`/members/${id}`)),
      link.getByRole("link", { name, exact: true }).click(),
    ]);
    expect(response.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  });
}

test("a bill that was only listed says it is waiting and shows no record it lacks", async ({
  page,
}) => {
  const response = await page.goto("/bills/119/hr/647");
  expect(response?.status()).toBe(200);
  const main = page.getByRole("main");
  await expect(
    main.getByText("Waiting to be loaded", { exact: true }),
  ).toBeVisible();
  await expect(
    main.getByText(/^\s*An update to this bill from Congress\.gov is waiting/),
  ).toBeVisible();
  await expect(tracker(page)).toHaveCount(0);
  await expect(main.getByRole("heading", { level: 2 })).toHaveText([
    "What happened",
    "Sources",
  ]);
  await expect(section(page, "What happened")).toContainText(
    "Placed on the Union Calendar, Calendar No. 295.",
  );
  await expect(
    main.getByRole("link", { name: "H.R. 647 on Congress.gov" }),
  ).toHaveAttribute(
    "href",
    "https://www.congress.gov/bill/119th-congress/house-bill/647",
  );
});

test("a reserved number says only that no actions are recorded", async ({
  page,
}) => {
  await page.goto("/bills/119/hr/16");
  const main = page.getByRole("main");
  await expect(
    main.getByText("No actions recorded", { exact: true }),
  ).toBeVisible();
  await expect(tracker(page)).toHaveCount(0);
  await expect(section(page, "What happened")).toHaveCount(0);
  await expect(section(page, "History")).toHaveCount(0);
  await expect(main).not.toContainText("introduced");
});

test("a bill without a stage shows its latest action and no guess", async ({
  page,
}) => {
  await page.goto("/bills/119/hres/9002");
  await expect(
    page.getByText("No stage determined", { exact: true }),
  ).toBeVisible();
  await expect(tracker(page)).toHaveCount(0);
  const happened = section(page, "What happened");
  await expect(happened).toContainText("March 14, 2025");
  await expect(happened).toContainText(
    "An action that exists only in the test data.",
  );
  await expect(happened).not.toContainText("H.Res. 9002");
  await expect(section(page, "Sponsor").locator("p")).toHaveText(
    /^\s*Test Member Representative, Wyoming\s*$/,
  );
  await expect(section(page, "Cosponsors")).toContainText("0 cosponsors");
  // Every cosponsor withdrew, so there are no party bars, and no empty box in their place.
  await expect(section(page, "Cosponsors").locator(".card")).toHaveCount(0);
});

test("a summary comes out as sanitized markup", async ({ page }) => {
  await page.goto("/bills/119/hres/9002");
  await expect(page).toHaveTitle("H.Res. 9002, 119th Congress | What DC Did");
  const markup = await page
    .locator(".summary-text")
    .evaluate((element) => element.innerHTML.trim());
  expect(markup).toBe(
    "<p>A summary with a link in it.</p><ul><li>One item</li></ul>",
  );
});

test("a loaded bill with an update waiting does not present its stage as current", async ({
  page,
}) => {
  await page.goto("/bills/119/hres/9003");
  await expect(
    page.getByText(
      "Everything on this page except the title and the latest action, including the stage and the history, is from the last full load of the bill, and the latest action may be newer.",
    ),
  ).toBeVisible();
  await expect(page.locator(".status")).toHaveText(
    "119th Congress In committee as of the last full load",
  );
  await expect(tracker(page).locator("[aria-current=step]")).toHaveText(
    "Committee Latest step reached as of the last full load",
  );
  await expect(section(page, "What happened").locator("p")).toHaveText([
    "As of the last full load",
    "H.Res. 9003 is in committee.",
    "Latest action, as recorded by Congress.gov",
    /April 2, 2025\s*On agreeing to the resolution Agreed to by voice vote\./,
  ]);
  await expect(section(page, "What it does").locator(".note")).toContainText(
    "Summary by the Congressional Research Service, as of the last full load",
  );
  const cosponsors = section(page, "Cosponsors").locator("p");
  await expect(cosponsors.nth(0)).toHaveText("As of the last full load");
  await expect(cosponsors.nth(1)).toHaveText("1 cosponsor");
  const history = section(page, "History");
  await expect(history.locator("p").first()).toHaveText(
    "As of the last full load",
  );
  const entries = history.getByRole("listitem");
  await expect(entries).toHaveCount(1);
  await expect(entries).toContainText("March 13, 2025");
});

test("a reserved number used since its last load is not called introduced", async ({
  page,
}) => {
  await page.goto("/bills/119/hres/9004");
  const main = page.getByRole("main");
  await expect(page.locator(".status")).toHaveText(
    "119th Congress No actions recorded as of the last full load",
  );
  await expect(
    main.getByText(/^\s*An update to this bill from Congress\.gov is waiting/),
  ).toContainText("is from the last full load of the bill");
  await expect(tracker(page)).toHaveCount(0);
  await expect(section(page, "What happened").locator("p")).toHaveText([
    "Latest action, as recorded by Congress.gov",
    /April 3, 2025\s*A first action that exists only in the test data\./,
  ]);
  await expect(section(page, "Cosponsors").locator("p")).toHaveText(
    "Congress.gov listed no cosponsors for H.Res. 9004 as of the last full load.",
  );
  await expect(section(page, "History")).toHaveCount(0);
  await expect(main).not.toContainText(/introduced/i);
});

test("a bill with a latest action but no stored actions has no stage", async ({
  page,
}) => {
  await page.goto("/bills/119/hres/9007");
  await expect(page.locator(".status")).toHaveText(
    "119th Congress No stage determined",
  );
  await expect(tracker(page)).toHaveCount(0);
  await expect(section(page, "What happened").locator("p")).toHaveText([
    "Latest action, as recorded by Congress.gov",
    /March 15, 2025\s*A latest action that exists only in the test data\./,
  ]);
  await expect(section(page, "History")).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(
    /introduced|No actions recorded|last full load/i,
  );
});

test("a bill without an update waiting carries no such qualification", async ({
  page,
}) => {
  for (const path of ["hr/1", "hr/647"]) {
    await page.goto(`/bills/119/${path}`);
    await expect(page.getByRole("main")).not.toContainText(/last full load/i);
  }
});

test("a summary the page cannot show faithfully is named and linked instead", async ({
  page,
}) => {
  await page.goto("/bills/119/hres/9005");
  const summary = section(page, "What it does");
  await expect(summary.locator("p")).toHaveText([
    /Summary by the Congressional Research Service\s*Version summarized: Introduced in House, March 14, 2025/,
    "Congress.gov (opens in a new tab) has a summary of H.Res. 9005 in a form that this site does not show.",
  ]);
  await expect(
    summary.getByRole("link", { name: "Congress.gov" }),
  ).toHaveAttribute(
    "href",
    "https://www.congress.gov/bill/119th-congress/house-resolution/9005",
  );
  await expect(page.getByRole("main")).not.toContainText("Fiscal year");
});

test("a bill's page says which members named on it may be out of date", async ({
  page,
}) => {
  await page.goto("/bills/119/hres/9005");
  // "Listed, Test" was never loaded, and Test Senator has an update waiting.
  const cosponsors = section(page, "Cosponsors");
  await expect(cosponsors.locator("p.member-note")).toHaveText([
    "This site has not yet loaded the details of 1 member named here.",
    "The details of 1 member named here are from the last full load, because an update is waiting.",
  ]);
  // Nobody withdrew, so the party split has no note of its own.
  // The sponsor's details are current.
  await expect(section(page, "Sponsor").locator(".member-note")).toHaveCount(0);

  await page.goto("/bills/119/hr/139");
  await expect(page.locator(".member-note")).toHaveCount(0);
});

test("a summary without text gets no section", async ({ page }) => {
  await page.goto("/bills/119/hres/9001");
  await expect(section(page, "History")).toBeVisible();
  await expect(section(page, "What it does")).toHaveCount(0);
});

test("an action without text says so", async ({ page }) => {
  await page.goto("/bills/119/hres/9001");
  for (const name of ["What happened", "History"]) {
    await expect(section(page, name)).toContainText(
      "Congress.gov recorded no text for this action",
    );
  }
});

for (const path of [
  "/bills/119/xx/1",
  "/bills/119/HR/1",
  "/bills/119/hr/01",
  "/bills/119/hr/+1",
  "/bills/119/hr/-1",
  "/bills/0119/hr/1",
  "/bills/119/hr/0",
  "/bills/119/hr/abc",
  "/bills/119/hr/99999999999",
  "/bills/99999999999/hr/1",
  "/bills/7/hr/1",
  "/bills/119/hr/2",
  "/bills/120/hr/1",
]) {
  test(`${path} is not found`, async ({ request }) => {
    expect((await request.get(path)).status()).toBe(404);
  });
}

test("the address with a trailing slash shows the same page, without a redirect", async ({
  request,
}) => {
  // Astro's default for `trailingSlash`. This fails if the configuration changes it.
  const response = await request.get("/bills/119/hr/1/", { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain("<title>H.R. 1, 119th Congress");
});

const seededPaths = [
  "hr/1",
  "hr/139",
  "hr/16",
  "hr/647",
  "hres/214",
  "hres/9001",
  "hres/9002",
  "hres/9003",
  "hres/9004",
  "hres/9005",
  "hres/9007",
];

for (const theme of ["light", "dark"] as const) {
  test(`every seeded bill's page is well formed in the ${theme} theme`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.setViewportSize({ width: 320, height: 800 });
    for (const path of seededPaths) {
      await page.goto(`/bills/119/${path}`);
      await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
      await page.locator("details").evaluateAll((all) => {
        for (const details of all) details.setAttribute("open", "");
      });

      const levels = await page
        .locator("h1, h2, h3, h4, h5, h6")
        .evaluateAll((all) => all.map(({ tagName }) => Number(tagName[1])));
      expect(
        levels.filter((level) => level === 1),
        path,
      ).toHaveLength(1);
      expect(levels[0], path).toBe(1);
      for (const [index, level] of levels.entries()) {
        expect(level - (levels[index - 1] ?? 0), path).toBeLessThanOrEqual(1);
      }
      for (const link of await page.getByRole("link").all()) {
        await expect(link).toHaveAccessibleName(/\S/);
      }

      const text = await page.locator("body").innerText();
      expect(text, path).not.toMatch(/\b(null|undefined|NaN)\b/);
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow, path).toBe(0);
    }
  });
}
