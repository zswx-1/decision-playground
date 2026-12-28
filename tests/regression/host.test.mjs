import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { setImmediate as nextTurn } from "node:timers/promises";
import test from "node:test";
import { setup as setupClient, byId as byUiId, elements as uiElements, text as uiText } from "./client-harness.mjs";
import {
  Config, createDecisionBridge, createDecisionOperation, createDecisionRunner, createDecisionTool,
  DecisionError, DECISION_RPC_ENDPOINT, MAX_RESPONSE_BYTES, runDecision,
  apply, findDuplicateModelIds, readAgentModelCatalog, readField, readProviders, validateProviderList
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
const grantedProvider = { ...provider, models: [{ ...provider.models[0], agentEnabled: true }] };
const agentInput = { ...input, model: "fixture-model" };
const agentTool = (operation, providers = [grantedProvider]) => createDecisionTool(operation, {
  credentials: { describe: () => ({ configured: true }) }
}, { providers });

const ok = () => Response.json(payload);

test("model grants are optional and trimmed duplicate IDs are rejected only on write", () => {
  const duplicate = {
    ...provider,
    models: [...provider.models, { id: " fixture-model ", label: "Other label", agentEnabled: true }]
  };
  const other = { ...provider, id: "other" };
  const providers = readProviders(Config({ providers: [duplicate, other], defaultProvider: provider.id }));
  assert.equal(providers[0].models[0].agentEnabled, undefined);
  assert.equal(providers[0].models[1].agentEnabled, true);
  assert.deepEqual(findDuplicateModelIds(providers[0].models), ["fixture-model"]);
  assert.deepEqual(findDuplicateModelIds(providers[1].models), []);
  assert.match(validateProviderList(providers), /fixture.*duplicate model id "fixture-model"/);
  assert.equal(validateProviderList([provider, other]), undefined);
});

test("config writes allow unchanged legacy catalogs while validating edits against live providers", () => {
  const models = [{ id: "x", label: "X" }, { id: " x ", label: "Alias" }];
  const a = { id: "a", models };
  const b = { id: "b", models };
  let providers = [a, b];
  const config = { providers: { get: () => providers } };
  let hook;
  const ctx = { fiber: {}, inject() {}, on(name, fn) { if (name === "internal/config") hook = fn; } };
  apply(ctx, config);
  function write(candidate) {
    assert.equal(hook(ctx.fiber, () => candidate), candidate);
    providers = candidate.providers;
  }
  write({ providers: structuredClone(providers), defaultModels: { b: "x" } });
  write({ providers: [a, { ...b, displayName: "Edited B" }], timeoutMs: 12345 });
  const c = { id: "c", models: [{ id: "m", label: "M" }] };
  write({ providers: [...providers, c] });
  assert.throws(() => hook(ctx.fiber, () => ({ providers: [...providers, { id: "d", models }] })), /d.*duplicate model id/);
  const granted = { ...a, models: [{ ...models[0], agentEnabled: true }, models[1]] };
  assert.throws(() => hook(ctx.fiber, () => ({ providers: [granted, providers[1], c] })), /a.*duplicate model id/);
  providers = [{ ...a, models: [...models, { id: "y", label: "Y", agentEnabled: true }] }, providers[1], c];
  const revoke = (agentEnabled) => ({ ...a, models: [...models, { id: "y", label: "Y", agentEnabled }] });
  write({ providers: [revoke(false), providers[1], c] });
  write({ providers: [revoke(undefined), providers[1], c] });
  assert.throws(() => hook(ctx.fiber, () => ({ providers: [revoke(true), providers[1], c] })), /a.*duplicate model id/);
  assert.throws(() => hook(ctx.fiber, () => ({ providers: [{ ...a, models: [...models, { id: "z", label: "Y" }] }, providers[1], c] })), /a.*duplicate model id/);
  const repaired = { ...a, models: [models[0]] };
  write({ providers: [repaired, providers[1], c] });
  assert.throws(() => hook(ctx.fiber, () => ({ providers: [a, providers[1], c] })), /a.*duplicate model id/);
  assert.throws(() => hook(ctx.fiber, () => ({ providers: [repaired, { ...c, id: "a" }] })), /Provider id "a"/);
  write({ providers: [repaired, { ...b, models: [models[0]] }, c] });
});

for (const [defect, legacyId, repairedId] of [
  ["an empty provider ID", "", "repaired"],
  ["duplicate provider IDs", "fixture", "other"]
]) {
  test(`Agent calls can be disabled with ${defect} in the saved providers`, () => {
    const legacy = { ...provider, id: legacyId, displayName: "Legacy" };
    const saved = { providers: [grantedProvider, legacy], agentCallsEnabled: true };
    const config = {
      providers: { get: () => saved.providers },
      agentCallsEnabled: { get: () => saved.agentCallsEnabled }
    };
    let hook;
    const ctx = {
      fiber: {}, inject() {}, logger: { warn() {} },
      on(name, fn) { if (name === "internal/config") hook = fn; }
    };
    apply(ctx, config);
    const validate = (candidate) => hook(ctx.fiber, () => candidate);
    const before = structuredClone(saved.providers);
    const disable = { ...saved, agentCallsEnabled: false, providers: structuredClone(before) };
    const modified = { ...legacy, displayName: "Changed legacy row" };
    assert.throws(() => validate({ ...disable, providers: [grantedProvider, modified] }), /provider id/i);
    assert.throws(() => validate({ ...disable, defaultProvider: "elsewhere" }), /provider id/i);
    const accepted = validate(disable);
    assert.equal(readField(accepted.agentCallsEnabled), false);
    assert.deepEqual(readProviders(accepted), before);
    assert.deepEqual(saved.providers, before);
    assert.equal(saved.agentCallsEnabled, true);

    Object.assign(saved, accepted);
    assert.deepEqual(readAgentModelCatalog(config), []);
    const repaired = { ...saved, providers: [grantedProvider, { ...legacy, id: repairedId }] };
    Object.assign(saved, validate(repaired));
    assert.throws(() => validate({ ...saved, providers: before }), /provider id/i);
  });
}

// Parse the effective configuration with the declared Schemastery dependency. The
// Host write hook receives the raw candidate before the config editor persists it.
function mountConfigValidation(raw, fiber = {}) {
  const config = Config(structuredClone(raw));
  let hook;
  const ctx = {
    fiber, inject() {}, logger: { warn() {} },
    on(name, fn) { if (name === "internal/config") hook = fn; }
  };
  apply(ctx, config);
  return { config, validate: (candidate) => hook(ctx.fiber, () => candidate) };
}

function savedAgentConfig(secondId) {
  return {
    providers: [
      { ...grantedProvider, retryPolicy: "default" },
      { ...provider, id: secondId, displayName: "Legacy", retryPolicy: "default", models: [] }
    ],
    defaultProvider: "fixture",
    defaultModels: { jev: "jev-latest", clef: "clef" },
    timeoutMs: 30000,
    agentCallsEnabled: true
  };
}

for (const [shape, secondId] of [
  ["duplicate provider IDs", "fixture"],
  ["an invalid provider ID", "Invalid"],
  ["valid provider IDs", "other"]
]) {
  for (const [fields, omit] of [
    ["explicit defaults", () => {}],
    ["omitted retryPolicy", (raw) => { delete raw.providers[1].retryPolicy; }],
    ["omitted models", (raw) => { delete raw.providers[1].models; }],
    ["omitted timeoutMs", (raw) => { delete raw.timeoutMs; }],
    ["omitted defaultModels", (raw) => { delete raw.defaultModels; }]
  ]) {
    test(`Agent disable preserves raw config with ${shape} and ${fields}`, () => {
      const explicit = savedAgentConfig(secondId);
      const raw = structuredClone(explicit);
      omit(raw);
      const { config, validate } = mountConfigValidation(raw);
      assert.equal(typeof config.providers.get, "function");
      assert.deepEqual(readProviders(config), explicit.providers);
      assert.deepEqual(readField(config.defaultModels), explicit.defaultModels);
      assert.equal(readField(config.timeoutMs), explicit.timeoutMs);
      assert.equal(readField(config.agentCallsEnabled), true);

      const candidate = { ...structuredClone(raw), agentCallsEnabled: false };
      const before = structuredClone(candidate);
      assert.equal(validate(candidate), candidate);
      assert.deepEqual(candidate, before);
      assert.deepEqual(raw, { ...before, agentCallsEnabled: true });
      assert.deepEqual(readAgentModelCatalog(Config(structuredClone(candidate))), []);
    });
  }
}

for (const secondId of ["fixture", "Invalid"]) {
  test(`Agent disable is a one-way, single-field exception for legacy provider ${secondId}`, () => {
    const raw = savedAgentConfig(secondId);
    delete raw.providers[1].retryPolicy;
    delete raw.providers[1].models;
    delete raw.timeoutMs;
    delete raw.defaultModels;
    const { validate } = mountConfigValidation(raw);
    const disabled = { ...raw, agentCallsEnabled: false };
    const [first, second] = raw.providers;
    const invalid = /provider id/i;

    assert.throws(() => validate(raw), invalid);
    assert.throws(() => validate({ ...disabled, defaultProvider: "elsewhere" }), invalid);
    assert.throws(() => validate({ ...disabled, timeoutMs: 12345 }), invalid);
    assert.throws(() => validate({ ...disabled, defaultModels: {} }), invalid);
    assert.throws(() => validate({ ...disabled,
      providers: [first, { ...second, retryPolicy: "none" }]
    }), invalid);
    assert.throws(() => validate({ ...disabled, providers: [first, { ...second, models: [
      { id: "new-model", label: "New model", agentEnabled: true }
    ] }] }), invalid);
    assert.equal(validate(disabled), disabled);

    const { validate: validateDisabled } = mountConfigValidation(disabled);
    assert.throws(() => validateDisabled(structuredClone(disabled)), invalid);
    assert.throws(() => validateDisabled(raw), invalid);
    const repaired = { ...disabled, providers: [first, { ...second, id: "other" }] };
    assert.equal(validateDisabled(repaired), repaired);
    assert.throws(() => mountConfigValidation(repaired).validate(disabled), invalid);
  });
}

for (const [shape, secondId, legacy] of [
  ["duplicate provider IDs", "fixture", true],
  ["an invalid provider ID", "Invalid", true],
  ["valid provider IDs", "other", false]
]) {
  test(`Agent disable preflight checks a newly explicit default timeout with ${shape}`, () => {
    const raw = savedAgentConfig(secondId);
    delete raw.timeoutMs;
    const saved = structuredClone(raw);
    const fiber = {
      rawConfig: saved,
      entry: { options: { config: saved } }
    };
    const { config, validate } = mountConfigValidation(raw, fiber);
    const candidate = { ...structuredClone(raw), agentCallsEnabled: false, timeoutMs: 30000 };
    assert.equal(readField(config.timeoutMs), candidate.timeoutMs);
    assert.equal(Object.hasOwn(fiber.rawConfig, "timeoutMs"), false);
    if (legacy) {
      assert.throws(() => validate(candidate), /provider id/i);
    } else {
      assert.equal(validate(candidate), candidate);
      assert.equal(candidate.timeoutMs, 30000);
    }
  });

  test(`Agent disable preserves omitted timeout across preflight and Loader validation with ${shape}`, () => {
    const raw = savedAgentConfig(secondId);
    delete raw.timeoutMs;
    const saved = structuredClone(raw);
    const fiber = {
      rawConfig: saved,
      entry: { options: { config: saved } }
    };
    const { config, validate } = mountConfigValidation(raw, fiber);
    const candidate = { ...structuredClone(raw), agentCallsEnabled: false };
    assert.equal(validate(candidate), candidate);

    // Loader resolves the candidate again after replacing both raw snapshots.
    // The live references still reflect the effective configuration before the write.
    fiber.rawConfig = candidate;
    fiber.entry.options.config = candidate;
    assert.equal(readField(config.agentCallsEnabled), true);
    assert.equal(readField(config.timeoutMs), 30000);
    assert.equal(validate(candidate), candidate);
    fiber.rawConfig = structuredClone(candidate);
    fiber.entry.options.config = structuredClone(candidate);
    assert.equal(validate(candidate), candidate);
    assert.deepEqual(candidate, { ...raw, agentCallsEnabled: false });
    assert.equal(Object.hasOwn(candidate, "timeoutMs"), false);

    if (legacy) {
      const changed = { ...candidate, timeoutMs: 12345 };
      fiber.rawConfig = structuredClone(changed);
      fiber.entry.options.config = structuredClone(changed);
      assert.throws(() => validate(changed), /provider id/i);
    }
  });
}

for (const secondFirst of [false, true]) {
  test(`provider repair keeps Second with its legacy model conflict (Second ${secondFirst ? "first" : "last"})`, () => {
    const first = { ...provider, id: "a", displayName: "First", models: [{ id: "x", label: "X" }] };
    const second = {
      ...provider, id: "a", displayName: "Second", baseUrl: "https://second.invalid", credentialRef: "SECOND_KEY",
      models: [{ id: "y", label: "Y" }, { id: " y ", label: "Alias" }]
    };
    const other = { ...provider, id: "b", displayName: "Other" };
    const providers = secondFirst ? [second, first, other] : [first, second, other];
    const raw = { providers };
    const { validate } = mountConfigValidation(raw);
    const candidate = { providers: [structuredClone(second), structuredClone(other)] };
    const write = (...rows) => validate({ providers: rows });

    assert.equal(validate(candidate), candidate);
    assert.deepEqual(candidate.providers, [second, other]);

    assert.throws(() => write(...providers), /Provider id "a"/);
    assert.throws(() => write({ ...first, models: second.models }, other), /a.*duplicate model id "y"/);
    assert.throws(() => write(first, { ...other, models: second.models }), /b.*duplicate model id "y"/);
    assert.throws(() => write({ ...second, models: [
      { ...second.models[0], agentEnabled: true }, second.models[1]
    ] }, other));

    const { validate: validateRetained } = mountConfigValidation(candidate);
    const repaired = { providers: [{ ...second, models: [second.models[0]] }, other] };
    assert.equal(validateRetained(repaired), repaired);
    const { validate: validateRepaired } = mountConfigValidation(repaired);
    assert.throws(() => validateRepaired(candidate), /a.*duplicate model id "y"/);
    assert.throws(() => validateRepaired(raw), /Provider id "a"/);
  });
}

for (const [shape, firstModels, extraModels] of [
  ["an ordinary model catalog", [{ id: "x", label: "X" }], []],
  ["duplicate model IDs", [{ id: "x", label: "X" }], [
    { id: "y", label: "Y" }, { id: " y ", label: "Alias" }
  ]],
  ["a model already granted on the first row", [{ id: "z", label: "Z", agentEnabled: true }], []]
]) {
  test(`provider repair rejects a shadowed grant with ${shape}`, () => {
    const first = { ...provider, id: "a", displayName: "First", models: firstModels };
    const second = {
      ...provider, id: "a", displayName: "Second", baseUrl: "https://second.invalid", credentialRef: "SECOND_KEY",
      models: [...extraModels, { id: "z", label: "Z", agentEnabled: true }]
    };
    const raw = { providers: [first, second], agentCallsEnabled: true };
    const { config, validate } = mountConfigValidation(raw);
    assert.deepEqual(readAgentModelCatalog(config).map(({ spec, model }) => [spec.displayName, model]),
      firstModels[0].agentEnabled ? [["First", "z"]] : []);

    for (const row of [second, { ...second, retryPolicy: "default" }]) {
      const unsafe = { ...raw, providers: [row] };
      assert.deepEqual(readAgentModelCatalog(Config(structuredClone(unsafe)))
        .map(({ spec, model }) => [spec.displayName, model]), [["Second", "z"]]);
      assert.equal(typeof validateProviderList(unsafe.providers, readProviders(config)), "string");
      assert.throws(() => validate(unsafe));
      assert.throws(() => validate({ ...unsafe, agentCallsEnabled: false }));
    }
  });
}

test("provider repair cannot carry a grant from an otherwise identical shadowed row", () => {
  const model = { id: "z", label: "Z" };
  const first = { ...provider, id: "a", models: [model] };
  const second = { ...first, models: [{ ...model, agentEnabled: true }] };
  const raw = { providers: [first, second], agentCallsEnabled: true };
  const { config, validate } = mountConfigValidation(raw);
  assert.deepEqual(readAgentModelCatalog(config), []);
  assert.equal(typeof validateProviderList([second], readProviders(config)), "string");
  assert.throws(() => validate({ ...raw, providers: [second] }));
  const kept = { ...raw, providers: [first] };
  assert.equal(validate(kept), kept);
});

test("provider repair allows keeping and revoking active grants and granting independently after repair", () => {
  const granted = { id: "z", label: "Z", agentEnabled: true };
  const first = { ...provider, id: "a", displayName: "First", models: [granted] };
  const second = {
    ...provider, id: "a", displayName: "Second", baseUrl: "https://second.invalid", credentialRef: "SECOND_KEY",
    models: [granted]
  };
  const other = { ...grantedProvider, id: "b" };
  const raw = { providers: [first, second, other], agentCallsEnabled: true };
  const { config, validate } = mountConfigValidation(raw);
  const effectiveGrants = (candidate) => readAgentModelCatalog(Config(structuredClone(candidate)))
    .map(({ spec, model }) => [spec.id, spec.displayName, model]);
  const otherGrant = ["b", other.displayName, other.models[0].id];
  const keptFirst = { ...raw, providers: [first, other] };
  const revokedFirst = { ...raw, providers: [{ ...first, models: [{ ...granted, agentEnabled: false }] }, other] };
  const safeSecond = { ...raw, providers: [{ ...second, models: [{ id: "z", label: "Z" }] }, other] };
  for (const candidate of [keptFirst, revokedFirst, safeSecond]) {
    assert.equal(validateProviderList(candidate.providers, readProviders(config)), undefined);
    assert.equal(validate(candidate), candidate);
  }
  assert.deepEqual(effectiveGrants(keptFirst), [["a", "First", "z"], otherGrant]);
  assert.deepEqual(effectiveGrants(revokedFirst), [otherGrant]);
  assert.deepEqual(effectiveGrants(safeSecond), [otherGrant]);

  const { validate: validateAfterRepair } = mountConfigValidation(safeSecond);
  const edited = { ...safeSecond, providers: [{ ...safeSecond.providers[0], displayName: "Renamed" }, other] };
  assert.equal(validateAfterRepair(edited), edited);
  const newlyGranted = { ...edited, providers: [{ ...edited.providers[0], models: [granted] }, other] };
  assert.equal(mountConfigValidation(edited).validate(newlyGranted), newlyGranted);
  assert.deepEqual(effectiveGrants(newlyGranted), [["a", "Renamed", "z"], otherGrant]);
});

test("apply registers and releases live read-only Agent model discovery", async (t) => {
  const registered = new Map();
  const disposers = [];
  const calls = [];
  let resolves = 0;
  let fetches = 0;
  let hook;
  let providers = [provider];
  const config = { providers: { get: () => providers } };
  t.mock.method(globalThis, "fetch", () => { fetches++; throw new Error("unexpected fetch"); });
  const ctx = {
    fiber: {}, inject() {}, on(name, fn) { if (name === "internal/config") hook = fn; },
    tools: { register(tool) {
      assert.equal(registered.has(tool.name), false);
      assert.equal(tool.output?.schema?.type, "object");
      assert.equal(typeof tool.output?.render, "function");
      registered.set(tool.name, tool);
      return () => registered.delete(tool.name);
    } },
    effect(register) { disposers.push(register()); },
    credentials: {
      resolve() { resolves++; throw new Error("unexpected resolve"); },
      describe(ref) {
        calls.push(ref);
        if (ref === "SYNC_FAILURE") throw new Error("private sync failure");
        if (ref === "ASYNC_FAILURE") return Promise.reject(new Error("private async failure"));
        const result = { configured: !["MISSING_KEY", "MISSING_ACCOUNT"].includes(ref), masked: "private", source: "private" };
        return ref === "FIXTURE_KEY" ? result : Promise.resolve(result);
      }
    }
  };
  apply(ctx, config);
  assert.deepEqual([...registered.keys()], ["decision_run", "decision_list_models"]);
  const list = registered.get("decision_list_models");
  assert.match(list.description, /If empty, ask the user to grant access/);
  assert.match(list.description, /If none are ready, ask the user to complete configuration/);
  const { schema } = list.output;
  assert.deepEqual(schema.required, ["models"]);
  assert.equal(schema.additionalProperties, false);
  const modelSchema = schema.properties.models.items;
  assert.deepEqual(modelSchema.required, ["provider", "model", "label", "ready"]);
  assert.deepEqual(Object.keys(modelSchema.properties), ["provider", "model", "label", "ready", "reason"]);
  assert.equal(modelSchema.additionalProperties, false);
  assert.deepEqual(list.parameters, { type: "object", properties: {}, additionalProperties: false });
  assert.deepEqual(await list.execute({}), { models: [] });
  assert.deepEqual(calls, []);

  const grant = { id: "fixture-model", label: "Fixture model", agentEnabled: true };
  const row = (id, credentialRef, extra = {}) => ({ ...provider, id, credentialRef, models: [grant], ...extra });
  providers = [
    row("fixture", "FIXTURE_KEY", { models: [grant, { id: "off", agentEnabled: "true" }, { id: "unset" },
      { id: "conflict", agentEnabled: true }, { id: " conflict " }] }),
    row("hidden", "HIDDEN_KEY", { models: provider.models }),
    row("missing", "MISSING_KEY"),
    row("sync-fails", "SYNC_FAILURE"),
    row("async-fails", "ASYNC_FAILURE"),
    row("account", "ACCOUNT_KEY", { kind: "clef", extraCredentialRef: "MISSING_ACCOUNT", endpoint: "/{accountId}/@cf/cloudflare/clef" }),
    row("no-account-needed", "TOKEN_ONLY", { kind: "clef", extraCredentialRef: "UNUSED_ACCOUNT" }),
    row("bad-config", "INVALID_KEY", { endpoint: "/{unknown}" }),
    row("bad-header", "INVALID_HEADER_KEY", { authHeader: "Bad Name: Bearer {key}" }),
    row("bad-url", "INVALID_URL_KEY", { baseUrl: "https://fixture-user@fixture.invalid" })
  ];
  const entry = (id, reason) => ({ provider: id, model: grant.id, label: grant.label, ready: reason === undefined,
    ...(reason === undefined ? {} : { reason }) });
  const discovered = await list.execute({});
  assert.deepEqual(discovered, { models: [
    entry("fixture"), entry("missing", "credential-missing"), entry("sync-fails", "credential-status-unavailable"),
    entry("async-fails", "credential-status-unavailable"), entry("account", "account-id-missing"),
    entry("no-account-needed"), entry("bad-config", "bad-config"), entry("bad-header", "bad-config"), entry("bad-url", "bad-config")
  ] });
  assert.deepEqual(list.output.render({}, discovered), [{ type: "text", text: JSON.stringify(discovered) }]);
  assert.deepEqual(calls.sort(), ["FIXTURE_KEY", "MISSING_KEY", "SYNC_FAILURE", "ASYNC_FAILURE", "ACCOUNT_KEY", "MISSING_ACCOUNT", "TOKEN_ONLY"].sort());

  const [fixture, ...rest] = providers;
  const revoked = { providers: [{ ...fixture, models: [{ ...grant, agentEnabled: false }, ...fixture.models.slice(1)] }, ...rest] };
  assert.equal(hook(ctx.fiber, () => revoked), revoked);
  providers = revoked.providers;
  calls.length = 0;
  assert.equal((await list.execute({})).models.some((item) => item.provider === "fixture"), false);
  assert.equal(calls.includes("FIXTURE_KEY"), false);
  assert.equal(resolves, 0);
  assert.equal(fetches, 0);
  for (const dispose of disposers) dispose();
  assert.equal(registered.size, 0);
});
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

test("unknown, empty, and malformed endpoint placeholders fail before credentials or fetch", async () => {
  const placeholders = ["{account-id}", "{account_id}", "{1foo}", "{}", "{ model }", "{{model}}", "{model", "model}", "{model}{}", "{foo bar}"];
  for (const placeholder of placeholders) {
    let resolves = 0;
    let fetches = 0;
    const spec = { ...provider, endpoint: `/decision/${placeholder}` };
    await assert.rejects(runDecision(request, {
      providers: [spec],
      resolveCredential: async () => { resolves++; return "offline-test-value"; },
      fetch: async () => { fetches++; return ok(); }
    }), { code: "bad-config" });
    assert.equal(resolves, 0, placeholder);
    assert.equal(fetches, 0, placeholder);
  }
});

test("valid model and accountId placeholders still expand and reach fake fetch", async () => {
  let requestedUrl = "";
  let resolves = 0;
  const spec = {
    ...provider,
    kind: "clef",
    endpoint: "/accounts/{accountId}/run/{model}",
    extraCredentialRef: "FIXTURE_ACCOUNT"
  };
  const result = await runDecision({ ...request, model: "fixture-model" }, {
    providers: [spec],
    resolveCredential: async (ref) => { resolves++; return ref === "FIXTURE_ACCOUNT" ? "offline-account" : "offline-test-value"; },
    fetch: async (url) => { requestedUrl = String(url); return ok(); }
  });
  assert.equal(requestedUrl, "https://fixture.invalid/accounts/offline-account/run/fixture-model");
  assert.equal(result.attempts, 1);
  assert.equal(resolves, 2);
});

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

const assertToolFailure = (promise, expected) => assert.rejects(promise, (error) => {
  assert.ok(error instanceof Error);
  assert.equal(error.code, expected.code);
  assert.deepEqual(JSON.parse(error.message), expected);
  assert.equal(error.message, JSON.stringify(expected));
  return true;
});

for (const [code, message] of [
  ["bad-request", "Invalid decision request"],
  ["bad-config", "Decision provider configuration is invalid"],
  ["credential-missing", "A required decision provider credential is missing"],
  ["invalid-credential", "Decision provider rejected the credential"],
  ["rate-limited", "Decision provider rate-limited the request"],
  ["timeout", "Decision request timed out"],
  ["cancelled", "Decision request was cancelled"],
  ["network", "Decision provider could not be reached"],
  ["bad-response", "Decision provider returned an invalid response"],
  ["provider-error", "Decision provider failed"]
]) {
  test(`decision_run throws safe JSON for ${code}`, async () => {
    const diagnostic = 'FIXTURE_KEY "offline-test-value"\nhttps://fixture.invalid/account with raw response';
    const original = Object.assign(new DecisionError(code, diagnostic, {
      status: 429, retryAfterMs: 0, attempts: 2
    }), { headers: { Authorization: diagnostic }, cause: new Error(diagnostic) });
    const tool = agentTool(() => { throw original; });
    await assertToolFailure(tool.execute(agentInput), { code, message, details: { status: 429, retryAfterMs: 0, attempts: 2 } });
  });
}

test("decision_run uses a fixed internal failure and rejects unsafe detail values", async () => {
  const unreadableDecision = Object.defineProperty(new DecisionError("timeout", "private diagnostic"), "status", {
    get() { throw new Error("private getter diagnostic"); }
  });
  const unreadableProxy = new Proxy({}, {
    getPrototypeOf() { throw new Error("private proxy diagnostic"); }
  });
  for (const thrown of [
    new Error("private diagnostic"), "private diagnostic", new DecisionError("private-code", "private diagnostic"),
    unreadableDecision, unreadableProxy
  ]) {
    await assertToolFailure(agentTool(async () => { throw thrown; }).execute(agentInput), {
      code: "internal", message: "Decision request failed", details: {}
    });
  }
  const malformed = new DecisionError("timeout", "private diagnostic", {
    status: "private status", attempts: Infinity, retryAfterMs: null
  });
  await assertToolFailure(agentTool(async () => { throw malformed; }).execute(agentInput), {
    code: "timeout", message: "Decision request timed out", details: {}
  });
});

test("decision_run and the panel preserve their separate error contracts for invalid questions", async () => {
  const operation = createDecisionOperation(async () => assert.fail("Runner called"));
  const tool = agentTool(operation);
  const bridge = createDecisionBridge(operation);
  const empty = { ...input, questions: {} };
  const expected = { code: "bad-request", message: "At least one question is required", details: {} };
  await assertToolFailure(tool.execute({ ...empty, model: agentInput.model }), expected);
  assert.deepEqual(await bridge(DECISION_RPC_ENDPOINT, empty), { ok: false, error: expected });
  const quoted = { ...agentInput, questions: { 'name"\nprivate': question } };
  await assertToolFailure(tool.execute(quoted), { ...expected, message: "Invalid decision request" });
  const shortScore = { ...agentInput, questions: { ready: { ...question, type: "score", levels: ["low"] } } };
  await assertToolFailure(tool.execute(shortScore), { ...expected, message: "Invalid decision request" });
});

test("panel uses its default provider and remembered model without an Agent grant", async (t) => {
  const panelProvider = {
    ...provider, id: "panel-default", baseUrl: "https://panel-default.invalid",
    credentialRef: "PANEL_KEY", models: [provider.models[0], { id: "panel-remembered" }]
  };
  const resolutions = [];
  const legacy = { ...provider, id: "Legacy.ID", displayName: "Legacy" };
  const runner = createDecisionRunner({ credentials: { resolve(ref) {
    resolutions.push(ref);
    return "offline-test-value";
  } } }, {
    providers: [{ ...legacy, id: "" }, legacy, grantedProvider, panelProvider],
    defaultProvider: panelProvider.id, defaultModels: { [panelProvider.id]: "panel-remembered" }
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => ok());
  const bridge = createDecisionBridge(createDecisionOperation(runner));
  for (const invalid of ["", " "]) {
    const rejected = await bridge(DECISION_RPC_ENDPOINT, { ...input, provider: invalid });
    assert.equal(rejected.ok, false);
    assert.equal(rejected.error.code, "bad-request");
  }
  const legacyReply = await bridge(DECISION_RPC_ENDPOINT, { ...input, provider: legacy.id });
  assert.deepEqual(resolutions, []);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(legacyReply.ok, false);
  assert.match(legacyReply.error.code, /^bad-(request|config)$/);
  const reply = await bridge(DECISION_RPC_ENDPOINT, input);
  assert.equal(reply.ok, true, JSON.stringify(reply));
  assert.equal(reply.value.provider, panelProvider.id);
  assert.equal(reply.value.model, "panel-remembered");
  assert.deepEqual(reply.value.answers, [{ id: "ready", type: "noul", noul: 0.5 }]);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(String(url), "https://panel-default.invalid/decision");
  assert.equal(JSON.parse(init.body).model, "panel-remembered");
  assert.deepEqual(resolutions, ["PANEL_KEY"]);
});

test("decision_run exposes discovery and result guidance separately from its result schema", () => {
  const { description, parameters } = agentTool(() => assert.fail("unexpected decision"));
  assert.match(description, /Call decision_list_models\(\{\}\) first/);
  assert.match(description, /id\/type-only entry is unanswered/);
  assert.match(description, /JSON errors by code/);
  assert.ok(parameters.required.includes("model"));
  assert.equal(parameters.properties.model.enum, undefined);
  assert.match(parameters.properties.model.description, /authorized row with ready: true/);
  assert.match(parameters.properties.provider.description, /multiple providers/);
});

test("decision_run preserves successful output rendering", async () => {
  const tool = agentTool(operationFor(options(async () => ok())));
  const result = await tool.execute(agentInput);
  assert.deepEqual(result.answers, [{ id: "ready", type: "noul", noul: 0.5 }]);
  assert.equal(result.status, 200);
  assert.deepEqual(tool.output.render(input, result), [{ type: "text", text: JSON.stringify(result) }]);
});

test("mounted decision_run checks live grants and pins one provider read", async (t) => {
  const registered = new Map();
  const descriptions = [], resolutions = [], outgoing = [];
  let reads = 0;
  const other = { ...grantedProvider, id: "other", credentialRef: "MISSING_KEY" };
  let providers = [grantedProvider, { ...provider, id: "hidden" }];
  let nextProviders;
  const config = { providers: { get() {
    reads++;
    const current = providers;
    if (nextProviders) providers = nextProviders;
    return current;
  } }, defaultProvider: "hidden", defaultModels: { fixture: "remembered-model" } };
  apply({ inject() {}, on() {}, tools: { register: (tool) => registered.set(tool.name, tool) }, credentials: {
    describe(ref) { descriptions.push(ref); return { configured: ref !== "MISSING_KEY" }; },
    resolve(ref) { resolutions.push(ref); return "offline-test-value"; }
  } }, config);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    outgoing.push({ url: String(url), body: JSON.parse(init.body) });
    return Response.json({ answers: { ...payload.answers, next: { type: "choice", choice: "test" },
      risk: { type: "score", score: 0.7 } } });
  });
  const run = registered.get("decision_run");
  assert.deepEqual(run.parameters.required, ["state", "questions", "model"]);
  const reject = (args, code, message) => assertToolFailure(run.execute(args), { code, message, details: {} });
  const deny = (args) => reject(args, "bad-config", "Decision provider configuration is invalid");
  await reject(input, "bad-request", "model is required");
  await reject({ ...agentInput, model: " " }, "bad-request", "model must be a non-empty string when supplied");
  await reject({ ...agentInput, provider: " " }, "bad-request", "provider must be a non-empty string when supplied");
  await deny({ ...agentInput, model: "unknown" });
  await deny({ ...agentInput, model: "Fixture model" });
  await deny({ ...agentInput, provider: "missing" });
  await deny({ ...agentInput, provider: "hidden", agentEnabled: true });
  providers = [{ ...grantedProvider, models: [...grantedProvider.models, { id: " fixture-model " }] }];
  await deny(agentInput);
  providers = [grantedProvider, other];
  await reject(agentInput, "bad-request", "Multiple authorized providers offer this model. Specify provider using decision_list_models.");
  assert.deepEqual(descriptions, []);
  providers = [other];
  await reject(agentInput, "credential-missing", "A required decision provider credential is missing");
  providers = [{ ...grantedProvider, baseUrl: "https://fixture-user@fixture.invalid" }];
  await deny(agentInput);
  assert.deepEqual(descriptions, ["MISSING_KEY"]);
  assert.deepEqual(resolutions, []);
  assert.deepEqual(outgoing, []);

  providers = [grantedProvider];
  nextProviders = [{ ...grantedProvider, baseUrl: "https://replacement.invalid", credentialRef: "REPLACEMENT_KEY" }];
  const before = reads;
  const mixed = await run.execute({ ...agentInput, model: " fixture-model ", questions: {
    ...input.questions, next: { type: "choice", instructions: "Next?", criteria: { test: "Test" } },
    risk: { type: "score", instructions: "Risk?", levels: ["low", "high"] }
  } });
  assert.equal(reads, before + 1);
  assert.deepEqual(resolutions, ["FIXTURE_KEY"]);
  assert.equal(outgoing[0].url, "https://fixture.invalid/decision");
  assert.equal(outgoing[0].body.model, "fixture-model");
  assert.deepEqual([mixed.provider, mixed.model], ["fixture", "fixture-model"]);
  assert.deepEqual(mixed.answers.map(({ id, type }) => [id, type]), [["ready", "noul"], ["next", "choice"], ["risk", "score"]]);
  assert.deepEqual(mixed.answers.map((answer) => answer[answer.type]), [0.5, "test", 0.7]);

  nextProviders = undefined;
  providers = [grantedProvider, other];
  assert.equal((await run.execute({ ...agentInput, provider: " fixture " })).provider, "fixture");
  const listed = await registered.get("decision_list_models").execute({});
  assert.equal(listed.models[0].ready, true);
  providers = [provider, other];
  await deny({ ...agentInput, provider: "fixture" });
  assert.equal(resolutions.length, 2);
  assert.equal(outgoing.length, 2);
});

test("agentCallsEnabled is optional, volatile, and never grants ungranted models", () => {
  const legacy = Config({ providers: [grantedProvider], defaultProvider: grantedProvider.id });
  const open = Config({ providers: [grantedProvider], defaultProvider: grantedProvider.id, agentCallsEnabled: true });
  const closed = Config({ providers: [grantedProvider], defaultProvider: grantedProvider.id, agentCallsEnabled: false });
  assert.equal(readField(legacy.agentCallsEnabled), undefined);
  assert.equal(readField(open.agentCallsEnabled), true);
  assert.equal(readField(closed.agentCallsEnabled), false);
  const catalogPairs = (config) => readAgentModelCatalog(config).map(({ provider, model }) => [provider, model]);
  assert.deepEqual(catalogPairs(legacy), [["fixture", "fixture-model"]]);
  assert.deepEqual(catalogPairs(open), [["fixture", "fixture-model"]]);
  assert.deepEqual(readAgentModelCatalog(closed), []);
  assert.equal(readProviders(closed)[0].models[0].agentEnabled, true);
  // Explicitly opening the switch does not authorize rows without their own true grant.
  assert.deepEqual(readAgentModelCatalog(Config({ providers: [provider], agentCallsEnabled: true })), []);
  const mixed = { providers: [{ ...provider, models: [
    { id: "on", label: "On", agentEnabled: true },
    { id: "string", label: "String", agentEnabled: "true" },
    { id: "one", label: "One", agentEnabled: 1 },
    { id: "off", label: "Off", agentEnabled: false }
  ] }], agentCallsEnabled: true };
  assert.deepEqual(readAgentModelCatalog(mixed).map(({ model }) => model), ["on"]);
});

test("live agentCallsEnabled closes discovery and direct runs with zero credential or network access", async (t) => {
  const registered = new Map();
  const descriptions = [];
  const resolutions = [];
  const outgoing = [];
  let callsEnabled;
  const ungranted = { ...provider, id: "ungranted", credentialRef: "UNGRANTED_KEY", models: [
    { id: "fixture-model", label: "Fixture model", agentEnabled: false },
    { id: "ungranted-model", label: "Ungranted model" }
  ] };
  const providers = [grantedProvider, ungranted];
  const config = {
    providers: { get: () => providers },
    agentCallsEnabled: { get: () => callsEnabled },
    defaultProvider: "fixture",
    defaultModels: { fixture: "fixture-model" }
  };
  apply({
    on() {},
    inject() {},
    tools: { register(tool) { registered.set(tool.name, tool); return () => registered.delete(tool.name); } },
    credentials: {
      describe(ref) { descriptions.push(ref); return { configured: ref === "FIXTURE_KEY" }; },
      resolve(ref) { resolutions.push(ref); return "offline-test-value"; }
    }
  }, config);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    outgoing.push({ url: String(url), body: JSON.parse(init.body) });
    return ok();
  });
  const list = registered.get("decision_list_models");
  const run = registered.get("decision_run");
  const expected = [{ provider: "fixture", model: "fixture-model", label: "Fixture model", ready: true }];
  const clear = () => { descriptions.length = 0; resolutions.length = 0; outgoing.length = 0; };
  const deny = async (args = agentInput) => assertToolFailure(run.execute(args), {
    code: "bad-config", message: "Decision provider configuration is invalid", details: {}
  });

  // When the master switch is absent, the existing grant stays active.
  assert.deepEqual((await list.execute({})).models, expected);
  assert.deepEqual([descriptions, resolutions, outgoing], [["FIXTURE_KEY"], [], []]);
  callsEnabled = false;
  clear();
  assert.deepEqual(await list.execute({}), { models: [] });
  await deny();
  await deny({ ...agentInput, agentCallsEnabled: true, agentEnabled: true });
  await deny({ ...agentInput, model: "ungranted-model", provider: "ungranted", agentCallsEnabled: true });
  await deny({ ...agentInput, provider: "ungranted" });
  assert.deepEqual([descriptions, resolutions, outgoing], [[], [], []]);
  assert.equal(providers[0].models[0].agentEnabled, true);
  assert.equal(ungranted.models[0].agentEnabled, false);

  callsEnabled = true;
  clear();
  // Reopening restores only the model that carries its own true grant.
  assert.deepEqual((await list.execute({})).models, expected);
  await deny({ ...agentInput, model: "fixture-model", provider: "ungranted", agentEnabled: true });
  await deny({ ...agentInput, model: "ungranted-model", agentEnabled: true });
  assert.deepEqual([descriptions, resolutions, outgoing], [["FIXTURE_KEY"], [], []]);
  const result = await run.execute({ ...agentInput, agentCallsEnabled: false, agentEnabled: true });
  assert.equal(result.provider, "fixture");
  assert.equal(result.model, "fixture-model");
  assert.deepEqual(result.answers, [{ id: "ready", type: "noul", noul: 0.5 }]);
  assert.equal(outgoing.length, 1);
  assert.equal(outgoing[0].url, "https://fixture.invalid/decision");
  assert.equal(outgoing[0].body.model, "fixture-model");
  assert.deepEqual(descriptions, ["FIXTURE_KEY", "FIXTURE_KEY"]);
  assert.deepEqual(resolutions, ["FIXTURE_KEY"]);

  callsEnabled = false;
  clear();
  assert.deepEqual(await list.execute({}), { models: [] });
  await deny();
  assert.deepEqual([descriptions, resolutions, outgoing], [[], [], []]);
});

test("manual panel still runs its default provider and remembered model while Agent calls are off", async (t) => {
  const panelProvider = {
    ...provider, id: "panel-default", baseUrl: "https://panel-default.invalid",
    credentialRef: "PANEL_KEY", models: [provider.models[0], { id: "panel-remembered", label: "Panel remembered" }]
  };
  const config = Config({
    providers: [grantedProvider, panelProvider],
    defaultProvider: panelProvider.id,
    defaultModels: { [panelProvider.id]: "panel-remembered" },
    agentCallsEnabled: false
  });
  assert.deepEqual(readAgentModelCatalog(config), []);
  const resolved = [];
  const runner = createDecisionRunner({ credentials: { resolve(ref) {
    resolved.push(ref); return "offline-test-value";
  } } }, config);
  const fetch = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), "https://panel-default.invalid/decision");
    assert.equal(JSON.parse(init.body).model, "panel-remembered");
    return ok();
  });
  const reply = await createDecisionBridge(createDecisionOperation(runner))(DECISION_RPC_ENDPOINT, input);
  assert.equal(reply.ok, true, JSON.stringify(reply));
  assert.equal(reply.value.provider, "panel-default");
  assert.equal(reply.value.model, "panel-remembered");
  assert.deepEqual(reply.value.answers, [{ id: "ready", type: "noul", noul: 0.5 }]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(resolved, ["PANEL_KEY"]);
});

test("decision_run cancellation during local credential status lookup prevents execution", async () => {
  const pending = Promise.withResolvers();
  const controller = new AbortController();
  let described = false;
  const tool = createDecisionTool(() => assert.fail("Operation called"), { credentials: { describe() {
    described = true;
    return pending.promise;
  } } }, { providers: [grantedProvider] });
  const result = assertToolFailure(tool.execute(agentInput, { signal: controller.signal }), {
    code: "cancelled", message: "Decision request was cancelled", details: {}
  });
  assert.equal(described, true);
  controller.abort();
  try {
    assert.notEqual(await Promise.race([result, nextTurn("pending")]), "pending");
    assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  } finally {
    pending.reject(new Error("late describe failure"));
    await nextTurn();
  }
});


test("valid direct and enveloped responses still normalize and provider failure is preserved", async () => {
  for (const body of [payload, { success: true, result: payload }]) {
    const result = await runDecision(request, options(async () => Response.json(body)));
    assert.deepEqual(result.answers, [{ id: "ready", type: "noul", noul: 0.5 }]);
  }
  await assert.rejects(runDecision(request, options(async () => Response.json({ success: false }), {
    providers: [{ ...provider, retryPolicy: "none" }]
  })), { code: "provider-error", status: 200 });
});

const providerAnswerQuestions = {
  readiness: question,
  next: { type: "choice", instructions: "Next?", criteria: { stay: "Stay", go: "Go", hold: "Hold" } },
  risk: { type: "score", instructions: "Risk?", criteria: ["Low", "High"] }
};

for (const [name, id, raw, expected] of [
  ["out-of-range score", "risk", { type: "score", score: 7 }, {}],
  ["out-of-range noul", "readiness", { type: "noul", noul: 1.25 }, {}],
  ["out-of-range probabilities", "next",
    { type: "choice", choice: "go", probabilities: { stay: -1, go: 2, hold: 0.5 } },
    { choice: "go", probabilities: { hold: 0.5 } }],
  ["unknown choice", "next", { type: "choice", choice: "other" }, {}],
  ["wrong answer type", "risk", { type: "noul", noul: 0.6 }, {}],
  ["wrong field for answer type", "risk", { type: "score", score: 0.4, noul: 0.6 },
    { score: 0.4 }],
  ["unknown choice probability key", "next", { type: "choice", choice: "go", probabilities: { go: 0.8, other: 0.2 } },
    { choice: "go", probabilities: { go: 0.8 } }],
  ["out-of-range score index", "risk", { type: "score", score: 0.4, probabilities: { 2: 1 }, legend: { 2: "Other" } },
    { score: 0.4 }]
]) {
  test(`panel filters ${name} and preserves valid answers in the same batch`, async () => {
    let requests = 0;
    const valid = { type: "noul", noul: 0.5 };
    const bridge = bridgeFor(options(async () => {
      requests++;
      return Response.json({ answers: { [id]: raw, control: valid } });
    }));
    const requested = providerAnswerQuestions[id];
    const reply = await bridge(DECISION_RPC_ENDPOINT, { ...input, questions: { [id]: requested, control: question } });
    assert.equal(requests, 1);
    assert.equal(reply.ok, true, JSON.stringify(reply));
    assert.deepEqual(JSON.parse(JSON.stringify(reply.value.answers)), [
      { id, type: requested.type, ...expected },
      { id: "control", ...valid }
    ]);
  });
}

test("eleven score levels keep index 10 and filter index 11 from probabilities and legend", async () => {
  const levels = Array.from({ length: 11 }, (_, index) => `Level ${index}`);
  const bridge = bridgeFor(options(async () => Response.json({ answers: {
    risk: { type: "score", score: 1, probabilities: { 10: 1, 11: 0 }, legend: { 10: levels[10], 11: "Other" } }
  } })));
  const reply = await bridge(DECISION_RPC_ENDPOINT, {
    ...input, questions: { risk: { type: "score", instructions: "Risk?", levels } }
  });
  assert.equal(reply.ok, true, JSON.stringify(reply));
  assert.deepEqual(JSON.parse(JSON.stringify(reply.value.answers)), [
    { id: "risk", type: "score", score: 1, probabilities: { 10: 1 }, legend: { 10: levels[10] } }
  ]);
});

test("panel and Agent preserve valid boundary values, unanswered questions and optional answer data", async () => {
  const questions = {
    ...providerAnswerQuestions,
    partial: providerAnswerQuestions.next,
    maximum: providerAnswerQuestions.risk,
    missing: question,
    unanswered: question
  };
  const body = {
    answers: {
      next: { type: "choice", choice: "go", probabilities: { stay: 0, go: 1 } },
      risk: { type: "score", score: 0, probabilities: { 0: 1, 1: 0 }, legend: { 0: "Low", 1: "High" } },
      readiness: { noul: 1 },
      partial: { type: "choice", choice: "stay", probabilities: { stay: 0.6 } },
      maximum: { type: "provider-extension", score: 1, confidence: 1 },
      unanswered: { type: "noul" },
      extra: { type: "noul", noul: 0 }
    },
    usage: { input_tokens: 11, output_tokens: 0 }
  };
  const expected = [
    { id: "readiness", type: "noul", noul: 1 },
    { id: "next", ...body.answers.next },
    { id: "risk", ...body.answers.risk },
    { id: "partial", ...body.answers.partial },
    { id: "maximum", type: "score", score: 1, confidence: 1 },
    { id: "missing", type: "noul" },
    { id: "unanswered", type: "noul" },
    { id: "extra", ...body.answers.extra }
  ];
  const fetchAnswer = (responseBody) => async () => Response.json(responseBody);
  const bridge = bridgeFor(options(fetchAnswer(body)));
  const panel = await bridge(DECISION_RPC_ENDPOINT, { ...input, questions });
  assert.equal(panel.ok, true, JSON.stringify(panel));
  const agent = await agentTool(operationFor(options(fetchAnswer({ success: true, result: body }))))
    .execute({ ...agentInput, questions });
  for (const result of [panel.value, agent]) {
    assert.deepEqual(JSON.parse(JSON.stringify(result.answers)), expected);
    assert.deepEqual(result.usage, body.usage);
  }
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
        try {
          const tool = agentTool(operationFor(opts), [{ ...clef, models: grantedProvider.models }]);
          return await tool.execute(agentInput, { signal: controller.signal });
        }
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
      const cancelled = { code: "cancelled", message: "Decision request was cancelled", details: {} };
      if (stage === "account") assert.deepEqual(JSON.parse(outcome.error.message), cancelled);
      else assert.deepEqual(outcome.error.details, {});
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

for (const secondId of ["fixture", "Invalid"]) {
  test(`pure Agent grant revocation is allowed across preflight and Loader validation for legacy ${secondId}`, () => {
    const base = savedAgentConfig(secondId);
    delete base.timeoutMs;
    base.providers[1].models = [{ id: "legacy-m", label: "Legacy M", agentEnabled: true }];
    const saved = structuredClone(base);
    const fiber = { rawConfig: saved, entry: { options: { config: saved } } };
    const { config, validate } = mountConfigValidation(base, fiber);
    const [first, second] = base.providers;
    const revokedSecond = { ...second, models: [{ id: "legacy-m", label: "Legacy M" }] };
    const revoked = { ...structuredClone(base), providers: [first, revokedSecond] };
    const revokedAndClosed = { ...structuredClone(revoked), agentCallsEnabled: false };

    // Pure revocation passes preflight and Loader re-validation.
    assert.equal(validate(revoked), revoked);
    assert.equal(validate(revokedAndClosed), revokedAndClosed);
    fiber.rawConfig = revokedAndClosed;
    fiber.entry.options.config = revokedAndClosed;
    assert.equal(validate(revokedAndClosed), revokedAndClosed);

    // Reset pre-write snapshot to test rejected mutations.
    fiber.rawConfig = saved;
    fiber.entry.options.config = saved;
    assert.throws(() => validate({ ...revoked, timeoutMs: 30000 }), /provider id/i);
    assert.throws(() => validate({ ...revoked, defaultProvider: "elsewhere" }), /provider id/i);
    assert.throws(() => validate({
      ...revoked,
      providers: [first, { ...revokedSecond, displayName: "Changed" }]
    }), /provider id/i);
    assert.throws(() => validate({
      ...revoked,
      providers: [first, { ...revokedSecond, models: [{ id: "legacy-m", label: "Renamed" }] }]
    }), /provider id/i);
    assert.throws(() => validate({
      ...revoked,
      providers: [{ ...first, models: [...first.models, { id: "new-m", label: "New", agentEnabled: true }] }, revokedSecond]
    }), /provider id/i);

    // Re-enabling switch while revoking is refused.
    const closedBase = { ...structuredClone(base), agentCallsEnabled: false };
    const closedSaved = structuredClone(closedBase);
    const closedFiber = { rawConfig: closedSaved, entry: { options: { config: closedSaved } } };
    const closedHost = mountConfigValidation(closedBase, closedFiber);
    assert.throws(() => closedHost.validate({
      ...structuredClone(closedBase),
      agentCallsEnabled: true,
      providers: [first, revokedSecond]
    }), /provider id/i);
    assert.equal(readField(config.agentCallsEnabled), true);
  });
}

// Round-4 P2-1: settings form candidates carry schema-defaulted provider rows while
// fiber.rawConfig stays sparse. Verify both preflight and Loader volatile stages.
function plainEffectiveConfig(raw) {
  const parsed = Config(structuredClone(raw));
  return Object.fromEntries(Object.entries(parsed)
    .map(([key, value]) => [key, readField(value)])
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, structuredClone(value)]));
}

function sparseLegacyRaw(secondId, { omitSwitch = false } = {}) {
  const raw = {
    providers: [
      { ...grantedProvider, models: [{ id: "m0", label: "M0", agentEnabled: true }] },
      { ...provider, id: secondId, displayName: "Legacy", credentialRef: "LEGACY_KEY", models: [{ id: "m1", label: "M1", agentEnabled: true }] },
      { ...provider, id: "third", displayName: "Third", credentialRef: "THIRD_KEY" }
    ],
    defaultProvider: "fixture"
  };
  delete raw.providers[0].retryPolicy;
  delete raw.providers[1].retryPolicy;
  delete raw.providers[2].models;
  if (!omitSwitch) raw.agentCallsEnabled = true;
  return raw;
}

function twoStageHost(raw) {
  const saved = structuredClone(raw);
  const fiber = { rawConfig: saved, entry: { options: { config: saved } } };
  const mounted = mountConfigValidation(raw, fiber);
  return { ...mounted, fiber, saved };
}

function assertTwoStagePasses(host, candidate, preSwitch, preProviders) {
  assert.equal(host.validate(candidate), candidate);
  assert.equal(readField(host.config.agentCallsEnabled), preSwitch);
  assert.deepEqual(readProviders(host.config), preProviders);
  // Loader replaces raw snapshots and resolves again before live refs move.
  host.fiber.rawConfig = candidate;
  host.fiber.entry.options.config = candidate;
  assert.equal(host.validate(candidate), candidate);
}

function effectiveRevokedProviders(raw, { revoke = true } = {}) {
  return plainEffectiveConfig(raw).providers.map((spec) => ({
    ...spec,
    models: spec.models.map((model) => {
      if (!revoke || model.agentEnabled !== true) return model;
      const { agentEnabled: _grant, ...rest } = model;
      return rest;
    })
  }));
}

for (const secondId of ["fixture", "Invalid"]) {
  for (const omitSwitch of [false, true]) {
    const label = omitSwitch ? "omitted switch, retryPolicy, models, timeoutMs" : "explicit switch, omitted retryPolicy/models/timeoutMs";

    test(`sparse raw + effective candidate allows pure grant revocation for ${secondId} (${label}) across two stages`, () => {
      const raw = sparseLegacyRaw(secondId, { omitSwitch });
      const host = twoStageHost(raw);
      const candidate = { ...structuredClone(raw), providers: effectiveRevokedProviders(raw) };
      assertTwoStagePasses(host, candidate, omitSwitch ? undefined : true, plainEffectiveConfig(raw).providers);
    });

    test(`sparse raw + effective candidate allows revoke and close for ${secondId} (${label}) across two stages`, () => {
      const raw = sparseLegacyRaw(secondId, { omitSwitch });
      const host = twoStageHost(raw);
      const candidate = { ...structuredClone(raw), providers: effectiveRevokedProviders(raw), agentCallsEnabled: false };
      assertTwoStagePasses(host, candidate, omitSwitch ? undefined : true, plainEffectiveConfig(raw).providers);
    });

    test(`sparse raw + effective candidate allows switch-only close for ${secondId} (${label}) across two stages`, () => {
      const raw = sparseLegacyRaw(secondId, { omitSwitch });
      const host = twoStageHost(raw);
      const candidate = { ...structuredClone(raw), providers: effectiveRevokedProviders(raw, { revoke: false }), agentCallsEnabled: false };
      assertTwoStagePasses(host, candidate, omitSwitch ? undefined : true, plainEffectiveConfig(raw).providers);
      assert.equal(readProviders(host.config).flatMap((row) => row.models).filter((m) => m.agentEnabled === true).length, 2, "closing switch must not rewrite model grants");
    });
  }
}

test("explicit full-field config allows pure revocation, revoke-and-close, and switch-only close for legacy rows", () => {
  for (const secondId of ["fixture", "Invalid"]) {
    const raw = sparseLegacyRaw(secondId);
    for (const row of raw.providers) if (!row.models) row.models = [];
    rowFill(raw);
    const preProviders = plainEffectiveConfig(raw).providers;
    const pure = { ...structuredClone(raw), providers: effectiveRevokedProviders(raw) };
    const both = { ...pure, agentCallsEnabled: false };
    const onlySwitch = { ...structuredClone(raw), agentCallsEnabled: false };
    assertTwoStagePasses(twoStageHost(raw), pure, true, preProviders);
    assertTwoStagePasses(twoStageHost(raw), both, true, preProviders);
    assertTwoStagePasses(twoStageHost(raw), onlySwitch, true, preProviders);
  }
  function rowFill(config) {
    for (const row of config.providers) {
      if (row.retryPolicy === undefined) row.retryPolicy = "default";
    }
    if (config.timeoutMs === undefined) config.timeoutMs = 30000;
    if (config.defaultModels === undefined) config.defaultModels = { jev: "jev-latest", clef: "clef" };
  }
});

test("sparse raw with effective-shaped providers still saves legitimate provider edits and repairs", () => {
  // Normal catalog save: raw omits retryPolicy, candidate carries effective defaults and a rename.
  const validRaw = sparseLegacyRaw("other");
  const validHost = twoStageHost(validRaw);
  const renamed = effectiveRevokedProviders(validRaw, { revoke: false });
  renamed[2].models = [{ id: "m3", label: "M3" }];
  renamed[0] = { ...renamed[0], displayName: "Renamed first" };
  const normalCandidate = { ...structuredClone(validRaw), providers: renamed };
  assertTwoStagePasses(validHost, normalCandidate, true, plainEffectiveConfig(validRaw).providers);

  // Repair an invalid legacy provider ID while also revoking its grant.
  const badRaw = sparseLegacyRaw("Invalid");
  const repairHost = twoStageHost(badRaw);
  const repaired = effectiveRevokedProviders(badRaw);
  repaired[1].id = "repaired";
  const repairCandidate = { ...structuredClone(badRaw), providers: repaired };
  assertTwoStagePasses(repairHost, repairCandidate, true, plainEffectiveConfig(badRaw).providers);
});

test("sparse raw + effective candidate still rejects smuggled changes during revocation or switch close", () => {
  for (const secondId of ["fixture", "Invalid"]) {
    for (const omitSwitch of [false, true]) {
      const raw = sparseLegacyRaw(secondId, { omitSwitch });
      const host = twoStageHost(raw);
      const [first, second, third] = effectiveRevokedProviders(raw);
      const revoked = { ...structuredClone(raw), providers: [first, second, third] };
      const invalid = /provider id/i;
      // Top-level defaults omitted in sparse raw must not be introduced explicitly.
      assert.throws(() => host.validate({ ...revoked, timeoutMs: 30000 }), invalid);
      assert.throws(() => host.validate({ ...revoked, defaultModels: { jev: "jev-latest", clef: "clef" } }), invalid);
      assert.throws(() => host.validate({ ...revoked, defaultProvider: "elsewhere" }), invalid);
      assert.throws(() => host.validate({ ...revoked, timeoutMs: 12345, agentCallsEnabled: false }), invalid);
      // Provider metadata, retryPolicy and model catalog cannot ride along.
      assert.throws(() => host.validate({
        ...revoked,
        providers: [first, { ...second, retryPolicy: "none" }, third]
      }), invalid);
      assert.throws(() => host.validate({
        ...revoked,
        providers: [first, { ...second, displayName: "Changed" }, third]
      }), invalid);
      assert.throws(() => host.validate({
        ...revoked,
        providers: [{ ...first, models: first.models.map((m) => ({ ...m, label: "Renamed" })) }, second, third]
      }), invalid);
      assert.throws(() => host.validate({
        ...revoked,
        providers: [first, { ...second, models: [...second.models, { id: "added", label: "Added" }] }, third]
      }), invalid);
      assert.throws(() => host.validate({
        ...revoked,
        providers: [{ ...first, models: [{ id: "new-grant", label: "New", agentEnabled: true }] }, second, third]
      }), invalid);
      // Removing a granted model row is catalog deletion, not grant revocation.
      assert.throws(() => host.validate({
        ...revoked,
        providers: [{ ...first, models: [] }, second, third]
      }), invalid);
      // Loader re-resolution still checks model grants against pre-write live refs.
      const granting = {
        ...revoked,
        providers: [{ ...first, models: [...first.models, { id: "extra-grant", label: "Extra", agentEnabled: true }] }, second, third]
      };
      host.fiber.rawConfig = granting;
      host.fiber.entry.options.config = granting;
      assert.throws(() => host.validate(granting), /provider id|Agent access/i);
    }
  }
});

// Round-4 P2-3: exercise the real client.js form against the real internal/config
// gate in client-harness with sparse raw storage and effective form snapshots.
const harnessBoxes = (tree) => [...uiElements(byUiId(tree, "dp-agent-models"))]
  .filter((node) => node.type === "input" && node.props.type === "checkbox");

for (const secondId of ["fixture", "Invalid"]) {
  test(`settings form pure revocation and revoke-close succeed for legacy ${secondId} with sparse raw`, async () => {
    // Pure revocation while raw master switch is omitted keeps the switch omitted.
    const raw = sparseLegacyRaw(secondId, { omitSwitch: true });
    const ui = setupClient(raw, { queued: true, effectiveSnapshot: true });
    assert.equal(ui.form.getSnapshot().value.providers[2].models.length, 0);
    assert.equal(Object.hasOwn(ui.hostValue().providers[2], "models"), false);

    harnessBoxes(ui.settings())[0].props.onChange({ target: { checked: false } });
    harnessBoxes(ui.settings())[1].props.onChange({ target: { checked: false } });
    byUiId(ui.settings(), "dp-agent-save").props.onClick();
    await nextTurn();
    await nextTurn();

    assert.equal(ui.refusals.length, 0);
    assert.match(uiText(ui.settings()), /agentSaved/);
    assert.equal(Object.hasOwn(ui.hostValue(), "agentCallsEnabled"), false);
    assert.equal(Object.hasOwn(ui.hostValue(), "timeoutMs"), false);
    assert.equal(readAgentModelCatalog(ui.hostValue()).length, 0);
    assert.deepEqual(ui.hostValue().providers[2].models, []);

    // Now revoke remaining grant and close the master switch at the same time.
    const raw2 = sparseLegacyRaw(secondId, { omitSwitch: true });
    const ui2 = setupClient(raw2, { queued: true, effectiveSnapshot: true });
    harnessBoxes(ui2.settings())[0].props.onChange({ target: { checked: false } });
    byUiId(ui2.settings(), "dp-agent-calls-enabled").props.onChange({ target: { checked: false } });
    byUiId(ui2.settings(), "dp-agent-save").props.onClick();
    await nextTurn();
    await nextTurn();
    assert.equal(ui2.refusals.length, 0);
    assert.match(uiText(ui2.settings()), /agentSaved/);
    assert.equal(ui2.hostValue().agentCallsEnabled, false);
    assert.equal(Object.hasOwn(ui2.hostValue(), "timeoutMs"), false);
  });

  test(`settings form switch-only close preserves grants for legacy ${secondId} with sparse raw`, async () => {
    const raw = sparseLegacyRaw(secondId, { omitSwitch: true });
    const ui = setupClient(raw, { queued: true, effectiveSnapshot: true });
    byUiId(ui.settings(), "dp-agent-calls-enabled").props.onChange({ target: { checked: false } });
    byUiId(ui.settings(), "dp-agent-save").props.onClick();
    await nextTurn();
    await nextTurn();
    assert.equal(ui.refusals.length, 0);
    assert.match(uiText(ui.settings()), /agentSaved/);
    assert.equal(ui.hostValue().agentCallsEnabled, false);
    assert.equal(ui.hostValue().providers[0].models[0].agentEnabled, true);
    assert.equal(ui.hostValue().providers[1].models[0].agentEnabled, true);
  });
}

test("harness Host gate rejects smuggled fields on sparse legacy raw and allows normal valid saves", async () => {
  const raw = sparseLegacyRaw("Invalid", { omitSwitch: true });
  const ui = setupClient(raw, { queued: true, effectiveSnapshot: true });
  const effectiveProviders = plainEffectiveConfig(raw).providers;
  const revokedProviders = effectiveRevokedProviders(raw);
  const before = structuredClone(ui.hostValue());

  assert.equal(await ui.form.mutate([
    { op: "set", path: ["providers"], value: revokedProviders },
    { op: "set", path: ["timeoutMs"], value: 30000 }
  ]), false);
  assert.equal(await ui.form.mutate([
    { op: "set", path: ["providers"], value: effectiveProviders.map((p, i) => i === 1 ? { ...p, retryPolicy: "none" } : p) },
    { op: "set", path: ["agentCallsEnabled"], value: false }
  ]), false);
  assert.equal(ui.refusals.length, 2);
  assert.deepEqual(ui.hostValue(), before);

  // Repairing the invalid provider ID saves through validateProviderList.
  const repairedProviders = effectiveProviders.map((p, i) => i === 1 ? { ...p, id: "repaired" } : p);
  assert.equal(await ui.form.mutate([
    { op: "set", path: ["providers"], value: repairedProviders }
  ], ui.form.getSnapshot().revision), true);
  assert.deepEqual(ui.hostValue().providers.map((p) => p.id), ["fixture", "repaired", "third"]);
});


// Round-5 review P2: retained external raw (failed YAML update) and unmatched
// switch values must fail closed back to validateProviderList, never fall through.
test("retained external raw fails closed on smuggled defaults across preflight and retained Loader checks", () => {
  for (const secondId of ["fixture", "Invalid"]) {
    const raw = sparseLegacyRaw(secondId, { omitSwitch: false });
    const retained = {
      ...structuredClone(raw),
      timeoutMs: 45000,
      defaultModels: { jev: "external-model" }
    };
    const host = twoStageHost(raw);
    const effBase = effectiveRevokedProviders(raw);
    const grantRevoked = effBase.map((p) => ({
      ...p,
      models: p.models.map(({ agentEnabled: _g, ...rest }) => rest)
    }));
    const invalid = /provider id/i;
    const smuggled = [
      { ...structuredClone(raw), providers: grantRevoked, timeoutMs: 30000 },
      { ...structuredClone(raw), providers: grantRevoked, defaultModels: { jev: "jev-latest", clef: "clef" } },
      { ...structuredClone(raw), providers: grantRevoked, defaultProvider: "fixture", timeoutMs: 30000 },
      { ...structuredClone(raw), providers: grantRevoked }
    ];
    for (const candidate of smuggled) {
      host.fiber.rawConfig = structuredClone(retained);
      host.fiber.entry.options.config = host.fiber.rawConfig;
      assert.throws(() => host.validate(candidate), invalid, "preflight must refuse retained external raw");
      assert.equal(host.fiber.rawConfig.timeoutMs, 45000);
      assert.throws(() => host.validate(candidate), invalid, "retained raw re-check must also refuse");
      assert.equal(readField(host.config.agentCallsEnabled), true);
    }
  }
});

test("unmatched agentCallsEnabled third value in rawConfig fails closed across preflight and re-check", () => {
  for (const secondId of ["fixture", "Invalid"]) {
    const raw = sparseLegacyRaw(secondId, { omitSwitch: false });
    const host = twoStageHost(raw);
    const grantRevoked = effectiveRevokedProviders(raw).map((p) => ({
      ...p,
      models: p.models.map(({ agentEnabled: _g, ...rest }) => rest)
    }));
    const pure = { ...structuredClone(raw), providers: grantRevoked };
    const closed = { ...pure, agentCallsEnabled: false };
    const invalid = /provider id/i;
    for (const thirdValue of ["stale", null, 1]) {
      for (const candidate of [pure, closed]) {
        host.fiber.rawConfig = { ...structuredClone(raw), agentCallsEnabled: thirdValue };
        assert.throws(() => host.validate(candidate), invalid);
        assert.throws(() => host.validate(candidate), invalid);
      }
    }
    assert.throws(() => host.validate({ ...pure, agentCallsEnabled: "off" }), invalid);
    assert.throws(() => host.validate({ ...pure, agentCallsEnabled: null }), invalid);
  }
});

test("clean pre-write raw and candidate raw states still pass pure revocation across preflight and Loader", () => {
  for (const secondId of ["fixture", "Invalid"]) {
    const raw = sparseLegacyRaw(secondId, { omitSwitch: false });
    const host = twoStageHost(raw);
    const grantRevoked = effectiveRevokedProviders(raw).map((p) => ({
      ...p,
      models: p.models.map(({ agentEnabled: _g, ...rest }) => rest)
    }));
    const pure = { ...structuredClone(raw), providers: grantRevoked };
    assertTwoStagePasses(host, pure, true, plainEffectiveConfig(raw).providers);

    const hostLoader = twoStageHost(raw);
    hostLoader.fiber.rawConfig = structuredClone(pure);
    assert.equal(hostLoader.validate(pure), pure);
    assert.equal(readField(hostLoader.config.agentCallsEnabled), true);

    const rawOmit = sparseLegacyRaw(secondId, { omitSwitch: true });
    const hostOmit = twoStageHost(rawOmit);
    assertTwoStagePasses(hostOmit, { ...structuredClone(rawOmit), providers: grantRevoked }, undefined, plainEffectiveConfig(rawOmit).providers);
  }
});

// Round-5 review P3: explicit retryPolicy:null / models:null are writes, not omitted defaults.
for (const secondId of ["fixture", "Invalid"]) {
  test(`sparse raw rejects retryPolicy:null and models:null in revocation exceptions across two stages for ${secondId}`, () => {
    const raw = sparseLegacyRaw(secondId, { omitSwitch: true });
    const invalid = /provider id/i;
    const baseProviders = effectiveRevokedProviders(raw);
    const grantRevoked = baseProviders.map((p) => ({
      ...p,
      models: p.models.map(({ agentEnabled: _g, ...rest }) => rest)
    }));

    const nullRetryPure = { ...structuredClone(raw), providers: grantRevoked.map((p, i) => i === 1 ? { ...p, retryPolicy: null } : p) };
    const nullRetryClose = {
      ...nullRetryPure,
      providers: baseProviders.map((p, i) => i === 1 ? { ...p, retryPolicy: null } : p),
      agentCallsEnabled: false
    };
    const nullModelsClose = {
      ...structuredClone(raw),
      providers: baseProviders.map((p, i) => i === 2 ? { ...p, models: null } : p),
      agentCallsEnabled: false
    };
    const nullModelsPure = {
      ...structuredClone(raw),
      providers: [...grantRevoked.slice(0, 2), { ...baseProviders[2], models: null }]
    };

    for (const candidate of [nullRetryPure, nullRetryClose, nullModelsClose, nullModelsPure]) {
      const host = twoStageHost(raw);
      assert.throws(() => host.validate(candidate), invalid);
      host.fiber.rawConfig = candidate;
      host.fiber.entry.options.config = candidate;
      assert.throws(() => host.validate(candidate), invalid);
      assert.equal(Object.hasOwn(host.fiber.rawConfig, "timeoutMs"), false);
    }

    const omittedHost = twoStageHost(raw);
    assertTwoStagePasses(omittedHost, { ...structuredClone(raw), providers: grantRevoked }, undefined, plainEffectiveConfig(raw).providers);
    const explicitDefaultHost = twoStageHost(raw);
    const withDefaults = {
      ...structuredClone(raw),
      providers: grantRevoked.map((p) => ({ ...p, retryPolicy: "default" })),
      agentCallsEnabled: false
    };
    assertTwoStagePasses(explicitDefaultHost, withDefaults, undefined, plainEffectiveConfig(raw).providers);
  });
}
