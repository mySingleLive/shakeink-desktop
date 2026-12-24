# 698 验证记录：选区 AI 工具栏竖直定位

日期：2026-12-23。对应方案 `docs/698-selection-toolbar-below-selection-plan.md`、用例 `docs/698-selection-toolbar-below-selection-test-cases.md`、code review `docs/698-selection-toolbar-below-selection-code-review.md`。

## 1. 改动

- `src/lib/selection-ai.ts`：`toolbarPlacement` 的竖直参考框由编辑器窗格 `view` 改为 `const vbox = options.bounds ?? view`（`fitsBelow` / `fitsAbove` / `allowScroll` 分支 / 兜底贴边统一用 `vbox`）；`hidden` 与水平计算不动。
- `src/components/content/selection-ai/useSelectionAiLayer.tsx`：只补注释，逻辑未改（`placeFloat` 本就传 `bounds: appBounds()`）。
- 测试：`tests/unit/selection-ai.test.ts`（STB-U01–U09）、`tests/browser/selection-toolbar-width.test.ts`（STB-B01–B04）、`tests/browser/foreshadow-grow.test.ts`（FG-06 改写）。
- 脚本：`scripts/verify-selection-toolbar-placement.mjs`（真实 Electron）。

## 2. 单元

`node --import tsx --test tests/unit/selection-ai.test.ts` → **30/30**（新增 STB-U01–U09；实现前 7 条失败，SAU-07/08/09 与 STW-U01–U05 原样通过）。

## 3. 浏览器（真实 Chromium + 真实组件 + 真实 CSS；仅本地 API 与 Electron 桥打桩）

本机未安装 Playwright 自带 Chromium，按夹具支持用 `SHAKEINK_TEST_CHROMIUM` 指向系统 Google Chrome。

| 文件 | 结果 |
| --- | --- |
| `selection-toolbar-width`（含 STB-B01–B04） | 14/14；另连跑 2 次 STB-B 4/4（code review S4） |
| `foreshadow-grow`（FG-06 改写） | 10/10 |
| `markdown-live-format`（WB-60） | 17/17 |
| `markdown-live-table`（WB-140 单元格文字卡片） | 42/42 |
| `markdown-live-ai` | 31/31 |
| `selection-ai`（章节正文单行工具栏） | 30/30 |

判别力：临时把 `vbox` 还原为 `view` 后重跑，STB-B01 / B02 / B03 失败（等待条件 8 秒超时）；STB-B04 为不回归用例，两种实现都通过。

## 4. 类型检查

`npm run typecheck`（= `npx tsc --noEmit`）通过。

## 5. 真实 Electron

`node --import tsx scripts/verify-selection-toolbar-placement.mjs 698-after-fix`：窗口 1440×940、隔离数据根（临时目录，结束后删除）、真实鼠标拖选、不使用真实模型与 Key；`out/` 为本次改动后重新构建的渲染层，`dist/` 为既有主进程产物。

| 编号 | 场景 | 结果 | 实测 |
| --- | --- | --- | --- |
| STB-E01 | 世界观编辑器可见中段拖选 | PASS | 卡片顶 646.7 / 末行底 638.7（下方 8px）；不遮选区；在窗口内；`position: fixed`；完整可见 |
| STB-E02 | 角色简介（grow 短字段，用户截图场景） | PASS | 卡片顶 537.5 / 末行底 529.5（下方 8px）；卡片底 608.5 > 编辑器底 541.8（超出编辑器下边框）；不遮选区；在窗口内；完整可见 |
| STB-E02b | 世界观编辑器贴窗口底 + 跨满可见区选区 | PASS | 卡片底 167 ≤ 首行顶 175（翻到选区上方）；卡片顶 96 < 编辑器顶 149（超出编辑器上边框）；在窗口内；完整可见 |
| STB-E03 | 200% 界面缩放 | PASS | 该窗口尺寸下角色简介下方放不下 → 卡片翻到选区上方；不遮选区；在窗口内 |
| STB-E04 | 无 pageerror | PASS | — |

证据：`docs/698-selection-toolbar-below-selection-evidence/698-after-fix/report.json` 与 `01-world-middle.png`、`02-world-bottom-span.png`、`03-character-bio.png`、`04-zoom200-bio.png`。

过程说明：首次运行 STB-E02 未执行（脚本点的是侧栏「角色」页签而不是作品树里的「角色」节点，30 秒内找不到「新建角色」）；改用 `openSimpleTab("characters")` 对应的树节点后重跑通过。未执行的那一次不计入结果。

## 6. 全量用例

`npm test`（单元 + 集成）在 Node 24.18.0 下执行（仓库 `engines` 要求 `>=24 <25`；默认 shell 的 Node 20.20.2 不满足，先在 Node 20 下跑过一次后中止，改用 Node 24 重跑）。

- 结果：**5803 通过，21 行失败 / 10 个唯一失败用例**（`npm test` 退出码 1）。
- 失败用例：`DRAG-01`、`RPM-12`、`M71-02`、`M71-10`、`WCO-F03`、`W71-01`、`W71-02`、`W71-03`、`RL100-08`、`RL100-09`，分布在 `pane-window-drag`、`renderer-prompts`、`root-maintenance-main-review`、`root-maintenance-window-review`、`root-relocation-navigation-100-review`、`root-relocation-window`、`window-native-theme-source`。
- 这些文件均不引用本轮改动的模块（`selection-ai` / `toolbarPlacement` / `useSelectionAiLayer` / `LiveSelectionAi` / `SelectionToolbar`，grep 核对为空），与本轮改动无关；工作区另有他人未提交改动，未做改动前的全量基线对比。
- 本轮相关用例在同一次全量运行中全部通过：SAU-01–15、STW-U01–U09、STB-U01–U09。

## 7. 未执行与已知边界

- Windows、安装包未执行；本轮不调用任何模型，不涉及真实 Key。
- 「上下都放不下」例外：选区几乎占满窗口、窗口很矮或卡片很高时，卡片贴窗口边界，可能压住选区（用户要求「除非碰到了应用窗口的上下边界」）。单元 STB-U03 / U04 覆盖；真实 Electron 未构造该场景。
- 翻上时卡片可贴窗口顶 0px（`fitsAbove` 用 `>= vbox.top`，旧有行为，本轮未改）；卡片可能压住窗口顶部标签栏 / 拖拽区。
- 章节正文单行工具栏、单元格文字卡片、链接地址行共用同一浮层路径（`placeFloat`），竖直规则一并改变；修改要求输入框（`placeInRoot`）不变。
- 浏览器用例使用系统 Google Chrome（本机未安装 Playwright 自带 Chromium）。
