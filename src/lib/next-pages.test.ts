import { expect, test } from "vitest";
import { allOf } from "./congress-param";
import {
  afterBill,
  afterBills,
  afterCourts,
  afterMember,
  afterMoney,
  afterNominations,
  afterVote,
  pageLinks,
  pageLinksWithoutCongress,
} from "./next-pages";
import { topics } from "./topics";

const bill = { congress: 119, type: "hr", number: 1 } as const;
const [topic] = topics;

const namesAndAddresses = (links: { label: string; href: string }[]) =>
  links.map(({ label, href }) => [label, href]);

test("a bill leads to its votes, its sponsor, its topic, and all bills", () => {
  const sponsor = { bioguideId: "A000375", name: "Jodey C. Arrington" };
  expect(
    namesAndAddresses(afterBill({ bill, sponsor, topic, votes: 2 })),
  ).toEqual([
    ["Votes on H.R. 1", "/votes?congress=119&bill=119-hr-1"],
    ["Jodey C. Arrington", "/members/A000375"],
    [topic?.label, `/topics/${topic?.slug}?congress=119`],
    ["All bills", "/bills?congress=119"],
  ]);
});

test("a bill without votes, a sponsor, or a topic still leads on", () => {
  expect(
    afterBill({ bill, sponsor: null, topic: null, votes: 0 }).map(
      ({ label }) => label,
    ),
  ).toEqual(["All bills", "Bills by topic", "Roll-call votes"]);
});

test("the list of bills keeps its Congress, and promises no list that may be empty", () => {
  const in119th = new Date("2026-12-15T12:00:00Z");
  const in120th = new Date("2027-01-10T12:00:00Z");
  const hrefs = (...args: Parameters<typeof afterBills>) =>
    afterBills(...args).map(({ href }) => href);
  const of119th = [
    "/topics?congress=119",
    "/votes?congress=119",
    "/nominations?congress=119",
  ];
  const ofTheirOwn = ["/topics", "/votes", "/nominations"];
  expect(hrefs(allOf(119), in120th)).toEqual(of119th);
  expect(hrefs({ ...allOf(119), bills: 120, named: false }, in120th)).toEqual(
    of119th,
  );
  // The newest Congress can have bills and no votes yet.
  expect(hrefs(allOf(120), in120th)).toEqual(ofTheirOwn);
  expect(hrefs(allOf(119), in119th)).toEqual(ofTheirOwn);
});

test("the Supreme Court leads to its other term, to nominations, and to the next section", () => {
  expect(namesAndAddresses(afterCourts(allOf(119), 2026, 2026, true))).toEqual([
    ["October Term 2025", "/courts?term=2025"],
    [
      "Nominations to the courts",
      "/nominations?congress=119&organization=The+Judiciary",
    ],
    ["Money", "/money"],
  ]);
  expect(afterCourts(allOf(119), 2025, 2026, true)[0]).toMatchObject({
    label: "October Term 2026",
    href: "/courts",
    line: "The Supreme Court's opinions and arguments of the current term.",
  });
});

test("without a nomination of a judge the Supreme Court leads to all nominations", () => {
  expect(afterCourts(allOf(120), 2026, 2026, false)[1]).toMatchObject({
    label: "Nominations",
    href: "/nominations?congress=120",
    line: "The president's nominations, by outcome and by organization.",
  });
});

test("a vote leads to its bill or its chamber's members, to its day, and to nominations", () => {
  const vote = {
    congress: 119,
    votedOn: "2026-12-01",
    chamber: "senate",
  } as const;
  const day = [
    "Votes on the same day",
    "/votes?congress=119&from=2026-12-01&to=2026-12-01",
  ];
  const nominations = ["Nominations", "/nominations?congress=119"];
  expect(namesAndAddresses(afterVote({ ...vote, bill }, allOf(119)))).toEqual([
    ["H.R. 1", "/bills/119/hr/1"],
    day,
    nominations,
  ]);
  expect(
    namesAndAddresses(afterVote({ ...vote, bill: null }, allOf(119))),
  ).toEqual([
    ["How each member voted", "/votes/members?congress=119&chamber=senate"],
    day,
    nominations,
  ]);
});

test("a vote never leads to the nominations of a Congress without any, or of a later one", () => {
  const nominationsAfter = (congress: number, newest: number) =>
    afterVote(
      { congress, votedOn: "2027-01-06", chamber: "house", bill: null },
      { ...allOf(120), named: false, nominations: newest },
    ).at(-1)?.href;
  expect(nominationsAfter(120, 119)).toBe("/nominations?congress=119");
  expect(nominationsAfter(120, 120)).toBe("/nominations?congress=120");
  expect(nominationsAfter(119, 120)).toBe("/nominations?congress=119");
});

test("a member leads to their votes and to the others from their state", () => {
  const member = {
    bioguideId: "A000375",
    name: "Jodey C. Arrington",
    congress: 119,
  };
  expect(
    namesAndAddresses(afterMember({ ...member, stateCode: "TX", votes: 3 })),
  ).toEqual([
    ["Votes of Jodey C. Arrington", "/votes?congress=119&member=A000375"],
    ["Members from Texas", "/members?congress=119&state=TX#list"],
    ["How each member voted", "/votes/members?congress=119"],
    ["Members of Congress", "/members?congress=119"],
  ]);
  expect(
    afterMember({ ...member, stateCode: null, votes: 0 }).map(
      ({ label }) => label,
    ),
  ).toEqual([
    "How each member voted",
    "Members of Congress",
    "Roll-call votes",
  ]);
});

test("the nominations lead to the president, the agencies, and the Senate's votes on them", () => {
  expect(namesAndAddresses(afterNominations(allOf(118), true))).toEqual([
    ["President", "/president"],
    ["Agencies", "/agencies"],
    [
      "Senate votes on nominations",
      "/votes?congress=118&chamber=senate&kind=nomination",
    ],
  ]);
  // A new Congress can have votes of the House before the Senate votes on a nomination.
  expect(namesAndAddresses(afterNominations(allOf(120), false)).at(-1)).toEqual(
    ["Roll-call votes", "/votes?congress=120"],
  );
});

test("the card of the page on money has its address", () => {
  expect(pageLinks(119).money).toMatchObject({
    label: "Money",
    href: "/money",
  });
});

test("the page on money leads to the bills on the budget, every bill, and the next part of the home page", () => {
  expect(namesAndAddresses(afterMoney(allOf(119)))).toEqual([
    ["Budget and the economy", "/topics/budget-and-the-economy?congress=119"],
    ["All bills", "/bills?congress=119"],
    ["Who is in Congress", "/#who"],
  ]);
});

test("each page is linked in the Congress that is shown for its kind of record", () => {
  const links = pageLinks({ ...allOf(120), topics: 119, votes: 119 });
  expect(
    [links.bills, links.topics, links.memberVotes, links.members].map(
      ({ href }) => href,
    ),
  ).toEqual([
    "/bills?congress=120",
    "/topics?congress=119",
    "/votes/members?congress=119",
    "/members?congress=120",
  ]);
});

test("without a Congress, the addresses leave the choice to the page", () => {
  for (const { href } of Object.values(pageLinksWithoutCongress())) {
    expect(href).toMatch(/^\/[a-z/]+$/);
  }
});
