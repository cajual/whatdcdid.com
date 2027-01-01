import { setTimeout as sleep } from "node:timers/promises";
import { RequestError } from "../ingest/fetch";

// Gets the PDF of an opinion from the address stored with it. The address came from the Court's
// page, so it is checked again here: nothing stored can make the loader ask another host.

const host = "www.supremecourt.gov";
const pathPattern = /^\/opinions\/[\w./-]+\.pdf$/i;
const userAgent = "records-reader/1.0";
// robots.txt asks for one second. A timer can end slightly early.
const gapMs = 1_100;
const maxBytes = 25_000_000;

/** A PDF that could not be had. The message never quotes the body. */
export class OpinionPdfError extends RequestError {
  override name = "OpinionPdfError";
}

/** The address, if it is one of an opinion's PDF on the Court's own site. */
function opinionAddress(address: string): URL | null {
  const url = URL.parse(address);
  const isAllowed =
    url !== null &&
    url.protocol === "https:" &&
    url.host === host &&
    url.username === "" &&
    url.password === "" &&
    pathPattern.test(url.pathname);
  return isAllowed ? url : null;
}

/** The body, or null if it is larger than `maxBytes`. Reading stops at the limit. */
async function readBytes(response: Response): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  // Leaving the loop early cancels the rest of the body.
  for await (const chunk of response.body ?? []) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * One GET of an opinion's PDF, after a wait, because another request to the site can have ended
 * just before. Returns null if the file is over the size limit. There are no retries: the next
 * scheduled run is the retry.
 */
export async function fetchOpinionPdf(
  options: {
    fetch: typeof fetch;
    delay?: ((ms: number) => Promise<void>) | undefined;
  },
  address: string,
): Promise<Buffer | null> {
  const { delay = sleep } = options;
  const url = opinionAddress(address);
  if (!url) {
    throw new OpinionPdfError("the address is not an opinion's PDF", {
      status: null,
      isTransient: false,
    });
  }
  await delay(gapMs);
  const label = `GET ${url.pathname}`;
  let status: number | null = null;
  let pdf: Buffer | null;
  try {
    const response = await options.fetch(url.href, {
      headers: { "User-Agent": userAgent },
      // A redirect could lead to another host, so it counts as a failure.
      redirect: "manual",
    });
    status = response.status;
    if (status !== 200) {
      await response.body?.cancel();
      throw new OpinionPdfError(`${label}: ${status}`, {
        status,
        isTransient: status === 429 || status >= 500,
      });
    }
    pdf = await readBytes(response);
  } catch (cause) {
    if (cause instanceof OpinionPdfError) throw cause;
    throw new OpinionPdfError(`${label}: the file did not arrive`, {
      status,
      isTransient: true,
      cause,
    });
  }
  if (pdf && pdf.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new OpinionPdfError(`${label}: the file is not a PDF`, {
      status,
      isTransient: false,
    });
  }
  return pdf;
}

/**
 * How many pages the file says it has: its page objects, which the Court's files do not
 * compress. 0 means that they could not be counted.
 */
export function countPages(pdf: Buffer): number {
  return (
    pdf.toString("latin1").match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0
  );
}
