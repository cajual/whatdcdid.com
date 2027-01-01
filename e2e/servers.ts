import { spawn } from "node:child_process";
import { expect, type Page } from "@playwright/test";
import { e2ePort } from "./ports";

/** Runs the test against another copy of the built server, with its own database and clock. */
export async function withServer(
  page: Page,
  offset: number,
  env: { DATABASE_URL: string; E2E_NOW: string },
  run: (address: string) => Promise<void>,
) {
  const port = e2ePort(offset);
  const address = `http://127.0.0.1:${port}`;
  const server = spawn("node", ["dist/server/entry.mjs"], {
    env: { ...process.env, ...env, HOST: "127.0.0.1", PORT: String(port) },
    stdio: "ignore",
  });
  try {
    await expect(async () => {
      expect((await page.request.get(`${address}/healthz`)).status()).toBe(200);
    }).toPass();
    await run(address);
  } finally {
    server.kill();
  }
}
