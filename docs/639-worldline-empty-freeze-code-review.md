# 代码审查：世界线空数据崩溃修复

审查对象：`docs/639-worldline-empty-freeze-plan.md` 的实现改动（工作区未提交改动）。审查方：独立子代理（verifier，只读，未修改任何仓库文件）。

## 结论

**有条件通过。** 实现与测试接线经核查未发现功能性缺陷；两项收尾事项（台账/证据、注释错挂）在验收前补齐，另有一项测试归因属环境边界。

## 必须修改项与处理

| 编号 | 问题 | 处理 |
| --- | --- | --- |
| M1 | `docs/requirements-traceability.json` 无 639 条目；`docs/639-worldline-empty-freeze-evidence/` 不存在 | 验收阶段补：台账条目 `worldlineEmptyFreeze639` + 真实 Electron 证据目录。在此之前不对外声称「已通过验收」 |
| M2 | `src/lib/planning/domain.ts` 的 docs/580 注释被新插入的 `DEFAULT_CALENDAR` 隔断 | 已修：`DEFAULT_CALENDAR` 只保留 docs/639 注释，docs/580 注释回到 `EVENT_CATEGORIES` 上方 |

## 已核查且未发现缺陷的要点

- **正确性**：`activeCalendar`（`PlanningWorkspace.tsx:282`）与四处替换（`:628`、`:2465`、`:3211`、`:3626`）在原有可用路径上完全等价——`activeWorld` 已回落 `worlds[0]`，`:628` 另有 `if (!activeWorld) return ""` 早返回。逐条核过其余日历读取点（`:597`、`:610`、`:2031`、`:2503`、`:2746`、`:2884-2893`、`:3353-3396`、`:3465-3476`），均为可选链或已被守卫。
- **无别名问题**（审查方实测）：两次 parse 的 calendar 互不相同、也不同于常量；改写某条世界线的 `calendar.epoch/eras` 不影响常量与另一条世界线。`timeUnit` / `axisPrecision` / `formatTime` 只读日历；`domain.ts:750-754` 用展开合并生成新对象。
- **空态 JSX 配对正确**（`:2406 {worldId && (<>` … `:2545 </>)}`），有世界线时工具栏/图例/时间线/事件表渲染不变（WE-05/06/07 实测）。
- **`worldline.search` 改 `{enabled, run}` 与 `CommandTargets` 兼容**：`command-targets.ts:1` 的 `CommandHandler` 本就支持该形态，`:12` 在 `enabled() === false` 时 `resolve` 返回 null；「恰好一个接受者」语义不受影响。
- **错误边界**：两个 class 边界在 React 19.2.4 下语义正确；`Fragment key` 只在 `attempt` 变化时重挂载，健康路径无额外 DOM（CT-01 的 `children === 1` 断言实测通过）；兜底不渲染 `error.message`（EB-04 以 `body.innerText` 实测）。**额外实测**：React 19 生产构建下 `useEffect` 内抛错会被最近的 class 边界接住（兜底出现、`pageerror` 为空）——时间锚点成环这类 effect 内异常不再拖垮整树。
- **`closeTab` 在边界内调用安全**：`stores/tabs.ts:316-325` 走 `afterSceneLeave`，守卫拒绝时 toast 提示且不关闭。
- **`RootErrorBoundary` 放 `layout.tsx` 安全**：`layout` 为 Server Component、`providers.tsx` 已是 `"use client"`，`output: "export"` 下无运行时 SSR；`ThemeProvider` 卸载不清 `documentElement` 的 class，兜底仍有主题变量。
- **回归风险**：空态只隐藏视图，`worldPanel` 根 div、ResizeObserver、命令注册、`data-worldline-root`、`WorldlineHeader`、`renderDialog()` 均不受影响；`renderTabContent` 全仓只有 `ContentTabs.tsx:30` 一处调用，29 类面板全部落在边界内。
- **测试质量**：新增 9 个 WE、5 个 EB、2 个 CT、2 个单测均为真实组件 + 合成数据，无恒真断言；`panel-boundary-fixture.ts` 只别名被测必须替身的 `registry` 与无关的 `StoryWorkflowPanel`，未 stub 被测对象；`worldline-browser-fixture.ts` 仅增量暴露既有单例。

## 建议改进项与处理

| 编号 | 建议 | 处理 |
| --- | --- | --- |
| S1 | `?? data.worlds[0]?.calendar` 是死代码 | 保留：这是方案 F1 明确的「当前世界线 → 第一条世界线 → 默认日历」防御链，`activeWorld` 的派生若被改动仍有兜底 |
| S2 | WE-01 用 `enabled(...) === false` 无法区分「注册了但拒绝」与「没注册」 | **已采纳**：改用 `desktopCommandTargets.owner("worldline.search", …) === "disabled"`（WE-01）与 `"enabled"`（WE-03） |
| S3 | `worldline-browser-fixture.ts` 仍放行 `Failed to load resource`，与用例文档 §0「新夹具不放行」口径不一致 | 沿用既有夹具的豁免（该夹具被 20+ 既有用例共用）；新夹具 `panel-boundary-fixture.ts` 不放行 |
| S4 | `ContentTabs.tsx:231-233` 的 `StoryActivityBanner` / `StorySources` / `StoryLivePreview` 在面板边界之外 | **未纳入本轮**（超出已批准范围）：记录为后续项 |
| S5 | 重试是纯乐观重挂载，确定性错误会原地回到兜底 | **已采纳**：面板兜底文案补充「若反复出现，请关闭该标签页。」 |
| S6 | 缺「真实 ContentTabs + 真实 PlanningWorkspace 在数据异常下显示面板兜底」的用例 | **未纳入本轮**（锚点成环不在本轮修复范围）：边界对 effect 内异常的兜底由审查方探针实测，记录为后续项 |
| S7 | 一次性扫一遍 `domain.ts` 的 JSDoc 归属 | 已就本轮改动区域核对并修正（M2） |

## 审查方实际执行的核查

| 命令 / 探针 | 结果 |
| --- | --- |
| `git status --porcelain` / `git diff --stat` | 15 个已跟踪文件改动 + 新增 6 个测试/组件文件；审查前后一致 |
| `./node_modules/.bin/tsc --noEmit` | exit 0 |
| 新增单测 2 项 | 2/2 通过 |
| `tests/browser/planning-worldline-empty.test.ts` | 9/9 通过 |
| `tests/browser/panel-error-boundary.test.ts` + `content-tabs-panel-boundary.test.ts` | 7/7 通过 |
| 相关单元子集（command-*/worldline-*/planning-*/desktop-command-controller/monaco-command-controller-review/content-tabs-*/native-command-priority/shortcut-*） | 283/283 通过 |
| 既有浏览器回归（content-tabs、content-tabs-render、planning-worldline-workspace、planning-worldline-header） | 55 例中 1 例失败（WU-40b，120ms 防抖时序）；高并发下出现 |
| 归因对照：`git archive HEAD` → `/tmp` 只读副本跑同一文件 | 31/31 通过（含 WU-40b） |
| 归因对照：工作树同一文件在无并发时单独跑 | 31/31 通过（含 WU-40b） |
| 探针：React 19 生产构建 `useEffect` 抛错 + `PanelErrorBoundary` | 兜底出现、`pageerror` 为空 |
| 探针：`DEFAULT_CALENDAR` 别名/突变 | 互不影响 |

## 未验证 / 环境边界

- 未跑 `next build`（会改写 `out/`、`dist/`，属验收阶段动作）；「根 layout 引入客户端边界在 RSC 构建期通过」由 typecheck + 同模式既有先例支持。
- 未做真实 Electron / 真实作品只读验证（方案第四节，属验收阶段）。
- 未跑全量 `npm test`（审查方在长时间占用 CPU 后主动停止，改为与改动相关的 283 项）；全量结果由主代理另行执行并记录在 `docs/639-worldline-empty-freeze-verification.md`。
- WU-40b 的失败与通过分别落在「高负载并发」与「低负载单跑」两种条件下；仓库文档（`docs/588`、`docs/619`、`requirements-traceability.json`）已把 WU-40b 记为负载相关的基线抖动。审查方判定该失败不由本次改动引入。
