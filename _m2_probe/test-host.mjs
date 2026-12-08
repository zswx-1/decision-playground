/**
 * M2 host suite: schema, config parsing, provider/credential helpers, the write
 * gate and the load-path dedupe.
 *
 * Usage: node test-host.mjs [file-url-or-path]
 * Defaults to the bundle installed into the test profile; pass a file URL or
 * path as argv[2] to check the repo source before installing it.
 */
import { createHash } from 'node:crypto';
import { describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget } from '../_probe_shared/probe-report.mjs';

installExitGuards('m2-test-host');
const target = resolveTarget(process.argv[2], installedTargetUrl('index.js'));
describeTarget(target, { probe: 'm2-test-host' });
const m = await import(target);
const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);
// R3: the derived reference now carries the first six sha256 hex digits of the
// original id, so expectations are computed rather than spelled out.
const hash6 = (id) => createHash('sha256').update(String(id), 'utf8').digest('hex').slice(0, 6);
const refOf = (id, tail = 'API_KEY') => `DECISION_PLAYGROUND_${String(id).toUpperCase().replace(/[^A-Z0-9]/g, '_')}_${hash6(id)}_${tail}`;

const sample = {
  defaultProvider: 'jev',
  defaultModels: { jev: 'jev-latest', clef: 'clef' },
  timeoutMs: 30000,
  providers: [
    { id: 'jev', kind: 'jev', displayName: 'Jev', baseUrl: 'https://api.typesafe.ai', endpoint: '/v1/systemone', credentialRef: 'DECISION_PLAYGROUND_JEV_API_KEY', retryPolicy: 'default', models: [{ label: 'jev-latest', id: 'jev-latest' }] },
    { id: 'clef', kind: 'clef', displayName: 'Clef', baseUrl: 'https://api.cloudflare.com/client/v4', endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/clef', credentialRef: 'CLOUDFLARE_AUTH_TOKEN', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID', retryPolicy: 'default', models: [{ label: 'clef', id: 'clef' }, { label: 'clef-flash', id: 'clef-flash' }, { label: 'clef-omni', id: 'clef-omni' }] }
  ]
};

const parsed = new m.Config(sample);
check('config parses', Array.isArray(parsed.providers.get()), 'providers=' + parsed.providers.get().length);
const clefModels = parsed.providers.get().find((provider) => provider.id === 'clef').models;
check('clef catalog keeps clef-omni', clefModels.some((model) => model.id === 'clef-omni'), JSON.stringify(clefModels.map((model) => model.id)));

// The serialized envelope is { uid, refs }: one node per schema position, with
// the field's `.volatile()` marker inside that node's meta.
const meta = m.Config.toJSON();
const rootNode = meta.refs[String(meta.uid)];
const topFields = rootNode.dict;
const volatileTop = ['defaultProvider', 'defaultModels', 'timeoutMs', 'providers']
  .filter((field) => meta.refs[String(topFields[field])].meta.volatile === true);
check('schema marks volatile fields', volatileTop.length === 4, volatileTop.join(','));
check('volatile under providers', meta.refs[String(topFields.providers)].meta.volatile === true, JSON.stringify(meta.refs[String(topFields.providers)].meta));

const fakeVolatile = { get: () => sample.providers };
check('readProviders handles volatile ref', m.readProviders({ providers: fakeVolatile }).length === 2);
check('readField plain', m.readField(7) === 7);
check('apiKeyRef grammar', m.apiKeyRef('acme') === refOf('acme'), m.apiKeyRef('acme'));
check('apiKeyRef sanitizes slug', m.apiKeyRef('my.vendor-2') === refOf('my.vendor-2'), m.apiKeyRef('my.vendor-2'));
check('apiKeyRef keeps colliding slugs apart', m.apiKeyRef('a-b') !== m.apiKeyRef('a_b'), m.apiKeyRef('a-b') + ' vs ' + m.apiKeyRef('a_b'));
check('accountIdRef per provider', m.accountIdRef('other') === refOf('other', 'ACCOUNT_ID'), m.accountIdRef('other'));

// R1: a built-in kind reuses the credential-center name instead of a bundle alias.
const clefRefs = m.providerCredentialRefs('clef', 'clef');
check('clef reuses Cloudflare token', clefRefs.credentialRef === 'CLOUDFLARE_AUTH_TOKEN', clefRefs.credentialRef);
check('clef reuses Cloudflare account', clefRefs.extraCredentialRef === 'CLOUDFLARE_ACCOUNT_ID', clefRefs.extraCredentialRef);
const jevRefs = m.providerCredentialRefs('jev', 'jev');
check('jev keeps its own ref', jevRefs.credentialRef === refOf('jev'), jevRefs.credentialRef);
const customRefs = m.providerCredentialRefs('system-one', 'acme-gateway');
check('custom derives its own ref', customRefs.credentialRef === refOf('acme-gateway'), customRefs.credentialRef);
check('custom has no extra ref', customRefs.extraCredentialRef === undefined);
check('builtin table is frozen', Object.isFrozen(m.BUILTIN_CREDENTIAL_REFS) && Object.isFrozen(m.BUILTIN_CREDENTIAL_REFS.clef));

const taken = ['provider', 'my-model'];
check('slug dedupe', m.providerIdFromName('My Model', taken) === 'my-model-2', m.providerIdFromName('My Model', taken));
check('slug empty fallback', m.providerIdFromName('***', []) === 'provider', m.providerIdFromName('***', []));

const bad = m.validateProvider({ id: 'Bad Id', displayName: '', baseUrl: 'ftp://x', endpoint: 'nope', models: [] });
check('validate rejects bad id', typeof bad === 'string', bad);
check('validate rejects digit-leading id', m.validateProvider({ id: '1acme', displayName: 'x', baseUrl: 'https://x', endpoint: '/', models: [] }) === 'Provider id must start with a lowercase letter');
check('validate accepts dotted id', m.validateProvider({ id: 'acme-gateway.1', displayName: 'x', baseUrl: 'https://x', endpoint: '/', models: [] }) === undefined);
const good = { ...m.newProvider('acme', 'Acme'), baseUrl: 'https://api.acme.ai' };
check('newProvider shape', good.kind === 'system-one' && good.endpoint === '/v1/systemone' && good.credentialRef === refOf('acme'));
check('validate accepts new provider', m.validateProvider(good) === undefined, String(m.validateProvider(good)));

const removed = m.removeProvider({ providers: sample.providers, defaultProvider: 'jev', defaultModels: { jev: 'jev-latest', clef: 'clef' } }, 'jev');
check('remove drops provider', removed.providers.length === 1 && removed.providers[0].id === 'clef');
check('remove drops model selection', removed.defaultModels.clef === 'clef' && removed.defaultModels.jev === undefined, JSON.stringify(removed.defaultModels));
check('remove falls back default', removed.defaultProvider === 'clef', removed.defaultProvider);

const upserted = m.upsertProvider(sample.providers, { ...good, kind: 'system-one' });
check('upsert appends', upserted.length === 3 && upserted[2].id === 'acme');
check('reconcile keeps', m.reconcileModel([{ label: 'a', id: 'a' }], 'a') === 'a');
check('reconcile resets', m.reconcileModel([{ label: 'a', id: 'a' }], 'gone') === 'a');
check('reconcile empty', m.reconcileModel([], 'x') === '');

/**
 * Schema-level assertion of the payload the settings page sends to the Host:
 * `credentials.describe(refs: string[])` — one positional array, at most 64
 * names, each matching the Host's reference grammar (REF_PATTERN in
 * @deepseek-ai/dsh-credentials, re-stated by describeRequestSchema).
 */
const REF = /^[A-Za-z_][A-Za-z0-9_]*$/;
const describeRequestSchema = { refs: (value) => Array.isArray(value.refs) && value.refs.length <= 64 && value.refs.every((ref) => typeof ref === 'string' && REF.test(ref)) };
const pageRefs = parsed.providers.get().flatMap((provider) => [provider.credentialRef, provider.extraCredentialRef]).filter((ref) => ref !== undefined);
check('every page ref passes the grammar', pageRefs.every((ref) => REF.test(ref)), JSON.stringify(pageRefs));
check('describe payload accepted', describeRequestSchema.refs({ refs: pageRefs }) === true);
check('describe payload rejected for slash refs', describeRequestSchema.refs({ refs: ['decision-playground/jev-api-key'] }) === false);

const text = JSON.stringify(parsed);
check('no secret in parsed config', !/FAKE_KEY_123/.test(text));

/**
 * R6: a second provider of the same kind is a separate account, so it owns
 * references derived from its provider id. Only the native `clef` row reuses the
 * Cloudflare names already present in the credential center.
 */
const secondClef = m.providerCredentialRefs('clef', 'clef-2');
check('second clef derives its own key ref', secondClef.credentialRef === refOf('clef-2'), secondClef.credentialRef);
check('second clef derives its own account ref', secondClef.extraCredentialRef === refOf('clef-2', 'ACCOUNT_ID'), secondClef.extraCredentialRef);
check('native clef row is pinned by id', m.BUILTIN_CREDENTIAL_REFS.clef.id === 'clef', String(m.BUILTIN_CREDENTIAL_REFS.clef.id));
check('extra credential kinds are declared', m.EXTRA_CREDENTIAL_KINDS.clef === true);
const secondJev = m.providerCredentialRefs('jev', 'jev-2');
check('second jev derives its own ref', secondJev.credentialRef === refOf('jev-2') && secondJev.extraCredentialRef === undefined, JSON.stringify(secondJev));

const twoClef = {
	defaultProvider: 'jev',
	defaultModels: { jev: 'jev-latest', clef: 'clef' },
	timeoutMs: 30000,
	providers: [
		sample.providers[0],
		sample.providers[1],
		{
			id: 'clef-2',
			kind: 'clef',
			displayName: 'Clef · Cloudflare (2)',
			baseUrl: 'https://api.cloudflare.com/client/v4',
			endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/clef',
			credentialRef: secondClef.credentialRef,
			extraCredentialRef: secondClef.extraCredentialRef,
			retryPolicy: 'default',
			models: [{ label: 'clef', id: 'clef' }]
		}
	]
};
const parsedTwo = new m.Config(twoClef);
const clefRows = parsedTwo.providers.get();
const nativeClefRow = clefRows.find((provider) => provider.id === 'clef');
const secondClefRow = clefRows.find((provider) => provider.id === 'clef-2');
check('two providers of one kind parse', clefRows.length === 3, 'n=' + clefRows.length);
check('same-kind rows keep distinct refs', nativeClefRow.credentialRef === 'CLOUDFLARE_AUTH_TOKEN' && secondClefRow.credentialRef === refOf('clef-2'), [nativeClefRow.credentialRef, secondClefRow.credentialRef].join(' vs '));
check('second clef refs pass the grammar', [secondClefRow.credentialRef, secondClefRow.extraCredentialRef].every((ref) => REF.test(ref)), JSON.stringify([secondClefRow.credentialRef, secondClefRow.extraCredentialRef]));



/**
 * Host-side provider id uniqueness (the user's v1.2.7 decision): the client form
 * only refuses a duplicate when a row is created, and a hand-edited profile patch
 * never passes through the form, so the Host validates the list itself.
 */
const acmeRow = { ...m.newProvider('acme', 'Acme'), baseUrl: 'https://api.acme.ai' };
const jevRow = sample.providers[0];
const clefRow = sample.providers[1];

check('PROVIDER_ID_PATTERN is the documented grammar', m.PROVIDER_ID_PATTERN.source === '^[a-z][a-z0-9._-]{0,63}$', m.PROVIDER_ID_PATTERN.source);
check('validateProvider reuses the shared id message', m.PROVIDER_ID_MESSAGE === 'Provider id must start with a lowercase letter', m.PROVIDER_ID_MESSAGE);
check('id grammar accepts a slug with dots', m.PROVIDER_ID_PATTERN.test('acme-gateway.1') && m.PROVIDER_ID_PATTERN.test('acme') && m.PROVIDER_ID_PATTERN.test('a'));

const uniqueMessage = m.validateProviderList([jevRow, clefRow, acmeRow]);
check('unique provider list is accepted', uniqueMessage === undefined, String(uniqueMessage));
check('single provider passes the list check', m.validateProviderList([acmeRow]) === undefined);

const duplicateMessage = m.validateProviderList([jevRow, clefRow, { ...clefRow }]);
check('duplicate id is rejected', typeof duplicateMessage === 'string', duplicateMessage);
check('duplicate error names the id', duplicateMessage === 'Provider id "clef" is used by more than one provider', duplicateMessage);
check('duplicate error names the same id as found', m.findDuplicateProviderIds([jevRow, clefRow, { ...clefRow }]).join(',') === 'clef');
check('every duplicated id is listed once in order', JSON.stringify(m.findDuplicateProviderIds([jevRow, clefRow, { ...jevRow }, { ...clefRow }, { ...jevRow }])) === JSON.stringify(['jev', 'clef']), JSON.stringify(m.findDuplicateProviderIds([jevRow, clefRow, { ...jevRow }, { ...clefRow }, { ...jevRow }])));
check('empty id is rejected', m.validateProviderList([jevRow, { ...acmeRow, id: '' }]) === 'Provider id must start with a lowercase letter');
check('missing id is rejected', m.validateProviderList([jevRow, { ...acmeRow, id: undefined }]) === 'Provider id must start with a lowercase letter');
check('malformed id is rejected', m.validateProviderList([jevRow, { ...acmeRow, id: 'Acme Gateway' }]) === 'Provider id must start with a lowercase letter');
check('two empty ids count as one repeated value', JSON.stringify(m.findDuplicateProviderIds([{ id: '' }, { id: '' }])) === JSON.stringify(['']), JSON.stringify(m.findDuplicateProviderIds([{ id: '' }, { id: '' }])));
check('empty id is refused for its syntax before uniqueness', m.validateProviderList([{ id: '' }, { id: '' }]) === 'Provider id must start with a lowercase letter');
check('load dedupe collapses empty ids too', m.dedupeProviders([{ id: '' }, { id: '' }]).providers.length === 1);
check('ids are compared as stored strings', m.findDuplicateProviderIds([{ id: 'acme' }, { id: 'Acme' }]).length === 0);

/**
 * Load defense: a stored list that already repeats an id activates deterministically
 * instead of throwing — the first row wins and later rows are reported, so a stale
 * duplicate cannot reach a second credential-reference consumer.
 */
const storedRows = [jevRow, clefRow, { ...clefRow, displayName: 'Clef (second)' }];
const deduped = m.dedupeProviders(storedRows);
check('dedupe keeps the first row of a duplicate id', deduped.providers.length === 2 && deduped.providers[1] === clefRow, 'n=' + deduped.providers.length);
check('dedupe reports the ignored id', JSON.stringify(deduped.duplicateIds) === JSON.stringify(['clef']), JSON.stringify(deduped.duplicateIds));
check('dedupe keeps a unique list untouched', (() => { const kept = m.dedupeProviders([jevRow, clefRow]); return kept.providers.length === 2 && kept.duplicateIds.length === 0; })());
check('dedupe never throws on a non-array', m.dedupeProviders(undefined).providers.length === 0);
check('validateProviderList never throws on a non-array', m.validateProviderList(undefined) === undefined);

/**
 * apply() carries both rules: it warns about the duplicates it just ignored and
 * registers the write gate on the fiber's `internal/config` hook chain (the path
 * the config editor resolves through before it persists a candidate).
 */
const logLines = [];
const hookRegistrations = [];
const applyCtx = {
  logger: { warn: (...args) => logLines.push(args.map(String).join(' ')) },
  fiber: { uid: 1 },
  on: (event, listener) => { hookRegistrations.push({ event, listener }); return () => {}; },
  inject: () => {},
};
let applyError;
try { m.apply(applyCtx, { ...sample, providers: storedRows }); } catch (error) { applyError = error; }
check('apply tolerates a duplicated stored list', applyError === undefined, applyError === undefined ? undefined : String(applyError && applyError.message));
check('apply warns about the duplicate id', logLines.length === 1 && logLines[0].includes('duplicate provider id') && logLines[0].includes('clef'), JSON.stringify(logLines));
check('apply warns with the kept row count', logLines[0].includes('2 provider row(s) kept'), JSON.stringify(logLines));
check('apply registers the write gate on internal/config', hookRegistrations.length === 1 && hookRegistrations[0].event === 'internal/config', JSON.stringify(hookRegistrations.map((entry) => entry.event)));

const gate = hookRegistrations[0].listener;
const gateFor = (providers) => {
  let outcome;
  try {
    outcome = gate(applyCtx.fiber, () => ({ providers }));
  } catch (error) {
    return String(error && error.message);
  }
  return outcome;
};
const gateDuplicate = gateFor([jevRow, clefRow, { ...clefRow }]);
check('write gate rejects a duplicate candidate', gateDuplicate.includes('used by more than one provider') && gateDuplicate.includes('"clef"'), gateDuplicate);
check('write gate reports its own entry id', gateDuplicate.startsWith('decision-playground: '), gateDuplicate);
const uniqueCandidate = gateFor([jevRow, clefRow]);
check('write gate accepts a unique candidate', uniqueCandidate !== null && typeof uniqueCandidate === 'object' && uniqueCandidate.providers.length === 2, JSON.stringify(uniqueCandidate.providers.map((row) => row.id)));
check('write gate passes other fibers through', (() => {
  const other = { providers: [jevRow, clefRow, { ...clefRow }] };
  try { return gate({ uid: 2 }, () => other) === other; } catch (error) { return String(error && error.message); }
})());

finish(results, { tail: ['VOLATILE_META=' + JSON.stringify(meta === undefined ? null : Object.keys(meta))] });
