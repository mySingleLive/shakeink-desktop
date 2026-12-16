# 645 用户消息操作技术方案 · 独立复审报告（第五轮）

> 审核对象：`docs/645-user-message-actions-plan.md`（第四轮修订）
> 依据：`docs/645-user-message-actions-plan-review.md`、`-review-2.md`、`-review-3.md`、`-review-4.md`
> 审核方式：独立子代理静态核对源码，未修改任何文件、未运行构建或测试
> 结论：**通过（PASS）**，可进入测试用例阶段

## 一、总体结论

本轮 D16 的 `mode` 已贯通服务层签名、Hook、请求体、调用点与测试；回填三态与 `ChatPanel.tsx` 现有行为一致；`turnState` 兜底、草稿保留、3.1 降级均已闭环。

## 二、核对表

| 项 | 结论 | 残余 |
| --- | --- | --- |
| D16 接线 | 闭环：服务层签名 `plan:52`、Hook `:75`、4.3④ 请求体 `:129`、4.6 调用 `:171`、3.2⑦ `:92` 五处一致；默认 `"withdraw"` | 无 |
| 测试可构造 | 闭环：集成测试可直接传 mode；`send` 返回布尔（`use-agent-chat.ts:462,594`），`sendText` 可返受理结果 | 无 |
| 自动携带旧 interaction | 已消除：`mode="edit"` → `skipped` 且 `turn.status` 不变（`:92`）；4.4 先清 `pendingQuestion` 再 `applyTurnState`；`send` 仅读 `store.pendingQuestion?.interaction`（`use-agent-chat.ts:489`） | 无 |
| 回填语义 | 闭环：4.6③ `:172` 快照 `before` + 三态，与 `:1293` 清空、`:1298` `!draft` 一致；与 4.5 `:156` trimEnd 口径统一，无 `text\ntext` | 低风险见下 |
| `turnState` 兜底 | 闭环：3.1 `:69`、3.2⑨ `:95`、4.3⑦ `:150` 一致 | 无 |
| 草稿保留 | 闭环：4.3⑤ `:130`；`loadConversation` 确重置 `draft / draftId`（`use-agent-chat.ts:327`） | 无 |
| 3.1 降级说明 | 闭环：`:69` 已注明失败降级 `null` | 无 |

## 三、新引入问题

未发现。低风险非阻塞建议：

1. 4.6③ 按快照 `before` 覆盖回填，未写明 `await` 期间用户已补输草稿时如何处理（现有 `:1298` 有 `!draft` 守卫）；建议测试专项②增「`await` 期间补输」用例。
2. 3.2⑦「按上一条处理」建议直写 `skipped` 以免歧义。

## 四、VERDICT

VERDICT: PASS（静态核对，未修改文件，未运行构建或测试）
