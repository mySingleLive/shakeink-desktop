# 621 自定义本地小模型跑通整书创作 —— 验证记录

日期：2026-12-07。方案 `docs/621-local-small-model-flow-plan.md`（v4，三轮独立审核）；用例 `docs/621-local-small-model-flow-test-cases.md`（v2，一轮独立审核）；实现后另做一轮独立 code review。

## 0. 结论

- **用户截图那条首轮请求不再被拦**：无作品、32K 窗口下首轮估算 **2738** token ≤ 安全预算 **17554**（改动前为 24.5K > 12K → `CONTEXT_SAFETY_BUDGET`）。
- **ollama 的真实窗口被获知并按请求强制执行**：探测识别为 ollama 后走原生 `/api/chat` 并下发 `options.num_ctx`（实测 32768 / 8192），不再出现「应用放行但模型只看到最后 2050 token」。
- **工具协议降级修复**：既有红灯 `CLM-I08` 转绿。
- 小窗口精简档、面板生成与摘要链路的窗口保护、对话框文案与连接测试探测均已实现。
- **弱模型驱动能力（E2E 迭代新增，见 §8）**：新增自动化 E2E（真实数据库 + 真实 ollama + 真实对话路由），`qwen2.5:0.5b` 已能自动走通 **创作简报 → 主题 → 核心角色 → 世界观 → 读取世界线/叙事线**，全程零工具失败；卡在 `proposeNovelPlanning` 的嵌套批处理结构（模型能力边界）。
- 未验证项见 §6（真实 Electron 端到端、面板章节生成/评审真实 E2E、导入作品链路）。

## 1. 环境

| 项 | 值 |
| --- | --- |
| 主机 | macOS 27.0.1（arm64），Node 24.18.0 |
| ollama | 0.40.21，监听 `127.0.0.1:11434`；模型 `qwen2.5:0.5b`（上限 32768，模板支持 tools） |
| 运行器实际窗口 | 改动前 `llama-server -c 4096 --context-shift`，超长输入静默截断只保留结尾 |
| 全量命令 | `node --import tsx --test --test-reporter=tap tests/unit/*.test.ts tests/integration/*.test.ts`，排除 `tests/unit/work-lease-main-review.test.ts` 与 `tests/integration/reader-font-store.test.ts`（本环境已知卡死） |

## 2. 实现

| 组件 | 文件 |
| --- | --- |
| C1 网关 native 白名单 | `desktop/core/model-authorization.ts` |
| C1 探测 | `src/lib/ai/local-runtime.ts`（新） |
| C2 原生传输 | `src/lib/ai/ollama-transport.ts`（新） |
| C3 有效窗口与安全预算 | `desktop/service/models.ts`、`src/lib/ai/provider.ts`、`src/lib/ai/local-budget.ts`（新）、`src/lib/ai/prompt-budget.ts` |
| C4 截断检测 | `src/lib/ai/local-budget.ts`、`desktop/handlers/chat/route.ts`、`src/lib/ai/generate.ts` |
| C5 工具降级 | `src/lib/ai/tools-unsupported.ts`（新）、`desktop/main/model-service.ts`、`src/lib/ai/tool-compatible-model.ts` |
| C6 小窗口精简档 | `src/lib/prompts/chat-system-compact.ts`（新）、`src/lib/prompts/story-workflow-compact.ts`（新）、`prisma/seed-templates.ts`、`src/lib/ai/chat.ts`、`src/lib/ai/compact-tools.ts`、`src/lib/ai/context-fit.ts`（新）、`src/lib/ai/context-protection.ts`、`src/lib/ai/tools.ts`、`src/lib/chat-execution.ts`、`desktop/handlers/chat/route.ts`、`src/lib/ai/context-compression.ts` |
| C7 面板链路 | `src/lib/ai/generate.ts`、`src/lib/services/chapter.ts`、`src/lib/services/story-material-review.ts` |
| C8 对话框 | `desktop/shared/model-catalog.ts`、`desktop/main/model-configuration.ts`、`src/components/desktop/ModelConfigurationDialog.tsx` |

## 3. 自动化测试

### 3.1 新增与定向

新增单测（全部通过）：

- `tests/unit/tools-unsupported.test.ts`（LSM-U70–U74，含中文工具词与 E8 误报防护）
- `tests/unit/local-runtime.test.ts`（LSM-U20–U25b）
- `tests/unit/ollama-transport.test.ts`（LSM-U30–U46，含流式/非流式、tools、usage、错误、EOF 不当完成）
- `tests/unit/local-budget.test.ts`（LSM-U56–U67）
- `tests/unit/context-fit.test.ts`（LSM-U96–U106）
- `tests/unit/model-authorization-native.test.ts`（LSM-U01–U12，含路径精确性变体、方法限定、跨租户逃逸、撤销、重定向）

定向复跑（改动面 + 邻近）：`creation-context`、`conversation-chat-lifecycle`、`model-configuration`、`model-authorization`（含 native）、`custom-local-text-model`、`local-chat-defaults`、`local-review-model`、`review-model-selection` 与全部新增单测 —— **129/129 通过**。

`npx tsc --noEmit` 通过。

### 3.2 既有测试改动

- `tests/integration/custom-local-text-model.test.ts`：**CLM-I08 由红转绿**（9/9）。
- `tests/unit/conversation-chat-lifecycle.test.ts`：手写模块 mock 补齐新导出与 `{entries, archived, archivedIds, archivedTotal}` 返回形态。
- `tests/unit/model-configuration.test.ts`：4 个连接测试夹具加探测守卫（`/api/show` 不计入请求记录与调用次数），33/33。
- `tests/integration/local-chat-defaults.test.ts` / `local-review-model.test.ts` / `review-model-selection.test.ts`：夹具只统计带 `messages` 的对话请求。

### 3.3 全量核心与基线对比

| 项 | 改动前基线 | 改动后（最终） |
| --- | --- | --- |
| 通过行 | 4333 | **4385**（+52） |
| 失败行 | 25 | **24**（−1） |
| 新增失败 | — | **0** |
| 修复失败 | — | **CLM-I08**（tools 文本协议降级） |

- 逐名比对：`docs/evidence/621-local-small-model-evidence/after-core-summary.json` 的 `diff.newFailures` 为空；`diff.fixedFailures` 仅 CLM-I08。
- 其余 24 项失败与基线逐名一致（导入 / 审计 / 打包域，620 记录中已存在的既有失败）。
- 中途一轮全量曾出现 3 项差异（`B13/B14`、`PLX01`、`NI-LB07`）：前两项是本轮改动的直接后果并已修复（byok 夹具加探测守卫；`docs/prompt-library-expansion/coverage.json` 的 `servicePrompts` 30→31、`combined` 501→502，因新增 `chat.system.compact`）；`NI-LB07` 单独复跑通过，属负载抖动（620 记录中同样出现）。

## 4. 真实目标系统验证（真实 ollama）

### 4.1 服务层（`scripts/verify-local-small-model-service.ts` → `docs/evidence/621-local-small-model-evidence/service-ollama.json`）

| ID | 结果 |
| --- | --- |
| LSM-E01 | 真实 `ModelRepository` + `ModelGateway` + `ModelService` + 探测 + 原生传输，Key 留空：识别 `kind=ollama / native=true / contextWindow=32768`；经**标注为本机观测代理**的转发端点记录到 `options.num_ctx=32768`、`model=qwen2.5:0.5b`、**0 个凭据头**；收到真实回复与 usage |
| LSM-E02 | 声明窗口 8192：下发 `num_ctx=8192`；`prompt_eval_count` 未落入半窗悬崖 |
| LSM-E03 | 无服务端口：`MODEL_NETWORK_ERROR`，无假成功 |

### 4.2 首轮预算核算（真实模块计算）

无作品、32K 窗口：`safeInput=17554` → `systemBase=1352` → `protection=2633` → `messages=2000` → `toolPool=11569` → `toolBudget=5206` → `toolReserve=7606` → `novelBudget=3963`；活跃工具 `[askUserQuestion, startNovelFromChat]`（1028 token），首轮估算 **2738 ≤ 17554**。

## 5. 独立审核与处置

| 轮次 | 结论 | 处置 |
| --- | --- | --- |
| 方案 v1 | 不通过（7 阻断 / 7 中 / 5 低） | v2 全部处置 |
| 方案 v2 | 仍需修订（4 项新阻断） | v3 全部处置 |
| 方案 v3 | 否（3 项局部规格问题 B1–B3） | v4 全部处置 |
| 用例 v1 | 不通过（4 阻断 + 16 中） | 用例 v2 全部处置 |
| 实现 code review | 不通过（5 阻断 + 10 中） | 全部阻断与主要中等问题已修（见下） |

code review 阻断项处置：

1. 探测请求打挂 4 个既有集成用例 → 夹具只统计对话请求；连接测试夹具加探测守卫。
2. 截断诊断被 `aborted` 分支吞掉 → `chatTerminalError` 传 `aborted: signal.aborted && !truncated`，终态记 `failed`。
3. 预算划分未真正瓜分 `safeInput` → 改为「系统基座 + 保护段 + 消息预留 + 工具预留（含后续加载）→ 余量给小说上下文」，`toolTokens` 用划分后的 `toolReserve`。
4. C8 探测破坏 `model-configuration.test.ts` → 夹具守卫，33/33。
5. 摘要链路未接 C4 与安全预算 → 摘要请求加预算断言与截断检测，命中即回退 `unchanged()`，不落库。

同时修的中等问题：非本地模型工具预算恢复原公式；最小窗口只在确认 ollama(native) 时强制；`fits=false` 抛可执行错误；`describeCreationTools` 可经 `loadCreationTools` 启用；归档注记说明需先启用工具；模板回退改函数替换；`/api/*` 收紧限定在 origin 根端点（避免误伤阿里云 `/api/v1` 前缀）；路由注释与 SDK 时序一致。

## 6. 限制与未验证（如实标注）

- **真实 Electron 端到端（LSM-E04–E14）未执行**：本轮未重新构建应用，真实界面、面板章节生成/评审、关闭重开均未验证。
- **导入作品链路**按用户范围未改、未验证。
- 非回环 http 主机（局域网 IP、内网域名、公网明文）无法在本机真实提供，由 LSM-U01–U12 覆盖。
- 未做 Windows 与安装包验证；浏览器与打包套件未运行。
- 本地模型的**内容质量**、工具调用质量与耗时上限未评估：只验证链路可用与真实回复。`qwen2.5:0.5b` 在精简提示下能给出创作方向，但能否独立写完整部小说属模型能力边界，本轮不作承诺。
- 探测请求会为自定义文本模型每次解析追加一次 `/api/show`（成功缓存 10 分钟、失败 60 秒）；非 ollama 端点因此约每分钟多一次请求。

## 7. 证据

- `docs/evidence/621-local-small-model-evidence/baseline-core.tap`、`baseline-core-summary.json`（改动前基线：4333 通过行 / 25 失败行，含 CLM-I08 红）
- `docs/evidence/621-local-small-model-evidence/after-core.tap`、`after-core-summary.json`
- `docs/evidence/621-local-small-model-evidence/service-ollama.json`（真实 ollama 服务层）
- `scripts/verify-local-small-model-service.ts`

## 8. 弱模型驱动能力：E2E 自动迭代（2026-12-08）

用户要求「通过 E2E 自动测试和查验，直到把作品创作流程走通」。新增 `scripts/verify-novel-flow-e2e.ts`：
隔离数据根 + 真实 Workspaces/Prisma + 真实 `ModelRepository`/`ModelGateway`/`ModelService` + 真实 ollama + 真实 `desktop/handlers/chat/route.ts`，
自动发消息、解析 SSE 的工具调用与失败、自动应答问答面板，逐轮记录里程碑与失败点。

### 8.1 迭代中定位并修复的问题

| # | 现象 | 根因 | 处置 |
| --- | --- | --- | --- |
| 1 | 首轮仍只写文字 | 精简档绑在「窗口 <49152」，且完整提示近 3K token 淹没指令 | 弱模型步骤改**极简提示 + 单工具** |
| 2 | 工具一多就不调用 | 实测 13 工具 0 次、2 工具约一半、1 工具稳定 | 每步只发下一步那一个工具 |
| 3 | JSON 示例反而有害 | 0.5b 照抄示例并自行截断输出 | 改**必填字段名 + 类型/枚举可选值**，去掉示例 |
| 4 | 同一工具死循环 | 指令每步重复指向必然失败的工具 | 同一回合已调用过不再指令；失败可重试 1 次并回喂原因 |
| 5 | `expectedVersion` 被填成 1 / 「暂无」 | schema 示例只是类型占位 | 指令可覆盖示例值；文本字段才允许填「暂无」 |
| 6 | 参数 JSON 被截断 | 未设输出上限 | ollama 传输层补 `num_predict` 兜底 |
| 7 | 文本形式的工具调用不解析 | 模型把调用写成 JSON 文本 | 宽松解析（必须带非空可解析参数，否则不认） |
| 8 | 主题反复业务校验失败 | 书名必填但规则禁止模型起名；频道/题材约束不在 schema | 书名用应用中性占位名；频道非法→「不限」；题材不匹配两级回退 |
| 9 | 流程原地打转 | 指令不随产物推进 | 按真实产物推进：主题→角色→世界→剧情 |
| 10 | 停在只读步骤 | 读完没有下一步 | 读完 `getNovelPlanning` 即转 `proposeNovelPlanning` |

### 8.2 最终 E2E 结果（`docs/evidence/621-local-small-model-evidence/novel-flow-e2e.json`）

| 步骤 | 工具 | 结果 |
| --- | --- | --- |
| 1 | `updateStoryWorkflow` | ✅ |
| 2 | `upsertTheme` | ✅ |
| 3 | `createCharacter` | ✅ |
| 4 | `createWorld` | ✅ |
| 5 | `getNovelPlanning` | ✅ |
| 6 | `proposeNovelPlanning` | ❌ 嵌套 `operations` 批处理结构做不出（模型能力边界） |

前五步在 14 轮内**零工具失败**；失败集中在第 6 步：模型给出 `operations: []`、字符串数组或对象而非操作数组。
已尝试示例、字段清单、类型标注三种方式均无效——0.5b 无法产出该结构。

### 8.3 未走通的部分与可选后续

- **剧情/大纲/正文环节未走通**：`proposeNovelPlanning` 是进入世界线/叙事线的唯一写入口，其嵌套批处理结构超出 0.5b 能力。
- 可选后续（用户 2026-12-08 选择先收尾）：① 换更大的 qwen 复跑同一套 E2E；② 为弱模型做「简化版规划入口」（应用层把简单输入翻译成 operations，需按流程走方案与独立审核）。
- E2E 脚本本身可复跑：`E2E_MAX_TURNS=14 node --import tsx scripts/verify-novel-flow-e2e.ts`。
