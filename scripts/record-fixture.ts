// Records one Congress.gov API response as a test fixture, unedited.
// Usage: pnpm run fixture -- "/bill/119/hr/1?limit=5" bill.119.hr.1.json
// The key comes from CONGRESS_API_KEY and is sent in a header, never in the URL.
import { writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

const apiRoot = "https://api.congress.gov/v3";
const fixtureDir = "test/fixtures/congress";

async function main(): Promise<void> {
  const [apiPath, fileName] = process.argv.slice(2);
  const apiKey = process.env["CONGRESS_API_KEY"];
  if (
    !apiPath?.startsWith("/") ||
    !fileName ||
    basename(fileName) !== fileName
  ) {
    throw new Error(
      'Usage: pnpm run fixture -- "/api/path?query" file-name.json',
    );
  }
  if (!apiKey) {
    throw new Error("CONGRESS_API_KEY is not set. Put it in .env.");
  }

  const url = new URL(apiRoot + apiPath);
  if (url.searchParams.has("api_key")) {
    throw new Error(
      "Leave api_key out of the path. The key is sent in a header.",
    );
  }
  url.searchParams.set("format", "json");
  // A redirect is an error, so the key is never sent on to another host.
  const response = await fetch(url, {
    headers: { "X-Api-Key": apiKey },
    redirect: "error",
  });
  const body = await response.text();
  if (body.includes(apiKey)) {
    throw new Error("The response contains the API key. Nothing was written.");
  }

  // An error body is only worth keeping on purpose, and never over a good fixture.
  if (!response.ok && !fileName.startsWith("error.")) {
    throw new Error(
      `The API answered ${response.status}. Nothing was written. To record an error body, give a file name that starts with "error."`,
    );
  }

  await writeFile(join(fixtureDir, fileName), body);
  const remaining = response.headers.get("x-ratelimit-remaining") ?? "unknown";
  console.log(
    `${response.status} ${url.pathname}${url.search} -> ${fileName} (${remaining} requests left this hour)`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
