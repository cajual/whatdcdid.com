import type { APIRoute } from "astro";

// Reports only that the process is up, so it must not depend on the database.
export const GET: APIRoute = () =>
  new Response("ok", { headers: { "content-type": "text/plain" } });
