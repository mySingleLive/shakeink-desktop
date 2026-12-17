# 649 候选稿页面改用正文页同款布局 · 测试用例（v4）

> 状态：**待独立审核**（v1、v2、v3 结论 FAIL，已按三轮审核修订）。
> 依据：技术方案 `docs/649-candidate-reader-layout-plan.md` v6（独立复审 PASS）；设计稿 `design/candidate-reader-layout/index.html` v8。
> 层级：**U** = 单元（`tests/unit`）；**B** = 浏览器（`tests/browser/candidate-reader-layout.test.ts`，真实组件 + 真实 `globals.css`/`desktop.css` + Chromium，仅 stub 本地 API 与 Electron bridge，harness 沿用 `tests/browser/chapter-reader.test.ts` 的内联结构）；**V** = 真实 Electron 验证（`npm run build` 后 `npm start`）。

## 0. 约定

- **实现契约（供用例引用）**：新增纯模块 `src/lib/candidate-improve.ts`（客户端与测试可引用，不引服务层）：
  - `candidateWordDefaults(requirement?: WordRequirement | null): { wordMin: number; wordBudget: number } | null`——返回 `null` 即**留空态**（缺失 / `minimum` 无上限 / 越界 > `REDRAW_WORD_LIMIT`）。
  - `candidateImproveSend(input): { message: string; save: DrawRedrawSettings | null; notice: boolean }`，入参 `{ chapterTitle, label, chapterId, candidateId, feedback?, memory, draft, defaults, source: "main" | "settings" }`；`message` 由 `improveMessage` 生成。
  - 合法记忆判定：`useDrawRedrawSettings.byChapter[chapterId]` 存在且 `redrawWordRangeError` 为 null。
- 浏览器 fixture 需提供：章节详情（含 `volume`）、候选详情（`status` / `variant` / `wordCount` / `wordRequirement` / `checks` / `baseVersion` / `content`）、评论线程、评分报告、`chat:send-message` 事件捕获、`useDrawRedrawSettings` 复位与注入。
- 发送文案断言统一捕获 `chat:send-message` 载荷，按 `improveMessage` 逐字比对。
- `defaults` 与 `draft` 均可为 `null`（留空态 / 无草稿）；`memory` 为 `null` 表示无合法记忆。
- **说明行逐字文案**（预填无效且无记忆时显示在改进浮层内）：「当前字数范围无效，本批不指定字数范围（按本章规划档）」。

## 1. 单元用例

| ID | 前置 / 输入 | 期望 |
| --- | --- | --- |
| U-01 | `improveMessage(input, feedback)`，不传 `settings` | 文案与现状**逐字相同**（含「再抽 3 份候选」「我的意见：…」） |
| U-02 | `settings.count = 5` | 含「再抽 5 份候选」；其余不变 |
| U-03 | `settings = { wordMin: 2000, wordBudget: 3000 }`（**不传** `defaults`） | 附「字数范围调整为 2000～3000 字（仅本批候选，不改卷章大纲）。」 |
| U-04 | `settings = { wordMin: 2000, wordBudget: 3000, defaults: { wordMin: 2000, wordBudget: 3000 } }` | **不附**字数句 |
| U-05 | `settings = { wordMin: 1800, wordBudget: 2200, defaults: { wordMin: 2000, wordBudget: 3000 } }` | 附「字数范围调整为 1800～2200 字（仅本批候选，不改卷章大纲）。」 |
| U-06 | `feedback` 为空串 / 纯空白 / 有值 | 空与纯空白（`trim` 后为空）→ 「（无具体意见，按三个改进方向各自判断）」；有值 → **trim 后原文** |
| U-07 | `candidateWordDefaults`：`range{2400,3000}` / `target 3000` / `range{18000,20000}` / `minimum 2000` / `null` / `range{30000,40000}` | 依次：`{2400,3000}` / `{2550,3450}`（`wordBounds` ±15%）/ `{18000,20000}`（合法边界）/ **null** / **null** / **null**（越界） |
| U-08 | `candidateImproveSend` 四态：① 有记忆未改动（source=main）② 无记忆未改动（source=main）③ 无记忆已改动（source=settings，draft 的 `wordMin`/`wordBudget` ≠ defaults）④ 预填无效且无记忆（source=main） | 依次：message 附字数句、`save=null`、`notice=false` / 不附字数句、`save=null`、`notice=false` / 附字数句、`save=draft`、`notice=false` / 不附字数句、`save=null`、**`notice=true`**；四态的 `count` 均按来源（记忆 / 默认 3 / draft） |
| U-09 | `redrawWordRangeError` 边界（回归）：`1,1` / `1,20000` / `1,20001` / `3000,2000` / 非整数 | 依次：null / null / 上限超限提示 / 下限大于上限提示 / 整数提示 |
| U-10 | 提示词与工具描述同步 | `chat-system.ts` 三点十 4 含底稿改进的「再抽 N 份 → count」与「字数范围调整为 X～Y 字 → wordMin/wordBudget」口径；`tools.ts` 的 `drawChapterCandidates` 描述含同口径；`chat-system-compact.ts` 无对应条款（维持现状） |

## 2. 浏览器用例

| ID | 步骤 | 期望 |
| --- | --- | --- |
| B-01 | 打开候选稿 tab，检查面板结构 | 顶栏顺序：面包屑（卷 › 章）→ 候选稿 → 变体 → 状态 → 次要文本 → 右侧「采用这张」+「以此为基础改进…」；**不存在底部操作条**（原底栏按钮位于顶栏） |
| B-02 | 读取顶栏三项文字与次要文本的计算样式 | 三项与次要文本同色、同字号（12px）、同字重（400）；背景透明；圆角 0；切换候选状态不改变文字颜色 |
| B-03 | 依次切换状态 ready / accepted / incomplete / needs_review / reviewing / discarded，检查章首 meta 标签 | 三个标签依次为候选稿（`bg-foreground/12` + 正文色 + 500）、变体（`bg-primary/10` + 主题色）、状态（ready 绿 `bg-success/12`、accepted 绿描边、incomplete 红 `bg-destructive/10`、其余灰 `bg-muted`）；形状 `rounded-full`、11px |
| B-04 | 构造超档候选（字数 > 档位上限） | 顶栏次要文本与章首文本的「（超档）」为 `text-destructive` |
| B-05 | 检查正文区 | 存在 `.chapter-reader` 与 `.chapter-reader-page`；章首含卷名 / 章节号 / 章题；结尾「候选稿完」+ 字数；工具条右侧有「阅读设置」触发器 |
| B-06 | 切到「评审」档再切回「预览」 | 评审档不显示阅读设置；预览档显示 |
| B-07 | 检查编辑器状态栏 | 无「行/列」；含「Markdown」与主题名 |
| B-08 | 构造硬检查未通过 + 采用失败提示 | 两条横幅位于顶栏之下、编辑器之上（DOM 顺序与几何位置）；硬检查条目仍为 `<p>` 位于 `bg-warning/6` 容器内（保持 `chat-message-tone-panels.test.ts` B-12 断言成立） |
| B-09 | 点击「以此为基础改进…」 | 浮层打开：textarea（占位文案原文，5 行 / 14px）+「收起」+「生成 3 张新候选」；浮层宽 420px（最大 480px）、内边距 16px、按钮 default 尺寸（h-8）；触发按钮 `aria-expanded=true`；点「收起」/ Esc / 外部点击关闭；发送成功后关闭 |
| B-10 | 悬停时序分场景：① 悬停主按钮 ≥120ms ② 移出 ≥250ms ③ 移入设置浮层 ④ 框内交互后移出 ⑤a 点击改进浮层内、设置浮层外 ⑤b 点击两浮层之外 ⑥ Esc | ① 打开 ② 关闭 ③ **不关闭** ④ 钉住不关闭 ⑤a **只关设置浮层**（改进浮层保持打开）⑤b **两者皆关**（AD-4）⑥ **只关设置浮层、改进浮层保持打开**；断言用「等待至多 500ms 内出现 / 消失」而非固定延时 |
| B-11 | 检查设置浮层内容 | 标题「抽卡设置」、数量 1–5 分段（默认 3）、字数范围两输入 +「字」、说明文案、「重置」、主按钮「**生成新候选**」（非「换一批」）；宽 248px |
| B-12 | 设置浮层选数量 5 → **点「生成新候选」** → 关闭并重开改进浮层 | 发送消息含「再抽 5 份候选」且**不含字数句**（仅改数量）；`useDrawRedrawSettings.byChapter[chapterId].count === 5`；重开改进浮层主按钮显示「生成 5 张新候选」 |
| B-12b | 设置浮层选数量 5 → **不提交**直接关闭 | 主按钮文案仍为「生成 3 张新候选」；`byChapter` 无写入（草稿不落记忆、不影响发送） |
| B-13 | 四种发送口径：① 注入合法记忆后直接点主按钮 ② 无记忆直接点主按钮 ③ 无记忆、改动数字后点「生成新候选」④ 预填无效且无记忆点主按钮 | 消息依次：数量 + 字数句 / 仅数量 / 数量 + 字数句 / 仅数量，且④ 改进浮层内出现说明行「当前字数范围无效，本批不指定字数范围（按本章规划档）」 |
| B-14 | 预填无效（档位上限 > 20000、`minimum`、缺失）且无记忆 | 设置浮层字数输入留空 + 校验提示，「生成新候选」禁用；改进浮层主按钮仍可点击 |
| B-15 | 在设置浮层输入 min>max / >20000 / 非整数 / 合法值 | 前三者提示且主按钮禁用；合法后恢复可用 |
| B-16 | 点击「重置」 | 回到默认：数量 3、字数 = 预填值；**预填无效时回到留空 + 校验提示 + 主按钮禁用**；`byChapter` 记忆被清除 |
| B-17 | 面板宽度收窄到 ≤560 | 顶栏次要文本隐藏；书页铺满（无桌面边）；工具条「阅读设置」仅显示「Aa」 |
| B-17b | 顶栏容器宽度分别设为 640 / 641 | 640px 时次要文本隐藏，641px 时显示（批准断点） |
| B-18 | 已丢弃候选 | 只读；不出现选区 / 块评论按钮；结尾「候选稿完」仍显示 |
| B-19 | 候选内容为空 | 不显示结尾标记 |
| B-20 | 阅读设置关闭「字数」开关 | 章首「N 字 · 档」文本与结尾字数隐藏；标签与章首其余部分不变 |
| B-21 | 检查章首 | **不显示章节状态**（候选维度信息由标签承担） |
| B-22 | 正文 tab 与候选 tab **同时挂载**，在候选 reader 上做一次 Ctrl+滚轮（deltaY = -100） | 候选书页**新宽 = 原宽 × exp(0.12)**（绝对容差 ±2px；单次步长，**不得**因两个 reader 各注册一个监听而翻倍为 ×exp(0.24)）；共用 store 的 `pageWidth` 等于该结果，切回正文 tab 后正文书页宽度为**同一 `pageWidth`**（阅读设置共用，不叠加第二次缩放）；随后在正文 reader 上再做一次滚轮同样为单次步长 |
| B-22b | 仅正文 tab 打开时做一次 Ctrl+滚轮 | 步长仍为 ≈12.7%（`CR611-70` 回归，缩放监听改为单例后不得变化） |
| B-23 | 打开正文页做最小结构断言 | 顶栏 / `⋯` 菜单 / 编辑器 / 阅读器 / 评分指示器结构不变（完整回归由 `chapter-reader.test.ts` 承担） |
| B-24 | 采用三形态回归（顶栏右侧）：普通采用 / 换用（`baseVersion` 不一致 → 「替换当前正文，采用这张」）/ 已采用态「已采用 · 让参谋继续推进」；不可采用时按钮禁用且**外层 `span` 的 `title`** 为原因（`CandidatePanel.tsx:280`）；采用中显示「正在采用…」 | 三形态文案、禁用与提示、加载文案与改造前一致，仅位置在顶栏 |
| B-25 | 切到「评审」→ 关闭 tab → 重开 | 恢复「评审」视图（按 tab.id 记忆） |
| B-26 | 检查评论与评审请求 | 评论目标 `CANDIDATE_CONTENT`；评分 / 评审请求带 `candidateId` 隔离 |
| B-27 | 评分指示器 | 位于面板根右下（`bottom-24 right-4`）；点击切「评审」视图 |

## 3. 既有测试更新清单（改造后必须同步）

| 文件 / 用例 | 现状断言 | 改造后 |
| --- | --- | --- |
| `tests/browser/chapter-reader.test.ts` **CR611-59**（`other commentable previews are unchanged`） | `candidate` 模式断言无 `.chapter-reader` / 无阅读设置 / 旧包装类与字号 | `plain` 模式保持原断言；`candidate` 模式改为新断言（reader 存在、阅读设置存在、书页类名与字号按 reader 规格） |
| `tests/browser/chapter-reader.test.ts` **CR611-75**（`narrow panels always fill; other previews ignore Ctrl + wheel`） | `candidate` 模式断言 Ctrl+滚轮不改存储且 `.chapter-reader` 数为 0 | 候选模式改为：Ctrl+滚轮改变候选 reader 宽度并写入存储（窄面板铺满由本条 B-17 覆盖） |
| `tests/browser/markdown-live-panels.test.ts` **WB-274b**（候选保持旧外框） | 工具条「字数」、状态栏「Markdown · 宣纸」、`.markdown-body`、`[data-block]`、无 `.cm-content` | 复核：预期仍通过（工具条 / 状态栏 / `.markdown-body` / `[data-block]` 均保留）；若断言与 reader 冲突则更新 |
| `tests/browser/chat-message-tone-panels.test.ts` **B-12**（内容面板 ⚠ 警告黄） | 警告 `<p>` 位于 `bg-warning/6` 容器内 | 复核：保持 `<p>` 位于 `bg-warning/6` 容器内（横幅区位置变化不影响该断言） |
| `tests/browser/content-tabs.test.ts`、`text-selection-cards.test.ts` | 候选 tab 标题 / 打开候选全文 tab | 复核：预期不受影响 |

## 4. 真实 Electron 验证（`npm run build` → `npm start`）

| ID | 核对项 | 证据 |
| --- | --- | --- |
| V-01 | 候选稿页顶栏 / 章首标签 / 结尾 / 评分指示器 / 横幅区与设计稿 v8 一致 | 截图 |
| V-02 | 改进浮层与抽卡设置浮层的开合、时序与文案 | 截图 |
| V-03 | 发送改进消息：数量与字数句按四态口径正确；已配置模型时抽卡按 count / wordMin / wordBudget 执行（未配置模型时只核对消息文案与发送） | 截图 + 对话记录 |
| V-04 | 窄面板与玄墨主题下的排版 | 截图 |
| V-05 | 已丢弃稿只读、结尾标记仍在 | 截图 |
| V-06 | 正文 tab 与候选 tab 同时打开时阅读设置共用、互不干扰 | 截图 |

## 5. 覆盖矩阵

| 需求（设计稿 / 方案） | 用例 |
| --- | --- |
| §1.1 / §1.2 顶栏同构与三项平铺文字 | B-01、B-02、B-17 |
| §1.3 章首分色标签、超档、结尾标记 | B-03、B-04、B-05、B-18、B-19、B-20、B-21 |
| §1.4 同一编辑器、只读两档、阅读设置共用 | B-05、B-06、B-07、B-22、B-23 |
| §1.5 取消底栏、横幅区位置 | B-01、B-08 |
| §1.6 改进浮层（结构 / 尺寸 / 开合） | B-09 |
| §1.7 抽卡设置浮层（内容 / 时序 / 保存 / 校验 / 重置） | B-10 ～ B-16 |
| §1.8 评分指示器锚点 | B-27 |
| AD-1 候选阅读器（showWords、不显示章节状态、空稿、缩放监听去重） | B-19、B-20、B-21、B-22、B-22b |
| AD-2 顶栏与标签 | B-01 ～ B-04 |
| AD-3 布局与锚点 | B-01、B-08、B-27 |
| AD-4 改进浮层 | B-09 |
| AD-5 抽卡设置浮层与越界闭环 | B-10 ～ B-16 |
| AD-6 预填值与生效规则 | U-07、U-08、B-13、B-14、B-16 |
| AD-7 协议文案与提示词 | U-01 ～ U-06、U-10、B-13 |
| AD-8 只读 / 评论 / 视图记忆 | B-18、B-25、B-26 |
| 候选特有能力回归（采用三形态） | B-24 |
| 既有测试更新 | §3 |
| 回归 | U-09、B-23、`tests/browser` 全量、`npm test`、`npm run typecheck` |

## 6. 不在范围

- 对话侧抽卡卡片与选卡操作面板（本次不改）；候选编辑 / 分屏（不做）；框选 AI 工具栏（不做）；候选页 `⋯` 菜单（不设）。
- 不做性能与大数据量压测；不引入模拟模型接口充当通过证据。

## 7. 执行命令

- 单元：`npm test`（含 `tests/unit`、`tests/integration`）。
- 浏览器（本条）：`node --import tsx --test --test-concurrency=1 tests/browser/candidate-reader-layout.test.ts`。
- 浏览器（**全量回归**）：`node --import tsx --test --test-concurrency=1 --test-reporter=tap tests/browser/*.test.ts`（枚举 `*.test.ts`，与 `scripts/check-workspace-surfaces.mjs` 的 `browser` 口径一致；也可用 `node scripts/check-workspace-surfaces.mjs browser <label>`）。**不要**把目录名直接传给 `--test`（Node 24 报 `ERR_UNSUPPORTED_DIR_IMPORT`）。
- 类型：`npm run typecheck`。
- 真实应用：`npm run build`（Node 24）→ `npm start`。
