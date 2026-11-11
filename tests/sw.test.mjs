// Loads sw.js into a sandbox with a fake cache and fetch to check its network-first behaviour.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");

// Returns a function that sends a GET for `path` through the worker's fetch handler.
function loadWorker({ fetchImpl, cachedBody }) {
  const handlers = {};
  const stored = new Map();
  const fakeCache = { put: async (request, response) => void stored.set(request.url, response), addAll: async () => {} };
  const context = {
    self: { addEventListener: (type, fn) => (handlers[type] = fn), location: { origin: "http://app.test" }, skipWaiting() {}, clients: { claim() {} } },
    caches: {
      open: async () => fakeCache,
      match: async (request) => (cachedBody === undefined ? undefined : new Response(cachedBody)) ?? stored.get(request.url),
      keys: async () => [],
    },
    fetch: fetchImpl,
    setTimeout,
    clearTimeout,
    AbortController,
    URL,
    Response,
  };
  vm.runInNewContext(source, context);
  return async (path) => {
    let answer;
    handlers.fetch({
      request: { method: "GET", url: `http://app.test/${path}` },
      respondWith: (promise) => (answer = promise),
    });
    return { response: await answer, stored };
  };
}

// A fetch that never answers on its own but honours the abort signal, like a stalled connection.
const stalledFetch = (_request, init) =>
  new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));

test("serves the network response and refreshes the cache when online", async () => {
  const send = loadWorker({ fetchImpl: async () => new Response("fresh"), cachedBody: "old" });
  const { response, stored } = await send("transactions.html");
  assert.equal(await response.text(), "fresh");
  assert.equal(stored.size, 1);
});

test("falls back to the cached copy when the network fails", async () => {
  const send = loadWorker({ fetchImpl: async () => Promise.reject(new Error("offline")), cachedBody: "cached" });
  const { response } = await send("transactions.html");
  assert.equal(await response.text(), "cached");
});

test("falls back to the cached copy when the network stalls past the timeout", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const send = loadWorker({ fetchImpl: stalledFetch, cachedBody: "cached" });
    const pending = send("transactions.html");
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    mock.timers.tick(4000);
    const { response } = await pending;
    assert.equal(await response.text(), "cached");
  } finally {
    mock.timers.reset();
  }
});

test("without a cached copy a failed network request is an error, not a hang", async () => {
  const send = loadWorker({ fetchImpl: async () => Promise.reject(new Error("offline")) });
  await assert.rejects(send("transactions.html"), /offline/);
});
