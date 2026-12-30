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
