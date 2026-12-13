# 世界线面板在空规划数据下崩溃：问题分析与根因

日期：2026-12-12（Asia/Shanghai）。范围仅本独立桌面仓库。

## 一、现象与影响

用户报告：在作品「未命名作品 6」下点击左侧导航的「世界线」，整个应用界面崩溃，无法恢复，也无法正常关闭。

实测事实：

- Electron 主进程与渲染进程都存活，系统诊断报告里没有当日的 Electron 崩溃记录（最近一次在 12-09）。因此**不是进程崩溃**。
- 复现时页面没有卡在计算上：渲染计数在 1.2s 与 3.7s 两个采样点完全持平，不存在无限渲染或布局循环。真实发生的是**渲染期未捕获异常 → 整棵 React 树被卸载 → 界面空白且不可交互**。

影响范围：

- 触发条件是「规划文档里没有任何世界线」。新建作品必然如此：`src/lib/services/novel-create.ts:42` 写入 `emptyPlanning()`，`src/lib/planning/domain.ts:211-222` 的 `worlds` 默认为空数组。因此**每一个新建作品**在创建出第一条世界线之前，打开世界线都会崩溃。
- 已有世界线的作品不受影响；叙事线与大纲投影不受影响（两者均已实测）。

## 二、复现与证据

### 1. 真实数据（只读、隔离副本）

把该作品的库目录复制到隔离目录后只读打开，仅输出结构计数，不输出任何作品内容：

| 项 | 值 |
| --- | --- |
| PlanningDocument 行数 | 1（version 1） |
| worlds / lines / events / periods / cards / volumes / chapters / connections | 全部为 0 |
| `planningSchema.parse(data)` | 通过 |

结论：数据本身合法且完整，**不是脏数据**，问题出在「零世界线」这条代码路径。

### 2. 真实组件复现

使用仓库自带的浏览器夹具 `tests/helpers/worldline-browser-fixture.ts`（真实 `WorldlinePanel` + 真实 React/PlanningWorkspace + 页面内 fetch 替身，仅合成数据，不启动 Electron、不触碰真实数据）：

| 场景 | 结果 |
| --- | --- |
| 空规划文档 · 产品默认（缩放分级开）· 有命令控制器 | 抛错；面板标题不出现；容器子节点数为 0，页面文本为空 |
| 空规划文档 · 缩放分级关 | 同样抛错 |
| 空规划文档 · 无命令控制器 | 同样抛错 |
| 一条世界线、零事件 | 正常渲染 |
| 一条世界线、两条事件 | 正常渲染 |
| 叙事线 / 大纲投影 · 空规划文档 | 正常渲染 |

调用栈：

```
TypeError: Cannot read properties of undefined (reading 'kind')
    at timeUnit
    at render            (ViewportValue 的 render 回调)
    at ViewportValue
    at renderWithHooks / updateFunctionComponent / beginWork ...
```

## 三、根因

### 1. 直接原因（已证实）

`src/components/content/planning/PlanningWorkspace.tsx:2453`（世界线顶部工具栏的缩放标签）把「当前世界线的日历」直接传给 `timeUnit`：

- `:276` 的 `activeWorld = data.worlds.find(...) || data.worlds[0]` 在零世界线时为 `undefined`；
- `data.worlds[0]?.calendar` 同样为 `undefined`；
- `src/lib/planning/timeline.ts:51-53` 的 `timeUnit(calendar)` 直接读 `calendar.kind` → TypeError；
- 抛出位置在 `ViewportValue` 的 render 内，属于**渲染期异常**。

该表达式只在 `mode === "world"` 分支渲染（`:3709-3711`），这解释了为什么只有世界线崩溃。

### 2. 放大原因（已证实）

`src/` 全仓没有 `ErrorBoundary` / `componentDidCatch`，`src/app/` 也没有 `error.tsx` / `global-error.tsx`。React 19 遇到渲染期未捕获异常会卸载整个 root，于是**坏的不只是世界线面板，而是整个工作台**：没有可点击的元素，无法切换标签页，也无法通过界面恢复。

### 3. 「无法正常关闭」（代码可证实，真实应用待验证）

- 关闭流程要向渲染进程提问且**没有超时**：`desktop/main/renderer-prompts.ts` 的 `ask()` 只能由 `reply()` / `cancelAll()` / abort 解除；`desktop/main/close-coordinator.ts:39`（停止任务确认）与 `:65-73`（关闭失败提示，且是无出口的 `for(;;)`）都走它。
- 同一次关闭只有一个 flight：`close-coordinator.ts:25-26`。⌘Q 只会把 intent 改成 quit 并复用同一个卡住的 Promise，**没有逃生通道**。
- 渲染端已卸载 → 无法应答 → `desktop/main/renderer-close-channel.ts` 的 flush 20 秒超时后进入 `failed()` 分支 → 永久等待。
- 连带后果：`close-coordinator.ts:76` 的 `finally { await this.services.release() }` 永不执行，作品目录锁 `.shakeink-lock` 残留，下次启动要走租约恢复流程。

### 4. 次要缺陷（已复现，后果相同）

两个事件的时间锚点互相指向时，`PlanningWorkspace.tsx:581-583` 的初始适配 effect 调用 `resolveTime`（`src/lib/planning/domain.ts:321-326` 对锚点环抛「时间依赖形成环」）且没有 try/catch → 同样是整棵树被卸载。空作品不会触发，但属于同一类「一处数据异常 → 整个应用不可用」。

## 四、已排除的可能

- **无限渲染 / 布局反馈环**：渲染计数稳定；`EventTimeline.tsx` 的 ResizeObserver 只写常量或高度；`useSyncExternalStore` 的快照对象稳定。
- **空输入下的布局数学死循环**：`fitTimelineWindow`、`fitDenseTimelineWindow`、`medianRootGap`、`zoomLevel`、`zoomPlan`、`timelineTicks`、`timelineStep`、`minimapModel` 逐个做过边界推演，零事件、零宽度、NaN 步长下均安全。
- **事件父子成环**：`eventTree` 有 `seen` 检测；实测父环、缺父都能正常渲染。
- **NaN / Infinity 时间**：`timeSchema.value` 是 `z.number().finite()`，服务端解析直接拒绝 → 路由 400 → 面板显示错误文案与「重试」（`:3696-3704`），不是白屏。
- **内存爆炸**：空作品下不成立。
- **进程崩溃**：系统无当日 Electron 崩溃报告。
- **启动期 `changed metadata` 与 `drafts.json`**：`readMetadata` 的全部调用点读的是 `catalog.json`、作品锁 `owner.json`、`state.json` 等，**不包含** `drafts.json`；两者是不同进程、不同文件，与本次卡死不是同一因果。该错误另有独立影响（每条 SQL 至少两次读 `owner.json`，一次失败会让整条请求后续连锁失败），建议单独立项。

## 五、结论

新建作品的规划文档里没有任何世界线，世界线面板顶部工具栏的缩放标签直接解引用缺失的日历对象抛 TypeError；应用没有任何渲染错误边界，React 卸载了整棵界面树；关闭流程又依赖渲染进程应答且没有超时，于是既恢复不了，也关不掉。
