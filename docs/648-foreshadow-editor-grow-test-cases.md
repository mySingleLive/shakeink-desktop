# 648 伏笔面板两个 Markdown 编辑器随内容撑开（测试用例 · 终版）

依据：`docs/648-foreshadow-editor-grow-plan.md`（终版）。
环境：`tests/helpers/markdown-live-fixture.ts`（esbuild 打包真实组件 + playwright-core Chromium + globals.css/desktop.css，仅 stub 本地 API 与 Electron 桥）；选区 AI 端点用 `tests/helpers/markdown-live-ai.ts` 的 SSE stand-in。
运行：`node --import tsx --test tests/browser/foreshadow-grow.test.ts`（`npm test` 只跑 unit + integration，不含 browser）。

## 0. 通用约定

- 种子：`/api/novels/n1/foreshadows` 返回一条伏笔；短文本各一句，长文本 `f.LONG` 为 40 段（每段 30 个「文字」）。
- 面板容器：`f.mount(content, note, height=700)` → `f.render(<div style={fill}><ForeshadowPanel novelId='n1'/></div>, { width: 1100, height })`。
- 两个编辑器的定位：可见 live 根 `[...document.querySelectorAll('.desktop-markdown-editor[data-live-editor]')].filter(r => r.getClientRects().length > 0)`，下标 0 = 内容（foreshadow-content），下标 1 = 备注（foreshadow-note）。
- 高度取编辑器根的 `getBoundingClientRect().height`；根是 border-box，最小高度 256 / 160 px 即整框高度。
- 详情列：包住两个编辑器的第一个 `overflow-y: auto|scroll` 祖先（`ForeshadowDetail` 根节点）。
- 断言容差：±1~2 px（亚像素布局）。

## 1. 用例

### FG-01 预览 · 短内容保持最小高度，框内空白区可点击聚焦，浮动工具条仍在

1. 两个 shell 都有 `md-live-auto`，`--md-live-min` 为 `256px` / `160px`；无 `data-outside` / `data-fit` / `--md-live-h`；`--md-sbw` 为 `0px`。
2. 两个编辑器根高度 = 最小高度（±1）。
3. 两个 `.cm-scroller`：`scrollHeight <= clientHeight + 1`，`overflowY === 'visible'`。
4. 在内容编辑器内、最后一行下方 40 px 处真实鼠标点击 → `document.activeElement` 为该编辑器的 `.cm-content`。
5. 鼠标悬停后 `.md-float-tools` 的 `opacity === '1'`、`display !== 'none'`，三个视图按钮的 aria-label 为 `['代码','分屏','预览']`。

### FG-02（内容 / 备注各一条）预览 · 随内容撑开

1. `clickAt(page, doc.length, viewIndex, 'right')` 聚焦并把光标放到文末（先 `scrollIntoView({block:'end'})`），CDP `Input.insertText` 追加 `\n\n` + `f.LONG`，`waitForFunction` 等高度 > 最小高度 + 200。
2. 根高度比追加前增长 > 200 px，且 `|根高 - 2 - .cm-content 高| <= 2`（框贴合内容）。
3. `.cm-scroller` 无内部滚动条（`scrollHeight <= clientHeight + 1`，`overflowY === 'visible'`）。
4. 详情列 `scrollHeight > clientHeight`（滚动由详情列承担）。
5. 把详情列滚到底后，`.cm-content` 的文本包含「第40段」（CodeMirror 只绘制窗口附近的行，滚到列底才画末段）。

### FG-03 预览 · 删减内容后回落到最小高度

1. 种子为长文本时根高度 > 最小高度 + 200。
2. 聚焦后 ⌘A + Backspace（CDP 按键），等根高度回到最小高度（±1），无内部滚动条。
3. 再输入一行，高度仍为最小高度（±1）。

### FG-04 代码 · Monaco 高度等于内容高度，无内部纵向滚动条

1. 真实鼠标点击内容编辑器的「代码」按钮，等 `.monaco-editor` 可见。
2. 等 `getContentHeight() > 256` 且 `.md-live-code > div` 的高度与 `getContentHeight()` 相差 ≤ 1；再等 `getScrollHeight() <= getLayoutInfo().height + 1`。
3. `window.monacoType(len, '\n' + 30 行)` 追加内容后，内容高度增长 > 100 px，容器高度仍等于 `getContentHeight()`（±1），仍无内部纵向滚动条。
4. 切回「预览」后，CodeMirror 文档（`f.view(v).state.sliceDoc()`）包含追加的文字。

### FG-04b 代码 · 短内容时 Monaco 填满最小高度，空白区可聚焦

1. `getContentHeight() - 1 <= 容器高度 <= 单元格高度 + 1`，单元格高度 ≈ 最小高度 - 2（边框）。
2. 在 Monaco 最后一行下方 40 px 处真实点击 → `f.monaco().hasTextFocus()` 为 true。

### FG-05 分屏 · 两栏都随内容撑开

1. 点击「分屏」，两栏单元格高度相同（±1）。
2. 根高度 ≈ max(Monaco 内容高度, 预览 `.cm-content` 高度) + 2（±3）。
3. Monaco 无内部纵向滚动条；右侧 `.cm-scroller` 无内部滚动条。

### FG-06 选区 AI · 工具条与请求框落在详情列可视区内，选区滚出后隐藏

前置：内容为长文本，编辑器根高度 > 详情列可视高度；`useChatStore` 的 modelChoice 由 AI_PAGE 设为 `m1`。

1. 把详情列滚到内容编辑器中部，`pickVisible` 选一段完全可见的段落，真实鼠标拖选 → 等 `f.card()`。
2. 工具条矩形完整落在详情列 client 矩形内。
3. 把详情列滚到顶部（选区滚出可视区）→ 工具条不可见（`display:none` 或 `visibility:hidden`）；滚回中部 → 工具条重新可见。
4. `clickCard('输入修改要求')` → 等 `.selection-ai-request` → 请求框矩形完整落在详情列 client 矩形内。

### FG-07 AI 处理面板 · 位于 outside slot，不占用编辑器空间

1. 拖选可见段落 → `clickCard('润色')` → 等 `f.streams.length > 0` 且 `.selection-ai-panel` 出现。
2. 面板位于 `.md-live-outside` 内；shell 无 `data-outside` / `data-fit` / `--md-live-h`。
3. 面板打开期间编辑器根仍贴合内容高度（`|根高 - 2 - .cm-content 高| <= 2`），即面板不占用编辑器空间。
4. `waitForFunction` 等面板矩形完整落在详情列 client 矩形内（产品通过 revealSlot 滚动，驱动不主动滚动）。
5. `clickPanel('停止')` → 等「放弃」按钮出现 → `clickPanel('放弃')` → 面板消失；shell 仍无钉住属性，根仍贴合内容高度。

### FG-08 保存请求体不变（回归 WB-270c）

两个编辑器各输入一个字 → 点「保存」→ 等 `f.saves.length + f.staged().length > 0` → 断言 PATCH `/api/novels/n1/foreshadows/f1` 的请求体恰为 `{ content, note }`。

### FG-09 台账（单元）

`tests/unit/markdown-live-manifest.test.ts`（WU-87）继续通过：`docs/reuse-manifest.json` 中 `src/components/content/ForeshadowPanel.tsx` 的 `currentSha256` 等于文件真实 sha256，reason 仍含 `docs/630` 与 `USER-2026-12-11-MARKDOWN-WYSIWYG`。

### FG-10 真实目标系统（Electron）

`npm run build && node scripts/verify-markdown-live-630.mjs 648-grow --offline --only=WE-12,WE-01,WE-03`：

- WE-12 伏笔备注：处理框出现、打开期间编辑器保持原高度、位于编辑器下方且在「状态：」之上、完整在视口内、关闭后布局复原。
- WE-01 / WE-03 无回归。
- 人工核对：伏笔内容 / 备注输入长文本后框随之变高，短文本保持 256 / 160 px，代码与分屏视图同样撑开。

## 2. 已知特性（不视为缺陷）

- CodeMirror 只绘制窗口附近的行（±250 px），其余行的高度是估算值；编辑器框高跟随高度图，因此后续行被绘制并实测后，框高可能微调。撑开模式下产品会在编辑器高度变化时重新把 outside slot 滚入视口（LiveEditorChrome 的 revealSlot）。
- 视图切换的位置转移（`LiveMarkdownView.topOffset` 依赖内部滚动）在撑开模式下回到顶部；全文可见，无内容丢失。

## 3. 不通过判定

- 任何断言失败即视为未通过；不得用「仅启动冒烟」或「仅浏览器模拟」替代 FG-10 的真实系统项。
- FG-10 未执行时，验收结论只能写成「浏览器模拟通过，真实系统未验证」。
