import { expect, test } from "@playwright/test";

for (const path of [
  "/nowhere",
  "/bills/119/hr/99999",
  "/bills/119/hr/0",
  "/votes/119/house/2/99999",
  "/votes/119/house/3/90001",
  "/votes/119/x/2/90001",
  "/members/Z999999",
  "/members/A-1",
  "/bills/nope",
  "/votes/nope",
  "/topics/nope",
]) {
  test(`${path} gets the site's own page for a missing address`, async ({
    page,
  }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
    await expect(page).toHaveTitle("Page not found | What DC Did");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Page not found",
    );
    const main = page.getByRole("main");
    await expect(main).toContainText("This site has no page at this address.");
    const links = await main
      .getByRole("link")
      .evaluateAll((all) => all.map((link) => link.getAttribute("href")));
    expect(links).toEqual(["/", "/bills", "/members"]);

    await expect(page.getByRole("banner")).toBeVisible();
    // The page belongs to no part of the site, whatever its address starts with.
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link").first()).toBeVisible();
    await expect(nav.locator("[aria-current]")).toHaveCount(0);
    // It shows no data, so it says nothing about when the data was updated.
    await expect(page.getByRole("contentinfo")).toHaveCount(0);
    await expect(page.getByText("Astro")).toHaveCount(0);
  });
}
