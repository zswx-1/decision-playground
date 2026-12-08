/**
 * M2 write suite: the settings-page save payload, the Host duplicate-id gate and
 * the load-path dedupe.
 *
 * Usage: node test-write.mjs [file-url-or-path]
 * Defaults to the bundle installed into the test profile; pass a file URL or
 * path as argv[2] to check the repo source before installing it.
 */
import { createHash } from 'node:crypto';
import { describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget } from '../_probe_shared/probe-report.mjs';

installExitGuards('m2-test-write');
const target = resolveTarget(process.argv[2], installedTargetUrl('index.js'));
describeTarget(target, { probe: 'm2-test-write' });
const m = await import(target);
// R3: derived references append the first six sha256 hex digits of the original id.
const hash6 = (id) => createHash('sha256').update(String(id), 'utf8').digest('hex').slice(0, 6);
const refOf = (id, tail = 'API_KEY') => `DECISION_PLAYGROUND_${String(id).toUpperCase().replace(/[^A-Z0-9]/g, '_')}_${hash6(id)}_${tail}`;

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
check('new provider ref derives from typed id', m.newProvider('acme-gateway', '').credentialRef === refOf('acme-gateway'));
check('fake secret is not a ref', !pageRefs.includes(secretLike));
check('clef refs are not bundle-owned', !pageRefs.some((ref) => ref.startsWith('DECISION_PLAYGROUND_CLEF')));

/**
 * R6: adding a second provider of kind `clef` must not write, read, or clear the
 * credential-center names the native row owns. The page derives both of the new
 * row's references from its provider id.
 */
const secondClefRefs = m.providerCredentialRefs('clef', 'clef-2');
const secondClef = {
  id: 'clef-2',
  kind: 'clef',
  displayName: 'Clef (second)',
  baseUrl: 'https://api.cloudflare.com/client/v4',
  endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/clef',
  credentialRef: secondClefRefs.credentialRef,
  extraCredentialRef: secondClefRefs.extraCredentialRef,
  retryPolicy: 'default',
  models: [{ label: 'clef', id: 'clef' }]
};
const withSecondClef = {
  ...candidate,
  providers: m.upsertProvider(nextProviders, secondClef),
  defaultModels: { ...candidate.defaultModels, 'clef-2': 'clef' }
};
const parsedSecond = new m.Config(withSecondClef);
const parsedRows = parsedSecond.providers.get();
check('two same-kind providers save together', parsedRows.length === 4, 'n=' + parsedRows.length);
check('second clef owns its key ref', secondClefRefs.credentialRef === refOf('clef-2'), secondClefRefs.credentialRef);
check('second clef owns its account ref', secondClefRefs.extraCredentialRef === refOf('clef-2', 'ACCOUNT_ID'), secondClefRefs.extraCredentialRef);
check('native clef still reuses Cloudflare', parsedRows.find((provider) => provider.id === 'clef').credentialRef === 'CLOUDFLARE_AUTH_TOKEN');
check('same-kind rows hold different refs', parsedRows.find((provider) => provider.id === 'clef').credentialRef !== parsedRows.find((provider) => provider.id === 'clef-2').credentialRef, JSON.stringify(parsedRows.filter((provider) => provider.kind === 'clef').map((provider) => provider.credentialRef)));
check('second clef shares no ref with the native row', (() => {
  const native = parsedRows.find((provider) => provider.id === 'clef');
  const second = parsedRows.find((provider) => provider.id === 'clef-2');
  return second.credentialRef !== native.credentialRef && second.extraCredentialRef !== native.extraCredentialRef;
})(), JSON.stringify([secondClef.credentialRef, secondClef.extraCredentialRef]));
check('second clef refs pass the grammar', [secondClef.credentialRef, secondClef.extraCredentialRef].every((ref) => REF.test(ref)), JSON.stringify([secondClef.credentialRef, secondClef.extraCredentialRef]));
check('second clef payload carries no secret', !JSON.stringify(withSecondClef).includes(secretLike));


/**
 * v1.2.7: the Host refuses a candidate provider list that repeats an id. The page's
 * own save payload is unique by construction (`upsertProvider` keys on id), so the
 * gate only ever fires for a list another writer produced — a hand-edited profile
 * patch, or an older client.
 */
const payloadIds = nextProviders.map((provider) => provider.id);
check('page save payload has no duplicate id', new Set(payloadIds).size === payloadIds.length, JSON.stringify(payloadIds));
check('page save payload passes the Host list gate', m.validateProviderList(nextProviders) === undefined, String(m.validateProviderList(nextProviders)));
check('page save payload with two clef rows also passes', m.validateProviderList(withSecondClef.providers) === undefined, String(m.validateProviderList(withSecondClef.providers)));

const duplicatedPayload = [...withSecondClef.providers, { ...secondClef }];
const refusedMessage = m.validateProviderList(duplicatedPayload);
check('duplicated save payload is refused', refusedMessage === 'Provider id "clef-2" is used by more than one provider', refusedMessage);
check('refused message can be shown to the user', /Provider id "[^"]+" is used by more than one provider/.test(refusedMessage), refusedMessage);

check('upsert replaces instead of appending a duplicate', m.upsertProvider(nextProviders, { ...acme, displayName: 'Acme again' }).length === nextProviders.length, 'n=' + m.upsertProvider(nextProviders, { ...acme, displayName: 'Acme again' }).length);
check('a save payload with an empty id is refused', m.validateProviderList([...withSecondClef.providers, { ...acme, id: '' }]) === 'Provider id must start with a lowercase letter');

const dedupedPayload = m.dedupeProviders(duplicatedPayload);
check('load defense keeps one row of the duplicated id', dedupedPayload.providers.length === withSecondClef.providers.length && dedupedPayload.duplicateIds.join(',') === 'clef-2', 'n=' + dedupedPayload.providers.length + ' dups=' + JSON.stringify(dedupedPayload.duplicateIds));
check('load defense keeps the first matching row', dedupedPayload.providers.filter((provider) => provider.id === 'clef-2').length === 1);

finish(results);
