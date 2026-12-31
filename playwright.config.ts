import { defineConfig } from "@playwright/test";
import { e2eNow } from "./e2e/fixtures";
import { e2ePort } from "./e2e/ports";

const databaseUrl = process.env.E2E_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    "E2E_DATABASE_URL is not set. Copy its line from .env.example to .env and run the tests with `pnpm run e2e`.",
  );
}

const host = "127.0.0.1";
const port = e2ePort(0);
const baseURL = `http://${host}:${port}`;

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  forbidOnly: Boolean(process.env.CI),
  // The report is written to playwright-report/ and never opened by itself.
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    browserName: "chromium",
    baseURL,
    colorScheme: "light",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm run build && pnpm start",
    // Playwright starts the server before it runs globalSetup, so this page must not need
    // the database.
    url: `${baseURL}/healthz`,
    // A server that is already running may be an old build or use another database.
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: databaseUrl,
      E2E_NOW: e2eNow,
      HOST: host,
      PORT: String(port),
    },
  },
});
