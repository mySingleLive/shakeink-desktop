# 626 创建作品按钮「创作向导 / 对话创建」菜单 技术方案

依据：`docs/626-create-mode-menu-research.md`，UI 稿 `design/create-mode-menu/index.html`（2026-12-10 用户审核通过；三个问题按推荐项：加 ▾；对话提示词按模板、题材卡附「题材：…」；直接点击 = 创作向导）。

## 1. 改动范围

| 文件 | 改动 |
| --- | --- |
| `src/lib/creation-wizard/compose.ts` | `composeWizardDraft(f, picks, title?)`：`title` 非空时首行为「我想创作一部新小说《{title}》，请带我一步步完成它。」，否则保持原句 |
| `src/lib/work-entry-rules.ts` | 新增 `workEntryHasCreateMenu(probe, canConfirm)`（空文件夹且可确认）；`composeChatCreationDraft(title, preset?)` 返回「我想创作一部新小说，书名是《{title}》，请带我一步步完成它。」，preset 时追加 `\n题材：{preset}` |
| `src/lib/desktop/work-entry.ts` | `confirmWorkEntry(route: "wizard" \| "chat" = "wizard")`；`WorkEntryWizardRequest` 加 `route`；新增 `chatDraftNeedsReplace()`（读 `useChatStore` 当前草稿是否非空） |
| `src/components/desktop/WorkEntryDialog.tsx` | 主按钮在有菜单时包进 `CreateMenu`：▾、悬停/↓ 打开、向上展开；对话创建遇已有草稿时页脚切换为替换确认 |
| `src/components/desktop/work-entry-dialog.css` | `.we-go`、`.we-menu-up`、`.we-chev`、`.we-confirm` |
| `src/components/layout/CreateNovelDialog.tsx` | `composeWizardDraft(filters, resolved, entry?.title)` |
| `src/components/layout/ChatPanel.tsx` | 消费 `route: "chat"` 的请求（不论 origin） |
| `src/components/layout/SidebarTree.tsx` | 只消费 `route: "wizard"` 且 origin 为 sidebar 的请求 |

主进程、IPC schema、服务端均不改：对话创建与创作向导使用同一个 `confirm` 和同一个 `target` 令牌。

## 2. 数据流

### 2.1 请求

`confirmWorkEntry(route)` 在取得 `result.kind === "empty"` 后写入 `wizardRequest: { nonce, origin, preset, title, target, route }`。其余分支（work / novel / 迟到结果撤销）不变。

`takeWizardRequest(origin)` 改为 `takeWizardRequest(consumer: "sidebar" | "chat")`：
- `sidebar` 只取 `route === "wizard" && origin === "sidebar"`；
- `chat` 取 `route === "chat"`（任意 origin）或 `route === "wizard" && origin === "chat"`。

这样侧栏发起的「对话创建」不会打开侧栏的向导，同一请求只被一方取走。

### 2.2 ChatPanel 消费 `route: "chat"`

在现有 effect（`ChatPanel.tsx:1748`）中分支：

1. `!canOpenWizard`（`canSend && !composing` 不成立）：`revokeWorkEntryTarget(target)`，`toast.error("暂时无法填入对话，请稍后重试")`。
2. 否则：
   - `useChatStore.getState().requestChatFocus()`（对话面板收起时展开）；
   - `requestNewConversation({ novelId: null, draft: composeChatCreationDraft(title, preset), pendingNovelTitle: title, pendingNovelTarget: target })`，不带 `pendingNovelPosition`；
   - 现有订阅（`:1184`）重置会话、`setDraft`、`focus`；
   - 下一帧（面板可能刚取消 inert）再 `focus` 并把光标移到末尾（与 `fillQuickPrompt` 相同的 Range 写法）。最多重试到面板不再 inert（rAF，上限 30 帧）。
3. 不自动发送（payload 不带 `autoSend`）。

首条消息发送时 `positionForCreation(text, false)` 因草稿没有定位段返回 `undefined`，走普通延迟建书；`workEntryTarget` 随 `pendingNovelTarget.requestId` 一并发送（现有逻辑）。

### 2.3 替换确认

对话创建会让新会话替换输入框草稿，与向导一致需要确认：
- 点「对话创建」时若 `chatDraftNeedsReplace()`，页脚切换为「将替换输入框已有内容，确认？ 返回 / 仍要替换」，焦点到「仍要替换」；此时不调用 `confirm`。
- 「返回」恢复页脚并把焦点还给主按钮；名称、文件夹任何变化或识别中也恢复页脚。
- 「仍要替换」→ `confirmWorkEntry("chat")`。
- 创作向导路径不在对话框里确认（向导「确定」时已有确认）。

## 3. 菜单组件 `CreateMenu`

- 只在 `workEntryHasCreateMenu(probe, canConfirm)` 为真时渲染；否则保持原 `<Button>`。
- 结构：`<span class="we-go" onMouseEnter onMouseLeave>` 内为主按钮（`aria-haspopup="menu"`、`aria-expanded`，文字后 `ChevronDown`）+ `role="menu"` 列表，两个 `role="menuitem"`：
  - 创作向导 · 选择题材和模板，逐步生成提示词（图标 `LayoutTemplate`）
  - 对话创建 · 直接在对话中和 AI 商量（图标 `MessageSquare`）
- 点击主按钮 = `confirmWorkEntry("wizard")`；名称框 ↩ 不变。
- 键盘：按钮上 ↓ 打开并聚焦第一项；菜单中 ↑↓ 循环，↩/空格由原生 button 触发；Esc `preventDefault + stopPropagation` 只关菜单并还焦点（与 `AiNaming` 相同，避免 Base UI 关闭对话框）。
- 悬停离开 160ms 后关闭；菜单底部 8px 透明桥。
- 确认进行中（`phase === "confirming"`）或按钮变为不可用时菜单关闭。

## 4. 测试层级

- U：`compose`（带/不带书名首行、定位解析不受影响）、`composeChatCreationDraft`、`workEntryHasCreateMenu`、`takeWizardRequest` 路由。
- B：`tests/browser/work-entry-dialog.test.ts` 新增：菜单出现条件、悬停/键盘/Esc、点击主按钮走向导、对话创建写 `route: "chat"`、替换确认。ChatPanel 消费用浏览器组件测试或源码级测试覆盖。
- E：真实 Electron（隔离数据根、无模型也可）：空文件夹 → 悬停 → 对话创建 → 输入框内容、焦点、作品菜单「（待创建）」、未建书；再走一次创作向导确认首行带书名。有模型时发送一条确认在所选文件夹建书（可用 `position-616` 的小模型根）。

## 5. 风险

- 面板收起时焦点：`requestChatFocus` 与 inert 解除有动画延迟，用 rAF 重试兜底，E 层验证。
- 侧栏发起的对话创建与侧栏向导不能同时取到请求：由 `takeWizardRequest` 路由规则保证并有单测。

## 6. 审核修订（`docs/626-create-mode-menu-plan-review.md`）

以下条目替代正文中对应内容。

- **R-B1 路由**：新增纯函数 `wizardRequestConsumer(request): "sidebar" | "chat"`（`work-entry.ts`）：`route === "wizard" && origin === "sidebar"` → sidebar，其余 → chat。`takeWizardRequest(consumer)` 与两处 effect 的前置判断（`ChatPanel.tsx:1749`、`SidebarTree.tsx:1503`）都只用它，不再直接比 `origin`。`confirmWorkEntry` 写新请求前，若旧 `wizardRequest` 尚未被取走，先 `revokeWorkEntryTarget(旧 target)`。
- **R-B2 聚焦**：照搬引用追加（`ChatPanel.tsx:1779-1786`）的做法：`requestChatFocus()` 后最多 45 帧，每帧 `editor.focus({preventScroll:true})`，直到 `document.activeElement === editor`、宽度 > 0、且 `editorToText(editor)` 等于本次草稿；然后把光标折叠到末尾。期间 `draftId` 变化或焦点被用户移到对话框外其他可编辑元素即停止。超时不报错：草稿已在输入框中，只是不强制聚焦。
- **R-S1 不重挂载**：空文件夹时始终渲染 `.we-go` 包装；按钮不可用或确认中时不显示 ▾、去掉 `aria-haspopup`、菜单不可打开。
- **R-S2 替换确认页脚的按键**：页脚处于确认态时，名称框 ↩ 不触发任何确认；Esc 只退出确认态（`onOpenChange` 的 `details.cancel()`，与向导详情层相同），焦点回主按钮。名称变化、更换文件夹同样退出确认态。
- **R-S3** 草稿判断用 `draft.trim()`。
- **R-S4 CSS**：`.we-menu-up` 定位到按钮上方，透明桥改在菜单底部；菜单项行布局 `.we-menu-row`（图标 + 两行文字）。
- **R-S5 生成中**：对话创建与创作向导一样会新建会话并停止正在进行的生成（`use-agent-chat.ts:353`）；输入框不可用（`!canSend || composing`）时按 §2.2 第 1 步撤销令牌并提示，不进入新会话。
- **R-S6 题材只是文字**：对话草稿里的「题材：仙侠」不写入作品定位（`positionForCreation(text, false)` 为 `undefined`），由 AI 在对话中确定；CM-06 覆盖。
- **R-S7 台账**：`docs/implementation-boundaries.md` 追加 2026-12-10 批准记录；`docs/requirements-traceability.json` 追加 626 条目（新条目，不改动已有未提交内容）。
- **R-T 测试**：C 组放进 `tests/browser/chat-empty-state.test.ts`（真实 ChatPanel + WorkEntryDialog + CreateNovelDialog）；补充 origin × route 四种组合、对话创建确认中 Esc、输入框不可用、建书后切换会话的令牌回收；E 层覆盖侧栏与题材卡两个入口、面板收起与窄窗口，建书后读回作品元数据（书名、目录）。
