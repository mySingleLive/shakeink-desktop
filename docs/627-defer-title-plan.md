# 627 创建作品「暂不起名」与列表悬停高亮 · 技术方案

## 0. 需求与已定选择

用户 2026-12-10（附截图，创建作品对话框的 AI 起名菜单）：

1. AI 起名菜单在「快速起名」「按要求起名」之后加一项「暂不起名」：暂时不起书名，在创作流程中由 AI 根据主题、设定、世界观、剧情等信息起名。选中后，作品名称输入框显示「暂不起名」和一句简要说明，并变为不可编辑。
2. 创建作品对话框里所有展开的列表，鼠标悬停的选项要有高亮。

用户在同一轮回答的四个问题：

| 问题 | 选择 |
| --- | --- |
| 创作中 AI 怎么起名 | AI 给出候选书名和理由，作者选定（或修改）后才改名 |
| 作品在侧栏和文件夹里叫什么 | 「未命名作品」（固定文字，重名时加序号「未命名作品 2」…） |
| 怎么取消「暂不起名」 | 输入框右侧 ×；在 AI 起名菜单里选快速起名或按要求起名也会取消 |
| 悬停高亮颜色 | 沿用 `--accent`（与应用其他下拉菜单一致） |

## 1. 现状（已核对）

- 对话框：`src/components/desktop/WorkEntryDialog.tsx` 的 `AiNaming`（`.we-ai` 按钮、`.we-menu` 菜单、`.we-pop` 浮窗）。没有文本模型时整个 ✦ 按钮不可用。打开作品（`probe.kind === "work"`）时不显示 ✦。
- 确认条件：`canConfirmWorkEntry`（`src/lib/work-entry-rules.ts`）要求名称非空且不超过 `WORK_ENTRY_TITLE_MAX`。主进程 `confirm` 的 zod 也要求 `title` 非空（`desktop/shared/work-entry.ts:28`），并把它写入作品清单。
- 占位名：`fallbackTitle(novels)`（`src/lib/creation-wizard/fallback-title.ts`）已生成「未命名作品 / 未命名作品 2 …」，创作向导和 ChatPanel 在书名留空时已在用。另有对话建书用的「未命名作品·M月D日」，`isTentativeNovelTitle` 只认这种带日期的占位名，侧栏、标签页、作品概览会显示「暂定」徽标。
- AI 规则：`chat.ts`、`chat-system-compact.ts`、`tools.ts` 的 `startNovelFromChat` / `upsertTheme` 都写着「不要替作者起正式风格的书名」。`upsertTheme` 的 `title` 留空时回退为带日期的占位名。系统提示里已有「作者定位待确认」段（`renderPositionPendingNotice`，`chat.ts:99` 注入），可以照这个做法加一段。
- 改名：`upsertTheme` 写主题时同步 `Novel.title`（`renameNovelTitle`）；工作区记录读取时用作品的标题刷新（`workspaces.ts:441`）。作品文件夹里清单的 `title` 不随改名更新，这是现有行为，本任务不改。
- 悬停：`.we-menu button:hover` 用 `--muted`。玄墨主题下 `--muted` 是 #181413，`--popover` 是 #171312，几乎相同，所以看不出高亮。`--accent` 是 #1c1815，宣纸主题下是 #e9dfc4（`--popover` 为 #fcf8ee）。

## 2. 改动

### 2.1 状态（`src/lib/desktop/work-entry.ts`）

- `WorkEntryState` 加 `deferTitle: boolean`，`idle` 里为 false，开关对话框时重置。
- `deferWorkTitle()`：中止正在进行的 AI 起名（与 `setWorkEntryName` 用同一个 `naming` 控制器），设 `deferTitle: true`、`name: ""`、`autoFilled: null`，清除起名错误。
- `clearDeferredTitle()`：设 `deferTitle: false`，名称保持为空。
- `suggestWorkTitle` 开始时设 `deferTitle: false`（菜单里选快速起名或按要求起名会取消暂不起名）。
- 选择或更换文件夹后，如果结果不是空文件夹（作品、小说或其他），设 `deferTitle: false`。导入和打开都需要真实书名，`applyProbeName` 照常填入。
- `confirmWorkEntry`：`deferTitle` 为 true 时，发给主进程的 `title` 是 `fallbackTitle(novels)`，`novels` 取自 React Query 的 `["novels"]` 缓存（调用方传入，store 不直接依赖 queryClient）。`wizardRequest` 加 `deferredTitle: boolean`，`title` 是同一个占位名。

### 2.2 规则（`src/lib/work-entry-rules.ts`）

- `canConfirmWorkEntry` 加参数 `deferTitle`：只有 `probe.kind === "empty"` 且 `deferTitle` 时，名称可以为空。其余情况不变。
- `workEntryHasCreateMenu` 不变，暂不起名时创作向导和对话创建都可用。
- `composeChatCreationDraft(title, preset, deferred)`：`deferred` 时为「我想创作一部新小说，书名暂不确定，等主题、设定和剧情成形后请帮我起名。请带我一步步完成它。」，题材行规则不变。
- `composeWizardDraft`（`src/lib/creation-wizard/compose.ts`）：`deferred` 时首行与不带书名时相同（「我想创作一部新小说，请带我一步步完成它。」），不写占位名。

### 2.3 对话框（`WorkEntryDialog.tsx` 与 `work-entry-dialog.css`）

- 菜单第三项「暂不起名」，说明「创作中由 AI 根据主题、设定和剧情起名」。只在创建模式（未选文件夹或空文件夹）显示，键盘 ↑↓ 循环包含它。
- `deferTitle` 时：
  - `<input>` 设 `readOnly`、`aria-readonly`，值为空，不渲染 placeholder。在 `.we-name` 内渲染一个覆盖层 `.we-deferred`，第一行「暂不起名」，第二行灰色说明「创作中由 AI 根据主题、设定和剧情起名」。输入框的 `aria-describedby` 指向这段说明。
  - `.we-name` 加 `data-deferred`，背景为 `--muted`、文字不可选中，光标为默认箭头。
  - ✦ 前面显示 × 按钮（`aria-label="取消暂不起名"`）。点击后清除 `deferTitle`，焦点回到输入框。
  - ✦ 仍然可用。选快速起名或按要求起名会取消暂不起名，并照常生成书名。
  - 名称框按 ↩ 与现在一样，可以确认时进入创作向导。
  - 「填写作品名称后即可继续。」的提示不显示。
- 悬停高亮：`.we-menu button:hover, .we-menu button:focus-visible` 改用 `--accent`。这条规则同时作用于 AI 起名菜单和创建方式菜单，它们是对话框里仅有的两个展开列表。

### 2.4 消费请求

- `ChatPanel`：对话创建用 `composeChatCreationDraft(title, preset, deferredTitle)`。`pendingNovelTitle` 仍是占位名，首条消息发送时按占位名建书。
- `CreateNovelDialog`：向导确定时，若 `entry.deferredTitle`，把 `undefined` 传给 `composeWizardDraft`；建书标题仍是 `entry.title`（占位名）。

### 2.5 占位名与 AI

- `isTentativeNovelTitle`：同时认 `/^未命名作品(?: \d+)?$/`。这样暂不起名建的作品也显示「暂定」徽标。副作用：以前在创作向导里书名留空建的作品（也叫「未命名作品」）也会显示徽标，并收到下面这段系统提示。两者都是作者没起名的作品，处理方式相同。
- `src/lib/ai/context.ts` 新增 `renderTitlePendingNotice(title)`，书名是占位名时返回：

  > ## 书名待定
  > 作品当前用占位名「…」，作者选择了暂不起名，由你在创作中帮忙起名。主题、主要设定、世界观和主线剧情大体成形后（不要在刚开始时），主动用 askUserQuestion 给出 3 个书名候选，每个附一句理由，并允许作者自己填写。作者选定后，用 upsertTheme 写入 title（其他字段保持不变）。作者确认前，upsertTheme 的 title 保持当前占位名，不要自行改名。已经问过、作者还没回答时不要重复询问。

- `chat.ts`：在 `positionPendingNotice` 旁边注入这段（默认上下文和任务定向上下文都要带）。
- `upsertTheme`：`title` 留空时，如果作品当前是占位名，回退为当前书名，不再换成带日期的占位名，以免 AI 漏传书名时作品被改名。
- 「不要替作者起正式风格的书名」这条规则保留，它与上面的要求不冲突：书名仍要经作者选定。

## 3. 测试层级

- U：规则函数（`canConfirmWorkEntry`、草稿模板、`isTentativeNovelTitle`、`renderTitlePendingNotice`）与 store 状态转换。
- B：`tests/browser/work-entry-dialog.test.ts`（菜单项、只读形态、×、取消规则、确认请求、悬停背景色）；`tests/browser/chat-empty-state.test.ts`（对话创建草稿）。
- E：真实 Electron（扩展 `scripts/verify-create-mode-626.mjs`，另存为 627 脚本），隔离数据根，模型为 DeepSeek：暂不起名 → 对话创建 → 发送 → 文件夹清单和侧栏为「未命名作品」并带「暂定」→ 让 AI 推进到主题和设定后，检查它用 askUserQuestion 给出候选 → 选一个 → 侧栏书名改变。AI 推进到第几轮才提问取决于模型。在限定轮数内没有出现候选时，记为「未观察到」，不算通过。另外截两套主题下的悬停高亮。

## 4. 风险

- 只认文字模式：作者亲手把书名写成「未命名作品」时，也会被当作暂定。这种情况少见，作者改名后自然恢复。
- 不更新作品文件夹清单里的 `title`（现有行为）。
- 模型可能过早或过晚给出候选，这只能用提示词约束，E 层只能观察，无法保证。

## 6. 审核修订（`docs/627-defer-title-plan-review.md`）

本节与前文冲突时以本节为准。

- **R-B1 改名只能由作者确认**：
  - `upsertThemeToolInput` 加可选字段 `titleConfirmed: boolean`，说明为「作者已在问答中选定这个书名时传 true」。
  - 服务端兜底在 `upsertTheme` 工具（`tools.ts:680`）：作品当前书名符合 `isDeferredNovelTitle` 时，只有 `titleConfirmed === true` 才采用新书名，否则保留当前书名，并在工具结果里写一句「书名待作者选定，已保留「…」」。主题还不存在时也一样。
  - `next-step-directive.ts:71` 在书名待定时把「title 必须非空」改为「title 原样填当前书名「…」，作者选定书名前不要改」。
  - E 层加一条检查：AI 第一次 upsertTheme 后，作品仍叫「未命名作品」。
  - 兜底仍依赖模型如实传 `titleConfirmed`，这一点写进风险。
- **R-B2 范围**：
  - 新增 `isDeferredNovelTitle(title)`，只认 `/^未命名作品(?: \d+)?$/`。书名待定段落、`titleConfirmed` 兜底和下一步指令只针对这种书名。
  - `isTentativeNovelTitle` 不改，带日期的占位名（对话中 AI 建书）流程不变；「暂定」徽标也不扩展（取消 §2.5 第一条）。
  - 段落改为中性表述：「作品还没有正式书名（当前为占位名「…」）」，不提作者做过的选择。
- **R-B3 三条路径**：`WorkEntryWizardRequest` 加 `deferredTitle`。`SidebarTree.tsx:1500-1506` 与 `ChatPanel.tsx:1745/1759` 的 `createEntry` 类型和赋值，以及 `CreateNovelDialog` 的 `entry` 类型，都带上它。`deferredTitle` 时，`composeWizardDraft` 收到的 title 为 `undefined`。用例覆盖侧栏 + 向导、对话首屏 + 向导、对话创建。
- **R-B4 悬停**：审核算出 `--accent` 在玄墨主题下的对比度只有 1.046:1。用户 2026-12-10 改选「前景色 8% 叠加」：`.we-menu button:hover, .we-menu button:focus-visible { background: color-mix(in oklch, var(--foreground), transparent 92%) }`。算得玄墨约 #282423（1.20:1），宣纸约 #ebe7dd（1.16:1）。只作用于对话框内的 `.we-menu`；`.we-ai-button:hover` 不改。键盘焦点和鼠标悬停同时出现两处高亮是现有行为，保留。
- **R-B5 状态**：
  - 菜单在起名中打不开，所以 `deferWorkTitle()` 不处理中止起名，只设 `deferTitle: true`、`name: ""`、`autoFilled: null`、`naming.error: null`。
  - `suggestWorkTitle` 在 `if (!state.open || state.naming.busy) return` 之后才清除 `deferTitle`。起名失败时，名称为空、暂不起名已取消，并显示错误提示。
- **R-B6 占位名取值**：
  - 主进程 confirm 不使用 title，IPC 里固定发「未命名作品」，只为通过 zod 校验。
  - `wizardRequest.title` 也是「未命名作品」，同时带 `deferredTitle: true`。
  - 真正的书名在 `ChatPanel.sendText` 建书前确定（`ChatPanel.tsx:1299` 附近）：`pendingNovelTitle` 符合 `isDeferredNovelTitle` 时，用最新的 `novels` 重算 `fallbackTitle`，再发给 `/api/novels`。这样也修掉了向导留空书名时的同名问题（`CreateNovelDialog.tsx:334`、`ChatPanel.tsx:1557` 都有）。
  - `confirmWorkEntry` 的签名不变；不新增需要持久化的会话字段。
- **建议采纳**：
  - 书名待定段落写「askUserQuestion 面板自带自由输入框，作者可以填自己的书名；不要另加『自己填写』选项；理由写在选项文字里，例如『雾港来信——…』」。
  - 段落写明「先按当前主题原样回填其他字段，只改 title，并传 titleConfirmed: true」。
  - 段落加一句「创作向导模板里的主题标题不是书名」。
  - 没有文本模型时 ✦ 整体不可用，暂不起名也进不去，维持现状：没有模型时 AI 后面也无法起名。
  - 只有选到 `work` / `novel` 文件夹时才清除暂不起名，其他类型的文件夹保留。
  - 可访问性：
    - 只读时输入框 `aria-label="作品名称：暂不起名"`，`aria-describedby` 指向说明。
    - 覆盖层 `aria-hidden`，并设 `pointer-events: none`。
    - 选「暂不起名」后焦点移到 × 按钮；按 × 后焦点回到输入框。
  - `help` 加 `!deferTitle` 条件；`setReplacing(false)` 的依赖加上 `deferTitle`。
  - 测试：
    - U 层断言 full 和 compact 两档的系统提示都带书名待定段落；带日期的占位名不带；`titleConfirmed` 兜底；下一步指令的文字。
    - B 层用 `hover()` 和 `getComputedStyle` 断言悬停背景与 `--popover` 不同。
    - E 层检查改名前后其他主题字段不变。
  - 风险补充：`fallbackTitle` 会把手写的「未命名作品 7」算进序号，这与现有行为一致。
