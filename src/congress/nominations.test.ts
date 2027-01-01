import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  nominationActionsPage,
  nominationDetail,
  nominationListPage,
  nominationPath,
} from "./nominations";

// biome-ignore lint/suspicious/noExplicitAny: a recorded body, changed field by field.
function fixture(name: string): any {
  const file = new URL(
    `../../test/fixtures/congress/nomination${name}.json`,
    import.meta.url,
  );
  return JSON.parse(readFileSync(file, "utf8"));
}

const list = () => fixture("-list.119.one-second");

test("reads each listed nomination, civilian and military", () => {
  const { entries, count } = nominationListPage.parse(list());
  expect(count).toBe(7);
  const items = entries.map(({ item }) => item);
  expect(items).not.toContain(null);
  expect(items.find((item) => item?.citation === "PN1505-3")).toMatchObject({
    congress: 119,
    number: 1505,
    partNumber: 3,
    isMilitary: false,
    description: expect.stringContaining(" to be "),
    listUpdateDate: "2026-12-30T16:34:28Z",
  });
  expect(items.find((item) => item?.citation === "PN1506")).toMatchObject({
    partNumber: 0,
    isMilitary: true,
    description: null,
  });
});

test.each([
  ["receivedDate", "soon"],
  ["citation", "PN1"],
  ["nominationType", {}],
  ["nominationType", { isCivilian: true, isMilitary: true }],
])("leaves out an entry whose %s cannot be read", (field, value) => {
  const body = list();
  body.nominations[0][field] = value;
  const { entries } = nominationListPage.parse(body);
  expect(entries[0]?.item).toBeNull();
  expect(entries.filter(({ item }) => item !== null)).toHaveLength(6);
});

test("keeps an empty field and a malformed one apart", () => {
  const body = list();
  body.nominations[0].organization = "";
  body.nominations[1].organization = 5;
  const { entries } = nominationListPage.parse(body);
  expect(entries[0]?.item?.organization).toBeNull();
  expect(entries[1]?.item).not.toBeNull();
  expect(entries[1]?.item?.organization).toBeUndefined();
});

test.each(["number", "partNumber", "updateDate", "congress"])(
  "rejects a list with an entry without a readable %s",
  (field) => {
    const body = list();
    body.nominations[3][field] = "?";
    expect(nominationListPage.safeParse(body).success).toBe(false);
  },
);

test("rejects a list that does not say how many it has", () => {
  expect(
    nominationListPage.safeParse({ nominations: [], pagination: {} }).success,
  ).toBe(false);
});

test("reads an absent latest action, one without words, and one that is malformed", () => {
  const body = list();
  const actionDate = "2026-12-20";
  body.nominations[0].latestAction = undefined;
  body.nominations[1].latestAction = { actionDate };
  body.nominations[2].latestAction = { text: "Without a day." };
  const { entries } = nominationListPage.parse(body);
  expect(entries[0]?.item?.latestAction).toBeNull();
  expect(entries[1]?.item?.latestAction).toEqual({ actionDate, text: null });
  expect(entries[2]?.item).not.toBeNull();
  expect(entries[2]?.item?.latestAction).toBeUndefined();
});

test("reads the detail of one person and of a list", () => {
  expect(nominationDetail.parse(fixture(".119.937-3"))).toEqual({
    congress: 119,
    number: 937,
    partNumber: 3,
    isList: false,
    actionCount: 13,
    updateDate: "2026-12-30T16:36:14Z",
    positions: [
      {
        ordinal: 1,
        positionTitle: "Assistant Secretary of Health and Human Services",
        organization: "Department of Health and Human Services",
        introText: null,
        nomineeCount: 1,
      },
    ],
  });
  expect(nominationDetail.parse(fixture(".119.1473"))).toMatchObject({
    isList: true,
    positions: [
      {
        positionTitle: null,
        introText: expect.stringContaining("Foreign Service"),
        nomineeCount: 139,
      },
    ],
  });
  expect(nominationDetail.parse(fixture(".119.937.stub")).positions).toEqual(
    [],
  );
});

test("rejects a detail whose number of actions cannot be read", () => {
  const body = fixture(".119.937-3");
  body.nomination.actions.count = "13";
  expect(nominationDetail.safeParse(body).success).toBe(false);
});

test("marks a malformed field of a post", () => {
  const body = fixture(".119.937-3");
  body.nomination.nominees[0].positionTitle = 7;
  const [position] = nominationDetail.parse(body).positions;
  expect(position?.positionTitle).toBeUndefined();
  expect(position?.nomineeCount).toBe(1);
});

test("rejects actions of which one cannot be read", () => {
  const body = fixture(".119.937-3.actions");
  expect(nominationActionsPage.parse(body)).toMatchObject({ count: 13 });
  body.actions[4].actionDate = null;
  expect(nominationActionsPage.safeParse(body).success).toBe(false);
});

test("names the part in the address only if there is one", () => {
  const nomination = { congress: 119, number: 937 };
  expect(nominationPath({ ...nomination, partNumber: 3 })).toBe(
    "/nomination/119/937-3",
  );
  expect(nominationPath({ ...nomination, partNumber: 0 })).toBe(
    "/nomination/119/937",
  );
});

test("reads an empty text of an action as none", () => {
  const body = list();
  const actionDate = "2026-12-20";
  body.nominations[0].latestAction = { actionDate, text: "" };
  expect(nominationListPage.parse(body).entries[0]?.item?.latestAction).toEqual(
    {
      actionDate,
      text: null,
    },
  );
  const actions = fixture(".119.937-3.actions");
  actions.actions[0].text = "";
  const [first] = nominationActionsPage.parse(actions).actions;
  expect(first).toMatchObject({ actionCode: "S05310", text: null });
});
