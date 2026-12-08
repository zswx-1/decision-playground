/**
 * M4 host suite: the shared decision operation, the `decision_run` tool
 * definition, and the panel RPC bridge.
 *
 * Usage: node test-m4-host.mjs [file-url-or-path]
 * Defaults to the bundle installed into the test profile; pass a file URL or
 * path as argv[2] to check the repo source before installing it.
 */
import { describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget } from '../_probe_shared/probe-report.mjs';

installExitGuards('m4-test-host');
const target = resolveTarget(process.argv[2], installedTargetUrl('index.js'));
describeTarget(target, { probe: 'm4-test-host' });
const m = await import(target);

const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);
const questionRecord = {
	ready: { type: 'noul', instructions: 'Is it ready to ship?' },
	pick: { type: 'choice', instructions: 'Which option?', criteria: { ship: 'Ship now', wait: 'Wait for more data' } },
	score: { type: 'score', instructions: 'Rate the risk', levels: ['low', 'medium', 'high'] }
};

/* ---------------------------------------------------------------- normalization */
{
	const questions = m.normalizeQuestionRecord(questionRecord);
	check('normalizes all three question types', questions.length === 3 && questions.map((entry) => entry.type).join(',') === 'noul,choice,score');
	check('keeps the choice option map', JSON.stringify(questions.find((entry) => entry.id === 'pick').criteria) === JSON.stringify({ ship: 'Ship now', wait: 'Wait for more data' }));
	check('maps score levels to the local list', JSON.stringify(questions.find((entry) => entry.id === 'score').levels) === JSON.stringify(['low', 'medium', 'high']));
	check('noul carries no type-specific field', questions.find((entry) => entry.id === 'ready').criteria === undefined && questions.find((entry) => entry.id === 'ready').levels === undefined);
}
{
	const fromCriteria = m.normalizeQuestionRecord({ q: { type: 'score', instructions: 'x', criteria: ['a', 'b'] } });
	check('accepts score criteria as the legacy level list', JSON.stringify(fromCriteria[0].levels) === JSON.stringify(['a', 'b']));
}
{
	// Tool/RPC input arrives as JSON, where `__proto__` is a real own key and
	// not a prototype assignment (R1 #9).
	const record = JSON.parse('{"__proto__":{"type":"choice","instructions":"Prototype id?","criteria":{"__proto__":"Proto option","constructor":"Constructor option"}},"constructor":{"type":"noul","instructions":"Constructor id?"}}');
	const special = m.normalizeQuestionRecord(record);
	check('normalizes a __proto__ question id', special.length === 2 && special[0].id === '__proto__', JSON.stringify(special.map((entry) => entry.id)));
	check('keeps prototype-named choice option keys', Object.hasOwn(special[0].criteria, '__proto__') && Object.hasOwn(special[0].criteria, 'constructor'), JSON.stringify(special[0].criteria));
	const specialWire = JSON.parse(JSON.stringify(m.buildQuestions(special)));
	check('tool input survives normalization then serialization', Object.hasOwn(specialWire, '__proto__') && Object.hasOwn(specialWire, 'constructor') && Object.hasOwn(specialWire.__proto__.criteria, '__proto__'), JSON.stringify(Object.keys(specialWire)));
}
for (const [name, input] of [
	['missing questions', {}],
	['array instead of a map', []],
	['bad question id', { 'bad id': { type: 'noul', instructions: 'x' } }],
	['unknown type', { q: { type: 'box', instructions: 'x' } }],
	['missing instructions', { q: { type: 'noul', instructions: '  ' } }],
	['choice with non-object criteria', { q: { type: 'choice', instructions: 'x', criteria: ['a'] } }],
	['score with empty levels', { q: { type: 'score', instructions: 'x', levels: [] } }],
	['score with a blank level', { q: { type: 'score', instructions: 'x', levels: ['a', ' '] } }]
]) {
	let code;
	try { m.normalizeQuestionRecord(input); } catch (error) { code = error.code; }
	check('rejects ' + name, code === 'bad-request', code);
}
{
	const request = m.normalizeDecisionInput({ state: 'green', questions: { q: { type: 'noul', instructions: 'x' } }, provider: ' clef ', model: ' clef-flash ' });
	check('input trims provider and model', request.provider === 'clef' && request.model === 'clef-flash');
	check('input validates state as a string', (() => {
		try { m.normalizeDecisionInput({ state: 1, questions: { q: { type: 'noul', instructions: 'x' } } }); return false; } catch (error) { return error.code === 'bad-request'; }
	})());
}

/* ---------------------------------------------------------------- one operation, two callers */
const calls = [];
const operation = m.createDecisionOperation(async (request) => {
	calls.push(request);
	return { answers: [{ id: 'ready', type: 'noul', noul: 0.9 }], provider: 'clef', model: 'clef-flash', attempts: 1, status: 200, latencyMs: 12 };
});
{
	const tool = m.createDecisionTool(operation);
	const bridge = m.createDecisionBridge(operation);
	const viaTool = await tool.execute({ state: 's', questions: questionRecord });
	const viaBridge = await bridge(m.DECISION_RPC_ENDPOINT, { state: 's', questions: questionRecord });
	check('tool executes through the shared operation', viaTool.answers[0].noul === 0.9);
	check('bridge executes through the shared operation', viaBridge.ok === true && viaBridge.value.answers[0].id === 'ready');
	check('both callers hand the same normalized request', JSON.stringify(calls[0]) === JSON.stringify(calls[1]), JSON.stringify(calls.map((call) => call.questions.map((q) => q.id))));
	check('normalized request carries the choice map and score levels', JSON.stringify(calls[0].questions.find((q) => q.id === 'pick').criteria) === JSON.stringify({ ship: 'Ship now', wait: 'Wait for more data' }) && JSON.stringify(calls[0].questions.find((q) => q.id === 'score').levels) === JSON.stringify(['low', 'medium', 'high']));
}
{
	let code;
	try { await operation({ state: 's', questions: {} }); } catch (error) { code = error.code; }
	check('the shared operation refuses an empty question map', code === 'bad-request', code);
}
{
	const aborted = new AbortController();
	aborted.abort();
	let code;
	try { await operation({ state: 's', questions: { q: { type: 'noul', instructions: 'x' } } }, { signal: aborted.signal }); } catch (error) { code = error.code; }
	check('the shared operation reports an aborted signal as cancelled', code === 'cancelled', code);
}

/* ---------------------------------------------------------------- tool definition */
{
	const tool = m.createDecisionTool(operation);
	check('tool name is decision_run', tool.name === 'decision_run', tool.name);
	check('tool describes the three question types', /noul/.test(tool.description) && /choice/.test(tool.description) && /score/.test(tool.description));
	check('tool parameters require state and questions', JSON.stringify(tool.parameters.required) === JSON.stringify(['state', 'questions']));
	check('tool question type enum', JSON.stringify(tool.parameters.properties.questions.additionalProperties.properties.type.enum) === JSON.stringify(['noul', 'choice', 'score']));
	check('tool question fields name instructions/criteria/levels', ['instructions', 'criteria', 'levels'].every((field) => field in tool.parameters.properties.questions.additionalProperties.properties));
	/* The code accepts a legacy score spelling (`criteria: string[]`). The
	 * model-facing schema must not contradict that: a bare `type: "object"`
	 * would make the accepted legacy call unreachable for schema-checking
	 * providers, so the field declares both shapes. */
	const criteriaSchema = tool.parameters.properties.questions.additionalProperties.properties.criteria;
	check('tool criteria schema admits the choice map and the legacy score list',
		Array.isArray(criteriaSchema.oneOf)
		&& criteriaSchema.oneOf.some((branch) => branch.type === 'object')
		&& criteriaSchema.oneOf.some((branch) => branch.type === 'array' && branch.items?.type === 'string'),
		JSON.stringify(criteriaSchema));
	check('tool provider/model are optional', !tool.parameters.required.includes('provider') && !tool.parameters.required.includes('model'));
	check('tool output declares answers and run facts', ['answers', 'provider', 'model', 'attempts', 'status', 'latencyMs'].every((field) => tool.output.schema.required.includes(field)));
	const rendered = tool.output.render({}, { answers: [], provider: 'clef', model: 'clef-flash', attempts: 1, status: 200, latencyMs: 1 });
	check('tool render returns one text block', rendered.length === 1 && rendered[0].type === 'text' && rendered[0].text.includes('clef-flash'));
}

/* ---------------------------------------------------------------- bridge failures */
{
	const bridge = m.createDecisionBridge(async () => { throw new m.DecisionError('credential-missing', 'Credential reference X is not set'); });
	const failure = await bridge(m.DECISION_RPC_ENDPOINT, { state: '', questions: {} });
	check('bridge maps a DecisionError to its stable code', failure.ok === false && failure.error.code === 'credential-missing', failure.error?.code);
	check('bridge failure carries the redacted message', failure.error.message === 'Credential reference X is not set');
	check('bridge failure details are always an object', failure.error.details !== null && typeof failure.error.details === 'object');
}
for (const code of Object.values(m.DECISION_ERROR_CODES)) {
	const failure = m.decisionFailurePayload(new m.DecisionError(code, 'message', { status: 401, retryAfterMs: 1000, attempts: 2 }));
	check('failure mapping preserves ' + code, failure.ok === false && failure.error.code === code && failure.error.details.status === 401 && failure.error.details.retryAfterMs === 1000 && failure.error.details.attempts === 2);
}
{
	const failure = m.decisionFailurePayload(new Error('SECRET text that must not become a tool result'));
	check('unknown failures become an internal failure', failure.error.code === 'internal' && failure.error.message === 'Decision request failed');
	check('unknown failure text is not echoed', !JSON.stringify(failure).includes('SECRET text'));
	const wrong = await m.createDecisionBridge(operation)('other', {});
	check('bridge refuses an unknown endpoint', wrong.ok === false && wrong.error.code === 'not-found');
}

/* ---------------------------------------------------------------- apply wiring */
{
	const toolDefinitions = [];
	const effectLabels = [];
	const injectedNames = [];
	const fetchRoutes = [];
	const config = {
		defaultProvider: 'clef',
		defaultModels: { clef: 'clef-flash' },
		timeoutMs: 5000,
		providers: [{
			id: 'clef', kind: 'clef', displayName: 'Clef', baseUrl: 'https://api.cloudflare.com/client/v4',
			endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}',
			credentialRef: 'CLOUDFLARE_AUTH_TOKEN', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID',
			retryPolicy: 'none', models: [{ label: 'clef-flash', id: 'clef-flash' }]
		}]
	};
	const ctx = {
		logger: { warn() {} },
		fiber: {},
		on() { return () => {}; },
		effect(factory, label) { effectLabels.push(label); return factory(); },
		credentials: { resolve: async () => undefined },
		tools: { register(definition) { toolDefinitions.push(definition); return () => {}; } },
		inject(names, callback) {
			injectedNames.push(names);
			if (!names.includes('connection')) return;
			callback({
				get: () => ({ fetch: { register(route) { fetchRoutes.push(route); return async () => {}; } } }),
				effect(factory) { return factory(); },
				logger: { warn() {}, error() {} }
			});
		}
	};
	let error;
	try { m.apply(ctx, config); } catch (caught) { error = caught; }
	check('apply registers decision_run', error === undefined && toolDefinitions.length === 1 && toolDefinitions[0].name === 'decision_run', error === undefined ? 'n=' + toolDefinitions.length : String(error.message));
	check('apply injects the connection service', injectedNames.some((names) => names.includes('connection')), JSON.stringify(injectedNames));
	const route = fetchRoutes.find((entry) => entry.path === '/api/decision-playground/run');
	check('apply registers the exact Fetch route under /api', route !== undefined, JSON.stringify(fetchRoutes.map((entry) => entry.path)));
	check('the route owns POST JSON bodies', route?.methods?.length === 1 && route.methods[0] === 'POST' && route.requestBody === 'buffered', JSON.stringify({ methods: route?.methods, requestBody: route?.requestBody }));
	const callRoute = async (body, contentType = 'application/json') => {
		const response = await route.fetch(new Request('http://127.0.0.1/api/decision-playground/run', {
			method: 'POST', headers: { 'content-type': contentType }, body: JSON.stringify(body)
		}));
		return { status: response.status, body: await response.json() };
	};
	const missing = await callRoute({ type: 'client-request', rpcId: 'r1', method: 'decision-playground/run', payload: { state: 's', questions: { q: { type: 'noul', instructions: 'x' } } } });
	check('the route echoes the rpcId', missing.body.rpcId === 'r1', JSON.stringify(missing.body));
	check('the route reports a missing credential', missing.body.result?.ok === false && missing.body.result.error.code === 'credential-missing', missing.body.result?.error?.code);
	const wrong = await callRoute({ type: 'client-request', rpcId: 'r2', method: 'other', payload: {} });
	check('the route refuses unknown endpoints', wrong.body.result?.error?.code === 'gateway/bad-request', JSON.stringify(wrong.body));
	const malformed = await callRoute({ type: 'nope', rpcId: 'r3' });
	check('the route refuses a malformed envelope', malformed.body.rpcId === 'r3' && malformed.body.result?.error?.code === 'gateway/bad-request', JSON.stringify(malformed.body));
	const wrongType = await route.fetch(new Request('http://127.0.0.1/api/decision-playground/run', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' }));
	check('the route requires JSON content type', wrongType.status === 415);
	check('apply uses the decision_run effect label', effectLabels.some((label) => String(label).includes('decision_run')), JSON.stringify(effectLabels));
}

/* ---------------------------------------------------------------- registration diagnostics */
{
	// A failing webServer.register used to surface only as Cordis' generic
	// "cannot get property webServer without inject" (or be swallowed by the
	// injection chain). The bundle now logs the channel and rethrows the real
	// reason so the panel's silent 404 has a visible cause.
	const logged = [];
	const config = {
		defaultProvider: 'clef',
		defaultModels: { clef: 'clef-flash' },
		timeoutMs: 5000,
		providers: [{
			id: 'clef', kind: 'clef', displayName: 'Clef', baseUrl: 'https://api.cloudflare.com/client/v4',
			endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}',
			credentialRef: 'CLOUDFLARE_AUTH_TOKEN', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID',
			retryPolicy: 'none', models: [{ label: 'clef-flash', id: 'clef-flash' }]
		}]
	};
	const child = {
		get: () => ({ fetch: { register() { throw new Error('route mount exploded'); } } }),
		effect(factory) { return factory(); },
		logger: { warn() {}, error(message) { logged.push(String(message)); } }
	};
	const ctx = {
		logger: { warn() {}, error(message) { logged.push(String(message)); } },
		fiber: {},
		on() { return () => {}; },
		effect(factory, label) { return factory(); },
		credentials: { resolve: async () => undefined },
		tools: { register() { return () => {}; } },
		inject(names, callback) { if (names.includes('connection')) callback(child); }
	};
	let error;
	try { m.apply(ctx, config); } catch (caught) { error = caught; }
	check('a bridge registration failure is logged and rethrown', error?.message === 'route mount exploded', String(error?.message));
	check('the diagnostic names the failing route', logged.some((line) => line.includes('/api/decision-playground/run') && line.includes('route mount exploded')), JSON.stringify(logged));
}

/* ---------------------------------------------------------------- live volatile config */
{
	const live = {
		defaultProvider: 'a',
		defaultModels: { a: 'm-a', b: 'm-b' },
		providers: [{
			id: 'a', kind: 'system-one', displayName: 'A', baseUrl: 'https://a.example.test',
			endpoint: '/v1/systemone', credentialRef: 'DECISION_PLAYGROUND_A_API_KEY',
			retryPolicy: 'none', models: [{ label: 'm-a', id: 'm-a' }]
		}]
	};
	const config = {
		providers: { get: () => live.providers },
		defaultProvider: { get: () => live.defaultProvider },
		defaultModels: { get: () => live.defaultModels },
		timeoutMs: { get: () => 5000 }
	};
	const ctx = { credentials: { resolve: async () => ({ value: 'FAKE_LIVE_KEY' }) } };
	const runner = m.createDecisionRunner(ctx, config);
	const fakeFetch = async () => ({
		ok: true, status: 200, headers: { get: () => undefined },
		text: async () => JSON.stringify({ answers: { q: { type: 'noul', noul: 0.5 } } })
	});
	const first = await runner({ state: 's', questions: [{ id: 'q', type: 'noul', instructions: 'x' }] }, { fetch: fakeFetch });
	live.providers = [{
		id: 'b', kind: 'system-one', displayName: 'B', baseUrl: 'https://b.example.test',
		endpoint: '/v1/systemone', credentialRef: 'DECISION_PLAYGROUND_B_API_KEY',
		retryPolicy: 'none', models: [{ label: 'm-b', id: 'm-b' }]
	}];
	live.defaultProvider = 'b';
	const second = await runner({ state: 's', questions: [{ id: 'q', type: 'noul', instructions: 'x' }] }, { fetch: fakeFetch });
	check('runner reads the live volatile provider list', first.provider === 'a' && second.provider === 'b', JSON.stringify([first.provider, second.provider]));
	check('runner reads the live default model', first.model === 'm-a' && second.model === 'm-b', JSON.stringify([first.model, second.model]));
}

finish(results);
