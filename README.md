# 决策台（Decision Playground）

<p align="center">
  <img src="icon.svg" width="96" alt="决策台图标">
</p>

把一段状态（state）和一组问题交给模型提供商，收回按题型结构化的答案。决策台是 DeepSeek Harness（DSH）插件，提供右侧栏面板和 Agent 工具。两条入口通过同一操作发送 System One 请求并归一化结果。


## 功能

- **右侧栏主面板**：Provider / 模型工具栏、State 文本、问题卡、按题型渲染的结果区；宽栏自动切双栏。
- **三类问题**：noul、choice、score，一次请求可带多张问题卡，Choice 选项行与 Score 档位行均可增删。
- **提供商可增删**：Jev · TypeSafe、Clef · Cloudflare 两张预设 + 自定义 System One 兼容端点，每家维护自己的模型目录；同一 kind 可并存多家，凭据互不共享。
- **凭据全部入凭据中心**：配置只存引用名，密钥不落明文配置、不进日志与结果。
- **Agent 工具**：由设置页独立授权区控制总开关和逐模型权限，只发现并调用已授权的模型。
- **适配层**：System One 契约、响应归一化、稳定错误码、三档重试、独立超时、1 MiB 响应体上限。

## 安装
**方式一：插件页添加本地目录。** Plugins（插件）→ 添加插件，选中本仓库根目录（`package.json` 所在目录）。

**方式二：DSH CLI。** `dsh plugin` 把其余参数原样转给 profile 目录里的 pnpm，所以 `add` 后面是 pnpm 的包参数，本地目录写 `file:<路径>`：

```console
"<安装目录>\resources\runtime\cli\bin\dsh.cmd" plugin --profile web add "file:C:/path/to/decision-playground"
```

**更新。** `file:` 依赖是拷贝语义，版本号不变时 pnpm 不刷新已安装副本。改完代码先 bump `package.json` 的 `version`，再重装：

```console
dsh.cmd plugin --profile web remove dsh-decision-console
dsh.cmd plugin --profile web add "file:C:/path/to/decision-playground"
```

**安装或升级后重启 Host，再刷新页面。** 重开应用或该 profile 的 Web 进程后，右侧栏「＋」列表可打开「决策台」，Host 会注册 `decision_list_models`、`decision_run` 和面板运行路由。

## 使用

### 打开面板

右侧栏 tab 条点「＋」，在新建标签页列表里选「决策台」。

### 面板

1. **工具栏**：Provider 下拉 + 模型下拉 + 运行按钮。模型菜单随提供商切换成该家目录；运行成功后记住当前选择，下次打开或切回该家时恢复。可明确归属原有效行的原位显示名修改、模型标签、模型重排或 Agent 勾选变化（含同 ID 重复首行的原位授权撤销）保留未运行的手选；模型离开目录、Provider 删除重建或有效行被替换时回退默认。设置页自身的写入按显式行 lineage 判定首行是否仍是原行（前后内容做递归稳定键序比较，不受字段顺序影响；记录由写入队列统一清理，每个面板各独立消费一次）。外部直接发布的配置按同 id 分组做最小编辑代价配对：两侧组大小都不超过 12 行时求全局最小 editCost 匹配，仅当新有效行的最优前身唯一等于原行、或并列前身完整内容全同且含原行时保留，不同 key 代价平局不靠位移压平；同 id 组任一侧超过 12 行时只对针对新有效行的局部贪心比价（pair cost 与双 unmatched 边际 100 比较），不做全局 occurrence 匹配、也不保证全局唯一配回，歧义或大组边界场景按保守规则回退默认。运行中按钮变「取消」，取消会真的中止请求。
2. **State**：多行文本。
3. **问题卡**：问题 id + 类型（Noul / Choice / Score）+ 问题说明。Choice 每行一个选项 key + 说明，Score 每行一个档位说明，都可增删行；至少保留一张卡。
4. **结果区**：choice 每个选项一条概率条（选中项带徽标），score 显示 0–1 分值与档位分布，noul 显示 0–1 概率条；另显示置信度、用量、耗时、尝试次数、HTTP 状态。错误只显示本地化文案 + 稳定错误码，不渲染提供商原始文本。

右侧栏默认宽度下是单列（State → 问题卡 → 结果）；容器宽到 ≥ 720px 自动变「输入 | 结果」双栏，结果列粘滞（sticky）。

### 题型

| 题型 | 表单 | 答案 |
|---|---|---|
| noul | 问题说明 | 0–1 概率 + confidence |
| choice | 问题说明 + 选项行（可增删） | 选中项 + 各选项概率分布 |
| score | 问题说明 + 档位行（可增删） | 0–1 加权分值 + 档位分布 + confidence |

两条入口同一套发送前校验：choice 的选项不能为空、key 不能重复；score 的档位至少 2 项；问题说明必填。非法输入返回 `bad-request`，拒绝发生在发起请求之前。

### Agent 工具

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

### 设置页

**插件 → 已安装插件 → 打开「决策台」详情页 → 「包含的组件」→ 点组件名「决策台 ›」**。

页面从上到下依次是：顶部默认项（默认 Provider、超时毫秒），提供商列表（折叠行显示名 · 凭据状态，右侧编辑 / 删除），「＋ 添加模型提供商」入口，以及最下方独立的「允许 Agent 调用」区。预设提供商只是预填表单，所有字段仍可改；自定义提供商填 Provider ID、显示名、API 地址、端点路径与模型目录。Provider ID 以小写字母开头，只允许小写字母、数字、`.`、`-`、`_`，全局唯一。列表里的编辑 / 删除按钮按行本身定位，删掉上面的行不会串到别的行；该行已变化或不存在时会提示重新打开当前行再保存。内容完全相同的两行无法区分，只能在修复视图里处理。

存量配置里出现重复 Provider ID，或有行带不合法的 Provider ID 时，提供商列表上方会出现修复视图。

重复的 ID 按 id 分组，每组选一行保留（每行带内容摘要；摘要相同时补充差异字段，含原始显示名：空串为 displayName=(empty)、未设置为 displayName=(unset)，全部一致才提示完全相同）；不合法的 ID 单独列出，标为将删除。点「应用修复」后，页面把结果一次保存：不合法的行被移除，它们引用的凭据保留在凭据中心；重复组里没保留的行会被删除，只清除这些行独占、其他行不再使用的凭据。默认 Provider 原本非空且被移除时，改用剩余的第一行；原本没有默认值就保持为空。

若直接删除首行会让带有旧 Agent 勾选的同 ID 后续行生效，页面会在确认前阻止删除，并提示到修复视图选择要保留的行。保留同 ID 的首行会沿用该行已有的 Agent 授权。若选中此前被忽略的后续行且该行原有勾选，应用前会提示这些勾选需要重新授权。修复保留该行的连接和模型配置，清除旧勾选。要授权这些模型，请到最下方「允许 Agent 调用」区重新勾选并保存。

选好之后若行身份内容、顺序或重复分组变化（如编辑行内容、删除、重排，或冲突暂时解决后又恢复原列表），暂存的保留选择就会清空，需要按当前列表重新选择（仅保存 Agent 勾选不改该指纹，但应用修复时会复核保留行授权）。修复和删除都会关闭已打开的编辑面板并丢弃暂存值，需要时重新打开那一行。

除单独关闭 Agent 总开关或仅撤销已有模型授权外，Host 仍会拒绝含不合法或重复 ID 的写入。

**允许 Agent 调用。** 授权区在设置页最下方，位于提供商列表和「＋ 添加模型提供商」入口之后。打开总开关、勾选模型并点本区保存，两项才一起生效；总开关和勾选分别暂存，未点本区保存不改变当前权限。只开总开关不会授权未勾选的模型。关闭总开关并保存后，Agent 不能发现或调用模型，但已有勾选保留；重新开启并保存后恢复这些模型的授权。旧配置未设置总开关时，已有勾选继续有效；没有勾选时开关默认关闭。新增模型先保存提供商条目，再在本区勾选并保存；更改模型 ID 或删除后重建同 ID，原授权不会继承，也要重新勾选并保存。本区不改手动面板、已配置条目、默认 Provider / 模型或凭据。

## 提供商与协议

| 提供商 | kind | 端点 | 凭据 | 模型目录 |
|---|---|---|---|---|
| Jev · TypeSafe | `jev` | `POST https://api.typesafe.ai/v1/systemone` | `DECISION_PLAYGROUND_JEV_API_KEY` | `jev-latest`、`jev-1.14.0` |
| Clef · Cloudflare | `clef` | `POST https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/run/@cf/cloudflare/{model}` | `CLOUDFLARE_AUTH_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` | `clef`、`clef-flash`、`clef-omni` |
| 自定义 | `system-one` | 用户填写 baseUrl + endpoint（默认 `/v1/systemone`） | `DECISION_PLAYGROUND_<SANITIZED_ID>_<HASH6>_API_KEY` | 用户填写 |

三家共用 System One 契约：

- 请求体 `{ model, state, questions }`。`choice.criteria` 是选项 map；score 的档位在线上映射为 `criteria: string[]`。
- 响应兼容 `{ answers, usage? }` 与 Clef 的 `{ success, result: { answers, usage } }`；答案按请求顺序归一化，缺省字段留空，`probabilities` 只保留有限数值。
- 端点模板只认 `{model}` / `{accountId}` 两个占位符，取不到值在发请求前判 `bad-config`。Clef 的每个模型是独立路径，端点必须用 `{model}` 展开——写死 `.../clef` 会让 `clef-flash` / `clef-omni` 被拒。

## 凭据

- 密钥全部走 DSH 凭据中心：配置只存引用名，任何路径都不把值写进配置；客户端不缓存、不回显，报错与日志只带引用名和脱敏文本。请求时按引用现取，值只作为请求头与 URL 模板的局部变量存在。
- 引用按每行自己的 Provider ID 派生：`DECISION_PLAYGROUND_<SANITIZED_ID>_<HASH6>_API_KEY`（`HASH6` 是 Provider ID 的 sha256 前 6 位十六进制），clef 类再加 `..._ACCOUNT_ID`。后缀是必需的，没有它 `a-b` 与 `a_b` 会派生出同一个引用名。
- 例外只有内置原生行：id 恰为 `clef` 的那行复用凭据中心已有的 `CLOUDFLARE_AUTH_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`，id 恰为 `jev` 的那行用存量 `DECISION_PLAYGROUND_JEV_API_KEY`；再添加的同类提供商（如 `clef-2`）用自己的派生引用。
- 状态三态：「未设置」/「仅环境变量 — 面板清除无效」/「已设置，可清除」。
- 删除提供商只清除该行自有且未被幸存行使用的引用；`CLOUDFLARE_*` 属凭据中心共享名，删除行时跳过。配置删除与凭据清除非原子，失败的引用名在设置页列出并可「重试清除」。

## 运行、重试与错误

- **超时**：`timeoutMs`（默认 30000）每次尝试独立计时，覆盖 fetch 到读完响应体整段；响应体上限 1 MiB，超限按 `bad-response` 返回。
- **重试**：

| 策略 | 次数 | 退避 |
|---|---|---|
| `none` | 0 | — |
| `default` | 1 | 300 ms |
| `aggressive` | 3 | 500 / 1000 / 2000 ms |

429 取退避与 `Retry-After` 的较大者（上限 30 秒）；401/403、其余 4xx、`bad-response`、`cancelled` 不重试。超时计时与重试等待都受调用方取消信号控制。

- **错误码**：`bad-request`、`bad-config`、`credential-missing`、`invalid-credential`（401/403）、`rate-limited`（429）、`timeout`、`cancelled`（调用方取消，不进重试）、`network`、`bad-response`、`provider-error`（5xx / `success:false`）。面板把 code 映射成本地化文案，message 是脱敏诊断文本。

## 当前限制

- **Jev 与自定义端点尚未做过真实调用。** 早期验证中，Clef 的 `clef` / `clef-flash` / `clef-omni` 三条路径各返回过 HTTP 200，其中 `clef-flash` 也经当时的 `decision_run` 工具链路验证。
- v2 范围未实现：box 题型、图片输入、历史持久化、批量测试集。
- GUI 效果的最终确认靠人工目检，清单在 [docs/DETAIL.md](docs/DETAIL.md) 的「人类目检清单」各节。

## 仓库结构

仓库根就是 bundle 包根：

```
package.json          # exports 与 dsh.bundle.patch / dsh.client 声明
cordis.patch.yml      # 配置行：defaultProvider / defaultModels / timeoutMs / providers
index.js              # Host 半：适配层、Agent 工具、/api/decision-playground/run 路由
client.js             # Client 半：右侧栏 tab、面板、设置页
locale/zh.json        # 中文元数据（en.json 英文）
docs/DETAIL.md        # 使用与实现详情
icon.svg
LICENSE               # MITNC-1.0 许可证
```

## 许可证

[MITNC-1.0](LICENSE)（MIT + NO CLAUDE，自定义 source-available 许可证；SPDX 标识为 `LicenseRef-MITNC-1.0`）。
