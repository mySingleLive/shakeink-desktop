# 645 用户消息操作技术方案 · 独立复审报告（第四轮）

> 审核对象：`docs/645-user-message-actions-plan.md`（第三轮修订）
> 依据：`docs/645-user-message-actions-plan-review.md`、`-review-2.md`、`-review-3.md`
> 审核方式：独立子代理静态核对源码，未修改任何文件、未运行构建或测试
> 结论：**不通过**（仅差 D16 接线闭环）

## 一、总体结论

`turnState` 兜底与草稿保留已闭环；回填条件已写明但存在一处与现有代码语义的残余；D16 的 `mode` 只落到服务端契约（方案 `:69`、`:92`），未接入客户端调用链与服务层签名，真实编辑发送流程仍会触发 D16 要避免的行为，且服务层集成测试（`:181`）按现有签名无法构造。

## 二、四项修复核对

| 项 | 结论 | 残余问题 |
| --- | --- | --- |
| 1 回填条件（`:172`） | 基本闭环 | 三种分支已写明且不覆盖旧草稿，与 `ChatPanel.tsx:1298` 的 `!accepted && stillCurrent() && !draft` 方向一致。但 `sendText` 调 `send` 前已执行 `draft: ""`（`ChatPanel.tsx:1293`），失败时不会恢复草稿；因此「草稿非空 → 追加」只在 `await` 期间用户补输草稿时才可能成立。另 `:172` 用 `draft + "\n" + text`，与 4.5（`:156`）`trimEnd` 口径略有出入 |
| 2 D16 契约判别 | **未闭环** | `mode?` 已加入严格校验，3.2⑦ 已按 `mode === "edit"` 走②分支。但改动清单签名 `withdrawChatMessages(userId, conversationId, messageId)` 无 `mode`（`:51`）；4.3④ 请求体为 `{ messageId }`（`:129`）；4.6 只调 `withdrawMessage(id)`（`:171`）；全文档仅在 `:69 / :92` 出现 `mode`。客户端从不发 `"edit"`，服务端按撤回恢复 `pending` → `applyTurnState` 重建 `pendingQuestion` → `sendText` 自动带旧 `interaction`（`use-agent-chat.ts:489`） |
| 3 `turnState` 失败兜底 | 闭环 | 3.2⑨（`:95`）与 4.3⑦（`:150`）一致，测试专项⑧（`:183`）覆盖。小瑕疵：3.1 成功响应未注明失败降级 `null` |
| 4 保留草稿机制 | 闭环 | 4.3⑤（`:130`）快照 / 恢复已写明；`loadConversation` 确会重置 `draft / draftId`（`use-agent-chat.ts:317`、`:327`）。「或 `preserveDraft` 选项」两选一未定 |

## 三、新引入问题

本轮新增 `mode` 只改 3.1 / 3.2⑦ 及修订记录（`:236`），未同步到改动清单函数签名、`withdrawMessage` 参数、4.3④ 请求体与 4.6 调用；修订记录称「契约同步」与正文不符。附 P1：编辑发送失败可能丢失主输入框旧草稿（见第 1 项）。

## 四、VERDICT

VERDICT: FAIL（仅静态核对，未修改文件，未运行构建或测试）
