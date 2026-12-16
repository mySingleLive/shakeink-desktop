# 645 用户消息操作技术方案 · 独立审核报告

> 审核对象：`docs/645-user-message-actions-plan.md`（首版）
> 审核方式：独立子代理静态核对源码，未修改任何文件、未运行构建或测试
> 结论：**不通过（修订 P0 后可复审）**

## 一、总体结论

方案的架构方向成立：服务端行锁事务 + 先删回合后删消息、路由走迁移清单生成、组件抽离与复用既有 composer 能力，均与源码核对一致，也未发现违反 `AGENTS.md`。但存在 4 项 P0：

1. 客户端归属校验在方案自身调用序列下必然失败（服务端已删数据而客户端丢弃结果，状态永久分歧）；
2. D15 只改 `interaction.state` 不足以让问答面板复现，且对已批准交互有重复批准风险；
3. `lockConversation` 未导出，无法复用；
4. 编辑发送第二阶段静默失败会丢失已撤回的消息文本。

修订面集中，其余为行号 / 路径与遗漏项。

## 二、必须修正项（P0）

1. **`withdrawMessage` 归属校验自相矛盾**：`ChatExecutionController.cancel()` 无条件 `this.generation++`（`src/lib/chat-stream.ts:135`，`revision` 即 `generation`，`:138`）。方案 4.3 第 2 步先记 `execution.revision`，第 3 步调 `execution.cancel()`，第 5 步再比较「未变」，必然不等 → 抛出「会话已切换」并丢弃结果，但服务端已提交删除。改为：先 `cancel()` 后再取基准 revision（或不再 cancel，仅校验 `owner` 与 `following` 为空），并明确「请求在途时禁用会话切换」。
2. **D15 方案不完整且不安全**：服务端与客户端都以 `turn.status === "waiting_user"` 为待答前提（`src/lib/services/chat-turn.ts:237-238,471`、`src/components/chat/use-agent-chat.ts:111,273`、`src/lib/services/story-task.ts:257`）。残留回合被回答时已被置 `succeeded`，只把 `state` 改回 `pending` 会形成「面板不显示、又不阻塞新发送、且不可消费」的僵死状态。且 `state === "approved"` 的 `planApproval / storyApproval / contentApproval` 已产生副作用（D1 保留正文），恢复 `pending` 有二次批准 / 内容版本冲突风险。另：客户端 4.4 把 `pendingQuestion / pendingPlan` 清空，撤回响应不带 `turnState`，即使服务端恢复也不会即时显示。
3. **`lockConversation` 并非导出函数**（`src/lib/services/chat-turn.ts:57` 为模块私有 `async function`），新文件 `src/lib/services/chat-withdraw.ts` 无法调用；改动清单未列 `chat-turn.ts`。需在清单中明确「导出 `lockConversation`（含 `Tx` 类型）」或抽公共模块。
4. **编辑发送失败路径缺口**：D9 为「先撤回后 `sendText`」。`sendText` 在无可用模型 / 忙时静默 `return`（`src/components/layout/ChatPanel.tsx:1259-1263`），而撤回已不可逆。需：发送按钮同时以 `canSend && hasLiveModel()`（`:911,932`）门控；`send` 未受理时把编辑文本回填草稿并 toast（参考 `:1290` 现有回填语义）；正文长度按 `CHAT_MESSAGE_MAX` 预检。

## 三、建议改进项（P1）

- **路径错误**：`composer-history.ts` 实际位于 `src/lib/desktop/composer-history.ts:2`，非 `src/components/chat/`；`seed` 对已存在 key 不覆盖已核实（`:5`），新增移除方法是必要的。
- **快捷键归属未落到改动**：`ai.send`（`ChatPanel.tsx:1696`）不判断焦点，`ai.newline`（`:1697`）直接 `focus()` 主输入框并插入换行。若焦点在气泡编辑器内按 Enter，会发送主输入框草稿而非提交编辑。需在 4.6 / 改动清单写明：编辑态时让出 `ai.send / ai.newline / ai.clear / ai.history*`（或 `enabled` 排除 `[data-message-editor]` 内焦点），并为 `MessageEditor` 注册 Enter / Esc 与提及导航（桌面端 `keydown` 直接 return，见 `RevisionComposer.tsx:191,255`）。
- **忙状态 / 禁用清单**：客户端未把 `following` 非空（`use-agent-chat.ts:262,536` 后台轮询）列入禁用；此时服务端可能仍有 `activeAttemptId`，只会 409。建议按钮禁用与 hook 前置校验都包含 `following !== null`。
- **消息集一致性**：`setMessages` 截断时 `findIndex < 0` 直接返回 `prev`，但服务端已删除，应触发 `loadConversation` 兜底。另会话详情 GET 仅按 `createdAt` 升序（`desktop/handlers/chat/conversations/[id]/route.ts:39`），而删除判定与发消息历史用 `createdAt, id`（`desktop/handlers/chat/route.ts:264`），同毫秒场景建议 GET 也补 `id` 次序保持一致（同事务内 `now()` 相同是常态）。
- **D8 的用户可见后果**：删除回合后，`SopPlan(status="active")` 仍在 `ActivePlanBar`（`ChatPanel.tsx:1867,1071`）显示，`Conversation.lastInputTokens / lastMaxStepInputTokens` 等观测值残留；建议方案明确「保留 active 计划」为已接受后果，或至少置 `superseded`。
- **编辑态生命周期**：未写「切换 / 重载会话、撤回其他消息时自动退出编辑态并丢弃编辑文本」；建议把 `editingId` 复位列入 4.4 清单。
- **回填实现细节**：4.5 第 3 步直接改 `ChatPanel` 内部 `lastSyncedRef` 可行但破坏封装；建议封装为 ChatPanel 自有函数 `fillComposer(text)`，并明确 `MENTION_TOKEN_RE` 命中时的产品口径（还原为芯片是否可接受）。
- **无障碍**：隐藏行用 `opacity-0 + pointer-events-none`，Tab 仍可聚焦（依赖 `focus-within` 揭示，可接受）；禁用的撤回 / 编辑按钮需同时有 `aria-label` / `aria-disabled`，仅 `title` 对读屏不可靠。
- **其他行号**：`ChatPanel.tsx:372`（非 373）为 `text-success`；`:1500-1501`（非 1501-1502）为 `lastUser`；`CHAT_TRANSACTION_OPTIONS` 在 `chat-execution.ts:33`（非 `:21`）；`chat-turn.ts:47-55` 实际使用处为 `:43-52`。`npm test` 不含 `tests/browser/*.test.ts`（`package.json:6`），全量验收口径需写明浏览器用例的执行命令。

## 四、事实核对结果

| 方案引用 | 实际核对 | 结论 |
| --- | --- | --- |
| `chat-turn.ts:57` `lockConversation` FOR UPDATE + 归属 → 404 | 行为一致，但为**未导出**模块私有函数 | 部分准确（P0-3） |
| `chat-execution.ts:21` `CHAT_TRANSACTION_OPTIONS` | 实际在 `:33` | 行号错误 |
| `chat-turn.ts:47-55` 事务用法 | `selectMissingReviewModel` 43-52 | 基本准确 |
| `desktop/handlers/chat/route.ts:264` 历史 `createdAt, id` 升序 | 一致 | 准确 |
| `schema.prisma:1343,1358,1376,1390,1404` 级联 | ChatAttempt / ChatRequest → Turn，ToolExecution → Attempt，WriteEffect → ToolExecution，Observation → Attempt 完全对应 | 准确 |
| `text-context-selection.ts:8` 命中 `.chat-composer-editable` | 一致，且优先于通用 contenteditable | 准确 |
| `use-agent-chat.ts:161-188,255,262,277-285,353-355,481,505,603-604,802` | 逐条核对一致；`:603-604` 对象展开保留 `createdAt` | 准确 |
| `ChatPanel.tsx:217-303,263-267,932,1560,1691-1710,1919-1920` | 一致 | 准确 |
| `ChatPanel.tsx:373` `text-success` / `:1501-1502` `lastUser` / `:944-950` | 实际 `:372` / `:1500-1501` / `:944-947` | 轻微偏移 |
| `src/components/chat/composer-history.ts` | 实际 `src/lib/desktop/composer-history.ts` | 路径错误（P1） |
| `chat-stream.ts:123-138` `execution.cancel()` | 实际 `src/lib/chat-stream.ts:123-138`；`cancel()` 递增 generation | 引用对，但与 4.3 第 5 步冲突（P0-1） |
| `RevisionComposer.tsx` / `MentionPopup.tsx:112-120,158-174` / `composer-editor.ts:322-329` | marker 在 159-165、MenuSurface 169；`insertPlainDraftAtCaret` :322；桌面端 keydown 直接让出 | 基本准确 |
| `dispatcher.ts:46,143` conversation 作用域绑定 | 一致；`bind(conversationId, invoke)` 串行化 | 准确 |
| `migration-map.json` title 条目 + `generate-routes.mjs` 前缀判定 | 前缀 `/api/chat/conversations/[id]` → `conversation`；title 条目字段格式一致；仓库无 `src/app/api` 实体目录 | 准确 |
| `conversation-transfer.ts` busy 判定 | `activeAttemptId` + `subAgentRun.status='running'` | 准确 |
| `stores/chat.ts:58-64,106,108`、`story-activity.ts:4`、`use-card-selection.ts:26-28`、`SopPlanCard.tsx:60-76` | 字段 / 导出位置一致 | 准确 |
| 测试夹具（hook / handler / browser / adapter / PGlite 集成） | 均存在；`tests/integration/review-model-selection.test.ts:108` 已用 PGlite 跑带行锁的服务层事务，路径可行；hook 夹具的 `useState` 桩单次求值，`messages` 确需改为可变读取器 | 可行 |

## 五、D15 及其他待确认项的独立意见

- **D15 建议采用「混合策略」**：
  1. 仅当残留回合 `interaction.kind === "question"`、`state === "answered"` 且 payload 仍可消费（例如普通 `askUserQuestion` 无疑似过期字段；`storyNavigation` 需 `contextHash` 仍匹配）时，恢复为 `state: "pending"`，同时把 `turn.status` 从 `succeeded` 改回 `waiting_user`，清空 `responseTurnId / responseMessageId / responseHash`；
  2. 对 `state === "approved"`（计划 / 故事 / 内容批准）或 payload 已过期者，不恢复 `pending`，置 `state: "skipped"`（或清除 `interaction`），因为副作用已按 D1 保留，重复批准会与当前内容版本冲突甚至重复应用；
  3. 撤回响应应附带最新剩余回合的 `turnState`（或客户端成功撤回后 `loadConversation` / `applyTurnState`），否则 4.4 清空 `pendingQuestion` 后重问面板不会即时出现。
- 其余 D1–D12 口径与源码、设计稿一致，无异议；D6 的追加方式与主输入框「引用到对话」已有先例（`ChatPanel.tsx:1782-1800` 用 `\n\n` 追加，方案用 `\n` 拼接可接受但可与引用保持一致口径）。

## 六、可以保留的部分

- 服务端：会话行锁 + `CHAT_TRANSACTION_OPTIONS` 事务、三步忙检查、按 `createdAt, id` 且 `id >= target.id` 判定删除集合、按消息 id 圈定回合、**先删回合后删消息**（级联链已核实准确）、摘要游标命中才清空并保留 `compactionCount`、不动业务正文与 `UsageRecord / SubAgentRun`、不动运行态字段。
- 路由：新路径只进 `docs/migration-map.json` 并由 `scripts/generate-routes.mjs` 生成 `routes.generated.ts`（不手改、不建 `src/app` 实体文件、无 HTTP 监听），`conversation` 作用域由既有分发器自动绑定工作区。
- 客户端：`UserMessage` 按命名组 `group/msg` 抽为 `src/components/chat/UserMessage.tsx`、折叠 / 锚点 / `data-mid` 随迁、删除用户气泡上方 `CopyButton`、编辑按钮仅 `lastUserId` 且要求带 `turnId`；`MessageEditor` 复用 `RevisionComposer` / `MentionPopup` / `composer-editor` 并带 `chat-composer-editable` 自动命中自绘菜单（且 `text.quote` 的目标已注册为主输入框草稿，`text-context-menu.ts:100`，D14 无需新组件）；D6 追加不覆盖草稿、`lastSyncedRef` 短路处理、回填文本取 `displayContent`；`createdAt` 映射与乐观消息 `Date.now()`；`inputHistory` 增加移除方法；测试分层与 TDD 顺序符合约定。

**未执行说明**：审核方未修改任何文件、未运行构建或测试；以上均为源码静态核对结论。未发现违反 `AGENTS.md` 的条款。
