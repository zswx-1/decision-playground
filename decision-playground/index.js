/** Host half of the decision-playground bundle.
 *
 * M2 scope: the provider/model configuration model plus the small pure helpers the
 * browser settings page and (from M3) the adapter share. No network requests and no
 * credential values are ever read, stored, or logged here.
 *
 * Configuration is persisted by the profile's config editor through the settings
 * form (`@deepseek-ai/dsh-settings`); fields are declared volatile so the browser
 * settings page can edit them in place instead of restarting the plugin.
 */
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

const ModelEntry = z.object({
	label: z.string().required(),
	id: z.string().required()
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

/**
 * Read the provider list from a plugin configuration object.
 * @param {object} config - the configuration object passed to `apply`.
 * @returns {object[]} providers, empty when unset.
 */
export function readProviders(config) {
	const providers = readField(config === undefined ? undefined : config.providers);
	return Array.isArray(providers) ? providers : [];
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

/**
 * Build the credential reference a provider's API key is stored under.
 * @param {string} id - provider id.
 * @returns {string} `DECISION_PLAYGROUND_<ID>_API_KEY`.
 */
export function apiKeyRef(id) {
	return `DECISION_PLAYGROUND_${refSegment(id)}_API_KEY`;
}

/**
 * Build the credential reference a provider's account id is stored under.
 * @param {string} id - provider id; Clef when omitted.
 * @returns {string} `DECISION_PLAYGROUND_<ID>_ACCOUNT_ID`.
 */
export function accountIdRef(id) {
	return `DECISION_PLAYGROUND_${refSegment(id === undefined ? "clef" : id)}_ACCOUNT_ID`;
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
	const builtin = BUILTIN_CREDENTIAL_REFS[kind];
	if (builtin !== undefined && builtin.id === id) {
		return { credentialRef: builtin.credentialRef, extraCredentialRef: builtin.extraCredentialRef };
	}
	const refs = { credentialRef: apiKeyRef(id) };
	if (EXTRA_CREDENTIAL_KINDS[kind] === true) refs.extraCredentialRef = accountIdRef(id);
	return refs;
}

/**
 * Slugs a display name into a provider id that satisfies the config schema.
 * @param {string} name - user-facing display name.
 * @param {Iterable<string>} taken - ids already in use.
 * @returns {string} a unique, URL-safe id.
 */
export function providerIdFromName(name, taken) {
	const base = String(name === undefined || name === null ? "" : name)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40) || "provider";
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
	if (typeof spec.id !== "string" || !/^[a-z][a-z0-9._-]{0,63}$/.test(spec.id)) return "Provider id must start with a lowercase letter";
	if (typeof spec.displayName !== "string" || spec.displayName.trim() === "") return "Display name is required";
	if (typeof spec.endpoint !== "string" || !spec.endpoint.startsWith("/")) return "Endpoint must start with /";
	if (typeof spec.baseUrl !== "string" || !/^https?:\/\//.test(spec.baseUrl)) return "API address must start with http:// or https://";
	for (const model of Array.isArray(spec.models) ? spec.models : []) {
		if (typeof model.id !== "string" || model.id.trim() === "") return "Every model needs an id";
	}
	return undefined;
}

/**
 * Register the settings-page presentation policy: this bundle ships its own page, so
 * the Plugins page must not also generate a schema form for it.
 * @param {object} ctx - the plugin context.
 * @param {object} _config - the validated configuration; unused in M2.
 */
export function apply(ctx, _config) {
	ctx.inject(["settings"], (child) => {
		const settings = child.get("settings");
		child.effect(() => {
			if (settings === undefined || typeof settings.configure !== "function") return;
			return settings.configure({ auto: false }, ctx.fiber);
		}, "decision-playground: own settings page");
	});
}
