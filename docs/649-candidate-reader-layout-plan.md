# 649 候选稿页面改用正文页同款布局 · 技术方案（v6）

> 状态：**v6——已按四轮独立审核修订（v1 / v3 / v4 / v5 均 FAIL）；待快速复审**。
> 独立审核：`docs/649-candidate-reader-layout-plan-review.md`（v1）、`-review-2.md`（v3）、`-review-3.md`（v4）、`-review-4.md`（v5）。
> 依据：调研 `docs/649-candidate-reader-layout-research.md`（§9 记录 v2–v8 审核修订）；设计稿 `design/candidate-reader-layout/index.html` v8。
> 批准：2026-12-18 用户「UI审核通过，继续」——按设计稿 v8 绘制内容实施；未逐条回答的 Q1–Q10 **按设计稿推荐项执行**。本方案不偏离已批准推荐项。

## 1. 目标与范围

候选全文面板（tab type=`chapter-candidate`，`src/components/content/CandidatePanel.tsx`）改用正文页（`ChapterContentPanel.tsx`）同款的顶栏、阅读排版与编辑器外框；候选稿特有的按钮与功能全部保留。

**批准配置（设计稿 v1–v8 逐轮修订的最终态）**

1. 顶栏与正文页同构：面包屑「卷 › 章」+ 三项平铺文字（候选稿 / 变体 / 状态）+ 次要文本（`N 字 / 档 min–max（超档）· 基于修订 N`）+ 右侧候选操作；顶栏容器 ≤640px 时隐藏次要文本。
2. 顶栏三项为平铺文字，**颜色与样式同右侧次要文本**（`text-xs text-muted-foreground`、常规字重、无底色无胶囊），不使用语义色（v8）。
3. 阅读器章首 meta 用**分色标签**：候选稿（`bg-foreground/12 text-foreground font-medium`，v5 方案 B）、变体（`bg-primary/10 text-primary`）、状态（可采用 `bg-success/12 text-success`、已采用 `border border-success/40 text-success`、未通过检查 `bg-destructive/10 text-destructive`、其余 `bg-muted text-muted-foreground`）——后两者与对话侧抽卡卡片标签一致（v4）；其余为文本「N 字 · 档 min–max（超档）」，**超档仍用 `text-destructive`**（设计稿 Q7）；结尾标记「候选稿完」+ 字数。
4. 编辑器仍为同一 `MarkdownEditor`（`ClassicEditorChrome`），只读两档「预览 + 评审」；接入 `reader`（书页 / 章首 / 结尾 / 阅读设置，与正文共用 `useChapterReaderStore`）。
5. 取消底部操作条；采用 / 改进按钮移到顶栏右侧；硬检查警告与采用失败提示移到顶栏下的横幅区。
6. 「以此为基础改进…」的输入框改为**锚在按钮下方的弹出框**（v2，宽 420px / 内边距 16px / 输入框 5 行 14px / 按钮 default 尺寸）。
7. 悬浮「生成 N 张新候选」弹出**抽卡设置浮层**（v3）：数量 1–5、字数范围、重置；设置浮层主按钮文案为「生成新候选」；改进浮层主按钮文案随数量变化（「生成 {N} 张新候选」，默认 3）。
8. 评分指示器锚在面板根右下（与正文页同位）；候选维度 `candidateId` 隔离不变。

**不在范围**：候选稿开放编辑 / 分屏（Q1）；候选页 `⋯` 菜单（Q3）；框选 AI 工具栏（Q6）；对话侧抽卡卡片、选卡操作面板、正文页、历史版本的改动；候选数据模型与服务层协议（Q10 仅改文案与提示词条款）。

**覆盖的既有批准范围**（同一要求以后者为准，实施时同步 `docs/implementation-boundaries.md`）：docs/630「候选稿保持原样」、docs/611「阅读器为 chapter-content 专用」、docs/612「框选 AI 仅作品正文」。

## 2. 实现相关现状（行号已按独立审核回填）

| 事实 | 位置 |
| --- | --- |
| 候选面板结构（顶栏 / 硬检查条 / 正文区 / 错误条 / 改进框 / 底部操作条） | `CandidatePanel.tsx:163-301` |
| 正文页结构（面包屑顶栏 + `⋯` 菜单 / 横幅 / 编辑器 `reader` / 评分指示器锚面板根） | `ChapterContentPanel.tsx:305-458` |
| `useChapterReader(chapter, words, readOnly, hasContent)`：header/footer/toolbar/attributes/style；footer 在 `readOnly \|\| !hasContent` 时为 null；章首/结尾字数受 `showWords` 控制 | `ChapterReader.tsx:280-295`、:30-57 |
| 编辑器 `reader` 透传与「阅读设置仅 preview/split 档渲染」 | `MarkdownEditor.tsx:518,597-602` |
| 对话侧抽卡设置浮层（悬停 120ms 开 / 250ms 关 / 钉住 / Esc / 点外部；默认取 `draw.wordMin/wordBudget`）、校验、设置记忆 | `CandidateDrawCard.tsx:108-270`、`use-draw-redraw-settings.ts`、`draw-redraw.ts:36-41` |
| 改进文案写死「再抽 3 份候选」；调用点：候选面板、选卡面板、评分卡、评审面板 + `buildCardActions` 内 7 处 | `card-select-actions.ts:111-117`（外部 `CandidatePanel.tsx:155`、`CandidateActionPanel.tsx:170`、`ScoreHoverCard.tsx:60`、`ScoreReportPanel.tsx:336`；内部 197/214/223/242/251/259/280） |
| `drawChapterCandidates` schema 已支持 `count`(1–5) / `wordMin` / `wordBudget`（须同传），**服务层拒绝 >`REDRAW_WORD_LIMIT`(20000)**；描述与提示词只在换一批条款写数量 / 字数 | `src/lib/ai/tools.ts:1839-1852`、`src/lib/services/chapter-draw.ts:117-124`、`src/lib/prompts/chat-system.ts` 三点十 4 |
| `wordBounds` 对 `minimum` 返回 `max: null`；候选档位上限可达 200000 | `src/lib/word-requirement.ts:3,10-13` |
| `getChapter` 不含字数档；章节规划档在 `planningDocument` | `chapter.ts:40-45`、`content-candidate.ts:48-51`、`types.ts:311-321` |
| 内容抽屉浮层钩子 | `src/lib/desktop/content-drawer-context.tsx`（`useContentDrawerPopup`） |

## 3. 架构决策

### AD-1 复用阅读器：抽取共享布局 + 新增候选阅读器

在 `ChapterReader.tsx` 抽取 `useReaderLayout()`（返回 `toolbar` / `className` / `contentClassName` / `attributes` / `style`，并保留 `useReaderPageZoom()` 与字体下载副作用），`useChapterReader` 改为「`useReaderLayout()` + 章节 header/footer」的薄封装，**行为逐字不变**（正文页零回归）。

新增 `useCandidateReader(chapter, candidate, words, hasContent)`：

- header：卷名 / 章节号 / 章题沿用 `chapterHeading` 与阅读设置开关；meta 为三个分色标签 + 文本「N 字 · 档 min–max（超档）」，其中**字数与档位文本受 `showWords` 控制**（关闭时隐藏，与正文一致），超档用 `text-destructive`。
- footer：**不受 `readOnly` 影响**（已丢弃稿也显示），但**空稿（`!hasContent`）不显示**；结尾「候选稿完」+ 字数同样受 `showWords` 控制。
- 不显示章节状态（候选维度信息已由标签承担）。
- **缩放监听去重（缺陷修复，随本条一并落地）**：`useReaderPageZoom` 每次调用都向 window 注册一个 wheel 监听（`ChapterReader.tsx:263-276`），而内容 tab 保持挂载（`ContentTabs.tsx`）。正文与候选两个 reader 同时挂载时，同一次 Ctrl+滚轮会被两个监听各乘一次 `factor`（步长翻倍，≈27% 而非 `CR611-70` 的 ≈12.7%）；多个正文 tab 同时打开时该问题已存在。改为**模块级单例监听 + 引用计数**（首个挂载注册、最后一个卸载移除），单 reader 行为不变。

### AD-2 顶栏与标签

- 顶栏：`flex shrink-0 items-center gap-2 border-b bg-card px-4 py-2.5`（保留 `flex-wrap`）；左侧 `.chapter-crumb` + 三项平铺文字 + 次要文本；右侧「采用这张 / 替换当前正文，采用这张」与「以此为基础改进…」（原 testid、禁用与加载文案不变；已采用态为「已采用 · 让参谋继续推进」）。
- 三项平铺文字与次要文本同为 `text-xs text-muted-foreground`；状态语义只体现在**文字内容**，不体现在颜色（v8）；次要文本里的「（超档）」保留 `text-destructive`。
- 章首 meta 标签在候选面板本地实现（与对话侧 `statusBadgeClass` 同语义、同 class 值），**不改对话侧文件**。
- 新增 CSS：顶栏容器查询 `@container (max-width: 640px)` 隐藏次要文本（章首 meta 已有同样信息）。

### AD-3 布局与锚点

根容器 `relative flex h-full flex-col`（去掉 `bg-editor`）；编辑器 `className="min-h-0 flex-1 rounded-none border-0"`；横幅区（硬检查警告 `bg-warning/6` + `text-warning`、采用失败提示 `role=alert` + `bg-destructive/6`）位于顶栏之下、编辑器之上；取消底部操作条；`ScoreIndicator` 移到面板根（默认 `absolute bottom-24 right-4 z-30`）。

### AD-4 改进浮层

Base UI `Popover`（Root / Trigger / Portal / Positioner / Popup）+ `useContentDrawerPopup`，与 `ChapterReaderSettings` 同构；`side="bottom" align="end" sideOffset={6}`；新增样式类 `.candidate-improve-popup`（宽 420px、最大 480px、内边距 16px、圆角 `var(--menu-radius)`、`--popover` 底、1px `--border`、`--menu-shadow`）；内容为原 textarea（占位文案不变，5 行 / 14px）+「收起」+ 主按钮「生成 {N} 张新候选」（`size="default"`）；触发按钮展开时 `aria-expanded`；Esc / 外部点击 / 收起 / 发送成功关闭（沿用 `setImproveOpen(false)`）；不改 `chat:send-message` 链路。

### AD-5 抽卡设置浮层

新增 `src/components/content/candidate-draw-settings.tsx`（候选面板专用，**不改对话侧** `DrawRedrawControl`）：

- 复用 `useDrawRedrawSettings` / `drawRedrawSettingsOf`（按 chapterId 会话内记忆，与对话侧共用一份）、`redrawWordRangeError`、`REDRAW_DEFAULT_COUNT` / `REDRAW_MAX_COUNT` / `REDRAW_WORD_LIMIT`。
- 用 Base UI `Popover` + Portal（自带碰撞翻转，避免窗口较矮时伸出视口），**受控 open**：悬停 120ms 开、移出 250ms 关、框内交互后钉住、点外部 / 提交后关闭。**内层 Popover Root 必须留在改进浮层的 React 子树内**（Base UI 1.8 内层 Root 复用外层 tree，才能阻断外层 Esc）；Portal 之后悬停的 enter / leave 需同时挂在触发器与 Popup 上（对话侧靠 `wrapRef` 包裹，见 `CandidateDrawCard.tsx:203`），否则移入浮层会被 250ms 关闭。
- **Esc 只关最上层**：设置浮层打开时按 Esc 只关闭设置浮层，不得连带关闭改进浮层（参照 `ChapterReader.tsx:163-164` 的 `details.cancel()` 模式）；列入浏览器用例。
- 内容：标题「抽卡设置」、数量 1–5 分段、字数范围两输入 +「字」、校验提示、说明文案、「重置」+ 主按钮「生成新候选」。
- 语义：点「生成新候选」= 保存设置并立即发送改进抽卡（底稿 = 本候选，feedback = 输入框内容），与直接点改进浮层主按钮同一动作。
- **预填值无效 / 越界时的行为（闭环）**：仅当**无有效记忆**且预填值不满足 `redrawWordRangeError`（1 ≤ 下限 ≤ 上限 ≤ 20000，含候选档位为 `minimum`（无上限）或缺失）时进入该状态；`drawRedrawSettingsOf` 有合法记忆时以记忆为准：
  - 设置浮层：字数输入框**留空**并显示校验提示；设置浮层主按钮「生成新候选」**禁用**，直到作者填写合法范围；「重置」回到同一留空态。
  - 改进浮层主按钮「生成 N 张新候选」：**保持可用**，发送时**不带字数覆盖**（只带数量，等同现状行为），并在改进浮层内显示一行说明「当前字数范围无效，本批不指定字数范围（按本章规划档）」。
  - 服务层同样拒绝 > 20000（`chapter-draw.ts:117-124`），因此绝不发送非法覆盖。

### AD-6 浮层预填值与生效规则（按设计稿 Q9 推荐执行）

- **合法记忆的判定**：`useDrawRedrawSettings.byChapter[chapterId]` 存在，且 `redrawWordRangeError(wordMin, wordBudget)` 返回 null。
- **实现契约（供用例引用）**：新增纯模块 `src/lib/candidate-improve.ts`，导出 `candidateWordDefaults(requirement)`（`null` = 留空态）与 `candidateImproveSend({ …, memory, draft, defaults, source })` → `{ message, save, notice }`；预填无效且无记忆时 `notice=true`，改进浮层显示说明行「当前字数范围无效，本批不指定字数范围（按本章规划档）」。
- **预填值**：有合法记忆（按 chapterId，与对话侧共用）时取记忆；无记忆时取**候选当前档位** `wordBounds(detail.wordRequirement)`（面板已有数据，零新增读取；与顶栏「档 min–max」同源）。**不新增接口字段、不新增服务读取。**
- **生效规则（关键，按「有记忆 / 无记忆」分流）**：
  - **有合法记忆**（作者显式保存过）：**始终随设置发送字数覆盖**并附「字数范围调整为 X～Y 字（仅本批候选，不改卷章大纲）」，即使本轮未改动数字——与对话侧一致（对话侧 `defaults` 是批次实际档位，记忆 ≠ defaults 时即附句）。记忆是作者显式设置，**不得因「未改动」被静默丢弃**。
  - **无记忆且预填值（候选档位）未改动**：**不发送字数覆盖**，模型不传 `wordMin/wordBudget`，服务层按**本章规划档**生成（`chapter-draw.ts:217-218` 回落 `assessment.wordMin/wordBudget`）——与浮层说明文案「默认取本章当前规划档」一致。
  - **无记忆但作者改动了数字**：附字数句，按所填范围覆盖本批。
- **已知局限**：无记忆且候选批次曾用覆盖档生成时（候选档位 ≠ 规划档），预填值显示候选档位但未改动时实际按规划档生成（设计稿 Q9 已记录）。后续可选：把预填值改为读取本章规划档（候选详情接口顶层附加 `chapterWordRange`，`planningSchema.safeParse` + 异常降级 null），或改说明文案——**本次不做**。
- 与对话侧的差异：对话侧 `defaults` 取 `draw.wordMin/wordBudget`（批次实际档位），本面板以候选自身档位为基线；无覆盖批次时两者一致。边界：记忆值恰好等于批次档位时，对话侧不附句、候选面板仍附句——两者结果等价（同为该范围），无行为差异。

### AD-7 协议文案与提示词同步（Q10）

- `improveMessage(input, feedback?, settings?)`，`settings?: { count?: number; wordMin?: number; wordBudget?: number; defaults?: { wordMin: number; wordBudget: number } }`（**基线显式入参**，与 `redrawInstruction(chapterTitle, defaults, settings)` 同构）：
  - `count` 省略 → 3，文案与现状**逐字相同**；`wordMin/wordBudget` 省略 → 不附字数句。
  - `wordMin` 与 `wordBudget` **同时给出**时：附「字数范围调整为 X～Y 字（仅本批候选，不改卷章大纲）。」；**例外**：若同时给出 `defaults` 且与 `defaults` 相同 → 不附句（表示「未改动基线，不覆盖」）。只给出其中一个视为非法调用（与工具 schema「须同传」一致），由调用方保证。
  - 面板调用（与 AD-6 一一对应）：**有合法记忆** → 传字数范围且**不传 `defaults`**（强制附句，记忆生效）；**无记忆且未改动** → **不传字数范围**（不附句，按规划档）；**无记忆且已改动** → 传字数范围 + `defaults` = 候选当前档位（不同 → 附句）；预填无效且无记忆 → 不传字数范围（AD-5）。
  - `defaults` 的语义是**基线档位**（候选当前档位），**不是**记忆值——避免把作者显式保存的设置当成「未改动」而丢弃。
  - 不传 `settings` 的调用点（选卡面板、评分卡、评审面板、`buildCardActions` 内 7 处）零影响。
- `src/lib/prompts/chat-system.ts` 三点十 4：底稿改进条款补一句「文案指定『再抽 N 份』传 count=N，指定『字数范围调整为 X～Y 字』传 wordMin=X、wordBudget=Y（仅本批候选，不改卷章大纲）」；`src/lib/ai/tools.ts` 的 `drawChapterCandidates` 描述同步。`chat-system-compact.ts` 无对应条款，不改。
- 不改工具 schema、不改服务层。

### AD-8 只读、评论与视图记忆

`readOnly={detail.status === "discarded"}` 不变（已丢弃稿评论按钮隐藏为现状）；候选阅读器 footer 不受 `readOnly` 影响；评论目标 `CANDIDATE_CONTENT`、评审目标 `CHAPTER_CONTENT + candidateId`、按 tab.id 的视图记忆均不变。

## 4. 文件改动清单

| 文件 | 改动 | 类型 |
| --- | --- | --- |
| `src/components/content/CandidatePanel.tsx` | 顶栏 / 横幅区 / 改进浮层 / 抽卡设置 / 阅读器接入 / 评分锚点重排 | 修改 |
| `src/components/content/ChapterReader.tsx` | 抽取 `useReaderLayout`；新增 `useCandidateReader` 与候选 header/footer | 修改 |
| `src/components/content/candidate-draw-settings.tsx` | 抽卡设置浮层（候选面板专用） | 新增 |
| `src/lib/card-select-actions.ts` | `improveMessage` 增加可选 `settings`（含 `defaults` 基线） | 修改 |
| `src/app/desktop.css` | `.candidate-improve-popup`、抽卡设置浮层、顶栏容器查询 | 修改 |
| `src/lib/prompts/chat-system.ts`、`src/lib/ai/tools.ts` | 底稿改进条款的数量 / 字数同步 | 修改 |
| `tests/unit/*`、`tests/browser/candidate-reader-layout.test.ts` | 新增用例（见 §6） | 新增 |
| `docs/implementation-boundaries.md`、`docs/requirements-traceability.json` | 批准登记与验收台账 | 修改 |

## 5. 数据与接口变更

- **无接口变更、无数据库迁移**；不写任何新持久化状态（抽卡设置沿用会话内 store）。

## 6. 验证策略

- **单元**：`improveMessage` 有 / 无 `settings` 的逐字文案；`defaults` 相同则不附字数句、不同则附、不传 `defaults` 则强制附；默认值推导纯函数（候选档位三态：正常 / `minimum` 无上限 / 缺失；含 >20000 越界）；面板发送口径四态（**有记忆未改动 → 附句** / 无记忆未改动 → 不附句 / 无记忆已改动 → 附句 / **预填无效且无记忆 → 不附句**）。
- **浏览器**（真实组件 + 真实 CSS + Chromium，沿用 `tests/browser/chapter-reader.test.ts` 的内联 harness 结构）：新增 `tests/browser/candidate-reader-layout.test.ts`，覆盖顶栏结构与三项文字样式、章首分色标签与超档色、阅读器与阅读设置、结尾标记（含已丢弃稿与空稿）、取消底栏、横幅区位置、改进浮层开合、抽卡设置浮层（悬停 / 数量 / 字数 / 重置 / 生成新候选 / Esc 只关最上层 / 移入浮层不关闭 / 越界留空 + 设置浮层主按钮禁用 + 改进浮层主按钮仍可发送且不带字数句）、发送文案含数量与字数（含**覆盖批次**：候选档位 ≠ 规划档时，未改动预填值 → 不附字数句；改动后 → 附句；以及**有共享记忆且未改动 → 仍附句**）、评分指示器锚点、窄面板（次要文本隐藏、书页铺满）、**正文 tab 与候选 tab 同时打开**、正文页零回归。
- **回归**：`tests/browser/chapter-reader.test.ts`、`content-tabs*`、对话侧抽卡相关用例；`npm test`（unit + integration）、`npm run typecheck`。
- **执行命令**：浏览器用例 `node --import tsx --test --test-concurrency=1 tests/browser/candidate-reader-layout.test.ts`（与 `scripts/check-workspace-surfaces.mjs:18` 同口径）；全量浏览器套件按同一脚本口径跑。
- **真实目标系统**：`npm run build`（需 Node 24，见 `.nvmrc`）后 `npm start` 启动真实 Electron 应用，打开候选稿 tab 逐项核对并留截图证据。

## 7. 分阶段

- **P0**：结构与阅读器（AD-1 / AD-2 / AD-3 / AD-8）+ 对应用例。
- **P1**：改进浮层与抽卡设置浮层（AD-4 / AD-5 / AD-6）+ 协议文案与提示词（AD-7）+ 对应用例。
- **P2**：台账、文档与真实 Electron 验证。

## 8. 待审核点

1. **AD-6**：按设计稿 Q9 推荐执行（候选当前档位、零新增读取、说明文案保持原文），已知局限与后续可选方案已写明。
2. **AD-5**：候选面板自带抽卡设置组件、不抽公共组件给对话侧复用（避免本次改动对话侧）；越界路径已闭环。
3. **AD-7**：提示词与工具描述的措辞（只补底稿改进条款的数量 / 字数，不改换一批条款）。
4. 顶栏 ≤640px 隐藏次要文本的容器查询是否保留（Q7）。
5. 设计稿规格表「样式同顶栏」的陈旧措辞已改为「分色标签，与顶栏平铺文字不同」，实现以本方案 §1.3 为准。
