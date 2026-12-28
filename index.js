/** Host half of the decision-playground bundle.
 *
 * M2 scope: the provider/model configuration model plus the small pure helpers the
 * browser settings page and (from M3) the adapter share.
 *
 * M3 scope: the network adapter `runDecision`. It resolves a provider
 * spec and its credentials through `ctx.credentials.resolve` (the same reference a
 * settings page writes), expands the endpoint template, sends the System One request,
 * normalizes the answer list, and maps failures to stable codes. Credential values
 * stay in this process: they are never persisted, logged, or attached to an error.
 *
 * M4 scope (this version): one shared operation (`createDecisionOperation`) behind
 * both callers the user-actions guidance asks for — the right-sidebar panel through
 * the Connection plugin's `/api` exact Fetch route (`connection.fetch.register`), and
 * the `decision_run` agent tool. The operation re-reads the volatile provider
 * configuration on every call, so
 * settings edits apply without a plugin restart.
 *
 * Configuration is persisted by the profile's config editor through the settings
 * form (`@deepseek-ai/dsh-settings`); fields are declared volatile so the browser
 * settings page can edit them in place instead of restarting the plugin.
 */
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import z from "@deepseek-ai/schemastery";

export const inject = ["credentials", "configEditor", "tools"];

/** Default endpoint template for a custom System One compatible provider. */
export const DEFAULT_ENDPOINT = "/v1/systemone";

/** Loader entry id of this bundle; also the settings namespace and config form id. */
export const ENTRY_ID = "decision-playground";

/**
 * The grammar a credential reference must satisfy on the Host
 * (`@deepseek-ai/dsh-credentials` brands one, and the `credentials` Remote rejects
 * anything else as `bad-request`): a POSIX environment-variable identifier.
 */
export const CREDENTIAL_REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Whether a stored string could name a credential reference at all.
 * @param {unknown} value - candidate reference.
 * @returns {boolean} true when the Host's reference grammar accepts it.
 */
export function isCredentialRefName(value) {
	return typeof value === "string" && CREDENTIAL_REF_PATTERN.test(value);
}

/**
 * The grammar of a provider id: one lowercase letter, then up to 63 characters
 * from `a-z0-9._-`. The client form, `validateProvider` and the config-level
 * `validateProviderList` quote one rule, so a row the form refuses is the same row
 * a write cannot store.
 */
export const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9._-]{0,63}$/;

/** Message for every provider id outside {@link PROVIDER_ID_PATTERN}, the empty string included. */
export const PROVIDER_ID_MESSAGE = "Provider id must start with a lowercase letter";

const ModelEntry = z.object({
	label: z.string().required(),
	id: z.string().required(),
	agentEnabled: z.boolean()
});

const ProviderSpec = z.object({
	id: z.string().required(),
	kind: z.union([z.const("jev"), z.const("clef"), z.const("system-one")]).required(),
	displayName: z.string().required(),
	baseUrl: z.string().required(),
	endpoint: z.string().required(),
	authHeader: z.string(),
	credentialRef: z.string().required(),
	extraCredentialRef: z.string(),
	retryPolicy: z.union([z.const("default"), z.const("none"), z.const("aggressive")]).default("default"),
	models: z.array(ModelEntry).default([])
});

export const Config = z.object({
	defaultProvider: z.string().default("jev").volatile(),
	defaultModels: z.dict(String).default({ jev: "jev-latest", clef: "clef" }).volatile(),
	timeoutMs: z.number().min(1).default(30000).volatile(),
	agentCallsEnabled: z.boolean().volatile(),
	providers: z.array(ProviderSpec).default([]).volatile()
});

/**
 * Read one configuration field that may have been parsed as a live reference.
 * @param {unknown} value - the raw or volatile field value.
 * @returns {unknown} the current plain value.
 */
export function readField(value) {
	if (value !== null && typeof value === "object" && typeof value.get === "function") return value.get();
	return value;
}

function stripModelGrants(providers) {
	if (!Array.isArray(providers)) return providers;
	return providers.map((spec) => {
		if (!isObject(spec) || !Array.isArray(spec.models)) return spec;
		return {
			...spec,
			models: spec.models.map((model) => {
				if (!isObject(model)) return model;
				const { agentEnabled: _agentEnabled, ...rest } = model;
				return rest;
			})
		};
	});
}

function fieldsWithoutAgentAccess(config) {
	return Object.fromEntries(Object.entries(config)
		.filter(([key]) => key !== "agentCallsEnabled")
		.map(([key, value]) => {
			const plain = readField(value);
			return [key, key === "providers" ? stripModelGrants(plain) : plain];
		}));
}

function normalizeProviderForGrantlessCompare(spec) {
	if (!isObject(spec)) return spec;
	try {
		return stripModelGrants([ProviderSpec(structuredClone(spec))])[0];
	} catch {
		return spec;
	}
}

function sameGrantlessFields(proposed, saved) {
	const { providers: proposedProviders, ...proposedFields } = proposed;
	const { providers: savedProviders, ...savedFields } = saved;
	// Top-level fields (timeoutMs, defaultProvider, defaultModels, ...) stay exact:
	// a field omitted in raw config must not become an explicit default here.
	if (!isDeepStrictEqual(proposedFields, savedFields)) return false;
	if (Object.hasOwn(proposed, "providers") !== Object.hasOwn(saved, "providers")) return false;
	if (!Object.hasOwn(proposed, "providers")) return true;
	if (!Array.isArray(proposedProviders) || !Array.isArray(savedProviders)) {
		return isDeepStrictEqual(proposedProviders, savedProviders);
	}
	if (proposedProviders.length !== savedProviders.length) return false;
	return proposedProviders.every((spec, index) => {
		const other = savedProviders[index];
		// Only omitted retryPolicy/models may inherit schema defaults; explicit
		// null is a value write, never an omission, and must fail this exception.
		if (isObject(spec) && (spec.retryPolicy === null || spec.models === null)) return false;
		if (isObject(other) && (other.retryPolicy === null || other.models === null)) return false;
		return isDeepStrictEqual(
			normalizeProviderForGrantlessCompare(spec), normalizeProviderForGrantlessCompare(other));
	});
}

function matchesEffectiveConfig(rawFields, effectiveFields) {
	if (isDeepStrictEqual(rawFields, effectiveFields)) return true;
	// The waterfall sees raw fields before the schema supplies defaults.
	try {
		return isDeepStrictEqual(fieldsWithoutAgentAccess(Config(structuredClone(rawFields))), effectiveFields);
	} catch {
		return false;
	}
}

function checkModelGrantRevocation(proposedProviders, currentProviders) {
	if (!Array.isArray(proposedProviders) || !Array.isArray(currentProviders)) {
		return { valid: false, changed: false };
	}
	if (proposedProviders.length !== currentProviders.length) return { valid: false, changed: false };
	let changed = false;
	for (let i = 0; i < proposedProviders.length; i += 1) {
		const proposed = proposedProviders[i];
		const current = currentProviders[i];
		if (!isObject(proposed) || !isObject(current)) return { valid: false, changed: false };
		const proposedModels = Array.isArray(proposed.models) ? proposed.models : [];
		const currentModels = Array.isArray(current.models) ? current.models : [];
		if (proposedModels.length !== currentModels.length) return { valid: false, changed: false };
		for (let j = 0; j < proposedModels.length; j += 1) {
			const nextGrant = proposedModels[j]?.agentEnabled;
			const prevGrant = currentModels[j]?.agentEnabled;
			if (nextGrant === true && prevGrant !== true) return { valid: false, changed: false };
			if (prevGrant === true && nextGrant !== true) {
				if (nextGrant !== undefined && nextGrant !== false) return { valid: false, changed: false };
				changed = true;
			} else if (nextGrant !== prevGrant) {
				return { valid: false, changed: false };
			}
		}
	}
	return { valid: true, changed };
}

function onlyRevokesAgentAccess(candidate, config, rawConfig) {
	const currentSwitch = readField(config.agentCallsEnabled);
	const proposedSwitch = readField(candidate.agentCallsEnabled);
	const switchClosed = proposedSwitch === false && currentSwitch !== false;
	if (!switchClosed && proposedSwitch !== currentSwitch) return false;
	const revocation = checkModelGrantRevocation(readProviders(candidate), readProviders(config));
	if (!revocation.valid || (!switchClosed && !revocation.changed)) return false;

	const effective = fieldsWithoutAgentAccess(config);
	const proposed = fieldsWithoutAgentAccess(candidate);
	if (!matchesEffectiveConfig(proposed, effective)) return false;

	// The form preflight still sees the old raw input. The Loader replaces
	// that input before validating again, while the live references still
	// hold the pre-write config.
	if (rawConfig === undefined) return true;
	// Real fibers retain a raw object. Recognize only the pre-write raw state
	// (config-editor preflight) or the replaced candidate raw state (Loader
	// volatile re-resolution). Retained failed external YAML or an unmatched
	// switch value must fail closed back to validateProviderList.
	if (!isObject(rawConfig)) return false;
	if (rawConfig.agentCallsEnabled !== currentSwitch && rawConfig.agentCallsEnabled !== proposedSwitch) return false;
	const saved = fieldsWithoutAgentAccess(rawConfig);
	if (!matchesEffectiveConfig(saved, effective)) return false;
	return sameGrantlessFields(proposed, saved);
}

/**
 * Read the provider list from a plugin configuration object.
 * @param {object} config - the configuration object passed to `apply`.
 * @returns {object[]} providers, empty when unset.
 */
export function readProviders(config) {
	const source = config === null || typeof config !== "object" ? undefined : config.providers;
	const providers = readField(source);
	return Array.isArray(providers) ? providers : [];
}

/**
 * The provider id of one row, or undefined when the row carries no usable id.
 * @param {unknown} spec - one provider row.
 * @returns {string|undefined} the id as stored, without normalization.
 */
function providerIdOf(spec) {
	if (spec === null || typeof spec !== "object") return undefined;
	return typeof spec.id === "string" ? spec.id : undefined;
}

/**
 * Collect the provider ids that appear more than once in a provider list, in
 * first-appearance order.
 * @param {object[]} providers - provider rows.
 * @returns {string[]} duplicated ids, empty when the list is unique.
 */
export function findDuplicateProviderIds(providers) {
	const list = Array.isArray(providers) ? providers : [];
	const seen = new Set();
	const duplicates = [];
	for (const spec of list) {
		const id = providerIdOf(spec);
		if (id === undefined) continue;
		if (!seen.has(id)) {
			seen.add(id);
			continue;
		}
		if (!duplicates.includes(id)) duplicates.push(id);
	}
	return duplicates;
}

/** Find ambiguous model IDs within one provider, including whitespace aliases. */
export function findDuplicateModelIds(models) {
	const seen = new Set();
	const duplicates = new Set();
	for (const model of Array.isArray(models) ? models : []) {
		const id = typeof model?.id === "string" ? model.id.trim() : "";
		if (id === "") continue;
		if (seen.has(id)) duplicates.add(id);
		seen.add(id);
	}
	return [...duplicates];
}

/**
 * Configuration-level rule above {@link validateProvider}: a provider id is the key
 * two rows derive one credential reference from, so a list may not repeat one.
 *
 * This is the Host's own gate. The client form already refuses a duplicate row, but a
 * hand-edited profile patch reaches the Host without passing through the form. The id
 * rule is the same {@link PROVIDER_ID_PATTERN} the form and `validateProvider` use, and
 * an empty id is refused rather than compared as a value of its own.
 * @param {object[]} providers - the provider rows of a candidate configuration.
 * @param {object[]} previousProviders - the currently effective provider rows.
 * @returns {string|undefined} a message naming the first problem, or undefined.
 */
export function validateProviderList(providers, previousProviders = []) {
	const list = Array.isArray(providers) ? providers : [];
	for (const spec of list) {
		const id = providerIdOf(spec);
		if (id === undefined || !PROVIDER_ID_PATTERN.test(id)) return PROVIDER_ID_MESSAGE;
	}
	const duplicate = findDuplicateProviderIds(list)[0];
	if (duplicate !== undefined) return `Provider id "${duplicate}" is used by more than one provider`;
	const previousById = new Map();
	for (const spec of Array.isArray(previousProviders) ? previousProviders : []) {
		const id = providerIdOf(spec);
		if (id === undefined) continue;
		if (!previousById.has(id)) previousById.set(id, []);
		previousById.get(id).push(spec);
	}
	for (const spec of list) {
		const previous = previousById.get(spec.id) ?? [];
		const modelId = findDuplicateModelIds(spec.models)[0];
		// A repair may keep either stored row, but it may not transplant a
		// conflicted catalog onto another row or grant additional access.
		if (modelId !== undefined && !previous.some((row) => (previous.length === 1 || sameProviderMetadata(spec, row))
			&& sameModelRows(spec, row) && retainsOnlySavedGrants(spec, row))) {
			return `Provider "${spec.id}" has duplicate model id "${modelId}". Use a unique ID for each model.`;
		}
		if (previous.length > 1 && !canKeepAgentGrants(spec, previous)) {
			return `Provider "${spec.id}" cannot keep Agent access from a duplicate provider row. Save the repaired provider, then grant access separately.`;
		}
	}
	return undefined;
}

function canKeepAgentGrants(candidate, previous) {
	if (!Array.isArray(candidate.models) || !candidate.models.some((model) => model?.agentEnabled === true)) return true;
	const [first, ...shadowed] = previous;
	const sameRow = (row) => sameProviderMetadata(candidate, row) && sameModelRows(candidate, row);
	if (!sameRow(first)) return false;
	// Identical stored rows cannot prove which one survived. Keep only the
	// grants carried by the effective first row while the conflict existed.
	return !shadowed.some(sameRow) || retainsOnlySavedGrants(candidate, first);
}

function sameModelRows(candidate, previous) {
	return Array.isArray(previous.models) && previous.models.length === candidate.models.length
		&& candidate.models.every((model, index) => {
			const before = previous.models[index];
			return model?.id === before?.id && model?.label === before?.label;
		});
}

function retainsOnlySavedGrants(candidate, previous) {
	return candidate.models.every((model, index) => model?.agentEnabled !== true || previous.models[index]?.agentEnabled === true);
}

function sameProviderMetadata(candidate, previous) {
	const { models: _candidateModels, ...candidateFields } = candidate;
	const { models: _previousModels, ...previousFields } = previous;
	if (isDeepStrictEqual(candidateFields, previousFields)) return true;
	try {
		// The stored row may already carry schema-supplied defaults.
		return isDeepStrictEqual(ProviderSpec(candidateFields), ProviderSpec(previousFields));
	} catch {
		return false;
	}
}

/**
 * Detach the provider list a running instance may use: the first row of an id wins
 * and later rows of that id are ignored.
 *
 * Activation never refuses a stored configuration. A profile patch edited by hand may
 * already repeat an id, and refusing to start would hide the whole plugin instead of
 * the one row. {@link validateProviderList} is the write-path gate (the config editor
 * resolves every candidate through this fiber's config hooks before persisting it);
 * this function is the load-path rule that keeps a stale duplicate harmless.
 * @param {object[]} providers - provider rows as stored.
 * @returns {{providers: object[], duplicateIds: string[]}} the kept rows and the ids
 *   that were ignored because an earlier row already owns them.
 */
export function dedupeProviders(providers) {
	const list = Array.isArray(providers) ? providers : [];
	const seen = new Set();
	const kept = [];
	const duplicateIds = [];
	for (const spec of list) {
		const id = providerIdOf(spec);
		if (id === undefined) {
			kept.push(spec);
			continue;
		}
		if (seen.has(id)) {
			if (!duplicateIds.includes(id)) duplicateIds.push(id);
			continue;
		}
		seen.add(id);
		kept.push(spec);
	}
	return { providers: kept, duplicateIds };
}

/**
 * Uppercase one provider id into the tail of a credential reference.
 * @param {string} id - provider id, a lowercase slug.
 * @returns {string} `[A-Z0-9_]` only, so the reference stays inside the grammar.
 */
function refSegment(id) {
	return String(id === undefined || id === null ? "" : id)
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, "_")
		|| "PROVIDER";
}

/** Length of the deterministic suffix that separates colliding sanitized ids. */
export const CREDENTIAL_HASH_LENGTH = 6;

/**
 * Deterministic short hash of the **original** provider id.
 *
 * The sanitized tail is lossy (`a-b`, `a_b` and `a.b` all become `A_B`), so the
 * tail alone cannot identify one row. Appending the first six hex digits of
 * sha256 keeps two legal ids apart without a migration table.
 * @param {string|undefined} id - provider id as stored.
 * @returns {string} six lowercase hexadecimal digits.
 */
export function credentialHash6(id) {
	const source = id === undefined || id === null ? "" : String(id);
	return createHash("sha256").update(source, "utf8").digest("hex").slice(0, CREDENTIAL_HASH_LENGTH);
}

/**
 * Build the credential reference a provider's API key is stored under.
 * @param {string} id - provider id.
 * @returns {string} `DECISION_PLAYGROUND_<ID>_<HASH6>_API_KEY`.
 */
export function apiKeyRef(id) {
	return `DECISION_PLAYGROUND_${refSegment(id)}_${credentialHash6(id)}_API_KEY`;
}

/**
 * Build the credential reference a provider's account id is stored under.
 * @param {string} id - provider id; Clef when omitted.
 * @returns {string} `DECISION_PLAYGROUND_<ID>_<HASH6>_ACCOUNT_ID`.
 */
export function accountIdRef(id) {
	const source = id === undefined ? "clef" : id;
	return `DECISION_PLAYGROUND_${refSegment(source)}_${credentialHash6(source)}_ACCOUNT_ID`;
}

/**
 * Providers whose credentials already exist in the credential center under a
 * name the user (or another integration) created: reuse that reference instead
 * of asking for a bundle-owned duplicate.
 *
 * Clef talks to Cloudflare, so the Cloudflare references already present in the
 * credential center are the real values; a `DECISION_PLAYGROUND_CLEF_*` alias
 * would always read "not set". Both names satisfy `CREDENTIAL_REF_PATTERN`.
 *
 * The reuse is bound to the one native row (`id`), not to the kind: a second
 * provider of the same kind is a different account with its own key, so it owns
 * references derived from its provider id. Sharing by kind would make both rows
 * read and overwrite the same credential value.
 */
export const BUILTIN_CREDENTIAL_REFS = Object.freeze({
	clef: Object.freeze({
		id: "clef",
		credentialRef: "CLOUDFLARE_AUTH_TOKEN",
		extraCredentialRef: "CLOUDFLARE_ACCOUNT_ID"
	})
});

/**
 * Kinds that carry a second credential (Cloudflare account id) besides the API
 * key. A per-row provider of such a kind stores that value under its own
 * reference too.
 */
export const EXTRA_CREDENTIAL_KINDS = Object.freeze({ clef: true });

/**
 * Resolve the credential references a provider reads and writes: the native
 * built-in row reuses the credential-center name, every other row (including a
 * second provider of the same kind) derives its own references from its id.
 * @param {string} kind - provider kind.
 * @param {string} id - provider id, already validated as a slug.
 * @returns {{credentialRef: string, extraCredentialRef?: string}} reference names.
 */
export function providerCredentialRefs(kind, id) {
	const builtin = typeof kind === "string" && Object.hasOwn(BUILTIN_CREDENTIAL_REFS, kind)
		? BUILTIN_CREDENTIAL_REFS[kind]
		: undefined;
	if (builtin !== undefined && builtin.id === id) {
		return { credentialRef: builtin.credentialRef, extraCredentialRef: builtin.extraCredentialRef };
	}
	const refs = { credentialRef: apiKeyRef(id) };
	if (typeof kind === "string" && Object.hasOwn(EXTRA_CREDENTIAL_KINDS, kind) && EXTRA_CREDENTIAL_KINDS[kind] === true) {
		refs.extraCredentialRef = accountIdRef(id);
	}
	return refs;
}

/**
 * References owned by the credential center rather than by one provider row.
 * A non-native row that still stores one of these names must not read or
 * delete it: those names are shared with other integrations.
 */
export const SHARED_CREDENTIAL_REFS = Object.freeze(
	Object.values(BUILTIN_CREDENTIAL_REFS).flatMap((refs) => [refs.credentialRef, refs.extraCredentialRef])
);

/**
 * Whether one reference belongs to the credential center (shared), so a row's
 * deletion must skip it.
 * @param {unknown} ref - candidate reference.
 * @returns {boolean} true for `CLOUDFLARE_*` and any future shared name.
 */
export function isSharedCredentialRef(ref) {
	return typeof ref === "string" && SHARED_CREDENTIAL_REFS.includes(ref);
}

/**
 * Resolve the **effective** references one stored provider row reads and
 * writes. This is the single rule the Host runtime and the settings page must
 * agree on:
 *
 *  1. A native built-in row (id === builtin.id) reuses the credential-center
 *     names; a stale stored alias on that row never wins.
 *  2. Every other row takes a persisted `credentialRef` when it satisfies the
 *     credential grammar and is not a shared credential-center name. This
 *     keeps pre-hash references (and hand-picked aliases) working with zero
 *     migration.
 *  3. Otherwise the reference is derived from the id, including the
 *     deterministic hash suffix that keeps sanitized collisions apart.
 *
 * @param {object} spec - one stored provider row or draft.
 * @returns {{credentialRef: string|undefined, extraCredentialRef?: string|undefined}} refs.
 */
export function providerCredentialRefsFor(spec) {
	if (spec === null || typeof spec !== "object") return { credentialRef: undefined };
	const kind = spec.kind;
	const id = providerIdOf(spec);
	const builtin = typeof kind === "string" && Object.hasOwn(BUILTIN_CREDENTIAL_REFS, kind)
		? BUILTIN_CREDENTIAL_REFS[kind]
		: undefined;
	if (builtin !== undefined && builtin.id === id) {
		return { credentialRef: builtin.credentialRef, extraCredentialRef: builtin.extraCredentialRef };
	}
	const derivable = id !== undefined && PROVIDER_ID_PATTERN.test(id);
	const credentialRef = isCredentialRefName(spec.credentialRef) && !isSharedCredentialRef(spec.credentialRef)
		? spec.credentialRef
		: (derivable ? apiKeyRef(id) : undefined);
	const refs = { credentialRef };
	if (typeof kind === "string" && Object.hasOwn(EXTRA_CREDENTIAL_KINDS, kind) && EXTRA_CREDENTIAL_KINDS[kind] === true) {
		refs.extraCredentialRef = isCredentialRefName(spec.extraCredentialRef) && !isSharedCredentialRef(spec.extraCredentialRef)
			? spec.extraCredentialRef
			: (derivable ? accountIdRef(id) : undefined);
	}
	return refs;
}

/**
 * Slugs a display name into a provider id that satisfies the config schema.
 * @param {string} name - user-facing display name.
 * @param {Iterable<string>} taken - ids already in use.
 * @returns {string} a unique, URL-safe id.
 */
export function providerIdFromName(name, taken) {
	let base = String(name === undefined || name === null ? "" : name)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40) || "provider";
	if (!/^[a-z]/.test(base)) base = `p-${base}`.slice(0, 40);
	const used = new Set(taken === undefined ? [] : taken);
	if (!used.has(base)) return base;
	for (let index = 2; ; index += 1) {
		const candidate = `${base}-${index}`;
		if (!used.has(candidate)) return candidate;
	}
}

/**
 * Build the provider row a new custom provider starts from.
 * @param {string} id - the new provider id.
 * @param {string} displayName - the display name to show.
 * @returns {object} a complete provider spec.
 */
export function newProvider(id, displayName) {
	return {
		id,
		kind: "system-one",
		displayName,
		baseUrl: "",
		endpoint: DEFAULT_ENDPOINT,
		credentialRef: providerCredentialRefs("system-one", id).credentialRef,
		retryPolicy: "default",
		models: []
	};
}

/**
 * Replace one provider by id, or append it when the id is new.
 * @param {object[]} providers - current providers.
 * @param {object} spec - the provider to store.
 * @returns {object[]} a new provider array.
 */
export function upsertProvider(providers, spec) {
	const list = Array.isArray(providers) ? providers : [];
	const index = list.findIndex((entry) => entry !== null && entry !== undefined && entry.id === spec.id);
	if (index === -1) return [...list, spec];
	const next = list.slice();
	next[index] = spec;
	return next;
}

/**
 * Remove one provider and the configuration that points at it.
 * @param {object} config - plugin configuration, possibly volatile.
 * @param {string} id - the provider id to remove.
 * @returns {{providers: object[], defaultProvider: string, defaultModels: Record<string, string>}}
 *   the values to write back.
 */
export function removeProvider(config, id) {
	const providers = readProviders(config).filter((entry) => entry.id !== id);
	const defaultModels = { ...(readField(config.defaultModels) || {}) };
	delete defaultModels[id];
	const currentDefault = readField(config.defaultProvider);
	const defaultProvider = currentDefault === id
		? (providers[0] === undefined ? "" : providers[0].id)
		: currentDefault;
	return { providers, defaultModels, defaultProvider };
}

/**
 * Pick the model id a provider should select once `modelList` is its catalog.
 * @param {object[]} modelList - the provider's model directory.
 * @param {string|undefined} current - the model id selected before the edit.
 * @returns {string} the id to keep selected, empty when there is no model.
 */
export function reconcileModel(modelList, current) {
	const models = Array.isArray(modelList) ? modelList : [];
	if (current !== undefined && models.some((entry) => entry.id === current)) return current;
	return models.length === 0 ? "" : models[0].id;
}

/**
 * Reject a provider spec that could not be saved or could not be called safely.
 * @param {object} spec - the candidate provider.
 * @returns {string|undefined} a message naming the first problem, or undefined.
 */
export function validateProvider(spec) {
	if (spec === undefined || spec === null) return "Provider is missing";
	if (typeof spec.id !== "string" || !PROVIDER_ID_PATTERN.test(spec.id)) return PROVIDER_ID_MESSAGE;
	if (typeof spec.displayName !== "string" || spec.displayName.trim() === "") return "Display name is required";
	if (typeof spec.endpoint !== "string" || !spec.endpoint.startsWith("/")) return "Endpoint must start with /";
	if (typeof spec.baseUrl !== "string" || !/^https?:\/\//.test(spec.baseUrl)) return "API address must start with http:// or https://";
	for (const model of Array.isArray(spec.models) ? spec.models : []) {
		if (typeof model.id !== "string" || model.id.trim() === "") return "Every model needs an id";
	}
	return undefined;
}

/**
 * Register the settings-page presentation policy and the two configuration rules
 * that cannot be expressed by the Config schema:
 *
 * - load defense: a stored list that repeats an id activates with the first row of
 *   each id and a warning (`dedupeProviders`) instead of refusing to start. The
 *   effective provider list of this instance is `dedupeProviders(readProviders(config))
 *   .providers` — the M3 adapter must read providers through that pair, so a
 *   hand-edited duplicate cannot reach a second credential-reference consumer.
 * - write gate: the config editor resolves every candidate write through this
 *   fiber's `internal/config` waterfall before it persists the profile patch, so a
 *   candidate with an empty, malformed or repeated id is refused there
 *   (`validateProviderList`). Disabling Agent access alone is always available.
 *   The schema itself stays permissive on purpose:
 *   cordis validates the stored config through the same schema at activation, and a
 *   hard schema failure would take the whole plugin down instead of the one row.
 *   This listener only exists while this instance runs, so a duplicate that is
 *   already on disk still loads once and is then visible in the settings form.
 *
 * @param {object} ctx - the plugin context.
 * @param {object} config - the validated configuration passed to `apply`.
 */
export function apply(ctx, config) {
	const loaded = dedupeProviders(readProviders(config));
	if (loaded.duplicateIds.length > 0) {
		ctx.logger.warn(
			`${ENTRY_ID}: ignoring duplicate provider id(s) ${loaded.duplicateIds.join(", ")}; ` +
			`${loaded.providers.length} provider row(s) kept, the first row of an id wins`
		);
	}
	ctx.on("internal/config", (fiber, next) => {
		const candidate = next();
		if (fiber !== ctx.fiber) return candidate;
		// Allow closing the safety switch or revoking existing model grants
		// even when legacy rows require repair.
		if (onlyRevokesAgentAccess(candidate, config, fiber.rawConfig)) return candidate;
		const problem = validateProviderList(readProviders(candidate), readProviders(config));
		if (problem !== undefined) throw new Error(`${ENTRY_ID}: ${problem}`);
		return candidate;
	});
	// M4: the panel and the agent tool share one operation. The operation is the
	// only place a request is normalized, so both callers produce the same wire
	// body and the same error codes.
	const operation = createDecisionOperation(createDecisionRunner(ctx, config));
	registerDecisionRunTool(ctx, operation, config);
	registerDecisionTool(ctx, createDecisionListModelsTool(ctx, config));
	registerDecisionBridge(ctx, operation);
	ctx.inject(["settings"], (child) => {
		const settings = child.get("settings");
		child.effect(() => {
			if (settings === undefined || typeof settings.configure !== "function") return;
			return settings.configure({ auto: false }, ctx.fiber);
		}, "decision-playground: own settings page");
	});
}

/* ================================================================== *
 * M3 adapter: one System One request
 * ================================================================== */

/**
 * Stable failure codes returned by {@link runDecision}. The Client never renders
 * provider text directly; it maps these codes to locale copy, and the message is
 * diagnostic prose with every credential value redacted.
 */
export const DECISION_ERROR_CODES = Object.freeze({
	badRequest: "bad-request",
	badConfig: "bad-config",
	credentialMissing: "credential-missing",
	invalidCredential: "invalid-credential",
	rateLimited: "rate-limited",
	timeout: "timeout",
	cancelled: "cancelled",
	network: "network",
	badResponse: "bad-response",
	providerError: "provider-error"
});

/** A failure raised by the decision adapter. Never carries a credential value. */
export class DecisionError extends Error {
	/**
	 * @param {string} code - one of {@link DECISION_ERROR_CODES}.
	 * @param {string} message - diagnostic text, already redacted.
	 * @param {{status?: number, retryAfterMs?: number, attempts?: number}} [details] - safe facts.
	 */
	constructor(code, message, details = {}) {
		super(message);
		this.name = "DecisionError";
		this.code = code;
		if (details.status !== undefined) this.status = details.status;
		if (details.retryAfterMs !== undefined) this.retryAfterMs = details.retryAfterMs;
		if (details.attempts !== undefined) this.attempts = details.attempts;
	}

	/** Project the safe facts only; `message` must already be redacted. */
	toJSON() {
		const out = { code: this.code, message: this.message };
		if (this.status !== undefined) out.status = this.status;
		if (this.retryAfterMs !== undefined) out.retryAfterMs = this.retryAfterMs;
		if (this.attempts !== undefined) out.attempts = this.attempts;
		return out;
	}
}

/** Question ids are shared with the Client form and the tool schema. */
export const QUESTION_ID_PATTERN = /^[A-Za-z0-9_.-]{1,100}$/;

/** Timeout used when the configuration leaves `timeoutMs` empty or invalid. */
export const DEFAULT_TIMEOUT_MS = 30000;

/** Largest delay that Node accepts without resetting the timer to 1 ms. */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Retry semantics, one row per provider `retryPolicy`:
 *
 * - `none`       0 retries (one attempt).
 * - `default`    1 retry (two attempts), 300 ms backoff.
 * - `aggressive` 3 retries (four attempts), 500/1000/2000 ms backoff.
 *
 * A `Retry-After` header is honored for every retryable failure and raises the wait
 * to at least the header value (capped at 30 s). `invalid-credential`, `bad-request`,
 * `bad-config`, `credential-missing` and `bad-response` are never retried: repeating
 * them only burns quota.
 */
export const RETRY_POLICIES = Object.freeze({
	none: Object.freeze({ maxRetries: 0, baseDelayMs: 0, maxDelayMs: 0 }),
	default: Object.freeze({ maxRetries: 1, baseDelayMs: 300, maxDelayMs: 5000 }),
	aggressive: Object.freeze({ maxRetries: 3, baseDelayMs: 500, maxDelayMs: 5000 })
});

/** Upper bound on a provider `Retry-After` wait, so one header cannot stall a turn. */
export const MAX_RETRY_AFTER_MS = 30000;

/**
 * Upper bound on one provider response body. A body is read incrementally and
 * the attempt fails as `bad-response` past this size, so a misbehaving provider
 * (or an endless stream) cannot pin the panel or the tool on unbounded memory.
 */
export const MAX_RESPONSE_BYTES = 1024 * 1024;

/** UTF-8 codec shared by the streaming body reader. */
const UTF8_ENCODER = new TextEncoder();

const RETRYABLE_CODES = new Set([
	DECISION_ERROR_CODES.rateLimited,
	DECISION_ERROR_CODES.timeout,
	DECISION_ERROR_CODES.network,
	DECISION_ERROR_CODES.providerError
]);

const QUESTION_TYPES = new Set(["noul", "choice", "score"]);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isObject(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** @param {unknown} value @returns {boolean} */
function isNonEmptyString(value) {
	return typeof value === "string" && value.trim() !== "";
}

/**
 * Join a base URL and an endpoint path without producing `//` or a repeated
 * `/v1` segment.
 *
 * Rule: trailing slashes on the base and leading slashes on the path are dropped,
 * then a path whose first segment repeats the base's last segment loses that
 * segment (`https://gw/v1` + `/v1/systemone` → `https://gw/v1/systemone`). A
 * repeated slash is collapsed everywhere except in the scheme separator.
 * @param {string} baseUrl - provider base address.
 * @param {string} endpoint - expanded endpoint path.
 * @returns {string} the request URL, empty when `baseUrl` is empty.
 */
export function joinUrl(baseUrl, endpoint) {
	const base = String(baseUrl === undefined || baseUrl === null ? "" : baseUrl).trim();
	if (base === "") return "";
	const path = String(endpoint === undefined || endpoint === null ? "" : endpoint).trim();
	if (/^https?:\/\//i.test(path)) return path.replace(/([^:])\/{2,}/g, "$1/");
	const head = base.replace(/\/+$/, "");
	let tail = path.replace(/^\/+/, "");
	if (tail === "") return head;
	const headSegments = head.split("/");
	const firstTail = tail.split("/")[0];
	const hasOriginOnly = /^https?:\/\//i.test(head) && headSegments.length <= 3;
	if (!hasOriginOnly && firstTail !== "" && headSegments[headSegments.length - 1] === firstTail) {
		tail = tail.slice(firstTail.length).replace(/^\/+/, "");
	}
	const joined = tail === "" ? head : `${head}/${tail}`;
	return joined.replace(/([^:])\/{2,}/g, "$1/");
}

/**
 * Validate one path-segment substitution value (`{model}` or `{accountId}`).
 * Rejects path separators, dot-segments, query/fragment delimiters, percent
 * escapes, whitespace, and control characters so a caller-supplied model id
 * cannot traverse or inject query parameters into an authenticated endpoint.
 * @param {string} label - human label for diagnostics.
 * @param {string} value - trimmed substitution value.
 * @throws {DecisionError} `bad-config` when the value cannot safely occupy one path segment.
 */
function assertSafePathSegment(label, value) {
	if (/[\s]/.test(value)) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, "Model or account id contains whitespace and cannot be used in a URL path");
	}
	if (value === "." || value === ".." || /[/?#\\%\x00-\x1f\x7f]/.test(value)) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, `${label} contains characters that cannot be used in a URL path segment`);
	}
}

/**
 * Expand `{model}` and `{accountId}` in one endpoint template.
 *
 * Unknown placeholders are refused instead of sent literally: a typo should fail
 * as `bad-config` before any request, not as a provider 404. A template that needs
 * a value the request cannot supply also fails here.
 * @param {string} template - endpoint path template.
 * @param {{model?: string, accountId?: string}} [values] - substitution values.
 * @returns {string} the expanded path.
 * @throws {DecisionError} `bad-config` for an unknown or unsupplied placeholder.
 */
export function expandEndpoint(template, values = {}) {
	const text = String(template === undefined || template === null ? "" : template);
	for (const match of text.matchAll(/\{([^{}]*)\}/g)) {
		if (match[1] !== "model" && match[1] !== "accountId") {
			throw new DecisionError(DECISION_ERROR_CODES.badConfig, `Unsupported endpoint placeholder {${match[1]}}`);
		}
	}
	const model = values.model;
	const accountId = values.accountId;
	let trimmedModel = "";
	if (text.includes("{model}")) {
		if (!isNonEmptyString(model)) {
			throw new DecisionError(DECISION_ERROR_CODES.badConfig, "Endpoint needs {model} but no model was selected");
		}
		trimmedModel = model.trim();
		assertSafePathSegment("Model id", trimmedModel);
	}
	let trimmedAccountId = "";
	if (text.includes("{accountId}")) {
		if (!isNonEmptyString(accountId)) {
			throw new DecisionError(DECISION_ERROR_CODES.badConfig, "Endpoint needs {accountId} but the provider has no account credential");
		}
		trimmedAccountId = accountId.trim();
		assertSafePathSegment("Account id", trimmedAccountId);
	}
	const substituted = text
		.replace(/\{model\}/g, trimmedModel)
		.replace(/\{accountId\}/g, trimmedAccountId);
	if (/[{}]/.test(substituted)) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, "Endpoint contains an unsupported or malformed placeholder");
	}
	if (/[\s]/.test(substituted)) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, "Model or account id contains whitespace and cannot be used in a URL path");
	}
	return substituted;
}

/**
 * Upgrade the one legacy preset shape M3 found broken.
 *
 * v1.2.x shipped the Clef preset endpoint as `.../@cf/cloudflare/clef`, but each
 * Cloudflare Clef model is its own path (`clef`, `clef-flash`, `clef-omni`). A
 * profile saved before v1.3.0 (every existing install) still carries the fixed
 * path, so the catalog's `clef-flash` / `clef-omni` would keep failing with a 422
 * `Unsupported model` even though the package now ships `{model}`. The adapter
 * therefore reads the legacy native-Clef shape as `.../@cf/cloudflare/{model}`;
 * the settings page keeps showing the stored value until the user saves it.
 *
 * Credential references are deliberately not rewritten here: the effective
 * reference rule ({@link providerCredentialRefsFor}) keeps a conforming stored
 * reference first, so a pre-hash `DECISION_PLAYGROUND_<ID>_API_KEY` keeps
 * reading the same value with no secret movement. Only a newly saved row
 * derives the hash-suffixed name.
 * @param {object} spec - one provider row.
 * @returns {object} the same row, or the upgraded endpoint view.
 */
export function upgradeProviderSpec(spec) {
	if (!isObject(spec) || spec.kind !== "clef") return spec;
	const endpoint = spec.endpoint;
	if (typeof endpoint !== "string" || endpoint.includes("{model}")) return spec;
	if (!endpoint.endsWith("/@cf/cloudflare/clef")) return spec;
	return { ...spec, endpoint: `${endpoint.slice(0, -"/clef".length)}/{model}` };
}

/**
 * Resolve a provider's request URL from its spec.
 * @param {object} spec - provider row.
 * @param {{model?: string, accountId?: string}} values - template values.
 * @returns {string} the absolute request URL.
 * @throws {DecisionError} `bad-config` when the base address is not HTTP(S).
 */
export function resolveProviderUrl(spec, values = {}) {
	const baseUrl = isObject(spec) ? spec.baseUrl : undefined;
	if (!isNonEmptyString(baseUrl) || !/^https?:\/\//i.test(baseUrl.trim())) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, "Provider API address must start with http:// or https://");
	}
	return joinUrl(baseUrl, expandEndpoint(isObject(spec) ? spec.endpoint : "", values));
}

/**
 * Build the one authentication header a provider request carries.
 *
 * `authHeader` is a whole header line template. `Authorization: Bearer {key}` is
 * the default; a bare value such as `Bearer {key}` uses the `Authorization` name.
 * When the template has no `{key}` placeholder the key is appended to its value,
 * so `Authorization: Bearer` still works, and an empty value becomes the key.
 * @param {string|undefined} authHeader - configured header template.
 * @param {string} key - credential value.
 * @returns {{name: string, value: string}} the header pair.
 * @throws {DecisionError} `bad-config` for an empty header name.
 */
export function buildAuthHeader(authHeader, key) {
	if (!isNonEmptyString(key)) {
		throw new DecisionError(DECISION_ERROR_CODES.credentialMissing, "Credential value is empty");
	}
	const template = isNonEmptyString(authHeader) ? authHeader.trim() : "Authorization: Bearer {key}";
	const colon = template.indexOf(":");
	const name = (colon === -1 ? "Authorization" : template.slice(0, colon)).trim();
	let value = (colon === -1 ? template : template.slice(colon + 1)).trim();
	if (name === "") {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, "Authentication header name is empty");
	}
	if (value.includes("{key}")) value = value.split("{key}").join(key);
	else value = value === "" ? key : `${value} ${key}`;
	return { name, value };
}

/**
 * Build the request headers for one provider call.
 * @param {object} spec - provider row.
 * @param {string} key - credential value.
 * @returns {Record<string, string>} `content-type` plus the auth header.
 */
export function buildRequestHeaders(spec, key) {
	const auth = buildAuthHeader(isObject(spec) ? spec.authHeader : undefined, key);
	return { "content-type": "application/json", [auth.name]: auth.value };
}

/**
 * Validate and copy one Choice question's option map.
 *
 * Required by the wire contract: a Choice question without options has no
 * meaning for the provider, and the settings panel already refuses it. This
 * helper is the one rule both local normalizers ({@link buildQuestions} and
 * {@link normalizeQuestionRecord}) call, so the tool and the panel bridge can
 * never disagree about which Choice inputs are legal (R4 #7).
 * @param {string} id - question id.
 * @param {unknown} criteria - candidate option map.
 * @returns {Record<string, string>} own-key option map.
 * @throws {DecisionError} `bad-request` for a missing, empty or malformed map.
 */
function normalizeChoiceCriteria(id, criteria) {
	if (!isObject(criteria)) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" choice criteria must be an option map`);
	}
	// Same own-key rule for the choice option map: an option key such as
	// `__proto__` must survive JSON serialization (R1 #9).
	const map = Object.create(null);
	let count = 0;
	for (const [option, description] of Object.entries(criteria)) {
		if (option.trim() === "") {
			throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" has an empty option key`);
		}
		if (typeof description !== "string") {
			throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" option "${option}" needs a text description`);
		}
		map[option] = description;
		count += 1;
	}
	if (count === 0) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" choice criteria must list at least one option`);
	}
	return map;
}

/**
 * Validate and copy one Score question's ordered level labels.
 *
 * Required by the wire contract: the local `levels` list becomes the wire
 * `criteria: string[]`, so a Score question without at least two labels cannot
 * be mapped. A caller may still pass the legacy `criteria: string[]` spelling;
 * it is accepted as the same list. One rule for both local normalizers (R4 #7).
 * @param {string} id - question id.
 * @param {object} question - question carrying `levels` (or legacy `criteria`).
 * @returns {string[]} ordered level labels.
 * @throws {DecisionError} `bad-request` for a missing, short or blank list.
 */
function normalizeScoreLevels(id, question) {
	const levels = question.levels === undefined && Array.isArray(question.criteria) ? question.criteria : question.levels;
	if (!Array.isArray(levels)) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" score levels must be a list of level labels`);
	}
	if (levels.length < 2) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" score levels must have at least two entries`);
	}
	return levels.map((level) => {
		if (typeof level !== "string" || level.trim() === "") {
			throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" needs a text label for every level`);
		}
		return level;
	});
}

/**
 * Convert the local question model into the System One `questions` map.
 *
 * Wire mapping, established against the real Clef endpoint (M3):
 * - `noul`   → `{ type, instructions }`.
 * - `choice` → `{ type, instructions, criteria: Record<optionKey, description> }`;
 *   criteria is required, non-empty, and passed through as the option map the
 *   form already edits.
 * - `score`  → `{ type, instructions, criteria: string[] }`. The local model keeps
 *   the ordered level labels in `levels` (required, at least two labels); the wire
 *   calls that same ordered list `criteria` (a score question sending `levels` is
 *   rejected with `questions.<id>.score.levels: Extra inputs are not permitted`,
 *   while `questions.<id>.score.criteria: Field required`). Index i of the list is
 *   the meaning of `score` probabilities key `"i"` and of `legend["i"]` in the answer.
 * @param {object[]} questions - local questions.
 * @returns {Record<string, object>} the wire question map.
 * @throws {DecisionError} `bad-request` for a missing/duplicate/malformed question.
 */
export function buildQuestions(questions) {
	if (!Array.isArray(questions) || questions.length === 0) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, "At least one question is required");
	}
	// Own-key storage: a null-prototype object keeps a legal id such as
	// `__proto__` or `constructor` as a real serialized key. On a plain `{}`
	// the assignment would silently change the prototype (or drop the entry),
	// and JSON.stringify would emit `{}` for the whole questions map (R1 #9).
	const wire = Object.create(null);
	const seen = new Set();
	for (const question of questions) {
		if (!isObject(question)) {
			throw new DecisionError(DECISION_ERROR_CODES.badRequest, "Every question must be an object");
		}
		const id = question.id;
		if (typeof id !== "string" || !QUESTION_ID_PATTERN.test(id)) {
			throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question id ${JSON.stringify(id)} must match ${String(QUESTION_ID_PATTERN)}`);
		}
		if (seen.has(id)) {
			throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question id "${id}" is used more than once`);
		}
		seen.add(id);
		if (!QUESTION_TYPES.has(question.type)) {
			throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" has unsupported type ${JSON.stringify(question.type)}`);
		}
		if (!isNonEmptyString(question.instructions)) {
			throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" needs instructions`);
		}
		const entry = { type: question.type, instructions: question.instructions };
		if (question.type === "choice") entry.criteria = normalizeChoiceCriteria(id, question.criteria);
		if (question.type === "score") entry.criteria = normalizeScoreLevels(id, question);
		wire[id] = entry;
	}
	return wire;
}

/**
 * Build the System One request body `{ model, state, questions }`.
 * @param {{model: string, state: string, questions: object[]}} request - local request.
 * @returns {{model: string, state: string, questions: Record<string, object>}} wire body.
 * @throws {DecisionError} `bad-request` for a missing model/state or bad questions.
 */
export function buildRequestBody(request) {
	if (!isObject(request)) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, "Decision request must be an object");
	}
	const model = request.model;
	if (!isNonEmptyString(model)) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, "No model is selected");
	}
	if (typeof request.state !== "string") {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, "Decision request state must be a string");
	}
	return {
		model: model.trim(),
		state: request.state,
		questions: buildQuestions(request.questions)
	};
}

/**
 * Read a `Retry-After` header value as milliseconds.
 * @param {string|undefined|null} value - header value (seconds or an HTTP date).
 * @param {number} [now] - epoch milliseconds used to resolve a date value.
 * @returns {number|undefined} wait in milliseconds, clamped at zero.
 */
export function parseRetryAfter(value, now = Date.now()) {
	if (typeof value !== "string" || value.trim() === "") return undefined;
	const seconds = Number(value);
	if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds * 1000));
	const date = Date.parse(value);
	if (Number.isFinite(date)) return Math.max(0, date - now);
	return undefined;
}

/**
 * Pull a diagnostic message out of a provider error body.
 * @param {unknown} payload - parsed response body.
 * @returns {string|undefined} the first provider message, unredacted.
 */
export function providerMessageOf(payload) {
	if (!isObject(payload)) return undefined;
	if (Array.isArray(payload.errors)) {
		const messages = payload.errors
			.map((entry) => (isObject(entry) && typeof entry.message === "string" ? entry.message : undefined))
			.filter((message) => message !== undefined);
		if (messages.length > 0) return messages.join("; ");
	}
	if (typeof payload.error === "string") return payload.error;
	if (isObject(payload.error) && typeof payload.error.message === "string") return payload.error.message;
	if (typeof payload.message === "string") return payload.message;
	return undefined;
}

/**
 * Remove every known credential value and any `Bearer <token>` substring, then
 * clamp the text. This is the only way provider text may enter a message.
 * @param {unknown} text - candidate text.
 * @param {string[]} [secrets] - values that must never appear in output.
 * @returns {string} redacted, whitespace-collapsed, at most 300 characters.
 */
export function redactSecrets(text, secrets = []) {
	let out = String(text === undefined || text === null ? "" : text);
	for (const secret of secrets) {
		if (typeof secret === "string" && secret !== "") out = out.split(secret).join("[redacted]");
	}
	out = out.replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1[redacted]");
	return out.replace(/\s+/g, " ").trim().slice(0, 300);
}

/**
 * Map one non-2xx response to a {@link DecisionError}.
 * @param {number} status - HTTP status.
 * @param {{retryAfterMs?: number, payload?: unknown, secrets?: string[]}} [details] - response facts.
 * @returns {DecisionError} the classified failure.
 */
export function classifyHttpFailure(status, details = {}) {
	const retryAfterMs = details.retryAfterMs;
	const providerMessage = redactSecrets(providerMessageOf(details.payload), details.secrets ?? []);
	const suffix = providerMessage === "" ? "" : `: ${providerMessage}`;
	if (status === 401 || status === 403) {
		return new DecisionError(DECISION_ERROR_CODES.invalidCredential, `Provider rejected the credential (${status})`, { status });
	}
	if (status === 429) {
		return new DecisionError(DECISION_ERROR_CODES.rateLimited, `Provider rate-limited the request (429)${suffix}`, { status, retryAfterMs });
	}
	if (status >= 400 && status < 500) {
		return new DecisionError(DECISION_ERROR_CODES.badRequest, `Provider refused the request (${status})${suffix}`, { status });
	}
	if (status >= 500) {
		return new DecisionError(DECISION_ERROR_CODES.providerError, `Provider failed (${status})${suffix}`, { status, retryAfterMs });
	}
	return new DecisionError(DECISION_ERROR_CODES.providerError, `Provider returned an unexpected status (${status})${suffix}`, { status });
}

/**
 * Decide whether one failed attempt may be retried, and how long to wait first.
 * Pure so the retry table is testable without a network.
 * @param {{code: string, policy?: string, attempt: number, retryAfterMs?: number}} input -
 *   `attempt` is the number of attempts already made (1 after the first failure).
 * @returns {{retry: boolean, delayMs: number}} the decision and its wait.
 */
export function retryDecision(input) {
	const policyName = typeof input.policy === "string" && Object.hasOwn(RETRY_POLICIES, input.policy)
		? input.policy
		: "default";
	const plan = RETRY_POLICIES[policyName];
	const attempt = Number.isFinite(input.attempt) && input.attempt > 0 ? input.attempt : 1;
	if (!RETRYABLE_CODES.has(input.code)) return { retry: false, delayMs: 0 };
	if (attempt > plan.maxRetries) return { retry: false, delayMs: 0 };
	const backoff = plan.baseDelayMs * 2 ** (attempt - 1);
	let delayMs = plan.maxDelayMs === 0 ? 0 : Math.min(backoff, plan.maxDelayMs);
	if (Number.isFinite(input.retryAfterMs)) {
		delayMs = Math.min(Math.max(delayMs, input.retryAfterMs), MAX_RETRY_AFTER_MS);
	}
	return { retry: true, delayMs };
}

/**
 * Normalize a provider payload into the answer list of DESIGN §3.
 *
 * Accepted envelopes: the documented `{ answers, usage }`, and the real Clef
 * envelope `{ success, result: { answers, usage } }`. Every requested question
 * yields one entry in request order (an unanswered question becomes `{id, type}`
 * only), then any answer the provider added for an unrequested id is appended.
 * Missing optional fields stay absent. Requested questions own the answer type
 * and the allowed keys of a Choice or Score distribution.
 * @param {unknown} payload - parsed provider body.
 * @param {object[]} questions - the requested questions.
 * @returns {{answers: object[], usage?: object}} normalized answers and passthrough usage.
 * @throws {DecisionError} `bad-response` when no answers object exists.
 */
export function normalizeAnswers(payload, questions) {
	if (!isObject(payload)) {
		throw new DecisionError(DECISION_ERROR_CODES.badResponse, "Provider response is not a JSON object");
	}
	const root = isObject(payload.result) ? payload.result : payload;
	const answers = root.answers;
	if (!isObject(answers)) {
		throw new DecisionError(DECISION_ERROR_CODES.badResponse, "Provider response has no answers object");
	}
	const requested = Array.isArray(questions) ? questions : [];
	const byId = new Map();
	for (const question of requested) {
		if (isObject(question) && typeof question.id === "string") byId.set(question.id, question);
	}
	const order = requested
		.filter((question) => isObject(question) && typeof question.id === "string")
		.map((question) => question.id);
	for (const id of Object.keys(answers)) {
		if (!byId.has(id)) order.push(id);
	}
	const normalized = [];
	for (const id of order) {
		// Own-property lookup: an answer id `__proto__` is a real key in the
		// parsed provider body, not the prototype (R1 #9).
		const raw = Object.hasOwn(answers, id) ? answers[id] : undefined;
		const question = byId.get(id);
		const reportedType = isObject(raw) && QUESTION_TYPES.has(raw.type) ? raw.type : undefined;
		const type = question?.type ?? reportedType ?? "noul";
		if (!isObject(raw)) {
			if (question !== undefined) normalized.push({ id, type });
			continue;
		}
		const answer = { id, type };
		if (reportedType !== undefined && reportedType !== type) {
			normalized.push(answer);
			continue;
		}
		const criteria = type === "choice" && isObject(question?.criteria) ? question.criteria : undefined;
		const levels = type === "score" ? (question?.levels ?? question?.criteria) : undefined;
		const allowsKey = (key) => {
			if (criteria !== undefined) return Object.hasOwn(criteria, key);
			if (Array.isArray(levels)) return /^(0|[1-9][0-9]*)$/.test(key) && Number(key) < levels.length;
			return true;
		};
		if ((type === "choice" || question === undefined) && typeof raw.choice === "string" && allowsKey(raw.choice)) answer.choice = raw.choice;
		if ((type === "score" || question === undefined) && isUnitInterval(raw.score)) answer.score = raw.score;
		if ((type === "noul" || question === undefined) && isUnitInterval(raw.noul)) answer.noul = raw.noul;
		if ((type !== "noul" || question === undefined) && isObject(raw.probabilities)) {
			const probabilities = Object.create(null);
			for (const [key, probability] of Object.entries(raw.probabilities)) {
				if (allowsKey(key) && isUnitInterval(probability)) probabilities[key] = probability;
			}
			if (Object.keys(probabilities).length > 0) answer.probabilities = probabilities;
		}
		if ((type === "score" || question === undefined) && isObject(raw.legend)) {
			const legend = Object.create(null);
			for (const [key, label] of Object.entries(raw.legend)) {
				if (allowsKey(key) && typeof label === "string") legend[key] = label;
			}
			if (Object.keys(legend).length > 0) answer.legend = legend;
		}
		if (Number.isFinite(raw.confidence)) answer.confidence = raw.confidence;
		normalized.push(answer);
	}
	const usage = isObject(root.usage) ? root.usage : isObject(payload.usage) ? payload.usage : undefined;
	return usage === undefined ? { answers: normalized } : { answers: normalized, usage };
}

function isUnitInterval(value) {
	return Number.isFinite(value) && value >= 0 && value <= 1;
}

/**
 * A `cancelled` failure. Kept apart from `timeout` so the panel and the tool can
 * tell a caller-driven abort from a provider that was too slow.
 * @param {number} [attempts] - attempts made before the abort.
 * @returns {DecisionError} the stable cancellation failure.
 */
function cancelledDecisionError(attempts) {
	return new DecisionError(
		DECISION_ERROR_CODES.cancelled,
		"Decision request was cancelled",
		attempts === undefined ? {} : { attempts }
	);
}

/** @param {unknown} value @returns {boolean} whether value is a usable AbortSignal. */
function isAbortSignal(value) {
	return isObject(value)
		&& typeof value.aborted === "boolean"
		&& typeof value.addEventListener === "function"
		&& typeof value.removeEventListener === "function";
}

/**
 * Race one promise against an AbortSignal. A real fetch rejects on abort by
 * itself; this race additionally bounds a body read whose implementation does
 * not cooperate (a probe double, a transport that only checks between chunks),
 * so the configured timeout or a caller abort always ends the attempt.
 * @param {Promise<unknown>} promise - the operation to bound.
 * @param {AbortSignal|undefined} signal - abort channel.
 * @returns {Promise<unknown>} the operation result, or an abort rejection.
 */
function raceWithAbort(promise, signal) {
	const source = Promise.resolve(promise);
	if (signal === undefined) return source;
	if (signal.aborted === true) {
		source.catch(() => {});
		return Promise.reject(new Error("The operation was aborted"));
	}
	return new Promise((resolve, reject) => {
		let settled = false;
		const cleanup = () => signal.removeEventListener("abort", onAbort);
		const onAbort = () => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(new Error("The operation was aborted"));
		};
		signal.addEventListener("abort", onAbort, { once: true });
		source.then(
			(value) => {
				if (settled) return;
				settled = true;
				cleanup();
				resolve(value);
			},
			(error) => {
				if (settled) return;
				settled = true;
				cleanup();
				reject(error);
			}
		);
	});
}

/**
 * Interruptible backoff wait. With an AbortSignal the timer is cleared the
 * moment the signal fires, so a cancelled request never sits out a 500–2000 ms
 * retry delay.
 * @param {number} ms - wait duration.
 * @param {AbortSignal|undefined} signal - abort channel.
 * @returns {Promise<void>} resolves after the wait, rejects when aborted.
 */
function delayWithSignal(ms, signal) {
	if (signal === undefined) {
		return new Promise((resolve) => {
			setTimeout(resolve, ms);
		});
	}
	if (signal.aborted === true) return Promise.reject(new Error("The operation was aborted"));
	return new Promise((resolve, reject) => {
		const cleanup = () => signal.removeEventListener("abort", onAbort);
		const onAbort = () => {
			clearTimeout(timer);
			cleanup();
			reject(new Error("The operation was aborted"));
		};
		const timer = setTimeout(() => {
			cleanup();
			resolve();
		}, ms);
		signal.addEventListener("abort", onAbort, { once: true });
	});
}

/**
 * Wait out one retry delay, interruptible by the request signal. The default
 * delay is {@link delayWithSignal}; a probe-supplied `sleep` is raced with the
 * same signal so tests can drive the clock without losing cancellation.
 * @param {number} delayMs - backoff from {@link retryDecision}.
 * @param {AbortSignal|undefined} signal - abort channel.
 * @param {((ms: number) => Promise<unknown>)|undefined} sleep - injected sleep.
 * @param {number} attempts - attempts made so far.
 * @returns {Promise<void>} resolves when the delay elapsed.
 * @throws {DecisionError} `cancelled` when the signal fires first.
 */
async function waitForRetry(delayMs, signal, sleep, attempts) {
	if (signal === undefined) {
		if (sleep === undefined) await delayWithSignal(delayMs, undefined);
		else await sleep(delayMs);
		return;
	}
	if (signal.aborted === true) throw cancelledDecisionError(attempts);
	try {
		await (sleep === undefined
			? delayWithSignal(delayMs, signal)
			: raceWithAbort(Promise.resolve().then(() => sleep(delayMs)), signal));
	} catch (error) {
		if (signal.aborted === true) throw cancelledDecisionError(attempts);
		throw error;
	}
}

/** @param {unknown} value @returns {Uint8Array} one body chunk as bytes. */
function toBytes(value) {
	if (value instanceof Uint8Array) return value;
	if (value instanceof ArrayBuffer) return new Uint8Array(value);
	if (typeof value === "string") return UTF8_ENCODER.encode(value);
	return new Uint8Array(0);
}

/**
 * Read one response body, enforcing {@link MAX_RESPONSE_BYTES}. The
 * `content-length` header is checked first, then the stream is counted chunk by
 * chunk, so a missing or lying header still cannot exceed the limit.
 * @param {object} response - fetch Response or probe double.
 * @returns {Promise<string>} the decoded body.
 * @throws {DecisionError} `bad-response` when the body is over the limit.
 */
async function readResponseText(response) {
	const status = response.status;
	const declared = Number(
		response.headers !== undefined && typeof response.headers.get === "function"
			? response.headers.get("content-length")
			: undefined
	);
	if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
		throw new DecisionError(
			DECISION_ERROR_CODES.badResponse,
			`Provider response exceeds the ${MAX_RESPONSE_BYTES} byte limit`,
			{ status }
		);
	}
	const stream = response.body;
	if (stream !== null && stream !== undefined && typeof stream.getReader === "function") {
		const reader = stream.getReader();
		const chunks = [];
		let total = 0;
		try {
			for (;;) {
				const step = await reader.read();
				if (step.done === true) break;
				const chunk = toBytes(step.value);
				total += chunk.byteLength;
				if (total > MAX_RESPONSE_BYTES) {
					throw new DecisionError(
						DECISION_ERROR_CODES.badResponse,
						`Provider response exceeds the ${MAX_RESPONSE_BYTES} byte limit`,
						{ status }
					);
				}
				chunks.push(chunk);
			}
		} finally {
			try {
				reader.releaseLock();
			} catch {
				/* A pending read already holds the lock; the attempt is failing. */
			}
		}
		if (total === 0) return "";
		const merged = new Uint8Array(total);
		let offset = 0;
		for (const chunk of chunks) {
			merged.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return new TextDecoder().decode(merged);
	}
	const text = await response.text();
	const bytes = typeof text === "string" ? UTF8_ENCODER.encode(text).byteLength : 0;
	if (bytes > MAX_RESPONSE_BYTES) {
		throw new DecisionError(
			DECISION_ERROR_CODES.badResponse,
			`Provider response exceeds the ${MAX_RESPONSE_BYTES} byte limit`,
			{ status }
		);
	}
	return typeof text === "string" ? text : String(text);
}

// Keep the HTTP retry classification private while reporting the body timeout.
const bodyTimeoutRetryFailures = new WeakMap();

/**
 * One HTTP attempt. The timeout covers the **whole** exchange — fetch plus body
 * read — and the timer is cleared only after the body has been consumed. An
 * external AbortSignal shares the same controller; a local `abortCause` keeps
 * the two failure codes apart (`timeout` vs `cancelled`). Never retries;
 * {@link runDecision} owns the retry loop so every failure passes through one
 * classification point.
 * @param {object} options - attempt inputs, including the request `signal`.
 * @returns {Promise<{answers: object[], usage?: object, status: number}>} normalized result.
 */
async function attemptOnce(options) {
	const { fetchImpl, url, headers, body, timeoutMs, dispatcher, questions, secrets, signal: externalSignal } = options;
	if (externalSignal !== undefined && externalSignal.aborted === true) throw cancelledDecisionError();
	const controller = new AbortController();
	// One abort channel, two causes: `timeout` from the attempt timer, `cancelled`
	// from the caller's signal. The first cause wins.
	let abortCause;
	const onExternalAbort = () => {
		if (abortCause === undefined) abortCause = "cancelled";
		controller.abort();
	};
	if (externalSignal !== undefined) externalSignal.addEventListener("abort", onExternalAbort, { once: true });
	const timer = setTimeout(() => {
		if (abortCause === undefined) abortCause = "timeout";
		controller.abort();
	}, timeoutMs);
	const abortFailure = () => {
		if (abortCause === "cancelled") return cancelledDecisionError();
		if (abortCause === "timeout") {
			return new DecisionError(DECISION_ERROR_CODES.timeout, `Provider request timed out after ${timeoutMs} ms`);
		}
		return undefined;
	};
	try {
		let response;
		try {
			const init = { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal };
			if (dispatcher !== undefined) init.dispatcher = dispatcher;
			response = await raceWithAbort(fetchImpl(url, init), controller.signal);
		} catch (error) {
			const failure = abortFailure();
			if (failure !== undefined) throw failure;
			const message = redactSecrets(isObject(error) && typeof error.message === "string" ? error.message : "request failed", secrets);
			throw new DecisionError(DECISION_ERROR_CODES.network, `Network request failed: ${message}`);
		}
		const status = response.status;
		const retryAfterMs = parseRetryAfter(response.headers !== undefined && typeof response.headers.get === "function" ? response.headers.get("retry-after") : undefined);
		let text;
		try {
			// The attempt timer is still armed here: body slowness is part of the timeout.
			text = await raceWithAbort(readResponseText(response), controller.signal);
		} catch (error) {
			if (error instanceof DecisionError) {
				controller.abort();
				throw error;
			}
			const failure = abortFailure();
			if (failure !== undefined) {
				if (failure.code === DECISION_ERROR_CODES.timeout && response.ok !== true) {
					bodyTimeoutRetryFailures.set(failure, classifyHttpFailure(status, { retryAfterMs }));
				}
				throw failure;
			}
			// Headers already establish the HTTP failure. A broken error body
			// only removes optional provider details, including its message.
			if (response.ok !== true) {
				throw classifyHttpFailure(status, { retryAfterMs, secrets });
			}
			const message = redactSecrets(isObject(error) && typeof error.message === "string" ? error.message : "read failed", secrets);
			throw new DecisionError(DECISION_ERROR_CODES.network, `Could not read the provider response: ${message}`, { status });
		}
		let payload;
		try {
			payload = text === "" ? undefined : JSON.parse(text);
		} catch {
			payload = undefined;
		}
		if (response.ok !== true) {
			throw classifyHttpFailure(status, { retryAfterMs, payload, secrets });
		}
		if (payload === undefined) {
			throw new DecisionError(DECISION_ERROR_CODES.badResponse, `Provider returned ${status} with a non-JSON body`, { status });
		}
		if (!isObject(payload)) {
			throw new DecisionError(DECISION_ERROR_CODES.badResponse, "Provider response is not a JSON object", { status });
		}
		if (payload.success === false) {
			const message = redactSecrets(providerMessageOf(payload), secrets);
			throw new DecisionError(
				DECISION_ERROR_CODES.providerError,
				message === "" ? `Provider reported a failed request (${status})` : `Provider reported a failed request (${status}): ${message}`,
				{ status }
			);
		}
		const normalized = normalizeAnswers(payload, questions);
		return { answers: normalized.answers, usage: normalized.usage, status };
	} finally {
		// The timer outlives fetch on purpose: it must cover the body read too.
		clearTimeout(timer);
		if (externalSignal !== undefined) externalSignal.removeEventListener("abort", onExternalAbort);
	}
}

/**
 * Resolve one credential reference through an injected resolver.
 * @param {(ref: string) => unknown} resolver - `ctx.credentials.resolve` or a probe double.
 * @param {string} ref - reference name.
 * @param {AbortSignal} [signal] - caller cancellation.
 * @returns {Promise<string|undefined>} the non-empty value, or undefined.
 */
async function resolveCredentialValue(resolver, ref, signal) {
	if (signal?.aborted === true) throw cancelledDecisionError();
	if (!isCredentialRefName(ref)) return undefined;
	let hit;
	try {
		hit = await raceWithAbort(resolver(ref), signal);
	} catch {
		// A resolver failure is treated as a missing credential unless cancelled.
	}
	if (signal?.aborted === true) throw cancelledDecisionError();
	const value = isObject(hit) ? hit.value : hit;
	return isNonEmptyString(value) ? value.trim() : undefined;
}

/**
 * Run one decision request end to end.
 *
 * Steps: pick the provider row (request → defaultProvider → the only row), pick the
 * model (request → defaultModels → first catalog entry), resolve the API key and,
 * for a `{accountId}` endpoint, the account id through `resolveCredential`, expand
 * the URL, send the System One body, then normalize the answer list. Credential
 * values exist only as local variables here; errors are redacted and carry a code.
 *
 * The dependency object is explicit so the unit tests can drive fetch/sleep without
 * a live Host, while {@link createDecisionRunner} binds the same function to a live
 * `ctx.credentials` service.
 * @param {object} request - `{ state, questions, provider?, model? }`.
 * @param {object} options - resolved configuration plus dependencies.
 * @param {object[]} [options.providers] - provider rows (already deduped or not).
 * @param {string} [options.defaultProvider] - fallback provider id.
 * @param {Record<string, string>} [options.defaultModels] - provider id → model id.
 * @param {number} [options.timeoutMs] - per-attempt timeout.
 * @param {(ref: string) => Promise<{value: string}|string|undefined>} options.resolveCredential - credential resolver.
 * @param {typeof fetch} [options.fetch] - fetch implementation.
 * @param {(ms: number) => Promise<unknown>} [options.sleep] - backoff implementation.
 * @param {AbortSignal} [options.signal] - caller cancellation, checked before every
 *   attempt and during credential resolution, body reads and backoff waits.
 * @param {unknown} [options.dispatcher] - optional fetch dispatcher (proxy agent in a probe).
 * @returns {Promise<{answers: object[], usage?: object, provider: string, model: string, attempts: number, status: number, latencyMs: number}>}
 *   the normalized result and call facts.
 * @throws {DecisionError} a stable failure code with a redacted message.
 */
export async function runDecision(request, options = {}) {
	if (!isObject(request)) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, "Decision request must be an object");
	}
	const settings = isObject(options) ? options : {};
	const signal = isAbortSignal(settings.signal) ? settings.signal : undefined;
	if (signal !== undefined && signal.aborted === true) throw cancelledDecisionError();
	const providers = dedupeProviders(settings.providers).providers.filter((row) => {
		const id = providerIdOf(row);
		return id !== undefined && PROVIDER_ID_PATTERN.test(id);
	});
	if (providers.length === 0) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, "No providers are configured");
	}
	const requestedProvider = isNonEmptyString(request.provider)
		? request.provider.trim()
		: isNonEmptyString(settings.defaultProvider)
			? settings.defaultProvider.trim()
			: undefined;
	let spec = requestedProvider === undefined ? undefined : providers.find((entry) => isObject(entry) && entry.id === requestedProvider);
	if (spec === undefined && requestedProvider !== undefined) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, `Provider "${requestedProvider}" is not configured`);
	}
	if (spec === undefined) spec = providers.length === 1 ? providers[0] : undefined;
	if (spec === undefined) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, "No provider was selected");
	}
	spec = upgradeProviderSpec(spec);
	const providerId = String(spec.id);
	const defaultModels = isObject(settings.defaultModels) ? settings.defaultModels : {};
	const catalogModel = Array.isArray(spec.models) && isObject(spec.models[0]) && isNonEmptyString(spec.models[0].id) ? spec.models[0].id.trim() : "";
	const rememberedModel = Object.hasOwn(defaultModels, providerId) ? defaultModels[providerId] : undefined;
	const model = isNonEmptyString(request.model)
		? request.model.trim()
		: isNonEmptyString(rememberedModel)
			? rememberedModel.trim()
			: catalogModel;
	if (model === "") {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, `No model is selected for provider "${providerId}"`);
	}
	// Placeholder syntax is configuration, not credential state. Validate it before
	// resolving any secret; the real account id is substituted after credential read.
	expandEndpoint(spec.endpoint, { model, accountId: "account-id" });
	const resolver = typeof settings.resolveCredential === "function"
		? settings.resolveCredential
		: isObject(settings.credentials) && typeof settings.credentials.resolve === "function"
			? (ref) => settings.credentials.resolve(ref)
			: undefined;
	if (resolver === undefined) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, "No credential resolver is available");
	}
	const refs = providerCredentialRefsFor(spec);
	if (refs.credentialRef === undefined) {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, `Provider "${providerId}" has no usable credential reference`);
	}
	const key = await resolveCredentialValue(resolver, refs.credentialRef, signal);
	if (key === undefined) {
		throw new DecisionError(DECISION_ERROR_CODES.credentialMissing, `Credential reference ${refs.credentialRef} is not set`);
	}
	const needsAccount = typeof spec.endpoint === "string" && spec.endpoint.includes("{accountId}");
	let accountId;
	if (needsAccount) {
		const extraRef = refs.extraCredentialRef;
		accountId = extraRef === undefined ? undefined : await resolveCredentialValue(resolver, extraRef, signal);
		if (accountId === undefined) {
			throw new DecisionError(
				DECISION_ERROR_CODES.credentialMissing,
				`Credential reference ${extraRef ?? accountIdRef(providerId)} is not set`
			);
		}
	}
	const url = resolveProviderUrl(spec, { model, accountId });
	const body = buildRequestBody({ model, state: request.state, questions: request.questions });
	const headers = buildRequestHeaders(spec, key);
	// Check the effective value here so old stored settings and direct overrides
	// both get the same fallback before reaching the Node timer.
	const configuredTimeoutMs = settings.timeoutMs;
	const timeoutMs = Number.isFinite(configuredTimeoutMs) && configuredTimeoutMs >= 1 && configuredTimeoutMs <= MAX_TIMEOUT_MS
		? configuredTimeoutMs
		: DEFAULT_TIMEOUT_MS;
	const fetchImpl = typeof settings.fetch === "function" ? settings.fetch : globalThis.fetch;
	if (typeof fetchImpl !== "function") {
		throw new DecisionError(DECISION_ERROR_CODES.badConfig, "No fetch implementation is available");
	}
	const sleep = typeof settings.sleep === "function" ? settings.sleep : undefined;
	const policy = typeof spec.retryPolicy === "string" && Object.hasOwn(RETRY_POLICIES, spec.retryPolicy)
		? spec.retryPolicy
		: "default";
	const secrets = [key, accountId].filter((secret) => isNonEmptyString(secret));
	const started = Date.now();
	let attempts = 0;
	for (;;) {
		// A signal that fired during credential resolution or a backoff wait must
		// not start another fetch.
		if (signal !== undefined && signal.aborted === true) {
			throw cancelledDecisionError(attempts > 0 ? attempts : undefined);
		}
		attempts += 1;
		try {
			const outcome = await attemptOnce({
				fetchImpl,
				url,
				headers,
				body,
				timeoutMs,
				dispatcher: settings.dispatcher,
				questions: Array.isArray(request.questions) ? request.questions : [],
				secrets,
				signal
			});
			return {
				answers: outcome.answers,
				...(outcome.usage === undefined ? {} : { usage: outcome.usage }),
				provider: providerId,
				model,
				attempts,
				status: outcome.status,
				latencyMs: Date.now() - started
			};
		} catch (error) {
			if (!(error instanceof DecisionError)) throw error;
			const retryFailure = bodyTimeoutRetryFailures.get(error) ?? error;
			const plan = retryDecision({ code: retryFailure.code, policy, attempt: attempts, retryAfterMs: retryFailure.retryAfterMs });
			if (!plan.retry) {
				error.attempts = attempts;
				throw error;
			}
			await waitForRetry(plan.delayMs, signal, sleep, attempts);
		}
	}
}

/**
 * Bind {@link runDecision} to one running plugin instance: the effective provider
 * list of this instance (same `dedupeProviders(readProviders(...))` pair `apply`
 * uses) plus `ctx.credentials.resolve` as the credential path.
 *
 * M4's `decision_run` tool and the right-sidebar entry call the returned function;
 * M3 exposes it so the entry point question is settled without inventing a Remote
 * namespace the Client assembly cannot mount.
 * @param {object} ctx - plugin context with the `credentials` service.
 * @param {object} config - the configuration object passed to `apply`.
 * @returns {(request: object, overrides?: object) => Promise<object>} a runner bound to this instance.
 */
export function createDecisionRunner(ctx, config) {
	return (request, overrides = {}) => {
		// Read the volatile configuration on every call: `providers`,
		// `defaultProvider`, `defaultModels` and `timeoutMs` are declared volatile
		// (schema.js), so the Loader updates their stable references in place instead
		// of re-applying the plugin. A runner that captured the first snapshot would
		// keep using providers deleted or added in the settings page until restart.
		const merged = isObject(overrides) ? overrides : {};
		const base = {
			providers: merged.providers ?? dedupeProviders(readProviders(config)).providers,
			defaultProvider: readField(config === null || typeof config !== "object" ? undefined : config.defaultProvider),
			defaultModels: readField(config === null || typeof config !== "object" ? undefined : config.defaultModels),
			timeoutMs: readField(config === null || typeof config !== "object" ? undefined : config.timeoutMs)
		};
		const resolveCredential = typeof merged.resolveCredential === "function"
			? merged.resolveCredential
			: (ref) => {
				if (!isCredentialRefName(ref)) return undefined;
				const credentials = ctx === null || typeof ctx !== "object" ? undefined : ctx.credentials;
				if (credentials === undefined || typeof credentials.resolve !== "function") return undefined;
				return credentials.resolve(ref);
			};
		return runDecision(request, { ...base, ...merged, resolveCredential });
	};
}

/* ================================================================== *
 * M4 shared operation: one request implementation, two callers
 * ================================================================== */

/**
 * Shared channel the panel's exact Fetch route lives under.
 *
 * `connection.fetch.register` is the only carrier a third-party Host plugin can
 * register on. `connection.rpc.handle` looks like the natural generic-channel API,
 * but its registration reads `owner.webServer` inside an effect whose service
 * context resolves through the **Connection plugin's** fiber (which injects only
 * `credentials`), so it throws `cannot get property "webServer" without inject`
 * regardless of what the caller injects. The exact Fetch route is owned by the
 * caller fiber and served by the `/api` prefix route the Connection plugin already
 * mounted, so it needs no direct `webServer` access.
 */
export const DECISION_RPC_CHANNEL = "/api";

/** The only endpoint the bridge accepts; the exact route path is channel + "/" + endpoint. */
export const DECISION_RPC_ENDPOINT = "decision-playground/run";

/** Exact Fetch route registered on the shared `/api` carrier. */
export const DECISION_RPC_PATH = "/api/decision-playground/run";

/** Name of the agent-facing tool. */
export const DECISION_TOOL_NAME = "decision_run";

// Only the tool can pass its normalized request and pinned row to the operation.
const AUTHORIZED_PROVIDER = Symbol("authorized decision provider");

/**
 * Convert the tool / bridge input map into the local question list accepted by
 * {@link runDecision}.
 *
 * Both callers send `questions` as an object keyed by question id (that is the
 * shape a model writes and a panel serializes naturally), while the adapter and
 * the wire body take the ordered array of DESIGN §3. This is the one conversion
 * point; it validates the same fields the adapter would validate later so a bad
 * question does not depend on which caller produced it.
 * @param {unknown} questions - object keyed by question id.
 * @returns {object[]} ordered local questions.
 * @throws {DecisionError} `bad-request` for a malformed map or question.
 */
export function normalizeQuestionRecord(questions) {
	if (!isObject(questions)) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, "questions must be an object keyed by question id");
	}
	const ids = Object.keys(questions);
	if (ids.length === 0) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, "At least one question is required");
	}
	const list = [];
	for (const id of ids) {
		if (typeof id !== "string" || !QUESTION_ID_PATTERN.test(id)) {
			throw new DecisionError(
				DECISION_ERROR_CODES.badRequest,
				`Question id ${JSON.stringify(id)} must match ${String(QUESTION_ID_PATTERN)}`
			);
		}
		// `Object.keys` already skips inherited names; the explicit own check
		// keeps a question id `__proto__` addressed as a real entry (R1 #9).
		const question = Object.hasOwn(questions, id) ? questions[id] : undefined;
		if (!isObject(question)) {
			throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" must be an object`);
		}
		if (!QUESTION_TYPES.has(question.type)) {
			throw new DecisionError(
				DECISION_ERROR_CODES.badRequest,
				`Question "${id}" has unsupported type ${JSON.stringify(question.type)}`
			);
		}
		if (!isNonEmptyString(question.instructions)) {
			throw new DecisionError(DECISION_ERROR_CODES.badRequest, `Question "${id}" needs instructions`);
		}
		const entry = { id, type: question.type, instructions: question.instructions };
		if (question.type === "choice") entry.criteria = normalizeChoiceCriteria(id, question.criteria);
		if (question.type === "score") entry.levels = normalizeScoreLevels(id, question);
		list.push(entry);
	}
	return list;
}

/**
 * Validate and normalize one shared-operation input.
 * @param {unknown} input - `{ state, questions, provider?, model? }`.
 * @returns {{state: string, questions: object[], provider?: string, model?: string}} the adapter request.
 * @throws {DecisionError} `bad-request` for a malformed input.
 */
export function normalizeDecisionInput(input) {
	if (!isObject(input)) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, "Decision request must be an object");
	}
	if (typeof input.state !== "string") {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, "Decision request state must be a string");
	}
	const request = { state: input.state, questions: normalizeQuestionRecord(input.questions) };
	if (isNonEmptyString(input.provider)) request.provider = input.provider.trim();
	else if (input.provider !== undefined) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, "provider must be a non-empty string when supplied");
	}
	if (isNonEmptyString(input.model)) request.model = input.model.trim();
	else if (input.model !== undefined) {
		throw new DecisionError(DECISION_ERROR_CODES.badRequest, "model must be a non-empty string when supplied");
	}
	return request;
}

/**
 * Wrap a decision runner as the one operation both M4 callers invoke.
 *
 * The panel's RPC bridge and the `decision_run` tool call this exact function;
 * that is what makes the "one operation, two callers" rule in `user-actions.md`
 * true at runtime rather than only in the file layout.
 * @param {(request: object, options?: object) => Promise<object>} runner - `createDecisionRunner` result.
 * @returns {(input: object, options?: {signal?: AbortSignal}) => Promise<object>} the shared operation.
 */
export function createDecisionOperation(runner) {
	if (typeof runner !== "function") throw new TypeError("createDecisionOperation needs a runner function");
	return async (input, options = {}) => {
		const authorizedProvider = options?.[AUTHORIZED_PROVIDER];
		const request = authorizedProvider === undefined ? normalizeDecisionInput(input) : input;
		const signal = isObject(options) && isAbortSignal(options.signal) ? options.signal : undefined;
		if (signal !== undefined && signal.aborted === true) throw cancelledDecisionError();
		// One operation, two callers: the signal must reach the adapter's fetch and
		// retry loop from either the tool's `exec.signal` or the fetch route's
		// `Request.signal`; dropping it here was R2 #2.
		if (authorizedProvider !== undefined) return runner(request, { signal, providers: [authorizedProvider] });
		return signal === undefined ? runner(request) : runner(request, { signal });
	};
}

/**
 * Project a failure into the `ConnectionRpcFailure` shape the browser's
 * `connection.rpc.call` resolves with. Only the safe fields travel: no
 * credential value, and no provider text that has not already been redacted by
 * the adapter.
 * @param {unknown} error - a thrown value from the operation.
 * @returns {{ok: false, error: {code: string, message: string, details: object}}} the RPC failure.
 */
export function decisionFailurePayload(error) {
	if (error instanceof DecisionError) {
		const details = {};
		if (error.status !== undefined) details.status = error.status;
		if (error.retryAfterMs !== undefined) details.retryAfterMs = error.retryAfterMs;
		if (error.attempts !== undefined) details.attempts = error.attempts;
		return { ok: false, error: { code: error.code, message: error.message, details } };
	}
	return {
		ok: false,
		error: { code: "internal", message: "Decision request failed", details: {} }
	};
}

/**
 * The Host side of the panel bridge: one endpoint on the authenticated `/api` exact Fetch route.
 * @param {(input: object, options?: object) => Promise<object>} operation - shared operation.
 * @returns {(endpoint: string, payload: unknown, signal: AbortSignal) => Promise<object>} the RPC handler.
 */
export function createDecisionBridge(operation) {
	return async (endpoint, payload, signal) => {
		if (endpoint !== DECISION_RPC_ENDPOINT) {
			return {
				ok: false,
				error: { code: "not-found", message: `Unknown decision endpoint ${JSON.stringify(endpoint)}`, details: {} }
			};
		}
		try {
			return { ok: true, value: await operation(payload, isAbortSignal(signal) ? { signal } : undefined) };
		} catch (error) {
			return decisionFailurePayload(error);
		}
	};
}

// Tool messages are model-visible. Shared diagnostics can contain provider text,
// credential reference names and input fragments, so allow only fixed copy here.
const DECISION_TOOL_FAILURE_MESSAGES = {
	"bad-request": "Invalid decision request",
	"bad-config": "Decision provider configuration is invalid",
	"credential-missing": "A required decision provider credential is missing",
	"invalid-credential": "Decision provider rejected the credential",
	"rate-limited": "Decision provider rate-limited the request",
	"timeout": "Decision request timed out",
	"cancelled": "Decision request was cancelled",
	"network": "Decision provider could not be reached",
	"bad-response": "Decision provider returned an invalid response",
	"provider-error": "Decision provider failed"
};

const DECISION_TOOL_REQUEST_MESSAGES = new Set([
	"At least one question is required",
	"questions must be an object keyed by question id",
	"Decision request must be an object",
	"Decision request state must be a string",
	"provider must be a non-empty string when supplied",
	"model must be a non-empty string when supplied",
	"model is required",
	"Multiple authorized providers offer this model. Specify provider using decision_list_models."
]);

function decisionToolFailure(error) {
	let failure;
	try {
		failure = decisionFailurePayload(error).error;
	} catch {
		// Reading a thrown value can itself throw (for example, a getter or proxy trap).
		return decisionFailurePayload(undefined).error;
	}
	if (typeof failure.code !== "string" || !Object.hasOwn(DECISION_TOOL_FAILURE_MESSAGES, failure.code)) {
		return decisionFailurePayload(undefined).error;
	}
	const { code } = failure;
	const details = {};
	for (const field of ["status", "retryAfterMs", "attempts"]) {
		const value = failure.details[field];
		if (Number.isFinite(value)) details[field] = value;
	}
	const message = code === "bad-request" && DECISION_TOOL_REQUEST_MESSAGES.has(failure.message)
		? failure.message
		: DECISION_TOOL_FAILURE_MESSAGES[code];
	return { code, message, details };
}


/** One normalized answer of the tool result. */
const ANSWER_RESULT_SCHEMA = {
	type: "object",
	properties: {
		id: { type: "string" },
		type: { type: "string", enum: ["noul", "choice", "score"] },
		choice: { type: "string" },
		score: { type: "number" },
		noul: { type: "number" },
		probabilities: { type: "object" },
		legend: { type: "object" },
		confidence: { type: "number" }
	},
	required: ["id", "type"],
	additionalProperties: false
};

/** Result schema of `decision_run`; kept flat to stay inside the supported subset. */
const DECISION_TOOL_OUTPUT_SCHEMA = {
	type: "object",
	properties: {
		answers: { type: "array", items: ANSWER_RESULT_SCHEMA },
		usage: { type: "object" },
		provider: { type: "string" },
		model: { type: "string" },
		attempts: { type: "integer" },
		status: { type: "integer" },
		latencyMs: { type: "integer" }
	},
	required: ["answers", "provider", "model", "attempts", "status", "latencyMs"],
	additionalProperties: false
};

function renderDecisionJson(_args, value) {
	return [{ type: "text", text: JSON.stringify(value) }];
}

const DECISION_TOOL_DESCRIPTION = [
	"Run one decision. Call decision_list_models({}) first. Send only needed context: the selected provider receives it and may charge.",
	"Read answers by id. An id/type-only entry is unanswered, not zero. noul is a probability, choice returns an option and probabilities, and score is 0..1 with matching index strings in probabilities and legend.",
	"Returns actual provider/model, attempts/status/latencyMs, and optional usage. Handle JSON errors by code: fix input, refresh the catalog, or ask the user to check credentials as appropriate. Do not blindly retry cancellation or configuration errors."
].join(" ");

/**
 * Build the `decision_run` tool definition. The model-facing schema names the
 * three question types and their type-specific fields, because that is the part
 * a caller cannot infer from the tool name.
 * @param {(input: object, options?: object) => Promise<object>} operation - shared operation.
 * @param {object} ctx - plugin context with credential status access.
 * @param {object} config - live plugin configuration.
 * @returns {object} a ToolDefinition for `ctx.tools.register`.
 */
export function createDecisionTool(operation, ctx, config) {
	return {
		name: DECISION_TOOL_NAME,
		description: DECISION_TOOL_DESCRIPTION,
		parameters: {
			type: "object",
			properties: {
				state: { type: "string", description: "Shared context text for all questions." },
				questions: {
					type: "object",
					description: "One or more questions keyed by ID matching ^[A-Za-z0-9_.-]{1,100}$.",
					additionalProperties: {
						type: "object",
						properties: {
							type: { type: "string", enum: ["noul", "choice", "score"] },
							instructions: { type: "string", description: "Non-empty question instructions." },
							criteria: {
								description: "choice: non-empty option-key to text map. score: legacy string[] alternative to levels.",
								oneOf: [
									{ type: "object" },
									{ type: "array", items: { type: "string" } }
								]
							},
							levels: { type: "array", items: { type: "string" }, description: "score: at least two non-empty labels from low to high." }
						},
						required: ["type", "instructions"],
						additionalProperties: false
					}
				},
				provider: {
					type: "string",
					description: "If the model ID occurs under multiple providers, copy the selected row's provider ID."
				},
				model: {
					type: "string",
					description: "Copy the model ID from an authorized row with ready: true."
				}
			},
			required: ["state", "questions", "model"],
			additionalProperties: false
		},
		output: {
			schema: DECISION_TOOL_OUTPUT_SCHEMA,
			render: renderDecisionJson
		},
		async execute(args, exec) {
			try {
				const request = normalizeDecisionInput(args);
				if (request.model === undefined) throw new DecisionError(DECISION_ERROR_CODES.badRequest, "model is required");
				const signal = isAbortSignal(exec?.signal) ? exec.signal : undefined;
				if (signal?.aborted) throw cancelledDecisionError();
				const matches = readAgentModelCatalog(config).filter(({ provider, model }) =>
					model === request.model && (request.provider === undefined || provider === request.provider));
				if (matches.length === 0) throw new DecisionError(DECISION_ERROR_CODES.badConfig, "Model is not authorized");
				if (matches.length > 1) {
					throw new DecisionError(DECISION_ERROR_CODES.badRequest, "Multiple authorized providers offer this model. Specify provider using decision_list_models.");
				}
				const entry = matches[0];
				const spec = { ...entry.spec };
				const describe = async (ref) => !signal?.aborted && (await ctx.credentials.describe(ref)).configured === true;
				let reason;
				try {
					reason = await raceWithAbort(agentModelNotReady({ spec, model: entry.model }, describe), signal);
				} catch (error) {
					if (signal?.aborted) throw cancelledDecisionError();
					throw error;
				}
				if (signal?.aborted) throw cancelledDecisionError();
				if (reason !== undefined) {
					const code = reason === "credential-missing" || reason === "account-id-missing"
						? DECISION_ERROR_CODES.credentialMissing : DECISION_ERROR_CODES.badConfig;
					throw new DecisionError(code, "Authorized model is not ready");
				}
				return await operation({ ...request, provider: entry.provider, model: entry.model }, { signal, [AUTHORIZED_PROVIDER]: spec });
			} catch (error) {
				const failure = decisionToolFailure(error);
				// The DSH failure path adds its own "Error: " prefix.
				throw Object.assign(new Error(JSON.stringify(failure)), { code: failure.code });
			}
		}
	};
}

/**
 * Register `decision_run` on the `tools` service. The Host's plugin `inject`
 * already names `tools`; the guard keeps a hand-built context (a mount probe
 * with only configuration services) loadable.
 * @param {object} ctx - plugin context.
 * @param {(input: object, options?: object) => Promise<object>} operation - shared operation.
 * @param {object} config - live plugin configuration.
 * @returns {(() => void)|undefined} the registry disposer when one was created.
 */
export function registerDecisionRunTool(ctx, operation, config) {
	return registerDecisionTool(ctx, createDecisionTool(operation, ctx, config));
}

function registerDecisionTool(ctx, definition) {
	const tools = ctx === null || typeof ctx !== "object" ? undefined : ctx.tools;
	if (tools === undefined || typeof tools.register !== "function") return undefined;
	const register = () => tools.register(definition);
	if (typeof ctx.effect === "function") return ctx.effect(register, `decision-playground: ${definition.name} tool`);
	return register();
}

/** One live grant snapshot shared by Agent discovery and selection. */
export function readAgentModelCatalog(config) {
	// The master switch is optional: configurations without it keep
	// their per-model grants. Only an explicit `false` closes Agent access; it
	// never edits the stored grants, so opening again restores only those rows
	// whose own `agentEnabled` is exactly `true`.
	const callsEnabled = config === null || typeof config !== "object" ? undefined : readField(config.agentCallsEnabled);
	if (callsEnabled === false) return [];
	const catalog = [];
	for (const spec of dedupeProviders(readProviders(config)).providers) {
		const models = Array.isArray(spec?.models) ? spec.models : [];
		const conflicts = new Set(findDuplicateModelIds(models));
		for (const entry of models) {
			if (entry?.agentEnabled !== true || !isNonEmptyString(entry.id)) continue;
			const model = entry.id.trim();
			if (conflicts.has(model)) continue;
			catalog.push({ spec, provider: spec.id, model, label: isNonEmptyString(entry.label) ? entry.label : model });
		}
	}
	return catalog;
}

async function agentModelNotReady({ spec: stored, model }, describe) {
	let refs;
	let needsAccount;
	try {
		const spec = upgradeProviderSpec(stored);
		if (validateProvider({ ...spec, models: [{ id: model }] }) !== undefined) return "bad-config";
		needsAccount = spec.endpoint.includes("{accountId}");
		// A safe stand-in validates the URL template without reading the Account ID.
		new Request(resolveProviderUrl(spec, { model, accountId: needsAccount ? "account-id" : undefined }), {
			method: "POST",
			headers: buildRequestHeaders(spec, "configured-key")
		});
		refs = providerCredentialRefsFor(spec);
	} catch {
		return "bad-config";
	}
	if (refs.credentialRef === undefined) return "bad-config";
	try {
		if (!await describe(refs.credentialRef)) return "credential-missing";
		if (needsAccount && (refs.extraCredentialRef === undefined || !await describe(refs.extraCredentialRef))) {
			return "account-id-missing";
		}
	} catch {
		return "credential-status-unavailable";
	}
	return undefined;
}

const DECISION_LIST_MODELS_OUTPUT_SCHEMA = {
	type: "object",
	properties: {
		models: {
			type: "array",
			items: {
				type: "object",
				properties: {
					provider: { type: "string" },
					model: { type: "string" },
					label: { type: "string" },
					ready: { type: "boolean" },
					reason: { type: "string" }
				},
				required: ["provider", "model", "label", "ready"],
				additionalProperties: false
			}
		}
	},
	required: ["models"],
	additionalProperties: false
};

function createDecisionListModelsTool(ctx, config) {
	return {
		name: "decision_list_models",
		description: "List models authorized for Agent use. Ready reflects local configuration only. If empty, ask the user to grant access. If none are ready, ask the user to complete configuration. Do not probe unlisted IDs.",
		parameters: { type: "object", properties: {}, additionalProperties: false },
		output: { schema: DECISION_LIST_MODELS_OUTPUT_SCHEMA, render: renderDecisionJson },
		async execute() {
			const statuses = new Map();
			const describe = (ref) => {
				if (!statuses.has(ref)) {
					statuses.set(ref, Promise.resolve().then(async () => (await ctx.credentials.describe(ref)).configured === true));
				}
				return statuses.get(ref);
			};
			const models = await Promise.all(readAgentModelCatalog(config).map(async (entry) => {
				const { provider, model, label } = entry;
				const reason = await agentModelNotReady(entry, describe);
				return reason === undefined ? { provider, model, label, ready: true } : { provider, model, label, ready: false, reason };
			}));
			return { models };
		}
	};
}

/**
 * Envelope the browser caller validates (`createWebConnectionRpc.call`): one
 * `client-request` in, one `server-response` out. Mirrors the carrier's own
 * `rpcFetchHandler`; the exact route lives under the shared `/api` prefix, so
 * the outer carrier has already applied Host/Origin trust and Peer admission.
 * @param {string} rpcId - correlation id echoed to the caller.
 * @param {object} result - `{ok:true,value}` or `{ok:false,error}`.
 * @returns {Response} JSON response envelope.
 */
function decisionEnvelope(rpcId, result) {
	return Response.json({ type: "server-response", rpcId, result });
}

/** Correlation id when the request envelope itself is malformed. */
const INVALID_REQUEST_RPC_ID = "invalid-request";

/**
 * Build the exact Fetch route the shared `/api` carrier dispatches to.
 *
 * `ConnectionFetchRoute.fetch` receives an already-admitted Fetch request and
 * returns the response the browser's `connection.rpc.call` consumes. We perform
 * the same envelope validation `rpcFetchHandler` performs for a generic channel
 * (JSON content type, `client-request` shape, method/endpoint match, result
 * envelope) so the client half stays the official `createWebConnectionRpc`.
 * @param {(input: object, options?: object) => Promise<object>} operation - shared operation.
 * @returns {object} a `connection.fetch.register` route.
 */
export function createDecisionFetchRoute(operation) {
	const handler = createDecisionBridge(operation);
	return {
		path: DECISION_RPC_PATH,
		methods: ["POST"],
		requestBody: "buffered",
		async fetch(request) {
			const mediaType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
			if (mediaType !== "application/json") {
				return new Response("content type must be application/json", { status: 415 });
			}
			let body;
			try {
				body = await request.json();
			} catch {
				return new Response("body is not JSON", { status: 400 });
			}
			if (!isObject(body) || body.type !== "client-request" || typeof body.rpcId !== "string"
				|| typeof body.method !== "string") {
				const rpcId = isObject(body) && typeof body.rpcId === "string" ? body.rpcId : INVALID_REQUEST_RPC_ID;
				return decisionEnvelope(rpcId, {
					ok: false,
					error: { code: "gateway/bad-request", message: "invalid client-request message", details: { issues: [] } }
				});
			}
			if (body.method !== DECISION_RPC_ENDPOINT) {
				return decisionEnvelope(body.rpcId, {
					ok: false,
					error: {
						code: "gateway/bad-request",
						message: `method ${JSON.stringify(body.method)} does not match endpoint ${JSON.stringify(DECISION_RPC_ENDPOINT)}`,
						details: { issues: [] }
					}
				});
			}
			try {
				// `request.signal` aborts when the browser closes the panel call; passing
				// it keeps the Host fetch/retry loop in step with the panel (R2 #2).
				return decisionEnvelope(body.rpcId, await handler(body.method, body.payload, request.signal));
			} catch (error) {
				return new Response(`handler failure: ${String(error)}`, { status: 500 });
			}
		}
	};
}

/**
 * Register the panel bridge as an exact Fetch route on the shared `/api` carrier.
 * The route is owned by this fiber (`connection.fetch.register` returns an effect
 * disposer), so unloading the plugin removes it. A deployment without a
 * Connection service or without the exact-route registry simply has no panel
 * bridge; the `decision_run` tool path keeps working.
 * @param {object} ctx - plugin context.
 * @param {(input: object, options?: object) => Promise<object>} operation - shared operation.
 * @returns {void}
 */
export function registerDecisionBridge(ctx, operation) {
	if (ctx === null || typeof ctx !== "object" || typeof ctx.inject !== "function") return;
	ctx.inject(["connection"], (child) => {
		const connection = child === null || typeof child !== "object"
			? undefined
			: typeof child.get === "function"
				? child.get("connection")
				: child.connection;
		const fetchRoutes = connection === null || typeof connection !== "object" ? undefined : connection.fetch;
		if (fetchRoutes === undefined || fetchRoutes === null || typeof fetchRoutes.register !== "function") {
			child.logger?.warn?.(
				`${ENTRY_ID}: connection.fetch.register is unavailable; the panel bridge ${DECISION_RPC_PATH} was not registered`
			);
			return;
		}
		const register = () => {
			try {
				return fetchRoutes.register(createDecisionFetchRoute(operation));
			} catch (error) {
				child.logger?.error?.(
					`${ENTRY_ID}: mounting the panel Fetch route ${DECISION_RPC_PATH} failed: ` +
					`${error instanceof Error ? error.message : String(error)}`
				);
				throw error;
			}
		};
		if (typeof child.effect === "function") {
			child.effect(register, "decision-playground: decision Fetch bridge");
			return;
		}
		void register();
	});
}
