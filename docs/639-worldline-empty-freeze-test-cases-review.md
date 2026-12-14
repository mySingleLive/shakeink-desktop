# 独立审核：世界线空数据崩溃修复测试用例

审核对象：`docs/639-worldline-empty-freeze-test-cases.md`（送审版）。审核方：独立子代理（verifier，只读，未修改任何仓库文件）。

## 结论

**有条件通过。** 用例结构、编号与对 F1–F4 的映射成立；WE / EB / CT 的关键 DOM 与领域行为已逐条对照源码核实。存在 3 项可执行性缺陷与 7 项覆盖/断言缺口（M1–M10），修订后进入 TDD 实现。

## 审核方实测证据

| 实测 | 结果 |
| --- | --- |
| React 19.2.4（生产 / 开发）被边界捕获的渲染期异常 | 各 1 条含异常 message 的 `console.error`，`pageerror` 为空 |
| Playwright 对 `console.error(Error)` 的 `text()` | 含 `Error: PANEL_FIXTURE_THROW: 作品内容不应出现` → 标记白名单可行 |
| `page.click` 点 `disabled` 按钮 | 超时失败；`force: true` 可点但不触发 click 事件 |
| 真实 `ContentTabs` + 真实 `StagedSaveSurface` 裸页挂载 | 2 个 `[role=tabpanel]`、`record()` 预置批次后暂存栏可见、0 错误 |
| 打包：只替换 registry | 27.5 MB / 1,246 个 monaco 输入，无 `outfile` 直接失败 |
| 打包：registry + `StoryWorkflowPanel` 替身 | 1.6 MB / 0 monaco 输入 |
| `node --import tsx --test` 解析 `@/` 别名 | 可用（`tests/unit/planning-card-order-perf.test.ts` 5/5 通过） |
| 删除 worlds 的领域规则 | `applyPlanningOperations` 直接 `splice`；服务端保存前 `validatePlanning` 拒绝悬挂引用 |
| 既有 `tests/browser` 是否已有零世界线挂载 | 无；F2 不会撞既有用例 |

## 必须修改项与本版处理

| 编号 | 问题 | 本版处理 |
| --- | --- | --- |
| M1 | CT 夹具规格不足：`renderTabContent` 需模块级别名；真实 `StoryWorkflowPanel` 会拉进 monaco（27.5 MB）且无 `outfile` 打包失败；`useNovelList` 需预置 `['novels']` | §四 写明两项别名、`outfile`、`define`、loader、`retry: false`、`['novels']` 种子与页面内 API |
| M2 | WE-04「点击不打开对话框」不可执行（`disabled` 按钮 `click()` 超时） | 改为 `toBeDisabled()` + `click({ force: true })` + `dialog.count() === 0` + `posts.length === 0`，并补只读说明文案断言 |
| M3 | WE-01/02 未用产品默认配置（夹具默认缩放分级关、无命令控制器） | WE-01 显式 `{ zoomLevels: "default", controller: true }`，并新增对照变体 WE-01b |
| M4 | 缺「删除最后一条世界线 → 空态」 | 新增 WE-08，并写明「均无事件」前提的原因 |
| M5 | 顶层兜底接线无证据 | 新增 WIRE-01 静态断言，并注明真机仍需人工验证 |
| M6 | CT-01 未证明边界在暂存层外 | 为 A 也预置批次，断言 A 的暂存栏在兜底时不可见；新增 CT-02 断言重试后批次仍在 |
| M7 | 正常路径「不新增 DOM 包裹」未测 | CT-01 断言 `[role=tabpanel]` 恰有一个元素子节点 |
| M8 | F2 三句承诺零覆盖（不写库、保留 root、`worldline.search` enabled） | WE-01 补 `posts.length === 0`、`[data-worldline-root]` 存在、`enabled("worldline.search") === false`；WE-03 补创建后 `enabled === true` |
| M9 | 断言过弱 | WE-05 改为单位正则；EB-04 改为 `document.body.innerText`；EB-02 补实例标识变化与兄弟不变；EB-05 补两句文案；WE-03 补对话框关闭、可交互与 `arrayContaining/objectContaining` |
| M10 | 错误口径与白名单可执行性 | §0 改为三分口径，固定构建，标记唯一，新夹具不放行 `Failed to load resource` |

## 建议改进项与本版处理

1. WE-02 标注为对抗性 / 旧数据健壮性（服务端 `validatePlanning` 会拒绝悬挂引用） —— 采纳。
2. 沿用既有定位式（`summary[aria-label="更多操作"]`、`getByRole("combobox")`） —— 采纳。
3. WE-06 写明可能需要 `revealTimelineCard` —— 采纳。
4. WE-01 的标题断言由夹具强制，保留但不作为独立覆盖 —— 采纳（§0 说明）。
5. 补「口径 / 被取代 / 真机前置」小节 —— 采纳。
6. `DC-01` 与 `docs/599` 的 DC 系列冲突 —— 改为 `CAL-01`。
7. `[data-worldline-panel]` 断言同时用角色与 `[data-worldline-root]` 存在性 —— 采纳。

## 审核方核查范围

读过的文件：`docs/638`、`docs/639-plan.md`、`docs/639-plan-review.md`、`docs/639-test-cases.md`（送审版）、`docs/641-*-test-cases.md` 与其审核、`docs/implementation-boundaries.md`、`AGENTS.md`、`PlanningWorkspace.tsx`、`WorldlineHeader.tsx`、`WorldlineToolbar.tsx`、`ContentTabs.tsx`、`StagedSaveSurface.tsx`、`stores/staged-changes.ts`、`lib/staged-save.ts`、`lib/planning/domain.ts`、`lib/planning/timeline.ts`、`lib/services/planning.ts`、`components/ui/tooltip.tsx`、`lib/desktop/content-drawer-context.tsx`、`app/providers.tsx`、`tsconfig.json`、`package.json`、`tests/helpers/worldline-browser-fixture.ts`、`tests/helpers/content-tabs-fixture.ts`、`tests/browser/planning-worldline-workspace.test.ts`、`tests/unit/planning-card-order-perf.test.ts`、React 生产/开发构建源码。

执行的实测（临时脚本经 stdin 运行，未写任何仓库文件）：单测 `planning-card-order-perf` 5/5；Playwright 探针（console 文本、disabled 点击）；React 边界探针（生产/开发）；esbuild 打包探针（两种别名方案）；真实 `ContentTabs` + `StagedSaveSurface` 挂载探针。

未验证：`npm test` 全量、`tests/browser/planning-worldline-*` 既有套件、真实 Electron 验证；`PanelErrorBoundary` / `RootErrorBoundary` 当时尚未实现。
