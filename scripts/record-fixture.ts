// Records one Congress.gov API response as a test fixture, unedited.
// Usage: npm run fixture -- "/bill/119/hr/1?limit=5" bill.119.hr.1.json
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
      'Usage: npm run fixture -- "/api/path?query" file-name.json',
    );
  }
  if (!apiKey) {
    throw new Error("CONGRESS_API_KEY is not set. Put it in .env.");
  }

  const url = new URL(apiRoot + apiPath);
  url.searchParams.set("format", "json");
  const response = await fetch(url, { headers: { "X-Api-Key": apiKey } });
  const body = await response.text();
  if (body.includes(apiKey)) {
    throw new Error("The response contains the API key. Nothing was written.");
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
