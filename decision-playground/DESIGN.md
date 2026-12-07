# 决策台（Decision Playground）· DSH 插件详细设计 v1.6

依据：DSH 运行时检视（Slots / Service / Config）、app.asar 内官方模板与参考文档（`_asar_extract/out/`）、DSH 自带"模型"设置页（用户提供截图）、TypeSafe / Cloudflare / System One 官方文档。未发起真实付费调用。

已确认决策：
1. 包名 `@local/decision-playground`、显示名"决策台"。
2. Clef Account ID 与 token 一样入凭据中心。
3. agent tool `decision_run` 进 v1。
4. 一次请求多问题保留。
5. 提供商可自定义，兼容 System One 请求格式（`{model, state, questions}` → `answers`）。
6. 问题修订（问题1.txt）：①设置页不平铺模型，按 DSH 自带"模型"设置页的折叠行+编辑面板来做；②入口放**右侧栏**，不用左侧栏；③主面板模型为下拉选择，切换提供商时联动切换；④Choice/Score 的选项行可删除。

## 0. 范围

- v1：右侧栏 tab 入口 + 面板；可增删提供商（Jev / Clef 预设 + 自定义 System One 兼容）；每提供商可维护模型目录；noul / choice / score 三题型表单（Score 档位、Choice 选项均可增删行）；结果按题型渲染；凭据全入凭据中心；设置进插件设置；agent tool `decision_run`。
- v2：box 题型、图片输入、历史持久化、批量测试集。

## 1. Bundle 结构（已对照官方模板核实，v1.2 起未变）

```
decision-playground/
├── package.json          # exports: . / ./client / ./locale/*.json / ./icon
│                         # dsh.bundle.patch → ./cordis.patch.yml；dsh.client: { platform: "web", immediately: true }
├── cordis.patch.yml      # - insert: [{ id, name, config }]
├── index.js              # Host：apply(ctx, config)；inject ['credentials','configEditor','tools']；export const Config
├── client.js             # Client：ModuleLoader.load → slots 注册（设置页挂 plugins.row.config；M4 再挂右侧栏 tab）+ 面板/设置组件
├── locale/en.json, zh.json
├── docs/DETAIL.md
└── icon.svg
```

## 2. 提供商模型

`kind` 只决定端点模板与凭据取法，不改变 System One 契约；每提供商携带**模型目录**（主面板模型下拉的选项来源）：

```ts
interface ModelEntry { label: string; id: string }   // 模型目录一行：显示名 → 实际模型 id

interface ProviderSpec {
  id: string;                    // 列表内唯一，Host 侧强制（§8.12）
  displayName: string;           // 设置页折叠行与下拉显示名
  kind: 'jev' | 'clef' | 'system-one';
  baseUrl: string;
  endpoint: string;              // 路径模板 {model}、{accountId}
                                 // jev 预设 /v1/systemone；clef 预设 /accounts/{accountId}/ai/run/@cf/cloudflare/clef
  authHeader?: string;           // 默认 Authorization: Bearer <key>
  credentialRef: string;
  extraCredentialRef?: string;   // clef：accountId
  retryPolicy: 'default' | 'none' | 'aggressive';   // 对应 DSH 模型设置的"重试策略"
  models: ModelEntry[];          // 模型目录，可增删行
}
```

config（configEditor 持久化）：

```yaml
config:
  defaultProvider: jev
  defaultModels: { jev: jev-latest, clef: clef }   # 各提供商当前选中模型
  timeoutMs: 30000
  providers:
    - id: jev
      kind: jev
      displayName: Jev · TypeSafe
      baseUrl: https://api.typesafe.ai
      endpoint: /v1/systemone
      credentialRef: DECISION_PLAYGROUND_JEV_API_KEY
      retryPolicy: default
      models: [{ label: jev-latest, id: jev-latest }, { label: jev-1.14.0, id: jev-1.14.0 }]
    - id: clef
      kind: clef
      displayName: Clef · Cloudflare
      baseUrl: https://api.cloudflare.com/client/v4
      endpoint: /accounts/{accountId}/ai/run/@cf/cloudflare/clef
      credentialRef: CLOUDFLARE_AUTH_TOKEN          # 复用凭据中心已有值，不自建别名
      extraCredentialRef: CLOUDFLARE_ACCOUNT_ID
      retryPolicy: default
      models: [{ label: clef, id: clef }, { label: clef-flash, id: clef-flash }, { label: clef-omni, id: clef-omni }]
    # 设置页"＋添加模型提供商 → 自定义模型 API"生成的 System One 兼容提供商（占位示例）：
    - id: acme-gateway
      kind: system-one
      displayName: Acme Gateway
      baseUrl: https://gateway.example/v1
      endpoint: /v1/systemone
      credentialRef: DECISION_PLAYGROUND_ACME_GATEWAY_API_KEY
      retryPolicy: default
      models: [{ label: acme-decision, id: acme-decision }, ...]
```

System One 契约（各家共用）：

```
POST {baseUrl}{endpoint}          # 展开 {model}/{accountId}
Authorization: Bearer <key>
{ "model": "<模型 id>", "state": "...", "questions": { [id]: { type, instructions, criteria? } } }
→ { "answers": { [id]: { type, choice|score|noul, probabilities?, confidence?, legend? } }, "usage"? }
```

凭据（走 `remote.credentials` 的 CredentialRef 通道：`describe(refs)` / `set(ref, value)` / `unset(ref)`，全部不回显明文）：自定义提供商与 Jev 用 `DECISION_PLAYGROUND_<PROVIDER_ID>_API_KEY`；**clef 复用凭据中心已有的 `CLOUDFLARE_AUTH_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`**，不自建 `DECISION_PLAYGROUND_CLEF_*` 别名（否则真实值永远读不到）。引用名语法 `^[A-Za-z_][A-Za-z0-9_]*$`，不能含 `/` 与 `-`，一个不合规名字会让整批 `describe` 被 Host 拒绝。

Provider ID 是这份配置的唯一键（v1.2.7 用户裁定）：两行同一个 id 会派生同一个凭据引用（`DECISION_PLAYGROUND_<ID>_API_KEY`），所以列表内不允许重复。Host 侧分两条路径处理，细节见 §8.12：

- **写入**：配置级校验 `validateProviderList(providers)`（在 `validateProvider` 之上）逐行要求 id 合法（`^[a-z][a-z0-9._-]{0,63}$`，空串同样拒绝）且不重复，报错点名重复的 id；`apply` 把这道校验挂在 `internal/config` 钩子上，config editor 落盘前必经，重复配置不会被写进 profile patch。
- **载入**：不拒绝启动。`apply` 用 `dedupeProviders` 保留每个 id 的首行、忽略后续行并写 WARN 日志；`Config` schema 保持宽容，避免手改配置让整个插件加载失败。

## 3. 数据模型（问题与答案，与提供商解耦）

```ts
type QuestionType = 'noul' | 'choice' | 'score';
interface Question {
  id: string;                    // [A-Za-z0-9_.-]{1,100}
  type: QuestionType;
  instructions: string;
  criteria?: Record<string, string>;  // choice：选项 key → 说明（表单行可增删）
  levels?: string[];                  // score：档位 0..n-1（表单行可增删）
}
interface DecisionRequest { state: string; questions: Question[]; provider?: string; model?: string; }
interface DecisionAnswer {
  id: string; type: QuestionType;
  choice?: string; score?: number; noul?: number;
  probabilities?: Record<string, number>;
  legend?: Record<string, string>;
  confidence?: number;
}
```

## 4. Host ↔ Client 调用链（v1.2 起未变，M4 实现）

面板按钮 → Host 入口 `decision.run`（typert Remote，实现时核对；备选 `ctx.connection.rpc` / 同源 webServer 路由）→ `runDecision(request)` → 按 ProviderSpec 解析端点与凭据 → fetch → 归一化 `DecisionAnswer[]` → 渲染。
同一方法包 agent tool `decision_run`（state + questions + 可选 provider/model）。错误映射：401/403 → 凭据无效；429 → 限流；超时可配。凭据不出 Host 进程。

## 5. 界面（草图见交付画布；已按问题 1 修订）

### 5.1 入口：右侧栏 tab（不用左侧栏）

- tab 体注册 `sidebar.right.pane.tab`（keyed，key = 自定义 tab 类型 id），标题注册 `sidebar.right.pane.tab.title`（同 key），两者官方语义即"右侧栏一个 tab 的正文/标题"；打开时调 `ctx.layout.openRightbar()`。
- tab 类型进入右侧栏 tab 条的注册方式以右侧栏控制器约定为准（guide / document 等内置 tab 为参照，实现时检视确认）。

### 5.2 主面板

1. 顶部：**Provider 下拉** + **模型下拉**（选项 = 当前 ProviderSpec.models 的 label；切换提供商即联动刷新模型下拉并恢复该提供商上次选中模型）+ 运行按钮。
2. State 多行文本。
3. 问题卡：类型 segmented（Noul / Choice / Score）+ instructions + 类型专属区：
   - Score → 档位行（每行带 **× 删除**，可添加）；
   - Choice → 选项 key + 说明行（每行带 **× 删除**，可添加）；
   - Noul → 无附加。
4. 结果区：按题型渲染（选项概率条 / 分值+档位分布 / 0–1 概率）+ confidence/usage。
5. **响应式布局（问题 2 补充）**：容器宽度不足时自动改单栏堆叠 —— State → 问题 → **结果（移至 State 下方）**，控件防溢出、长文本换行；高度不足时面板内部滚动，不裁剪内容。右侧栏实际形态以窄栏单栏为主，宽容器（预览/测试页）才用"输入 | 结果"双栏。设置页同规则（编辑面板内双列字段在窄宽下堆叠为单列）。

### 5.3 设置页（`plugins.row.config`，键 `@local/decision-playground#decision-playground`；对齐 DSH 自带"模型"设置页形态）

- 入口：插件 → 已安装插件 → 「决策台」详情页 → 「包含的组件」→ 点组件名「决策台 ›」。挂的是行配置槽位 `plugins.row.config`（组件设置页），不是包层 `plugins.bundle.config`，也不是「设置 → 内置插件」里的 tab。
- **折叠行列表**：每个提供商一行 —— `displayName（内置/自定义徽标）● 凭据状态`，右侧 `编辑` / `删除`；行默认折叠，不平铺字段。
- 点"编辑"展开**编辑面板**（一次只展开一个）：
  - **凭据字段统一形态（R4）**：每一项凭据都是「标签 → 输入框 → 下方一行」，下方那行 = 状态文案 + 凭据名 + Host 报告的来源串 + **仅该项已设置时出现**的「清除已保存凭据」。清除按钮始终紧贴它所清除的输入框；不再有面板顶部与字段下方两处重复的状态/按钮。Jev 只有一项（API 密钥），Clef 有两项（API 密钥、Account ID），两项的清除按钮各自只清自己的引用。
  - API 密钥（密码框，不回显已保存值）；Clef 多一项 Account ID（仅内置原生 `clef` 行复用 `CLOUDFLARE_AUTH_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`）；
  - 自定义设置（可折叠分组）：显示名称、API 地址、API 协议（System One）、端点路径、重试策略；
  - **模型目录**：行 = `显示名 | 模型 id | 🗑 删除` + "＋ 添加模型"；
  - `取消` / `保存`（保存经 `ctx.configForms.get('decision-playground').mutate(...)`）。
- 底部：`＋ 添加模型提供商`。点击后**在按钮下方**展开「预设 / 自定义」入口（不遮挡列表，R5）：
  - **预设模型提供商**：Jev · TypeSafe、Clef · Cloudflare。选中即打开同一张平铺表单，按 §2 预填 `kind`、显示名称、API 地址、端点路径与模型目录；Provider ID 自动生成**不重复**的建议值（`jev-2` / `clef-2`），可改，小写字母开头的校验不变。Clef 预设会多出 Account ID 字段（端点含 `{accountId}`）。
  - **自定义模型 API**：打开原来的空白平铺表单（`kind: system-one`）。
  - 平铺表单字段：Provider ID（占位 `acme-gateway`）、显示名称、API 地址（占位 `https://gateway.example/v1`）、API 协议（只读，按 kind 显示 `System One` / `System One · Jev` / `System One · Cloudflare`）、API 密钥（密码框 + 下方状态行 + 清除按钮）、Account ID（仅 clef）、模型目录（`＋ 添加模型`，空目录提示"模型选择器中将不显示任何模型；目录外 ID 仍可直接发送。"）。
  - 保存后进入折叠行列表；后续编辑仍用上面的折叠行 + 编辑面板。
- **同一 kind 多个提供商（R6）**：Provider ID 是唯一键（新建时校验并拒绝重复）；凭据引用按**每行自己的 Provider ID** 派生（`DECISION_PLAYGROUND_<ID>_API_KEY`，clef 类加 `_ACCOUNT_ID`），因此两家 Clef / 两家 Jev 各存各的 key，互不读写；只有内置原生行（id 恰为 `jev` / `clef`）保留原有凭据中心复用。删除行只清该行自有引用，跳过 `CLOUDFLARE_*`。
- 全局项（默认 Provider、超时）收在列表上方一行内，不占卡片。

## 6. 里程碑与验收

| 里程碑 | 内容 | 验收 |
|---|---|---|
| M1 | bundle 骨架安装 | 插件列表出现"决策台"行，图标/标题/详情页正确 |
| M2 | 设置页 + 凭据 + 提供商/模型目录增删 | 折叠行形态与 DSH 模型设置一致；凭据保存后中心可见、config 无明文 |
| M3 | 适配层 | 真实 key 各调通 Jev / Clef 一次；自定义 System One 端点可拨通（如有） |
| M4 | 右侧栏 tab + 三题型 + 结果 + tool | 入口出现在**右侧栏**；模型下拉随提供商联动；Score/Choice 行可删；结果按类型渲染；`decision_run` 可被 agent 调用 |

## 7. 开放项

- 无（v1.4 已按用户目检反馈修正设置页挂载点、凭据复用与新增提供商交互；M3 适配层待开工）。

## 8. 方案变更记录（v1.3 → v1.6）

本节记录 v1.3 设计稿与落地实现之间出现的方案变更及原因；受影响章节已在上文直接更正。

1. **设置页挂载点**：由 `plugins.bundle.config` 改为 `plugins.row.config`（键 `@local/decision-playground#decision-playground`）。入口 = 插件详情页 → 「包含的组件」→ 组件名「决策台 ›」。原因：按 `dsh-client-ui-plugin-manager` 的 slot contract，`bundle.config` 是**包层**详情页配置，`row.config` 才是**组件**设置页；「设置 → 内置插件」也不承载第三方 bundle 页面。改挂 row slot 后才出现在组件行右侧并能打开完整设置页。
2. **凭据通道**：由 `ctx.credentials.modifyRecord()` 改为 Host 的 `remote.credentials` CredentialRef 通道（`describe(refs)` / `set(ref, value)` / `unset(ref)`）。原因：第三方 Client 半在构建期拿不到 `credentials` Service 的命名空间，`modifyRecord` 无法从浏览器调用；而 CredentialRef 是官方暴露的 Remote，只返回 `{configured, source, writable, masked?}`，不回显明文。引用名必须匹配 `^[A-Za-z_][A-Za-z0-9_]*$`（不能含 `/` 与 `-`），否则整批 `describe` 被拒（早期 `decision-playground/jev-api-key` 写法因此恒显示"未设置"）。三态文案：未设置 / 仅环境变量（面板清除无效）/ 已设置，可清除。
3. **Clef 凭据复用**：clef 提供商从自建 `DECISION_PLAYGROUND_CLEF_*` 改为复用凭据中心已有的 `CLOUDFLARE_AUTH_TOKEN`（API token）与 `CLOUDFLARE_ACCOUNT_ID`（Account ID）。原因：凭据中心这两个条目本来就有真实值，自建空别名让状态恒为"未设置"；复用后装好即显示"已设置，可清除"。Jev 与自定义提供商维持自建 `DECISION_PLAYGROUND_<ID>_API_KEY`。删除提供商的自动 `unset` 跳过这两个共享引用，避免误删其他集成仍在用的值。
4. **配置传输通道**：Client 半统一经 `ctx.configForms.get('decision-playground')` 的 `getSnapshot` / `subscribe` / `mutate` 读写配置。原因：第三方 bundle 无法在构建期把新命名空间加进 `api-remotes` 的装配清单，自造 Remote 运行时找不到；configForms 是唯一可用通道。
5. **提供商模型目录**：Clef 预设增加 `clef-omni`（Cloudflare Workers AI 模型，请求 `model` 字段原样发送 `clef-omni`，与 `clef` / `clef-flash` 同规则），连同原有的 `clef`、`clef-flash` 一起进默认配置与模型目录。
6. **「＋ 添加模型提供商」交互**：从"折叠行 + 编辑面板里套自定义设置折叠组"改为**平铺展开表单**，字段一次可见：Provider ID（小写字母开头校验、占位 `acme-gateway`）、显示名称、API 地址（占位 `https://gateway.example/v1`）、API 协议（固定 System One）、API 密钥（密码框，走凭据中心）、模型目录（`＋ 添加模型` 可增删）。保存后进入折叠行列表，后续编辑仍用折叠行 + 编辑面板；内置 jev / clef 的编辑面板保持原样。原因：用户目检时字段被折叠组藏起来，与 DSH 自带「自定义模型 API」表单形态不一致。
7. **安装要点**：`file:` 依赖是拷贝语义，版本号不变时 pnpm 不会刷新已安装副本；改代码后必须 bump `package.json` 版本再 `dsh plugin --profile test remove` → `add "file:..."`，并核对 node_modules 副本 md5。只允许安装到 `test` profile。
8. **R4 凭据清除按钮归位（v1.2.5）**：编辑面板原先有两处「清除已保存凭据」——面板顶部的状态行清 API 密钥，Account ID 输入框下方的状态行清 Account ID。两者语义不同（分别清 `CLOUDFLARE_AUTH_TOKEN` 与 `CLOUDFLARE_ACCOUNT_ID`），但位置分散、容易被读成同一份凭据的两个按钮。改为统一形态：每项凭据 = 输入框 → 下方一行「状态文案 + 凭据名 + 来源 + 清除按钮（仅已设置时）」，顶部独立状态行删除；Jev、自定义与新建表单的 API 密钥字段同形态。原因：用户目检时指出两个按钮位置不同、语义不清。
9. **R5 预设 / 自定义入口（v1.2.5）**：`＋ 添加模型提供商` 从"直接打开空白平铺表单"改为**按钮下方展开选项**：预设模型提供商（Jev · TypeSafe、Clef · Cloudflare，按 §2 预填 kind / 显示名 / API 地址 / 端点 / 模型目录）+ 自定义模型 API（原空白表单）。Provider ID 自动生成不重复建议值（`jev-2`、`clef-2`），可改。原因：用户目检时提出"新增提供商只能从零填写、缺预设入口"；预填复用 §2 已核实的端点与模型目录，减少手填错误，且预设只预填、不锁字段。
10. **R6 同一 kind 多提供商凭据独立（v1.2.5）**：原实现按 **kind** 复用凭据中心名——任何 `clef` 类提供商都映射到 `CLOUDFLARE_AUTH_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`，于是第二家 Clef 会覆盖、读取第一家的密钥（`providerCredentialRefs(kind,id)` 只看 kind，不看 id）。改为按 **Provider ID** 派生每行凭据（`DECISION_PLAYGROUND_<ID>_API_KEY`，`clef` 类加 `DECISION_PLAYGROUND_<ID>_ACCOUNT_ID`），仅内置原生行（id 恰为 `clef`，`jev` 本就用自有引用）保留凭据中心复用；行内残留的共享引用在读取与保存时按该行 id 重新派生，删除只清自有引用。原因：同 kind 多账号（两家 Cloudflare 账号、两家 Jev）是合法用法，撞引用会让密钥互相覆盖。
11. **移除 SenseNova 预设（v1.6）**：预设区只保留 Jev · TypeSafe、Clef · Cloudflare；SenseNova 条目从 `PROVIDER_PRESETS` 删除，§2 的 YAML 示例也改为中性的 `acme-gateway` / Acme Gateway 占位（`kind: system-one`，端点与地址自定）。原因：用户裁定该厂商压根没有决策模型，留着预设没有意义。版本升 v1.6。
12. **Host 侧 Provider ID 唯一性校验（bundle v1.2.7，用户裁定）**：此前 id 唯一性只在 client 新建表单里校验（`duplicateId` 文案 + 拒绝保存），`Config.providers` 是数组、schema 不做唯一性，手改 `cordis.patch.yml` 可写出重复 id，两行会派生同一个凭据引用。现在 Host 侧分两条路径：
    - **配置级校验**：`validateProviderList(providers)`（在 `validateProvider` 之上）逐行要求 id 合法（复用 `PROVIDER_ID_PATTERN = /^[a-z][a-z0-9._-]{0,63}$/`，空字符串同样拒绝），再查重复，报错文案 `Provider id "<id>" is used by more than one provider`。
    - **写入路径拒绝**：`apply` 注册 `ctx.on('internal/config', ...)`；config editor 在落盘前用 `fiber.resolveConfig(next)` 走这条 waterfall，重复 id 直接抛错（`decision-playground: Provider id "..." ...`），profile patch 不会写入重复配置。
    - **载入路径防御**：`apply` 先用 `dedupeProviders(readProviders(config))` 处理存量配置——每个 id 的首行保留、后续行忽略，并 `ctx.logger.warn` 告警，插件照常启动。
    - **为什么不放进 schema**：cordis 在激活时也用同一份 `Config` 校验，schema 硬失败会让整个插件加载失败——正是本次要避免的"手改配置把插件搞崩"。`internal/config` 钩子只在本实例运行期间存在，于是"写入必拒、载入必容忍"两条路径各得其所。
    - **已知取舍**：存量配置里若有不符合 `PROVIDER_ID_PATTERN` 的历史 id（例如数字开头），载入不报错，但下一次设置页保存会被 Host 拒绝，需先删掉该行；重复 id 同理（多出来的行删掉后即可保存）。
