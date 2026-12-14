# 测试用例：世界线空数据崩溃与界面整体不可用

> 2026-12-14（docs/643）：本文的 WE-01 / WE-01b / WE-02 / WE-03 / WE-04 / WE-08 已改名为 ES-01 / ES-03 / ES-04 / ES-05 / ES-02 / ES-06，断言同步为批准设计后的空态；WE-05 / WE-06 / WE-07 保留。

依据：`docs/639-worldline-empty-freeze-plan.md`（已按 `docs/639-worldline-empty-freeze-plan-review.md` 修订）。独立审核：`docs/639-worldline-empty-freeze-test-cases-review.md`（有条件通过，M1–M10 已在本版落实）。

## 0 口径

- **无页面错误**（三分口径）：
  1. `pageerror` 必须为空；
  2. `console.error` 必须为空，**唯一豁免**是含固定标记 `PANEL_FIXTURE_THROW` 的条目（React 19 对被边界捕获的渲染期异常只产生一条含异常 message 的 `console.error`，不产生 `pageerror`，生产与开发构建均已实测）；
  3. 用例若声明「预期抛错」，该标记必须出现且只出现于预期位置。
- **构建固定**：夹具统一 `define: { "process.env.NODE_ENV": '"production"' }`，避免 React 日志路径随构建模式变化。
- **不放行宽口径**：新夹具不豁免 `Failed to load resource`，所有路由返回确定 JSON。
- 「可见」= Playwright `toBeVisible()`；「可交互」= 点击后产生可观察副作用。
- 本轮没有「被取代 / 改写」的既有用例；既有 `tests/browser` 中没有零世界线挂载，也没有旧空态文案断言。
- 真机验证的前置与证据路径见 `docs/639-worldline-empty-freeze-plan.md` 第四节；自动化用例不覆盖真机。

## 一、世界线空态（`tests/browser/planning-worldline-empty.test.ts`）

沿用 `tests/helpers/worldline-browser-fixture.ts`（真实 `WorldlinePanel` + 真实 `PlanningWorkspace` + 页面内 fetch 替身，POST 走真实 `applyPlanningOperations`）。为满足 M8，夹具**增量**暴露 `globalThis.desktopCommandTargets`（来自 `src/lib/desktop/command-runtime.ts`），不改变既有行为。

定位式沿用既有写法：「当前世界线」用 `getByRole("combobox")`；「更多操作」是 `<summary aria-label>`，用 `locator('summary[aria-label="更多操作"]')`。

| 编号 | 场景 | 步骤 | 断言 | 覆盖 |
| --- | --- | --- | --- | --- |
| WE-01 | 零世界线（**产品默认配置**） | 挂载 `worlds: []`，夹具选项 `{ zoomLevels: "default", controller: true }` | 无页面错误；空态区可见：标题「还没有世界线」、说明「先建立一条独立世界线，记录客观发生的历史。」、按钮「＋ 创建第一条世界线」可用；`role=toolbar`「世界线工具栏」数量 0；`[data-worldline-panel]` 数量 0；`[data-worldline-root]` 存在；挂载后 `posts.length === 0`，点开对话框后仍为 0（空态不写库）；`desktopCommandTargets.enabled("worldline.search", 空态内元素) === false` | F2 |
| WE-01b | 零世界线（对照配置） | 同一数据，夹具选项 `{ zoomLevels: false }`、不挂命令控制器 | 无页面错误；同一空态可见；工具栏与视图容器不渲染 | F2（`docs/638` 的另两种复现配置） |
| WE-02 | 零世界线 + 孤儿事件（**对抗性 / 旧数据健壮性**） | `worlds: []`，`events` 含 `line` 指向不存在世界线的事件 | 无页面错误；仍显示同一空态；不渲染工具栏与视图容器 | F2 |
| WE-03 | 创建第一条世界线 | 在 WE-01 配置下点「＋ 创建第一条世界线」→ 对话框 `role=dialog`「世界线设置」→ 名称填「主世界线」→ 点「确认」 | 请求体 `operations` 满足 `arrayContaining([objectContaining({ kind: "put", collection: "worlds" })])`；对话框关闭；空态消失、工具栏出现；「当前世界线」下拉值为新世界线 id、选项文案为「主世界线」；`planningState().data.worlds.length === 1`；`desktopCommandTargets.enabled("worldline.search", 工具栏内元素) === true`；搜索框可见且可输入（面板可交互）；无页面错误 | F2 |
| WE-04 | 只读作品零世界线 | `readonly: true` + `worlds: []` | 无页面错误；空态可见；创建按钮 `toBeDisabled()`；`click({ force: true })` 后 `getByRole("dialog").count() === 0`；`posts.length === 0`；只读说明文案可见 | F2 |
| WE-05 | 回归：一条世界线零事件 | `worlds: [A]`、`events: []` | 无页面错误；工具栏渲染；`[data-zoom-value]` 文本匹配 `/^\d+\s*(小时|年)$/`；不显示空态 | F1/F2 不回归 |
| WE-06 | 回归：一条世界线两条事件 | `worlds: [A]`、两条 `exact` 事件 | 无页面错误；工具栏与时间线渲染；两条事件卡片可见（必要时用夹具 `revealTimelineCard` 滚动到可视区）；不显示空态 | 不回归 |
| WE-07 | 回归：删除当前选中的世界线后回落 | `worlds: [A, B]`（**均无事件**：服务端 `validatePlanning` 会拒绝悬挂引用）→「当前世界线」选 B →「更多操作」→「世界线设置」→「删除（有引用时先解除，可撤销）」 | 无页面错误；对话框关闭；工具栏仍在；「当前世界线」值回落到 A 的 id；`planningState().data.worlds.length === 1` | 派生回落不回归 |
| WE-08 | 删除最后一条世界线 → 空态 | `worlds: [A]`（无事件）→「更多操作」→「世界线设置」→「删除（有引用时先解除，可撤销）」 | 无页面错误；空态出现；工具栏与视图容器消失；`posts` 中有一条 `{ kind: "delete", collection: "worlds" }`；`planningState().data.worlds.length === 0` | F2（运行中变空） |

## 二、默认日历常量（`tests/unit/planning-default-calendar.test.ts`）

| 编号 | 场景 | 断言 | 覆盖 |
| --- | --- | --- | --- |
| CAL-01 | `DEFAULT_CALENDAR` 与 schema 默认值一致且可用 | `DEFAULT_CALENDAR` 与 `worldlineSchema.parse({ id, name }).calendar` 深度相等；`timeUnit(DEFAULT_CALENDAR)` 返回「小时」且不抛错；`axisPrecision(240, DEFAULT_CALENDAR)` 不抛错 | F1 |

说明：F1 为防御性加固，零世界线下 `:2459` 在 F2 落地后不可达，**WE-01 不能证明 F1**；F1 由 CAL-01、typecheck 与代码审查覆盖。编号用 `CAL-` 以避免与 `docs/599` 的 DC 系列冲突。

## 三、错误边界（`tests/browser/panel-error-boundary.test.ts`）

自建小型 bundle：真实 `PanelErrorBoundary` / `RootErrorBoundary` + 真实 `useTabsStore` + 注入抛错的子组件（抛错信息带标记 `PANEL_FIXTURE_THROW` 与内容标记「作品内容不应出现」）。

| 编号 | 场景 | 步骤 | 断言 | 覆盖 |
| --- | --- | --- | --- | --- |
| EB-01 | 面板抛错只影响该面板 | 子组件渲染期抛错；页面另有兄弟按钮与兄弟面板 | 兜底（`role=alert`）可见；兄弟按钮可点击且计数递增；兄弟面板实例标识不变；`pageerror` 为空；标记只出现一次 | F3 |
| EB-02 | 重试 | 解除故障后点「重试」 | 兜底消失；面板内容重新出现；该面板实例标识**发生变化**（确实重挂载）；兄弟面板实例标识不变 | F3 |
| EB-03 | 关闭标签页 | tabs store 中已打开该 tab；点「关闭标签页」 | 该 tab 从 `useTabsStore.getState().tabs` 移除 | F3 |
| EB-04 | 兜底不泄露错误信息 | 抛错信息含「作品内容不应出现」 | `document.body.innerText` **不包含**该文案；兜底包含固定文案「这个面板显示时出现异常」 | F3 |
| EB-05 | 顶层兜底 | `RootErrorBoundary` 注入 `onReload` 计数器；子组件抛错 | 兜底可见；标题「界面出现异常」；说明含「重新载入会丢弃尚未保存的草稿」与「若反复出现，请关闭后重新打开应用。」；按钮「重新载入」；点击后 `onReload` 被调用一次 | F4 |

## 四、真实 ContentTabs 集成（`tests/browser/content-tabs-panel-boundary.test.ts`）

新增夹具 `tests/helpers/panel-boundary-fixture.ts`，规格：

- 真实 `ContentTabs`、**真实 `StagedSaveSurface`**、真实 `PanelErrorBoundary`（由 `ContentTabs` 引入）、真实 tabs / staged / desktop store；
- esbuild **模块级别名**：`@/components/content/registry` → 抛错面板替身（导出 `renderTabContent`，按 `window.boundaryFixture.throwTabs` 抛错，抛错信息带 `PANEL_FIXTURE_THROW`；同时导出实例计数与 `data-instance`）；`@/components/content/StoryWorkflowPanel` → 空组件（与 `content-tabs-fixture.ts` 一致，避免把 monaco 拉进包体）；
- `outfile`、`define: { "process.env.NODE_ENV": '"production"' }`、CSS/字体 loader、`QueryClient({ retry: false, staleTime: Infinity })`、预置 `['novels']` 查询；
- 页面内 API：`mount`、`throwTab(id, on)`、`seedStaged(tabId)`（`useStagedChangesStore.record`）、`state()`、`activate(id)`、`close(id)`。

| 编号 | 场景 | 步骤 | 断言 | 覆盖 |
| --- | --- | --- | --- | --- |
| CT-01 | 某面板抛错时工作台其余部分可用，且边界在暂存层外 | 打开 A（抛错）与 B（正常）；为 **A 与 B 各预置一条暂存批次**；A 为当前 | A 的面板区显示兜底；A 的 `[data-testid="staged-edit-button"]` **不可见**（兜底整体替换了暂存层，证明边界在暂存层外）；切到 B 后 B 内容可见且可交互；B 的暂存栏可见；B 的 `data-instance` 不变；`[role=tabpanel]` 恰有一个元素子节点（`StagedSaveSurface` 根 `div.flex.h-full.flex-col`，证明正常路径无额外 DOM 包裹）；点 A 兜底「关闭标签页」后 A 从标签条移除、B 仍在且可交互；`pageerror` 为空，console error 仅白名单标记 | F3 接线 |
| CT-02 | 重试后暂存批次仍在 | A 抛错 → 解除故障 → 点「重试」 | A 面板恢复；A 的暂存栏重新出现（批次在 store 中未丢）；B 实例标识不变 | F3 |

## 五、顶层兜底接线（`tests/unit/root-error-boundary-wiring.test.ts`）

| 编号 | 场景 | 断言 | 覆盖 |
| --- | --- | --- | --- |
| WIRE-01 | `src/app/layout.tsx` 真的用 `RootErrorBoundary` 包住 `Providers` | 读文件断言：`RootErrorBoundary` 的开标签出现在 `Providers` 之前、闭标签在其后（静态接线断言） | F4 落点 |

说明：WIRE-01 只证明接线，**真机上「未被接住的异常显示顶层兜底」仍需人工验证**（见方案第四节）。

## 六、回归

```bash
# 本机 node 不在 PATH 时先：export PATH="$HOME/.nvm/versions/node/v24.18.0/bin:$PATH"
npm test                                   # unit + integration
npm run typecheck
node --import tsx --test tests/browser/planning-worldline-*.test.ts
node --import tsx --test tests/browser/planning-worldline-empty.test.ts tests/browser/panel-error-boundary.test.ts tests/browser/content-tabs-panel-boundary.test.ts tests/unit/planning-default-calendar.test.ts tests/unit/root-error-boundary-wiring.test.ts
node --import tsx --test tests/browser/content-tabs*.test.ts
```

## 七、不在本次用例范围

- 关闭链路（渲染端不应答时的有界关闭、锁释放）——本轮不修，无用例。
- 时间锚点成环的显式修复——本轮不修；仅由 EB-01 / CT-01 证明「同类渲染异常不再拖垮整个界面」。
- 真实 Electron 与真实作品验证——见方案第四节，不属于自动化用例。
