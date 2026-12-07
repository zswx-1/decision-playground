/** Mount-level check of the installed client half: slot registration, both views, and the flat create form. */
const target = 'file:///C:/Users/c7353/.dsh/profiles/test/node_modules/@local/decision-playground/client.js';

const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);

const source = await import('node:fs').then((fs) => fs.readFileSync(new URL(target), 'utf8'));

/* ---------- Part 1: bundle shape and registration (static React stub) ---------- */
let contribution = null;
globalThis.window = {
  __ModuleLoader__: { load: (loaded) => { contribution = loaded; } },
};
const styleNode = { setAttribute() {}, textContent: '', remove() {} };
globalThis.document = { createElement: () => styleNode, head: { appendChild() {} } };
Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true });

const stubReact = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
};
const requireStub = (name) => {
  if (name === 'react') return stubReact;
  throw new Error('unexpected require: ' + name);
};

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

/* ---------- Part 2: drive the flat create form with a stateful React stub ---------- */
// A minimal hooks runtime: useState persists across manual re-renders, useEffect is
// inert (the page tolerates an empty credential snapshot), so every interaction can
// be rendered and asserted without a browser.
let contribution2 = null;
globalThis.window.__ModuleLoader__ = { load: (loaded) => { contribution2 = loaded; } };

const hookState = [];
const effectDeps = [];
let hookIndex = 0;
const describeCalls = [];
const statefulReact = {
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
    const unchanged = Array.isArray(deps) && Array.isArray(previous)
      && deps.length === previous.length && deps.every((value, index) => Object.is(value, previous[index]));
    if (unchanged) return;
    effectDeps[slot] = Array.isArray(deps) ? deps.slice() : undefined;
    const cleanup = effect();
    if (typeof cleanup === 'function') cleanup();
  },
};
const requireStateful = (name) => {
  if (name === 'react') return statefulReact;
  throw new Error('unexpected require: ' + name);
};

new Function('window', 'document', 'navigator', source)(globalThis.window, globalThis.document, globalThis.navigator);
const statefulApi = contribution2.factory(requireStateful);

const mutateOps = [];
const setCalls = [];
let statefulFace = null;
const statefulCtx = {
  effect: (factory) => { const cleanup = factory(); return () => { if (typeof cleanup === 'function') cleanup(); }; },
  locale: { bind: () => (key) => 'T:' + key, register: () => () => {} },
  configForms: { get: () => ({ getSnapshot: () => snapshot, subscribe: () => () => {}, mutate: async (ops) => { mutateOps.push(ops); return true; } }) },
  remote: { credentials: { describe: async (refs) => { describeCalls.push(refs); return { ok: true, value: {} }; }, set: async (ref, value) => { setCalls.push([ref, value]); return { ok: true }; }, unset: async () => ({ ok: true }) } },
  slots: {
    inject: (name, provide) => { provide(); return () => {}; },
    register: (registrationOptions, registrationComponent) => {
      statefulFace = { ...(typeof registrationOptions.inject === 'function' ? registrationOptions.inject() : {}), component: registrationComponent };
      return () => {};
    },
  },
};
statefulApi.apply(statefulCtx);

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
function byText(root, text) {
  return findAll(root, (node) => node.type === 'button' && textOf(node).includes(text))[0];
}
function byId(root, id) {
  return findAll(root, (node) => node.props?.id === id)[0];
}
let pageComponent = statefulFace.component;
function renderPage() {
  hookIndex = 0;
  return pageComponent({ ...statefulFace, view: 'page' });
}

let tree = renderPage();
await new Promise((resolve) => setTimeout(resolve, 10));
const firstDescribe = describeCalls[0] ?? [];
check('describe asks the reused Cloudflare refs', firstDescribe.includes('CLOUDFLARE_AUTH_TOKEN') && firstDescribe.includes('CLOUDFLARE_ACCOUNT_ID'), JSON.stringify(firstDescribe));
check('describe drops the stale clef alias', !firstDescribe.some((ref) => ref.startsWith('DECISION_PLAYGROUND_CLEF')), JSON.stringify(firstDescribe));
const addButton = byText(tree, 'T:addProvider');
check('add-provider button present', addButton !== undefined);
addButton.props.onClick();
tree = renderPage();
check('create form opens flat', findAll(tree, (node) => node.type === 'details').length === 0, 'details=' + findAll(tree, (node) => node.type === 'details').length);
check('create form title', textOf(tree).includes('T:newProviderTitle'));
check('create form has Provider ID field', byId(tree, 'dp-new-id') !== undefined);
check('create form has display name field', byId(tree, 'dp-new-name') !== undefined);
check('create form has API address field', byId(tree, 'dp-new-base-url')?.props.placeholder === 'T:baseUrlPlaceholder');
check('create form has protocol field', byId(tree, 'dp-new-protocol')?.props.value === 'System One' && byId(tree, 'dp-new-protocol')?.props.readOnly === true);
check('create form has secret field', byId(tree, 'dp-new-secret')?.props.type === 'password');
check('create form shows id help', textOf(tree).includes('T:providerIdHelp'));

byId(tree, 'dp-new-id').props.onChange({ target: { value: 'acme-gateway' } });
tree = renderPage();
check('typed id derives the credential name', textOf(tree).includes('DECISION_PLAYGROUND_ACME_GATEWAY_API_KEY'), textOf(tree).match(/DECISION_PLAYGROUND_[A-Z0-9_]+/)?.[0]);

byId(tree, 'dp-new-name').props.onChange({ target: { value: 'Acme' } });
tree = renderPage();
byId(tree, 'dp-new-base-url').props.onChange({ target: { value: 'https://gateway.example/v1' } });
tree = renderPage();
byId(tree, 'dp-new-secret').props.onChange({ target: { value: 'FAKE_KEY_123' } });
tree = renderPage();

byText(tree, 'T:addModel').props.onClick();
tree = renderPage();
const labelInput = findAll(tree, (node) => node.props?.['aria-label'] === 'T:modelName 1')[0];
const idInput = findAll(tree, (node) => node.props?.['aria-label'] === 'T:modelId 1')[0];
check('model row inputs appear', labelInput !== undefined && idInput !== undefined);
labelInput.props.onChange({ target: { value: 'acme-1' } });
tree = renderPage();
findAll(tree, (node) => node.props?.['aria-label'] === 'T:modelId 1')[0].props.onChange({ target: { value: 'acme-1' } });
tree = renderPage();

byText(tree, 'T:save').props.onClick();
await new Promise((resolve) => setTimeout(resolve, 15));
tree = renderPage();

check('save wrote one mutate batch', mutateOps.length === 1, 'n=' + mutateOps.length);
const providersOp = mutateOps[0]?.find((op) => op.path?.[0] === 'providers');
const stored = providersOp?.value?.[providersOp.value.length - 1];
check('saved provider has the typed id', stored?.id === 'acme-gateway', stored?.id);
check('saved provider derives its credential ref', stored?.credentialRef === 'DECISION_PLAYGROUND_ACME_GATEWAY_API_KEY', stored?.credentialRef);
check('saved provider keeps display name and address', stored?.displayName === 'Acme' && stored?.baseUrl === 'https://gateway.example/v1', JSON.stringify([stored?.displayName, stored?.baseUrl]));
check('saved provider keeps the model row', JSON.stringify(stored?.models) === JSON.stringify([{ label: 'acme-1', id: 'acme-1' }]), JSON.stringify(stored?.models));
check('save keeps the existing default provider', mutateOps[0]?.find((op) => op.path?.[0] === 'defaultProvider')?.value === 'jev');
check('secret goes to the derived credential ref', setCalls.length === 1 && setCalls[0][0] === 'DECISION_PLAYGROUND_ACME_GATEWAY_API_KEY' && setCalls[0][1] === 'FAKE_KEY_123', JSON.stringify(setCalls.map((call) => call[0])));
check('form closes after save', byId(tree, 'dp-new-id') === undefined);
check('secret never entered the config payload', !JSON.stringify(mutateOps).includes('FAKE_KEY_123'));

console.log(results.join('\n'));
console.log('FAILURES=' + results.filter((line) => line.startsWith('FAIL')).length);
