# 614 · 世界线时间线画布美化 测试用例（第 2 版，含用例审核修订）

依据：`docs/614-worldline-canvas-polish-plan.md`、批准记录 USER-2026-11-29-WORLDLINE-CANVAS-POLISH、设计稿第 5 轮。期望值写死批准的**标准档**数值，不读 token 或实现反推。

层级：U = 单元（`tests/unit/worldline-canvas-polish.test.ts`）；B = 浏览器内存夹具（`tests/browser/planning-worldline-canvas-polish.test.ts`，F60 / F885 / zoomView，1440×1000，非真实目标证明）；S = 静态检查；E = 真实 Electron（隔离根 `worldline-ui-599`，只读）。

**期望字面值**（测试把字面值赋给探针元素，再读 `getComputedStyle` 得到 Chromium 规范化形式后比较）：

| 名称 | 玄墨 | 宣纸 |
|---|---|---|
| S0 标准 | `0 1px 2px rgba(0,0,0,.7), 0 4px 10px -2px rgba(0,0,0,.75), 0 16px 32px -8px rgba(0,0,0,.95)` | `0 1px 2px rgba(96,74,38,.2), 0 4px 8px -2px rgba(96,74,38,.18), 0 14px 28px -8px rgba(96,74,38,.38)` |
| S1 悬停 | `0 2px 4px rgba(0,0,0,.75), 0 8px 16px -4px rgba(0,0,0,.8), 0 26px 48px -10px rgba(0,0,0,1)` | `0 2px 4px rgba(96,74,38,.22), 0 8px 16px -4px rgba(96,74,38,.22), 0 24px 44px -10px rgba(96,74,38,.48)` |
| ST 层叠顶层 | `0 2px 4px rgba(0,0,0,.6)` | `0 1px 3px rgba(96,74,38,.28)` |
| SX 更强（被否决） | `0 2px 3px rgba(0,0,0,.75), 0 6px 14px -2px rgba(0,0,0,.85), 0 24px 46px -8px rgba(0,0,0,1)` | `0 2px 3px rgba(96,74,38,.24), 0 6px 12px -2px rgba(96,74,38,.22), 0 20px 40px -8px rgba(96,74,38,.5)` |
| SH2 `--shadow-2` | `0 8px 24px -8px rgba(0,0,0,.6)` | `0 8px 24px -8px rgba(96,74,38,.14)` |
| MARK 标点 | `rgba(255,248,240,.11)` | `rgba(43,37,27,.14)` |
| GUIDE 延伸线 | `rgba(255,248,240,.13)` | `rgba(43,37,27,.17)` |

## U · 纯函数

| ID | 用例 | 期望 |
|---|---|---|
| WCU-01 | `canvasGrid(120, 100)` | cell 40；originX 100 |
| WCU-02 | stepPx 48 / 70 / 130 / 239 / 600 / 21 | cell 48 / 35 / 43.33 / 39.83 / 40 / 21；stepPx 是 cell 的整数倍（< 1e-9） |
| WCU-03 | stepPx 为 0、负数、NaN、Infinity | cell 40、originX 原样；不抛错，无 NaN |
| WCU-04 | `gridTransform` 随机 200 组（originX ∈ [−5000, 5000]，viewY ∈ [−9000, 9000]，cell ∈ [20, 60]） | x、y ∈ [0, cell)；`−64 + x + cell/2 + n·cell` 中有一个 = originX（< 1e-6）；纵向同理 = viewY |
| WCU-05 | `timelineTickStep` 与 `timelineTicks` 一致 | 普通历（小时/天/月/年）与纪年历多组 (start, span, width)：相邻差都等于 step，首项 = ceil(start/step)·step；现有 `timelineTicks` 单元用例不改仍通过 |
| WCU-06 | `keyTickMarks` 选窗 | 只返回 start ∈ [start, start+span]；恰在窗外 1 单位的不返回，边界上的返回 |
| WCU-07 | 去重，x 依次为：(a) a 0、b 1.5、c 3 → a、c；(b) a 0、hot 1 → a、hot；(c) hot 0、b 1 → hot；(d) a 5、b 5 → a；(e) a 0、b 1.5、hot 3、c 4 → a、hot | 返回 id 序列完全相等 |
| WCU-08 | 二分取窗：5000 条已排序关键事件，窗内 30 条；Proxy 统计下标读取次数 | 读取次数 ≤ 2·⌈log₂5000⌉ + 30 + 4 |

## B · 浏览器

两个主题都跑的用例标 ×2。F60 未特别说明时 `zoomLevels: false`。

### 背景标点

| ID | 用例 | 期望 |
|---|---|---|
| WCB-01 ×2 | 打开时间线 | `[data-canvas-grid]` 存在，DOM 中在 plane 之前，`pointer-events: none`，`will-change: transform`；`background-image` 为 `radial-gradient`，颜色 = MARK；不含 `url(`（无 SVG 十字） |
| WCB-02 | 首屏、中键平移 (−87, −59)、滚轮缩放 1 步、再 3 步 | **像素测量**：在一行标点的 y 上截 1px 高的 lane 截图（sharp），取亮度峰值得到标点列 x；每条 `[data-tick-guide]` 中心 x 与最近峰值差 ≤ 1px；相邻峰值间距 = cell，cell = stepPx / max(1, round(stepPx/40))（stepPx 由相邻延伸线测得，±0.5px）；标点行 y = lane.top + view.y + m·cell（view.y 读 plane 的 transform，±1px） |
| WCB-02b | `width: 380`（实测 lane 356px，平移 2 步后窗内 1 条刻度；470 时 lane 446px、窗内 2 条，达不到前置条件）；前置断言 lane 宽 ≥ 240、窗内刻度 ≤ 1；键盘平移 3 次 | 每次之后 cell 不变；网格层推出的列序列包含 `toX(ceil(start/step)·step)`（该刻度可在窗外） |
| WCB-03 | 命中测试 | 卡片中心 `elementFromPoint` 为卡片内元素；空白处不是网格层；空白处单击清除选择仍有效 |
| WCB-04 | 家族框不遮标点 | 家族框 `background-image` 每个色标 alpha ≤ 0.1；家族框内一行标点处截图，峰值数 ≥ 1 |

### 刻度延伸线

| ID | 用例 | 期望 |
|---|---|---|
| WCB-05 | 标签与线一一对应 | `[data-tick]` 与 `[data-tick-guide]` 数量相等、值相同；中心 x 差 ≤ 0.5px |
| WCB-06 | 纵向范围与相位 | 可见范围顶 = 标尺下沿（±1px），底 = 时间线底边（±1px）；内层包装 translateY = mod(view.y, 8)（±0.1）；方向键下移 25 次后 view.y 确实变化 2000（读属性断言），范围与相位仍满足 |
| WCB-06b | 线不进标尺 | 层 `overflow: hidden`、`pointer-events: none`；标尺内刻度 x 处 `elementFromPoint` 不是延伸线 |
| WCB-07 ×2 | 样式 | 宽 1px；`repeating-linear-gradient`，颜色 = GUIDE，3px 实 / 5px 空 |
| WCB-08 | 层级：时期条 | 延伸线穿过时期条处 `elementFromPoint` 是时期条（或子元素）；时期条背景 alpha = 1 |
| WCB-09 | 层级：卡片 | 延伸线穿过卡片处 `elementFromPoint` 是卡片 |
| WCB-10 | 平移、缩放后 | 仍满足 WCB-05 |

### 刻度悬停联动

| ID | 用例 | 期望 |
|---|---|---|
| WCB-11 ×2 | 悬停第 3 个刻度标签 | 只有该标签与同值线有 `data-tick-hot`；标签颜色 = 计算 `--foreground`，背景 = foreground 10% 的计算值，且不等于任何事件类型色；线颜色 = foreground 55%，5px 实段；标签 `::after` 背景 = foreground、高 6px |
| WCB-11b ×2 | 未悬停的时间小刻度 | `::after` 高 5px，背景 = muted-foreground 40% |
| WCB-12 | 换标签、移出标尺 | 高亮跟随；移出后无 `data-tick-hot` |
| WCB-12b | 悬停中按方向键把该刻度移出窗口，再悬停另一标签 | 移出的刻度不再高亮；若有高亮，只能是滑到静止指针下的那个标签（Chromium 在布局移动后是否补发 pointerenter 不确定，两种结果都接受），且标签与线一致；再悬停正常高亮 |
| WCB-13 | `{ profiling: true }`，悬停 5 个标签 | 正向对照先通过；期间 `PlanningWorkspace` 0、`EventCard` 0、`Ruler` > 0 |
| WCB-14 | 中键平移、框选、时期拖动期间指针扫过标尺 | 都不产生 `data-tick-hot` |
| WCB-15 | 与事件悬停区分 | 悬停卡片：有 `[data-ruler-hot]`，无 `data-tick-hot`；悬停刻度：无 `[data-ruler-hot]` |
| WCB-16 | 标尺文字 | `[data-ruler]` 的 `innerText` 等于各 `[data-tick]` 文本按序拼接 |

### 关键事件刻度

| ID | 用例 | 期望 |
|---|---|---|
| WCB-17 | 窗内关键事件 | 每个 importance 3、start 在窗内的事件有 `[data-key-tick=<id>]`，或 2px 内有另一条；期望 x 由相邻两个 `[data-tick]` 的值与位置线性插值得出（±1px）；importance 1/2 没有 |
| WCB-17b | zoomView、`zoomLevels: true`，缩放 6 档 | 任一档都没有 importance 2 事件的刻度 |
| WCB-17c | 类型筛选关掉某个关键事件的类型 | 该事件无刻度 |
| WCB-18 | 形状 | 背景 = 事件类型色；宽 2px、高 10px，底边 = 标尺下沿（±1px）；`::before` 5px 圆点 |
| WCB-19 | zoomView（r2 的子事件 r2c1 设为关键）+ `zoomLevels: true`，折叠 r2（先断言 r2c1 有卡片和刻度，折叠后无卡片） | 刻度仍在。注：缩放分级从不把关键事件变成时间点或隐藏（docs/593 `zoomBars`），关键事件没有卡片只出现在折叠的家族里 |
| WCB-20 | 搜索命中部分关键事件的词（实现时从 F60 标题选定并写入用例） | 命中的关键刻度 opacity 1，未命中的 0.25 |
| WCB-21 | 悬停关键事件卡片 | 其刻度高 14px |
| WCB-22 | 不接收指针 | `pointer-events: none` |

### 阴影

| ID | 用例 | 期望 |
|---|---|---|
| WCB-23 ×2 | 收起的时间线卡片 | `box-shadow` = S0；≠ SX；不含 `inset` |
| WCB-24 ×2 | 悬停（`.hot`） | `0 0 0 2px <外圈>`，后接 S1 |
| WCB-24b | 平移进行中指针停在卡片上 | 无 `data-hot`，阴影 = S0 |
| WCB-25 | 选中 | `0 0 0 3px <外圈>`，后接 S0 |
| WCB-25b | 选中且悬停 | `0 0 0 3px <外圈>`，后接 S1 |
| WCB-26 | 展开 | S1 后接 SH2 |
| WCB-26b | 悬停展开卡片 | 以 `0 0 0 2px` 外圈开头 |
| WCB-26c ×2 | 编辑中的时间线卡片 | 与改动前相同：`<事件色 12%> 0 0 0 3px, SH2`（`614-…-evidence/pre-change.json`） |
| WCB-26d | 搜索命中卡片（时间线） | `0 0 0 2px <--event-scheme>`，后接 S0 |
| WCB-27 | 层叠父事件（折叠父事件得到） | 顶层 = ST；`stackWrap::after` = S0 |
| WCB-28 ×2 | 家族框 | = S0；背景色标 alpha ≤ 0.1 |
| WCB-29 ×2 | 事件表格 | 收起：所有阴影层 alpha 0；点击后（选中 + 展开）= SH2（与改动前相同）；`transition` 不含 `box-shadow` |
| WCB-30 | 时间点（zoomView 缩到出现时间点） | `.tpoint` 未悬停时 `box-shadow: none` |
| WCB-31 | 淡化卡片 | opacity 0.3 |
| WCB-32 | 定位闪烁：`getAnimations()` 暂停在 180ms 与 0ms | 180ms：`0 0 0 4px <事件色 45%>` 后接 S0；0ms：透明层后接 S0 |
| WCB-33 | `reducedMotion` | 时间线卡片 `transition` 不含 `box-shadow`；定位闪烁的卡片阴影 = S0 |

### 回归与排除项

| ID | 用例 | 期望 |
|---|---|---|
| WCB-34 | 卡片 ⋯ 菜单、空视图「复位」、缩略图 | 菜单项可点击；复位按钮与缩略图中心 `elementFromPoint` 命中自身 |
| WCB-35 | 事件表格视图 | 没有 `[data-canvas-grid]`、`[data-tick-guides]`、`[data-key-tick]` |
| WCB-36 | 现有用例回归（全量） | 时期拖动/点击（regression:99、timeline:197、infinite:169）、缩略图（minimap 全文件）、复位（infinite、card-zoom）、卡片菜单（card-menu）、ZB-13、WU-72 全部通过 |
| WCB-37 | 时间线计时 | ZB-20（F885 平移/框选帧 p95 < 20ms）与 WU-56c 改动后通过；CP-07 改动前已不通过（长任务 3、3、3、6、4），改动后跑 5 次，中位数 ≤ 3 |
| WCS-01 | 静态：排除项 | `src/` 中没有 `tl-card-shadow-strong`、`frame-solid`、`mark-cross`、`示例事件`、`示例时期`；`globals.css` 相对 HEAD 只新增 token 与注释，`--shadow-1/2/3` 未改 |

## E · 真实 Electron（只读）

运行前后 planning `version` 必须相同。第二个主题通过直接切换 `<html>` 的类名得到，不调用设置接口；运行后 `state.json` 修改时间不变。证据只含属性、数量、几何、计时和截图。

| ID | 用例 | 期望 |
|---|---|---|
| WCE-01 ×2 | 截图 | 圆点、延伸线、关键刻度、阴影可见；无页面错误 |
| WCE-02 | 首屏、平移、缩放 3 档 | 同 WCB-02（像素测量）与 WCB-05 |
| WCE-03 ×2 | 悬停刻度标签 | 同 WCB-11 |
| WCE-04 ×2 | 时期条 | 同 WCB-08；时期条像素（避开线，5 个点）与改动前截图同位置每通道差 ≤ 2 |
| WCE-05 ×2 | 阴影 | 真实卡片与家族框 = S0 |
| WCE-06 | 平移帧 | 60 帧中键平移 3 次，p95 比 `614/base-r2`（17.5–17.6ms）增加 ≤ 3ms |
| WCE-07 | 缩放帧 | 滚轮缩放 20 步，wheel 到下一帧的耗时 p95 比改动前构建基线增加 ≤ 20%，且 < 100ms |
