const target = process.argv[2] ?? 'file:///C:/Users/c7353/.dsh/profiles/test/node_modules/@local/decision-playground/index.js';
const m = await import(target);
const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);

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
check('apiKeyRef grammar', m.apiKeyRef('sensenova') === 'DECISION_PLAYGROUND_SENSENOVA_API_KEY', m.apiKeyRef('sensenova'));
check('apiKeyRef sanitizes slug', m.apiKeyRef('my.vendor-2') === 'DECISION_PLAYGROUND_MY_VENDOR_2_API_KEY', m.apiKeyRef('my.vendor-2'));
check('accountIdRef per provider', m.accountIdRef('other') === 'DECISION_PLAYGROUND_OTHER_ACCOUNT_ID', m.accountIdRef('other'));

// R1: a built-in kind reuses the credential-center name instead of a bundle alias.
const clefRefs = m.providerCredentialRefs('clef', 'clef');
check('clef reuses Cloudflare token', clefRefs.credentialRef === 'CLOUDFLARE_AUTH_TOKEN', clefRefs.credentialRef);
check('clef reuses Cloudflare account', clefRefs.extraCredentialRef === 'CLOUDFLARE_ACCOUNT_ID', clefRefs.extraCredentialRef);
const jevRefs = m.providerCredentialRefs('jev', 'jev');
check('jev keeps its own ref', jevRefs.credentialRef === 'DECISION_PLAYGROUND_JEV_API_KEY', jevRefs.credentialRef);
const customRefs = m.providerCredentialRefs('system-one', 'acme-gateway');
check('custom derives its own ref', customRefs.credentialRef === 'DECISION_PLAYGROUND_ACME_GATEWAY_API_KEY', customRefs.credentialRef);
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
check('newProvider shape', good.kind === 'system-one' && good.endpoint === '/v1/systemone' && good.credentialRef === 'DECISION_PLAYGROUND_ACME_API_KEY');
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
check('second clef derives its own key ref', secondClef.credentialRef === 'DECISION_PLAYGROUND_CLEF_2_API_KEY', secondClef.credentialRef);
check('second clef derives its own account ref', secondClef.extraCredentialRef === 'DECISION_PLAYGROUND_CLEF_2_ACCOUNT_ID', secondClef.extraCredentialRef);
check('native clef row is pinned by id', m.BUILTIN_CREDENTIAL_REFS.clef.id === 'clef', String(m.BUILTIN_CREDENTIAL_REFS.clef.id));
check('extra credential kinds are declared', m.EXTRA_CREDENTIAL_KINDS.clef === true);
const secondJev = m.providerCredentialRefs('jev', 'jev-2');
check('second jev derives its own ref', secondJev.credentialRef === 'DECISION_PLAYGROUND_JEV_2_API_KEY' && secondJev.extraCredentialRef === undefined, JSON.stringify(secondJev));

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
check('same-kind rows keep distinct refs', nativeClefRow.credentialRef === 'CLOUDFLARE_AUTH_TOKEN' && secondClefRow.credentialRef === 'DECISION_PLAYGROUND_CLEF_2_API_KEY', [nativeClefRow.credentialRef, secondClefRow.credentialRef].join(' vs '));
check('second clef refs pass the grammar', [secondClefRow.credentialRef, secondClefRow.extraCredentialRef].every((ref) => REF.test(ref)), JSON.stringify([secondClefRow.credentialRef, secondClefRow.extraCredentialRef]));


console.log(results.join('\n'));
console.log('FAILURES=' + results.filter((line) => line.startsWith('FAIL')).length);
console.log('VOLATILE_META=' + JSON.stringify(meta === undefined ? null : Object.keys(meta)));
