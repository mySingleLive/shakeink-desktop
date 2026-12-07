# 621 自定义本地小模型跑通整书创作 —— 测试用例（v2，已按独立审核修订）

方案：`docs/621-local-small-model-flow-plan.md`（**v4**）。方案独立审核：`docs/621-local-small-model-flow-plan-review.md`（**v1 + v2 + v3 三轮**）。
本文件独立审核：`docs/621-local-small-model-flow-test-cases-review.md`（v1 结论「不通过」：4 项阻断 + 16 项中等；本 v2 逐项处置见 §11）。

## 0. 约定

- 用例 ID：`LSM-Uxx` 单元、`LSM-Ixx` 集成、`LSM-Bxx` 组件、`LSM-Exx` 真实 E2E。
- 夹具纪律：密钥一律为虚构占位值；端点用 `*.invalid` / `*.test` 保留域、RFC 5737 文档地址或本机回环；**非回环地址只作 stub，绝不真实拨号**；状态文件写 `mkdtemp` 隔离目录并在用例结束删除；任何断言与证据都不含密钥。
- 判定纪律：单元 / 集成用受控 `fetch` 或本机受控 HTTP 端点（**标注为测试仪器**），只证明链路与边界；真实模型行为只由 `LSM-E*` 对真实 ollama 证明。
- 运行：Node 24.18.0（`~/.nvm/versions/node/v24.18.0/bin`），`node --import tsx --test`。
- 真实 E2E 环境：ollama 0.40.21，`qwen2.5:0.5b`（模型上限 32768，模板支持 tools），监听 `127.0.0.1:11434`。
- 证据：截图留在仓库外（`~/shakeink-test-roots/…`），仓库内只留 `report.json` 与哈希。
- **基线事实（实跑确认）**：改动前 `tests/integration/custom-local-text-model.test.ts` 的 **CLM-I08 为红**（`# tests 9 / # pass 8 / # fail 1`，错误 `模型接口请求失败（HTTP 400）`）；本轮必须转绿。
- **实测口径**：文档中的「实测 ≈N」若未附证据文件，一律按**上界断言**使用（≤ N），不写成相等。

## 1. 单元用例

### 1.1 网关 native 路径授权（`tests/unit/model-authorization.test.ts` 追加）

白名单规则（方案 C1）：custom TEXT + 同源 + **端点必须在 origin 根** + pathname **精确等于** `/api/show`、`/api/chat`、`/api/ps` + 无 search / hash / userinfo + 保留 `%(?:2f|5c|00)` 与反斜杠卫生；方法限定：`/api/chat` 与 `/api/show` 仅 POST，`/api/ps` 仅 GET。

| ID | 场景 | 期望 |
| --- | --- | --- |
| LSM-U01 | custom TEXT、端点 `http://127.0.0.1:11434/v1`（origin 根）、POST `/api/show` | 放行，1 次发送 |
| LSM-U02 | 同上，POST `/api/chat`、GET `/api/ps` | 放行 |
| LSM-U03 | 同上，`/api/other`、`/api/chat/x` | `ENDPOINT_NOT_AUTHORIZED`，0 次发送；`/v1/chat/completions` 按既有前缀规则放行 |
| LSM-U03b | **路径精确性变体**：`/api/chat/`（尾斜杠）、`/api//chat`、`/api/chat%20`、`/API/CHAT`（大小写）、`/api/chat;`、`/api/chat.` | 全部 `ENDPOINT_NOT_AUTHORIZED`，0 次发送 |
| LSM-U03c | **方法限定**：`/api/chat` 用 GET、`/api/show` 用 GET、`/api/ps` 用 POST | 全部 `ENDPOINT_NOT_AUTHORIZED`，0 次发送 |
| LSM-U04 | 端点 `https://host.test/tenant-A/v1`（**非 origin 根**）、请求 `https://host.test/api/chat` | `ENDPOINT_NOT_AUTHORIZED`，0 次发送（跨租户路径逃逸必须被堵） |
| LSM-U05 | 端点 `https://host.test/v1`、请求 `/api/chat?x=1`、`#frag`、`http://user:pw@host.test/api/chat` | 全部 `ENDPOINT_NOT_AUTHORIZED` |
| LSM-U05b | **端点自身带 query**（`https://host.test/v1?a=1`）且请求 `/api/chat` | `ENDPOINT_NOT_AUTHORIZED`（端点带 query 时不开放 native） |
| LSM-U06 | 路径含 `%2f` / `%5c` / `%00` / 反斜杠 | `ENDPOINT_NOT_AUTHORIZED`（路径卫生保持） |
| LSM-U07 | 预设供应商（`deepseek` / `openai`）+ `/api/chat` | `ENDPOINT_NOT_AUTHORIZED` |
| LSM-U08 | custom IMAGE + `/api/chat` | `ENDPOINT_NOT_AUTHORIZED` |
| LSM-U09 | 跨源：端点 `http://127.0.0.1:11434/v1`、请求 `http://127.0.0.2:11434/api/chat` | `ENDPOINT_NOT_AUTHORIZED` |
| LSM-U10 | 既有 NET-02 / CLM-U03–U17 | 全部保持原断言（不回归） |
| LSM-U11 | native 路径 + 撤销：`replace` 新 revision 或 `remove` 后再请求 `/api/chat` | `AUTHORIZATION_REVOKED`，0 次发送 |
| LSM-U12 | native 路径 + 307 重定向到跨源 / 白名单外路径 | `ENDPOINT_NOT_AUTHORIZED` 或 `MODEL_REDIRECT_REJECTED`，0 次发往他处 |

### 1.2 本地运行时探测（`tests/unit/local-runtime.test.ts`）

| ID | 场景 | 期望 |
| --- | --- | --- |
| LSM-U20 | `nativeBase("http://127.0.0.1:11434/v1")` / `("http://127.0.0.1:11434")` / `("http://127.0.0.1:11434/v1/")` / `("https://host.test/tenant-A/v1")` | 依次为 `http://127.0.0.1:11434` ×3 与 `https://host.test/tenant-A` |
| LSM-U21 | `isOriginRootEndpoint` | origin 根为 true；`https://host.test/tenant-A/v1` 与非法 URL 为 false |
| LSM-U22 | `/api/show` 200 且含 `model_info` | `kind: "ollama"`；`modelContextLength` 取 `model_info` 中以 `.context_length` 结尾的最大正整数 |
| LSM-U22b | `model_info` 存在但**无** `context_length` | `kind: "ollama"`，`modelContextLength` 缺省（由 C3 取 32768 兜底） |
| LSM-U23 | 含 `capabilities` 数组或 `template` 字符串 | `kind: "ollama"` |
| LSM-U24 | 404 / 500 / 非 JSON / 连接失败 | `kind: "unknown"`；不抛；失败缓存 TTL **60 秒** |
| LSM-U25 | 同 key 连续两次、并发两次 | 只发 1 次（在飞去重 + 缓存）；成功缓存 TTL **10 分钟**（`now` 前进 11 分钟后重新探测） |
| LSM-U26 | 预设供应商 / IMAGE 模型 | **不发起探测**（0 次发送） |
| LSM-U27 | **探测必须走已授权出口**：调用方传入 `bindModelFetch(snapshot, …)` 包装后的 fetch | 断言探测请求确实经由该 fetch 实例发出（spy 计数 = 1，且未出现绕过网关的直连） |
| LSM-U28 | **5 秒超时**：受控 fetch 永不返回 | 探测在 ≤ 5 秒内以 `unknown` 结束，不挂起 |
| LSM-U29 | **响应体上限 256 KB**：受控端点返回 > 256 KB | 判定为 `unknown`，不抛、不 OOM |

### 1.3 原生传输适配（`tests/unit/ollama-transport.test.ts`）

| ID | 场景 | 期望 |
| --- | --- | --- |
| LSM-U30 | OpenAI 请求体改写 | `model` 保留；`messages` 保留；`options.num_ctx = contextWindow`；`num_predict` 来自 `max_tokens ?? max_completion_tokens`；`temperature` / `top_p` / `stop` **存在才映射**（缺省不出现） |
| LSM-U30b | `content` 为**数组**（文本块） | 拼接为字符串后送原生 |
| LSM-U31 | assistant `tool_calls[].function.arguments` 为字符串 / 非法 JSON | 转成对象 / 置 `{}` |
| LSM-U32 | `role:"tool"` 三种形态 | 原样保留 |
| LSM-U33 | `tools` 数组 | 原样透传 |
| LSM-U34 | `response_format` | `json_schema` → `format = schema`；`json_object` → `"json"` |
| LSM-U35 | OpenAI 专有字段 | 不出现在原生请求体 |
| LSM-U36 | 非 `/chat/completions` 请求 | 原样透传，不改写 |
| LSM-U37 | 非流式文本 | `chat.completion` + `finish_reason` + `usage`（由 `prompt_eval_count/eval_count` 换算） |
| LSM-U38 | 非流式含 `tool_calls` | `arguments` 字符串化；`id` 缺失补 `call_<n>`；`finish_reason: "tool_calls"` |
| LSM-U39 | 流式多行 NDJSON | 逐块 SSE、末行 `data: [DONE]`、done 行带 `finish_reason` 与 `usage` |
| LSM-U40 | 流式 tool_calls 出现在**非末块** | `finish_reason` 仍为 `"tool_calls"`（按整条流判定）；`index` 递增 |
| LSM-U41 | 流式 `done_reason: "length"` | `finish_reason: "length"` |
| LSM-U42 | 上游非 2xx | 原样返回（保留状态码与响应体） |
| LSM-U43 | 非法 NDJSON 行 | 整条流报错，**不补假完成块** |
| LSM-U44 | 请求被 abort | 流终止，**不产生 `data: [DONE]`** |
| LSM-U45 | 端点位于非 origin 根 | **不挂载**传输层（`resolveLocalRuntime.native=false`），请求走原 OpenAI 路径 |
| LSM-U46 | **适配异常不静默回退**：请求正文不可解析 / 改写抛错 | 直接抛出，**不**改走 OpenAI 兼容路径重发 |

### 1.4 有效窗口与安全预算（`tests/unit/model-context-budget.test.ts` 追加 + `tests/unit/local-budget.test.ts`）

| ID | 场景 | 期望 |
| --- | --- | --- |
| LSM-U50 | `localModelRecord(model)` 无 runtime | 行为与今天完全一致（CC02/CC04 不回归） |
| LSM-U51 | custom TEXT + ollama、声明 0、模型上限 32768、origin 根 | `W = 32768`；`native = true` |
| LSM-U52 | 声明 65536、模型上限 32768 | `W = 32768`（钳到模型上限） |
| LSM-U53 | 声明 8192 | `W = 8192` |
| LSM-U53b | 声明 1024（低于下限） | `W = max(2048, …) = 2048` |
| LSM-U53c | ollama 但 `model_info` 无 `context_length` | `max = 32768` 兜底 |
| LSM-U54 | 探测失败 | `W = declared || 16000`；`native = false` |
| LSM-U55 | 预设供应商 / IMAGE | `W` 与今天一致；不探测 |
| LSM-U56 | 安全系数 `S` | 无校准 → `1.4`；`calibration = 0.76` → **仍为 1.4**；`calibration = 2.0` → `2.3` |
| LSM-U57 | `safeInputBudget(W)` **逐档钉住 W** | `W=32768 → 17554`；`W=16384 → 8777`；`W=16000 → 8571`；`W=8192 → 4388`（后两档仅用于预算换算，运行期按 LSM-U98 拒绝） |
| LSM-U58 | 本地双条件校验 + 返回值 | 条件 1 `ceil(E × k) ≤ effectiveBudget(W)` 保持；条件 2 `E ≤ floor(effectiveBudget(W) / S)` 生效；`assertPromptFits` **返回值仍是原始估算**（CC05 不回归）；非本地模型行为完全不变 |

### 1.5 截断检测（`tests/unit/local-budget.test.ts`）

| ID | 场景（显式钉住 `local` / `native` / `window`） | 期望 |
| --- | --- | --- |
| LSM-U60 | 预设供应商（`local=false`） | 恒 `false` |
| LSM-U60b | custom TEXT 但**探测失败**（`local=true, native=false`） | 仅判据 1 生效（判据 2 不参与） |
| LSM-U61 | `estimate < 1024` 或 `actual = 0` | `false` |
| LSM-U62 | 判据 1：`actual < expected × 0.5`（`local=true, native=false`） | `true` |
| LSM-U63 | 判据 1 边界：`actual = expected × 0.5` / `× 0.49` / `× 0.51`（`native=false`，避免判据 2 叠加） | `false` / `true` / `false`（判据是「实际 **小于** 预期的一半」） |
| LSM-U64 | 判据 2（E6 悬崖）：`W=8192, actual=4098, expected=10200, native=true` | `true` |
| LSM-U65 | 正常大提示不误报：`W=32768, actual=17162, expected=20000, native=true` | `false`（`17162 ∈ [14746,18022]` 但 `|20000−16384| = 3616 ≤ 4915`） |
| LSM-U66 | 估算严重偏低但被裁到半窗：`W=32768, actual=16386, expected=8000, native=true` | `true` |
| LSM-U67 | 判据 2 在 `native=false` 时 | 不参与判定 |
| LSM-U68 | 命中截断时的校准保护 | **不写** `lastFirstStepInputTokens / lastPromptEstimate` |
| LSM-U69 | **对话路由命中处置** | 本轮以 `ContentError("MODEL_CONTEXT_TRUNCATED", …)` 终止；文案含实测数值与两条修复路径（提高服务端窗口 / 调低高级配置上限） |

### 1.6 工具协议降级（`tests/unit/tools-unsupported.test.ts` + `tool-compatible-model` 追加）

| ID | 场景 | 期望 |
| --- | --- | --- |
| LSM-U70 | `"this model does not support tools"`（无 `call`） | `true` |
| LSM-U71 | `"tools are not supported"` / `"function calling unsupported"` / `"tool use is not available"` / `"不支持工具调用"` / `"tools: invalid parameter"` | `true` |
| LSM-U72 | E8 的 `Value looks like object, but can not find closing } symbol` | `false`（**不得误判**） |
| LSM-U73 | 只有能力缺失动词但无工具词（`invalid parameter: temperature` / `model not found` / `unsupported media type` / 空串） | `false` |
| LSM-U74 | `isUnsupportedTools` 收到 `data.error.code === "TOOLS_UNSUPPORTED"` | `true`（AI SDK 无顶层 `code`） |
| LSM-U75 | `isUnsupportedTools` 收到 `responseBody` 含 `TOOLS_UNSUPPORTED` | `true` |
| LSM-U76 | 主进程脱敏命中 | 先读错误体前 4 KB 再 cancel；返回固定 `code: "TOOLS_UNSUPPORTED"` + 固定文案；**响应体不含供应商原文** |
| LSM-U76b | 主进程脱敏**未命中** | 仍返回 `HTTP_<status>`（既有行为不变）；同样不回显原文 |

### 1.7 小窗口精简档

实测口径（本机）：精简系统提示 **1109** 估算 token、流程提示 **243**；`systemTokens ≈ 1352`。
预算推导（方案 C6.3 固定顺序，`messagesReserve = 2500`）：
- `W=32768`：`safeInputBudget 17554` → `remaining 13702` → `toolBudget = max(toolMin, min(16000, 6165)) = 6165` → `novelBudget = 7537`；
- `W=16384`：`safeInputBudget 8777` → `remaining 4925` → `toolBudget = max(toolMin, 2216) = 2216` → `novelBudget = 2709`。

| ID | 场景 | 期望 |
| --- | --- | --- |
| LSM-U80 | `chat.system.compact` 常量与 `prisma/seed-templates.ts` 条目 | 内容一致；`variables` 含 `novelContext` |
| LSM-U81 | 精简系统提示体量 | `estimateTokens ≤ 2200`（实测 1109） |
| LSM-U82 | 精简系统提示必须保留的条款 | 命中：回执为准 / 不得谎称已保存 / 只做本轮要求 / 批量任务同轮做完 / 破坏性操作先确认 / 作者认可边界 / FINAL 保护 / 作者给定专名逐字落库 / 工具按需加载 / 世界线→叙事线→卷章大纲→正文抽卡 |
| LSM-U83 | `STORY_WORKFLOW_COMPACT_PROMPT` 体量 | `estimateTokens ≤ 500`（实测 243） |
| LSM-U84 | `W ≥ 49152` | 使用完整 `chat.system` 与完整剧情流程提示；**`loadCreationTools` 仍内嵌目录**（大窗口零变化） |
| LSM-U85 | `taskMode` 且小窗口 | 注入完整剧情流程提示 |
| LSM-U86 | 精简档工具目录 | `loadCreationTools` 描述**不含** 97 条目录；`listCreationTools` **只返回名称**（断言 ≤ 800 token）；`describeCreationTools({names})` 按需返回描述；`compact-tools.ts` 的 `instruction()` 文案已同步 |
| LSM-U87 | 预算固定分配顺序 | ① `systemTokens` 实测；② `messagesReserve = 2500`；③ `remaining`；④ `toolMin`；⑤ `toolBudget = max(toolMin, min(16000, floor(remaining × 0.45)))`；⑥ `novelBudget = remaining − toolBudget`；`W=32768 → 6165 / 7537`；`W=16384 → 2216 / 2709` |
| LSM-U88 | 最小流程工具集 `toolMin` | 含 `askUserQuestion / listCreationTools / loadCreationTools / getStoryWorkflow / getNovelPlanning / getNarrativeChapter`；断言 `estimateToolTokens(toolMin) ≤ 2000`（实测 ≈1538） |
| LSM-U89 | 32K 档活跃集 | 14 件核心工具（v4 名单，含 `listCreationTools`，不含 `startNovelFromChat`）活跃集估算 **≤ toolBudget**（实测 ≈4690 ≤ 6165） |
| LSM-U89b | 16K 档活跃集 | 只保留 `toolMin` + 预算内可容纳的若干件；活跃集估算 **≤ toolBudget(2216)**；被裁掉的中层工具（`updateStoryWorkflow … proposePlan`）不报错、可通过 `loadCreationTools` 重新启用 |
| LSM-U90 | 保护段预算 | 预算 = `floor(safeInputBudget × 0.25)`（token 计量）；归档引用条目与回读内容都计入预算 |
| LSM-U91 | 保护段归档 | 超预算时保留最新、归档更早；返回 `{ entries, archived }`；DB 原文不变 |
| LSM-U91b | 归档引用格式 | 每条为「ID + 前 60 字」+ 明确标注可回读；格式稳定可断言 |
| LSM-U92 | `getConversationEvidence` 范围 | 只允许**本会话**已归档 ID（工具内用同一预算与算法重算）；跨会话 / 非归档 ID → 拒绝；单次 ≤ 20 条、每条 ≤ 4000 字 |
| LSM-U93 | 回读内容计入预算 | 回读后 `assertPromptFits` 复检仍生效（超限即阻断，不静默超窗） |
| LSM-U94 | 压缩链路 `chunkCap` | `max(2000, min(20000, floor(safetyBudget × 0.5 / k)))`；16K 与 32K 下均 ≤ safetyBudget（压缩路径可用） |
| LSM-U94b | `maxSummaryTokens` 本地派生 | 本地模型由 `safeInputBudget` 派生；非本地模型不变 |
| LSM-U94c | 摘要调用窗口保护 | 摘要 `streamText` 超安全预算或命中 C4 → 抛错并回退 `unchanged()`，不写摘要 |
| LSM-U95 | `planSplit(minRecent)` | 小窗口传 2 时保底 2 条原文；当前用户消息永远逐字保留；默认仍为 4 |
| LSM-U96 | `fitChatNovelContext` | 全量 ≤ `novelBudget` → **原样返回**；超预算 → 确定性收缩：**顺序固定**（标题与【主题】全文 → 相关场景 → 角色（本轮相关 + 主角优先，长字段截断）→ 相关设定/世界 → 其余只列名称清单 + 省略标记）；16K 降级档允许丢弃名称清单 |
| LSM-U96b | 收缩确定性 | 同一输入两次调用输出逐字相同；不依赖时间、随机数或数据库 |
| LSM-U97 | 仍超限 | 抛 `ContextBudgetError`，文案含实测数值与两条修复指引 |
| LSM-U98 | 最小可用窗口 | `W < 16384` → 对话轮次**直接可执行拒绝**（不做静默降级），文案含当前窗口、最小值与两条修复路径；`16384 ≤ W < 32768` → 降级档；`W ≥ 32768` → 推荐档 |
| LSM-U99 | 窗口过小与工具下限 | `remaining < toolMin` → 按 LSM-U98 拒绝，而不是把 `toolBudget` 抬到越过剩余额 |
| LSM-U100 | 推荐窗口标注 | 对话框文案与文档明确标注**推荐 ≥ 32768** |

### 1.8 面板生成与章节上下文

| ID | 场景 | 期望 |
| --- | --- | --- |
| LSM-U101 | `assertOneShotPromptFits` 本地模型 | 超出安全预算 → `ContentError("MODEL_CONTEXT_OVERFLOW")`，文案含实测数值 |
| LSM-U102 | 非本地模型 | 行为与今天一致（不新增拦截） |
| LSM-U103 | `generateText / generateJSON / streamGeneration` 命中截断 | 抛错，**不落库、不当成功** |
| LSM-U104 | `consumeChapterGeneration` 遇超限/截断 | `finishReason = "error"`，**不提交候选** |
| LSM-U104b | `content-improvement.ts` / `selection-ai.ts` | 同样接入截断检测，超限/截断不产出成功结果 |
| LSM-U105 | `fitNovelSections` 收缩顺序 | `foreshadows → characters → settings`；`previousSummary`、章纲、叙事约束**不截断** |
| LSM-U106 | `fitNovelSections` 仍超限 | 明确抛错（不静默丢弃） |
| LSM-U107 | `story-material-review` 预算口径 | 本地模型使用安全预算（与 C7 一致），不因新硬校验把评审路径变成抛错 |
## 2. 集成用例

| ID | 场景 | 期望 |
| --- | --- | --- |
| LSM-I01 | 真实 AI SDK + 适配层 + **本机受控假 ollama 端点**（标注为测试仪器）：非流式 | 文本、`usage.inputTokens/outputTokens`、`finishReason` 正确 |
| LSM-I02 | 同上：流式 | text-delta 增量、末块 `finish_reason` 与 `usage` 正确 |
| LSM-I03 | 同上：tools（多轮） | `tool-input-start/delta/end → tool-call → tool-result` 全链路；`arguments` 双向转换正确 |
| LSM-I04 | 同上：`response_format` JSON Schema | 原生收到 `format`；结构化输出可解析 |
| LSM-I05 | 真实 `ModelRepository` + `ModelGateway` + `ModelService` + 适配层：keyless custom TEXT | 请求头无 `authorization`；`model` 与 `modelId` 一致（主进程校验通过）；native 路径被网关放行 |
| LSM-I06 | 撤销 / 跨源 / 白名单外路径 | `AUTHORIZATION_REVOKED` / `ENDPOINT_NOT_AUTHORIZED`，0 次发往他处 |
| LSM-I07 | 工具降级：端点 400 且错误体含「does not support tools」 | 主进程返回 `TOOLS_UNSUPPORTED`；worker 自动降级文本协议并成功执行工具（**CLM-I08 转绿**） |
| LSM-I08 | 工具降级：422 / 404 变体 | 同样降级成功 |
| LSM-I09 | 误报防护：端点 400 且错误体为 E8 文案 | **不降级**，按原错误处理 |
| LSM-I10 | 截断安全网：受控端点返回 200 但 `prompt_eval_count` 仅为窗口一半 | 本地模型判定截断 → `MODEL_CONTEXT_TRUNCATED`，不落库 |
| LSM-I11 | 摘要链路：16K 窗口下触发压缩 | `chunkCap` 缩放后压缩成功，不因 `DIGEST_CHUNK_TOKENS=20000` 直接抛 `ContextBudgetError` |
| LSM-I12 | 小说上下文预算化：预置多角色/多设定作品 + 小窗口 | `fitChatNovelContext` 收缩后本轮成功；未收缩时会超限的用例作为对照 |
| LSM-I13 | 探测走已授权出口（集成） | `resolveLocalRuntime` 触发的 `/api/show` 请求经过主进程网关（可由网关计数/日志证明），未绕过 `authorization` 作用域 |

## 3. 组件用例（真实对话框源码 + 受控 hook/IPC）

| ID | 场景 | 期望 |
| --- | --- | --- |
| LSM-B01 | 自定义文本模型、端点 `http://` | Base URL 下方显示明文提示（620 既有行为不回归） |
| LSM-B02 | 「高级配置 → 上下文上限」文案 | 已替换为「本地模型会按声明窗口下发 num_ctx；未配置时按模型真实上限（≤32K）」；**不再出现**「填更大的上限（如 64K）才能通过安全预算」 |
| LSM-B03 | 「测试连接」对 custom TEXT | 成功结果展示：是否本地 ollama、模型最大上下文、实际下发窗口（复用现有成功弹窗，**不新增调试条**） |
| LSM-B04 | 「测试连接」对预设供应商 | 行为不变（不探测、不展示本地能力） |
| LSM-B05 | 「测试连接」按钮可见性 | 仍仅在新建/编辑态（`!useExisting`）渲染（本轮不扩展） |
| LSM-B06 | 推荐窗口标注 | 高级配置文案明确标注**推荐 ≥ 32768**（最小 16384） |

## 4. 真实 E2E（真实构建 + 隔离数据根 + 真实 ollama `qwen2.5:0.5b`）

| ID | 场景 | 期望 |
| --- | --- | --- |
| LSM-E01 | 服务层：真实 `ModelRepository` + `ModelGateway` + `ModelService` + 适配层，`http://127.0.0.1:11434/v1`、Key 留空 | 真实流式回复；请求体 `options.num_ctx` 等于解析出的窗口；无 `authorization` 头（经标注为本机观测代理的转发端点记录） |
| LSM-E02 | 服务层：声明窗口 8192 | 下发 `num_ctx=8192`；提示不落入半窗悬崖（`prompt_eval_count` 不等于 `num_ctx/2`） |
| LSM-E03 | 服务层：端点指向无服务端口 | `MODEL_NETWORK_ERROR` / 连接测试 `NETWORK_ERROR`；不产生假成功 |
| LSM-E04 | 真实 Electron：设置 → 模型 → 添加文本模型（自定义、OpenAI 协议、http、Key 留空、声明窗口） | 对话框出现；占位符与明文提示正确；截图 |
| LSM-E05 | 点「测试连接」 | 成功并展示本地能力与下发窗口；截图 |
| LSM-E06 | 保存模型 | 模型出现在文本模型列表；`state.json` 中 `encryptedKey` 为空字符串；截图 |
| LSM-E07 | **新书起步**：发送用户原始需求（截图那条消息） | **不再被 `CONTEXT_SAFETY_BUDGET` 拦**；出现助手消息；应用记录的首步输入 token 为正整数；截图 |
| LSM-E08 | 同上，经**标注为本机观测代理**的转发端点 | 代理记录到 `options.num_ctx` 与实际 `prompt_eval_count`；断言**未落入半窗悬崖** |
| LSM-E09 | **已有全书的中段对话**（隔离测试库预置多角色/多设定/多章作品） | 小说上下文按预算收缩后本轮成功；未静默截断；截图与日志 |
| LSM-E10 | 面板内章节生成（真实模型） | 生成成功并落库；`finishReason` 非 error；未截断 |
| LSM-E11 | 面板内评审（真实模型） | 评审返回结构化结果；未截断 |
| LSM-E12 | 关闭并重开应用后再次发送 | 仍可调用（授权持久化、无 Key 仍可用） |
| LSM-E13 | 全程检查 | renderer 无 http(s) 请求（仅 `shakeink://`）；主进程无新增监听端口；无 pageerror |
| LSM-E14 | 预设供应商留空 Key | 对话框提示「请输入 API Key」，不保存（620 行为不回归） |

## 5. 全量与回归

- 改动前基线：`docs/evidence/621-local-small-model-evidence/baseline-core.tap` + `baseline-core-summary.json`（**必须包含逐名失败清单与通过/失败计数**；基线含 **CLM-I08 红**）。
- 全量命令：`node --import tsx --test --test-reporter=tap tests/unit/*.test.ts tests/integration/*.test.ts`，**排除两个本环境已知卡死文件并单独记录**：`tests/unit/work-lease-main-review.test.ts`、`tests/integration/reader-font-store.test.ts`。
- 要求：
  - 本轮新增失败为 0；
  - **CLM-I08 由红转绿**；
  - 其余失败集合与基线逐名一致；
  - 通过数 = 基线通过数 + 本轮新增通过用例 − 因语义变更删除或改写的用例。
- `npm run typecheck` 通过。
- 浏览器与打包套件不在本轮改动面内，默认不跑；若跑则单独记录结果与原因。

## 6. 既有测试改动清单

| 测试 | 现状（实跑确认） | 改后期望 |
| --- | --- | --- |
| `tests/integration/custom-local-text-model.test.ts`（CLM-I08） | **红**（9 例 8 过 1 挂） | **转绿**（C5 修复） |
| `tests/unit/conversation-chat-lifecycle.test.ts` | 3/3 绿；`:66`/`:67`/`:70` 手写模块 mock | 补齐新导出与 `{entries, archived}` 返回形态（否则直接崩） |
| `tests/unit/creation-context.test.ts`（CC01–CC05） | 5/5 绿 | **保持绿**（`assertPromptFits` 返回原始估算；`localModelRecord` 无 runtime 行为不变；16384 窗口仍 `rejects ContextBudgetError`） |
| `tests/unit/model-authorization.test.ts`（NET-02、CLM-U01–U17） | 15/15 绿 | **保持绿**（native 白名单不破坏既有断言） |
| `tests/unit/model-context-budget.test.ts` | 1/1 绿 | 保持绿 + 追加预算/截断用例 |
| `tests/unit/model-service.test.ts` | 绿（与邻接文件合计 62/62） | **保持绿**（C5 改 `desktop/main/model-service.ts` 的宿主测试） |
| `tests/unit/model-configuration.test.ts` | 绿（33 例） | **保持绿**；4 个连接测试夹具已加探测守卫：`/api/show` 不计入连接测试的请求记录与调用次数（断言意图不变） |
| `tests/integration/local-chat-defaults.test.ts` | 绿 | **保持绿**；夹具只统计带 `messages` 的对话请求，探测请求不计入（DEFAULT-15/16） |
| `tests/integration/local-review-model.test.ts` | 绿 | **保持绿**；同上（DEFAULT-14 / DEFAULT-27） |
| `tests/integration/review-model-selection.test.ts` | 绿 | **保持绿**；同上（RMS-01/02） |
| `tests/unit/byok-catalog.test.ts` | 绿 | **保持绿**；夹具对 `/api/show` 按非 ollama 回应且不计入 wire 路径断言（B13/B14） |
| `tests/unit/plot-template-library.test.ts` | 绿 | **保持绿**；`docs/prompt-library-expansion/coverage.json` 的 `servicePrompts` 30→31、`combined` 501→502（新增 `chat.system.compact`） |
| `tests/unit/model-defaults.test.ts` / `model-repository.test.ts` / `onboarding-repository.test.ts` | 绿 | **保持绿**（`localModelRecord` 第二参可选） |

## 7. 需求覆盖矩阵

| 需求 | 用例 |
| --- | --- |
| 真实窗口获知与强制执行（G1） | LSM-U20–U29、LSM-U50–U55、LSM-I01–I05、LSM-I13、LSM-E01、E02、E05 |
| 不再误拦、拦截时给精确指引（G2） | LSM-U56–U58、LSM-U96–U99、LSM-U69、LSM-E07 |
| 小窗口提示自适应收缩、整书可持续推进（G3） | LSM-U80–U100、LSM-I11、LSM-I12、LSM-E09 |
| 工具协议可靠降级（G4） | LSM-U70–U76b、LSM-I07–I09 |
| 面板生成与摘要链路窗口保护、绝不静默成功（G5） | LSM-U94–U94c、LSM-U101–U107、LSM-I10、LSM-I11、LSM-E10、E11 |
| 真实 ollama 端到端（G6） | LSM-E01–E14 |
| 安全边界不放松 | LSM-U01–U12、LSM-U45、LSM-U46、LSM-I05、LSM-I06、LSM-E13 |
| 大窗口与预设供应商零变化 | LSM-U50、LSM-U58、LSM-U84、LSM-U102、LSM-B04、LSM-B05、LSM-E14 |

## 8. 台账

`docs/requirements-traceability.json` 新增 621 条目，`tests` 字段列实际存在的用例 ID（单元 `LSM-U01–U107` 含 `U03b/U03c/U05b/U22b/U25b/U30b/U53b/U53c/U60b/U76b/U89b/U91b/U94b/U94c/U96b/U104b`；集成 `LSM-I01–I13`；组件 `LSM-B01–B06`；真实 E2E `LSM-E01–E14`），`evidence` 指向 `docs/621-local-small-model-flow-verification.md` 与 `docs/evidence/621-local-small-model-evidence/`。

## 9. 不做的验证（如实标注）

- 非回环 http 主机（局域网 IP、内网域名、公网明文）的真实 E2E：本机无法提供，由 LSM-U01–U12、LSM-I06 覆盖。
- 导入作品链路（用户范围未包含）：不改、不验证。
- Windows 与安装包验证；浏览器与打包套件未运行。
- 本地模型的**内容质量**、工具调用质量与耗时上限：只验证链路可用与真实回复。
- **W < 16384 的整书流程**：按方案 C6.7 直接可执行拒绝（不做静默降级），本轮只做单元覆盖（LSM-U98/U99），不做真实 E2E。
- 真实 safeStorage 下的 keyless 保存由 LSM-E06 覆盖；服务层脚本用夹具保护实现（标注）。

## 10. 实测证据口径

文档中出现的实测数值（精简系统提示 1109、流程提示 243、`toolMin ≈1538`、14 件核心 ≈4690、names-only 目录 ≤800、97 条目录、活跃集 9008、目录 2043）**必须**在 `docs/evidence/621-local-small-model-evidence/measurements.json` 留档（含测量脚本与命令）；断言一律写成**上界**（≤ N），不写成相等，避免随描述长度浮动而失效。

## 11. 独立审核处置（v1 → v2）

> 补充（实现阶段）：code review 另发现并已修复「探测请求进入既有测试的请求计数」，处置见 §6 新增行；方案 v4 的 4 项阻断与主要中等问题处置见 `docs/621-local-small-model-flow-verification.md` §5。

| # | 级别 | 审核意见 | v2 处置 |
| --- | --- | --- | --- |
| 1 | 阻断 | LSM-U65 期望 `false` 与判据 2 算术矛盾（`expected=22000` 时函数返回 `true`） | 改为 `expected=20000`（`|20000−16384| = 3616 ≤ 4915` → `false`），并在用例里写明算式 |
| 2 | 阻断 | LSM-U89「13 件 6624 ≤ toolBudget」与 v4 公式矛盾（toolBudget=5559/6165）且件数应为 14 | 改为「v4 懒加载后 14 件核心 ≤ toolBudget（实测 ≈4690 ≤ 6165）」；新增 LSM-U89b 固定 16K 档行为 |
| 3 | 阻断 | 「16K → 8571」对应 W=16000，与最小可用窗口 16384 冲突；16384 档未固定 | LSM-U57 逐档钉住 W（32768/16384/16000/8192），并注明后两档仅用于换算、运行期按 LSM-U98 拒绝 |
| 4 | 阻断 | §5 基线证据文件不含 CLM-I08、且无 `baseline-core-summary.json` | 基线重跑并生成含逐名失败清单与计数的 summary；§5 写明排除的两个卡死文件名 |
| A1 | 中 | 文档头版本口径（v3 / 两轮）与正文 v4 不一致 | 头部改为 v4 + 三轮审核 |
| A2 | 中 | §9「8K 按降级模式」与 C6.7 矛盾 | 改为「W < 16384 直接可执行拒绝」 |
| A3 | 中 | §8 台账 ID 与实际不符 | §8 改为列出实际 ID（含 b/c 后缀与合并用例说明） |
| B | 中 | 16 项方案条款无可判定用例（授权出口、超时/上限/TTL、content 数组、不静默回退、W 下限、路由错误码与文案、custom TEXT 探测失败分支、16K 工具去留、归档格式、maxSummaryTokens 与摘要窗口校验、收缩顺序与确定性、推荐窗口标注、大窗口不变、content-improvement/selection-ai、其余保持 HTTP_<status>） | 全部补为 LSM-U27/U28/U29/U30b/U46/U53b/U53c/U60b/U69/U76b/U89b/U91b/U94b/U94c/U96b/U100/U104b 与 LSM-B06、LSM-I13 |
| C | 中 | 安全矩阵缺路径精确性变体、方法限定、端点带 query | 新增 LSM-U03b（路径变体）、LSM-U03c（方法限定）、LSM-U05b（端点带 query） |
| D | 中 | §6 遗漏 `model-service.test.ts` 与 `model-configuration.test.ts` | 已补入（两者现状绿） |
| E | 中 | LSM-U62/U63 未钉 `native`/`window`；实测数字无证据文件 | 用例显式钉 `native=false`；§10 新增证据口径，断言改上界 |
