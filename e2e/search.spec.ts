import { expect, type Page, test } from "@playwright/test";
import { pagePaths, sidewaysScroll } from "./pages";

// The home page has a second form at its foot.
const form = (page: Page) => page.getByRole("banner").getByRole("search");

const field = (page: Page) =>
  form(page).getByRole("searchbox", {
    name: "Search bills, members, and topics",
  });

const headings = (page: Page) =>
  page.getByRole("main").getByRole("heading", { level: 2 });

const titled = (page: Page) =>
  page
    .getByRole("list", { name: "Bills and resolutions with a matching title" })
    .getByRole("listitem");

const members = (page: Page) =>
  page.getByRole("list", { name: "Members" }).getByRole("listitem");

const searchable =
  "You can search the bills and resolutions of the 119th Congress by number or title, and the members this site has loaded, from any Congress it covers, by name. You can also search for a topic, such as “Taxes”.";

test("every page has the field in its header", async ({ page }) => {
  for (const path of [...pagePaths, "/nowhere"]) {
    await page.goto(path);
    await expect(form(page), path).toHaveCount(1);
    await expect(
      page.getByRole("banner").getByRole("searchbox"),
      path,
    ).toHaveAttribute("maxlength", "100");
  }
});

test("a search from the header works without scripts and shows only the bill the number names", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await field(page).fill("H.R. 1");
  await form(page).getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL("/search?q=H.R.+1");
  await expect(page).toHaveTitle("Search results for “H.R. 1” | What DC Did");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Search results for “H.R. 1”",
  );
  await expect(field(page)).toHaveValue("H.R. 1");
  await expect(headings(page)).toHaveText([
    "Bill or resolution with this number (1)",
    "Sources",
  ]);
  await expect(
    page
      .getByRole("list", { name: "Bill or resolution with this number" })
      .getByRole("link"),
  ).toHaveAttribute("href", "/bills/119/hr/1");
  await expect(
    page.getByRole("main").locator('a[href^="/bills/"], a[href^="/members/"]'),
  ).toHaveCount(1);
  await expect(page.getByRole("main")).not.toContainText("matched");
  await context.close();
});

test("titles match on every word, 20 are shown, and the page says how many there are", async ({
  page,
}) => {
  // H.R. 90001 to 90061 are made up and have these words in their titles.
  await page.goto("/search?q=DATA+test");
  const heading = await headings(page).first().textContent();
  const total = Number(/\((\d+)\)/.exec(heading ?? "")?.[1]);
  expect(total).toBeGreaterThanOrEqual(61);
  await expect(titled(page)).toHaveCount(20);
  await expect(
    page.getByText(`This page shows the first 20 of ${total}.`),
  ).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Pages" })).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText(searchable);
  await expect(page.getByRole("contentinfo")).toContainText("Congress.gov");
});

test("a member is found by last and first name, and looks as in the members list", async ({
  page,
}) => {
  await page.goto("/search?q=arrington+jodey");
  await expect(headings(page)).toHaveText([
    "Members with a matching name (1)",
    "Sources",
  ]);
  await expect(members(page)).toHaveText(
    /^\s*Jodey C\. Arrington\s+Representative, Republican, Texas, 19th district\s*$/,
  );
  await expect(members(page).getByRole("link")).toHaveAttribute(
    "href",
    "/members/A000375",
  );
});

test("a member who left is marked, and one who was only listed is not found", async ({
  page,
}) => {
  await page.goto("/search?q=former");
  await expect(members(page)).toHaveText(/Test Former[\s\S]+No longer serving/);
  await page.goto("/search?q=listed,");
  await expect(members(page)).toHaveCount(0);
});

test("a topic is found by an everyday word, and comes before everything else", async ({
  page,
}) => {
  const topics = page
    .getByRole("list", { name: "Topics" })
    .getByRole("listitem");
  for (const q of ["school", "Schools"]) {
    await page.goto(`/search?q=${q}`);
    await expect(headings(page).first(), q).toHaveText("Topics (1)");
    await expect(topics, q).toHaveText("Schools and education");
  }
  await page.goto("/search?q=tax");
  await expect(topics).toHaveText("Taxes");
  await topics.getByRole("link").click();
  await expect(page).toHaveURL("/topics/taxes?congress=119");
  await page.goto("/search?q=zebra");
  await expect(topics).toHaveCount(0);
});

test("a search that matches nothing says so and what can be searched", async ({
  page,
}) => {
  for (const q of ["hr 999999", "zebra zebra", "%", "\\", "a\0zebra"]) {
    const response = await page.goto(`/search?q=${encodeURIComponent(q)}`);
    expect(response?.status(), q).toBe(200);
    const main = page.getByRole("main");
    await expect(main, q).toContainText("Nothing matched this search.");
    await expect(main, q).toContainText(searchable);
  }
});

test("a query of more than 8 words says that only the first 8 were used", async ({
  page,
}) => {
  const sentence = page.getByText("This search used only the first 8 words.");
  await page.goto("/search?q=a+test+a+test+a+test+a+test+zebra");
  await expect(sentence).toBeVisible();
  await expect(titled(page)).toHaveCount(20);
  await page.goto("/search?q=a+test+a+test+a+test+a+test");
  await expect(sentence).toHaveCount(0);
});

test("without a query the page says what can be searched, and shows no data", async ({
  page,
}) => {
  for (const path of ["/search", "/search?q=", "/search?q=+%00%E2%80%8B"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page, path).toHaveTitle("Search | What DC Did");
    await expect(page.getByRole("heading", { level: 1 }), path).toHaveText(
      "Search",
    );
    await expect(page.getByRole("main"), path).toHaveText(
      new RegExp(`^\\s*Search\\s*${searchable}\\s*$`),
    );
    await expect(page.getByRole("contentinfo"), path).toHaveCount(0);
  }
});

test("a query is shown as text and never as markup", async ({ page }) => {
  const q = `"><b id="x">&amp;</b>`;
  await page.goto(`/search?q=${encodeURIComponent(q)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    `Search results for “${q}”`,
  );
  await expect(field(page)).toHaveValue(q);
  await expect(page.locator("#x")).toHaveCount(0);
});

test("only search pages ask search engines to leave them out", async ({
  page,
}) => {
  const robots = page.locator('meta[name="robots"]');
  for (const path of pagePaths) {
    await page.goto(path);
    if (path.startsWith("/search")) {
      await expect(robots, path).toHaveAttribute("content", "noindex");
    } else {
      await expect(robots, path).toHaveCount(0);
    }
  }
});

test("a search keeps the Congress in the address", async ({ page }) => {
  await page.goto("/members?congress=119");
  await field(page).fill("hern");
  await field(page).press("Enter");
  await expect(page).toHaveURL("/search?congress=119&q=hern");
  await expect(members(page)).toHaveCount(1);
});

/** The edges of the name, the navigation, the field with its button, and the theme button. */
async function headerBoxes(page: Page) {
  const boxes = [];
  for (const part of [
    page.locator("header .name"),
    page.getByRole("navigation", { name: "Main" }),
    form(page),
    page.getByRole("button", { name: /^Switch to / }),
  ]) {
    const box = await part.boundingBox();
    if (!box) throw new Error("A part of the header is missing");
    boxes.push({
      ...box,
      right: box.x + box.width,
      bottom: box.y + box.height,
    });
  }
  const [name, nav, search, theme] = boxes;
  if (!name || !nav || !search || !theme) throw new Error("Unreachable");
  return { name, nav, search, theme };
}

/** How much wider the inside of the field is than its placeholder, in pixels. */
function spareWidth(page: Page): Promise<number> {
  return field(page).evaluate((element) => {
    const input = element as HTMLInputElement;
    const style = getComputedStyle(input);
    const context = document.createElement("canvas").getContext("2d");
    if (!context) throw new Error("No canvas");
    context.font = style.font;
    return (
      input.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight) -
      context.measureText(input.placeholder).width
    );
  });
}

for (const width of [1200, 1280, 1919, 1920, 2200, 2560]) {
  test(`at ${width} pixels the field is on one row between the links and the theme button`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const { name, nav, search, theme } = await headerBoxes(page);
    expect(nav.x).toBeGreaterThan(name.right);
    expect(search.x).toBeGreaterThan(nav.right);
    expect(theme.x).toBeGreaterThan(search.right);
    expect(theme.y).toBeLessThan(search.bottom);
    expect(search.y).toBeLessThan(name.bottom);
    // The links stay on one line too.
    expect(nav.height).toBeLessThan(name.height * 2);
    expect(await spareWidth(page)).toBeGreaterThan(0);
  });
}

for (const width of [320, 390, 820, 1130, 1199]) {
  test(`at ${width} pixels the field has the full width below the links`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const { name, nav, search, theme } = await headerBoxes(page);
    expect(search.y).toBeGreaterThanOrEqual(nav.bottom);
    expect(search.y).toBeGreaterThanOrEqual(theme.bottom);
    expect(theme.y).toBeLessThan(name.bottom);
    expect(search.x).toBe(name.x);
    expect(Math.round(search.right)).toBe(Math.round(theme.right));
    // The narrowest phones cut the end of the placeholder off.
    if (width > 320) expect(await spareWidth(page)).toBeGreaterThan(0);
  });
}

test("a long word in the query does not widen the page", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`/search?q=${"w".repeat(100)}`);
  expect(await sidewaysScroll(page)).toBe(0);
});
