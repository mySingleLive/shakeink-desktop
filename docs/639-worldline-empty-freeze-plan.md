# 解决方案：世界线空数据崩溃与界面整体不可用

依据：`docs/638-worldline-empty-freeze-research.md`（根因已证实：零世界线时 `PlanningWorkspace` 把不存在的日历传给 `timeUnit`，渲染期抛错；全仓无错误边界，React 卸载整棵界面树）。

**用户已于 2026-12-14 确认范围（ask_user）**，登记于 `docs/implementation-boundaries.md` 的 `USER-2026-12-14-WORLDLINE-EMPTY`：

1. 零世界线时的界面：**方案 B** —— 新增明确的空态引导（「还没有世界线」+ 创建第一条世界线的入口）。
2. 修复范围：**根因 + 错误边界**。不含关闭链路加固（P1-1）与时间锚点成环修复（P1-2）；后者仅被错误边界兜住，不再拖垮整个界面。
3. 验证：可以终止当前运行中的应用实例并重新构建，然后做真实应用验证。

独立审核：`docs/639-worldline-empty-freeze-plan-review.md`（有条件通过，P1-1…P1-7 已在本版落实）。

## 一、目标与验收标准

1. 规划文档里没有任何世界线时，打开世界线面板**不抛错、不卸载整个界面**，显示空态引导与创建入口，界面保持可交互。
2. 任一面板的渲染异常**只影响该标签页**，可以重试或关闭该标签页，工作台其余部分可用。
3. 未被面板边界接住的异常显示顶层兜底与「重新载入」，不再白屏且无法操作。
4. 自动化用例与真实 Electron 验证通过。

不在本次范围：关闭链路加固（`renderer-prompts` / `close-coordinator` / `rpc` 超时与锁释放）、时间锚点成环的显式修复、启动期 `changed metadata` 与 `drafts.json` 高频重写。

## 二、修复项

### F1 安全日历（防御性加固）

独立审核核实：零世界线路径上**唯一**实际可达的崩溃点是 `:2459`；`:3199`、`:3614` 为非空断言但当前不可达，`:624` 已有 `:618` 早返回保护。因此 F2 落地后 WE-01 即可通过，**F1 不由 WE-01 证明**，定位为同类写法的收口与防御性加固，由 typecheck、代码审查与一条常量单测覆盖。

- `src/lib/planning/domain.ts` 导出 `DEFAULT_CALENDAR = calendarSchema.parse({})`，并让 `worldlineSchema` 的 `calendar` 默认值引用它（避免两处默认日历分叉）。
- `PlanningWorkspace` 派生 `activeCalendar = activeWorld?.calendar ?? data.worlds[0]?.calendar ?? DEFAULT_CALENDAR`，替换 `:2459`、`:3199`、`:3614`、`:624` 的日历读取，去掉 `activeWorld!` 非空断言。
- `timeUnit` 等纯函数签名不变（不接受空值），由调用方保证传入有效日历。

### F2 零世界线空态引导（方案 B）

- `renderWorld()`：当 `!worldId`（作品没有任何世界线）时，面板主体**只渲染空态卡**，不渲染工具栏、图例、时间线与事件表：
  - 标题「还没有世界线」；说明沿用现有文案「先建立一条独立世界线，记录客观发生的历史。」；
  - 主按钮「＋ 创建第一条世界线」→ `setDialog({ kind: "world" })`，复用现有世界线设置对话框与保存链路（`submitDialog` 写入 `worlds` 后 `setWorld(id)`，面板随即切到新世界线）；
  - 只读作品按钮禁用并给出说明。
- 空态**不引入任何写库行为**：只调用 `setDialog`，不触发 `save`。
- `WorldlineHeader`（`:3714`）与 `{renderDialog()}`（`:4139`）都在 `renderWorld()` 之外，空态下对话框仍可打开；保留 `worldPanel` 根节点与命令注册。
- `worldline.search` 命令改为 `enabled: () => !!worldSearch.current`，空态下不保留必然 no-op 的注册。
- 有世界线时渲染保持不变。

### F3 面板级错误边界

- 新增 `src/components/layout/PanelErrorBoundary.tsx`（class 组件）：
  - `getDerivedStateFromError` 捕获渲染期异常，兜底为 `role="alert"`：固定文案「这个面板显示时出现异常」+ 说明「其余界面不受影响。重试会重新载入该面板，该面板内未提交的草稿可能丢失。」+「重试」「关闭标签页」。
  - **不显示 `error.message`**（可能含作品内容），不新增日志（React 默认已记录）。
  - 重试：清除错误并以 `key` 强制重挂载子面板（暂存批次在 store 中按 `tab.id` 保存，不受影响）；关闭：`useTabsStore.getState().closeTab(tabId)`。
  - 正常路径**直接返回 children，不新增任何 DOM 包裹**，不破坏既有面板实例与结构断言。
- `src/components/layout/ContentTabs.tsx` 的 `TabPanelHost`：在 `role="tabpanel"` 内以边界包裹 `StagedSaveSurface`（边界在暂存层外，接住两者）。

### F4 顶层兜底边界

- 新增 `src/components/layout/RootErrorBoundary.tsx`；`src/app/layout.tsx` 用它包裹 `<Providers>`。
- 未被接住的异常显示「界面出现异常」+ 说明「重新载入会丢弃尚未保存的草稿；若反复出现，请关闭后重新打开应用。」+「重新载入」。
- 重载函数可注入：`onReload?: () => void`，默认 `window.location.reload()`（供用例断言）。
- 兜底不依赖 Providers 上下文（`ThemeProvider` 直接操作 `documentElement`，被卸载后样式仍可用）。
- 本边界在客户端更近处先接住渲染错误，**不替代** Next 自身的段级错误边界。

## 三、测试用例（草案，单独成文送审）

本节只是草案。正式用例见 `docs/639-worldline-empty-freeze-test-cases.md`，并经独立审核（`docs/639-worldline-empty-freeze-test-cases-review.md`）后才进入实现。

夹具：

- 世界线用例沿用 `tests/helpers/worldline-browser-fixture.ts`（真实 `WorldlinePanel` + 真实 React/PlanningWorkspace + 页面内 fetch 替身）。
- 新增 `tests/helpers/panel-boundary-fixture.ts`：真实 `ContentTabs` + **真实 `StagedSaveSurface`** + 可注入的抛错面板替身（只替换 `renderTabContent`）+ **预期错误白名单**。现有 `content-tabs-fixture.ts` 把 `registry` 与 `StagedSaveSurface` 整体换成空壳，无法验证「边界包住暂存层」，因此不复用。

用例：

- WE-01 零世界线：无页面错误、面板标题出现、空态文案与创建按钮可见、工具栏不渲染；
- WE-02 零世界线但存在引用未知世界线的事件：仍为空态、无错误；
- WE-03 点击创建按钮 → 世界线设置对话框 → 填写名称确认 → 写入 `worlds` → 面板切到工具栏与新世界线；
- WE-04 只读作品零世界线：创建按钮禁用；
- WE-05 回归：一条世界线零事件，工具栏与缩放标签正常；
- WE-06 回归：一条世界线两条事件，正常渲染；
- WE-07 回归：`world` 状态指向不存在的 id 且存在 ≥1 世界线 → 选中回落到 `worlds[0]`、工具栏正常、无错误；
- DC-01 单测：`DEFAULT_CALENDAR` 与 `worldlineSchema` 默认日历一致，且 `timeUnit(DEFAULT_CALENDAR)` 不抛错；
- EB-01 面板抛错 → 兜底出现、兄弟区域仍可交互；
- EB-02 重试 → 故障解除后面板恢复；
- EB-03 关闭标签页 → 该 tab 从 store 移除；
- EB-04 兜底文案不含抛出的 `error.message`；
- EB-05 顶层边界 → 显示「重新载入」，注入的 `onReload` 被调用；
- CT-01 真实 `ContentTabs` 中某面板抛错 → 其余标签页仍可切换、该标签页可关闭、暂存层不卸载其余面板。

回归命令（仓库没有 `test:browser` 脚本，浏览器用例按文件执行）：

```bash
npm test                                   # unit + integration
npm run typecheck
node --import tsx --test tests/browser/planning-worldline-*.test.ts
node --import tsx --test tests/browser/planning-worldline-empty.test.ts tests/browser/panel-error-boundary.test.ts tests/browser/content-tabs-panel-boundary.test.ts
node --import tsx --test tests/browser/content-tabs*.test.ts
```

## 四、真实应用验证

- 前置：终止当前运行中的实例（用 `pgrep -fl 'node_modules/.bin/electron'` 取得 pid，不写死）并 `npm run build`（当前 `dist/`、`out/` 落后于源码）。
- 隔离根验证：用 `SHAKEINK_TEST_ROOT`（macOS 对根路径做 realpath）启动真实 Electron，夹具作品零世界线：打开世界线显示空态、创建第一条世界线成功、全程无页面错误。
- 真实作品验证：在真实应用中对真实作品「未命名作品 6」**只读打开**世界线，确认不再崩溃；不向真实作品写入任何数据。
- 证据：截图与命令输出放 `docs/639-worldline-empty-freeze-evidence/`（可提交），原始日志放 `docs/evidence/`（已 gitignore）；两者都不写入真实作品内容。

## 五、风险

- 空态隐藏工具栏属于界面变更（用户已选方案 B，已登记批准台账）。
- 错误边界「重试」会丢弃面板内未提交的草稿（兜底文案已说明）；暂存批次不受影响。
- 重新构建会重写 `dist/` 与 `out/`；终止实例会打断正在使用该实例的其他会话。
- 错误边界只接渲染期异常；事件处理函数与 effect 中的异常不在其范围。
- 顶层「重新载入」在错误来自持久化状态时可能反复回到同一错误（文案已给出指引）。
