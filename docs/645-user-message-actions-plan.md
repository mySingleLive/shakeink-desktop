# 645 · 用户消息内容框改版与消息撤回 / 编辑 · 技术方案（修订版）

> 状态：**第五轮复审通过（PASS）**，可进入测试用例阶段
> 独立审核：`docs/645-user-message-actions-plan-review.md`、`-review-2.md`、`-review-3.md`、`-review-4.md`、`-review-5.md`（PASS）
> 上游：调研 `docs/645-user-message-actions-research.md`、已审核设计稿 `design/user-message-actions/index.html`
> 需求：R1 气泡改版 · R2 操作行（时间 / 撤回 / 编辑 / 复制）· R3 去掉气泡上方复制钮 · R4 复制 · R5 撤回回滚 + 回填 · R6 编辑最后一条用户消息

## 一、范围与口径

### 1.1 已确认（设计稿审核）

| 编号 | 结论 |
| --- | --- |
| D9 | 编辑后「发送」= 替换该消息并重新生成后续（等同撤回该条及其后全部，再发送编辑后的内容） |
| D13 | 编辑态气泡等宽、左右与下方 AI 输入框对齐，位置与底部不动；编辑期间其后的 AI 回复保持显示，点「发送」时才回滚移除 |
| D14 | 编辑态右键菜单沿用 AI 输入框的自绘文本菜单；其中「引用到对话」追加到下方输入框草稿，不改动被编辑的消息 |

### 1.2 按建议口径推进（未答复，改动集中、可回退）

| 编号 | 口径 |
| --- | --- |
| D1 | 撤回不连带撤销 AI 已写入的小说正文 / 设定；撤回后 toast 说明正文修改保留 |
| D2 | 撤回不弹确认，成功后 toast「已撤回 N 条消息」 |
| D3 / D11 | 忙状态（生成中 / 后台跟随轮询中 / 有排队消息 / 问答待回答）：撤回与编辑按钮禁用并提示原因 |
| D4 | 摘要游标落在被撤回区间时清空 `summary` 与 `summarizedThroughId` |
| D5 | 带暂存批次的消息撤回 / 编辑发送时只回填或发送文字，批次丢弃 |
| D6 | 输入框为空则直接填入；已有草稿则追加在末尾 |
| D7 | 时间：当天 `HH:mm`；跨天「昨天 HH:mm」/「M月D日 HH:mm」；`title` 显示完整时间 |
| D8 | `UsageRecord` / `SubAgentRun` / `SopPlan` / `SopNodeRun` 保留，接受孤儿引用（后果见 3.3） |
| D10 | 编辑态输入能力：多行、@ 提及芯片、粘贴纯文本、快捷键；不支持附件 / 图片拖入 |
| D12 | 带暂存批次的消息可编辑文字，批次按 D5 处理 |

### 1.3 本方案新增待确认

| 编号 | 问题 | 建议（采纳审核方「混合策略」） | 理由 |
| --- | --- | --- | --- |
| D15 | 回滚后，**残留回合**的 `interaction` 指向被删回答时如何处理？ | 分三类：① `kind === "question"`、`state === "answered"`、payload **不含** `storyApproval / contentApproval`、且仍可消费（`storyNavigation` 以 `navigationContextHash` 仍匹配为准，`chat-turn.ts:170`）→ `state: "pending"`、`turn.status` 从 `succeeded` 改回 `waiting_user`、清空 `responseTurnId / responseMessageId / responseHash`；② 含 `storyApproval / contentApproval` 的 question（重答会再次执行 `approveStoryVersion` / `acceptStoryContentApproval`，`story-workflow.ts:531`、`story-content-approval.ts:36-44`）、`state === "approved"`（planApproval）、或 payload 已过期 → `state: "skipped"`，**保持 `turn.status` 不变**；③ 无引用的回合不动。撤回响应附带剩余最新回合的 `turnState`，客户端据此 `applyTurnState` | 复审指出：服务端与客户端都以 `turn.status === "waiting_user"` 为待答前提（`chat-turn.ts:237-238,471`、`use-agent-chat.ts:111,273`、`story-task.ts:257`），只改 `state` 会僵死；审批类重答会重复触发副作用 |
| D16 | 编辑发送时，被编辑消息若是某问题的回答，是否恢复该问题为待答并把编辑文本当作重答？ | **不恢复**：编辑发送路径一律按 D15 ② 处理（`state: "skipped"`），编辑文本作为普通新消息发送，不携带 interaction | `sendText` 会自动带上 `pendingQuestion.interaction`（`use-agent-chat.ts:489`），把改写文本当重答对 `storyNavigation` / 选项题可能不匹配；用户是在改写自己的消息而非回答问题 |

### 1.4 不在本次范围

撤销已写入正文（D1）、暂存批次恢复（D5）、编辑态附件 / 图片拖入（D10）、非最后一条用户消息的编辑。

## 二、改动清单

| 层 | 文件 | 改动 | 阶段 |
| --- | --- | --- | --- |
| 路由 | `docs/migration-map.json` | 新增条目：`path: src/app/api/chat/conversations/[id]/withdraw/route.ts`、`methods: ["POST"]`、`disposition: "migrate-handler"`、`local: desktop/handlers/chat/conversations/[id]/withdraw/route.ts`、`testIds`、`status: "planned"`（格式参照同目录 `title` 条目） | S1 |
| 路由 | `desktop/service/routes.generated.ts` | 由 `node scripts/generate-routes.mjs` 重新生成，不手改（按路径前缀推断 `scope: "conversation"`） | S1 |
| 服务 | `desktop/handlers/chat/conversations/[id]/withdraw/route.ts`（新增） | 鉴权（`auth()`）+ `zod` 严格校验 + 调服务层 + 错误映射；**事务提交后**再取 `getChatTurn` 生成 `turnState`；结构参照 `desktop/handlers/chat/conversations/[id]/route.ts:16-26` | S1 |
| 服务 | `src/lib/services/chat-withdraw.ts`（新增） | `withdrawChatMessages(userId, conversationId, messageId, mode: "withdraw" \| "edit" = "withdraw")`：行锁事务实现（第三节），`mode` 决定 D15 / D16 分支；数据库入口用 `controlPrisma`（`src/lib/db.ts:5`），与 `chat-turn.ts:4` 一致 | S1 |
| 服务 | `src/lib/services/chat-turn.ts` | **导出 `lockConversation`（含 `Tx` 类型）**——现为模块私有（`:57`），新服务文件无法调用；不改变其行为 | S1 |
| 服务 | `desktop/handlers/chat/conversations/[id]/route.ts` | GET 排序补 `id` 次序：`orderBy: [{ createdAt: "asc" }, { id: "asc" }]`（现仅 `createdAt`，`:38`），与删除判定和发消息历史（`desktop/handlers/chat/route.ts:264`）一致 | S1 |
| 类型 | `src/components/chat/types.ts` | `ChatMessageView` 增加 `createdAt?: number`（紧邻 `startedAt`，`:62-100`） | S2 |
| Hook | `src/components/chat/use-agent-chat.ts` | `toMessageView` 映射 `createdAt`（`:161-188`，非有限值兜底）；乐观用户消息补 `createdAt: Date.now()`（`:505`）；新增并导出 `withdrawMessage(messageId, mode)`（`:802` 返回对象）：撤回按钮传 `"withdraw"`，编辑发送传 `"edit"` | S2 |
| 组件 | `src/components/chat/UserMessage.tsx`（新增，从 ChatPanel 抽出） | 气泡 + 操作行 + 编辑态入口；`ChatPanel.tsx:217-303` 的 `UserMessage` 迁出，折叠 / 锚点逻辑随迁 | S3 |
| 组件 | `src/components/chat/MessageEditor.tsx`（新增） | 气泡内编辑器，参照 `src/components/chat/RevisionComposer.tsx`；根节点带 `data-message-editor` 供快捷键让出判定 | S4 |
| 组件 | `src/components/layout/ChatPanel.tsx` | 列表渲染传入 `lastUserId` 与撤回 / 编辑回调（`:1919-1920`）；删除用户气泡上方 `CopyButton`（`:263-267`）；封装 `fillComposer(text)`（仅撤回回填用）；**`sendText` 返回受理结果并在未受理时统一回填**；撤回在途期间拦截 / 延后会话切换（`:1131-1133`）；编辑态快捷键让出；`editingId` 生命周期；禁用态无障碍属性；编辑发送门控 | S2 / S3 / S4 |
| 组件 | `src/lib/desktop/composer-history.ts` | 新增移除单条历史的方法（现有 `seed` 对已存在 key 不覆盖，`:5`） | S3 |
| 样式 | `src/app/globals.css` | 用户气泡样式（圆角 16px、内边距、字号；玄墨 `#221e1b` 无边，宣纸保持 `--chat-surface` + 细边）与操作行样式；不改全局 `--r-bubble`（`:110`，另有使用点 `:1160,1210`） | S3 |
| 台账 | `docs/requirements-traceability.json` | 新增 `UMA-645` 条目（`source` 指向本目录文档，`implementation` 随实现补全） | S5 |

## 三、服务端方案

### 3.1 接口契约

`POST /api/chat/conversations/[id]/withdraw`

- 请求体：`{ messageId: string, mode?: "withdraw" | "edit" }`（`z.object({ messageId: z.string().min(1), mode: z.enum(["withdraw", "edit"]).optional() }).strict()`）。`mode` 是服务端区分路径的唯一依据（D16）：`"edit"` 表示编辑发送，一律按 D15 ② 处理、不恢复待答；缺省等同 `"withdraw"`
- 成功：`200 { removed: number, turnState: TurnState | null }`——`removed` 为被移除的消息条数；`turnState` 为**剩余最新回合**的状态（无剩余回合时为 `null`），供客户端 `applyTurnState` 重建问答 / 计划面板。`turnState` 由 handler 在**事务提交后**调用 `getChatTurn` 取得（该函数自带事务，`chat-turn.ts:353`）；读取失败时降级为 `null`（见 3.2 第 9 步）
- 失败：`401` 未登录；`404` 会话不存在 / 消息不存在或不是用户消息；`409 CONVERSATION_BUSY`；`400` 参数非法
- 分发：路由 `scope` 为 `conversation`，`desktop/service/dispatcher.ts:46,143` 自动按会话 id 绑定位置与工作区，无需改分发器

### 3.2 事务步骤

数据库入口：`controlPrisma`（`src/lib/db.ts:5`，与 `src/lib/services/chat-turn.ts:4` 同款）。聊天记录删除属于控制面写入，不使用带写门控的 `prisma`。

在 `db.$transaction(..., CHAT_TRANSACTION_OPTIONS)`（`src/lib/chat-execution.ts:33`，用法参照 `src/lib/services/chat-turn.ts:43-52`）内：

1. **加锁与归属**：`lockConversation(tx, conversationId, userId)`（`chat-turn.ts:57`，**需先导出**）——`SELECT ... FOR UPDATE` + 归属校验，失败抛 `ChatProtocolError("CONVERSATION_NOT_FOUND", …, 404)`。
2. **忙状态**（任一命中即 `ChatProtocolError("CONVERSATION_BUSY", "请先停止当前任务", 409)`）：
   - `conversation.activeAttemptId` 非空；
   - 本会话存在 `chatAttempt.status ∈ {queued, running}`；
   - 存在 `subAgentRun.status = "running"`（判定方式参照 `desktop/service/conversation-transfer.ts` 的 busy 检查）。
3. **目标消息**：`message.findFirst({ where: { id: messageId, conversationId } })`，不存在或 `role !== "USER"` → `404`。
4. **被删消息集合**：`where: { conversationId, OR: [{ createdAt: { gt: target.createdAt } }, { createdAt: target.createdAt, id: { gte: target.id } }] }`，`orderBy: [{ createdAt: "asc" }, { id: "asc" }]`——与历史读取排序一致（`desktop/handlers/chat/route.ts:264`）。
5. **被删回合**：`chatTurn.findMany({ where: { conversationId, OR: [{ userMessageId: { in: removedIds } }, { attempts: { some: { assistantMessageId: { in: removedIds } } } }] } })`。用消息 id 关联而非时间戳，避免同毫秒歧义。
6. **摘要游标**（D4）：若 `conversation.summarizedThroughId` 命中被删消息 id → `summary: ""`、`summarizedThroughId: null`；`compactionCount` 作为观测值保留。
7. **交互引用**（D15 / D16）：对**残留回合**中 `interaction.responseMessageId` 或 `responseTurnId` 命中被删对象的：
   - 撤回路径、且 `kind === "question"`、`state === "answered"`、payload **不含** `storyApproval / contentApproval`、且仍可消费（`storyNavigation` 以 `navigationContextHash` 仍匹配为准，`chat-turn.ts:170`）→ `state: "pending"`、`turn.status: "waiting_user"`、清空 `responseTurnId / responseMessageId / responseHash`；
   - 其余情形（含 `storyApproval / contentApproval` 的 question、`state === "approved"`、payload 已过期）→ `state: "skipped"`，**保持 `turn.status` 不变**；
   - 请求 `mode === "edit"`（编辑发送）时一律按②处理：`state: "skipped"`、保持 `turn.status` 不变（D16：不恢复待答，编辑文本不作为重答）；
   - `ChatInteraction` 字段见 `src/lib/chat-protocol.ts:57-66`。
8. **删除顺序**：先 `chatTurn.deleteMany`（级联 `ChatAttempt / ChatRequest / ChatToolExecution / ChatWriteEffect / AttemptObservation`，见 `prisma/schema.prisma:1343,1358,1376,1390,1404`），再 `message.deleteMany`。顺序不可颠倒。
9. **返回**：事务内只返回 `{ removed: removedIds.length, latestRemainingTurnId }`；**事务提交后**由 handler 调用 `getChatTurn(userId, latestRemainingTurnId)`（`chat-turn.ts:352`，该函数自带 `db.$transaction`，不可在事务内调用）生成 `turnState`，无剩余回合时为 `null`。**兜底**：若 `getChatTurn` 抛错，删除已提交不可回滚，handler 捕获后仍返回 `200 { removed, turnState: null }`，不因 `turnState` 失败而报错；客户端见 `turnState === null` 且 `removed > 0` 时强制重新加载会话消息。

### 3.3 明确不做与已知后果

- 不触碰小说正文 / 设定：`ChatWriteEffect` 只是审计回执（`src/lib/chat-execution.ts:85,102-135`），删除记录不回退业务写入（D1）。
- 不清理 `UsageRecord / SubAgentRun / SopPlan / SopNodeRun`（D8）。**已接受后果**：被删回合关联的 `SopPlan(status="active")` 仍会在 `ActivePlanBar`（`ChatPanel.tsx:1867,1071`）显示；`Conversation.lastInputTokens / lastMaxStepInputTokens` 等观测值保留旧值。本期不做 `superseded` 处理。
- 不改 `activeAttemptId / executionEpoch / leaseExpiresAt`：忙状态校验已保证无在途执行。

## 四、客户端方案

### 4.1 气泡与操作行

- 结构：外层容器（`group/msg`、列向 flex、`align-items: flex-end`、`width: fit-content`、`max-width: min(78%, 640px)`）内含「气泡」与「操作行」；操作行放在同一 `group` 内以复用 hover。
- 气泡：圆角 16px、内边距 `10px 14px`、字号 13.5px / 行高 1.7；玄墨底色 `#221e1b` 且无描边，宣纸保持 `--chat-surface` + 细边。折叠 / 渐变遮罩 / 展开收起逻辑不变（`ChatPanel.tsx:238-253,282-303`），`data-mid` 保留。
- 操作行：`width: 0; min-width: 100%; justify-content: flex-end`；`opacity 0 → 1`（120ms），隐藏时 `pointer-events: none`；`group-hover` 与 `focus-within` 都显示；复制成功期间整行保持可见 1.2s；`prefers-reduced-motion` 下无过渡。
- 按钮：24px 命中区、15px 图标、无边框，悬停底色 `--hover-wash`、颜色由 muted 转 foreground；顺序为 时间 · 撤回 ·（编辑）· 复制。
- 删除用户气泡上方的 `CopyButton`（R3）；助手消息的复制钮保持不变。
- 复制成功图标保持原图标颜色（去掉 `text-success`，`ChatPanel.tsx:372`）。
- 编辑按钮只在 `m.id === lastUserId` 时渲染；`lastUserId` 预计算（`[...messages].reverse().find(m => m.role === "user")?.id`，先例 `ChatPanel.tsx:1500-1501`）。
- **忙状态**（`isGenerating` / `following !== null`（`use-agent-chat.ts:262,536`）/ 有排队消息 / `pendingQuestion` / `pendingPlan` / `suspendedExecution` / `pendingRequest`）下撤回与编辑按钮 `disabled`；**无障碍**：禁用态同时给 `aria-disabled` 与说明性 `aria-label`，不只靠 `title`。
- 仅服务端已受理的消息（带 `turnId`）可撤回；本地乐观 id（`use-agent-chat.ts:481`）在受理前不提供撤回。

### 4.2 时间字段（D7）

- `ChatMessageView.createdAt?: number`；`toMessageView` 映射 `Date.parse(m.createdAt)`，非有限值兜底为 `undefined`；乐观消息写 `Date.now()`；服务端受理后的 id 替换走对象展开，自然保留该字段（`use-agent-chat.ts:603-604`）。
- 显示：当天 `HH:mm`；跨天「昨天 HH:mm」/「M月D日 HH:mm」；`title` 为完整本地时间。

### 4.3 撤回流程（`withdrawMessage(messageId, mode)`）

新增于 `use-agent-chat.ts` 并从 hook 返回。**归属基准必须在 `cancel()` 之后取**（`ChatExecutionController.cancel()` 无条件递增 generation，`src/lib/chat-stream.ts:135`，`revision` 即 generation，`:138`）：

1. 前置校验：`recoveryStatus === "ready"`、非 `isGenerating`、`following === null`、非 `creatingNovel`、有 `conversationId`、`execution` 不忙；否则抛错。
2. 停掉在途执行与后台跟随：`stopRef.current?.()`、`execution.cancel()`、`setFollowing(null)`（仿 `resetConversation`，`:353-355`）。
3. **取归属基准**：`owner = JSON.stringify([accountId, conversationId, draftId])`、`rev = execution.revision`（在第 2 步之后取）。
4. 请求：`fetch("/api/chat/conversations/" + conversationId + "/withdraw", { method: "POST", headers, body: JSON.stringify({ messageId, mode }) })`（`mode` 为 `"withdraw"` 或 `"edit"`）；非 2xx 读 `{ error }` 抛错。**在途锁**：请求期间 ChatPanel 暂存 `requestedConversationId` / `newConversationRequested` 的变更（现为变化即加载，`:1131-1133`），待请求结束后再处理；同时禁用撤回与编辑按钮。
5. 归属复核：`owner` 未变且 `execution.revision === rev` → 正常继续。若 **owner 已变**（会话被切换）→ **不做任何界面改动、不调用 `loadConversation`**（它会重置 `draft / draftId` 并把用户拉回旧会话，`use-agent-chat.ts:327`），只 toast「会话已切换，请重新核对」。**实现取舍（已采纳）**：hook 先 toast 再 **reject**（不 resolve），调用方不得按成功路径回填或重复提示，避免文本泄漏到新会话。若 owner 未变但 `rev` 已变（期间发起了新执行）→ 重新拉取该会话消息以服务端为准。**保留草稿机制（已定）**：拉取前快照 `draft` / `draftId`，拉取后恢复（`loadConversation` 会重置它们，`use-agent-chat.ts:317,327`）；不改 `loadConversation` 签名。
6. 截断 `messages`：`setMessages(prev => { const i = prev.findIndex(m => m.id === messageId); return i < 0 ? prev : prev.slice(0, i) })`；若 `i < 0`（本地列表与服务端不一致）→ 重新拉取该会话消息（保留草稿），不覆盖用户输入。
7. 重置状态（4.4），随后 `applyTurnState(data.turnState)`（若返回非空）以服务端回合状态重建问答 / 计划面板；若 `turnState` 为 `null` 且 `removed > 0`，强制重新加载会话消息（按第 5 步的保留草稿机制）。
8. 返回 `{ removed }`，由调用方负责回填输入框与 toast。

### 4.4 撤回后必须重置的状态

| 状态 | 位置 | 方式 |
| --- | --- | --- |
| `messages` 截断 | `use-agent-chat.ts:255` | `setMessages(prev.slice(0, i))`；`i < 0` 时 `loadConversation` 兜底 |
| `isGenerating` / 在途执行 | `src/lib/chat-stream.ts:123-138` | `execution.cancel()` + `stopRef.current?.()` + `setState({ isGenerating: false })` |
| `following` | `use-agent-chat.ts:262` | `setFollowing(null)` |
| `pendingQuestion` / `pendingPlan` / `suspendedExecution` / `recoveryNotice` / `pendingRequest` / `draftAction` | `stores/chat.ts:58-64,106` | 先 `useChatStore.setState({ …: null / false })`，再由 `applyTurnState(turnState)` 按服务端重建（4.3 第 7 步） |
| `queuedMessages` / `queuePaused` | `stores/chat.ts:106,108` | `clearQueuedMessages()` + `setState({ queuePaused: false })` |
| `useStoryActivityStore.activity` | `stores/story-activity.ts:4` | `setState({ activity: null })` |
| 选卡面板 | `use-card-selection.ts:26-28` | `clearCard()` |
| SOP 计划缓存 | `SopPlanCard.tsx:60-76` | `invalidateSopPlan(queryClient, conversationId)` |
| 会话列表缓存 | — | `queryClient.invalidateQueries({ queryKey: ["chat-conversations"] })` |
| 进度面板 | `ChatPanel.tsx:1042-1068` | 由 `messages` 派生，截断后自动更新；必要时 `setProgressDismissedKey(null)` |
| 输入历史 `inputHistory` | `ChatPanel.tsx:944-947` | **需新增**移除能力（`src/lib/desktop/composer-history.ts`，现有 `seed` 不覆盖已存在 key） |
| 编辑态 `editingId` | ChatPanel 局部态（新增） | 撤回成功后复位；切换 / 重载会话、撤回其他消息时也复位并丢弃编辑文本 |
| 暂存批次 | `stores/staged-changes.ts` | 不恢复（D5） |

### 4.5 输入框回填（D6）

在 ChatPanel 内封装 `fillComposer(text)`，撤回与编辑发送失败共用：

1. 取当前草稿 `useChatStore.getState().draft`。
2. `next = draft ? draft.replace(/\s+$/, "") + "\n" + text : text`；`text` 取气泡 `displayContent`（剥离暂存摘要首行，`ChatPanel.tsx:228-233`）。
3. 强制刷新：先把 `lastSyncedRef.current = ""` 再 `setDraft(next)`（避免 `draft === lastSyncedRef.current` 短路，`ChatPanel.tsx:1560`）。
4. DOM 重建后的下一帧聚焦并把光标置末尾（仿 `RevisionComposer` 的 `caretToEnd`）；仅在 `canSend`（`ChatPanel.tsx:932`）时执行。
5. **提及序列口径**：回填文本中匹配 `MENTION_TOKEN_RE` 的 `@[组/名]` 序列按输入框既有规则还原为芯片（与「引用到对话」一致）；需要纯文本时改用 `insertPlainDraftAtCaret`（`composer-editor.ts:322`）。

### 4.6 编辑态（R6）

- 触发：仅最后一条用户消息的编辑按钮；进入后气泡等宽（容器 `width: 100%`、`max-width: none`、`align-self: stretch`），位置与底部不动，操作行隐藏。
- 编辑器：`contenteditable` + `chat-composer-editable` + `data-text-input` + `data-message-editor`，受控 `text / onText`；`MentionPopup` 就地渲染在 `relative` 容器内（组件以 0 尺寸 marker 作锚点，`MentionPopup.tsx:159-165,169`）；粘贴 / 剪切 / 提及沿用 `composer-editor` 与 `RevisionComposer` 的做法。
- 右键菜单：带 `chat-composer-editable` 后自动命中全局自绘文本菜单（`text-context-selection.ts:8`），无需新组件；「引用到对话」按 D14 追加到下方输入框草稿。
- 按钮：右下角「取消」（次要）/「发送」（主）；内容为空时发送禁用。
- **快捷键归属（P0 修订）**：`ai.send` 不判断焦点（`ChatPanel.tsx:1696`）、`ai.newline` 会直接 `focus()` 主输入框（`:1697`）。编辑态必须让出 `ai.send / ai.newline / ai.clear / ai.history*`（在命令启用条件中排除焦点位于 `[data-message-editor]` 的情况），由 `MessageEditor` 自行注册 Enter（发送）/ Shift+Enter（换行）/ Esc（先关提及弹窗，再取消编辑）与提及导航；桌面端 keydown 让出方式参照 `RevisionComposer.tsx:191,255`。
- **发送门控（P0 修订）**：发送按钮以 `canSend && hasLiveModel()`（`ChatPanel.tsx:911,932`）与文本长度 `CHAT_MESSAGE_MAX` 预检门控，不满足即禁用。
- **发送流程（D9 / D16）**：先 `withdrawMessage(id, "edit")`（服务端据此按 D16 不恢复待答）；成功后再 `sendText(编辑后文本)`，并依据返回值判定是否受理。撤回按钮调用 `withdrawMessage(id, "withdraw")`。
- **发送失败与唯一回填点（P0 修订）**：`sendText` 现返回 `void`，无法区分静默 `return`（`:1261-1262`）、`send` 返回 `false`（`:1298` 已有 `!draft` 守卫的 `setDraft(text)`）与成功。且它在调用 `send` 前已执行 `draft: ""`（`:1293`），失败时不会恢复原草稿。改为：① `sendText` 返回 `Promise<boolean>`（是否已被受理）；② **调用前快照草稿** `before = draft`，未受理时由 `sendText` 内部统一回填，调用方不再调用 `fillComposer`（避免 `text\ntext`）；③ **回填内容与条件**：仅在会话仍属当前归属（owner 未变）时回填——`before` 为空 → `setDraft(text)`；`before` 非空 → `before.replace(/\s+$/, "") + "\n" + text`（与 4.5 口径一致，**不得覆盖旧草稿**）；会话已切换 → 不回填（避免文本泄漏到其他会话），只 toast；`await` 期间用户已补输草稿（当前 `draft` 非空且不等于 `before`）→ 不覆盖，改为按 D6 追加到当前草稿末尾；④ 编辑发送拿到 `false` 时退出编辑态并 toast「原消息已撤回，编辑内容已放回输入框」。撤回路径的回填仍用 `fillComposer`（D6）。
- 取消：恢复原气泡 DOM 与文本，不产生任何记录。
- 生命周期：切换 / 重载会话、撤回其他消息、收到新回合状态时自动退出编辑态并丢弃编辑文本。
- 带暂存批次的消息（D12 / D5）：编辑只改文字，批次不恢复。

## 五、测试策略（TDD）

| 层 | 落点 | 覆盖 |
| --- | --- | --- |
| 服务层集成测试 | 新增 `tests/integration/chat-withdraw.test.ts`：真实 PGlite + `migrateDatabase(engine, loadMigrations("prisma/migrations"))` + `runInDatabaseContext`，直接调用 `withdrawChatMessages`（参照 `tests/integration/interaction-stale-terminal.test.ts:20-40` 与 `tests/integration/review-model-selection.test.ts:108`；`tests/fixtures/adapter.prisma` 只有探针表，不适用） | 目标不存在 / 非用户消息 → 404；忙状态三种 → 409；被删集合边界（同毫秒按 id）；回合级联删除（真实外键）；摘要游标清空；**D15 四类**（普通 question answered → pending + waiting_user；含 storyApproval / contentApproval → skipped 且 status 不变；planApproval approved → skipped；storyNavigation 过期 → skipped）；**D16**（编辑发送路径不恢复待答）；`latestRemainingTurnId` 返回与事务后取 `turnState`；`removed` 计数；删除顺序；事务失败整体回滚 |
| 静态接线测试 | 新增 `tests/unit/user-message-actions-static.test.ts`（参照 `tests/unit/work-entry-wiring-static.test.ts:15-23`） | `routes.generated.ts` 含 withdraw 行且 `scope: "conversation"`、`methods: ["POST"]`；`docs/migration-map.json` 条目字段；handler 文件存在；GET 会话详情排序含 `id` 次序 |
| 处理器单测 | 新增用例，VM 转译 + mock，参照 `tests/unit/conversation-detail.test.ts` | 鉴权、参数严格校验（拒绝多余字段）、错误码透传、`turnState` 透传 |
| Hook 单测 | 扩展 `tests/unit/chat-hook-review.test.ts` 夹具（需把 `messages` 改为可变读取器） | `withdrawMessage` 前置校验（含 `following`）、**归属基准在 cancel 之后取**、请求体含 `mode`、owner 变化时不改界面不拉回、`rev` 变化时重拉且保留草稿、`findIndex < 0` 重拉、状态重置、`applyTurnState` 应用、失败不改界面 |
| 浏览器真实组件 | 新增 `tests/browser/user-message-actions.test.ts`，复用 `chat-message-tone.test.ts` 的 esbuild 夹具与 `/api/*` mock | 悬停显示操作行；时间格式；复制反馈颜色；撤回后消息移除 + 输入框回填 + 光标；编辑按钮只在最后一条；编辑态类名 / 等宽 / 取消恢复；发送顺序（先 withdraw 后 send）；**编辑态按 Enter 不触发主输入框发送**；**未受理时草稿只出现一次（无 `text\ntext`）**；**编辑发送不携带 interaction**；**在途期间切换会话被延后**；忙状态禁用与 `aria-disabled` |
| 高风险专项（复审指定） | 分布在上述各层 | ① D15 四类分支且②保持 `status` 不变；② `sendText` 未受理矩阵（早退 / `send` 返回 false / 异常 × 草稿空 / 草稿非空 / 已切换会话）文本恰好回填一次且不覆盖草稿；③ 编辑发送全程不携带 `interaction` / `pendingQuestion`（`use-agent-chat.ts:489`）；④ 在途锁与 owner 变化分支；⑤ 同毫秒 `createdAt` 的删除集合与剩余最新回合判定；⑥ storyNavigation 重答写 `StoryWorkflow`（version / approvals，`story-task.ts:90,206`）的幂等性；⑦ `rev` 变化或 `findIndex < 0` 重载后草稿保留且列表一致；⑧ 提交后 `getChatTurn` 失败 / 为 `null` / 无剩余回合时的清理与错误处理 |
| 真实目标系统 | 隔离测试目录启动真实应用（`npm start`） | 一次真实撤回与一次真实编辑发送；记录界面证据；未执行项不标为通过 |
| 全量 | `npm test`（unit + integration）、`npm run typecheck`、`node --import tsx --test tests/browser/user-message-actions.test.ts` | 回归；**注意 `npm test` 不含 `tests/browser/*`（`package.json:6`），浏览器用例须单独执行** |

## 六、风险与未决

1. **D15 待确认**：混合策略为建议口径；若改为「一律清除交互」，问答面板不会复现（1.3）。
2. **输入历史无删除 API**：需在 `src/lib/desktop/composer-history.ts` 新增方法，否则 ↑ 历史仍含被撤回文本。
3. **暂存批次不可恢复**（D5）：撤回 / 编辑发送后批次丢失，属已知取舍。
4. **快捷键归属**：编辑态与主输入框共享 `ai.send / ai.newline` 等绑定，必须让出，否则会误触主输入框（4.6）。
5. **编辑发送的不可逆窗口**：撤回成功后若发送失败，靠 `sendText` 内部唯一回填点保住文本；受理判定与回填必须有测试覆盖。
6. **迟到响应**：撤回请求返回前切换会话或发起新回合，靠归属校验 + `loadConversation` 兜底（4.3 第 5、6 步）。
7. **并发**：服务端行锁 + 忙状态拦截；客户端在请求期间禁用撤回、编辑与会话切换。
8. **D8 后果**：active 计划与观测字段残留属已接受后果（3.3）。
9. **路由生成**：新路由必须经 `docs/migration-map.json` + `scripts/generate-routes.mjs`，不手改 `routes.generated.ts`。
10. **在途锁**：撤回请求期间必须拦截 / 延后会话切换，否则兜底逻辑会把用户拉回旧会话或覆盖草稿（4.3 第 4、5 步）。
11. **D16 待确认**：编辑发送不恢复待答为建议口径；若改为「恢复并当作重答」，需额外处理 `storyNavigation` / 选项题不匹配。
12. **D16 契约判别**：`mode` 字段是服务端区分编辑发送的唯一依据，必须与严格校验、处理器单测同步更新。
13. **`turnState` 失败**：删除已提交，`getChatTurn` 失败时只能降级返回 `turnState: null` 并由客户端强制重载（3.2 第 9 步）。

## 七、实施顺序

1. **S1 服务端**：迁移清单条目 → 生成路由 → 导出 `lockConversation` → `chat-withdraw.ts` → handler → GET 排序补 `id` → 集成 / 静态 / 处理器测试。
2. **S2 Hook**：时间字段映射 + `withdrawMessage` → hook 单测。
3. **S3 界面**：`UserMessage` 抽出与改版、操作行、时间显示、复制颜色、`fillComposer`、输入历史清理 → 浏览器测试。
4. **S4 编辑态**：`MessageEditor` + 快捷键让出 + 发送门控与失败回填 + 生命周期 → 浏览器测试。
5. **S5 验收**：全量用例、typecheck、浏览器用例、真实 Electron 验证、台账与总结。

## 八、修订记录（对照独立审核）

| 审核项 | 处理 |
| --- | --- |
| P0-1 归属校验与 `cancel()` 冲突 | 4.3 改为先 `cancel()` 再取基准；不一致时不改界面而 `loadConversation` 兜底；请求在途禁用会话切换 |
| P0-2 D15 不完整且不安全 | 1.3 与 3.2 第 7 步改为混合策略（含 `turn.status` 回 `waiting_user`、approved / 过期置 `skipped`）；3.1 响应附带 `turnState`，4.3 第 7 步 `applyTurnState` |
| P0-3 `lockConversation` 未导出 | 二、改动清单新增 `chat-turn.ts` 导出项；3.2 第 1 步标注 |
| P0-4 编辑发送静默失败 | 4.6 增加发送门控（`canSend && hasLiveModel()`、`CHAT_MESSAGE_MAX`）与失败回填 `fillComposer` + toast |
| P1 路径 / 行号 | `composer-history` 改为 `src/lib/desktop/composer-history.ts`；修正 `text-success`（`:372`）、`lastUser`（`:1500-1501`）、`CHAT_TRANSACTION_OPTIONS`（`chat-execution.ts:33`）、事务用法（`chat-turn.ts:43-52`）、`MentionPopup` marker（`:159-165,169`） |
| P1 快捷键归属 | 4.6 与改动清单写明让出 `ai.send / ai.newline / ai.clear / ai.history*`，`MessageEditor` 自注册 Enter / Esc / 提及导航 |
| P1 忙状态补 `following` | 1.2 D3、4.1、4.3 第 1 步 |
| P1 消息集一致性 | 4.3 第 5、6 步 `loadConversation` 兜底；改动清单新增 GET 排序补 `id` |
| P1 D8 后果 | 3.3 明确 active 计划与观测字段残留为已接受后果 |
| P1 编辑态生命周期 | 4.4 增加 `editingId` 复位；4.6 生命周期条目 |
| P1 回填封装 | 4.5 封装 `fillComposer(text)` 并写明提及序列口径 |
| P1 无障碍 | 4.1 禁用态补 `aria-disabled` 与说明性 `aria-label` |
| P1 浏览器用例不在 `npm test` | 五、全量行写明单独执行命令 |
| 复审 P0-2 残余 | 1.3 / 3.2 第 7 步：分支①排除含 `storyApproval / contentApproval` 的 question；②保持 `turn.status` 不变；过期判定用 `navigationContextHash`；新增 D16（编辑发送不恢复待答） |
| 复审 P0-4 残余 | 4.6：`sendText` 返回受理结果；未受理时由 `sendText` 内部统一回填，调用方不再 `fillComposer` |
| 复审 P0-1 残余 | 4.3 第 4、5、6 步：在途锁落点 `ChatPanel.tsx:1131-1133`；owner 变化时不改界面、不 `loadConversation`；`rev` 变化或 `findIndex < 0` 时重拉且保留草稿 |
| 复审 P1 残余 | 3.1 / 3.2 第 9 步：`getChatTurn` 改为事务提交后由 handler 调用；行号修正 `:39` → `:38`、`:1290` → `:1298` |
| 三轮复审 P0-4 残余 | 4.6③：回填仅在 owner 未变时进行；草稿为空则 `setDraft`，非空则按 D6 追加，会话已切换则不回填只 toast |
| 三轮复审 D16 契约 | 3.1：请求体新增 `mode?: "withdraw" \| "edit"`（strict 校验同步），3.2⑦ 按 `mode === "edit"` 走②分支 |
| 四轮复审 D16 接线 | 改动清单服务层签名与 Hook 导出均带 `mode`；4.3④ 请求体传 `mode`；4.6 编辑发送调用 `withdrawMessage(id, "edit")`、撤回按钮调用 `withdrawMessage(id, "withdraw")` |
| 四轮复审 回填语义 | 4.6：`sendText` 调用前快照草稿（现 `:1293` 会先清空且失败不恢复），未受理时按 `before` 为空 / 非空分别填入或追加，口径与 4.5 一致 |
| 四轮复审 草稿保留 | 4.3⑤：明确采用快照 / 恢复，不改 `loadConversation` 签名 |
| 四轮复审 3.1 补充 | 成功响应注明 `turnState` 读取失败时降级为 `null` |
| 五轮复审（PASS）建议① | 4.6③：补充「`await` 期间用户已补输草稿」时不覆盖、改为追加 |
| 五轮复审（PASS）建议② | 3.2⑦：把「按上一条处理」改为直写 `state: "skipped"`、保持 `turn.status` 不变 |
| 实现阶段取舍（Hook） | 4.3⑤：owner 已变分支改为 toast 后 reject（不 resolve）；成功路径仍 resolve `{ removed }` 供调用方回填与提示 |
| 三轮复审 `turnState` 兜底 | 3.2 第 9 步与 4.3 第 7 步：`getChatTurn` 失败降级返回 `turnState: null`，客户端强制重载 |
| 三轮复审 草稿保留机制 | 4.3 第 5 步：拉取前快照 `draft / draftId`、拉取后恢复（或 `preserveDraft` 选项） |
| 三轮复审 行号 | `navigationContextHash` 修正为 `chat-turn.ts:170` |
| 实现后真实环境验证（WD-B24 复制路径） | 原锁定口径「走 `navigator.clipboard`、不走桌面桥」在真实桌面 Electron 环境被证伪：`UserMessage` 复制 `onClick` 仅 `await navigator.clipboard.writeText(displayContent)` 且无 `try/catch`，真实环境下失败后不写入剪贴板、图标不对勾、无任何提示；组件级浏览器用例因桩了 `navigator.clipboard` 而误判通过。已修正为优先 `window.desktop.writeClipboardText`，缺失或失败时回退 `navigator.clipboard.writeText`，两条路径均失败时 `toast.error("复制失败，请重试")` 且不切换成功态；共享 `CopyButton`（助手回复 / 错误详情）同步修复，成功态仍保持 `text-success` 绿色 |
