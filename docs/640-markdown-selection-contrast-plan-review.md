# 640 技术方案独立审核记录

审核者：独立子代理（verifier，只读；未修改任何文件，未运行全量测试）。
审核对象：`docs/640-markdown-selection-contrast-plan.md` v1。
结论：**有条件通过**——根因与绘制层修复成立；原生选区那一半缺证据且会波及只读表格容器；Electron 断言写法需修正。

## 审核确认的事实

- 根因成立：`live.css:71-72`（0,3,0 / 0,4,0）低于 CodeMirror `index.js:7088` 的 `&light.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground { background:#d7d4f0 }`（0,5,0）；`&light`/`&dark` 展开见 `:6992-7006`、`:8518-8519`；绘制层 DOM 见 `:9703`、`:9871-9889`。
- 编辑器未设 darkTheme（`live/extensions.ts:18-27`；全仓 `src/` 无 `darkTheme`），玄墨同样走 `&light`。
- 非 `@layer`/注入顺序问题；`live.css` 与 CodeMirror 样式均 unlayered。
- 修复选择器 0,4,0 / 0,6,0 确实胜出，且不压 `live.css:171` 的 ranging 规则（0,5,1 + `!important`）。
- AI 处理高亮（`desktop.css:766-768` 的 `mark`）画在文本上、绘制层 zIndex 为负（`index.js:9737`），互不遮挡。
- 范围判断正确：全仓仅一个 CodeMirror 实例（`LiveMarkdownView.tsx:278`）；Monaco 选区合成后 ≈8.8–8.9:1；预览/正文 `::selection`（`globals.css:370-375`）玄墨 ≈9:1。
- 复算对比度：玄墨 24% = 11.07:1、宣纸 24% = 9.51:1（容器 `#f8f3e4` 时 9.44:1）、修复前玄墨聚焦 **1.17:1**（v1 写 ≈1.3:1 偏高）。

## 阻塞问题与处置

1. **Electron 断言可能空转**：`color-mix(...)` 计算值带 alpha，直接算对比度会错；"≠ rgb(215,212,240)" 只排除旧值。→ **已采纳**：v2 改为合成到实际容器底色后再算比值，并加 `sharp` 截图像素取样，同时断言聚焦/未聚焦两态。
2. **原生选区那一半缺证据**：`color-scheme: dark`（`globals.css:293`）下系统 `Highlight` 很可能是暗色；且新增 `.cm-content :focus ::selection` 会连只读表格 wrapper（`live/table/widget.ts:1176-1183`）一起染色，属未申报外观变更。→ **已采纳**：v2 范围收窄为只修绘制层；原生选区改为真实 Electron 里测量并如实记录，如有问题另立条目。

## 建议问题与处置

1. §4 数字修正、补 18% 行、把"≥4.5:1"限定为正文前景色并列出弱化/彩色文字的 3.0–4.4 → **已采纳**（v2 §4）。
2. "特异度断言作为哨兵"不成立（CodeMirror 改形状时 CSS 未变、断言照过）→ **已采纳**：v2 改为解析 `node_modules/@codemirror/view` 实际基础主题规则做形状+特异度哨兵，并由 Electron 计算值断言兜底。
3. 说明与设计稿 `!important` 写法的差异 → **已采纳**（v2 §3）。
4. `live.css:171` 补 `background-color` longhand → **本轮不做**（低优先，避免扩大改动面）。
5. 证据目录改用 `<文档>-evidence/` 惯例 → **已采纳**（`docs/640-markdown-selection-contrast-evidence/<label>/`）。
6. 用例覆盖缺口（只读视图、ranging 透明、AI mark 叠加、分屏只读、修复前后对比截图）→ **部分采纳**：v2 的 Electron 轮次覆盖聚焦/未聚焦 × 双主题 + 像素证据 + 修复前后对比；单元测试覆盖"未覆盖 `.cm-line ::selection` 与 ranging"。

## 审核未验证项

审核者未运行 `npm test`、typecheck、构建或任何 Electron 实例，也未对真实 UI 取像素；"修复后实际渲染可读"在审核阶段仍属源码级推论，由本轮实现后的真实 Electron 验证负责。
