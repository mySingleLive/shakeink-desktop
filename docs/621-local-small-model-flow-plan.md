# 621 自定义本地小模型（ollama + qwen 小参数）跑通整书创作 —— 调研与技术方案（v4，已按三轮独立审核修订）

需求来源：用户 2026-12-07 指令——「解决无法用自定义配置的 ollama + qwen 小参数开源模型进行小说创作人物的问题」，要求**彻底解决**，并能「使用自定义 ollama + qwen 小参数开源模型完成所有小说创作中的所有流程，能独自完成整部小说的编写」。

输出顺序（按 AGENTS.md）：本文档 → 独立子代理审核 → 用例文档及独立审核 → TDD 实现及子代理 code review → 全量用例 + 真实目标系统验证 → 总结。

独立审核：`docs/621-local-small-model-flow-plan-review.md`（v1「不通过」7 阻断 / 7 中 / 5 低；v2「仍需修订」4 项新阻断；v3 窄范围确认「否」3 项局部规格问题）。本 v4 逐项处置见 §10。

## 0. 用户决策与范围

用户在方向问卷后回复「继续」，按本文档给出的推荐项执行；若后续有不同指示，以后者为准。

| 决策 | 结论 |
| --- | --- |
| 窗口对齐 | **应用自动适配**：识别 ollama 端点后按请求下发 `num_ctx`，用户无需改服务端配置；同时保留截断检测作为安全网 |
| 小窗口提示 | **允许精简档**：压缩系统提示与工具目录、加速摘要；**作者原话与操作回执在预算内逐字保留**，超出预算部分归档并可按 ID 回读 |
| 验证模型 | 只用本机已装的 `qwen2.5:0.5b`（不下载新模型；磁盘仅剩 17 GiB） |
| 流程范围 | 对话创作全流程（灵感 → 整部小说）+ 面板内大纲 / 正文 / 评审生成 |

不在本轮范围（如实标注）：

- **导入作品链路**（`novel-import-*`、`novel-import-budget-policy.ts`）不改、不验证。
- 预设供应商、文生图（IMAGE）、思考档位、目录发现、导入导出、离线启动、无 HTTP 监听——全部不变。
- 本地模型 `modelId` 与 OpenAI 官方仅 `/responses` 型号同名的既有限制（620 §5.5）不改。
- 不承诺小参数模型的**内容质量**（0.5b 的写作与工具调用能力有限，属模型能力边界）。

## 1. 实测证据（本机，2026-12-07）

环境：macOS 27.0.1 arm64，Node 24.18.0，ollama 0.40.21（`/opt/homebrew/bin/ollama serve`），模型 `qwen2.5:0.5b`（GGUF Q4_K_M，`qwen2.context_length=32768`，capabilities `["completion","tools"]`）。

| # | 实测 | 结果 |
| --- | --- | --- |
| E1 | 运行中 runner 参数 | `llama-server ... -c 4096 --context-shift`；`/api/ps` 报 `context_length: 4096` |
| E2 | `/v1/chat/completions` 送 500 / 1500 / 3000 / 6000 / 12000 / 24000 字中文 | prompt_tokens = 432 / 1232 / 2432 / **2050 / 2050 / 2050**（超窗后恒定，**不报错**） |
| E3 | 截断保留位置 | 结尾暗号存活；开头暗号丢失；长 system 段指令完全失效 |
| E4 | `/v1/chat/completions` 传 `options.num_ctx` / 顶层 `num_ctx` | **无效**（仍 2050） |
| E5 | 原生 `/api/chat` 传 `options.num_ctx` | **生效**（4096/8192/16384/32768 → 保留 2050/4098/8194/16386） |
| **E6** | **原生路径截断悬崖（决定预算换算）** | `num_ctx=8192`：输入 6000/9000/9800 字 → 保留 4832/7232/**7872**（完整）；10200/11000/16000 字 → **一律 4098 = num_ctx/2**，HTTP 200、`done_reason=stop`、无错误。即 **prompt_tokens > num_ctx 时静默只保留窗口一半（结尾）** |
| E7 | `num_ctx` 超过模型上限（65536 > 32768） | HTTP 200 正常返回，不报错（但 KV 缓存内存随之增长） |
| E8 | 原生 `/api/chat` 收到 OpenAI 风格 `tool_calls[].function.arguments`（字符串） | **HTTP 400** `Value looks like object, but can not find closing } symbol` |
| E9 | 原生 `format` 传 JSON Schema / 未知字段 `tool_choice` | 前者 200 且输出符合 schema；后者被忽略（200） |
| E10 | 原生流式 tool_calls | 单个增量内给出 `{id, function:{index,name,arguments:对象}}`；末行 `done:true` 带 `prompt_eval_count/eval_count` |
| E11 | 原生多轮 tool 回放 | `role:"tool"` 带 `tool_call_id` / 带 `tool_name` / 裸 `content` **三种均 200**，模型正确使用工具结果 |
| E12 | 原生错误体 | `404 {"error":"model not found"}` |
| E13 | 应用首轮提示**真实**体量（`num_ctx=32768`） | 系统提示 **9966** token；+13 个核心工具 **17162** token（工具 ≈ 7196） |
| E14 | 应用自身估算（`estimateTokens`：CJK 1/字、其余 ÷4） | `chat.system` 10593 + 剧情流程 2493 = **13086**；13 核心工具 **9008**；全量 97 工具 **32654**；首轮合计 ≈ **24.5K**，比真实高约 31% |
| E15 | 预算口径（复算） | `effectiveBudget(16000) = 12000`（`reserveOutput=4000`）；`toolBudget@16K = floor(16000×0.4) = 6400`；首轮估算 24.5K > 12000 → `CONTEXT_SAFETY_BUDGET`（用户截图） |
| E16 | 分词比值 | 中文散文 ≈ **0.81–0.86** token/字；ASCII ≈ **0.154**（估算分别取 1.0 与 0.25，即估算/真实 ≈ 1.31 与 1.62） |
| E17 | 主进程错误脱敏 | `ModelService.start` 对非 2xx **先 `body.cancel()` 再**整段替换为 `模型接口请求失败（HTTP 400）` → `isUnsupportedTools` 永不命中；既有集成用例 **CLM-I08 当前即为红**（Node 24 实跑：9 例 8 过 1 挂） |

## 2. 根因

1. **窗口失配 + 静默截断（最致命）**：应用默认把自定义文本模型当 16000 窗口（`desktop/service/models.ts:52`），ollama 实际 4096 且超长静默截断、只保留结尾。模型实际只看到最后约 2050 token，**系统提示与工具目录整段丢失**——「把上限填成 64K」只会让应用放行、然后静默产出垃圾。
2. **预检按虚高估算 fail-closed**：估算比真实高约 31%，首轮无校准数据；16K 窗口下首轮必然被拦（用户截图）。
3. **OpenAI 兼容端点无法按请求放大窗口**（E4），只有原生 `/api/chat` 支持（E5）。
4. **原生路径同样有静默悬崖**（E6）：即便下发了 `num_ctx`，一旦真实 prompt 超过它，ollama 只保留一半且**不报错**。因此预算换算必须保证「真实 prompt + 输出 ≤ num_ctx」，并配后置检测。
5. **面板生成与摘要链路没有窗口保护**：`generateText / generateJSON / streamGeneration` 与 `context-compression.ts:241` 的摘要 `streamText` 均无预算校验与截断检测。
6. **工具协议降级失效**（E17）。
7. **长流程必然爆**：保护段上限 `contextWindow × 4` 字节（`route.ts:263`）；核心工具集 9008 估算已超 16K 窗口的 `toolBudget=6400`；摘要 `DIGEST_CHUNK_TOKENS=20000` 固定值 > 小窗口 `safetyBudget` → 压缩路径直接 `unchanged()` 抛 `ContextBudgetError`。

## 3. 目标与非目标

### 3.1 目标

- G1 自定义文本模型的**真实可用窗口**被正确获知并强制执行；不再出现「应用放行但模型被截断」。
- G2 不再因估算虚高误拦；确需拦截时给出**精确、可执行**的修复指引（含实测数值）。
- G3 小窗口下提示体量自适应收缩，整书流程可持续推进（含摘要/压缩链路可用）。
- G4 不支持原生 tools 的模型可靠降级到文本协议（以既有红灯 CLM-I08 转绿为验收）。
- G5 面板生成与摘要链路有窗口保护与截断检测，**绝不把截断产物当成功落库**。
- G6 真实 ollama（`qwen2.5:0.5b`）端到端验证：对话主流程 + 面板生成/评审。

### 3.2 非目标

不改导入作品链路；不改预设供应商 / IMAGE；不新增任何 HTTP 监听；不下载新模型；不承诺小参数模型的内容质量。
## 4. 组件设计

### C1 本地端点能力探测（新增 `src/lib/ai/local-runtime.ts`）

- `nativeBase(endpoint)`：去掉末尾 `/v1`（含 `/v1/`）；无路径时取 origin。
- `probeLocalRuntime({ endpoint, modelId, fetch, signal })` → `{ kind: "ollama" | "unknown"; modelContextLength?: number }`
  - `POST {nativeBase}/api/show`，body `{"model": modelId}`，5 秒超时，响应体上限 256 KB。
  - 判定 ollama：HTTP 200 且 JSON 含 `model_info`（对象）或 `capabilities`（数组）或 `template`（字符串）。
  - `modelContextLength`：遍历 `model_info` 取 key 以 `.context_length` 结尾的最大正整数。
- **必须走已授权出口**：探测使用 `bindModelFetch(snapshot, …)` 包装后的 fetch（→ `localModelFetch` → 主进程网关）。
- 缓存：`Map<endpoint|modelId, {value, at}>`，成功 TTL 10 分钟，失败 TTL 60 秒；同 key 在飞探测去重。探测失败期间行为与今天完全一致。
- 只对 `isCustomTextModel(model)` 发起；预设供应商与 IMAGE 永不探测。

**网关授权（v3 收紧，与传输层挂载条件一致）**：`desktop/core/model-authorization.ts` 的 `requestUrl` 增加 `allowNativePaths` 分支，**同时满足**才放行：

1. `isCustomTextModel(model)`；
2. 请求 URL 与端点**同源**；
3. `nativeBase(endpoint)` 等于 **origin 根**（端点路径为空或恰为 `/v1`）——否则拒绝（堵住 `https://host/tenant-A/v1` → `https://host/api/chat` 的跨租户路径逃逸）；
4. pathname **精确等于** `/api/show`、`/api/chat`、`/api/ps` 之一；
5. 无 search / hash / userinfo，且保留既有 `%(?:2f|5c|00)` 与反斜杠路径卫生检查。

其余一律 `ENDPOINT_NOT_AUTHORIZED`。撤销（每次发送前 `current(lease)`）、307/308 逐跳重校验、`redirect:"manual"` 全部不动。凭据头规则不变。

### C2 ollama 原生传输适配（新增 `src/lib/ai/ollama-transport.ts`）

**挂载条件（v3 新增）**：仅当 C1 探测为 ollama **且端点位于 origin 根**时挂载；子路径端点即使探测到 ollama 也不挂载（否则改写后的 URL 不会命中白名单，只会产生难懂的授权错误）。

`createOllamaTransport({ endpoint, contextWindow, fetch })` 返回 `typeof fetch`：

- 只拦截「同源 + `POST` + pathname 以 `/chat/completions` 结尾」，改写为 `POST {nativeBase}/api/chat`；其它请求原样透传。
- **请求体映射（OpenAI → ollama）**：
  - `model` 原样保留（主进程 `ModelService.start` 校验 `payload.model === model.modelId`）。
  - `messages`：assistant 的 `tool_calls[].function.arguments` 若为字符串 → `JSON.parse` 成对象（失败置 `{}`）（E8）；`role:"tool"` **原样保留**（E11 三种形态均可用）；`content` 为数组时拼接文本块。
  - `tools` 原样（E10 证实原生接受 OpenAI function 定义）。
  - `stream` 原样。
  - `options`：`num_ctx = contextWindow`（**核心**）；`num_predict = max_tokens ?? max_completion_tokens`；`temperature / top_p / stop` 存在才映射。
  - `format`：`response_format.type === "json_schema"` → `format = response_format.json_schema.schema`（E9）；`"json_object"` → `"json"`。
  - 丢弃 OpenAI 专有字段（`stream_options / parallel_tool_calls / tool_choice / reasoning_effort / store / user / logprobs / *_penalty`）。
- **响应映射（ollama → OpenAI）**：
  - 非流式：构造 `chat.completion`；`arguments` 对象 → `JSON.stringify`；`id` 缺失补 `call_<n>`；`finish_reason` 由 `done_reason` 与「整条响应是否含 tool_calls」共同决定（**原型实测：ollama 的 tool_calls 可能出现在非末块，不能只看末块**）；`usage` 由 `prompt_eval_count / eval_count` 换算。
  - 流式：NDJSON → SSE（每行一个 `data: {...}`，末行 `data: [DONE]`）；delta 内 `content` / `tool_calls`（arguments 字符串化、带递增 `index`）；done 行补 `finish_reason`（同样按整条流是否出现过 tool_calls 判定）与 `usage`。
  - 错误：非 2xx 原样返回（保留状态码；主进程仍脱敏）。
- 适配异常直接抛出，**不静默回退**到 OpenAI 路径。

**原型已验证（真实 AI SDK v7 + 真实 ollama，本机 2026-12-07）**：非流式（文本 + `usage.inputTokens/outputTokens` + `finishReason=stop`）、流式（text-delta + usage + finish）、工具全链路（`tool-input-start/delta/end → tool-call → tool-result`）均正确解析。

### C3 有效窗口与预算换算（v3：恒定安全系数 + 双条件）

- `desktop/service/models.ts`：`localModelRecord(model, runtime?)` → `contextWindow = runtime?.contextWindow ?? (model.contextWindow || officialHostedContextWindow(model) || 16_000)`（**无 runtime 时行为完全不变**，CC02/CC04 不回归）。
- `resolveLocalRuntime(model)` → `{ kind, native, contextWindow: W, modelContextLength? }`：custom TEXT 且探测为 ollama 时
  `declared = model.contextWindow || 0`；`max = modelContextLength || 32768`；
  `W = max(2048, declared > 0 ? min(declared, max) : min(max, 32768))`；`num_ctx = W`（钳到模型上限，E7）。
  `native = (kind === "ollama" && 端点在 origin 根)`。探测失败或非 ollama → `W = declared || 16000`、`native = false`（现状）。
- **本地模型预算规则（双条件；非本地模型行为完全不变）**：
  1. 保持现有条件 `ceil(estimate × calibration) ≤ effectiveBudget(W)`；
  2. **新增硬条件** `estimate ≤ floor(effectiveBudget(W) / S)`，其中 `S = max(1.4, calibration × 1.15)`。
  - `S` **恒定 ≥ 1.4**：校准只在「实际 > 估算」时收紧，**不会因为 calibration < 1 而放宽**（v2 的 `max(1, …)` 在常态 calibration≈0.76 时退化为 1.0，是逻辑倒置，已废止）。
  - 数值：32K → `floor(24576/1.4) = 17554`；16K → `floor(12000/1.4) = 8571`；8K → `floor(6144/1.4) = 4388`。
  - **保证**：只要「真实/估算 ≤ 1.4」，就有 真实 ≤ effectiveBudget(W) < W = num_ctx，**不会落入 E6 半窗悬崖**。
- `assertPromptFits` 的**返回值仍是原始估算**（CC05 的 `promptEstimate > 16000` 与校准分母语义依赖这一点，必须保持）。
- 观测比值仅从**未截断**的响应更新（见 C4），避免用截断值污染校准。
- `ResolvedModel` 增加 `runtime?: LocalRuntime`（C4/C6/C7 从这里读 `local` / `native` / `W`，**不**从 `modelRecord.provider` 猜）。

### C4 截断检测（v4：判据 1 阈值 0.5 + 判据 2 窗口锚定）

```
detectPromptTruncation({ estimate, calibration, actual, window, local, native }):
  if (!local || !actual || estimate < 1024) return false
  const expected = estimate * calibration
  if (actual < expected * 0.5) return true                    // 判据 1：实际远小于预期（阈值 0.5）
  if (native && window > 0) {
    const half = window / 2
    if (actual >= half * 0.9 && actual <= half * 1.1 && Math.abs(expected - half) > window * 0.15) return true
  }                                                            // 判据 2：ollama 半窗悬崖签名
  return false
```

- **仅对本地（custom TEXT）模型启用**，避免云端 `input_tokens` 口径差异误报终止。
- 判据 1 阈值取 **0.5**（不是 0.8）：内容混合突变时（上一轮 CJK、本轮 ASCII/工具 JSON）实测比值可落到 0.8 附近，0.8 会误报终止；半窗悬崖由判据 2 精确兜底。
- 判据 2 **只对 `native`**（我们下发 `num_ctx` 的 ollama 原生路径）启用。v2 的判据 2（要求 `expected > window × 0.6`）在新预算下**数学上恒不可达**（已由复审证明：`(W−reserve)/1.4 ≤ 0.6W` 恒成立），故改为窗口锚定的悬崖签名。
- 命中处置：
  - 对话路由首步 `onStepEnd`（`route.ts:311-315`）：**不写** `lastFirstStepInputTokens / lastPromptEstimate`，以 `ContentError("MODEL_CONTEXT_TRUNCATED", …)` 终止本轮；文案给出实测数值与两条修复路径。
  - `generate.ts` 三条链路与 `context-compression.ts` 摘要调用：命中即抛错，**不落库、不当成功**。

### C5 工具协议降级修复（v3：验收补强）

- 新增纯模块 `src/lib/ai/tools-unsupported.ts`（无依赖），导出 `matchesUnsupportedTools(text)`，**宽度不低于现有 worker 正则**（`/tool|function[_ -]?call/i` + `/not support|unsupported|not available|not allowed|invalid parameter|不支持/i`），**主进程与 worker 共用同一实现**。
- `desktop/main/model-service.ts`：脱敏时**先读取错误体前 4 KB 再 `body.cancel()`**，命中则返回固定 `code: "TOOLS_UNSUPPORTED"` 与固定文案；**绝不回显原文**。其余保持 `HTTP_<status>`。
- `src/lib/ai/tool-compatible-model.ts`：`isUnsupportedTools` 增加识别 **`error.data.error.code === "TOOLS_UNSUPPORTED"`**（AI SDK 的 `APICallError` 无顶层 `code`）与 `responseBody` 文本。
- **验收**：既有红灯 **CLM-I08** 转绿；另需覆盖 422 / 404 变体；**误报防护**：E8 的原生 400（`Value looks like object…`）必须**不**被判为 tools-unsupported（写成用例固化）；仅当同时命中「能力缺失动词」时判定。

### C6 小窗口精简档（v4：固定分配顺序 + 懒加载名称目录 + 小说上下文预算化 + 最小窗口）

触发条件：`W < 49152`。

1. **系统提示**：新增模板键 `chat.system.compact`（`prisma/seed-templates.ts` + `src/lib/prompts/chat-system.ts` 导出 `CHAT_SYSTEM_COMPACT_CURRENT`，测试校验两者一致）。目标 **≤ 2200** 估算 token。必须保留：身份、硬性纪律（回执为准 / 不得谎称已保存 / 只做本轮要求 / 破坏性操作先确认 / 作者认可边界 / FINAL 保护）、工具按需加载、关键流程入口（世界线 → 叙事线 → 卷章大纲 → 正文抽卡）、引用语法与场景纪律简版。
2. **剧情流程提示**：新增 `STORY_WORKFLOW_COMPACT_PROMPT`（**≤ 500** 估算 token）；完整版仅在 `taskMode` 或 `W ≥ 49152` 时注入。
3. **工具目录（v3 重排 + 懒加载）**：
   - **预算分配固定顺序（v4 修 B1：消除循环定义）**：① `systemTokens` = 实测精简系统提示 + 流程提示估算；② `messagesReserve = 2500`（含工具结果与目录返回，v4 修 B2）；③ `remaining = safeInputBudget − systemTokens − messagesReserve`；④ `toolMin` = 实测最小流程工具集（`askUserQuestion + listCreationTools + loadCreationTools + getStoryWorkflow + getNovelPlanning + getNarrativeChapter`，实测 ≈ 1568）；⑤ `toolBudget = max(toolMin, min(16000, floor(remaining × 0.45)))`（**下限取实测 `toolMin` 而非固定 2000，避免越过剩余额**）；⑥ `novelBudget = remaining − toolBudget`（见第 6 条）。若 `remaining < toolMin` → 窗口过小，按第 7 条拒绝。
   - **懒加载名称目录（v4 修 B2）**：精简档下 `loadCreationTools` 的描述**不再内嵌 97 条目录**；新增只读工具 `listCreationTools` **只返回工具名清单**（实测 names-only ≈ 413 token；带 16 字描述为 2043 token，会超出 `messagesReserve` 并在 32K 档触发 `CONTEXT_SAFETY_BUDGET`）；需要用途时再调 `describeCreationTools({ names })`。大窗口行为不变。
   - **instruction 文案同步（v4 修 B4）**：`compact-tools.ts` 的 `instruction()` 现有文案「完整目录在 loadCreationTools 的说明中」在懒加载后变为假话，必须改写为指向 `listCreationTools`。
   - **core 优先级（按实测成本重排）**：`askUserQuestion → listCreationTools → loadCreationTools → getStoryWorkflow → getNovelPlanning → getNarrativeChapter → updateStoryWorkflow → getStoryArtifact → proposeNovelPlanning → applyNovelPlanningProposal → completeStoryTask → requestStoryApproval → reviewStoryCheckpoint → proposePlan`。实测 `getNarrativeChapter` 仅 141 token，必须前置以保住叙事线/卷章入口。
   - **可测断言**：`estimateToolTokens(activeSet()) ≤ toolBudget`。
4. **保护段预算化（v3 补机制）**：
   - `loadContextProtection` 返回 `{ entries, archived }`，预算**统一用 `estimateTokens`** = `floor(safeInputBudget × 0.25)`；**归档引用条目与回读内容都计入预算**。
   - 超出部分保留最新、归档更早；归档以「ID + 前 60 字」引用注入。
   - 新增只读工具 `getConversationEvidence({ ids })`：闭包绑定 `userId + conversationId`；**在工具内用同一预算与同一算法重算归档集合**，只允许读取该集合内的 ID（无需持久化索引）；单次 ≤ 20 条、每条 ≤ 4000 字。数据库原文一字不改。
5. **摘要/压缩链路**：`chunkCap = max(2000, min(DIGEST_CHUNK_TOKENS, floor(safetyBudget × 0.5 / k)))`；摘要 `streamText` 接入安全预算校验与 C4 检测；`maxSummaryTokens` 对本地模型改由 `safeInputBudget` 派生；`planSplit` 签名增加 `minRecent` 参数（唯一调用点 `context-compression.ts:212`），小窗口传 2（**显式声明为对既有「至少 4 条原文」保证的小窗口放宽**）。
6. **对话路径小说上下文预算化（v3 新增，阻断 N3）**：
   - 现状问题：`chat.ts:68` 注入**全量** `buildNovelContext`（主题 + 场景 + 世界 + 设定 + 角色 + 爽点），`buildTaskNovelContext` 在无目标命中时回退全量；32K 下留给「小说上下文 + 对话」的余量仅约 6913、16K 仅约 1789 估算 token，成熟作品中段必然被拦。
   - `novelBudget` 由 C6.3 的**固定分配顺序**得出（`remaining − toolBudget`），不再与 toolBudget 互为定义；
   - 全量上下文 ≤ `novelBudget` → **原样注入（新书起步与大窗口零变化）**；
   - 否则用新增纯函数 `fitChatNovelContext(context, novelBudget)` 确定性收缩：保留【主题】全文 → 相关场景 → 角色（本轮目标相关 + 主角优先，长字段截断）→ 相关设定/世界 → 其余**只列名称清单 + 省略标记**（不丢名称）。
   - 仍超限 → `ContextBudgetError`，文案给出实测数值与「提高窗口 / 缩小本轮任务」指引。
7. **最小可用窗口与降级档（v4 修 B3）**：
   - `W < 16384` → **不做静默降级**：对话轮次直接以可执行文案拒绝（「本地模型窗口过小（当前 X），整书创作至少需要 16384；请在模型高级配置提高上下文上限，或提高本地服务窗口（如 ollama 的 `OLLAMA_CONTEXT_LENGTH` / Modelfile `num_ctx`）」）。实测 8K 剩余额仅 188 < 最小工具集 736，结构上不可能。
   - `16384 ≤ W < 32768` → 降级档：`fitChatNovelContext` 允许**丢弃名称清单**（只保留主题全文 + 本轮相关实体），仍超限即报错。
   - `W ≥ 32768` → 推荐档（保留名称清单）。
   - 对话框与文档明确标注**推荐 ≥ 32768**。

### C7 面板生成链路保护（v3 修正矛盾）

- `src/lib/ai/generate.ts`：新增 `assertOneShotPromptFits(prompt, W, runtime)`，本地模型用安全预算，超限抛 `ContentError("MODEL_CONTEXT_OVERFLOW", …)`；三条链路均接入。
- **流式落点**：`src/lib/services/chapter.ts` 的 `consumeChapterGeneration`（按 `finishReason` 决定保留片段）——超限/截断置 `finishReason = "error"`，**不提交候选**；`content-improvement.ts`、`selection-ai.ts` 同样接入。
- **章节上下文收缩**（纯函数 `fitNovelSections(sections, budgetTokens)`）：收缩顺序 **`foreshadows → characters → settings`**；**`previousSummary`（前一章结尾原文）不截断**（消除 v2 自相矛盾）；章纲与叙事约束同样不截断；收缩后仍超限 → 明确抛错。
- **同步口径**：`src/lib/services/story-material-review.ts:57` 现用 `effectiveBudget` 打包素材，需同步为本地安全预算（否则新硬校验会让评审路径从「能跑」变成抛错）。

### C8 模型对话框

- 「高级配置 → 上下文上限」说明改为：本地模型会按声明窗口下发 `num_ctx`；未配置时按模型真实上限（≤ 32K）。**必须替换现有文案**（与本方案冲突）。
- 「测试连接」对 custom TEXT 增加探测，成功结果展示：是否本地 ollama、模型最大上下文、实际下发窗口（复用现有成功弹窗，**不新增调试条**）。
- 「测试连接」按钮仅在 `!useExisting` 渲染；**本轮不扩展按钮可见性**。
## 5. 影响文件

| 文件 | 改动 |
| --- | --- |
| `desktop/core/model-authorization.ts` | native 路径白名单（custom TEXT + 同源 + origin 根 + 三个精确路径 + 路径卫生） |
| `desktop/main/model-service.ts` | 先读后取消；`TOOLS_UNSUPPORTED` 特征码 |
| `src/lib/ai/tools-unsupported.ts`（新） | 主/worker 共享匹配 |
| `desktop/service/models.ts` | `localModelRecord(model, runtime?)`；`resolveLocalRuntime` |
| `src/lib/ai/local-runtime.ts`（新） | 探测与缓存 |
| `src/lib/ai/ollama-transport.ts`（新） | 原生传输适配（仅 origin 根端点挂载） |
| `src/lib/ai/provider.ts` | 挂载传输层；`ResolvedModel.runtime` |
| `src/lib/ai/context-budget.ts` | 安全预算双条件、`detectPromptTruncation`、`maxSummaryTokens` 本地派生、`planSplit(minRecent)` |
| `src/lib/ai/prompt-budget.ts` | 本地双条件校验（返回值保持原始估算） |
| `src/lib/ai/context-protection.ts` | 保护段预算化（token 计量）+ 归档引用 |
| `src/lib/ai/context-compression.ts` | chunkCap 按窗口缩放、摘要调用安全预算与截断检测、`planSplit` 传参 |
| `src/lib/ai/compact-tools.ts` | core 优先级重排、懒加载目录、预算断言 |
| `src/lib/ai/chat.ts` | 精简档系统提示与流程提示 |
| `src/lib/ai/context.ts` | `fitChatNovelContext` / `fitNovelSections` |
| `src/lib/ai/generate.ts` | 一次性生成安全预算校验 + 截断检测 |
| `src/lib/services/chapter.ts` / `content-improvement.ts` / `selection-ai.ts` | 流式落点 |
| `src/lib/services/story-material-review.ts` | 素材打包预算口径同步为本地安全预算 |
| `src/lib/ai/tools.ts` | 新增 `getConversationEvidence`、`listCreationTools`（会话范围限定） |
| `desktop/handlers/chat/route.ts` | 有效窗口、精简档、截断检测终止、toolBudget 反推、小说上下文预算化 |
| `prisma/seed-templates.ts`、`src/lib/prompts/chat-system.ts`、`src/lib/prompts/story-workflow.ts` | 精简模板与常量 |
| `src/components/desktop/ModelConfigurationDialog.tsx` | 文案更新 + 测试连接展示 |
| `tests/unit/conversation-chat-lifecycle.test.ts` | 手写模块 mock 需补新导出与 `{entries, archived}` 返回形态 |
| `docs/requirements-traceability.json` | 新增 621 条目 |

## 6. 分阶段实施

- **阶段 A（解除阻断）**：C1 探测、C2 原生传输、C3 有效窗口与安全预算、C4 截断检测、C5 工具降级（以 CLM-I08 转绿为验收）。
- **阶段 B（小窗口精简档）**：C6 全部（含压缩链路与小说上下文预算化）。
- **阶段 C（面板链路 + 对话框）**：C7 + C8。
- **阶段 D（验证）**：全量用例 + 真实 ollama 端到端。

## 7. 测试策略

- **单元**：网关 native 路径授权矩阵（custom TEXT/预设/IMAGE × origin 根/子路径端点 × 三个白名单路径/其它路径 × query/hash/userinfo/编码逃逸）；原生传输请求与响应映射（流式/非流式、tools、usage、错误、arguments 双向转换、多轮 tool 回放、**finish_reason 按整条流判定**）；安全预算双条件与 `S` 恒定 ≥1.4；`detectPromptTruncation` 双判据（含半窗签名与误报边界）；校准保护（截断值不写校准）；保护段预算与归档 + `getConversationEvidence` 范围边界与重算一致性；工具 core 裁剪、懒加载目录与「活跃集 ≤ toolBudget」断言；`fitChatNovelContext` / `fitNovelSections` 收缩确定性；一次性生成安全预算；`TOOLS_UNSUPPORTED` 共享匹配、`data.error.code` 识别与**误报防护**（E8 的 400 不得判定）。
- **集成**：真实 AI SDK + 适配层 + 本机受控 HTTP 端点（假 ollama，标注为测试仪器）；真实 `ModelRepository` + `ModelGateway` + `ModelService` 链路；**CLM-I08 转绿**。
- **真实 E2E**（真实构建 + 隔离数据根 + 真实 ollama `qwen2.5:0.5b`）：
  1. 配置自定义文本模型（http、Key 留空、声明窗口）→ 测试连接报告本地能力与下发窗口；
  2. **新书起步**：发送用户原始需求（截图那条消息）→ 不再被 `CONTEXT_SAFETY_BUDGET` 拦，模型真实收到完整提示（用标注为本机观测代理的转发端点记录 `num_ctx` 与 `prompt_eval_count`，并断言未落入半窗悬崖）；
  3. **已有全书的中段对话**（v3 新增，覆盖阻断 N3）：在隔离测试库预置一部含多角色/多设定/多章的作品 → 发起一次中段创作请求 → 断言小说上下文按预算收缩后本轮成功，且未静默截断；
  4. 面板内章节生成与评审各一次真实调用；
  5. 关闭重开后再发一次。
- **全量**：`node --import tsx --test tests/unit/*.test.ts tests/integration/*.test.ts`（排除本环境已知卡死文件并单独记录），与改动前基线逐名比对；**基线含 CLM-I08 红**。

## 8. 风险与回退

| 风险 | 处置 |
| --- | --- |
| 原生传输是新代码路径 | 仅「探测为 ollama 且端点在 origin 根」的 custom TEXT 挂载；探测失败走原路径；适配异常直接抛错不静默回退 |
| 网关授权放宽 | custom TEXT + 同源 + origin 根 + 三个精确路径 + 无 query/hash/userinfo + 路径卫生；跨源仍拒；子路径端点不开放 native |
| E6 半窗悬崖 | 安全系数恒定 ≥1.4 保证真实 ≤ effectiveBudget < num_ctx；C4 判据 2 窗口锚定兜底 |
| 估算失真 | 估算比真实高约 31%，安全系数是额外余量；校准只在实际 > 估算时收紧 |
| `num_ctx` 内存 | 钳到模型上限；用户可在高级配置调低；文档标注 KV 缓存随窗口增长 |
| 精简提示降低能力 | 仅 `W < 49152` 触发；完整模板与常量不变；大窗口行为零变化 |
| 小说上下文收缩 | 仅超预算时发生；保留主题全文与相关实体，其余只列名称清单（不丢名称）；仍超限则明确报错 |
| 保护段归档 | 原文一字不改、归档可按 ID 回读（会话范围限定 + 重算一致性）；仅超出预算时发生 |
| `MIN_RECENT_MESSAGES` 4→2 | 显式声明为小窗口既有保证放宽；`planSplit` 签名同步；同步文档与用例 |
| 章节上下文收缩 | 确定性、可测；章纲/衔接段/叙事约束不截断；仍超限则明确报错 |
| 0.5b 模型能力 | 只承诺链路与流程可跑通；内容质量与长流程稳定性如实标注 |

## 9. 提请确认的点（v4）

1. 预算分配**固定顺序**（system → messagesReserve → toolBudget（`toolMin` 下限）→ novelBudget）是否接受。
2. 精简档**懒加载名称目录**（`listCreationTools` 只返回名称 + `describeCreationTools` 按需取描述）是否接受——仅小窗口生效。
3. **最小可用窗口 16384、推荐 32768**；低于 16384 直接可执行拒绝（不做静默降级），是否接受。
4. 16K 降级档允许**丢弃名称清单**，是否接受。

## 10. 独立审核处置

### 10.1 v1 → v2（7 项阻断 + 7 中 + 5 低）

| # | 级别 | 审核意见 | 处置 |
| --- | --- | --- | --- |
| 1 | 阻断 | 未纳入「提示只保留一半」悬崖；C4 阈值落在边界 | 补 E6 实测；C3 安全预算；C4 双判据 |
| 2 | 阻断 | C5 读不到 `code`（在 `data.error.code`） | 已改；CLM-I08 定为验收 |
| 3 | 阻断 | 主进程正则比 worker 窄 | 新增共享模块 `tools-unsupported.ts` |
| 4 | 阻断 | 「描述截断至 200」方向相反 | 改短目录 + core 裁剪 + 预算断言 |
| 5 | 阻断 | 摘要/压缩链路未纳入 | C6.5 纳入；chunkCap 缩放 |
| 6 | 阻断 | native 白名单绕过跨前缀隔离 | 增加「端点必须在 origin 根」+ 路径卫生 |
| 7 | 阻断 | 保护段单位未定义；回读工具缺范围 | token 计量 + 会话范围限定 |
| 8–14 | 中 | 云端误报 / 流式落点 / core 优先级 / 测试连接按钮 / 数值口径 / 多轮 tool / 基线红 | 逐项处置（见 v2 §10） |
| 15–19 | 低 | 归档计入预算 / MIN_RECENT 声明 / 授权出口 / 内存 / 阶段划分 | 逐项处置 |

### 10.2 v2 → v3（复审：4 项新阻断 + 若干修正）

| # | 级别 | 复审意见 | v3 处置 |
| --- | --- | --- | --- |
| N1 | 阻断 | `promptSafetyFactor = max(1, calibration×1.15)` 在常态 calibration≈0.76 时退化为 1.0，安全余量消失；校准过期时 32K 可达真实 34406 > 32768 | 改为**恒定下限** `S = max(1.4, calibration × 1.15)`，并明确「校准只在实际 > 估算时收紧」 |
| N2 | 阻断 | C4 判据 2 在新预算下数学上恒不可达（`(W−reserve)/1.4 ≤ 0.6W` 恒成立） | 改为**窗口锚定的半窗悬崖签名**（`actual ∈ [0.45W, 0.55W]` 且 `expected` 偏离半窗 > 0.15W），且仅对 `native` 启用 |
| N3 | 阻断 | 小说上下文未纳入预算：32K 仅剩 ≈6913、16K 仅剩 ≈1789，成熟作品中段必被拦；E2E 只覆盖新书起步 | C6.6 新增 `fitChatNovelContext` 预算化收缩；工具预算改为由实测系统提示**反推**；E2E 增加「已有全书的中段对话」场景 |
| N4 | 回归 | 遗漏 `story-material-review.ts:57` 的预算口径；`tests/unit/conversation-chat-lifecycle.test.ts:66-70` 的手写模块 mock 会因新导出崩；`maxSummaryTokens` 仍由 `effectiveBudget` 派生；`planSplit` 需改签名；`calibrationFactor` 语义澄清 | 全部纳入影响文件与 C6.5/C7；`planSplit(minRecent)`；语义在 C3 写明 |
| N5 | 矛盾 | C7 收缩顺序列了 `previousSummary` 又要求不截断 | 收缩顺序改为 `foreshadows → characters → settings`；`previousSummary` 与章纲、叙事约束**不截断**，仍超限则抛错 |
| N6 | 规格缺口 | `local` 判定来源未定义 | `ResolvedModel.runtime?: LocalRuntime` 承载 `kind/native/W`，各链路从 runtime 读，不猜 provider |
| N7 | 兼容 | CC05 依赖 `assertPromptFits` 返回原始估算 | C3 明确「返回值保持原始估算」 |
| — | 修正 | 16K 下工具优先级应把 `getNarrativeChapter`（141 token）前移 | core 优先级已按实测成本重排；并新增懒加载目录把初始工具集压到最小 |
| — | 修正 | C5 验收需补 422/404 变体与误报防护（E8 的 400 不得判定） | 已写入 C5 与测试策略 |

### 10.3 v3 → v4（窄范围确认：3 项局部规格问题）

| # | 级别 | 复审意见 | v4 处置 |
| --- | --- | --- | --- |
| B1 | 阻断 | C6.3 与 C6.6 的预算公式互为定义（代入后 `toolBudget ≡ toolTokens` 恒等，无不动点）；clamp 下限 2000 可越过剩余额 | 改为**固定分配顺序**：systemTokens → messagesReserve → remaining → toolBudget（下限取实测 `toolMin`）→ novelBudget；消除循环定义 |
| B2 | 阻断 | 懒加载目录的返回值（实测 2043 token）未进预算，超过 `messagesReserve = 1500`，32K 档列出目录后的下一步即被拦（2700+4721+8633+2043 = 18097 > 17554） | `listCreationTools` **只返回名称**（实测 413 token），描述按需经 `describeCreationTools` 取；`messagesReserve` 提到 2500 |
| B3 | 阻断 | 16K 降级模式未定义且与「不丢名称」冲突；8K 剩余仅 188 < 最小工具集 736，结构上不可能 | 新增 C6.7：**最小可用 W = 16384**（低于则可执行拒绝，不静默降级）；16K 降级档允许丢弃名称清单；推荐 ≥ 32768 |
| B4 | 低 | `compact-tools.ts` 的 instruction 文案「完整目录在 loadCreationTools 的说明中」变为假话 | 随 C6.3 一并改写文案（该文件已在影响表内） |
| — | 修正 | 判据 1 的 0.8 与「r ≤ 1.4」假设不自洽（内容混合突变时会误报） | 判据 1 阈值降到 **0.5**；半窗悬崖由判据 2 精确兜底 |
