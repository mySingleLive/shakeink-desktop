# 645 用户消息操作技术方案 · 独立复审报告（修订版）

> 审核对象：`docs/645-user-message-actions-plan.md`（修订版）
> 依据：首版审核报告 `docs/645-user-message-actions-plan-review.md`
> 审核方式：独立子代理静态核对源码，未修改任何文件、未运行构建或测试
> 结论：**不通过**（P0-1、P0-3 已闭环；P0-2、P0-4 仍未闭环）

## 一、总体结论

修订已明确「先 `cancel()` 再取基准、不一致时兜底」，补上 D15 的 `turn.status` 与 `turnState` 回传；`lockConversation` 导出可行，发送门控符号也属实。但 D15 分支①会把 `storyApproval / contentApproval` 审批题一并恢复为 `pending`，重答会再次触发审批副作用；P0-4 无法判定 `sendText` 实际结果，且其回填与既有 `:1298` 回填叠加会造成草稿重复。

## 二、P0 闭环核对

| P0 | 修订版处理 | 核对结论 | 残余问题 |
| --- | --- | --- | --- |
| P0-1 | 4.3：先 `cancel()` 再取 `owner / rev`；不一致时不改界面，改 `loadConversation` | **已闭环**（`chat-stream.ts:135,138` 属实；`rev` 取于 cancel 后自洽） | 兜底 `loadConversation` 会重置 `draft / draftId`（`use-agent-chat.ts:327`），且 `owner` 已变时把用户拉回旧会话；「在途禁用会话切换」未落到改动清单（`ChatPanel.tsx:1132` 在 `requestedConversationId` 变化即加载，应在此加锁或延后） |
| P0-2 | D15 三类＋清空 `response*`＋`turnState` / `applyTurnState` | **未闭环**：`getChatTurn`（`chat-turn.ts:352-367`）确返回 `turn.status / interaction` 与 `recovery.latest`，客户端判定（`use-agent-chat.ts:111,273`）衔接成立 | 分支①仅按 `kind=question && state=answered && payload 可消费`，但 `storyApproval / contentApproval` 也是 question+answered（`chat-protocol.ts:49-50`、`chat-turn.ts:230,291-295,304`），重答会再执行 `approveStoryVersion` / `acceptStoryContentApproval`（`story-workflow.ts:531`、`story-content-approval.ts:36-44`，operationId 带新 messageId），正是要避免的二次批准；`state=approved` 仅 planApproval 产生。②需显式纳入这两类 payload，并写明过期判定用 `navigationContextHash`（`chat-turn.ts:169`） |
| P0-3 | 导出 `lockConversation`（含 `Tx`） | **已闭环**：`chat-turn.ts:57` 私有、`:26` `type Tx`；`ChatProtocolError` 已导出（`:25`），纯增量导出无调用方影响 | 无 |
| P0-4 | 门控 `canSend && hasLiveModel()`、`CHAT_MESSAGE_MAX`、失败 `fillComposer`＋toast | **未闭环**：`hasLiveModel`（`:911`）、`canSend`（`:932`）、`CHAT_MESSAGE_MAX`（导入 `:136`）均属实 | `sendText` 返回 `void`（`:1259-1307`），无法区分静默 `return`（`:1261-1262`）、`send` 返回 `false`（`:1298` 已 `setDraft(text)`）与成功；无条件 `fillComposer` 会在成功时把文本塞回草稿，或与 `:1298` 叠成 `text\ntext`。需返回 accepted / outcome，仅早退时回填 |

## 三、P1 核对

| P1 | 核对结论 |
| --- | --- |
| 路径 `src/lib/desktop/composer-history.ts`、`seed` 不覆盖（`:5`） | 已处理，属实 |
| `text-success`（`:372`）、`lastUser`（`:1500-1501`）、`CHAT_TRANSACTION_OPTIONS`（`:33`）、事务用法（`:43-52`）、`MentionPopup` | 已处理，属实 |
| 快捷键让出 `ai.send / newline / clear / history*`（`:1696-1697,1704-1706`） | 已处理，属实 |
| 忙状态补 `following`、D8 后果、`editingId` 生命周期、`aria-disabled`、浏览器用例单独执行（`package.json:6`） | 已处理 |
| 残余 | ① 3.2 第 9 步把 `getChatTurn` 留在「事务内」步骤，实为再开 `db.$transaction`（`chat-turn.ts:353`），必须事务提交后调用并回传 `latestRemainingTurnId`；② 行号偏差：GET 排序实为 `:38` 非 `:39`，回填语义实为 `:1298` 非 `:1290` |

## 四、修订引入的新问题

1. **失败回填重复**（见 P0-4）：`sendText` 内部 `:1298` 已回填，方案又调 `fillComposer` 追加。
2. **兜底拉回 / 草稿被覆盖**（见 P0-1）：请求在途切会话触发 `loadConversation` 竞态，兜底再拉回旧会话。
3. **编辑「回答消息」语义未定义**：撤回最后一条回答消息时，D15 恢复 `pendingQuestion`，随后 `sendText` 会自动带上该 interaction（`use-agent-chat.ts:489`），编辑文本被当作重答；若为 `storyNavigation` / 选项题可能不匹配。需明确是否携带或一律不带。

## 五、新增引用事实核对

| 引用 | 实际 | 结论 |
| --- | --- | --- |
| `chat-stream.ts:135,138` | cancel 递增 generation、`get revision` | 准确 |
| `chat-turn.ts:57` / `:352` / `:237-238,471` | lockConversation / getChatTurn / waiting_user 判定 | 准确 |
| `use-agent-chat.ts:111,273,262,802` | 判定与返回对象 | 准确 |
| `story-task.ts:257` | waiting_user + pending 校验 | 准确 |
| `chat-protocol.ts:57-66` | `ChatInteraction` | 准确 |
| `ChatPanel.tsx:911,932,1259-1263,1696-1697` | hasLiveModel / canSend / sendText / 命令 | 准确 |
| `ChatPanel.tsx:1290` | 回填在 `:1298` | 偏移 8 行 |
| `[id]/route.ts:16-26` / `:39` | 鉴权归属准确；排序在 `:38` | 轻微偏移 |
| `db.ts:5`、`chat-execution.ts:33,85,102-135`、`package.json:6` | 一致 | 准确 |

## 六、进入测试用例阶段的前提

1. D15 分支①排除含 `storyApproval / contentApproval` 的 question（归② `skipped`），并写明 `storyNavigation` 过期判定与②分支保持 `succeeded`。
2. `sendText` 返回受理结果，明确唯一回填点，消除与 `:1298` 的重复。
3. 明确在途锁落点（`ChatPanel.tsx:1131-1133` 延迟 / 拦截 `requestedConversationId`）；兜底仅在会话未切换时执行且不覆盖草稿。
4. 3.2 第 9 步改为事务提交后调用 `getChatTurn`；修正 `:1290` → `:1298`、`:39` → `:38`。
5. 写明编辑回答消息时是否携带恢复的 interaction 及测试覆盖。

**VERDICT: FAIL**（P0-2、P0-4 残余；未发现环境 / 工具阻塞，全部为静态核对）
