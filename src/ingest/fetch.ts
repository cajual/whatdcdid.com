/** A request that failed. Each client has its own subclass. */
export class RequestError extends Error {
  override name = "RequestError";
  /** Null when no response arrived. */
  readonly status: number | null;
  /** True for a 429, a 5xx, a timeout, or a network error: the next run may succeed. */
  readonly isTransient: boolean;

  constructor(
    message: string,
    options: { status: number | null; isTransient: boolean; cause?: unknown },
  ) {
    super(message, { cause: options.cause });
    this.status = options.status;
    this.isTransient = options.isTransient;
  }
}

/**
 * Whether `error` is a transient request error, or was caused by one. The first request error
 * among the causes decides, so one that is not transient is never excused by one before it.
 */
export function isTransientFailure(error: unknown): boolean {
  // Stop at a repeated cause, so a cycle cannot loop forever.
  const seen = new Set<unknown>();
  let current = error;
  while (current instanceof Error && !seen.has(current)) {
    if (current instanceof RequestError) return current.isTransient;
    seen.add(current);
    current = current.cause;
  }
  return false;
}

/** Wraps `fetchFn` so that a request, including reading its body, aborts after `timeoutMs`. */
export function withTimeout(
  fetchFn: typeof fetch,
  timeoutMs: number,
): typeof fetch {
  return (input, init) => {
    const signals = [AbortSignal.timeout(timeoutMs)];
    // The signal passed below replaces a Request's own signal, so carry that one over too.
    const callerSignal =
      init?.signal ?? (input instanceof Request ? input.signal : null);
    if (callerSignal) signals.push(callerSignal);
    return fetchFn(input, { ...init, signal: AbortSignal.any(signals) });
  };
}

/** The body as text, or null if it is larger than `maxBytes`. Reading stops at the limit. */
export async function readBody(
  response: Response,
  maxBytes: number,
): Promise<string | null> {
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  // Leaving the loop early cancels the rest of the body.
  for await (const chunk of response.body ?? []) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}
