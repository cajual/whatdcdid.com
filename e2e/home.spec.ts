import { expect, test } from "@playwright/test";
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
