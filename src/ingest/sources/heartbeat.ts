import type { Source } from "../types";

/** Fetches and writes nothing. Its run records show that the scheduled command is running. */
export const heartbeat: Source = {
  id: "heartbeat",
  run: async () => ({}),
};
