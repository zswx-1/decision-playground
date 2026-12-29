# 决策台（Decision Playground）

把一段状态（state）和一组问题交给模型提供商，收回按题型结构化的答案。

## 用途（v1 范围）

- 右侧栏 tab 入口与主面板：Provider / 模型下拉（随提供商联动）、State 文本、问题卡、按题型渲染的结果。
- 提供商可增删：Jev、Clef 预设 + 自定义 System One 兼容端点；每家可维护模型目录。
- 三类问题：noul、choice、score（Choice 选项行与 Score 档位行均可增删）。
- 凭据全部入凭据中心（不落明文配置）；设置进插件设置页。
- Agent 工具：`decision_list_models` 查看已授权目录，`decision_run` 发起一次决策。

## 当前里程碑状态

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M1 | bundle 骨架安装 | 已完成 |
| M2 | 设置页 + 凭据 + 提供商/模型目录增删 | 已完成 |
| M3 | 适配层：真实调通 Jev / Clef / System One | 已完成（本版本 1.3.0；Clef 真实调用通过，Jev 适配代码由单测覆盖，未做真实调用——用户裁定） |
| M4 | 右侧栏 tab、三题型表单、结果与工具执行入口 | 1.5.1 基线已具备，Clef 曾经工具路径真实调用通过 |
| M5 | 独立授权区、逐模型授权、工具目录与显式选模 | 1.6.1 |

M3 起适配层在 `runDecision` 被调用时发送 HTTP 请求。M4 起面板和 `decision_run` 共用 Host 操作。1.6.0 起 Agent 工具入口先检查授权与就绪状态，并将运行失败封装为工具错误。用户在设置页底部的「允许 Agent 调用」区统一保存授权设置；只有总开关允许且模型显式授权时，Agent 才能发现和调用。

## 设置页位置

**插件 → 已安装插件 → 打开「决策台」详情页 → 「包含的组件」→ 点组件名「决策台 ›」**，即打开这份设置页。

- 它挂在 Plugins 页的行配置槽位（`plugins.row.config`，键 `dsh-decision-console#decision-playground`），所以入口是组件那一行右侧的配置控件，而不是「设置 → 内置插件」里的 tab。
- 「包含的组件」里该行显示的名称就是组件标题「决策台」；点开后页面顶部由 Plugins 页画标题、面包屑与开关，下方是本页内容。
- 插件包自己那一层的详情页（同一详情页上方，`plugins.bundle.config`）不承载本设置页；「设置 → 内置插件」也不承载。

## 设置页怎么用

页面从上到下依次为：

1. **默认项**（列表上方一行）：默认 Provider 下拉、超时（毫秒）。默认 Provider 选中即提交；超时只在失焦时提交有效更改：有效范围 1..2147483647 毫秒，范围内取整，非法或未变的值不写入并恢复为待提交值或已保存值。两项反馈按字段分开显示在下方（「默认 Provider · 已保存。」/「超时（毫秒） · 已保存。」）；同一字段的新提交才替换它的旧反馈，另一字段的成功不会清掉拒绝提示。被拒后按**最新已接受值**回退；超时输入框在写入等待期间新输入的值保留，不因中间成功或拒绝结果被覆盖。超时写入在**真正出队时再与当时的已保存值比较**，相同就跳过这次写入、也不显示「已保存」：等待期间改回原值时，若前一笔已被接受（已保存值已变成新值）仍要提交一次以恢复原值；若前一笔被拒（已保存值仍是原值），改回原值不再产生多余的重复提交。输入框里更新且尚未提交的值不会因上一笔成功而显示为已保存。
2. **提供商折叠行**：每行 `显示名称（内置/自定义徽标）● 凭据状态`，右侧 `编辑` / `删除`。默认折叠，一次只展开一个。点编辑 / 删除时按行内容在最新配置里找到该行：内容不同的同 ID 行可以分别编辑/删除，删一行只删那一行（R4）；内容完全相同的行无法区分，交给修复视图。该行已变化或不存在时，提示重新打开当前行再保存；删除 / 修复会关闭已打开的编辑面板并丢弃暂存值。
3. **修复视图**（存在重复或不合法 Provider ID 时显示）：重复 ID 每组列出行摘要（显示名 · 地址与端点 · 模型数与模型列表 · 凭据名；若两行摘要仍相同，补充差异字段（含原始显示名 displayName、模型条目与授权标记；原始 displayName 为空串显示为 displayName=(empty)、未设置显示为 displayName=(unset)），摘要与补充字段均一致时才提示内容完全相同），选一行保留；不合法的 ID 单独成组，固定标为删除。点「应用修复」一次保存：不合法的行被移除，凭据保留在凭据中心；重复组未保留的行被删除，只清除它们独占、其他行不再使用的凭据。默认 Provider 原本非空且被移除时改为剩余首行；被改动 id 的 `defaultModels` 更新为剩余行可用的模型，没有可用模型时删掉该项。选定后若修复列表指纹 repairIdentity（行 draftOf 内容与顺序，不含 agentEnabled）变化——如编辑 / 删除 / 重排 / 冲突暂时解决或另一次修复，即使随后恢复原列表——就清空暂存选择，需要重新选择（仅 agentEnabled 变化不改该指纹，应用时仍复核保留行授权）；重复组未选定时点应用会被本地拒绝。「重置保留选择」只清空本地标记与本地错误提示，不写配置；没有重复分组时不显示该按钮。

   若普通删除会让带有旧 Agent 勾选的同 ID 后续行接替首行，页面会在确认前阻止删除，并提示在修复视图选择保留行。保留同 ID 的首行会沿用该行已有的 Agent 授权。若选中此前被忽略的后续行且该行原有勾选，应用前会提示需要重新授权。修复保留该行的连接、模型和其余配置，清除该行未生效的旧勾选。其他提供商沿用各自的授权，总开关保持原值。若保留行还有重复模型 ID，先应用提供商修复，再编辑该行处理重复模型。要授权此前被忽略的模型，请到「允许 Agent 调用」区重新勾选并保存。
4. **添加入口**：`＋ 添加模型提供商`。点按钮后**在按钮下方**展开选择区（不遮挡上方列表）：`预设模型提供商`（Jev · TypeSafe、Clef · Cloudflare）与 `自定义模型 API`（见下节）。
5. **独立授权区**：位于提供商列表、修复视图和添加入口之后，控制 Agent 总开关与逐模型授权；用法见「允许 Agent 调用」。

展开后的编辑面板：

- **凭据字段统一形态**：每一项凭据都是「标签 → 输入框 → 下方一行」。下方那一行包含状态文案、凭据名、Host 报告的来源串，以及**仅当该项已设置时出现**的「清除已保存凭据」。清除按钮永远紧贴它所清除的输入框，不再是面板顶部的独立状态行。
- **API 密钥**：密码框，不回显已存值；占位提示「粘贴新密钥以替换已保存的」。已保存时下方显示「使用已保存的 API key。」+ 凭据名 + 清除按钮。
- **凭据三态**：「未设置」/「仅环境变量 — 面板清除无效」/「已设置，可清除」。只有「已设置」状态出现清除按钮。
- **Clef** 多一项 **Account ID**（同样走凭据中心，同样是密码框 + 下方状态行）。两项凭据各有一个清除按钮，**各自只清自己的引用**：API key 按钮清 `CLOUDFLARE_AUTH_TOKEN`，Account ID 按钮清 `CLOUDFLARE_ACCOUNT_ID`。
- **自定义设置**（可折叠）：显示名称、API 地址、端点路径、重试策略（默认 / 不重试 / 激进）；API 协议固定显示 `System One`。
- **模型目录**：每行可编辑显示名、模型 ID 或删除该行；这里只维护提供商配置，不再放置 Agent 授权控件。授权在页面最下方的独立区单独保存。更改模型 ID 后原授权不会继承，需要重新勾选。删到空时主面板模型菜单为空。
- `取消` 丢弃草稿；`保存` 一次原子提交提供商列表、`defaultModels` 与 `defaultProvider`，再写入暂存的密钥。配置提交或凭据写入进行中修改显示名、端点这类普通字段只更新草稿，不会撤回已提交的写入，也不会隐藏失败清单；这些修改要等下次保存才提交。这里的取消与保存只作用于提供商配置，Agent 授权在独立区单独暂存和保存。

新增提供商：点 `＋ 添加模型提供商`，按钮下方展开**预设 / 自定义**两个入口。

**预设模型提供商**（两张）：`Jev · TypeSafe`、`Clef · Cloudflare`。选中后打开同一张平铺表单，并按下表预填 `kind`、显示名称、API 地址、端点路径与模型目录；**所有字段仍可改**：

| 预设 | kind | API 地址 | 端点路径 | 模型目录 |
|---|---|---|---|---|
| Jev · TypeSafe | `jev` | `https://api.typesafe.ai` | `/v1/systemone` | `jev-latest`、`jev-1.14.0` |
| Clef · Cloudflare | `clef` | `https://api.cloudflare.com/client/v4` | `/accounts/{accountId}/ai/run/@cf/cloudflare/{model}` | `clef`、`clef-flash`、`clef-omni` |

- Provider ID 由预设名自动生成**不重复**的建议值（列表里已有 `jev` / `clef` 时得到 `jev-2` / `clef-2`），可改；「以小写字母开头、`a-z0-9._-`」的校验不变，与现有 id 重复时仍拒绝保存。
- 预设只是预填；选 `Clef · Cloudflare` 时表单会多出 Account ID 字段（端点含 `{accountId}`），保存后进入折叠行列表，后续编辑仍旧用折叠行 + 编辑面板。

**自定义模型 API** 仍是原来的空白平铺表单（`kind: system-one`）。

新增提供商走一张**平铺表单**（不套「自定义设置」折叠组，所有字段一次可见，对齐 DSH 自带「自定义模型 API」表单）：

- **Provider ID**（占位 `acme-gateway`）：小写字母开头，只允许小写字母、数字、`.`、`-`、`_`；帮助文案「以小写字母开头的标识，在请求中唯一标识该提供商，并用于派生凭据名。」与现有 id 重复时拒绝保存。
- **显示名称**。
- **API 地址**（占位 `https://gateway.example/v1`）。
- **API 协议**：只读。自定义显示 `System One`，Jev 预设显示 `System One · Jev`，Clef 预设显示 `System One · Cloudflare`——线格式都是 System One，差别只在端点与凭据。
- **API 密钥**：密码框，走凭据中心；下方一行显示由 Provider ID 派生的凭据名 + 实时三态，已设置时带「清除已保存凭据」（与编辑面板同形态）。
- **Account ID**（仅 `clef` 预设）：密码框，同样走凭据中心，下方同样是状态行 + 清除按钮。
- **模型目录**：通过「＋ 添加模型」增加模型行，也可删行。目录为空时，面板模型选择器为空，该提供商也没有可供 Agent 调用的模型。新增模型要先保存当前提供商条目，随后才出现在最下方独立授权区；在那里勾选并点本区保存前不会授权。更改模型 ID 后，旧授权不会继承，需重新勾选并保存。

保存后该提供商进入既有折叠行列表，后续「编辑」仍用折叠行 + 编辑面板。内置 jev / clef 行与新行使用同一张编辑面板（凭据字段的统一形态见上）。

窄宽（≤ 520px）下字段网格与模型行自动堆叠为单列，长 URL 用 `overflow-wrap: anywhere` 换行。

### 允许 Agent 调用（独立授权区）

授权区在设置页最下方，位于提供商列表与「＋ 添加模型提供商」入口之后。

- **保存后生效**：顶部总开关和下方模型勾选分别暂存，点本区保存后一起生效。独立区的保存与提供商表单的保存互不代替；未点本区保存时，切换总开关或勾选不改变当前 Agent 权限。总开关开启不会授权未勾选的模型；只有总开关允许且模型自身已授权时，Agent 才能通过 `decision_list_models` 发现并由 `decision_run` 调用。
- **暂停保留勾选**：关闭总开关并点本区保存后，Agent 不能发现或调用任何模型，已有勾选保留；重新开启并保存后恢复这些已勾选模型的授权。仅勾选模型但关闭总开关并保存，同样不会授权。
- **新增、改 ID 与删除重建**：新增模型先在「＋ 添加模型提供商」或编辑面板保存提供商条目，随后才出现在本区且初始未授权，要在这里勾选并保存。更改模型 ID 或删除后重建同 ID 时，该模型按新条目处理，旧授权不会继承，需在保存提供商条目后回到本区重新勾选并保存。只开总开关不会授权它们。
- **未设置总开关时**：旧配置缺少总开关字段时不按关闭处理，已有的 `agentEnabled: true` 勾选继续有效；一个已勾选模型也没有时，界面总开关默认关闭。首次在本区保存后写入总开关与新的勾选；不保存则不改动旧配置。
- **不改无关项**：本区保存授权开关与模型授权标记，不改手动面板、已配置的提供商条目、默认 Provider、默认模型或凭据。右侧栏手动面板仍可选用目录中的全部模型，沿用各自默认项。

## 右侧栏主面板（M4）

入口在**右侧栏**：右侧栏 tab 条的「＋」打开 guide（新建标签页）列表，其中一项是「决策台」；选中即打开面板。tab 类型注册在 `ctx.sidebarRightTabs`（`id`/`kind` 均为本包），正文与标题分别注册在 `sidebar.right.pane.tab` / `sidebar.right.pane.tab.title`（同一个 key），标题文案「决策台」。打开动作由右侧栏自己的导航控制器完成（`ctx.sidebarRight.openTab(kind)`），本包不另造右侧栏状态。

面板从上到下：

1. **工具栏**：Provider 下拉 + 模型下拉 + 运行按钮。
   - 模型下拉的选项是当前 Provider `models` 的 `label`；切换 Provider 立即换成该家的目录。
   - 每家的选中模型取 `defaultModels[providerId]`；运行成功后把当前选择写回 `defaultModels`，下次打开或切回该家时恢复。模型目录为空时下拉禁用并显示「这个模型目录是空的」。未运行的手动 Provider/模型选择：可明确归属原有效行的原位显示名修改（不含改名为第二行旧内容造成的不同 key 前身平局）、模型标签、模型重排、其他 Provider 或 Agent 勾选变化（含同 ID 重复首行的原位授权撤销）会保留该选择；Provider 从有效列表消失（含同 ID 删除重建）、有效行被其他存储行替换（如修复保留后续行、外部单帧不同 key 代价平局的交换改名）或所选模型 ID 离开目录时失效回退默认。行 lineage 判定不再用旧指纹 indexOf/includes 或 rowCount：设置页自身的授权保存、编辑保存、删除与修复写入附带精确的“新下标 → 旧下标”来源映射（origin）。共享记录的前后快照都用递归稳定键序的 JSON 结构比较（键排序、数组保序、忽略 undefined 字段规则同 JSON.stringify），覆盖 before 与 after 两端，消除 storedProvider 把 authHeader/extraCredentialRef 追加在末尾而 effective Schema 把 authHeader 放在 credentialRef 前、extraCredentialRef 放在 retryPolicy 前的键序差异；记录只由 queueConfigWrite 的 finally 按引用匹配清理，不在首个消费者删除，每个 DecisionPanel 在 selectionLifecycle.consumedRecord 记录自己已消费的 record 引用并各自独立应用一次。消费时仅当 record.after 与当前 raw 稳定结构相等才应用该记录：record.before 与上一已观察 raw 稳定结构相等则采用显式 origin，before 不匹配仍回退外部配对。外部无显式 lineage 的快照按同 id 分组做最小 editCost 配对：完整 selectionRowKey 不变代价 0；同连接锚点下取显示名编辑距离（cap=24 带宽固定双 Int32Array、行最小值超上限提前退出）+ 16×模型 ID 多重集差 + 标签多重集差 4（标签多重集相同仅顺序差为 2）+ grants 差 1；连接锚点不同为 Infinity。任一侧组大小 ≤12 时走精确 DP（n,m ≤12，1×1 不再特判绕过阈值）：最小化总 editCost（不打包位移），未配对一行成本 50、未用一行成本 50，所以把一对配对换成双 unmatched 的边际代价是 100（pair cost <100 才单独胜出，100 同价时同时把该 prev 与 -1 收入候选，>100 只收 -1）；收集所有全局最小 editCost 指派下新有效行（组内第 0 行）的前身，不用组内位移压平不同 key 前身平局，位移只在不改变前身候选集合的等价指派间自然排序。保留条件不变：候选集合唯一等于原有效行，或并列候选全部非 -1 且完整 selectionRowKey 全同并包含原有效行；不同 key 平局、含 -1 平局、外部改连接锚点或未配对的新行均保守失效（因此 I-2a 的“原始数组下标位移不压过编辑代价”仍成立，而 I-2b 原先靠位移保留 Al/Alpha→Beta/BetaX 的反例现按不同 key 平局失效；首行原位改名、授权编辑、删除次要行、全同内容并列仍可保留）。大组边界（任一侧组大小 >12）：改用局部贪心——只对新有效行逐个计算与各 prev 行的 pair edit cost，不做全局 occurrence 最小匹配；bestPair 与双 unmatched 边际 100 比较（100 ≤ bestPair 收 -1，bestPair ≤ 100 收全部最低代价平局 prev，集合恒非空），再复用上述 externalRowReplaced 集合协议。大组路径有界（O(n) 次有界代价计算，无指数 DP），但不承诺全局 occurrence 唯一配回；跨行代价补贴、非最佳局部配对等全局结构歧义不在大组局部保证内。运行成功后写回 `defaultModels` 仍要求该行完整身份与 generation 自请求发起后未变。
   - 没有 Provider 时显示「还没有配置提供商。请到插件设置页添加。」，运行按钮禁用。
2. **State** 多行文本框。
3. **问题卡**（可加多张）：
   - 问题 id + 类型 segmented（Noul / Choice / Score）+ 问题说明。
   - Choice → 选项 `key` + `说明` 行，每行带 `×` 删除，底部「＋ 添加选项」；保存时忽略整行空白，选项 key 重复会被拒绝。
   - Score → 档位说明行，每行带 `×` 删除，底部「＋ 添加档位」。
   - Noul → 无附加字段。
   - 卡右上角的 `×` 删除整张问题卡（至少保留一张）。
4. **结果区**：按题型渲染。
   - choice：每个选项一条概率条，选中项带「选中」徽标；概率来自 `probabilities`，选项说明来自运行时的问题快照。
   - score：0–1 分值 + 档位概率条；档位名优先取答案 `legend`，否则取本地 `levels` 下标。
   - noul：0–1 概率条。
   - 另显示 `confidence`、`usage`（扁平数值/字符串）、耗时、尝试次数、HTTP 状态。错误只显示本地化文案 + 稳定错误码（必要时附 HTTP 状态），不渲染 provider 原始文本。

**响应式**：面板根节点是 CSS 容器（`container-type: inline-size`）。窄宽（右侧栏实际形态）默认单列：State → 问题卡 → 结果；容器宽度 ≥ 720px（预览/测试页）自动变成「输入 | 结果」双栏，结果列 sticky。面板整体 `overflow: auto`，高度不足时内部滚动；控件 `min-width: 0`，长文本与长 URL 用 `overflow-wrap: anywhere` 换行，输入行在 ≤ 520px 时堆叠。

**布局回归（R5，v1.4.3）**：面板根是唯一滚动容器，内部列容器的每个子项都固定自然高度（`flex: 0 0 auto`），所以问题卡与选项行各自完整展开、数量再多也不会压短上面的 Provider/模型 行；工具行与问题卡显式 `overflow: visible`，压缩意外不会再裁掉控件。滚动只发生在 `.dp-play` 上，未设任何固定高度或 `max-height`。人类目检清单：

1. **窄栏多问题**（右侧栏默认宽，问题卡加到 8 张、每张 choice 6 选项或 score 5 档位）：顶部 Provider / 模型 / 运行 三件套完整高度可见，向下滚动时 State 与每张卡、每个选项行都完整，不出现"标签在、控件扁"或上下裁切。
2. **宽栏双栏**（拖动右侧栏变宽到 ≥ 720px）：左列输入、右列结果并排，结果列 sticky；两列内容长时只在面板根滚动，不互相挤压。
3. **深色主题**：切换深色后重复上述两项，控件边框、文本对比与滚动条正常，无白底残留或不可读文字。

**修复视图与凭据失败（R6，v1.4.4）人类目检清单**（需要手改测试 profile 的配置制造重复 ID / 注入凭据失败环境）：

1. **重复 ID 修复**：在 test profile 的 patch 里临时写入三行同 ID `acme` 的提供商；设置页顶部出现「提供商 ID 重复」，三行摘要各带一个「保留这一行」单选标记，底部「应用修复 / 重置保留选择」可见。先点「应用修复」（未选中）应出现"请先选择"提示且不提示保存失败；选中一行后应用，列表只剩该行，提示消失，普通「保存」可成功。两组重复（`acme`×2、`beta`×3）各选一行后一次应用，两组同时收敛。
2. **重置保留选择与门禁**：选中一行后点「重置保留选择」，标记回到「请选择一行保留」，不写配置；在仍有重复时用普通行内「删除」只删一行，页面应显示「Host 拒绝了这次修改」而不是假装保存成功。
3. **凭据失败恢复**：在凭据写入失败的环境下保存一个带新 API key 的新提供商；配置已出现新行，编辑面板保持打开，API key 输入框里仍保留刚输入的值（密码框），下方列出失败引用名和「重试凭据写入」。重试只补写失败项；全部成功时，编辑器没有未保存的修改才让输入框消失、面板收起并提示「已保存。」，有未保存修改则保留面板与那些未保存的修改（已成功写入的密钥不保证继续留在输入框）。点「取消」则暂存值丢弃，不留下任何明文。
4. **残留重试保留**：删除一个提供商使其 `unset` 失败 → 重新添加同 ID 行 → 残留清单里原引用应显示「保留」徽标且没有删除语义，只有真正无主的引用仍标「待清除」；点重试只清无主项，复用值在行状态里仍是「已设置」。

**异步与结构变化（R7，v1.4.5）人类目检清单**（需要手改测试 profile 的配置制造重复 ID / 注入凭据失败环境）：

1. **结构修复关闭编辑器**：在重复 ID 修复视图里先点开某一行（或先点「编辑」打开任一行）再应用修复；应用成功后编辑面板应收起，顶部提示「提供商结构已变化，编辑已关闭，暂存的输入值已丢弃。」，重新点任意行的「编辑」看到的是该行自己的内容，保存后列表不串行。
2. **行删除关闭编辑器**：先点开第二行的「编辑」，再删除第一行；删除成功后编辑面板收起并出现同一提示，再打开剩余行时字段属于该行本身。
3. **队列合并**：先删除一个提供商并让 `unset` 失败（残留清单出现该引用）→ 在未重试前再删除另一个提供商；第二次删除完成后，第一条失败引用仍在「待清除」清单里，且「重试清除」同时重试两者，只移除这次真正清成功的引用。
4. **引用漂移**：让某行的 Account ID 写入失败（残留/失败清单出现旧引用）→ 到配置文件里把该行 `extraCredentialRef` 改成另一个合法名字（或用设置页改动后保存）→ 回到页面点「重试凭据写入」；应看到提示该行或凭据引用已变化、需要重新输入（不再声称旧引用未写入，因为先前请求可能已经发出），这次重试没有发出任何写入；凭据中心里旧引用与新引用都不应收到这次暂存值。
5. **慢写入期间切换/取消**：在凭据写入较慢的环境保存一行后立刻切到另一行编辑并输入新值（或点「取消」）；旧写入完成后，当前面板应保持你正在编辑的那一行、输入值不被清空、失败清单不跳回旧行。需要真实慢速凭据服务；探针用延迟 Promise 覆盖同一路径。

**运行与记忆**：运行中按钮变为「取消」，点击可中止本次运行。请求体在客户端先做 id 唯一性、问题说明、选项/档位非空校验；通过后经 Host 调用桥执行。成功后写回 `defaultModels`（写失败不影响已经拿到的答案；只读配置下跳过写回）。

Host 在每次调用时读取最新配置。设置保存后，Agent 重新查询 `decision_list_models` 即可看到授权变化。面板仍读取 `providers` / `defaultProvider` / `defaultModels` / `timeoutMs`。

> 安装或升级后需重启 Host（重开应用或该 profile 的 Web 进程）再刷新页面。插件加载时会注册两个 Agent 工具及面板路由。

## 删除提供商的凭据行为

删除一个提供商会同时做三件事：从 `providers` 移除该行、删掉 `defaultModels[id]`、按该行**有效引用**（`credentialRef` 与 `extraCredentialRef`）清除已保存的凭据记录（`unset`，幂等）。若删掉的是默认 Provider，默认值顺延到剩余列表的第一家；列表空了则默认值置空。

**删除与清除非原子**：配置写入和凭据清除是两个操作，配置已删除而 `unset` 失败时密钥会变成无主记录。v1.4.2 起逐项检查每个 `unset` 的返回值；失败的引用在设置页列出**引用名（不列值）**并给出「重试清除」按钮，文案明确"配置删除与凭据清除非原子"。**v1.4.4 起重试前从当前 `providers` 重新计算全部有效引用**：共享引用（`CLOUDFLARE_*`）与仍被任何当前行读取的引用（例如删除后又新增了同 ID 行而复用同一派生引用）会被过滤到「保留」清单（`dp-retained-credentials`，逐项标「保留」），只有真正无主的引用才会 `unset`；已复用项从「待清除」转为「保留」展示，避免重试误撤新行刚复用的值。全部无主引用清除成功后提示"残留凭据已清除"；保留清单可「知道了」收起。**v1.4.5 起残留清单按引用集合合并**：新的删除/去重只追加待清理项，不覆盖旧队列；成功清除只移除本次真正清掉的引用，失败的继续保留可重试；配置写入被拒时旧队列与旧重试入口原样保留。删除本身按行身份在最新列表里重新定位，不受 id 重复影响。

**理由**：密钥属于该提供商，留下的是无主记录。环境变量来源的凭据不受影响（`unset` 只清存储层，环境层仍在，状态仍是「仅环境变量」）。

## 同一 kind 的多个提供商（各自一套密钥）

允许同时存在多个 `kind` 相同、端点相同的提供商（例如两家 Clef 账号、两家 Jev），它们的凭据**互不共享**：

- **Provider ID 必须唯一**（v1.2.7 起 Host 侧也强制）：
  - 表单：新建时校验「已有其他提供商使用这个 ID。」并拒绝保存（`upsertProvider` 以 id 为键，同 id 只会覆盖同一行，不会新增行）。
  - 写入路径：Host 的配置级校验 `validateProviderList` 逐行要求 id 合法（`^[a-z][a-z0-9._-]{0,63}$`，**空 id 同样拒绝**）且列表内不重复；设置页每次保存都先过这道校验，重复 id 的配置被拒绝、不会写进 profile patch，报错点名 `Provider id "<id>" is used by more than one provider`。
  - 载入路径：历史或被手改的 profile patch 若已带重复 id，插件**不拒绝启动**——保留每个 id 的首行、忽略后续行，并写一条 WARN 日志（`decision-playground: ignoring duplicate provider id(s) <ids> ...`）。设置页会列出重复行，可在修复视图选择保留行。除单独关闭 Agent 总开关或仅撤销已有模型授权外，带有重复 id 的配置仍会被 Host 拒绝。
  - 语法以 `PROVIDER_ID_PATTERN`（`^[a-z][a-z0-9._-]{0,63}$`）为准：存量配置里不符合该语法的历史 id 载入不报错，但设置页保存会被拒绝，删掉该行后才能保存。
- 凭据引用按**每一行自己的 Provider ID** 派生：`DECISION_PLAYGROUND_<SANITIZED_ID>_<HASH6>_API_KEY`，`clef` 类再加 `DECISION_PLAYGROUND_<SANITIZED_ID>_<HASH6>_ACCOUNT_ID`；`HASH6` 是**原始 Provider ID** 的 sha256 前 6 位十六进制。哈希后缀是必需的：`-`/`.`/`_` 都归一为 `_`，没有后缀时 `a-b` 与 `a_b` 会派生同名引用（v1.4.2 修复）。第二家 Clef（id `clef-2`）因此写入/读取 `DECISION_PLAYGROUND_CLEF_2_b7387c_API_KEY` 与 `DECISION_PLAYGROUND_CLEF_2_b7387c_ACCOUNT_ID`，不会碰第一家的值。
- **有效引用规则（Host 与 Client 同源）**：合法的持久化非共享 `credentialRef`（若存在）优先；没有才按 ID 派生（含 HASH6）。因此 `a-b` 与 `a_b` 各自独立，旧的无哈希引用（如 `DECISION_PLAYGROUND_JEV_API_KEY`、`CUSTOM_ALIAS`）作为持久化引用继续生效，零迁移；设置页显示、保存回写、runner 读取三处使用同一结论。
- **只有内置原生行**（id 恰为 `jev` / `clef` 的那一行）保留原有复用：`clef` 原生行继续用凭据中心的 `CLOUDFLARE_AUTH_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`；`jev` 原生行用 `DECISION_PLAYGROUND_JEV_API_KEY`（存量持久化引用）。
- 行内若残留指向凭据中心共享名（`CLOUDFLARE_*`）的非原生引用，读取状态、保存与运行都按该行 id 重新派生，避免两行争用同一个值。
- 删除某一行只 `unset` 该行自有的有效引用；`CLOUDFLARE_*` 属于凭据中心，删除原生 Clef 行时跳过。

## 凭据与隐私面

- 凭据键（`credentialRef`）走 Host 的引用语法：形如 `DECISION_PLAYGROUND_<SANITIZED_ID>_<HASH6>_API_KEY` 的环境变量式标识符（v1.4.2 起带哈希后缀；合法的旧持久化名继续优先生效，见上节）。**内置 Clef 原生行（id 恰为 `clef`）是例外：它复用凭据中心已有的 `CLOUDFLARE_AUTH_TOKEN`（API token）与 `CLOUDFLARE_ACCOUNT_ID`（Account ID）**——请求本来就发往 Cloudflare，凭据中心里的这两个名字才是真实值；自建 `DECISION_PLAYGROUND_CLEF_*` 别名只会恒显示「未设置」。这两个名字同时写在该行的 `credentialRef` / `extraCredentialRef` 里，是唯一的取用来源。Jev 与自定义提供商维持自建 `DECISION_PLAYGROUND_<SANITIZED_ID>_<HASH6>_API_KEY`（旧的无哈希持久化名零迁移继续生效）；**再添加的 Clef（id 如 `clef-2`）属于新的一行，用自己的派生引用**，复用只给原生行（见上节）。
- 状态行三态：「未设置」/「仅环境变量 — 面板清除无效」/「已设置，可清除」，并显示 Host 报告的来源串。复用 Cloudflare 引用后，装好即显示「已设置」，并可在面板里显式清除。
- 删除一个提供商只清除**该提供商自有**的凭据引用；`CLOUDFLARE_AUTH_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 属于凭据中心、可能被其他集成共用，删除行时跳过 `unset`，避免误删仍在使用的值（要清除请到面板或凭据中心显式操作）。
- 引用语法是 `^[A-Za-z_][A-Za-z0-9_]*$`（`@deepseek-ai/dsh-credentials` 的 `REF_PATTERN`，`credentials.describe` 校验同一规则）：**不能含 `/`、`-`**。旧版本用过 `decision-playground/jev-api-key` 这种带 `/` 与 `-` 的写法，会被 Host 整批拒绝（`invalid payload for credentials.describe`），页面因此曾恒显示「未设置」。现在读取状态时跳过不合规的残留引用，保存或删除时把该提供商的引用按上面的规则重建。
- **凭据写入失败可恢复（v1.4.4）**：配置保存成功但凭据 `set` 失败时，页面**不清空输入、不关闭面板**。暂存值只留在组件 state 的内存与密码输入框中（绝不进配置、日志或结果），面板保持打开并列出失败的引用名（只列名）；「重试凭据写入」只补写失败项，不提交编辑器里尚未保存的修改；全部成功时，编辑器没有未保存的修改才清空暂存并收起，否则保留草稿和其中未保存的修改（已成功写入的密钥不保证继续留在输入框）。新建行此时已转为已保存行（编辑面板），再次保存不会追加同 ID 行。`取消`/关闭面板会显式丢弃暂存值。**v1.4.5 补充（R7）**：重试前按最新配置快照重新解析该行身份与有效引用；行或引用已变化时停止重试，保留失败项并提示该行或凭据引用已变化、需要重新输入，不沿用旧 ref；恢复原行后失败项仍可重试；先前请求可能已经发出，因此不再承诺旧记录一定没用过。保存/重试都携带操作代际（opEpoch + draftId）：切换行或取消仍让整次操作过期——过期完成不重开旧行、不清新输入、不恢复旧失败清单、不关闭新面板。**v1.5.0 起**：敏感输入变化只跳过该字段尚未发出的写入，不使整次操作或其他字段的在途结果失效。每项凭据的写入结果一返回就逐项记录：只有真正被拒绝或抛错的请求进入失败清单，成功写入和因新输入而未发出的字段都不计失败，后来的输入留在面板并提示未保存；同一有效目标（同一行、同一引用）上未解决的失败一直保留：普通「保存」与「重试凭据写入」共用同一条保留规则，只有该引用补写成功才移除对应失败项，输入框被清空的失败项同样继续列出；仍有未解决项时编辑器保持打开并保留失败清单，不显示完整成功。「重试凭据写入」只补写仍非空且有失败记录的项，已成功字段不重复写；没有可重试的非空项时该按钮停用，重新输入后恢复可用。
- 配置里只存引用名，**任何路径都不把密钥值写进配置**；Client 不缓存密钥，不读回已存值回显，报错与日志只带键名和 Host 诊断文本。
- 读取状态用 `credentials.describe(refs)`（Host 返回 `{configured, source, writable, masked?}`），写入/清除用 `credentials.set` / `credentials.unset`。三者都不会返回明文。
- 凭据值由 Host 进程持有：M3 起 `runDecision` 会在每次调用时用 `ctx.credentials.resolve(ref)` 现取（不缓存、不写回），值只作为请求头与 URL 模板的局部变量存在；错误对象、日志、返回结果都只带引用名与脱敏文本。

## 实现要点

- **配置持久化**走官方设置通道：Host 把 `defaultProvider` / `defaultModels` / `timeoutMs` / `agentCallsEnabled` / `providers` 五个字段声明为 `.volatile()`，Client 用 `ctx.configForms.get('decision-playground')` 拿到该条目的表单（`getSnapshot` / `subscribe` / `mutate`），写入由 `@deepseek-ai/dsh-settings` 落到活动 profile 的 patch，并由 config-editor 校验整份 Config。`agentCallsEnabled` 为无默认值的可选布尔字段。缺少该字段时，已有显式授权仍生效；未勾选任何模型时，界面总开关默认关闭。浏览器半不自己拼 RPC：第三方 bundle 无法在构建期把新命名空间加进 `api-remotes` 的装配清单，自造命名空间只会在运行时找不到。
- **设置页挂载点**：`plugins.row.config`，键为 `<包名>#<行 id>`（本包 `dsh-decision-console#decision-playground`），由 Plugins 页详情页的「包含的组件」行打开；`view === 'summary'` 时只回一行摘要（该行缺描述时的兜底），`view === 'page'` 时渲染本页。Host 侧仍调用 `settings.configure({ auto: false }, ctx.fiber)`，避免 Plugins 页再为同一份 schema 自动生成一张表单。
- **页面文案**：Client 半在运行时注册字典（`ctx.locale.register`），因此 `locale/*.json` 只保留插件元数据（`meta.title` / `meta.description` / `meta.detail`）；两者键名一致，便于翻译对照。浏览器半读不到包内的 locale JSON，所以不能只写 JSON。
- **ProviderSpec 与 System One 契约**：见下节表格；请求 `{ model, state, questions }`，响应兼容 `{ answers, usage? }` 与 Clef 的 `{ success, result: { answers, usage } }`（M3 实现，归一化细节见下文「适配层（M3）」）。

## 提供商一览

| 提供商 | kind | 端点 | 凭据 |
|---|---|---|---|
| Jev · TypeSafe | jev | `POST https://api.typesafe.ai/v1/systemone` | `DECISION_PLAYGROUND_JEV_API_KEY` |
| Clef · Cloudflare | clef | `POST https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/run/@cf/cloudflare/{model}` | `CLOUDFLARE_AUTH_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`（仅内置原生行复用） |
| 自定义（设置页添加） | system-one | 用户填写 baseUrl + endpoint（默认 `/v1/systemone`） | `DECISION_PLAYGROUND_<SANITIZED_ID>_<HASH6>_API_KEY` |

各家共用 System One 契约：请求 `{ model, state, questions }`，响应 `{ answers, usage? }`（Clef 的真实响应在 `result` 内，适配层已兼容）。

Clef 预设的模型目录为 `clef`、`clef-flash`、`clef-omni`；每个模型是**独立路径**，端点模板用 `{model}` 展开（M3 实测：写死 `.../clef` 会让 `clef-flash` / `clef-omni` 被 3030 拒绝）。模型 id 原样作为请求 `model` 字段，见 <https://developers.cloudflare.com/workers-ai/models/clef-omni/>。

## 题型一览

| 题型 | 表单 | 答案 |
|---|---|---|
| noul | instructions | 0–1 概率 + confidence |
| choice | instructions + 选项行（可增删） | 选中项 + 各选项概率分布 |
| score | instructions + 档位行（可增删） | 分值 + 档位分布 + confidence |

## 面板调用桥（M4）

面板按钮 → `ctx.connection.rpc.call('/api', 'decision-playground/run', request)` → Host 的精确 Fetch 路由 `/api/decision-playground/run`（`connection.fetch.register`，由 Connection 插件已挂载的 `/api` 前缀承载）→ 共享操作 `createDecisionOperation(createDecisionRunner(ctx, config))` → `runDecision`。

- Client 侧是 `@deepseek-ai/dsh-client-connection` 公开的 `ClientConnectionRpc.call`（`createWebConnectionRpc`），不是自造 typert Remote：它把 channel/endpoint 拼成 `api/decision-playground/run` 后按页面 base 解析；页面在 Host 根（`http://127.0.0.1:<port>/`）时命中 `/api/decision-playground/run`。
- Host 侧是同一 Connection 服务公开的 `connection.fetch.register` 精确 Fetch 路由（`path` / `methods: ['POST']` / `requestBody: 'buffered'` / `fetch`）。Host/Origin 校验、浏览器凭据 admission 和 Peer 都由 Connection 插件已挂载的 `/api` 前缀承担；精确路由只接受 owner Peer。路由由调用方 fiber 的 `effect` 管理，插件卸载即删除。
- **为什么不是 `connection.rpc.handle`**：这是最初的实现，但在 DSH 0.2.2-rc.5 对第三方 fiber 不可用。`HostConnectionService` 把 `this.owner` 固化为 Connection 插件自己的上下文（`inject` 只有 `credentials`），`register` 里 `owner.webServer.register(route)` 的读取按该 fiber 的 inject 集校验，必然抛 `cannot get property "webServer" without inject`；调用方把 `webServer` 加进 inject 也无效（真实 Cordis 已验证）。完整根因、日志与源码行号见 DESIGN §8.17。
- 为什么不用 session command（`ctx.remote.commands.execute()`）：`commands` 的 Remote 方法签名要求一个确切的 `Agent`，命令生命周期也绑定在某个会话上；右侧栏面板是全局页面，不持有会话上下文。`connection` 的精确 Fetch 路由是 transport-neutral 的公开入口，符合 `user-actions.md` 的「一个操作，两个调用者」规则。
- 为什么不再尝试 typert Remote：见 §DESIGN 8.15，第三方 bundle 的 Client 面不在构建期装配清单里，运行期无法挂载新命名空间。
- 错误从 Host 以 `{ok:false,error:{code,message,details}}` 返回，`code` 沿用 M3 错误码；面板只把 `code` 映射成本地化文案，`message` 是已脱敏诊断文本，不展示密钥。

## Agent 工具与升级

**从 1.5.1 升级到 1.6.1。** Agent 不再沿用手动面板的默认模型。升级后，请在设置页底部的「允许 Agent 调用」区打开总开关，勾选要授权的模型并保存。旧调用方须为 `decision_run` 传入 `model`；同一模型 ID 出现在多个已授权的提供商下时，还须传入 `provider`。右侧栏手动面板仍可使用全部已配置的模型，原有默认项和凭据不变。

**从 1.6.1 升级到 1.6.2。** 本版本为审查修复，无破坏性配置变更。支持的 DSH 运行时版本为 `0.3.0-rc.5`、`0.4.0-rc.1`、`0.4.0-rc.2`（由 `package.json` 的 `engines.dsh` 精确声明）。

先调用 `decision_list_models({})`，从用户已授权且总开关允许的目录中选择 `ready: true` 的模型。`ready` 只反映本地配置和凭据是否就绪，不验证远端端点或密钥是否有效。目录为空时请用户到独立授权区检查总开关、勾选并保存；全部未就绪时请用户检查配置（可参考 `reason`）。只使用目录列出的 ID。运行会把决策上下文发送给所选提供商，并可能计费，请只提交所需信息。

以下是示例目录。

```json
{"models":[{"provider":"clef","model":"clef-flash","label":"Clef Flash","ready":true}]}
```

将目录中的 `model` 复制到 `decision_run`。以下示例假设 `clef-flash` 在授权目录中只有一家提供商。

```json
{
  "model": "clef-flash",
  "state": "所有单元测试通过，集成测试尚未运行。",
  "questions": {
    "ready": {"type":"noul","instructions":"现在适合发布吗？"},
    "next": {"type":"choice","instructions":"下一步做什么？","criteria":{"test":"补集成测试","ship":"发布"}},
    "risk": {"type":"score","instructions":"评估发布风险。","levels":["低","中","高"]}
  }
}
```

- `model` 必填。多个已授权提供商列出同一 `model` 时，还须传对应的 `provider` ID，即使其中只有一家就绪。
- `state` 是共享文本。`questions` 至少一题，ID 匹配 `^[A-Za-z0-9_.-]{1,100}$`，每题需要 `type` 和非空 `instructions`。`noul` 给出概率，`choice.criteria` 是非空的选项键到说明的映射，`score.levels` 从低到高列出至少两个非空标签（也兼容旧写法 `criteria: string[]`）。
- 按 `answers[].id` 取答案。仅含 `id` 和 `type` 表示未答，不能按 0 处理。`choice` 给出选中项与各选项概率。`score` 给出 0–1 分值，`probabilities` 和 `legend` 使用同一套下标字符串。结果还包含实际使用的 `provider`、`model`、`attempts`、`status`、`latencyMs`，以及可选的 `usage`。
- `decision_run` 进入插件执行后产生的错误，文本携带 JSON `{code, message, details}`（DSH 可在前面加 `Error: `）。DSH 自己的参数预检、策略拒绝或派发前取消可能使用宿主的错误格式。收到插件错误后，按 `code` 处理。`bad-request` 修正输入或补上重名对应的 `provider`，`bad-config` 刷新目录并请用户检查授权或配置，`credential-missing` / `invalid-credential` 请用户检查凭据。不要盲目重试取消或配置错误。

Host 从同一份有效配置为两个工具读取授权目录，执行前重新检查所选项；判定同时要求总开关允许且模型自己的 `agentEnabled === true`。选定模型后调用面板同用的 `createDecisionOperation`。就绪检查只读取凭据状态，重复的模型 ID 在同一提供商内不会进入 Agent 目录。请在提供商设置中修正重复 ID，再到最下方独立授权区核对勾选并点本区保存；之后调用 `decision_list_models` 刷新目录。

## 适配层（M3，bundle 1.3.0）

`index.js` 模块级导出 `runDecision(request, options)`；Host 实例用 `createDecisionRunner(ctx, config)` 绑定有效 provider 列表与 `ctx.credentials.resolve`。M4 起 `createDecisionOperation` 把 runner 包成面板与 `decision_run` 工具共用的唯一操作，两条入口都调用它（见上文「面板调用桥」「decision_run 工具」）。

- **解析顺序**：provider = `request.provider` → `defaultProvider` → 唯一一行；model = `request.model` → `defaultModels[provider]` → 模型目录首项。provider 列表先经 `dedupeProviders`（与 `apply` 的载入路径同源）。
- **端点展开**：只认 `{model}` / `{accountId}`；未知占位符或取不到值在发请求前判 `bad-config`。`joinUrl` 去重斜杠并折叠重复首段（`.../v1` + `/v1/systemone`）。**旧预设兼容**：v1.2.x 存量配置的 Clef 端点写死为 `.../@cf/cloudflare/clef`，适配层用 `upgradeProviderSpec` 按 `.../{model}` 读取，不迁移配置也能用 `clef-flash` / `clef-omni`；设置页仍显示存量值，普通保存仍保留原端点，只在 Host 运行时做兼容转换。
- **鉴权**：`authHeader` 为整行模板（默认 `Authorization: Bearer {key}`），支持 `X-Api-Key: {key}` 或裸值 `Bearer {key}`；无 `{key}` 时把 key 追加到值尾。
- **请求体**：`{ model, state, questions }`。`choice.criteria` 是选项 map；**`score` 的本地 `levels: string[]` 在线上映射为 `criteria: string[]`**（发 `levels` 会被 Clef 422 拒绝）；答案 `score` 是 0..1 加权分值，`legend` / `probabilities` 以档位下标字符串为键。
- **响应归一化**：兼容 `{answers, usage}` 与 `{success, result:{answers, usage}}`；按请求顺序返回，缺省字段留空，未答题给 `{id, type}` 壳；`probabilities` 只保留有限数值。
- **错误码**：`bad-request`、`bad-config`、`credential-missing`、`invalid-credential`（401/403）、`rate-limited`（429，读 `Retry-After`）、`timeout`、`cancelled`（调用方 abort；与 `timeout` 共用 abort 通道但错误码区分）、`network`、`bad-response`、`provider-error`（5xx / `success:false`）。错误对象只暴露 code/status/retryAfterMs/attempts 与脱敏 message。
- **重试**：`none` 0 次；`default` 1 次（300 ms）；`aggressive` 3 次（500/1000/2000 ms）。429 取 max(退避, `Retry-After`)，上限 30 s；401/403、4xx、bad-response、cancelled 不重试。
- **超时**：`timeoutMs` 为每次尝试独立计时，覆盖 **fetch + 读响应体整段**（计时器在正文消费完后才清除；到点 abort，错误码 `timeout`）。有效范围 **1..2147483647 毫秒**（Node 定时器的 32 位有符号上限）：设置页只接受该范围，范围内的值取整；请求侧对越界或非数值（包括存量配置里遗留的超范围值）按既有无效超时回退 **30000 毫秒**，范围内的存量值照常使用。存量配置里的超大值照常载入、不会因此无法启动，也不重写配置。响应体上限 **1 MiB**（`MAX_RESPONSE_BYTES`）：先查 `content-length`，再按流分块累计，超限按 `bad-response` 返回，避免面板或 tool 挂在大响应/无限流上。

### M3 已验证

- 纯函数与 fake-fetch 单测 **138 项全过**（`node tests/_m3_probe/test-adapter.mjs`）：端点展开/拼接、旧 Clef 预设升级、鉴权头、请求体（含 score 映射）、归一化、错误码、Retry-After、三档重试、`createDecisionRunner`、FAKE_KEY 零泄漏，以及 `__proto__` / `constructor` 问题 ID 与同名 choice 选项键、概率键的构造→序列化→往返回归（详见「测试基建」）。R2 另加 17 项：读体超时（body/fetch 挂起）、运行中与 backoff 中 abort、已 abort signal、cancelled 不重试、1 MiB 上限（text / content-length / stream）、正常流式体、signal 经 operation/bridge/tool/Fetch 路由贯通。
- **Clef 真实调用通过**（`node tests/_m3_probe/real-clef.mjs`）：`clef-flash`，HTTP 200、1 次尝试、约 5.9–6.8 s、`usage.input_tokens=154`、`noul≈0.94`（无 confidence）；配置用的是存量旧端点（`.../@cf/cloudflare/clef`），由适配层的旧预设升级展开到模型路径；凭据从 Host 管理的 `~/.dsh/.credentials.yaml` 按官方优先级解析，探针自检输出不含 key/account。
- `clef` / `clef-flash` / `clef-omni` 三条独立路径各实测 200（2026-12-07）。
- 安装：bundle 1.3.0 装入 test profile，安装副本与仓库 `index.js` / `client.js` / `cordis.patch.yml` 的 md5 一致；`node --check` 通过；`dump-config` 无明文；`tests/_m2_probe` 三套用例仍全过。
- Jev 适配代码由单测覆盖（`/v1/systemone`、`DECISION_PLAYGROUND_JEV_API_KEY`、默认模型），**按用户裁定不做真实调用**。

### M3 未验证 / 未做

- Jev 真实调用（用户裁定本轮只验 Clef）；自定义 System One 端点真实调用（无现成端点）。
- `decision.run` typert Remote **未注册**：Client 的 Remote 命名空间来自 `@deepseek-ai/dsh-api-remotes` 的构建期静态装配清单，第三方 bundle 无运行时注册入口。M4 改用 `connection.fetch.register` 的 `/api` 精确 Fetch 路由（见「面板调用桥」），不再依赖自造 Remote（详见 DESIGN §8.15–§8.17）。

### M4 已验证

- 主机单测 `tests/_m4_probe/test-m4-host.mjs`（63 项）：三题型输入归一化与拒绝路径、共享操作被 tool 与 bridge 同时调用、tool schema（name/description/参数枚举/output/render、`criteria` 的 choice map / 旧 score 数组双形态）、十种错误码到 RPC failure 的映射（含 `cancelled`）、`apply` 注册 tool 与 `/api/decision-playground/run` 精确路由（POST/buffered、包络校验、rpcId 回显）、注册失败日志与重抛、runner 每次调用读取 volatile 配置，以及 `__proto__` / `constructor` tool 输入 map 的归一化→序列化回归。
- 客户端挂载 `tests/_m4_probe/test-m4-client.mjs`（71 项）：`sidebar.right.pane.tab` / `.title` 同 key 注册、guide 入口、Provider/模型联动与记忆、三题型卡增删行、运行请求体、choice/score/noul 结果渲染、错误码→本地化文案（含 `cancelled`）、无效输入拦截、响应式容器查询静态断言；桥调用使用 `/api` + `decision-playground/run`；运行中按钮变「取消」并真传 `AbortSignal`、取消后按钮恢复且结果区显示 `errCancelled`；transport failure 保留为 `bridge-transport` 且带 HTTP 状态、日志含真实原因并脱敏；设置页 `plugins.row.config` 注册与 summary 未破坏；`__proto__` 问题 ID 与同名选项键经面板 UI→RPC payload 的往返回归。
- 面板布局 `tests/_m4_probe/test-m4-panel-layout.mjs`（30 项，R5）：静态断言面板根的垂直滚动语义、`.dp-play > *` / main / aside / `.dp-section > *` 四处 `flex: 0 0 auto`、面板块无固定高度、工具行与问题卡 `overflow: visible`；挂载断言 8 张问题卡（choice 3×6 选项、score 3×5 档位、noul 2 张）在 DOM 里完整存在（9 张卡含 State、33 个选项/档位行）、长文本与 handler 完整、无 hidden/display:none/details/summary/内联裁切，工具行与结果列结构不变。修复前 7 FAIL / 退出 1，修复后 30/30 PASS。
- **Clef 真实调用经 `decision_run` 工具路径通过**（`node tests/_m4_probe/real-clef-tool.mjs`）：`clef-flash`、HTTP 200、1 次尝试、`usage.input_tokens=154`、`noul≈0.94`，输出只含状态/延迟/usage/答案形状，自检确认 key/account 未泄漏。Jev 仍按用户裁定不做真实调用。
- **桥调用链路探针** `tests/_m4_probe/test-m4-bridge-wire.mjs`（15 项）：用 asar 里真实的 `@deepseek-ai/cordis` + `@deepseek-ai/dsh-client-connection` 构建 Host（`HostConnectionService` + `createSharedFetchHandler`）与浏览器（`installConnection` → `connection.rpc.call`），按官方 webserver 规则起最小 HTTP server。断言：精确路由声明、Client 发出文档相对路由 `api/decision-playground/run` 并解析为 `/api/decision-playground/run`、返回真实 provider answers、GET/未注册路径 404；负向用例复现旧 `rpc.handle` 的 `cannot get property "webServer" without inject` 且不留路由。
- **真实门禁回归** `tests/_m4_probe/test-m4-repair-gate.mjs`（48 项，R6）：用 asar carrier 里真实的 `@deepseek-ai/cordis` 把真实 `index.js` 注册成插件，配置表单 double 在存储前调用 `fiber.resolveConfig(candidate)`（与 config editor 同一 `internal/config` waterfall）。覆盖重复 ID 修复视图一次提交（单组/双组）、未收敛写入被真实门禁拒绝、普通重复候选仍拒绝；失败删除 → 新行复用引用 → 重试保留复用引用只清无主引用；配置已存/凭据失败后面板与暂存值保留、只重试失败项、值不进配置与日志；取消丢弃暂存。修复前安装副本 1.4.3：25 FAIL / exit 1；修复后 48/48 PASS / exit 0。
- **设置页异步/状态回归** `tests/_m4_probe/test-m4-op-epoch.mjs`（36 项，R7）：真实 `client.js` + 可变配置表单/凭据 RPC 替身。覆盖结构修复后关闭幸存编辑器并提示（四行复现：编辑 Alpha → 保留 Old Two → 重开 Zeta 保存只写该行；行删除同样关闭）、残留凭据队列合并（失败 → 配置写入被拒 → 再删除 → 旧引用仍在 → 重试两项且只移除成功项）、引用漂移重试零写入并提示重新输入、慢 `credentials.set` 期间切行/取消的过期完成不改 UI。修复前安装副本 1.4.4：15 FAIL / exit 1；修复后 36/36 PASS / exit 0。
- 安装：bundle 1.4.5 装入 test profile，安装 remove→add 后安装副本与仓库 `index.js` / `client.js` / `package.json` 的 md5 一致；`node --check` 通过；`dump-config` 无明文（含 `FAKE_STAGED*` / `FAKE_PROBE_KEY` 扫描）；M2 三套、`tests/_m3_probe/test-adapter.mjs`、M4 的 host / client / bridge / credentials / rows-validation / panel-layout / repair-gate / op-epoch 八套在安装副本上全绿且退出码均为 0（`tests/_probe_shared/verify-probe-exits.mjs` 的哨兵自检 14/14，`tests/_m2_probe/hook-harness.mjs` 7/7）。

### 测试基建（R1，bundle v1.4.2）

修复批次 R1 的目标是让探针结论可被后续批次依赖：失败必须让命令失败，且必须能看清测的是哪个副本。

- **统一出口** `tests/_probe_shared/probe-report.mjs`：`finish(results)` 打印结果与 `FAILURES=n`，`n>0` 时 `process.exitCode = 1`；`installExitGuards()` 让未捕获异常/未处理 rejection 同样退出 1。7 套探针（`tests/_m2_probe` 三套、`tests/_m3_probe/test-adapter.mjs`、`tests/_m4_probe` 三套）全部改用；M3/M4 原先尾部直接 `process.exit(...)` 的写法已收敛。
- **加载目标可见**：每套探针启动打印 `PROBE` / `TARGET` / `TARGET_KIND`（installed-copy | repo-source | override）/ `BUNDLE_VERSION`，结尾再打印 `REPORT_TARGET=...`。默认目标 = test profile 安装副本（依赖只在它的 `node_modules` 里），argv[2] 可传 file URL 或路径覆盖；`tests/_m4_probe/test-m4-bridge-wire.mjs` 原先默认仓库源码会 `ERR_MODULE_NOT_FOUND`，已改为安装副本；`DP_PROBE_PROFILE` 可切换 profile。
- **哨兵自检** `tests/_probe_shared/verify-probe-exits.mjs`：以 `DP_PROBE_SENTINEL_FAIL=1` 给每套注入一条故意失败的断言，7/7 断言退出码为 1（R4 起为 9/9，R5 起为 10/10，R6 起为 11/11，R7 起为 12/12）；同一套无哨兵时退出 0；未捕获异常经 guard 退出 1。R1 时 9/9 通过后脚本自身退出 0，R4 起为 11/11，R5 起为 12/12，R6 起为 13/13，R7 起为 14/14。
- **`__proto__` / `constructor` 往返回归**：product 侧 questions map、choice 选项 map、`probabilities` / `legend` 与 `client.js` 的请求/渲染 map 改 null-prototype 容器，查值改 `Object.hasOwn`。回归分三层（adapter 全往返、host tool 输入、client 面板 payload）。反向对照：把同样构造临时还原成 `{}` 的安装副本上，adapter 4 FAIL、host 2 FAIL、client 4 FAIL，三者退出码均为 1，证明断言确实能抓住原缺陷；还原副本用完即删。
- **R2（运行链路可靠性）**：超时覆盖 fetch + 读体整段并加 1 MiB 响应体上限；`cancelled` 错误码与 AbortSignal 从面板/tool/Fetch 路由贯穿到每次 fetch 与 backoff 等待（面板运行中按钮变「取消」）。新增用例先红后绿：复现基线 14 FAIL / 退出 1（body 挂起 1009ms 仍 pending、abort 后仍有 2 次 fetch），修复后 17/17 PASS（body 超时 30ms、abort 31/46ms）；client 取消 5/5 PASS。详见 DESIGN §8.18「R2 补记」。
- **R3（凭据隔离与所有权）**：派生引用追加 `sha256(id)` 前 6 位后缀（`a-b` 与 `a_b` 不再共用凭据）；有效引用统一为「合法持久化非共享引用 > 按 ID 派生」；删除逐项检查 `credentials.unset` 结果并把失败引用名留给「重试清除」。第 8 套探针 `tests/_m4_probe/test-m4-credentials.mjs`（36 项）覆盖，修复前 17 FAIL / 退出 1，修复后 0 FAIL。详见 DESIGN §8.18「R3 补记」。
- **R4（行身份与双入口必填校验）**：提供商编辑/删除改按存储下标定位，删除只删被点击那一行、只清该行自有且未被幸存行使用的引用；新增重复 ID 修复视图（R6 改为本地草稿一次提交）。Choice/Score 的必填规则收敛到 `buildQuestions` 与 `normalizeQuestionRecord` 共用的 helper，面板同规则提前拦截。第 9 套探针 `tests/_m4_probe/test-m4-rows-validation.mjs`（R6 起 46 项）覆盖，修复前 24 FAIL / 退出 1，R4 修复后 44/44、R6 改为真实门禁与一次提交修复视图后 46/46 PASS / 退出 0。详见 DESIGN §8.18「R4 补记」。
- **R5（面板高度保护）**：用户实测右侧栏在问题卡较多时压扁顶部 Provider/模型 行。根因是面板根 flex 列滚动容器的直接子项沿用默认 `flex-shrink:1`，内容超高时工具行被压短、又被 `.dp-card` 的 `overflow:hidden` 裁掉。修复给面板内列容器子项加 `flex: 0 0 auto`，工具行/问题卡 `overflow: visible`，滚动只留在面板根。第 10 套探针 `tests/_m4_probe/test-m4-panel-layout.mjs`（30 项）覆盖，修复前 7 FAIL / 退出 1，修复后 30/30 PASS / 退出 0。详见 DESIGN §8.18「R5 补记」。
- **R6（二轮复审：真实门禁修复视图、重试保留、凭据失败恢复）**：修复视图改为每组选一行、一次提交收敛列表，带撤销；未收敛/普通重复写入仍由真实 `validateProviderList` + `internal/config` 门禁拒绝。残留凭据重试前从当前 `providers` 重算有效引用，复用/共享引用标「保留」、只清无主项。配置已存但凭据写入失败时保留面板与内存暂存值，只重试失败项，成功后才清空收起，值不进配置与日志。新增第 11 套探针 `tests/_m4_probe/test-m4-repair-gate.mjs`（48 项，真实 cordis 门禁），修复前 25 FAIL / 退出 1，修复后 48/48 PASS / 退出 0；`test-m4-host.mjs` 增加 tool `criteria` 双形态断言（修复前 1 FAIL，修复后 63/63）。详见 DESIGN §8.18「R6 补记」。
- 审查 #1/#2 由 R2 完成，R3 完成 #3/#4/#6，R4 完成 #5/#7；R5 收尾用户实测的面板布局缺陷；R6 完成二轮复审的 3 项 Important 与 tool schema 证据补强；R7 完成三轮复审的 4 项 Important，并把设置页异步写统一到操作代际。各项最终记录见 DESIGN §8.18。

#### 双入口校验规则（R4 #7）

| 题型 | 必填字段 | 规则 | 拒绝码 | 面板提前拦截 |
|---|---|---|---|---|
| `noul` | 无 | 只需 `instructions`（不变） | — | — |
| `choice` | `criteria` | 非空对象；每个 key 去空白后非空，value 必须是字符串 | `bad-request` | `missingOptions` |
| `score` | `levels` | 数组且 ≥2 项；每项去空白后非空（线上映射为 `criteria: string[]`） | `bad-request` | `missingLevels` / `tooFewLevels` |

两条执行入口复用 `normalizeDecisionInput` → `normalizeQuestionRecord` 的题目校验。面板桥返回自身的错误包络，Agent 工具按上文的错误格式返回。`buildQuestions` 也复用题目校验，并在发给提供商前完成字段映射。

#### 重复或非法 ID 的修复视图（R4 #5，R6 改为一次提交）

同一 ID 出现多次时，运行时只用第一行（`dedupeProviders` + WARN 日志）；单独一个不合法 ID 不是重复项，运行时照常读取该行，但保存会被拒绝。设置页显示原始列表，并在列表上方渲染 `dp-duplicate-providers`：重复的 id 分组、每组单选保留一行；不合法的 id 单独成组并标记删除。点「应用修复」后一次性提交（`fiber.resolveConfig` → `validateProviderList`）：不合法的行被移除，它们引用的凭据保留；重复组被删的行只清除自己独占、其他行不再使用的凭据。默认 Provider 只在其原值非空且被移除时改为剩余首行。选择后每次观察到修复列表指纹修订（`repairIdentity` 变化，不含 `agentEnabled`，无需中间渲染）都会立即清空暂存选择，即使后续恢复原指纹也不恢复旧选择，需要重新选择再应用。

## 尚未实现（v2）

- box 题型、图片输入、历史持久化、批量测试集（DESIGN §0 的 v2 范围）。
- 真实 Jev / 自定义端点调用（用户裁定仅验 Clef；适配代码由单测覆盖）。
