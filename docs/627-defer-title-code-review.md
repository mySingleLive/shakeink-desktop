# 627 暂不起名 / 列表悬停 · 代码审核

审核范围：任务说明列出的 627 改动（以 `docs/627-defer-title-plan.md` §6、`docs/627-defer-title-test-cases.md` §G 为准）。工作区里其他任务（625/626、planning-tools 等）的改动不在本次范围。本次只读源码和测试，没有修改。

## 已运行

Node 24.18.0，`node --import tsx --test --test-force-exit`：

| 文件 | 结果 |
| --- | --- |
| unit：defer-title、work-entry-rules、create-mode-menu、creation-position-freeform、work-entry-controller、work-entry-wiring-static、chat-message-tone、creation-context、novel-import-character-commit、tool-input-repair | 116/116 通过 |
| integration：defer-title、creation-position-freeform | 17/17 通过 |
| browser：work-entry-dialog | 40/41，**WE-84/85/92c/92d 失败** |
| browser：chat-empty-state | 全部通过（DT-50～59） |
| browser：sidebar-surfaces | DT-52 通过；**SS-03 失败**（连跑 3 次都失败，见建议 S7） |

## 阻断

### B1 已有用例 WE-84 被菜单第三项打破

`tests/browser/work-entry-dialog.test.ts:234-235` 断言在 AI 起名菜单里从「按要求起名」按 ↓ 会回到「快速起名」。现在空文件夹 / 未选文件夹时有第三项「暂不起名」（`WorkEntryDialog.tsx:73`），↓ 落在「暂不起名」上，断言失败（`Input: 暂不起名…`）。需要改这条 625 用例：先 ↓ 到「暂不起名」再 ↓ 回到「快速起名」，或者在不显示该项的场景（小说文件夹）里测两项循环。DT-44 只覆盖了新行为，没有同步旧用例。

### B2 建书重试在应用重启后会永久冲突（`creationTitle` 只记在内存里）

`ChatPanel.tsx:908-915` 把算好的书名记在模块级 `Map` 里，按 `requestId` 取值。`novelCreationRequestId` 和 `pendingNovelTitle` 会随草稿快照持久化（`src/lib/desktop/draft-sources.ts:26`，`src/lib/chat-session.ts:9`），这个 `Map` 不会。

出问题的过程：

1. 首次发送时书名算成「未命名作品」。作品已经在主进程建成，但渲染进程没拿到结果（会提示「创建请求结果待确认……重试会核对同一请求」）。
2. 应用重启，草稿恢复，`requestId` 不变，`Map` 为空。
3. 再次发送时作品列表里已经有这次请求建出来的「未命名作品」，`fallbackTitle` 算出「未命名作品 2」。
4. `requestHash` 包含 title（`desktop/service/workspaces.ts:269`），与已登记的请求不符，抛出 `REQUEST_CONFLICT`「建书请求已用于其他作品或目录」（`workspaces.ts:283`）。这个草稿以后每次重试都是这个错误。作品本身已经建成，但没有关联到会话，作者只能另开对话。

627 之前，`pendingNovelTitle` 在准备草稿时就固定了，同一请求重试时请求体相同，会拿回原作品。改动后，向导书名留空的老路径（DT-57）也会出现这个回退，所以它不只影响新功能。测试用例 §G R-B3 把这种情况记成「重启后重新计算」的风险，没有写出后果是永久冲突，方案 §4 也没有写进去。

修法（任选其一）：
- 第一次算出书名时写回会话快照，例如在 chat-session 加一个 `resolvedNovelTitle` 字段，或者把算好的书名写进 `pendingNovelTitle` 并加一个已确定的标记，重试时直接使用。这样需要放宽 §6 R-B6「不新增需要持久化的会话字段」。
- 如果决定接受，至少把真实后果（REQUEST_CONFLICT、作品已建成但未关联、需要另开对话）写进方案 §4 并告知用户。另外，冲突提示要指明作品已经存在，不要让作者以为草稿还能继续重试。

## 建议

**S1 `upsertTheme` 兜底**（`src/lib/ai/tools.ts:689-709`）
- 把 `titleConfirmed` 解构出去是对的。`themeInputSchema` 本身会去掉多余字段，所以就算不解构，结果也一样。没有工具 schema 快照用例，`creation-position-freeform.test.ts:169` 的 `upsertThemeToolInput.parse` 仍然通过。
- 模型可以随时传 `titleConfirmed: true` 绕过兜底，第一次建主题时也可以，方案已经把这一点记作风险。工具结果里的提示「书名待作者选定，已保留「…」」可能让弱模型直接补传 `titleConfirmed: true` 再试一次。建议在提示后面加一句「先用 askUserQuestion 请作者选定，不要自行传 titleConfirmed」。
- 当前书名在事务外读取（`:690`）。如果 AI 正在执行 `upsertTheme` 时作者在侧栏改了名，`themeService.upsertTheme` 会用读到的旧占位名写回，作者的改名就丢了。窗口很小。可以把这个判断移进 `themeService.upsertTheme` 的事务里，在同一事务中读 `novel.title`，或者记进风险。

**S2 菜单项显示范围**：`canDefer={!probe || probe.kind !== "novel"}`（`WorkEntryDialog.tsx:185`）。这样在「其他内容」「仅 EPUB」「受保护」「未完成」以及 `changed` 状态下也会显示「暂不起名」。方案 §2.3 写的是「只在未选文件夹或空文件夹显示」。选了也确认不了，不影响正确性，但与方案不一致。建议改为 `!probe || probe.kind === "empty"`，或者在方案里写明这个取舍。

**S3 焦点丢失**：已经处于暂不起名时再选一次「暂不起名」，`focusUndefer` 被置为 true，但 `deferTitle` 没有变化，所以 `:152` 的 effect 不会执行。菜单项卸载后焦点落到 body。另外 `focusUndefer` 会一直保持 true，到下一次进入暂不起名时才消费。建议已暂不起名时隐藏该项，或者直接聚焦 ×。

**S4 状态守卫**：`deferWorkTitle`（`src/lib/desktop/work-entry.ts:89-92`）只检查 `open`。鼠标悬停打开菜单后，在名称框按 ↩ 开始确认，菜单不会关闭。此时点「暂不起名」会在 `confirming` 期间清空名称；如果确认失败，作者输入的书名就丢了。建议加上 `phase === "idle" && !naming.busy`。

**S5 键盘焦点对比度**：`.we-menu button:focus-visible` 用的是同一层 8% 叠加色，同时 `outline: none`（`work-entry-dialog.css:53`）。键盘焦点只剩约 1.2:1 的背景差，达不到非文本对比度 3:1 的要求，两个菜单都受影响。用户选的是悬停颜色，建议 focus-visible 另外保留 `outline: 2px solid var(--primary)`，与 `.we-ai-button`、`.we-undefer` 一致。

**S6 与方案文字不一致（不影响功能）**：
- 覆盖层是单行横排（`.we-deferred`：`flex` + `nowrap`），方案 §2.3 写的是两行。
- `data-deferred` 的背景用 5% 前景叠加，方案写的是 `--muted`（原因与 R-B4 相同，这样改是合理的）。

请把方案文字改成与实现一致，或者按方案改实现。

**S7 SS-03 失败**：`tests/browser/sidebar-surfaces.test.ts` 的 SS-03（悬停卡片，`0 !== 1`）稳定失败。627 对该夹具只加了 `workEntry: useWorkEntryStore`，不应影响悬停卡片。夹具里挂载 `WorkEntryDialog` 和 SS-06 的修改都标注为 625。请主代理用基线 worktree 确认它是不是 625 或此前就有的问题，不要算进 627 的通过证据。

**S8 `context.ts` 注释错位**：`renderTitlePendingNotice` 插在 `renderPositionPendingNotice` 的 JSDoc（`:96-99`）和函数之间。原来的注释现在挂在新函数上方，两段 JSDoc 连在一起。应该把新函数移到原注释之前。

**S9 其他小点**：
- `creationTitle` 在 `["novels"]` 缓存和 `novels` 都为空时（列表还没加载完）会给出「未命名作品」，可能重名。`fallbackTitle` 也不把 `unavailableWorks` 算进序号。都只会造成重名，不会出错。
- `placeholderTitles` 成功后不删除。每次建书一条，内存影响可以忽略。切换会话不影响它（模块级，按 `requestId` 取值）。

## 已核对、无问题

- `canConfirmWorkEntry` 的 deferTitle 分支只允许 `empty`。`confirmWorkEntry` 在非空文件夹时 title 为空，直接返回 null。`chooseWorkFolder` 在 await 之后读取最新的 `deferTitle`，只在 work/novel 文件夹时清除，`applyProbeName` 照常填名。`suggestWorkTitle` 在 busy 检查之后才清除 `deferTitle`，符合 R-B5。
- ChatPanel、SidebarTree、CreateNovelDialog 三条路径都传了 `deferredTitle`。`composeWizardDraft` 收到的 title 为 `undefined`。`pendingNovelTitle` 是占位名，发送时会重新编号。
- 提示词：只有 `isDeferredNovelTitle` 成立时才注入书名待定段落，带日期的占位名不受影响。段落与 `askUserQuestion` 的描述不冲突（2～5 个选项、不另加「其他」、自带自由输入框）。也不与 `chat.ts:21` 的「不要替作者起正式风格的书名」冲突，那条规则只用于未关联作品的会话。`chat-system*.ts` 里没有冲突的书名规则。
- `next-step-directive` 只在主题不存在时改写 title 约束。调用方是 `desktop/handlers/chat/route.ts:356`。
- `positionPendingNotice` 多了一次 `novel.findUnique`。mock 了 prisma 的单测（`conversation-chat-lifecycle`）是整体替换 `buildChatSystemPrompt` 的，不受影响。
