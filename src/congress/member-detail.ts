/**
 * Whether a member's detail was ever loaded, and whether the member list has shown a change
 * since. The ingest fetches every detail that is not current, and the pages say so when they
 * show or leave out such a member. An attempt that failed leaves the dates as they were, so
 * `detailFailedAt` is not needed here.
 */
export type MemberDetailState = "not-loaded" | "update-waiting" | "current";

export function memberDetailState(member: {
  listUpdateDate: string;
  /** The list's date when the detail was last loaded. */
  detailSyncedUpdateDate: string | null;
}): MemberDetailState {
  if (member.detailSyncedUpdateDate === null) return "not-loaded";
  return member.detailSyncedUpdateDate === member.listUpdateDate
    ? "current"
    : "update-waiting";
}
