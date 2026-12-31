import { createHash } from "node:crypto";
import { themeBootScript } from "./theme";

// Why each is set, and why here, is in docs/wiki/security-headers.md.

// The hash is of the script the layout renders, taken when the server starts, so the two
// cannot come apart.
const themeScriptHash = createHash("sha256")
  .update(themeBootScript())
  .digest("base64");

export const securityHeaders = {
  "content-security-policy": [
    "default-src 'self'",
    // Cloudflare Web Analytics: Cloudflare adds its script to each page and the script
    // reports to cloudflareinsights.com. These are the two hosts Cloudflare documents.
    `script-src 'self' 'sha256-${themeScriptHash}' https://static.cloudflareinsights.com`,
    "connect-src 'self' https://cloudflareinsights.com",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join("; "),
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};
