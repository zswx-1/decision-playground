/**
 * R4 regression suite (review #5, #7).
 *
 * #5 Duplicate provider IDs are a load-tolerant state: `dedupeProviders` keeps
 *    the first row of an id and the settings page shows the raw stored list, so
 *    a hand-edited profile can display two rows with the same id. The old delete
 *    path filtered by id (`entry.id !== provider.id`) and removed **every** row
 *    with that id, then cleared the shared derived credential while the kept row
 *    still read it. This suite pins row identity (index) and a repair view.
 *
 * #7 The panel refused a Choice question without options / a Score question
 *    without levels, but the shared operation accepted them, so `decision_run`
 *    and the RPC bridge could send a request the wire contract rejects. Both
 *    callers go through one `createDecisionOperation`; this suite proves that
 *    both now reject the same inputs with byte-identical failure payloads and
 *    that the panel and the Host enforce the same required fields.
 *
 * Every assertion is written so the unfixed 1.4.2 bundle fails it (red).
 *
 * Usage: node test-m4-rows-validation.mjs [file-url-or-path-to-index.js]
 */
import { readFileSync } from 'node:fs';
import { describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget } from '../_probe_shared/probe-report.mjs';

installExitGuards('m4-test-rows-validation');
const target = resolveTarget(process.argv[2], installedTargetUrl('index.js'));
describeTarget(target, { probe: 'm4-test-rows-validation' });
const host = await import(target);
const clientUrl = new URL('./client.js', target).href;
const clientSource = readFileSync(new URL(clientUrl), 'utf8');

const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isFn = (object, name) => object !== null && typeof object === 'object' && typeof object[name] === 'function';

/* ================================================================ Part A: #7 */

/* One legal input shared by both entry points; the runner records the exact
 * wire body so the tool and the bridge can be compared byte for byte. */
const legalInput = {
	state: 'The build is green.',
	questions: {
		ready: { type: 'noul', instructions: 'Is it ready to ship?' },
		pick: { type: 'choice', instructions: 'Which option?', criteria: { ship: 'Ship now', wait: 'Wait for data' } },
		risk: { type: 'score', instructions: 'Rate the risk.', levels: ['low', 'high'] }
	}
};
const invalidInputs = [
	['choice empty criteria', { q: { type: 'choice', instructions: 'x', criteria: {} } }],
	['choice missing criteria', { q: { type: 'choice', instructions: 'x' } }],
	['score missing levels', { q: { type: 'score', instructions: 'x' } }],
	['score empty levels', { q: { type: 'score', instructions: 'x', levels: [] } }],
	['score single level', { q: { type: 'score', instructions: 'x', levels: ['only'] } }]
];

if (isFn(host, 'createDecisionOperation') && isFn(host, 'createDecisionTool') && isFn(host, 'createDecisionBridge')) {
	const wireBodies = [];
	let runnerCalls = 0;
	const operation = host.createDecisionOperation(async (request) => {
		runnerCalls += 1;
		wireBodies.push(JSON.stringify(host.buildRequestBody({ model: 'probe-model', state: request.state, questions: request.questions })));
		return { answers: [], provider: 'probe', model: 'probe-model', attempts: 1, status: 200, latencyMs: 1 };
	});
	const tool = host.createDecisionTool(operation);
	const bridge = host.createDecisionBridge(operation);

	await tool.execute(legalInput);
	const toolBody = wireBodies[0];
	await bridge(host.DECISION_RPC_ENDPOINT, legalInput);
	const bridgeBody = wireBodies[1];
	check('#7 tool and bridge emit the same wire body byte for byte', typeof toolBody === 'string' && toolBody === bridgeBody, JSON.stringify({ toolBody, bridgeBody }));
	check('#7 the shared wire body carries the choice map and score criteria list', (() => {
		const parsed = JSON.parse(toolBody);
		return JSON.stringify(parsed.questions.pick.criteria) === JSON.stringify({ ship: 'Ship now', wait: 'Wait for data' })
			&& JSON.stringify(parsed.questions.risk.criteria) === JSON.stringify(['low', 'high'])
			&& parsed.questions.risk.levels === undefined;
	})(), toolBody);

	const beforeInvalid = runnerCalls;
	for (const [label, questions] of invalidInputs) {
		let toolFailure;
		try {
			await tool.execute({ state: 's', questions });
		} catch (error) {
			toolFailure = host.decisionFailurePayload(error);
		}
		const bridgeFailure = await bridge(host.DECISION_RPC_ENDPOINT, { state: 's', questions });
		check(`#7 ${label}: tool rejects as bad-request`, toolFailure?.error?.code === 'bad-request', JSON.stringify(toolFailure));
		check(`#7 ${label}: bridge rejects as bad-request`, bridgeFailure?.ok === false && bridgeFailure.error.code === 'bad-request', JSON.stringify(bridgeFailure));
		check(`#7 ${label}: both entries reject with identical code/message/details`, toolFailure !== undefined && JSON.stringify(toolFailure) === JSON.stringify(bridgeFailure), JSON.stringify({ toolFailure, bridgeFailure }));
	}
	check('#7 rejected inputs never reach the runner (backend is the gate)', runnerCalls === beforeInvalid, `runnerCalls=${runnerCalls} before=${beforeInvalid}`);

	/* Direct wire-builder contract: buildQuestions must enforce the same
	 * per-type required fields that the operation now enforces, so a future
	 * caller of the adapter cannot bypass the gate either. */
	const builderCases = [
		['choice missing criteria', [{ id: 'q', type: 'choice', instructions: 'x' }]],
		['choice empty criteria', [{ id: 'q', type: 'choice', instructions: 'x', criteria: {} }]],
		['score missing levels', [{ id: 'q', type: 'score', instructions: 'x' }]],
		['score empty levels', [{ id: 'q', type: 'score', instructions: 'x', levels: [] }]],
		['score single level', [{ id: 'q', type: 'score', instructions: 'x', levels: ['only'] }]]
	];
	if (isFn(host, 'buildQuestions')) {
		for (const [label, questions] of builderCases) {
			let code;
			try { host.buildQuestions(questions); } catch (error) { code = error.code; }
			check(`#7 buildQuestions rejects ${label}`, code === 'bad-request', code);
		}
		const legacy = host.buildQuestions([{ id: 'legacy', type: 'score', instructions: 'x', criteria: ['low', 'high'] }]);
		check('#7 buildQuestions still accepts the legacy score criteria list', JSON.stringify(legacy.legacy.criteria) === JSON.stringify(['low', 'high']), JSON.stringify(legacy.legacy));
	}

	/* The panel keeps its early interception, with the same >= 2 level rule. */
	check('client panel locale states at least two score levels', /at least two levels/i.test(clientSource) || clientSource.includes('tooFewLevels'), 'tooFewLevels');
}

/* ================================================================ Part B: #5 */

/** Settings-page harness: static-ish snapshot store whose mutate applies top-level sets. */
function createHarness(initialValue, unsetBehavior) {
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
	new Function('window', 'document', 'navigator', clientSource)(globalThis.window, globalThis.document, globalThis.navigator);
	const api = loaded.factory((name) => {
		if (name === 'react') return react;
		throw new Error('unexpected require: ' + name);
	});
	const snapshot = { status: 'ready', writable: true, value: initialValue };
	const mutateOps = [];
	const unsetCalls = [];
	const describeCalls = [];
	const behavior = unsetBehavior ?? (() => ({ ok: true }));
	let face = null;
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
					// The Host write gate is part of this page's contract: a candidate
					// that still repeats an id is refused, never stored.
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
					return { ok: true, value: {} };
				},
				set: async () => ({ ok: true }),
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
		api, mutateOps, unsetCalls, describeCalls,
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
const byId = (root, id) => findAll(root, (node) => node.props?.id === id)[0];
const byText = (root, text) => findAll(root, (node) => node.type === 'button' && textOf(node).includes(text))[0];
const removeButtons = (root) => findAll(root, (node) => node.type === 'button' && textOf(node) === 'T:remove');

function providerRow(id, displayName, extra = {}) {
	return {
		id,
		kind: 'system-one',
		displayName,
		baseUrl: 'https://gateway.example/v1',
		endpoint: '/v1/systemone',
		retryPolicy: 'default',
		models: [{ label: displayName + ' model', id: displayName.toLowerCase().replace(/\s+/g, '-') }],
		...extra
	};
}
const snapshotValue = (providers) => ({ defaultProvider: providers[0]?.id ?? '', defaultModels: {}, timeoutMs: 30000, providers });
const refOf = (row) => (isFn(host, 'providerCredentialRefsFor') ? host.providerCredentialRefsFor(row).credentialRef : undefined);

if (isFn(host, 'providerCredentialRefsFor')) {
	/* ---- #5 deletion is by row identity, not by id ---- */
	{
		const rows = [providerRow('acme', 'First Acme'), providerRow('acme', 'Second Acme')];
		const sharedRef = refOf(rows[0]);
		const harness = createHarness(snapshotValue(rows), () => ({ ok: true }));
		let tree = harness.render();
		await sleep(10);
		tree = harness.render();
		const deletes = removeButtons(tree);
		check('#5 two duplicate-id rows render two independent delete controls', deletes.length === 2, 'n=' + deletes.length);
		if (deletes.length === 2) {
			deletes[1].props.onClick();
			await sleep(20);
			tree = harness.render();
			await sleep(10);
			tree = harness.render();
			const saved = harness.mutateOps.at(-1)?.find((op) => op.path?.[0] === 'providers')?.value ?? [];
			check('#5 deleting the second duplicate row keeps the first row', saved.length === 1 && saved[0]?.displayName === 'First Acme', JSON.stringify(saved.map((row) => [row.id, row.displayName])));
			check('#5 deleting the second duplicate row does not clear the credential the first row still uses', sharedRef !== undefined && !harness.unsetCalls.includes(sharedRef), JSON.stringify({ sharedRef, unsets: harness.unsetCalls }));
			check('#5 the kept row is still rendered after the delete', textOf(tree).includes('T:First Acme') || textOf(tree).includes('First Acme'), textOf(tree).slice(0, 300));
			check('#5 the removed row is gone from the render', !textOf(tree).includes('Second Acme'), textOf(tree).slice(0, 300));
		}
	}

	/* ---- #5 a row's own persisted reference is still cleared, a sibling's is not ---- */
	{
		const rows = [
			providerRow('acme', 'Own One', { credentialRef: 'ACME_ONE_KEY' }),
			providerRow('acme', 'Own Two', { credentialRef: 'ACME_TWO_KEY' })
		];
		const harness = createHarness(snapshotValue(rows), () => ({ ok: true }));
		let tree = harness.render();
		await sleep(10);
		tree = harness.render();
		const deletes = removeButtons(tree);
		if (deletes.length === 2) {
			deletes[1].props.onClick();
			await sleep(20);
			tree = harness.render();
			await sleep(10);
			tree = harness.render();
			const saved = harness.mutateOps.at(-1)?.find((op) => op.path?.[0] === 'providers')?.value ?? [];
			check('#5 own-reference delete removes only the clicked row', saved.length === 1 && saved[0]?.displayName === 'Own One', JSON.stringify(saved.map((row) => [row.id, row.displayName, row.credentialRef])));
			check('#5 own-reference delete clears that row own reference', harness.unsetCalls.includes('ACME_TWO_KEY'), JSON.stringify(harness.unsetCalls));
			check('#5 own-reference delete never clears the surviving row reference', !harness.unsetCalls.includes('ACME_ONE_KEY'), JSON.stringify(harness.unsetCalls));
		}
	}

	/* ---- #5 shared native references are still skipped on a duplicate row ---- */
	{
		const rows = [
			{ ...providerRow('clef', 'Clef One'), kind: 'clef', endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}' },
			{ ...providerRow('clef', 'Clef Two'), kind: 'clef', endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}' }
		];
		const harness = createHarness(snapshotValue(rows), () => ({ ok: true }));
		let tree = harness.render();
		await sleep(10);
		tree = harness.render();
		const deletes = removeButtons(tree);
		if (deletes.length === 2) {
			deletes[1].props.onClick();
			await sleep(20);
			tree = harness.render();
			await sleep(10);
			tree = harness.render();
			check('#5 deleting a duplicate native row never clears CLOUDFLARE_* shared refs', !harness.unsetCalls.some((ref) => ref.startsWith('CLOUDFLARE_')), JSON.stringify(harness.unsetCalls));
		}
	}

	/* ---- #5 repair view: choose one row per duplicate group, apply once ---- */
	{
		const rows = [
			providerRow('acme', 'Alpha Acme'),
			providerRow('acme', 'Beta Acme', { credentialRef: 'ACME_BETA_KEY' }),
			providerRow('acme', 'Gamma Acme')
		];
		const harness = createHarness(snapshotValue(rows), () => ({ ok: true }));
		let tree = harness.render();
		await sleep(10);
		tree = harness.render();
		const notice = byId(tree, 'dp-duplicate-providers');
		check('#5 duplicate ids produce the repair view', notice !== undefined, 'dp-duplicate-providers');
		check('#5 the repair view summarises every duplicate row', notice !== undefined && ['Alpha Acme', 'Beta Acme', 'Gamma Acme'].every((name) => textOf(notice).includes(name)), textOf(notice ?? tree).slice(0, 400));
		const markers = findAll(tree, (node) => node.type === 'input' && typeof node.props?.id === 'string' && node.props.id.startsWith('dp-dup-keep-'));
		check('#5 the repair view offers one keep-marker per duplicate row', markers.length === 3, 'n=' + markers.length);
		check('#5 the repair view applies the whole repair at once, not per row', byId(tree, 'dp-dup-apply') !== undefined && findAll(tree, (node) => node.type === 'button' && typeof node.props?.id === 'string' && node.props.id.startsWith('dp-dup-remove-')).length === 0);
		if (markers.length === 3) {
			/* Applying before every group is marked must not write anything. */
			byId(tree, 'dp-dup-apply')?.props.onClick();
			await sleep(10);
			tree = harness.render();
			check('#5 an unresolved repair is refused before the write gate', textOf(tree).includes('T:duplicateUnresolved') && harness.mutateOps.length === 0, JSON.stringify({ text: textOf(tree).slice(0, 200), writes: harness.mutateOps.length }));

			/* The local marks can be undone before they are committed. */
			byId(tree, 'dp-dup-keep-1')?.props.onChange();
			await sleep(5);
			tree = harness.render();
			check('#5 marking a row shows it as kept', textOf(tree).includes('T:dedupeKeep'), textOf(tree).slice(0, 300));
			byId(tree, 'dp-dup-undo')?.props.onClick();
			await sleep(5);
			tree = harness.render();
			check('#5 undo clears the local marks without a write', textOf(tree).includes('T:dedupeUndecided') && !textOf(tree).includes('T:dedupeKeep') && harness.mutateOps.length === 0, JSON.stringify({ text: textOf(tree).slice(0, 300), writes: harness.mutateOps.length }));

			byId(tree, 'dp-dup-keep-1')?.props.onChange();
			await sleep(5);
			tree = harness.render();
			byId(tree, 'dp-dup-apply')?.props.onClick();
			await sleep(20);
			tree = harness.render();
			await sleep(10);
			tree = harness.render();
			const saved = harness.mutateOps.at(-1)?.find((op) => op.path?.[0] === 'providers')?.value ?? [];
			check('#5 the repair is one write that keeps only the marked row', harness.mutateOps.length === 1 && saved.length === 1 && saved[0]?.displayName === 'Beta Acme', JSON.stringify({ writes: harness.mutateOps.length, saved: saved.map((row) => row.displayName) }));
			check('#5 the repair view disappears once the duplicate is resolved', byId(tree, 'dp-duplicate-providers') === undefined);
			/* The list is now valid, so the ordinary save path must accept it. */
			const edit = byText(tree, 'T:edit');
			if (edit !== undefined) {
				edit.props.onClick();
				tree = harness.render();
				await sleep(5);
				const save = byText(tree, 'T:save');
				check('#5 the survivors editor opens after dedupe', save !== undefined);
				if (save !== undefined) {
					const before = harness.mutateOps.length;
					save.props.onClick();
					await sleep(20);
					tree = harness.render();
					const savedList = harness.mutateOps.at(-1)?.find((op) => op.path?.[0] === 'providers')?.value ?? [];
					check('#5 the deduped list saves through the normal path', harness.mutateOps.length === before + 1 && savedList.length === 1 && savedList[0]?.displayName === 'Beta Acme', JSON.stringify({ ops: harness.mutateOps.length, before, savedList: savedList.map((row) => row.displayName) }));
					check('#5 save on the deduped list is not refused', !textOf(tree).includes('T:saveRefused'), textOf(tree).slice(0, 300));
				}
			}
		}
	}
} else {
	check('#5 host exports providerCredentialRefsFor for row-owned refs', false, 'missing export');
}

finish(results);
