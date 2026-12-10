# 626 创建作品菜单 技术方案 独立审核

日期：2026-12-10。审核对象：`docs/626-create-mode-menu-plan.md`，对照调研、UI 稿 `design/create-mode-menu/index.html`、AGENTS.md、`docs/implementation-boundaries.md` 与当前源码。只读审核，未改源码。

结论：方案方向正确。主进程、IPC 不改是可行的，因为令牌绑定（`use-agent-chat.ts:360-361`）、撤销（`work-entry.ts:189-200`）和发送时带 `workEntryTarget`（`ChatPanel.tsx:1303`）对任何带 `pendingNovelTarget` 的 `requestNewConversation` 都通用。下面两条阻断需要在方案里写明后再进入用例阶段。

## 阻断

### B1 两个消费者的入口守卫必须改成按 route 判断，方案只写了「在现有 effect 中分支」

- `ChatPanel.tsx:1748`：`if (wizardRequest?.origin !== "chat") return`。守卫不改的话，侧栏发起的对话创建（`origin: "sidebar", route: "chat"`）永远不会进入 ChatPanel 分支。
- `SidebarTree.tsx:1503`：`if (wizardRequest?.origin !== "sidebar") return`，之后调用 `takeWizardRequest("sidebar")`。按新规则它会返回 null，结果无害，但守卫语义已经过时，应一起改。
- 后果：对话框已关闭（`work-entry.ts:123`，`handedOff: true`，焦点不回到入口），界面没有任何反应。令牌留在 `wizardRequest` 里，既没有绑定也没有撤销。下一次 confirm 在 `work-entry.ts:124` 直接覆盖它，同样不撤销，令牌泄漏到主进程过期为止。
- 要求：方案写明两处守卫改为 `takeWizardRequest(consumer)` 的同一套路由谓词（建议导出 `wizardRequestFor(consumer, request)` 供 effect 与 take 共用，避免两份规则漂移）。增加「侧栏发起 → 对话创建 → ChatPanel 消费、SidebarTree 不打开向导」的行为用例。

### B2 面板收起时的聚焦与光标判据写错（§2.2 第 2 步）

- 方案写的是「rAF 重试到面板不再 inert，上限 30 帧」。inert 解除不等于输入框可聚焦：`chatInert` 只看 `chatVisible` 和窄屏状态（`useSidebarDrawer.ts:647`），展开动画期间（`chatAnimating`，`:474`）面板宽度仍可能为 0。另外，`setDraft` 之后 contenteditable 的 DOM 不一定已经写入草稿，过早把光标移到末尾会落在空内容上。
- 仓库已有验证过的写法：引用追加路径 `ChatPanel.tsx:1779-1786`，最多 45 帧，判据为 `document.activeElement === editor && editor.getBoundingClientRect().width > 0`，每帧做 `assertCurrent`。
- 要求：沿用这一判据。只在 `editorToText(editor)` 等于本次草稿后才把光标移到末尾。`draftId` 变化，或用户已经把焦点移到别处（例如点了侧栏）时停止重试。写明超时后的处理（至少不抛错，不重复 toast）。E 层必须覆盖「对话面板收起」和「窄屏、内容区在前」两种起点。

## 建议

- S1 confirming 期间按钮被重新挂载。`canConfirm` 在 `phase !== "idle"` 时为 false（`WorkEntryDialog.tsx:94-95`），`workEntryHasCreateMenu(probe, canConfirm)` 随之为 false，`.we-go` 包装消失，`<Button>` 换了父节点，React 会重新挂载它，转圈图标出现在一个新按钮上。如果 confirm 失败回到 idle（`work-entry.ts:110`），菜单又重新挂载。建议空文件夹时始终保留 `.we-go` 结构，按钮不可用时只隐藏 ▾ 和菜单，这样也和 UI 稿「不可用无 ▾」一致。
- S2 替换确认页脚的键盘语义没写。页脚显示「仍要替换」时，名称框 ↩ 仍会走 `confirmWorkEntry()`（`WorkEntryDialog.tsx:111`），也就是创作向导，绕过了当前的对话创建确认。Esc 会被 Base UI 直接关闭整个对话框。建议写明：确认态下 ↩ 恢复页脚或不响应；Esc 是关闭对话框，还是像向导详情层（`CreateNovelDialog.tsx:309-314` 的 `details.cancel()`）那样只退回确认态。二选一后写进用例。
- S3 `chatDraftNeedsReplace()` 与向导同样用 `draft.trim()` 判空（`CreateNovelDialog.tsx:327`），方案应写明用 trim，否则只含空白的草稿会触发确认，与向导不一致。
- S4 菜单项样式需要单独覆盖。`.we-menu button` 是 `flex-direction: column`（`work-entry-dialog.css:40`），新菜单项是「图标 + 两行文字」的横排（UI 稿 `.menu .row`）。`.we-menu-up` 要覆盖 `button` 的布局，并把 `::before` 透明桥从 `top:-8px`（`:39`）改到 `bottom:-8px`。
- S5 生成中发起对话创建。`canOpenWizard` 只看 `canSend && !composing`（`ChatPanel.tsx:942`、`:1746`），不看 `isGenerating`。`resetConversation` 会 `stopRef.current?.()` 并 `execution.cancel()`（`use-agent-chat.ts:353-354`），所以当前会话正在生成时选对话创建，会停止那次生成。向导路径行为相同（也是 `requestNewConversation`），属于既有行为。方案应写明与向导一致，并在 E 层顺带确认没有残留状态。
- S6 题材卡 preset 只体现在文字里。`positionForCreation(text, false)`（`position.ts:250-252`）没有「我的作品定位：」段头时返回 undefined，「题材：仙侠」这一行不会写入作品定位，由 AI 在对话中确定。这符合调研 §3.3，建议在方案里写成明确结论，并加一条单测：`composeChatCreationDraft(title, "仙侠")` 经 `positionForCreation(..., false)` 返回 undefined。
- S7 撤销兜底（既有问题，范围内可顺手修）：`work-entry.ts:124` 写 `wizardRequest` 时，如果旧请求还没被取走，应先 `revokeWorkEntryTarget(old.target)`。B1 这类遗漏发生时，泄漏面可以由此收住。
- S8 台账与批准记录。`docs/implementation-boundaries.md` 里还没有 2026-12-10 对 626 的批准块（最新一条是 625）。`docs/requirements-traceability.json` 也没有 626 条目。方案应列出这两处更新，否则不符合 AGENTS.md 的台账要求。

## 测试计划

现有层级划分合理，但「ChatPanel 消费用浏览器组件测试或源码级测试」太宽松。源码级测试不能证明行为，按 AGENTS.md 不能计为通过。用例文档至少要包含：

1. U：`takeWizardRequest` 四种组合（sidebar/chat × wizard/chat）只被一方取到，第二次取为 null。`composeWizardDraft` 带书名、不带书名、带书名时 `positionFromDraft` 结果与不带书名相同。`composeChatCreationDraft` 有无 preset 两种。`workEntryHasCreateMenu` 覆盖 empty、work、novel、changed、名称为空、confirming。
2. B（真实 WorkEntryDialog）：菜单只在空文件夹且可确认时出现。悬停 160ms 关闭，透明桥上不关闭。↓/↑/Esc 只关菜单，对话框不关。点主按钮和名称框 ↩ 都写 `route: "wizard"`。对话创建写 `route: "chat"`。草稿非空时进入替换确认且不调用 confirm。返回或改名恢复页脚。对话创建 confirming 时按 Esc，迟到的 empty 结果被撤销（对应现有 WE-109 的 chat 版本）。confirm 返回 CHANGED 时页脚恢复。现有用 `primary(page, "创建作品")` 的用例（`work-entry-dialog.test.ts:78`）加 ▾ 后仍然通过。
3. ChatPanel 行为：需要一个真实挂载的行为测试，或在 E 层明确断言，覆盖 `route: "chat"` 两种 origin。断言 `pendingNovelTarget.requestId === novelCreationRequestId`、`pendingNovelTitle`、草稿原文、没有自动发送、没有打开 CreateNovelDialog。`!canOpenWizard` 时撤销令牌并 toast。之后切换会话或点「创建对话」，令牌被 `observeWorkEntryTargets` 撤销。
4. E（真实 Electron）：除方案所列外，加入侧栏入口和对话首屏题材卡入口各一次，以及面板收起、窄屏两种起点的焦点与光标末尾检查。有模型的发送用例需要断言在所选文件夹建书且没有弹出目录对话框，读回作品元数据中的标题。
