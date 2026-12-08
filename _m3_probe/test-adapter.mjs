/**
 * M3 adapter unit suite: endpoint expansion, auth, request body, normalization,
 * error mapping, retry semantics, and credential-leak assertions.
 *
 * Usage: node test-adapter.mjs [file-url-or-path]
 * Defaults to the bundle installed into the test profile; pass a file URL or
 * path as argv[2] to check the repo source before installing it.
 */
import { describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget } from '../_probe_shared/probe-report.mjs';

installExitGuards('m3-test-adapter');
const target = resolveTarget(process.argv[2], installedTargetUrl('index.js'));
describeTarget(target, { probe: 'm3-test-adapter' });
const m = await import(target);

const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);
const FAKE_KEY = 'FAKE_KEY_M3_DO_NOT_LEAK_1234567890';
const FAKE_ACCOUNT = 'FAKE_ACCOUNT_M3_000111';
const CLEF_ENDPOINT = '/accounts/{accountId}/ai/run/@cf/cloudflare/clef';
const CLEF_BASE = 'https://api.cloudflare.com/client/v4';
const JEV_BASE = 'https://api.typesafe.ai';

const clef = {
	id: 'clef',
	kind: 'clef',
	displayName: 'Clef · Cloudflare',
	baseUrl: CLEF_BASE,
	endpoint: CLEF_ENDPOINT,
	credentialRef: 'CLOUDFLARE_AUTH_TOKEN',
	extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID',
	retryPolicy: 'default',
	models: [{ label: 'clef', id: 'clef' }, { label: 'clef-flash', id: 'clef-flash' }]
};
const jev = {
	id: 'jev',
	kind: 'jev',
	displayName: 'Jev · TypeSafe',
	baseUrl: JEV_BASE,
	endpoint: '/v1/systemone',
	credentialRef: 'DECISION_PLAYGROUND_JEV_API_KEY',
	retryPolicy: 'default',
	models: [{ label: 'jev-latest', id: 'jev-latest' }]
};
const baseOptions = {
	providers: [jev, clef],
	defaultProvider: 'clef',
	defaultModels: { jev: 'jev-latest', clef: 'clef' },
	timeoutMs: 5000,
	resolveCredential: (ref) => {
		if (ref === 'CLOUDFLARE_AUTH_TOKEN') return { value: FAKE_KEY, source: 'env' };
		if (ref === 'CLOUDFLARE_ACCOUNT_ID') return { value: FAKE_ACCOUNT, source: 'env' };
		if (ref === 'DECISION_PLAYGROUND_JEV_API_KEY') return { value: 'FAKE_JEV_KEY_M3', source: 'env' };
		return undefined;
	}
};
const request = {
	state: 'The build is green.',
	questions: [{ id: 'ready', type: 'noul', instructions: 'Is it ready?' }]
};

// ---------------------------------------------------------------- URL joining
check('joinUrl keeps a path prefix', m.joinUrl(CLEF_BASE, CLEF_ENDPOINT) === `${CLEF_BASE}/accounts/{accountId}/ai/run/@cf/cloudflare/clef`, m.joinUrl(CLEF_BASE, CLEF_ENDPOINT));
check('joinUrl collapses /v1 repetition', m.joinUrl('https://gateway.example/v1', '/v1/systemone') === 'https://gateway.example/v1/systemone', m.joinUrl('https://gateway.example/v1', '/v1/systemone'));
check('joinUrl tolerates trailing base slash', m.joinUrl('https://gateway.example/v1/', 'v1/systemone') === 'https://gateway.example/v1/systemone');
check('joinUrl tolerates leading path slash', m.joinUrl('https://gw.example/', '/v1/systemone') === 'https://gw.example/v1/systemone');
check('joinUrl never doubles the path slash', !m.joinUrl('https://gw.example//v1//', '//v1//systemone').includes('//v1'), m.joinUrl('https://gw.example//v1//', '//v1//systemone'));
check('joinUrl keeps the scheme separator', m.joinUrl('https://gw.example', '/v1/systemone').startsWith('https://'));
check('joinUrl returns empty for empty base', m.joinUrl('', '/x') === '');

check('expandEndpoint substitutes model', m.expandEndpoint('/v1/{model}', { model: 'm1' }) === '/v1/m1');
check('expandEndpoint substitutes accountId', m.expandEndpoint(CLEF_ENDPOINT, { accountId: 'acct' }) === '/accounts/acct/ai/run/@cf/cloudflare/clef');
let endpointError;
try { m.expandEndpoint(CLEF_ENDPOINT, {}); } catch (error) { endpointError = error; }
check('expanded endpoint requires accountId', endpointError?.code === 'bad-config' && /accountId/.test(endpointError.message), endpointError?.message);
let placeholderError;
try { m.expandEndpoint('/v1/{tenant}/run', { model: 'm' }); } catch (error) { placeholderError = error; }
check('unknown placeholder is refused', placeholderError?.code === 'bad-config' && /tenant/.test(placeholderError.message), placeholderError?.message);
check('resolveProviderUrl builds the Clef URL', m.resolveProviderUrl(clef, { accountId: 'acct' }) === `${CLEF_BASE}/accounts/acct/ai/run/@cf/cloudflare/clef`);
const upgraded = m.upgradeProviderSpec(clef);
check('legacy Clef endpoint upgrades to {model}', upgraded.endpoint === '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}', upgraded.endpoint);
check('legacy upgrade leaves other kinds alone', m.upgradeProviderSpec(jev).endpoint === '/v1/systemone');
check('legacy upgrade is idempotent', m.upgradeProviderSpec(upgraded).endpoint === upgraded.endpoint);
let badBase;
try { m.resolveProviderUrl({ ...clef, baseUrl: 'ftp://x' }, { accountId: 'a' }); } catch (error) { badBase = error; }
check('resolveProviderUrl rejects a non-HTTP base', badBase?.code === 'bad-config');

// ---------------------------------------------------------------- auth header
const defaultAuth = m.buildAuthHeader(undefined, FAKE_KEY);
check('default auth is Bearer', defaultAuth.name === 'Authorization' && defaultAuth.value === `Bearer ${FAKE_KEY}`, defaultAuth.name);
const customAuth = m.buildAuthHeader('X-Api-Key: {key}', FAKE_KEY);
check('custom auth header name', customAuth.name === 'X-Api-Key' && customAuth.value === FAKE_KEY);
const bareAuth = m.buildAuthHeader('Bearer {key}', FAKE_KEY);
check('bare auth value uses Authorization', bareAuth.name === 'Authorization' && bareAuth.value === `Bearer ${FAKE_KEY}`);
const appendAuth = m.buildAuthHeader('Authorization: Bearer', FAKE_KEY);
check('missing {key} appends the key', appendAuth.value === `Bearer ${FAKE_KEY}`, appendAuth.value === undefined ? '' : '[redacted]');
let emptyKey;
try { m.buildAuthHeader(undefined, ''); } catch (error) { emptyKey = error; }
check('empty credential is credential-missing', emptyKey?.code === 'credential-missing');
const headers = m.buildRequestHeaders(clef, FAKE_KEY);
check('request headers carry content-type and auth', headers['content-type'] === 'application/json' && headers.Authorization === `Bearer ${FAKE_KEY}`);

// ---------------------------------------------------------------- request body
const wire = m.buildQuestions([
	{ id: 'ready', type: 'noul', instructions: 'Ready?' },
	{ id: 'next', type: 'choice', instructions: 'Next?', criteria: { ship: 'Deploy', wait: 'Hold' } },
	{ id: 'risk', type: 'score', instructions: 'Risk?', levels: ['low', 'medium', 'high'] }
]);
check('noul question shape', JSON.stringify(wire.ready) === JSON.stringify({ type: 'noul', instructions: 'Ready?' }));
check('choice criteria is an option map', wire.next.criteria.ship === 'Deploy' && wire.next.criteria.wait === 'Hold');
check('score levels become a criteria list', Array.isArray(wire.risk.criteria) && wire.risk.criteria.join(',') === 'low,medium,high', JSON.stringify(wire.risk.criteria));
check('score sends no levels field', wire.risk.levels === undefined);

// ---------------------------------------------------------------- prototype-named keys (R1 #9)
{
	// A JSON body is the shape a caller / provider really produces; object
	// literals spell `__proto__` as a prototype assignment, not a key.
	const parsedCriteria = JSON.parse('{"__proto__":"Proto option","constructor":"Constructor option"}');
	const specialWire = m.buildQuestions([
		{ id: '__proto__', type: 'choice', instructions: 'Prototype id?', criteria: parsedCriteria },
		{ id: 'constructor', type: 'noul', instructions: 'Constructor id?' }
	]);
	const specialJson = JSON.stringify(specialWire);
	check('buildQuestions serializes a __proto__ question id', specialJson.includes('"__proto__"'), specialJson);
	check('buildQuestions serializes a constructor question id', specialJson.includes('"constructor"'), specialJson);
	const specialParsed = JSON.parse(specialJson);
	const specialRoundTrip = Object.hasOwn(specialParsed, '__proto__') ? specialParsed.__proto__ : undefined;
	check('__proto__ question survives a JSON round trip', Object.hasOwn(specialParsed, '__proto__') && specialRoundTrip?.type === 'choice', JSON.stringify(Object.keys(specialParsed)));
	const specialCriteria = specialRoundTrip?.criteria ?? {};
	check('choice option map keeps both prototype-named keys', Object.hasOwn(specialCriteria, '__proto__') && Object.hasOwn(specialCriteria, 'constructor') && specialCriteria.constructor === 'Constructor option', JSON.stringify(specialCriteria));
	const specialAnswers = m.normalizeAnswers(JSON.parse('{"answers":{"__proto__":{"type":"choice","choice":"__proto__","probabilities":{"__proto__":0.6,"constructor":0.4}},"constructor":{"type":"noul","noul":0.5}}}'), [
		{ id: '__proto__', type: 'choice' },
		{ id: 'constructor', type: 'noul' }
	]);
	check('normalizeAnswers reads a __proto__ answer id', specialAnswers.answers.length === 2 && specialAnswers.answers[0].id === '__proto__' && specialAnswers.answers[0].choice === '__proto__', JSON.stringify(specialAnswers.answers));
	check('normalizeAnswers keeps prototype-named probability keys', Object.hasOwn(specialAnswers.answers[0].probabilities, '__proto__') && specialAnswers.answers[0].probabilities.__proto__ === 0.6, JSON.stringify(specialAnswers.answers[0].probabilities));
}
const body = m.buildRequestBody({ model: 'clef', state: 'x', questions: [{ id: 'q', type: 'noul', instructions: 'y' }] });
check('request body is the System One contract', body.model === 'clef' && body.state === 'x' && body.questions.q.type === 'noul');
check('request body never carries a credential', !JSON.stringify(body).includes(FAKE_KEY) && !JSON.stringify(body).includes(FAKE_ACCOUNT));

const badQuestions = [
	['duplicate id', [{ id: 'a', type: 'noul', instructions: 'x' }, { id: 'a', type: 'noul', instructions: 'y' }]],
	['bad id', [{ id: 'has space', type: 'noul', instructions: 'x' }]],
	['unknown type', [{ id: 'a', type: 'box', instructions: 'x' }]],
	['empty list', []],
	['missing instructions', [{ id: 'a', type: 'noul' }]],
	['score levels not a list', [{ id: 'a', type: 'score', instructions: 'x', levels: 'low' }]],
	['choice criteria not an object', [{ id: 'a', type: 'choice', instructions: 'x', criteria: ['a'] }]]
];
for (const [label, questions] of badQuestions) {
	let error;
	try { m.buildQuestions(questions); } catch (caught) { error = caught; }
	check(`buildQuestions rejects ${label}`, error?.code === 'bad-request', error?.code);
}
let stateError;
try { m.buildRequestBody({ model: 'clef', state: 1, questions: [{ id: 'a', type: 'noul', instructions: 'x' }] }); } catch (error) { stateError = error; }
check('state must be a string', stateError?.code === 'bad-request');
let modelError;
try { m.buildRequestBody({ model: '', state: 'x', questions: [{ id: 'a', type: 'noul', instructions: 'x' }] }); } catch (error) { modelError = error; }
check('model is required', modelError?.code === 'bad-config');

// ---------------------------------------------------------------- normalization
const documented = m.normalizeAnswers({
	answers: {
		ready: { type: 'noul', noul: 0.9 },
		next: { type: 'choice', choice: 'ship', probabilities: { ship: 0.8, wait: 0.15, bad: 'x' }, confidence: 0.7 },
		risk: { type: 'score', score: 0.4, legend: { 0: 'low', 1: 'high' }, probabilities: { 0: 0.6, 1: 0.4 }, confidence: 0.88 }
	},
	usage: { input_tokens: 11, output_tokens: 0 }
}, [
	{ id: 'ready', type: 'noul' },
	{ id: 'next', type: 'choice', criteria: {} },
	{ id: 'risk', type: 'score', levels: ['low', 'high'] }
]);
check('documented envelope normalizes', documented.answers.length === 3);
check('usage passes through', documented.usage.input_tokens === 11);
check('noul value kept', documented.answers[0].noul === 0.9);
check('choice value kept', documented.answers[1].choice === 'ship');
check('non-numeric probability dropped', documented.answers[1].probabilities.bad === undefined && documented.answers[1].probabilities.ship === 0.8);
check('legend kept', documented.answers[2].legend['0'] === 'low' && documented.answers[2].legend['1'] === 'high');
const wrapped = m.normalizeAnswers({
	success: true,
	result: { model: 'clef', answers: { ready: { type: 'noul', noul: 0.98 } }, usage: { input_tokens: 154, output_tokens: 0 } }
}, [{ id: 'ready', type: 'noul' }]);
check('Clef result envelope unwraps', wrapped.answers[0].noul === 0.98, JSON.stringify(wrapped.answers));
check('Clef usage unwraps', wrapped.usage.input_tokens === 154);
const sparse = m.normalizeAnswers({ answers: { ready: { type: 'noul', noul: 0.5 } } }, [
	{ id: 'ready', type: 'noul' },
	{ id: 'missing', type: 'choice' }
]);
check('missing answer becomes a type stub', sparse.answers.length === 2 && sparse.answers[1].id === 'missing' && sparse.answers[1].type === 'choice' && sparse.answers[1].choice === undefined);
const extra = m.normalizeAnswers({ answers: { extra: { type: 'noul', noul: 1 } } }, []);
check('unrequested answer appended', extra.answers.length === 1 && extra.answers[0].id === 'extra');
let noAnswers;
try { m.normalizeAnswers({ success: true, result: {} }, []); } catch (error) { noAnswers = error; }
check('missing answers is bad-response', noAnswers?.code === 'bad-response');
let nonObject;
try { m.normalizeAnswers('nope', []); } catch (error) { nonObject = error; }
check('non-object payload is bad-response', nonObject?.code === 'bad-response');

// ---------------------------------------------------------------- retry-after
check('retry-after seconds parse', m.parseRetryAfter('2') === 2000);
check('retry-after zero parse', m.parseRetryAfter('0') === 0);
check('retry-after date parse', m.parseRetryAfter('Wed, 21 Oct 2015 07:28:00 GMT', Date.parse('Wed, 21 Oct 2015 07:28:00 GMT') - 4000) === 4000);
check('retry-after invalid is undefined', m.parseRetryAfter('soon') === undefined && m.parseRetryAfter('') === undefined);

// ---------------------------------------------------------------- status mapping
const classify = (status, extra = {}) => m.classifyHttpFailure(status, extra);
check('401 maps to invalid-credential', classify(401, { payload: { errors: [{ message: `bad token ${FAKE_KEY}` }] }, secrets: [FAKE_KEY] })?.code === 'invalid-credential');
check('403 maps to invalid-credential', classify(403)?.code === 'invalid-credential');
const invalid = classify(401, { payload: { errors: [{ message: `bad token ${FAKE_KEY} account ${FAKE_ACCOUNT}` }] }, secrets: [FAKE_KEY, FAKE_ACCOUNT] });
check('401 message omits provider text', !invalid.message.includes(FAKE_KEY) && !invalid.message.includes(FAKE_ACCOUNT));
const limited = classify(429, { retryAfterMs: 1500, payload: { errors: [{ message: 'slow down' }] }, secrets: [] });
check('429 maps to rate-limited', limited.code === 'rate-limited' && limited.status === 429 && limited.retryAfterMs === 1500);
check('429 keeps a safe provider message', limited.message.includes('slow down'));
const refused = classify(422, { payload: { errors: [{ message: `Unsupported model 'clef-flash'. token ${FAKE_KEY}` }] }, secrets: [FAKE_KEY] });
check('422 maps to bad-request', refused.code === 'bad-request' && refused.status === 422);
check('422 message is redacted', !refused.message.includes(FAKE_KEY) && refused.message.includes('[redacted]'), refused.message);
check('500 maps to provider-error', classify(500)?.code === 'provider-error');
check('418 maps to bad-request', classify(418)?.code === 'bad-request');
check('Bearer text is redacted', !String(m.redactSecrets('Authorization: Bearer abc.def-123', [])).includes('abc.def-123'));

// ---------------------------------------------------------------- retry policy
const d = (input) => m.retryDecision(input);
check('none retries zero times', d({ code: 'provider-error', policy: 'none', attempt: 1 }).retry === false);
check('default retries once', d({ code: 'provider-error', policy: 'default', attempt: 1 }).retry === true && d({ code: 'provider-error', policy: 'default', attempt: 2 }).retry === false);
check('default backoff is 300ms', d({ code: 'network', policy: 'default', attempt: 1 }).delayMs === 300);
check('aggressive retries three times', [1, 2, 3].every((attempt) => d({ code: 'timeout', policy: 'aggressive', attempt }).retry) && d({ code: 'timeout', policy: 'aggressive', attempt: 4 }).retry === false);
check('aggressive backoff doubles', [500, 1000, 2000].every((delay, index) => d({ code: 'timeout', policy: 'aggressive', attempt: index + 1 }).delayMs === delay));
check('401 never retries', d({ code: 'invalid-credential', policy: 'aggressive', attempt: 1 }).retry === false);
check('bad-request never retries', d({ code: 'bad-request', policy: 'aggressive', attempt: 1 }).retry === false);
check('bad-response never retries', d({ code: 'bad-response', policy: 'aggressive', attempt: 1 }).retry === false);
check('429 honors retry-after', d({ code: 'rate-limited', policy: 'default', attempt: 1, retryAfterMs: 1500 }).delayMs === 1500);
check('429 retry-after caps at 30s', d({ code: 'rate-limited', policy: 'aggressive', attempt: 1, retryAfterMs: 60000 }).delayMs === 30000);
check('unknown policy falls back to default', d({ code: 'network', policy: 'wat', attempt: 1 }).delayMs === 300);

// ---------------------------------------------------------------- fake fetch helpers
function fakeResponse({ status = 200, body, headers = {} } = {}) {
	const text = typeof body === 'string' ? body : JSON.stringify(body);
	return {
		ok: status >= 200 && status < 300,
		status,
		headers: { get: (name) => headers[String(name).toLowerCase()] },
		text: async () => text
	};
}
function scriptedFetch(script, calls) {
	return async (url, init) => {
		calls.push({ url, init });
		const next = script.shift();
		if (next === undefined) throw new Error('unexpected extra fetch call');
		if (typeof next === 'function') return next(url, init);
		if (next instanceof Error) throw next;
		return next;
	};
}
const sleepLog = () => {
	const calls = [];
	const sleep = async (ms) => { calls.push(ms); };
	return { calls, sleep };
};
const okBody = (extra = {}) => ({
	success: true,
	result: {
		model: 'clef',
		answers: { ready: { type: 'noul', noul: 0.97 } },
		usage: { input_tokens: 120, output_tokens: 0 },
		...extra
	}
});

// ---------------------------------------------------------------- runDecision happy path
{
	const calls = [];
	const run = await m.runDecision(request, { ...baseOptions, fetch: scriptedFetch([fakeResponse({ body: okBody() })], calls) });
	check('clef run returns an answer', run.answers[0].noul === 0.97 && run.provider === 'clef');
	check('clef run reports attempts/status', run.attempts === 1 && run.status === 200);
	check('clef run sends the expanded URL', calls[0].url === `${CLEF_BASE}/accounts/${FAKE_ACCOUNT}/ai/run/@cf/cloudflare/clef`, calls[0].url.split('?')[0]);
	check('clef run sends the Bearer header', calls[0].init.headers.Authorization === `Bearer ${FAKE_KEY}`);
	check('clef run body has no credential', !calls[0].init.body.includes(FAKE_KEY) && !calls[0].init.body.includes(FAKE_ACCOUNT));
	check('clef usage is passed through', run.usage.input_tokens === 120);
	check('clef run reports latency', Number.isFinite(run.latencyMs));
}

// ---------------------------------------------------------------- provider/model resolution
{
	const calls = [];
	const available = new Set();
	const resolver = (ref) => {
		available.add(ref);
		return ref === 'DECISION_PLAYGROUND_JEV_API_KEY' ? 'FAKE_JEV_KEY_M3' : undefined;
	};
	const run = await m.runDecision(
		{ state: 's', questions: [{ id: 'q', type: 'noul', instructions: 'i' }], provider: 'jev' },
		{ ...baseOptions, resolveCredential: resolver, fetch: scriptedFetch([fakeResponse({ body: { answers: { q: { type: 'noul', noul: 0.3 } } } })], calls) }
	);
	check('jev uses its own credential ref', available.has('DECISION_PLAYGROUND_JEV_API_KEY'));
	check('jev selects its default model', run.model === 'jev-latest' && run.provider === 'jev');
	check('jev posts to /v1/systemone', calls[0].url === `${JEV_BASE}/v1/systemone` && calls[0].url === 'https://api.typesafe.ai/v1/systemone');
}
{
	const calls = [];
	const run = await m.runDecision(request, { ...baseOptions, defaultProvider: undefined, providers: [clef], fetch: scriptedFetch([fakeResponse({ body: okBody() })], calls) });
	check('single provider is used when no default is set', run.provider === 'clef');
}
{
	let error;
	try {
		await m.runDecision({ ...request, provider: 'nope' }, baseOptions);
	} catch (caught) { error = caught; }
	check('unknown provider is bad-config', error?.code === 'bad-config', error?.message);
}
{
	let error;
	try {
		await m.runDecision(request, { ...baseOptions, resolveCredential: () => undefined });
	} catch (caught) { error = caught; }
	check('missing key is credential-missing', error?.code === 'credential-missing' && error.message.includes('CLOUDFLARE_AUTH_TOKEN'), error?.message);
	check('missing-key error has no value', !JSON.stringify(error).includes(FAKE_KEY));
}
{
	let error;
	try {
		await m.runDecision(request, { ...baseOptions, resolveCredential: (ref) => ref === 'CLOUDFLARE_AUTH_TOKEN' ? FAKE_KEY : undefined });
	} catch (caught) { error = caught; }
	check('missing account id is credential-missing', error?.code === 'credential-missing' && /CLOUDFLARE_ACCOUNT_ID/.test(error.message), error?.message);
}
{
	// An installed v1.2.x profile still stores the fixed Clef path; the adapter's
	// legacy upgrade must make the catalog's clef-flash reachable.
	const calls = [];
	const run = await m.runDecision(
		{ ...request, model: 'clef-flash' },
		{ ...baseOptions, providers: [clef], fetch: scriptedFetch([fakeResponse({ body: okBody() })], calls) }
	);
	check('legacy Clef config reaches clef-flash', calls[0].url === `${CLEF_BASE}/accounts/${FAKE_ACCOUNT}/ai/run/@cf/cloudflare/clef-flash`, calls[0].url.split('?')[0]);
	check('legacy Clef body uses the selected model', JSON.parse(calls[0].init.body).model === 'clef-flash' && run.model === 'clef-flash');
}
{
	// The shipped Clef preset names the model in the path; the catalog picks it.
	const perModel = { ...clef, endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}' };
	const calls = [];
	const run = await m.runDecision(
		{ ...request, model: 'clef-omni' },
		{ ...baseOptions, providers: [perModel], fetch: scriptedFetch([fakeResponse({ body: okBody() })], calls) }
	);
	check('clef endpoint expands {model}', calls[0].url === `${CLEF_BASE}/accounts/${FAKE_ACCOUNT}/ai/run/@cf/cloudflare/clef-omni`, calls[0].url.split('?')[0]);
	check('clef body model matches the path model', JSON.parse(calls[0].init.body).model === 'clef-omni' && run.model === 'clef-omni');
}
{
	// Custom System One provider: {model} expansion + custom auth header.
	const custom = {
		id: 'acme-gateway',
		kind: 'system-one',
		displayName: 'Acme',
		baseUrl: 'https://gateway.example/v1',
		endpoint: '/v1/{model}',
		authHeader: 'X-Api-Key: {key}',
		retryPolicy: 'none',
		models: [{ label: 'acme-decision', id: 'acme-decision' }]
	};
	const calls = [];
	const run = await m.runDecision(
		{ state: 's', questions: [{ id: 'q', type: 'noul', instructions: 'i' }] },
		{
			providers: [custom],
			defaultProvider: 'acme-gateway',
			defaultModels: { 'acme-gateway': 'acme-decision' },
			resolveCredential: () => 'FAKE_CUSTOM_KEY',
			fetch: scriptedFetch([fakeResponse({ body: { answers: { q: { type: 'noul', noul: 0.6 } } } })], calls)
		}
	);
	check('custom provider expands {model}', calls[0].url === 'https://gateway.example/v1/acme-decision', calls[0].url);
	check('custom provider uses its auth header', calls[0].init.headers['X-Api-Key'] === 'FAKE_CUSTOM_KEY');
	check('custom provider returns answers', run.answers[0].noul === 0.6);
}

// ---------------------------------------------------------------- retry integration
{
	const calls = [];
	const { calls: sleeps, sleep } = sleepLog();
	const run = await m.runDecision(request, {
		...baseOptions,
		fetch: scriptedFetch([fakeResponse({ status: 500, body: { errors: [{ message: 'boom' }] } }), fakeResponse({ body: okBody() })], calls),
		sleep
	});
	check('default retries a 500 once', run.attempts === 2 && sleeps.join(',') === '300', `attempts=${run.attempts} sleeps=${sleeps.join(',')}`);
}
{
	const calls = [];
	const { calls: sleeps, sleep } = sleepLog();
	let error;
	try {
		await m.runDecision(request, { ...baseOptions, fetch: scriptedFetch([fakeResponse({ status: 401, body: { errors: [{ message: 'invalid' }] } })], calls), sleep });
	} catch (caught) { error = caught; }
	check('401 is not retried', error?.code === 'invalid-credential' && error.attempts === 1 && sleeps.length === 0, `attempts=${error?.attempts}`);
	check('401 error JSON has no key', !JSON.stringify(error).includes(FAKE_KEY) && !String(error.message).includes(FAKE_KEY));
}
{
	const calls = [];
	const { calls: sleeps, sleep } = sleepLog();
	const run = await m.runDecision(request, {
		...baseOptions,
		fetch: scriptedFetch([
			fakeResponse({ status: 429, headers: { 'retry-after': '1' }, body: { errors: [{ message: 'slow' }] } }),
			fakeResponse({ body: okBody() })
		], calls),
		sleep
	});
	check('429 honors retry-after', run.attempts === 2 && sleeps[0] === 1000, `sleeps=${sleeps.join(',')}`);
}
{
	const calls = [];
	const { calls: sleeps, sleep } = sleepLog();
	let error;
	try {
		await m.runDecision(request, { ...baseOptions, providers: [{ ...clef, retryPolicy: 'none' }], fetch: scriptedFetch([fakeResponse({ status: 500 })], calls), sleep });
	} catch (caught) { error = caught; }
	check('none policy never retries', error?.code === 'provider-error' && error.attempts === 1 && sleeps.length === 0);
}
{
	const calls = [];
	const { calls: sleeps, sleep } = sleepLog();
	const run = await m.runDecision(request, {
		...baseOptions,
		providers: [{ ...clef, retryPolicy: 'aggressive' }],
		fetch: scriptedFetch([
			fakeResponse({ status: 500 }), fakeResponse({ status: 503 }), fakeResponse({ status: 500 }), fakeResponse({ body: okBody() })
		], calls),
		sleep
	});
	check('aggressive retries three times', run.attempts === 4 && sleeps.join(',') === '500,1000,2000', `attempts=${run.attempts}`);
}
{
	// A hanging first attempt reaches the adapter timeout, then a retry succeeds.
	const calls = [];
	const { sleep } = sleepLog();
	const hang = (url, init) => new Promise((resolve, reject) => {
		const signal = init.signal;
		const abort = () => reject(Object.assign(new Error('aborted by timeout'), { name: 'AbortError' }));
		if (signal.aborted) abort();
		else signal.addEventListener('abort', abort, { once: true });
	});
	const run = await m.runDecision(request, {
		...baseOptions,
		timeoutMs: 20,
		fetch: scriptedFetch([hang, fakeResponse({ body: okBody() })], calls),
		sleep
	});
	check('timeout retries under default policy', run.attempts === 2, `attempts=${run.attempts}`);
}
{
	const calls = [];
	const { calls: sleeps, sleep } = sleepLog();
	let error;
	try {
		await m.runDecision(request, { ...baseOptions, fetch: scriptedFetch([new TypeError('fetch failed'), new TypeError('fetch failed')], calls), sleep });
	} catch (caught) { error = caught; }
	check('network failure maps to network', error?.code === 'network' && error.attempts === 2, error?.code);
}
{
	let error;
	try {
		await m.runDecision(request, { ...baseOptions, fetch: scriptedFetch([fakeResponse({ body: 'not json' })], []) });
	} catch (caught) { error = caught; }
	check('non-JSON success is bad-response', error?.code === 'bad-response');
}
{
	let error;
	try {
		await m.runDecision(request, { ...baseOptions, providers: [{ ...clef, retryPolicy: 'none' }], fetch: scriptedFetch([fakeResponse({ body: { success: false, errors: [{ message: 'AiError: nope' }] } })], []) });
	} catch (caught) { error = caught; }
	check('success:false envelope is provider-error', error?.code === 'provider-error' && error.message.includes('AiError: nope'), error?.code);
}
{
	// A provider body echoing the key must never surface in the error.
	let error;
	try {
		await m.runDecision(request, { ...baseOptions, fetch: scriptedFetch([fakeResponse({ status: 422, body: { errors: [{ message: `bad ${FAKE_KEY} ${FAKE_ACCOUNT}` }] } })], []) });
	} catch (caught) { error = caught; }
	const serialized = JSON.stringify(error) + String(error?.message) + String(error?.stack ?? '');
	check('error output never contains the key', !serialized.includes(FAKE_KEY), 'checked');
	check('error output never contains the account id', !serialized.includes(FAKE_ACCOUNT), 'checked');
	check('redacted provider text remains readable', error.message.includes('[redacted]'), error.message);
}

// ---------------------------------------------------------------- R2 #1: timeout covers fetch + body read
function withTimeout(promise, ms) {
	return Promise.race([
		promise.then((value) => ({ kind: 'ok', value }), (error) => ({ kind: 'error', error })),
		new Promise((resolve) => setTimeout(() => resolve({ kind: 'pending' }), ms))
	]);
}
const hangingBodyResponse = () => ({
	ok: true,
	status: 200,
	headers: { get: () => undefined },
	text: () => new Promise(() => {})
});
const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
{
	// Review repro: timeoutMs=20 plus a response body that never settles.
	const started = Date.now();
	const outcome = await withTimeout(
		m.runDecision(request, {
			...baseOptions,
			providers: [{ ...clef, retryPolicy: 'none' }],
			timeoutMs: 20,
			fetch: async () => hangingBodyResponse()
		}),
		1000
	);
	const elapsed = Date.now() - started;
	check('R2#1 a body that never completes still times out', outcome.kind === 'error' && outcome.error.code === 'timeout', `kind=${outcome.kind} code=${outcome.error?.code} elapsed=${elapsed}ms`);
	check('R2#1 the body timeout ends inside the budget', outcome.kind !== 'pending' && elapsed < 500, `elapsed=${elapsed}ms`);
}
{
	// The timeout must also cover a fetch that never resolves.
	const started = Date.now();
	const outcome = await withTimeout(
		m.runDecision(request, {
			...baseOptions,
			providers: [{ ...clef, retryPolicy: 'none' }],
			timeoutMs: 20,
			fetch: () => new Promise(() => {})
		}),
		1000
	);
	const elapsed = Date.now() - started;
	check('R2#1 the timeout also covers a hanging fetch', outcome.kind === 'error' && outcome.error.code === 'timeout' && elapsed < 500, `kind=${outcome.kind} code=${outcome.error?.code} elapsed=${elapsed}ms`);
}

// ---------------------------------------------------------------- R2 #2: cancellation through the retry loop
{
	const calls = [];
	const controller = new AbortController();
	const started = Date.now();
	const run = m.runDecision(request, {
		...baseOptions,
		providers: [{ ...clef, retryPolicy: 'default' }],
		timeoutMs: 5000,
		signal: controller.signal,
		fetch: (url, init) => {
			calls.push(url);
			return new Promise((resolve, reject) => {
				if (init?.signal?.aborted) reject(abortError());
				else init?.signal?.addEventListener('abort', () => reject(abortError()), { once: true });
			});
		}
	});
	setTimeout(() => controller.abort(), 20);
	const outcome = await withTimeout(run, 1000);
	const elapsed = Date.now() - started;
	check('R2#2 abort during the request ends it immediately', outcome.kind === 'error' && outcome.error.code === 'cancelled', `kind=${outcome.kind} code=${outcome.error?.code} elapsed=${elapsed}ms`);
	check('R2#2 abort does not start a retry', calls.length === 1 && elapsed < 500, `fetches=${calls.length} elapsed=${elapsed}ms`);
}
{
	// The first attempt fails retryably; the abort must wake the backoff wait.
	const calls = [];
	const controller = new AbortController();
	const started = Date.now();
	const run = m.runDecision(request, {
		...baseOptions,
		providers: [{ ...clef, retryPolicy: 'aggressive' }],
		timeoutMs: 5000,
		signal: controller.signal,
		fetch: async () => {
			calls.push(Date.now());
			throw new TypeError('fetch failed');
		}
	});
	setTimeout(() => controller.abort(), 40);
	const outcome = await withTimeout(run, 1500);
	const elapsed = Date.now() - started;
	check('R2#2 abort during backoff returns cancelled', outcome.kind === 'error' && outcome.error.code === 'cancelled', `kind=${outcome.kind} code=${outcome.error?.code} elapsed=${elapsed}ms`);
	check('R2#2 abort during backoff wakes before the retry delay ends', outcome.kind !== 'pending' && elapsed < 500 && calls.length === 1, `fetches=${calls.length} elapsed=${elapsed}ms`);
}
{
	const controller = new AbortController();
	controller.abort();
	let fetchCalls = 0;
	let error;
	try {
		await m.runDecision(request, {
			...baseOptions,
			signal: controller.signal,
			fetch: async () => { fetchCalls += 1; throw new TypeError('fetch failed'); }
		});
	} catch (caught) { error = caught; }
	check('R2#2 an already-aborted signal is cancelled before any fetch', error?.code === 'cancelled' && fetchCalls === 0, `${error?.code} fetches=${fetchCalls}`);
}
check('R2#2 cancelled is never retried', m.retryDecision({ code: 'cancelled', policy: 'aggressive', attempt: 1 }).retry === false);

// ---------------------------------------------------------------- R2 #1: response body size limit
const OVERSIZE = 1024 * 1024 + 1;
const bigJson = JSON.stringify({ success: true, result: { answers: { ready: { type: 'noul', noul: 0.5 } }, pad: 'x'.repeat(OVERSIZE) } });
{
	let error;
	try {
		await m.runDecision(request, {
			...baseOptions,
			providers: [{ ...clef, retryPolicy: 'none' }],
			fetch: async () => fakeResponse({ body: bigJson })
		});
	} catch (caught) { error = caught; }
	check('R2#1 a text body over 1 MiB is bad-response', error?.code === 'bad-response' && /limit/.test(error.message), `${error?.code} ${error?.message}`);
}
{
	let error;
	try {
		await m.runDecision(request, {
			...baseOptions,
			providers: [{ ...clef, retryPolicy: 'none' }],
			fetch: async () => fakeResponse({ body: okBody(), headers: { 'content-length': String(OVERSIZE) } })
		});
	} catch (caught) { error = caught; }
	check('R2#1 an over-limit content-length is rejected before the body', error?.code === 'bad-response', error?.code);
}
{
	let error;
	try {
		await m.runDecision(request, {
			...baseOptions,
			providers: [{ ...clef, retryPolicy: 'none' }],
			fetch: async () => new Response(bigJson, { status: 200, headers: { 'content-type': 'application/json' } })
		});
	} catch (caught) { error = caught; }
	check('R2#1 a streamed body over 1 MiB is bad-response', error?.code === 'bad-response', error?.code);
}
{
	const run = await m.runDecision(request, {
		...baseOptions,
		providers: [{ ...clef, retryPolicy: 'none' }],
		fetch: async () => new Response(JSON.stringify(okBody()), { status: 200 })
	});
	check('R2#1 a normal streamed body still parses', run.answers[0].noul === 0.97);
}

// ---------------------------------------------------------------- R2 #2: signal reaches both callers
{
	const signal = new AbortController().signal;
	const seen = [];
	const operation = m.createDecisionOperation(async (input, options) => {
		seen.push(options);
		return { answers: [] };
	});
	const input = { state: 's', questions: { q: { type: 'noul', instructions: 'i' } } };
	await operation(input, { signal });
	check('R2#2 the shared operation forwards the signal to the runner', seen[0]?.signal === signal);

	const bridge = m.createDecisionBridge(async (payload, options) => {
		seen.push(options);
		return { ok: true, value: { answers: [] } };
	});
	await bridge(m.DECISION_RPC_ENDPOINT, input, signal);
	check('R2#2 the bridge forwards the request signal', seen.at(-1)?.signal === signal);

	const tool = m.createDecisionTool(async (payload, options) => {
		seen.push(options);
		return { answers: [] };
	});
	await tool.execute(input, { signal });
	check('R2#2 the tool forwards the exec signal', seen.at(-1)?.signal === signal);

	const route = m.createDecisionFetchRoute(async (payload, options) => {
		seen.push(options);
		return { ok: true, value: { answers: [] } };
	});
	const envelope = { type: 'client-request', rpcId: 'r2', method: m.DECISION_RPC_ENDPOINT, payload: input };
	const response = await route.fetch({
		headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? 'application/json' : undefined) },
		json: async () => envelope,
		signal
	});
	const wire = await response.json();
	check('R2#2 the exact Fetch route forwards the request signal', seen.at(-1)?.signal === signal && wire.type === 'server-response', wire.type);
}

// ---------------------------------------------------------------- Host binding
{
	const seenRefs = [];
	const ctx = {
		credentials: {
			resolve: async (ref) => {
				seenRefs.push(ref);
				if (ref === 'CLOUDFLARE_AUTH_TOKEN') return { value: FAKE_KEY, source: 'managed' };
				if (ref === 'CLOUDFLARE_ACCOUNT_ID') return { value: FAKE_ACCOUNT, source: 'managed' };
				return undefined;
			}
		}
	};
	const config = {
		defaultProvider: 'clef',
		defaultModels: { clef: 'clef' },
		timeoutMs: 5000,
		// The second clef row must be ignored by the load-path dedupe.
		providers: [clef, { ...clef, displayName: 'Clef duplicate' }]
	};
	const runner = m.createDecisionRunner(ctx, config);
	const calls = [];
	const run = await runner(request, { fetch: scriptedFetch([fakeResponse({ body: okBody() })], calls) });
	check('createDecisionRunner resolves through ctx.credentials', seenRefs.includes('CLOUDFLARE_AUTH_TOKEN') && seenRefs.includes('CLOUDFLARE_ACCOUNT_ID'), seenRefs.join(','));
	check('createDecisionRunner dedupes the load path', run.provider === 'clef' && run.answers[0].noul === 0.97);
	check('createDecisionRunner passes overrides', calls.length === 1);
}
{
	const ctx = { credentials: { resolve: async (ref) => (ref === 'CLOUDFLARE_AUTH_TOKEN' ? { value: 'X' } : undefined) } };
	const runner = m.createDecisionRunner(ctx, { providers: [clef], defaultProvider: 'clef', defaultModels: { clef: 'clef' } });
	let error;
	try { await runner(request); } catch (caught) { error = caught; }
	check('createDecisionRunner tolerates a missing account credential', error?.code === 'credential-missing' && /CLOUDFLARE_ACCOUNT_ID/.test(error.message), error?.code);
}

// ---------------------------------------------------------------- leak sweep
const providerJson = JSON.stringify([clef, jev]);
check('provider rows carry references only', !providerJson.includes(FAKE_KEY) && !providerJson.includes(FAKE_ACCOUNT) && providerJson.includes('CLOUDFLARE_AUTH_TOKEN'));
check('credential references pass the Host grammar', [clef.credentialRef, clef.extraCredentialRef, jev.credentialRef].every((ref) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(ref)));
finish(results);
