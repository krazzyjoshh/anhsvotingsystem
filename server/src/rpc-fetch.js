const { setTimeout: delay } = require("node:timers/promises");

// Retry only reads. A failed transaction submission still goes through the
// existing account/signature reconciliation before any later publishing retry.
function createRpcFetch({ fetchImpl = globalThis.fetch, sleep = delay, timeoutMs = 15000 } = {}) {
  return async (url, options = {}) => {
    let method = "";
    try { method = JSON.parse(options.body).method || ""; } catch { /* Unknown requests are never retried. */ }
    const read = /^get[A-Z]/.test(method) || method === "simulateTransaction" || method === "isBlockhashValid";
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await fetchImpl(url, { ...options, signal });
      } catch (error) {
        if (!read || attempt >= 2 || signal.aborted) throw error;
        await sleep(500 * 2 ** attempt, undefined, { signal });
        continue;
      }
      if (!read || attempt >= 2 || ![429, 502, 503, 504].includes(response.status)) return response;
      const header = response.headers.get("retry-after");
      const retryAfter = header === null ? 0 : /^\d+(\.\d+)?$/.test(header)
        ? Number(header) * 1000 : Date.parse(header) - Date.now();
      const wait = Math.max(500 * 2 ** attempt, Number.isFinite(retryAfter) ? retryAfter : 0);
      // Respect long Retry-After values by returning the error for a later
      // user retry, rather than holding a request open or retrying too soon.
      if (wait > 4000) return response;
      await response.body?.cancel();
      await sleep(wait, undefined, { signal });
    }
  };
}

module.exports = { createRpcFetch };
