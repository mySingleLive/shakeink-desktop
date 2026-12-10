# 627 暂不起名 · 测试用例独立审核

审核对象：`docs/627-defer-title-test-cases.md`（下称「用例」）。依据：`docs/627-defer-title-plan.md`（§6 优先）、`docs/627-defer-title-plan-review.md`、`docs/implementation-boundaries.md:3-5`、AGENTS.md 和当前源码与测试夹具。只读审核，没有改源码和测试。

结论：覆盖面基本齐全，B 层两个夹具能承载大部分用例。以下 5 项阻断需要先改用例。

## 阻断

### B1. DT-08～DT-14 标为 U，但被测代码都要读数据库

- `buildChatSystemPrompt`（`src/lib/ai/chat.ts:77-99`）调用 `buildNovelContext`、`renderPrompt` 和 `positionPendingNotice`，后者查 `prisma.theme`（:55-56）。
- `nextStepDirective`（`src/lib/ai/next-step-directive.ts:43-70`）先调 `getStoryWorkflow`，再查 `prisma.theme / character / world`。
- upsertTheme 兜底写在工具层（`src/lib/ai/tools.ts:680-700`），要读作品当前书名，再调 `themeService.upsertTheme`。仓库里目前没有直接执行这个工具 `execute` 的测试。
- 现成可照搬的写法是集成测试：`tests/integration/creation-position-freeform.test.ts:13-28` 用 `Workspaces` + PGlite 迁移建作品，`:138-152`（CPF-I10）在 `works.run` + `runInDatabaseContext` 里设置 `currentPromptCache()` 后断言系统提示。执行工具可以参照 `tests/integration/conversation-transfer.test.ts:87-103`，用 `createAgentTools({ userId, novelId, conversationId })` 取出 `upsertTheme.execute`。

要求：把 DT-08～DT-14 改为集成层（新增 I 层，`tests/integration/*.test.ts`，真实 PGlite），写明按 CPF-I10 的方式建作品和设置提示词缓存。DT-01～DT-07 留在 U 层。不要用 mock prisma 代替，否则兜底读书名这一步测不到。

### B2. DT-07 的断言与方案文字互相矛盾

- 用例 `:15` 要求段落「不含『自己填写』选项」。
- 方案 §6「建议采纳」第一条（plan:112）要求段落写「不要另加『自己填写』选项」，这句话本身就包含「自己填写」。按用例写的断言，照方案实现的段落一定失败。

要求：改成断言具体语句。例如含「自由输入框」「不要另加」，含「titleConfirmed: true」「只改 title」「3 个书名候选」「不要在刚开始时」「不要重复询问」「模板里的主题标题不是书名」，含「作品还没有正式书名（当前为占位名「未命名作品 2」）」；不含「作者选择了暂不起名」。现在的「含『模板』」太宽，任何提到模板的句子都能通过。

### B3. 发送时重算书名会破坏建书的幂等重试，用例没有覆盖

- R-B6（plan:109）让 `ChatPanel.sendText` 在建书前用最新 novels 重算 `fallbackTitle`。
- 建书请求的指纹包含 title：`desktop/service/workspaces.ts` 用 `requestHash({ title, ... })`，同一 `requestId` 遇到不同指纹会报冲突。CPF-I02（`tests/integration/creation-position-freeform.test.ts:39-45`）就是靠「同 title 同 requestId」保证重试幂等。
- `ChatPanel.tsx:1299-1304` 在首次失败后保留 `novelCreationRequestId`。如果第一次 POST 实际已建成「未命名作品」但响应丢失，`invalidateQueries(["novels"])` 或别处刷新后再重算，会得到「未命名作品 2」，再用同一个 requestId 发送，结果是冲突而不是幂等成功。

要求：
1. 方案或用例写明重算只做一次：算出的书名与 `novelCreationRequestId` 一起存下，重试沿用。
2. 加 B 用例：首次 `/api/novels` 返回 500，夹具把 novels 改成含「未命名作品」，再发送；断言第二次请求的 `title` 和 `requestId` 都与第一次相同。

### B4. DT-53 用静态 novels，证明不了「用最新的 novels」

- `tests/browser/chat-empty-state.test.ts:63` 的 GET `/api/novels` 一直返回 `options.novels`，挂载后不会变。DT-53 在挂载前就放入「未命名作品」，确认时和发送时看到的列表相同，所以按旧方案（确认时算）实现也能通过。R-B6 要修的正是两者之间列表变化的情况。
- 方案只说「最新的 novels」，没说来源是 React Query 缓存还是发送前重新 GET。

要求：
1. 写明来源。
2. 夹具的 novels 要能在测试中途修改。用例改为：确认时列表为空 → 填入草稿 → 夹具把列表改成含「未命名作品」并使缓存失效 → 发送，断言 `title` 为「未命名作品 2」。
3. 同一断言也覆盖方案说顺带修掉的两条旧路径，目前没有用例：
   - 向导书名留空（`CreateNovelDialog.tsx:334` 的 `fallbackTitle(novels)`，没有 entry）；
   - 首屏「新建作品」（`ChatPanel.tsx:1557` 的 `handleCreateHeroNovel`）。
4. 暂不起名 + 创作向导（DT-51）也要发送一次，断言 `/api/novels` 的 `title` 是重算后的占位名，并带 `workEntryTarget`。

### B5. DT-62 标为「必须通过」，但执行规则没定义

用例 `:77` 只写「自动回答问答面板，最多 6 轮」。现有的 `scripts/verify-create-mode-626.mjs` 帮不上这部分：它发送后立刻 `stopGeneration()`，没有多轮推进和面板回答。可复用的是 624 的驱动 `~/shakeink-test-roots/worldline-ui-583-evidence/drivers/wl-624.mjs`，它处理 `story-task-navigation` 步骤面板，单问题面板点选项即提交。以下几点要写进用例：
- 「轮」的定义：作者一次提交（发送、回答面板、点导航选项）计一轮；每轮等回合结束再进行下一轮。
- 回答策略：问答面板选第一个选项，不使用自由输入；导航面板选主题步骤。问题文字或选项像书名候选时（例如问题含「书名」），DT-62 阶段不能自动选，必须停下来记录。否则驱动替作者选了书名，作品合法改名，DT-62 会被误判为失败。
- 「第一次 upsertTheme」怎么识别：从工具卡片识别，或者轮询数据库里的 Theme 记录。识别到以后立即读 `/api/novels` 里该作品的 title，并记录工具入参中的 title、titleConfirmed 和工具结果（有没有「书名待作者选定」）。
- 6 轮内没有出现 upsertTheme 时，记为「未执行」并重跑，不能算通过。
- 失败的含义：模型在作者没选的情况下传了 `titleConfirmed: true`，这是方案已经写明的风险，记为真实失败，不能靠重跑掩盖。要记下重跑了几次、各次结果。

## 建议

1. **I 层补充 upsertTheme 用例**（接 B1）：
   - DT-10、DT-11 分「主题不存在」和「主题已存在」两种（plan:93 写明两种都要兜底）；
   - DT-10 的工具结果断言整句「书名待作者选定，已保留「未命名作品」」；
   - 加 `titleConfirmed: true` + 空串或空白 title 的用例，期望保留当前占位名，不能变成带日期的占位名；
   - 加 `titleConfirmed: true` 用在普通书名上的用例，期望行为与改动前相同；
   - 参照 CPF-16（`tests/unit/creation-position-freeform.test.ts:167-169`），用 U 层断言 `upsertThemeToolInput` 能解析 `titleConfirmed`，并核对字段说明的文字。
2. **非工具改名不受兜底影响**：「未命名作品」在主题面板手动保存、侧栏重命名后书名照常改变（`themeService.upsertTheme` 和 `renameNovelTitle` 不经过工具层）。这是回归用例，目前没有。
3. **段落随改名消失**：DT-08 加一步，`titleConfirmed` 改名成功后再生成系统提示，不再带书名待定段落。DT-09 同理，改名后下一步指令恢复原文。
4. **旧作品的副作用**：以前向导留空书名建的「未命名作品」也会命中 `isDeferredNovelTitle`。方案接受了这一点，但应写成明确用例，期望这类作品带段落、受兜底约束，避免以后被当成 bug 改掉。
5. **下一步指令的示例参数**：`desktop/handlers/chat/route.ts:373` 会把工具示例和 `exampleOverrides` 一起发给模型，示例里 title 来自字段说明「书名」。建议 DT-09 同时断言书名待定时 `exampleOverrides.title` 等于当前占位名（方案需要先决定是否这样做）。
6. **DT-32 的断言不全**：方案 §2.3 和 §6 还要求以下几项，应补上：
   - `aria-readonly="true"`，`aria-describedby` 指向说明节点；
   - 不渲染 placeholder；
   - `.we-name[data-deferred]` 的背景为 `--muted`，`user-select: none`，光标为 default；
   - 覆盖层 `pointer-events: none`，点击覆盖层所在位置时焦点落在输入框上。
7. **键盘**：
   - 用 ↓ 打开 AI 起名菜单，再用 ↩ / 空格选中「暂不起名」，焦点移到 ×；
   - Tab 顺序为输入框 → × → ✦；
   - 在 × 上按 ↩ / 空格取消暂不起名；
   - 焦点在 × 上时，先回到输入框再按 ↩ 确认（DT-39 只写了「名称框 ↩」）；
   - Esc 只关菜单，不清除暂不起名。
8. **入口限制**：
   - 没有文本模型时 ✦ 不可用，进不了暂不起名（plan:115）；
   - 选到作品文件夹时 ✦ 隐藏；
   - DT-25 补上 `unsupported-only` 类文件夹。
   可以照搬 `work-entry-dialog.test.ts:270`（WE-88）和 `:111`（WE-73）的场景。
9. **DT-21 的中间状态**：起名进行中这段时间，`deferTitle` 已经是 false，输入框因 busy 只读，不显示覆盖层。
10. **DT-27**：补一个夹具缓存里已有「未命名作品」的场景，IPC 的 title 仍固定为「未命名作品」（R-B6）。
11. **DT-52 侧栏 + 向导**：`chat-empty-state` 夹具没有挂载 SidebarTree（`:25-27` 只挂了 ChatPanel、CreateNovelDialog、WorkEntryDialog），所以 sidebar 来源的向导请求在 B 层没有消费者，只能靠源码断言和 E 层的 DT-63。B3 阻断的问题正好出在 `SidebarTree.tsx:1500-1506`，建议用挂载了 SidebarTree 的浏览器夹具（例如 `tests/browser/sidebar-navigation.test.ts`）直接 `useWorkEntryStore.setState({ wizardRequest })` 做一次真实组件断言。做不到时，DT-63 必须执行，不能标「未执行」。
12. **DT-45 悬停色**：期望值用同页面一个探针元素算出 `color-mix(...)` 的计算值，再与菜单项比较，不要手写 oklch 字符串。悬停前先把焦点移出菜单，避免 `:focus-visible` 干扰「未悬停的项为透明」的判断。
13. **E 层补充**：
    - DT-60 的只读形态截两套主题；
    - DT-61 断言侧栏「未命名作品」没有「暂定」徽标（R-B2 取消了徽标扩展，方案 §3 原文的「带暂定」已失效）；
    - DT-65 的对比字段漏了参考案例 `referenceCases`，并说明怎么读主题（API 还是复制作品数据库）；
    - 记录改名后文件夹清单的 `title` 仍是「未命名作品」，这是现有行为，不算失败；
    - DT-61「根已有同名作品时带序号」在隔离根里要先造一个「未命名作品」，否则这半句不会执行。
14. **回归范围**：DT-46 和 DT-67 改为整文件跑 `tests/browser/work-entry-dialog.test.ts`（含 625 的 WE 用例）和 `tests/browser/chat-empty-state.test.ts`，以及 `tests/unit/create-mode-menu.test.ts`、`tests/unit/work-entry*.test.ts`、`tests/integration/creation-position-freeform.test.ts`。
15. **DT-01**：方案正则 `/^未命名作品(?: \d+)?$/` 本身不认首尾空格。用例把「 未命名作品 12 」判为 true，依赖先 trim。当前 `src/lib/novel-title.ts:21-23` 确实先 trim，建议在方案或用例里写明。另外，工作区里已有部分 627 实现（`src/lib/novel-title.ts`、`src/lib/work-entry-rules.ts:23-41`），用例审核结论应在写测试前落实，保证测试先于实现失败一次（TDD）。
