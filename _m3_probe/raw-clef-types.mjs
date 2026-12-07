/** Learn the shape of choice/score answers from Cloudflare Clef (shape only, no secrets). */
import { resolveCredential } from './credentials.mjs';

const token = resolveCredential('CLOUDFLARE_AUTH_TOKEN');
const account = resolveCredential('CLOUDFLARE_ACCOUNT_ID');
if (token === undefined || account === undefined) {
	console.log('MISSING_CREDENTIALS');
	process.exit(2);
}
const url = `https://api.cloudflare.com/client/v4/accounts/${account.value}/ai/run/@cf/cloudflare/clef`;
const body = {
	model: 'clef',
	state: 'The build is green and the reviewer approved the change.',
	questions: {
		ready: { type: 'noul', instructions: 'Is the change ready to ship?' },
		next: {
			type: 'choice',
			instructions: 'What should we do next?',
			criteria: { ship: 'Deploy now', wait: 'Hold for more tests', revert: 'Roll back' }
		},
		risk: { type: 'score', instructions: 'How risky is shipping now?', levels: ['low', 'medium', 'high'] }
	}
};
const started = Date.now();
const response = await fetch(url, {
	method: 'POST',
	headers: { 'content-type': 'application/json', authorization: `Bearer ${token.value}` },
	body: JSON.stringify(body),
	signal: AbortSignal.timeout(30000)
});
const text = await response.text();
let parsed;
try {
	parsed = JSON.parse(text);
} catch {
	parsed = { unparsed: text.slice(0, 200) };
}
const summary = { status: response.status, latencyMs: Date.now() - started, body: shapeOf(parsed) };
if (Array.isArray(parsed?.errors)) {
	summary.errors = parsed.errors.map((error) => ({
		code: error?.code,
		message: String(error?.message ?? '').split(token.value).join('[redacted]').split(account.value).join('[redacted]')
	}));
}
console.log(JSON.stringify(summary, null, 2));

function shapeOf(value) {
	if (Array.isArray(value)) return { array: value.length, items: value.slice(0, 2).map(shapeOf) };
	if (value !== null && typeof value === 'object') {
		const out = {};
		for (const [key, entry] of Object.entries(value)) out[key] = shapeOf(entry);
		return out;
	}
	if (typeof value === 'string') return `string(${value.length})`;
	return value;
}
