# 648 伏笔面板两个 Markdown 编辑器随内容撑开（代码审核）

审核者：独立 verifier 子代理（只读）。被审对象：本次全部改动。

## 结论：需修改后合并 → 已修改

必改项：

1. `tests/browser/markdown-live-ai.test.ts` 的 WB-240d 仍按旧的固定高度断言（内容编辑器恒为 256±1 px），实现后实际为 290 px（内容约 288 px + 2 px 边框），属预期行为而非缺陷。→ 已改为断言「根高 ≥ 最小高度且贴合内容高度」，标题同步更新；重跑该套件通过。

建议项与处理：

1. FG-04b 的 `content-1 <= container <= cell+1` 在 container = content 时恒真 → 已补 `|container - cell| <= 1`。
2. 缺 Monaco 宽度变化 / 删减回落、grow 下 Monaco 与 `tableAnchor` 锚点视口的用例 → 未新增（记录为后续可补）。
3. `LiveSelectionAi` 的 effect 内 anchor 闭包捕获 `grow`（当前为常量）→ 记录；如将来 `grow` 可变需改 ref。
4. `docs/requirements-traceability.json` 未登记 648 → 已补 `foreshadowEditorGrow648`。

## 事实核对（审核者独立执行）

- sha256 一致：`ForeshadowPanel.tsx` `017be444…`、`MonacoMarkdownEditor.tsx` `68ab4f32…`；reason 保留 `docs/630` 与 `USER-2026-12-11-MARKDOWN-WYSIWYG`；WU-87 通过。
- 非 grow 路径零回归：改动均被 `grow` 守卫（`LiveEditorChrome.tsx` 的类名 / style / effect 依赖、`LiveSelectionAi` 的 `column()` / `viewportOf()` / `scrollByOf()` / `panelHost`、`MonacoMarkdownEditor` 的容器与监听、`live.css` 的 `.md-live-auto` 作用域）；`.md-live-grow` 未受影响。
- 独立执行：`tests/browser/foreshadow-grow.test.ts` 10/10；`tsc --noEmit` 通过；回归套件 62/63（唯一失败即 WB-240d，已修）。
