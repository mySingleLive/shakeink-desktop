# 627 暂不起名 · 技术方案独立审核

审核对象：`docs/627-defer-title-plan.md`。依据：方案 §0、`docs/implementation-boundaries.md` USER-2026-12-10-DEFER-TITLE、AGENTS.md 和当前源码。只读审核，没有改源码。

结论：方案方向可行。以下 6 项阻断要在方案里改完再写用例。

## 阻断

### B1. 主题环节的硬性指令会让 AI 自行起名，绕过「作者选定后才改名」

- `src/lib/ai/next-step-directive.ts:70-71`：还没有主题时，下一步指令要求 upsertTheme 时「title 必须非空」。暂不起名的作品第一步就是主题，这条指令和方案 §2.5 的「保持占位名」在同一轮出现，弱模型很可能编一个正式书名填进去。
- `src/lib/ai/tools.ts:66-67`：`upsertThemeToolInput.title` 是必填 `z.string()`，模型通常会填值，而不是留空。§2.5 的「title 留空时回退为当前书名」只覆盖留空，覆盖不了模型编出来的书名。
- `src/lib/services/theme.ts:43-44`：upsertTheme 会同步 `Novel.title`，所以一旦填了新书名，作品立刻改名，侧栏的「暂定」也随之消失。

要求：
1. 书名待定时，下一步指令改为「title 填当前书名「未命名作品…」」。
2. 书名待定段落写明：在作者选定之前，upsertTheme 的 title 必须原样填当前占位名。
3. 决定是否加服务端兜底。可选做法之一：作品是占位名时，工具层只接受「占位名」或「本会话最近一次 askUserQuestion 回答中出现的书名」。不加兜底的话，要在风险里写明完全依赖提示词。
4. E 层加一条检查：AI 第一次 upsertTheme（主题环节）之后，书名仍是「未命名作品」。这比最后「侧栏书名改变」更能说明「作者选定后才改名」。

### B2. 放宽 `isTentativeNovelTitle` 会改变 AI 发起建书的现有流程，方案没有说明

- 方案打算让 `renderTitlePendingNotice` 在书名是占位名时注入。如果判断依据是放宽后的 `isTentativeNovelTitle`，它也会命中 `startNovelFromChat` / upsertTheme 生成的「未命名作品·M月D日」（`src/lib/ai/tools.ts:337`、`:686`）。
- 625 的批准条款写明「对话中 AI 发起的建书保持原流程」（implementation-boundaries.md:11）。原流程是作者未确认书名时先用暂定名、「定题后随时可改」（`src/lib/ai/chat.ts:21`），并没有让 AI 主动推候选。
- 段落里「作者选择了暂不起名」这句话，对带日期的占位作品和以前在向导里留空书名建的作品都不属实。

要求：明确段落注入的范围，任选一种：
- 只认 `/^未命名作品(?: \d+)?$/`，不认带日期的占位名；
- 或者把带日期的占位名也纳入，但在方案里写明这是对 625 原流程的改动，并说明理由。

段落文字改成中性表述，例如「作品还没有正式书名」，不要断言作者做过选择。

### B3. 两个消费请求的入口有一个漏改，侧栏向导会把占位名写进提示词

- `src/components/layout/SidebarTree.tsx:1500-1506` 和 `src/components/layout/ChatPanel.tsx:1745,1759` 都只把 `{ title, target }` 存进 `createEntry`，再交给 CreateNovelDialog。§2.4 只改 ChatPanel 和 CreateNovelDialog，没提 SidebarTree，也没提 ChatPanel 向导分支的 `setCreateEntry`。
- 结果：从侧栏创建、选创作向导时，`deferredTitle` 会丢失，`composeWizardDraft(filters, resolved, entry?.title)`（`CreateNovelDialog.tsx:326`）会写出「我想创作一部新小说《未命名作品》」。

要求：
1. 两处 `createEntry` 的类型和赋值都带上 `deferredTitle`。
2. CreateNovelDialog 的 `entry` 类型同步修改。
3. 用例覆盖侧栏 + 向导、对话首屏 + 向导、对话创建这三条路径。

### B4. `--accent` 在玄墨主题下几乎看不出高亮，方案 §1 的推理不能成立

用 `src/app/globals.css` 里的令牌计算，对比度如下：

| 主题 | 菜单底色 `--popover` | 现用 `--muted` | 改用 `--accent` |
| --- | --- | --- | --- |
| 玄墨（`.ink`，:216/223/225） | #171312 | #181413，1.009:1 | #1c1815，1.046:1 |
| 宣纸（`.paper`，:131/138/140） | #fcf8ee | #eae1c8，1.23:1 | #e9dfc4，1.25:1 |

- 在宣纸主题下，现有高亮本来就看得见，改成 `--accent` 几乎没有变化。
- 在玄墨主题下，1.046:1 和现在一样看不出来。也就是说，用户要求的「要有高亮」在玄墨主题下仍未满足。应用里其他下拉菜单（`src/components/ui/dropdown-menu.tsx:103` 等的 `focus:bg-accent`）在玄墨下有同样的问题，「与其他下拉一致」不等于「看得见」。

要求：
1. 方案写明这组对比度。
2. 先在真实 Electron 里截两套主题的悬停图交给用户确认。
3. 用户不接受的话，提出替代方案并让用户选，例如只在本对话框作用域里用更亮的玄墨悬停色，或者改用 `color-mix(var(--foreground) 8%)`。

用户的选择以用户为准，但不能在看不出效果的情况下标记为满足要求。

### B5. 状态转换有两个漏洞

1. `cancelNaming()`（`src/lib/desktop/work-entry.ts:59`）只调用 abort。被中止的请求在 catch 里因为 `!current()` 直接返回（:180-181），不会把 `naming.busy` 改回 false。chooseWorkFolder 为此在 :94 手动写了 `busy: false`。`deferWorkTitle()` 同样要显式设 `naming.busy = false`，否则 ✦ 一直转圈，输入框一直是 `readOnly`（`WorkEntryDialog.tsx:167`）。另外，`openMenu` 在 busy 时直接返回（`WorkEntryDialog.tsx:48`），所以用户在界面上进不了「起名中 → 暂不起名」这条路径。方案要说清楚这条转换是否需要存在；如果不需要，删掉「中止正在进行的起名」这句话，免得写出没人走的代码。
2. `suggestWorkTitle` 里清除 `deferTitle` 的位置必须放在 `if (!state.open || state.naming.busy) return`（:162）之后。否则重复点击会只清掉暂不起名，却不起名。还要写明起名失败时的结果：名称为空、暂不起名已取消、显示错误提示。这个结果与用户「选快速起名会取消」的选择一致，但要写成用例。

### B6. 占位名的取值时机和数据来源写错

- 方案 §1 说主进程 confirm 会「把 title 写入作品清单」，这不对。`desktop/main/work-entry.ts:79-99` 的 confirm 不读 title；`desktop/main/index.ts:604` 也没有把它传进去，title 只经过 zod 校验（`desktop/shared/work-entry.ts:28`）。书名真正写入是在首条消息发送时调用 `/api/novels`（`ChatPanel.tsx:1304`）。
- 所以在 confirm 时算 `fallbackTitle` 来得太早。从 confirm 到首条消息发送可能隔很久，期间如果另有流程建了「未命名作品」（例如向导留空书名，`CreateNovelDialog.tsx:334`），就会出现两个同名作品，违反「重名时加序号」。
- `["novels"]` 缓存的形状是 `{ novels, unavailableWorks }`（`WorkEntryDialog.tsx:131`），不是数组。缓存未加载时还会得到 undefined。

要求：
1. 发给 IPC 的 title 用固定的「未命名作品」，只为满足 zod，不进入业务。
2. 暂不起名标记随请求和 `pendingNovelTitle` 一起传递。
3. 在 sendText 建书前（`ChatPanel.tsx:1299` 附近），用最新的 novels 重算 `fallbackTitle`。或者至少在 ChatPanel / CreateNovelDialog 消费请求时计算，这两处已经有 `novels`。
4. `confirmWorkEntry` 的签名保持不变，不让 4 个调用点（`WorkEntryDialog.tsx:152,169,195,199`）和测试都传 novels。

## 建议

1. **askUserQuestion 自带自由输入。** `src/lib/ai/tools.ts:362` 写明「不要自己加『其他』选项（面板会自动附带自由输入框）」。段落里的「并允许作者自己填写」容易让模型加一个「自己填写」选项，与工具说明冲突。建议改为「面板自带自由输入框，作者可以填写自己的书名」。3 个候选符合 2~5 个选项的限制。理由要写在问题文字里还是选项里，要说清楚，选项最长 200 字。
2. **改名要用 upsertTheme 重传全部字段。** schema 中 synopsis、channel、genre 等都是必填（tools.ts:66-78），只改书名也得整份重传，可能顺带改坏其他字段，还会触发 `advanceStageQuietly(SETTING)` 和一次版本快照。可以考虑在段落里要求「先读当前主题，再原样回填」，或者评估增加一个只改书名的工具并调用 `renameNovelTitle`（theme.ts:32）。至少 E 层要检查改名前后其他主题字段没变。
3. **向导主题模板自带标题。** 主题模板的 prompt 以「【主题】灵气复苏我先行」开头（`src/lib/creation-wizard/templates/theme-a.ts:10` 等），模型很容易把它当书名。段落里加一句「模板标题不是书名」，E 层用一个选了主题模板的向导跑一次。
4. **没有文本模型时 ✦ 整体不可用**（`WorkEntryDialog.tsx:47,62`），「暂不起名」本身不需要模型，却也会进不去。向导在没有模型时也能准备草稿。请决定：没有模型时是否单独允许「暂不起名」。如果维持现状，写进方案。
5. **选中「其他内容」文件夹时清除暂不起名是否合适。** `other`、`unsupported-only`、`protected`、`work-incomplete` 这几类文件夹的对话框标题仍是「创建作品」（`work-entry-rules.ts:8`），用户通常会改选一个空文件夹，清掉暂不起名等于让用户重选一次。建议只在 `work` / `novel` 时清除。
6. **可访问性。**
   - 只读输入框的值为空，读屏会读「作品名称，只读，空白」。`aria-describedby` 应同时指向「暂不起名」和说明，或者改用 `aria-label="作品名称：暂不起名"`。
   - 覆盖层 `.we-deferred` 要加 `pointer-events: none`，并且 `aria-hidden`，避免读两遍。
   - 用户从菜单选「暂不起名」后，菜单卸载，焦点会落到 body（`quickName` 和 closeMenu 都不移动焦点）。应明确把焦点移到 × 或输入框。
   - 只读状态下按 ↩ 确认的行为照旧，测试要覆盖。
7. **`help` 和 `replacing` 的联动。** `help`（`WorkEntryDialog.tsx:155`）要加上 `!deferTitle` 条件。`setReplacing(false)` 的依赖是 `[name, folder]`（:144），切换暂不起名时 name 可能一直是空字符串。建议把 `deferTitle` 加进依赖。
8. **悬停规则的范围。** 对话框里展开的列表确实只有 `.we-menu`（AI 起名）和 `.we-menu.we-menu-up`（创建方式）两个，`.we-pop` 是输入浮窗，文件夹选择是原生对话框，方案的判断正确。`.we-ai-button:hover`（css:33）也用 `--muted`，它不属于列表，可以保持不变，但最好统一说明。另外，键盘焦点在一项、鼠标悬停在另一项时，会同时出现两处高亮（现有行为），可以接受，但要写明。
9. **测试计划。**
   - U 层要直接断言：`buildChatSystemPrompt` 在 full 和 compact 两档下都带上书名待定段落（chat.ts:93-97）；带日期的占位名按 B2 的结论处理；upsertTheme 的 title 为空时保留「未命名作品 2」；next-step-directive 在书名待定时的文字。
   - B 层的悬停用 Playwright `hover()` 加 `getComputedStyle`，比较两套主题下的背景值，并且要断言与 `--popover` 不同，不能只断言「等于 `--accent`」。
   - E 层能证明的：真实对话框和菜单的形态、侧栏和标签页的「暂定」、首条消息建书的书名、首次 upsertTheme 后没有改名（B1）、作者选定后改名，以及悬停截图。不能证明的：模型在什么时机提问、候选质量、是否总能遵守规则。这些只能记为「观察到 / 未观察到」，方案已经这样写，保持即可。
   - 「文件夹清单里是未命名作品」这一条要核对：清单写入发生在 `/api/novels`（index.ts:899-921 之后），不在 confirm。
10. **风险补充。** 除了「作者手写成『未命名作品』会被当作暂定」，`fallbackTitle` 的正则也会把手写的「未命名作品 7」算进序号，这与现有行为一致，写一句即可。
