# 648 伏笔面板两个 Markdown 编辑器随内容撑开（测试用例审核）

审核者：独立 verifier 子代理（只读）。被审对象：`docs/648-foreshadow-editor-grow-test-cases.md`。

## 结论：需修改后实施（已全部吸收）

必改项与处理：

1. FG-01：根节点是 border-box，期望高度应为最小高度本身（256 / 160）而非「最小高度 + 2」；选择器须限定到各自的 root；浮动工具条默认 `opacity: 0`，断言可见前需先悬停；视图按钮按 aria-label 断言。→ 终版用例已改。
2. FG-02：`.cm-content` 的高度已含内边距，不再重复加；输入前需先 `clickAt(..., 'right')` 聚焦并等高度变化（`waitForFunction`）；末行可见性需滚到列底后再断言。→ 终版用例已改。
3. FG-04：短内容时容器高度不等于 `getContentHeight()`（单元格被拉伸），等式只在长内容成立 → 拆出 FG-04b（短内容）并补「点击空白区聚焦 Monaco」。
4. FG-06 / FG-07：工具条上没有「提问」入口，真实入口是 `aria-label="输入修改要求"`；请求框需等 `.selection-ai-request`；前置必须设置 `useChatStore` 的 `modelChoice`（复用 `tests/helpers/markdown-live-ai.ts` 的 `AI_PAGE` / `clickCard` / `clickPanel` / `f.sse`）。→ 终版用例已改。
5. FG-08：伏笔 PATCH 会经 staged 拦截，须读 `[...f.saves, ...f.staged()]`。→ 终版用例已改。
6. 缺备注编辑器的增长用例 → 终版 FG-02 对两个编辑器各跑一条。

建议项（部分采纳）：断言 shell 含 `md-live-auto`、无钉住属性、`--md-sbw` 为 `0px`、视图切换高度稳定（已采纳）；Monaco 宽度变化与表格 anchor 的撑开视口（未新增，记录为后续可补）。

## 实现阶段的再修正（按实测行为）

- CodeMirror 6.44 只绘制窗口附近的行（±250 px），未绘制的行按估算高度计入高度图：FG-02 改为「滚到列底后末段被绘制」，FG-04 切回预览后改为断言文档内容，FG-07 的「编辑器保持原高」改为「框始终贴合内容高度」（面板不占用编辑器空间）。
- 处理中面板只有「停止」按钮，FG-07 改为先停止再放弃。
