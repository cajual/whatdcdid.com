import { spawn } from "node:child_process";
import { expect, test } from "@playwright/test";
import { securityHeaders } from "../src/lib/security-headers";
import { e2ePort } from "./ports";

const port = e2ePort(1);
const address = `http://127.0.0.1:${port}`;

test("pages that read the database answer 503 when it is down", async ({
  request,
}) => {
  // A second copy of the built server, whose database address leads nowhere.
  const server = spawn("node", ["dist/server/entry.mjs"], {
    env: {
      ...process.env,
      DATABASE_URL: "postgres://nobody@127.0.0.1:1/nothing",
      HOST: "127.0.0.1",
      PORT: String(port),
    },
    stdio: "ignore",
  });
  try {
    await expect(async () => {
      expect((await request.get(`${address}/healthz`)).status()).toBe(200);
    }).toPass();
    for (const path of [
      "/",
      "/bills",
      "/bills/119/hr/1",
      "/topics",
      "/topics/taxes",
      "/members",
      "/members/A000371",
      "/search?q=tax",
      "/president",
      "/courts",
      "/money",
    ]) {
      const response = await request.get(address + path);
      expect(response.status(), path).toBe(503);
      expect(await response.text()).toContain("temporarily unavailable");
      expect(response.headers(), path).toMatchObject(securityHeaders);
    }
    // An unknown or malformed address is refused before any query, and so its page must not
    // need the database either.
    for (const path of [
      "/nowhere",
      "/bills/119/hr/0",
      "/topics/nothing",
      "/members/A-1",
    ]) {
      const response = await request.get(address + path);
      expect(response.status(), path).toBe(404);
      expect(await response.text(), path).toContain("Page not found");
      expect(response.headers(), path).toMatchObject(securityHeaders);
    }
    // These show no data, so readers can still open them.
    for (const path of ["/methodology", "/search", "/search?q=%00"]) {
      const response = await request.get(address + path);
      expect(response.status(), path).toBe(200);
    }
  } finally {
    server.kill();
  }
});
