# 645 · 用户消息内容框改版与消息撤回 · 调研

> 状态：调研完成，待 UI 设计稿审核（`design/user-message-actions/index.html`）
> 范围：AI 对话界面「用户消息内容框」的视觉改版 + 气泡下方操作行（时间 / 撤回 / 复制）+ 撤回的服务端回滚与输入框回填
> 本文只记录事实与未决问题，不含实现方案；实现方案在设计稿审核通过后另出技术方案

## 一、目标与需求拆解

| 编号 | 需求 | 性质 |
| --- | --- | --- |
| R1 | 重新设计美化用户消息内容框，可参考 MiniMax Code 的用户气泡 | 视觉 |
| R2 | 发送时间、撤回按钮、复制按钮摆放在气泡下方，仅鼠标悬停该消息时出现 | 视觉 + 交互 |
| R3 | 去掉现有气泡上方的复制图标按钮 | 视觉 |
| R4 | 实现复制按钮逻辑（复制该条用户消息内容） | 功能 |
| R5 | 实现撤回：对话上下文回滚到该消息位置（该消息及其后所有消息与信息全部去掉），并把该消息内容自动填入聊天输入框 | 功能（跨前后端） |
| R6 | 最后一条用户消息新增「编辑」按钮（位于撤回与复制之间）；点击后气泡原地进入可编辑状态，能力与聊天输入框基本一致，右下角「取消」「发送」 | 功能（跨前后端） |

## 二、现状

### 2.1 用户消息框实现

- 组件：`UserMessage`（`src/components/layout/ChatPanel.tsx:217-303`），在消息列表中按 `m.role === "user"` 渲染（`ChatPanel.tsx:1919-1920`）。
- 气泡根节点（`ChatPanel.tsx:259-261`）：`group relative w-fit max-w-[min(78%,640px)] self-end rounded-bubble border border-(--chat-line) bg-chat-surface px-3.5 py-2 text-[13px] leading-[1.65] shadow-1 dark:border-[rgba(255,248,240,0.07)] dark:bg-accent`。圆角令牌 `--r-bubble: 14px`（`src/app/globals.css:110`）。
- 复制按钮：`CopyButton`（`ChatPanel.tsx:346-373`），绝对定位在气泡右上角外沿（`-top-2 right-2`），`opacity-0 group-hover:opacity-100`（`ChatPanel.tsx:263-267`）。逻辑：写剪贴板 → 图标变 `Check` 1.2s（现实现对勾用 `text-success` 变绿，`ChatPanel.tsx:373`；本次改版要求对勾保持原图标颜色，不变绿）。
- 长消息折叠：内容高度 > 170px 时半折叠到 160px，带渐变遮罩与「展开/收起」（`ChatPanel.tsx:238-253,282-303`），锚点补偿 `usePreserveAnchor`（`ChatPanel.tsx:186-213`）。
- 三阶段保存：带暂存批次的消息在气泡内渲染只读芯片 `StagedHistoryChips`（`ChatPanel.tsx:268`；`src/components/chat/StagedChips.tsx:109-127`），正文只显示剥离摘要首行后的用户输入（`ChatPanel.tsx:228-233`）。
- 消息区点击为事件委托，仅响应 `.entity-ref`（`handleMessageAreaClick`，`ChatPanel.tsx:1089-1093`）；新按钮需 `stopPropagation()`。

### 2.2 发送时间：数据源存在，视图层丢弃（关键缺口）

- 数据库 `Message` 有 `createdAt`（`prisma/schema.prisma:1027-1040`，索引 `[conversationId, createdAt]`）。
- 会话详情接口整行下发消息（`desktop/handlers/chat/conversations/[id]/route.ts:35-45`），`createdAt` 随行返回。
- 但 `ChatMessageView`（`src/components/chat/types.ts:62-100`）没有创建时间字段；`toMessageView`（`src/components/chat/use-agent-chat.ts:161-188`）未映射 `m.createdAt`，`startedAt` 只取 `m.attempt.createdAt`（`:181`），而用户消息的 `attempt` 为 `null`，因此用户消息时间恒为 `undefined`。
- 发送时的乐观用户消息（`use-agent-chat.ts:505`）同样无时间字段；服务端受理后由 `X-User-Message-Id` 替换本地 id（`:592-604`）。

**结论：R2 的「发送时间」必须先补视图字段与映射（含乐观消息），不能只改样式。**

### 2.3 消息状态归属

- `messages` 是 `useAgentChat` 内部 `useState`（`use-agent-chat.ts:255`），不在 zustand，ChatPanel 不能直接改；撤回需作为 hook 新增导出函数。
- 会话级状态在 `useChatStore`（`src/stores/chat.ts`）：`conversationId`、`draft`、`isGenerating`、`queuedMessages`、`pendingQuestion`、`pendingPlan`、`suspendedExecution`、`pendingRequest`、`draftAction` 等。

## 三、撤回的服务端链路

### 3.1 数据模型与级联

| 表 | 与消息的关系 | 级联行为 | 删除风险 |
| --- | --- | --- | --- |
| `Message`（`schema.prisma:1027-1040`） | `conversationId` 外键；`turnId`/`attemptId` 为纯标量 | 仅随 `Conversation` 级联；删自身不级联 | 先删会让 Turn/Attempt 变孤儿 |
| `ChatTurn`（`:1300-1320`） | `userMessageId` 标量；`conversationId` 外键 | 随 `Conversation` 级联；删它级联 attempts/requests | 丢失 `interaction`（含 `responseMessageId`）与 `action`（stagedSave 批次） |
| `ChatAttempt`（`:1322-1347`） | `assistantMessageId` 标量 | 随 `ChatTurn` 级联 | 与助手消息脱钩 |
| `ChatRequest`（`:1349-1360`） | 经 `turnId` | 随 `ChatTurn` 级联 | 低 |
| `ChatToolExecution`（`:1362-1380`） | `turnId` 标量，经 `attemptId` | 随 `ChatAttempt` 级联 | 丢失工具回执，续跑无法恢复 |
| `ChatWriteEffect`（`:1382-1393`） | 经 `toolExecutionId` | 随 `ChatToolExecution` 级联 | 仅审计回执，已发生的业务写入不回退（`src/lib/chat-execution.ts:85,102-135`） |
| `AttemptObservation`（`:1395-1406`） | 经 `attemptId` | 随 `ChatAttempt` 级联 | 仅观测 |
| `SopPlan`（`:910-935`）/ `SopNodeRun`（`:941-965`） | 纯标量，无外键 | 不级联 | active 计划残留、节点孤儿 |
| `UsageRecord`（`:1088-1110`） | `turnId`/`attemptId` 标量 | 不级联 | 统计孤儿；`quota.ts:60-90` 还会累加 `user.tokenUsed` |
| `SubAgentRun`（`:865-905`） | `attemptId`/`conversationId` 标量（`src/lib/services/subagent-run.ts:40-50`） | 不级联 | 评审/写作档案残留 |

### 3.2 AI 上下文实际读什么

1. 发消息：`POST /api/chat`（`desktop/handlers/chat/route.ts:63`）→ `beginChatRequest`（`src/lib/services/chat-turn.ts:149`），同一事务建 `ChatTurn`（`:296`）、USER `Message`（`:297`）、`ChatAttempt`（`:302`）、ASSISTANT 占位 `Message`（`:303`）；stagedChanges 写入 `turn.action`（`:256`）。
2. 读历史：只读 `Message` 表（`route.ts:264`，按 `createdAt,id` 升序）。
3. 上下文压缩：`manageConversationContext`（`route.ts:311`）按 `Conversation.summarizedThroughId` 切 live 段（`src/lib/ai/context-compression.ts:191-196`），摘要写回 `Conversation`（`:237-241,295`），并注入 system（`src/lib/ai/chat.ts:46-51,102`）。
4. 归档证据：`loadContextProtection` 扫描 `Message`（`src/lib/ai/context-protection.ts:127-142`），`getConversationEvidence` 按 `Message.id` 回读（`src/lib/ai/tools.ts:2601-2615`）——删掉 Message 后自动消失。

**结论：只删 Message 不够。`Conversation.summary / summarizedThroughId` 若覆盖被撤回区间，被撤回内容仍会通过 system 摘要进入模型，这是最易遗漏的一步。**

### 3.3 现有能力盘点

- 会话路由（`desktop/handlers/chat/conversations/[id]/route.ts`）：GET `:29`、PATCH `:56`、DELETE 整会话 `:105`（实现 `desktop/service/conversation-transfer.ts:119-146`）。
- 回合路由：`/api/chat/turns/[turnId]` GET、`/cancel` POST（`chat-turn.ts:372`）、`/interaction` POST、`/navigation` POST。
- **不存在任何删除/截断单条消息或回滚会话的函数**（全仓无 `message.deleteMany` / `chatTurn.deleteMany`）。可复用原语：会话 phase gate（`desktop/service/conversation-phase.ts:24-50`）、行锁 `lockConversation`（`chat-turn.ts:55`）、事务选项 `CHAT_TRANSACTION_OPTIONS`（`src/lib/chat-execution.ts:21`）。

### 3.4 回滚到某条消息之前，服务端至少要处理

前提：会话无运行中回合（`Conversation.activeAttemptId` 为空）、无 running 的 `SubAgentRun`（参照 `conversation-transfer.ts:102`），全程单事务 + 会话锁。

1. 删除目标及其后所有 `ChatTurn`（级联清 Attempt/Request/ToolExecution/WriteEffect/Observation）。
2. 删除目标及其后所有 `Message`（必须先删 Turn 再删 Message，否则立即产生孤儿且无法按 `turnId` 定位）。
3. 修正 `Conversation.summary / summarizedThroughId / compactionCount`：游标落在被删区间时清空或按剩余消息重算。
4. 重置运行态字段：`activeAttemptId / leaseExpiresAt / cancelRequestedAt / executionEpoch`，必要时 `lastInputTokens`。

风险分类：纯对话记录删除较安全；摘要游标与 `interaction.responseMessageId` 必须同步处理；已写库的小说正文/设定**不会**随记录删除而回退；stagedSave 批次、UsageRecord、SopPlan/SopNodeRun、SubAgentRun 会成为孤儿或语义残留。

## 四、撤回的客户端链路

### 4.1 撤回后必须重置的状态

| 状态 | 位置 | 不清理的后果 |
| --- | --- | --- |
| `messages` 截断到目标消息之前 | `use-agent-chat.ts:255`（需新增 hook 方法） | 界面残留已撤回消息与回复 |
| 生成中禁止撤回 / `isGenerating` | `use-agent-chat.ts:514-529`；`ChatPanel.tsx:1333` | 流式仍写入已删消息、与 reconcile 竞态 |
| 流式帧发布与 execution token | `use-agent-chat.ts:506,592-604`；取消模式 `:352-363` | 迟到增量复活已删消息 |
| `following` 后台轮询 | `use-agent-chat.ts:262,276` | 2s 轮询把撤回的回合拉回 |
| `pendingQuestion` / `pendingPlan` / `suspendedExecution` / `pendingRequest` / `recoveryNotice` | `stores/chat.ts:62-64,106`；`use-agent-chat.ts:269-271`；`ChatPanel.tsx:2055,2065` | 问答面板、计划批准条、「核对上次发送」条残留 |
| `queuedMessages` / `queuePaused` | `stores/chat.ts:108`；`ChatPanel.tsx:1363-1375` | 队列把基于旧上下文的消息发出 |
| `draftAction` | `use-agent-chat.ts:604`；`ChatPanel.tsx:1382,1457` | 残留回合动作串到下次发送 |
| staged changes / `stagedBatches` | `stores/staged-changes.ts:185`（`markSent` 删除批次）；`use-agent-chat.ts:582` | **缺口**：暂存仓无「恢复已发送批次」API，撤回后修改气泡不可恢复 |
| `useStoryActivityStore.activity` | `src/stores/story-activity.ts:4`；`ChatPanel.tsx:1217-1218,1941` | 进度卡仍显示旧草稿态 |
| 选卡面板 `useCardSelection` | `ChatPanel.tsx:1152,1459` | 已撤回回合的候选卡仍接管输入框 |
| SOP 计划缓存 | `SopPlanCard.tsx:63,73`；`ChatPanel.tsx:1043-1047` | 吸顶条/进度面板显示旧计划 |
| 输入历史 `inputHistory` | `ChatPanel.tsx:948-950` | ↑ 历史仍含撤回文本 |

`draft` 经 `useChatStore.subscribe` 自动持久化到会话草稿，回填 `setDraft` 后无需额外落盘。

### 4.2 输入框回填

- 现有单向同步链可直接复用：`setDraft`（`stores/chat.ts:182`）→ ChatPanel 监听 `draft`（`ChatPanel.tsx:1554-1564`）→ `renderDraftIntoEditor`（`src/components/chat/composer-editor.ts:383-415`，会把 `@[组/名]` 还原为芯片、`\n` 转 `<br data-composer-break>`）。
- 边界：① 目标文本与当前 `draft` 相同时 effect 会短路（`ChatPanel.tsx:1560`），需要强制刷新；② 重建 DOM 后光标丢失，需在 effect 之后聚焦并把选区置末（可借鉴 `composer-editor.ts:331-373` 的 `range.collapse`）；③ contenteditable 仅在 `canSend` 时可编辑（`ChatPanel.tsx:2129`）；④ 文本中恰好匹配 `MENTION_TOKEN_RE`（`composer-editor.ts:25-29`）的普通字符会被误当提及，必要时用 `insertPlainDraftAtCaret`（`:322-329`）。
- 回填内容应取 `displayContent`（剥离 stagedSave 摘要首行后的用户实际输入，`ChatPanel.tsx:228-233`）。

### 4.3 可复用部件

| 部件 | 位置 | 说明 |
| --- | --- | --- |
| `UserMessage` | `ChatPanel.tsx:217-303` | 根节点已是 `group relative ... self-end`，底部操作行放进同一 `group` 即可复用 hover；命名组（`group/msg`）可避免与内部 group 互相触发（参照 `ChatPanel.tsx:439-443,692-696`） |
| `CopyButton` | `ChatPanel.tsx:346-373` | 复制 + `Check` 1.2s 逻辑可直接复用；现有 `border bg-popover size-[22px]` 样式需加无边框文字按钮变体 |
| 折叠/锚点 | `ChatPanel.tsx:238-253,282-303`；`usePreserveAnchor:186-213` | 只依赖气泡内容容器，新增底部行不影响；`data-mid` 需保留 |
| `StagedHistoryChips` | `StagedChips.tsx:109-127` | 撤回回填时取 `displayContent` |

## 五、测试现状与落点

- 单测/集成：`npm test`（`package.json:6`）。相关既有：`tests/unit/chat-hook-review.test.ts`（esbuild 转译 `use-agent-chat.ts` + 受控 store 替身）、`chat-message-tone.test.ts`、`conversation-chat-lifecycle.test.ts`。
- 浏览器真实组件：`tests/browser/chat-message-tone.test.ts` 用 esbuild 内联夹具挂载真实 `ChatPanel` + 真实 Tailwind + `playwright-core` Chromium，仅 mock `/api/*`；可复用其夹具测 hover 显示、回填与撤回。
- 未确认：浏览器测试未纳入 `package.json` 聚合脚本，执行入口需在技术方案阶段确定。

## 六、编辑最后一条用户消息（R6）

### 6.1 范围规则

- 编辑按钮只出现在「当前会话最后一条 `role === "user"` 的消息」上，不论其后是否还有助手回复；撤回或编辑发送后，按钮随之转移到新的最后一条。
- 已有先例可参照：「重发」按钮取最后一条用户消息重发（`ChatPanel.tsx:1500-1502`）。
- **已确认**：编辑态气泡等宽（左右边缘与下方 AI 输入框对齐），位置与底部保持原位，不向输入框方向延伸。

### 6.2 编辑态可复用的输入框能力

聊天输入框是 contenteditable + 原子提及芯片，实现集中在 `src/components/chat/composer-editor.ts`，可直接复用的导出：

| 能力 | 导出 | 位置 |
| --- | --- | --- |
| 草稿渲染进编辑器（含 `@[组/名]` 还原为芯片、换行） | `renderDraftIntoEditor` | `composer-editor.ts:383` |
| 光标处插入草稿 / 纯文本 / 提及芯片 | `insertDraftAtCaret` / `insertPlainDraftAtCaret` / `insertMentionChip` | `:331` / `:322` / `:280` |
| 编辑器转纯文本、选区文本、光标偏移 | `editorToText` / `selectedEditorText` / `getCaretTextOffset` | `:131` / `:164` / `:206` |
| 光标处提及查询 | `getMentionAtCaret` / `filterMentionGroups` | `:418` / `:431` |
| 选区删除 | `deleteDraftSelection` | `:375` |

接线方式参照 `ChatPanel.tsx:2128-2245`：`onInput` 同步、`onKeyUp/onClick` 更新提及、`onPaste/onCut/onDrop` 走纯文本与芯片插入、`onKeyDown` 处理提及弹窗导航与发送。可编辑条件 `canSend = recoveryStatus === "ready" && !creatingNovel`（`ChatPanel.tsx:932`）。默认 Enter 发送、Shift+Enter 换行，桌面端实际以已提交快捷键为准（`ChatPanel.tsx:1709-1710,2241-2243`）。

需要新增的适配：① 提及弹窗（`MentionPopup`）目前锚定输入框，气泡内编辑需要独立锚点；② 气泡内编辑器的粘贴/拖拽策略需明确（见 D10）；③ 编辑态下操作行隐藏，取消（Esc）必须完全恢复原样、不产生任何记录；④ 右键菜单无需新组件（见 6.5）。

### 6.3 服务端影响

- **已确认采用「替换该消息并重新生成后续」**：等同撤回回滚 + 一次新发送，可完全复用第三节的回滚链路与第四节的客户端状态重置清单，不需要新的写接口。
- （未采用）若采用「只改这条消息的文字、保留其后回复」：需要新增消息内容更新接口，并额外处理该消息已进入历史、可能已进入 `Conversation.summary` 摘要、且其后的助手回复基于旧内容生成的一致性问题（后续回复与新内容不匹配）。

### 6.4 客户端状态

- 进入编辑态：需与撤回一致的忙状态判断（生成中 / 排队 / 待回答时禁用，D11）。
- 发送后：与撤回相同，需重置第四节列出的全部状态，并让编辑按钮转移到新的最后一条用户消息。
- 取消：不写任何数据，仅恢复气泡原 DOM 与文本。
- **已确认**：编辑期间被编辑消息之后的 AI 回复保持原样显示（不隐藏、不变淡），回滚发生在点「发送」时。

### 6.5 编辑态右键菜单（沿用 AI 输入框的自绘文本菜单）

- **菜单是全局安装的**：`installTextContextMenu`（`src/lib/desktop/text-context-menu.ts:21`）在 document 捕获阶段拦截所有 `contextmenu` 并 `preventDefault()`（源码注释：任何右键都不得回落到操作系统 / 浏览器原生菜单），安装入口在 `src/components/desktop/DesktopCommandController.tsx:52`。因此不存在「气泡内退回系统菜单」的可能，只要来源被识别即可。
- **来源识别**（`textContextSourceAt`，`src/lib/desktop/text-context-selection.ts:5-12`）：`input/textarea` → 控件；`.chat-composer-editable` → 输入框（芯片感知）；`[contenteditable="true"|"plaintext-only"]` → 普通可编辑来源；`[data-text-preview]` / `[data-text-input]` → 预览 / 输入。
- **要与输入框完全一致，编辑器应带 `chat-composer-editable` 类（并配 `data-text-input`）**，这样才会走芯片感知的路径：文本取 `selectedEditorVisibleText` / `selectedEditorText`、删除走 `deleteDraftSelection`（`text-context-selection.ts:40-41,61`）、粘贴走 `pasteComposer`（`src/lib/desktop/native-text-edits.ts:6,21-33`）、命令域归为 composer（`src/lib/desktop/command-scope.ts:6`）。已有同类先例：`src/components/chat/RevisionComposer.tsx:230-232`、`src/components/content/selection-ai/SelectionRequestBox.tsx:164-165`。
- **菜单结构与样式**：宿主 `src/components/desktop/TextContextMenuHost.tsx` 用 `MenuSurface / MenuItem / MenuSeparator` 渲染并标记 `data-text-context-menu="true"`；分组固定为 引用到对话 ｜ 撤销 / 重做 ｜ 剪切 / 复制 / 粘贴 / 粘贴为纯文本 / 删除 / 全选；样式取 `.ui-menu*`（`src/app/globals.css:2203-2364`：浮层 `--popover` + `--menu-shadow`、项高 28px、圆角 6px / 4px、禁用项 0.4 透明度）；快捷键提示来自已提交绑定（`DesktopCommandController.tsx:51`）。
- **关闭与会话租约**：Esc、点击外部、滚动、失焦、缩放均关闭；菜单打开期间按键由宿主处理，不应误触发编辑态的 Esc 取消（`text-context-menu.ts:49-57`）；右键按下不折叠选区（`protectTextContextMouseDown`）。
- **结论**：编辑态右键菜单不需要新组件，编辑器带 `chat-composer-editable` 即可；「引用到对话」在编辑态的落点已确认（D14）：追加到下方 AI 输入框草稿，不改动被编辑的消息。

## 七、待决策问题（设计稿审核时确认）

| 编号 | 问题 | 建议 | 理由 |
| --- | --- | --- | --- |
| D1 | 撤回是否连带撤销该消息之后 AI 已写入的小说正文/设定？ | 不撤销，只回滚对话上下文 | 正文撤销需走版本回退，不可逆且与「撤回消息」语义不同；需在撤回后提示「正文修改保留」 |
| D2 | 撤回是否二次确认？ | 不弹确认，撤回后 toast「已撤回 N 条消息」 | 内容回填输入框可重发；但涉及删除多条记录，需在 UI 明示影响范围 |
| D3 | 生成中 / 有排队消息 / 问答面板待回答时能否撤回？ | 禁用撤回按钮，悬停提示原因 | 与服务端「会话忙」前提一致，避免流式与回滚竞态 |
| D4 | 摘要游标落在被撤回区间时如何处理？ | 清空 `summary` 与游标 | 宁可丢失压缩记忆，也不让被撤回内容经摘要残留 |
| D5 | 带 stagedSave 暂存批次的消息撤回后，批次如何处置？ | 待定：恢复为可编辑暂存 / 直接丢弃 | 客户端暂存仓无恢复 API（`stores/staged-changes.ts:185`），服务端副本在 `turn.action` |
| D6 | 输入框回填：覆盖现有草稿还是追加？ | 输入框为空则直接填入；已有草稿则追加在末尾 | 覆盖会丢掉用户未发送内容 |
| D7 | 时间显示格式 | 当天 `HH:mm`；跨天「昨天 HH:mm」/「M月D日 HH:mm」；悬停 title 显示完整时间 | 与截图一致且信息足够 |
| D8 | `UsageRecord` / `SubAgentRun` / `SopPlan` / `SopNodeRun` 是否随回滚清理？ | UsageRecord 保留（计费事实）；其余保留但需接受孤儿引用 | 清理会破坏用量对账与评审档案 |
| D9 | 编辑后点「发送」的语义？ | **已确认**：替换该消息并重新生成后续（等同撤回该条及其后全部，再发送编辑后的内容） | 其后的助手回复基于旧内容生成，只改文字会造成上下文不一致；且可复用撤回链路 |
| D10 | 编辑态的输入能力范围？ | 与输入框一致：多行、@ 提及芯片、粘贴纯文本、快捷键；不支持附件 / 图片拖入 | 气泡内空间有限，附件拖入会与消息区拖拽冲突 |
| D11 | 生成中 / 忙状态能否编辑？ | 与撤回一致，禁用编辑按钮并提示原因 | 避免编辑发送与流式生成竞态 |
| D12 | 带暂存批次（三阶段保存）的消息能否编辑？ | 可编辑文字，批次处置与 D5 一致 | 编辑只改文字，批次属于已发送的修改数据 |
| D13 | 编辑态的宽度、位置与其后消息的处理？ | **已确认**：气泡等宽、左右与下方 AI 输入框对齐，位置与底部不动；编辑期间其后的 AI 回复保持显示，点「发送」时才回滚移除 | 等宽便于长文本编辑；回滚集中在发送时，取消无需恢复已隐藏内容 |
| D14 | 编辑态右键菜单里的「引用到对话」如何处理？ | **已确认**：追加到下方 AI 输入框草稿，不改动被编辑的消息 | 与全局「引用总是进入当前草稿」的规则一致 |

## 八、结论

1. 视觉改版（R1–R3）改动集中在 `UserMessage` 与 `CopyButton`，风险低。
2. 发送时间需要先补 `ChatMessageView.createdAt` 与 `toMessageView` 映射（含乐观消息），属于 R2 的前置改动。
3. 撤回（R5）是本次的主要工作量：服务端需新增「按消息截断会话」的接口与事务（删除 Turn → 删除 Message → 修正摘要游标 → 重置运行态），客户端需新增 hook 方法并重置十余项跨 store 状态，且存在 stagedSave 批次无法恢复的缺口。
4. 编辑（R6）已确认采用「替换并重新生成后续」语义，可完全复用撤回链路，不需要新的写接口；额外工作量主要在气泡内编辑器的接线与提及弹窗锚点。
5. D9、D13、D14 已确认；仍需确认 D1（是否撤销正文）与 D5（暂存批次），二者直接决定技术方案范围；D2/D3/D4/D6/D7/D8/D10/D11/D12 暂按建议口径。
