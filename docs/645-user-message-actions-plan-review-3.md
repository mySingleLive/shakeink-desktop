# 645 用户消息操作技术方案 · 独立复审报告（第三轮）

> 审核对象：`docs/645-user-message-actions-plan.md`（第二轮修订）
> 依据：`docs/645-user-message-actions-plan-review.md`、`docs/645-user-message-actions-plan-review-2.md`
> 审核方式：独立子代理静态核对源码，未修改任何文件、未运行构建或测试
> 结论：**不通过**（P0-2、P0-1 已闭环；P0-4 接近闭环但仍有一个条件未写清；第二轮修订还引入了 D16 与接口契约的矛盾）

## 一、总体结论

D15 的三类处理与源码中审批副作用的触发位置一致，`turn.status` 的同步逻辑也成立；`sendText` 改为由内部单一位置回填，方向正确，但没有限定「草稿为空且会话仍属于当前归属」；3.1 的严格契约没有字段用来区分编辑路径，导致 D16 的服务端分支无法触发。

## 二、残余 P0 闭环核对

| 项 | 修订处理 | 核对结论 | 残余问题 |
| --- | --- | --- | --- |
| P0-2 | 1.3 与 3.2⑦：①排除含 `storyApproval / contentApproval` 的 question，恢复 `pending`、`turn.status → waiting_user`、清空 `response*`；过期判断使用 `navigationContextHash`；②置为 `skipped` 且保持 `status` 不变；D16 走② | **闭环**。question 始终按 `action=answer` 置为 `answered`（`chat-turn.ts:230,304`）；审批副作用仅在 `chat-turn.ts:291-295`（`story-workflow.ts:531`、`story-content-approval.ts:36-44`）；`approved` 只来自 planApproval；`navigationContextHash` 比对在 `chat-turn.ts:170`（方案标为 `:169`，偏移 1 行） | 没有会遗漏的审批分支。注意 storyNavigation 重新回答时仍会执行 `consumeStoryTask` 写 approvals / version（`story-task.ts:90,206`），需要纳入用例 |
| P0-4 | 4.6：`sendText` 返回 `Promise<boolean>`；未受理时由内部统一回填，提前退出改为 `setDraft(text) + false`；调用方不再 `fillComposer` | **基本闭环**，遵循单一回填点，消除 `text\ntext` 重复回填 | 未写明「仅在主输入框草稿为空且 `stillCurrent` 时回填」：现有 `:1298` 有 `!draft` 守卫；编辑消息时主输入框常有草稿，无条件 `setDraft(text)` 会覆盖旧草稿；会话已切换后回填还会泄漏到其他会话 |
| P0-1 残余 | 4.3④ 在途锁暂存 `requestedConversationId / newConversationRequested`（`ChatPanel.tsx:1131-1133`）；⑤ `owner` 变化时不拉回，`rev` 变化时重新加载并保留草稿；⑥ `findIndex < 0` 时重新加载并保留草稿 | **闭环** | 没有说明「保留草稿」的机制：`loadConversation` 会重置 `draft / draftId`（`use-agent-chat.ts:327`），需要明确先快照再恢复 |

## 三、新引入的问题

1. **D16 无法触发（阻塞）**：3.1 的请求体是严格 `{ messageId }`（`.strict()`），但 3.2⑦ 与 4.6 要求服务端区分「编辑发送路径」并按②处理；接口中没有字段或端点可判别，因此服务端 D16 用例无法构造。需要在契约中增加判别字段（并同步修改 strict 校验），或明确由客户端保证不携带 interaction。
2. `getChatTurn` 移到事务提交后（3.2⑨）：如果它抛错，删除已经提交，但 handler 返回失败，客户端不会截断列表。需要定义兜底逻辑，例如客户端强制重新加载。

## 四、测试用例阶段必须覆盖的高风险点

1. D15 四类分支：普通 question 恢复；含 `storyApproval / contentApproval` 置 `skipped`；planApproval 为 `approved` 置 `skipped`；storyNavigation 过期置 `skipped`；且②中 `status` 保持不变。
2. `sendText` 未受理矩阵：早退、`send` 返回 false、异常，分别与草稿为空、草稿非空、已切换会话组合，验证文本恰好回填一次且不覆盖草稿。
3. 编辑发送全程不得携带 `interaction`（`use-agent-chat.ts:489`）或 `pendingQuestion`。
4. 在途锁：撤回期间切换会话被延后；`owner` 变化时不改界面、不拉回旧会话。
5. 同一毫秒下 `createdAt` 的删除集合（按 `id`）与剩余最新回合判定。
6. storyNavigation 重新回答会重复写入 `StoryWorkflow`（version / approvals）的幂等性。
7. `rev` 变化或 `findIndex < 0` 时重新加载后，草稿保留且列表与服务端一致。
8. 提交后 `getChatTurn` 失败、为 `null` 或无剩余回合时，`pendingQuestion / pendingPlan` 的清理与错误处理。

## 五、VERDICT

VERDICT: FAIL（P0-4 回填条件与 D16 契约判别缺失，阻塞用例阶段；未修改任何文件，未运行构建或测试，全部为静态核对）
