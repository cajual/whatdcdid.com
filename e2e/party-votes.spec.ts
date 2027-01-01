import { expect, type Page, test } from "@playwright/test";
import { sidewaysScroll, storeThemeChoice } from "./pages";

// The seed's nine votes are all of December 2026. In each of the seven that count, the Democrats
// and the Republicans took opposite sides.

const filter = (page: Page, name: string, option: string) =>
  page
    .getByRole("navigation", { name, exact: true })
    .getByRole("link", { name: option, exact: true });

const rows = (page: Page) =>
  page.getByRole("table").locator("tbody").getByRole("row");

for (const width of [1280, 390]) {
  test.describe(`at ${width} pixels`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the list of votes leads to the parties, and a box leads back to its votes", async ({
      page,
    }) => {
      await page.goto("/votes?chamber=house");
      await page.getByRole("link", { name: "How the parties voted" }).click();
      await expect(page).toHaveURL("/votes/parties?congress=119&chamber=house");
      const main = page.getByRole("main");
      await expect(main).toContainText("3 of 3 votes (100%)");
      await expect(main).toContainText("2 more votes are left out.");
      await filter(page, "Chamber", "All").click();
      await expect(main).toContainText("4 of 4 votes (100%)");
      expect(await sidewaysScroll(page)).toBe(0);
      await page
        .getByRole("link", {
          name: "3 votes, 100% party-line: Vote to pass, December 2026",
        })
        .click();
      await expect(page.locator(".matching")).toHaveText(/^\s*3\s+votes\s*$/);
      await expect(page.getByRole("main")).toContainText(
        "Showing only votes from December 1 to 31, 2026.",
      );
    });

    test("the table of members is sorted by its heads", async ({ page }) => {
      await page.goto("/votes/parties?chamber=senate");
      await page.getByRole("link", { name: "How each member voted" }).click();
      await expect(rows(page)).toHaveCount(4);
      await expect(page.getByRole("contentinfo")).toContainText(
        "Sources: Congress.gov, Senate.gov",
      );
      await page.getByRole("link", { name: "Yes", exact: true }).click();
      await expect(page).toHaveURL(
        "/votes/members?congress=119&chamber=senate&sort=-yes",
      );
      await expect(
        page.getByRole("columnheader", { name: "Yes" }),
      ).toHaveAttribute("aria-sort", "descending");
      await expect(rows(page).first()).toContainText("Hern, Kevin");
      await expect(rows(page).last()).toContainText("Test Other");
      // Neither is a stored member.
      await expect(rows(page).last().getByRole("link")).toHaveCount(0);
      expect(await sidewaysScroll(page)).toBe(0);
      await rows(page).first().getByRole("link").click();
      await expect(page).toHaveURL("/members/H001082");
    });
  });
}

test("a kind that nothing counts for has one sentence", async ({ page }) => {
  await page.goto("/votes/parties");
  await filter(page, "Kind of vote", "Attendance call").click();
  await expect(page.getByRole("main")).toContainText(
    "The one vote that matches these filters is left out.",
  );
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("bad input shows the pages without it and never fails", async ({
  page,
}) => {
  for (const query of [
    "chamber=x&kind=x",
    "congress=7",
    "sort=x&page=0",
    "sort=%00",
  ]) {
    for (const path of ["/votes/parties", "/votes/members"]) {
      const response = await page.goto(`${path}?${query}`);
      expect(response?.status(), `${path} ${query}`).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        "in the 119th Congress",
      );
    }
  }
  await page.goto("/votes/members?page=9");
  await expect(page.getByRole("main")).toContainText(
    "This list has no page 9. Its last page is page 1.",
  );
});

for (const theme of ["light", "dark"] as const) {
  test(`the numbers can be read on every shade in the ${theme} theme`, async ({
    page,
  }) => {
    await storeThemeChoice(page, theme);
    await page.goto("/votes/parties");
    const contrasts = await page
      .getByRole("list", { name: "Shades" })
      .getByRole("listitem")
      .evaluateAll((all) => {
        const context = document.createElement("canvas").getContext("2d");
        // A canvas gives the bytes of any colour the browser can read, also of a mix.
        const luminance = (color: string) => {
          if (!context) throw new Error("no canvas");
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          const [r = 0, g = 0, b = 0] = [
            ...context.getImageData(0, 0, 1, 1).data,
          ].map((byte) => {
            const part = byte / 255;
            return part <= 0.04045
              ? part / 12.92
              : ((part + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        return all.map((item) => {
          const { color, backgroundColor } = getComputedStyle(item);
          const [dark = 0, light = 0] = [
            luminance(color),
            luminance(backgroundColor),
          ].toSorted((a, b) => a - b);
          return (light + 0.05) / (dark + 0.05);
        });
      });
    expect(contrasts).toHaveLength(5);
    expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(4.5);
  });
}
