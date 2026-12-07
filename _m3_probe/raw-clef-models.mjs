/** Verify the per-model Clef endpoint paths (shape only, values redacted). */
import { resolveCredential } from './credentials.mjs';

const token = resolveCredential('CLOUDFLARE_AUTH_TOKEN');
const account = resolveCredential('CLOUDFLARE_ACCOUNT_ID');
if (token === undefined || account === undefined) {
	console.log('MISSING_CREDENTIALS');
	process.exit(2);
}
for (const model of ['clef-flash', 'clef-omni']) {
	const url = `https://api.cloudflare.com/client/v4/accounts/${account.value}/ai/run/@cf/cloudflare/${model}`;
	const started = Date.now();
	try {
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json', authorization: `Bearer ${token.value}` },
			body: JSON.stringify({
				model,
				state: 'Green build, approved review.',
				questions: { q: { type: 'noul', instructions: 'Ready to ship?' } }
			}),
			signal: AbortSignal.timeout(60000)
		});
		const text = await response.text();
		let parsed;
		try {
			parsed = JSON.parse(text);
		} catch {
			parsed = undefined;
		}
		const redact = (value) => String(value ?? '').split(token.value).join('[redacted]').split(account.value).join('[redacted]');
		const message = (parsed?.errors ?? []).map((error) => redact(error?.message)).join(' | ').slice(0, 240);
		console.log(JSON.stringify({
			model,
			status: response.status,
			latencyMs: Date.now() - started,
			error: message || undefined,
			answers: parsed?.result?.answers,
			usage: parsed?.result?.usage
		}));
	} catch (error) {
		console.log(JSON.stringify({ model, error: error?.cause?.code ?? error?.name, latencyMs: Date.now() - started }));
	}
}
