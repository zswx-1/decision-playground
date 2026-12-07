/**
 * M3 acceptance: one real Cloudflare Clef decision through the installed adapter.
 *
 * The credential values are resolved from the Host's managed store with the
 * documented precedence (see credentials.mjs), passed straight into the request,
 * and never printed: this script prints status, latency, usage and the answer
 * SHAPE only. A final assertion fails the probe if any resolved value appears in
 * its own output.
 *
 * Usage: node real-clef.mjs [path-to-index.js]
 * Channel: direct HTTPS to api.cloudflare.com (verified reachable). If a machine
 * needs the local proxy, pass a `dispatcher` override; the adapter accepts one.
 */
import { resolveCredential } from './credentials.mjs';

const target = process.argv[2] ?? 'file:///C:/Users/c7353/.dsh/profiles/test/node_modules/@local/decision-playground/index.js';
const { runDecision } = await import(target);

const token = resolveCredential('CLOUDFLARE_AUTH_TOKEN');
const account = resolveCredential('CLOUDFLARE_ACCOUNT_ID');
if (token === undefined || account === undefined) {
	console.log('MISSING_CREDENTIALS', { token: token !== undefined, account: account !== undefined });
	process.exit(2);
}

const provider = {
	id: 'clef',
	kind: 'clef',
	displayName: 'Clef · Cloudflare',
	baseUrl: 'https://api.cloudflare.com/client/v4',
	// The shape an installed v1.2.x profile stores; the adapter's legacy upgrade
	// turns it into .../@cf/cloudflare/{model} before the request.
	endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/clef',
	credentialRef: 'CLOUDFLARE_AUTH_TOKEN',
	extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID',
	retryPolicy: 'none',
	models: [{ label: 'clef', id: 'clef' }]
};

const request = {
	provider: 'clef',
	model: 'clef-flash',
	state: 'The build is green and the reviewer approved the change.',
	questions: [{ id: 'ready', type: 'noul', instructions: 'Is the change ready to ship?' }]
};

let report;
const started = Date.now();
try {
	const result = await runDecision(request, {
		providers: [provider],
		defaultProvider: 'clef',
		defaultModels: { clef: 'clef' },
		timeoutMs: 60000,
		resolveCredential: (ref) => {
			if (ref === 'CLOUDFLARE_AUTH_TOKEN') return token;
			if (ref === 'CLOUDFLARE_ACCOUNT_ID') return account;
			return undefined;
		}
	});
	report = {
		ok: true,
		status: result.status,
		attempts: result.attempts,
		latencyMs: result.latencyMs,
		usage: result.usage,
		answers: result.answers.map((answer) => ({
			id: answer.id,
			type: answer.type,
			fields: Object.keys(answer).filter((key) => key !== 'id' && key !== 'type'),
			noul: answer.noul,
			confidence: answer.confidence
		}))
	};
} catch (error) {
	report = {
		ok: false,
		code: error?.code,
		status: error?.status,
		attempts: error?.attempts,
		retryAfterMs: error?.retryAfterMs,
		message: String(error?.message ?? error).split(token.value).join('[redacted]').split(account.value).join('[redacted]'),
		elapsedMs: Date.now() - started
	};
}

const text = JSON.stringify(report, null, 2);
const leaked = [token.value, account.value].filter((secret) => secret !== '' && text.includes(secret));
if (leaked.length > 0) {
	console.log('PROBE_LEAK_DETECTED');
	process.exit(4);
}
console.log(text);
process.exit(report.ok === true ? 0 : 3);
