# 左上角左边界对齐与图标规格统一 · 实现独立 code review（646）

- 审核者：独立子代理（verifier），只读，未修改任何项目文件
- 审核范围：方案 v2、用例 v2、两份评审、`desktop.css`、`WindowControls.tsx`、`SidebarTree.tsx`、`traffic-light-position.ts`、`index.ts`、新增与既有测试、4 个验证脚本
- 结论：**通过但需修订（2 项阻塞）** → 已逐条处置

## 审核实测

新单测 3/3、新浏览器用例 39/39、`caption-alignment` 7/7、`tsc --noEmit` 退出码 0；既有 `sidebar-navigation` 21/22（SN-01 见既有失败清单）。CSS 8 条规则、Logo 24px、图标 16px / 线宽 2、「新建对话」、树区 `px-[10px] pt-[2px] pb-[12px]` 与批准配置一致；4 个 `setZoomFactor` 调用点均已同步 `applyWindowButtonPosition`，平台与销毁保护正确，无越界业务改动。

## 阻塞项与处置

| # | 审核意见 | 处置 |
| --- | --- | --- |
| 1 | `scripts/verify-sidebar-navigation.mjs:176` 仍断言图标 18px，Windows 真机 HA-21 必失败 | 已改为 16px |
| 2 | HA-17 的构造项与调用点无可区分测试：`createWindow` 未在 darwin 分支传 `trafficLightPosition`；`main-function.ts` 与 M71 用例把 `applyWindowButtonPosition` 注入为空函数，漏调无法被发现 | 已在 darwin 分支补构造项 `trafficLightPosition`；新增 `tests/unit/sidebar-header-main-wiring.test.ts`（断言每个 `setZoomFactor` 调用点都紧跟 `applyWindowButtonPosition`，且构造项仅在 darwin 分支传入）；M71 用例补 `trafficLightPosition` 注入 |

## 非阻塞建议与处置

| # | 建议 | 处置 |
| --- | --- | --- |
| 1 | HA-11 的 `headingLeft` / `rowLeft` 条件断言会静默跳过 | 改为必须存在 depth 0 行（作品视图无 `.nav-group-heading`，该选择器仍作为可选补充） |
| 2 | 3 个验证脚本的注释/证据文案仍写「新对话」 | 已同步为「新建对话」 |
| 3 | `docs/requirements-traceability.json` 旧 v8 条目 `conversationEntry.label` 仍为「新对话」 | 按方案 §7.5 在验收阶段同步（旧批准记录不改写） |

## 审核判定为与本次改动无关的既有失败

- `tests/browser/sidebar-navigation.test.ts` SN-01 依赖不存在的「创建作品」按钮（改动前侧栏即只有 1 个 `.create-action`）。
- `tests/unit/root-maintenance-main-review.test.ts` M71-10 `createLoadRecovery is not defined`（`index.ts` 既有加载恢复接线，测试注入缺失）。
- 配置/维护单测 11 项 `Promise.withResolvers is not a function`（本机 Node v20.20.2 缺该 API）。
- 旧脚本 `actions.length === 2` 已在本次改为 1，与当前 DOM 一致。

## 复审结论

2 项阻塞与 3 项非阻塞建议均已处置并复跑通过。**本记录不代表真实目标系统验收已完成。**
