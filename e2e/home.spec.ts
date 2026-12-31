import { expect, type Page, test } from "@playwright/test";
import { dataUpdatedAt } from "./fixtures";

test("the home page shows the site's name and when the data was last updated", async ({
  page,
}) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "What DC Did",
  );

  const updated = page.getByText("Data last updated");
  await expect(updated).toHaveText(
    "Data last updated December 15, 2026 at 11:30 AM UTC",
  );
  await expect(updated.locator("time")).toHaveAttribute(
    "datetime",
    dataUpdatedAt.toISOString(),
  );
});

test("the theme button switches the theme, and the choice survives a reload", async ({
  page,
}) => {
  await page.goto("/");
  const root = page.locator("html");
  // The browser asks for a light theme, as playwright.config.ts tells it to.
  await expect(root).toHaveAttribute("data-theme", "light");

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

  // The home page has nothing to focus in its main content yet.
  const main = page.getByRole("main");
  await main.evaluate((element) => {
    const link = document.createElement("a");
    link.href = "/";
    link.textContent = "First link in the content";
    element.append(link);
  });
  await page.keyboard.press("Enter");
  await expect(main).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "First link in the content" }),
  ).toBeFocused();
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
  light: { background: "rgb(255, 255, 255)", text: "rgb(17, 17, 17)" },
  dark: { background: "rgb(20, 20, 20)", text: "rgb(242, 242, 242)" },
};

/** WCAG 2 contrast between two colours as getComputedStyle gives them, such as "rgb(17, 17, 17)". */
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

/** The colours the page resolves. The home page shows no party, so the test adds a mark for each. */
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
      text: {
        heading: colorOf(find("h1")),
        body: colorOf(find("main")),
        muted: colorOf(find("footer p")),
      },
      parties: {
        democratic: mark("--party-d"),
        republican: mark("--party-r"),
        other: mark("--party-other"),
      },
    };
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`text and party marks meet AA contrast in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/");
    const { background, text, parties } = await resolvedColors(page);
    expect(background).toBe(palettes[theme].background);
    expect(text.body).toBe(palettes[theme].text);
    // A missing token would leave its element with the text colour, which passes on contrast.
    const distinct = [text.body, text.muted, ...Object.values(parties)];
    expect(new Set(distinct).size).toBe(distinct.length);

    for (const [name, color] of Object.entries({ ...text, ...parties })) {
      const ratio = contrast(color, background);
      test.info().annotations.push({
        type: `${theme} ${name}`,
        description: `${color} ${ratio.toFixed(2)}`,
      });
      expect(ratio, `${name} ${color}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test(`without scripts the page follows the system's ${theme} theme`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      colorScheme: theme,
    });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      palettes[theme].background,
    );
    await context.close();
  });
}

test("a stored choice wins over the system's theme", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await page.reload();
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    palettes.dark.background,
  );
});
