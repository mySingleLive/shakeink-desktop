# 645 · 用户消息操作 · 测试用例

> 状态：**复审有条件通过**（已补入复审建议的 3 处表述：WD-B15 owner 快照时机、WD-K01 `execution.busy` 置位方式、WD-B16 删除不可断言项 / WD-B08 明确 N 来源 / WD-K02 明确断言 `applyTurnState`），可进入 TDD 实现
> 依据：`docs/645-user-message-actions-plan.md`（技术方案·第五轮复审通过版）、`docs/645-user-message-actions-research.md`、`design/user-message-actions/index.html`、`AGENTS.md`
> 约定：夹具数据全部虚构；真实数据与 Key 不进入源码 / 日志 / 证据；浏览器用例单独执行；未执行项不得标记为通过
> 编号变更：原 WD-B19（等待期间补输）改号为 WD-B28；原 WD-S24 移至静态接线层并重编号为 WD-T06；原 WD-S23 已移出服务层表（说明见第一节）

## 一、分层与落点

| 层 | 落点 | 运行方式 |
| --- | --- | --- |
| 服务层集成 | `tests/integration/chat-withdraw.test.ts`（新增） | `npm test`（含 integration） |
| 静态接线 | `tests/unit/user-message-actions-static.test.ts`（新增） | `npm test` |
| 处理器 | 同上或独立文件，VM 转译 + mock（参照 `tests/unit/conversation-detail.test.ts`） | `npm test` |
| Hook | `tests/unit/chat-hook-review.test.ts`（扩展夹具，见第二节） | `npm test` |
| 浏览器真实组件 | `tests/browser/user-message-actions.test.ts`（新增，复用 `chat-message-tone.test.ts` 夹具，见第二节） | `node --import tsx --test tests/browser/user-message-actions.test.ts` |
| 真实目标系统 | 隔离测试目录 + `npm start` | 手动 / 脚本，记录界面证据 |

> 编号与归属说明：
> - 原 WD-S23（storyNavigation 重答幂等）不属于 `withdrawChatMessages` 撤回事务本身：该行为由 story-task 既有实现与既有 `tests/integration/story-navigation-refresh.test.ts`（STALE-03 / STALE-05 / STALE-07）覆盖；645 仅保留撤回后的过期分支 WD-S15。**已确认不新增「撤回→重答」端到端用例**。
> - 原 WD-S24（服务层签名检查）属静态接线层，已移至 WD-T06，WD-S 编号不再占用 S24。
> - `tests/unit/composer-history.test.ts` 扩展「移除单条历史」API 单测（随 `npm test` 运行），支撑 WD-B25。
> - 浏览器用例不在 `npm test` 聚合脚本内，必须单独执行；未执行不得标记为通过。

## 二、夹具前置改造

> 实现前必须先补齐以下夹具能力；夹具与实现同批提交，不得以宽松断言绕过。每条写明改哪个文件、加什么能力、支撑哪些用例。

### 2.1 Hook 夹具（`tests/unit/chat-hook-review.test.ts`）

| 项 | 改哪个文件 / 加什么能力 | 支撑用例 |
| --- | --- | --- |
| 按调用序可控的 `useState` | 重写 `react.useState` mock：每次调用按顺序分配槽位，返回 `[slot.read(), slot.write]`；`write` 支持值或函数式更新并写回槽位；夹具暴露 `slots`（或 `slot(index).read()/write()`）以读取 hook 最新内部状态。当前 `controlledHook()` 的 setter 闭包不可读、hook 返回值只是调用时快照，无法断言 `messages` / `following` 等内部态，必须改为上述结构。 | WD-K02、K04–K10、K13，以及 K12 |
| 预置 `messages` 等内部态 | `controlledHook(options)` 支持在调用 `useAgentChat` 前预置 `messages` 槽（当前源码 `use-agent-chat.ts:255` 是第 3 个 `useState`；夹具注释固定槽位映射，若实现新增 `useState` 同步更新映射）；`following`、`isLoadingConversation` 等槽位同样可预置/读取。断言统一读取槽位最新值而非 hook 返回快照。 | WD-K04、K05、K07、K08、K09、K10、K13 |
| `sonner` mock | 在 `{ toast: { error() {} } }` 基础上补 `toast.success`（以及实现可能用到的 `toast.info`），并把每次调用的 `(method, text)` 记录到可断言数组；否则新代码调用 `toast.success` 会直接抛 `TypeError`。 | WD-K08、K11、K13，以及其他校验 toast 的 hook 用例 |
| `@/stores/chat` store mock | `state` 增加/保留 `accountId`、`conversationId`、`draftId`、`draftNovelId`、`draft`、`recoveryStatus`、`isGenerating`、`queuedMessages`、`queuePaused`、`pendingQuestion`、`pendingPlan`、`suspendedExecution`、`recoveryNotice`、`pendingRequest`、`draftAction`、`creatingNovel`、`modelChoice`、`modelChoiceExplicit`、`mode`、`modeExplicit`；补 `clearQueuedMessages()`（清空 `queuedMessages` 并记录调用）、`setDraft`、`requestChatFocus`、`clearRequestedConversation` 等被测代码调用的方法；`setState` 保持合并更新且记录调用以便断言重置。 | WD-K01、K05、K08、K09、K10、K13 |
| `@/stores/staged-changes` mock | 补清理 / 丢弃能力（实现新增的批次清理方法，或提供可观测 `setState`）并记录调用；保留 `takeForSend`（可配置夹具返回）与 `markSent`。用于断言撤回后不恢复批次、编辑发送不携带被撤回批次。 | WD-K05、WD-B19 |
| `./SopPlanCard` mock | 新增模块 mock，导出 `invalidateSopPlan(queryClient, conversationId)` spy，记录调用参数。 | WD-K05 |
| `@/components/chat/use-card-selection` mock | 新增模块 mock：`useCardSelection` 暴露 `getState()`（含可预置的 `selection`）与 `clearCard()` spy。 | WD-K05 |
| `@/stores/story-activity` mock | 已有 `getState()` / `setState()` 基础上记录 `setState` 调用，用于断言 `activity` 被清空为 `null`。 | WD-K05 |
| withdraw fetch mock | fetch mock 能匹配 `POST /api/chat/conversations/:id/withdraw`，记录 URL、method、请求体；支持成功 `{ removed, turnState }`、非 2xx `{ error, code }`、deferred 挂起；同时记录 `GET /api/chat/conversations/:id` 调用次数以断言是否重载。 | WD-K02–K11、K13 |
| `execution` 可注入 / 包裹 `cancel` | 通过 `useState` 槽位取得 `new ChatExecutionController()` 实例（第 2 个槽位）后，允许测试包裹其 `cancel` 方法以观测 revision 变化（构造见 2.2）。 | WD-K02、K09 |

### 2.2 观测方式与失败注入构造

- **WD-K02（归属基准在 `cancel()` 之后取）**：从 hook 的 `useState` 槽位取出 `execution` 实例，保存原始 `cancel` 并替换为桩：`execution.cancel = () => { originalCancel(); cancelRevisions.push(execution.revision) }`。在 fetch mock 收到 withdraw 请求时记录 `requestSnapshot = { owner: JSON.stringify([state.accountId, state.conversationId, state.draftId]), rev: execution.revision }`。断言：`cancel` 被调用 1 次；`requestSnapshot.rev === cancelRevisions[0]` 且大于 `cancel` 前 revision（证明基准取在取消之后）；响应返回且 owner / rev 未再变化时 `applyTurnState` 被调用 1 次、未触发 `GET /api/chat/conversations/:id` 重载（若实现错误地在 `cancel()` 前取基准，会因 revision 不一致走重载分支而失败）。
- **WD-K01 的 `execution.busy` 单独置位**：通过预置或替换 `useState` 槽位 2 的 `execution` 实例单独置 `busy`（直接调用 `send()` 会同时把 `isGenerating` 置 true 并请求 `/api/chat`，`src/components/chat/use-agent-chat.ts:465,503`，无法只命中 busy 一项）。
- **WD-S21（事务中途失败注入）**：在 PGlite 测试库创建临时触发器，使事务执行到第二步删除 `Message` 时抛错：`CREATE TRIGGER fixture_fail_message_delete BEFORE DELETE ON "Message" FOR EACH ROW EXECUTE FUNCTION ...`（函数内 `RAISE EXCEPTION`），该触发器在 `chatTurn.deleteMany` 已执行后触发；调用 `withdrawChatMessages` 断言 rejects，随后断言被删回合、其 `ChatAttempt / ChatRequest / ChatToolExecution / ChatWriteEffect / AttemptObservation`、目标消息及其后消息、会话摘要游标全部与调用前一致；`finally` 中 `DROP TRIGGER` 并清理。
- **WD-S12…WD-S16 / WD-S25 的 `ChatInteraction` 夹具与 `kind / state / payload` 取值**：`ChatInteraction` 字段见 `src/lib/chat-protocol.ts:57-66`：`kind: "question" | "planApproval"`、`id: string`、`revision: number`（正整数，夹具取 1）、`payload: unknown`、`state: "pending" | "answered" | "skipped" | "approved"`，可选 `responseTurnId?: string`、`responseMessageId?: string`、`responseHash?: string`。公共种子：`User U0`（保留）→ `ChatTurn T1`（保留，`status = "succeeded"`，`latestAttemptId = A1`）→ 保留的助手消息 `M0` → `User U2`（撤回目标）→ `ChatTurn T2`（被删，`latestAttemptId = A2`）→ 助手消息 `M2`（被删）。`T1.interaction` 的 `responseTurnId = T2.id`、`responseMessageId = U2.id`、`responseHash = "fixture-response-hash"`（仅 WD-S25 改 `responseMessageId`，WD-S16 改为指向保留对象 / `null`）。

| 用例 | `interaction.kind` | `interaction.state` | `payload` / 引用夹具 | 期望分支 |
| --- | --- | --- | --- | --- |
| WD-S12 | `"question"` | `"answered"` | `{ markerStyle: "letters", questions: [{ question: "合成问题？", options: ["合成选项甲", "合成选项乙"] }] }`，无审批 / 导航字段 | D15①：`pending` + `waiting_user` + 清空 `response*` |
| WD-S13 | `"question"` | `"answered"` | 同上问题基础上分别加 `storyApproval: { key: "policy:fixture-chapter", hash: "fixture-approval-hash", version: 1 }` 与 `contentApproval: { kind: "finalize", chapterId: "fixture-chapter", expectedVersion: 1, expectedHash: "<64 个 f>", checklistHash: "<64 个 c>" }` 两组参数 | D15②：`skipped`，`turn.status` 与三个 `response*` 不变 |
| WD-S14 | `"planApproval"` | `"approved"` | 合成计划提案夹具（如 `{ title: "合成计划提案", summary: "合成摘要", steps: [] }`），不与真实计划混用 | D15②：`skipped`，`turn.status` 与三个 `response*` 不变 |
| WD-S15 | `"question"` | `"answered"` | 复用符合 `storyTaskNavigationSchema` 的合成导航夹具，`storyNavigation.contextHash` 填与 `navigationContextHash(await readStoryArtifacts(scope))` 不同的值（会话关联合成作品 `novelId`） | D15②：`skipped`，`turn.status` 与三个 `response*` 不变 |
| WD-S16 | `null` 或 `"question"` | `"answered"` | `T1.interaction = null`；或 `responseTurnId = "turn-kept-other"`、`responseMessageId = U0.id`，均不命中被删对象 | D15③：T1 全字段不动 |
| WD-S25 | `"question"` | `"answered"` | 普通可消费问题（同 WD-S12），`responseTurnId = T2.id`（命中被删回合），`responseMessageId = U0.id`（保留消息，不同），`responseHash` 仍存在 | 仍按 D15①：`pending` + `waiting_user` + 三个 `response*` 清空 |

### 2.3 浏览器夹具（`tests/browser/user-message-actions.test.ts`，复用 `chat-message-tone.test.ts` 的 esbuild + Playwright 夹具）

| 项 | 加什么能力 | 支撑用例 |
| --- | --- | --- |
| withdraw 路由 mock 与响应夹具 | 在 `window.fetch` mock 新增 `POST /api/chat/conversations/:id/withdraw` 分支（正则匹配并记录 `calls` 的 path / method / body）。响应夹具可配置：默认 `200 { removed: 2, turnState: null }`；可注入非空 `turnState`、`409 { error: "请先停止当前任务", code: "CONVERSATION_BUSY" }`、`500 { error: "合成服务故障" }`、以及 deferred 门控响应（用于在途期间断言）。 | WD-B07、B08、B14、B15、B17、B18、B19、B21、B22、B24、B25、B27、B28、B29、B30 |
| 会话详情 / 重载响应夹具 | `response(id, body, status)` 支持注入含 `createdAt`、`turnId`、`stagedBatches` 的 USER 消息与后续 ASSISTANT 消息；支持会话 A / B 两套夹具及同一会话重载时的第二次响应（撤回后重载的列表）；消息 `createdAt` 使用固定合成时间，覆盖当天 / 昨天 / 跨天三组。 | WD-B04、B07、B19、B20、B21、B22、B23、B26、B27、B28、B29 |
| `/api/chat` 与 `/api/chat/turns/:id` mock | 为发送路径新增可控 `POST /api/chat`：记录请求体，支持 deferred（未受理乐观态）、`4xx { code, error }`、网络异常、已受理响应（`X-Turn-Id` / `turnState`）；新增 `GET /api/chat/turns/:id` 可返回 `status: "running"` 的 `TurnState`，用于触发 hook `setFollowing`（`following` 忙状态）。 | WD-B09、B13、B14、B15、B26、B28、B30 |
| 状态控制与观测 | 夹具返回 `patchChatState(partial)`（调用 `useChatStore.setState`）、`chatState()`、`setCardSelection` / `getCardSelection`、`queryClient`；可预置 `isGenerating / following / queuedMessages / pendingQuestion / pendingPlan / suspendedExecution / pendingRequest / draft / draftId / modelChoice` 等。`calls` 记录全部 fetch 请求；`bridgeCalls` 继续记录 `window.desktop.writeClipboardText` 等桥接调用；toast 断言读取真实 `<Toaster />` 的 `[data-sonner-toast]` 文本。 | WD-B08、B09、B13–B15、B17、B18、B22、B23、B26–B30 |
| SOP plan 与选卡夹具 | `/api/chat/conversations/:id/sop-plan` 改为可配置响应并计数（用于断言撤回后 `invalidateSopPlan` 触发重新请求）；`useCardSelection` 可预置选中卡并从夹具读取清除后的状态。 | WD-B29 |
| staged-batches 与剪贴板 | 消息夹具可携带合法 `stagedBatches`（`batchKey / novelId / label / changes`，摘要首行为 `【修改】「label」N 处`）；`bridgeCalls` 捕获 `window.desktop.writeClipboardText` 调用及参数；浏览器上下文保留 `clipboard-read` / `clipboard-write` 权限；无桥回退场景可移除 `window.desktop`，失败反馈场景可令桥接与浏览器剪贴板写入均 reject。 | WD-B19、B24、B25 |

## 三、服务层集成用例（WD-S）

| ID | 场景 | 期望 |
| --- | --- | --- |
| WD-S01 | 目标消息不存在 | 404，会话、消息、回合数据不变 |
| WD-S02 | 目标消息不属于该会话 | 404，数据不变 |
| WD-S03 | 目标消息是助手消息（`role !== "USER"`） | 404，数据不变 |
| WD-S04 | 忙：`conversation.activeAttemptId` 非空 | 409 且 `code === "CONVERSATION_BUSY"`（消息「请先停止当前任务」），数据不变 |
| WD-S05 | 忙：本会话存在 `queued / running` 的 `ChatAttempt` | 409 `CONVERSATION_BUSY`，数据不变 |
| WD-S06 | 忙：存在 `running` 的 `SubAgentRun` | 409 `CONVERSATION_BUSY`，数据不变 |
| WD-S07 | 删除集合边界：目标及其后全部消息（含同毫秒按 `id` 排序） | 目标及之后全部删除，之前全部保留；同毫秒时 `id >= 目标 id`（按 `createdAt asc, id asc`）删除，`id < 目标 id` 保留 |
| WD-S08 | 回合级联 | 被删回合的 `ChatAttempt / ChatRequest / ChatToolExecution / ChatWriteEffect / AttemptObservation` 一并删除（删后按 `turnId in deletedTurnIds` 查询计数为 0） |
| WD-S09 | 删除后数据一致性（替代原「删除顺序」外部不可观测断言） | 删后直接查库：`ChatTurn` 中不存在 `userMessageId in removedIds` 或存在 `attempts.assistantMessageId in removedIds` 的记录；`ChatAttempt` 中不存在 `assistantMessageId in removedIds` 或 `turnId in deletedTurnIds` 的记录；`ChatRequest / ChatToolExecution / ChatWriteEffect / AttemptObservation` 中 `turnId in deletedTurnIds` 计数为 0；保留的前序回合及其级联子表记录保持原样（不产生孤儿回合或孤儿消息） |
| WD-S10 | 摘要游标命中被删消息 | `summary = ""`、`summarizedThroughId = null`、`compactionCount` 保留原值 |
| WD-S11 | 摘要游标未命中（指向保留消息或 `null`） | 摘要、`summarizedThroughId`、`compactionCount` 均不变 |
| WD-S12 | D15①：普通问题已回答且 payload 可消费（夹具见 2.2） | `interaction.state === "pending"`、`turn.status === "waiting_user"`、`responseTurnId / responseMessageId / responseHash` 均被清空（`undefined` / 不存在） |
| WD-S13 | D15②：问题含 `storyApproval` 或 `contentApproval`（两个参数化夹具） | `interaction.state === "skipped"`、`turn.status` 保持原值、`responseTurnId / responseMessageId / responseHash` 保持夹具原值 |
| WD-S14 | D15②：计划批准 `kind = "planApproval"`、`state = "approved"` | `interaction.state === "skipped"`、`turn.status` 保持原值、三个 `response*` 保持原值 |
| WD-S15 | D15②：`storyNavigation` 过期（`navigationContextHash` 不匹配） | `interaction.state === "skipped"`、`turn.status` 保持原值、三个 `response*` 保持原值 |
| WD-S16 | D15③：残留回合无相关引用（夹具见 2.2） | 该回合所有字段（含 `status`、`interaction`）与调用前完全一致 |
| WD-S17 | D16：`mode = "edit"` 且满足①条件（使用 WD-S12 夹具） | `interaction.state === "skipped"`、`turn.status` 保持原值（如 `succeeded`）、`responseTurnId / responseMessageId / responseHash` 保持夹具原值且不清空；不恢复待答 |
| WD-S18 | `mode` 省略（请求体仅 `{ messageId }`）且使用 WD-S12 夹具 | 按 `"withdraw"` 处理：`interaction.state === "pending"`、`turn.status === "waiting_user"`、三个 `response*` 清空（与显式 `mode: "withdraw"` 结果一致） |
| WD-S19 | 返回值与剩余最新回合 | 事务内返回 `{ removed, latestRemainingTurnId }`；无剩余回合 `latestRemainingTurnId === null`；同毫秒残留多个回合时按 `createdAt asc, id asc` 取最后一条（如 `turn-rem-a` / `turn-rem-b` 同毫秒返回 `turn-rem-b`），被删回合不参与 |
| WD-S20 | `removed` 计数 | 等于被删消息条数（含目标用户消息、其后的助手 / 用户消息） |
| WD-S21 | 事务中途失败（失败注入见 2.2） | 整体回滚：消息、回合、级联子表、摘要游标与调用前完全一致 |
| WD-S22 | 边界数据保留（D1 / D8） | 小说正文 / 设定不变；`UsageRecord / SubAgentRun / SopPlan / SopNodeRun` 行与字段值（含 `SopPlan.status = "active"`、`SopNodeRun` 关联节点）均保持原样；`Conversation` 的 `lastInputTokens / lastMaxStepInputTokens` 等观测字段保持旧值，`compactionCount` 不被清理 |
| WD-S25 | D15 引用命中的 OR 条件：仅 `interaction.responseTurnId` 命中被删回合、`responseMessageId` 不同（夹具见 2.2） | 仍按 D15①：`interaction.state === "pending"`、`turn.status === "waiting_user"`、`responseTurnId / responseMessageId / responseHash` 清空 |

> 原 WD-S23（storyNavigation 重答幂等）已移出本表，原因与既有覆盖见第一节编号说明；原 WD-S24 已移至 WD-T06。

## 四、静态接线用例（WD-T）

| ID | 场景 | 期望 |
| --- | --- | --- |
| WD-T01 | `routes.generated.ts` 含 withdraw 行 | `scope: "conversation"`、`methods: ["POST"]` |
| WD-T02 | `docs/migration-map.json` 条目 | `methods / disposition / local / status / testIds` 与约定一致（`disposition: "migrate-handler"`、`local: desktop/handlers/chat/conversations/[id]/withdraw/route.ts`） |
| WD-T03 | handler 文件存在 | `desktop/handlers/chat/conversations/[id]/withdraw/route.ts` |
| WD-T04 | 会话详情 GET 排序 | 源码 / AST 断言 `orderBy: [{ createdAt: "asc" }, { id: "asc" }]` 含 `id` 次序 |
| WD-T05 | `chat-turn.ts` 导出 `lockConversation` | 可从新服务文件导入（导出含 `Tx` 类型） |
| WD-T06 | 服务层签名与默认参数（原 WD-S24 移入） | 读取 / 转译 `src/lib/services/chat-withdraw.ts` 断言导出 `withdrawChatMessages(userId, conversationId, messageId, mode)`，`mode` 类型为 `"withdraw"` 或 `"edit"` 且第 4 参数可省略、缺省为 `"withdraw"` |

## 五、处理器用例（WD-H）

| ID | 场景 | 期望 |
| --- | --- | --- |
| WD-H01 | 未登录 | 401，不调用服务层 |
| WD-H02 | 会话不属于当前用户 | 404，服务层错误码透传 |
| WD-H03 | 请求体严格校验 | 缺 `messageId` / 非法 `mode`（如 `"delete"`）/ 多余字段 → 400，且不调用服务层 |
| WD-H04 | 成功与 `mode` 透传 | 200，透传 `{ removed, turnState }`；请求体 `{ messageId: "m-fixture", mode: "edit" }` 时服务层收到 `mode = "edit"`（参数化校验 `withdraw` 与缺省），响应体 JSON 与夹具 `{ removed, turnState }` 深相等 |
| WD-H05 | 服务层抛 `CONVERSATION_BUSY` | 409 且响应保留 `code: "CONVERSATION_BUSY"` 与错误信息 |
| WD-H06 | 事务提交后 `getChatTurn` 抛错 | 仍 200，`turnState: null`、`removed` 为服务层返回值（删除已提交，不因状态读取失败而报错）；断言 `getChatTurn` 被调用 1 次 |
| WD-H07 | 服务层返回 `{ removed: 2, latestRemainingTurnId: null }` | 200 `{ removed: 2, turnState: null }`，且不调用 `getChatTurn`（spy 调用次数为 0） |

## 六、Hook 用例（WD-K）

| ID | 场景 | 期望 |
| --- | --- | --- |
| WD-K01 | 前置校验矩阵 | 逐项参数化以下条件，每次仅命中一项且其余满足：`recoveryStatus !== "ready"`（如 `"restoring"`）/ `isGenerating === true` / `following !== null` / `creatingNovel === true` / `conversationId === null` / `execution.busy === true`；每项均 `withdrawMessage` rejects（抛出 Error），且 fetch 调用次数为 0（无 withdraw POST、无 GET 会话） |
| WD-K02 | 归属基准在 `cancel()` 之后取 | 按 2.2 构造：`execution.cancel` 桩被调用 1 次；请求发出时快照的 `rev` 等于 cancel 后的 revision（不等于 cancel 前）；响应返回且无后续变化时正常应用 `turnState`，不触发会话重载 GET |
| WD-K03 | 请求体与地址 | 请求为 `POST /api/chat/conversations/{conversationId}/withdraw`，`Content-Type: application/json`，body `{ messageId, mode }`；撤回传 `"withdraw"`，编辑发送传 `"edit"` |
| WD-K04 | 成功截断 | 预置 `messages = [u1, a1, u2, a2]`，撤回 `u2` 后槽位 `messages` 等于 `[u1, a1]`，不触发会话重载 GET |
| WD-K05 | 撤回后状态重置（仅 hook 可观测部分） | 断言：`following` 槽位变为 `null`、`execution.cancel` 被调用且 `isGenerating` 置 `false`；`useChatStore.setState` 重置 `pendingQuestion / pendingPlan / suspendedExecution / recoveryNotice / pendingRequest / draftAction` 为 `null/false`；`clearQueuedMessages()` 调用 1 次且 `queuePaused === false`；`useStoryActivityStore.setState` 将 `activity` 置 `null`；`useCardSelection.getState().clearCard()` 调用 1 次；`invalidateSopPlan(queryClient, conversationId)` 调用 1 次；`queryClient.invalidateQueries({ queryKey: ["chat-conversations"] })` 调用 1 次。界面项（输入历史、`editingId`、进度面板、选卡面板 / SOP 计划界面）移至 WD-B22 / WD-B25 / WD-B29 |
| WD-K06 | 应用回合状态 | 响应 `turnState` 非空且归属未变时 `applyTurnState` 执行：store `pendingQuestion` / `pendingPlan` 与 `messages` 按夹具重建（`following` 在 `running` 回合下为 `turn.id`） |
| WD-K07 | `turnState` 为 `null` 且 `removed > 0` | 触发 `GET /api/chat/conversations/{id}` 重载；重载后槽位 `messages` 采用服务端响应，`draft` 与 `draftId` 恢复为撤回前快照 |
| WD-K08 | 归属变化（会话被切换） | 请求在途期间切换 `conversationId` / `draftId`：不改 `messages` 槽位、不调用 `loadConversation`（无 GET 会话）、只 toast「会话已切换，请重新核对」 |
| WD-K09 | 基准变化（期间发起新执行） | 请求在途期间 `execution` revision 变化而 owner 未变：重载 `GET /api/chat/conversations/{id}`，`draft` / `draftId` 保持撤回前快照，`messages` 采用服务端响应 |
| WD-K10 | 本地找不到目标消息（`findIndex < 0`） | 撤回请求成功但 `messages` 中无目标 id：重载会话且保留 `draft / draftId`，不覆盖用户输入，`messages` 采用服务端响应 |
| WD-K11 | 撤回请求失败（非 2xx） | `withdrawMessage` rejects 且错误信息取自响应 `error`；`messages` 槽位、store 状态、`following` 均不变，不调用 `loadConversation`、不应用 `turnState` |
| WD-K12 | 时间字段 | `toMessageView` 映射 `createdAt` 为 `Date.parse(m.createdAt)`；非有限值兜底为 `undefined`；乐观用户消息带数值型 `createdAt`，服务端 id 替换后保留该字段 |
| WD-K13 | owner 已变且响应非空 | 请求在途期间切换会话（owner 变化），随后 resolve 200 且 `turnState` 为非空夹具、`removed > 0`：断言 `applyTurnState` 未执行（store `pendingQuestion` / `pendingPlan` 保持预置哨兵值不变）、`messages` 未变、未发出 GET 重载、toast 文本包含「会话已切换」 |

## 七、浏览器真实组件用例（WD-B）

| ID | 场景 | 期望 |
| --- | --- | --- |
| WD-B01 | 显隐 | 默认操作行 `opacity` 为 0 且 `pointer-events: none`；鼠标悬停气泡后可见（`opacity` 变为 1 且可点击）；键盘聚焦（`:focus-within`）时可见 |
| WD-B02 | 对齐 | 操作行右对齐贴气泡右缘；短气泡宽度与操作行出现前一致（不被操作行撑宽） |
| WD-B03 | 按钮 | 顺序为 时间 · 撤回 ·（编辑）· 复制；编辑按钮只在最后一条用户消息上渲染 |
| WD-B04 | 时间 | 当天 `HH:mm`；跨天「昨天 HH:mm」/「M月D日 HH:mm」；`title` 为完整本地时间 |
| WD-B05 | 复制反馈 | 点击复制后图标变对勾且颜色保持原图标颜色（非 `text-success` 绿色）；1.2s 后恢复；反馈期间整行保持可见 |
| WD-B06 | 旧复制钮 | 用户气泡上方不再存在旧的绝对定位复制按钮（无外部 `CopyButton`；操作行内的复制钮除外） |
| WD-B07 | 撤回成功 | 该消息及其后全部消息移除；输入框为空直接填入、已有草稿则按 D6 追加（不覆盖旧草稿）；光标位于末尾 |
| WD-B08 | 撤回反馈与 D1 提示（文案已锁定） | 单条 toast，文案二选一，由被移除消息的 `hasWriteEffects` 判定（客户端本地判定，不改接口）：① 无写副作用 → 精确等于「已撤回 N 条消息」；② 任一被移除消息 `hasWriteEffects === true` → 精确等于「已撤回 N 条消息；已写入的正文修改保留」。**N 取响应中的 `removed`**（服务端权威）；若与客户端截断条数不一致，按 4.3 触发重载并以服务端为准 |
| WD-B09 | 忙状态（参数化 7 项） | 对 `isGenerating` / `following` / `queuedMessages.length > 0`（排队）/ `pendingQuestion` / `pendingPlan` / `suspendedExecution` / `pendingRequest` 逐项注入忙状态：撤回与编辑按钮均为 `disabled` 且 `aria-disabled="true"`，`aria-label` 非空（说明原因）；点击不发 withdraw POST。`following` 项按 2.3 mock `/api/chat` 后 `/api/chat/turns/:id` 返回 `running` 触发，其余项经 `patchChatState` 注入 |
| WD-B10 | 进入编辑态 | 编辑器根节点带 `data-message-editor`、`data-text-input` 与 `chat-composer-editable` 类；原文回填、光标在末尾；气泡等宽且左右边缘与下方 AI 输入框对齐、位置与底部不变；操作行隐藏；编辑器最小高度约 3 行且随输入增高 |
| WD-B11 | 取消 | 点击「取消」后编辑器移除、气泡恢复原文本与样式；不产生任何 `/api/chat` 或 `/withdraw` 请求记录 |
| WD-B12 | 空内容 | 编辑内容为空时「发送」按钮 `disabled` 且 `aria-disabled="true"` |
| WD-B13 | 编辑态快捷键（Enter / Shift+Enter） | 编辑态按 Enter 触发编辑发送流程，按 Shift+Enter 插入换行不发送；按 Enter 不触发主输入框发送（主输入框文本不变、无额外 `/api/chat` POST）；`ai.send / ai.newline / ai.clear / ai.history*` 在焦点位于 `[data-message-editor]` 时让出 |
| WD-B14 | 编辑发送顺序与载荷 | 点击「发送」先发出 `POST /withdraw`（body `{ messageId, mode: "edit" }`），成功后发出 `POST /api/chat`（body `message` 为编辑后文本）；全程 `/api/chat` 请求体不含 `interaction` 与 `pendingQuestion`（即使 store 预置了待答问题）；撤回请求期间不并发 `/api/chat` |
| WD-B15 | 编辑发送未受理（3×3 矩阵） | 按下方「WD-B15 未受理矩阵」逐格断言：最终主输入框文本恰好含编辑文本一份（无 `text\ntext`）、toast 文本符合、编辑态退出、无重复 `/api/chat` 请求 |
| WD-B16 | 编辑态右键菜单 | 在编辑器选区上触发 `contextmenu`：事件 `defaultPrevented === true`；`[data-text-context-menu="true"]` 可见；菜单项共 9 项、分成 3 组（`引用到对话` ｜ `撤销 / 重做` ｜ `剪切 / 复制 / 粘贴 / 粘贴为纯文本 / 删除 / 全选`） |
| WD-B17 | 在途锁（策略已锁定：延后加载） | withdraw 请求挂起期间调用 `requestConversation("conversation-b")`：挂起期间无 `GET /api/chat/conversations/conversation-b`；请求结束后按最新值处理，出现 conversation-b 的 GET |
| WD-B18 | 失败路径 | withdraw 返回 409 / 500 时：消息列表保持原样（不做本地假截断）、编辑态如处于编辑则保持、主输入框草稿不变、toast 显示服务端错误信息（如「请先停止当前任务」）、无后续 `/api/chat` POST |
| WD-B19 | 暂存批次（D5 / D12） | 消息夹具 `content = "【修改】「合成作品」2 处\n合成用户输入"` 且带 1 批 `stagedBatches`：（1）撤回：回填主输入框文本严格等于 `合成用户输入`（剥离摘要首行与前导换行），不含 `【修改】`；`staged-changes` 中不恢复该批次（store `chips / batches` 不含该 `batchKey`，清理调用可观测）；（2）编辑发送：编辑器文本严格等于 `合成用户输入`；发送后 `/withdraw` body 为 `mode: "edit"`，随后 `/api/chat` 的 `message` 严格等于 `合成用户输入`、`stagedChanges` 不含被撤回批次，批次未恢复 |
| WD-B20 | 编辑态右键「引用到对话」（D14） | 编辑态选中文本（如「合成片段」）后右键点击「引用到对话」：下方主输入框草稿末尾追加 `(原草稿 ? "\n\n" : "") + formatTextQuote(选中文本)`（例如原草稿「已有草稿」时结果为 `已有草稿\n\n> 合成片段\n\n`）；被编辑气泡文本保持原值不变；未发出任何 `/withdraw` 请求；编辑态保持 |
| WD-B21 | 编辑态其后回复保持（D13） | 对非末尾消息（其后有 assistant 回复）进入编辑态：其后 assistant 气泡仍可见（存在且未被 `display:none` / `opacity:0` 隐藏），未发出 `/withdraw` 请求；点击「发送」后才发出 `/withdraw` 并移除该消息及其后回复，再发 `/api/chat` |
| WD-B22 | 编辑态生命周期 | 编辑态下分别执行：（a）切换会话（`requestConversation("conversation-b")`）；（b）重载当前会话；（c）撤回其他用户消息。每种情况均断言 `[data-message-editor]` 退出、编辑后的文本未写入主输入框 `draft`（不包含编辑哨兵文本）；切换时新会话草稿为 B 会话自身草稿，撤回其他消息时按 D6 回填被撤回消息文本且不含编辑哨兵文本 |
| WD-B23 | 编辑发送门控 | （a）无 live model（`/api/models` 返回空或不含所选模型）：进入编辑态输入非空文本后「发送」按钮 `disabled` + `aria-disabled="true"`，点击不发 `/withdraw`；（b）编辑文本长度 > `CHAT_MESSAGE_MAX`（4001 字）：同样禁用，点击不发 `/withdraw` |
| WD-B24 | 复制内容（R4） | 点击用户消息操作行复制钮后，存在 `window.desktop.writeClipboardText` 时**优先走桌面桥**且参数严格等于气泡 `displayContent` 原文（不含时间 / 操作行 / 展开收起文案；带暂存批次时为剥离摘要首行的用户输入），不得调用 `navigator.clipboard`；无桌面桥时回退 `navigator.clipboard.writeText`；两条路径均失败时弹出错误提示（如「复制失败，请重试」），图标不得切换为对勾、不得静默失败。助手回复与错误详情共享 `CopyButton` 同样走桌面桥优先路径并在失败时提示，成功态仍为 `text-success` 绿色对勾。助手消息的复制钮（`title="复制回复"` / `aria-label="复制回复"`）仍存在 |
| WD-B25 | 输入历史移除 | 加载含 `U1 → A1 → U2` 的会话（`inputHistory` 已 seed 两条用户文本），撤回 `U2` 后在主输入框按 ↑：取回的文本为 `U1` 内容，不是被撤回的 `U2` 文本；`tests/unit/composer-history.test.ts` 补充移除 API 单测：移除后 `move(..., -1, ...)` 永不返回被移除文本 |
| WD-B26 | 未受理的乐观消息不显示操作按钮 | `/api/chat` 挂起（未受理）时，乐观用户气泡（`local-` 前缀 id、无 `turnId`）不渲染撤回与编辑按钮；返回已受理响应（带 `X-Turn-Id` / `turnId`）后，该消息操作行出现撤回与编辑按钮 |
| WD-B27 | 在途期间按钮禁用 | withdraw 请求挂起期间：目标消息的撤回与编辑按钮均为 `disabled` + `aria-disabled="true"`；再次点击不发出第二个 `/withdraw` POST（最终 calls 中 withdraw 请求计数为 1）。编辑发送点击后 withdraw 挂起期间同理，发送按钮禁用且不产生第二个 POST |
| WD-B28 | 等待期间补输（原 WD-B19 改号） | 编辑发送未受理且 `await` 期间用户已在主输入框补输草稿（当前 `draft` 非空且不等于调用前 `before`）：不覆盖旧输入，最终 `draft` 等于当前补输草稿末尾按 D6 追加编辑文本（`当前草稿.replace(/\s+$/, "") + "\n" + 编辑文本`），编辑态退出，toast 提示文本包含「原消息已撤回，编辑内容已放回输入框」 |
| WD-B29 | 撤回后前端界面状态复位（由 WD-K05 拆出的界面项） | 预置选卡选中、SOP 计划查询返回 active 计划、进度面板含被删回合步骤：撤回成功后 `useCardSelection` 的 `selection === null` 且选卡面板 DOM 消失；`/sop-plan` 被重新请求（计数 +1）且界面按新响应更新；进度面板不再显示已删回合的步骤（DOM 无被删工具行或面板隐藏）；主输入框按 D6 回填 |
| WD-B30 | 编辑态 Esc 顺序（由 WD-B13 拆出） | 编辑态内输入 `@` 打开提及弹窗后按 Esc：先只关闭提及弹窗（`[data-message-editor]` 仍在）；再次按 Esc 才取消编辑（编辑器移除、气泡恢复原文）；全程无 `/api/chat` POST、无 `/withdraw` POST，主输入框文本不变 |

### WD-B15 未受理矩阵（3×3）

| 触发源 \ 调用前草稿状态 | 草稿为空（`before === ""`） | 草稿非空（`before = "已有草稿"`） | 等待期间会话已切换 |
| --- | --- | --- | --- |
| 早退：撤回成功后、`sendText` 调用时模型不可用（`modelChoice.modelId = null`）或 `recoveryStatus = "restoring"`，不发 `/api/chat` | `draft === 编辑文本`（恰一份，无 `text\ntext`）；toast 含「原消息已撤回，编辑内容已放回输入框」；编辑态退出 | `draft === "已有草稿\n编辑文本"`（旧草稿保留、恰一份）；toast 同上；编辑态退出 | 不回填：新会话 `draft` 保持其原草稿（不含编辑文本）；toast 含「会话已切换」；编辑态退出 |
| `send` 返回 `false`：`/api/chat` 返回 4xx JSON（如 `{ code: "MODEL_NOT_SELECTED", error: "未选择模型" }`），hook `send` resolve `false` | `draft === 编辑文本`（恰一份）；toast 含「原消息已撤回，编辑内容已放回输入框」；编辑态退出 | `draft === "已有草稿\n编辑文本"`（恰一份）；toast 同上；编辑态退出 | 不回填：新会话草稿不变；toast 含「会话已切换」；编辑态退出 |
| 异常：`/api/chat` fetch 抛出异常 / 网络 reject（页面无未捕获 `pageerror`） | `draft === 编辑文本`（恰一份）；toast 含「原消息已撤回，编辑内容已放回输入框」；编辑态退出 | `draft === "已有草稿\n编辑文本"`（恰一份）；toast 同上；编辑态退出 | 不回填：新会话草稿不变；toast 含「会话已切换」；编辑态退出 |

> 说明：3×3 矩阵中的「调用前草稿状态」按 `sendText` 调用前 `before` 快照判定；**owner 快照取于编辑发送起点（调用 `withdrawMessage` 之前）**，因此「早退」这种无 `await` 的分支也能稳定判定归属。「等待期间会话已切换」覆盖请求返回前 owner 已变，要求仅 toast 不回填，避免文本泄漏到新会话；与 WD-B17 的延后加载策略一致（挂起期间不加载）。所有格子均额外断言 `/api/chat` 未产生重复受理记录（各触发源对应最多 1 次请求）。

## 八、真实目标系统用例（WD-E）

| ID | 场景 | 期望 |
| --- | --- | --- |
| WD-E01 | 真实撤回一次 | 悬停出现操作行；点击操作行复制钮后，在页面内用 `window.desktop.readClipboardText()` 读回剪贴板，断言严格等于该消息的 `displayContent`（桥接读取不可用时用其他可断言方式验证并说明）；撤回后消息与其后回复消失，内容回到输入框；正文修改保留提示出现；留存界面证据 |
| WD-E02 | 真实编辑发送一次 | 前置：在隔离测试目录显式配置合成测试模型（虚构模型名与本地 / 测试桩端点，不使用真实 Key、不访问外网；`AGENTS.md` 的默认无模型仅指初始状态，验证前按隔离目录配置）。执行后消息被替换、其后旧回复移除并重新生成新回合；留存界面证据。若验收环境未配置测试模型，则本项在总结中明确标注「未验证」，不得标记通过 |
| WD-E03 | 启动形态 | 离线可启动；无 HTTP 监听服务 |

## 九、高风险专项映射

| 风险点 | 对应用例 |
| --- | --- |
| D15 四类分支且②保持状态不变 | WD-S12、WD-S13、WD-S14、WD-S15、WD-S16、WD-S25 |
| D16 编辑发送不恢复待答 | WD-S17、WD-H04、WD-K03、WD-B14 |
| `sendText` 未受理矩阵（早退 / `send` 返回 false / 异常 × 草稿空 / 非空 / 已切换 / 等待期间补输） | WD-B15、WD-B18、WD-B28（WD-K11 是撤回请求失败，不属本矩阵） |
| 在途锁与归属变化 | WD-B17、WD-B27、WD-K08、WD-K09、WD-K13 |
| 同毫秒 `createdAt` 的删除集合与剩余最新回合 | WD-S07、WD-S19 |
| storyNavigation 重答幂等 | 不映射 645 新增用例：由 story-task 既有实现与既有 `tests/integration/story-navigation-refresh.test.ts` 覆盖（原 WD-S23 已移出服务层表）；645 仅覆盖撤回后过期分支 WD-S15 |
| 重载后草稿保留且列表一致 | WD-K07、WD-K09、WD-K10 |
| `getChatTurn` 失败 / `null` / 无剩余回合 | WD-H06、WD-H07、WD-K07 |

## 十、验收口径

- `npm test`（unit + integration）与 `npm run typecheck` 全绿。
- 浏览器用例单独执行并全绿：`node --import tsx --test tests/browser/user-message-actions.test.ts`。
- 真实 Electron 验证完成并留存证据；未执行项在总结中明确标注为未验证。
- 夹具前置改造（第二节）完成后方可判定 Hook / 浏览器用例实现完成。
- 口径已锁定：WD-B08 toast 文案二选一、WD-B17 延后加载、WD-B24 优先 `window.desktop.writeClipboardText`、回退 `navigator.clipboard.writeText`、失败有错误提示、WD-S23 不新增端到端用例。