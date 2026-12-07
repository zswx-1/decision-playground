# 决策台（Decision Playground）

把一段状态（state）和一组问题交给模型提供商，收回按题型结构化的答案。

## 用途（v1 范围）

- 右侧栏 tab 入口与主面板：Provider / 模型下拉（随提供商联动）、State 文本、问题卡、按题型渲染的结果。
- 提供商可增删：Jev、Clef 预设 + 自定义 System One 兼容端点；每家可维护模型目录。
- 三类问题：noul、choice、score（Choice 选项行与 Score 档位行均可增删）。
- 凭据全部入凭据中心（不落明文配置）；设置进插件设置页。
- agent tool `decision_run`：由 agent 直接发起一次决策请求。

## 当前里程碑状态

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M1 | bundle 骨架安装 | 已完成 |
| M2 | 设置页 + 凭据 + 提供商/模型目录增删 | 已完成（本版本） |
| M3 | 适配层：真实调通 Jev / Clef / System One | 待做 |
| M4 | 右侧栏 tab + 三题型表单 + 结果 + `decision_run` | 待做 |

M2 只读写配置与凭据记录：**不发任何网络请求，也不读取凭据值**。

## 设置页位置

**插件 → 已安装插件 → 打开「决策台」详情页 → 「包含的组件」→ 点组件名「决策台 ›」**，即打开这份设置页。

- 它挂在 Plugins 页的行配置槽位（`plugins.row.config`，键 `@local/decision-playground#decision-playground`），所以入口是组件那一行右侧的配置控件，而不是「设置 → 内置插件」里的 tab。
- 「包含的组件」里该行显示的名称就是组件标题「决策台」；点开后页面顶部由 Plugins 页画标题、面包屑与开关，下方是本页内容。
- 插件包自己那一层的详情页（同一详情页上方，`plugins.bundle.config`）不承载本设置页；「设置 → 内置插件」也不承载。

## 设置页怎么用

页面分三层：

1. **默认项**（列表上方一行）：默认 Provider 下拉、超时（毫秒）。改完即写入，右侧出现「已保存。」；写入被 Host 拒绝时显示「Host 拒绝了这次修改。」
2. **提供商折叠行**：每行 `显示名称（内置/自定义徽标）● 凭据状态`，右侧 `编辑` / `删除`。默认折叠，一次只展开一个。
3. **底部**：`＋ 添加模型提供商`，在卡片内直接平铺展开一家新 `kind: system-one` 提供商的全部设置项（见下节）。

展开后的编辑面板：

- **API 密钥**：密码框，不回显已存值；占位提示「粘贴新密钥以替换已保存的」。状态行显示凭据来源。
- **凭据三态**：「未设置」/「仅环境变量 — 面板清除无效」/「已设置，可清除」，并显示 Host 报告的来源串。只有「已设置」状态出现「清除已保存凭据」。
- **Clef** 多一行 Account ID（同样走凭据中心，同样是密码框）。
- **自定义设置**（可折叠）：显示名称、API 地址、端点路径、重试策略（默认 / 不重试 / 激进）；API 协议固定显示 `System One`。
- **模型目录**：每行 `显示名 | 模型 id | 🗑`，加「＋ 添加模型」。删到空时主面板模型菜单为空。
- `取消` 丢弃草稿；`保存` 一次原子提交提供商列表、`defaultModels` 与 `defaultProvider`，再写入暂存的密钥。

新增提供商走一张**平铺表单**（不套「自定义设置」折叠组，所有字段一次可见，对齐 DSH 自带「自定义模型 API」表单）：

- **Provider ID**（占位 `acme-gateway`）：小写字母开头，只允许小写字母、数字、`.`、`-`、`_`；帮助文案「以小写字母开头的标识，在请求中唯一标识该提供商，并用于派生凭据名。」与现有 id 重复时拒绝保存。
- **显示名称**。
- **API 地址**（占位 `https://gateway.example/v1`）。
- **API 协议**：固定 `System One`，只读。
- **API 密钥**：密码框，走凭据中心；下方显示由 Provider ID 派生的凭据名与实时三态。
- **模型目录**：`＋ 添加模型` 行可增删；目录为空时提示「模型选择器中将不显示任何模型；目录外 ID 仍可直接发送。」

保存后该提供商进入既有折叠行列表，后续「编辑」仍用折叠行 + 编辑面板。内置 jev / clef 行的编辑面板保持原样。

窄宽（≤ 520px）下字段网格与模型行自动堆叠为单列，长 URL 用 `overflow-wrap: anywhere` 换行。

## 删除提供商的凭据行为

删除一个提供商会同时做三件事：从 `providers` 移除该行、删掉 `defaultModels[id]`、按 `credentialRef` 与 `extraCredentialRef` 清除已保存的凭据记录（`unset`，幂等）。若删掉的是默认 Provider，默认值顺延到剩余列表的第一家；列表空了则默认值置空。

**理由**：密钥属于该提供商，留下的是无主记录。环境变量来源的凭据不受影响（`unset` 只清存储层，环境层仍在，状态仍是「仅环境变量」）。

## 凭据与隐私面

- 凭据键（`credentialRef`）走 Host 的引用语法：形如 `DECISION_PLAYGROUND_<PROVIDER_ID>_API_KEY` 的环境变量式标识符。**Clef 是例外：它复用凭据中心已有的 `CLOUDFLARE_AUTH_TOKEN`（API token）与 `CLOUDFLARE_ACCOUNT_ID`（Account ID）**——请求本来就发往 Cloudflare，凭据中心里的这两个名字才是真实值；自建 `DECISION_PLAYGROUND_CLEF_*` 别名只会恒显示「未设置」。这两个名字同时写在该提供商的 `credentialRef` / `extraCredentialRef` 里，是唯一的取用来源。Jev 与自定义提供商维持自建 `DECISION_PLAYGROUND_<ID>_API_KEY` 不动。
- 状态行三态：「未设置」/「仅环境变量 — 面板清除无效」/「已设置，可清除」，并显示 Host 报告的来源串。复用 Cloudflare 引用后，装好即显示「已设置」，并可在面板里显式清除。
- 删除一个提供商只清除**该提供商自有**的凭据引用；`CLOUDFLARE_AUTH_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 属于凭据中心、可能被其他集成共用，删除行时跳过 `unset`，避免误删仍在使用的值（要清除请到面板或凭据中心显式操作）。
- 引用语法是 `^[A-Za-z_][A-Za-z0-9_]*$`（`@deepseek-ai/dsh-credentials` 的 `REF_PATTERN`，`credentials.describe` 校验同一规则）：**不能含 `/`、`-`**。旧版本用过 `decision-playground/jev-api-key` 这种带 `/` 与 `-` 的写法，会被 Host 整批拒绝（`invalid payload for credentials.describe`），页面因此曾恒显示「未设置」。现在读取状态时跳过不合规的残留引用，保存或删除时把该提供商的引用按上面的规则重建。
- 配置里只存引用名，**任何路径都不把密钥值写进配置**；Client 不缓存密钥，不读回已存值回显，报错与日志只带键名和 Host 诊断文本。
- 读取状态用 `credentials.describe(refs)`（Host 返回 `{configured, source, writable, masked?}`），写入/清除用 `credentials.set` / `credentials.unset`。三者都不会返回明文。
- 凭据值由 Host 进程持有；本插件的 Host 半没实现任何网络请求，所以 M2 期间凭据不会被发出。

## 实现要点

- **配置持久化**走官方设置通道：Host 把 `defaultProvider` / `defaultModels` / `timeoutMs` / `providers` 四个字段声明为 `.volatile()`，Client 用 `ctx.configForms.get('decision-playground')` 拿到该条目的表单（`getSnapshot` / `subscribe` / `mutate`），写入由 `@deepseek-ai/dsh-settings` 落到活动 profile 的 patch，并由 config-editor 校验整份 Config。浏览器半不自己拼 RPC：第三方 bundle 无法在构建期把新命名空间加进 `api-remotes` 的装配清单，自造命名空间只会在运行时找不到。
- **设置页挂载点**：`plugins.row.config`，键为 `<包名>#<行 id>`（本包 `@local/decision-playground#decision-playground`），由 Plugins 页详情页的「包含的组件」行打开；`view === 'summary'` 时只回一行摘要（该行缺描述时的兜底），`view === 'page'` 时渲染本页。Host 侧仍调用 `settings.configure({ auto: false }, ctx.fiber)`，避免 Plugins 页再为同一份 schema 自动生成一张表单。
- **页面文案**：Client 半在运行时注册字典（`ctx.locale.register`），因此 `locale/*.json` 只保留插件元数据（`meta.title` / `meta.description` / `meta.detail`）；两者键名一致，便于翻译对照。浏览器半读不到包内的 locale JSON，所以不能只写 JSON。
- **ProviderSpec 与 System One 契约**：见下节表格；请求 `{ model, state, questions }`，响应 `{ answers, usage? }`（M3 实现）。

## 提供商一览

| 提供商 | kind | 端点 | 凭据 |
|---|---|---|---|
| Jev · TypeSafe | jev | `POST https://api.typesafe.ai/v1/systemone` | `DECISION_PLAYGROUND_JEV_API_KEY` |
| Clef · Cloudflare | clef | `POST https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/run/@cf/cloudflare/clef` | `CLOUDFLARE_AUTH_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`（复用凭据中心已有值） |
| 自定义（设置页添加） | system-one | 用户填写 baseUrl + endpoint（默认 `/v1/systemone`） | `DECISION_PLAYGROUND_<ID>_API_KEY` |

三家共用 System One 契约：请求 `{ model, state, questions }`，响应 `{ answers, usage? }`。

Clef 预设的模型目录为 `clef`、`clef-flash`、`clef-omni`（Cloudflare Workers AI 的模型 id 原样作为请求 `model` 字段，见 <https://developers.cloudflare.com/workers-ai/models/clef-omni/>）。

## 题型一览

| 题型 | 表单 | 答案 |
|---|---|---|
| noul | instructions | 0–1 概率 + confidence |
| choice | instructions + 选项行（可增删） | 选中项 + 各选项概率分布 |
| score | instructions + 档位行（可增删） | 分值 + 档位分布 + confidence |

## 尚未实现

M3：真实适配层（端点展开 `{model}` / `{accountId}`、鉴权头、超时与重试策略的实际执行、错误映射 401/403/429）。
M4：右侧栏 tab 与主面板、三题型表单、结果渲染、`decision_run` 工具。
