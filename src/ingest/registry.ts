import { bills } from "./sources/bills";
import { heartbeat } from "./sources/heartbeat";
import { members } from "./sources/members";
import { nominations } from "./sources/nominations";
import { presidentialDocuments } from "./sources/presidential-documents";
import { supremeCourt } from "./sources/supreme-court";
import { treasury } from "./sources/treasury";
import { votes } from "./sources/votes";
import type { Source } from "./types";

/**
 * The sources `pnpm run ingest` runs, in this order. A source whose rows refer to members
 * goes after `members`. `supreme-court` sends four requests, so it goes before the sources that
 * can work until the deadline.
 */
export const sources: Source[] = [
  heartbeat,
  members,
  supremeCourt,
  bills,
  votes,
  presidentialDocuments,
  treasury,
  nominations,
];
