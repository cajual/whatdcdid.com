import { expect, type Page, test } from "@playwright/test";
import { dataUpdatedAt } from "./fixtures";
import { storeThemeChoice } from "./pages";

const figures = (page: Page) =>
  page.getByRole("list", { name: "Figures" }).getByRole("listitem");

const actions = (page: Page) =>
  page.getByRole("list", { name: "Latest actions" }).getByRole("listitem");

test("the home page names the Congress and says when the data was last updated", async ({
  page,
}) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("What DC Did");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "What the 119th Congress did",
  );
  // Only one covered Congress has started, so there is nothing to choose between.
  await expect(
    page.getByRole("navigation", { name: "Choose a Congress" }),
  ).toHaveCount(0);

  const updated = page.getByText("Data last updated");
  await expect(updated).toHaveText(
    "Data last updated December 15, 2026 at 11:30 AM UTC",
  );
  await expect(updated.locator("time")).toHaveAttribute(
    "datetime",
    dataUpdatedAt.toISOString(),
  );
});

test("a Congress that the site does not have shows the current one", async ({
  page,
}) => {
  for (const value of ["120", "118", "nonsense", ""]) {
    await page.goto(`/?congress=${value}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "What the 119th Congress did",
    );
  }
});

test("each figure equals the total of the list its link opens", async ({
  page,
}) => {
  await page.goto("/");
  await expect(figures(page)).toHaveText([
    /^\s*73\s+Bills and resolutions\s*$/,
    /^\s*1\s+Became law, including over a veto\s*$/,
    /^\s*2\s+Passed the House\s*$/,
    /^\s*0\s+Passed the Senate\s*$/,
  ]);
  const links = await figures(page)
    .getByRole("link")
    .evaluateAll((all) =>
      all.map((link) => ({
        href: (link as HTMLAnchorElement).href,
        count: link.querySelector(".count")?.textContent,
      })),
    );
  for (const { href, count } of links) {
    await page.goto(href);
    const total = page.locator("#list p").first();
    // The list says it in words when it is empty.
    await expect(total, href).toHaveText(
      count === "0"
        ? /^\s*This site has no bills or resolutions in the 119th Congress listed as/
        : new RegExp(
            `^\\s*${count} (bill or resolution|bills and resolutions) in the 119th Congress`,
          ),
    );
  }
});

test("the figures say which bills they leave out", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main).toContainText(
    "This site has loaded the details of 72 of the 73 bills and resolutions in the 119th Congress so far, and 1 is still waiting to be loaded, so “Bills and resolutions” is the only figure that counts it.",
  );
  await expect(main).toContainText(
    "2 of the bills and resolutions counted here have an update waiting, so their stage is as of their last full load.",
  );
});

test("the latest actions come newest first, as recorded, with a link to each bill", async ({
  page,
}) => {
  await page.goto("/");
  await expect(actions(page)).toHaveCount(30);
  const labels = await actions(page).getByRole("link").allTextContents();
  expect(labels.slice(0, 12)).toEqual([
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
  const days = await actions(page)
    .locator("time")
    .evaluateAll((all) => all.map((time) => time.getAttribute("datetime")));
  expect(days).toEqual(days.toSorted().reverse());

  // The list's action, which is newer than the bill's details.
  await expect(actions(page).nth(4)).toHaveText(
    /^\s*H\.Res\. 9003\s+April 2, 2025\s+A third resolution that exists only in the test data\.\s+On agreeing to the resolution Agreed to by voice vote\.\s*$/,
  );
  await expect(actions(page).nth(9)).toContainText(
    "Congress.gov recorded no text for this action",
  );
  await expect(page.getByRole("main")).not.toContainText(/null|undefined/);

  await actions(page)
    .getByRole("link", { name: "H.R. 1", exact: true })
    .click();
  await expect(page).toHaveURL("/bills/119/hr/1");
});

test("the home page is not wider than a phone's screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  const overflow = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(overflow).toBe(0);
});

test("the theme button switches the theme, and the choice survives a reload", async ({
  page,
}) => {
  await page.goto("/");
  const root = page.locator("html");
  await expect(root).toHaveCSS("color-scheme", "light");

  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(root).toHaveAttribute("data-theme", "dark");

  await page.reload();
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("button", { name: "Switch to light theme" }),
  ).toBeVisible();
});

test("the page has one main heading, its landmarks, and a language", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  const landmarks = ["banner", "navigation", "main", "contentinfo"] as const;
  for (const landmark of landmarks) {
    await expect(page.getByRole(landmark)).toHaveCount(1);
  }
});

test("the first Tab shows a link that skips to the main content", async ({
  page,
}) => {
  await page.goto("/");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).not.toBeInViewport();

  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await expect(skip).toHaveCSS("outline-style", "solid");

  const main = page.getByRole("main");
  await page.keyboard.press("Enter");
  await expect(main).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(main.getByRole("link").first()).toBeFocused();
});

test("every link in the navigation leads to a page", async ({ page }) => {
  await page.goto("/");
  const links = page.getByRole("navigation").getByRole("link");
  await expect(links.first()).toBeVisible();
  for (const link of await links.all()) {
    const href = await link.evaluate((a: HTMLAnchorElement) => a.href);
    expect((await page.request.get(href)).status(), href).toBe(200);
  }
});

test("the navigation marks the page being shown", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("navigation").getByRole("link", { name: "Home" }),
  ).toHaveAttribute("aria-current", "page");
});

const palettes = {
  light: { background: "rgb(245, 244, 239)", text: "rgb(23, 24, 26)" },
  dark: { background: "rgb(20, 21, 23)", text: "rgb(243, 241, 234)" },
};

/** WCAG 2 contrast between two colours as getComputedStyle gives them, such as "rgb(23, 24, 26)". */
function contrast(first: string, second: string): number {
  const luminance = (color: string) => {
    const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color)?.slice(1);
    if (!channels) throw new Error(`Not an opaque rgb() colour: ${color}`);
    const [red = 0, green = 0, blue = 0] = channels.map((channel) => {
      const value = Number(channel) / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [darker = 0, lighter = 0] = [luminance(first), luminance(second)].sort(
    (a, b) => a - b,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

/** The colours the page resolves. The home page does not use every token, so the test adds a mark for each. */
function resolvedColors(page: Page) {
  return page.evaluate(() => {
    const colorOf = (element: Element) => getComputedStyle(element).color;
    const find = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) throw new Error(`Nothing matches ${selector}`);
      return element;
    };
    const mark = (token: string) => {
      const element = document.createElement("span");
      element.style.color = `var(${token})`;
      find("main").append(element);
      return colorOf(element);
    };
    return {
      background: getComputedStyle(document.body).backgroundColor,
      surface: mark("--surface"),
      chip: mark("--surface2"),
      header: getComputedStyle(find("header")).backgroundColor,
      name: colorOf(find(".name")),
      brand: colorOf(find(".name span")),
      text: {
        heading: colorOf(find("h1")),
        body: colorOf(find("main")),
        muted: colorOf(find("footer p")),
        law: mark("--law"),
        half: mark("--half"),
      },
      parties: {
        democratic: mark("--dem"),
        republican: mark("--rep"),
        other: mark("--ind"),
      },
    };
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`text and party marks meet AA contrast in the ${theme} theme`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.goto("/");
    const { background, surface, chip, header, name, brand, text, parties } =
      await resolvedColors(page);
    expect(background).toBe(palettes[theme].background);
    expect(text.body).toBe(palettes[theme].text);
    // A missing token would leave its element with the text colour, which passes on contrast.
    const { heading, ...others } = text;
    expect(heading).toBe(text.body);
    const distinct = [
      ...Object.values(others),
      ...Object.values(parties),
      background,
      surface,
    ];
    expect(new Set(distinct).size).toBe(distinct.length);

    // What each colour may be used for. docs/wiki/page-frame.md says why the brand, green, and
    // amber are not on every background.
    const pairs = [
      ["name", name, "header", header],
      ["brand", brand, "header", header],
      ["brand", brand, "card", surface],
      ["body", text.body, "chip", chip],
      ["muted", text.muted, "chip", chip],
      ...Object.entries({ ...text, ...parties }).flatMap(([what, color]) => [
        [what, color, "page", background],
        [what, color, "card", surface],
      ]),
    ] as [string, string, string, string][];
    for (const [what, color, where, behind] of pairs) {
      const ratio = contrast(color, behind);
      test.info().annotations.push({
        type: `${theme} ${what} on the ${where}`,
        description: `${color} ${ratio.toFixed(2)}`,
      });
      expect(ratio, `${what} ${color} on ${where}`).toBeGreaterThanOrEqual(4.5);
    }
  });
}
