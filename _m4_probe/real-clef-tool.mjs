/**
 * M4 acceptance: one real Cloudflare Clef decision executed through the
 * `decision_run` tool path (tool -> shared operation -> createDecisionRunner ->
 * runDecision -> HTTPS).
 *
 * The credential values are resolved from the Host's managed store and never
 * printed: this script reports status, latency, usage, and the answer SHAPE only.
 * Clef is the only provider exercised here; the user ruled Jev out of real calls.
 *
 * Usage: node real-clef-tool.mjs [file-url-to-index.js]
 */
import { resolveCredential } from '../_m3_probe/credentials.mjs';

const target = process.argv[2] ?? 'file:///C:/Users/c7353/.dsh/profiles/test/node_modules/@local/decision-playground/index.js';
const m = await import(target);

const token = resolveCredential('CLOUDFLARE_AUTH_TOKEN');
const account = resolveCredential('CLOUDFLARE_ACCOUNT_ID');
if (token === undefined || account === undefined) {
	console.log('MISSING_CREDENTIALS', { token: token !== undefined, account: account !== undefined });
	process.exit(2);
}

const config = {
	defaultProvider: 'clef',
	defaultModels: { clef: 'clef-flash' },
	timeoutMs: 60000,
	providers: [{
		id: 'clef',
		kind: 'clef',
		displayName: 'Clef · Cloudflare',
		baseUrl: 'https://api.cloudflare.com/client/v4',
		endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}',
		credentialRef: 'CLOUDFLARE_AUTH_TOKEN',
		extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID',
		retryPolicy: 'none',
		models: [{ label: 'clef-flash', id: 'clef-flash' }]
	}]
};

const ctx = {
	credentials: {
		resolve: async (ref) => {
			if (ref === 'CLOUDFLARE_AUTH_TOKEN') return { value: token.value };
			if (ref === 'CLOUDFLARE_ACCOUNT_ID') return { value: account.value };
			return undefined;
		}
	}
};
const operation = m.createDecisionOperation(m.createDecisionRunner(ctx, config));
const tool = m.createDecisionTool(operation);

let report;
const started = Date.now();
try {
	const result = await tool.execute({
		state: 'The build is green and the reviewer approved the change.',
		questions: {
			ready: { type: 'noul', instructions: 'Is the change ready to ship?' }
		},
		provider: 'clef',
		model: 'clef-flash'
	});
	report = {
		ok: true,
		path: 'decision_run tool -> shared operation -> runner',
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
		path: 'decision_run tool -> shared operation -> runner',
		code: error?.code,
		status: error?.status,
		attempts: error?.attempts,
		retryAfterMs: error?.retryAfterMs,
		message: String(error?.message ?? error)
			.split(token.value).join('[redacted]')
			.split(account.value).join('[redacted]'),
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
