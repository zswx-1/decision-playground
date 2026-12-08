# 决策台（Decision Playground）· DSH 插件详细设计 v1.8.1

依据：DSH 运行时检视（Slots / Service / Config）、app.asar 内官方模板与参考文档（`_asar_extract/out/`）、DSH 自带"模型"设置页（用户提供截图）、TypeSafe / Cloudflare / System One 官方文档。M1–M2 未发起真实付费调用；M3 验收做了 Cloudflare Clef 的真实调用（最小 payload，见 §8.14）。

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
                                 // jev 预设 /v1/systemone；clef 预设 /accounts/{accountId}/ai/run/@cf/cloudflare/{model}（M3 校正，见 §8.13）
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
      endpoint: /accounts/{accountId}/ai/run/@cf/cloudflare/{model}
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
      credentialRef: DECISION_PLAYGROUND_ACME_GATEWAY_b3cb47_API_KEY   # <ID>_<sha256前6位>，v1.4.2 起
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

凭据（走 `remote.credentials` 的 CredentialRef 通道：`describe(refs)` / `set(ref, value)` / `unset(ref)`，全部不回显明文）：自定义提供商与 Jev 用 `DECISION_PLAYGROUND_<SANITIZED_ID>_<HASH6>_API_KEY`（`HASH6` 为原始 ID 的 sha256 前 6 位十六进制，v1.4.2 起；旧的无哈希持久化引用继续优先生效，见 §8.18 R3）；**clef 复用凭据中心已有的 `CLOUDFLARE_AUTH_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`**，不自建 `DECISION_PLAYGROUND_CLEF_*` 别名（否则真实值永远读不到）。**有效引用规则**：合法的持久化非共享 `credentialRef` 优先，否则按 ID 派生；设置页显示、保存回写与 runner 读取同源。引用名语法 `^[A-Za-z_][A-Za-z0-9_]*$`，不能含 `/` 与 `-`，一个不合规名字会让整批 `describe` 被 Host 拒绝。

Provider ID 是这份配置的唯一键（v1.2.7 用户裁定）：两行同一个 id 会派生同一个凭据引用（`DECISION_PLAYGROUND_<ID>_<HASH6>_API_KEY`），所以列表内不允许重复。Host 侧分两条路径处理，细节见 §8.12：

- **写入**：配置级校验 `validateProviderList(providers)`（在 `validateProvider` 之上）逐行要求 id 合法（`^[a-z][a-z0-9._-]{0,63}$`，空串同样拒绝）且不重复，报错点名重复的 id；`apply` 把这道校验挂在 `internal/config` 钩子上，config editor 落盘前必经，重复配置不会被写进 profile patch。
- **载入**：不拒绝启动。`apply` 用 `dedupeProviders` 保留每个 id 的首行、忽略后续行并写 WARN 日志；`Config` schema 保持宽容，避免手改配置让整个插件加载失败。

## 3. 数据模型（问题与答案，与提供商解耦）

```ts
type QuestionType = 'noul' | 'choice' | 'score';
interface Question {
  id: string;                    // [A-Za-z0-9_.-]{1,100}
  type: QuestionType;
  instructions: string;
  criteria?: Record<string, string>;  // choice：必填非空；选项 key → 说明（表单行可增删）
  levels?: string[];                  // score：必填且 ≥2 档；档位 0..n-1（表单行可增删）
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

## 4. Host ↔ Client 调用链（M4 定稿）

面板按钮 → `ctx.connection.rpc.call('/api', 'decision-playground/run', request)` → Host 的精确 Fetch 路由 `/api/decision-playground/run`（`connection.fetch.register`，由 Connection 插件已挂载的 `/api` 前缀承载）→ 共享操作 `createDecisionOperation(createDecisionRunner(ctx, config))` → `runDecision(request)` → 按 ProviderSpec 解析端点与凭据 → fetch → 归一化 `DecisionAnswer[]` → 渲染。

- `request = { state, questions: Record<id, {type, instructions, criteria?|levels?}>, provider?, model? }`；Host 侧 `normalizeDecisionInput` 校验并转换成适配层的有序数组。
- 同一操作注册为 agent tool `decision_run`（Host `tools` 服务），参数与面板同义、结果同形。两条入口共用同一个 `operation`，请求体、归一化与错误码不会分叉。
- 错误从 Host 以 `{ok:false,error:{code,message,details}}` 返回，`code` 沿用 M3 错误码表；面板只映本地化文案，凭据不出 Host 进程。
- 为什么不是 typert Remote：见 §8.15；为什么不是 session command：`commands` 的 Remote 方法要求确切的 `Agent` 且命令生命周期绑定会话，而右侧栏面板是全局页面。Client 侧仍用 `@deepseek-ai/dsh-client-connection` 公开的 `connection.rpc.call`（相对路由 `api/decision-playground/run`，页面 base 在 Host 根时解析为 `/api/decision-playground/run`）；Host 侧不用 `connection.rpc.handle`——它在 DSH 0.2.2-rc.5 对第三方 fiber 不可用（根因见 §8.17），改用同一 Connection 服务公开的 `connection.fetch.register` 精确路由，仍由 Connection 插件挂载的 `/api` 前缀完成 Host/Origin 校验与浏览器凭据 admission。

## 5. 界面（草图见交付画布；已按问题 1 修订）

### 5.1 入口：右侧栏 tab（不用左侧栏）

- 右侧栏的 tab 类型由 `ctx.sidebarRightTabs.register({ id, kind, title, guide })` 注册；`guide` 条目让类型出现在右侧栏 tab 条的「＋」新建页列表里，标题文案「决策台」。
- tab 体注册 `sidebar.right.pane.tab`（keyed，key = tab 类型 id），标题注册 `sidebar.right.pane.tab.title`（同 key）；打开动作由右侧栏导航控制器 `ctx.sidebarRight.openTab(kind)` 完成（guide 条目点击即走这条路径），本包不维护右侧栏状态。
- **M4 落地结论**：`ctx.layout.openRightbar()` 不是实际可用的打开入口；右侧栏的官方导航面是 `ctx.sidebarRight`（`ISidebarRight`）与 `ctx.sidebarRightTabs`（`SidebarRightTabRegistry`）。面板作为 page type（无 `patterns`）注册，不需要资源地址。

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
- **折叠行列表**：每个提供商一行 —— `displayName（内置/自定义徽标）● 凭据状态`，右侧 `编辑` / `删除`；行默认折叠，不平铺字段。行操作按**存储下标**定位：手改配置留下的同 ID 行各自可编辑/删除，删一行只删那一行（R4 #5）。
- **重复 ID 修复视图**：存量配置里同一 id 出现多次时，提供商列表上方出现「提供商 ID 重复」提示，按 id 分组列出每一行的内容摘要（显示名 · 端点 · 模型数 · 凭据名），每行带「保留这一行」单选标记；为每组选定保留行后点「应用修复」，把收敛后的完整 `providers` **一次**提交给 Host 写入门禁，跨多组重复一并解决，未选定则本地拒绝；「撤销」只清本地标记（R6 #1）。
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
- **同一 kind 多个提供商（R6）**：Provider ID 是唯一键（新建时校验并拒绝重复）；凭据引用按**每行自己的 Provider ID** 派生（`DECISION_PLAYGROUND_<ID>_<HASH6>_API_KEY`，clef 类加 `_ACCOUNT_ID`），因此两家 Clef / 两家 Jev 各存各的 key，互不读写；只有内置原生行（id 恰为 `jev` / `clef`）保留原有凭据中心复用。删除行只清该行自有引用，跳过 `CLOUDFLARE_*`。
- 全局项（默认 Provider、超时）收在列表上方一行内，不占卡片。

## 6. 里程碑与验收

| 里程碑 | 内容 | 验收 |
|---|---|---|
| M1 | bundle 骨架安装 | 插件列表出现"决策台"行，图标/标题/详情页正确 |
| M2 | 设置页 + 凭据 + 提供商/模型目录增删 | 折叠行形态与 DSH 模型设置一致；凭据保存后中心可见、config 无明文 |
| M3 | 适配层 | 真实 key 调通 Clef 一次（用户裁定：本轮不验 Jev，Jev 适配代码由单测覆盖）；自定义 System One 端点可拨通（如有） |
| M4 | 右侧栏 tab + 三题型 + 结果 + tool | 入口出现在**右侧栏**；模型下拉随提供商联动；Score/Choice 行可删；结果按类型渲染；`decision_run` 可被 agent 调用 |

## 7. 开放项

- 无（v1.8 已完成 M4：调用桥、右侧栏 tab、三题型主面板、结果渲染与 `decision_run` 工具均落地，见 §8.16。v2 范围见 §0）。

## 8. 方案变更记录（v1.3 → v1.8）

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
10. **R6 同一 kind 多提供商凭据独立（v1.2.5）**：原实现按 **kind** 复用凭据中心名——任何 `clef` 类提供商都映射到 `CLOUDFLARE_AUTH_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`，于是第二家 Clef 会覆盖、读取第一家的密钥（`providerCredentialRefs(kind,id)` 只看 kind，不看 id）。改为按 **Provider ID** 派生每行凭据（`DECISION_PLAYGROUND_<ID>_API_KEY`，`clef` 类加 `DECISION_PLAYGROUND_<ID>_ACCOUNT_ID`），仅内置原生行（id 恰为 `clef`，`jev` 本就用自有引用）保留凭据中心复用；行内残留的共享引用在读取与保存时按该行 id 重新派生，删除只清自有引用。原因：同 kind 多账号（两家 Cloudflare 账号、两家 Jev）是合法用法，撞引用会让密钥互相覆盖。**v1.4.2 R3 更正**：`-`/`.`/`_` 归一化后仍可能碰撞（`a-b` 与 `a_b`），派生名追加 sha256 前 6 位后缀，且持久化合法引用优先，见 §8.18 R3。
11. **移除 SenseNova 预设（v1.6）**：预设区只保留 Jev · TypeSafe、Clef · Cloudflare；SenseNova 条目从 `PROVIDER_PRESETS` 删除，§2 的 YAML 示例也改为中性的 `acme-gateway` / Acme Gateway 占位（`kind: system-one`，端点与地址自定）。原因：用户裁定该厂商压根没有决策模型，留着预设没有意义。版本升 v1.6。
12. **Host 侧 Provider ID 唯一性校验（bundle v1.2.7，用户裁定）**：此前 id 唯一性只在 client 新建表单里校验（`duplicateId` 文案 + 拒绝保存），`Config.providers` 是数组、schema 不做唯一性，手改 `cordis.patch.yml` 可写出重复 id，两行会派生同一个凭据引用。现在 Host 侧分两条路径：
    - **配置级校验**：`validateProviderList(providers)`（在 `validateProvider` 之上）逐行要求 id 合法（复用 `PROVIDER_ID_PATTERN = /^[a-z][a-z0-9._-]{0,63}$/`，空字符串同样拒绝），再查重复，报错文案 `Provider id "<id>" is used by more than one provider`。
    - **写入路径拒绝**：`apply` 注册 `ctx.on('internal/config', ...)`；config editor 在落盘前用 `fiber.resolveConfig(next)` 走这条 waterfall，重复 id 直接抛错（`decision-playground: Provider id "..." ...`），profile patch 不会写入重复配置。
    - **载入路径防御**：`apply` 先用 `dedupeProviders(readProviders(config))` 处理存量配置——每个 id 的首行保留、后续行忽略，并 `ctx.logger.warn` 告警，插件照常启动。
    - **为什么不放进 schema**：cordis 在激活时也用同一份 `Config` 校验，schema 硬失败会让整个插件加载失败——正是本次要避免的"手改配置把插件搞崩"。`internal/config` 钩子只在本实例运行期间存在，于是"写入必拒、载入必容忍"两条路径各得其所。
    - **已知取舍**：存量配置里若有不符合 `PROVIDER_ID_PATTERN` 的历史 id（例如数字开头），载入不报错，但下一次设置页保存会被 Host 拒绝，需先删掉该行；重复 id 同理（多出来的行删掉后即可保存）。

13. **M3 适配层落地（bundle v1.3.0）**：新增 `runDecision(request, deps)` 与绑定 Host 实例的 `createDecisionRunner(ctx, config)`（均在 `index.js` 模块级导出）。M2 结束语"M2 只读写配置与凭据记录：不发任何网络请求"在本版作废——适配层在调用时发真实请求。
    - **提供商/模型解析**：`request.provider` → `defaultProvider` → 列表唯一一行；`request.model` → `defaultModels[provider.id]` → 模型目录首项。provider 列表先过 `dedupeProviders`，与 `apply` 的载入路径同源。
    - **端点**：`expandEndpoint` 只认 `{model}` / `{accountId}`；未知占位符、模板需要却取不到值都判 `bad-config`（不发请求）。`joinUrl` 去掉首尾多余斜杠、折叠 base 与 endpoint 重复的首段（`.../v1` + `/v1/systemone` → `.../v1/systemone`），不做 `?`/`#` 拼接。
    - **旧预设兼容**：v1.2.x 存量配置里的 Clef 端点写死为 `.../@cf/cloudflare/clef`（每个模型本是独立路径）。适配层用 `upgradeProviderSpec` 把这一种形状按 `.../@cf/cloudflare/{model}` 读取，因此不迁移配置也能用目录里的 `clef-flash` / `clef-omni`；设置页仍显示存量值，用户下次保存后落成 `{model}`。
    - **鉴权**：`authHeader` 是整行头模板（默认 `Authorization: Bearer {key}`）；可写 `X-Api-Key: {key}` 或裸值 `Bearer {key}`；模板无 `{key}` 时把 key 追加到值尾。
    - **请求体**：`{model, state, questions}`；`noul` 仅 type/instructions；`choice` 的 `criteria` 为选项 map；`score` 的本地 `levels: string[]` 在线上叫 `criteria: string[]`（见 14）。
    - **响应归一化**：同时接受文档的 `{answers, usage}` 与 Clef 的真实包络 `{success, result:{answers, usage}}`；按请求顺序给答案，缺省字段留空，未回答的题给 `{id, type}` 壳，provider 多给的 id 追加在末尾；`probabilities` 只保留有限数值，`legend` 只保留字符串。
    - **错误码表**：`bad-request`（调用方输入 / provider 4xx 校验）、`bad-config`（provider 行、URL 模板、缺 model）、`credential-missing`（引用未设置）、`invalid-credential`（401/403）、`rate-limited`（429，读 `Retry-After` 秒数或 HTTP 日期）、`timeout`、`network`、`bad-response`（非 JSON、缺 answers）、`provider-error`（5xx、`success:false`）。错误对象只暴露 `code` / `status` / `retryAfterMs` / `attempts` 与已脱敏 message；key 与 accountId 不会进入 message、日志、错误 JSON 或返回结果。
    - **重试语义**：`none` = 0 次；`default` = 1 次（300 ms 退避）；`aggressive` = 3 次（500/1000/2000 ms）。429 取 max(退避, `Retry-After`)，上限 30 s；401/403、4xx、bad-response、bad-config/credential-missing 不重试。`retryDecision` 是纯函数，单测覆盖全部档位。
    - **超时**：`timeoutMs` → 每次尝试独立 AbortController；超时归 `timeout` 并可重试。
    - **探针**：`_m3_probe/test-adapter.mjs`（纯函数 + fake fetch，含 FAKE_KEY 泄漏断言）、`_m3_probe/real-clef.mjs`（真实调用，只输出状态码/延迟/usage/答案形状）。
14. **System One 真实线格式校正（M3 实测，Clef）**：
    - **每个 Clef 模型是独立路径**：`/accounts/{accountId}/ai/run/@cf/cloudflare/{model}`（`clef`、`clef-flash`、`clef-omni` 各有自己的模型 ID）。原预设把路径写死成 `.../@cf/cloudflare/clef`，用目录里的 `clef-flash` / `clef-omni` 会被 provider 以 3030 `Unsupported model 'clef-flash'. Use 'clef'.` 拒绝（422）。预设与默认配置已改成 `{model}`；实测 `clef-flash`、`clef-omni` 均 200（2026-12-07，各一次）。§2 端点与 YAML 示例已同步。
    - **score 的档位字段是 `criteria: string[]`，不是 `levels`**：发 `levels` 会被 422 拒绝（`questions.<id>.score.levels: Extra inputs are not permitted` / `questions.<id>.score.criteria: Field required`）。适配层把本地 `levels` 映射为线上 `criteria`；答案 `score` 是 0..1 的加权分值，`legend` / `probabilities` 以档位下标字符串为键（`"0"`、`"1"`…）。
    - **Clef 响应是 Cloudflare 包络**：`{success, result:{model, answers, usage}, errors, messages}`，`answers` 与 `usage` 在 `result` 内；归一化兼容该形状与文档的平坦 `{answers, usage}`。
    - **各题型实测答案形状**：noul → `{type:'noul', noul:0..1}`（无 confidence）；choice → `{type:'choice', choice, probabilities, confidence}`；score → `{type:'score', score:0..1, legend, probabilities, confidence}`。
15. **服务入口结论（M3 核实，`decision.run` 不注册）**：
    - Client 侧的 Remote 命名空间来自 `@deepseek-ai/dsh-api-remotes` 的**构建期装配清单**：`src/client/index.ts` 静态 import 各包 `/remote` 产物，并在 `apply` 中逐个 `ctx.remote.$mount(contribution)`（约 199–210 行）。第三方 bundle 的 `client.js` 不在清单内，运行时没有把新命名空间加进 `api-remotes` 的入口。
    - `ctx.remote.$mount` 虽是公开方法（`@deepseek-ai/dsh-typert-protocol/src/types.ts:626`），参数是构建期由 `@deepseek-ai/dsh-typert-generator` 生成的 `TypertRemoteContribution`（生成产物首行 "Generated by ... do not edit"）；运行时安装里没有该生成器，手写贡献属于硬造通道。
    - Host 侧 `ctx.typert.register()` 可手工注册调用描述符（`@deepseek-ai/dsh-typert-loader` 明确保留该路径），gateway 也按 `ctx.typert.local` 派发（`@deepseek-ai/dsh-api-gateway/src/index.ts:384`），但没有 Client 面可达，注册了也无入口。
    - **结论**：`runDecision` 保持模块级导出，并新增 `createDecisionRunner(ctx, config)` 绑定本实例有效 provider 列表与 `ctx.credentials.resolve`。M4 的 `decision_run` tool（Host `tools` 注册）直接调用它；右侧栏按钮待 M4，经 `decision_run` 或后续官方通道接入，不再尝试自造 Remote。
16. **M4 落地（bundle v1.4.0）：调用桥、右侧栏 tab、面板与 tool**：
    - **调用桥选型：`ctx.connection.rpc`（不是 typert Remote，也不是 session command）**。按 `_m1_extract/out/references/user-actions.md` 的「一个操作，两个调用者」：操作在 Host 只实现一次，UI 与 tool 各自调用它。官方示例给出的 Client-callable 入口是 session command（`ctx.remote.commands.execute()`），但 `commands` 的 Remote 方法签名是 `execute(agent: Agent, line, attachments, signal)`（`@deepseek-ai/dsh-commands`，经 `cordis_inspect` 的 `Service.commands` 核实），命令生命周期也绑定在某个会话；右侧栏面板是全局页面，不持有 `Agent` 上下文。于是选用同一用户参考文档允许的备选：`@deepseek-ai/dsh-client-connection` 公开的 transport-neutral RPC——Host `ctx.connection.rpc.handle(channel, handler)`（`src/rpc.ts:179-202`，注册带浏览器凭据校验的 HTTP 前缀路由，`src/rpc-host.ts` 的 `register`）与 Client `connection.rpc.call(channel, endpoint, payload, signal)`（`src/client/rpc.ts` 的 `createWebConnectionRpc`）。当时选定的通道是 `/decision-playground`、唯一端点 `run`；**v1.4.1 更正**：`rpc.handle` 对第三方 fiber 不可用（见 §8.17），现改为 `/api` 精确 Fetch 路由。这仍满足「一个操作」，也不依赖构建期生成的 Typert Contribution。
    - **共享操作**：`index.js` 新增 `createDecisionOperation(runner)`（校验/归一化 `{state, questions: Record<id, {type, instructions, criteria?|levels?}>, provider?, model?}`）、`createDecisionBridge(operation)`（RPC handler，映射 `DecisionError` → `{ok:false,error:{code,message,details}}`）与 `createDecisionTool(operation)`。`apply` 里 `const operation = createDecisionOperation(createDecisionRunner(ctx, config))` 后同时交给 `registerDecisionRunTool` 与 `registerDecisionBridge`，两条入口共用同一实例。`createDecisionRunner` 每次调用重新读取 volatile 的 `providers` / `defaultProvider` / `defaultModels` / `timeoutMs`，设置页改动能立即作用于面板与 tool（Loader 对 volatile-only 改动只更新引用、不重跑 `apply`）。
    - **`decision_run`**：注册到 `ctx.tools.register`（`inject` 已含 `tools`）。schema 的 `questions` 是 `additionalProperties` 对象，逐题声明 `type`（noul/choice/score 枚举）、`instructions`、`criteria`（choice 选项 map）与 `levels`（score 档位数组）；`provider` / `model` 可选。输出 schema 声明 `answers` / `provider` / `model` / `attempts` / `status` / `latencyMs`（`usage` 可选），render 返回 JSON 文本块。
    - **右侧栏注册结论**：参考 `@deepseek-ai/dsh-client-ui-sidebar-right` 的 `tab-registry.ts` / `service.ts`（asar 内源码）与内置 forge 插件（`dsh-experimental-client-ui-forge/src/client/mount.ts:351-362`）：tab 类型用 `ctx.sidebarRightTabs.register({ id, kind, title, guide })` 注册，`guide` 条目即右侧栏「＋」新建页列表里的入口；正文与标题分别用 `ctx.slots.register({ name: 'sidebar.right.pane.tab' | 'sidebar.right.pane.tab.title', key: <tab id> }, ...)`。打开由 `ctx.sidebarRight.openTab(kind)`（guide 点击走控制器），**`ctx.layout.openRightbar()` 不是实际 API**，§5.1 已同步更正。
    - **面板**：Provider/模型联动（`defaultModels[providerId]` 记忆，运行成功后回写）、State、可增删问题卡（Choice 选项行 / Score 档位行均带 `×`）、按题型结果渲染（choice 概率条 + 选中项、score 分值 + 档位分布、noul 0–1 概率条，外加 confidence/usage/耗时/状态）与错误码文案。CSS 容器查询：窄栏单列（State → 问题 → 结果），容器 ≥ 720px 双栏「输入 | 结果」，面板内部滚动。
    - **验证**：`_m4_probe/test-m4-host.mjs` + `_m4_probe/test-m4-client.mjs` 覆盖操作/工具/桥/挂载与交互；`_m4_probe/real-clef-tool.mjs` 经 tool 路径真调 `clef-flash` 通过（HTTP 200、1 次尝试、`usage.input_tokens=154`、`noul≈0.94`）；`_m2_probe` 三套与 `_m3_probe/test-adapter.mjs` 保持全绿。

17. **M4 面板桥修复（bundle v1.4.1）：`connection.rpc.handle` 对第三方 fiber 不可用，改走 `/api` 精确 Fetch 路由**：
    - **现象**：test profile 的 M4 面板填好表单点「运行」恒定显示「面板连不上 Host。刷新页面后重试。」，错误码 `bridge-unavailable`。客户端把所有 `rpc.call` 抛错都映射成这个码，所以该码本身不代表真实原因。
    - **日志证据**：`~/.dsh/logs/desktop-next.log`（2026-12-07T16:42:28.343Z、16:54:05.657Z 两次启动）记录同一个错误：
      `Error: cannot get property "webServer" without inject`
      栈顶为 `Fiber.<anonymous> (dsh-client-connection/lib/index.js:871:35)` → `Proxy.register`（同文件 `:871:16`，即 `owner.effect(() => owner.webServer.register(route))`）→ 我们旧代码（1.4.0 安装副本）`index.js:1476`（第二次启动为 `:1487`）的 `rpc.handle` → `index.js:1479` 的 `registerDecisionBridge`。插件加载没有失败（`plugins.summary ... failed:0`），但路由从未挂上，POST `/decision-playground/run` 404，客户端按 transport failure 处理。
    - **排除项**：channel 命名/校验不是原因。`CHANNEL_PATTERN = /^\/[A-Za-z0-9._~-]+$/`（`dsh-client-connection/src/rpc-host.ts:37`）接受 `/decision-playground`；`assertChannel` 只额外拒绝保留的 `/api`（同文件 `:395-398`）。相对 URL 也不是原因：官方 `createWebConnectionRpc` 固定把 `${channel}/${endpoint}` 去掉前导斜杠后 `fetch`（`src/client/rpc.ts:46-56`），页面 base 在 `http://127.0.0.1:<port>/` 时解析结果正确。
    - **根因**：`HostConnectionService` 的构造函数把 `this.owner = ctx` 存为 **Connection 插件自己的**上下文（`src/rpc-host.ts:93`，其 `inject` 只有 `['credentials']`）；`get rpc()` 用 `this.ctx`（`:105-110`），Cordis 读服务访问器时会带上“服务定义处”的 shadow，于是 `register`（`:253-277`）里 `owner.effect(() => owner.webServer.register(route))`（`:274-276`）的 `owner.webServer` 读取按 **Connection 插件 fiber** 的 inject 集校验。该 fiber 从不 inject `webServer`（它只在 `apply` 里另开 `ctx.inject(['webServer'], webCtx => ...)` 挂 `/api`），所以必然抛错。把 `webServer` 加到**调用方**的 inject 里没用：用真实 Cordis + asar 里的 `dsh-client-connection` 验证过，`inject: ['connection']` 与 `['connection', 'webServer']` 都在 `rpc.handle` 处抛出同一条错。结论：DSH 0.2.2-rc.5 没有为第三方插件留出 `rpc.handle` 这条通道（内部也只有 `intercept('/api')` 的使用方）。
    - **修法**：Host 改用同一 `connection` 服务公开的精确 Fetch 路由注册 `connection.fetch.register({ path: '/api/decision-playground/run', methods: ['POST'], requestBody: 'buffered', fetch })`。`registerFetchRoute`（`src/rpc-host.ts:234-250`）只读写自己的 `fetchRoutes` map，并用**调用方 fiber** 的 `effect` 管理生命周期，不访问 `webServer`；请求由 Connection 插件已挂载的 `/api` 前缀路由接收（Host/Origin fence + 浏览器认证 + Peer admission 全部照旧），`createSharedFetchHandler` 先查精确路由（`src/rpc-host.ts:218-231`）。Host 的 `fetch` 实现复刻 `rpcFetchHandler` 的包络校验（`client-request`/`server-response`、method 必须等于 endpoint、JSON content type），所以 Client 半仍是官方 `createWebConnectionRpc`，只是 channel 改为 `/api`、endpoint 改为 `decision-playground/run`。
    - **诊断改进**：Host 注册失败时 `ctx.logger.error` 记录路由与真实错误后重抛（不再只有 Cordis 的裸错误）；Client 的 `runDecision` catch 改为 `bridgeCallFailure`：transport failure 映射为 `bridge-transport`（其余为 `bridge-failure`），把原始 `transport failure ... HTTP 404`、错误名和 `details.status` 保留到失败对象，敏感形态（`token=`/`api_key=`/`secret=`/`authorization:`）先脱敏再截断到 300 字符，并 `console.warn` 一条不含 payload 的诊断；面板文案仍映射 `errBridge`，结果区额外显示技术码与 HTTP 状态。
    - **验证**：新增 `_m4_probe/test-m4-bridge-wire.mjs`：用 asar 里真实的 `@deepseek-ai/cordis` + `dsh-client-connection`（Host `HostConnectionService`、`createSharedFetchHandler`、浏览器 `installConnection`/`createWebConnectionRpc`），按官方 webserver 前缀匹配规则起最小 HTTP server，证明面板相对 URL `api/decision-playground/run` 解析为 `/api/decision-playground/run`、精确路由命中并返回 provider answers；同一探针的负向用例复现旧 `rpc.handle` 的 `cannot get property "webServer" without inject` 且不留路由。所有既往用例保持全绿，`real-clef-tool.mjs` 仍通过。

18. **修复批次 R1（bundle v1.4.2）：测试基建先行**：独立代码审查确认 9 项缺陷，修复按 R1–R4 分批；R1 先建立测试可信度，因为 R2–R4 的验收都依赖探针结论。本批承接审查第 9 项与两项测试基建缺陷（失败退出码、加载目标可见），其余 6 项按报告编号由 R2–R4 修复（完成时在各批条目补记；本批不改动它们的实现）。
    - **缺陷 A（测试基建）：断言失败必须非零退出**。此前 `_m2_probe` 三套只打印 `FAILURES=n` 而始终退出 0，红套件会被读成绿。新增共享出口 `_probe_shared/probe-report.mjs`：`finish()` 在 `FAILURES>0` 时设 `process.exitCode = 1`；`installExitGuards()` 把未捕获异常与未处理 rejection 也映射为 1。7 套探针（M2 三套、`_m3_probe/test-adapter.mjs`、M4 三套）统一改用，M3/M4 原有的尾部 `process.exit(...)` 一并收敛到该出口。自检 `_probe_shared/verify-probe-exits.mjs` 以 `DP_PROBE_SENTINEL_FAIL=1` 给每套注入一条故意失败的断言，断言退出码为 1（7/7）；同一套无哨兵时退出 0（证明哨兵是唯一差异）；再以未捕获异常走一次 guard 断言退出 1。
    - **缺陷 B（测试基建）：加载目标可见**。每套探针启动即打印 `PROBE` / `TARGET`（file URL）/ `TARGET_KIND`（installed-copy | repo-source | override）/ `BUNDLE_VERSION`（读最近 package.json），结尾再打印一次 `REPORT_TARGET=...`，只有看尾部日志也不会认错被测物。默认目标统一为 test profile 安装副本（其 `node_modules` 是唯一带 `@deepseek-ai/schemastery` 的树），argv[2] 可传 file URL 或普通路径覆盖；`_m4_probe/test-m4-bridge-wire.mjs` 原先默认仓库源码会 `ERR_MODULE_NOT_FOUND`，现随约定改为安装副本，usage 注释同步。默认目标可通过 `DP_PROBE_PROFILE` 换 profile，不写死。
    - **第 9 项：合法问题/选项 ID `__proto__`、`constructor` 被静默吞掉**。`buildQuestions` 的 questions map、choice 选项 map、`normalizeQuestionRecord` 的选项 map 全部改用 `Object.create(null)` 作 own-key 容器（own property 能被 `JSON.stringify` 正常输出）；`normalizeAnswers` 的 `answers[id]`、`normalizeQuestionRecord` 的 `questions[id]` 改为 `Object.hasOwn` 取值；`normalizeAnswers` 按 provider 键构造的 `probabilities` / `legend` 同样用 null-prototype，避免概率键被吞；`client.js` 的 `questionsToRecord`（请求 map 与 choice 选项 map）与结果渲染的 option map 同步。优先保留合法 ID，未采用“拒绝 `__proto__`/`constructor` 键”的退路。回归覆盖三段：`_m3_probe/test-adapter.mjs` 的构造→`JSON.stringify`→解析→`normalizeAnswers` 全往返（问题 ID、choice 选项键、概率键），`_m4_probe/test-m4-host.mjs` 的 tool 输入 JSON map，`_m4_probe/test-m4-client.mjs` 的面板 UI 填写→RPC payload。反向对照：把同样三处临时还原成 `{}` 的安装副本上，adapter 4 FAIL/退出 1、host 2 FAIL/退出 1、client 4 FAIL/退出 1，确认回归能抓住原缺陷；还原副本跑完即删除。
    - **验证**：7 套探针在安装副本 1.4.2 上全绿（各自退出码 0；M2 70/89/35 项，M3 121 项，M4 host 61 项、client 66 项、bridge 15 项）；`_probe_shared/verify-probe-exits.mjs` 9/9 通过且退出 0；bundle 两文件、全部探针与共享模块 `node --check` 通过；安装副本与仓库 md5 一致。
    - **R2 补记（审查 #1 Critical：`timeoutMs` 不覆盖响应体读取）**。`attemptOnce` 的计时器改为覆盖 fetch + 读体整段，只在正文消费完后清理；读到一半超时由 `AbortController` 中止，错误码仍为 `timeout`。新增 `MAX_RESPONSE_BYTES = 1 MiB`：先查 `content-length`，再按流分块累计，超限一律按 `bad-response` 处理（缺失或撒谎的头都拦得住）。
    - **R2 补记（审查 #2 Important：AbortSignal 不贯穿执行链）**。`cancelled` 成为 M3 九码表之外的第十个稳定错误码（不重试，与 `timeout` 共用 abort 通道但错误码区分）；`createDecisionOperation` 把 `{signal}` 交给 runner，`runDecision` 传入每次 `attemptOnce`，重试 backoff 用可中断等待（abort 立即醒，并清掉计时器）。bridge、`decision_run` tool、`/api` 精确 Fetch 路由三条入口都转发 signal；面板运行中按钮变「取消」并真传 `AbortController.signal`，取消后按钮恢复、结果区显示 `errCancelled`（中英文），`cancelled` 不会被误报成 bridge transport。
    - **R2 验证（先红后绿）**：修复前用审查复现（`timeoutMs=20` + 永不结束的 `response.text()`）在安装副本上跑新增用例：`kind=pending elapsed=1009ms`（14 FAIL / 退出 1）；运行中 abort 与 backoff abort 同为 `pending`（约 1501ms），已 aborted 的 signal 仍发起 2 次 fetch，1 MiB+ 响应不被拒绝，operation/bridge/route 丢失 signal。修复后同一套用例 17/17 PASS：body 超时 30ms、fetch 挂起 31ms、请求中 abort 31ms（fetch=1）、backoff abort 46ms（fetch=1）、超限 text/content-length/stream 均 `bad-response`，正常流式体不受影响；client 取消 5/5 PASS。7 套探针在安装副本 1.4.2 上退出 0（M2 70/89/35、M3 138、M4 host 62 / client 71 / bridge 15），`verify-probe-exits.mjs` 9/9；`real-clef-tool.mjs` 仍为 200 / 1 次 / 1666ms / 154 input tokens。
    - **R3 补记（审查 #3/#4/#6，bundle 保持 1.4.2）**：本批处理凭据隔离与所有权三项，两项设计决策由用户拍板。新增第 8 套探针 `_m4_probe/test-m4-credentials.mjs`，修复前在安装副本 1.4.2 上 **17 FAIL / exit 1**（其中 1 条是首轮过严的 UI 断言——行只显示三态文案、不显示引用名——已校准；其余 16 条对应 #3/#4/#6），修复后 **0 FAIL / exit 0**。
      - **#3 凭据派生碰撞（拍板：哈希后缀）**：`refSegment` 把 `-`/`.`/`_` 都归一为 `_`，而唯一性只查原始 ID，因此 `a-b` 与 `a_b` 旧派生同为 `DECISION_PLAYGROUND_A_B_API_KEY`，两行合法共存却共用/互删凭据。现在派生名统一为 `DECISION_PLAYGROUND_<SANITIZED>_<HASH6>_API_KEY`（附加凭据 `..._ACCOUNT_ID`），`HASH6 = sha256(原始 ID)` 前 6 位十六进制：`a-b → d44362`、`a_b → 648fa9`、`a.b → 2e7336`、`a__b → 63e5c1`；名字仍满足 `^[A-Za-z_][A-Za-z0-9_]*$`。内置共享引用 `CLOUDFLARE_AUTH_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 规则不变，仅原生行复用。
      - **存量零迁移**：有效引用规则把合法的持久化非共享引用放在派生之前，旧的无哈希派生名作为 persisted ref 继续生效；`upgradeProviderSpec` 只补注释说明、**不搬移任何 secret 值**；只有新保存的行才写新名。
      - **#4 引用解释不一致（拍板：Host 规则为唯一 owner，零迁移）**：唯一规则 = **合法的持久化非共享 `credentialRef`（若存在） > 按 ID 派生（含 HASH6）**；内置原生行固定共享名。Host 新增 `providerCredentialRefsFor(spec)`（`runDecision` 使用），Client 的 `credentialRefsOf(spec)` 同规则（设置页显示与保存回写使用），三处从此同一结论。存量 `CUSTOM_ALIAS` 在设置页显示「已保存」，runner 也读 `CUSTOM_ALIAS`；修复前 runner 读 `DECISION_PLAYGROUND_ACME_822b33_API_KEY` 并报 `credential-missing`，即"显示已保存而运行读别的引用"。
      - **等价机制结论（双实现 + 强制矩阵）**：核实 `@deepseek-ai/dsh-client-modules` 的浏览器模块表后确认共享模块做不到——factory 的同步 `require(spec)` 只解析 platform seed 与已注册包 factory，**不支持包内相对文件**；`require.async('./client.<name>.js')` 只接受构建期产出的 `client.*.js` chunk，且异步返回，无法在渲染/保存路径同步求值。故采用双实现：Host 用 `node:crypto` sha256，Client 内置等价纯 JS SHA-256；探针用 15 行输入逐字符比对两端 `resolveCredentialRefs` 结果，并比对 9 个 id（含非 ASCII）的 hash6，任何漂移立即变红。
      - **#6 删除静默残留**：`deleteProvider` 逐项 `await credentials.unset` 并检查 `ok`，失败引用**只列名字不列值**，页面出现「重试清除」入口；文案明确"配置删除与凭据清除非原子"；重试只重试残留引用，全部成功才清空。（R6 #2 起重试前重算当前引用，复用项保留，见下。）删除配置的 `providers.filter(entry => entry.id !== provider.id)` 行身份语义本批未改（重复 id 的 filter 全灭属 R4 #5）。
      - **验证**：修复后 8 套探针全部退出 0（M2 host / client / write、M3 adapter、M4 host / client / bridge / credentials），`verify-probe-exits.mjs` 10/10；`real-clef-tool.mjs` 仍 200 / 1 次尝试 / 2618ms / 154 input tokens（原生 clef 共享引用未被破坏）；`dsh --profile test --dump-config` 不含任何凭据明文；仓库与 test profile 安装副本 `index.js`/`client.js` md5 两两一致，`node --check` 全过。
    - **R4 补记（审查 #5/#7，bundle 保持 1.4.2）**：本批处理提供商行身份与双入口必填校验，新增第 9 套探针 `_m4_probe/test-m4-rows-validation.mjs`（44 条断言）。修复前在安装副本 1.4.2 上 **24 FAIL / exit 1**，修复后 **44/44 PASS / exit 0**；既有 9 套（含 `verify-probe-exits.mjs` 哨兵自检）与新套共 10 套全部退出 0，哨兵自检自身 11/11。
      - **#5 重复 ID 的删除/编辑语义（行身份）**：`deleteProvider` / `openEditor` 改按**存储下标**定位行，删除时用 `removeProviderAt` 只 splice 被点击的那一行，保存用 `putProviderAt` 只替换打开的那一行；`openId`（按 id 比较，同 ID 会同时展开/关闭两行）改为 `openRow`（下标）。重复 ID 行删除后 `defaultModels[id]` 只在该 id 不再被任何幸存行使用时删除，`defaultProvider` 同理。凭据清理保持 R3 所有权规则（只清该行自有引用、跳过 `CLOUDFLARE_*` 共享引用），并新增"仍被幸存行使用则不清"的保护：同 ID 派生同一引用时删多余行不会清掉仍在用的密钥；行携带各自持久化引用时只清被删行的那个。`residualRefs` 重试逻辑不变。（R6 #2 改为重试前重算，见下。）
      - **#5 去重修复视图**：设置页读取的是原始 stored 列表（运行时才 `dedupeProviders`），因此手改配置的重复 id 可见。新增 `dp-duplicate-providers` 提示块：按 id 分组列出每行摘要（显示名 · 端点 · 模型数 · 凭据名）与「删除这一行」按钮，逐行删到唯一后提示消失；Host 写入门禁 `validateProviderList` 随即放行。保存路径也会先查重复 id，避免直接把 Host 拒绝抛给用户。（R6 改为本地草稿一次提交，见下。）
      - **#7 必填规则收敛到共享 normalization**：新增两个内部 helper `normalizeChoiceCriteria(id, criteria)` 与 `normalizeScoreLevels(id, question)`，`buildQuestions`（线上映射）和 `normalizeQuestionRecord`（tool 与 panel bridge 共用的 operation 输入）调用同一份规则：Choice 的 `criteria` 必须是非空对象（每项 key 非空、说明为字符串），Score 的 `levels` 必须是 ≥2 项的非空字符串数组（线上映射成 `criteria: string[]`；旧调用方把数组写在 `criteria` 的兼容路径保留），Noul 不变。拒绝码统一 `bad-request`，文案固定为 `Question "<id>" choice criteria must be an option map` / `... must list at least one option` / `... score levels must be a list of level labels` / `... must have at least two entries` / `needs a text label for every level`。面板保留提前拦截并同步 ≥2 档规则（新增 `tooFewLevels` 文案）；`decision_run` 的描述与字段说明同步声明必填。tool 与 bridge 对同一非法输入的 failure payload（code/message/details）逐字段一致，且拒绝发生在 runner 之前。
      - **验证**：`real-clef-tool.mjs` 仍 200 / 1 次尝试 / 5007ms / 154 input tokens（noul 路径不受影响）；`dsh --profile test --dump-config` 不含凭据明文（对 2 个真实凭据值做包含检查，leaked=false）；`_m3_probe/scan-secrets.mjs` 0 命中；安装 remove→add 后仓库与 test profile 的 `index.js`/`client.js` md5 一致；bundle 两文件、9 套探针与共享模块 `node --check` 全过。
    - **R5 补记（用户实测面板布局缺陷，bundle v1.4.3）**：右侧栏面板在问题/选项较多时压缩顶部控件行——截图里 Provider/模型 标签可见、其控件行高度塌陷，下方问题卡看似正常。
      - **根因（CSS，修复前 `client.js` 行号）**：面板根 `.dp-play`（:393）是 `display:flex; flex-direction:column` 且 `overflow:auto; min-height:0` 的唯一滚动容器，高度由右侧栏宿主约束。直接子项 `.dp-play-head`、`.dp-card.dp-play-toolbar`（:397）与 `.dp-play-grid`（:400）都没设 `flex`，沿用默认 `flex-shrink:1`：内容总高超过面板高度时所有块按比例被压短。工具行又继承 `.dp-card { overflow:hidden }`（:328），被压矮的部分直接裁掉；它的 `align-items:flex-end` 把 label 顶在上沿、先裁 select，于是看到"标签在、控件塌"。`.dp-play-grid` 同样被压缩，问题卡只是先占住高度，并非有意折叠——DOM 没有 `details`/`summary`/clamp/hidden 语义。窄栏 `@media (max-width:520px)` 与 `@container (min-width:720px)` 只改布局，不参与压缩。
      - **修法**：面板内列容器的子项一律保持自然高度——`.dp-play > *`、`.dp-play-main > *`、`.dp-play-aside > *`、`.dp-section > *` 设 `flex: 0 0 auto`；工具行与问题卡显式 `overflow: visible`，上层再出现意外压缩也不会裁掉控件；滚动仍由 `.dp-play` 的 `overflow: auto` 承担（等价于 `overflow-y: auto`），未新增固定高度或 `max-height`。窄栏单列、宽栏双栏与 ≤520px 堆叠规则不变。
      - **回归**：新增第 10 套探针 `_m4_probe/test-m4-panel-layout.mjs`（30 条断言）。静态段钉住滚动语义、四处 `flex:0 0 auto`、面板块无固定高度、工具行/问题卡不裁切；挂载段把真实面板操作到 8 张问题卡（choice 3 张各 6 选项、score 3 张各 5 档位、noul 2 张），断言 9 张卡（含 State）、33 个选项/档位行、全部 `onChange` 与长文本值完整存在，且无 `hidden`/`display:none`/`details`/`summary`/内联裁切。修复前仓库源码 **7 FAIL / exit 1**（全部为静态规则），修复后 **30/30 PASS / exit 0**。`verify-probe-exits.mjs` 的哨兵清单纳入该套（10 套）。
      - **验证**：安装 remove→add 后仓库与 test profile 副本 `index.js`/`client.js` md5 一致；10 套探针在安装副本上全部退出 0；哨兵自检 12/12；`node --check` 全过；`dsh --profile test --dump-config` 无凭据明文；`_m3_probe/scan-secrets.mjs` 0 命中。人类目检清单见 DETAIL「右侧栏主面板（M4）· 布局回归（R5）」。
    - **R6 补记（二轮独立复审，bundle v1.4.4）**：二轮复审确认上轮 9 项中 **8 项关闭、1 项部分**（状态表见下），并新增 3 项 Important，均带行号与真实门禁复现；本批按用户批准方案修复，另补齐一项复审 evidence gap。

      | 复审项 | 状态 | 本批处理 |
      |---|---|---|
      | 上轮 9 项 | 8 关闭 / 1 部分（二轮结论） | 不重开，沿用二轮状态 |
      | 二轮 #1 重复 ID 修复视图无法在真实门禁下逐行完成 | 已关闭 | 本地草稿 + 一次提交 |
      | 二轮 #2 残留凭据重试误删新配置复用的引用 | 已关闭 | 从当前 providers 重算并保留复用项 |
      | 二轮 #3 凭据写入失败后清空输入、关闭编辑器 | 已关闭 | 保留面板与内存暂存值，只重试失败项 |
      | 二轮 evidence gap：tool `criteria` 声明为 object | 已关闭 | `oneOf` 兼容 choice map 与旧 score 数组 + 断言 |
      - **#1 重复 ID 修复视图（真实门禁）**：旧实现每删一行就把完整 `providers` 提交一次；Host 的写入门禁 `validateProviderList`（`index.js` 477-482）拒绝仍含重复 ID 的候选——三行同 `acme` 删一行后剩两行仍被拒，两组重复同样卡死，修复视图因此只能在内存里越删越少、却永远写不进去。旧的 `_m4_probe/test-m4-rows-validation.mjs` 里 `mutate()` 无条件返回成功，正是漏掉这条真实门禁的原因。现在修复视图改**本地草稿 + 一次提交**：每组重复 ID 的每行带一个「保留这一行」单选标记（`repairChoices` 仅存在组件 state），底部「应用修复」一次算出收敛后的完整 `providers`，跨所有重复组一并提交；`撤销` 清空本地标记；未在每组选定一行时本地先拒绝，绝不把必然被拒的候选发给 Host。被删行自有且未被幸存行使用的凭据仍按 R3 规则清理。普通配置写入**照样严格拒绝重复**；把未收敛列表交给 Host 仍会被真实门禁拒绝。
      - **#2 残留凭据重试（保留复用引用）**：首次删除时已有「幸存行仍使用 / 共享引用则不清」的保护，但重试直接对旧 `residualRefs` 逐项 `unset`，不重查当前配置。触发链：删除 → `unset` 失败 → 新行复用该引用 → 点重试 → 新行凭据被撤。现在重试前用 `credentialRefsInUse(currentProviders)`（与 `credentialRefsOf` / `providerCredentialRefsFor` 同一所有权规则）重算全部有效引用：共享引用与仍被任何当前行读取的引用进入保留态（`retainedRefs`，UI 在 `dp-retained-credentials` 中逐项标「保留」），只有真正无主的引用才 `unset`；已复用项从「待清除」清单转为「保留」展示，不再出现删除按钮语义。
      - **#3 凭据写入失败恢复**：配置保存成功后若凭据 `set` 失败，不再清空 `secret`/`accountId` 或关闭面板。草稿转为已保存行（新建行切到编辑面板，避免再次保存时追加同 ID 行），失败引用名（只记 `ref` 与来源字段，绝不记值）列在 `dp-credential-save-failed`，清空动作推迟到全部成功；「重试凭据写入」只重试失败项，成功后清空暂存并收起面板。取消/离开面板显式丢弃暂存。暂存值只存在于组件 state 与密码输入框，配置 payload 与日志都不含值（回归用例逐项扫描）。
      - **evidence gap（tool schema 兼容）**：`createDecisionTool` 的 `criteria` 原声明为 `type: "object"`，而 `normalizeScoreLevels` 保留旧的 `criteria: string[]` 兼容路径；DSH 对 `ctx.tools.register` 的 `parameters` 只做模型侧投影（本地参数校验只发生在 `defineTool` 的作者 schema 路径），因此模型/供应商若按 schema 预检会先拒绝旧写法，使兼容分支不可达。现改为 `oneOf: [{ type: "object" }, { type: "array", items: { type: "string" } }]`，描述同时说明两种形态；`_m4_probe/test-m4-host.mjs` 新增结构断言，修复前 1 FAIL、修复后 63/63 PASS。
      - **回归（真实 cordis 门禁）**：新增第 11 套探针 `_m4_probe/test-m4-repair-gate.mjs`，用 asar carrier 里真实的 `@deepseek-ai/cordis` 把真实 `index.js` 注册成插件，配置表单 double 在存储前调用 `fiber.resolveConfig(candidate)`（与 config editor 同一 `internal/config` waterfall）。覆盖：①三行同 ID 逐行标记 → 一次应用 → 真实门禁接受、只剩标记行；②双组重复一次应用全部收敛；③未收敛写入（主列表删一行后仍重复）→ 真实门禁拒绝且页面不假装保存；④普通重复候选仍拒绝、唯一候选仍接受；⑤失败删除 → 新行复用引用 → 重试只清无主引用、复用引用保留且 `describe` 仍为已设置；⑥配置已存/凭据失败 → 面板与暂存值保留、失败引用名列出、重试只重试失败项；⑦取消丢弃暂存。修复前在安装副本 1.4.3 上 **25 FAIL / exit 1**（含真实门禁拒绝信息 `Provider id "acme" is used by more than one provider`），修复后 **48/48 PASS / exit 0**。`test-m4-rows-validation.mjs` 同步改为新交互（修复前 2 FAIL、修复后 46/46 PASS），`test-m4-host.mjs` 63/63。
      - **验证**：11 套探针（M2 三套、M3 adapter、M4 host/client/panel-layout/bridge-wire/credentials/rows-validation/repair-gate）在安装副本 1.4.4 上全部退出 0：71 / 89 / 35 / 138 / 63 / 71 / 30 / 15 / 36 / 46 / 48；`_probe_shared/verify-probe-exits.mjs` 13/13（11 套哨兵 + clean + guard）；`_m2_probe/hook-harness.mjs` 在 carrier 中 7/7。`real-clef-tool.mjs` 经 tool 路径仍为 HTTP 200 / 1 次尝试 / 1639 ms / 154 input tokens / `noul≈0.959`。`dsh --profile test --dump-config` 无 `FAKE_STAGED*` / `FAKE_PROBE_KEY`，`_m3_probe/scan-secrets.mjs` 0 命中；全部探针、bundle 两文件与共享模块 `node --check` 通过；安装 remove→add 后仓库与 test profile 的 `index.js` / `client.js` / `package.json` md5 一致。



    - **R7 补记（三轮独立复审，bundle v1.4.5）**：三轮复审确认上轮 3 项已全部关闭，新增 4 项 Important，均带行号与复现，且全部集中在设置页的异步/状态管理。按审查建议的优先级（操作代际统一 → 重试重解析 → 队列合并）先建立操作代际机制，四个修复共用。

      | 复审项 | 状态 | 本批处理 |
      |---|---|---|
      | 三轮 #1 去重后未重定位/关闭幸存编辑器，保存写错行 | 已关闭 | 结构修复（应用修复/行删除）关闭并丢弃幸存编辑器草稿与暂存凭据 |
      | 三轮 #2 新删除/去重覆盖旧残留凭据队列 | 已关闭 | `residualRefs` / `retainedRefs` 按引用集合合并 |
      | 三轮 #3 配置变化后凭据重试仍写旧引用 | 已关闭 | 重试前按最新快照重解析，引用变化则停止并要求重新输入 |
      | 三轮 #4 凭据写入期间切换/取消，旧操作污染新面板 | 已关闭 | 保存/重试携带 opEpoch + draftId，过期完成静默丢弃 |

      - **操作代际（opEpoch / draftId）**：设置页组件新增稳定的 `operationGeneration` 对象（`{epoch, draftId, active}`，用 `useState(() => ({...}))` 持有而不是 `useRef`——设置页探针的 hooks 替身只实现 `useState` / `useEffect`）。`beginOperation()` 递增 `epoch`、登记 active 并置 busy，返回 `{epoch, draftId}` 令牌；`endOperation()` 递减 active、归零才清 busy；`isCurrentOperation(token)` 同时比较 `epoch` 与 `draftId`。`openEditor` / `closeEditor` / `startDraft`、结构变化、以及每次敏感输入（API key / Account ID 的 `onChange`）都递增代际；只有当前代写操作可以更新 UI，过期完成（切换行、取消、输入变化之后）只做 busy 计数，不改任何面板状态。
      - **#1 结构修复关闭编辑器（采用审查建议的保守分支）**：`applyDuplicateRepair` 与 `deleteProvider` 在配置写入成功后调用 `discardEditorForStructure()`：关闭面板、丢弃 `draft` / `secret` / `accountId` / `credentialSaveFailures`、递增代际，并提示「提供商结构已变化，编辑已关闭，暂存的输入值已丢弃。」；不再按 `openRow > index` 平移下标。未采用"保留编辑、按行身份重算下标并迁移暂存凭据/失败项"的替代方案：结构修复可一次移除多行，迁移失败清单还需要额外的行身份映射，关闭+丢弃在语义上更确定，也符合审查给出的优先选项。
      - **#2 残留凭据队列按引用集合合并**：`residualRefs` 不再在删除/去重开始时清空。`mergeResidualOutcome(attempted, failed, currentProviders)` 以旧队列为基础：成功 `unset` 的引用移出、失败引用追加，保留态每次用 `credentialRefsInUse(currentProviders)` 重算（共享引用与仍被幸存行读取的引用标「保留」）。配置写入返回失败时直接返回，旧队列与旧重试入口原样保留。
      - **#3 引用漂移重试拦截**：失败项在入队时记录 `{ref, field, rowId, rowKind}`。`retryCredentialSave` 在每次写入前用 `resolveRetryTarget(item)` 按最新快照重新解析：`openRow` 失效、行 id/kind 变化、或该字段的有效引用（`credentialRefsOf`，与 `providerCredentialRefsFor` 同一规则）不再等于队列里的旧 ref，即判为漂移；该失败项标 `stale` 保留展示、UI 提示「这行在已保存配置中的凭据引用已经变化。请重新输入；旧引用未被写入。」，绝不向旧 ref 或新 ref 写入暂存值。
      - **#4 过期凭据写入不再污染新面板**：`saveDraft` 与 `retryCredentialSave` 全程携带操作令牌；配置写入完成后、每次 `credentials.set` 前后以及最终 UI 更新前都检查代际。切换行、取消、敏感输入变化都会让旧操作过期：旧行不再被重新打开、旧失败清单不再恢复、新面板输入不被清空、新面板不被关闭、旧暂存值也不在过期后写入。
      - **回归**：新增第 12 套探针 `_m4_probe/test-m4-op-epoch.mjs`（36 项），用真实 `client.js` + 可变配置表单/凭据 RPC 替身覆盖四段：①四行复现（编辑 Alpha → 保留 Old Two 应用修复）后编辑器关闭并提示，重新打开 Zeta 保存只写该行；行删除同样关闭幸存编辑器。②失败删除 → 配置写入被拒 → 再次删除 → 旧引用仍在队列，重试重新尝试两项且只移除成功项。③Account ID 写入失败 → 外部改该行引用 → 重试零写入并提示重新输入。④慢 `credentials.set` 期间切行/取消，旧完成不重开旧行、不清新输入、不恢复失败清单。修复前在安装副本 1.4.4 上 **15 FAIL / exit 1**（对应四项复现），修复后 **36/36 PASS / exit 0**。
      - **验证**：12 套探针（M2 三套、M3 adapter、M4 host/client/panel-layout/bridge-wire/credentials/rows-validation/repair-gate/op-epoch）在安装副本 1.4.5 上全部退出 0：71 / 89 / 35 / 138 / 63 / 71 / 30 / 15 / 36 / 46 / 48 / 36；`_probe_shared/verify-probe-exits.mjs` 14/14（12 套哨兵 + clean + guard）；`_m2_probe/hook-harness.mjs` 在 carrier 中 7/7。`real-clef-tool.mjs` 经 tool 路径仍为 HTTP 200 / 1 次尝试 / 861 ms / 154 input tokens / `noul≈0.959`。`dsh --profile test --dump-config` 无 `FAKE_STAGED*` / `FAKE_PROBE_KEY` / 本轮新增 `STAGED_*` / `ACCOUNT_STAGED` 明文；`_m3_probe/scan-secrets.mjs` 0 命中；全部探针、bundle 两文件与共享模块 `node --check` 通过；安装 remove→add 后仓库与 test profile 的 `index.js` / `client.js` / `package.json` md5 一致。
