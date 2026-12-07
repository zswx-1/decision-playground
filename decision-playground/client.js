/** Client half of the decision-playground bundle.
 *
 * M2: the provider settings page. It registers one configuration entry into the
 * row configuration slot of the Plugins page (`plugins.row.config`), so it opens
 * from the bundle's detail page under Components → 「决策台 ›」; it lists providers
 * as folded rows and edits one provider at a time in a panel beside the row.
 * Configuration reaches the Host through the settings domain's configuration form
 * (`ctx.configForms`), and API keys go to the credential store through
 * `ctx.remote.credentials`; no secret is ever written into configuration, logged,
 * or read back for display.
 */
window.__ModuleLoader__.load({
	id: '@local/decision-playground',
	factory(require) {
		const React = require('react');
		const h = React.createElement;
		const { useEffect, useState } = React;

		/** Locale namespace owned by this bundle's settings page. */
		const NS = 'settings.decisionPlayground';
		/** Loader entry id: both the settings namespace and the provider id prefix. */
		const ENTRY_ID = 'decision-playground';
		/** Package name the profile installs this bundle under; the prefix of every row key. */
		const BUNDLE_NAME = '@local/decision-playground';
		/** Plugins-page row configuration key: `<package name>#<row id>`. */
		const ROW_CONFIG_KEY = BUNDLE_NAME + '#' + ENTRY_ID;

		/** Copy for both shipped locales. Keys mirror locale/*.json "ui". */
		const DICT = {
			en: {
				tab: 'Decision Playground',
				summary: 'Provider, credential, and model settings',
				title: 'Providers',
				description: 'Providers answer noul, choice, and score questions through the System One request format. API keys are stored in the credential center and never in this configuration.',
				globalTitle: 'Defaults',
				defaultProvider: 'Default provider',
				timeoutMs: 'Timeout (ms)',
				noDefaultProvider: 'None yet',
				providersTitle: 'Model providers',
				edit: 'Edit',
				remove: 'Delete',
				addProvider: '＋ Add model provider',
				presetProviders: 'Preset model providers',
				customApi: 'Custom model API',
				presetHint: 'A preset only prefills the endpoint and model catalog; every field stays editable, and each provider row keeps its own API key.',
				cancel: 'Cancel',
				save: 'Save',
				apiKey: 'API key',
				apiKeyPlaceholder: 'Paste a key to replace the saved one',
				apiKeySaved: 'Using the saved API key.',
				accountId: 'Account ID',
				accountIdPlaceholder: 'Cloudflare account id',
				credential: 'Credential',
				credUnset: 'Not set',
				credEnv: 'Environment only — clearing here has no effect',
				credStored: 'Saved, can be cleared',
				credSource: 'Source',
				clearCredential: 'Clear saved credential',
				credentialCleared: 'Saved credential cleared.',
				customSettings: 'Custom settings',
				newProviderTitle: 'New model provider',
				providerId: 'Provider ID',
				providerIdPlaceholder: 'acme-gateway',
				providerIdHelp: 'An identifier that starts with a lowercase letter, uniquely names this provider in requests, and derives its credential name.',
				baseUrlPlaceholder: 'https://gateway.example/v1',
				credentialRefName: 'Credential reference',
				modelsHintEmpty: 'The model selector will show no models; IDs outside this catalog can still be sent.',
				invalidId: 'Provider ID must start with a lowercase letter and use only lowercase letters, digits, dots, dashes, or underscores.',
				duplicateId: 'Another provider already uses this ID.',
				displayName: 'Display name',
				baseUrl: 'API address',
				protocol: 'API protocol',
				endpoint: 'Endpoint path',
				retryPolicy: 'Retry policy',
				retryDefault: 'Default',
				retryNone: 'Never retry',
				retryAggressive: 'Aggressive',
				models: 'Model catalog',
				modelName: 'Display name',
				modelId: 'Model id',
				addModel: '＋ Add model',
				removeModel: 'Delete model',
				noModels: 'No models yet. The model menu on the panel stays empty until one is added.',
				noProviders: 'No providers yet. Add one below.',
				builtin: 'Built-in',
				custom: 'Custom',
				deleteConfirm: 'Delete this provider? Its saved credentials are removed too.',
				saving: 'Saving…',
				loaded: 'Configuration is read-only in this deployment.',
				unavailable: 'The Host is not serving this plugin configuration, so the page cannot be edited.',
				loadFailed: 'Configuration could not be loaded.',
				saveRefused: 'The Host refused the change. Reload the page and try again.',
				secretFailed: 'The configuration was saved, but the credential write failed.',
				invalidName: 'Display name is required.',
				invalidBaseUrl: 'API address must start with http:// or https://.',
				invalidEndpoint: 'Endpoint must start with /.',
				invalidModelId: 'Every model needs an id.',
				globalSaved: 'Saved.',
				credChecksFailed: 'Credential status is unavailable right now.'
			},
			zh: {
				tab: '决策台',
				summary: '提供商、凭据与模型目录设置',
				title: '提供商',
				description: '提供商通过 System One 请求格式回答 noul / choice / score 问题。API 密钥保存在凭据中心，绝不写入这份配置。',
				globalTitle: '默认项',
				defaultProvider: '默认 Provider',
				timeoutMs: '超时（毫秒）',
				noDefaultProvider: '暂无',
				providersTitle: '模型提供商',
				edit: '编辑',
				remove: '删除',
				addProvider: '＋ 添加模型提供商',
				presetProviders: '预设模型提供商',
				customApi: '自定义模型 API',
				presetHint: '预设只预填端点与模型目录，所有字段仍可修改；同一类型的每家提供商各用自己的 API 密钥。',
				cancel: '取消',
				save: '保存',
				apiKey: 'API 密钥',
				apiKeyPlaceholder: '粘贴新密钥以替换已保存的',
				apiKeySaved: '使用已保存的 API key。',
				accountId: 'Account ID',
				accountIdPlaceholder: 'Cloudflare 账户 ID',
				credential: '凭据',
				credUnset: '未设置',
				credEnv: '仅环境变量 — 面板清除无效',
				credStored: '已设置，可清除',
				credSource: '来源',
				clearCredential: '清除已保存凭据',
				credentialCleared: '已清除保存的凭据。',
				customSettings: '自定义设置',
				newProviderTitle: '新建模型提供商',
				providerId: 'Provider ID',
				providerIdPlaceholder: 'acme-gateway',
				providerIdHelp: '以小写字母开头的标识，在请求中唯一标识该提供商，并用于派生凭据名。',
				baseUrlPlaceholder: 'https://gateway.example/v1',
				credentialRefName: '凭据名',
				modelsHintEmpty: '模型选择器中将不显示任何模型；目录外 ID 仍可直接发送。',
				invalidId: 'Provider ID 需以小写字母开头，且只能包含小写字母、数字、点、短横线和下划线。',
				duplicateId: '已有其他提供商使用这个 ID。',
				displayName: '显示名称',
				baseUrl: 'API 地址',
				protocol: 'API 协议',
				endpoint: '端点路径',
				retryPolicy: '重试策略',
				retryDefault: '默认',
				retryNone: '不重试',
				retryAggressive: '激进',
				models: '模型目录',
				modelName: '显示名',
				modelId: '模型 id',
				addModel: '＋ 添加模型',
				removeModel: '删除模型',
				noModels: '还没有模型。添加之前，主面板的模型菜单是空的。',
				noProviders: '还没有提供商。在下方添加一个。',
				builtin: '内置',
				custom: '自定义',
				deleteConfirm: '删除这个提供商？它保存的凭据也会一并清除。',
				saving: '正在保存…',
				loaded: '当前部署下这份配置只读。',
				unavailable: 'Host 没有提供这个插件的配置，页面无法编辑。',
				loadFailed: '配置读取失败。',
				saveRefused: 'Host 拒绝了这次修改。刷新页面后重试。',
				secretFailed: '配置已保存，但凭据写入失败。',
				invalidName: '显示名称不能为空。',
				invalidBaseUrl: 'API 地址必须以 http:// 或 https:// 开头。',
				invalidEndpoint: '端点路径必须以 / 开头。',
				invalidModelId: '每个模型都要有 id。',
				globalSaved: '已保存。',
				credChecksFailed: '暂时读不到凭据状态。'
			}
		};

		const CSS = `
.dp-page { display: flex; flex-direction: column; gap: 18px; color: var(--dsw-alias-label-primary); font-size: 13px; }
.dp-head { display: flex; flex-direction: column; gap: 4px; }
.dp-title { font-size: 15px; font-weight: 600; }
.dp-hint { color: var(--dsw-alias-label-secondary); line-height: 1.55; }
.dp-section { display: flex; flex-direction: column; gap: 2px; }
.dp-section-label { color: var(--dsw-alias-label-secondary); font-size: 12px; padding: 0 2px 6px; }
.dp-card { background: var(--dsw-alias-settings-card-fill); border: 1px solid var(--dsw-alias-settings-card-stroke); border-radius: 10px; overflow: hidden; }
.dp-global { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px 14px; padding: 12px 14px; }
.dp-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dp-field > label { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dp-input, .dp-select { width: 100%; box-sizing: border-box; min-width: 0; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; }
.dp-input:focus-visible, .dp-select:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dp-input[readonly] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
.dp-row { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-top: 1px solid var(--dsw-alias-border-l2); min-width: 0; }
.dp-row:first-child { border-top: 0; }
.dp-row-main { display: flex; align-items: center; gap: 8px; flex: 1 1 auto; min-width: 0; flex-wrap: wrap; }
.dp-name { font-weight: 500; overflow-wrap: anywhere; }
.dp-badge { font-size: 11px; padding: 1px 6px; border-radius: 999px; background: var(--dsw-alias-bg-multi-select); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dp-badge-custom { background: var(--dsw-alias-button-primary-dimmed); color: var(--dsw-alias-brand-text); }
.dp-state { display: inline-flex; align-items: center; gap: 5px; color: var(--dsw-alias-label-secondary); font-size: 12px; min-width: 0; }
.dp-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--dsw-alias-state-idle-primary); }
.dp-dot-on { background: var(--dsw-alias-state-success-primary); }
.dp-dot-env { background: var(--dsw-alias-state-warn-primary); }
.dp-actions { display: flex; gap: 6px; flex: none; }
.dp-btn { font: inherit; padding: 4px 10px; border-radius: 7px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-button-tool-bar-fill); color: var(--dsw-alias-label-primary); cursor: pointer; white-space: nowrap; }
.dp-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dp-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dp-btn[disabled] { opacity: .55; cursor: default; }
.dp-btn-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-on-color); border-color: transparent; }
.dp-btn-primary:hover { background: var(--dsw-alias-button-primary-hover); }
.dp-btn-danger:hover { background: var(--dsw-alias-interactive-bg-hover-danger); }
.dp-panel { padding: 12px 14px 14px; border-top: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; gap: 14px; }
.dp-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px 14px; }
.dp-group { border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; }
.dp-group > summary { cursor: pointer; padding: 8px 12px; color: var(--dsw-alias-label-secondary); font-size: 12px; list-style: none; }
.dp-group > summary::-webkit-details-marker { display: none; }
.dp-group > summary::before { content: '▸'; display: inline-block; width: 14px; }
.dp-group[open] > summary::before { content: '▾'; }
.dp-group-body { padding: 2px 12px 12px; display: flex; flex-direction: column; gap: 12px; }
.dp-status { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dp-models { display: flex; flex-direction: column; gap: 8px; }
.dp-model-row { display: grid; grid-template-columns: minmax(120px, 1fr) minmax(120px, 1fr) auto; gap: 8px; align-items: center; }
.dp-model-row .dp-btn { justify-self: end; }
.dp-help { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.45; }
.dp-create { border-top: 1px solid var(--dsw-alias-border-l2); }
.dp-create-title { font-weight: 600; }
.dp-create .dp-model-row { grid-template-columns: minmax(120px, 1fr) minmax(120px, 1fr) auto; }
.dp-footer { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.dp-error { color: var(--dsw-alias-state-error-primary); font-size: 12px; overflow-wrap: anywhere; }
.dp-ok { color: var(--dsw-alias-state-success-primary); font-size: 12px; }
.dp-empty { padding: 14px; color: var(--dsw-alias-label-secondary); }
.dp-add { display: flex; flex-direction: column; gap: 10px; }
.dp-chooser { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-settings-card-fill); }
.dp-preset-row { display: flex; flex-wrap: wrap; gap: 8px; }
.dp-preset-row + .dp-preset-row { border-top: 1px solid var(--dsw-alias-border-l2); padding-top: 8px; }
.dp-preset { text-align: left; }
@media (max-width: 520px) {
  .dp-model-row { grid-template-columns: 1fr; }
  .dp-row { flex-wrap: wrap; }
  .dp-actions { width: 100%; justify-content: flex-end; }
}
`;

		/** Provider kinds that carry a second credential (Cloudflare account id). */
		const EXTRA_CREDENTIAL_KINDS = new Set(['clef']);
		/** Kinds this page treats as built in. */
		const BUILTIN_KINDS = new Set(['jev', 'clef']);
		/**
		 * Built-in references already present in the credential center: these
		 * providers reuse those values instead of creating a bundle-owned alias, which
		 * would always read "not set". Must stay in sync with `index.js`.
		 *
		 * The reuse is bound to the one native row (`id`), not to the kind: a second
		 * provider of the same kind is a different account with its own key, so it
		 * owns references derived from its provider id.
		 */
		const BUILTIN_CREDENTIAL_REFS = {
			clef: { id: 'clef', credentialRef: 'CLOUDFLARE_AUTH_TOKEN', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID' }
		};
		/** References owned by the credential center rather than by one provider row. */
		const SHARED_CREDENTIAL_REFS = new Set(['CLOUDFLARE_AUTH_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']);
		/** Provider id rule: a lowercase letter first, then lowercase letters, digits, dot, dash, underscore. */
		const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9._-]{0,63}$/;
		/** Retry policies offered by the editor. */
		const RETRY_POLICIES = ['default', 'none', 'aggressive'];
		/**
		 * The credential-reference grammar the Host enforces: a POSIX
		 * environment-variable identifier. `credentials.describe` rejects the whole
		 * batch with `bad-request` when any name falls outside it, so a reference is
		 * checked here before it is described, written, or cleared.
		 */
		const CREDENTIAL_REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

		/**
		 * Whether one stored string is a reference the Host would accept.
		 * @param {unknown} ref - candidate reference.
		 * @returns {boolean} true when it satisfies the grammar.
		 */
		function isCredentialRef(ref) {
			return typeof ref === 'string' && CREDENTIAL_REF_PATTERN.test(ref);
		}

		/**
		 * Build the reference one provider's API key is stored under.
		 * @param {string} id - provider id.
		 * @returns {string} an environment-variable-style reference.
		 */
		function apiKeyRef(id) {
			return 'DECISION_PLAYGROUND_' + String(id).toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_API_KEY';
		}

		/**
		 * Build the reference one provider's account id is stored under.
		 * @param {string} id - provider id.
		 * @returns {string} an environment-variable-style reference.
		 */
		function accountIdRef(id) {
			return 'DECISION_PLAYGROUND_' + String(id).toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_ACCOUNT_ID';
		}

		/**
		 * Whether a provider id satisfies the page's id rule.
		 * @param {unknown} id - candidate provider id.
		 * @returns {boolean} true for a lowercase, URL-safe slug.
		 */
		function isProviderId(id) {
			return typeof id === 'string' && PROVIDER_ID_PATTERN.test(id);
		}

		/**
		 * Whether a reference is owned by the credential center and shared with other
		 * integrations, so deleting a provider row must not clear it.
		 * @param {string} ref - credential reference.
		 * @returns {boolean} true when the reference is shared.
		 */
		function isSharedRef(ref) {
			return typeof ref === 'string' && SHARED_CREDENTIAL_REFS.has(ref);
		}

		/**
		 * Whether one provider row is the native built-in row (Jev, Clef). Only those
		 * rows reuse credential-center references; a second row of the same kind is a
		 * separate account and owns its own.
		 * @param {object} spec - stored provider or draft.
		 * @returns {boolean} true for the native row of a built-in kind.
		 */
		function isBuiltinRow(spec) {
			if (spec === undefined || spec === null || typeof spec.id !== 'string') return false;
			const builtin = BUILTIN_CREDENTIAL_REFS[spec.kind];
			if (builtin !== undefined) return spec.id === builtin.id;
			return BUILTIN_KINDS.has(spec.kind) && spec.id === spec.kind;
		}

		/**
		 * Slug a preset name into a provider id that satisfies the config schema and
		 * is not in use yet.
		 * @param {string} name - candidate base id.
		 * @param {Iterable<string>} taken - ids already in use.
		 * @returns {string} a unique provider id.
		 */
		function providerIdFromName(name, taken) {
			const base = String(name === undefined || name === null ? '' : name)
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/^-+|-+$/g, '')
				.slice(0, 40) || 'provider';
			const used = new Set(taken === undefined ? [] : taken);
			if (!used.has(base)) return base;
			for (let index = 2; ; index += 1) {
				const candidate = base + '-' + index;
				if (!used.has(candidate)) return candidate;
			}
		}

		/**
		 * Label of the read-only protocol field: the wire format plus the preset the
		 * row was prefilled from.
		 * @param {string} kind - provider kind.
		 * @returns {string} the protocol label.
		 */
		function protocolLabel(kind) {
			if (kind === 'jev') return 'System One · Jev';
			if (kind === 'clef') return 'System One · Cloudflare';
			return 'System One';
		}

		/**
		 * Provider presets offered under 「＋ 添加模型提供商」: endpoint template plus
		 * model catalog, mirroring `DESIGN.md` §2. A preset only prefills the flat
		 * form; every field stays editable and nothing is sent to a network.
		 */
		const PROVIDER_PRESETS = [
			{
				key: 'jev',
				baseId: 'jev',
				kind: 'jev',
				displayName: 'Jev · TypeSafe',
				baseUrl: 'https://api.typesafe.ai',
				endpoint: '/v1/systemone',
				models: [
					{ label: 'jev-latest', id: 'jev-latest' },
					{ label: 'jev-1.14.0', id: 'jev-1.14.0' }
				]
			},
			{
				key: 'clef',
				baseId: 'clef',
				kind: 'clef',
				displayName: 'Clef · Cloudflare',
				baseUrl: 'https://api.cloudflare.com/client/v4',
				endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/clef',
				models: [
					{ label: 'clef', id: 'clef' },
					{ label: 'clef-flash', id: 'clef-flash' },
					{ label: 'clef-omni', id: 'clef-omni' }
				]
			},
			{
				key: 'sensenova',
				baseId: 'sensenova',
				kind: 'system-one',
				displayName: 'SenseNova',
				baseUrl: 'https://token.sensenova.cn/v1',
				endpoint: '/v1/systemone',
				models: [{ label: 'sensenova-6.8-flash', id: 'sensenova-6.8-flash' }]
			}
		];

		/**
		 * Resolve the references a provider reads and writes. The native built-in row
		 * reuses its existing credential-center names; every other row — including a
		 * second provider of the same kind — owns references derived from its id, and
		 * never inherits a credential-center name, so two rows cannot fight over one
		 * stored key.
		 * @param {object} spec - stored provider or draft.
		 * @returns {{credentialRef: string|undefined, extraCredentialRef: string|undefined}} refs.
		 */
		function credentialRefsOf(spec) {
			const builtin = BUILTIN_CREDENTIAL_REFS[spec.kind];
			if (builtin !== undefined && spec.id === builtin.id) {
				return { credentialRef: builtin.credentialRef, extraCredentialRef: builtin.extraCredentialRef };
			}
			const credentialRef = isCredentialRef(spec.credentialRef) && !isSharedRef(spec.credentialRef)
				? spec.credentialRef
				: (isProviderId(spec.id) ? apiKeyRef(spec.id) : undefined);
			const extraCredentialRef = EXTRA_CREDENTIAL_KINDS.has(spec.kind)
				? (isCredentialRef(spec.extraCredentialRef) && !isSharedRef(spec.extraCredentialRef)
					? spec.extraCredentialRef
					: (isProviderId(spec.id) ? accountIdRef(spec.id) : undefined))
				: undefined;
			return { credentialRef, extraCredentialRef };
		}

		/**
		 * Clone one provider spec so the panel edits a draft, not the stored value.
		 * @param {object} spec - stored provider.
		 * @returns {object} a detached draft.
		 */
		function draftOf(spec) {
			return {
				id: spec.id,
				kind: spec.kind,
				displayName: spec.displayName,
				baseUrl: spec.baseUrl,
				endpoint: spec.endpoint,
				retryPolicy: spec.retryPolicy === undefined ? 'default' : spec.retryPolicy,
				credentialRef: spec.credentialRef,
				extraCredentialRef: spec.extraCredentialRef,
				models: Array.isArray(spec.models) ? spec.models.map((entry) => ({ label: entry.label, id: entry.id })) : [],
				isNew: false
			};
		}

		/** @param {object[]} providers - current providers. @param {object} spec - provider to store. @returns {object[]} new list. */
		function upsertProvider(providers, spec) {
			const list = Array.isArray(providers) ? providers : [];
			const index = list.findIndex((entry) => entry.id === spec.id);
			if (index === -1) return list.concat([spec]);
			const next = list.slice();
			next[index] = spec;
			return next;
		}

		/**
		 * Classify a credential for display without revealing its value.
		 * @param {object|undefined} info - credential info from the Host.
		 * @returns {{state: 'unset'|'env'|'stored', source: string|undefined}} the display state.
		 */
		function credentialState(info) {
			if (info === undefined || info.configured !== true) return { state: 'unset', source: undefined };
			const source = typeof info.source === 'string' ? info.source : undefined;
			const envOnly = source !== undefined && /env/i.test(source);
			return { state: envOnly ? 'env' : 'stored', source };
		}

		/**
		 * Subscribe a component to one snapshot store (`getSnapshot`/`subscribe`).
		 * @param {{getSnapshot: Function, subscribe: Function}} store - the store.
		 * @returns {object} the current snapshot.
		 */
		function useSnapshot(store) {
			const [snapshot, setSnapshot] = useState(() => store.getSnapshot());
			useEffect(() => {
				setSnapshot(store.getSnapshot());
				return store.subscribe(() => setSnapshot(store.getSnapshot()));
			}, [store]);
			return snapshot;
		}

		/**
		 * Build the page.
		 * @param {object} props - registration face plus the Plugins page view: configForm, remote, t, view.
		 * @returns {object} React element tree: the one-line summary, or the page.
		 */
		function SettingsPage(props) {
			const { configForm, remote, t, view } = props;
			// The Plugins page asks a row entry for a summary line as the row's
			// missing-description fallback and for the page once the row is opened.
			// Destinations never switch, so this early return is stable per instance.
			if (view === 'summary') return h('span', null, t('summary'));
			const snapshot = useSnapshot(configForm);
			const [openId, setOpenId] = useState(null);
			const [draft, setDraft] = useState(null);
			const [secret, setSecret] = useState('');
			const [accountId, setAccountId] = useState('');
			const [busy, setBusy] = useState(false);
			const [error, setError] = useState(null);
			const [notice, setNotice] = useState(null);
			const [credentials, setCredentials] = useState({});
			const [credentialError, setCredentialError] = useState(null);
			const [credentialTick, setCredentialTick] = useState(0);
			/** Whether the preset / custom chooser under 「＋ 添加模型提供商」 is open. */
			const [addChooserOpen, setAddChooserOpen] = useState(false);

			const value = snapshot !== undefined && snapshot.status === 'ready' ? snapshot.value : undefined;
			const providers = value !== undefined && Array.isArray(value.providers) ? value.providers : [];
			const defaultModels = value !== undefined && value.defaultModels !== null && typeof value.defaultModels === 'object' ? value.defaultModels : {};
			const writable = snapshot === undefined ? false : snapshot.writable === true;
			const timeoutMs = value !== undefined && typeof value.timeoutMs === 'number' ? value.timeoutMs : 30000;

			// Every provider row shows its credential state, so the page reads all references
			// at once plus the draft's own references while a panel is open. The state is
			// resolved from the reference the row actually uses: a built-in kind reuses the
			// credential-center name, a custom provider the name derived from its id, so a
			// leftover `DECISION_PLAYGROUND_CLEF_*` entry in stored configuration cannot make
			// the real Cloudflare value read as "not set". References outside the Host
			// grammar are skipped: one bad name rejects the whole describe batch.
			const allRefs = providers
				.flatMap((provider) => [credentialRefsOf(provider).credentialRef, credentialRefsOf(provider).extraCredentialRef])
				.concat(draft === null
					? []
					: [credentialRefsOf(draft).credentialRef, credentialRefsOf(draft).extraCredentialRef])
				.filter((ref, index, list) => isCredentialRef(ref) && list.indexOf(ref) === index);
			const allRefsKey = allRefs.join('|');

			useEffect(() => {
				if (allRefs.length === 0) {
					setCredentials({});
					return undefined;
				}
				let cancelled = false;
				Promise.resolve()
					// Wire form: `credentials.describe(refs: string[])` takes the name array as its
					// only argument (`describeRequestSchema` wraps it into `{ refs }` on the Host,
					// bounded at 64 names). It answers `{ [ref]: { configured, source?, writable, masked? } }`
					// and never a value.
					.then(() => remote.credentials.describe(allRefs.slice(0, 64)))
					.then((response) => {
						if (cancelled) return;
						if (response.ok) {
							setCredentials(response.value !== null && typeof response.value === 'object' ? response.value : {});
							setCredentialError(null);
						} else {
							setCredentialError(response.error === undefined ? t('credChecksFailed') : response.error.message);
						}
					})
					.catch(() => {
						if (!cancelled) setCredentialError(t('credChecksFailed'));
					});
				return () => { cancelled = true; };
				// allRefsKey keeps the effect stable while it tracks the current reference set.
				// eslint-disable-next-line react-hooks/exhaustive-deps
			}, [remote, allRefsKey, credentialTick]);

			/**
			 * Open one provider's editor panel, or close the open one.
			 * @param {object} provider - the provider to edit.
			 */
			function openEditor(provider) {
				setError(null);
				setNotice(null);
				setSecret('');
				setAccountId('');
				setAddChooserOpen(false);
				setDraft(draftOf(provider));
				setOpenId(provider.id);
			}

			/** Close the editor without writing anything. */
			function closeEditor() {
				setOpenId(null);
				setDraft(null);
				setSecret('');
				setAccountId('');
				setError(null);
				setAddChooserOpen(false);
			}

			/** Show or hide the preset / custom chooser under the add button. */
			function toggleAddChooser() {
				setError(null);
				setNotice(null);
				setAddChooserOpen((open) => !open);
			}

			/**
			 * Open the flat create form on one draft. The form renders inside the card,
			 * so the chooser that produced it closes first.
			 * @param {object} next - the new provider draft.
			 */
			function startDraft(next) {
				setError(null);
				setNotice(null);
				setSecret('');
				setAccountId('');
				setDraft(next);
				setAddChooserOpen(false);
				setOpenId('__new__');
			}

			/**
			 * Start a draft prefilled from one preset: endpoint, display name, model
			 * catalog, and a provider id that does not collide with an existing row.
			 * @param {object} preset - entry of `PROVIDER_PRESETS`.
			 */
			function addPresetProvider(preset) {
				startDraft({
					id: providerIdFromName(preset.baseId, providers.map((entry) => entry.id)),
					kind: preset.kind,
					displayName: preset.displayName,
					baseUrl: preset.baseUrl,
					endpoint: preset.endpoint,
					retryPolicy: 'default',
					credentialRef: undefined,
					extraCredentialRef: undefined,
					models: preset.models.map((entry) => ({ label: entry.label, id: entry.id })),
					preset: preset.key,
					isNew: true
				});
			}

			/** Start a blank custom System One draft; the flat form edits it in place. */
			function addCustomProvider() {
				startDraft({
					id: '',
					kind: 'system-one',
					displayName: '',
					baseUrl: '',
					endpoint: '/v1/systemone',
					retryPolicy: 'default',
					credentialRef: undefined,
					extraCredentialRef: undefined,
					models: [],
					preset: undefined,
					isNew: true
				});
			}

			/**
			 * Validate the open draft before it reaches the Host.
			 * @param {object} spec - the draft.
			 * @returns {string|undefined} the first problem.
			 */
			function validateDraft(spec) {
				// The id rule governs the create form; an already-stored provider keeps its
				// id (older slugs may start with a digit) so opening its panel cannot block it.
				if (spec.isNew && !isProviderId(spec.id)) return t('invalidId');
				if (spec.isNew && providers.some((entry) => entry.id === spec.id)) return t('duplicateId');
				if (spec.displayName.trim() === '') return t('invalidName');
				if (!/^https?:\/\//.test(spec.baseUrl)) return t('invalidBaseUrl');
				if (!spec.endpoint.startsWith('/')) return t('invalidEndpoint');
				if (spec.models.some((entry) => entry.id.trim() === '')) return t('invalidModelId');
				return undefined;
			}

			/**
			 * Persist the open draft and any staged credential.
			 * @returns {Promise<void>} settles after the write attempt.
			 */
			async function saveDraft() {
				const problem = validateDraft(draft);
				if (problem !== undefined) {
					setError(problem);
					return;
				}
				// Reference names are generated, never typed. The native built-in row reuses
				// the credential-center name; every other row keeps a conforming stored name
				// of its own, or derives one from the id typed in this form — never a shared
				// credential-center name, so a second provider of the same kind cannot
				// overwrite the first one's key.
				const derivedRefs = credentialRefsOf(draft);
				const credentialRef = derivedRefs.credentialRef !== undefined ? derivedRefs.credentialRef : apiKeyRef(draft.id);
				const extraRef = EXTRA_CREDENTIAL_KINDS.has(draft.kind)
					? (derivedRefs.extraCredentialRef !== undefined ? derivedRefs.extraCredentialRef : accountIdRef(draft.id))
					: undefined;
				const stored = {
					id: draft.id,
					kind: draft.kind,
					displayName: draft.displayName.trim(),
					baseUrl: draft.baseUrl.trim(),
					endpoint: draft.endpoint.trim(),
					credentialRef,
					retryPolicy: draft.retryPolicy,
					models: draft.models
						.filter((entry) => entry.id.trim() !== '')
						.map((entry) => ({
							label: entry.label.trim() === '' ? entry.id.trim() : entry.label.trim(),
							id: entry.id.trim()
						}))
				};
				if (extraRef !== undefined) stored.extraCredentialRef = extraRef;

				const nextProviders = upsertProvider(providers, stored);
				const nextDefaultModels = { ...defaultModels };
				const selected = nextDefaultModels[stored.id];
				const keptModel = stored.models.some((entry) => entry.id === selected)
					? selected
					: (stored.models.length === 0 ? '' : stored.models[0].id);
				if (keptModel === '') delete nextDefaultModels[stored.id];
				else nextDefaultModels[stored.id] = keptModel;

				const defaultProvider = value !== undefined && typeof value.defaultProvider === 'string' && value.defaultProvider !== ''
					? value.defaultProvider
					: stored.id;

				setBusy(true);
				setError(null);
				setNotice(null);
				try {
					const ok = await configForm.mutate([
						{ op: 'set', path: ['providers'], value: nextProviders },
						{ op: 'set', path: ['defaultModels'], value: nextDefaultModels },
						{ op: 'set', path: ['defaultProvider'], value: defaultProvider }
					]);
					if (!ok) {
						setError(t('saveRefused'));
						return;
					}
					let credentialFailure = false;
					if (secret !== '') {
						const response = await remote.credentials.set(stored.credentialRef, secret);
						if (!response.ok) credentialFailure = true;
					}
					if (EXTRA_CREDENTIAL_KINDS.has(stored.kind) && accountId !== '') {
						const response = await remote.credentials.set(stored.extraCredentialRef, accountId);
						if (!response.ok) credentialFailure = true;
					}
					if (credentialFailure) setError(t('secretFailed'));
					else setNotice(t('globalSaved'));
					setSecret('');
					setAccountId('');
					setOpenId(null);
					setDraft(null);
					setAddChooserOpen(false);
					setCredentialTick((tick) => tick + 1);
				} catch (writeError) {
					setError(t('saveRefused'));
				} finally {
					setBusy(false);
				}
			}

			/**
			 * Delete one provider, its model selection, and its saved credentials.
			 * @param {object} provider - the provider to delete.
			 * @returns {Promise<void>} settles after the write attempt.
			 */
			async function deleteProvider(provider) {
				if (!window.confirm(t('deleteConfirm'))) return;
				setBusy(true);
				setError(null);
				setNotice(null);
				try {
					const remaining = providers.filter((entry) => entry.id !== provider.id);
					const nextDefaultModels = { ...defaultModels };
					delete nextDefaultModels[provider.id];
					const nextDefault = value !== undefined && value.defaultProvider === provider.id
						? (remaining.length === 0 ? '' : remaining[0].id)
						: value.defaultProvider;
					const ok = await configForm.mutate([
						{ op: 'set', path: ['providers'], value: remaining },
						{ op: 'set', path: ['defaultModels'], value: nextDefaultModels },
						{ op: 'set', path: ['defaultProvider'], value: nextDefault }
					]);
					if (!ok) {
						setError(t('saveRefused'));
						return;
					}
					if (openId === provider.id) closeEditor();
					const rowRefs = credentialRefsOf(provider);
					// A reused reference belongs to the credential center, so removing this row
					// must not revoke a value other integrations still read.
					const refs = [rowRefs.credentialRef, rowRefs.extraCredentialRef].filter((ref) => isCredentialRef(ref) && !isSharedRef(ref));
					for (const ref of refs) await remote.credentials.unset(ref);
					setCredentialTick((tick) => tick + 1);
				} catch (deleteError) {
					setError(t('saveRefused'));
				} finally {
					setBusy(false);
				}
			}

			/**
			 * Clear one stored credential reference for the open draft.
			 * @param {string} ref - credential reference.
			 * @returns {Promise<void>} settles after the write attempt.
			 */
			async function clearCredential(ref) {
				// A reference outside the Host grammar has no stored record and no clear path.
				if (!isCredentialRef(ref)) return;
				setBusy(true);
				setError(null);
				setNotice(null);
				try {
					const response = await remote.credentials.unset(ref);
					if (!response.ok) setError(t('secretFailed'));
					else setNotice(t('credentialCleared'));
					setCredentialTick((tick) => tick + 1);
				} catch (clearError) {
					setError(t('secretFailed'));
				} finally {
					setBusy(false);
				}
			}

			/**
			 * Commit one global field through the same ordered form queue.
			 * @param {string} field - configuration field name.
			 * @param {unknown} fieldValue - the value to store.
			 * @returns {Promise<void>} settles after the write attempt.
			 */
			async function commitGlobal(field, fieldValue) {
				setError(null);
				setNotice(null);
				try {
					const ok = await configForm.mutate([{ op: 'set', path: [field], value: fieldValue }]);
					if (!ok) setError(t('saveRefused'));
					else setNotice(t('globalSaved'));
				} catch (globalError) {
					setError(t('saveRefused'));
				}
			}

			/** @param {object} spec - the draft. @param {number} index - model row. @param {string} key - field. @param {string} text - new value. */
			function updateModel(spec, index, key, text) {
				const models = spec.models.slice();
				models[index] = { ...models[index], [key]: text };
				setDraft({ ...spec, models });
			}

			if (snapshot === undefined || snapshot.status === 'loading') {
				return h('div', { className: 'dp-page' }, h('div', { className: 'dp-empty' }, t('loadFailed')));
			}
			if (snapshot.status === 'unavailable') {
				return h('div', { className: 'dp-page' }, h('div', { className: 'dp-hint' }, t('unavailable')));
			}

			const globalRow = h('div', { className: 'dp-card' },
				h('div', { className: 'dp-section-label', style: { padding: '10px 14px 0' } }, t('globalTitle')),
				h('div', { className: 'dp-global' },
					h('div', { className: 'dp-field' },
						h('label', { htmlFor: 'dp-default-provider' }, t('defaultProvider')),
						h('select', {
							id: 'dp-default-provider',
							className: 'dp-select',
							value: value !== undefined && typeof value.defaultProvider === 'string' ? value.defaultProvider : '',
							disabled: !writable,
							onChange: (event) => { void commitGlobal('defaultProvider', event.target.value); }
						},
							value !== undefined && typeof value.defaultProvider === 'string' && value.defaultProvider !== ''
								? null
								: h('option', { value: '' }, t('noDefaultProvider')),
							providers.map((provider) => h('option', { key: provider.id, value: provider.id }, provider.displayName))
						)
					),
					h('div', { className: 'dp-field' },
						h('label', { htmlFor: 'dp-timeout' }, t('timeoutMs')),
						h('input', {
							id: 'dp-timeout',
							className: 'dp-input',
							type: 'number',
							min: 1,
							step: 1000,
							defaultValue: timeoutMs,
							disabled: !writable,
							onBlur: (event) => {
								const next = Number(event.target.value);
								if (!Number.isFinite(next) || next < 1 || next === timeoutMs) return;
								void commitGlobal('timeoutMs', Math.round(next));
							}
						})
					)
				)
			);

			const rows = providers.map((provider) => {
				const info = credentials[credentialRefsOf(provider).credentialRef];
				const state = credentialState(info);
				const isOpen = draft !== null && openId !== '__new__' && draft.id === provider.id;
				const label = state.state === 'unset' ? t('credUnset') : state.state === 'env' ? t('credEnv') : t('credStored');
				return h('div', { key: provider.id },
					h('div', { className: 'dp-row' },
						h('div', { className: 'dp-row-main' },
							h('span', { className: 'dp-name' }, provider.displayName),
							h('span', { className: 'dp-badge' + (isBuiltinRow(provider) ? '' : ' dp-badge-custom') },
								isBuiltinRow(provider) ? t('builtin') : t('custom')),
							h('span', { className: 'dp-state' },
								h('span', {
									className: 'dp-dot' + (state.state === 'stored' ? ' dp-dot-on' : state.state === 'env' ? ' dp-dot-env' : ''),
									'aria-hidden': 'true'
								}),
								label
							)
						),
						h('div', { className: 'dp-actions' },
							h('button', {
								type: 'button',
								className: 'dp-btn',
								'aria-expanded': isOpen,
								onClick: () => { if (isOpen) closeEditor(); else openEditor(provider); }
							}, t('edit')),
							h('button', {
								type: 'button',
								className: 'dp-btn dp-btn-danger',
								disabled: busy || !writable,
								onClick: () => { void deleteProvider(provider); }
							}, t('remove'))
						)
					),
					isOpen && isEditingThisProvider() ? editorPanel() : null
				);
			});

			/** @returns {boolean} whether the draft belongs to the row being rendered. */
			function isEditingThisProvider() {
				return draft !== null && draft.id === openId;
			}

			/**
			 * Build the one-line status row a credential field always carries below its
			 * input: the three-state copy, the reference name, the Host-reported source,
			 * and — only while a value is stored — the clear action.
			 * @param {string|undefined} ref - credential reference.
			 * @param {object|undefined} info - one `credentials.describe` entry.
			 * @param {string} storedLabel - copy used when a value is stored.
			 * @returns {object} React element tree.
			 */
			function credentialStatusLine(ref, info, storedLabel) {
				const state = credentialState(info);
				return h('div', { className: 'dp-status' },
					h('span', null,
						state.state === 'unset' ? t('credUnset')
							: state.state === 'env' ? t('credEnv')
								: storedLabel),
					ref === undefined ? null : h('code', { style: { fontSize: '11px' } }, ref),
					state.source === undefined ? null : h('span', null, t('credSource') + ' ' + state.source),
					state.state !== 'stored' || ref === undefined
						? null
						: h('button', {
							type: 'button',
							className: 'dp-btn',
							disabled: busy || !writable,
							onClick: () => { void clearCredential(ref); }
						}, t('clearCredential'))
				);
			}

			/**
			 * Build one credential field: label → input → status line. Every credential
			 * this page edits uses that shape, so a clear action always sits under the
			 * input it clears — one field, one clear action.
			 * @param {object} field - id, label, type, placeholder, value, onChange, ref, info, storedLabel.
			 * @returns {object} React element tree.
			 */
			function credentialField(field) {
				return h('div', { className: 'dp-field' },
					h('label', { htmlFor: field.id }, field.label),
					h('input', {
						id: field.id,
						className: 'dp-input',
						type: field.type === undefined ? 'text' : field.type,
						autoComplete: 'off',
						spellCheck: false,
						placeholder: field.placeholder,
						value: field.value,
						disabled: !writable,
						onChange: field.onChange
					}),
					credentialStatusLine(field.ref, field.info, field.storedLabel)
				);
			}

			/**
			 * Build the editable model rows shared by the create form and the edit panel.
			 * @param {object} spec - the draft being edited.
			 * @param {string} emptyText - hint shown when the catalog has no row.
			 * @returns {object[]|object} the rows, or the empty hint.
			 */
			function modelRowList(spec, emptyText) {
				return spec.models.length === 0
					? h('div', { className: 'dp-hint' }, emptyText)
					: spec.models.map((model, index) => h('div', { className: 'dp-model-row', key: index },
						h('input', {
							className: 'dp-input',
							type: 'text',
							'aria-label': t('modelName') + ' ' + (index + 1),
							placeholder: t('modelName'),
							value: model.label,
							disabled: !writable,
							onChange: (event) => updateModel(spec, index, 'label', event.target.value)
						}),
						h('input', {
							className: 'dp-input',
							type: 'text',
							'aria-label': t('modelId') + ' ' + (index + 1),
							placeholder: t('modelId'),
							value: model.id,
							disabled: !writable,
							onChange: (event) => updateModel(spec, index, 'id', event.target.value)
						}),
						h('button', {
							type: 'button',
							className: 'dp-btn dp-btn-danger',
							disabled: !writable,
							title: t('removeModel'),
							onClick: () => setDraft({ ...spec, models: spec.models.filter((_, position) => position !== index) })
						}, '🗑')
					));
			}

			/**
			 * Build the flat create form. Unlike the edit panel it hides nothing: every
			 * field of the new provider is visible at once, in the order Provider ID →
			 * display name → API address → API protocol → API key (→ Account ID for a kind
			 * that needs one) → model catalog, matching the Host's own custom-API form. A
			 * preset only prefills the draft this form edits. Saving hands the provider to
			 * the folded row list, which keeps the compact row + panel for later edits.
			 * @returns {object} React element tree.
			 */
			function newProviderForm() {
				const draftRefs = credentialRefsOf(draft);
				return h('div', { className: 'dp-panel dp-create' },
					h('div', { className: 'dp-create-title' },
						t('newProviderTitle'),
						draft.preset === undefined ? null : ' · ' + draft.preset
					),
					h('div', { className: 'dp-grid' },
						h('div', { className: 'dp-field' },
							h('label', { htmlFor: 'dp-new-id' }, t('providerId')),
							h('input', {
								id: 'dp-new-id',
								className: 'dp-input',
								type: 'text',
								autoComplete: 'off',
								spellCheck: false,
								placeholder: t('providerIdPlaceholder'),
								value: draft.id,
								disabled: !writable,
								onChange: (event) => setDraft({ ...draft, id: event.target.value })
							}),
							h('span', { className: 'dp-help' }, t('providerIdHelp'))
						),
						h('div', { className: 'dp-field' },
							h('label', { htmlFor: 'dp-new-name' }, t('displayName')),
							h('input', {
								id: 'dp-new-name',
								className: 'dp-input',
								type: 'text',
								value: draft.displayName,
								disabled: !writable,
								onChange: (event) => setDraft({ ...draft, displayName: event.target.value })
							})
						),
						h('div', { className: 'dp-field' },
							h('label', { htmlFor: 'dp-new-base-url' }, t('baseUrl')),
							h('input', {
								id: 'dp-new-base-url',
								className: 'dp-input',
								type: 'text',
								placeholder: t('baseUrlPlaceholder'),
								value: draft.baseUrl,
								disabled: !writable,
								onChange: (event) => setDraft({ ...draft, baseUrl: event.target.value })
							})
						),
						h('div', { className: 'dp-field' },
							h('label', { htmlFor: 'dp-new-protocol' }, t('protocol')),
							h('input', { id: 'dp-new-protocol', className: 'dp-input', type: 'text', value: protocolLabel(draft.kind), readOnly: true })
						),
						credentialField({
							id: 'dp-new-secret',
							label: t('apiKey'),
							type: 'password',
							placeholder: t('apiKeyPlaceholder'),
							value: secret,
							onChange: (event) => setSecret(event.target.value),
							ref: draftRefs.credentialRef,
							info: credentials[draftRefs.credentialRef],
							storedLabel: t('apiKeySaved')
						}),
						EXTRA_CREDENTIAL_KINDS.has(draft.kind) ? credentialField({
							id: 'dp-new-account',
							label: t('accountId'),
							type: 'password',
							placeholder: t('accountIdPlaceholder'),
							value: accountId,
							onChange: (event) => setAccountId(event.target.value),
							ref: draftRefs.extraCredentialRef,
							info: credentials[draftRefs.extraCredentialRef],
							storedLabel: t('credStored')
						}) : null
					),
					h('div', { className: 'dp-models' },
						h('div', { className: 'dp-section-label', style: { padding: 0 } }, t('models')),
						modelRowList(draft, t('modelsHintEmpty')),
						h('div', { className: 'dp-footer' },
							h('button', {
								type: 'button',
								className: 'dp-btn',
								disabled: !writable,
								onClick: () => setDraft({ ...draft, models: draft.models.concat([{ label: '', id: '' }]) })
							}, t('addModel'))
						)
					),
					error !== null ? h('div', { className: 'dp-error' }, error) : null,
					h('div', { className: 'dp-footer' },
						h('button', {
							type: 'button',
							className: 'dp-btn dp-btn-primary',
							disabled: busy || !writable,
							onClick: () => { void saveDraft(); }
						}, busy ? t('saving') : t('save')),
						h('button', { type: 'button', className: 'dp-btn', onClick: closeEditor }, t('cancel'))
					)
				);
			}

			/**
			 * Build the open draft's panel.
			 * @returns {object} React element tree.
			 */
			function editorPanel() {
				const draftRefs = credentialRefsOf(draft);
				// One field per credential: the input first, then that field's own status
				// row. The clear action always sits under the input it clears, so the API
				// key and the Account ID each have exactly one clear button.
				const credentialFields = h('div', { className: 'dp-grid' },
					credentialField({
						id: 'dp-secret',
						label: t('apiKey'),
						type: 'password',
						placeholder: t('apiKeyPlaceholder'),
						value: secret,
						onChange: (event) => setSecret(event.target.value),
						ref: draftRefs.credentialRef,
						info: credentials[draftRefs.credentialRef],
						storedLabel: t('apiKeySaved')
					}),
					draftRefs.extraCredentialRef === undefined ? null : credentialField({
						id: 'dp-account',
						label: t('accountId'),
						type: 'password',
						placeholder: t('accountIdPlaceholder'),
						value: accountId,
						onChange: (event) => setAccountId(event.target.value),
						ref: draftRefs.extraCredentialRef,
						info: credentials[draftRefs.extraCredentialRef],
						storedLabel: t('credStored')
					})
				);

				const customGroup = h('details', { className: 'dp-group' },
					h('summary', null, t('customSettings')),
					h('div', { className: 'dp-group-body' },
						h('div', { className: 'dp-grid' },
							h('div', { className: 'dp-field' },
								h('label', { htmlFor: 'dp-name' }, t('displayName')),
								h('input', {
									id: 'dp-name',
									className: 'dp-input',
									type: 'text',
									value: draft.displayName,
									disabled: !writable,
									onChange: (event) => setDraft({ ...draft, displayName: event.target.value })
								})
							),
							h('div', { className: 'dp-field' },
								h('label', { htmlFor: 'dp-protocol' }, t('protocol')),
								h('input', { id: 'dp-protocol', className: 'dp-input', type: 'text', value: 'System One', readOnly: true })
							),
							h('div', { className: 'dp-field' },
								h('label', { htmlFor: 'dp-base-url' }, t('baseUrl')),
								h('input', {
									id: 'dp-base-url',
									className: 'dp-input',
									type: 'text',
									value: draft.baseUrl,
									disabled: !writable,
									onChange: (event) => setDraft({ ...draft, baseUrl: event.target.value })
								})
							),
							h('div', { className: 'dp-field' },
								h('label', { htmlFor: 'dp-endpoint' }, t('endpoint')),
								h('input', {
									id: 'dp-endpoint',
									className: 'dp-input',
									type: 'text',
									value: draft.endpoint,
									disabled: !writable,
									onChange: (event) => setDraft({ ...draft, endpoint: event.target.value })
								})
							),
							h('div', { className: 'dp-field' },
								h('label', { htmlFor: 'dp-retry' }, t('retryPolicy')),
								h('select', {
									id: 'dp-retry',
									className: 'dp-select',
									value: draft.retryPolicy,
									disabled: !writable,
									onChange: (event) => setDraft({ ...draft, retryPolicy: event.target.value })
								}, RETRY_POLICIES.map((policy) => h('option', { key: policy, value: policy }, t(policy === 'none' ? 'retryNone' : policy === 'aggressive' ? 'retryAggressive' : 'retryDefault'))))
							)
						)
					)
				);

				const modelRows = modelRowList(draft, t('noModels'));

				return h('div', { className: 'dp-panel' },
					credentialFields,
					customGroup,
					h('div', { className: 'dp-models' },
						h('div', { className: 'dp-section-label', style: { padding: 0 } }, t('models')),
						modelRows,
						h('div', { className: 'dp-footer' },
							h('button', {
								type: 'button',
								className: 'dp-btn',
								disabled: !writable,
								onClick: () => setDraft({ ...draft, models: draft.models.concat([{ label: '', id: '' }]) })
							}, t('addModel'))
						)
					),
					error !== null ? h('div', { className: 'dp-error' }, error) : null,
					h('div', { className: 'dp-footer' },
						h('button', {
							type: 'button',
							className: 'dp-btn dp-btn-primary',
							disabled: busy || !writable,
							onClick: () => { void saveDraft(); }
						}, busy ? t('saving') : t('save')),
						h('button', { type: 'button', className: 'dp-btn', onClick: closeEditor }, t('cancel'))
					)
				);
			}

			/**
			 * Build the chooser that opens below 「＋ 添加模型提供商」: the presets that
			 * prefill the flat form, and the blank custom one. It renders under the
			 * button and never covers the provider list.
			 * @returns {object} React element tree.
			 */
			function addChooser() {
				return h('div', { className: 'dp-chooser' },
					h('div', { className: 'dp-section-label', style: { padding: 0 } }, t('presetProviders')),
					h('div', { className: 'dp-preset-row' },
						PROVIDER_PRESETS.map((preset) => h('button', {
							key: preset.key,
							type: 'button',
							className: 'dp-btn dp-preset',
							disabled: !writable,
							title: preset.baseUrl + preset.endpoint,
							onClick: () => addPresetProvider(preset)
						}, preset.displayName))
					),
					h('div', { className: 'dp-preset-row' },
						h('button', {
							type: 'button',
							className: 'dp-btn dp-preset',
							disabled: !writable,
							onClick: addCustomProvider
						}, t('customApi'))
					),
					h('div', { className: 'dp-hint' }, t('presetHint'))
				);
			}

			return h('div', { className: 'dp-page' },
				h('div', { className: 'dp-head' },
					h('div', { className: 'dp-title' }, t('title')),
					h('div', { className: 'dp-hint' }, t('description'))
				),
				globalRow,
				h('div', { className: 'dp-section' },
					h('div', { className: 'dp-section-label' }, t('providersTitle')),
					h('div', { className: 'dp-card' },
						rows.length === 0 && openId !== '__new__' ? h('div', { className: 'dp-empty' }, t('noProviders')) : rows,
						openId === '__new__' && draft !== null ? newProviderForm() : null
					)
				),
				credentialError !== null ? h('div', { className: 'dp-error' }, credentialError) : null,
				notice !== null && openId === null ? h('div', { className: 'dp-ok' }, notice) : null,
				error !== null && openId === null ? h('div', { className: 'dp-error' }, error) : null,
				h('div', { className: 'dp-add' },
					h('div', { className: 'dp-footer' },
						h('button', {
							type: 'button',
							className: 'dp-btn',
							'aria-expanded': addChooserOpen,
							disabled: !writable || busy,
							onClick: toggleAddChooser
						}, t('addProvider'))
					),
					addChooserOpen ? addChooser() : null
				)
			);
		}

		return {
			inject: ['slots', 'locale', 'configForms', 'remote', 'remote.credentials'],
			apply(ctx) {
				const t = ctx.locale.bind(NS);
				ctx.effect(() => ctx.locale.register(NS, DICT), 'decision-playground: settings copy');
				ctx.effect(() => {
					const style = document.createElement('style');
					style.setAttribute('data-decision-playground', 'settings');
					style.textContent = CSS;
					document.head.appendChild(style);
					return () => { style.remove(); };
				}, 'decision-playground: settings styles');
				// One configuration form for the whole registration: the Plugins page asks for a
				// row's configuration by `<package name>#<row id>` (`rowConfigKey` in
				// @deepseek-ai/dsh-client-ui-plugin-manager). A bundle's own page uses
				// `plugins.bundle.config`, and `plugins.item` belongs to the official settings
				// pages, so this bundle declares its page in the row slot: it opens from the
				// detail page under Components as 「决策台 ›」.
				const configForm = ctx.configForms.get(ENTRY_ID);
				const remoteCredentials = { credentials: ctx.remote.credentials };
				ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
					name: 'plugins.row.config',
					key: ROW_CONFIG_KEY,
					locale: NS,
					inject: () => ({ configForm, remote: remoteCredentials, t })
				}, SettingsPage));
			}
		};
	}
});
