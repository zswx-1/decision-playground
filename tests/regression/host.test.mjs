import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { setImmediate as nextTurn } from "node:timers/promises";
import test from "node:test";
import {
  Config, createDecisionBridge, createDecisionOperation, createDecisionRunner, createDecisionTool,
  DECISION_RPC_ENDPOINT, MAX_RESPONSE_BYTES, runDecision
} from "../../index.js";

const question = { type: "noul", instructions: "Ready?" };
const input = { state: "offline", questions: { ready: question } };
const request = { ...input, questions: [{ id: "ready", ...question }] };
const payload = { answers: { ready: { type: "noul", noul: 0.5 } } };
const provider = {
  id: "fixture", kind: "system-one", displayName: "Fixture",
  baseUrl: "https://fixture.invalid", endpoint: "/decision",
  credentialRef: "FIXTURE_KEY", models: [{ id: "fixture-model", label: "Fixture model" }]
};

const ok = () => Response.json(payload);
const options = (fetch, overrides = {}) => ({
  providers: [provider], resolveCredential: () => "offline-test-value",
  fetch, sleep: async () => assert.fail("Unexpected retry"), ...overrides
});
const truncated = (status, headers) => new Response(new ReadableStream({
  pull(controller) { controller.error(new TypeError("fixture body interrupted")); }
}), { status, headers });
const pendingBody = (status, headers) => new Response(new ReadableStream(), { status, headers });
const operationFor = (opts) => createDecisionOperation((req, overrides) => runDecision(req, { ...opts, ...overrides }));
const bridgeFor = (opts) => createDecisionBridge(operationFor(opts));

test("configured and direct request timeouts stay within the Node timer range", async (t) => {
  const delays = [];
  t.mock.method(globalThis, "setTimeout", (_callback, delay) => { delays.push(delay); });
  const check = async (run, expected) => {
    const result = await run();
    assert.equal(result.attempts, 1);
    assert.equal(result.status, 200);
    assert.deepEqual(delays.splice(0), [expected]);
  };
  const max = 2_147_483_647;
  for (const [timeoutMs, expected] of [[max, max], [max + 1, 30_000], [1.5, 1.5]]) {
    const config = Config({ providers: [provider], defaultProvider: provider.id, timeoutMs });
    assert.equal(config.timeoutMs.get(), timeoutMs);
    const runner = createDecisionRunner({}, config);
    await check(() => runner(request, { fetch: async () => ok(), resolveCredential: () => "offline-test-value" }), expected);
    await check(() => runDecision(request, options(async () => ok(), { timeoutMs })), expected);
  }
  const runner = createDecisionRunner({}, Config({ providers: [provider], defaultProvider: provider.id, timeoutMs: max }));
  await check(() => runner(request, { fetch: async () => ok(), resolveCredential: () => "offline-test-value", timeoutMs: max + 1 }), 30_000);
});

for (const [status, code] of [[401, "invalid-credential"], [403, "invalid-credential"], [422, "bad-request"]]) {
  test(`truncated HTTP ${status} retains its non-retryable classification`, async () => {
    let calls = 0;
    const opts = options(async () => { calls++; return truncated(status); }, {
      providers: [{ ...provider, retryPolicy: "aggressive" }]
    });
    await assert.rejects(runDecision(request, opts), { code, status, attempts: 1 });
    assert.equal(calls, 1);
  });
}

for (const [status, delay] of [[429, 10000], [503, 30000], [200, 300]]) {
  test(`truncated HTTP ${status} retries after ${delay} ms`, async () => {
    let calls = 0;
    const waits = [];
    const opts = options(async () => ++calls === 1
      ? truncated(status, status === 200 ? undefined : { "Retry-After": status === 429 ? "10" : "60" })
      : ok(), { sleep: async (ms) => { waits.push(ms); } });
    const result = await runDecision(request, opts);
    assert.equal(result.attempts, 2);
    assert.equal(calls, 2);
    assert.deepEqual(waits, [delay]);
  });
}

test("truncated HTTP 429 projects Retry-After even when retries are disabled", async () => {
  const opts = options(async () => truncated(429, { "Retry-After": "10" }), {
    providers: [{ ...provider, retryPolicy: "none" }]
  });
  await assert.rejects(runDecision(request, opts), { code: "rate-limited", status: 429, attempts: 1, retryAfterMs: 10000 });
});

test("reading an error body still enforces the size limit", async () => {
  const oversized = new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(MAX_RESPONSE_BYTES + 1)); controller.close(); }
  });
  const opts = options(async () => new Response(oversized, { status: 429, headers: { "Retry-After": "10" } }));
  await assert.rejects(runDecision(request, opts), { code: "bad-response", status: 429, attempts: 1 });
});

for (const status of [200, 429]) {
  test(`pending HTTP ${status} body still observes timeout`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const opts = options(async () => pendingBody(status), {
      providers: [{ ...provider, retryPolicy: "none" }], timeoutMs: 50
    });
    const rejection = assert.rejects(runDecision(request, opts), { code: "timeout", attempts: 1 });
    await nextTurn();
    t.mock.timers.tick(50);
    await rejection;
  });
}

test("pending error body preserves caller cancellation", async () => {
  const controller = new AbortController();
  const opts = options(async () => pendingBody(429), { signal: controller.signal });
  const rejection = assert.rejects(runDecision(request, opts), { code: "cancelled", attempts: 1 });
  await nextTurn();
  controller.abort();
  await rejection;
});

/**
 * Start a request under mocked timers, let it reach the body read, then fire the
 * per-attempt timeout once per retry. Returns the still-pending request promise.
 */
const afterAttemptTimeouts = async (t, run, times = 1, timeoutMs = 50) => {
  for (let index = 0; index < times; index += 1) {
    await nextTurn();
    t.mock.timers.tick(timeoutMs);
  }
  return run;
};

// Headers of a non-2xx response are already known when its body stalls. The
// surfaced failure stays `timeout` (the exchange did time out), but the retry
// decision must follow that HTTP status: a rejected credential or bad request is
// not repeated, and `Retry-After` still sets the wait.
for (const policy of ["default", "aggressive"]) {
  for (const status of [401, 403, 422]) {
    test(`pending HTTP ${status} body is not retried under ${policy}`, async (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      let calls = 0;
      const waits = [];
      const opts = options(async () => {
        calls += 1;
        // A retry means the known HTTP classification was lost. Answer it so a
        // regression fails the assertion instead of stalling a second body.
        return calls === 1 ? pendingBody(status) : ok();
      }, {
        providers: [{ ...provider, retryPolicy: policy }],
        timeoutMs: 50,
        sleep: async (ms) => { waits.push(ms); }
      });
      const rejection = assert.rejects(runDecision(request, opts), { code: "timeout", attempts: 1 });
      await nextTurn();
      t.mock.timers.tick(50);
      await rejection;
      assert.equal(calls, 1);
      assert.deepEqual(waits, []);
    });
  }
}

for (const policy of ["default", "aggressive"]) {
  test(`pending HTTP 429 body waits its Retry-After under ${policy}`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let calls = 0;
    const waits = [];
    const opts = options(async () => {
      calls += 1;
      return calls === 1 ? pendingBody(429, { "Retry-After": "10" }) : ok();
    }, {
      providers: [{ ...provider, retryPolicy: policy }],
      timeoutMs: 50,
      sleep: async (ms) => { waits.push(ms); }
    });
    const result = await afterAttemptTimeouts(t, runDecision(request, opts));
    assert.equal(result.attempts, 2);
    assert.equal(calls, 2);
    assert.deepEqual(waits, [10000]);
  });
}

test("pending HTTP 500 body retries with the policy backoff under default", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const waits = [];
  const opts = options(async () => {
    calls += 1;
    return calls === 1 ? pendingBody(500) : ok();
  }, { timeoutMs: 50, sleep: async (ms) => { waits.push(ms); } });
  const result = await afterAttemptTimeouts(t, runDecision(request, opts));
  assert.equal(result.attempts, 2);
  assert.deepEqual(waits, [300]);
});

test("pending HTTP 503 body caps its Retry-After under aggressive", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const waits = [];
  const opts = options(async () => {
    calls += 1;
    return calls === 1 ? pendingBody(503, { "Retry-After": "60" }) : ok();
  }, {
    providers: [{ ...provider, retryPolicy: "aggressive" }],
    timeoutMs: 50,
    sleep: async (ms) => { waits.push(ms); }
  });
  const result = await afterAttemptTimeouts(t, runDecision(request, opts));
  assert.equal(result.attempts, 2);
  assert.deepEqual(waits, [30000]);
});

test("exhausted pending HTTP 500 keeps the aggressive attempt bound", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const waits = [];
  const opts = options(async () => {
    calls += 1;
    return pendingBody(500);
  }, {
    providers: [{ ...provider, retryPolicy: "aggressive" }],
    timeoutMs: 50,
    sleep: async (ms) => { waits.push(ms); }
  });
  const rejection = assert.rejects(runDecision(request, opts), { code: "timeout", attempts: 4 });
  await afterAttemptTimeouts(t, rejection, 4);
  await rejection;
  assert.equal(calls, 4);
  assert.deepEqual(waits, [500, 1000, 2000]);
});

test("pending HTTP 200 body retries its timeout under default", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const waits = [];
  const opts = options(async () => {
    calls += 1;
    return calls === 1 ? pendingBody(200) : ok();
  }, { timeoutMs: 50, sleep: async (ms) => { waits.push(ms); } });
  const result = await afterAttemptTimeouts(t, runDecision(request, opts));
  assert.equal(result.attempts, 2);
  assert.deepEqual(waits, [300]);
});

test("a fetch that never yields headers still retries its timeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const waits = [];
  const opts = options(async () => {
    calls += 1;
    return calls === 1 ? new Promise(() => {}) : ok();
  }, { timeoutMs: 50, sleep: async (ms) => { waits.push(ms); } });
  const result = await afterAttemptTimeouts(t, runDecision(request, opts));
  assert.equal(result.attempts, 2);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [300]);
});

for (const body of ["null", "[]", "1", "true", '"text"', "", "{", "{}", '{"answers":null}']) {
  test(`HTTP 200 body ${JSON.stringify(body)} projects bad-response through the panel bridge`, async () => {
    const bridge = bridgeFor(options(async () => new Response(body)));
    const result = await bridge(DECISION_RPC_ENDPOINT, input);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "bad-response");
    assert.equal(result.error.details.attempts, 1);
  });
}

test("valid direct and enveloped responses still normalize and provider failure is preserved", async () => {
  for (const body of [payload, { success: true, result: payload }]) {
    const result = await runDecision(request, options(async () => Response.json(body)));
    assert.deepEqual(result.answers, [{ id: "ready", type: "noul", noul: 0.5 }]);
  }
  await assert.rejects(runDecision(request, options(async () => Response.json({ success: false }), {
    providers: [{ ...provider, retryPolicy: "none" }]
  })), { code: "provider-error", status: 200 });
});

for (const stage of ["key", "account"]) {
  test(`cancellation returns before the ${stage} resolver settles`, async () => {
    const controller = new AbortController();
    const pending = Promise.withResolvers();
    const entered = Promise.withResolvers();
    const refs = [];
    let sends = 0;
    const clef = { ...provider, kind: "clef", endpoint: "/accounts/{accountId}/decision", extraCredentialRef: "FIXTURE_ACCOUNT" };
    const opts = options(async () => { sends++; return ok(); }, {
      providers: [clef],
      resolveCredential(ref) {
        refs.push(ref);
        if (stage === "account" && ref === "FIXTURE_KEY") return "offline-test-value";
        entered.resolve();
        return pending.promise;
      }
    });
    const execute = stage === "key"
      ? () => bridgeFor(opts)(DECISION_RPC_ENDPOINT, input, controller.signal)
      : async () => {
        try { return await createDecisionTool(operationFor(opts)).execute(input, { signal: controller.signal }); }
        catch (error) { return { ok: false, error }; }
      };
    const result = execute();
    // A single event-loop turn is a scheduling checkpoint, not a real-time timeout.
    await Promise.race([entered.promise, nextTurn().then(() => assert.fail("Resolver never started"))]);
    controller.abort();
    try {
      const outcome = await Promise.race([result, nextTurn("pending")]);
      assert.notEqual(outcome, "pending");
      assert.equal(outcome.ok, false);
      assert.equal(outcome.error.code, "cancelled");
      assert.equal(outcome.error.attempts ?? outcome.error.details?.attempts, undefined);
      assert.equal(getEventListeners(controller.signal, "abort").length, 0);
    } finally {
      if (stage === "account") pending.reject(new Error("late resolver failure"));
      else pending.resolve("late fake credential");
      await nextTurn();
    }
    assert.deepEqual(refs, stage === "account" ? ["FIXTURE_KEY", "FIXTURE_ACCOUNT"] : ["FIXTURE_KEY"]);
    assert.equal(sends, 0);
  });
}

test("pre-cancelled requests never resolve credentials and ordinary missing credentials are unchanged", async () => {
  const controller = new AbortController();
  controller.abort();
  const fetch = async () => assert.fail("Unexpected fetch");
  let lookups = 0;
  const opts = options(fetch, { signal: controller.signal, resolveCredential: () => { lookups++; } });
  await assert.rejects(runDecision(request, opts), { code: "cancelled" });
  assert.equal(lookups, 0);
  const live = new AbortController();
  await assert.rejects(runDecision(request, options(fetch, {
    signal: live.signal, resolveCredential: () => Promise.reject(new Error("offline lookup failed"))
  })), { code: "credential-missing" });
  assert.equal(getEventListeners(live.signal, "abort").length, 0);
});

test("abort during resolver invocation observes its rejection without a fetch", async () => {
  const controller = new AbortController();
  const opts = options(async () => assert.fail("Unexpected fetch"), {
    signal: controller.signal,
    resolveCredential() {
      controller.abort();
      return Promise.reject(new Error("offline lookup failed after abort"));
    }
  });
  await assert.rejects(runDecision(request, opts), { code: "cancelled" });
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);
});
