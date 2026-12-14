# 独立审核：世界线空数据崩溃修复方案

审核对象：`docs/639-worldline-empty-freeze-plan.md`（送审版）。审核方：独立子代理（verifier，只读，未修改任何文件，未运行构建/测试/Electron）。

## 结论

**有条件通过。** 技术方向（安全日历 + 空态 + 面板级边界 + 顶层兜底）成立，根因定位与 `docs/638` 一致，F2/F3/F4 的落点经源码核对均可行。P1-1…P1-7 落实前不得进入实现。

## 必须修改项与本版处理

| 编号 | 问题 | 本版处理 |
| --- | --- | --- |
| P1-1 | 现有 `content-tabs-fixture.ts` 把 `registry` 与 `StagedSaveSurface` 整体换成空壳，无法验证「边界包住暂存层」；`worldline-browser-fixture.ts` 把 console error 也算失败，故意抛错的用例必然失败 | 新增 `tests/helpers/panel-boundary-fixture.ts`（真实 `ContentTabs` + 真实 `StagedSaveSurface` + 抛错面板替身 + 预期错误白名单）；边界正常路径不新增 DOM |
| P1-2 | EB-05「重新载入」用 `location.reload()` 无法断言 | `RootErrorBoundary` 的 `onReload` 可注入，默认 `location.reload()` |
| P1-3 | `npm test` 不含浏览器用例，方案未给可执行命令 | §三 给出逐条命令，覆盖 `planning-worldline-*`、新增三文件与 `content-tabs*` |
| P1-4 | 本轮用户批准未登记进 `docs/implementation-boundaries.md` | 新增 `USER-2026-12-14-WORLDLINE-EMPTY` 块 |
| P1-5 | 缺少「世界线存在但当前选中失效」回归用例 | 新增 WE-07 |
| P1-6 | §三 压成用例清单，跳过用例独立审核 | §三 明确为草案，正式用例单独成文并送审 |
| P1-7 | F1 与 F2 重叠，WE-01 不能证明 F1 | F1 重新定位为防御性加固，注明覆盖方式（typecheck + 代码审查 + DC-01 常量单测） |

## 建议改进项与本版处理

1. `worldline.search` 改为 `enabled: () => !!worldSearch.current` —— 采纳。
2. `DEFAULT_CALENDAR` 导出并让 `worldlineSchema` 默认值引用它 —— 采纳。
3. 重试文案改为「该面板内未提交的草稿可能丢失」（暂存批次在 store 中不丢） —— 采纳。
4. 确认空态不引入「进入面板即写库」 —— 已确认：空态只 `setDialog`，不调用 `save`。
5. 顶层兜底文案补充「反复出现」的指引 —— 采纳。
6. 证据放可提交的 `docs/639-worldline-empty-freeze-evidence/`，原始日志放 gitignore 目录 —— 采纳。
7. 不写死 pid，改为按描述符查找 —— 采纳。
8. `PanelErrorBoundary` 与 `RootErrorBoundary` 分文件 —— 采纳。
9. 说明与 Next 段级错误边界的关系 —— 采纳。

## 审核方核查范围

读过的文件：`docs/638`、`docs/639`（送审版）、`PlanningWorkspace.tsx`（重点 `:144`、`:250-340`、`:430-520`、`:537-600`、`:664-723`、`:2017-2045`、`:2280-2515`、`:2640-2709`、`:2846-2886`、`:3060-3104`、`:3180-3207`、`:3298-3400`、`:3596-3619`、`:3700-3760`、`:3830-3889`）、`ContentTabs.tsx`、`StagedSaveSurface.tsx`、`stores/tabs.ts`、`stores/scene-ui.ts`、`lib/desktop/command-scope.ts`、`DesktopCommandController.tsx`、`app/layout.tsx`、`app/providers.tsx`、`next.config.mjs`、`package.json`、`lib/planning/domain.ts`、`lib/planning/timeline.ts`、`lib/planning/worldline-layout.ts`、`WorldlineHeader.tsx`、`WorldlineToolbar.tsx`、`worldline.module.css`、`tests/helpers/worldline-browser-fixture.ts`、`tests/helpers/content-tabs-fixture.ts`、`tests/browser/content-tabs-render.test.ts`、`AGENTS.md`、`docs/implementation-boundaries.md`。

执行的检索：`ErrorBoundary|componentDidCatch|getDerivedStateFromError|global-error`（`src/` 零命中）、`activeWorld`、`\.calendar`、`worldPanel|worldline\.search|data-command-scope`、`renderDialog\(\)`、`registerSceneLeaveGuard`、`worlds:\s*\[\s*\]`、`git check-ignore -v docs/evidence/x.log`。

核查结论摘要：

- 零世界线路径上唯一实际崩溃点是 `:2459`；`:3199`、`:3614` 当前不可达；未发现「世界线存在但选中失效」的解引用崩溃（`:276` 已回落）。
- `WorldlineHeader`（`:3714`）与 `{renderDialog()}`（`:4139`）在 `renderWorld()` 之外，空态早返回不影响对话框；`submitDialog` 成功后 `setWorld(id)`（`:3094`）；表单只需填「名称」（`:3302` required）。
- 边界必须放在 `role="tabpanel"` 内（`hidden={!active}`）；`closeTab` 的 `afterSceneLeave` 只对注册了场景守卫的 tab 延迟，世界线面板无守卫。
- `layout.tsx` 为 Server Component、`providers.tsx` 为 `"use client"`、`output: "export"`，客户端 class 边界包裹 `<Providers>` 在静态导出下安全。
