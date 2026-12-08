/**
 * Shared reporting contract for every decision-playground probe.
 *
 * Three rules, applied by every suite under `_m2_probe/`, `_m3_probe/` and
 * `_m4_probe/` (R1 test-infrastructure batch):
 *
 *  1. A probe that saw at least one `FAIL` line exits non-zero. `finish()`
 *     prints the results, prints `FAILURES=<n>`, sets `process.exitCode = 1`
 *     when n > 0, and `installExitGuards()` maps an uncaught exception or an
 *     unhandled rejection to the same non-zero code. Before R1 the M2 suites
 *     printed `FAILURES` and still exited 0, so a broken suite looked green.
 *  2. Every probe announces WHAT it loaded before importing it: the resolved
 *     file URL, whether it is the installed test-profile copy or the repo
 *     source, and the bundle version read from the nearest package.json. This
 *     is printed at startup and repeated at the end as `REPORT_TARGET=...` so
 *     even a tail-only log shows the tested artifact.
 *  3. `DP_PROBE_SENTINEL_FAIL=1` injects one deliberate `FAIL` line into the
 *     report. `verify-probe-exits.mjs` runs each probe in that mode and
 *     asserts exit code 1, which is the self-check for rule 1.
 *
 * Default target: the bundle installed into the `test` profile (its
 * node_modules is the only tree that also carries @deepseek-ai/schemastery).
 * Every probe accepts an override as argv[2] — a file URL or a plain path.
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const PROFILE_NAME = 'test'
export const PROFILE_ROOT = (process.env.DP_PROBE_PROFILE || `C:/Users/c7353/.dsh/profiles/${PROFILE_NAME}`).replace(/\\/g, '/')
export const SENTINEL_ENV = 'DP_PROBE_SENTINEL_FAIL'
export const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url))
const PROBE_ROOT = dirname(fileURLToPath(import.meta.url))

let currentTarget

/** File URL of one bundle file in the installed test-profile copy. */
export function installedTargetUrl(fileName = 'index.js') {
	return pathToFileURL(join(PROFILE_ROOT, 'node_modules', '@local', 'decision-playground', fileName)).href
}

/** File URL of one bundle file in the repo working tree. */
export function repoTargetUrl(fileName = 'index.js') {
	return pathToFileURL(join(REPO_ROOT, 'decision-playground', fileName)).href
}

/**
 * Resolve argv[2] as a target override.
 * @param {string|undefined} argvTarget - file URL or path from the command line.
 * @param {string} defaultUrl - default probe target.
 * @returns {string} the file URL to load.
 */
export function resolveTarget(argvTarget, defaultUrl) {
	const value = typeof argvTarget === 'string' ? argvTarget.trim() : ''
	if (value === '') return defaultUrl
	return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : pathToFileURL(value).href
}

/** Nearest package.json walking up from one file. */
function packageJsonOf(file) {
	let dir = dirname(file)
	for (let depth = 0; depth < 6; depth += 1) {
		const candidate = join(dir, 'package.json')
		if (existsSync(candidate)) return candidate
		const parent = dirname(dir)
		if (parent === dir) break
		dir = parent
	}
	return undefined
}

/** installed-copy | repo-source | override, from the resolved path. */
function classifyTarget(file) {
	const normalized = file.replace(/\\/g, '/')
	const installed = `${PROFILE_ROOT}/node_modules/@local/decision-playground/`
	const repo = `${REPO_ROOT.replace(/\\/g, '/').replace(/\/?$/, '/')}decision-playground/`
	if (normalized.startsWith(installed)) return 'installed-copy'
	if (normalized.startsWith(repo)) return 'repo-source'
	return 'override'
}

/**
 * Announce the artifact under test and read its version.
 * @param {string} targetUrl - file URL to be imported by the probe.
 * @param {{probe: string}} options - probe label for the banner.
 * @returns {{url: string, file: string, version: string, kind: string}} target facts.
 */
export function describeTarget(targetUrl, options = {}) {
	const url = new URL(targetUrl)
	const file = fileURLToPath(url)
	if (!existsSync(file)) {
		console.error(`FATAL target not found: ${url.href}`)
		console.error(`FATAL install the bundle into the ${PROFILE_NAME} profile or pass a file URL as argv[2]`)
		throw new Error(`probe target not found: ${file}`)
	}
	const pkgPath = packageJsonOf(file)
	let version = 'unknown'
	if (pkgPath !== undefined) {
		try {
			version = JSON.parse(readFileSync(pkgPath, 'utf8')).version ?? 'unknown'
		} catch {
			version = 'unreadable'
		}
	}
	const kind = classifyTarget(file)
	currentTarget = { url: url.href, file, version, kind }
	console.log(`PROBE=${options.probe ?? 'unknown'}`)
	console.log(`TARGET=${currentTarget.url}`)
	console.log(`TARGET_KIND=${kind}`)
	console.log(`BUNDLE_VERSION=${version}`)
	console.log(`USAGE=node <probe> [file-url-or-path]  (default: installed ${PROFILE_NAME}-profile copy)`)
	return currentTarget
}

/**
 * Make an uncaught exception / unhandled rejection produce exit code 1.
 * @param {string} label - probe name for the fatal line.
 */
export function installExitGuards(label = 'probe') {
	let settled = false
	const fatal = (error) => {
		if (settled) return
		settled = true
		const detail = error !== null && typeof error === 'object' && typeof error.stack === 'string' ? error.stack : String(error)
		console.error(`FATAL ${label}: ${detail}`)
		process.exitCode = 1
		// Let pending stdout flush, but never let a lingering handle turn a
		// fatal run into an apparent success.
		const timer = setTimeout(() => process.exit(1), 250)
		timer.unref()
	}
	process.on('uncaughtException', fatal)
	process.on('unhandledRejection', fatal)
}

/**
 * Print the probe report and set the exit code.
 *
 * @param {string[]} results - one `PASS ...` / `FAIL ...` line per assertion.
 * @param {{join?: string, tail?: string[]}} [options] - line separator and extra lines.
 * @returns {string[]} the failure lines.
 */
export function finish(results, options = {}) {
	const join = options.join ?? '\n'
	const lines = results.slice()
	if (process.env[SENTINEL_ENV] === '1') {
		console.log('SENTINEL=injected-fail')
		lines.push(`FAIL sentinel: injected failure assertion (${SENTINEL_ENV}=1)`)
	}
	const failures = lines.filter((line) => String(line).startsWith('FAIL'))
	console.log(lines.join(join))
	console.log(`FAILURES=${failures.length}`)
	for (const line of options.tail ?? []) console.log(line)
	if (currentTarget !== undefined) {
		console.log(`REPORT_TARGET=${currentTarget.url} VERSION=${currentTarget.version} KIND=${currentTarget.kind}`)
	}
	if (failures.length > 0) process.exitCode = 1
	return failures
}

/** Absolute path of a probe file, for the self-check runner. */
export function probePath(relativePath) {
	return join(PROBE_ROOT, '..', relativePath)
}
