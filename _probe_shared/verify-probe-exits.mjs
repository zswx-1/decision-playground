/**
 * Self-check for the probe reporting contract (R1 test infrastructure).
 *
 * For every suite under `_m2_probe/`, `_m3_probe/` and `_m4_probe/` this runner
 * spawns the probe with `DP_PROBE_SENTINEL_FAIL=1`, which makes `finish()`
 * append one deliberate `FAIL` line. A suite that fails assertions must exit
 * non-zero; before R1 the three M2 suites printed FAILURES and still exited 0,
 * so a red suite read as green. This script is the proof that the exit code now
 * follows the failures, and it also asserts that each run announces its loaded
 * target and bundle version.
 *
 * It additionally runs one probe WITHOUT the sentinel (expect exit 0) so the
 * sentinel — not an always-failing suite — is what flips the code, and runs one
 * direct uncaught-exception case to prove `installExitGuards()`.
 *
 * Usage: node _probe_shared/verify-probe-exits.mjs
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(here, '..')
const reportUrl = pathToFileURL(join(here, 'probe-report.mjs')).href

const PROBES = [
	'_m2_probe/test-host.mjs',
	'_m2_probe/test-client-mount.mjs',
	'_m2_probe/test-write.mjs',
	'_m3_probe/test-adapter.mjs',
	'_m4_probe/test-m4-host.mjs',
	'_m4_probe/test-m4-client.mjs',
	'_m4_probe/test-m4-panel-layout.mjs',
	'_m4_probe/test-m4-bridge-wire.mjs',
	'_m4_probe/test-m4-credentials.mjs',
	'_m4_probe/test-m4-rows-validation.mjs',
	'_m4_probe/test-m4-repair-gate.mjs',
	'_m4_probe/test-m4-op-epoch.mjs'
]

const failures = []
const lines = []
const summarize = (text) => {
	const match = /FAILURES=(\d+)/.exec(text)
	return match === null ? undefined : Number(match[1])
}
const hasBanner = (text) => ['PROBE=', 'TARGET=', 'TARGET_KIND=', 'BUNDLE_VERSION='].every((token) => text.includes(token))

function run(label, args, env) {
	const result = spawnSync(process.execPath, args, {
		cwd: repoRoot,
		encoding: 'utf8',
		timeout: 180000,
		env: { ...process.env, ...env }
	})
	const text = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
	const status = result.status
	return { label, status, text, failures: summarize(text), banner: hasBanner(text) }
}

function expect(label, runResult, predicate, expectation) {
	const base = `exit=${runResult.status} expected=${expectation} failures=${runResult.failures ?? 'n/a'} banner=${runResult.banner ? 'ok' : 'MISSING'}`
	const ok = predicate(runResult)
	lines.push(`${ok ? 'PASS' : 'FAIL'} ${label} ${base}`)
	if (!ok) failures.push({ label, expectation, base, tail: runResult.text.slice(-800) })
}

for (const probe of PROBES) {
	const runResult = run(`sentinel:${probe}`, [join(repoRoot, probe)], { DP_PROBE_SENTINEL_FAIL: '1' })
	expect(
		`sentinel ${probe} exits non-zero with an injected failure`,
		runResult,
		(result) => result.status === 1 && (result.failures ?? 0) >= 1 && result.text.includes('SENTINEL=injected-fail') && result.banner,
		'1 + FAILURES>=1 + SENTINEL line + target banner'
	)
}

const clean = run('clean:_m2_probe/test-host.mjs', [join(repoRoot, '_m2_probe/test-host.mjs')], { DP_PROBE_SENTINEL_FAIL: '' })
expect(
	'clean _m2_probe/test-host.mjs still exits 0 (sentinel is the only difference)',
	clean,
	(result) => result.status === 0 && result.failures === 0 && result.banner,
	'0 + FAILURES=0 + target banner'
)

const guard = run('guard:uncaught-exception', [
	'--input-type=module',
	'-e',
	`import { installExitGuards } from ${JSON.stringify(reportUrl)}; installExitGuards('self-check'); throw new Error('deliberate uncaught exception')`
], { DP_PROBE_SENTINEL_FAIL: '' })
expect(
	'uncaught exception exits non-zero through installExitGuards',
	guard,
	(result) => result.status === 1 && result.text.includes('deliberate uncaught exception'),
	'1 + FATAL line'
)

console.log(lines.join('\n'))
console.log(`FAILURES=${failures.length}`)
for (const failure of failures) {
	console.log(`--- ${failure.label} :: expected ${failure.expectation} (${failure.base})`)
	console.log(failure.tail)
}
process.exitCode = failures.length === 0 ? 0 : 1
