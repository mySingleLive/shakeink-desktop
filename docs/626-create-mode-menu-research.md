# 626 创建作品按钮的「创作向导 / 对话创建」菜单 调研

日期：2026-12-10。状态：调研完成，UI 设计稿 `design/create-mode-menu/index.html` 待用户审核。

## 1. 用户需求

「创建作品」对话框（docs/625）选了空文件夹、主按钮为「创建作品」时，鼠标悬停主按钮弹出下拉列表，两项：

| 选项 | 行为 |
| --- | --- |
| 创作向导 | 与现在一样打开创作向导；此后生成的提示词自动写上对话框中填写的作品名 |
| 对话创建 | 对话框关闭，聚焦 AI 对话输入框，并填好最简单的提示词：告诉 AI 要创建一部新小说，书名是对话框中填写的作品名 |

## 2. 现状（源码核对）

### 2.1 对话框与主按钮

- 组件 `src/components/desktop/WorkEntryDialog.tsx:85`，主按钮 `:136`，文字取 `WORK_ENTRY_LABELS[workEntryMode(probe)]`（`src/lib/work-entry-rules.ts:5`）：空文件夹 / 未选 / 不能使用为「创建作品」，作品目录为「打开作品」，小说文件为「导入作品」。
- 可用条件 `canConfirmWorkEntry`（`work-entry-rules.ts:24`）：已识别、名称非空且不超长、类别为 empty / novel / work。
- 名称输入框按 ↩ 等同点击主按钮（`WorkEntryDialog.tsx:112`）。
- 对话框里已有同类悬停菜单：AI 起名图标（`AiNaming`，`:38`）。直接点击 = 默认项，悬停弹菜单，↓ 键打开，↑↓ 切换，Esc 关闭；菜单顶部有 8px 透明桥，防止移动鼠标时关闭（`work-entry-dialog.css` `.we-menu::before`）。新菜单沿用这套交互和样式。

### 2.2 确认后的去向

`confirmWorkEntry`（`src/lib/desktop/work-entry.ts:99`）调用主进程 `confirm`，空文件夹得到 `target`（文件夹授权令牌），随后写入 `wizardRequest { origin, preset, title, target }`。

- `origin: "sidebar"`：`SidebarTree.tsx:1502` 消费，打开侧栏的 `CreateNovelDialog`。
- `origin: "chat"`：`ChatPanel.tsx:1748` 消费；对话输入框当前不能接收草稿（`canSend && !composing` 不成立）时撤销令牌并提示「暂时无法打开创作向导，请稍后重试」（R1-14）。

### 2.3 创作向导生成的提示词

- 向导确定时（`CreateNovelDialog.tsx:319 handleConfirm`）用 `composeWizardDraft`（`src/lib/creation-wizard/compose.ts:9`）拼草稿，经 `requestNewConversation({ draft, pendingNovelTitle: entry.title, pendingNovelTarget: entry.target, pendingNovelPosition })` 挂到新会话。
- 草稿首行固定为「我想创作一部新小说，请带我一步步完成它。」，**不含书名**。书名只作为 `pendingNovelTitle` 在首条消息发送时建书（`ChatPanel.tsx:1298`），并显示在输入框作品菜单「《书名》（待创建）」（`:1986`）。这就是需求中「自动写上作品名」要补的地方。
- 首行改写不影响定位解析：`positionFromDraft`（`position.ts:203`）按「我的作品定位：」段头定位，不看首行；`positionForCreation`（`:250`）同理。

### 2.4 把草稿放进对话输入框

`ChatPanel.tsx:1184` 订阅 `newConversationRequested`：重置为新会话、钉住关联、`setDraft(payload.draft)` 并 `textareaRef.current?.focus()`。对话面板被收起时，`requestChatFocus()`（`stores/chat.ts:165`）会让 `DashboardShell.tsx:22` 展开对话面板。不带 `pendingNovelPosition` 时走普通延迟建书（与引导页「新建作品」`ChatPanel.tsx:1550` 相同），定位由 AI 在对话中确定。

向导覆盖已有草稿前有两步确认（`CreateNovelDialog.tsx:327`，「将替换输入框已有内容，确认？」）。对话创建同样会替换草稿，需要同样的确认。

## 3. 方案要点

### 3.1 主按钮菜单

- 只在 **空文件夹且主按钮可用** 时出现菜单；「打开作品」「导入作品」、按钮不可用（未选文件夹 / 未填名称 / 识别中 / 不能使用）时保持普通按钮。
- 主按钮右侧加小箭头 ▾ 提示有菜单（审核问题 1）。
- 直接点击主按钮、名称框按 ↩：= 创作向导（保持现有行为）。
- 悬停（或聚焦后按 ↓）弹出菜单，向上展开（按钮在对话框底部），右对齐：
  - 创作向导 · 选择题材和模板，逐步生成提示词
  - 对话创建 · 直接在对话中和 AI 商量
- 键盘、Esc、透明桥与 AI 起名菜单一致；Esc 只关菜单，不关对话框。

### 3.2 创作向导

流程不变。向导草稿首行在有书名时改为：

> 我想创作一部新小说《{作品名}》，请带我一步步完成它。

没有书名（非桌面入口兜底）时保持原句。

### 3.3 对话创建

点击后：

1. 主进程 `confirm` 照常复核文件夹并取得 `target`（与创作向导同一授权链，首条消息发送时在该文件夹建书，不再弹目录对话框）。
2. 输入框已有草稿时，在对话框底部原位显示「将替换输入框已有内容，确认？ 返回 / 仍要替换」，与向导一致；确认前不调用 `confirm`。
3. 关闭对话框，新建会话：`pendingNovelTitle = 作品名`、`pendingNovelTarget = target`、无定位；草稿为模板；展开并聚焦对话输入框，光标在末尾。**不自动发送。**
4. 模板（审核问题 2）：

> 我想创作一部新小说，书名是《{作品名}》，请带我一步步完成它。

   从题材卡进入（带 preset）时，第二行加「题材：仙侠」等。
5. 对话输入框不能接收时：与 R1-14 相同，撤销令牌并提示「暂时无法填入对话，请稍后重试」。

实现上 `confirmWorkEntry` 增加去向参数（`"wizard" | "chat"`）；`chat` 去向统一由 ChatPanel 消费（侧栏入口也一样），不经过 `CreateNovelDialog`。

## 4. 不改的部分

打开作品 / 导入作品流程、AI 起名、文件夹识别、建书时机与令牌回收（`observeWorkEntryTargets`）。

## 5. 风险

- 向导首行改动：现有测试 `tests/unit/creation-position-freeform.test.ts` 的 `block()` 用旧首行构造输入，只测解析，不受影响；需要新增 compose 带书名的用例。
- 对话创建不带定位：首条消息建书时 `position` 为空，与引导页「新建作品」路径一致，已有覆盖。
