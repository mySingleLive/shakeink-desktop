# 698 代码审核（独立子代理）

日期：2026-12-23。审核者：独立子代理（verifier，只读；复跑了单元用例，未运行构建与浏览器用例）。审核对象：`src/lib/selection-ai.ts`、`src/components/content/selection-ai/useSelectionAiLayer.tsx`、`tests/unit/selection-ai.test.ts`、`tests/browser/selection-toolbar-width.test.ts`、`tests/browser/foreshadow-grow.test.ts` 与 698 文档。结论：**有条件通过**（实现正确满足三条要求；条件是修正文档不一致并补齐台账与真实目标系统验证）。

## 1. 必须修正与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| M1 | 文档与实现不一致三处：方案 §3 写 STB-U01–U08 / STB-B01–B03，实际为 U01–U09 / B01–B04；用例文档 STB-B01 的操作与前置断言与实现不符；方案承诺的 `docs/implementation-boundaries.md` 与 `docs/requirements-traceability.json` 记录尚缺 | 方案 §3 与用例文档已按实现改写（STB-B01：`drag` 后把末行滚到距编辑器底 20px，前置断言「末行 bottom ≥ scroller 底 − 40」）；边界文档与台账条目在验证完成后补记（见验证文档） |

## 2. 建议与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| S1 | 真实目标系统验证与全量 `npm test` 尚未执行；「上下都放不下时贴窗口边界、仍可能压住选区」的例外需向用户确认 | 真实 Electron 已执行（STB-E01 / E02 / E02b / E03 / E04 全部通过，证据 `docs/698-selection-toolbar-below-selection-evidence/698-after-fix/`）；`npm test` 结果见验证文档；该例外在总结中向用户说明 |
| S2 | 作用域超出字面要求：章节正文单行工具栏、单元格文字卡片、链接地址行共用 `placeFloat`，竖直规则一并改变 | 方案 §5 已记录；总结中向用户说明 |
| S3 | `fitsAbove` 用 `>= vbox.top`（无 8px 内缩），翻上的卡片可贴窗口顶 0px，而兜底分支留 8px，不对称（旧有行为，本轮未改）；卡片可能压住窗口顶部标签栏 / 拖拽区 | 记为已知边界（验证文档 §5），本轮不改 |
| S4 | STB-B02 拖到可见区末行，若触发 CodeMirror 自动滚动可能偶发失败（前提断言是硬失败，不会假通过）；建议连跑 3 次 | 已连跑 3 次（1 次全量 + 2 次仅 STB-B），结果见验证文档 |

## 3. 审核者已核对无误的点（摘要）

- `vbox = options.bounds ?? view` 覆盖全部竖直分支（`src/lib/selection-ai.ts:116–128`：`fitsBelow` / `fitsAbove` / `allowScroll` 的 `need` + `room` / 兜底）；`hidden`（:109）与水平 `box` / `left`（:113–114）仍用 `view`，无遗漏或混用。
- 独立复算（不导入模块）：U01 208 / 旧 183、U02 743 / 823、U03 492 / 292、U04 8 / 108、U07 278 / 173、U08 208 / 183、U09 492 + 336 / 292 + 0 —— 与断言一致，7 条可判别；U05 / U06 为不变量。
- 审核者复跑 `node --import tsx --test tests/unit/selection-ai.test.ts` → 30/30 通过。
- 唯一传 `bounds` 的调用点是 `placeFloat`（`useSelectionAiLayer.tsx:421–426`），`position: fixed` + portal 到 body（:469），不被编辑器 `overflow: hidden` 裁切；`placeInRoot`（:404–412）不传 `bounds` → 输入框 / `allowScroll` 逐字不变；处理面板、撤销条、表格卡片 AI 行未触及。
- 改动范围与简报一致（5 个文件 + 文档，diff 无多余 hunk）；入场动画 `selection-ai-pop`（0.12s，`translateY(-3px)`）已被 GAP8 / FG-06 的条件等待吸收；scroll / resize 监听仍在，窗口 resize 会重算。
- FG-06 改写恰当：原「卡片在详情列内」在新规则下不再是产品不变量，删除正确；保留 hidden 与请求框在列内的断言正确。

## 4. 审核者未核对或无法确认的部分（如实记录）

- 浏览器用例与 `npm run typecheck` 未由审核者复跑（只读约束）；STB-B01 / B02 的像素几何仅据结构推断。
- 「还原 `vbox = view` 时 B01 / B02 / B03 失败」由主代理实测（3 条失败），审核者据公式推算成立。
