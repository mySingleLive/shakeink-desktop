# 645 用户消息操作 · 测试用例独立审核报告

> 审核对象：`docs/645-user-message-actions-test-cases.md`（草案）
> 依据：`docs/645-user-message-actions-plan.md`、`docs/645-user-message-actions-research.md`、`design/user-message-actions/index.html`、`AGENTS.md`
> 审核方式：独立子代理静态核对，未修改任何文件、未运行构建或测试
> 结论：**不通过（需修订后复审）**

## 一、总体结论

1. 主体链路覆盖较好（服务层 D15①②、D16、摘要游标、忙状态、处理器、静态接线、视觉），但方案中若干明确行为完全没有用例：D13 编辑期其后回复保留、D14「引用到对话」、D5 / D12 暂存批次、编辑态生命周期、发送门控、R4 复制内容断言。
2. 高风险专项映射有三处失实：K11 不是 `sendText` 未受理；S19 未测同毫秒剩余回合；H06 / K07 未覆盖 handler 的 `latestRemainingTurnId = null` 分支。
3. 多条期望不可断言或落错层（S09 删除顺序、K05 界面状态、B16「不出现系统菜单」、S23 错层）。
4. Hook 夹具能力远低于用例假设，WD-K04…K10 按现状写不出来。
5. 文档头部版本标注过期（写「第三轮修订」，方案实为第四轮修订）。

## 二、必须补充的用例

| 建议 ID | 缺口与断言 | 证据 |
| --- | --- | --- |
| WD-B19 | D5 / D12 暂存批次：带 `stagedBatches` 的撤回 / 编辑发送，回填 / 发送文本为剥离摘要首行的 `displayContent`，`staged-changes` 批次被丢弃且不恢复 | plan D5 / D12、4.6 |
| WD-B20 | D14：编辑态右键「引用到对话」后主输入框草稿追加引用文本；被编辑气泡文本不变、未发 withdraw 请求 | plan D14、4.6；design 右键菜单 |
| WD-B21 | D13：进入编辑态时其后 assistant 气泡仍可见，未发 withdraw；点「发送」才移除 | plan D13 |
| WD-B22 | 生命周期：编辑态中切换 / 重载会话、撤回其他消息 → 退出编辑态、编辑文本不写入新 draft | plan 4.4 / 4.6 |
| WD-B23 | 门控：无 live model 或文本超 `CHAT_MESSAGE_MAX` → 发送禁用且不发 withdraw | plan 4.6 |
| WD-B24 | R4：点击复制后 clipboard / `desktop.writeClipboardText` 收到原文；助手复制钮仍存在 | 浏览器夹具已捕获 bridge 调用 |
| WD-B25 | 撤回后输入历史不再含被撤回文本（或 `composer-history` 新增移除 API 单测） | plan 4.4、2 改动清单 |
| WD-B26 | 未受理的乐观用户消息（无 `turnId`）不渲染撤回 / 编辑按钮 | plan 4.1 |
| WD-B27 | 在途期间撤回 / 编辑按钮禁用，二次点击不发出第二个 POST | plan 4.3④ |
| WD-S25 | 仅 `interaction.responseTurnId` 命中被删回合（`responseMessageId` 不同）仍按 D15 判定 | plan 3.2⑦ |
| WD-H07 | `latestRemainingTurnId = null` → 200 `turnState: null`，不调用 `getChatTurn`；H04 补断言 `mode: "edit"` 透传 | plan 3.1、3.2⑨ |
| WD-K13 | owner 已变且响应非空时，断言 `applyTurnState` 未执行、store `pendingQuestion / pendingPlan` 未被改 | plan 4.3⑤ |

## 三、表述需修正的用例

| 用例 | 问题 | 建议改法 |
| --- | --- | --- |
| WD-S09 | 「先回合后消息」不可从外部观测：`ChatTurn.userMessageId`、`ChatAttempt.assistantMessageId` 均无外键约束 | 改为删后 DB 查询：无指向被删消息的 ChatTurn / ChatAttempt，级联表行为 0 |
| WD-S17 | 「仍按②处理」未写字段 | 断言 `state === "skipped"`、`turn.status` 与三个 `response*` 字段保持原值 |
| WD-S18 | 「等同 withdraw」含糊 | 省略 `mode` 时 D15① 场景断言 `pending` + `waiting_user` |
| WD-S23 | 重答幂等属 `story-task` 既有行为，放服务层集成层无法以 `withdrawChatMessages` 触发 | 改为撤回后重答的端到端断言（`StoryWorkflow` 版本 +1、approvals 不重复），或移出本表 |
| WD-K05 | 输入历史、`editingId`、进度面板、SOP 缓存、选卡属 ChatPanel 局部 / 前端态，hook 测试断言不到 | 拆分：hook 断言 store / queryClient 调用；界面项移到 WD-B |
| WD-B13 | 漏提及弹窗；Esc 顺序未写 | 拆两条：Esc 先关提及弹窗再取消；断言无 `/api/chat` POST 且主输入框文本不变 |
| WD-B16 | 「不出现系统菜单」不可断言 | 断言 `contextmenu` 事件 `defaultPrevented` 为 true、`[data-text-context-menu]` 可见且 9 项 3 组 |
| WD-B15 | 未写触发源与 3×3 组合 | 明确「早退 / `send` 返回 false / 异常」×「草稿空 / 非空 / 已切换」，断言文本恰好一份（无 `text\ntext`）、toast 文案、退出编辑态 |
| WD-B08 | 只断言 D2 文案，漏 D1「正文修改保留」提示 | 补 toast 文案断言，或声明口径冲突待定 |
| WD-B09 | 忙状态未列触发项 | 参数化 `isGenerating / following / 排队 / pendingQuestion / pendingPlan / suspendedExecution / pendingRequest`，并断言 `aria-label` 非空 |
| WD-E02 | 默认无模型（AGENTS）下「重新生成」不可执行 | 写明隔离目录配置测试模型，或标注未验证 |
| WD-K01 | 漏 `recoveryStatus !== "ready"`、`execution` 忙 | 补全前置校验矩阵 |

## 四、可执行性问题

1. **Hook 夹具严重不足**（`tests/unit/chat-hook-review.test.ts:17-50`）：`messages` 是 `useState` 内部态（`use-agent-chat.ts:255`），mock 的 setter 闭包不可读、hook 返回值只是调用时快照；仅「改为可变读取器」不够，需让 mock React 暴露按调用序的 `useState` 读写并支持预置 `messages`。另：`sonner` mock 只有 `toast.error`，新代码 `toast.success` 会直接抛 TypeError；store 缺 `clearQueuedMessages`；staged-changes mock 无清理方法；无 `useCardSelection` / `invalidateSopPlan` mock。不补则 WD-K04…K10、K05 全部写不出。
2. **WD-K02**：无法直接观测「在 `cancel()` 之后取基准」，需写明用桩替换 `execution.cancel` 在取消时递增 revision 并断言请求发出时的 owner / rev 快照。
3. **WD-S21**：未写失败注入方式；建议写明用事务内第二条语句触发约束冲突的构造。
4. **WD-S12…S16**：未列出 `ChatInteraction` 夹具字段与 `kind / state / payload` 枚举取值（`src/lib/chat-protocol.ts:57-66`），「普通问题 / planApproval / storyNavigation」落不了地。
5. **浏览器层**：现有 `/api/*` mock 无 withdraw 路由，需在用例中写明新增路由与响应夹具。

## 五、与方案不一致处

- 文档头部版本与方案第四轮不符。
- WD-S24 是签名 / 静态检查却放在服务层集成层，且编号插在 S18 与 S19 之间。
- 专项映射与用例实际断言不符（见总体结论第 2 条）。
- WD-S22 漏 `SopNodeRun` 与 `Conversation.lastInputTokens` 等观测值保留（plan 3.3 D8）。
- 映射称「storyNavigation 重答幂等」由 WD-S23 覆盖，但该风险在方案中属重答路径而非撤回事务本身。

## 六、可以保留的部分

- 分层与落点表与 `package.json` `test` 脚本一致（确实不含 `tests/browser`），浏览器用例单独执行命令正确。
- WD-S01–S22 主链、WD-T01–T05 静态接线、WD-H01–H06 处理器、WD-B01–B14 视觉与主交互、WD-E01 / E03 形态用例多数可直接断言。
- 夹具数据全为虚构，无真实数据与 Key；「未执行项不得标记为通过」符合 AGENTS.md。
- WD-K12 时间字段与 WD-S10 / S11 摘要游标用例与方案口径一致，可保留。
