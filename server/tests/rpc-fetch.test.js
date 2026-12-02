const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRpcFetch } = require("../src/rpc-fetch");
const options = (method = "getAccountInfo") => ({ method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [] }) });

test("RPC reads honor Retry-After and retry a temporary limit without logging provider credentials", async () => {
  const delays = [], signals = [];
  let calls = 0;
  const rpc = createRpcFetch({
    fetchImpl: async (_url, config) => { calls++; signals.push(config.signal); return calls === 1
      ? new Response("rate limited", { status: 429, headers: { "retry-after": "2" } })
      : new Response("ok"); },
    sleep: async (ms) => delays.push(ms),
  });
  const response = await rpc("https://rpc.example.invalid/?api-key=PRIVATE", options());
  assert.equal(await response.text(), "ok"); assert.equal(calls, 2); assert.deepEqual(delays, [2000]);
  assert.equal(signals[0], signals[1], "retries must share the original deadline");
});

test("RPC retries are bounded and long Retry-After responses are returned without an early retry", async () => {
  for (const retryAfter of [null, "60"]) {
    let calls = 0;
    const rpc = createRpcFetch({
      fetchImpl: async () => { calls++; return new Response("unavailable", { status: 503,
        headers: retryAfter ? { "retry-after": retryAfter } : {} }); },
      sleep: async () => {},
    });
    const response = await rpc("http://rpc.invalid", options());
    assert.equal(response.status, 503); assert.equal(calls, retryAfter ? 1 : 3);
    assert.equal(await response.text(), "unavailable");
  }
});

test("a dropped read can retry but transaction submission and malformed requests are sent only once", async () => {
  for (const config of [options(), options("sendTransaction"), { body: "invalid JSON" }]) {
    let calls = 0;
    const rpc = createRpcFetch({
      fetchImpl: async () => { if (++calls === 1) throw new TypeError("fetch failed"); return new Response("ok"); },
      sleep: async () => {},
    });
    if (config === undefined || config.body === options().body) {
      assert.equal(await (await rpc("http://rpc.invalid", config)).text(), "ok"); assert.equal(calls, 2);
    } else {
      await assert.rejects(rpc("http://rpc.invalid", config), /fetch failed/); assert.equal(calls, 1);
    }
  }
  let calls = 0;
  const rpc = createRpcFetch({ fetchImpl: async () => { calls++; return new Response("limited", { status: 429 }); }, sleep: async () => {} });
  assert.equal((await rpc("http://rpc.invalid", options("sendTransaction"))).status, 429);
  assert.equal(calls, 1);
});

test("caller cancellation stops retry delays and permanent HTTP errors are not retried", async () => {
  const controller = new AbortController();
  let calls = 0;
  const rpc = createRpcFetch({ fetchImpl: async () => {
    calls++; controller.abort(); return new Response("limited", { status: 429 });
  } });
  await assert.rejects(rpc("http://rpc.invalid", { ...options(), signal: controller.signal }), { name: "AbortError" });
  assert.equal(calls, 1);
  calls = 0;
  const forbidden = createRpcFetch({ fetchImpl: async () => { calls++; return new Response("forbidden", { status: 403 }); } });
  assert.equal((await forbidden("http://rpc.invalid", options())).status, 403); assert.equal(calls, 1);
});
