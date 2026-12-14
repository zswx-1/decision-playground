# 决策台（Decision Playground）

<p align="center">
  <img src="icon.svg" width="96" alt="决策台图标">
</p>

把一段状态（state）和一组问题交给模型提供商，收回按题型结构化的答案。面向 DeepSeek Harness（DSH）的插件：右侧栏主面板供人操作，`decision_run` 工具供 agent 调用，两条入口共用同一条执行路径，请求体、结果归一化与错误码逐字段一致。


## 功能

- **右侧栏主面板**：Provider / 模型工具栏、State 文本、问题卡、按题型渲染的结果区；宽栏自动切双栏。
- **三类问题**：noul、choice、score，一次请求可带多张问题卡，Choice 选项行与 Score 档位行均可增删。
- **提供商可增删**：Jev · TypeSafe、Clef · Cloudflare 两张预设 + 自定义 System One 兼容端点，每家维护自己的模型目录；同一 kind 可并存多家，凭据互不共享。
- **凭据全部入凭据中心**：配置只存引用名，密钥不落明文配置、不进日志与结果。
- **`decision_run` 工具**：agent 直接发起一次决策请求，与面板共用同一操作。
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

**安装或升级后要重启 Host（重开应用，或重开该 profile 的 Web 进程）再刷新页面。** Host 半的 `decision_run` 工具与 `/api/decision-playground/run` 路由在插件 apply 时注册，已在运行的旧进程不会自动换新文件；重启后右侧栏「＋」列表里才会出现「决策台」。

## 使用

### 打开面板

右侧栏 tab 条点「＋」，在新建标签页列表里选「决策台」。

### 面板

1. **工具栏**：Provider 下拉 + 模型下拉 + 运行按钮。模型菜单随提供商切换成该家目录；运行成功后记住当前选择，下次打开或切回该家时恢复。运行中按钮变「取消」，取消会真的中止请求。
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

### `decision_run` 工具

```json
{
  "state": "The build is green.",
  "questions": {
    "ready": { "type": "noul", "instructions": "Is the change ready to ship?" },
    "pick": { "type": "choice", "instructions": "Which option?", "criteria": { "ship": "Ship now", "wait": "Wait" } },
    "risk": { "type": "score", "instructions": "Rate the risk", "levels": ["low", "medium", "high"] }
  },
  "provider": "clef",
  "model": "clef-flash"
}
```

- `provider` / `model` 可省略：provider 取请求值 → 默认 Provider → 唯一一家；model 取请求值 → 该家默认模型 → 模型目录首项。
- 返回 `{ answers, usage?, provider, model, attempts, status, latencyMs }`；`answers` 按请求顺序，没答到的问题给 `{id, type}` 壳。
- 失败以 tool error 返回，消息带稳定错误码；凭据值和 account id 不出现在工具结果、日志或错误文本里。

### 设置页

**插件 → 已安装插件 → 打开「决策台」详情页 → 「包含的组件」→ 点组件名「决策台 ›」**。

页面分三层：顶部默认项（默认 Provider、超时毫秒），中间提供商折叠行（显示名 · 凭据状态，右侧编辑 / 删除），底部「＋ 添加模型提供商」。预设提供商只是预填表单，所有字段仍可改；自定义提供商填 Provider ID、显示名、API 地址、端点路径与模型目录。Provider ID 以小写字母开头，只允许小写字母、数字、`.`、`-`、`_`，全局唯一。列表里的编辑 / 删除按钮按行本身定位，删掉上面的行不会串到别的行；该行已变化或不存在时会提示重新打开当前行再保存。内容完全相同的两行无法区分，只能在修复视图里处理。

存量配置里出现重复 Provider ID，或有行带不合法的 Provider ID 时，提供商列表上方会出现修复视图。

重复的 ID 按 id 分组，每组选一行保留；不合法的 ID 单独列出，标为将删除。点「应用修复」后，页面把结果一次保存：不合法的行被移除，它们引用的凭据保留在凭据中心；重复组里没保留的行会被删除，只清除这些行独占、其他行不再使用的凭据。默认 Provider 原本非空且被移除时，改用剩余的第一行；原本没有默认值就保持为空。

选好之后列表又变了（例如另一次编辑、删除或修复），需要按当前列表重新选择。修复和删除都会关闭已打开的编辑面板并丢弃暂存值，需要时重新打开那一行。

Host 仍会拒绝含不合法或重复 ID 的写入。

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

- **Jev 与自定义端点没有做过真实调用。** Clef 的 `clef` / `clef-flash` / `clef-omni` 三条路径各实测 HTTP 200（含经 `decision_run` 工具路径的调用）；Jev 按开发期裁定未发真实请求，自定义 System One 端点没有现成环境。
- v2 范围未实现：box 题型、图片输入、历史持久化、批量测试集。
- GUI 效果的最终确认靠人工目检，清单在 [docs/DETAIL.md](docs/DETAIL.md) 的「人类目检清单」各节。

## 仓库结构

仓库根就是 bundle 包根：

```
package.json          # exports 与 dsh.bundle.patch / dsh.client 声明
cordis.patch.yml      # 配置行：defaultProvider / defaultModels / timeoutMs / providers
index.js              # Host 半：适配层、decision_run 工具、/api/decision-playground/run 路由
client.js             # Client 半：右侧栏 tab、面板、设置页
locale/zh.json        # 中文元数据（en.json 英文）
docs/DETAIL.md        # 使用与实现详情
icon.svg
LICENSE               # MIT 许可证
```

## 许可证

[MIT](LICENSE)。
