/**
 * M4 client mount suite: right-sidebar tab registration, the decision panel,
 * question-card editing, model linkage, request construction, result rendering,
 * and error-copy mapping.
 *
 * Usage: node test-m4-client.mjs [file-url-or-path]
 * Defaults to the client half installed into the test profile; pass a file URL
 * or path as argv[2] to check the repo source before installing it.
 */
import { readFileSync } from 'node:fs';
import { describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget } from '../_probe_shared/probe-report.mjs';

installExitGuards('m4-test-client');
const target = resolveTarget(process.argv[2], installedTargetUrl('client.js'));
describeTarget(target, { probe: 'm4-test-client' });
const source = readFileSync(new URL(target), 'utf8');
const NL = String.fromCharCode(10);
const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---------------------------------------------------------------- tree helpers */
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
const byId = (root, id) => findAll(root, (node) => node.props?.id === id)[0];
const byText = (root, text) => findAll(root, (node) => node.type === 'button' && textOf(node).includes(text))[0];
const optionValues = (select) => (select?.children ?? []).flatMap((child) => (Array.isArray(child) ? child : [child])).map((option) => option?.props?.value);

/* ---------------------------------------------------------------- harness */
function createHarness(snapshotValue, bridgeResult) {
	let loaded = null;
	const hookState = [];
	const hookRefs = [];
	const effectDeps = [];
	let hookIndex = 0;
	const react = {
		createElement: (type, props, ...children) => {
			// Props are plain data except the callback props the probe invokes.
			const resolved = props ?? {};
			if (typeof type === 'function') return type({ ...resolved, children });
			return { type, props: resolved, children };
		},
		useState: (initial) => {
			const slot = hookIndex;
			hookIndex += 1;
			if (!(slot in hookState)) hookState[slot] = typeof initial === 'function' ? initial() : initial;
			return [hookState[slot], (next) => { hookState[slot] = typeof next === 'function' ? next(hookState[slot]) : next; }];
		},
		useRef: (initial) => {
			const slot = hookIndex;
			hookIndex += 1;
			if (!(slot in hookRefs)) hookRefs[slot] = { current: initial };
			return hookRefs[slot];
		},
		useEffect: (effect, deps) => {
			const slot = hookIndex;
			hookIndex += 1;
			const previous = effectDeps[slot];
			const unchanged = previous !== undefined && Array.isArray(deps) && Array.isArray(previous.deps)
				&& deps.length === previous.deps.length && deps.every((value, index) => Object.is(value, previous.deps[index]));
			if (unchanged) return;
			if (previous !== undefined && typeof previous.cleanup === 'function') previous.cleanup();
			const cleanup = effect();
			effectDeps[slot] = { deps: Array.isArray(deps) ? deps.slice() : undefined, cleanup };
		}
	};
	globalThis.window = { __ModuleLoader__: { load: (entry) => { loaded = entry; } }, confirm: () => true };
	const styleNode = { setAttribute() {}, textContent: '', remove() {} };
	globalThis.document = { createElement: () => styleNode, head: { appendChild() {} } };
	Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true });
	new Function('window', 'document', 'navigator', source)(globalThis.window, globalThis.document, globalThis.navigator);
	const api = loaded.factory((name) => {
		if (name === 'react') return react;
		throw new Error('unexpected require: ' + name);
	});

	const mutateOps = [];
	const rpcCalls = [];
	const tabDefinitions = [];
	const registrations = [];
	const snapshot = { status: 'ready', writable: true, value: snapshotValue };
	const configForm = {
		getSnapshot: () => snapshot,
		subscribe: () => () => {},
		mutate: async (ops) => { mutateOps.push(ops); return true; }
	};
	const ctx = {
		effect: (factory) => { const cleanup = factory(); return () => { if (typeof cleanup === 'function') cleanup(); }; },
		locale: { bind: () => (key) => 'T:' + key, register: () => () => {} },
		configForms: { get: () => configForm },
		remote: { credentials: { describe: async () => ({ ok: true, value: {} }), set: async () => ({ ok: true }), unset: async () => ({ ok: true }) } },
		connection: { rpc: { call: async (...args) => { rpcCalls.push(args); return typeof bridgeResult === 'function' ? bridgeResult(...args) : bridgeResult; } } },
		sidebarRightTabs: { register: (definition) => { tabDefinitions.push(definition); return () => {}; } },
		sidebarRight: {},
		slots: {
			inject: (name, provide) => { provide(); return () => {}; },
			register: (options, component) => { registrations.push({ options, component }); return () => {}; }
		}
	};
	api.apply(ctx);
	const tab = registrations.find((entry) => entry.options.name === 'sidebar.right.pane.tab');
	const title = registrations.find((entry) => entry.options.name === 'sidebar.right.pane.tab.title');
	const settings = registrations.find((entry) => entry.options.name === 'plugins.row.config');
	const face = tab === undefined ? null : tab.options.inject('session-1');
	return {
		api, mutateOps, rpcCalls, tabDefinitions, registrations, tab, title, settings,
		renderPanel() { hookIndex = 0; return tab.component({ ...face }); },
		renderTitle() { hookIndex = 0; return title.component({ t: face.t }); },
		renderSettings(view) { hookIndex = 0; return settings.component({ ...(settings.options.inject ? settings.options.inject() : {}), view }); }
	};
}

const providers = [
	{
		id: 'clef', kind: 'clef', displayName: 'Clef', baseUrl: 'https://api.cloudflare.com/client/v4',
		endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}',
		credentialRef: 'CLOUDFLARE_AUTH_TOKEN', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID',
		retryPolicy: 'default',
		models: [{ label: 'clef-flash', id: 'clef-flash' }, { label: 'clef-omni', id: 'clef-omni' }]
	},
	{
		id: 'jev', kind: 'jev', displayName: 'Jev', baseUrl: 'https://api.typesafe.ai',
		endpoint: '/v1/systemone', credentialRef: 'DECISION_PLAYGROUND_JEV_API_KEY',
		retryPolicy: 'default',
		models: [{ label: 'jev-latest', id: 'jev-latest' }, { label: 'jev-1.14.0', id: 'jev-1.14.0' }]
	}
];
const snapshotValue = {
	defaultProvider: 'clef',
	defaultModels: { clef: 'clef-flash', jev: 'jev-latest' },
	timeoutMs: 30000,
	providers
};

const success = {
	ok: true,
	value: {
		answers: [
			{ id: 'ready', type: 'choice', choice: 'ship', probabilities: { ship: 0.8, wait: 0.2 }, confidence: 0.9 },
			{ id: 'risk', type: 'score', score: 0.25, legend: { 0: 'low', 1: 'high' }, probabilities: { 0: 0.75, 1: 0.25 }, confidence: 0.8 },
			{ id: 'note', type: 'noul', noul: 0.64 }
		],
		usage: { input_tokens: 123, output_tokens: 45 },
		provider: 'clef', model: 'clef-flash', attempts: 1, status: 200, latencyMs: 42
	}
};

/* ---------------------------------------------------------------- static registration checks */
check('bundle exposes the new services in inject', ['connection', 'sidebarRightTabs', 'sidebarRight'].every((name) => source.includes("'" + name + "'")), 'inject');
check('tab id is the package name', source.includes("const PANEL_TAB_ID = '@local/decision-playground'"));
check('tab kind is decision-playground', source.includes("const PANEL_TAB_KIND = 'decision-playground'"));
check('registered tab slots use the same key', source.includes("name: 'sidebar.right.pane.tab'") && source.includes("name: 'sidebar.right.pane.tab.title'") && source.includes('key: PANEL_TAB_ID'));
check('guide entry offers the tab on the right sidebar', source.includes('guide: [{') && source.includes("id: 'open'"));
check('responsive container query ships', source.includes('@container dp-play (min-width: 720px)') && source.includes('grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr)'));
check('narrow layout is the default single column', source.includes('grid-template-columns: minmax(0, 1fr); gap: 12px; align-items: start'));
check('panel scrolls without clipping', source.includes('overflow: auto;') && source.includes('.dp-play {'));
check('error copy covers every adapter code', ['bad-request', 'bad-config', 'credential-missing', 'invalid-credential', 'rate-limited', 'timeout', 'network', 'bad-response', 'provider-error', 'cancelled'].every((code) => source.includes("'" + code + "'")));
check('error copy covers the bridge diagnostics', source.includes("'bridge-transport': 'errBridge'") && source.includes("'bridge-failure': 'errUnknown'"));

/* ---------------------------------------------------------------- mount */
const harness = createHarness(snapshotValue, success);
check('right-sidebar tab type registered', harness.tabDefinitions.length === 1, 'n=' + harness.tabDefinitions.length);
check('tab type id/kind', harness.tabDefinitions[0]?.id === '@local/decision-playground' && harness.tabDefinitions[0]?.kind === 'decision-playground');
check('tab type title is the locale key', harness.tabDefinitions[0]?.title() === 'T:tabTitle');
check('tab guide entry is present', harness.tabDefinitions[0]?.guide?.length === 1 && harness.tabDefinitions[0].guide[0].title() === 'T:tabTitle');
check('tab body registered under the tab id', harness.tab?.options.key === '@local/decision-playground');
check('tab title registered under the same key', harness.title?.options.key === '@local/decision-playground');
check('settings page registration survived', harness.settings !== undefined && harness.settings.options.key === '@local/decision-playground#decision-playground');
check('settings summary still renders', harness.renderSettings('summary')?.children?.[0] === 'T:summary');
check('title slot renders tab title', textOf(harness.renderTitle()) === 'T:tabTitle');

let tree = harness.renderPanel();
check('panel root renders', tree?.props?.className === 'dp-play', String(tree?.props?.className));
check('toolbar has provider, model and run', byId(tree, 'dp-run-provider') !== undefined && byId(tree, 'dp-run-model') !== undefined && byId(tree, 'dp-run-submit') !== undefined);
check('default provider comes from configuration', byId(tree, 'dp-run-provider')?.props.value === 'clef', String(byId(tree, 'dp-run-provider')?.props.value));
check('model list follows the selected provider', JSON.stringify(optionValues(byId(tree, 'dp-run-model'))) === JSON.stringify(['clef-flash', 'clef-omni']), JSON.stringify(optionValues(byId(tree, 'dp-run-model'))));
check('remembered model is selected', byId(tree, 'dp-run-model')?.props.value === 'clef-flash', String(byId(tree, 'dp-run-model')?.props.value));
check('state textarea present', byId(tree, 'dp-run-state')?.props.value === '');

/* provider linkage */
byId(tree, 'dp-run-provider').props.onChange({ target: { value: 'jev' } });
tree = harness.renderPanel();
check('provider change swaps the model catalog', JSON.stringify(optionValues(byId(tree, 'dp-run-model'))) === JSON.stringify(['jev-latest', 'jev-1.14.0']), JSON.stringify(optionValues(byId(tree, 'dp-run-model'))));
check('provider change restores that provider model', byId(tree, 'dp-run-model')?.props.value === 'jev-latest', String(byId(tree, 'dp-run-model')?.props.value));
byId(tree, 'dp-run-provider').props.onChange({ target: { value: 'clef' } });
tree = harness.renderPanel();
check('switching back restores the first provider model', byId(tree, 'dp-run-model')?.props.value === 'clef-flash', String(byId(tree, 'dp-run-model')?.props.value));

/* question cards: type switching + row add/remove */
byId(tree, 'dp-q-0-id').props.onChange({ target: { value: 'ready' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-0-instructions').props.onChange({ target: { value: 'Which option should we take?' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-0-type-choice').props.onClick();
tree = harness.renderPanel();
check('choice type reveals option rows', byId(tree, 'dp-q-0-opt-0-key') !== undefined && byId(tree, 'dp-q-0-opt-0-desc') !== undefined);
byId(tree, 'dp-q-0-opt-0-key').props.onChange({ target: { value: 'ship' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-0-opt-0-desc').props.onChange({ target: { value: 'Ship now' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-0-add-option').props.onClick();
tree = harness.renderPanel();
check('add option appends a row', byId(tree, 'dp-q-0-opt-1-key') !== undefined);
byId(tree, 'dp-q-0-opt-1-key').props.onChange({ target: { value: 'wait' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-0-opt-1-desc').props.onChange({ target: { value: 'Wait for data' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-0-opt-1-remove').props.onClick();
tree = harness.renderPanel();
check('remove option drops that row', byId(tree, 'dp-q-0-opt-1-key') === undefined && byId(tree, 'dp-q-0-opt-0-key') !== undefined);
byId(tree, 'dp-q-0-add-option').props.onClick();
tree = harness.renderPanel();
byId(tree, 'dp-q-0-opt-1-key').props.onChange({ target: { value: 'wait' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-0-opt-1-desc').props.onChange({ target: { value: 'Wait for data' } });
tree = harness.renderPanel();

byId(tree, 'dp-add-question').props.onClick();
tree = harness.renderPanel();
check('add question appends a card with a fresh id', byId(tree, 'dp-q-1-id') !== undefined && byId(tree, 'dp-q-1-id')?.props.value !== 'ready', String(byId(tree, 'dp-q-1-id')?.props.value));
byId(tree, 'dp-q-1-id').props.onChange({ target: { value: 'risk' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-1-instructions').props.onChange({ target: { value: 'Rate the risk.' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-1-type-score').props.onClick();
tree = harness.renderPanel();
check('score type reveals level rows', byId(tree, 'dp-q-1-level-0') !== undefined);
byId(tree, 'dp-q-1-level-0').props.onChange({ target: { value: 'low' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-1-add-level').props.onClick();
tree = harness.renderPanel();
check('add level appends a row', byId(tree, 'dp-q-1-level-1') !== undefined);
byId(tree, 'dp-q-1-level-1').props.onChange({ target: { value: 'high' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-1-level-1-remove').props.onClick();
tree = harness.renderPanel();
check('remove level drops that row', byId(tree, 'dp-q-1-level-1') === undefined && byId(tree, 'dp-q-1-level-0') !== undefined);
byId(tree, 'dp-q-1-add-level').props.onClick();
tree = harness.renderPanel();
byId(tree, 'dp-q-1-level-1').props.onChange({ target: { value: 'high' } });
tree = harness.renderPanel();

byId(tree, 'dp-add-question').props.onClick();
tree = harness.renderPanel();
byId(tree, 'dp-q-2-id').props.onChange({ target: { value: 'note' } });
tree = harness.renderPanel();
byId(tree, 'dp-q-2-instructions').props.onChange({ target: { value: 'Anything else? ' } });
tree = harness.renderPanel();
byId(tree, 'dp-run-state').props.onChange({ target: { value: 'The build is green.' } });
tree = harness.renderPanel();
check('three question types coexist in one form', ['choice', 'score', 'noul'].every((type) => byId(tree, 'dp-q-' + ['choice', 'score', 'noul'].indexOf(type) + '-type-' + type) !== undefined));

/* run */
byId(tree, 'dp-run-submit').props.onClick();
tree = harness.renderPanel();
check('running state turns the run button into an enabled cancel control', byId(tree, 'dp-run-submit')?.props.disabled !== true && textOf(byId(tree, 'dp-run-submit')) === 'T:cancel', textOf(byId(tree, 'dp-run-submit')));
await sleep(15);
tree = harness.renderPanel();
check('one bridge call was made', harness.rpcCalls.length === 1, 'n=' + harness.rpcCalls.length);
check('bridge call uses the shared channel and exact-route endpoint', harness.rpcCalls[0]?.[0] === '/api' && harness.rpcCalls[0]?.[1] === 'decision-playground/run', JSON.stringify(harness.rpcCalls[0]?.slice(0, 2)));
const payload = harness.rpcCalls[0]?.[2];
check('request carries state and all three questions', payload?.state === 'The build is green.' && Object.keys(payload?.questions ?? {}).join(',') === 'ready,risk,note', JSON.stringify(payload?.questions && Object.keys(payload.questions)));
check('choice request carries the option map', JSON.stringify(payload?.questions?.ready?.criteria) === JSON.stringify({ ship: 'Ship now', wait: 'Wait for data' }), JSON.stringify(payload?.questions?.ready?.criteria));
check('score request carries the level list', JSON.stringify(payload?.questions?.risk?.levels) === JSON.stringify(['low', 'high']), JSON.stringify(payload?.questions?.risk?.levels));
check('noul request carries no extra fields', payload?.questions?.note?.type === 'noul' && payload.questions.note.criteria === undefined && payload.questions.note.levels === undefined);
check('request carries provider and model', payload?.provider === 'clef' && payload?.model === 'clef-flash', JSON.stringify([payload?.provider, payload?.model]));

const resultText = textOf(tree);
check('choice result renders option probability bars', resultText.includes('ship · Ship now') && resultText.includes('0.800') && resultText.includes('wait · Wait for data') && resultText.includes('0.200'), resultText.slice(0, 240));
check('choice result marks the selected option', resultText.includes('T:selected'));
check('score result renders score and level distribution', resultText.includes('T:scoreLabel') && resultText.includes('0.250') && resultText.includes('low') && resultText.includes('0.750') && resultText.includes('high'));
check('noul result renders the 0-1 probability bar', resultText.includes('note') && resultText.includes('0.640'));
check('result shows confidence values', resultText.includes('T:confidence 0.900') && resultText.includes('T:confidence 0.800'));
check('result shows usage', resultText.includes('T:usage') && resultText.includes('input_tokens 123') && resultText.includes('output_tokens 45'));
check('result shows latency/attempts/status', resultText.includes('T:latency 42 ms') && resultText.includes('T:attempts 1'));
check('successful run remembers the model', JSON.stringify(harness.mutateOps.at(-1)) === JSON.stringify([{ op: 'set', path: ['defaultModels'], value: { clef: 'clef-flash', jev: 'jev-latest' } }]), JSON.stringify(harness.mutateOps));

/* cancellation (R2 #2) */
{
	let seenSignal;
	const cancelHarness = createHarness(snapshotValue, (channel, endpoint, payload, signal) => {
		seenSignal = signal;
		return new Promise((resolve, reject) => {
			if (signal === undefined) return;
			const fail = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
			if (signal.aborted === true) fail();
			else signal.addEventListener('abort', fail, { once: true });
		});
	});
	let cancelTree = cancelHarness.renderPanel();
	byId(cancelTree, 'dp-q-0-id').props.onChange({ target: { value: 'ready' } });
	cancelTree = cancelHarness.renderPanel();
	byId(cancelTree, 'dp-q-0-instructions').props.onChange({ target: { value: 'Is it ready?' } });
	cancelTree = cancelHarness.renderPanel();
	byId(cancelTree, 'dp-run-submit').props.onClick();
	cancelTree = cancelHarness.renderPanel();
	check('R2#2 running turns the run button into an enabled cancel control', textOf(byId(cancelTree, 'dp-run-submit')) === 'T:cancel' && byId(cancelTree, 'dp-run-submit')?.props.disabled !== true, textOf(byId(cancelTree, 'dp-run-submit')));
	check('R2#2 the panel passes a real AbortSignal to the bridge', seenSignal !== undefined && typeof seenSignal.addEventListener === 'function');
	byId(cancelTree, 'dp-run-submit').props.onClick();
	await sleep(15);
	cancelTree = cancelHarness.renderPanel();
	const cancelText = textOf(cancelTree);
	check('R2#2 cancel restores the run button', textOf(byId(cancelTree, 'dp-run-submit')) === 'T:run' && byId(cancelTree, 'dp-run-submit')?.props.disabled !== true, textOf(byId(cancelTree, 'dp-run-submit')));
	check('R2#2 the cancelled signal reaches the bridge', seenSignal?.aborted === true);
	check('R2#2 the result pane shows the cancelled copy', cancelText.includes('T:errCancelled') && cancelText.includes('cancelled'), cancelText.slice(0, 200));
}

/* legal but prototype-named ids and option keys (R1 #9) */
{
	const specialHarness = createHarness(snapshotValue, success);
	let specialTree = specialHarness.renderPanel();
	byId(specialTree, 'dp-q-0-id').props.onChange({ target: { value: '__proto__' } });
	specialTree = specialHarness.renderPanel();
	byId(specialTree, 'dp-q-0-instructions').props.onChange({ target: { value: 'Which prototype-named option?' } });
	specialTree = specialHarness.renderPanel();
	byId(specialTree, 'dp-q-0-type-choice').props.onClick();
	specialTree = specialHarness.renderPanel();
	byId(specialTree, 'dp-q-0-opt-0-key').props.onChange({ target: { value: 'constructor' } });
	specialTree = specialHarness.renderPanel();
	byId(specialTree, 'dp-q-0-opt-0-desc').props.onChange({ target: { value: 'Constructor option' } });
	specialTree = specialHarness.renderPanel();
	byId(specialTree, 'dp-q-0-add-option').props.onClick();
	specialTree = specialHarness.renderPanel();
	byId(specialTree, 'dp-q-0-opt-1-key').props.onChange({ target: { value: '__proto__' } });
	specialTree = specialHarness.renderPanel();
	byId(specialTree, 'dp-q-0-opt-1-desc').props.onChange({ target: { value: 'Prototype option' } });
	specialTree = specialHarness.renderPanel();
	byId(specialTree, 'dp-run-submit').props.onClick();
	await sleep(15);
	const specialPayload = specialHarness.rpcCalls[0]?.[2];
	const specialWire = JSON.parse(JSON.stringify(specialPayload?.questions ?? {}));
	check('__proto__ question id survives the panel wire payload', Object.hasOwn(specialWire, '__proto__'), JSON.stringify(Object.keys(specialWire)));
	check('__proto__ question id keeps its fields', specialWire.__proto__?.type === 'choice' && specialWire.__proto__.instructions === 'Which prototype-named option?', JSON.stringify(specialWire.__proto__));
	const specialCriteria = specialWire.__proto__?.criteria ?? {};
	check('constructor option key survives the panel wire payload', Object.hasOwn(specialCriteria, 'constructor') && specialCriteria.constructor === 'Constructor option', JSON.stringify(specialCriteria));
	check('__proto__ option key survives the panel wire payload', Object.hasOwn(specialCriteria, '__proto__') && specialCriteria.__proto__ === 'Prototype option', JSON.stringify(specialCriteria));
}

/* error mapping */
const errorHarness = createHarness(snapshotValue, {
	ok: false,
	error: { code: 'rate-limited', message: 'SECRET_PROVIDER_TEXT must not be rendered', details: { status: 429 } }
});
let errorTree = errorHarness.renderPanel();
byId(errorTree, 'dp-q-0-id').props.onChange({ target: { value: 'ready' } });
errorTree = errorHarness.renderPanel();
byId(errorTree, 'dp-q-0-instructions').props.onChange({ target: { value: 'Is it ready?' } });
errorTree = errorHarness.renderPanel();
byId(errorTree, 'dp-run-submit').props.onClick();
await sleep(15);
errorTree = errorHarness.renderPanel();
const errorText = textOf(errorTree);
check('error code maps to localized copy', errorText.includes('T:errRateLimited'));
check('error shows the technical code and status', errorText.includes('rate-limited') && errorText.includes('T:status 429'));
check('error never renders raw provider text', !errorText.includes('SECRET_PROVIDER_TEXT'), errorText.slice(0, 200));
check('failed run does not remember a model', errorHarness.mutateOps.length === 0, JSON.stringify(errorHarness.mutateOps));

/* transport failure diagnostics */
{
	const warnings = [];
	const originalWarn = console.warn;
	console.warn = (...args) => { warnings.push(args.map(String).join(' ')); };
	let transportTree;
	try {
		const transportHarness = createHarness(snapshotValue, () => Promise.reject(
			new Error('transport failure for /api/decision-playground/run: HTTP 404 token=SECRET_WIRE_VALUE')
		));
		transportTree = transportHarness.renderPanel();
		byId(transportTree, 'dp-q-0-id').props.onChange({ target: { value: 'ready' } });
		transportTree = transportHarness.renderPanel();
		byId(transportTree, 'dp-q-0-instructions').props.onChange({ target: { value: 'Is it ready?' } });
		transportTree = transportHarness.renderPanel();
		byId(transportTree, 'dp-run-submit').props.onClick();
		await sleep(15);
		transportTree = transportHarness.renderPanel();
	} finally {
		console.warn = originalWarn;
	}
	const transportText = textOf(transportTree);
	check('transport failure keeps the reachability copy', transportText.includes('T:errBridge'), transportText.slice(0, 200));
	check('transport failure exposes its code and HTTP status', transportText.includes('bridge-transport') && transportText.includes('T:status 404'), transportText.slice(0, 200));
	check('transport failure no longer collapses into the opaque legacy code', !transportText.includes('bridge-unavailable'), transportText.slice(0, 200));
	check('transport failure logs the real reason', warnings.some((line) => line.includes('transport failure for /api/decision-playground/run: HTTP 404')), JSON.stringify(warnings));
	check('transport diagnostics redact credential-looking text', !warnings.some((line) => line.includes('SECRET_WIRE_VALUE')), JSON.stringify(warnings));
}

/* validation */
const validationHarness = createHarness(snapshotValue, success);
let validationTree = validationHarness.renderPanel();
byId(validationTree, 'dp-q-0-id').props.onChange({ target: { value: 'bad id' } });
validationTree = validationHarness.renderPanel();
byId(validationTree, 'dp-q-0-instructions').props.onChange({ target: { value: 'x' } });
validationTree = validationHarness.renderPanel();
byId(validationTree, 'dp-run-submit').props.onClick();
validationTree = validationHarness.renderPanel();
check('invalid question id blocks the request', validationHarness.rpcCalls.length === 0 && textOf(validationTree).includes('T:invalidQuestionId'));

finish(results, { join: NL });
