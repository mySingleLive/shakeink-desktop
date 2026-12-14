# 独立审核：世界线空态与弹窗美化测试用例

审核对象：`docs/643-worldline-empty-ui-test-cases.md`。审核方：独立子代理（verifier，只读，未修改任何仓库文件）。共两轮：送审版 → 修订版 2（复审）。

## 第一轮结论

**有条件通过（需修改后复审）。** 口径正确（以可观察行为为断言、不绑定类名），但有 9 处必须修改：3 处按现状必然失败或无法执行、3 处对方案不变量完全没有覆盖、1 处对「其他对话框不变」的证明方式不可执行。

## 第一轮必须修改项与处理

| 编号 | 问题 | 处理 |
| --- | --- | --- |
| M1 | WD-05「再次打开时出现删除勾选」与实现相反（勾选只在选中某基准时出现） | 改为「选中该基准 → 出现；切回新增基准 → 不存在」 |
| M2 | WD-02 只读时弹窗打不开，禁用断言不可观测 | 拆为 WD-02b：断言三个入口 `toBeDisabled()` 且 `click({ force: true })` 不发 POST；弹窗内 `disabled={readonly}` 归代码审查与 WD-13 |
| M3 | WD-08「与 HEAD 副本对照」不可执行，且默认视图打不开「叙事线设置」「删除事件」 | 改为三个真实入口（＋ 时期、跨世界连接、选中事件后 Backspace），断言字面结构 |
| M4 | 无任何用例逐条断言 `name` 与校验属性 | 新增 WD-13 |
| M5 | 无初始聚焦用例 | 新增 WD-14（新建→取消、编辑→删除） |
| M6 | WD-10「原生校验提示」不可观测 | 改为 `validity.valid === false` + 对话框仍可见 + `posts` 不变 |
| M7 | WD-06 缺滚动体定位方式、字面 560 | 改为 `page.setViewportSize` 只改高度；滚动体用「从名称向上找 `overflow-y: auto/scroll` 且 `scrollHeight > clientHeight` 的祖先」定位 |
| M8 | 对话框数量口径错误 | 改为 16 种 kind、14 种共用 `return (`、拆分 world 后其余 13 种不变 |
| M9 | ES-07 是模糊描述 | 删除；WE-05/06/07 原样保留 |

建议项（`searchOwner` 真实签名、`[data-worldline-root]` 唯一、WD-09 显式断言、台账写明 `worldline.module.css` 不在清单、WD-12 用 `toBeInViewport()` 并注意失败时 `posts` 仍增加、WD-05 补「载荷只含 worlds」、ES-05 用下拉值断言）均已采纳。

## 第二轮（复审）结论

**仍有必须修改项（P1–P6）+ 建议 P7**；M1–M9 实质问题已基本修好，剩余多为前置条件与表述级。

| 编号 | 问题 | 处理 |
| --- | --- | --- |
| P1 | WD-13 缺前置：`removeBase` 与 base* 字段需「编辑态 + 展开 details + 选中已有基准」 | 用例文档与测试文件都写明前置，并准备带 1 条 timeBase 的夹具 |
| P2 | WD-02 只读段缺夹具与 `force` 点击、覆盖归属错误 | 拆为 WD-02b，夹具用「1 条世界线 + readonly」，点击用 `click({ force: true })` |
| P3 | 口径漏掉第三处早返回（`period` 冻结前史 → 「冻结时期详情」），且技术方案仍写「15 种共用」 | 口径改为 16 种 kind、3 处早返回、共用 `return (` 14 种、拆分后其余 13 种；技术方案同步修正 |
| P4 | ES-01 要求 `svg[aria-hidden]`，与批准设计（`aria-hidden` 在外层徽标）冲突 | 改为「svg 存在且其祖先带 `aria-hidden="true"`」 |
| P5 | WD-06/WD-12 的滚动主体定位不可证伪 | 统一为可复用定位（`overflow-y: auto/scroll` 且确实溢出），并补行为断言（`scrollTop` 可设置、头尾仍 `toBeInViewport()`）；WD-12 改为 `scroller.contains(alert) === false` |
| P6 | 用例文档引用了不存在的审核文件 | 本文件即该审核记录 |
| P7 | 建议：WD-08 补 `revealTimelineCard` 与焦点定位；WD-05/11/13 补「展开 details」步骤；提醒工具栏也有同名「时间基准」下拉（必须限定在 dialog 内）；夹具行号修正；写明 WE→ES 替换关系；说明 13 种共用对话框的自动化守卫有限 | 均已写入用例文档 |

## 审核方核查范围（两轮合计）

读过的文件：`docs/643-worldline-empty-ui-plan.md`、`docs/643-worldline-empty-ui-plan-review.md`、`docs/643-worldline-empty-ui-test-cases.md`（两版）、`design/worldline-empty-state/index.html`、`docs/implementation-boundaries.md`、`AGENTS.md`、`PlanningWorkspace.tsx`（空态、`submitDialog`、`renderDialog` 三处早返回与共用 `return`、时间基准字段、页脚与 `role="alert"`、聚焦 effect）、`worldline/EventTimeline.tsx`（Backspace 删除）、`planning.module.css`、`worldline.module.css`、`tests/helpers/worldline-browser-fixture.ts`、`tests/browser/planning-worldline-empty.test.ts`、`tests/browser/planning-worldline-workspace.test.ts`、`tests/browser/dialog-appearance.test.ts`、`tests/browser/workspace-surfaces.test.ts`、`tests/unit/markdown-live-manifest.test.ts`、`docs/reuse-manifest.json`、`package.json`。

执行的检索与命令：`grep`（`setDialog({kind:…})` 去重统计、`mappingEdit/baseId/removeBase`、`failNextSave`、`role="alert"`、其他对话框标题、`worldline.module.css` 在台账中无匹配）、`node --import tsx --test tests/unit/markdown-live-manifest.test.ts`（WU-87 通过）。

未做的检查：两轮均未运行浏览器用例（当时实现尚未完成）；实现后的实际结果由主代理执行并记录在 `docs/643-worldline-empty-ui-verification.md`。
