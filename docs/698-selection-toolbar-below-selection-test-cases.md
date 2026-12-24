# 698 测试用例：选区 AI 工具栏竖直定位

日期：2026-12-23。对应方案 `docs/698-selection-toolbar-below-selection-plan.md`（方案审核见 `-plan-review.md`；本文件按用例审核 `-test-cases-review.md` 的 M1–M4 / S1–S5 修订）。

规则（被测）：浮层工具栏竖直只以 App 窗口（`bounds`）为参考框——下方在窗口内放得下就放在选区末行下方 8px（允许超出编辑器上下边框）；下方放不下而上方放得下则翻到首行上方 8px；上下都放不下则贴窗口边界。`hidden` 仍按编辑器窗格；水平规则不变；不传 `bounds` 的修改要求输入框不变。

每个用例都给出「不传 `bounds` 时的旧结果」，确保修复前后结果不同（可判别）。

## 1. 单元（`tests/unit/selection-ai.test.ts`，纯函数 `toolbarPlacement`）

记号：`app = { left: 0, right: 1280, top: 0, bottom: 900 }`（App 窗口）；`short = { left: 100, right: 900, top: 100, bottom: 260 }`（矮编辑器）；`card = { width: 460, height: 69 }`；`rect(left, top, width, height = 20)`。

| 编号 | 输入 | 断言（修复后） | 旧结果（不传 `bounds`） |
| --- | --- | --- | --- |
| STB-U01 | `rects=[rect(150,150,200), rect(150,180,120)]`，`view=short`，`size=card`，`bounds=app` | `hidden=false`；`top = 200 + 8`；`top + 69 > view.bottom`（超出编辑器下边框）；`left` 仍夹在窗格内 | `top = 260 - 8 - 69 = 183`（压住选区） |
| STB-U02 | `rects=[rect(150,820,300)]`，`view={left:100,right:900,top:800,bottom:900}`，`size=card`，`bounds=app` | 下方放不下、上方放得下 → `top = 820 - 8 - 69 = 743`；`top + 69 < 820`（不遮选区） | `max(808, 823) = 823`（压住选区） |
| STB-U03 | `rects=[rect(150,100,300), rect(150,800,300)]`，`view={left:100,right:900,top:200,bottom:700}`，`size={width:460,height:400}`，`bounds=app` | 上下都放不下 → `top = 900 - 8 - 400 = 492`；`top >= bounds.top + 8` 且 `top + 400 <= bounds.bottom - 8`；`scrollBy = 0` | `max(208, 292) = 292` |
| STB-U04 | `rects=[rect(150,120,300)]`，`view={left:0,right:1280,top:100,bottom:200}`，`size={width:460,height:400}`，`bounds={left:0,right:1280,top:0,bottom:200}` | 卡片比窗口高 → `top = 8`（贴顶溢出，与 STW-U04 贴左溢出对称）；不报错、不改宽度 | `max(108, -208) = 108` |
| STB-U05 | 同 STB-U01 输入，**不传** `bounds` | 与旧公式逐字等价：`top = 183`；`allowScroll: true` 时 `scrollBy` 仍按 `view` 计算（SAU-08 保持通过） | 同（输入框路径不变） |
| STB-U06 | `bounds=app`；选区整体在窗格上方 `rect(150,20,300)`、整体在窗格下方 `rect(150,300,300)`（`view=short`）、窗格内 `rect(150,150,200)` | 前两者 `hidden=true`（`hidden` 仍按窗格，不因 `bounds` 改变）；窗格内 `hidden=false` | 同 |
| STB-U07 | `rects=[rect(150,250,300)]`（末行 bottom 270 > `view.bottom` 260，部分超出编辑器可见区），`view=short`，`size=card`，`bounds=app` | `hidden=false`；`top = 270 + 8`（App 窗口放得下就仍在下方） | `max(108, 183) = 183` |
| STB-U08 | 单元格文字卡片：`rects=[rect(150,150,200)]`，`view=short`，`size={width:300,height:69}`，`{bounds: app, align: 120}` | `top = 170 + 8 = 178`（仍在文字下方）；`left = 120`（`align` 水平规则不变） | `top = 183` |
| STB-U09 | `allowScroll` + `bounds`：`rects=[rect(150,400,300), rect(150,800,300)]`，`view={left:0,right:1000,top:100,bottom:700}`，`size={width:560,height:400}`，`{allowScroll:true, bounds: app}` | 竖直与滚动量都按 `bounds`：`scrollBy = 828 + 400 - 892 = 336`，`top = 828 - 336 = 492`（无调用点，仅固定语义） | `scrollBy = 0`，`top = 292` |
| STB-U10 | 回归：SAU-07 / SAU-08 / SAU-09 / STW-U01–U05 原样保留 | 全部通过（STW-U01 的「bounds 不改变结果」仅指水平） | — |

## 2. 浏览器（真实 Chromium + 真实组件 + 真实 CSS；仅本地 API 与 Electron 桥打桩；默认视口 1280×900）

### 2.1 `tests/browser/selection-toolbar-width.test.ts` 新增 STB-B01–B04

| 编号 | 场景 | 操作 | 断言 | 修复前 |
| --- | --- | --- | --- | --- |
| STB-B01 | 矮编辑器（固定高度）：`harness({ width: 900, height: 160 })`，长文 | `drag` 选中某段；再把选区末行滚到距编辑器底 20px（文档在下方还有内容，不会被夹住）并等卡片重排；前置断言「末行 bottom ≥ scroller 底 − 40」 | `card.top - 末行 bottom = 8`（±1）；`card.bottom > 编辑器根 bottom`（超出编辑器下边框）；`card.top >= 末行 bottom`（不遮选区）；8 点 `elementFromPoint` 全部命中卡片 | 卡片翻到选区上方（gap ≠ 8） |
| STB-B02 | 编辑器贴 App 窗口底部：`setup` 把 `#app` 固定在视口底部（`position:fixed;left:0;right:0;bottom:0;display:flex;justify-content:center`），`harness({ width: 900, height: 300 })`，长文；前置断言 `编辑器根 bottom ≈ innerHeight` | 按坐标拖选跨满编辑器可见区的多行（首行贴近窗格顶、末行贴近窗口底）；前置断言「末行 bottom + 8 + 卡片高 > innerHeight - 8」且「首行 top - 8 - 卡片高 >= 8」 | 卡片翻到选区上方：`card.bottom <= 首行 top`；卡片在视口内（`top >= 8`、`bottom <= innerHeight - 8`）；不与选区相交；完整可见 | 卡片贴窗格底压住选区 |
| STB-B03 | 用户截图场景：`harness({ live: { ai, grow: { min: 100, compact: true } }, value: 两段短文 })`（角色简介等短字段） | 拖选末段文字 | `card.top - 末行 bottom = 8`（±1）；`card.bottom > 编辑器根 bottom`；`card.top >= 末行 bottom`；完整可见 | 卡片夹在编辑器内压住选区 |
| STB-B04 | 常规编辑器（900×600，位于窗口上部）+ 长文（可滚动） | 拖选某段；记录 `scrollTop`；`scrollTop += 60` 并断言 `scrollTop` 确实变化；等卡片重排 | 滚动前后 `card.top - 末行 bottom` 都为 8（±1）；卡片始终在选区下方（几何在窗口中部，不触发翻上） | 同（不回归） |

### 2.2 `tests/browser/foreshadow-grow.test.ts` FG-06 改写

- 删除「卡片在详情列内」（`within(c1.box, column)`）——新规则下这不再是产品不变量；`within` 仍供请求框断言使用。
- 改为：卡片在选区下方（`card.top - 末行 bottom` = 8 ±1，不遮选区）且在 App 视口内（`top >= 0`、`bottom <= innerHeight`）；保留 `toBeInViewport()`。
- 保留：选区滚出列可视区后卡片隐藏、滚回后重现、请求框仍在详情列内（输入框行为不变）。
- 说明：`pickVisible` 的 150px 余量保证下方放得下，新断言在新旧规则下都成立，本条只作不回归。

### 2.3 必跑回归（不改断言，只验证不回归）

- `tests/browser/markdown-live-format.test.ts`（WB-60：卡片在选区下方 40px 内）。
- `tests/browser/markdown-live-table.test.ts`（WB-140：单元格文字卡片在文字下方 0–12px）。
- `tests/browser/markdown-live-ai.test.ts`、`tests/browser/selection-ai.test.ts`（章节正文单行工具栏）。
- `tests/browser/selection-toolbar-width.test.ts` 既有 STW-B01–B14。

用例实现与本文档的对应关系以实际代码为准（单元 STB-U01–U09、浏览器 STB-B01–B04）：编号范围在用例审核（M1–M4）后修订过一次，STB-B01 的操作与前置断言按 code review（M1）改为与实现一致。

## 3. 真实 Electron（`scripts/verify-selection-toolbar-placement.mjs`，隔离数据根、真实鼠标拖选、不用真实模型与 Key）

| 编号 | 场景 | 断言 |
| --- | --- | --- |
| STB-E01 | 世界观实时预览编辑器（内容区全屏），拖选可见末段 | `card.top - 末行 bottom = 8`（±1）；不与选区相交；在窗口内；浮层 `position: fixed` |
| STB-E02 | 在作品内经角色面板「新建角色」创建角色并打开资料，在「角色简介」短字段（`grow:{min:100,compact:true}`）输入文字后拖选 | 卡片在选区下方 8px 并超出编辑器下边框；不遮选区；完整可见 |
| STB-E02b | E02 的入口在隔离夹具中不可达时使用：把世界观编辑器所在区域置于窗口底部，拖选跨满可见区的多行 | 卡片翻到选区上方、在窗口内、不遮选区。E02 未执行时如实记录，不以 E02b 记为 E02 通过 |
| STB-E03 | 200% 界面缩放重复 E01 / E02（或 E02b）的几何 | 同一规则成立（缩放不改变「下方优先、只受窗口约束」） |

证据写入 `docs/698-selection-toolbar-below-selection-evidence/<label>/report.json` 与 PNG。

## 4. 其它

- `npm run typecheck`。
- `npm test`（单元 + 集成，有界口径）与浏览器用例全量口径，结果如实记录；未执行项单独列出。
