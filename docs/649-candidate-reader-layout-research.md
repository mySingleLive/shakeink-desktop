# 调研：候选稿页面改用正文页同款布局、样式与 Markdown 编辑器

日期：2026-12-18
状态：调研完成，结论均附源码位置。本轮按用户指定顺序只交付「调研文档 → UI 设计稿（HTML，待用户审核）」，代码实现与测试在设计稿审核通过后进行。设计稿当前为 v8（`design/candidate-reader-layout/index.html`），已按 2026-12-18 审核意见修订八处（见 §9）。
编号：649（前序最大编号为 648）

## 1. 用户诉求与范围

用户要求（附当前候选稿页截图）：**正文抽卡的候选稿页面，也使用正文页面的同款布局、样式、Markdown 编辑器；候选稿页面特有的按钮和功能要保留。**
交付顺序由用户指定：调研文档 → UI 设计稿（HTML，需要审核）→ 代码实现 → 测试。

用户截图与源码一致，可作为现状证据：顶栏为衬线标题「《第01章 铜秤称过的孩子》候选稿 · 沉浸氛围」+ 变体/状态/字数档/基于修订徽标；编辑器工具条为「字数 2,580 · 评论 0」+ 右侧「预览 / 评审」；正文区是普通预览排版（无书页、无章首、无阅读设置）；右下角悬浮评分指示器；最底部为编辑器状态栏「Markdown · 玄墨」。

范围：本条只覆盖**候选全文面板**（tab type=`chapter-candidate`，`src/components/content/CandidatePanel.tsx`）。对话内的抽卡卡片（`CandidateDrawCard`）、选卡操作面板（`CandidateActionPanel`）、正文页内的候选列表/对比（`ChapterHistory` mode=candidates）不在本条范围。

## 2. 现状核对

### 2.1 候选稿页面（`src/components/content/CandidatePanel.tsx`，304 行）

| 结构 | 位置 | 现状 |
| --- | --- | --- |
| 根容器 | :163 | `flex h-full min-h-0 flex-col bg-editor`（自带编辑器底色，与正文页不同） |
| 顶栏 | :164-196 | `flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5`；衬线 `h2`「《章题》候选稿 · 变体名」(:165-167)；变体胶囊(:168-170)；状态胶囊(:171-186)；「N 字 / 档 min–max（超档）」(:187-193)；「基于修订 N」(:194) |
| 硬检查警告条 | :197-203 | `border-b bg-warning/6 px-4 py-2`，逐条 `text-warning` |
| 正文区 | :205-238 | `relative min-h-0 flex-1` 内：加载态 / 错误态 / `MarkdownEditor`(:221-233) / `ScoreIndicator`(:236) |
| 编辑器入参 | :221-233 | `novel`、`modes={["preview","review"]}`、`defaultMode="preview"`、受控 `mode/onModeChange`、`readOnly={status==="discarded"}`、`commentsTarget={CANDIDATE_CONTENT}`、`reviewTarget={CHAPTER_CONTENT + candidateId}`、`className="h-full min-h-0 rounded-none border-0"`；**未传 `reader`、未传 `selectionActions`、未传 `foreshadowTarget`** |
| 操作错误条 | :240-244 | `border-t bg-destructive/6`，`text-destructive` |
| 改进输入框 | :246-262 | textarea + 「收起」/「生成 3 张新候选」 |
| 底部操作条 | :264-301 | `flex shrink-0 items-center gap-2 border-t bg-card px-4 py-2.5`：「采用这张」/「替换当前正文，采用这张」(:283)；已采用态「已采用 · 让参谋继续推进」(:270-278)；「以此为基础改进…」(:294) |
| 视图记忆 | :40-46, :74-79 | 模块级 `Map` 按 `tab.id` 记忆 预览/评审 |

### 2.2 正文页面（`src/components/content/ChapterContentPanel.tsx`，555 行）

| 结构 | 位置 | 现状 |
| --- | --- | --- |
| 根容器 | :305（:307 为历史包装层） | `relative flex h-full flex-col`（不自带底色） |
| 顶栏 | :309-320 | `flex shrink-0 items-center gap-2 border-b bg-card px-4 py-2.5`；左侧 `.chapter-crumb`（卷名 › 章名，:311-316）+ `Badge` 章节状态(:317-319) + `SaveStatusIndicator`(:320)；右侧只有一个 `⋯`「正文功能菜单」(:326-397) |
| 正文功能菜单 | :321-403 | 版本历史 / 候选稿 / 定稿检查 /（生成·改进正文）/ AI 评审 / 全选·复制·剪切·粘贴 / 导出 |
| 横幅 | :405-425 | 大纲未评审、待比较候选、版本冲突、流式生成进度 |
| 编辑器 | :428-448 | 同一 `MarkdownEditor`：`foreshadowTarget`、`reviewTarget`、`commentsTarget`、`placeholder`、`className="min-h-0 flex-1 rounded-none border-0"`、**`reader={reader}`(:446)**、**`selectionActions={selectionAi.selectionActions}`(:447)** |
| 阅读器 | :300 | `const reader = useChapterReader(chapter, words, streaming, !!content.trim())` |
| 评分指示器 | :451-458 | 右下角悬浮，点击切「评审」视图 |

### 2.3 两者共用的编辑器外框（`src/components/editor/MarkdownEditor.tsx` → `ClassicEditorChrome`）

- 模式池：`modePool = modes ?? ["edit","split","preview","review"]`(:461)；有 `reviewTarget` 才追加「评审」档(:462)；模式切换条 :464-483。
- 工具条 `h-9`：左侧「字数 N」(`font-mono text-xs`)、可选「标注伏笔」、评论开关与计数(:489-518)；传 `reader` 时右侧 = `reader.toolbar`（阅读设置）+ 模式条，否则只有模式条(:518-519)。
- 状态栏 `h-[26px]`：`行/列` 仅在 `modePool` 含 edit/split 时渲染，右侧恒为「Markdown · 玄墨/宣纸」(:626-635)。
- `reader` 透传给 `CommentablePreview`：`header/footer/className/contentClassName/attributes/style`(:597-602)。
- Monaco 挂载判据是**受控 `mode`**（:550/:581 用原始 `mode` 而非 `effectiveMode`）：调用方把 `mode` 限定在模式池内即不挂载，天然只读（候选稿 :226 传入 `mode={view}`，`view` 只会是 preview/review，满足）。

### 2.4 阅读器（`src/components/content/ChapterReader.tsx` + `src/app/desktop.css:533-660`）

- `ChapterReaderHeader`(:30-47)：卷名 / 章节号 / 章题 / 字数 / 非「已生成」时的章节状态 + 装饰线；`ChapterReaderFooter`(:50-57)：「— 本章完 —」+ 字数。
- `ChapterReaderSettings`(:153-207)：章首对齐、章首显示（卷名/章节号/字数）、正文字体、页面缩放、字号、背景（宣纸三种 / 玄墨四种）。
- `useChapterReader`(:280-295)：从 `useChapterReaderStore` 取设置，`readOnly` 或无内容时 **footer 为 null**；返回 `className="chapter-reader"`、`contentClassName="chapter-reader-page"` 与 `data-reader-*` 属性、`--reader-width`/`--reader-font`。
- 样式作用域为 `.chapter-reader`（desktop.css:533 注释即写明 chapter-content preview only；章节样式段实为 529-672）；窄面板（容器 ≤819px）书页铺满。

### 2.5 候选稿特有、必须保留的能力

1. 采用链路三形态：普通采用 / 换用（`replaceMode`，候选 `baseVersion` 与当前章版本不一致）/ 已采用态只发推进消息（`CandidatePanel.tsx:118-160`、`candidate-accept.ts`）。
2. 「以此为基础改进…」内联反馈 → `chat:send-message`（:150-160, :246-262）。
3. 候选维度评审：编辑器「评审」视图 + 右下角 `ScoreIndicator`（`candidateId` 隔离）。
4. 候选维度行内评论（`CANDIDATE_CONTENT`）；已丢弃稿显式只读。
5. 候选信息：变体名、状态、字数与档位（含超档）、基于修订、硬检查未通过警告、采用失败提示。

## 3. 差异矩阵（候选稿现状 → 正文页 → 目标）

| 元素 | 候选稿现状 | 正文页 | 目标（本次） |
| --- | --- | --- | --- |
| 顶栏标题 | 衬线 `h2`「《章题》候选稿 · 变体」 | `.chapter-crumb` 卷 › 章 | 同款面包屑 + 候选信息徽标 |
| 顶栏右侧 | 无 | `⋯` 功能菜单 | 候选特有操作 + `⋯` 候选功能菜单 |
| 底部操作条 | 有（采用 / 改进） | 无 | 见 Q2（推荐收进顶栏右侧） |
| 阅读排版 | 普通预览（无书页） | `reader`：书页 + 章首 + 本章完 + 阅读设置 | 同款 `reader`（候选维度文案见 Q4） |
| 编辑器外框 | 同一 `ClassicEditorChrome`，未传 `reader` | 同一外框 + `reader` | 同一外框 + `reader` |
| 视图模式 | 预览 + 评审 | 编辑 / 分屏 / 预览 / 评审 | 见 Q1（推荐保持只读两档） |
| 框选 AI 工具栏 | 无 | 有（docs/612，仅正文） | 见 Q6（推荐不启用） |
| 选区评论 | 有（`CommentablePreview` 自带选区按钮，非只读时） | 有 | 保留 |
| 状态栏 | Markdown · 主题 | 行/列 · Markdown · 主题 | 同款（无编辑档时不显示行/列） |
| 根容器底色 | `bg-editor` | 无 | 与正文一致 |

## 4. 关键事实与约束

1. **候选内容当前不可写回。** 服务层 `src/lib/services/content-candidate.ts` 只导出 create / get / list / accept / discard / submit / withdraw / revert，**没有内容更新函数**；路由只有 `candidates/route.ts` GET、`candidates/[candidateId]/route.ts` GET、`accept` / `discard` / `withdraw` POST（位于 `desktop/handlers/...`，非 `src/app/api`；`revert` 仅供 AI 工具调用，无 HTTP 路由）。采用时校验 `candidateHash` 与 `expectedVersion`（`candidate-accept.ts:87-93` 提交、`content-candidate.ts:125` 校验并重算 `contentHash(loaded.content)`，:119/:132/:155 做版本 CAS）。因此「开放编辑/分屏」不是纯界面改动，需要新增写回服务、路由、哈希与版本语义，并重新审视采用链路与评审口径——列为 Q1，不在推荐项内。
2. **本条覆盖三条既有批准范围**（同一要求以后者为准，需用户在新设计稿上确认）：
   - docs/630（2026-12-11）：「除作品正文外的全部 `MarkdownEditor` 调用点…Q1 按推荐排除章节候选稿与历史版本」「作品正文、候选稿、历史版本保持原样」；
   - docs/611：阅读器为 chapter-content 专用（desktop.css:533 注释）；
   - docs/612（2026-11-29）：框选 AI 工具栏「仅作品正文」。
3. 菜单风格必须遵循 docs/644（自绘、单一风格：`--popover` 底 / 1px `--border` / 圆角 6px / 内边距 4px / 行高 28px / 字号 14px / 图标槽 16px / 1px 通栏分隔线）。
4. 警告色遵循 docs/622（2026-12-08）：带 ⚠ 的提示用 `text-warning`，消息类红字改 `muted-foreground`；语义徽标、删除等保持红色。
5. 阅读设置存于 `useChapterReaderStore`（全局一份），候选稿接入后与正文**共用同一套设置**，改一处两处生效（Q5）。
6. 候选评审/评论隔离口径不变：评论 `CANDIDATE_CONTENT`；评审 `CHAPTER_CONTENT` + `candidateId`。
7. `useChapterReader` 的 footer 在 `readOnly` 时为 null，候选稿若要显示结尾标记需显式放行（实现细节，非用户决策）。

## 5. 设计方向（推荐）

- 顶栏与正文同款：面包屑「卷 › 章」+ `Badge` 状态 + 候选信息（变体 / 字数档 / 基于修订，同 `SaveStatusIndicator` 的次要文本）+ 右侧候选特有操作；底部不再有操作条（Q2 方案 A）；不设 `⋯` 菜单（Q3）。
- 正文区接入同一 `reader`：书页、章首、结尾标记、阅读设置、页面缩放/字号/背景/字体与正文一致；章首与结尾的候选维度文案见 Q4。
- 编辑器仍为同一 `MarkdownEditor`（`ClassicEditorChrome`），视图保持「预览 + 评审」只读两档；工具条左「字数 · 评论」、右「阅读设置 + 模式条」，状态栏同款。
- 保留全部候选特有能力（采用三形态、改进、候选评审与评分指示器、候选评论、状态/档位/基于修订/硬检查警告）；「以此为基础改进…」的输入框以**锚在按钮上的弹出框**呈现（v2，见 §9）。
- 不引入示例数据、调试条到产品；设计稿中的审核控制条与示例内容仅用于审核。

## 6. 待确认问题（设计稿已按推荐项绘制）

| 编号 | 问题 | 推荐 |
| --- | --- | --- |
| Q1 | 候选稿是否开放「编辑 / 分屏」（可写回）？ | **否**。保持只读「预览 + 评审」；开放需新增候选写回服务/路由/哈希与版本语义，并影响采用与评审口径 |
| Q2 | 候选特有操作（采用 / 以此为基础改进…）放在哪？ | **A：顶栏右侧按钮组**，底部不再有操作条（与正文同款顶栏）；B：保留底部操作条。改进输入框为按钮触发的弹出框（v2） |
| Q3 | 候选页是否设 `⋯` 菜单、包含哪些项？ | **不设**（顶栏右侧只放候选特有操作）。备选：加「复制全文 / 导出候选稿」——导出可复用 `createManuscriptExport(format, title, source)`（`ChapterContentPanel.tsx:258-277` 传入任意 source），但「全选 / 复制」在候选页无 Monaco 可执行（`runEditorCommand` 走 `editorRef.current?.executeCommand`），需另做预览区实现；版本历史 / 定稿检查 / 生成 / AI 评审为正文专属，不进候选页 |
| Q4 | 章首与结尾的候选维度文案？ | 章首 meta 显示「候选稿 · 变体 · 状态 · 字数 · 档位」，结尾用「候选稿完」；卷名/章节号/章题与正文一致 |
| Q5 | 阅读设置是否与正文共用同一套？ | **是**（同一 store，改一处两处生效） |
| Q6 | 候选页是否启用框选 AI 工具栏（润色/扩写/续写/修改要求）？ | **否**（依赖候选写回链路）；保留选区评论与复制 |
| Q7 | 顶栏是否保留「基于修订 N / 档位 / 超档」？ | **保留**，改为正文同款次要文本 |

## 7. 风险与不做的事

- 不改采用/改进/评审/评论的任何服务与协议；不改候选数据模型。
- 若用户在 Q1 选「开放编辑」，本条将扩为「界面 + 新增写回链路」，需重新评估范围与用例，不能按纯界面改动实施。
- 正文页、历史版本、对话内抽卡卡片与选卡面板保持原样。
- 本轮不写产品代码；设计稿审核通过后按 AGENTS.md 顺序推进（技术方案 + 独立子代理审核 → 用例 + 独立子代理审核 → TDD + code review → 全量用例与真实 Electron 验证 → 总结），并同步 `docs/implementation-boundaries.md` 与 `docs/requirements-traceability.json`。

## 8. 独立核对回填（2026-12-18）

独立子代理逐条核对本文件 §2–§4 与当前源码：结论性判断（布局差异、`reader` 透传、只读机制、**候选无任何内容写回链路**）全部成立；9 处行号漂移与 1 处条件表述不严已在上文就地回填。写回链路复核证据：`content-candidate.ts` 全部 `update/updateMany` 只改 status / checks / 评审元数据（:142,173,177,191,234,268,270；`content-improvement.ts:187,203,210,226`；`content-review.ts:213-217`），无一处写 `content`；路由仅 GET×2 + POST accept/discard/withdraw，无 PATCH/PUT。

补充事实（对设计与用例有实质影响）：

1. **未激活的内容 tab 仍保持挂载**（`ContentTabs.tsx:22-29`），接入 `reader` 后 DOM 中会同时存在多个 `.chapter-reader`；页面缩放与阅读设置已按 `closest(".desktop-markdown-editor")` 限定自身（`ChapterReader.tsx:63-68`），wheel 监听为 window 级（:263-277）。实现无需改，但用例需覆盖「正文 tab 与候选 tab 同时打开」。
2. **阅读器章首显示的是章节状态**（`ChapterReader.tsx:44` 读 `ChapterDetail.status`，候选页来自 `CandidatePanel.tsx:58-62` 的 `chapterQuery`），不是候选状态 → 候选页章首 meta 需改为候选维度信息（Q4）。
3. **`readOnly=true`（已丢弃稿）时**：footer 为 null（:288），且 `CommentablePreview` 的选区评论钮 / 块评论钮 / composer 全部隐藏。候选页 footer 需显式放行；已丢弃稿保持「不可评论」现状不变。
4. **阅读设置按钮仅在 preview / split 档渲染**（`MarkdownEditor.tsx:518`）→ 候选页「评审」档不显示阅读设置，与正文一致。
5. **阅读设置是全局单例并持久化到 localStorage**（`src/stores/chapter-reader.ts:53,58`）→ Q5 必然共用，无需另设候选维度设置。
6. **候选根容器与正文不同构**：候选 `bg-editor`（:163）+ 编辑器 `h-full`（:232），正文为根容器不自带底色 + 编辑器 `flex-1`（:445）。接入 `reader` 时需与正文同构，否则书页高度与评分指示器锚点不一致。
7. **评分指示器锚点**：正文锚在面板根（`relative flex h-full flex-col`，`bottom-24 right-4`），候选现锚在正文区容器内（:236）。去掉底部操作条后应锚到面板根，与正文同位。
8. 状态栏「宣纸 / 玄墨」随 `resolvedTheme`（`MarkdownEditor.tsx:634`），不随阅读背景设置变化。

## 9. 审核记录（2026-12-18）

用户审核设计稿 v1 后提出一处修改：**点击「以此为基础改进…」时，改进输入框以弹出框形式展示，不在顶栏下方插入输入框与按钮。** 设计稿已更新为 v2（`design/candidate-reader-layout/index.html`）。

v2 规格：

- 浮层锚在「以此为基础改进…」按钮下方、右对齐（`side=bottom align=end sideOffset=6`）；宽 420px（最大 480px）、内边距 16px、圆角 6px、`--popover` 底、1px `--border`、`--menu-shadow`，与阅读设置浮层（`.chapter-reader-popup`，`desktop.css:610`）同一套容器令牌。
- 同日补充修订（用户要求「再宽一点、大一点」）：宽 320→420px、内边距 12→16px、textarea 3 行 12.5px→5 行 14px、按钮 `size=sm`→default（h-8）。
- 内容与文案不变：原 textarea（占位文案「说说要改什么，如：加强验尸细节、放慢节奏…（可留空）」）+「收起 / 生成 3 张新候选」。
- 触发按钮展开时 `aria-expanded=true`（`Button outline` 已有展开态底色）。
- 顶栏下的横幅区只保留硬检查警告与采用失败提示。

实现要点（待技术方案确认）：Base UI `Popover` + `useContentDrawerPopup`，与 `ChapterReaderSettings`（`ChapterReader.tsx:153-207`）同构，Portal 渲染避免被面板裁剪；Esc / 外部点击 / 点「收起」关闭，发送成功后沿用现有 `setImproveOpen(false)`；不改 `improveMessage` 与 `chat:send-message` 链路。

### v3（2026-12-18）：「生成 N 张新候选」悬停抽卡设置浮层

用户意见：鼠标悬浮在「生成 N 张新候选」按钮上时，弹出类似对话侧抽卡卡片的浮窗，可设置抽卡数量、字数等配置；浮窗主按钮由「换一批」改为「生成新候选」。

现状依据（对话侧既有实现，可复用）：

- `CandidateDrawCard.tsx:101-268` 的 `DrawRedrawControl`：悬停 120ms 开、移出 250ms 关，框内交互后钉住，Esc / 点外部 / 提交后关闭；宽 248px；抽卡数量 1–5 分段；字数范围两个输入 + `redrawWordRangeError`（1 ≤ 下限 ≤ 上限 ≤ 20000，`draw-redraw.ts:38-42`）；说明「仅作用本批候选，不改卷章大纲；默认取本章当前规划档」；「重置」+ 主按钮。
- 设置记忆 `use-draw-redraw-settings.ts`：按 chapterId 会话内记忆、不持久化；默认 3 张 + 组卡携带的本章规划档（`drawRedrawSettingsOf`）。
- 差异：对话侧用对话区令牌（`--chat-line*` / `bg-card` / `shadow-3`）且在组卡容器内绝对定位不走 portal；候选面板需改用内容区弹出层令牌，并与改进浮层**嵌套共存**（设置浮层不被裁剪、移入设置浮层不关闭改进浮层）。

设计要点：

- 主按钮文案随设置变化：「生成 N 张新候选」（默认 3）；设置浮层主按钮「生成新候选」= 保存设置并立即发送，与直接点主按钮同一动作（底稿=本候选，feedback=输入框内容）。
- 设置记忆推荐与对话侧共用同一份（Q8）。

范围提示（Q10，协议必须同步）：

- `improveMessage`（`card-select-actions.ts:111`）写死「再抽 3 份候选」；调用点含 `CandidatePanel.tsx:155`、`CandidateActionPanel.tsx:170`、`ScoreHoverCard.tsx:60`、`ScoreReportPanel.tsx:336` 与选卡面板各行 → 需增加可选设置，默认 3 且无字数覆盖时文案不变。
- `drawChapterCandidates` schema 已支持 `count`（1–5）与 `wordMin`/`wordBudget`（须同传，`tools.ts:1843-1852`），但工具描述（`tools.ts:1839`）与 `chat.system` 三点十 4 只把「重新抽 N 张 / 字数范围调整为 X～Y 字」写在**换一批**条款下，底稿改进条款仍写「再抽 3 份」→ 需同步提示词条款；不改服务层与数据模型。

默认字数范围来源（Q9）：面板的 `ChapterDetail`（`types.ts:288-320`）不含字数档；候选自身 `detail.wordRequirement` 可用（`wordBounds`）；服务端 `content-candidate.ts:51` 用 `plannedChapter.wordMin/wordBudget`，但没有面向面板的接口。

### v4（2026-12-18）：候选稿 / 变体 / 状态改为分色标签

用户意见：「候选稿」「沉浸氛围」「可采用」等信息文字都以标签形态展示，颜色不同——候选稿灰色系、变体主题色系、可采用绿色系；后两者颜色样式与对话侧抽卡卡片的标签一致。

依据（对话侧既有样式，直接复用）：

- 角度标签 `CandidateDrawCard.tsx:299-301`：`rounded-full bg-primary/10 px-2 py-[1px] text-[11px] text-primary`。
- 状态标签 `CandidateDrawCard.tsx:303-310` + `statusBadgeClass`（:42-51）：硬检查未过 / incomplete → `bg-destructive/10 text-destructive`；ready → `bg-success/12 text-success`；accepted → `border border-success/40 text-success`；其余（待检查 / 正在评审 / 已丢弃 / 已撤回）→ `bg-muted text-muted-foreground`。
- 候选稿标签取灰色系 `bg-muted text-muted-foreground`（同形状）。

应用位置：顶栏（面包屑之后，原「候选稿 · 变体」徽标拆为「候选稿」「变体」两个标签，再加状态标签）与阅读器章首 meta（三个标签 + 文本「N 字 · 档 min–max」）。顶栏不再用 `Badge` 组件承载这三项；次要文本（字数 / 档位 / 基于修订）保持文本形态；正文页的章节状态徽标不变。

### v5（2026-12-18）：候选稿标签加强

用户意见：候选稿的样式可以再突出一下，但也要注意整体的协调。

**用户已确认采用方案 B（2026-12-18）**，设计稿已锁定为 B，A / C 两方案从设计稿移除。三方案对比记录如下（形状、字号、内边距与另外两个标签一致，只调对比度与字重）：

- **A 深色实底** `bg-foreground text-background`：最突出，但与顶栏主按钮「采用这张」同为实底，会抢焦点。
- **B 加深中性底 + 正文色 + 中等字重**（`bg-foreground/12 text-foreground font-medium`）：明显强于原灰色（`bg-muted text-muted-foreground`），仍与变体 / 状态两个浅底标签同一家族——**已确认采用**。
- **C 1px 描边 + 正文色**：最轻，只略强于原灰色。

### v6（2026-12-18）：顶栏三项改为平铺文字

用户意见：顶部的标签文字改为平铺、无标签、无底色的文字。

- 顶栏的候选稿 / 变体 / 状态改为平铺文字（`text-xs`，无胶囊形状、无底色），只保留语义文字色：候选稿 `text-foreground font-medium`、变体 `text-primary`、状态按语义（可采用 / 已采用 `text-success`、未通过检查 `text-destructive`、其余 `text-muted-foreground`）。
- 阅读器章首 meta 仍用标签形态（v4 / v5 样式，与对话侧抽卡卡片一致），不在本次修改范围。
- 顶栏次要文本（字数 / 档位 / 基于修订）不变。

### v7（2026-12-18）：顶栏三项改用普通正文色

用户意见：顶部标签文字用普通文本颜色，不需要使用特别的颜色。

- 顶栏的候选稿 / 变体 / 状态统一用普通正文色 `text-foreground`，不再使用主题色 / 成功色 / 朱红等语义色；候选稿保留中等字重。
- 阅读器章首 meta 的分色标签不变（仍与对话侧抽卡卡片一致）。

### v8（2026-12-18）：顶栏三项与右侧次要文本同色同样式

用户意见：顶栏三项应采用和右边字数一样的颜色和样式。

- 顶栏的候选稿 / 变体 / 状态改为与右侧次要文本（字数 / 档位 / 基于修订）完全相同的颜色与样式：`text-xs text-muted-foreground`、常规字重、无底色无胶囊；不再使用语义色，也不再给候选稿加中等字重。
- 阅读器章首 meta 的分色标签不变。

其余待确认问题（Q1–Q10）仍待用户确认；本条尚未进入技术方案与实现。
