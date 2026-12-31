import { expect, test } from "@playwright/test";
import { pagePaths, sidewaysScroll, storeThemeChoice } from "./pages";

test("on a system set to dark, a first visit gets the light theme, with and without scripts", async ({
  browser,
}) => {
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({
      javaScriptEnabled,
      colorScheme: "dark",
    });
    const page = await context.newPage();
    for (const path of pagePaths) {
      await page.goto(path);
      await expect(page.locator("body"), path).toHaveCSS(
        "background-color",
        "rgb(245, 244, 239)",
      );
      await expect(page.locator("html"), path).toHaveCSS(
        "color-scheme",
        "light",
      );
    }
    await context.close();
  }
});

test("a stored dark theme is there before the page is painted", async ({
  page,
}) => {
  await storeThemeChoice(page, "dark");
  // Notes the theme when the body starts, which is before anything can be painted.
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      if (!document.body) return;
      observer.disconnect();
      Object.assign(window, {
        themeAtBody: document.documentElement.dataset.theme,
      });
    }).observe(document, { childList: true, subtree: true });
  });
  // The site's other scripts must have no part in it.
  await page.route(/\/_astro\/.*\.js$/, (route) => route.abort());
  await page.goto("/");
  expect(
    await page.evaluate(() => (window as { themeAtBody?: string }).themeAtBody),
  ).toBe("dark");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(20, 21, 23)",
  );
});

for (const { path, title, holds } of [
  {
    path: "/president",
    title: "President",
    holds: [
      "Executive orders",
      "Bills signed and vetoed",
      "Travel",
      "Meetings with foreign leaders",
    ],
  },
  {
    path: "/courts",
    title: "Courts",
    holds: [
      "Cases the Supreme Court agreed to hear",
      "Decisions, and how each justice voted",
      "Later, lower courts",
    ],
  },
  {
    path: "/agencies",
    title: "Agencies",
    holds: [
      "Each agency's head and deputy, and whether each post is confirmed, acting, or vacant",
      "What each agency does",
    ],
  },
]) {
  test(`${path} says that it is not built yet and what it will show`, async ({
    page,
  }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(`${title} | What DC Did`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    const main = page.getByRole("main");
    await expect(main).toContainText(
      "This part of the site is not built yet. It will show:",
    );
    await expect(main.getByRole("listitem")).toHaveText(holds);
    await expect(
      page.getByRole("navigation").getByRole("link", { name: title }),
    ).toHaveAttribute("aria-current", "page");
    // It shows no data, so it says nothing about when the data was updated.
    await expect(page.getByRole("contentinfo")).toHaveText("");
  });
}

for (const width of [320, 1280, 2560]) {
  test(`no page scrolls sideways at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of pagePaths) {
      await page.goto(path);
      expect(await sidewaysScroll(page), path).toBe(0);
    }
  });
}

test("type and page grow with the window", async ({ page }) => {
  for (const [width, size, column] of [
    [390, 16, 390],
    [2560, 23, 2300],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator("html")).toHaveCSS("font-size", `${size}px`);
    const box = await page.getByRole("main").boundingBox();
    expect(Math.round(box?.width ?? 0)).toBe(column);
  }
});

test("the header, the content, and the footer share their left and right edges", async ({
  page,
}) => {
  for (const width of [390, 1280, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const edges = await page
      .locator("header > *, main, footer > *")
      .evaluateAll((all) =>
        all.map((element) => {
          const { left, right } = element.getBoundingClientRect();
          const { paddingLeft, paddingRight } = getComputedStyle(element);
          return [
            left + Number.parseFloat(paddingLeft),
            right - Number.parseFloat(paddingRight),
          ];
        }),
      );
    expect(edges).toHaveLength(3);
    expect(edges[1]).toEqual(edges[0]);
    expect(edges[2]).toEqual(edges[0]);
  }
});

test("the heading font comes from the site itself, and nothing from elsewhere", async ({
  page,
  baseURL,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/");
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter(({ status }) => status === "loaded")
      .map(({ family, weight }) => `${family.replaceAll('"', "")} ${weight}`);
  });
  expect(loaded.toSorted()).toEqual([
    "Archivo Narrow 600",
    "Archivo Narrow 700",
  ]);
  const fonts = requests.filter((url) => url.endsWith(".woff2"));
  // Once each: a preload that did not match its use would fetch the file twice.
  expect(fonts.toSorted()).toEqual([
    `${baseURL}/fonts/ArchivoNarrow-Bold.woff2`,
    `${baseURL}/fonts/ArchivoNarrow-SemiBold.woff2`,
  ]);
  expect(requests.filter((url) => !url.startsWith(`${baseURL}/`))).toEqual([]);
  await expect(page.locator("h1")).toHaveCSS(
    "font-family",
    '"Archivo Narrow", "Arial Narrow", system-ui, sans-serif',
  );
});
