/**
 * One raw System One request against Cloudflare Clef, used to learn the real wire
 * response before the adapter is written. Prints status, latency, usage and the
 * SHAPE of the body only; credential values never leave this process.
 */
import { resolveCredential } from './credentials.mjs';

const token = resolveCredential('CLOUDFLARE_AUTH_TOKEN');
const account = resolveCredential('CLOUDFLARE_ACCOUNT_ID');
if (token === undefined || account === undefined) {
	console.log('MISSING_CREDENTIALS', { token: token !== undefined, account: account !== undefined });
	process.exit(2);
}

const baseUrl = 'https://api.cloudflare.com/client/v4';
const endpoint = `/accounts/${account.value}/ai/run/@cf/cloudflare/clef`;
const url = `${baseUrl}${endpoint}`;
const body = {
	model: 'clef',
	state: 'The build is green and the reviewer approved the change.',
	questions: {
		ready: {
			type: 'noul',
			instructions: 'Is the change ready to ship?'
		}
	}
};

const started = Date.now();
let response;
try {
	response = await fetch(url, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			authorization: `Bearer ${token.value}`
		},
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(30000)
	});
} catch (error) {
	console.log('NETWORK_ERROR', { name: error?.name, message: redact(String(error?.message ?? error), [token.value, account.value]) });
	process.exit(3);
}
const latencyMs = Date.now() - started;
const text = await response.text();
let shape;
try {
	const parsed = JSON.parse(text);
	shape = shapeOf(parsed);
	if (Array.isArray(parsed?.errors)) {
		shape.errors = parsed.errors.map((error) => ({
			code: error?.code,
			message: redact(String(error?.message ?? ''), [token.value, account.value])
		}));
	}
} catch {
	shape = { json: false, preview: redact(text.slice(0, 400), [token.value, account.value]) };
}
console.log(JSON.stringify({ status: response.status, latencyMs, shape }, null, 2));

function shapeOf(value) {
	if (Array.isArray(value)) return { array: value.length, items: value.slice(0, 3).map(shapeOf) };
	if (value !== null && typeof value === 'object') {
		const out = {};
		for (const [key, entry] of Object.entries(value)) out[key] = shapeOf(entry);
		return out;
	}
	if (typeof value === 'string') return `string(${value.length})`;
	return value;
}

function redact(text, secrets) {
	let out = text;
	for (const secret of secrets) if (typeof secret === 'string' && secret !== '') out = out.split(secret).join('[redacted]');
	return out;
}
