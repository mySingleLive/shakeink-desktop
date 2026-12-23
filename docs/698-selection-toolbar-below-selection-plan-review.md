# 698 技术方案独立审核

日期：2026-12-23。审核者：独立子代理（verifier，只读，未修改任何文件，未运行构建或测试）。审核对象：`docs/698-selection-toolbar-below-selection-plan.md` 初稿。结论：**有条件通过**（方向正确、与源码事实一致、改动最小；补 M1–M3 后进入实现）。

## 1. 必须修正与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| M1 | 遗漏会与新规则冲突的既有断言：`tests/browser/foreshadow-grow.test.ts` FG-06 断言卡片在详情列内（含竖直）；`markdown-live-format.test.ts:26`（WB-60）、`markdown-live-table.test.ts:570`（WB-140）是仅有的另两处竖直位置断言 | 已核实三处原文。方案 §3 增加 FG-06 改写（删去「卡片在详情列内」，改为「在选区下方、不遮选区、在 App 视口内」），并把 WB-60 / WB-140 列入必跑回归 |
| M2 | 「上下都放不下」的触发条件写窄且无用例；这是唯一仍会压住选区的分支 | 方案 §2.2 改为「下方与上方在窗口内都放不下（选区几乎占满窗口、窗口很矮或卡片很高）」，加粗标明为要求 1 的例外、验收时向用户确认；§3 增加对应单元用例 |
| M3 | 缺全量用例口径（AGENTS.md 要求全量用例 / 真实目标系统验证） | 方案 §6 增加 `npm test`（单元 + 集成，有界口径）与浏览器全量口径 |

## 2. 建议与处理

| 编号 | 审核意见 | 处理 |
| --- | --- | --- |
| S1 | `allowScroll` + `bounds` 混用会成混合参考框 | 方案 §2.5 明确：现无调用点同时传；若同时给出，竖直一律按 `bounds`（含滚动量） |
| S2 | 单元格文字卡片（variant=cell，经 `placeFloat`）同样受影响 | 方案 §1、§5 补入 |
| S3 | 「App 窗口边界」= `appBounds()`（渲染视口），含拖拽区与标签栏；贴顶可能压窗口控件 | 方案 §5 补入风险 |
| S4 | 补边界用例：卡片比窗口高、`bounds` 退化、选区末行部分超出编辑器可见区 | 方案 §3 单元用例扩为 STB-U01–U08，覆盖这三项 |
| S5 | STB-B03「滚动后仍在下方」需固定几何；Electron 脚本按 641 补缩放档与证据目录 | 方案 §3 注明几何固定在窗口中部；脚本含 100% / 200% 两档与证据目录 |
| S6 | 措辞：docs/641 §1 明写「竖直方向规则不变」，「覆盖 641 竖直以窗格为界」不准确；STW-U01 标题「bounds 不改变结果」仅水平成立 | 方案开头改为「docs/641 §4.2 明确竖直、`hidden`、`scrollBy` 不变；本条覆盖这两处竖直规则」；§3 注明 STW-U01 仅指水平 |

## 3. 审核者已核对无误的点（摘要）

- 现状公式与方案 §1 逐条一致（`src/lib/selection-ai.ts:100–123`）；`hidden` 按 `view`、水平 `box` 规则、兜底式均属实。
- `placeFloat` 传 `bounds` 且为 `fixed` + portal 到 body（`useSelectionAiLayer.tsx:421`、`:466`）；`placeInRoot` 不传 `bounds`、根相对坐标（`:404–412`）→ 输入框不受影响。
- SAU-07/08/09 不传 `bounds` → 逐字等价；STW-U01–U05 仅断言 `left`；STW-B01/B02/B04/B10/B11/B13 为水平或可见性断言，默认视口 1280×900（`tests/helpers/markdown-live-fixture.ts:121`）；STW-B07、浮层归属 / Escape 未动。
- 根因属实：角色简介经 `compactSettingMarkdownProps`（`character-profile-pages.tsx:71` → `setting-markdown.ts:19` `grow:{min:100}`）。
- 「原设计」= docs/612 §2 R1；「链接地址行」属实（`SelectionToolbar` 同一 `style` 传给 `SelectionLinkRow`）；`npx tsc --noEmit` ≡ `npm run typecheck`；台账文件存在；不触碰宽度 / 面板 / 输入框，无边界冲突。

## 4. 审核者未核对或无法确认的部分（如实记录）

- 按只读要求未运行任何测试：FG-06 / WB-60 / WB-140 在新规则下「仍通过」为几何推算，非实测（实现后由本轮验证实测）。
- 截图实际像素高度、真实 Electron 窗口 / 拖拽区几何、200% 缩放未确认。
