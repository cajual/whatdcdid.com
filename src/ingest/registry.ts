import { bills } from "./sources/bills";
import { heartbeat } from "./sources/heartbeat";
import { members } from "./sources/members";
import { nominations } from "./sources/nominations";
import { presidentialDocuments } from "./sources/presidential-documents";
import { treasury } from "./sources/treasury";
import { votes } from "./sources/votes";
import type { Source } from "./types";

/**
 * The sources `pnpm run ingest` runs, in this order. A source whose rows refer to members
 * goes after `members`.
 */
export const sources: Source[] = [
  heartbeat,
  members,
  bills,
  votes,
  presidentialDocuments,
  treasury,
  nominations,
];
