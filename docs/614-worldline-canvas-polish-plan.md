# 614 · 世界线时间线画布美化 技术方案

来源：`docs/614-worldline-canvas-polish-research.md`、`design/worldline-canvas-polish/index.html`（第 5 轮）、批准记录 `docs/implementation-boundaries.md`（USER-2026-11-29-WORLDLINE-CANVAS-POLISH）。

批准配置：背景标点开、**圆点**、家族框不遮标点；事件刻度开、**仅关键**；卡片阴影开、**标准档**；刻度延伸线开。设计稿里的审核开关、十字标点、「关键+重要」、「更强」、「家族框遮住标点」、示例数据都不进入产品。

## 1. 范围

| 文件 | 改动 |
|---|---|
| `src/lib/planning/timeline-canvas.ts`（新） | 纯函数：`canvasGrid`（标点格距与偏移）、`keyTickMarks`（标尺上的关键事件刻度）。 |
| `src/components/content/planning/worldline/EventTimeline.tsx` | `Ruler` 同时渲染标尺与刻度延伸线层，并持有悬停刻度状态；画布内加标点层；传入关键事件刻度。 |
| `src/components/content/planning/worldline/worldline.module.css` | 标点层、延伸线层、刻度悬停、事件刻度、时期条不透明、卡片与家族框阴影。 |
| `src/app/globals.css` | 新 token：`--canvas-mark`、`--tick-guide`、`--tl-card-shadow`、`--tl-card-shadow-hover`、`--tl-stack-top-shadow`，宣纸（`:root, .paper`）与玄墨（`.ink`）各一份。 |

布局算法（`worldline-layout.ts` 的 `timelineStep`、`zoomPlan`）、卡片尺寸、命中测试、事件表格、时间点（`EventPoint`）都不改。

## 2. 纯函数（`timeline-canvas.ts`）

```ts
export const GRID_TARGET = 40, GRID_INSET = 64;
/** 标点格（审核 P2-4：不依赖可见刻度数）：stepPx = step × scale 是相邻刻度的像素间距，等分成
 * k = max(1, round(stepPx / 40)) 格，cell = stepPx / k（正方形）；originX = toX(ceil(start / step) · step)，
 * 即使该刻度在窗口外也存在，所以窗内 0 或 1 条刻度时网格仍对齐、不跳变。cell 上限 GRID_INSET。 */
export function canvasGrid(stepPx: number, originX: number): { cell: number; originX: number };
/** 网格层（inset: -GRID_INSET px）的 translate，使标点中心落在 originX + n·cell 和 viewY + m·cell 上。 */
export function gridTransform(g: { cell: number; originX: number }, viewY: number): { x: number; y: number };
/** 关键事件（importance 3、start 非空）在窗内的刻度。输入按 start 排序（每棵树算一次），二分取窗，按像素去重：
 * 与上一条已画刻度相距 < 2px 的省略；悬停事件的刻度总是保留。 */
export function keyTickMarks(sorted: readonly { id: string; start: number }[], start: number, span: number, toX: (t: number) => number, hot: string | null): { id: string; x: number }[];
```

- `timeline.ts` 拆出 `timelineTickStep(start, span, calendar, width): number`（纪年历与普通历两支同现有逻辑），`timelineTicks` 改为调用它，输出不变（现有单元用例覆盖）。
- `gridTransform`：`x = mod(originX − cell/2 + GRID_INSET, cell)`，`y = mod(viewY − cell/2 + GRID_INSET, cell)`。图案每格中央一个圆点（`radial-gradient(circle, var(--canvas-mark) 1.2px, transparent 1.6px)`，`background-size: cell cell`）。
- 实际范围（审核 P3，用例审核 P2 更正）：width ≥ 240px 时 stepPx 约 120–600px，cell 约 33–47px。按公式任何 stepPx 的 cell 都 ≤ 60（stepPx < 60 时 k = 1，cell = stepPx），所以 GRID_INSET 64 总够用，不需要封顶。stepPx 很小（窄于 120px 的画布）时 cell 也小，接受。

## 3. 组件改动（`EventTimeline.tsx`）

### 3.1 标点层

`.lane` 的第一个子元素 `<div data-canvas-grid className={s.canvasGrid} style={{ "--cell": `${cell}px`, transform: `translate(${x}px, ${y}px)` }} aria-hidden />`。在 plane 之前，没有 z-index，所以画在家族框和卡片之下；`pointer-events: none`，不影响命中测试与 `elementFromPoint`。格距和偏移由 `timelineTickStep` × scale 与 `view.y` 算出；层加 `will-change: transform`，平移帧只改 transform（合成层），缩放改 `--cell`。

### 3.2 刻度延伸线与悬停

`Ruler` 改为返回 fragment：标尺 `div[data-ruler]` 与延伸线层 `div[data-tick-guides]`（`.timeline` 的直接子元素，`top: 26px; bottom: 0; z-index: 0; overflow: hidden; pointer-events: none`，审核 P2-3：不裁切时线条会伸进标尺 8px）。`.periodsRow` 与 `.lane` 设 `position: relative; z-index: 1`，所以线条从时期条和画布下方透出；时期条底色改为不透明（`color-mix(in srgb, var(--pc) 22%, var(--workspace-content-bg, var(--background)))`，与面板底色相同，观感不变），线条在时期条处被遮住。

- 每条刻度：标签 `span[data-tick=<t>]` 与线 `i[data-tick-guide=<t>]`，x 相同。线为 1px、`margin-left: -0.5px`（中心在 x 上），`repeating-linear-gradient(180deg, var(--tick-guide) 0 3px, transparent 3px 8px)`。所有线放在一个内层包装里，包装 `top: -8px; bottom: 0` 并 `transform: translateY(mod(view.y, 8))`，虚线随纵向平移移动。
- 悬停：`Ruler` 内部 `useState<number | null>`，标签 `onPointerEnter / onPointerLeave` 更新；只有 `Ruler` 重渲染，`PlanningWorkspace` 与 `EventCard` 不渲染（WCB-13 用 render probe 验证）。悬停中的标签与线加 `data-tick-hot`：标签前景色 + 10% 前景色胶囊底，小刻度加深；线改 55% 前景色、5px 实段。渲染时派生 `hot = ticks.includes(h) ? h : null`（不在渲染中 setState）。
- 标签 `.ruler span[data-tick]` 加 `padding: 0 6px` 扩大悬停区域，位置仍居中（`translateX(-50%)`）；事件悬停胶囊 `.rulerHot` 不受影响。
- 标尺时间小刻度（`span::after`）改为 5px、`--muted-foreground` 40%，与事件刻度分层。
- 平移、框选、时间拖动都持有指针捕获，标尺标签在此期间收不到 `pointerenter`，不需要额外的暂停开关（审核 P3）。WCB-14 验证。

### 3.3 关键事件刻度

- `keyEvents = useMemo(() => 按 start 排序的 importance 3 事件, [shown])`；每次渲染 `keyTickMarks(...)`，传给 `Ruler` 为 `{ id, x, ec, dim, hot }[]`（`dim = dimmed(id)`，`hot = shownHover === id`）。
- 渲染为 `i[data-key-tick=<id>]`：2×10px 事件色竖线 + 顶端 5px 圆点，挂在标尺下沿（`bottom: -1px`）；`dim` 25% 不透明；`hot` 高 14px。`pointer-events: none`。
- 数据来自 `shown`（已筛选的树），与卡片是否被缩成时间点或被缩放分级隐藏无关。

## 4. 卡片与家族框阴影（CSS）

用卡片级变量组合状态，不新增会改变现有优先级的 `box-shadow` 规则（审核 P1-1、P1-2：`.tcard .card.open` 0,3,0 会压过 `.card.editing` 与 `.card.hot:not(.selected)`）：

```css
.card { --cs: 0 0 0 0 transparent; box-shadow: var(--cs); }       /* 基础；表格保持无可见阴影 */
.tcard .card { --cs: var(--tl-card-shadow); --cs-open: var(--tl-card-shadow-hover), var(--shadow-2);
  transition: border-color .15s, opacity .15s, box-shadow .18s; }  /* transition 只在时间线（审核 P2-5） */
.tcard .card.hot { --cs: var(--tl-card-shadow-hover); }            /* 加深只跟 .hot（拖动/平移时已关），不用 :hover */
.tcard .card.stack { --cs: var(--tl-stack-top-shadow); }
.tcard .stackWrap::after { box-shadow: var(--tl-card-shadow); }
/* 现有规则只在末尾追加变量，选择器与顺序不变： */
.card.hot:not(.selected) { box-shadow: 0 0 0 2px …, var(--cs); }
.card.selected           { box-shadow: 0 0 0 3px …, var(--cs); }
.card.hit                { box-shadow: 0 0 0 2px var(--event-scheme), var(--cs); }
.card.open               { box-shadow: var(--cs-open, var(--shadow-2)); }   /* 表格仍是 --shadow-2 */
.familyFrame             { box-shadow: var(--tl-card-shadow); }
```

- `.card.editing`（0,2,0，在 `.card.open` 之后）不变，编辑中的卡片仍是现有外圈 + `--shadow-2`。悬停的展开卡片仍是外圈（`.card.hot:not(.selected)` 0,3,0 照旧胜出），外圈后带 `--cs`。
- 表格卡片 `--cs` 透明，计算值为 `rgba(0, 0, 0, 0) 0px 0px 0px 0px`（不是 `none`），视觉无阴影；外圈规则追加的透明层不改变观感。
- `locateFlash` 两个关键帧末尾加 `var(--cs)`，闪烁中阴影不消失。
- 缩放分级下 `.cardZoom` 的 CSS `zoom` 会按比例缩小阴影，接受（缩小的卡片阴影随之缩小，观感一致）。
- `prefers-reduced-motion` 下 `.tcard .card` 去掉 transition。
- token 数值（设计稿第 5 轮）：
  - 宣纸 `--tl-card-shadow: 0 1px 2px rgba(96,74,38,.2), 0 4px 8px -2px rgba(96,74,38,.18), 0 14px 28px -8px rgba(96,74,38,.38)`；`-hover: 0 2px 4px rgba(96,74,38,.22), 0 8px 16px -4px rgba(96,74,38,.22), 0 24px 44px -10px rgba(96,74,38,.48)`；`--tl-stack-top-shadow: 0 1px 3px rgba(96,74,38,.28)`。
  - 玄墨 `--tl-card-shadow: 0 1px 2px rgba(0,0,0,.7), 0 4px 10px -2px rgba(0,0,0,.75), 0 16px 32px -8px rgba(0,0,0,.95)`；`-hover: 0 2px 4px rgba(0,0,0,.75), 0 8px 16px -4px rgba(0,0,0,.8), 0 26px 48px -10px rgba(0,0,0,1)`；`--tl-stack-top-shadow: 0 2px 4px rgba(0,0,0,.6)`。
  - `--canvas-mark`：宣纸 `rgba(43,37,27,.14)`，玄墨 `rgba(255,248,240,.11)`；`--tick-guide`：宣纸 `rgba(43,37,27,.17)`，玄墨 `rgba(255,248,240,.13)`。
- 全部是中性色，没有 `inset`、没有事件色。玄墨「禁投影」注释旁注明 docs/614 对时间线卡片与家族框的例外。
- `transition` 加 `box-shadow 0.18s`；`prefers-reduced-motion` 下去掉。

## 5. 性能

- 平移帧：`Ruler` 本来每帧重渲染；新增约 10–20 条线和去重后的关键刻度（每像素最多一条）。标点层每帧改一次 transform。
- 阴影：卡片在 plane 合成层内，阴影随卡片栅格化；平移只移动 plane，不重绘。缩放每步本来就重排。
- 风险（审核 P2-6）：每张渲染卡片三层、最大 48px 模糊的阴影，在每次缩放重排时重新栅格化。改动前后各跑时间线计时用例（ZB-20 平移/框选帧、WU-56c、CP-07；TSB-15 测事件表格，不受本改动影响，用例审核 P1）；真实 Electron 另测缩放帧（WCE-07），并在真实 Electron 记录平移帧（基线 p95 17.5–17.6ms，`614/base-r2`）。若退化：给 `.tcard` 加 `contain: layout paint style` 以外的方案前先评估阴影溢出被裁切的问题；备选为缩放过程中（滚轮后 150ms 内）切到只含接触影的轻阴影。
- `Ruler` 悬停不影响 WU-56c（拖动中 `PlanningWorkspace` 0 次、`Ruler` > 0）。

## 6. 测试计划（细节见用例文档）

- 单元：`canvasGrid`、`gridTransform` 对齐数学；`keyTickMarks` 选窗、去重、保留悬停。
- 浏览器（内存夹具 F60，两个主题）：标点对齐（首屏/平移/缩放）、延伸线数量与 x、层级（`elementFromPoint` 在时期条上命中时期条）、悬停联动与 render probe、关键刻度、阴影计算样式（无 inset、无彩色、表格与时间点无阴影、家族框有阴影）。
- 真实 Electron：已有隔离根 `worldline-ui-599`（LOTM 数据副本），只做悬停、滚轮、拖动、截图和 DOM 读取，不写入；运行前后核对 planning version 不变。证据在 `~/shakeink-test-roots/worldline-ui-583-evidence/614/`，仓库内只放不含正文的 JSON 报告。

## 7. 风险

- `.lane` 设 `z-index: 1` 后成为层叠上下文。卡片菜单（`details`，z 20）原本就被 lane 的 `overflow: clip` 限制在 lane 内，不受影响；缩略图是 lane 的兄弟元素（z 12），仍在上方。用例覆盖菜单仍可点击（现有 card-menu 用例）。
- 标尺标签加内边距与指针事件后，标尺仍不参与平移（平移靠中键/空格，捕获在宿主上），现有标尺文字断言（`innerText`）不变。
