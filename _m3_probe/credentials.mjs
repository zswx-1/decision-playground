/**
 * Probe-side credential resolution that follows the same precedence the official
 * `@deepseek-ai/dsh-credentials-local` provider documents:
 *
 *   $DSH_HOME/.credentials.yaml  (provider-managed `refs:` block)
 *   > inherited process environment
 *   > <invocation cwd>/.env
 *   > $DSH_HOME/.env
 *
 * The probe reads the very file the Host provider writes, so a value saved in the
 * settings page reaches the probe without being copied anywhere. Values are returned
 * to the caller only: this module never logs or serializes them.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh');

/** Strip one layer of YAML quoting and a trailing comment from a scalar. */
function scalar(raw) {
	let value = String(raw ?? '').trim();
	if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
		value = value.slice(1, -1)
			.replace(/\\"/g, '"')
			.replace(/\\n/g, '\n')
			.replace(/\\\\/g, '\\');
	} else if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
		value = value.slice(1, -1).replace(/''/g, "'");
	} else {
		value = value.replace(/\s+#.*$/, '').trim();
	}
	return value;
}

/** Parse only the `refs:` mapping of the managed credentials document. */
export function parseManagedRefs(text) {
	const refs = new Map();
	let inRefs = false;
	for (const line of String(text ?? '').split(/\r?\n/)) {
		if (/^refs\s*:\s*$/.test(line)) {
			inRefs = true;
			continue;
		}
		if (!inRefs) continue;
		if (/^\S/.test(line)) {
			inRefs = false;
			continue;
		}
		const match = /^\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(line);
		if (match !== null) refs.set(match[1], scalar(match[2]));
	}
	return refs;
}

/** Parse a dotenv file, ignoring blanks and comments. */
function parseDotEnv(text) {
	const values = new Map();
	for (const line of String(text ?? '').split(/\r?\n/)) {
		const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
		if (match !== null) values.set(match[1], scalar(match[2]));
	}
	return values;
}

function readIfPresent(path) {
	try {
		return readFileSync(path, 'utf8');
	} catch {
		return undefined;
	}
}

/**
 * Resolve one reference without ever logging the result.
 * @param {string} ref - credential reference name.
 * @returns {{value: string, source: string}|undefined} value plus its layer.
 */
export function resolveCredential(ref) {
	const managed = parseManagedRefs(readIfPresent(join(DSH_HOME, '.credentials.yaml')));
	const fromManaged = managed.get(ref);
	if (typeof fromManaged === 'string' && fromManaged !== '') return { value: fromManaged, source: 'managed' };
	const fromEnv = process.env[ref];
	if (typeof fromEnv === 'string' && fromEnv !== '') return { value: fromEnv, source: 'env' };
	const cwdEnv = parseDotEnv(readIfPresent(join(process.cwd(), '.env')));
	const fromCwd = cwdEnv.get(ref);
	if (typeof fromCwd === 'string' && fromCwd !== '') return { value: fromCwd, source: 'project-env' };
	const homeEnv = parseDotEnv(readIfPresent(join(DSH_HOME, '.env')));
	const fromHome = homeEnv.get(ref);
	if (typeof fromHome === 'string' && fromHome !== '') return { value: fromHome, source: 'user-env' };
	return undefined;
}

/**
 * Presence-only report for every reference, safe to print.
 * @param {string[]} refs - reference names.
 * @returns {Record<string, string>} reference -> source or "absent".
 */
export function credentialPresence(refs) {
	const report = {};
	for (const ref of refs) {
		const hit = resolveCredential(ref);
		report[ref] = hit === undefined ? 'absent' : hit.source;
	}
	return report;
}
