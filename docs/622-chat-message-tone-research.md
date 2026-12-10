# 622 AI 对话消息降噪与失败色调 · 调研

> 状态：调研完成，等待 UI 设计稿审核。尚未修改任何产品代码。
> 诉求来源：2026-12-08 用户截图（玄墨主题，AI 对话面板）。
> 两条诉求：
> 1. AI 对话过程中不应展示 JSON 字符串这类技术性消息。
> 2. 红字消息容易被误读为严重报错，改为较淡的灰色。
> 流程：调研文档 → UI 设计稿（HTML，用户审核）→ 代码实现 → 测试。

## 1. 现象

用户截图中同一回合出现两类工具行：

| 行 | 现状呈现 | 性质 |
| --- | --- | --- |
| 「提出剧情规划建议」+ `[ { "expected": "number", "code": "invalid_type", "path": ["importance"], … } ]` | 红色两行截断，右侧红色 ✕ | 技术性原文（Zod 校验 issue 的 JSON） |
| 「提出剧情规划建议」+ `“夺舍失败，元婴被囚”的世界线不存在` | 红色，右侧红色 ✕ | 业务失败（人话，但用了报错红） |

## 2. 根因链路（已逐段核实）

1. **技术原文产生**：`src/lib/ai/planning-tools.ts:14` 的 `run()` 捕获任意异常后直接返回 `{ ok: false, message: error.message }`（`planning-tools.ts:20-23`）。服务层 `src/lib/services/planning.ts` 多处使用 `planningMutationSchema.parse(...)`（如 `planning.ts:546`、`planning.ts:385`、`planning.ts:497`），入参类型不符时抛 `ZodError`。
2. **Zod 报错本身就是 JSON**：本机实测 `z.object({ importance: z.number() }).safeParse({ importance: "x" }).error.message` 输出为 `[\n  {\n    "expected": "number",\n    "code": "invalid_type",\n    "path": [\n      "importance"\n    ],\n    "message": "Invalid input: expected number, received string"\n  }\n]`，与截图逐字段一致。
3. **展示层不设防**：`src/components/chat/types.ts:575` `summarizeOutput` 对带 `ok` 的返回直接采用 `outcome.message` 作为行摘要；`src/components/chat/ToolCallCard.tsx:130` 把失败摘要渲染为 `line-clamp-2 text-destructive`。
4. **既有降噪没拦住**：`types.ts:167` `isInternalToolCall` 只在 `internal: true` 或 `code` 命中 `INTERNAL_TOOL_ERROR_CODES`（`src/lib/ai/error-classification.ts:57`）时判为内部摩擦。planning-tools 的返回既无 `code` 也无 `internal`，于是被当成业务失败，红字外露。
5. **同一原文还会进回合失败卡**：`src/lib/chat-stream.ts:33-35` `finalizeAttempt` 取 `unresolvedToolFailures(...).at(-1).message`（`src/lib/chat-parts.ts:61`）写入 `message.error`；`src/components/layout/ChatPanel.tsx:795-806` 的失败卡会把它作为正文展示。
6. **展开区同样外露**：`ToolCallCard.tsx:67` `outputFields` 把 `message` 作为「结果」字段渲染；`ToolCallCard.tsx:88` `toolInputFields` 在 SDK 参数解析失败时把原始字符串（截断 2000 字）作为「参数」渲染——两者都可能是原始 JSON。

## 3. 技术性文案可能露出的位置（全量）

| # | 位置 | 触发条件 | 现状 |
| --- | --- | --- | --- |
| T1 | 工具行摘要 `ToolCallCard.tsx:130` | 工具返回 `ok:false` 且 `message` 为技术原文 | 红字两行 |
| T2 | 工具行展开区「结果」`ToolCallCard.tsx:67` | 同上 | 原样渲染 |
| T3 | 工具行展开区「参数」`ToolCallCard.tsx:88` | 入参解析失败，`input` 为原始字符串 | 截断 2000 字仍显示 |
| T4 | 回合失败卡正文 `ChatPanel.tsx:801` | 回合终态错误来自未解决工具失败 | 原样渲染两行 |
| T5 | 归组行计数 `GroupedToolRows.tsx:75` | 仅计数，不含原文 | 无需处理 |

模型正文（助手自己写的解释，如「数值字段在提交时被转成了字符串（服务端校验拒绝）」）不在本次范围：系统提示词已有「工具名称、内部 ID、参数修复留在工具详情，不印进作者正文」的纪律（`src/lib/prompts/chat-system.ts`），本次只处理界面渲染。

## 4. 对话内红字全量清单与分类

**A 类 · 消息类红字（本次改为淡灰）**——用于陈述「某步没完成 / 某处未通过 / 读取失败」的文字：

| 位置 | 内容 |
| --- | --- |
| `ToolCallCard.tsx:130` | 工具行失败摘要 |
| `ToolCallCard.tsx:143` | 工具行失败态 ✕ 图标 |
| `ChatPanel.tsx:796-797` | 回合失败卡：`border-destructive/25 bg-destructive/6` + 标题 `text-destructive` + AlertCircle |
| `SubAgentRow.tsx:194` | 子代理中断行文本 |
| `CandidateActionPanel.tsx:238` | 硬检查未过提示行「⚠ …」（带 ⚠ 符号，本次改为警告黄 `text-warning`） |
| `CandidateActionPanel.tsx:247` | 读取候选状态失败 |
| `CandidateActionPanel.tsx:304` | 选项下方的错误说明（`tone === "err"`） |
| `CandidateActionPanel.tsx:319` | 操作失败提示 `actionError` |
| `CandidateDrawCard.tsx:251` | 换一批字数输入错误 `wordError` |
| `StoryTaskNavigationPanel.tsx:122` | 任务导航错误提示 |

**B 类 · 语义徽标 / 危险操作（保持红色，不属于「消息」）**：

| 位置 | 内容 |
| --- | --- |
| `NarrativeCheckCard.tsx:23` | 「缺失」徽标 |
| `CandidateDrawCard.tsx:44`、`CandidateActionPanel.tsx:210` | 「未通过检查」状态徽标 |
| `ProgressPanel.tsx:195`、`SopPlanCard.tsx:91` | 失败态实底圆点 |
| `StagedChips.tsx:69`、`ChangesCard.tsx:231` | 「删除」标签 |
| `StagedChips.tsx:99` | 撤销按钮悬停态 |
| `ChatPanel.tsx:2360` | 发送/停止主按钮 |
| `CandidateDrawCard.tsx:74` | 字数超档标注（边界项：数据标注而非消息，默认保持红色，审核可改） |

## 5. 可复用的既有机制

- **W6 受众分级**：`INTERNAL_FAILURE_SUMMARY = "内部步骤未完成"`（`types.ts:174`）、`isInternalToolCall`、连续内部失败折叠（`GroupedToolRows.tsx:30`、`types.ts:545`）。内部失败行今天已经是中性灰（`ToolCallCard.tsx:130` 的 `internal` 分支、`:143` 的图标分支）——本次改动等于把业务失败也统一到这套已批准的呈现。
- **原始数据出口**：展开区右上角「复制原始数据」（`ToolCallCard.tsx:158`）、失败卡「复制错误详情」（`ChatPanel.tsx:851`）。
- **「含中文才透传」约定**：`chat-stream.ts:105`、`use-agent-chat.ts:663`、`use-agent-chat.ts:697` 都只在错误文案含中文时原样展示，否则用兜底文案。展示层净化可沿用同一判定口径。
- **给模型的可执行线索**：`src/lib/ai/tool-input-repair.ts:247` `toolInputIssueHint` 已能把 Zod issue 转成「字段: 应为数字，实际为字符串」的人话。
- **⚠ 警告黄已有先例**：`NarrativeCheckCard.tsx:134` 的「⚠ 待处理」已是 `text-warning`（宣纸 `#8f6b23` / 玄墨 `#d9a45b`）；本次把 `CandidateActionPanel.tsx:238` 的「⚠ 硬检查提示」从红改为同一警告黄。`CandidateActionPanel.tsx:241` 的「△ 软检查提示」保持淡灰。
- **中性失败卡样式**：用户停止类错误已用 `border-border bg-muted/40` + `text-muted-foreground`（`ChatPanel.tsx:775-793`），可直接复用。

## 6. 约束与风险

1. **不能影响模型自愈**：模型侧收到的 tool result 不改；本次净化只作用于展示层。服务层若要改文案，必须保留模型可执行的纠正线索。
2. **不能误伤业务失败**：技术判定要保守，且原始数据必须仍可通过复制出口取得。
3. **不能动 B 类语义红**：徽标、圆点、删除、停止按钮保持红色。
4. **不改回合终态语义**：未解决工具失败是否仍把回合判为 `failed`，不在本次范围（现状保持）。
5. **设计稿只是审核媒介**：不进入产品，不复制示例内容；实现必须改真实 React 组件。
6. **无模型、无网络依赖**：设计稿离线可开；实现阶段按 TDD 与真实目标系统验证推进。

## 7. 待审核的设计决策

| # | 决策 | 推荐 | 备选 |
| --- | --- | --- | --- |
| D1 | 失败色调 | 统一 `muted-foreground`（与既有内部失败行一致），失败仅由 ✕ 形状表达 | 更淡一档（`foreground/45`） |
| D2 | 技术文案替换文案 | 复用「内部步骤未完成」，不新增文案 | 新增「这一步没有完成」 |
| D3 | 原始数据出口 | 保留「复制原始数据 / 复制错误详情」，界面不再渲染原文 | 完全隐藏 |
| D4 | 改造范围 | A 类全部消息类红字（工具行、子代理行、回合失败卡、候选面板提示、任务导航提示） | 只改工具行 |
| D6 | ⚠ 类消息色调（2026-12-08 用户补充） | 带 ⚠ 的提示用警告黄 `text-warning`；不带 ⚠ 的失败类消息仍为淡灰 | 与其它消息统一淡灰 |

技术判定口径（建议）：整串可解析为 JSON、或含 JSON/调用栈特征（`"code":`、`invalid_type`、`ZodError`、`    at `、`node_modules`）、或不含任何中文字符 → 判为技术原文，用中性文案替代。

## 8. 下一步

1. UI 设计稿：`design/chat-message-tone/index.html`（现状 / 改后对比，双主题）→ **等用户审核**。
2. 审核通过后：技术方案及独立审核 → 测试用例及独立审核 → TDD 实现与 code review → 全量用例与真实目标系统验证 → 总结。
