/**
 * Mount-level check of the installed client half: slot registration, both views,
 * the flat create form, the R4 credential-field layout, the R5 preset / custom
 * chooser, and R6 per-row credential independence.
 *
 * Usage: node test-client-mount.mjs [file-url-or-path]
 * Defaults to the client half installed into the test profile; pass a file URL
 * or path as argv[2] to check the source bundle before installing it.
 */
import { createHash } from 'node:crypto';
import { describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget } from '../_probe_shared/probe-report.mjs';

installExitGuards('m2-test-client-mount');
const target = resolveTarget(process.argv[2], installedTargetUrl('client.js'));
describeTarget(target, { probe: 'm2-test-client-mount' });

const NL = String.fromCharCode(10);
const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// R3: derived references append the first six sha256 hex digits of the original id.
const hash6 = (id) => createHash('sha256').update(String(id), 'utf8').digest('hex').slice(0, 6);
const refOf = (id, tail = 'API_KEY') => `DECISION_PLAYGROUND_${String(id).toUpperCase().replace(/[^A-Z0-9]/g, '_')}_${hash6(id)}_${tail}`;

const source = await import('node:fs').then((fs) => fs.readFileSync(new URL(target), 'utf8'));

/* ---------- tree helpers ---------- */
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
function orderedNodes(root) {
  const ordered = [];
  walk(root, (node) => ordered.push(node));
  return ordered;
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

/* ---------- Part 1: bundle shape and registration (static React stub) ---------- */
const stubReact = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
};
const requireStub = (name) => {
  if (name === 'react') return stubReact;
  throw new Error('unexpected require: ' + name);
};

let contribution = null;
globalThis.window = { __ModuleLoader__: { load: (loaded) => { contribution = loaded; } } };
const styleNode = { setAttribute() {}, textContent: '', remove() {} };
globalThis.document = { createElement: () => styleNode, head: { appendChild() {} } };
Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true });

new Function('window', 'document', 'navigator', source)(globalThis.window, globalThis.document, globalThis.navigator);

check('bundle registers through the module loader', contribution !== null, contribution === null ? 'no load call' : String(contribution.id));
const api = contribution.factory(requireStub);
check('bundle exposes inject/apply', typeof api.apply === 'function' && Array.isArray(api.inject), JSON.stringify(api.inject));

const snapshot = {
  status: 'ready',
  writable: true,
  value: {
    defaultProvider: 'jev',
    defaultModels: { jev: 'jev-latest' },
    timeoutMs: 30000,
    providers: [{
      id: 'jev', kind: 'jev', displayName: 'Jev', baseUrl: 'https://api.typesafe.ai',
      endpoint: '/v1/systemone', credentialRef: 'DECISION_PLAYGROUND_JEV_API_KEY',
      retryPolicy: 'default', models: [{ label: 'jev-latest', id: 'jev-latest' }],
    }, {
      // R1: the clef row reuses the credential-center names; a stale bundle alias in
      // stored configuration must not leak into the describe batch or the row state.
      id: 'clef', kind: 'clef', displayName: 'Clef', baseUrl: 'https://api.cloudflare.com/client/v4',
      endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/clef',
      credentialRef: 'DECISION_PLAYGROUND_CLEF_API_TOKEN', extraCredentialRef: 'DECISION_PLAYGROUND_CLEF_ACCOUNT_ID',
      retryPolicy: 'default', models: [{ label: 'clef', id: 'clef' }, { label: 'clef-omni', id: 'clef-omni' }],
    }],
  },
};
const registrations = [];
const effects = [];
let lastRegister = null;
const ctx = {
  effect: (factory) => { effects.push(factory); const cleanup = factory(); return () => { if (typeof cleanup === 'function') cleanup(); }; },
  locale: { bind: () => (key) => 'T:' + key, register: () => () => {} },
  configForms: { get: () => ({ getSnapshot: () => snapshot, subscribe: () => () => {}, mutate: async () => true }) },
  remote: { credentials: { describe: async () => ({ ok: true, value: {} }), set: async () => ({ ok: true }), unset: async () => ({ ok: true }) } },
  slots: {
    inject: (name, provide) => { registrations.push({ injected: name }); provide(); return () => {}; },
    register: (options, component) => { lastRegister = { options, component, face: typeof options.inject === 'function' ? options.inject() : undefined }; registrations.push({ options, component }); return () => {}; },
  },
};

api.apply(ctx);

const slotNames = registrations.map((entry) => entry.injected).filter(Boolean);
check('registers into the row configuration slot', slotNames.length === 1 && slotNames[0] === 'plugins.row.config', JSON.stringify(slotNames));
check('no settings tab registration', !slotNames.includes('settings.plugins.tab'), JSON.stringify(slotNames));

const options = lastRegister?.options;
const component = lastRegister?.component;
check('row key is <package name>#<row id>', options?.key === '@local/decision-playground#decision-playground', String(options?.key));
check('component received', typeof component === 'function');

// Render the registration's own inject face, exactly as the Plugins page would.
const face = lastRegister.face;
check('inject face carries the form and the credential Remote', typeof face?.configForm?.getSnapshot === 'function' && typeof face?.remote?.credentials?.describe === 'function', JSON.stringify(Object.keys(face ?? {})));
const summary = component({ ...face, view: 'summary' });
check('summary view returns one line', summary?.type === 'span' && summary.children[0] === 'T:summary', JSON.stringify(summary?.children));
const page = component({ ...face, view: 'page' });
check('page view renders the provider list', page?.props?.className === 'dp-page', String(page?.props?.className));

// Static wiring checks for R1/R3: the page must resolve the built-in credential
// reference itself (so a stale stored alias cannot hide the real value) and must
// ship the flat create form ids rather than a folded group.
check('client reuses CLOUDFLARE_AUTH_TOKEN', source.includes("'CLOUDFLARE_AUTH_TOKEN'"));
check('client reuses CLOUDFLARE_ACCOUNT_ID', source.includes("'CLOUDFLARE_ACCOUNT_ID'"));
check('flat create form fields shipped', ['dp-new-id', 'dp-new-name', 'dp-new-base-url', 'dp-new-protocol', 'dp-new-secret'].every((id) => source.includes(id)));
check('provider id rule is lowercase-first', source.includes('/^[a-z][a-z0-9._-]{0,63}$/'));
check('create form has its own title copy', source.includes('newProviderTitle') && source.includes('modelsHintEmpty'));
check('shared refs are not auto-unset', source.includes('isSharedRef'));
check('id placeholder copy shipped', source.includes("providerIdPlaceholder: 'acme-gateway'") && source.includes("baseUrlPlaceholder: 'https://gateway.example/v1'"));

/* ---------- static checks for R4 / R5 / R6 ---------- */
check('R4: one credential field helper drives every credential input', source.includes('function credentialField(') && source.includes('function credentialStatusLine('));
check('R4: no separate status line above the editor fields', !source.includes('const statusLine'));
check('R4: clear action is rendered inside the status line', source.includes("onClick: () => { void clearCredential(ref); }"));
check('R5: preset chooser copy shipped', ['presetProviders', 'customApi', 'presetHint'].every((key) => source.includes(key)));
check('R5: two presets ship with their prefills', ['Jev \u00b7 TypeSafe', 'Clef \u00b7 Cloudflare'].every((name) => source.includes("displayName: '" + name + "'")));
check('R5: Jev preset prefill matches DESIGN.md', source.includes("baseUrl: 'https://api.typesafe.ai'") && source.includes('jev-1.14.0'));
check('R5: no SenseNova preset remains', !source.includes('SenseNova') && !source.toLowerCase().includes('sensenova'));
check('R5: presets derive a unique provider id', source.includes('function providerIdFromName(') && source.includes('addPresetProvider'));
check('R6: native reuse is pinned by row id', source.includes('spec.id === builtin.id'));
check('R6: other rows never inherit a shared ref', source.includes('!isSharedRef(spec.credentialRef)'));

/* ---------- harness: a tiny hooks runtime + stubbed RPC ---------- */
function createHarness(snapshotValue, configuredRefs) {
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
      // React runs the previous cleanup before re-running a changed effect, not right
      // after the first run: the describe effect must be allowed to commit its state.
      if (previous !== undefined && typeof previous.cleanup === 'function') previous.cleanup();
      const cleanup = effect();
      effectDeps[slot] = { deps: Array.isArray(deps) ? deps.slice() : undefined, cleanup };
    },
  };
  globalThis.window = { __ModuleLoader__: { load: (entry) => { loaded = entry; } }, confirm: () => true };
  globalThis.document = { createElement: () => styleNode, head: { appendChild() {} } };
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true });
  new Function('window', 'document', 'navigator', source)(globalThis.window, globalThis.document, globalThis.navigator);
  const api2 = loaded.factory((name) => {
    if (name === 'react') return react;
    throw new Error('unexpected require: ' + name);
  });

  const snapshot2 = { status: 'ready', writable: true, value: snapshotValue };
  const mutateOps = [];
  const setCalls = [];
  const unsetCalls = [];
  const describeCalls = [];
  let face2 = null;
  const ctx2 = {
    effect: (factory) => { const cleanup = factory(); return () => { if (typeof cleanup === 'function') cleanup(); }; },
    locale: { bind: () => (key) => 'T:' + key, register: () => () => {} },
    configForms: { get: () => ({ getSnapshot: () => snapshot2, subscribe: () => () => {}, mutate: async (ops) => { mutateOps.push(ops); return true; } }) },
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
        unset: async (ref) => { unsetCalls.push(ref); return { ok: true }; },
      },
    },
    slots: {
      inject: (name, provide) => { provide(); return () => {}; },
      register: (registrationOptions, registrationComponent) => {
        face2 = { ...(typeof registrationOptions.inject === 'function' ? registrationOptions.inject() : {}), component: registrationComponent };
        return () => {};
      },
    },
  };
  api2.apply(ctx2);
  const pageComponent = face2.component;
  return {
    mutateOps, setCalls, unsetCalls, describeCalls,
    render() { hookIndex = 0; return pageComponent({ ...face2, view: 'page' }); },
  };
}

/* ---------- Part 2: page interactions (R4 layout, R5 chooser, existing flow) ---------- */
const harness = createHarness(snapshot.value, ['DECISION_PLAYGROUND_JEV_API_KEY', 'CLOUDFLARE_AUTH_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']);
let tree = harness.render();
await sleep(10);

const firstDescribe = harness.describeCalls[0] ?? [];
check('describe asks the reused Cloudflare refs', firstDescribe.includes('CLOUDFLARE_AUTH_TOKEN') && firstDescribe.includes('CLOUDFLARE_ACCOUNT_ID'), JSON.stringify(firstDescribe));
check('describe drops the stale clef alias', !firstDescribe.some((ref) => ref.startsWith('DECISION_PLAYGROUND_CLEF')), JSON.stringify(firstDescribe));

/* R4: every credential field is input -> status line, and each clear button
   clears its own credential. */
const editButtons = findAll(tree, (node) => node.type === 'button' && textOf(node) === 'T:edit');
check('R4: one edit button per provider row', editButtons.length === 2, 'n=' + editButtons.length);
editButtons[1].props.onClick();
tree = harness.render();
await sleep(10);
check('R4: clef editor asks for the API key and the Account ID', byId(tree, 'dp-secret') !== undefined && byId(tree, 'dp-account') !== undefined);

const ordered = orderedNodes(tree);
let clearButtons = findAll(tree, (node) => node.type === 'button' && textOf(node) === 'T:clearCredential');
check('R4: one clear button per credential field', clearButtons.length === 2, 'n=' + clearButtons.length);
const secretOrder = ordered.indexOf(byId(tree, 'dp-secret'));
const accountOrder = ordered.indexOf(byId(tree, 'dp-account'));
const firstClearOrder = ordered.indexOf(clearButtons[0]);
const secondClearOrder = ordered.indexOf(clearButtons[1]);
check('R4: api-key clear sits under its input and above Account ID', secretOrder < firstClearOrder && firstClearOrder < accountOrder, `${secretOrder} < ${firstClearOrder} < ${accountOrder}`);
check('R4: account clear sits under Account ID', accountOrder < secondClearOrder, `${accountOrder} < ${secondClearOrder}`);

clearButtons[0].props.onClick();
await sleep(10);
tree = harness.render();
await sleep(10);
check('R4: the first clear button clears the API token only', harness.unsetCalls.length === 1 && harness.unsetCalls[0] === 'CLOUDFLARE_AUTH_TOKEN', JSON.stringify(harness.unsetCalls));
clearButtons = findAll(tree, (node) => node.type === 'button' && textOf(node) === 'T:clearCredential');
clearButtons[clearButtons.length - 1].props.onClick();
await sleep(10);
tree = harness.render();
check('R4: the account clear button clears the account id only', JSON.stringify(harness.unsetCalls) === JSON.stringify(['CLOUDFLARE_AUTH_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']), JSON.stringify(harness.unsetCalls));
byText(tree, 'T:cancel').props.onClick();
tree = harness.render();
check('R4: a jev row has a single credential field', (() => {
  const buttons = findAll(tree, (node) => node.type === 'button' && textOf(node) === 'T:edit');
  buttons[0].props.onClick();
  const jevTree = harness.render();
  const fields = findAll(jevTree, (node) => node.type === 'button' && textOf(node) === 'T:clearCredential');
  byText(jevTree, 'T:cancel').props.onClick();
  tree = harness.render();
  return byId(jevTree, 'dp-secret') !== undefined && byId(jevTree, 'dp-account') === undefined && fields.length === 1;
})(), 'jev has no Account ID field');

/* R5: the add button opens a chooser, and the chooser opens the flat form. */
const addButton = byText(tree, 'T:addProvider');
check('add-provider button present', addButton !== undefined);
addButton.props.onClick();
tree = harness.render();
const presetButtons = findAll(tree, (node) => node.type === 'button' && ['Jev \u00b7 TypeSafe', 'Clef \u00b7 Cloudflare'].includes(textOf(node)));
check('R5: chooser opens under the add button', textOf(tree).includes('T:presetProviders') && byText(tree, 'T:customApi') !== undefined);
check('R5: two preset buttons offered', presetButtons.length === 2, JSON.stringify(presetButtons.map(textOf)));
check('R5: the chooser offers exactly two presets plus custom', findAll(tree, (node) => node.type === 'button' && node.props?.className === 'dp-btn dp-preset').length === 3, 'presetButtons=' + JSON.stringify(presetButtons.map(textOf)));
check('R5: chooser does not open the form by itself', byId(tree, 'dp-new-id') === undefined);
byText(tree, 'T:customApi').props.onClick();
tree = harness.render();

check('create form opens flat', findAll(tree, (node) => node.type === 'details').length === 0, 'details=' + findAll(tree, (node) => node.type === 'details').length);
check('create form title', textOf(tree).includes('T:newProviderTitle'));
check('create form has Provider ID field', byId(tree, 'dp-new-id') !== undefined);
check('create form has display name field', byId(tree, 'dp-new-name') !== undefined);
check('create form has API address field', byId(tree, 'dp-new-base-url')?.props.placeholder === 'T:baseUrlPlaceholder');
check('create form has protocol field', byId(tree, 'dp-new-protocol')?.props.value === 'System One' && byId(tree, 'dp-new-protocol')?.props.readOnly === true);
check('create form has secret field', byId(tree, 'dp-new-secret')?.props.type === 'password');
check('create form shows id help', textOf(tree).includes('T:providerIdHelp'));
check('R5: custom form has no Account ID field', byId(tree, 'dp-new-account') === undefined);

byId(tree, 'dp-new-id').props.onChange({ target: { value: 'acme-gateway' } });
tree = harness.render();
check('typed id derives the credential name', textOf(tree).includes(refOf('acme-gateway')), textOf(tree).match(/DECISION_PLAYGROUND_[A-Z0-9_]+/)?.[0]);

byId(tree, 'dp-new-name').props.onChange({ target: { value: 'Acme' } });
tree = harness.render();
byId(tree, 'dp-new-base-url').props.onChange({ target: { value: 'https://gateway.example/v1' } });
tree = harness.render();
byId(tree, 'dp-new-secret').props.onChange({ target: { value: 'FAKE_KEY_123' } });
tree = harness.render();

byText(tree, 'T:addModel').props.onClick();
tree = harness.render();
const labelInput = findAll(tree, (node) => node.props?.['aria-label'] === 'T:modelName 1')[0];
const idInput = findAll(tree, (node) => node.props?.['aria-label'] === 'T:modelId 1')[0];
check('model row inputs appear', labelInput !== undefined && idInput !== undefined);
labelInput.props.onChange({ target: { value: 'acme-1' } });
tree = harness.render();
findAll(tree, (node) => node.props?.['aria-label'] === 'T:modelId 1')[0].props.onChange({ target: { value: 'acme-1' } });
tree = harness.render();

byText(tree, 'T:save').props.onClick();
await sleep(15);
tree = harness.render();

check('save wrote one mutate batch', harness.mutateOps.length === 1, 'n=' + harness.mutateOps.length);
const providersOp = harness.mutateOps[0]?.find((op) => op.path?.[0] === 'providers');
const stored = providersOp?.value?.[providersOp.value.length - 1];
check('saved provider has the typed id', stored?.id === 'acme-gateway', stored?.id);
check('saved provider derives its credential ref', stored?.credentialRef === refOf('acme-gateway'), stored?.credentialRef);
check('saved provider keeps display name and address', stored?.displayName === 'Acme' && stored?.baseUrl === 'https://gateway.example/v1', JSON.stringify([stored?.displayName, stored?.baseUrl]));
check('saved provider keeps the model row', JSON.stringify(stored?.models) === JSON.stringify([{ label: 'acme-1', id: 'acme-1' }]), JSON.stringify(stored?.models));
check('save keeps the existing default provider', harness.mutateOps[0]?.find((op) => op.path?.[0] === 'defaultProvider')?.value === 'jev');
check('secret goes to the derived credential ref', harness.setCalls.length === 1 && harness.setCalls[0][0] === refOf('acme-gateway') && harness.setCalls[0][1] === 'FAKE_KEY_123', JSON.stringify(harness.setCalls.map((call) => call[0])));
check('form closes after save', byId(tree, 'dp-new-id') === undefined);
check('secret never entered the config payload', !JSON.stringify(harness.mutateOps).includes('FAKE_KEY_123'));

/**
 * v1.2.7: the create form keeps its own id-uniqueness check (fast feedback, no Host
 * round trip). The Host gate added in this version is the second line — the form is
 * asked to refuse an existing id here, and to write nothing when it does.
 */
byText(tree, 'T:addProvider').props.onClick();
tree = harness.render();
byText(tree, 'T:customApi').props.onClick();
tree = harness.render();
byId(tree, 'dp-new-id').props.onChange({ target: { value: 'jev' } });
tree = harness.render();
byId(tree, 'dp-new-name').props.onChange({ target: { value: 'Jev again' } });
tree = harness.render();
byId(tree, 'dp-new-base-url').props.onChange({ target: { value: 'https://api.typesafe.ai' } });
tree = harness.render();
const writesBeforeDuplicate = harness.mutateOps.length;
byText(tree, 'T:save').props.onClick();
await sleep(15);
tree = harness.render();
check('v1.2.7: create form refuses an existing provider id', textOf(tree).includes('T:duplicateId'), textOf(tree).includes('T:duplicateId') ? undefined : 'no duplicateId copy in the tree');
check('v1.2.7: refused duplicate writes nothing', harness.mutateOps.length === writesBeforeDuplicate, 'n=' + harness.mutateOps.length);
check('v1.2.7: refused duplicate keeps the form open', byId(tree, 'dp-new-id') !== undefined);
byText(tree, 'T:cancel').props.onClick();
tree = harness.render();
check('v1.2.7: duplicate copy is part of the client dictionary', source.includes("duplicateId: '已有其他提供商使用这个 ID。'") || source.includes("duplicateId: 'Another provider already uses this ID.'"));

/* R5: a preset prefills the same flat form and gets a unique provider id. */
byText(tree, 'T:addProvider').props.onClick();
tree = harness.render();
byText(tree, 'Clef \u00b7 Cloudflare').props.onClick();
tree = harness.render();
check('R5: preset opens the flat prefilled form', byId(tree, 'dp-new-id')?.props.value === 'clef-2', String(byId(tree, 'dp-new-id')?.props.value));
check('R5: preset prefills display name and address', byId(tree, 'dp-new-name')?.props.value === 'Clef \u00b7 Cloudflare' && byId(tree, 'dp-new-base-url')?.props.value === 'https://api.cloudflare.com/client/v4', JSON.stringify([byId(tree, 'dp-new-name')?.props.value, byId(tree, 'dp-new-base-url')?.props.value]));
check('R5: preset prefills the model catalog', findAll(tree, (node) => node.props?.['aria-label'] === 'T:modelName 3').length === 1, 'modelRows=' + findAll(tree, (node) => node.props?.['aria-label']?.startsWith('T:modelName')).length);
check('R5: preset form asks for the Account ID', byId(tree, 'dp-new-account') !== undefined);
check('R5: preset derives per-row credential refs', textOf(tree).includes(refOf('clef-2')) && textOf(tree).includes(refOf('clef-2', 'ACCOUNT_ID')));
byText(tree, 'T:save').props.onClick();
await sleep(15);
tree = harness.render();
const presetBatch = harness.mutateOps[harness.mutateOps.length - 1];
const presetProviders = presetBatch.find((op) => op.path?.[0] === 'providers')?.value;
const savedClef2 = presetProviders.find((provider) => provider.id === 'clef-2');
check('R5: saved preset row keeps the preset kind', savedClef2?.kind === 'clef', savedClef2?.kind);
check('R6: second clef row owns its key ref', savedClef2?.credentialRef === refOf('clef-2'), savedClef2?.credentialRef);
check('R6: second clef row owns its account ref', savedClef2?.extraCredentialRef === refOf('clef-2', 'ACCOUNT_ID'), savedClef2?.extraCredentialRef);
check('R6: adding a second clef leaves the native row untouched', presetProviders.find((provider) => provider.id === 'clef')?.credentialRef === 'DECISION_PLAYGROUND_CLEF_API_TOKEN', presetProviders.find((provider) => provider.id === 'clef')?.credentialRef);
check('R6: preset save wrote no shared credential', !harness.setCalls.some((call) => call[0].startsWith('CLOUDFLARE_')), JSON.stringify(harness.setCalls.map((call) => call[0])));

byText(tree, 'T:addProvider').props.onClick();
tree = harness.render();
byText(tree, 'Jev \u00b7 TypeSafe').props.onClick();
tree = harness.render();
check('R5: second jev gets a unique id', byId(tree, 'dp-new-id')?.props.value === 'jev-2', String(byId(tree, 'dp-new-id')?.props.value));
check('R5: jev preset has no Account ID field', byId(tree, 'dp-new-account') === undefined);
byText(tree, 'T:cancel').props.onClick();
tree = harness.render();

byText(tree, 'T:addProvider').props.onClick();
tree = harness.render();
byText(tree, 'Jev \u00b7 TypeSafe').props.onClick();
tree = harness.render();
check('R5: Jev preset prefills the API address', byId(tree, 'dp-new-base-url')?.props.value === 'https://api.typesafe.ai', String(byId(tree, 'dp-new-base-url')?.props.value));
check('R5: Jev preset prefills its catalog', findAll(tree, (node) => node.props?.['aria-label'] === 'T:modelId 2')[0]?.props?.value === 'jev-1.14.0', String(findAll(tree, (node) => node.props?.['aria-label'] === 'T:modelId 2')[0]?.props?.value));
byText(tree, 'T:cancel').props.onClick();
tree = harness.render();

/* ---------- Part 3: R6 — two providers of one kind keep separate credentials ---------- */
const legacySnapshot = {
  defaultProvider: 'clef',
  defaultModels: { clef: 'clef' },
  timeoutMs: 30000,
  providers: [
    {
      id: 'jev', kind: 'jev', displayName: 'Jev', baseUrl: 'https://api.typesafe.ai',
      endpoint: '/v1/systemone', credentialRef: 'DECISION_PLAYGROUND_JEV_API_KEY',
      retryPolicy: 'default', models: [{ label: 'jev-latest', id: 'jev-latest' }],
    },
    {
      id: 'clef', kind: 'clef', displayName: 'Clef', baseUrl: 'https://api.cloudflare.com/client/v4',
      endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/clef',
      credentialRef: 'CLOUDFLARE_AUTH_TOKEN', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID',
      retryPolicy: 'default', models: [{ label: 'clef', id: 'clef' }],
    },
    {
      // Written by v1.2.4, which shared the Cloudflare names by kind.
      id: 'clef-2', kind: 'clef', displayName: 'Clef (second)', baseUrl: 'https://api.cloudflare.com/client/v4',
      endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/clef',
      credentialRef: 'CLOUDFLARE_AUTH_TOKEN', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID',
      retryPolicy: 'default', models: [{ label: 'clef', id: 'clef' }],
    },
  ],
};
const r6 = createHarness(legacySnapshot, [
  'CLOUDFLARE_AUTH_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
  refOf('clef-2'),
  refOf('clef-2', 'ACCOUNT_ID'),
]);
let r6Tree = r6.render();
await sleep(10);
const r6Refs = r6.describeCalls[0] ?? [];
check('R6: second clef row describes its own refs', r6Refs.includes(refOf('clef-2')) && r6Refs.includes(refOf('clef-2', 'ACCOUNT_ID')), JSON.stringify(r6Refs));
check('R6: legacy shared alias is not read for the second row', r6Refs.filter((ref) => ref === 'CLOUDFLARE_AUTH_TOKEN').length === 1, JSON.stringify(r6Refs));

const r6Edits = findAll(r6Tree, (node) => node.type === 'button' && textOf(node) === 'T:edit');
r6Edits[2].props.onClick();
r6Tree = r6.render();
check('R6: second clef editor shows its own refs', textOf(r6Tree).includes(refOf('clef-2')) && textOf(r6Tree).includes(refOf('clef-2', 'ACCOUNT_ID')));
byId(r6Tree, 'dp-secret').props.onChange({ target: { value: 'FAKE_KEY_123' } });
r6Tree = r6.render();
byId(r6Tree, 'dp-account').props.onChange({ target: { value: 'acct-2' } });
r6Tree = r6.render();
byText(r6Tree, 'T:save').props.onClick();
await sleep(15);
r6Tree = r6.render();
const r6Providers = r6.mutateOps[0]?.find((op) => op.path?.[0] === 'providers')?.value ?? [];
const r6Saved = r6Providers.find((provider) => provider.id === 'clef-2');
check('R6: saved second clef re-derives its own key ref', r6Saved?.credentialRef === refOf('clef-2'), r6Saved?.credentialRef);
check('R6: saved second clef re-derives its own account ref', r6Saved?.extraCredentialRef === refOf('clef-2', 'ACCOUNT_ID'), r6Saved?.extraCredentialRef);
check('R6: native clef row keeps the Cloudflare refs', r6Providers.find((provider) => provider.id === 'clef')?.credentialRef === 'CLOUDFLARE_AUTH_TOKEN', r6Providers.find((provider) => provider.id === 'clef')?.credentialRef);
check('R6: second clef key went to its own ref', r6.setCalls.some((call) => call[0] === refOf('clef-2') && call[1] === 'FAKE_KEY_123'), JSON.stringify(r6.setCalls.map((call) => call[0])));
check('R6: second clef account went to its own ref', r6.setCalls.some((call) => call[0] === refOf('clef-2', 'ACCOUNT_ID') && call[1] === 'acct-2'), JSON.stringify(r6.setCalls.map((call) => call[0])));
check('R6: no shared credential was overwritten', !r6.setCalls.some((call) => call[0].startsWith('CLOUDFLARE_')), JSON.stringify(r6.setCalls.map((call) => call[0])));

const r6Deletes = findAll(r6Tree, (node) => node.type === 'button' && textOf(node) === 'T:remove');
r6Deletes[2].props.onClick();
await sleep(15);
check('R6: deleting a second clef clears only its own refs', r6.unsetCalls.includes(refOf('clef-2')) && r6.unsetCalls.includes(refOf('clef-2', 'ACCOUNT_ID')) && !r6.unsetCalls.some((ref) => ref.startsWith('CLOUDFLARE_')), JSON.stringify(r6.unsetCalls));

finish(results, { join: NL });
