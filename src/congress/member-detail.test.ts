import { expect, test } from "vitest";
import { memberDetailState } from "./member-detail";

test.each([
  [null, "not-loaded"],
  ["2026-12-01T00:00:00Z", "update-waiting"],
  // Any difference counts, so that a date the list takes back is not missed.
  ["2026-12-03T00:00:00Z", "update-waiting"],
  ["2026-12-02T00:00:00Z", "current"],
])("a detail last fetched for the list's date %s is %s", (synced, expected) => {
  expect(
    memberDetailState({
      listUpdateDate: "2026-12-02T00:00:00Z",
      detailSyncedUpdateDate: synced,
    }),
  ).toBe(expected);
});
