import { heartbeat } from "./sources/heartbeat";
import type { Source } from "./types";

/** The sources `npm run ingest` runs, in this order. */
export const sources: Source[] = [heartbeat];
