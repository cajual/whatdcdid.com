import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { securityHeaders } from "../src/lib/security-headers";

// Every kind of page: H.R. 1 has a summary, H.R. 139 has cosponsors too, H.Res. 9005 has a
// note about members' details, and the members list draws the most party bars.
const paths = [
  "/",
  "/bills",
  "/bills/119/hr/1",
  "/bills/119/hr/139",
  "/bills/119/hres/9005",
  "/members",
  "/members/A000375",
  "/methodology",
  "/nowhere",
  "/bills/119/hr/0",
];

for (const theme of ["light", "dark"] as const) {
  test(`no page breaks its own policy in the ${theme} theme`, async ({
    page,
  }) => {
    const messages: string[] = [];
    page.on("console", (message) => messages.push(message.text()));
    page.on("pageerror", (error) => messages.push(error.message));
    await page.emulateMedia({ colorScheme: theme });
    for (const path of paths) {
      await page.goto(path);
      // Both scripts ran: the inline one, and the one that shows the button.
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(
        page.getByRole("button", { name: /^Switch to / }),
      ).toBeVisible();
    }
    // The browser reports the 404 of the last two addresses, which is what they are for.
    const unexpected = messages.filter(
      (text) => !text.includes("the server responded with a status of 404"),
    );
    expect(unexpected).toEqual([]);
  });
}

test("every page is sent with the policy, and needs nothing inline but the theme script", async ({
  request,
}) => {
  for (const path of paths) {
    const response = await request.get(path);
    const headers = response.headers();
    const html = await response.text();
    const inline = [
      ...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g),
    ].map(([, script = ""]) => script);
    expect(inline, path).toHaveLength(1);
    const hash = createHash("sha256")
      .update(inline[0] ?? "")
      .digest("base64");
    expect(headers["content-security-policy"], path).toBe(
      `default-src 'self'; script-src 'self' 'sha256-${hash}' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`,
    );
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(html, path).not.toMatch(/<style\b|\sstyle=|\son[a-z]+=/);
  }
});

test("the browser refuses a script and a style that the policy does not allow", async ({
  page,
}) => {
  const refused: string[] = [];
  page.on("console", (message) => refused.push(message.text()));
  await page.goto("/");
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "document.title = 'changed'";
    const style = document.createElement("style");
    style.textContent = "body { display: none }";
    document.body.append(script, style);
  });
  await expect(page).toHaveTitle("What DC Did");
  await expect(page.locator("body")).toBeVisible();
  expect(refused).toHaveLength(2);
});

test("the inline script sets the theme without the site's other scripts", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.route(/\/_astro\/.*\.js$/, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("a HEAD request gets the status and the headers of the page", async ({
  request,
}) => {
  for (const [path, status] of [
    ["/", 200],
    ["/nowhere", 404],
  ] as const) {
    const response = await request.head(path);
    expect(response.status(), path).toBe(status);
    expect(response.headers(), path).toMatchObject(securityHeaders);
  }
});
