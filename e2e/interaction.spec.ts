import { expect, test } from "@playwright/test";

// What answers the pointer and the keys. Everything here also has a plain link or a table.

test("the whole row of a bill leads to it, and a second link in a row keeps its own page", async ({
  page,
}) => {
  await page.goto("/bills");
  const row = page
    .getByRole("list", { name: "Bills and resolutions" })
    .getByRole("listitem")
    .first();
  const href = await row.getByRole("link").getAttribute("href");
  const box = await row.boundingBox();
  await row.click({ position: { x: (box?.width ?? 0) - 5, y: 5 } });
  await expect(page).toHaveURL(href ?? "");

  await page.goto("/votes");
  const bill = page
    .getByRole("list", { name: "Votes" })
    .getByRole("link", { name: /^H\.R\. \d+$/ })
    .first();
  const billPage = await bill.getAttribute("href");
  await bill.click();
  await expect(page).toHaveURL(billPage ?? "");
});

for (const path of ["/votes/119/house/2/90002", "/votes/members"]) {
  test(`a party's letter on ${path} still shows the party's name to the pointer`, async ({
    page,
  }) => {
    await page.goto(path);
    const letters = page.locator(":is(li, tr):has(.cover) abbr[title]");
    expect(await letters.count()).toBeGreaterThan(0);
    await letters.first().scrollIntoViewIfNeeded();
    const isOnTop = await letters.first().evaluate((letter) => {
      const { x, y, width, height } = letter.getBoundingClientRect();
      return (
        document.elementFromPoint(x + width / 2, y + height / 2) === letter
      );
    });
    expect(isOnTop).toBe(true);
  });
}

test("a modifier key with an arrow is left to the browser while a chart has the focus", async ({
  page,
}) => {
  await page.goto("/president");
  const chart = page.getByRole("slider", {
    name: "Documents signed, by month",
  });
  await chart.focus();
  const before = await chart.getAttribute("aria-valuenow");
  const taken = await chart.evaluate((element) =>
    ["altKey", "ctrlKey", "metaKey"].filter((modifier) => {
      const event = new KeyboardEvent("keydown", {
        key: "ArrowLeft",
        cancelable: true,
        [modifier]: true,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  );
  expect(taken).toEqual([]);
  await expect(chart).toHaveAttribute("aria-valuenow", before ?? "");
});

for (const [path, name] of [
  ["/", "Bills with an action, by day"],
  ["/votes/parties", "Share of party-line votes, by month"],
  ["/president", "Documents signed, by month"],
  ["/money", "National debt, by date"],
] as const) {
  test(`the chart on ${path} shows its numbers to the pointer and the keys`, async ({
    page,
  }) => {
    await page.goto(path);
    const chart = page.getByRole("slider", { name });
    const shown = chart.locator(".tip:visible");
    await expect(shown).toHaveCount(0);

    await page.keyboard.press("Tab");
    await chart.focus();
    await expect(shown).toHaveCount(1);
    await page.keyboard.press("Home");
    const first = await chart
      .locator(".tip")
      .first()
      .locator("b")
      .textContent();
    await expect(shown.locator("b")).toHaveText(first ?? "");
    await expect(chart).toHaveAttribute(
      "aria-valuetext",
      new RegExp(`^${first}, `),
    );
    // The table has the same day or month.
    await expect(
      page.locator("details tbody th").filter({ hasText: first ?? "" }),
    ).toHaveCount(1);

    await chart.blur();
    await expect(shown).toHaveCount(0);
    await chart.hover();
    await expect(shown).toHaveCount(1);
  });
}

test("the last input used decides which point a chart shows, and Escape hides it", async ({
  page,
}) => {
  await page.goto("/president");
  const chart = page.getByRole("slider", {
    name: "Documents signed, by month",
  });
  const shown = chart.locator(".tip:visible");
  const firstTip = chart.locator(".tip").first();
  await chart.hover();
  await expect(shown).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(shown).toHaveCount(0);

  // The pointer still rests on the chart.
  await chart.focus();
  await page.keyboard.press("Home");
  await expect(shown).toHaveCount(1);
  await expect(firstTip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(shown).toHaveCount(0);

  const box = await chart.boundingBox();
  if (!box) throw new Error("no chart");
  await page.mouse.move(box.x + box.width - 3, box.y + 20);
  await expect(shown).toHaveCount(1);
  await expect(chart.locator(".tip").last()).toBeVisible();
});

test("a chart shows its numbers to the pointer without scripts", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/president");
  await page.locator(".tips").hover();
  await expect(page.locator(".tip:visible")).toHaveCount(1);
  await context.close();
});

test("nothing moves for a reader who asks for less motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const times = await page
    .locator("a, button, .lifts, .lights")
    .evaluateAll((all) =>
      all.map((element) => getComputedStyle(element).transitionDuration),
    );
  expect(new Set(times)).toEqual(new Set(["0s"]));
});

test("a filter in force is named, and its link takes off only that one", async ({
  page,
}) => {
  await page.goto("/bills?type=hr&stage=in-committee");
  const inForce = page.getByRole("list", { name: "Filters in force" });
  await expect(inForce.getByRole("link")).toHaveText([
    /Stage: In committee/,
    /Type: House bills/,
  ]);
  await inForce.getByRole("link", { name: /Stage/ }).click();
  await expect(page).toHaveURL("/bills?congress=119&type=hr#list");
});
