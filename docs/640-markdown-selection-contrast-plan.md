# 640 Markdown 实时预览框选文字看不清（选区底色与文字色过近）技术方案 v2

> v2 依据独立审核（`docs/640-markdown-selection-contrast-plan-review.md`）修订：范围收窄为**只修绘制层**；验证断言改为合成后计算对比度 + 截图像素取样；单元测试改为解析 CodeMirror 实际基础主题规则做哨兵；证据目录改用 `<文档>-evidence/` 惯例。

## 1. 现象与范围

- 用户报告（2026-12-14，附截图）：玄墨主题下，Markdown 编辑器里框选文字时，被选文字与选区底色过于接近，文字看不清。
- 截图特征：深色底、浅色字；选区底色为**不透明浅紫**（`#d7d4f0`），覆盖整行到右侧边缘并含行首缩进；左侧 2px 橙色光标条。
- 受影响面：Markdown **实时预览**（CodeMirror 6，`src/components/editor/live/`，`docs/630` 批准范围：除作品正文外的全部 `MarkdownEditor` 调用点）。
- 不改：Monaco 代码/分屏左侧（`monaco-setup.ts:50,84` 半透明主色，合成后 ≈8.8–8.9:1）、预览面板与章节正文（`globals.css:370-375`）、设计令牌、组件与交互。

## 2. 根因（已核对源码）

1. `live.css:71-72` 产品选区规则：`.cm-editor.cm-live .cm-selectionBackground`（0,3,0）、`.cm-editor.cm-live.cm-focused .cm-selectionBackground`（0,4,0）。
2. CodeMirror 注入的基础主题（`node_modules/@codemirror/view/dist/index.js:7082-7093`；`&light`/`&dark` 在运行时展开为生成类名，见 `:6992-7006`、`:8518-8519`）：
   - `.<lightID> .cm-selectionBackground { background:#d9d9d9 }`（0,2,0）
   - `.<lightID>.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground { background:#d7d4f0 }`（**0,5,0**）
3. 绘制层 DOM：`.cm-editor > .cm-scroller > .cm-layer.cm-selectionLayer > .cm-selectionBackground`（`index.js:9703`、`:9871-9889`）。
4. 结论：未聚焦时产品规则胜出；**聚焦时 0,5,0 胜出**，选区显示 `#d7d4f0`。编辑器未设 `EditorView.darkTheme`（`live/extensions.ts:18-27`），玄墨同样走 `&light` 分支；`--foreground:#ece7e1` 叠在 `#d7d4f0` 上对比度 **1.17:1** → 看不清。宣纸同样偏离设计（`#d7d4f0` vs `#2b251b` = 10.53:1，可读但不是产品选区色）。
5. 非 `@layer`/顺序问题：`live.css` 由 `LiveMarkdownView.tsx:25` 组件导入（unlayered），CodeMirror 样式同样 unlayered，纯特异度比较。

## 3. 修复方案（只改 `src/components/editor/live/live.css`）

恢复 `docs/630` 已批准的产品选区色（主色淡洗），**只改绘制层**：

```css
.cm-editor.cm-live .cm-selectionBackground,
.cm-editor.cm-live .cm-selectionLayer .cm-selectionBackground { background: color-mix(in oklab, var(--primary) 18%, transparent); }
.cm-editor.cm-live.cm-focused .cm-selectionBackground,
.cm-editor.cm-live.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground { background: color-mix(in oklab, var(--primary) 24%, transparent); }
```

- 未聚焦 0,4,0 > CodeMirror 0,2,0；聚焦 0,6,0 > 0,5,0；同为作者来源、非 `!important`，与注入顺序无关。
- 不采用设计稿 `design/markdown-wysiwyg/style.css:93-94` 的 `!important` 写法：靠结构化选择器即可稳定胜出，`!important` 会压住后续产品覆盖（表格 ranging、AI 处理高亮）。
- 不设置选区文字颜色：绘制层不改前景色。

### 本轮不做（审核结论）

- **不改原生选区**（表格 `contentEditable` 单元格、只读表格 wrapper）。审核指出：`color-scheme: dark`（`globals.css:293`）下 Chromium 的系统 `Highlight` 很可能是暗色，"玄墨下看不清"缺证据；且新增 `.cm-content :focus ::selection` 规则会连只读表格 wrapper（`live/table/widget.ts:1176-1183`）一起染色，属于未申报的外观变更。本轮在真实 Electron 里**测量**该场景的计算值并如实记录，若确有问题另立条目。
- 不改 `live.css:171` ranging 规则的 longhand（审核列为低优先）。
- 不改选区色取值去迁就弱化/彩色文字（见 §4 限制）。

## 4. 对比度核算（`--primary` 淡洗按 alpha 合成到实际容器底色后，对 `--foreground` 计算）

| 主题 | 选区底（合成） | 正文色 | 对比度 |
| --- | --- | --- | --- |
| 宣纸 18%（未聚焦，`--editor-bg:#f9f4e4`） | rgb(236,210,193) | #2b251b | 10.52:1 |
| 宣纸 24%（聚焦，同上） | rgb(231,198,182) | #2b251b | 9.51:1 |
| 宣纸 24%（聚焦，`.paper .workspace-content` 实际 `--editor-bg:#f8f3e4`，`desktop.css:258`） | ≈ rgb(230,197,181) | #2b251b | 9.44:1 |
| 玄墨 18%（未聚焦） | rgb(53,33,27) | #ece7e1 | 12.34:1 |
| 玄墨 24%（聚焦） | rgb(66,39,32) | #ece7e1 | 11.07:1 |
| 修复前 玄墨聚焦（`#d7d4f0`） | — | #ece7e1 | **1.17:1** |

限制（如实记录）：≥4.5:1 只对**正文前景色**成立。选中弱化/彩色文字时低于 AA：玄墨 `--muted-foreground` 4.40:1；宣纸 `--primary` 4.31→3.90:1、`--ink-blue` 4.43:1、`--muted-foreground` 3.33→3.01:1。这些是已批准选区色的固有取舍，本轮不改（改色属设计变更）。

## 5. 验证

1. **单元测试**（`tests/unit/markdown-selection-contrast.test.ts`，进入 `npm test`）
   - 解析 `node_modules/@codemirror/view/dist/index.js` 里实际的基础主题选区规则（展开 `&`/`&light`/`&dark` 后计算特异度），断言 `live.css` 的未聚焦/聚焦规则分别严格高于它们——CodeMirror 升级改了形状或取值时该测试会失败（哨兵）。
   - 断言选区底色来自 `var(--primary)` 令牌、不是硬编码浅色；断言 `live.css` 未覆盖 `.cm-line ::selection`、未覆盖表格 ranging 规则。
   - 断言两主题下合成选区底色对 `--foreground` 的对比度 ≥ 4.5:1（宣纸按更严格的 `#f8f3e4` 容器底色计算）。
2. **真实 Electron**（`scripts/verify-markdown-selection-contrast.mjs`，隔离数据根 + `scripts/seed-electron-fixture.ts` + `playwright` `_electron`）
   - 真实 UI：关闭首启模型提示 → 侧栏创建世界 → 打开「世界观介绍」实时预览 → CDP 真实鼠标拖选。
   - 断言：聚焦与未聚焦两态下，`.cm-selectionBackground` 计算背景**合成到实际容器底色后**与正文计算色的对比度 ≥ 4.5:1，且不等于 CodeMirror 基础主题值（`#d7d4f0` / `#d9d9d9`）；宣纸、玄墨各一轮。
   - 像素证据：`sharp` 对截图取样（选区底色像素与文字像素），记录到报告；截图存 `docs/640-markdown-selection-contrast-evidence/<label>/`。
   - 诊断项（不改代码）：读取表格单元格 `::selection` 计算值，如实记录。
3. **全量**：`npm test`、`npm run typecheck`；改 CSS 后先 `npm run build:ui` 重新生成 `out/` 再做 Electron 验证。

## 6. 风险

- CodeMirror 升级若改变选区层结构或基础主题选择器形状，产品规则可能再次失效——单元测试哨兵 + Electron 计算值断言共同覆盖。
- 本轮不覆盖 Windows 实机与安装包离线启动。
