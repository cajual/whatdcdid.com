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
        "rgb(248, 244, 234)",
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
    await expect(page.getByRole("contentinfo")).toHaveCount(0);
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
    await page.goto("/bills/parties");
    await expect(page.locator("html")).toHaveCSS("font-size", `${size}px`);
    const box = await page.locator("main > .wrap").boundingBox();
    expect(Math.round(box?.width ?? 0)).toBe(column);
  }
});

test("type also grows with the text size set in the browser", async ({
  page,
}) => {
  const browser = await page.context().newCDPSession(page);
  await browser.send("Page.setFontSizes", { fontSizes: { standard: 24 } });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveCSS("font-size", "24px");
});

for (const theme of ["light", "dark"] as const) {
  test(`at 320 pixels the button stands beside the name in the ${theme} theme`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/");
    const name = await page.locator("header .name").boundingBox();
    const button = await page
      .getByRole("button", { name: /^Switch to / })
      .boundingBox();
    if (!name || !button) throw new Error("The name or the button is missing");
    expect(button.x).toBeGreaterThan(name.x + name.width);
    expect(button.y).toBeLessThan(name.y + name.height);
    expect(name.y).toBeLessThan(button.y + button.height);
  });
}

test("without scripts there is no theme button", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator("#theme-toggle")).toBeHidden();
  await context.close();
});

test("a link styled as a button lines up with a button", async ({ page }) => {
  await page.goto("/bills?stage=in-committee");
  /** The top and bottom of the element and of its text. */
  const edges = (name: string, role: "button" | "link") =>
    page.getByRole(role, { name }).evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return [element, range].flatMap((part) => {
        const { top, bottom } = part.getBoundingClientRect();
        return [Math.round(top), Math.round(bottom)];
      });
    });
  expect(await edges("Clear filters", "link")).toEqual(
    await edges("Apply filters", "button"),
  );
});

test("links in figures and charts are underlined without a hover", async ({
  page,
}) => {
  for (const [path, labels] of [
    ["/", "main .stat a"],
    ["/bills", ".stages a .label"],
  ] as const) {
    await page.goto(path);
    await expect(page.locator(labels).first()).toHaveCSS(
      "text-decoration-line",
      "underline",
    );
  }
});

test("no paragraph or list item on the methodology page is split between columns", async ({
  page,
}) => {
  for (const width of [1280, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/methodology");
    const split = await page
      .locator("section > div")
      .locator("p, ul, li")
      .evaluateAll((all) =>
        all
          .filter((element) => element.getClientRects().length > 1)
          .map((element) => element.textContent?.trim().slice(0, 60)),
      );
    expect(split).toEqual([]);
  }
});

test("the header, the content, and the footer share their left and right edges", async ({
  page,
}) => {
  for (const width of [390, 1280, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/bills/parties");
    const edges = await page
      .locator("header > *, main > .wrap, footer > *")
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
  const caching: (string | undefined)[] = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("response", (response) => {
    if (response.url().endsWith(".woff2"))
      caching.push(response.headers()["cache-control"]);
  });
  await page.goto("/");
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter(({ status }) => status === "loaded")
      .map(({ family, weight }) => `${family.replaceAll('"', "")} ${weight}`);
  });
  expect(loaded.toSorted()).toEqual([
    "Archivo 100 900",
    "Archivo Heading 100 900",
  ]);
  const fonts = requests.filter((url) => url.endsWith(".woff2"));
  // One file under both names, and once: a preload that did not match its use would fetch it twice.
  expect(fonts).toEqual([
    expect.stringMatching(/\/_astro\/Archivo-wdth-wght\.[\w-]+\.woff2$/),
  ]);
  // Named by their contents, so a browser keeps them and headings do not flash on each page.
  expect(caching).toEqual(["public, max-age=31536000, immutable"]);
  expect(requests.filter((url) => !url.startsWith(`${baseURL}/`))).toEqual([]);
  await expect(page.locator("h2").first()).toHaveCSS(
    "font-family",
    '"Archivo Heading", "Arial Narrow", Arial, sans-serif',
  );
});

test("a methodology section with one paragraph fills the width of its heading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/methodology");
  for (const [section, paragraph] of [
    ["#errors", "p"],
    ["#counts", "dl + p"],
  ]) {
    const heading = await page.locator(`${section} h2`).boundingBox();
    const box = await page.locator(`${section} ${paragraph}`).boundingBox();
    expect(box?.width, section).toBe(heading?.width);
  }
});

test("in forced colours only the current navigation link has a line under it", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/members");
  const lines = await page
    .getByRole("navigation")
    .getByRole("link")
    .evaluateAll((links) =>
      links.map((link) => [
        link.textContent?.trim(),
        getComputedStyle(link).borderBottomWidth,
      ]),
    );
  expect(
    lines.filter(([, width]) => width !== "0px").map(([label]) => label),
  ).toEqual(["Congress"]);
  // The line replaces padding of the same height, so the current link is no taller.
  const heights = await page
    .getByRole("banner")
    .getByRole("navigation")
    .getByRole("link")
    .evaluateAll((links) =>
      links.map((link) => link.getBoundingClientRect().height),
    );
  expect(new Set(heights).size).toBe(1);
});

test("the navigation marks the section of a page, and its line the station", async ({
  page,
}) => {
  for (const [path, section, station, mark] of [
    ["/topics", "Congress", "Topics", "page"],
    ["/topics/schools-and-education", "Congress", "Topics", "true"],
    ["/bills", "Congress", "Bills", "page"],
    ["/bills?congress=119&page=2", "Congress", "Bills", "page"],
    ["/bills/119/hr/1", "Congress", "Bills", "true"],
    ["/bills/parties", "Congress", "Bills by party", "page"],
    ["/votes?congress=119&page=2", "Congress", "Votes", "page"],
    ["/votes/parties", "Congress", "Party votes", "page"],
    ["/votes/members?congress=119&page=2", "Congress", "Member votes", "page"],
    ["/members", "Congress", "Members", "page"],
    ["/president", "President", "President", "page"],
    ["/nominations", "President", "Nominations", "page"],
    ["/courts", "Courts", "Supreme Court", "page"],
    ["/money", "Money", "Money", "page"],
  ] as const) {
    await page.goto(path);
    await expect(
      page.getByRole("navigation", { name: "Main" }).locator("[aria-current]"),
      path,
    ).toHaveText([section]);
    const here = page
      .getByRole("navigation", { name: `${section} line` })
      .locator("[aria-current]");
    await expect(here, path).toHaveText([`You are here ${station}`]);
    await expect(here, path).toHaveAttribute("aria-current", mark);
  }
  // Agencies is not in the header, and its pages have its line.
  await page.goto("/agencies");
  await expect(
    page
      .getByRole("navigation", { name: "Agencies line" })
      .locator("[aria-current]"),
  ).toHaveText(["You are here Agencies"]);
});

test("the line of Congress leads to each of its pages", async ({ page }) => {
  await page.goto("/bills");
  const links = page
    .getByRole("navigation", { name: "Congress line" })
    .getByRole("link");
  const hrefs = await links.evaluateAll((all) =>
    all.map((link) => link.getAttribute("href")),
  );
  expect(hrefs).toEqual([
    "/bills?congress=119",
    "/topics?congress=119",
    "/bills/parties?congress=119",
    "/votes",
    "/votes/parties",
    "/votes/members",
    "/members",
    "/nominations",
  ]);
  for (const href of hrefs)
    expect((await page.request.get(href ?? "")).status(), href ?? "").toBe(200);
});

test("a page with filters passes on those that the other page has", async ({
  page,
}) => {
  const line = page.getByRole("navigation", { name: "Congress line" });
  for (const [path, name, href] of [
    [
      "/votes?kind=passage&chamber=house",
      "Party votes",
      "/votes/parties?congress=119&chamber=house&kind=passage",
    ],
    [
      "/votes/parties?kind=passage&chamber=house",
      "Votes",
      "/votes?congress=119&chamber=house&kind=passage",
    ],
    [
      "/votes/parties?kind=passage&chamber=house",
      "Member votes",
      "/votes/members?congress=119&chamber=house",
    ],
    [
      "/votes/members?chamber=house",
      "Party votes",
      "/votes/parties?congress=119&chamber=house",
    ],
    ["/bills?type=hr", "Bills by party", "/bills/parties?congress=119&type=hr"],
    ["/bills/parties?type=hr", "Bills", "/bills?congress=119&type=hr"],
  ] as const) {
    await page.goto(path);
    await expect(
      line.getByRole("link", { name, exact: true }),
      path,
    ).toHaveAttribute("href", href);
  }
});

test("on a phone a long line opens at the current station, and its arrow goes at the end", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const line = page.getByRole("navigation", { name: "Congress line" });
  for (const [path, hasMore] of [
    ["/bills", true],
    ["/votes", true],
    ["/members", false],
  ] as const) {
    await page.goto(path);
    await expect(line.locator("[aria-current]"), path).toBeInViewport({
      ratio: 1,
    });
    const arrow = page.locator(".strip .cue");
    await expect(arrow, path).toBeVisible({ visible: hasMore });
  }
});

test("the arrow of a long line comes back when the window gets narrower", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/bills");
  const arrow = page.locator(".strip .cue");
  await expect(arrow).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(arrow).toBeVisible();
});

test("without scripts a long line can still be moved, and the arrow says so", async ({
  browser,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await page.goto("/members");
  await expect(page.locator(".strip .cue")).toBeVisible();
  const line = page.getByRole("navigation", { name: "Congress line" });
  await line.getByRole("link", { name: "Nominations" }).click();
  await expect(page).toHaveURL("/nominations?congress=119");
  await context.close();
});

test("on a phone no word of a page title is broken", async ({ page }) => {
  // The words that take more than one line, with a hyphen counting as a place to break.
  const broken = () =>
    page.locator("h1").evaluate((title) => {
      const text = title.firstChild as Text;
      return [...text.data.matchAll(/[^\s-]+/g)]
        .filter(({ 0: word, index }) => {
          const range = document.createRange();
          range.setStart(text, index);
          range.setEnd(text, index + word.length);
          const tops = [...range.getClientRects()].map(({ top }) => top);
          return new Set(tops).size > 1;
        })
        .map(([word]) => word);
    });
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of [
      "/topics/science-technology-and-communications",
      "/topics/transportation-and-public-works",
      "/methodology",
    ]) {
      await page.goto(path);
      expect(await broken(), `${path} at ${width}`).toEqual([]);
    }
    // The longest word in a question the House or the Senate has voted on. The seed has no such vote.
    await page.locator("h1").evaluate((title) => {
      title.textContent =
        "Passage, Objections of the President To The Contrary Notwithstanding";
    });
    expect(await broken(), `a vote at ${width}`).toEqual([]);
  }
});

test("on a phone everything in the header and on the line is at least 44 pixels high", async ({
  page,
}) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/votes");
    const heights = await page
      .locator("header :is(a, button, input:not([type=hidden])), .strip a")
      .evaluateAll((all) =>
        all.map((each) => each.getBoundingClientRect().height),
      );
    expect(heights.length).toBeGreaterThan(15);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  }
});

// WebKit does not place anything against a table row, so a link that covers one would cover the
// whole table there. The tests have only Chromium, which does not show it.
test("no link covers a table row", async ({ page }) => {
  for (const path of pagePaths) {
    await page.goto(path);
    const displays = await page.locator(".cover").evaluateAll((links) =>
      links.map((link) => {
        let box: Element | null = link;
        while (box && getComputedStyle(box).position === "static")
          box = box.parentElement;
        return box ? getComputedStyle(box).display : "the page";
      }),
    );
    for (const display of new Set(displays))
      expect(
        ["block", "flex", "grid", "list-item", "table-cell"],
        path,
      ).toContain(display);
  }
});

test("every page below a section leads back to it, and every page leads on", async ({
  page,
}) => {
  for (const path of pagePaths) {
    // The home page ends with its own cards, under "New here?".
    if (/^\/($|\?)/.test(path)) continue;
    await page.goto(path);
    // The lists of bills, of votes, and of members, the page of a vote, the page on money, the
    // president's page, the nominations, and the courts page end with the next stops of their lines.
    const name =
      /^\/(bills|votes|votes\/119\/.*|money|president|nominations|courts|members)($|\?)/.test(
        path,
      )
        ? "Keep going"
        : "Keep exploring";
    const next = page.getByRole("navigation", { name, exact: true });
    const links = await next
      .getByRole("link")
      .evaluateAll((all) => all.map((link) => link.getAttribute("href") ?? ""));
    expect(links.length, path).toBeGreaterThanOrEqual(2);
    expect(links.length, path).toBeLessThanOrEqual(4);
    expect(new Set(links).size, path).toBe(links.length);
    // The other term of the Court is another page at the same path.
    const pageOf = (address: string) => {
      const { pathname, search } = new URL(address, "http://site.test");
      return pathname === "/courts" ? pathname + search : pathname;
    };
    expect(links.map(pageOf), path).not.toContain(pageOf(path));
  }
  for (const [path, trail] of [
    ["/bills/119/hr/1", ["Congress", "Bills", "H.R. 1"]],
    ["/bills/parties", ["Congress", "Bills", "By party"]],
    ["/votes/members", ["Congress", "Votes", "How each member voted"]],
    ["/members", ["Congress", "Members"]],
    ["/methodology", ["Home", "How this works"]],
  ] as const) {
    await page.goto(path);
    const steps = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(steps.getByRole("listitem"), path).toHaveText([...trail]);
    await expect(steps.locator("[aria-current=page]")).toHaveText(
      trail.at(-1) ?? "",
    );
    // The section keeps the Congress that the reader is looking at.
    await expect(steps.getByRole("link").first(), path).toHaveAttribute(
      "href",
      trail[0] === "Congress" ? "/bills?congress=119" : "/",
    );
  }
});
