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
 *
 * M4: the right-sidebar tab. The tab type is registered on `ctx.sidebarRightTabs`
 * (so it appears on the right sidebar's add/guide page) and its body/title occupy
 * the keyed `sidebar.right.pane.tab` seats. The panel reads the same configuration
 * form, edits noul/choice/score question cards, and sends runs through the Host's
 * `/api` exact Fetch route via `connection.rpc.call`; the agent's `decision_run`
 * tool calls the same Host operation, so both callers share one request path.
 */
window.__ModuleLoader__.load({
	id: 'dsh-decision-console',
	factory(require) {
		const React = require('react');
		const h = React.createElement;
		const { useEffect, useRef, useState } = React;

		/** Locale namespace owned by this bundle's settings page. */
		const NS = 'settings.decisionPlayground';
		/** Loader entry id: both the settings namespace and the provider id prefix. */
		const ENTRY_ID = 'decision-playground';
		const MAX_TIMEOUT_MS = 2147483647;
		const DEFAULT_TIMEOUT_MS = 30000;
		const isValidTimeout = (value) => typeof value === 'number' && value >= 1 && value <= MAX_TIMEOUT_MS;
		/** Package name the profile installs this bundle under; the prefix of every row key. */
		const BUNDLE_NAME = 'dsh-decision-console';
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
				modelsHintEmpty: 'No models are configured for this provider.',
				agentEnabled: 'Allow Agent calls',
				agentGrantReset: 'Changing the model ID clears Agent access.',
				agentModelsLegend: 'Models the Agent can use',
				agentModelsEmpty: 'No saved models yet. Save a provider and its models above first.',
				agentConflictHint: 'Duplicate or invalid model IDs cannot be enabled. An existing grant on one of these rows can still be turned off.',
				agentConflictRefused: 'Duplicate or invalid models cannot be enabled. Fix the model IDs first.',
				agentDraftChanged: 'The saved providers or model access changed. Review the current settings and try again.',
				agentSaved: 'Agent access settings saved.',
				agentEffectiveOn: 'Effective Agent access is on. The controls show unsaved changes.',
				agentEffectiveOff: 'Effective Agent access is off. The controls show unsaved changes.',
				agentEffectiveGranted: 'Saved model grant is enabled.',
				agentEffectiveNotGranted: 'Saved model grant is disabled.',
				agentOffHint: 'Turning this off keeps the model choices below but stops the Agent from discovering or calling them.',
				duplicateModelId: 'Use a unique ID for each model in this provider.',
				invalidId: 'Provider ID must start with a lowercase letter and use only lowercase letters, digits, dots, dashes, or underscores.',
				duplicateId: 'Another provider already uses this ID.',
				duplicateRowsTitle: 'Duplicate provider IDs',
				duplicateRowsHint: 'The runtime only uses the first row of each ID. Choose one row to keep in every group; rows marked for deletion are removed together when you apply the repair, and only their own credentials are cleared.',
				duplicateRowsIdentical: 'These duplicate rows have identical content and cannot be told apart here.',
				repairShadowedAgentGrants: 'Applying the repair clears this row’s previous Agent selections. To grant access, select its models again and save in Allow Agent calls.',
				repairShadowedDelete: 'Deleting this row would keep a provider with previous Agent selections. Use the duplicate provider repair above to choose the row to keep.',
				dedupeKeep: 'Keep this row',
				dedupeDelete: 'Will be deleted',
				dedupeUndecided: 'Choose one to keep',
				dedupeApply: 'Apply repair',
				dedupeUndo: 'Reset row choices',
				duplicateUnresolved: 'Choose one row to keep in every duplicate group before applying the repair.',
				duplicateRepaired: 'Provider ID repair applied.',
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
				noModelsEditor: 'No models yet. The model menu on the panel stays empty until one is added.',
				noProviders: 'No providers yet. Add one below.',
				builtin: 'Built-in',
				custom: 'Custom',
				deleteConfirm: 'Delete this provider? Its saved credentials are removed too.',
				saving: 'Saving…',
				loading: 'Loading configuration…',
				loaded: 'Configuration is read-only in this deployment.',
				unavailable: 'The Host is not serving this plugin configuration, so the page cannot be edited.',
				loadFailed: 'Configuration could not be loaded.',
				saveRefused: 'The Host refused the change. Reload the page and try again.',
				secretFailed: 'The configuration was saved, but the credential write failed.',
				credentialSaveFailed: 'The configuration was saved, but these credentials could not be written. The editor stays open with the staged values; retry below.',
				credentialRefChanged: 'The provider row or its credential reference changed. Check the saved row before entering credentials again.',
				editorClosedByStructure: 'The provider structure changed, so the editor was closed and its staged input was discarded.',
				providerChanged: 'This provider changed or was removed. Close the editor and reopen the current row before saving.',
				repairChanged: 'The provider list changed. Review the current rows and choose again before applying the repair.',
				invalidRowsTitle: 'Invalid provider IDs',
				invalidRowsHint: 'Applying the repair deletes the invalid rows listed here and leaves their credentials in the credential center.',
				retryCredentialSave: 'Retry credential write',
				credentialCleanupFailed: 'The provider was removed, but these saved credentials could not be cleared. Deleting configuration and clearing credentials are not atomic; retry below, or clear them in the credential center.',
				credentialRetainedBadge: 'Retained',
				credentialToClearBadge: 'To clear',
				credentialCleanupRetained: 'These references were kept because another provider row still uses them (or they are owned by the credential center).',
				credentialCleanupDismiss: 'Dismiss',
				retryCredentialCleanup: 'Retry clearing credentials',
				credentialCleanupDone: 'Residual credentials cleared.',
				invalidName: 'Display name is required.',
				invalidBaseUrl: 'API address must start with http:// or https://.',
				invalidEndpoint: 'Endpoint must start with /.',
				invalidModelId: 'Every model needs an id.',
				globalSaved: 'Saved.',
				providerDraftUnsaved: 'Your latest provider changes are still unsaved.',
				credentialInputsUnsaved: 'The editor still has unsaved credential changes.',
				credentialSavedDraftUnsaved: 'Credentials saved. Your latest provider changes are still unsaved.',
				credChecksFailed: 'Credential status is unavailable right now.',
				tabTitle: 'Decision Playground',
				tabGuide: 'Compose state and questions, then run them against a provider.',
				runTitle: 'Run a decision',
				runHint: 'Pick a provider and model, then send the state and questions. Answers appear beside the form in a wide pane and below it in the sidebar.',
				provider: 'Provider',
				model: 'Model',
				noProvidersHint: 'No provider is configured yet. Add one in the plugin settings page.',
				noModels: 'No models in this catalog',
				readonlyHint: 'Configuration is read-only here, so model choices will not be remembered.',
				configUnavailable: 'The Host is not serving this plugin configuration.',
				run: 'Run',
				running: 'Running…',
				stateLabel: 'State',
				statePlaceholder: 'Describe the situation the provider should reason over.',
				questionsTitle: 'Questions',
				questionLabel: 'Question',
				addQuestion: '＋ Add question',
				removeQuestion: 'Remove question',
				questionId: 'Question id',
				questionIdPlaceholder: 'q1',
				typeNoul: 'Noul',
				typeChoice: 'Choice',
				typeScore: 'Score',
				instructions: 'Instructions',
				instructionsPlaceholder: 'Ask one question the provider should answer.',
				optionsTitle: 'Options',
				addOption: '＋ Add option',
				optionKey: 'Option',
				optionDescription: 'Description',
				removeOption: 'Remove option',
				levelsTitle: 'Levels',
				addLevel: '＋ Add level',
				levelLabel: 'Level',
				removeLevel: 'Remove level',
				resultsTitle: 'Result',
				resultsEmpty: 'Run to see the answers here.',
				resultsPending: 'Waiting for the provider…',
				selected: 'Selected',
				probability: 'Probability',
				scoreLabel: 'Score',
				confidence: 'Confidence',
				usage: 'Usage',
				latency: 'Latency',
				attempts: 'Attempts',
				status: 'Status',
				noAnswer: 'No answer was returned for this question.',
				errBadRequest: 'The request was refused. Check the question fields and try again.',
				errBadConfig: 'The provider configuration is incomplete. Check the endpoint and model in the plugin settings.',
				errCredentialMissing: 'The API key for this provider is not set. Add it in the plugin settings.',
				errInvalidCredential: 'The provider rejected the credential. Check the API key.',
				errRateLimited: 'The provider is rate-limiting requests. Wait a moment and try again.',
				errTimeout: 'The provider did not answer before the timeout.',
				errCancelled: 'The run was cancelled.',
				errNetwork: 'The request could not reach the provider.',
				errBadResponse: 'The provider returned a response this plugin cannot read.',
				errProviderError: 'The provider reported a failure.',
				errUnknown: 'The request failed. See the technical code for details.',
				errBridge: 'The panel cannot reach the Host. Reload the page and try again.',
				invalidQuestionId: 'Every question id must match [A-Za-z0-9_.-] and every id must be unique.',
				duplicateOption: 'Option keys must be unique within a question.',
				missingInstructions: 'Every question needs instructions.',
				missingOptions: 'A choice question needs at least one option.',
				missingLevels: 'A score question needs at least one level.',
				tooFewLevels: 'A score question needs at least two levels.'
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
				modelsHintEmpty: '此提供商还没有配置模型。',
				agentEnabled: '允许 Agent 调用',
				agentGrantReset: '更改模型 ID 会清除 Agent 调用授权。',
				agentModelsLegend: 'Agent 可调用的模型',
				agentModelsEmpty: '还没有已保存的模型。先在上方保存提供商和模型。',
				agentConflictHint: '重复或无效的模型 ID 不能开放；这些行已有授权仍可关闭。',
				agentConflictRefused: '重复或无效的模型不能开放，请先调整模型 ID。',
				agentDraftChanged: '已保存的提供商或模型授权已变化，请检查当前设置后再保存。',
				agentSaved: 'Agent 调用设置已保存。',
				agentEffectiveOn: 'Agent 调用当前已开启。控件显示尚未保存的设置。',
				agentEffectiveOff: 'Agent 调用当前已关闭。控件显示尚未保存的设置。',
				agentEffectiveGranted: '此模型已保存为授权。',
				agentEffectiveNotGranted: '此模型尚未授权。',
				agentOffHint: '关闭后保留下方勾选，但 Agent 无法发现或调用这些模型。',
				duplicateModelId: '同一提供商内，每个模型必须使用不同的 ID。',
				invalidId: 'Provider ID 需以小写字母开头，且只能包含小写字母、数字、点、短横线和下划线。',
				duplicateId: '已有其他提供商使用这个 ID。',
				duplicateRowsTitle: '提供商 ID 重复',
				duplicateRowsHint: '运行时只使用每个 ID 的首行。请为每组选择一个要保留的行；标记为删除的行会在点击「应用修复」时一次性移除，且只清除这些行自有的凭据。',
				duplicateRowsIdentical: '以下重复行内容完全相同，无法仅凭摘要区分。',
				repairShadowedAgentGrants: '应用修复会清除本行原有的 Agent 授权勾选。需要授权时，请到「允许 Agent 调用」区重新勾选模型并保存。',
				repairShadowedDelete: '删除此行会留下带有旧 Agent 授权勾选的后续行。请在上方的提供商 ID 修复区选择要保留的行。',
				dedupeKeep: '保留这一行',
				dedupeDelete: '将被删除',
				dedupeUndecided: '请选择一行保留',
				dedupeApply: '应用修复',
				dedupeUndo: '重置保留选择',
				duplicateUnresolved: '请先在每个重复分组里选择一行保留，再应用修复。',
				duplicateRepaired: '已完成提供商 ID 修复。',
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
				noModelsEditor: '还没有模型。添加之前，主面板的模型菜单是空的。',
				noProviders: '还没有提供商。在下方添加一个。',
				builtin: '内置',
				custom: '自定义',
				deleteConfirm: '删除这个提供商？它保存的凭据也会一并清除。',
				saving: '正在保存…',
				loading: '正在读取配置…',
				loaded: '当前部署下这份配置只读。',
				unavailable: 'Host 没有提供这个插件的配置，页面无法编辑。',
				loadFailed: '配置读取失败。',
				saveRefused: 'Host 拒绝了这次修改。刷新页面后重试。',
				secretFailed: '配置已保存，但凭据写入失败。',
				credentialSaveFailed: '配置已保存，但以下凭据无法写入。编辑面板已保留暂存的输入值；请在下方重试写入。',
				credentialRefChanged: '已保存的提供商行或凭据引用已变化。请先确认该行，再重新输入凭据。',
				editorClosedByStructure: '提供商结构已变化，编辑已关闭，暂存的输入值已丢弃。',
				providerChanged: '这行提供商已更改或删除。请关闭编辑面板，重新打开当前行后再保存。',
				repairChanged: '提供商列表已变化。请检查当前列表并重新选择，再应用修复。',
				invalidRowsTitle: '无效的提供商 ID',
				invalidRowsHint: '应用修复会删除下列无效行，其凭据保留在凭据中心。',
				retryCredentialSave: '重试凭据写入',
				credentialCleanupFailed: '提供商配置已删除，但以下已保存凭据未能清除。配置删除与凭据清除非原子；可在下方重试清除，或到凭据中心手动清除。',
				credentialRetainedBadge: '保留',
				credentialToClearBadge: '待清除',
				credentialCleanupRetained: '以下引用仍被其他提供商行使用（或属于凭据中心），已保留，不会删除。',
				credentialCleanupDismiss: '知道了',
				retryCredentialCleanup: '重试清除',
				credentialCleanupDone: '残留凭据已清除。',
				invalidName: '显示名称不能为空。',
				invalidBaseUrl: 'API 地址必须以 http:// 或 https:// 开头。',
				invalidEndpoint: '端点路径必须以 / 开头。',
				invalidModelId: '每个模型都要有 id。',
				globalSaved: '已保存。',
				providerDraftUnsaved: '提供商草稿中的最新改动尚未保存。',
				credentialInputsUnsaved: '编辑面板中还有未保存的凭据改动。',
				credentialSavedDraftUnsaved: '凭据已保存。提供商草稿中的最新改动尚未保存。',
				credChecksFailed: '暂时读不到凭据状态。',
				tabTitle: '决策台',
				tabGuide: '把状态与问题交给提供商，按题型取回结构化答案。',
				runTitle: '发起一次决策',
				runHint: '选择提供商与模型，填入状态和问题。宽面板里答案显示在表单右侧，右侧栏窄栏里显示在下方。',
				provider: 'Provider',
				model: '模型',
				noProvidersHint: '还没有配置提供商。请到插件设置页添加。',
				noModels: '这个模型目录是空的',
				readonlyHint: '当前部署下这份配置只读，选中的模型不会被记住。',
				configUnavailable: 'Host 没有提供这个插件的配置。',
				run: '运行',
				running: '运行中…',
				stateLabel: 'State',
				statePlaceholder: '描述提供商需要判断的情境。',
				questionsTitle: '问题',
				questionLabel: '问题',
				addQuestion: '＋ 添加问题',
				removeQuestion: '删除问题',
				questionId: '问题 id',
				questionIdPlaceholder: 'q1',
				typeNoul: 'Noul',
				typeChoice: 'Choice',
				typeScore: 'Score',
				instructions: '问题说明',
				instructionsPlaceholder: '写下需要提供商回答的问题。',
				optionsTitle: '选项',
				addOption: '＋ 添加选项',
				optionKey: '选项 key',
				optionDescription: '说明',
				removeOption: '删除选项',
				levelsTitle: '档位',
				addLevel: '＋ 添加档位',
				levelLabel: '档位说明',
				removeLevel: '删除档位',
				resultsTitle: '结果',
				resultsEmpty: '运行后在这里显示答案。',
				resultsPending: '等待提供商返回…',
				selected: '选中',
				probability: '概率',
				scoreLabel: '分值',
				confidence: '置信度',
				usage: '用量',
				latency: '耗时',
				attempts: '尝试次数',
				status: '状态码',
				noAnswer: '这道题没有返回答案。',
				errBadRequest: '请求被拒绝。检查问题字段后重试。',
				errBadConfig: '提供商配置不完整。到插件设置页检查端点和模型。',
				errCredentialMissing: '这家提供商的 API 密钥还没有设置。到插件设置页添加。',
				errInvalidCredential: '提供商拒绝了凭据。检查 API 密钥。',
				errRateLimited: '提供商正在限流。稍等片刻再试。',
				errTimeout: '提供商在超时前没有返回。',
				errCancelled: '本次运行已取消。',
				errNetwork: '请求没能到达提供商。',
				errBadResponse: '提供商返回了本插件读不懂的响应。',
				errProviderError: '提供商报告了失败。',
				errUnknown: '请求失败。可查看技术错误码。',
				errBridge: '面板连不上 Host。刷新页面后重试。',
				invalidQuestionId: '每个问题 id 都需匹配 [A-Za-z0-9_.-]，且不能重复。',
				duplicateOption: '同一道题里的选项 key 不能重复。',
				missingInstructions: '每道题都要写问题说明。',
				missingOptions: 'choice 题至少要有一个选项。',
				missingLevels: 'score 题至少要有一个档位。',
				tooFewLevels: 'score 题至少要有两个档位。'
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
.dp-dot-env { background: var(--dsw-alias-state-warn-primary, var(--dsw-alias-state-warning-primary)); }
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
.dp-model-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.dp-model-row > .dp-input { flex: 1 1 120px; min-width: 0; }
.dp-model-row > .dp-btn { flex: none; margin-inline-start: auto; }
.dp-help { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.45; }
/* Independent Agent access section */
.dp-agent-card { display: flex; flex-direction: column; min-width: 0; }
.dp-agent-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 14px 8px; min-width: 0; }
.dp-agent-switch-title { font-weight: 500; overflow-wrap: anywhere; cursor: pointer; }
.dp-agent-switch { appearance: none; -webkit-appearance: none; flex: none; width: 34px; height: 20px; margin: 0; border-radius: 999px; background: var(--dsw-alias-border-l2); position: relative; cursor: pointer; transition: background .15s ease; }
.dp-agent-switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-on-color, var(--dsw-alias-bg-base, #fff)); box-shadow: 0 1px 2px rgba(0, 0, 0, .18); transition: transform .15s ease; }
.dp-agent-switch:checked { background: var(--dsw-alias-button-primary-fill); }
.dp-agent-switch:checked::after { transform: translateX(14px); }
.dp-agent-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dp-agent-switch:disabled { opacity: .55; cursor: default; }
.dp-agent-off-hint { padding: 0 14px 10px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.dp-agent-fieldset { min-width: 0; margin: 0 14px; padding: 0; border: 0; }
.dp-agent-legend { padding: 0 0 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dp-agent-scroll { max-height: 260px; overflow-y: auto; overflow-x: hidden; border-radius: 8px; min-width: 0; }
.dp-agent-scroll:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dp-agent-empty { padding: 10px 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
.dp-agent-group { padding: 8px 2px; min-width: 0; }
.dp-agent-group + .dp-agent-group { border-top: 1px solid var(--dsw-alias-border-l2); }
.dp-agent-provider { padding: 0 4px 4px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dp-agent-row { display: flex; align-items: flex-start; gap: 8px; padding: 5px 4px; border-radius: 8px; cursor: pointer; min-width: 0; }
.dp-agent-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dp-agent-row-disabled { cursor: default; }
.dp-agent-row-disabled:hover { background: transparent; }
.dp-agent-row-disabled .dp-agent-text { opacity: .68; }
.dp-agent-check { flex: none; width: 14px; height: 14px; margin: 2px 0 0; accent-color: var(--dsw-alias-button-primary-fill); cursor: pointer; }
.dp-agent-check:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dp-agent-check:disabled { cursor: default; }
.dp-agent-text { display: flex; flex-direction: column; gap: 1px; flex: 1 1 auto; min-width: 0; }
.dp-agent-model { color: var(--dsw-alias-label-primary); line-height: 1.4; overflow-wrap: anywhere; }
.dp-agent-meta { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; }
.dp-agent-footer { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 14px 12px; border-top: 1px solid var(--dsw-alias-border-l2); min-width: 0; }
.dp-agent-footer #dp-agent-feedback { flex: 1 1 160px; min-width: 0; }
@media (max-width: 520px) {
  .dp-agent-head { align-items: flex-start; }
  .dp-agent-scroll { max-height: 220px; }
}
@media (prefers-reduced-motion: reduce) {
  .dp-agent-switch, .dp-agent-switch::after { transition: none; }
}
.dp-create { border-top: 1px solid var(--dsw-alias-border-l2); }
.dp-create-title { font-weight: 600; }
.dp-footer { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.dp-error { color: var(--dsw-alias-state-error-primary); font-size: 12px; overflow-wrap: anywhere; }
.dp-residual-refs { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0; }
.dp-residual-refs code { font-size: 11px; }
.dp-dup { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; margin-bottom: 8px; border: 1px solid var(--dsw-alias-state-warn-primary, var(--dsw-alias-state-warning-primary)); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.dp-dup-title { font-weight: 600; color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-state-warning-primary)); }
.dp-dup-group { display: flex; flex-direction: column; gap: 4px; }
.dp-dup-id { font-family: var(--dsw-alias-font-mono, monospace); font-size: 12px; overflow-wrap: anywhere; }
.dp-dup-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dp-dup-row-kept { background: var(--dsw-alias-bg-layer-1); border-radius: 8px; padding: 4px 6px; }
.dp-dup-radio { flex: none; margin: 0; }
.dp-dup-mark { color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
.dp-dup-actions { display: flex; gap: 8px; flex-wrap: wrap; padding-top: 2px; }
.dp-dup-summary { flex: 1 1 180px; min-width: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
.dp-ok { color: var(--dsw-alias-state-success-primary); font-size: 12px; }
.dp-empty { padding: 14px; color: var(--dsw-alias-label-secondary); }
.dp-add { display: flex; flex-direction: column; gap: 10px; }
.dp-chooser { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-settings-card-fill); }
.dp-preset-row { display: flex; flex-wrap: wrap; gap: 8px; }
.dp-preset-row + .dp-preset-row { border-top: 1px solid var(--dsw-alias-border-l2); padding-top: 8px; }
.dp-preset { text-align: left; }
@media (max-width: 520px) {
  .dp-row { flex-wrap: wrap; }
  .dp-actions { width: 100%; justify-content: flex-end; }
}

/* ---- M4: right-sidebar decision panel ---------------------------------- */
.dp-play { container-type: inline-size; container-name: dp-play; box-sizing: border-box; display: flex; flex-direction: column; gap: 12px; min-width: 0; min-height: 0; padding: 12px 14px 18px; color: var(--dsw-alias-label-primary); font-size: 13px; overflow: auto; }
.dp-play-head { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.dp-play-title { font-size: 15px; font-weight: 600; }
.dp-play-hint { color: var(--dsw-alias-label-secondary); line-height: 1.55; overflow-wrap: anywhere; }
.dp-play-toolbar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; padding: 12px 14px; }
.dp-play-toolbar .dp-field { flex: 1 1 150px; }
.dp-play-toolbar .dp-btn-primary { flex: 0 0 auto; min-height: 32px; padding: 6px 16px; }
.dp-play-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; align-items: start; min-width: 0; }
.dp-play-main, .dp-play-aside { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.dp-play-aside { min-width: 0; }
/* R5 layout: the panel is the single scrollport, so every block inside it keeps
   its natural height. The default flex-shrink:1 on the flex-column children used
   to compress the toolbar's Provider/模型 row once enough question cards
   overflowed the pane, and the .dp-card overflow:hidden then clipped the
   selects. Columns never squeeze rows; the pane scrolls instead. */
.dp-play > * { flex: 0 0 auto; }
.dp-play-main > *, .dp-play-aside > *, .dp-section > * { flex: 0 0 auto; }
.dp-play-toolbar, .dp-play-card { overflow: visible; }
@container dp-play (min-width: 720px) {
  .dp-play-grid { grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); }
  .dp-play-aside { position: sticky; top: 8px; }
}
.dp-textarea { box-sizing: border-box; width: 100%; min-height: 78px; padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; line-height: 1.5; resize: vertical; }
.dp-textarea:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dp-play-card { padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dp-play-card > .dp-section-label { padding: 0; }
.dp-q-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dp-q-head .dp-input { flex: 1 1 auto; }
.dp-q-index { color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
.dp-seg { display: inline-flex; width: max-content; max-width: 100%; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; overflow: hidden; }
.dp-seg-btn { font: inherit; font-size: 12px; padding: 4px 10px; border: 0; border-right: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; white-space: nowrap; }
.dp-seg-btn:last-child { border-right: 0; }
.dp-seg-btn[aria-pressed="true"] { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-on-color); }
.dp-seg-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.dp-opt-row { display: grid; grid-template-columns: minmax(80px, 0.8fr) minmax(110px, 1.2fr) auto; gap: 6px; align-items: center; min-width: 0; }
.dp-opt-row .dp-input { min-width: 0; }
.dp-opt-row .dp-btn { justify-self: end; }
.dp-level-row { grid-template-columns: minmax(0, 1fr) auto; }
.dp-row-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.dp-q-rows { display: flex; flex-direction: column; gap: 6px; }
.dp-run-meta { display: flex; flex-wrap: wrap; gap: 6px; }
.dp-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 2px 7px; border-radius: 999px; background: var(--dsw-alias-bg-multi-select); color: var(--dsw-alias-label-secondary); font-size: 11px; overflow-wrap: anywhere; }
.dp-chip-strong { background: var(--dsw-alias-button-primary-dimmed); color: var(--dsw-alias-brand-text); }
.dp-answer { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); min-width: 0; }
.dp-answer + .dp-answer { margin-top: 0; }
.dp-answer-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.dp-answer-id { font-weight: 600; overflow-wrap: anywhere; }
.dp-answer-instructions { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
.dp-answer-value { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
.dp-bar { position: relative; height: 24px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; min-width: 0; }
.dp-bar-fill { position: absolute; inset: 0 auto 0 0; background: var(--dsw-alias-button-primary-dimmed); }
.dp-bar-label { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 8px; height: 100%; padding: 0 8px; font-size: 12px; }
.dp-bar-label > span { min-width: 0; overflow-wrap: anywhere; }
.dp-bar-value { font-variant-numeric: tabular-nums; white-space: nowrap; }
.dp-bar-note { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.dp-results-empty { padding: 14px; color: var(--dsw-alias-label-secondary); }
.dp-results-error { padding: 12px; display: flex; flex-direction: column; gap: 6px; }
.dp-play .dp-error { line-height: 1.5; }
@container dp-play (max-width: 520px) {
  .dp-opt-row { grid-template-columns: minmax(0, 1fr) auto; }
  .dp-opt-row .dp-opt-desc { grid-column: 1 / -1; grid-row: 2; }
  .dp-play-toolbar .dp-field { flex-basis: 100%; }
  .dp-play-toolbar .dp-btn-primary { width: 100%; }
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

		/** SHA-256 round constants (FIPS 180-4); the browser half has no node:crypto. */
		const SHA256_K = new Uint32Array([
			0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
			0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
			0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
			0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
			0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
			0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
			0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
			0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
		]);

		/**
		 * SHA-256 of one string as lowercase hex.
		 *
		 * The reference tail normalizes `-`, `.` and `_` to `_`, so two distinct
		 * provider ids can share a tail. The Host appends the first six hex digits
		 * of `sha256(id)`; this is the byte-identical browser implementation (the
		 * client loader exposes no synchronous package-relative module, so it is
		 * duplicated and pinned by the R3 equivalence matrix).
		 * @param {string} text - UTF-8 text to hash.
		 * @returns {string} 64 lowercase hexadecimal digits.
		 */
		function sha256Hex(text) {
			const input = new TextEncoder().encode(String(text));
			const blocks = Math.ceil((input.length + 9) / 64);
			const padded = new Uint8Array(blocks * 64);
			padded.set(input);
			padded[input.length] = 0x80;
			const view = new DataView(padded.buffer);
			const bitLength = input.length * 8;
			view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000), false);
			view.setUint32(padded.length - 4, bitLength >>> 0, false);
			const hash = new Uint32Array([
				0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
			]);
			const w = new Uint32Array(64);
			const rotr = (value, bits) => (value >>> bits) | (value << (32 - bits));
			for (let offset = 0; offset < padded.length; offset += 64) {
				for (let index = 0; index < 16; index += 1) w[index] = view.getUint32(offset + index * 4, false);
				for (let index = 16; index < 64; index += 1) {
					const s0 = rotr(w[index - 15], 7) ^ rotr(w[index - 15], 18) ^ (w[index - 15] >>> 3);
					const s1 = rotr(w[index - 2], 17) ^ rotr(w[index - 2], 19) ^ (w[index - 2] >>> 10);
					w[index] = (w[index - 16] + s0 + w[index - 7] + s1) >>> 0;
				}
				let a = hash[0];
				let b = hash[1];
				let c = hash[2];
				let d = hash[3];
				let e = hash[4];
				let f = hash[5];
				let g = hash[6];
				let hh = hash[7];
				for (let index = 0; index < 64; index += 1) {
					const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
					const ch = (e & f) ^ (~e & g);
					const temp1 = (hh + S1 + ch + SHA256_K[index] + w[index]) >>> 0;
					const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
					const maj = (a & b) ^ (a & c) ^ (b & c);
					const temp2 = (S0 + maj) >>> 0;
					hh = g;
					g = f;
					f = e;
					e = (d + temp1) >>> 0;
					d = c;
					c = b;
					b = a;
					a = (temp1 + temp2) >>> 0;
				}
				hash[0] = (hash[0] + a) >>> 0;
				hash[1] = (hash[1] + b) >>> 0;
				hash[2] = (hash[2] + c) >>> 0;
				hash[3] = (hash[3] + d) >>> 0;
				hash[4] = (hash[4] + e) >>> 0;
				hash[5] = (hash[5] + f) >>> 0;
				hash[6] = (hash[6] + g) >>> 0;
				hash[7] = (hash[7] + hh) >>> 0;
			}
			return Array.from(hash, (value) => value.toString(16).padStart(8, '0')).join('');
		}

		/**
		 * Deterministic short hash suffix of one provider id.
		 * @param {string|undefined} id - provider id as stored.
		 * @returns {string} the first six hex digits of `sha256(id)`.
		 */
		function credentialHash6(id) {
			return sha256Hex(id === undefined || id === null ? '' : id).slice(0, 6);
		}

		/**
		 * Uppercase the id into the reference tail (same rule as the Host).
		 * @param {string|undefined} id - provider id.
		 * @returns {string} `[A-Z0-9_]` only.
		 */
		function refSegment(id) {
			return String(id === undefined || id === null ? '' : id).toUpperCase().replace(/[^A-Z0-9]/g, '_') || 'PROVIDER';
		}

		/**
		 * Build the reference one provider's API key is stored under.
		 * @param {string} id - provider id.
		 * @returns {string} `DECISION_PLAYGROUND_<ID>_<HASH6>_API_KEY`.
		 */
		function apiKeyRef(id) {
			return 'DECISION_PLAYGROUND_' + refSegment(id) + '_' + credentialHash6(id) + '_API_KEY';
		}

		/**
		 * Build the reference one provider's account id is stored under.
		 * @param {string} id - provider id; Clef when omitted.
		 * @returns {string} `DECISION_PLAYGROUND_<ID>_<HASH6>_ACCOUNT_ID`.
		 */
		function accountIdRef(id) {
			const source = id === undefined ? 'clef' : id;
			return 'DECISION_PLAYGROUND_' + refSegment(source) + '_' + credentialHash6(source) + '_ACCOUNT_ID';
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
			const builtin = typeof spec.kind === 'string' && Object.hasOwn(BUILTIN_CREDENTIAL_REFS, spec.kind)
				? BUILTIN_CREDENTIAL_REFS[spec.kind]
				: undefined;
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
			let base = String(name === undefined || name === null ? '' : name)
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/^-+|-+$/g, '')
				.slice(0, 40) || 'provider';
			if (!/^[a-z]/.test(base)) base = ('p-' + base).slice(0, 40);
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
				endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}',
				models: [
					{ label: 'clef', id: 'clef' },
					{ label: 'clef-flash', id: 'clef-flash' },
					{ label: 'clef-omni', id: 'clef-omni' }
				]
			}
		];

		/**
		 * Resolve the references a provider reads and writes. This is the client
		 * half of the one Host-owned rule (`providerCredentialRefsFor`):
		 *
		 *  1. The native built-in row reuses its existing credential-center names.
		 *  2. Every other row — including a second provider of the same kind —
		 *     keeps a conforming, non-shared persisted reference when one exists
		 *     (pre-hash rows and hand-picked aliases keep working, no migration).
		 *  3. Otherwise it derives references from its id, including the
		 *     deterministic hash suffix that keeps sanitized collisions apart.
		 *
		 * The same rule is duplicated in `index.js`; the R3 probe asserts both
		 * halves return byte-identical names for one matrix.
		 * @param {object} spec - stored provider or draft.
		 * @returns {{credentialRef: string|undefined, extraCredentialRef: string|undefined}} refs.
		 */
		function credentialRefsOf(spec) {
			const builtin = typeof spec.kind === 'string' && Object.hasOwn(BUILTIN_CREDENTIAL_REFS, spec.kind)
				? BUILTIN_CREDENTIAL_REFS[spec.kind]
				: undefined;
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
		 * Collect every credential reference the given provider list still reads.
		 * Used before a retry clears residual references: a reference that a row
		 * (for example a newly added row reusing the same id) reads now belongs to
		 * that row and must not be unset.
		 * @param {object[]} providers - current provider rows.
		 * @returns {Set<string>} valid references in use.
		 */
		function credentialRefsInUse(providers) {
			const used = new Set();
			for (const entry of Array.isArray(providers) ? providers : []) {
				if (entry === null || typeof entry !== 'object') continue;
				const refs = credentialRefsOf(entry);
				if (isCredentialRef(refs.credentialRef)) used.add(refs.credentialRef);
				if (isCredentialRef(refs.extraCredentialRef)) used.add(refs.extraCredentialRef);
			}
			return used;
		}

		/**
		 * Clone one provider spec so the panel edits a draft, not the stored value.
		 * Agent grants live only in the saved configuration; the editor draft records
		 * lineage for existing rows so a save can preserve a still-current grant, and
		 * clear it when that row's model ID changes. An optional lineage marker is
		 * stripped everywhere a draft is validated, compared or persisted.
		 * @param {object} spec - stored provider.
		 * @param {boolean} includeLineage - attach saved-row lineage to model clones.
		 * @returns {object} a detached draft.
		 */
		function draftOf(spec, includeLineage = false) {
			return {
				id: spec.id,
				kind: spec.kind,
				displayName: spec.displayName,
				baseUrl: spec.baseUrl,
				endpoint: spec.endpoint,
				authHeader: typeof spec.authHeader === 'string' ? spec.authHeader : undefined,
				retryPolicy: spec.retryPolicy === undefined ? 'default' : spec.retryPolicy,
				credentialRef: spec.credentialRef,
				extraCredentialRef: spec.extraCredentialRef,
				models: Array.isArray(spec.models) ? spec.models.map((entry, index) => ({
					label: entry.label, id: entry.id,
					...(includeLineage ? { dpRow: {}, dpSource: { index, id: entry.id } } : {})
				})) : [],
				isNew: false
			};
		}

		/**
		 * Keep the first row of each provider id (matching the Host's `dedupeProviders`)
		 * for selectors that should not render duplicate options or keys.
		 * @param {object[]} providers - stored provider rows.
		 * @returns {object[]} deduplicated provider rows.
		 */
		function dedupeProvidersById(providers) {
			const seen = new Set();
			const kept = [];
			for (const spec of Array.isArray(providers) ? providers : []) {
				if (spec === null || typeof spec !== 'object' || typeof spec.id !== 'string') continue;
				if (seen.has(spec.id)) continue;
				seen.add(spec.id);
				kept.push(spec);
			}
			return kept;
		}

		/**
		 * Collect the provider ids that appear more than once in the stored list,
		 * in first-appearance order. Mirrors `findDuplicateProviderIds` in
		 * `index.js`; the settings page reads the raw stored list (the runtime
		 * dedupes it), so this is how a hand-edited duplicate becomes visible
		 * and repairable instead of only a Host WARN log (R4 #5).
		 * @param {object[]} providers - stored provider rows.
		 * @returns {string[]} duplicated ids.
		 */
		function duplicateProviderIds(providers) {
			const seen = new Set();
			const duplicates = [];
			for (const spec of Array.isArray(providers) ? providers : []) {
				if (spec === null || typeof spec !== 'object' || typeof spec.id !== 'string') continue;
				if (!seen.has(spec.id)) {
					seen.add(spec.id);
					continue;
				}
				if (!duplicates.includes(spec.id)) duplicates.push(spec.id);
			}
			return duplicates;
		}

		/**
		 * Duplicate non-empty model IDs inside one provider, matching the Host's
		 * `findDuplicateModelIds` (trimmed, empty IDs ignored).
		 * @param {object[]} models - model catalog entries.
		 * @returns {Set<string>} the duplicated IDs.
		 */
		function duplicateModelIdsOf(models) {
			const seen = new Set();
			const duplicates = new Set();
			for (const entry of Array.isArray(models) ? models : []) {
				const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
				if (id === '') continue;
				if (seen.has(id)) duplicates.add(id);
				else seen.add(id);
			}
			return duplicates;
		}

		/**
		 * Flatten the saved provider catalog into the rows shown by the independent
		 * Agent access section. Rows carry a stable key for the draft, the copy the
		 * list shows, and whether enabling that row is refused (duplicate provider or
		 * model IDs, or an empty model ID). An existing saved grant on a conflict row
		 * is still rendered so it can be revoked.
		 * @param {object[]} providers - saved provider rows.
		 * @returns {object[]} flattened model rows.
		 */
		function agentRowsOf(providers) {
			const rows = [];
			const duplicateProviders = duplicateProviderIds(providers);
			const firstProviderIndex = new Map();
			(Array.isArray(providers) ? providers : []).forEach((provider, providerIndex) => {
				if (provider === null || typeof provider !== 'object') return;
				const providerId = typeof provider.id === 'string' ? provider.id : '';
				if (!firstProviderIndex.has(providerId)) firstProviderIndex.set(providerId, providerIndex);
				const shadowed = providerId !== '' && firstProviderIndex.get(providerId) !== providerIndex;
				const providerConflict = shadowed || duplicateProviders.includes(providerId) || !isProviderId(providerId);
				const providerName = typeof provider.displayName === 'string' && provider.displayName.trim() !== ''
					? provider.displayName.trim() : providerId;
				const models = Array.isArray(provider.models) ? provider.models : [];
				const duplicateModels = duplicateModelIdsOf(models);
				models.forEach((model, modelIndex) => {
					if (model === null || typeof model !== 'object') return;
					const modelId = typeof model.id === 'string' ? model.id.trim() : '';
					const modelLabel = typeof model.label === 'string' && model.label.trim() !== ''
						? model.label.trim() : (modelId !== '' ? modelId : providerName);
					rows.push({
						key: providerIndex + ':' + modelIndex,
						providerIndex, modelIndex,
						providerName: providerName !== '' ? providerName : providerId,
						modelLabel,
						meta: (providerName !== '' ? providerName : providerId) + ' · ' + providerId + '/' + modelId,
						checked: model.agentEnabled === true,
						conflict: providerConflict || modelId === '' || duplicateModels.has(modelId)
					});
				});
			});
			return rows;
		}

		/**
		 * The switch has no saved value when the configuration predates it: legacy
		 * grants keep working and show the switch as on, while no checks means the
		 * section opens off. An explicit `false` always wins over saved grants.
		 * @param {object|undefined} value - saved configuration value.
		 * @param {object[]} rows - flattened saved model rows.
		 * @returns {boolean} the saved switch state shown to the user.
		 */
		function savedAgentSwitchOn(value, rows) {
			if (value?.agentCallsEnabled === true) return true;
			if (value?.agentCallsEnabled === false) return false;
			return rows.some((row) => row.checked);
		}

		/**
		 * Fingerprint the parts of the saved configuration an Agent-access draft
		 * depends on. Provider metadata, defaults, timeout and credentials are left
		 * out: a concurrent write to those is preserved by merging onto the current
		 * snapshot, while changed model rows or grants expire a stale draft.
		 * @param {object|undefined} value - saved configuration value.
		 * @param {object[]} providers - saved providers.
		 * @returns {string} deterministic fingerprint.
		 */
		function agentSnapshotFingerprint(value, providers) {
			const flag = value?.agentCallsEnabled === true ? true : value?.agentCallsEnabled === false ? false : 'missing';
			return JSON.stringify({
				agentCallsEnabled: flag,
				providers: (Array.isArray(providers) ? providers : []).map((provider) => ({
					id: provider?.id,
					models: Array.isArray(provider?.models) ? provider.models.map((model) => ({
						id: model?.id,
						label: model?.label,
						agentEnabled: model?.agentEnabled === true
					})) : []
				}))
			});
		}

		/**
		 * One-line content summary of a stored provider row for the repair view.
		 * @param {object} spec - provider row.
		 * @returns {string} display name, target URL, model summary and credential references.
		 */
		function providerSummary(spec) {
			const name = typeof spec.displayName === 'string' && spec.displayName.trim() !== '' ? spec.displayName : spec.id;
			const baseUrl = typeof spec.baseUrl === 'string' ? spec.baseUrl : '';
			const endpoint = typeof spec.endpoint === 'string' ? spec.endpoint : '';
			const target = baseUrl !== '' ? baseUrl + endpoint : endpoint;
			const models = Array.isArray(spec.models) ? spec.models : [];
			const modelItems = models.map((entry) => {
				const id = typeof entry?.id === 'string' ? entry.id : '';
				const label = typeof entry?.label === 'string' ? entry.label : '';
				if (label === '' || label === id) return id;
				return `${label} (${id})`;
			});
			const modelText = models.length === 0
				? '0 model(s)'
				: `${models.length} model(s) [${modelItems.join(', ')}]`;
			const refs = credentialRefsOf(spec);
			const refParts = [refs.credentialRef, refs.extraCredentialRef].filter((ref) => ref !== undefined);
			const ref = refParts.length === 0 ? '' : ' · ' + refParts.join(', ');
			return `${name} · ${target} · ${modelText}${ref}`;
		}

		function providerSummaryExtras(spec) {
			const models = Array.isArray(spec.models) ? spec.models : [];
			return {
				displayName: spec.displayName === undefined ? '(unset)' : String(spec.displayName),
				kind: typeof spec.kind === 'string' ? spec.kind : '',
				baseUrl: typeof spec.baseUrl === 'string' ? spec.baseUrl : '',
				endpoint: typeof spec.endpoint === 'string' ? spec.endpoint : '',
				retryPolicy: spec.retryPolicy === undefined ? 'default' : String(spec.retryPolicy),
				authHeader: typeof spec.authHeader === 'string' ? spec.authHeader : '',
				rawCredentialRef: spec.credentialRef === undefined ? '' : String(spec.credentialRef),
				rawExtraCredentialRef: spec.extraCredentialRef === undefined ? '' : String(spec.extraCredentialRef),
				models: JSON.stringify(models.map((entry) => ({
					id: typeof entry?.id === 'string' ? entry.id : '',
					label: typeof entry?.label === 'string' ? entry.label : '',
					agentEnabled: entry?.agentEnabled === true
				}))),
				agentEnabled: Array.isArray(spec.models) && spec.models.some((model) => model?.agentEnabled === true) ? 'true' : 'false'
			};
		}

		function describeDuplicateGroup(groupRows) {
			const entries = groupRows.map(({ provider, index }) => ({
				index,
				summary: providerSummary(provider),
				extras: providerSummaryExtras(provider),
				rawDisplayName: provider?.displayName
			}));
			const extraFields = ['displayName', 'kind', 'baseUrl', 'endpoint', 'retryPolicy', 'authHeader', 'rawCredentialRef', 'rawExtraCredentialRef', 'models', 'agentEnabled'];
			const summaryCounts = new Map();
			for (const entry of entries) summaryCounts.set(entry.summary, (summaryCounts.get(entry.summary) ?? 0) + 1);
			const byIndex = new Map();
			let hasIdentical = false;
			for (const entry of entries) {
				let text = entry.summary;
				if (summaryCounts.get(entry.summary) > 1) {
					const peers = entries.filter((other) => other.summary === entry.summary);
					const diffs = extraFields
						.filter((field) => peers.some((other) => other.extras[field] !== entry.extras[field]))
						.map((field) => `${field}=${entry.extras[field] === '' ? '(empty)' : entry.extras[field]}`);
					if (diffs.length > 0) text += ' · ' + diffs.join(' · ');
					if (peers.some((other) => other.index !== entry.index && other.rawDisplayName === entry.rawDisplayName
						&& extraFields.every((field) => other.extras[field] === entry.extras[field]))) hasIdentical = true;
				}
				byIndex.set(entry.index, text);
			}
			return { byIndex, hasIdentical };
		}

		/**
		 * Match an unchanged row across cloned or reordered configuration snapshots.
		 * Ambiguous rows cannot be safely edited; their owner is the repair view.
		 */
		// Connection and credential target of a row, excluding display fields,
		// model labels/order and Agent grant flags.
		function providerAnchor(spec) {
			return JSON.stringify({
				kind: spec?.kind,
				baseUrl: spec?.baseUrl,
				endpoint: spec?.endpoint,
				authHeader: typeof spec?.authHeader === 'string' ? spec.authHeader : undefined,
				retryPolicy: spec?.retryPolicy === undefined ? 'default' : spec.retryPolicy,
				credentialRef: spec?.credentialRef,
				extraCredentialRef: spec?.extraCredentialRef
			});
		}

		// Full stored-row key including grant distribution, so a different duplicate row
		// cannot alias the previous first row just because draftOf strips agentEnabled.
		function selectionRowKey(spec) {
			return JSON.stringify({
				row: draftOf(spec, false),
				grants: Array.isArray(spec?.models) ? spec.models.map((model) => model?.agentEnabled === true) : []
			});
		}

		/**
		 * Bounded Levenshtein distance (capped at 24) estimates the size of a display-name edit.
		 * Only band offsets j - i in [-cap-1, cap+1] are computed using two fixed Int32Arrays
		 * (no allocation proportional to name length). Levenshtein row minima never decrease,
		 * so once a whole row exceeds cap the capped result is already exact.
		 */
		function displayNameDistance(leftValue, rightValue) {
			const left = typeof leftValue === 'string' ? leftValue : '';
			const right = typeof rightValue === 'string' ? rightValue : '';
			if (left === right) return 0;
			const cap = 24;
			if (left.length === 0 || right.length === 0) return Math.min(cap, left.length + right.length);
			if (Math.abs(left.length - right.length) >= cap) return cap;
			const shift = cap + 1;
			const width = 2 * cap + 3;
			let prevRow = new Int32Array(width).fill(cap + 1);
			let curRow = new Int32Array(width).fill(cap + 1);
			for (let d = 0; d <= cap; d += 1) prevRow[d + shift] = d;
			for (let i = 1; i <= left.length; i += 1) {
				curRow.fill(cap + 1);
				if (i <= cap) curRow[-i + shift] = i;
				const jStart = Math.max(1, i - cap);
				const jEnd = Math.min(right.length, i + cap);
				let rowMin = cap + 1;
				for (let j = jStart; j <= jEnd; j += 1) {
					const index = j - i + shift;
					const cost = Math.min(curRow[index - 1] + 1, prevRow[index + 1] + 1, prevRow[index] + (left[i - 1] === right[j - 1] ? 0 : 1));
					curRow[index] = cost;
					if (cost < rowMin) rowMin = cost;
				}
				if (rowMin > cap) return cap;
				const swap = prevRow;
				prevRow = curRow;
				curRow = swap;
			}
			return Math.min(cap, prevRow[right.length - left.length + shift]);
		}

		function modelIdMultisetDiff(prevModels, nextModels) {
			const counts = new Map();
			for (const model of prevModels) {
				const id = model?.id;
				counts.set(id, (counts.get(id) ?? 0) + 1);
			}
			for (const model of nextModels) {
				const id = model?.id;
				counts.set(id, (counts.get(id) ?? 0) - 1);
			}
			let diff = 0;
			for (const value of counts.values()) diff += Math.abs(value);
			return diff;
		}

		/**
		 * Cost of treating nextRow as an in-place edit of prevRow in external snapshots.
		 * Unchanged content costs 0; connection-anchor changes are not paired externally
		 * (settings writes carry explicit lineage for those); catalog edits weigh more
		 * than labels/order/grant edits.
		 */
		function selectionPairCost(prevRow, nextRow) {
			if (selectionRowKey(prevRow) === selectionRowKey(nextRow)) return 0;
			if (providerAnchor(prevRow) !== providerAnchor(nextRow)) return Infinity;
			const prevModels = Array.isArray(prevRow?.models) ? prevRow.models : [];
			const nextModels = Array.isArray(nextRow?.models) ? nextRow.models : [];
			let cost = displayNameDistance(prevRow?.displayName, nextRow?.displayName);
			cost += 16 * modelIdMultisetDiff(prevModels, nextModels);
			const prevLabels = prevModels.map((model) => model?.id + ':' + model?.label).sort().join('\u0000');
			const nextLabels = nextModels.map((model) => model?.id + ':' + model?.label).sort().join('\u0000');
			if (prevLabels !== nextLabels) cost += 4;
			else if (JSON.stringify(prevModels.map((model) => model?.id)) !== JSON.stringify(nextModels.map((model) => model?.id))) cost += 2;
			if (JSON.stringify(prevModels.map((model) => model?.agentEnabled === true)) !== JSON.stringify(nextModels.map((model) => model?.agentEnabled === true))) cost += 1;
			return cost;
		}

		const SELECTION_UNMATCHED_EDIT_COST = 50;
		const SELECTION_EXACT_GROUP_LIMIT = 12;

		/**
		 * Deterministic occurrence-aware pairing for one provider-id group. Returns the
		 * set of previous raw indices (or -1 for unmatched) that the new effective row
		 * (first next row of the id) can descend from across minimum-edit-cost matches.
		 * Exact branch (n, m <= 12) minimizes total edit cost only and returns every
		 * predecessor tied in any optimal assignment; displacement never collapses a
		 * different-key tie into an apparent in-place edit. Leaving a next row unmatched
		 * costs 50 and leaving a prev row unused costs another 50, so replacing one pair
		 * by two unmatched has marginal cost 2 * 50 = 100 in both exact and greedy paths.
		 */
		function optimalEffectivePredecessors(prevRaw, nextRaw, id) {
			const prevGroup = [];
			const nextGroup = [];
			prevRaw.forEach((entry, index) => { if (entry !== null && typeof entry === 'object' && entry.id === id) prevGroup.push(index); });
			nextRaw.forEach((entry, index) => { if (entry !== null && typeof entry === 'object' && entry.id === id) nextGroup.push(index); });
			const n = prevGroup.length;
			const m = nextGroup.length;
			if (n === 0 || m === 0) return new Set([-1]);

			if (n > SELECTION_EXACT_GROUP_LIMIT || m > SELECTION_EXACT_GROUP_LIMIT) {
				// Large fan-out local greedy fallback: price nextGroup[0] against each prev row
				// independently (not a global occurrence assignment), comparing bestPair with
				// the pair-vs-two-unmatched marginal (100) instead of the single-side 50.
				const unmatchedMarginalCost = 2 * SELECTION_UNMATCHED_EDIT_COST;
				const pairCosts = prevGroup.map((pi) => ({ pi, pc: selectionPairCost(prevRaw[pi], nextRaw[nextGroup[0]]) }));
				let bestPair = Infinity;
				for (const { pc } of pairCosts) if (pc < bestPair) bestPair = pc;
				const preds = new Set();
				if (unmatchedMarginalCost <= bestPair) preds.add(-1);
				if (bestPair <= unmatchedMarginalCost) {
					for (const { pi, pc } of pairCosts) if (pc === bestPair) preds.add(pi);
				}
				return preds;
			}

			// Precompute raw edit costs into an m*n matrix; dp minimizes total edit cost only.
			const unmatchedCost = SELECTION_UNMATCHED_EDIT_COST;
			const costMatrix = Array.from({ length: m }, (_, j) => Array.from({ length: n }, (_, k) => selectionPairCost(prevRaw[prevGroup[k]], nextRaw[nextGroup[j]])));
			const unusedCosts = new Int32Array(1 << n);
			for (let mask = 0; mask < (1 << n); mask += 1) {
				let unused = 0;
				for (let k = 0; k < n; k += 1) if (!(mask & (1 << k))) unused += 1;
				unusedCosts[mask] = unused * unmatchedCost;
			}
			const memo = new Map();
			function dp(j, mask) {
				if (j === m) return unusedCosts[mask];
				const memoKey = mask * 16 + j;
				if (memo.has(memoKey)) return memo.get(memoKey);
				const rowCosts = costMatrix[j];
				let best = unmatchedCost + dp(j + 1, mask);
				for (let k = 0; k < n; k += 1) {
					if (mask & (1 << k)) continue;
					const cost = rowCosts[k];
					if (cost === Infinity) continue;
					const total = cost + dp(j + 1, mask | (1 << k));
					if (total < best) best = total;
				}
				memo.set(memoKey, best);
				return best;
			}
			const optimum = dp(0, 0);
			const preds = new Set();
			if (unmatchedCost + dp(1, 0) === optimum) preds.add(-1);
			for (let k = 0; k < n; k += 1) {
				const cost = costMatrix[0][k];
				if (cost !== Infinity && cost + dp(1, 1 << k) === optimum) preds.add(prevGroup[k]);
			}
			return preds;
		}

		function externalRowReplaced(prevRaw, nextRaw, id, prevEffectiveRawIndex, nextEffectiveRawIndex) {
			if (prevEffectiveRawIndex >= 0 && nextEffectiveRawIndex >= 0
				&& selectionRowKey(prevRaw[prevEffectiveRawIndex]) === selectionRowKey(nextRaw[nextEffectiveRawIndex])) return false;
			const preds = optimalEffectivePredecessors(prevRaw, nextRaw, id);
			if (preds.size === 1) return !preds.has(prevEffectiveRawIndex);
			// Ambiguous optimal predecessors only preserve lineage when every candidate
			// is a byte-identical row (including grants) and one of them is the previous
			// effective row; otherwise conservatively expire the manual choice.
			if (preds.has(-1) || !preds.has(prevEffectiveRawIndex)) return true;
			const keys = new Set([...preds].map((index) => selectionRowKey(prevRaw[index])));
			return keys.size !== 1;
		}

		// Order-independent structural key for JSON-like provider snapshots: schema-parsed
		// effective rows and storedProvider drafts can emit keys in different orders.
		function canonicalJson(value) {
			return JSON.stringify(value, (_key, field) => {
				if (field === null || typeof field !== 'object' || Array.isArray(field)) return field;
				return Object.fromEntries(Object.keys(field).sort().map((key) => [key, field[key]]));
			});
		}

		function providerIdentity(spec) {
			return JSON.stringify(draftOf(spec));
		}

		function indexOfProvider(providers, identity) {
			let found = -1;
			for (const [index, provider] of providers.entries()) {
				if (providerIdentity(provider) !== identity) continue;
				if (found !== -1) return -1;
				found = index;
			}
			return found;
		}

		function writableConfig(form) {
			const snapshot = form.getSnapshot();
			return snapshot?.status === 'ready' && snapshot.writable === true ? snapshot.value : undefined;
		}

		// Both UI surfaces receive the same form. Submit only one intent at a time so
		// ConfigForm publishes its result before the next intent reads or builds ops.
		const configWrites = new WeakMap();
		// Per-form pending explicit row lineage (nextProviders index -> previous raw index)
		// published by settings-panel providers writes for DecisionPanel's selection lifecycle.
		const settingsProviderLineage = new WeakMap();
		function queueConfigWrite(form, write) {
			const task = (configWrites.get(form) ?? Promise.resolve()).then(() => {
				const snapshot = form.getSnapshot();
				const value = snapshot?.status === 'ready' && snapshot.writable === true ? snapshot.value : undefined;
				return write(value, async (ops, providerLineage) => {
					let record;
					if (providerLineage !== undefined && Array.isArray(providerLineage.providers)) {
						const beforeList = Array.isArray(value?.providers) ? value.providers : [];
						const origin = Array.isArray(providerLineage.origin)
							? providerLineage.origin.slice()
							: providerLineage.providers.map((_, index) => index);
						record = {
							before: canonicalJson(beforeList),
							after: canonicalJson(providerLineage.providers),
							origin
						};
						settingsProviderLineage.set(form, record);
					}
					try {
						const accepted = await form.mutate(ops, snapshot.revision);
						// The queue serializes this layer's own writes, so an accepted mutate is the
						// latest generation and its settlement folds into the mirror synchronously:
						// the revision read here is the one this write produced. Recording every
						// accepted revision (settings, timeout, other providers, model memory) keeps
						// the plugin's own unrelated writes from looking like external updates.
						if (accepted !== false) rememberExplainedRevision(form);
						return accepted;
					} finally {
						if (record !== undefined && settingsProviderLineage.get(form) === record) settingsProviderLineage.delete(form);
					}
				});
			});
			configWrites.set(form, task.then(() => {}, () => {}));
			return task;
		}

		// Panels are separate component instances, so the ordering of the
		// "remember the successful model" writes cannot live in per-panel refs.
		// Every run takes a start token, the default it started from, and the form
		// revision at that moment; the dequeued write yields to newer successful runs
		// and conservatively skips when revisions it cannot account for landed in
		// between (external updates), even when they restored an equal value.
		const modelMemory = new WeakMap();

		function modelMemoryState(form) {
			let state = modelMemory.get(form);
			if (state === undefined) {
				state = { runs: 0, providers: new Map(), revisions: new Set() };
				modelMemory.set(form, state);
			}
			return state;
		}

		/**
		 * Record the revision one accepted write of this layer produced. The set is
		 * bounded: past 512 entries the oldest are dropped down to 256, which only
		 * makes very old runs skip conservatively.
		 * @param {object} form - the shared configuration form.
		 * @returns {void}
		 */
		function rememberExplainedRevision(form) {
			const revision = form.getSnapshot()?.revision;
			if (typeof revision !== 'number' || !Number.isFinite(revision)) return;
			const { revisions } = modelMemoryState(form);
			revisions.add(revision);
			if (revisions.size <= 512) return;
			let drop = revisions.size - 256;
			for (const oldest of revisions) {
				if (drop <= 0) break;
				revisions.delete(oldest);
				drop -= 1;
			}
		}

		/**
		 * Stamp one decision run with its shared ordering token and, from one and
		 * the same snapshot, the remembered default and form revision it starts
		 * from. Hosts without a revision number leave it undefined and the gate
		 * falls back to the value comparison alone.
		 * @param {object} form - the shared configuration form.
		 * @param {string} providerId - the run's provider.
		 * @returns {{token: number, baseline: string|undefined, startRevision: number|undefined}} the run's stamp.
		 */
		function beginModelMemoryRun(form, providerId) {
			const state = modelMemoryState(form);
			state.runs += 1;
			const snapshot = form.getSnapshot();
			const value = snapshot?.value;
			const defaults = value !== null && typeof value === 'object' ? value.defaultModels : undefined;
			const baseline = defaults !== null && typeof defaults === 'object' ? defaults[providerId] : undefined;
			const revision = snapshot?.revision;
			const startRevision = typeof revision === 'number' && Number.isFinite(revision) ? revision : undefined;
			return { token: state.runs, baseline, startRevision };
		}

		/**
		 * Record a successful run. Failed or cancelled runs never call this, so
		 * they never block an older success from being remembered.
		 * @param {object} form - the shared configuration form.
		 * @param {string} providerId - the run's provider.
		 * @param {{token: number}} run - the run's stamp.
		 * @returns {void}
		 */
		function markModelMemorySuccess(form, providerId, run) {
			const state = modelMemoryState(form);
			const record = state.providers.get(providerId) ?? { succeeded: 0, written: undefined };
			if (run.token > record.succeeded) record.succeeded = run.token;
			state.providers.set(providerId, record);
		}

		/**
		 * Gate one dequeued memory write. A newer successful run for the same
		 * provider supersedes it. Otherwise the current default must still equal
		 * the run's start baseline (or this layer's latest accepted write), and
		 * when the Host numbers revisions every revision after the run's start
		 * must be one this layer's own accepted writes produced: an unexplained
		 * revision means an external update landed meanwhile, even if it restored
		 * an equal value, so the write is skipped conservatively. Skipping is
		 * best effort only -- the next run starts from the fresh snapshot.
		 * @param {object} form - the shared configuration form.
		 * @param {string} providerId - the run's provider.
		 * @param {{token: number, baseline: string|undefined, startRevision: number|undefined}} run - the run's stamp.
		 * @param {object|undefined} current - the live configuration value.
		 * @returns {boolean} whether the caller may mutate.
		 */
		function mayRememberModel(form, providerId, run, current) {
			if (current === undefined || current === null) return false;
			const state = modelMemoryState(form);
			const record = state.providers.get(providerId);
			if (record !== undefined && run.token < record.succeeded) return false;
			const defaults = current.defaultModels;
			const existing = defaults !== null && typeof defaults === 'object' ? defaults[providerId] : undefined;
			if (existing !== run.baseline && (record === undefined || record.written === undefined || existing !== record.written)) return false;
			const currentRevision = form.getSnapshot()?.revision;
			if (run.startRevision === undefined || typeof currentRevision !== 'number' || !Number.isFinite(currentRevision)) return true;
			for (let revision = run.startRevision + 1; revision <= currentRevision; revision += 1) {
				if (!state.revisions.has(revision)) return false;
			}
			return true;
		}

		/**
		 * Remember the value the Host accepted, so later dequeued writes can tell
		 * this layer's own writes apart from external ones.
		 * @param {object} form - the shared configuration form.
		 * @param {string} providerId - the run's provider.
		 * @param {string} modelId - the accepted model id.
		 * @returns {void}
		 */
		function commitModelMemory(form, providerId, modelId) {
			const state = modelMemoryState(form);
			const record = state.providers.get(providerId) ?? { succeeded: 0, written: undefined };
			record.written = modelId;
			state.providers.set(providerId, record);
		}

		function providerWrite(value, providers, changedIds, fallbackId) {
			const defaultModels = { ...value.defaultModels };
			for (const id of changedIds) {
				const provider = providers.find((row) => row.id === id);
				const model = modelIdFor(provider, defaultModels, '');
				if (model === '') delete defaultModels[id];
				else defaultModels[id] = model;
			}
			const defaultProvider = providers.some((row) => row.id === value.defaultProvider) ? value.defaultProvider : fallbackId;
			return [
				{ op: 'set', path: ['providers'], value: providers },
				{ op: 'set', path: ['defaultModels'], value: defaultModels },
				{ op: 'set', path: ['defaultProvider'], value: defaultProvider }
			];
		}

		/**
		 * Remove one provider row by its stored index.
		 * @param {object[]} providers - current providers.
		 * @param {number} index - stored index of the row being removed.
		 * @returns {object[]} new list.
		 */
		function removeProviderAt(providers, index) {
			const list = Array.isArray(providers) ? providers : [];
			if (index < 0 || index >= list.length) return list.slice();
			const next = list.slice();
			next.splice(index, 1);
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
		 * @param {Function} observe - inspect each publication using stable instance state.
		 * @returns {object} the current snapshot.
		 */
		function useSnapshot(store, observe) {
			const [snapshot, setSnapshot] = useState(() => store.getSnapshot());
			useEffect(() => {
				function publish() {
					const next = store.getSnapshot();
					observe(next);
					setSnapshot(next);
				}
				const unsubscribe = store.subscribe(publish);
				publish();
				return unsubscribe;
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
			const [openIdentity, setOpenIdentity] = useState(null);
			const [draft, setDraft] = useState(null);
			const [secret, renderSecret] = useState('');
			const [accountId, renderAccountId] = useState('');
			const [busy, setBusy] = useState(false);
			const [error, setError] = useState(null);
			const [notice, setNotice] = useState(null);
			const [globalFeedback, setGlobalFeedback] = useState({});
			const [credentials, setCredentials] = useState({});
			const [credentialError, setCredentialError] = useState(null);
			const [credentialTick, setCredentialTick] = useState(0);
			/** Whether the preset / custom chooser under 「＋ 添加模型提供商」 is open. */
			const [addChooserOpen, setAddChooserOpen] = useState(false);
			/**
			 * References whose `credentials.unset` failed while deleting a provider.
			 * Configuration deletion and credential clearing are not atomic, so the
			 * page keeps the names (never the values) and offers a retry.
			 */
			const [residualRefs, setResidualRefs] = useState([]);
			/**
			 * Residual references that turned out to be in use again (or shared), so
			 * the retry kept them instead of deleting a value another row reads.
			 */
			const [retainedRefs, setRetainedRefs] = useState([]);
			/**
			 * Per duplicate id, the stored index of the row the user chose to keep.
			 * The repair view edits this local draft and commits once; no per-row
			 * configuration write can be refused by the Host's duplicate-id gate.
			 */
			const [repairChoices, renderRepairChoices] = useState({});
			const [repairDraft] = useState(() => ({ identity: undefined, choices: {} }));
			/**
			 * Credential writes that failed after the configuration write succeeded.
			 * Only reference names and which staged field they came from are kept;
			 * the values stay in `secret` / `accountId` in memory and are never
			 * written to the configuration or a log.
			 */
			const [credentialSaveFailures, setCredentialSaveFailures] = useState([]);
			/**
			 * Independent Agent-access draft: null until a switch or checkbox edit is
			 * staged. It only targets saved models with the given baseline fingerprint;
			 * its own feedback never shares the provider editor's error/notice.
			 */
			const [grantDraft, renderGrantDraft] = useState(null);
			const [agentError, setAgentError] = useState(null);
			const [agentNotice, setAgentNotice] = useState(null);
			const [agentSaving, setAgentSaving] = useState(false);
			/**
			 * Last committed Agent-access projection while its mutation has not yet
			 * reached the mirror snapshot. It is display-only and expires as soon as
			 * the corresponding snapshot revision changes (or its fingerprint moves
			 * when no revision is exposed), so an authoritative snapshot always wins.
			 */
			const [committedGrant, setCommittedGrant] = useState(null);
			/**
			 * Draft identity fences editor updates. Field generations fence credential
			 * completions independently so one edited input cannot undo another result.
			 * The epoch and global write sequence keep older success feedback dismissed.
			 */
			const [operationGeneration] = useState(() => ({
				epoch: 0, draftId: 0, active: 0, latestDraft: null,
				agentDraftEdits: 0, agentSaveSeq: 0, latestGrantDraft: null, pendingAgentSave: null,
				globalWrites: { timeoutMs: 0, defaultProvider: 0 }, credentialEdits: { secret: 0, accountId: 0 }
			}));
			const [latestCredentials] = useState(() => ({ secret: '', accountId: '' }));
			const snapshot = useSnapshot(configForm, observeAgentDraft);
			function setSecret(next) {
				latestCredentials.secret = next;
				renderSecret(next);
			}
			function setAccountId(next) {
				latestCredentials.accountId = next;
				renderAccountId(next);
			}

			const value = snapshot !== undefined && snapshot.status === 'ready' ? snapshot.value : undefined;
			const providers = value !== undefined && Array.isArray(value.providers) ? value.providers : [];
			const openRow = indexOfProvider(providers, openIdentity);
			const writable = snapshot === undefined ? false : snapshot.writable === true;
			const storedTimeout = value?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
			const timeoutMs = isValidTimeout(storedTimeout) ? storedTimeout : DEFAULT_TIMEOUT_MS;
			const [timeoutInput, setTimeoutInput] = useState(() => String(timeoutMs));
			const [timeoutEdit] = useState(() => ({ dirty: false, pending: null, generation: 0 }));
			/** Saved rows and baseline derived from the current ready snapshot. */
			const agentRows = agentRowsOf(providers);
			const savedSwitchOn = savedAgentSwitchOn(value, agentRows);
			const agentFingerprint = agentSnapshotFingerprint(value, providers);
			/** A draft survives hot updates only while its baseline still matches. */
			const activeGrantDraft = grantDraft !== null && grantDraft.baseline === agentFingerprint ? grantDraft : null;
			const visibleCommittedGrant = committedGrant !== null && snapshot !== undefined && snapshot.status === 'ready'
				&& (committedGrant.revision !== undefined
					? snapshot.revision === committedGrant.revision
					: committedGrant.baseline === agentFingerprint) ? committedGrant : null;
			const displayedGrant = activeGrantDraft ?? visibleCommittedGrant;
			const showAgentRetryStatus = activeGrantDraft !== null && agentError === 'saveRefused';
			const agentSwitchOn = displayedGrant !== null ? displayedGrant.switchOn : savedSwitchOn;
			const agentDirty = activeGrantDraft !== null && (activeGrantDraft.switchOn !== savedSwitchOn
				|| agentRows.some((row) => {
					const desired = Object.hasOwn(activeGrantDraft.checks, row.key) ? activeGrantDraft.checks[row.key] : row.checked;
					return desired !== row.checked;
				}));

			function readStoredTimeout() {
				const live = configForm.getSnapshot();
				return live?.status === 'ready' ? (live.value?.timeoutMs ?? DEFAULT_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;
			}

			function readSavedTimeout() {
				const stored = readStoredTimeout();
				return isValidTimeout(stored) ? stored : DEFAULT_TIMEOUT_MS;
			}

			function observeAgentDraft(next) {
				const liveProviders = next?.status === 'ready' && Array.isArray(next.value?.providers) ? next.value.providers : [];
				const nextRepairIdentity = JSON.stringify(liveProviders.map(providerIdentity));
				if (repairDraft.identity === undefined) {
					repairDraft.identity = nextRepairIdentity;
				} else if (repairDraft.identity !== nextRepairIdentity) {
					// Every intermediate list revision consumes the staged repair choice,
					// even when a later revision restores the original fingerprint before render.
					repairDraft.identity = nextRepairIdentity;
					if (Object.keys(repairDraft.choices).length > 0) setRepairDraftChoices({});
				}
				const draft = operationGeneration.latestGrantDraft;
				if (draft === null) return;
				const live = next?.status === 'ready' ? next.value : undefined;
				const fingerprint = live === undefined ? null : agentSnapshotFingerprint(live, live.providers);
				const pendingSave = operationGeneration.pendingAgentSave;
				if (fingerprint === draft.baseline) {
					// Once the expected write is visible, a reversal is a new update.
					if (pendingSave?.sawChangedSnapshot) expireAgentDraft();
					return;
				}
				if (pendingSave !== null) pendingSave.sawChangedSnapshot = true;
				// A matching write echo is provisional until the save acknowledges it.
				if (fingerprint === null || fingerprint !== pendingSave?.expectedFingerprint) expireAgentDraft();
			}

			useEffect(() => {
				if (!timeoutEdit.dirty && timeoutEdit.pending === null) setTimeoutInput(String(readSavedTimeout()));
			}, [configForm, timeoutMs]);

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
					setCredentialError(null);
					return undefined;
				}
				let cancelled = false;
				Promise.resolve()
					// Wire form: `credentials.describe(refs: string[])` takes the name array as its
					// only argument (`describeRequestSchema` wraps it into `{ refs }` on the Host,
					// bounded at 64 names). It answers `{ [ref]: { configured, source?, writable, masked? } }`
					// and never a value.
					.then(async () => {
						const described = {};
						for (let offset = 0; offset < allRefs.length && !cancelled; offset += 64) {
							const response = await remote.credentials.describe(allRefs.slice(offset, offset + 64));
							if (cancelled) return;
							if (!response.ok) {
								setCredentialError(response.error?.message ?? t('credChecksFailed'));
								return;
							}
							Object.assign(described, response.value);
						}
						if (cancelled) return;
						setCredentials(described);
						setCredentialError(null);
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
				operationGeneration.draftId += 1;
				operationGeneration.epoch += 1;
				setError(null);
				setNotice(null);
				resetEditorState();
				changeDraft(draftOf(provider, true));
				setOpenIdentity(providerIdentity(provider));
			}

			/** Close the editor without writing anything. */
			function closeEditor() {
				operationGeneration.draftId += 1;
				operationGeneration.epoch += 1;
				resetEditorState();
				setError(null);
				setNotice(null);
			}

			/**
			 * Begin an editor or structural write and capture its draft and input versions.
			 */
			function beginOperation() {
				operationGeneration.active += 1;
				operationGeneration.epoch += 1;
				setBusy(true);
				return { draftId: operationGeneration.draftId,
					credentialEdits: { ...operationGeneration.credentialEdits } };
			}

			/**
			 * End one write and drop the busy flag when none is left.
			 * @param {{epoch: number, draftId: number}} token - the operation token.
			 */
			function endOperation(token) {
				operationGeneration.active = Math.max(0, operationGeneration.active - 1);
				if (operationGeneration.active === 0) setBusy(false);
			}

			/** Reset the editor's local state without touching the generation. */
			function resetEditorState() {
				setOpenIdentity(null);
				changeDraft(null);
				setSecret('');
				setAccountId('');
				setCredentialSaveFailures([]);
				setAddChooserOpen(false);
			}

			/**
			 * A local structural write (delete or repair) closes any open editor,
			 * discards staged credentials, and invalidates its pending UI updates.
			 * @returns {boolean} whether an editor was open.
			 */
			function discardEditorForStructure() {
				// Use the synchronously maintained mirror, not the render closure:
				// an editor can be opened while a structural write is in flight.
				const wasOpen = operationGeneration.latestDraft !== null;
				if (wasOpen === false) return false;
				operationGeneration.draftId += 1;
				operationGeneration.epoch += 1;
				resetEditorState();
				setNotice(t('editorClosedByStructure'));
				return true;
			}

			/**
			 * Track edits to a sensitive field so a pending write cannot clear its newer value.
			 * @param {string} field - staged credential field.
			 * @param {(value: string) => void} setter - setSecret or setAccountId.
			 * @returns {(event: object) => void} the change handler.
			 */
			function sensitiveInputHandler(field, setter) {
				return (event) => {
					operationGeneration.epoch += 1;
					operationGeneration.credentialEdits[field] += 1;
					setter(event.target.value);
				};
			}

			function changeDraft(next) {
				if (next !== null && next.models.some((model) => model.dpRow === undefined)) {
					next = { ...next, models: next.models.map((model) => model.dpRow === undefined ? { ...model, dpRow: {} } : model) };
				}
				operationGeneration.latestDraft = next;
				setDraft(next);
			}

			function setRepairDraftChoices(next) {
				const value = typeof next === 'function' ? next(repairDraft.choices) : next;
				repairDraft.choices = value;
				renderRepairChoices(value);
			}

			function setGrantDraft(next) {
				operationGeneration.latestGrantDraft = next;
				renderGrantDraft(next);
			}

			function expireAgentDraft() {
				operationGeneration.agentDraftEdits += 1;
				setGrantDraft(null);
				setAgentNotice(null);
				setAgentError('agentDraftChanged');
			}

			/**
			 * Stage one independent Agent-access edit. A draft from another saved
			 * snapshot is dropped and rebuilt from the current saved rows. Keep the
			 * latest draft visible to notifications and other edits before React renders.
			 * @param {(draft: object) => object} update - pure draft transition.
			 */
			function updateAgentDraft(update) {
				if (!writable || busy || operationGeneration.active > 0 || visibleCommittedGrant !== null) return;
				const live = writableConfig(configForm);
				if (live === undefined || agentSnapshotFingerprint(live, live.providers) !== agentFingerprint) return;
				setCommittedGrant(null);
				operationGeneration.agentDraftEdits += 1;
				setAgentError((current) => current === 'saveRefused' ? current : null);
				setAgentNotice(null);
				const current = operationGeneration.latestGrantDraft;
				const base = current?.baseline === agentFingerprint ? current : {
					baseline: agentFingerprint,
					switchOn: savedSwitchOn,
					checks: Object.fromEntries(agentRows.map((row) => [row.key, row.checked]))
				};
				setGrantDraft(update(base));
			}

			/** Discard the independent Agent-access draft and its own feedback. */
			function cancelAgentDraft() {
				if (operationGeneration.active > 0 || visibleCommittedGrant !== null) return;
				setCommittedGrant(null);
				operationGeneration.agentDraftEdits += 1;
				setGrantDraft(null);
				setAgentError(null);
				setAgentNotice(null);
			}

			/**
			 * Persist the switch and checked saved models in one ordered write.
			 * The queued callback reads the current snapshot, verifies the draft's
			 * baseline is still current, and merges only changed grant flags onto
			 * the latest providers. Defaults, model metadata, timeout and credentials
			 * are never included. A refusal or stale update keeps the section's own
			 * draft/feedback independent from the provider editor.
			 */
			async function saveAgentSettings() {
				const draftSnapshot = operationGeneration.latestGrantDraft;
				if (!writable || busy || operationGeneration.active > 0 || draftSnapshot === null || visibleCommittedGrant !== null) return;
				const editId = operationGeneration.agentDraftEdits;
				const sequence = ++operationGeneration.agentSaveSeq;
				const pendingSave = { expectedFingerprint: null, sawChangedSnapshot: false };
				operationGeneration.pendingAgentSave = pendingSave;
				const token = beginOperation();
				setAgentSaving(true);
				setCommittedGrant(null);
				setAgentNotice(null);
				function handleRefusal() {
					const live = configForm.getSnapshot();
					const liveValue = live?.status === 'ready' ? live.value : undefined;
					if (pendingSave.sawChangedSnapshot || (liveValue !== undefined
						&& agentSnapshotFingerprint(liveValue, liveValue.providers) !== draftSnapshot.baseline)) {
						expireAgentDraft();
					} else {
						setAgentError('saveRefused');
					}
				}
				try {
					const result = await queueConfigWrite(configForm, async (current, mutate) => {
						if (operationGeneration.agentDraftEdits !== editId || operationGeneration.agentSaveSeq !== sequence) return { kind: 'superseded' };
						if (!current || !Array.isArray(current.providers)) return { kind: 'refused' };
						if (agentSnapshotFingerprint(current, current.providers) !== draftSnapshot.baseline) return { kind: 'expired' };
						const currentRows = agentRowsOf(current.providers);
						const providerChanges = [];
						for (const row of currentRows) {
							const desired = Object.hasOwn(draftSnapshot.checks, row.key) ? draftSnapshot.checks[row.key] : row.checked;
							if (desired === row.checked) continue;
							if (desired === true && row.conflict) return { kind: 'conflict' };
							providerChanges.push({ providerIndex: row.providerIndex, modelIndex: row.modelIndex, desired });
						}
						let nextProviders = current.providers;
						if (providerChanges.length > 0) {
							nextProviders = current.providers.map((provider, providerIndex) => {
								const changes = providerChanges.filter((change) => change.providerIndex === providerIndex);
								if (changes.length === 0) return provider;
								const models = Array.isArray(provider.models) ? provider.models.slice() : [];
								for (const change of changes) {
									const model = { ...models[change.modelIndex] };
									if (change.desired === true) model.agentEnabled = true;
									else delete model.agentEnabled;
									models[change.modelIndex] = model;
								}
								return { ...provider, models };
							});
						}
						const ops = [];
						if (providerChanges.length > 0) ops.push({ op: 'set', path: ['providers'], value: nextProviders });
						const hasProviderConflict = duplicateProviderIds(current.providers).length > 0
							|| current.providers.some((provider) => !isProviderId(provider?.id));
						const pureConflictRevocation = hasProviderConflict
							&& current.agentCallsEnabled === undefined
							&& draftSnapshot.switchOn === true
							&& providerChanges.length > 0
							&& providerChanges.every((change) => !change.desired);
						if (!pureConflictRevocation) ops.push({ op: 'set', path: ['agentCallsEnabled'], value: draftSnapshot.switchOn });
						pendingSave.expectedFingerprint = agentSnapshotFingerprint(
							{ agentCallsEnabled: pureConflictRevocation ? current.agentCallsEnabled : draftSnapshot.switchOn },
							nextProviders
						);
						const ok = await mutate(ops, { providers: nextProviders });
						return ok === true ? { kind: 'saved' } : { kind: 'refused' };
					});
					if (result?.kind === 'superseded') return;
					if (operationGeneration.agentDraftEdits !== editId || operationGeneration.agentSaveSeq !== sequence) return;
					if (result?.kind === 'saved') {
						operationGeneration.agentDraftEdits += 1;
						const live = configForm.getSnapshot();
						const liveValue = live?.status === 'ready' ? live.value : undefined;
						const liveFingerprint = liveValue === undefined ? null
							: agentSnapshotFingerprint(liveValue, Array.isArray(liveValue.providers) ? liveValue.providers : []);
						if (liveValue !== undefined && liveFingerprint === draftSnapshot.baseline) {
							setCommittedGrant({
								baseline: draftSnapshot.baseline,
								revision: live.revision,
								switchOn: draftSnapshot.switchOn,
								checks: { ...draftSnapshot.checks }
							});
						} else {
							setCommittedGrant(null);
						}
						setGrantDraft(null);
						setAgentError(null);
						setAgentNotice(t('agentSaved'));
					} else if (result?.kind === 'expired') {
						expireAgentDraft();
					} else if (result?.kind === 'conflict') {
						setAgentError('agentConflictRefused');
					} else {
						handleRefusal();
					}
				} catch {
					if (operationGeneration.agentDraftEdits === editId && operationGeneration.agentSaveSeq === sequence) handleRefusal();
				} finally {
					operationGeneration.pendingAgentSave = null;
					setAgentSaving(false);
					endOperation(token);
				}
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
				operationGeneration.draftId += 1;
				operationGeneration.epoch += 1;
				setError(null);
				setNotice(null);
				resetEditorState();
				changeDraft(next);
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
			function validateDraft(spec, currentProviders) {
				if (!isProviderId(spec.id)) return t('invalidId');
				if (spec.isNew && currentProviders.some((entry) => entry.id === spec.id)) return t('duplicateId');
				if (spec.displayName.trim() === '') return t('invalidName');
				if (!/^https?:\/\//.test(spec.baseUrl)) return t('invalidBaseUrl');
				if (!spec.endpoint.startsWith('/')) return t('invalidEndpoint');
				if (spec.models.some((entry) => entry.id.trim() === '')) return t('invalidModelId');
				if (hasDuplicateModelIds(spec.models)) return t('duplicateModelId');
				return undefined;
			}

			function hasDuplicateModelIds(models) {
				return duplicateModelIdsOf(models).size > 0;
			}

			async function writeCredential(ref, value) {
				const response = await remote.credentials.set(ref, value);
				// A committed credential changes list status even after the draft closes.
				if (response?.ok === true) setCredentialTick((tick) => tick + 1);
				return response;
			}

			/**
			 * Normalize a validated draft for comparison and persistence. Existing
			 * saved grants are read from the current saved row at commit time, never
			 * copied from the opening snapshot: a continuing model keeps whatever
			 * grant the latest snapshot has (so an external revocation is not
			 * restored), a model whose ID changed loses its lineage and grant, and a
			 * renamed model keeps it. New or recreated rows never gain a grant here.
			 * @param {object} draft - validated editor draft.
			 * @param {object|undefined} previous - current saved row being replaced.
			 * @returns {object} stored provider without internal lineage markers.
			 */
			function storedProvider(draft, previous) {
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
				const previousModels = Array.isArray(previous?.models) ? previous.models : [];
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
						.map((entry) => {
							const id = entry.id.trim();
							const model = {
								label: entry.label.trim() === '' ? id : entry.label.trim(),
								id
							};
							const origin = entry.dpSource;
							if (origin !== undefined && origin !== null && Number.isInteger(origin.index)
								&& typeof origin.id === 'string' && origin.id.trim() === id) {
								const before = previousModels[origin.index];
								if (before !== null && typeof before === 'object'
									&& typeof before.id === 'string' && before.id.trim() === id
									&& before.agentEnabled === true) {
									model.agentEnabled = true;
								}
							}
							return model;
						})
				};
				if (typeof draft.authHeader === 'string' && draft.authHeader.trim() !== '') stored.authHeader = draft.authHeader.trim();
				if (extraRef !== undefined) stored.extraCredentialRef = extraRef;
				return stored;
			}

			/**
			 * Re-anchor lineage markers after the submitted draft was saved, so a
			 * still-open editor (for example after a credential failure) continues to
			 * map rows to their new saved indexes while keeping edits typed during
			 * the write. Matching by draft row token includes newly committed rows,
			 * while excluding rows added or re-identified after submission.
			 * @param {object} submitted - draft that produced the stored row.
			 * @param {object[]} latestModels - most recent editor models.
			 * @returns {object[]} models with refreshed markers.
			 */
			function rebaseDraftSources(submitted, latestModels) {
				const savedIndexes = new Map(submitted.models.map((entry, index) => [entry.dpRow, index]));
				return latestModels.map((entry) => {
					const savedIndex = savedIndexes.get(entry.dpRow);
					if (savedIndex === undefined) {
						const { dpSource, ...rest } = entry;
						return rest;
					}
					return { ...entry, dpSource: { index: savedIndex, id: entry.id } };
				});
			}

			/**
			 * Persist the open draft and any staged credential.
			 * @returns {Promise<void>} settles after the write attempt.
			 */
			async function saveDraft() {
				let stored;
				const token = beginOperation();
				setError(null);
				setNotice(null);
				try {
					const ok = await queueConfigWrite(configForm, async (current, mutate) => {
						if (token.draftId !== operationGeneration.draftId) return null;
						if (!current || !Array.isArray(current.providers)) {
							setError(t('saveRefused'));
							return null;
						}
						const index = draft.isNew ? -1 : indexOfProvider(current.providers, openIdentity);
						if (!draft.isNew && index === -1) {
							setError(t('providerChanged'));
							return null;
						}
						const problem = validateDraft(draft, current.providers);
						if (problem !== undefined) {
							setError(problem);
							return null;
						}
						stored = storedProvider(draft, draft.isNew ? undefined : current.providers[index]);

						const nextProviders = current.providers.slice();
						if (draft.isNew) nextProviders.push(stored);
						else nextProviders[index] = stored;
						// The Host's write gate refuses a repeated id; catch it here first so
						// the repair view stays the place to resolve it.
						if (duplicateProviderIds(nextProviders).length > 0) {
							setError(t('duplicateId'));
							return null;
						}
						const fallback = draft.isNew ? stored.id : (current.defaultProvider ?? '');
						const origin = nextProviders.map((_, nextIndex) => (draft.isNew && nextIndex === nextProviders.length - 1) ? -1 : nextIndex);
						const accepted = await mutate(providerWrite(current, nextProviders, [stored.id], fallback), { providers: nextProviders, origin });
						// A delete/recreate can keep the same saved fields while replacing
						// the model row a pending Agent grant originally referred to.
						if (accepted === true && operationGeneration.latestGrantDraft !== null
							&& draft.models.some((entry) => entry.dpSource === undefined)) expireAgentDraft();
						return accepted;
					});
					if (ok === null) return;
					if (token.draftId !== operationGeneration.draftId) return;
					if (!ok) {
						setError(t('saveRefused'));
						return;
					}
					// Configuration committed even if the user typed while waiting.
					const identity = providerIdentity(stored);
					setOpenIdentity(identity);
					const latestDraft = operationGeneration.latestDraft;
					changeDraft({ ...latestDraft, id: stored.id, isNew: false,
						credentialRef: stored.credentialRef, extraCredentialRef: stored.extraCredentialRef,
						models: rebaseDraftSources(draft, latestDraft.models) });
					await saveCredentials(token, identity, false);
				} catch (writeError) {
					if (token.draftId === operationGeneration.draftId) setError(t('saveRefused'));
				} finally {
					endOperation(token);
				}
			}

			const stagedCredential = (field) => field === 'accountId' ? accountId : secret;
			const canRetryCredentials = credentialSaveFailures.some(({ field }) => stagedCredential(field) !== '');

			/** Write staged values while both the editor generation and the saved row still match. */
			async function saveCredentials(token, identity, retry = false) {
				const attemptedFields = new Set();
				const clearedFields = new Set();
				function currentTarget() {
					const rows = writableConfig(configForm)?.providers;
					return Array.isArray(rows) ? rows[indexOfProvider(rows, identity)] : undefined;
				}
				const sameDraft = () => token.draftId === operationGeneration.draftId;
				const unchanged = (field) => token.credentialEdits[field] === operationGeneration.credentialEdits[field];
				const target = currentTarget();
				if (target === undefined) {
					setError(t(retry || secret !== '' || accountId !== '' ? 'credentialRefChanged' : 'providerChanged'));
					return;
				}
				const refs = credentialRefsOf(target);
				const fields = [
					{ field: 'secret', ref: refs.credentialRef },
					{ field: 'accountId', ref: refs.extraCredentialRef }
				].filter(({ ref }) => ref !== undefined);
				const matches = (entry, item) => entry.field === item.field && entry.ref === item.ref;
				// The still-valid failures own both the retry list and the completion decision.
				let pending = credentialSaveFailures.filter((entry) => fields.some((item) => matches(entry, item)));
				setCredentialSaveFailures(pending);
				const items = retry ? pending : fields.filter(({ field }) => stagedCredential(field) !== '');
				for (const item of items) {
					if (!sameDraft()) return;
					if (currentTarget() === undefined) {
						setError(t('credentialRefChanged'));
						return;
					}
					const staged = stagedCredential(item.field);
					if (!unchanged(item.field) || staged === '') continue;
					attemptedFields.add(item.field);
					let written = false;
					try {
						written = (await writeCredential(item.ref, staged))?.ok === true;
					} catch {
						// Keep this field available for retry after a transport failure.
					}
					if (!sameDraft()) return;
					// Publish each actual result before another field can wait or encounter target drift.
					const others = pending.filter((entry) => !matches(entry, item));
					pending = written ? others : [...others, item];
					setCredentialSaveFailures(pending);
					if (written && latestCredentials[item.field] === staged) {
						clearedFields.add(item.field);
						if (item.field === 'accountId') setAccountId('');
						else setSecret('');
					}
				}
				if (!sameDraft()) return;
				if (currentTarget() === undefined) {
					setError(t(items.length > 0 ? 'credentialRefChanged' : 'providerChanged'));
					return;
				}
				const hasOtherCredentialInput = ['secret', 'accountId'].some((field) => {
					if (clearedFields.has(field)) return latestCredentials[field] !== '';
					return !unchanged(field) || (latestCredentials[field] !== '' && !attemptedFields.has(field));
				});
				if (hasOtherCredentialInput) {
					setNotice('credentialInputsUnsaved');
					return;
				}
				if (pending.length > 0) return;
				const latest = operationGeneration.latestDraft;
				const draftSaved = validateDraft(latest, []) === undefined
					&& latest.models.every((model, index) => model.dpSource?.index === index)
					&& providerIdentity(storedProvider(latest)) === identity;
				if (!draftSaved) {
					setNotice(t(items.length > 0 ? 'credentialSavedDraftUnsaved' : 'providerDraftUnsaved'));
					return;
				}
				resetEditorState();
				setNotice(t('globalSaved'));
			}

			/** Retry only the failed credentials against the saved row, without saving the draft. */
			async function retryCredentialSave() {
				if (!canRetryCredentials) return;
				const token = beginOperation();
				setError(null);
				setNotice(null);
				try {
					await saveCredentials(token, openIdentity, true);
				} finally {
					endOperation(token);
				}
			}

			/**
			 * Clear credential references one by one, collecting the names that did
			 * not clear. Values never reach this page; only references are reported.
			 * @param {string[]} refs - references owned by the removed row.
			 * @returns {Promise<string[]>} references whose `unset` failed.
			 */
			async function clearCredentialRefs(refs) {
				const failed = [];
				for (const ref of refs) {
					const liveProviders = configForm.getSnapshot()?.value?.providers;
					if (!Array.isArray(liveProviders) || credentialRefsInUse(liveProviders).has(ref)) {
						failed.push(ref);
						continue;
					}
					try {
						const response = await remote.credentials.unset(ref);
						if (response === null || response === undefined || response.ok !== true) failed.push(ref);
					} catch (clearError) {
						failed.push(ref);
					}
				}
				return failed;
			}

			/**
			 * Fold one batch of clear attempts into the merged residual queue.
			 * Names that were already pending stay pending, failed names are
			 * appended, and only successfully cleared names leave. The retained
			 * view is recomputed from the current rows every time (R7 #2).
			 * @param {string[]} attemptedRefs - names this batch tried to clear.
			 * @param {string[]} failedRefs - names whose `unset` failed.
			 * @param {object[]} currentProviders - rows that survive this operation.
			 */
			function mergeResidualOutcome(attemptedRefs, failedRefs, currentProviders) {
				const pending = new Set(residualRefs);
				const failed = new Set(failedRefs);
				for (const ref of attemptedRefs) if (failed.has(ref) === false) pending.delete(ref);
				for (const ref of failedRefs) pending.add(ref);
				const inUse = credentialRefsInUse(currentProviders);
				const retained = Array.from(pending).filter((ref) => isSharedRef(ref) || inUse.has(ref));
				setResidualRefs(Array.from(pending));
				setRetainedRefs(retained);
			}

			/**
			 * Delete one provider row, its model selection, and its own saved
			 * credentials.
			 *
			 * Resolve the clicked row against the latest configuration. This targets
			 * one unchanged row even when another row shares its ID. Credential cleanup keeps
			 * the R3 ownership rule (own references only, shared references
			 * skipped) and additionally skips a reference another surviving row
			 * still reads, so deleting one duplicate cannot break the row that
			 * stays.
			 *
			 * The configuration write and the credential clears are two operations,
			 * so a failed `unset` must not be silent: the residual reference names
			 * stay on screen with a retry action, and the copy says the two steps
			 * are not atomic.
			 * @param {object} provider - the provider row to delete.
			 * @returns {Promise<void>} settles after the write attempt.
			 */
			async function deleteProvider(provider) {
				const providersAtClick = writableConfig(configForm)?.providers;
				const identity = providerIdentity(provider);
				if (Array.isArray(providersAtClick) && wouldExposeShadowedGrant(providersAtClick, indexOfProvider(providersAtClick, identity))) {
					setNotice(null);
					setError(t('repairShadowedDelete'));
					return;
				}
				if (!window.confirm(t('deleteConfirm'))) return;
				const token = beginOperation();
				setError(null);
				setNotice(null);
				try {
					const remaining = await queueConfigWrite(configForm, async (current, mutate) => {
						const currentIndex = Array.isArray(current?.providers) ? indexOfProvider(current.providers, identity) : -1;
						if (currentIndex === -1) {
							setError(t('providerChanged'));
							return;
						}
						if (wouldExposeShadowedGrant(current.providers, currentIndex)) {
							setError(t('repairShadowedDelete'));
							return;
						}
						const remaining = removeProviderAt(current.providers, currentIndex);
						const origin = current.providers.map((_, index) => index).filter((index) => index !== currentIndex);
						const defaultAfterDelete = current.defaultProvider && current.defaultProvider === provider.id
							? (remaining[0]?.id ?? '') : (current.defaultProvider ?? '');
						const ok = await mutate(providerWrite(current, remaining, [provider.id], defaultAfterDelete), { providers: remaining, origin });
						if (!ok) {
							// Nothing was written, so a cleanup queue from an earlier delete
							// is still valid: leave it untouched.
							setError(t('saveRefused'));
							return;
						}
						return remaining;
					});
					if (remaining === undefined) return;
					// Keep the existing recovery notice when a local deletion closes the editor.
					const editorClosed = discardEditorForStructure();
					const rowRefs = credentialRefsOf(provider);
					// A reused reference belongs to the credential center, so removing this row
					// must not revoke a value other integrations still read. A reference another
					// surviving row still derives is equally off limits (duplicate ids).
					const stillUsed = new Set();
					for (const entry of remaining) {
						if (entry === null || typeof entry !== 'object') continue;
						const refs = credentialRefsOf(entry);
						if (refs.credentialRef !== undefined) stillUsed.add(refs.credentialRef);
						if (refs.extraCredentialRef !== undefined) stillUsed.add(refs.extraCredentialRef);
					}
					const refs = isProviderId(provider.id) ? [rowRefs.credentialRef, rowRefs.extraCredentialRef]
						.filter((ref) => isCredentialRef(ref) && !isSharedRef(ref) && !stillUsed.has(ref)) : [];
					const failed = await clearCredentialRefs(refs);
					mergeResidualOutcome(refs, failed, remaining);
					setCredentialTick((tick) => tick + 1);
					if (failed.length === 0 && editorClosed === false) {
						setNotice(refs.length > 0 ? t('credentialCleared') : t('globalSaved'));
					}
				} catch (deleteError) {
					setError(t('saveRefused'));
				} finally {
					endOperation(token);
				}
			}

			/**
			 * Retry the residual clears left by a failed provider deletion. The
			 * configuration row is already gone, but the list may have gained a new
			 * row since then that reads the same reference (for example re-adding
			 * the id). Recompute every effective reference from the current
			 * providers first: shared references and references a surviving row now
			 * reads are retained and shown as such, and only the truly ownerless
			 * ones are unset.
			 * @returns {Promise<void>} settles after the retry attempt.
			 */
			async function retryCredentialCleanup() {
				if (residualRefs.length === 0) return;
				const token = beginOperation();
				setError(null);
				setNotice(null);
				try {
					// Split the whole merged queue against the current rows: shared
					// references and references a surviving row now reads stay
					// retained and are never unset.
					const inUse = credentialRefsInUse(providers);
					const toClear = residualRefs.filter((ref) => !isSharedRef(ref) && !inUse.has(ref));
					const failed = await clearCredentialRefs(toClear);
					mergeResidualOutcome(toClear, failed, providers);
					setCredentialTick((tick) => tick + 1);
					if (failed.length === 0) setNotice(t('credentialCleanupDone'));
				} finally {
					endOperation(token);
				}
			}

			function wouldExposeShadowedGrant(providers, index) {
				const id = providers[index]?.id;
				if (!isProviderId(id) || providers.findIndex((row) => row?.id === id) !== index) return false;
				const promoted = providers.find((row, position) => position > index && row?.id === id);
				return hasSavedAgentGrants(promoted);
			}

			function hasSavedAgentGrants(provider) {
				return Array.isArray(provider?.models) && provider.models.some((model) => model?.agentEnabled === true);
			}

			/**
			 * Commit the duplicate repair in one write. Each duplicate group keeps
			 * exactly the row the user marked; every other row of that group is
			 * removed in the same `providers` value, so the Host's duplicate-id
			 * write gate sees a converged list no matter how many groups exist.
			 * Credentials owned only by the removed rows are cleared afterwards,
			 * with the same shared / surviving-reference filters as a single delete.
			 * @returns {Promise<void>} settles after the write attempt.
			 */
			async function applyDuplicateRepair() {
				const token = beginOperation();
				setError(null);
				setNotice(null);
				try {
					const committed = await queueConfigWrite(configForm, async (current, mutate) => {
						if (!Array.isArray(current?.providers) || JSON.stringify(current.providers.map(providerIdentity)) !== repairIdentity) {
							setRepairDraftChoices({});
							setError(t('repairChanged'));
							return;
						}
						const remove = new Set(invalidIndexes);
						const clearGrants = new Set();
						for (const id of duplicateIds) {
							const indexes = [];
							providers.forEach((provider, index) => {
								if (provider !== null && typeof provider === 'object' && provider.id === id) indexes.push(index);
							});
							const chosen = repairDraft.choices[id];
							if (chosen?.identity !== repairIdentity || !indexes.includes(chosen.index)) {
								setError(t('duplicateUnresolved'));
								return;
							}
							for (const index of indexes) if (index !== chosen.index) remove.add(index);
							if (chosen.index === indexes[0]) continue;
							const hasGrants = hasSavedAgentGrants(current.providers[chosen.index]);
							if (hasGrants !== hasSavedAgentGrants(providers[chosen.index])) {
								setRepairDraftChoices({});
								setError(t('repairChanged'));
								return;
							}
							if (hasGrants) clearGrants.add(chosen.index);
						}
						const nextProviders = current.providers.flatMap((provider, index) => {
							if (remove.has(index)) return [];
							if (!clearGrants.has(index)) return [provider];
							// The Host ignores these grants while the row is shadowed.
							const models = provider.models.map((model) => {
								if (model?.agentEnabled !== true) return model;
								const next = { ...model };
								delete next.agentEnabled;
								return next;
							});
							return [{ ...provider, models }];
						});
						// Defense in depth: never send a candidate the Host gate would refuse.
						if (duplicateProviderIds(nextProviders).length > 0) {
							setError(t('duplicateUnresolved'));
							return;
						}
						const changedIds = new Set([...duplicateIds, ...invalidIndexes.map((index) => current.providers[index].id)]);
						const defaultAfterRepair = current.defaultProvider && changedIds.has(current.defaultProvider)
							? (nextProviders[0]?.id ?? '') : (current.defaultProvider ?? '');
						const origin = current.providers.map((_, index) => index).filter((index) => !remove.has(index));
						const ok = await mutate(providerWrite(current, nextProviders, changedIds, defaultAfterRepair), { providers: nextProviders, origin });
						if (!ok) {
							// Nothing was written, so an existing cleanup queue stays
							// exactly as it was.
							setError(t('saveRefused'));
							return;
						}
						return { current, remove, nextProviders };
					});
					if (committed === undefined) return;
					const { current, remove, nextProviders } = committed;
					// A local repair closes any open editor and its staged inputs.
					const editorClosed = discardEditorForStructure();
					const inUse = credentialRefsInUse(nextProviders);
					// Invalid rows may point to real, user-managed credential aliases.
					for (const index of invalidIndexes) {
						const { credentialRef, extraCredentialRef } = credentialRefsOf(current.providers[index]);
						inUse.add(credentialRef);
						inUse.add(extraCredentialRef);
					}
					const refs = [];
					for (const index of remove) {
						const removedRefs = credentialRefsOf(current.providers[index]);
						for (const ref of [removedRefs.credentialRef, removedRefs.extraCredentialRef]) {
							if (isCredentialRef(ref) && !isSharedRef(ref) && !inUse.has(ref) && !refs.includes(ref)) refs.push(ref);
						}
					}
					const failed = await clearCredentialRefs(refs);
					mergeResidualOutcome(refs, failed, nextProviders);
					setRepairDraftChoices({});
					setCredentialTick((tick) => tick + 1);
					if (failed.length === 0 && editorClosed === false) setNotice(t('duplicateRepaired'));
				} catch (repairError) {
					setError(t('saveRefused'));
				} finally {
					endOperation(token);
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
				setError(null);
				setNotice(null);
				const liveProviders = writableConfig(configForm)?.providers;
				const latestDraft = operationGeneration.latestDraft;
				const currentIndex = latestDraft !== null && !latestDraft.isNew
					? indexOfProvider(Array.isArray(liveProviders) ? liveProviders : [], openIdentity)
					: -1;
				const latestRefs = latestDraft === null ? {} : credentialRefsOf(latestDraft);
				if (!Array.isArray(liveProviders) || latestDraft === null
					|| (ref !== latestRefs.credentialRef && ref !== latestRefs.extraCredentialRef)
					|| (!latestDraft.isNew && currentIndex === -1)) {
					setError(t('providerChanged'));
					return;
				}
				if (latestDraft.isNew && liveProviders.some((row) => row.id === latestDraft.id)) {
					setError(t('duplicateId'));
					return;
				}
				// Recheck ownership against the latest saved rows immediately before unset.
				// A new draft has no saved row of its own, so every stored row is an owner;
				// for an existing editor only its own current row is excluded.
				const otherRows = liveProviders.filter((_, index) => index !== currentIndex);
				if (credentialRefsInUse(otherRows).has(ref)) {
					setError(t('credentialRefChanged'));
					return;
				}
				const token = beginOperation();
				function targetStillCurrent() {
					if (token.draftId !== operationGeneration.draftId) return false;
					const latest = operationGeneration.latestDraft;
					const refs = credentialRefsOf(latest);
					if (ref !== refs.credentialRef && ref !== refs.extraCredentialRef) return false;
					const rows = writableConfig(configForm)?.providers;
					return latest.isNew || (Array.isArray(rows) && indexOfProvider(rows, openIdentity) !== -1);
				}
				try {
					const response = await remote.credentials.unset(ref);
					if (response?.ok === true) setCredentialTick((tick) => tick + 1);
					if (!targetStillCurrent()) return;
					if (!response.ok) setError(t('secretFailed'));
					else setNotice(t('credentialCleared'));
				} catch (clearError) {
					if (targetStillCurrent()) setError(t('secretFailed'));
				} finally {
					endOperation(token);
				}
			}

			/**
			 * Commit one global field through the same ordered form queue.
			 * @param {string} field - configuration field name.
			 * @param {unknown} fieldValue - the value to store.
			 * @returns {Promise<boolean|null>} null for an unchanged timeout, otherwise whether the Host accepted the write.
			 */
			async function commitGlobal(field, fieldValue) {
				const sequence = ++operationGeneration.globalWrites[field];
				const { draftId, epoch } = operationGeneration;
				const timeoutGeneration = timeoutEdit.generation;
				setGlobalFeedback((feedback) => ({ ...feedback, [field]: null }));
				let ok = false;
				try {
					ok = await queueConfigWrite(configForm, (current, mutate) => {
						if (!current || (field === 'defaultProvider' && !dedupeProvidersById(current.providers).some((row) => row.id === fieldValue))) return false;
						if (field === 'timeoutMs' && fieldValue === (current.timeoutMs ?? DEFAULT_TIMEOUT_MS)) return null;
						return mutate([{ op: 'set', path: [field], value: fieldValue }]);
					});
				} catch {
					// Transport rejection is also a failed global save.
				}
				const currentEdit = field !== 'timeoutMs' || timeoutGeneration === timeoutEdit.generation;
				if (ok !== null && sequence === operationGeneration.globalWrites[field]
					&& (!ok || (currentEdit && epoch === operationGeneration.epoch && draftId === operationGeneration.draftId))) {
					setGlobalFeedback((feedback) => ({ ...feedback, [field]: { draftId, error: !ok, fieldValue, timeoutGeneration } }));
				}
				return ok;
			}

			function updateModel(spec, index, key, value) {
				const models = spec.models.slice();
				const model = models[index];
				models[index] = { ...model, [key]: value };
				if (key === 'id' && value.trim() !== model.id.trim()) {
					delete models[index].dpSource;
					models[index].dpRow = {};
				}
				changeDraft({ ...spec, models });
			}

			if (snapshot === undefined) {
				return h('div', { className: 'dp-page' }, h('div', { className: 'dp-empty', role: 'alert' }, t('loadFailed')));
			}
			if (snapshot.status === 'loading') {
				return h('div', { className: 'dp-page' }, h('div', { className: 'dp-empty', role: 'status' }, t('loading')));
			}
			if (snapshot.status === 'unavailable') {
				return h('div', { className: 'dp-page' }, h('div', { className: 'dp-hint', role: 'alert' }, t('unavailable')));
			}

			const uniqueProviders = dedupeProvidersById(providers);
			const currentDefaultProvider = value !== undefined && typeof value.defaultProvider === 'string' ? value.defaultProvider : '';
			const hasValidDefaultProvider = currentDefaultProvider !== '' && uniqueProviders.some((provider) => provider.id === currentDefaultProvider);

			const globalRow = h('div', { className: 'dp-card' },
				h('div', { className: 'dp-section-label', style: { padding: '10px 14px 0' } }, t('globalTitle')),
				h('div', { className: 'dp-global' },
					h('div', { className: 'dp-field' },
						h('label', { htmlFor: 'dp-default-provider' }, t('defaultProvider')),
						h('select', {
							id: 'dp-default-provider',
							className: 'dp-select',
							value: hasValidDefaultProvider ? currentDefaultProvider : '',
							disabled: busy || !writable,
							onChange: (event) => {
								if (event.target.value !== '') void commitGlobal('defaultProvider', event.target.value);
							}
						},
							hasValidDefaultProvider
								? null
								: h('option', { value: '' }, t('noDefaultProvider')),
							uniqueProviders.map((provider) => h('option', { key: provider.id, value: provider.id }, provider.displayName))
						)
					),
					h('div', { className: 'dp-field' },
						h('label', { htmlFor: 'dp-timeout' }, t('timeoutMs')),
						h('input', {
							id: 'dp-timeout',
							className: 'dp-input',
							type: 'number',
							min: 1,
							max: MAX_TIMEOUT_MS,
							step: 1000,
							value: timeoutInput,
							disabled: busy || !writable,
							onChange: (event) => {
								timeoutEdit.dirty = true;
								timeoutEdit.generation += 1;
								setTimeoutInput(event.target.value);
							},
							onBlur: (event) => {
								if (!timeoutEdit.dirty) return;
								timeoutEdit.dirty = false;
								const baseline = timeoutEdit.pending?.value ?? readStoredTimeout();
								const next = Number(event.target.value);
								if (!isValidTimeout(next)) {
									setTimeoutInput(String(timeoutEdit.pending?.value ?? readSavedTimeout()));
									return;
								}
								const rounded = Math.round(next);
								setTimeoutInput(String(rounded));
								if (rounded === baseline) return;
								const pending = { value: rounded };
								timeoutEdit.pending = pending;
								void commitGlobal('timeoutMs', rounded).then(() => {
									if (timeoutEdit.pending !== pending) return;
									timeoutEdit.pending = null;
									if (!timeoutEdit.dirty) setTimeoutInput(String(readSavedTimeout()));
								});
							}
						})
					)
				)
			);

			/** Duplicate ids currently stored; drives the repair view below. */
			const duplicateIds = duplicateProviderIds(providers).filter(isProviderId);
			const invalidIndexes = providers.flatMap((provider, index) => isProviderId(provider.id) ? [] : [index]);
			const repairIdentity = JSON.stringify(providers.map(providerIdentity));
			/** Whether the flat create form (not an existing row editor) is open. */
			const adding = draft !== null && draft.isNew === true;

			const rows = providers.map((provider, index) => {
				const info = credentials[credentialRefsOf(provider).credentialRef];
				const state = credentialState(info);
				// The identity match resolves to one position in this snapshot.
				const isOpen = draft !== null && adding === false && openRow === index;
				const label = state.state === 'unset' ? t('credUnset') : state.state === 'env' ? t('credEnv') : t('credStored');
				return h('div', { key: 'provider-' + index },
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
					isOpen ? editorPanel() : null
				);
			});

			/**
			 * Build the repair view for a stored list that repeats a provider id.
			 * The runtime keeps the first row of an id and ignores the rest; this
			 * block lists each duplicate row with a content summary so the user
			 * can delete exactly the extra rows (R4 #5).
			 * @returns {object} React element tree.
			 */
			function duplicateRepairView() {
				const children = duplicateIds.length === 0 ? [] : [
					h('div', { key: 'title', className: 'dp-dup-title' }, t('duplicateRowsTitle')),
					h('div', { key: 'hint', className: 'dp-hint' }, t('duplicateRowsHint'))
				];
				for (const id of duplicateIds) {
					const groupChildren = [h('div', { key: 'id', className: 'dp-dup-id' }, id)];
					const choice = repairChoices[id];
					const chosen = choice?.identity === repairIdentity ? choice.index : undefined;
					const first = providers.findIndex((provider) => provider?.id === id);
					const showGrantWarning = Number.isInteger(chosen) && chosen !== first && hasSavedAgentGrants(providers[chosen]);
					const warningId = 'dp-dup-agent-warning-' + id;
					const groupRows = [];
					providers.forEach((provider, index) => {
						if (provider === null || typeof provider !== 'object' || provider.id !== id) return;
						groupRows.push({ provider, index });
					});
					const groupSummary = describeDuplicateGroup(groupRows);
					for (const { provider, index } of groupRows) {
						const chosenHere = Number.isInteger(chosen) && chosen === index;
						const marker = !Number.isInteger(chosen)
							? t('dedupeUndecided')
							: chosenHere ? t('dedupeKeep') : t('dedupeDelete');
						groupChildren.push(h('label', { key: 'row-' + index, className: 'dp-dup-row' + (chosenHere ? ' dp-dup-row-kept' : '') },
							h('input', {
								id: 'dp-dup-keep-' + index,
								type: 'radio',
								name: 'dp-dup-keep-' + id,
								className: 'dp-dup-radio',
								checked: chosenHere,
								'aria-describedby': chosenHere && showGrantWarning ? warningId : undefined,
								disabled: busy || !writable,
								onChange: () => setRepairDraftChoices((choices) => ({ ...choices, [id]: { index, identity: repairIdentity } }))
							}),
							h('span', { className: 'dp-dup-summary' }, groupSummary.byIndex.get(index)),
							h('span', { className: 'dp-dup-mark' }, marker)
						));
					}
					if (groupSummary.hasIdentical) {
						groupChildren.push(h('div', { key: 'identical', className: 'dp-hint' }, t('duplicateRowsIdentical')));
					}
					if (showGrantWarning) {
						groupChildren.push(h('div', { key: 'agent-warning', id: warningId, className: 'dp-hint', role: 'status' }, t('repairShadowedAgentGrants')));
					}
					children.push(h('div', { key: 'group-' + id, className: 'dp-dup-group' }, groupChildren));
				}
				if (invalidIndexes.length > 0) {
					children.push(h('div', { key: 'invalid', className: 'dp-dup-group' },
						h('div', { className: 'dp-dup-title' }, t('invalidRowsTitle')),
						h('div', { className: 'dp-hint' }, t('invalidRowsHint')),
						invalidIndexes.map((index) => h('div', { key: index, id: 'dp-invalid-provider-' + index, className: 'dp-dup-row' },
							h('span', { className: 'dp-dup-summary' }, String(providers[index].id ?? '') + ' · ' + providerSummary(providers[index])),
							h('span', { className: 'dp-dup-mark' }, t('dedupeDelete'))))
					));
				}
				children.push(h('div', { key: 'actions', className: 'dp-dup-actions' },
					h('button', {
						id: 'dp-dup-apply',
						type: 'button',
						className: 'dp-btn dp-btn-primary',
						disabled: busy || !writable,
						onClick: () => { void applyDuplicateRepair(); }
					}, t('dedupeApply')),
					duplicateIds.length === 0 ? null : h('button', {
						id: 'dp-dup-undo',
						type: 'button',
						className: 'dp-btn',
						disabled: busy || !writable || Object.keys(repairChoices).length === 0,
						onClick: () => { setRepairDraftChoices({}); setError(null); }
					}, t('dedupeUndo'))
				));
				return h('div', { id: 'dp-duplicate-providers', className: 'dp-dup' }, children);
			}

			const duplicateNotice = duplicateIds.length === 0 && invalidIndexes.length === 0 ? null : duplicateRepairView();

			/**
			 * Split the residual list against the *current* provider rows. A
			 * reference that a surviving row now reads (or that belongs to the
			 * credential center) is shown as retained, never as a pending delete,
			 * so a retry cannot revoke a value a new row just started using.
			 */
			const refsInUseNow = credentialRefsInUse(providers);
			const newDraftIdInUse = adding && providers.some((row) => row.id === draft.id);
			const activeResidualRefs = residualRefs.filter((ref) => !isSharedRef(ref) && !refsInUseNow.has(ref));
			const retainedResidualRefs = Array.from(new Set([
				...retainedRefs,
				...residualRefs.filter((ref) => isSharedRef(ref) || refsInUseNow.has(ref))
			]));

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
					state.state !== 'stored' || ref === undefined || (adding && (newDraftIdInUse || refsInUseNow.has(ref)))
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
							'aria-description': t('agentGrantReset'),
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
							'aria-label': t('removeModel') + ' ' + (index + 1),
							onClick: () => changeDraft({ ...spec, models: spec.models.filter((_, position) => position !== index) })
						}, '🗑')
					));
			}

			/**
			 * Build the block shown while a saved configuration still has staged
			 * credential writes to retry. Only reference names are rendered; the
			 * staged values stay in the password inputs and in component state.
			 * @returns {object|null} React element tree, or null when nothing failed.
			 */
			function credentialSaveFailureBlock() {
				if (credentialSaveFailures.length === 0) return null;
				return h('div', { id: 'dp-credential-save-failed', className: 'dp-error', role: 'alert' },
					h('div', null, t('credentialSaveFailed')),
					h('div', { className: 'dp-residual-refs' }, credentialSaveFailures.map((item) => h('code', { key: item.field + ':' + item.ref }, item.ref))),
					h('button', {
						id: 'dp-retry-credential-save',
						type: 'button',
						className: 'dp-btn',
						disabled: busy || !writable || !canRetryCredentials,
						onClick: () => { void retryCredentialSave(); }
					}, t('retryCredentialSave'))
				);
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
								disabled: !writable || busy,
								onChange: (event) => changeDraft({ ...draft, id: event.target.value })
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
								onChange: (event) => changeDraft({ ...draft, displayName: event.target.value })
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
								onChange: (event) => changeDraft({ ...draft, baseUrl: event.target.value })
							})
						),
						h('div', { className: 'dp-field' },
							h('label', { htmlFor: 'dp-new-endpoint' }, t('endpoint')),
							h('input', {
								id: 'dp-new-endpoint',
								className: 'dp-input',
								type: 'text',
								value: draft.endpoint,
								disabled: !writable,
								onChange: (event) => changeDraft({ ...draft, endpoint: event.target.value })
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
							onChange: sensitiveInputHandler('secret', setSecret),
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
							onChange: sensitiveInputHandler('accountId', setAccountId),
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
								onClick: () => changeDraft({ ...draft, models: draft.models.concat([{ label: '', id: '' }]) })
							}, t('addModel'))
						)
					),
					credentialSaveFailureBlock(),
					error !== null ? h('div', { className: 'dp-error', role: 'alert' }, error) : null,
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
						onChange: sensitiveInputHandler('secret', setSecret),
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
						onChange: sensitiveInputHandler('accountId', setAccountId),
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
									onChange: (event) => changeDraft({ ...draft, displayName: event.target.value })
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
									onChange: (event) => changeDraft({ ...draft, baseUrl: event.target.value })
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
									onChange: (event) => changeDraft({ ...draft, endpoint: event.target.value })
								})
							),
							h('div', { className: 'dp-field' },
								h('label', { htmlFor: 'dp-retry' }, t('retryPolicy')),
								h('select', {
									id: 'dp-retry',
									className: 'dp-select',
									value: draft.retryPolicy,
									disabled: !writable,
									onChange: (event) => changeDraft({ ...draft, retryPolicy: event.target.value })
								}, RETRY_POLICIES.map((policy) => h('option', { key: policy, value: policy }, t(policy === 'none' ? 'retryNone' : policy === 'aggressive' ? 'retryAggressive' : 'retryDefault'))))
							)
						)
					)
				);

				const modelRows = modelRowList(draft, t('noModelsEditor'));

				return h('div', { className: 'dp-panel' },
					credentialFields,
					customGroup,
					h('div', { className: 'dp-models' },
						h('div', { className: 'dp-section-label', style: { padding: 0 } }, t('models')),
						modelRows,
						hasDuplicateModelIds(draft.models) ? h('div', { className: 'dp-hint' }, t('duplicateModelId')) : null,
						h('div', { className: 'dp-footer' },
							h('button', {
								type: 'button',
								className: 'dp-btn',
								disabled: !writable,
								onClick: () => changeDraft({ ...draft, models: draft.models.concat([{ label: '', id: '' }]) })
							}, t('addModel'))
						)
					),
					credentialSaveFailureBlock(),
					error !== null ? h('div', { className: 'dp-error', role: 'alert' }, error) : null,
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

			/**
			 * Build the independent Agent-access section after the provider list and
			 * add chooser: a labelled switch row, a fieldset of saved models grouped by
			 * provider, and the section's own Save/Cancel and feedback. Only saved
			 * models appear; conflict rows can revoke an existing grant but cannot be
			 * newly checked, and switching the gate off keeps every check disabled.
			 * @returns {object} React element tree.
			 */
			function agentAccessSection() {
				const listDisabled = !writable || busy || !agentSwitchOn || visibleCommittedGrant !== null;
				const groups = [];
				for (const row of agentRows) {
					let group = groups.find((entry) => entry.providerIndex === row.providerIndex);
					if (group === undefined) {
						group = { providerIndex: row.providerIndex, providerName: row.providerName, rows: [] };
						groups.push(group);
					}
					group.rows.push(row);
				}
				const feedback = agentError !== null ? t(agentError) : null;
				const scroller = h('div', {
					id: 'dp-agent-models-scroll',
					className: 'dp-agent-scroll',
					role: 'group',
					'aria-labelledby': 'dp-agent-models-legend',
					tabIndex: 0
				}, groups.length === 0
					? h('div', { className: 'dp-agent-empty' }, t('agentModelsEmpty'))
					: groups.map((group) => h('div', {
						key: group.providerIndex,
						className: 'dp-agent-group',
						role: 'group',
						'aria-labelledby': 'dp-agent-provider-' + group.providerIndex
					},
						h('div', { id: 'dp-agent-provider-' + group.providerIndex, className: 'dp-agent-provider' }, group.providerName),
						group.rows.map((row) => {
							const checked = displayedGrant !== null && Object.hasOwn(displayedGrant.checks, row.key)
								? displayedGrant.checks[row.key] : row.checked;
							const conflictLocked = row.conflict && row.checked !== true;
							const disabled = listDisabled || conflictLocked;
							const controlId = 'dp-agent-check-' + row.key.replace(':', '-');
							const savedGrantId = showAgentRetryStatus && checked !== row.checked ? controlId + '-effective' : undefined;
							return h('label', {
								key: row.key,
								htmlFor: controlId,
								className: 'dp-agent-row' + (disabled ? ' dp-agent-row-disabled' : '')
							},
								h('input', {
									id: controlId,
									type: 'checkbox',
									className: 'dp-agent-check',
									checked,
									disabled,
									'aria-label': row.modelLabel + ' · ' + row.meta,
									'aria-describedby': savedGrantId,
									'aria-description': row.conflict ? t('agentConflictHint') : undefined,
									title: row.conflict ? t('agentConflictHint') : undefined,
									onChange: (event) => {
										if (disabled || !writable || busy) return;
										const nextChecked = event.target.checked;
										updateAgentDraft((state) => {
											if (!state.switchOn) return state;
											return { ...state, checks: { ...state.checks, [row.key]: nextChecked } };
										});
									}
								}),
								h('span', { className: 'dp-agent-text' },
									h('span', { className: 'dp-agent-model' }, row.modelLabel),
									h('span', { className: 'dp-agent-meta' }, row.meta),
									savedGrantId === undefined ? null : h('span', { id: savedGrantId, className: 'dp-agent-meta' },
										t(row.checked ? 'agentEffectiveGranted' : 'agentEffectiveNotGranted'))
								)
							);
						})
					)));
				return h('div', { id: 'dp-agent-access', className: 'dp-card dp-agent-card' },
					h('div', { className: 'dp-agent-head' },
						h('label', {
							id: 'dp-agent-switch-label',
							htmlFor: 'dp-agent-calls-enabled',
							className: 'dp-agent-switch-title'
						}, t('agentEnabled')),
						h('input', {
							id: 'dp-agent-calls-enabled',
							type: 'checkbox',
							role: 'switch',
							className: 'dp-agent-switch',
							checked: agentSwitchOn,
							disabled: !writable || busy || visibleCommittedGrant !== null,
							'aria-labelledby': 'dp-agent-switch-label',
							'aria-describedby': [showAgentRetryStatus ? 'dp-agent-retry-status' : null,
								agentSwitchOn ? null : 'dp-agent-off-hint'].filter(Boolean).join(' ') || undefined,
							onChange: (event) => {
								if (!writable || busy || visibleCommittedGrant !== null) return;
								const nextOn = event.target.checked;
								updateAgentDraft((state) => ({ ...state, switchOn: nextOn }));
							}
						})
					),
					showAgentRetryStatus ? h('div', { id: 'dp-agent-retry-status', className: 'dp-agent-off-hint', role: 'status' },
						t(savedSwitchOn ? 'agentEffectiveOn' : 'agentEffectiveOff')) : null,
					agentSwitchOn ? null : h('div', { id: 'dp-agent-off-hint', className: 'dp-agent-off-hint' }, t('agentOffHint')),
					h('fieldset', {
						id: 'dp-agent-models',
						className: 'dp-agent-fieldset',
						disabled: listDisabled,
						'aria-disabled': listDisabled || undefined
					},
						h('legend', { id: 'dp-agent-models-legend', className: 'dp-agent-legend' }, t('agentModelsLegend')),
						scroller
					),
					h('div', { className: 'dp-agent-footer' },
						h('button', {
							id: 'dp-agent-save',
							type: 'button',
							className: 'dp-btn dp-btn-primary',
							disabled: busy || !writable || !agentDirty || visibleCommittedGrant !== null,
							onClick: () => { void saveAgentSettings(); }
						}, agentSaving ? t('saving') : t('save')),
							h('button', {
								id: 'dp-agent-cancel',
								type: 'button',
								className: 'dp-btn',
								disabled: busy || agentSaving || grantDraft === null || visibleCommittedGrant !== null,
								onClick: cancelAgentDraft
							}, t('cancel')),
						feedback !== null
							? h('div', { id: 'dp-agent-feedback', className: 'dp-error', role: 'alert' }, feedback)
							: agentNotice !== null ? h('div', { id: 'dp-agent-feedback', className: 'dp-ok', role: 'status' }, agentNotice) : null
					)
				);
			}

			return h('div', { className: 'dp-page' },
				h('div', { className: 'dp-head' },
					h('div', { className: 'dp-title' }, t('title')),
					h('div', { className: 'dp-hint' }, t('description'))
				),
				globalRow,
				Object.entries(globalFeedback).map(([field, feedback]) => feedback && (feedback.error || (feedback.draftId === operationGeneration.draftId
					&& (field !== 'timeoutMs' || (feedback.timeoutGeneration === timeoutEdit.generation && feedback.fieldValue === storedTimeout))))
					? h('div', { key: field, className: feedback.error ? 'dp-error' : 'dp-ok', role: feedback.error ? 'alert' : 'status' },
						t(field) + ' · ', t(feedback.error ? 'saveRefused' : 'globalSaved')) : null),
				h('div', { className: 'dp-section' },
					h('div', { className: 'dp-section-label' }, t('providersTitle')),
					duplicateNotice,
					h('div', { className: 'dp-card' },
						rows.length === 0 && adding === false ? h('div', { className: 'dp-empty' }, t('noProviders')) : rows,
						adding ? newProviderForm() : draft !== null && openRow === -1 ? editorPanel() : null
					)
				),
				credentialError !== null ? h('div', { className: 'dp-error', role: 'alert' }, credentialError) : null,
				activeResidualRefs.length === 0 && retainedResidualRefs.length === 0 ? null : h('div', {
					id: 'dp-residual-credentials',
					className: activeResidualRefs.length > 0 ? 'dp-error' : 'dp-ok',
					role: activeResidualRefs.length > 0 ? 'alert' : 'status'
				},
					activeResidualRefs.length === 0 ? null : h('div', null, t('credentialCleanupFailed')),
					activeResidualRefs.length === 0 ? null : h('div', { className: 'dp-residual-refs' }, activeResidualRefs.map((ref) => h('span', { key: 'active-' + ref },
						h('code', null, ref),
						' ',
						h('span', { className: 'dp-dup-mark' }, t('credentialToClearBadge'))
					))),
					retainedResidualRefs.length === 0 ? null : h('div', null,
						h('div', null, t('credentialCleanupRetained')),
						h('div', { id: 'dp-retained-credentials', className: 'dp-residual-refs' }, retainedResidualRefs.map((ref) => h('span', { key: 'retained-' + ref },
							h('code', null, ref),
							' ',
							h('span', { className: 'dp-dup-mark' }, t('credentialRetainedBadge'))
						))),
						h('button', {
							id: 'dp-retained-dismiss',
							type: 'button',
							className: 'dp-btn',
							disabled: busy || !writable,
							onClick: () => {
								setRetainedRefs([]);
								setResidualRefs(residualRefs.filter((ref) => !retainedResidualRefs.includes(ref)));
							}
						}, t('credentialCleanupDismiss'))
					),
					activeResidualRefs.length === 0 ? null : h('button', {
						id: 'dp-retry-cleanup',
						type: 'button',
						className: 'dp-btn',
						disabled: busy || !writable,
						onClick: () => { void retryCredentialCleanup(); }
					}, t('retryCredentialCleanup'))
				),
				notice === 'credentialInputsUnsaved' ? h('div', { className: 'dp-hint', role: 'status' }, t(notice)) : null,
				notice !== null && notice !== 'credentialInputsUnsaved' && error === null && credentialSaveFailures.length === 0
					? h('div', { className: 'dp-ok', role: 'status' }, notice) : null,
				error !== null && draft === null ? h('div', { className: 'dp-error', role: 'alert' }, error) : null,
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
				),
				agentAccessSection()
			);
		}

		/* ================================================================== *
		 * M4: right-sidebar tab + decision panel
		 * ================================================================== */

		/** Registry id, also the key of both tab slots (body and title). */
		const PANEL_TAB_ID = 'dsh-decision-console';
		/** Tab type discriminator; `sidebarRight.openTab(kind)` names this. */
		const PANEL_TAB_KIND = 'decision-playground';
		/**
		 * Shared channel the Host registers the bridge on. The Host publishes one
		 * exact Fetch route at `/api/decision-playground/run`; `connection.rpc.call`
		 * posts `<channel>/<endpoint>`, so the pair below resolves to that path.
		 */
		const RUN_CHANNEL = '/api';
		/** The one endpoint the Host bridge accepts (decides the exact route path). */
		const RUN_ENDPOINT = 'decision-playground/run';
		/** Question id grammar shared with the Host (`QUESTION_ID_PATTERN`). */
		const QUESTION_ID_PATTERN = /^[A-Za-z0-9_.-]{1,100}$/;
		/** The three question types the panel can edit. */
		const QUESTION_TYPES = ['noul', 'choice', 'score'];
		/** Error code -> locale key. The panel renders copy, never provider text. */
		const ERROR_COPY = {
			'bad-request': 'errBadRequest',
			'bad-config': 'errBadConfig',
			'credential-missing': 'errCredentialMissing',
			'invalid-credential': 'errInvalidCredential',
			'rate-limited': 'errRateLimited',
			'timeout': 'errTimeout',
			'cancelled': 'errCancelled',
			'network': 'errNetwork',
			'bad-response': 'errBadResponse',			'provider-error': 'errProviderError',
			'bridge-unavailable': 'errBridge',
			'bridge-transport': 'errBridge',
			'bridge-failure': 'errUnknown',
			'internal': 'errUnknown',
			'gateway/bad-request': 'errBadRequest',
			'not-found': 'errUnknown'
		};
		/** `createWebConnectionRpc.call` prefixes a rejected response with this text. */
		const BRIDGE_TRANSPORT_PATTERN = /^transport failure\b/i;
		/** HTTP status inside `transport failure for <channel>/<endpoint>: HTTP <status>`. */
		const BRIDGE_HTTP_STATUS_PATTERN = /HTTP\s+(\d{3})\b/;
		/** Bound the diagnostic retained for one failed bridge call. */
		const BRIDGE_DIAGNOSTIC_LIMIT = 300;

		/**
		 * Turn a thrown `connection.rpc.call` rejection into a failure the result
		 * pane can render without losing the transport reason. The transport layer
		 * throws `transport failure for <channel>/<endpoint>: HTTP <status>` for a
		 * non-2xx response and arbitrary errors for envelope/protocol problems;
		 * both used to collapse into `bridge-unavailable`, which hid a 404 route
		 * mismatch. The panel still shows localized copy, while `message` and
		 * `details` keep the technical reason (and `details.status` the HTTP code)
		 * for diagnosis. Credential-looking fragments are redacted and nothing
		 * from the Host's provider error text is rendered.
		 * @param {unknown} error - the rejection from `bridge.run`.
		 * @returns {object} `{ code, message, details }` in the bridge failure shape.
		 */
		function bridgeCallFailure(error) {
			const record = error !== null && typeof error === 'object' ? error : undefined;
			const name = record !== undefined && typeof record.name === 'string' ? record.name : 'Error';
			const raw = record !== undefined && typeof record.message === 'string'
				? record.message
				: String(error === null || error === undefined ? 'bridge failed' : error);
			const message = raw
				.replace(/((?:token|api[_-]?key|secret|authorization)\s*[=:]\s*)\S+/gi, '$1<redacted>')
				.slice(0, BRIDGE_DIAGNOSTIC_LIMIT);
			const status = Number((BRIDGE_HTTP_STATUS_PATTERN.exec(raw) ?? [])[1]);
			const details = { name, reason: message };
			if (Number.isFinite(status)) details.status = status;
			return {
				code: BRIDGE_TRANSPORT_PATTERN.test(raw) ? 'bridge-transport' : 'bridge-failure',
				message,
				details
			};
		}

		/**
		 * Build one empty question card. Type-specific rows are kept even for
		 * Noul, so switching type back and forth does not lose typed values.
		 * @param {string} id - suggested question id.
		 * @param {string} [type] - initial type.
		 * @returns {object} one card.
		 */
		function blankQuestion(id, type = 'noul') {
			return {
				id,
				type,
				instructions: '',
				criteria: [{ key: '', description: '' }],
				levels: ['']
			};
		}

		/**
		 * Pick an unused `qN` id for a new card.
		 * @param {object[]} cards - current cards.
		 * @returns {string} an unused id.
		 */
		function nextQuestionId(cards) {
			const used = new Set(cards.map((card) => String(card.id === undefined || card.id === null ? '' : card.id).trim()));
			for (let index = 1; ; index += 1) {
				const candidate = 'q' + index;
				if (!used.has(candidate)) return candidate;
			}
		}

		/**
		 * Switch one card's type, seeding the type-specific rows on first use.
		 * @param {object} card - the card.
		 * @param {string} type - new type.
		 * @returns {object} a new card.
		 */
		function withQuestionType(card, type) {
			return {
				...card,
				type,
				criteria: card.criteria.length === 0 ? [{ key: '', description: '' }] : card.criteria,
				levels: card.levels.length === 0 ? [''] : card.levels
			};
		}

		/**
		 * Copy cards before they become a run snapshot, so edits after the
		 * request do not rewrite the result view.
		 * @param {object[]} cards - current cards.
		 * @returns {object[]} detached cards.
		 */
		function snapshotCards(cards) {
			return cards.map((card) => ({
				...card,
				id: String(card.id === undefined || card.id === null ? '' : card.id).trim(),
				instructions: String(card.instructions === undefined || card.instructions === null ? '' : card.instructions).trim(),
				criteria: card.criteria.map((row) => ({ ...row })),
				levels: card.levels
					.map((level) => String(level === undefined || level === null ? '' : level).trim())
					.filter((level) => level !== '')
			}));
		}

		/**
		 * Read a provider's model catalog as usable entries.
		 * @param {object|undefined} provider - one provider row.
		 * @returns {object[]} entries with a non-empty id.
		 */
		function modelEntriesOf(provider) {
			if (provider === undefined || provider === null || !Array.isArray(provider.models)) return [];
			const entries = new Map();
			for (const entry of provider.models) {
				const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
				if (id !== '' && !entries.has(id)) entries.set(id, { ...entry, id });
			}
			return [...entries.values()];
		}

		/**
		 * Choose the model a provider should select when the caller has no live
		 * selection: its remembered model, else the first catalog entry.
		 * @param {object|undefined} provider - provider row.
		 * @param {object} defaultModels - saved provider id -> model id.
		 * @param {string} current - current selection.
		 * @returns {string} a model id, or the empty string.
		 */
		function modelIdFor(provider, defaultModels, current) {
			const entries = modelEntriesOf(provider);
			if (entries.some((entry) => entry.id === current)) return current;
			const stored = provider === undefined ? undefined : defaultModels[provider.id];
			const remembered = typeof stored === 'string' ? stored.trim() : '';
			if (entries.some((entry) => entry.id === remembered)) return remembered;
			return entries.length === 0 ? '' : entries[0].id;
		}

		/**
		 * Convert the panel's cards into the object map the shared operation
		 * takes. Validation happens here so one bad question never becomes a
		 * provider request.
		 * @param {object[]} cards - question cards.
		 * @returns {{ok: true, value: object}|{ok: false, error: string}} the map or a locale key.
		 */
		function questionsToRecord(cards) {
			// Own-key storage: a null-prototype map keeps a legal question id such
			// as `__proto__` or `constructor` as a serialized key instead of
			// silently touching the prototype (R1 #9).
			const record = Object.create(null);
			const seen = new Set();
			for (const card of cards) {
				const id = String(card.id === undefined || card.id === null ? '' : card.id).trim();
				if (!QUESTION_ID_PATTERN.test(id) || seen.has(id)) {
					return { ok: false, error: 'invalidQuestionId' };
				}
				seen.add(id);
				const instructions = String(card.instructions === undefined || card.instructions === null ? '' : card.instructions).trim();
				if (instructions === '') return { ok: false, error: 'missingInstructions' };
				const question = { type: card.type, instructions };
				if (card.type === 'choice') {
					// Same own-key rule for option keys such as `__proto__` (R1 #9).
					const criteria = Object.create(null);
					const keys = new Set();
					for (const row of card.criteria) {
						const key = String(row.key === undefined || row.key === null ? '' : row.key).trim();
						const description = String(row.description === undefined || row.description === null ? '' : row.description).trim();
						if (key === '') {
							if (description === '') continue;
							return { ok: false, error: 'missingOptions' };
						}
						if (keys.has(key)) return { ok: false, error: 'duplicateOption' };
						keys.add(key);
						criteria[key] = description;
					}
					if (keys.size === 0) return { ok: false, error: 'missingOptions' };
					question.criteria = criteria;
				}
				if (card.type === 'score') {
					const levels = card.levels
						.map((level) => String(level === undefined || level === null ? '' : level).trim())
						.filter((level) => level !== '');
					if (levels.length === 0) return { ok: false, error: 'missingLevels' };
					if (levels.length < 2) return { ok: false, error: 'tooFewLevels' };
					question.levels = levels;
				}
				record[id] = question;
			}
			return { ok: true, value: record };
		}

		/**
		 * Build the shared-operation payload for one panel run.
		 * @param {string} state - state text.
		 * @param {object[]} cards - question cards.
		 * @param {string} providerId - selected provider id.
		 * @param {string} modelId - selected model id.
		 * @returns {{ok: true, value: object}|{ok: false, error: string}} payload or a locale key.
		 */
		function buildRunPayload(state, cards, providerId, modelId) {
			const questions = questionsToRecord(cards);
			if (!questions.ok) return questions;
			return { ok: true, value: { state: typeof state === 'string' ? state : '', questions: questions.value, provider: providerId, model: modelId } };
		}

		/**
		 * Map one answer onto the values a renderer needs, without trusting the
		 * answer beyond finite numbers and string labels.
		 * @param {object} card - the question card used for the run.
		 * @param {object|undefined} answer - normalized answer for this id.
		 * @returns {object} a view model.
		 */
		function resultForQuestion(card, answer) {
			if (answer === undefined || answer === null || typeof answer !== 'object') {
				return { kind: card.type, missing: true };
			}
			const confidence = typeof answer.confidence === 'number' && Number.isFinite(answer.confidence)
				? answer.confidence
				: undefined;
			if (card.type === 'choice') {
				// Keyed by the option name, which may legally be `__proto__` (R1 #9).
				const criteria = Object.create(null);
				for (const row of card.criteria) {
					const key = String(row.key === undefined ? '' : row.key).trim();
					if (key !== '') criteria[key] = row.description === undefined ? '' : row.description;
				}
				const probabilities = answer.probabilities !== null && typeof answer.probabilities === 'object' ? answer.probabilities : {};
				const keys = [];
				for (const key of Object.keys(criteria)) keys.push(key);
				for (const key of Object.keys(probabilities)) if (!keys.includes(key)) keys.push(key);
				const selected = typeof answer.choice === 'string' ? answer.choice : undefined;
				if (selected !== undefined && !keys.includes(selected)) keys.push(selected);
				const options = keys.map((key) => {
					const rawProb = Object.hasOwn(probabilities, key) ? probabilities[key] : undefined;
					return {
						key,
						label: criteria[key] === undefined ? '' : criteria[key],
						probability: typeof rawProb === 'number' && Number.isFinite(rawProb) ? rawProb : undefined,
						selected: key === selected
					};
				});
				options.sort((left, right) => (right.probability === undefined ? -1 : right.probability)
					- (left.probability === undefined ? -1 : left.probability));
				return { kind: 'choice', selected, options, confidence };
			}
			if (card.type === 'score') {
				const probabilities = answer.probabilities !== null && typeof answer.probabilities === 'object' ? answer.probabilities : {};
				const legend = answer.legend !== null && typeof answer.legend === 'object' ? answer.legend : {};
				const keys = [];
				for (const key of Object.keys(probabilities)) keys.push(key);
				for (const key of Object.keys(legend)) if (!keys.includes(key)) keys.push(key);
				keys.sort((left, right) => {
					const leftNumber = Number(left);
					const rightNumber = Number(right);
					if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber - rightNumber;
					return String(left).localeCompare(String(right));
				});
				return {
					kind: 'score',
					score: typeof answer.score === 'number' && Number.isFinite(answer.score) ? answer.score : undefined,
					levels: keys.map((key) => {
						const rawLegend = Object.hasOwn(legend, key) ? legend[key] : undefined;
						const rawProb = Object.hasOwn(probabilities, key) ? probabilities[key] : undefined;
						return {
							key,
							label: typeof rawLegend === 'string' ? rawLegend : (card.levels[Number(key)] === undefined ? String(key) : card.levels[Number(key)]),
							probability: typeof rawProb === 'number' && Number.isFinite(rawProb) ? rawProb : undefined
						};
					}),
					confidence
				};
			}
			return {
				kind: 'noul',
				probability: typeof answer.noul === 'number' && Number.isFinite(answer.noul) ? answer.noul : undefined,
				confidence
			};
		}

		/**
		 * Human copy for one failure code.
		 * @param {object} error - `{ code, message, details }` from the bridge.
		 * @param {Function} t - locale binder.
		 * @returns {string} localized text.
		 */
		function decisionErrorText(error, t) {
			const code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : undefined;
			const key = code !== undefined && Object.hasOwn(ERROR_COPY, code) ? ERROR_COPY[code] : undefined;
			return t(key === undefined ? 'errUnknown' : key);
		}

		/** @param {unknown} usage - provider usage object. @returns {object[]} flat display entries. */
		function usageEntries(usage) {
			if (usage === null || typeof usage !== 'object') return [];
			const entries = [];
			for (const [key, value] of Object.entries(usage)) {
				if (typeof value === 'number' || typeof value === 'string') entries.push({ key, value });
				else if (value !== null && typeof value === 'object') {
					for (const [innerKey, innerValue] of Object.entries(value)) {
						if (typeof innerValue === 'number' || typeof innerValue === 'string') entries.push({ key: innerKey, value: innerValue });
					}
				}
			}
			return entries.slice(0, 12);
		}

		/** @param {number|undefined} value - probability. @returns {string} three-decimal copy. */
		function probabilityText(value) {
			return value === undefined ? '—' : value.toFixed(3);
		}

		/**
		 * One probability bar.
		 * @param {string} key - React key.
		 * @param {string} label - left label.
		 * @param {string} valueText - right value copy.
		 * @param {number|undefined} probability - bar width input, 0..1.
		 * @param {object|null} badge - optional selected badge.
		 * @returns {object} React element.
		 */
		function probabilityBar(key, label, valueText, probability, badge) {
			const width = probability === undefined ? 0 : Math.max(0, Math.min(100, probability * 100));
			return h('div', { className: 'dp-bar', key },
				h('div', { className: 'dp-bar-fill', style: { width: width + '%' } }),
				h('div', { className: 'dp-bar-label' },
					h('span', null, label, badge === null || badge === undefined ? null : badge),
					h('span', { className: 'dp-bar-value' }, valueText)
				)
			);
		}

		/**
		 * Body of one answer: per-type rendering plus confidence.
		 * @param {object} props - card, answer, t.
		 * @returns {object} React element.
		 */
		function AnswerBlock({ card, answer, t }) {
			const model = resultForQuestion(card, answer);
			const body = [];
			if (model.missing === true) {
				body.push(h('div', { className: 'dp-answer-instructions', key: 'missing' }, t('noAnswer')));
			} else if (model.kind === 'noul') {
				body.push(probabilityBar('noul', t('probability'), probabilityText(model.probability), model.probability, null));
			} else if (model.kind === 'choice') {
				for (const option of model.options) {
					body.push(probabilityBar('choice-' + option.key,
						option.label === '' ? option.key : option.key + ' · ' + option.label,
						probabilityText(option.probability),
						option.probability,
						option.selected ? h('span', { className: 'dp-chip dp-chip-strong' }, t('selected')) : null));
				}
				if (model.options.length === 0) body.push(h('div', { className: 'dp-answer-instructions', key: 'no-options' }, t('noAnswer')));
			} else if (model.kind === 'score') {
				body.push(h('div', { className: 'dp-answer-value', key: 'score' },
					h('span', { className: 'dp-answer-instructions' }, t('scoreLabel') + ' '),
					model.score === undefined ? '—' : model.score.toFixed(3)));
				for (const level of model.levels) {
					body.push(probabilityBar('level-' + level.key, level.label, probabilityText(level.probability), level.probability, null));
				}
			}
			if (model.confidence !== undefined) {
				body.push(h('div', { className: 'dp-run-meta', key: 'confidence' },
					h('span', { className: 'dp-chip' }, t('confidence') + ' ' + model.confidence.toFixed(3))));
			}
			return h('section', { className: 'dp-answer' },
				h('div', { className: 'dp-answer-head' },
					h('span', { className: 'dp-answer-id' }, card.id),
					h('span', { className: 'dp-chip' }, card.type)),
				h('div', { className: 'dp-answer-instructions' }, card.instructions),
				body
			);
		}

		/**
		 * Result pane: error copy, run facts, one block per requested question,
		 * then usage.
		 * @param {object} props - run snapshot and locale binder.
		 * @returns {object} React element.
		 */
		function ResultPane({ run, running, t }) {
			if (running === true) return h('div', { className: 'dp-results-empty', role: 'status' }, t('resultsPending'));
			if (run === null) return h('div', { className: 'dp-results-empty' }, t('resultsEmpty'));
			if (run.error !== undefined) {
				const status = run.error.details !== null && typeof run.error.details === 'object' && typeof run.error.details.status === 'number'
					? run.error.details.status
					: undefined;
				return h('div', { className: 'dp-results-error', role: 'alert' },
					h('div', { className: 'dp-error' }, decisionErrorText(run.error, t)),
					h('div', { className: 'dp-run-meta' },
						h('span', { className: 'dp-chip' }, String(run.error.code === undefined ? 'error' : run.error.code)),
						status === undefined ? null : h('span', { className: 'dp-chip' }, t('status') + ' ' + status)
					)
				);
			}
			const value = run.value !== null && typeof run.value === 'object' ? run.value : {};
			const answers = Array.isArray(value.answers) ? value.answers : [];
			const byId = new Map(answers.filter((answer) => answer !== null && typeof answer === 'object').map((answer) => [answer.id, answer]));
			const meta = [];
			if (typeof value.provider === 'string') meta.push(h('span', { className: 'dp-chip dp-chip-strong', key: 'provider' }, value.provider));
			if (typeof value.model === 'string') meta.push(h('span', { className: 'dp-chip', key: 'model' }, value.model));
			if (typeof value.latencyMs === 'number' && Number.isFinite(value.latencyMs)) meta.push(h('span', { className: 'dp-chip', key: 'latency' }, t('latency') + ' ' + value.latencyMs + ' ms'));
			if (typeof value.attempts === 'number' && Number.isFinite(value.attempts)) meta.push(h('span', { className: 'dp-chip', key: 'attempts' }, t('attempts') + ' ' + value.attempts));
			if (typeof value.status === 'number' && Number.isFinite(value.status)) meta.push(h('span', { className: 'dp-chip', key: 'status' }, t('status') + ' ' + value.status));
			const usage = usageEntries(value.usage).map((entry) => h('span', { className: 'dp-chip', key: 'usage-' + entry.key }, entry.key + ' ' + String(entry.value)));
			const blocks = Array.isArray(run.questions)
				? run.questions.map((card, index) => h(AnswerBlock, { key: index, card, answer: byId.get(card.id), t }))
				: [];
			return h('div', null,
				meta.length === 0 ? null : h('div', { className: 'dp-run-meta' }, meta),
				blocks,
				usage.length === 0 ? null : h('div', null,
					h('div', { className: 'dp-section-label', style: { padding: '10px 0 4px' } }, t('usage')),
					h('div', { className: 'dp-run-meta' }, usage))
			);
		}

		/**
		 * Tab chip title.
		 * @param {object} props - locale binder.
		 * @returns {object} React element.
		 */
		function DecisionPanelTitle({ t }) {
			return h('span', { className: 'dp-tab-title' }, t('tabTitle'));
		}

		/**
		 * The right-sidebar panel: provider/model toolbar, state, question cards,
		 * and the result pane. It reads configuration through the same form the
		 * settings page uses and sends runs through the Host RPC bridge.
		 * @param {object} props - configForm, bridge, sessionId, t.
		 * @returns {object} React element.
		 */
		function DecisionPanel(props) {
			const { configForm, bridge, t } = props;
			const [selection] = useState(() => ({ provider: null, model: null }));
			const [providerSelection, renderProviderSelection] = useState(null);
			const [modelSelection, renderModelSelection] = useState(null);
			const [cards, setCards] = useState(() => [blankQuestion('q1')]);
			const [stateText, setStateText] = useState('');
			const [running, setRunning] = useState(false);
			const [errorKey, setErrorKey] = useState(null);
			const [lastRun, setLastRun] = useState(null);
			/** Controller of the run in flight; the submit button aborts it while running. */
			const runAbort = useRef(null);
			const [lifecycle] = useState(() => {
				const initial = configForm.getSnapshot();
				const rows = panelProviders(initial?.status === 'ready' ? initial.value : undefined);
				return {
					rows: new Map(rows.map((row) => [row.id, JSON.stringify(draftOf(row, false))])),
					generations: new Map(rows.map((row) => [row.id, 1]))
				};
			});
			const [selectionLifecycle] = useState(() => {
				const initial = configForm.getSnapshot();
				const config = initial?.status === 'ready' ? initial.value : undefined;
				const raw = Array.isArray(config?.providers) ? config.providers : [];
				const rows = panelProviders(config);
				return {
					raw: raw.slice(),
					effective: new Map(rows.map((row) => [row.id, { rawIndex: raw.indexOf(row) }])),
					generations: new Map(rows.map((row) => [row.id, 1])),
					consumedRecord: null
				};
			});
			const snapshot = useSnapshot(configForm, observeProviders);
			const value = snapshot?.status === 'ready' ? snapshot.value : undefined;
			const providers = panelProviders(value);
			const defaultModels = value !== undefined && value.defaultModels !== null && typeof value.defaultModels === 'object' ? value.defaultModels : {};
			const writable = snapshot !== undefined && snapshot.writable === true;

			function panelProviders(config) {
				return dedupeProvidersById(config?.providers).filter((provider) => isProviderId(provider.id));
			}


			function selectProvider(rows, preferred, fallback) {
				return rows.find((row) => row.id === preferred) ?? rows.find((row) => row.id === fallback) ?? rows[0];
			}

			function isLiveSelection(target) {
				return target !== null
					&& selectionLifecycle.effective.has(target.providerId)
					&& selectionLifecycle.generations.get(target.providerId) === target.generation;
			}

			function setProviderSelection(next) {
				selection.provider = next;
				renderProviderSelection(next);
			}

			function setModelSelection(next) {
				selection.model = next;
				renderModelSelection(next);
			}

			function observeProviders(next) {
				const config = next?.status === 'ready' ? next.value : undefined;
				const rows = panelProviders(config);
				const currentRows = new Map(rows.map((row) => [row.id, JSON.stringify(draftOf(row, false))]));
				for (const [id, identity] of currentRows) {
					if (lifecycle.rows.get(id) !== identity) {
						lifecycle.generations.set(id, (lifecycle.generations.get(id) ?? 0) + 1);
					}
				}
				lifecycle.rows = currentRows;
				// Manual selection survives in-place edits of the effective first row (tracked
				// on every notification, with or without renders in between), but expires when
				// that lineage is replaced by another stored row or when the provider leaves the
				// effective list. Settings writes publish exact predecessor indices; external
				// snapshots use occurrence-aware minimum-cost pairing with conservative expiry
				// when optimal predecessors remain ambiguous across different row contents.
				const raw = Array.isArray(config?.providers) ? config.providers : [];
				let explicitOrigin = null;
				const record = settingsProviderLineage.get(configForm);
				// Shared records are removed only by queueConfigWrite's finally, so every open
				// panel can consume them. Each DecisionPanel applies a given record at most
				// once; a before mismatch still falls back to external pairing.
				if (record !== undefined && record !== selectionLifecycle.consumedRecord && record.after === canonicalJson(raw)) {
					selectionLifecycle.consumedRecord = record;
					if (record.before === canonicalJson(selectionLifecycle.raw)) explicitOrigin = record.origin;
				}
				const nextEffective = new Map();
				for (const row of rows) {
					const id = row.id;
					const rawIndex = raw.indexOf(row);
					const prev = selectionLifecycle.effective.get(id);
					let replaced = prev === undefined;
					if (prev !== undefined) {
						if (explicitOrigin !== null) {
							replaced = explicitOrigin[rawIndex] !== prev.rawIndex;
						} else {
							replaced = externalRowReplaced(selectionLifecycle.raw, raw, id, prev.rawIndex, rawIndex);
						}
					}
					if (replaced) selectionLifecycle.generations.set(id, (selectionLifecycle.generations.get(id) ?? 0) + 1);
					nextEffective.set(id, { rawIndex });
				}
				selectionLifecycle.raw = raw.slice();
				selectionLifecycle.effective = nextEffective;
				if (selection.provider !== null && !isLiveSelection(selection.provider)) {
					setProviderSelection(null);
				}
				const selected = selection.model;
				if (selected !== null) {
					const preferred = selection.provider === null ? '' : selection.provider.providerId;
					const active = selectProvider(rows, preferred, config?.defaultProvider);
					if (active?.id !== selected.providerId
						|| !isLiveSelection(selected)
						|| !modelEntriesOf(active).some((entry) => entry.id === selected.modelId)) {
						setModelSelection(null);
					}
				}
			}

			useEffect(() => () => {
				const active = runAbort.current;
				if (active !== null) active.abort();
			}, []);

			const selectedProviderId = isLiveSelection(providerSelection) ? providerSelection.providerId : '';
			const activeProvider = selectProvider(providers, selectedProviderId, value?.defaultProvider);
			const activeProviderId = activeProvider === undefined ? '' : activeProvider.id;
			const activeProviderGeneration = selectionLifecycle.generations.get(activeProviderId);
			const models = modelEntriesOf(activeProvider);
			const currentModelId = isLiveSelection(modelSelection)
				&& modelSelection.providerId === activeProviderId
				&& modelSelection.generation === activeProviderGeneration
				? modelSelection.modelId : '';
			const activeModelId = modelIdFor(activeProvider, defaultModels, currentModelId);
			const canRun = running !== true && activeProvider !== undefined && activeModelId !== '';

			/** @param {object} card @param {object} patch @returns {void} */
			function updateCard(card, patch) {
				setCards((current) => current.map((entry) => (entry === card ? { ...entry, ...patch } : entry)));
			}

			/** @param {number} index @returns {void} */
			function removeCard(index) {
				setCards((current) => (current.length <= 1 ? current : current.filter((_, position) => position !== index)));
			}

			/** @param {number} index @param {object} row @param {object} patch @returns {void} */
			function updateOption(index, row, patch) {
				setCards((current) => current.map((card, position) => position === index
					? { ...card, criteria: card.criteria.map((entry) => (entry === row ? { ...entry, ...patch } : entry)) }
					: card));
			}

			/** @param {number} index @param {object} row @returns {void} */
			function removeOption(index, row) {
				setCards((current) => current.map((card, position) => position === index
					? { ...card, criteria: card.criteria.filter((entry) => entry !== row) }
					: card));
			}

			/** @param {number} index @param {number} rowIndex @param {string} text @returns {void} */
			function updateLevel(index, rowIndex, text) {
				setCards((current) => current.map((card, position) => position === index
					? { ...card, levels: card.levels.map((entry, at) => (at === rowIndex ? text : entry)) }
					: card));
			}

			/** @param {number} index @param {number} rowIndex @returns {void} */
			function removeLevel(index, rowIndex) {
				setCards((current) => current.map((card, position) => position === index
					? { ...card, levels: card.levels.filter((_, at) => at !== rowIndex) }
					: card));
			}

			/** @param {object} event @returns {void} */
			function changeProvider(event) {
				const nextId = event.target.value;
				setProviderSelection(nextId === '' ? null : {
					providerId: nextId,
					generation: selectionLifecycle.generations.get(nextId)
				});
				setModelSelection(null);
			}

			/** @returns {void} */
			function addCard() {
				setCards((current) => current.concat([blankQuestion(nextQuestionId(current))]));
			}

			/**
			 * Validate, call the shared Host operation through the bridge, then
			 * remember the model choice on success. While running, the submit button
			 * aborts this controller instead of starting a second request.
			 * @returns {Promise<void>} settles after the run.
			 */
			async function runDecision() {
				if (!canRun) return;
				const payload = buildRunPayload(stateText, cards, activeProviderId, activeModelId);
				if (!payload.ok) {
					setErrorKey(payload.error);
					setLastRun(null);
					return;
				}
				const requestQuestions = snapshotCards(cards);
				const requestProviderIdentity = activeProvider === undefined ? undefined : JSON.stringify(draftOf(activeProvider, false));
				const requestProviderLifecycle = lifecycle.generations.get(activeProviderId);
				const memoryRun = beginModelMemoryRun(configForm, activeProviderId);
				const controller = new AbortController();
				runAbort.current = controller;
				setErrorKey(null);
				setRunning(true);
				setLastRun(null);
				try {
					const response = await bridge.run(payload.value, controller.signal);
					controller.signal.throwIfAborted();
					if (response !== null && typeof response === 'object' && response.ok === true) {
						setLastRun({ questions: requestQuestions, value: response.value });
						if (runAbort.current === controller) runAbort.current = null;
						setRunning(false);
						markModelMemorySuccess(configForm, activeProviderId, memoryRun);
						// The answer is already complete. Remembering its model is an independent
						// best-effort write and must never hold the visible run state open.
						void queueConfigWrite(configForm, async (current, mutate) => {
							const currentProvider = dedupeProvidersById(current?.providers).find((row) => row.id === activeProviderId);
							if (mayRememberModel(configForm, activeProviderId, memoryRun, current)
								&& !controller.signal.aborted && currentProvider !== undefined
								&& lifecycle.generations.get(activeProviderId) === requestProviderLifecycle
								&& JSON.stringify(draftOf(currentProvider, false)) === requestProviderIdentity
								&& modelEntriesOf(currentProvider).some((model) => model.id === activeModelId)) {
								const accepted = await mutate([{ op: 'set', path: ['defaultModels'], value: { ...current.defaultModels, [activeProviderId]: activeModelId } }]);
								if (accepted !== false) commitModelMemory(configForm, activeProviderId, activeModelId);
							}
						}).catch(() => {
							/* Remembering the selection is best effort; the run already succeeded. */
						});
					} else {
						const failure = response !== null && typeof response === 'object' && response.error !== undefined
							? response.error
							: { code: 'internal', message: 'empty response', details: {} };
						setLastRun({ questions: requestQuestions, error: failure });
					}
				} catch (runError) {
					if (controller.signal.aborted === true) {
						// Cancel surfaces as a transport/AbortError; the useful fact is the
						// cancellation, so do not downgrade it to a bridge diagnostic.
						setLastRun({
							questions: requestQuestions,
							error: { code: 'cancelled', message: 'Decision request was cancelled', details: {} }
						});
					} else {
						const failure = bridgeCallFailure(runError);
						// Keep the reason visible outside the rendered copy (devtools), but
						// never log the payload or any credential-looking text.
						console.warn('[decision-playground] panel bridge call failed:', failure.code, failure.message);
						setLastRun({ questions: requestQuestions, error: failure });
					}
				} finally {
					if (runAbort.current === controller) runAbort.current = null;
					setRunning(false);
				}
			}

			/** Abort the run in flight; the submit button becomes this while running. */
			function cancelDecision() {
				const active = runAbort.current;
				if (active !== null) active.abort();
			}

			/**
			 * Type-specific option rows for one card.
			 * @param {number} index - card index.
			 * @param {object} card - the card.
			 * @returns {object} React element.
			 */
			function optionRows(index, card) {
				return h('div', { className: 'dp-q-rows' },
					h('div', { className: 'dp-section-label' }, t('optionsTitle')),
					card.criteria.map((row, rowIndex) => h('div', { className: 'dp-opt-row', key: rowIndex },
						h('input', {
							id: 'dp-q-' + index + '-opt-' + rowIndex + '-key',
							className: 'dp-input',
							type: 'text',
							placeholder: t('optionKey'),
							'aria-label': t('optionKey') + ' ' + (index + 1) + '.' + (rowIndex + 1),
							value: row.key,
							onChange: (event) => updateOption(index, row, { key: event.target.value })
						}),
						h('input', {
							id: 'dp-q-' + index + '-opt-' + rowIndex + '-desc',
							className: 'dp-input dp-opt-desc',
							type: 'text',
							placeholder: t('optionDescription'),
							'aria-label': t('optionDescription') + ' ' + (index + 1) + '.' + (rowIndex + 1),
							value: row.description,
							onChange: (event) => updateOption(index, row, { description: event.target.value })
						}),
						h('button', {
							id: 'dp-q-' + index + '-opt-' + rowIndex + '-remove',
							type: 'button',
							className: 'dp-btn dp-btn-danger',
							title: t('removeOption'),
							'aria-label': t('removeOption') + ' ' + (rowIndex + 1),
							onClick: () => removeOption(index, row)
						}, '×')
					)),
					h('div', { className: 'dp-row-actions' },
						h('button', {
							id: 'dp-q-' + index + '-add-option',
							type: 'button',
							className: 'dp-btn',
							onClick: () => setCards((current) => current.map((entry, position) => position === index
								? { ...entry, criteria: entry.criteria.concat([{ key: '', description: '' }]) }
								: entry))
						}, t('addOption')))
				);
			}

			/**
			 * Level rows for one score card.
			 * @param {number} index - card index.
			 * @param {object} card - the card.
			 * @returns {object} React element.
			 */
			function levelRows(index, card) {
				return h('div', { className: 'dp-q-rows' },
					h('div', { className: 'dp-section-label' }, t('levelsTitle')),
					card.levels.map((level, rowIndex) => h('div', { className: 'dp-opt-row dp-level-row', key: rowIndex },
						h('input', {
							id: 'dp-q-' + index + '-level-' + rowIndex,
							className: 'dp-input',
							type: 'text',
							placeholder: t('levelLabel'),
							'aria-label': t('levelLabel') + ' ' + (index + 1) + '.' + (rowIndex + 1),
							value: level,
							onChange: (event) => updateLevel(index, rowIndex, event.target.value)
						}),
						h('button', {
							id: 'dp-q-' + index + '-level-' + rowIndex + '-remove',
							type: 'button',
							className: 'dp-btn dp-btn-danger',
							title: t('removeLevel'),
							'aria-label': t('removeLevel') + ' ' + (rowIndex + 1),
							onClick: () => removeLevel(index, rowIndex)
						}, '×')
					)),
					h('div', { className: 'dp-row-actions' },
						h('button', {
							id: 'dp-q-' + index + '-add-level',
							type: 'button',
							className: 'dp-btn',
							onClick: () => setCards((current) => current.map((entry, position) => position === index
								? { ...entry, levels: entry.levels.concat(['']) }
								: entry))
						}, t('addLevel')))
				);
			}

			/**
			 * One question card.
			 * @param {object} card - card data.
			 * @param {number} index - card index.
			 * @returns {object} React element.
			 */
			function questionCard(card, index) {
				return h('div', { className: 'dp-card dp-play-card', key: index },
					h('div', { className: 'dp-q-head' },
						h('span', { className: 'dp-q-index' }, t('questionLabel') + ' ' + (index + 1)),
						h('input', {
							id: 'dp-q-' + index + '-id',
							className: 'dp-input',
							type: 'text',
							placeholder: t('questionIdPlaceholder'),
							'aria-label': t('questionId') + ' ' + (index + 1),
							value: card.id,
							onChange: (event) => updateCard(card, { id: event.target.value })
						}),
						h('button', {
							id: 'dp-q-' + index + '-remove',
							type: 'button',
							className: 'dp-btn dp-btn-danger',
							title: t('removeQuestion'),
							'aria-label': t('removeQuestion') + ' ' + (index + 1),
							disabled: cards.length <= 1,
							onClick: () => removeCard(index)
						}, '×')
					),
					h('div', { className: 'dp-seg', role: 'group', 'aria-label': t('questionLabel') + ' ' + (index + 1) },
						QUESTION_TYPES.map((type) => h('button', {
							id: 'dp-q-' + index + '-type-' + type,
							key: type,
							type: 'button',
							className: 'dp-seg-btn',
							'data-dp-type': type,
							'aria-pressed': card.type === type,
							onClick: () => updateCard(card, withQuestionType(card, type))
						}, type === 'noul' ? t('typeNoul') : type === 'choice' ? t('typeChoice') : t('typeScore')))),
					h('div', { className: 'dp-field' },
						h('label', { htmlFor: 'dp-q-' + index + '-instructions' }, t('instructions')),
						h('textarea', {
							id: 'dp-q-' + index + '-instructions',
							className: 'dp-textarea',
							placeholder: t('instructionsPlaceholder'),
							value: card.instructions,
							onChange: (event) => updateCard(card, { instructions: event.target.value })
						})
					),
					card.type === 'choice' ? optionRows(index, card) : null,
					card.type === 'score' ? levelRows(index, card) : null
				);
			}

			const panelHint = snapshot !== undefined && snapshot.status === 'unavailable'
				? t('configUnavailable')
				: snapshot !== undefined && snapshot.status === 'loading'
					? t('loading')
					: snapshot === undefined
						? t('loadFailed')
						: providers.length === 0
							? t('noProvidersHint')
							: !writable
								? t('readonlyHint')
								: t('runHint');

			return h('div', { className: 'dp-play' },
				h('div', { className: 'dp-play-head' },
					h('div', { className: 'dp-play-title' }, t('runTitle')),
					h('div', { className: 'dp-play-hint' }, panelHint)
				),
				h('div', { className: 'dp-card dp-play-toolbar' },
					h('div', { className: 'dp-field' },
						h('label', { htmlFor: 'dp-run-provider' }, t('provider')),
						h('select', {
							id: 'dp-run-provider',
							className: 'dp-select',
							value: activeProviderId,
							disabled: running === true || providers.length === 0,
							onChange: changeProvider
						},
							providers.length === 0
								? h('option', { value: '' }, '—')
								: providers.map((provider) => h('option', { key: provider.id, value: provider.id }, provider.displayName === undefined ? provider.id : provider.displayName))
						)
					),
					h('div', { className: 'dp-field' },
						h('label', { htmlFor: 'dp-run-model' }, t('model')),
						h('select', {
							id: 'dp-run-model',
							className: 'dp-select',
							value: activeModelId,
							disabled: running === true || models.length === 0,
							onChange: (event) => setModelSelection(activeProviderId === '' ? null : { providerId: activeProviderId, generation: activeProviderGeneration, modelId: event.target.value })
						},
							models.length === 0
								? h('option', { value: '' }, t('noModels'))
								: models.map((entry) => h('option', { key: entry.id, value: entry.id }, entry.label === undefined || entry.label === '' ? entry.id : entry.label))
						)
					),
					h('button', {
						id: 'dp-run-submit',
						type: 'button',
						className: 'dp-btn dp-btn-primary',
						'aria-busy': running,
						disabled: running === true ? false : !canRun,
						onClick: () => { if (running === true) cancelDecision(); else void runDecision(); }
					}, running ? t('cancel') : t('run'))
				),
				errorKey === null ? null : h('div', { className: 'dp-error', role: 'alert' }, t(errorKey)),
				h('div', { className: 'dp-play-grid' },
					h('div', { className: 'dp-play-main' },
						h('div', { className: 'dp-card dp-play-card' },
						h('label', { className: 'dp-section-label', htmlFor: 'dp-run-state' }, t('stateLabel')),
							h('textarea', {
								id: 'dp-run-state',
								className: 'dp-textarea',
								placeholder: t('statePlaceholder'),
								value: stateText,
								onChange: (event) => setStateText(event.target.value)
							})
						),
						h('div', { className: 'dp-section' },
							h('div', { className: 'dp-section-label' }, t('questionsTitle')),
							cards.map(questionCard),
							h('div', { className: 'dp-footer' },
								h('button', {
									id: 'dp-add-question',
									type: 'button',
									className: 'dp-btn',
									onClick: addCard
								}, t('addQuestion')))
						)
					),
					h('aside', { className: 'dp-play-aside' },
						h('div', { className: 'dp-section-label', style: { padding: 0 } }, t('resultsTitle')),
						h('div', { className: 'dp-card' },
							h(ResultPane, { run: lastRun, running, t })
						)
					)
				)
			);
		}

		return {
			inject: ['slots', 'locale', 'configForms', 'remote', 'remote.credentials', 'connection', 'sidebarRightTabs', 'sidebarRight'],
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
				// M4: the panel calls one Host operation through the Connection carrier.
				// Host registers the exact Fetch route `/api/decision-playground/run`
				// (`connection.fetch.register`); the browser posts the document-relative
				// route `api/decision-playground/run` through the official
				// `connection.rpc.call`. A generated Typert Remote is not available to a
				// third-party bundle, and a session command would need an Agent context
				// this global panel does not have. The adapter's failure result is passed
				// through unchanged, so the panel can map stable codes to locale copy.
				const connection = ctx.connection;
				const bridge = {
					run: (request, signal) => {
						const rpc = connection === null || connection === undefined ? undefined : connection.rpc;
						if (rpc === undefined || rpc === null || typeof rpc.call !== 'function') {
							return Promise.resolve({
								ok: false,
								error: { code: 'bridge-unavailable', message: 'Host RPC bridge is unavailable', details: {} }
							});
						}
						return rpc.call(RUN_CHANNEL, RUN_ENDPOINT, request, signal);
					}
				};
				// The panel is a page type, not a resource viewer: it registers the type
				// (so it appears on the right sidebar's guide/add page) and the two keyed
				// slots that draw its body and chip. Guarded so a context without the
				// right sidebar (a mount probe, a non-web composition) still loads the
				// settings page.
				if (ctx.sidebarRightTabs !== undefined && ctx.sidebarRight !== undefined) {
					ctx.effect(() => ctx.sidebarRightTabs.register({
						id: PANEL_TAB_ID,
						kind: PANEL_TAB_KIND,
						title: () => t('tabTitle'),
						guide: [{
							id: 'open',
							order: 40,
							title: () => t('tabTitle'),
							description: () => t('tabGuide')
						}]
					}), 'decision-playground: right-sidebar tab type');
					ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
						name: 'sidebar.right.pane.tab',
						key: PANEL_TAB_ID,
						locale: NS,
						inject: (sessionId) => ({ sessionId, configForm, bridge, t })
					}, DecisionPanel));
					ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
						name: 'sidebar.right.pane.tab.title',
						key: PANEL_TAB_ID,
						locale: NS
					}, DecisionPanelTitle));
				}
				ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
					name: 'plugins.row.config',
					key: ROW_CONFIG_KEY,
					locale: NS,
					inject: () => ({ configForm, remote: remoteCredentials, t })
				}, SettingsPage));
			},
			// R3 test seam: the settings page and the Host runtime must resolve one
			// provider row to the same references. The client loader has no
			// synchronous package-relative module, so the rule is implemented twice
			// and pinned by the byte-identical matrix in `_m4_probe/test-m4-credentials.mjs`.
			resolveCredentialRefs: credentialRefsOf,
			credentialHash6
		};
	}
});
