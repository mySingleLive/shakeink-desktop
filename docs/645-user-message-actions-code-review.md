# 645 用户消息操作 · 独立 code review 报告

> 审查范围：服务端（`chat-withdraw.ts`、`chat-turn.ts` 导出、withdraw handler、会话详情排序、迁移清单与路由表）、Hook（`types.ts`、`use-agent-chat.ts`）、界面（`UserMessage.tsx`、`MessageEditor.tsx`、`ChatPanel.tsx`、`composer-history.ts`、`globals.css`）及全部新增 / 扩展测试
> 方式：独立子代理只读审查，未修改文件、未运行构建或测试
> 结论：**有条件通过**（修复 P0 并补测前不建议验收）

## 一、总体结论

服务端事务、级联、D15 / D16 交互引用，`sendText` 统一回填主链，编辑器命令作用域及多数用例的断言都比较扎实；但客户端有两处真实缺陷，现有用例尚未覆盖：编辑发送在途锁不会重放延后的导航，Hook 的兜底重载路径跳过状态复位。

## 二、必须修复项（P0）

1. **编辑发送期间被延后的会话切换会永久挂起**
   证据：`ChatPanel.tsx:1008-1013、1079-1085、1590-1616`。`withdrawInFlightRef` 一直持有到 `sendText`（即整个 `/api/chat` 生成）结束；在此期间会话切换和新建会话的 effect 直接 `return`，而 `finally` 只清锁、不调用 `processDeferredNavigation()`；相关依赖没有变化，effect 不会再次执行。
   触发条件：编辑发送后，在生成中或等待 4xx 响应期间点击其他会话或新建会话。
   改法：在 `finally` 释放锁后执行 `void processDeferredNavigation()`，或把锁收窄到 withdraw 阶段；补充「编辑发送期间切换会话」的浏览器用例。
2. **撤回兜底重载分支跳过必做状态复位**
   证据：`use-agent-chat.ts:847-855` 遇到 `execution.revision !== rev` 或 `index < 0` 时直接 reload 并 `return`，绕过了 `:860-869` 的 `pendingQuestion / pendingPlan / draftAction` 清理、队列清理、选卡清空、SOP 失效、storyActivity 清空；重载还可能按 sessionRepo 旧快照恢复 `queuedMessages / wasRunning` 等状态。`chat-hook-review.test.ts:504-559` 只断言消息和草稿。
   改法：抽取统一 reset，在所有成功分支先执行，再用 `turnState` / reload 重建；补充状态断言。

## 三、建议改进项（P1）

1. **统一回填仍有漏点**：`ChatPanel.tsx:1175` 在 `sendBusyRef` 非空时直接 `return false`，未调用 `restoreDraft()`，而调用方随后会提示「编辑内容已放回输入框」（`:1599-1602`）。所有失败返回都应统一回填，或返回明确失败原因。
2. **复制按钮颜色回归**：共享 `CopyButton` 去掉 `text-success`（`ChatPanel.tsx:241`）会让助手回复与错误详情的复制成功态也变色（使用点 `:530、:710`），与「助手复制钮保持不变」不一致；`tests/browser/user-message-actions.test.ts:908-910` 只检查按钮存在。建议只对用户操作行去绿，或补充批准依据与回归断言。
3. **忙状态判定不完整**：`actionBusyReason`（`ChatPanel.tsx:1541-1550`）未覆盖 `recoveryStatus`、`isLoadingConversation`、`creatingNovel`；加载会话时按钮仍可点击，而 hook 会抛错（`use-agent-chat.ts:807`）。
4. **测试缺口**：B13 未验证编辑态 `ai.clear / ai.history*` 让出（`tests/browser/user-message-actions.test.ts:564-591`）；B15 早退格只测模型不可用，未测 `recoveryStatus = "restoring"`（`:678-681`）；编辑发送成功后未把新文本 `inputHistory.remember`（`ChatPanel.tsx:1594-1598`，对照 `:1248、1253`），按 ↑ 取不到编辑后的文本。

## 四、回归风险评估

| 改动点 | 风险 | 现有测试覆盖 |
| --- | --- | --- |
| `sendText` 返回值与回填 | 中：矩阵主路径已测，restoring / sendBusy 分支未测 | 部分（B15 / B28） |
| `CopyButton` 去掉 `text-success` | 中：助手 / 错误复制成功变色 | 未覆盖（B24 仅查存在） |
| `loadConversation` 保草稿重载 | 中：草稿与消息已测，状态复位未测 | 部分（K07 / K09 / K10） |
| 快捷键让出 / `storyNavigation.escape` 复用 | 低：Enter / Shift+Enter / Esc 已测；clear / history 未测 | 部分（B13 / B30） |
| `composer-history.remove` | 低：移除、遍历、单测覆盖；浏览位置的草稿边界未测 | 基本覆盖 |
| 服务端事务 / D15 / D16 / 排序 | 低：S01–S22、S25 断言真实；真实目标未验证 | 已覆盖（PGlite） |

## 五、合规检查结果

- **Key / 真实数据**：通过。集成测试使用临时隔离 PGlite，夹具使用 `@fixture.invalid` 与 `fixture-encrypted`，无真实 Key 或数据。
- **HTTP 监听**：通过。未新增监听服务；浏览器用例通过路由拦截 `127.0.0.1:1`。
- **设计稿内容**：通过。新增产品代码只包含通用文案和样式，未带入示例正文。
- **TDD 顺序**：无法完全证实（文件时间显示单测早于实现约 20 秒）；未发现 `.skip / .only`。`docs/requirements-traceability.json` 尚未加入 `UMA-645`（待补）；WD-E 真实目标证据尚未提供。

## 六、可以保留的部分

服务端行锁事务、删除集合与级联、D15 / D16 分支、提交后读取 `turnState` 及失败降级、GET 排序、`UserMessage` / `MessageEditor` 拆分、D14 引用、气泡 / 操作行样式、命令作用域复用，以及大部分非恒真的集成、处理器、Hook、浏览器断言。
