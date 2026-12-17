# 648 伏笔面板两个 Markdown 编辑器随内容撑开（技术方案 · 终版）

## 0. 修订记录

第一轮独立审核「需修改后实施」→ 已吸收：选区 AI 视口/滚动、outside slot 闭包、Monaco 高度公式、最小高度取值、验证命令。

第二轮独立审核「需修改后实施」→ 本版吸收：

1. Monaco `getContentHeight()` 在 `scrollBeyondLastLine: false` 下已含横向滚动条高度（viewLayout.js `_getContentHeight`），不再额外加 10px；改为 §3.4 只取 `getContentHeight()`。
2. `LiveSelectionAi` 的 `tableAnchor`（表格 / 单元格卡片）独立硬编码了 `viewport` / `scrollBy`，须与另外两处一并改造 → §3.2 覆盖三个 anchor。
3. 短内容时框内下方空白区不在滚动器内、点击不聚焦 → §3.5 改为「单元格与编辑器用 flex 撑满」，并新增点击空白区聚焦的用例断言。

另采纳建议：`scroller()` 与 `revealSlot` 采用同一判据（含 `scrollHeight > clientHeight`）；grow 变化时补一次 `sync()`。

## 1. 需求

用户 2026-12-17（截图）：伏笔详情里的两个 Markdown 编辑器高度改为可以被内容撑开。

- 「内容（谜面 / 真相 / 兑现计划）」：现 className 为 h-64 min-h-48，实际生效高度 256 px（min-h-48 被 live.css 未分层规则 .md-live-shell{min-height:0} 盖掉）。
- 「备注（写作备忘，不进 AI 上下文）」：现 className 为 h-40 min-h-32，实际生效高度 160 px。

目标：内容变长时框随之变高、内容不被内部滚动条截断；内容短时保持现在的 256 / 160 px（不缩小），且框内空白区仍可点击聚焦；滚动交给详情列（ForeshadowDetail 根节点 min-h-0 flex-1 overflow-y-auto）。

不改：三视图（代码 / 分屏 / 预览）按钮、浮动工具条、所见即所得排版与内边距、保存请求体、其它面板。

## 2. 现状事实（均已核对源文件）

- ForeshadowPanel.tsx:331/353：两个 MarkdownEditor 走 live 分支 → LiveMarkdownEditor → LiveEditorChrome。
- live.css：.md-live-shell 高度来自调用方 className；预览视图 .cm-editor.cm-live{height:100%} + .cm-scroller{overflow:auto}；代码 / 分屏视图 Monaco 需要确定高度。CodeMirror 基础主题里 .cm-editor 是 flex 列、.cm-scroller 是 flex 项。
- 已有 .md-live-grow（等级体系，LevelSystemEditor.tsx:468，modes=preview）覆盖了排版并隐藏浮动工具条，且只支持预览视图 —— 不复用。
- LiveEditorChrome outside slot（BUG-630-05）：slot 有内容时设 data-outside（编辑器钉在 --md-live-h）或 data-fit（编辑器压缩让位）；revealSlot 找第一个 overflow-y 为 auto/scroll 且 scrollHeight > clientHeight 的祖先并滚动。
- LiveSelectionAi：三个 anchor（live 预览 / Monaco / tableAnchor）的 viewport() 取 scrollDOM 或 Monaco domNode 矩形，scrollBy 改 scrollTop；panelHost 为 root.offsetHeight < 300 ? outside() : root()。useSelectionAiLayer 的 placeFloat / placeInRoot 用 view.top/bottom 判定 hidden / fitsBelow / allowScroll。
- Monaco：getContentHeight() 含 options.padding，且在 scrollBeyondLastLine=false（本组件已设）时按 width < contentWidth 计入横向滚动条高度；getLayoutInfo().horizontalScrollbarHeight 是配置常量（10）。
- 台账：tests/unit/markdown-live-manifest.test.ts（WU-87）校验 docs/reuse-manifest.json 中 ForeshadowPanel.tsx 的 currentSha256，reason 须含 docs/630 与 USER-2026-12-11-MARKDOWN-WYSIWYG。
- 真实系统验证：npm run build && node scripts/verify-markdown-live-630.mjs <label> --offline --only=WE-12（Electron，~/shakeink-test-roots/runtime/LotmVerification.app）。WE-12 对伏笔备注断言：处理框打开期间编辑器保持原高度、处理框在编辑器下方、位于「状态：」之上、完整在视口内、关闭后布局复原 —— 撑开模式下这些断言仍成立（面板进 outside slot、编辑器高度不变），脚本无需修改。

## 3. 方案

### 3.1 LiveEditorOptions 增加撑开模式

src/components/editor/LiveEditorChrome.tsx

- export interface LiveEditorOptions 增加 grow?: { min?: number }（min 为 px）。
- grow 时 shell 追加 class md-live-auto，并写内联 style 的 CSS 变量 --md-live-min（值为 min px）。
- Monaco：grow 时传 grow 给 MonacoMarkdownEditor。
- LiveSelectionAi：新增 grow prop（见 §3.2）。

### 3.2 选区 AI：三个 anchor 的视口与滚动跟随详情列

src/components/editor/live/LiveSelectionAi.tsx（grow 为 true 时）：

- 新增 scroller()：从 root() 向上找第一个 overflow-y 为 auto 或 scroll 且 scrollHeight > clientHeight 的祖先（与 LiveEditorChrome 的 revealSlot 同一判据），找不到返回 null。
- 三个 anchor —— live 预览 publisher、Monaco publisher、tableAnchor —— 的 viewport()：scrollDOM / Monaco domNode 矩形与该祖先 client 矩形的交集（上下左右分别取 max/min，宽高不小于 0）；grow 为 false 时行为不变。
- 三个 anchor 的 scrollBy(dy)：优先滚动该祖先的 scrollTop；无该祖先时回退到原实现。
- panelHost：grow 时一律返回 outside()（编辑器可能远高于 300 px，面板挂在 root 底部会离开可视区）。

这样 placeFloat 的 hidden 判定（view 退化即 display:none）与 placeInRoot 的 allowScroll 都基于详情列真实可视区，工具条 / 请求框不会被放到可视区之外。

### 3.3 outside slot：撑开模式只保留 revealSlot

LiveEditorChrome 的 slot effect：

- 用 growRef.current = !!live.grow（每次渲染更新）读取，避免空依赖闭包陈旧。
- grow 时：shell.removeAttribute('data-outside') / removeAttribute('data-fit') / style.removeProperty('--md-live-h')；不设置这些属性；ResizeObserver(slot) 在 slot 高度增加时仍调用 revealSlot(slot)。
- 非 grow 时：现有逻辑完全不变。
- grow 值变化时（当前调用方为常量，仍做防御）补一次 sync()。

### 3.4 Monaco 随内容高度

src/components/editor/MonacoMarkdownEditor.tsx

- 新增可选 grow?: boolean；缺省行为与现状完全一致。
- grow 时容器去掉 h-full，改用 flex-auto（flex: 1 1 auto）+ 内联 height = editor.getContentHeight()（已含 padding 与必要时的横向滚动条高度，不再额外加）。
- 挂载后立即量一次 + requestAnimationFrame 再量一次；监听 onDidContentSizeChange 与 onDidLayoutChange（自动换行时宽度变化会改内容高）；卸载时 dispose。
- 高度只依赖内容与宽度，不依赖容器高度 → 无反馈环；automaticLayout 跟随容器尺寸。

### 3.5 live.css 增加 .md-live-auto

```
.md-live-shell.md-live-auto { height: auto; max-height: none; flex: none; }
.md-live-shell.md-live-auto > .desktop-markdown-editor { flex: none; height: auto; min-height: var(--md-live-min, 0px); }
.md-live-shell.md-live-auto .md-live-grid { flex: 1 0 auto; grid-template-rows: auto; }
.md-live-shell.md-live-auto .md-live-cell { display: flex; flex-direction: column; height: auto; min-height: 0; }
.md-live-shell.md-live-auto .md-live-host { display: flex; flex-direction: column; flex: 1 1 auto; height: auto; min-height: 0; }
.md-live-shell.md-live-auto .cm-editor.cm-live { flex: 1 1 auto; height: auto; min-height: var(--md-live-min, 0px); }
.md-live-shell.md-live-auto .cm-editor.cm-live .cm-scroller { flex: 1 1 auto; height: auto; overflow: visible; }
```

要点：

- 网格 flex: 1 0 auto + 行 auto：根节点因最小高度比内容高时，行被拉伸，单元格高度确定；单元格 / host / CodeMirror / scroller 逐层 flex: 1 1 auto 撑满，短内容时滚动器覆盖整个框（空白区可点击聚焦）；内容更长时各层回到内容高度，无内部滚动。
- 不覆盖 .cm-content 排版、不隐藏 .md-float-tools。
- Monaco 容器用 flex-auto 同理：单元格被拉伸时容器填满，Monaco 内部 height:100% 跟随。

### 3.6 ForeshadowPanel 启用

- 内容：去掉 className 的 h-64 min-h-48，改 live 为 { ai: { novelId, kind: 'foreshadow-content' }, grow: { min: 256 } }。
- 备注：去掉 className 的 h-40 min-h-32，改 live 为 { ai: { novelId, kind: 'foreshadow-note' }, grow: { min: 160 } }。

### 3.7 台账

- docs/reuse-manifest.json：更新 ForeshadowPanel.tsx 的 currentSha256，reason 追加本次说明（保留 docs/630 与 USER-2026-12-11-MARKDOWN-WYSIWYG）。

## 4. 风险与对策

| 风险 | 对策 |
| --- | --- |
| Monaco 高度与容器互相影响 | 高度取 getContentHeight()（不含容器高度）；用例断言高度等于它、无内部纵向滚动条 |
| CodeMirror 非滚动模式长文档 | 与已生产验证的 .md-live-grow 同一机制；伏笔字段为短文本 |
| 选区 AI 卡片 / 请求框 / 表格卡片跑到可视区外 | §3.2 三个 anchor 统一改视口与滚动；用例断言卡片落在详情列可视矩形内 |
| AI 处理面板不可见 | 撑开模式一律挂 outside slot，revealSlot 滚动详情列 |
| 短内容时框内空白区不可点 | §3.5 flex 逐层撑满；用例断言点击空白区聚焦编辑器 |
| 分屏两栏高度不一致 | 行高取较大者，两栏各自撑满单元格；无内部滚动时 split-sync 不触发（已核对 split-sync.ts:61-99） |
| 视图切换的位置转移（LiveMarkdownView.topOffset 依赖 scrollDOM 滚动） | 撑开后 scrollTop 恒为 0，切换视图回到顶部；全文可见，无内容丢失。记为已知限制 |
| 评论气泡坐标（LiveComments 依赖 scrollDOM） | 伏笔两个编辑器没有 commentsTarget，本次不受影响；后续复用 grow 需复核 |

## 5. 验证计划

命令（npm test 只跑 unit + integration，不含 browser）：

```
npm run typecheck
npm test
node --import tsx --test tests/browser/foreshadow-grow.test.ts tests/browser/markdown-live-panels.test.ts tests/browser/markdown-live-chrome.test.ts tests/browser/markdown-live-ai.test.ts
npm run build && node scripts/verify-markdown-live-630.mjs 648-grow --offline --only=WE-12,WE-01,WE-03
```

新增 tests/browser/foreshadow-grow.test.ts（tests/helpers/markdown-live-fixture.ts + 真实 ForeshadowPanel，长文本种子）断言：

1. 预览视图短内容：编辑器根高度 = 最小高度（256 / 160，±2）；cm-scroller 的 scrollHeight <= clientHeight + 1 且 overflowY 为 visible；点击内容下方空白区后 activeElement 为 .cm-content。
2. 预览视图长内容：编辑器根高度 > 最小高度且随内容增长；全文可见、无内部滚动条。
3. 代码视图：Monaco 挂载后编辑器根高度随内容增长，Monaco 无内部纵向滚动条（getScrollHeight() <= getLayoutInfo().height + 1），容器高度等于 getContentHeight()（±1）；编辑后高度跟着变；短内容时点击空白区仍聚焦 Monaco。
4. 选区 AI：详情列可视高度小于编辑器高度时，选中底部文字，工具条与请求框都落在详情列可视矩形内。
5. AI 处理面板：打开期间编辑器高度不变，面板位于 .md-live-outside 且完整在详情列可视矩形内；关闭后布局复原。
6. 保存请求体不变（与 WB-270c 一致）。

回归：tests/browser/markdown-live-panels.test.ts（WB-270c）、tests/browser/markdown-live-chrome.test.ts、tests/browser/markdown-live-ai.test.ts、tests/unit/markdown-live-manifest.test.ts、tests/unit/markdown-selection-contrast.test.ts。

## 6. 不在本次范围

- 其它面板（世界观 / 设定 / 叙事规划 / 样文等）的编辑器高度。
- .md-live-grow（等级体系）现状。
- 编辑器最大高度、折叠等未提出的行为。
