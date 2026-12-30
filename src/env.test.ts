import { expect, test } from "vitest";
import { EnvError, loadEnv } from "./env";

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
