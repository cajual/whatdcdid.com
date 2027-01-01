import { expect, test } from "vitest";
import { EnvError, loadEnv, loadIngestEnv } from "./env";

test("returns the variables when all are valid", () => {
  expect(loadEnv({ DATABASE_URL: "postgres://u:p@localhost:5432/db" })).toEqual(
    { DATABASE_URL: "postgres://u:p@localhost:5432/db" },
  );
});

test("accepts the postgresql scheme, which Railway uses", () => {
  expect(
    loadEnv({ DATABASE_URL: "postgresql://u:p@h:5432/db" }).DATABASE_URL,
  ).toBe("postgresql://u:p@h:5432/db");
});

test("names the missing variable", () => {
  expect(() => loadEnv({})).toThrow(EnvError);
  expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
});

test("rejects a value that is not a postgres URL", () => {
  expect(() => loadEnv({ DATABASE_URL: "localhost" })).toThrow(/DATABASE_URL/);
});

test("rejects a postgres URL without the slashes", () => {
  expect(() => loadEnv({ DATABASE_URL: "postgres:user@host/db" })).toThrow(
    /DATABASE_URL/,
  );
});

test("ignores variables it does not know", () => {
  expect(
    loadEnv({ DATABASE_URL: "postgres://u:p@h/db", HOME: "/root" }),
  ).toEqual({ DATABASE_URL: "postgres://u:p@h/db" });
});

test("never includes a variable's value in the error", () => {
  expect(() => loadEnv({ DATABASE_URL: "secret-value" })).not.toThrow(
    /secret-value/,
  );
});

const databaseOnly = { DATABASE_URL: "postgres://u:p@h/db" };

test("the ingest environment adds the Congress.gov key", () => {
  const source = { ...databaseOnly, CONGRESS_API_KEY: "abc-123_X" };
  expect(loadIngestEnv(source)).toEqual({ ...source, EXPLAINERS: false });
});

test.each([
  ["missing", undefined],
  ["empty", ""],
  ["followed by a line break", "abc123\n"],
])("a Congress.gov key that is %s is rejected by name", (_case, key) => {
  const load = () => loadIngestEnv({ ...databaseOnly, CONGRESS_API_KEY: key });
  expect(load).toThrow(EnvError);
  expect(load).toThrow(/CONGRESS_API_KEY/);
  expect(load).not.toThrow(/abc123/);
});

test("the ingest environment still needs the database", () => {
  expect(() => loadIngestEnv({ CONGRESS_API_KEY: "abc123" })).toThrow(
    /DATABASE_URL/,
  );
});

test("the web environment does not need the Congress.gov key", () => {
  expect(loadEnv(databaseOnly)).toEqual(databaseOnly);
});

const ingestOnly = { ...databaseOnly, CONGRESS_API_KEY: "abc123" };

test.each([
  ["missing", undefined, undefined],
  ["empty", "", undefined],
  ["set", "sk-ant-api03_x", "sk-ant-api03_x"],
])("the Claude API key is optional: %s", (_case, key, expected) => {
  const env = loadIngestEnv({
    ...ingestOnly,
    EXPLAINERS: "on",
    ANTHROPIC_API_KEY: key,
  });
  expect(env).toMatchObject({ EXPLAINERS: true });
  expect(env.ANTHROPIC_API_KEY).toBe(expected);
});

test("a Claude API key with a line break is rejected by name", () => {
  const load = () =>
    loadIngestEnv({
      ...ingestOnly,
      EXPLAINERS: "on",
      ANTHROPIC_API_KEY: "sk-secret\n",
    });
  expect(load).toThrow(/ANTHROPIC_API_KEY/);
  expect(load).not.toThrow(/sk-secret/);
});

test.each([undefined, "", "off", "ON", "true", "1"])(
  "the Claude API key is not read while EXPLAINERS is %j",
  (value) => {
    // The shell can have a key for another tool, in whatever form.
    const env = loadIngestEnv({
      ...ingestOnly,
      EXPLAINERS: value,
      ANTHROPIC_API_KEY: "another tool's",
    });
    expect(env.EXPLAINERS).toBe(false);
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
  },
);
