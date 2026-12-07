/** Learn the shape of a choice answer from Cloudflare Clef (shape only). */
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
	state: 'Green build, approved review.',
	questions: {
		next: {
			type: 'choice',
			instructions: 'What should we do next?',
			criteria: { ship: 'Deploy now', wait: 'Hold for more tests', revert: 'Roll back' }
		}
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
	parsed = undefined;
}
const redact = (value) => String(value ?? '').split(token.value).join('[redacted]').split(account.value).join('[redacted]');
console.log(JSON.stringify({
	status: response.status,
	latencyMs: Date.now() - started,
	errors: Array.isArray(parsed?.errors) ? parsed.errors.map((error) => ({ code: error?.code, message: redact(error?.message) })) : undefined,
	result: parsed?.result
}, null, 2));
