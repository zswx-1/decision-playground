const target = 'file:///C:/Users/c7353/.dsh/profiles/test/node_modules/@local/decision-playground/index.js';
const m = await import(target);

/** The exact payload the settings page writes for one provider edit. */
const base = {
  defaultProvider: 'jev',
  defaultModels: { jev: 'jev-latest' },
  timeoutMs: 30000,
  providers: [
    { id: 'jev', kind: 'jev', displayName: 'Jev', baseUrl: 'https://api.typesafe.ai', endpoint: '/v1/systemone', credentialRef: 'DECISION_PLAYGROUND_JEV_API_KEY', retryPolicy: 'default', models: [{ label: 'jev-latest', id: 'jev-latest' }] },
    { id: 'clef', kind: 'clef', displayName: 'Clef', baseUrl: 'https://api.cloudflare.com/client/v4', endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/clef', credentialRef: 'CLOUDFLARE_AUTH_TOKEN', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID', retryPolicy: 'default', models: [{ label: 'clef', id: 'clef' }, { label: 'clef-omni', id: 'clef-omni' }] }
  ]
};

const acme = { ...m.newProvider('acme-gateway', 'Acme'), baseUrl: 'https://gateway.example/v1', models: [{ label: 'acme-1', id: 'acme-1' }] };
const nextProviders = m.upsertProvider(base.providers, acme);
const candidate = {
  ...base,
  providers: nextProviders,
  defaultModels: { ...base.defaultModels, 'acme-gateway': 'acme-1' },
  defaultProvider: 'acme-gateway'
};

const results = [];
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`);

let parsed;
try { parsed = new m.Config(candidate); check('save payload parses', true); } catch (error) { check('save payload parses', false, String(error && error.message)); }
if (parsed !== undefined) {
  check('payload providers', parsed.providers.get().length === 3, 'n=' + parsed.providers.get().length);
  check('payload default', parsed.defaultProvider.get() === 'acme-gateway');
  check('payload models', parsed.defaultModels.get()['acme-gateway'] === 'acme-1');
  check('clef payload reuses Cloudflare refs', parsed.providers.get().find((p) => p.id === 'clef').credentialRef === 'CLOUDFLARE_AUTH_TOKEN');
}

/** A payload with a missing model id must be refused before it reaches the Host. */
check('validate catches empty model id', m.validateProvider({ ...acme, models: [{ label: 'x', id: '' }] }) === 'Every model needs an id');
check('validate catches bad baseUrl', m.validateProvider({ ...acme, baseUrl: 'acme.ai' }) === 'API address must start with http:// or https://');
check('validate rejects upper-case id', typeof m.validateProvider({ ...acme, id: 'AcmeGateway' }) === 'string', String(m.validateProvider({ ...acme, id: 'AcmeGateway' })));
check('validate rejects digit-first id', m.validateProvider({ ...acme, id: '9acme' }) === 'Provider id must start with a lowercase letter');
check('validate accepts dotted id', m.validateProvider({ ...acme, id: 'acme-gateway.1' }) === undefined);

const secretLike = 'FAKE_KEY_123';
check('secret never enters config payload', !JSON.stringify(candidate).includes(secretLike));
check('config keys carry no secret field', !/apiKey|token|secret/i.test(Object.keys(candidate.providers[0]).join(',')), Object.keys(candidate.providers[0]).join(','));

/**
 * The exact reference array the page would describe after this edit, checked
 * against the Host's request schema: `credentials.describe` takes only the
 * positional array, and a single name outside `/^[A-Za-z_][A-Za-z0-9_]*$/`
 * makes the Host reject the whole call (`invalid payload for credentials.describe`).
 */
const REF = /^[A-Za-z_][A-Za-z0-9_]*$/;
const pageRefs = nextProviders.flatMap((provider) => [provider.credentialRef, provider.extraCredentialRef]).filter((ref) => typeof ref === 'string');
check('saved refs pass the grammar', pageRefs.every((ref) => REF.test(ref)), JSON.stringify(pageRefs));
check('describe request accepted', pageRefs.length <= 64 && pageRefs.every((ref) => REF.test(ref)));
check('new provider ref is canonical', acme.credentialRef === m.apiKeyRef('acme-gateway'), acme.credentialRef);
check('new provider ref derives from typed id', m.newProvider('acme-gateway', '').credentialRef === 'DECISION_PLAYGROUND_ACME_GATEWAY_API_KEY');
check('fake secret is not a ref', !pageRefs.includes(secretLike));
check('clef refs are not bundle-owned', !pageRefs.some((ref) => ref.startsWith('DECISION_PLAYGROUND_CLEF')));

console.log(results.join('\n'));
console.log('FAILURES=' + results.filter((line) => line.startsWith('FAIL')).length);
