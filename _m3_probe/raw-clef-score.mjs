/** Discover the exact score question wire shape accepted by Cloudflare Clef (shape only). */
import { resolveCredential } from './credentials.mjs';

const token = resolveCredential('CLOUDFLARE_AUTH_TOKEN');
const account = resolveCredential('CLOUDFLARE_ACCOUNT_ID');
if (token === undefined || account === undefined) {
	console.log('MISSING_CREDENTIALS');
	process.exit(2);
}
const url = `https://api.cloudflare.com/client/v4/accounts/${account.value}/ai/run/@cf/cloudflare/clef`;
const variants = {
	criteriaList: {
		risk: { type: 'score', instructions: 'How risky is shipping now?', criteria: ['low', 'medium', 'high'] }
	},
	scoreList: {
		risk: { type: 'score', instructions: 'How risky is shipping now?', score: { criteria: ['low', 'medium', 'high'] } }
	},
	noTypeCriteriaList: {
		risk: { instructions: 'How risky is shipping now?', criteria: ['low', 'medium', 'high'] }
	},
	levelsList: {
		risk: { type: 'score', instructions: 'How risky is shipping now?', levels: ['low', 'medium', 'high'] }
	}
};
for (const [name, questions] of Object.entries(variants)) {
	const started = Date.now();
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', authorization: `Bearer ${token.value}` },
		body: JSON.stringify({ model: 'clef', state: 'Green build, approved review.', questions }),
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
	const result = parsed?.result;
	console.log(JSON.stringify({
		variant: name,
		status: response.status,
		latencyMs: Date.now() - started,
		errors: Array.isArray(parsed?.errors) ? parsed.errors.map((error) => ({ code: error?.code, message: redact(error?.message) })) : undefined,
		answers: result?.answers === undefined ? undefined : result.answers,
		usage: result?.usage
	}, null, 2));
}
