/**
 * Empirical check of the Host write gate against the real cordis runtime shipped in
 * app.asar (4.1.0). It builds a bare context, registers the real index.js as a
 * plugin, and asserts:
 *   1. apply with a duplicated provider list does not throw and warns;
 *   2. `fiber.resolveConfig` — the call the config editor makes before it persists a
 *      candidate — rejects a duplicate with a message naming the id;
 *   3. a unique candidate resolves;
 *   4. an empty id is refused;
 *   5. after the instance is disposed the gate is gone, so activation stays tolerant
 *      (this is why the Config schema cannot be the gate).
 *
 * Needs @deepseek-ai/cordis + cosmokit + schemastery resolvable from the script:
 * run this copy from the extracted harness directory, not from _m2_probe.
 * Example:
 *   copy _m2_probe\hook-harness.mjs %TEMP%\dp-hook-harness\hook-harness.mjs
 *   cd %TEMP%\dp-hook-harness && node hook-harness.mjs
 */
const target = process.argv[2] ?? 'file:///C:/Users/c7353/.dsh/profiles/test/node_modules/@local/decision-playground/index.js';
const m = await import(target);
const { Context } = await import('@deepseek-ai/cordis');

const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);
const ACTIVE = 2;

const row = (id, kind = 'system-one') => ({
  id,
  kind,
  displayName: id,
  baseUrl: 'https://gateway.example/v1',
  endpoint: '/v1/systemone',
  credentialRef: 'DECISION_PLAYGROUND_' + id.toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_API_KEY',
  retryPolicy: 'default',
  models: [{ label: id, id }]
});

const duplicated = { providers: [row('acme'), row('clef', 'clef'), row('clef', 'clef')] };
const unique = { providers: [row('acme'), row('clef', 'clef')] };

const warnings = [];
const root = new Context();
const plainWarn = root.logger.warn.bind(root.logger);
root.logger.warn = (...args) => { warnings.push(args.map(String).join(' ')); plainWarn(...args); };
// Stub the injected services so the plugin's fiber can activate.
root.provide('credentials', {});
root.provide('configEditor', {});
root.provide('tools', {});
root.provide('settings', { configure() {} });

const fiber = root.plugin({ ...m, inject: [] }, duplicated);
await fiber;
check('plugin activated with a duplicated list', fiber.state === ACTIVE, 'state=' + fiber.state + ' err=' + (fiber._error && fiber._error.message));

const warned = warnings.join('\n');
check('activation warned about the duplicate id', warned.includes('duplicate provider id') && warned.includes('clef'), warned.split('\n')[0] ?? '(no warning)');

function resolve(candidate) {
  try {
    fiber.resolveConfig(candidate);
    return '(accepted)';
  } catch (error) {
    return String(error && error.message);
  }
}

const dupMessage = resolve(duplicated);
check('write gate rejects a duplicate candidate', dupMessage.includes('used by more than one provider') && dupMessage.includes('"clef"'), dupMessage);
const emptyMessage = resolve({ providers: [row('acme'), { ...row('acme'), id: '' }] });
check('write gate rejects an empty id', emptyMessage.includes('must start with a lowercase letter'), emptyMessage);
const uniqueMessage = resolve(unique);
check('write gate accepts a unique candidate', uniqueMessage === '(accepted)', uniqueMessage);
check('rejection did not mutate the candidate', duplicated.providers.filter((p) => p.id === 'clef').length === 2, 'rows=' + duplicated.providers.length);

await fiber.dispose();
await Promise.resolve();
const afterDispose = resolve(duplicated);
check('disposed instance no longer gates (load path stays tolerant)', afterDispose === '(accepted)', afterDispose);

console.log(results.join('\n'));
console.log('FAILURES=' + results.filter((line) => line.startsWith('FAIL')).length);
