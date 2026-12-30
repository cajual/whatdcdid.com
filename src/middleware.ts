import { defineMiddleware } from "astro:middleware";
// Imported here so that an invalid environment fails every request, including the health check.
import "./db/instance";
import { handleRequest } from "./lib/unavailable";

export const onRequest = defineMiddleware((_context, next) =>
  handleRequest(next),
);
