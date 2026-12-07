/** Scan the working tree for the two real credential values; print file names only. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { resolveCredential } from './credentials.mjs';

const secrets = ['CLOUDFLARE_AUTH_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']
	.map((ref) => resolveCredential(ref)?.value)
	.filter((value) => typeof value === 'string' && value !== '');
if (secrets.length !== 2) {
	console.log('MISSING_CREDENTIALS');
	process.exit(2);
}

const root = 'C:/Users/c7353/Documents/deepseek-harness/decision-playground';
const skipDirs = new Set(['.git', '_m1_extract', '_m2_extract', 'node_modules']);
const hits = [];
let scanned = 0;
walk(root);
console.log(JSON.stringify({ scanned, hits }, null, 2));
process.exit(hits.length === 0 ? 0 : 1);

function walk(dir) {
	for (const name of readdirSync(dir)) {
		if (skipDirs.has(name)) continue;
		const path = join(dir, name);
		const info = statSync(path);
		if (info.isDirectory()) {
			walk(path);
			continue;
		}
		if (info.size > 4 * 1024 * 1024) continue;
		let text;
		try {
			text = readFileSync(path, 'utf8');
		} catch {
			continue;
		}
		scanned += 1;
		if (secrets.some((secret) => text.includes(secret))) hits.push(path.slice(root.length + 1));
	}
}
