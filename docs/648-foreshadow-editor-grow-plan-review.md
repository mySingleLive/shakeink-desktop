# 648 伏笔面板两个 Markdown 编辑器随内容撑开（技术方案审核）

审核者：独立 verifier 子代理（两轮，只读）。被审对象：`docs/648-foreshadow-editor-grow-plan.md`（终版）。

## 第一轮：需修改后实施

必改项与处理：

1. 撑开后选区 AI 的 `viewport()` / `scrollBy()` 失效（`scrollDOM` 高度等于内容高度、`scrollTop` 恒 0）→ 终版 §3.2 改为与详情列可视区求交、滚动详情列。
2. outside slot 的 `useEffect(..., [])` 闭包陈旧 → 终版 §3.3 用 `[grow]` 依赖，并在 grow 分支显式清理 `data-outside` / `data-fit` / `--md-live-h`。
3. Monaco 高度公式不精确（`horizontalScrollbarHeight` 是配置常量 10）→ 第二轮进一步修正，见下。
4. 短内容会变矮 → 终版 §3.6 最小高度取当前实际高度 256 / 160 px，短内容外观不变。
5. 验证命令不完整（`npm test` 不含 `tests/browser`）→ 终版 §5 补全命令与断言。
6. `scroller()` 判据与 `revealSlot` 不一致 → 终版统一为「`overflow-y: auto|scroll` 且 `scrollHeight > clientHeight`」。

事实纠正（已写入方案）：`live.css` 不在 Tailwind layer 内，调用方的 `min-h-*` 工具类被 `.md-live-shell{min-height:0}` 盖掉，现状实际生效的只有 `h-64` / `h-40`；`getContentHeight()` 含 `options.padding`。

## 第二轮：需修改后实施

必改项与处理：

1. `getContentHeight()` 在 `scrollBeyondLastLine: false` 下已含横向滚动条高度（`viewLayout.js _getContentHeight`），不应再加 10px → 终版 §3.4 只取 `getContentHeight()`。
2. 漏了 `tableAnchor`（`LiveSelectionAi.tsx` 中独立硬编码 `viewport` / `scrollBy`）→ 终版 §3.2 覆盖三个 anchor。
3. 短内容时框内下方空白区不在滚动器内、点击不聚焦 → 终版 §3.5 改为单元格 / host / CodeMirror / scroller 逐层 flex 撑满，并新增点击空白区聚焦的用例。

建议项：`grow` 变化时补一次 `sync()`（已采纳）；`LiveComments` 依赖 `scrollDOM` 的坐标（伏笔两个编辑器没有 `commentsTarget`，记录为后续复用时的风险）；`LiveMarkdownView.topOffset` 在撑开模式下回到顶部（记为已知限制）。

## 结论

终版方案吸收两轮全部必改项，进入测试用例与实现阶段。
