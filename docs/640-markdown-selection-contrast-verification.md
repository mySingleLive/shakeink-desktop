# 640 验证总结（Markdown 实时预览框选文字看不清）

日期：2026-12-14。方案 `docs/640-markdown-selection-contrast-plan.md` v2；用例 `docs/640-markdown-selection-contrast-test-cases.md` v2；代码审核 `docs/640-markdown-selection-contrast-code-review.md`。

## 1. 结论

Markdown 实时预览（CodeMirror 6）的框选底色已恢复为产品主色淡洗，玄墨主题下聚焦选区与正文色的对比度从 **1.17:1** 提升到 **11.08:1**（未聚焦 12.36:1；宣纸 9.49:1 / 10.44:1）。单元、浏览器层、真实 Electron 三层均通过；`npm run typecheck` 通过。全量 `npm test` 结果见 §5。

## 2. 根因与修复

- 根因：CodeMirror 注入的基础主题聚焦选区规则 `.<lightID>.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground { background:#d7d4f0 }`（`@codemirror/view/dist/index.js:7088`，特异度 0,5,0）压过 `live.css` 的 `.cm-editor.cm-live.cm-focused .cm-selectionBackground`（0,4,0）。编辑器未设 `EditorView.darkTheme`，玄墨同样走 `&light` 分支。
- 修复：`src/components/editor/live/live.css` 改为按绘制层结构提高特异度（聚焦 0,6,0、未聚焦 0,4,0），取值不变（`--primary` 18%/24% 淡洗），不使用 `!important`。
- 未改：Monaco、预览面板、章节正文、设计令牌、组件与交互；原生选区（表格单元格）本轮只诊断。

## 3. 真实 Electron 证据

脚本 `scripts/verify-markdown-selection-contrast.mjs`；隔离数据根、真实鼠标拖选；证据目录 `docs/640-markdown-selection-contrast-evidence/{before-fix,after-fix}/`。

| 用例 | 修复前（before-fix） | 修复后（after-fix） |
| --- | --- | --- |
| MSC-E02 宣纸·聚焦 | FAIL：选区 `rgb(215,212,240)`，不是产品色 | PASS：`oklab(… / 0.24)`，合成 `rgb(231,198,183)`，对比度 **9.49:1** |
| MSC-E03 宣纸·未聚焦 | PASS（未聚焦原本就压过基础主题） | PASS：alpha 0.18，合成 `rgb(235,209,193)`，**10.44:1** |
| MSC-E04 玄墨·聚焦 | FAIL：`rgb(215,212,240)`，对比度 **1.17:1** | PASS：合成 `rgb(66,39,32)`，对比度 **11.08:1** |
| MSC-E05 玄墨·未聚焦 | PASS | PASS：合成 `rgb(53,33,27)`，**12.36:1** |
| MSC-E06 像素证据 | FAIL：选区矩形内无产品色像素 | PASS：选区色像素占矩形 51.2%（9507 px），正文色字形像素 845 |
| MSC-E01 / E08 | PASS | PASS（无 `pageerror`） |

容器底色实测：宣纸 `rgb(248,243,228)`（`#f8f3e4`）、玄墨 `rgb(16,13,12)`（`#100d0c`），与令牌一致。

**口径说明（如实记录）**：`before-fix` 那一轮使用的是像素统计口径调整前的脚本版本（选区矩形外扩 30px 统计）；`after-fix` 最终一轮使用当前脚本（只在选区矩形内统计，并要求 E01–E06、E08 全部执行且 PASS）。两版的计算样式断言完全相同，修复前的红色证据（`rgb(215,212,240)` 与 1.17:1）不受该差异影响。迭代过程中另有两次 `after-fix` 运行因像素取样口径（先取整块矩形、再取顶边细条）失败，其报告已被覆盖，未保留。

## 4. 浏览器层与单元层

- 单元 `tests/unit/markdown-selection-contrast.test.ts`：7/7 通过（MSC-U01–U07）。修复前 MSC-U03 失败（聚焦规则缺绘制层结构）。
- 浏览器层 `tests/browser/markdown-selection-contrast.test.ts`（真实 Chromium + 真实 CSS + 真实 CodeMirror）：3/3 通过（MSC-B01–B05）。修复前三条全部失败，聚焦选区实测 `rgb(215,212,240)`。
- 只读实时视图（MSC-B05）：`cm-live-readonly` + `contenteditable="false"` 下选区颜色与对比度与可编辑一致（11.08:1）。

## 5. 回归

- `npm run typecheck`：通过（退出码 0）。
- `npm test`（全量单元 + 集成）：**未跑完，如实记录**。
  - 第一次按 `npm test` 原样运行约 35 分钟：除 `tests/unit/work-lease-main-review.test.ts`（持续 ~276% CPU 18 分钟）外其余文件跑完，因该文件不结束而手动停止。
  - 第二次按仓库自带的有界口径重跑（`--test-concurrency=4 --test-timeout=60000`，输出落盘 `docs/640-markdown-selection-contrast-evidence/full-test-bounded.tap`）：**4547 项通过、51 项失败**，随后卡在 `tests/integration/workspaces.test.ts`（空转 32 分钟）而停止。
  - 本轮新增的 7 项单元用例（MSC-U01–U07）在该次全量运行中全部 `ok`。
  - 51 项失败均不在 Markdown 编辑器/选区范围（窗口与根目录迁移、原生菜单、IPC 白名单、作品导入审计与分类、场景名册、并发连接池、PGlite 迁移等），与本轮改动（`live.css` + 两个新增测试文件）无交集；与台账中 630 条目记录的既有 `npm test` 失败范围一致。**这些失败未在本轮修复，也不构成本轮验收通过。**
- 浏览器层单独运行：`node --import tsx --test tests/browser/markdown-selection-contrast.test.ts` 通过。

## 6. 诊断与限制

- 表格单元格原生选区（MSC-E07，只记录不改代码）：实测 `getComputedStyle(cell, "::selection")` 背景为 `rgba(224,122,95,0.28)`（应用自身的玄墨 `::selection` 产品色），选中文字「一」可读；但该次测量时单元格未处于聚焦态（`focused: false`），CodeMirror 的 `.cm-content :focus ::selection { Highlight !important }` 分支**未测到**。本轮不据此改代码；若后续发现聚焦单元格内选区不可读，另立条目。
- ≥4.5:1 只对正文前景色成立；选中弱化/彩色文字时为 3.0–4.4（已批准选区色的固有取舍，未改）。
- AI 处理高亮 `mark` 覆盖处选区色会被遮住（既有行为）。
- 未执行：Windows 实机、安装包离线启动、系统输入法。
