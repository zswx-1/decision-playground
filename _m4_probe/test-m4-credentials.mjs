/**
 * R3 credential regression suite (review #3, #4, #6).
 *
 * Three defects this suite is built to reproduce before the fix:
 *
 *  #3 Derivation collision: the reference tail normalizes `-`, `.`, `__` all to
 *     `_`, so `a-b` and `a_b` used to share one `DECISION_PLAYGROUND_A_B_API_KEY`.
 *     Two legal rows then read and delete one credential.
 *  #4 Divergent resolution: the client preferred a conforming persisted
 *     `credentialRef` while the Host always re-derived from the id, so the
 *     settings page showed "saved" for a reference the runner never read.
 *  #6 Silent delete residue: provider deletion ignored `credentials.unset()`
 *     results, leaving ownerless secrets with no notice and no retry.
 *
 * Every assertion is written so the *old* bundle fails it (red) and the fixed
 * bundle passes it (green); the matrix in Part 2 is the forced equivalence
 * contract between the Host resolver and the Client resolver (the bundle
 * architecture cannot share one synchronous module, see DESIGN §8.18 R3).
 *
 * Usage: node test-m4-credentials.mjs [file-url-or-path-to-index.js]
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget
} from '../_probe_shared/probe-report.mjs';

installExitGuards('m4-test-credentials');
const hostTarget = resolveTarget(process.argv[2], installedTargetUrl('index.js'));
describeTarget(hostTarget, { probe: 'm4-test-credentials' });
const clientUrl = new URL('./client.js', hostTarget).href;
const host = await import(hostTarget);
const source = readFileSync(new URL(clientUrl), 'utf8');

const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isFn = (object, name) => object !== null && typeof object === 'object' && typeof object[name] === 'function';
const REF = /^[A-Za-z_][A-Za-z0-9_]*$/;
const hash6 = (id) => createHash('sha256').update(String(id), 'utf8').digest('hex').slice(0, 6);
const segment = (id) => String(id).toUpperCase().replace(/[^A-Z0-9]/g, '_') || 'PROVIDER';
const expectedRef = (id, tail = 'API_KEY') => `DECISION_PLAYGROUND_${segment(id)}_${hash6(id)}_${tail}`;

/* ---------- Part 1: Host reference derivation (#3) ---------- */

check('Host exports apiKeyRef / accountIdRef', isFn(host, 'apiKeyRef') && isFn(host, 'accountIdRef'));
if (isFn(host, 'apiKeyRef')) {
  check('apiKeyRef carries the sha256 prefix', host.apiKeyRef('acme-gateway') === expectedRef('acme-gateway'), host.apiKeyRef('acme-gateway'));
  check('accountIdRef carries the sha256 prefix', host.accountIdRef('clef-2') === expectedRef('clef-2', 'ACCOUNT_ID'), host.accountIdRef('clef-2'));
  const collisionIds = ['a-b', 'a_b', 'a.b', 'a__b', 'a-b-2', 'a_b_2', 'a.b.2'];
  const keyRefs = collisionIds.map((id) => host.apiKeyRef(id));
  const accountRefs = collisionIds.map((id) => host.accountIdRef(id));
  check('#3 a-b vs a_b derive different key refs', keyRefs[0] !== keyRefs[1], `${keyRefs[0]} vs ${keyRefs[1]}`);
  check('#3 a-b vs a_b derive different account refs', accountRefs[0] !== accountRefs[1], `${accountRefs[0]} vs ${accountRefs[1]}`);
  check('#3 dash/dot/underscore matrix is pairwise unique', new Set(keyRefs).size === collisionIds.length, JSON.stringify(keyRefs));
  check('#3 every derived key ref satisfies the credential grammar', keyRefs.every((ref) => REF.test(ref)), JSON.stringify(keyRefs.filter((ref) => !REF.test(ref))));
  check('#3 hash6 is the first six sha256 hex digits', Array.isArray(collisionIds) && collisionIds.every((id) => host.apiKeyRef(id).includes(`_${hash6(id)}_`)), JSON.stringify(collisionIds.map((id) => [id, host.apiKeyRef(id)])));
}
check('Host exports credentialHash6', isFn(host, 'credentialHash6'));
if (isFn(host, 'credentialHash6')) {
  const ids = ['a-b', 'a_b', 'a.b', 'a__b', 'ACME-2', 'clef-2'];
  check('Host hash6 equals node:crypto sha256 prefix', ids.every((id) => host.credentialHash6(id) === hash6(id)), JSON.stringify(ids.map((id) => [id, host.credentialHash6(id), hash6(id)])));
}

/* #4 Host effective-reference resolver. */
const customStored = { id: 'acme', kind: 'system-one', credentialRef: 'CUSTOM_ALIAS' };
check('Host exports providerCredentialRefsFor', isFn(host, 'providerCredentialRefsFor'));
if (isFn(host, 'providerCredentialRefsFor')) {
  const builtin = host.providerCredentialRefsFor({ id: 'clef', kind: 'clef', credentialRef: 'CUSTOM_ALIAS', extraCredentialRef: 'OTHER_ALIAS' });
  check('#4 native clef keeps the shared Cloudflare refs', builtin.credentialRef === 'CLOUDFLARE_AUTH_TOKEN' && builtin.extraCredentialRef === 'CLOUDFLARE_ACCOUNT_ID', JSON.stringify(builtin));
  const stored = host.providerCredentialRefsFor(customStored);
  check('#4 a persisted conforming ref wins over derivation', stored.credentialRef === 'CUSTOM_ALIAS', JSON.stringify(stored));
  const sharedOnCustom = host.providerCredentialRefsFor({ id: 'acme', kind: 'system-one', credentialRef: 'CLOUDFLARE_AUTH_TOKEN' });
  check('#4 a shared ref on a non-native row is ignored and derived', sharedOnCustom.credentialRef !== 'CLOUDFLARE_AUTH_TOKEN' && REF.test(sharedOnCustom.credentialRef), JSON.stringify(sharedOnCustom));
  const invalid = host.providerCredentialRefsFor({ id: 'acme', kind: 'system-one', credentialRef: 'bad-ref' });
  check('#4 a non-conforming persisted ref is ignored and derived', invalid.credentialRef === host.apiKeyRef('acme'), JSON.stringify(invalid));
}

/* ---------- Part 2: Client resolver, forced equivalence matrix (#3 + #4) ---------- */

const stubReact = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {}
};
function loadContribution() {
  let contribution = null;
  const styleNode = { setAttribute() {}, textContent: '', remove() {} };
  globalThis.window = { __ModuleLoader__: { load: (entry) => { contribution = entry; } }, confirm: () => true };
  globalThis.document = { createElement: () => styleNode, head: { appendChild() {} } };
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true });
  new Function('window', 'document', 'navigator', source)(globalThis.window, globalThis.document, globalThis.navigator);
  return contribution;
}
const contribution = loadContribution();
const clientApi = contribution === null ? undefined : contribution.factory((name) => {
  if (name === 'react') return stubReact;
  throw new Error('unexpected require: ' + name);
});
check('client bundle exposes resolveCredentialRefs and credentialHash6', isFn(clientApi, 'resolveCredentialRefs') && isFn(clientApi, 'credentialHash6'));
if (isFn(clientApi, 'resolveCredentialRefs') && isFn(host, 'providerCredentialRefsFor')) {
  const matrix = [
    { id: 'clef', kind: 'clef' },
    { id: 'clef', kind: 'clef', credentialRef: 'CUSTOM_ALIAS', extraCredentialRef: 'OTHER_ALIAS' },
    { id: 'clef-2', kind: 'clef' },
    { id: 'clef-2', kind: 'clef', extraCredentialRef: 'CUSTOM_ACCOUNT' },
    { id: 'clef-2', kind: 'clef', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID' },
    { id: 'a-b', kind: 'system-one' },
    { id: 'a_b', kind: 'system-one' },
    { id: 'a.b', kind: 'system-one' },
    { id: 'a__b', kind: 'system-one' },
    { id: 'acme', kind: 'system-one', credentialRef: 'CUSTOM_ALIAS' },
    { id: 'acme', kind: 'system-one', credentialRef: 'CLOUDFLARE_AUTH_TOKEN' },
    { id: 'acme', kind: 'system-one', credentialRef: 'bad-ref' },
    { id: 'acme', kind: 'system-one', credentialRef: '' },
    { id: 'jev', kind: 'jev', credentialRef: 'DECISION_PLAYGROUND_JEV_API_KEY' },
    { id: 'bad id', kind: 'system-one' }
  ];
  const divergences = [];
  for (const spec of matrix) {
    const hostRefs = JSON.stringify(host.providerCredentialRefsFor(spec));
    const clientRefs = JSON.stringify(clientApi.resolveCredentialRefs(spec));
    if (hostRefs !== clientRefs) divergences.push({ spec, hostRefs, clientRefs });
  }
  check('#4 Host and Client resolve every matrix row byte-identically', divergences.length === 0, JSON.stringify(divergences));
  if (isFn(host, 'credentialHash6') && isFn(clientApi, 'credentialHash6')) {
    const ids = ['a-b', 'a_b', 'a.b', 'a__b', 'acme', 'clef-2', 'a-very-long-provider-id-with.dots_and-dashes', 'é-测试', 'a b'];
    const hashDiff = ids.filter((id) => host.credentialHash6(id) !== clientApi.credentialHash6(id));
    check('#4 Host and Client hash6 agree on every id', hashDiff.length === 0, JSON.stringify(hashDiff));
  }
  const collisionRows = ['a-b', 'a_b', 'a.b', 'a__b'].map((id) => clientApi.resolveCredentialRefs({ id, kind: 'system-one' }).credentialRef);
  check('#3 Client a-b vs a_b refs are pairwise unique', new Set(collisionRows).size === collisionRows.length, JSON.stringify(collisionRows));
}

/* ---------- Part 3: host runtime reads the persisted reference (#4) ---------- */

if (isFn(host, 'runDecision')) {
  async function probeRun(spec, resolvable) {
    const seen = [];
    let failure;
    try {
      await host.runDecision(
        { provider: spec.id, state: 'probe state', questions: { q1: { type: 'noul', instructions: 'answer' } } },
        {
          providers: [{ baseUrl: 'https://gateway.example/v1', endpoint: '/v1/systemone', ...spec, models: [{ label: 'm', id: 'm' }] }],
          defaultModels: {},
          timeoutMs: 50,
          resolveCredential: async (ref) => {
            seen.push(ref);
            return resolvable.includes(ref) ? { value: 'FAKE_PROBE_KEY' } : undefined;
          },
          fetch: async () => { throw new Error('probe network disabled'); }
        }
      );
    } catch (error) {
      failure = error;
    }
    return { seen, failure };
  }
  const storedRun = await probeRun({ id: 'acme', kind: 'system-one', credentialRef: 'CUSTOM_ALIAS' }, ['CUSTOM_ALIAS']);
  check('#4 runner reads CUSTOM_ALIAS exactly as the settings page shows', storedRun.seen.includes('CUSTOM_ALIAS') && !storedRun.seen.includes(host.apiKeyRef('acme')), JSON.stringify({ seen: storedRun.seen, code: storedRun.failure?.code }));
  const nativeRun = await probeRun(
    { id: 'clef', kind: 'clef', credentialRef: 'CUSTOM_ALIAS', extraCredentialRef: 'OTHER_ALIAS', endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}' },
    ['CLOUDFLARE_AUTH_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']
  );
  check('#4 native clef still reads the shared Cloudflare references', nativeRun.seen.includes('CLOUDFLARE_AUTH_TOKEN') && nativeRun.seen.includes('CLOUDFLARE_ACCOUNT_ID') && !nativeRun.seen.includes('CUSTOM_ALIAS'), JSON.stringify(nativeRun.seen));
}

/* ---------- harness: tiny hooks runtime + credential RPC double ---------- */

function createHarness(snapshotValue, configuredRefs, unsetBehavior) {
  let loaded = null;
  const hookState = [];
  const effectDeps = [];
  let hookIndex = 0;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: (initial) => {
      const slot = hookIndex;
      hookIndex += 1;
      if (!(slot in hookState)) hookState[slot] = typeof initial === 'function' ? initial() : initial;
      return [hookState[slot], (next) => { hookState[slot] = typeof next === 'function' ? next(hookState[slot]) : next; }];
    },
    useEffect: (effect, deps) => {
      const slot = hookIndex;
      hookIndex += 1;
      const previous = effectDeps[slot];
      const unchanged = previous !== undefined && Array.isArray(deps) && Array.isArray(previous.deps)
        && deps.length === previous.deps.length && deps.every((value, index) => Object.is(value, previous.deps[index]));
      if (unchanged) return;
      if (previous !== undefined && typeof previous.cleanup === 'function') previous.cleanup();
      effectDeps[slot] = { deps: Array.isArray(deps) ? deps.slice() : undefined, cleanup: effect() };
    }
  };
  const styleNode = { setAttribute() {}, textContent: '', remove() {} };
  globalThis.window = { __ModuleLoader__: { load: (entry) => { loaded = entry; } }, confirm: () => true };
  globalThis.document = { createElement: () => styleNode, head: { appendChild() {} } };
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true });
  new Function('window', 'document', 'navigator', source)(globalThis.window, globalThis.document, globalThis.navigator);
  const api = loaded.factory((name) => {
    if (name === 'react') return react;
    throw new Error('unexpected require: ' + name);
  });
  const snapshot = { status: 'ready', writable: true, value: snapshotValue };
  const mutateOps = [];
  const setCalls = [];
  const unsetCalls = [];
  const describeCalls = [];
  let face = null;
  const behavior = unsetBehavior ?? (() => ({ ok: true }));
  const listeners = new Set();
  const publish = () => { for (const listener of listeners) listener(); };
  const ctx = {
    effect: (factory) => { const cleanup = factory(); return () => { if (typeof cleanup === 'function') cleanup(); }; },
    locale: { bind: () => (key) => 'T:' + key, register: () => () => {} },
    configForms: {
      get: () => ({
        getSnapshot: () => snapshot,
        subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        mutate: async (ops) => {
          mutateOps.push(ops);
          const next = { ...snapshot.value };
          for (const op of ops) {
            if (op.op === 'set' && Array.isArray(op.path) && op.path.length === 1) next[op.path[0]] = op.value;
          }
          // A real store refuses a candidate the Host write gate rejects. The
          // retry path now re-reads the current providers, so the probe has to
          // apply successful writes just like the settings page.
          const problem = isFn(host, 'validateProviderList') ? host.validateProviderList(next.providers) : undefined;
          if (problem !== undefined) return false;
          snapshot.value = next;
          publish();
          return true;
        }
      })
    },
    remote: {
      credentials: {
        describe: async (refs) => {
          describeCalls.push(refs);
          const value = {};
          for (const ref of refs) {
            if (configuredRefs.includes(ref)) value[ref] = { configured: true, source: 'stored', writable: true };
          }
          return { ok: true, value };
        },
        set: async (ref, value) => { setCalls.push([ref, value]); return { ok: true }; },
        unset: async (ref) => { unsetCalls.push(ref); return behavior(ref); }
      }
    },
    slots: {
      inject: (name, provide) => { provide(); return () => {}; },
      register: (options, component) => {
        face = { ...(typeof options.inject === 'function' ? options.inject() : {}), component };
        return () => {};
      }
    }
  };
  api.apply(ctx);
  return {
    mutateOps,
    setCalls,
    unsetCalls,
    describeCalls,
    api,
    render() { hookIndex = 0; return face.component({ ...face, view: 'page' }); }
  };
}

function walk(node, visit) {
  if (node === null || node === undefined) return;
  if (Array.isArray(node)) { for (const child of node) walk(child, visit); return; }
  if (typeof node !== 'object') return;
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}
function findAll(root, predicate) {
  const found = [];
  walk(root, (node) => { if (predicate(node)) found.push(node); });
  return found;
}
function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (node === null || node === undefined) return '';
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (typeof node !== 'object') return '';
  return (node.children ?? []).map(textOf).join(' ');
}
const byText = (root, text) => findAll(root, (node) => node.type === 'button' && textOf(node).includes(text))[0];
const byId = (root, id) => findAll(root, (node) => node.props?.id === id)[0];

function providerRow(id, kind, extra = {}) {
  return {
    id,
    kind,
    displayName: 'Provider ' + id,
    baseUrl: 'https://gateway.example/v1',
    endpoint: kind === 'clef' ? '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}' : '/v1/systemone',
    retryPolicy: 'default',
    models: [{ label: 'm', id: 'm' }],
    ...extra
  };
}
const snapshotValue = (providers) => ({ defaultProvider: providers[0]?.id ?? '', defaultModels: {}, timeoutMs: 30000, providers });

/* ---------- Part 4: #3 the settings page and deletion keep two colliding ids apart ---------- */

{
  const rows = [providerRow('a-b', 'system-one'), providerRow('a_b', 'system-one')];
  const harness = createHarness(snapshotValue(rows), []);
  let tree = harness.render();
  await sleep(10);
  tree = harness.render();
  const asked = harness.describeCalls.at(-1) ?? [];
  const hostA = isFn(host, 'providerCredentialRefsFor') ? host.providerCredentialRefsFor(rows[0]).credentialRef : expectedRef('a-b');
  const hostB = isFn(host, 'providerCredentialRefsFor') ? host.providerCredentialRefsFor(rows[1]).credentialRef : expectedRef('a_b');
  check('#3 describe asks two distinct refs for a-b and a_b', asked.includes(hostA) && asked.includes(hostB) && hostA !== hostB, JSON.stringify({ asked, hostA, hostB }));
  const deletes = findAll(tree, (node) => node.type === 'button' && textOf(node) === 'T:remove');
  check('#3 both rows are independently deletable', deletes.length === 2, 'n=' + deletes.length);
  if (deletes.length === 2) {
    deletes[0].props.onClick();
    await sleep(10);
    const unsets = harness.unsetCalls.slice();
    check('#3 deleting a-b never unsets the a_b reference', unsets.includes(hostA) && !unsets.includes(hostB), JSON.stringify({ unsets, hostA, hostB }));
  }
}

/* ---------- Part 5: #4 the settings page shows and saves the reference the runner reads ---------- */

{
  const rows = [providerRow('acme', 'system-one', { credentialRef: 'CUSTOM_ALIAS' })];
  const harness = createHarness(snapshotValue(rows), ['CUSTOM_ALIAS']);
  let tree = harness.render();
  await sleep(10);
  tree = harness.render();
  check('#4 describe asks the persisted CUSTOM_ALIAS', (harness.describeCalls.at(-1) ?? []).includes('CUSTOM_ALIAS'), JSON.stringify(harness.describeCalls.at(-1)));
  check('#4 the row shows "saved" for CUSTOM_ALIAS', textOf(tree).includes('T:credStored'), textOf(tree).slice(0, 300));
  byText(tree, 'T:edit').props.onClick();
  tree = harness.render();
  check('#4 the editor shows CUSTOM_ALIAS as the reference', textOf(tree).includes('CUSTOM_ALIAS'), textOf(tree).slice(0, 400));
  byText(tree, 'T:save').props.onClick();
  await sleep(10);
  const savedProviders = harness.mutateOps.at(-1)?.find((op) => op.path?.[0] === 'providers')?.value ?? [];
  check('#4 saving keeps CUSTOM_ALIAS instead of re-deriving', savedProviders.find((provider) => provider.id === 'acme')?.credentialRef === 'CUSTOM_ALIAS', JSON.stringify(savedProviders.map((provider) => provider.credentialRef)));
}

/* ---------- Part 6: #6 deletion reports failed unset with names + retry ---------- */

{
  const row = providerRow('clef-2', 'clef');
  const refs = isFn(host, 'providerCredentialRefsFor')
    ? host.providerCredentialRefsFor(row)
    : { credentialRef: expectedRef('clef-2'), extraCredentialRef: expectedRef('clef-2', 'ACCOUNT_ID') };
  const failing = new Set([refs.extraCredentialRef]);
  const harness = createHarness(snapshotValue([row]), [], (ref) => (failing.has(ref) ? { ok: false } : { ok: true }));
  let tree = harness.render();
  await sleep(10);
  tree = harness.render();
  const deleteButton = findAll(tree, (node) => node.type === 'button' && textOf(node) === 'T:remove')[0];
  check('#6 delete control present', deleteButton !== undefined);
  if (deleteButton !== undefined) {
    deleteButton.props.onClick();
    await sleep(20);
    tree = harness.render();
    await sleep(10);
    tree = harness.render();
    check('#6 a failed unset is not silent', textOf(tree).includes('T:credentialCleanupFailed'), textOf(tree).slice(0, 400));
    check('#6 the residue lists the failed ref by name', textOf(tree).includes(refs.extraCredentialRef), textOf(tree).slice(0, 400));
    check('#6 the residue never lists the succeeded ref', !textOf(tree).includes(refs.credentialRef) || refs.credentialRef === refs.extraCredentialRef, textOf(tree).slice(0, 400));
    check('#6 a retry control is offered', byText(tree, 'T:retryCredentialCleanup') !== undefined);
    const retry = byText(tree, 'T:retryCredentialCleanup');
    if (retry !== undefined) {
      failing.clear();
      const before = harness.unsetCalls.length;
      retry.props.onClick();
      await sleep(20);
      tree = harness.render();
      await sleep(10);
      tree = harness.render();
      check('#6 retry re-attempts only the failed ref', harness.unsetCalls.slice(before).includes(refs.extraCredentialRef) && !harness.unsetCalls.slice(before).includes(refs.credentialRef), JSON.stringify(harness.unsetCalls.slice(before)));
      check('#6 a successful retry clears the residue', !textOf(tree).includes('T:credentialCleanupFailed') && byText(tree, 'T:retryCredentialCleanup') === undefined, textOf(tree).slice(0, 400));
    }
  }
  check('locales state that configuration deletion and credential clearing are not atomic', source.includes('非原子') && /not atomic/i.test(source));
}

finish(results);
