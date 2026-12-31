import { defineMiddleware } from "astro:middleware";
// Imported here so that an invalid environment fails every request, including the health check.
import "./db/instance";
import { securityHeaders } from "./lib/security-headers";
import { handleRequest } from "./lib/unavailable";

export const onRequest = defineMiddleware(async (_context, next) => {
  const response = await handleRequest(next);
  // The development server puts styles and scripts of its own into the page.
  if (import.meta.env.DEV) return response;
  for (const [name, value] of Object.entries(securityHeaders)) {
    response.headers.set(name, value);
  }
  return response;
});
