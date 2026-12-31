# Security headers

`src/middleware.ts` puts three headers on every response that Astro renders. Their values are in `src/lib/security-headers.ts`.

| Header | What it does here |
| --- | --- |
| `Content-Security-Policy` | Tells the browser to load everything from this site only, to run no inline script except the theme script, and to refuse to show the site inside another page |
| `X-Content-Type-Options: nosniff` | Stops the browser from guessing the type of a response |
| `Referrer-Policy: strict-origin-when-cross-origin` | Sends another site only our domain when a reader follows a link, and not the page they were on |

The policy is a second layer. The first is the sanitizing of summaries, described in [The bill page](bill-page.md#outside-html). If markup from outside got past it, the browser would still refuse to run its scripts.

## The hash of the theme script

The theme script has to be inline, because a separate file would arrive after the first paint and the page could flash in the wrong theme. The policy allows it by its SHA-256 hash. The server works the hash out when it starts, from `themeBootScript()`, the same function whose text the layout puts in the page, so a change to the script needs no other change. A component test renders the layout and fails if the hash of its inline script is not the one in the policy. `e2e/csp.spec.ts` checks the same on the built site.

## The one outside script

Ryan asked on 2026-12-31 to allow Cloudflare Web Analytics. Cloudflare adds its script to every page it serves for the site, so the script is not in this repository. The policy allows the two hosts Cloudflare documents for it: `static.cloudflareinsights.com` in `script-src`, for the script, and `cloudflareinsights.com` in `connect-src`, where the script sends its report. No other outside host is allowed. Before this the policy blocked the script, which logged an error on every page and collected nothing. Cloudflare describes the product as using no cookies; the methodology page does not mention it yet.

## Nothing else is inline

By default Astro writes small stylesheets and scripts into the page. `astro.config.ts` turns both off, with `inlineStylesheets: "never"` and `assetsInlineLimit: 0`. The cost is a few more small requests on a first visit.

A `style` attribute is refused too. Draw a bar as an SVG `rect` with a `width` attribute, as `PartySplit` and `StageChart` do, and choose a colour with a class. A script may still set a style through `element.style`. `e2e/csp.spec.ts` visits every kind of page in both themes and fails on any message in the browser's console, so add a new kind of page to the list in `e2e/pages.ts`.

## Why not Astro's own support

Astro 7.5.5 has a setting for this, `security.csp`. We did not use it for three reasons. Astro adds the policy when it renders a page, so the 503 page, which the middleware writes, would not get it. It lists a hash for each script and style it bundles, which the policy does not need once they are files of our own. And it would still need the hash of the theme script from us, as a fixed value in the configuration.

## Where the headers are missing

- The development server sends none, because Vite adds inline styles and scripts of its own. A violation therefore shows only in the built site.
- The Node adapter serves the files in `dist/client` before the middleware runs, so stylesheets and scripts have none of the three.
- An address that cannot be decoded gets a 400 and a form sent from another site gets a 403, both as plain text from Astro. An error in our own code gets a 500 without a body. None of these is HTML.
