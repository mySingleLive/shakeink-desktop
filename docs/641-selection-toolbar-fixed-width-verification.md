# 641 验证总结（选区工具栏固定宽度、可超出编辑器）

日期：2026-12-14。方案 `docs/641-selection-toolbar-fixed-width-plan.md` v2（独立审核 `docs/641-selection-toolbar-fixed-width-plan-review.md`）；用例 `docs/641-selection-toolbar-fixed-width-test-cases.md` v2（独立审核 `docs/641-selection-toolbar-fixed-width-test-cases-review.md`）；代码审核 `docs/641-selection-toolbar-fixed-width-code-review.md`。

## 1. 结论

Markdown 编辑器里框选文字弹出的工具栏不再随编辑器宽度变化：文本双层卡片 14 个格式工具常显、输入修改要求保持文字、卡片宽度恒定；编辑器比工具栏窄时，工具栏作为浮层超出编辑器并保持完整可见，只受 App 边界约束。覆盖文本双层卡片、作品正文单行工具栏、表格单元格文字卡片三类。单元、浏览器、真实 Electron 三层均通过；`npx tsc --noEmit` 通过。

## 2. 根因与修复

- 根因：① `fitFormatRow` 把卡片宽度夹到编辑器可用宽度并把工具折叠进「更多格式」，`compact`（编辑器 < 520/480 px）把「输入修改要求」压成图标；② `toolbarPlacement` 把工具栏水平夹在选区所在窗格内；③ 工具栏渲染在 `overflow-hidden` 的编辑器根内，超出部分被裁切。
- 修复：
  - 宽度：`SelectionFormatRow` 直出全部工具；删除 `format-fit.ts` / `useFormatFit` / 「更多格式」菜单 / `compact` / `available`；AI 行常驻 `fill`。
  - 定位：`toolbarPlacement` 新增 `bounds`（App 视口）与 `align`；放得下时行为与旧公式逐字等价，放不下时只夹 `bounds`。
  - 浮层：工具栏经 `createPortal` 渲染到 `document.body`，`position: fixed`、`z-index: var(--z-selection-float, 45)`；新增 `src/lib/desktop/floating-layers.ts` 归属登记，`live-escape` / `selection-ai-escape` / `use-command-target` / `command-scope` / `command-runtime` / `LiveEditorChrome` 的归属判定接入；不可见编辑器（隐藏内容标签页、`inert`）不出工具栏；窗口滚动 / resize / 根尺寸与 `hidden`/`inert` 属性变化时重定位；测量缓存保留最近一次非零宽高（代码审核 M1）。
  - 请求框、处理面板、撤销条、表格控件卡片 AI 行不变。

## 3. 真实 Electron 证据

脚本 `scripts/verify-selection-toolbar-width.mjs`；隔离数据根、真实鼠标拖选；证据 `docs/641-selection-toolbar-fixed-width-evidence/after-fix/`（report.json + 01-wide.png / 02-narrow.png / 03-zoom200.png / 04-chapter.png）。

| 用例 | 结果 | 实测 |
| --- | --- | --- |
| STW-E01 宽面板（内容区全屏） | PASS | 编辑器宽 748px，卡片 429.55×71px 在编辑器内；14 个格式工具全在；无「更多格式」；不紧凑；输入修改要求 148px；`position: fixed`、z-index 45 |
| STW-E02 窄面板（退出全屏） | PASS | 编辑器宽 237px < 卡片 429.55px；卡片宽度与 E01 一致（429.55px）；卡片左缘 999.86 < 编辑器左缘 1186.86（超出编辑器）；8 点 `elementFromPoint` 全部命中卡片 |
| STW-E03 App 边界 | PASS | 卡片右缘 1429.41 ≤ 视口 1440 − 8；左缘 ≥ 8 |
| STW-E04 200% 缩放 + 最小窗口 | PASS | 视口 380px，卡片仍 429.55px，左缘 = 8，**右端超出视口 58px**（已知限制，宽度恒定优先） |
| STW-E05 作品正文章节 | PASS | 单行工具栏 429.55×34px；不紧凑；输入修改要求 148px；无格式行；当前面板（编辑器 509px）放得下，未走超出分支 |
| STW-E06 | PASS | 无 `pageerror` |

## 4. 浏览器层与单元层

- 单元（`npm test` 范围）：`tests/unit/floating-layers.test.ts`（STW-U06）、`selection-ai.test.ts`（STW-U01–U05、U08，SAU-07/08/09/14 原断言保留）、`command-scope.test.ts`（STW-U09）、`markdown-live-commands.test.ts`（STW-U07，WU-60–WU-68 保留）、`markdown-live-misc.test.ts`（WU-11 已删除）——**43 项通过**。
- 浏览器层（真实 Chromium + 真实组件）：`tests/browser/selection-toolbar-width.test.ts` 新增 10 项（STW-B01–B04、B06、B07、B10–B14）+ `markdown-live-table.test.ts` 的 STW-B09 + `selection-ai.test.ts` 的 SA-13/STW-B08 改写；连同 `markdown-live-*.test.ts` 与 `selection-ai.test.ts` 全量 **327 项，在最终代码上以 `--test-concurrency=1` 串行重跑：327 通过、0 失败**（并行运行时曾出现个别用例的时序抖动，串行复跑稳定；STW-B11 已改为等待条件成立而非固定帧数）。
- 实测宽度：文本双层卡片 424px（浏览器层）/ 429.55px（真实 Electron）；单元格文字卡片 390.55px；章节单行工具栏 429.55px（真实 Electron）。

## 5. 已知限制（如实记录）

1. **R4**：界面缩放 200% + 最小窗口（760）时 CSS 视口约 380px，卡片比视口宽，左缘贴 App 左边界、**右端约 58px 落在视口外不可点击**。这是「宽度恒定优先」的直接后果，按用户规则不做 `max-width` 收缩。
2. 工具栏作为浮层可覆盖侧栏 / 对话面板（用户要求的行为）；层级 45，低于 Base UI 弹层（z-50）与对话框（69/70），因此不会盖住对话框与其上下拉。
3. 不可见守卫只看 `[hidden]` / `[inert]` 与零尺寸；`aria-hidden="true"` 的容器不会让工具栏隐藏（与 `visibleDesktopCommandTarget` 口径不同，代码审核 S4 记为已知边界，未改）。
4. `inert` 切换路径（`DashboardShell` 抽屉动画相位）已由代码审核实测复现并修复（保留最近一次非零测量）；未在真实 Electron 里端到端走该流程。

## 6. 未执行 / 未完成

- Windows 实机、安装包离线启动、系统输入法：未执行。
- 全量 `npm test`：见 §7。

## 7. 全量 npm test

- 口径：`node --import tsx --test --test-concurrency=4 --test-timeout=60000 tests/unit/*.test.ts tests/integration/*.test.ts`，输出落盘 `docs/641-selection-toolbar-fixed-width-evidence/full-test-bounded.tap`。
- 仓库已知 `tests/unit/work-lease-main-review.test.ts` 与 `tests/integration/workspaces.test.ts` 会挂起（docs/640 验证文档已记录：前者持续高 CPU、后者空转），本轮把这两个文件排除后运行；**排除项如实记录，不计为通过**。
- 本轮收尾时的状态：运行未结束。已完成部分中本轮新增单元用例（STW-U06、STW-U09 等）通过；已出现的失败全部落在与本轮无交集的范围（PGlite 迁移 `DR65-03`、作品导入审计 `LOTM-AUD*`、`release-optimization` 的 `OPT-P01/P02/P03`——后者因 `scripts/runtime-dependencies.mjs` 要求 `desktop/main/novel-import-pdf-resource-manifest.json` 而其临时夹具未创建 `desktop/`，与本轮改动无关），与 docs/640 记录的既有失败范围一致。
- **本轮不把全量 `npm test` 标为通过**；上述失败未在本轮修复。
