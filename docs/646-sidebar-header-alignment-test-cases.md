# 左上角左边界对齐与图标规格统一 · 测试用例（646，v2）

> 依据：技术方案 `docs/646-sidebar-header-alignment-plan.md` v2（独立审核 `docs/646-sidebar-header-alignment-plan-review.md`）；本用例经独立审核 `docs/646-sidebar-header-alignment-test-cases-review.md` 后修订。
> 范围：侧栏头部四行（窗控行、品牌行、新建对话、分类 Tabs）+ 树区左缘 + 主进程系统窗口按钮位置 + 入口名称。不含树区行样式、底部账户区、右侧面板。

## 1 前置与夹具

- 浏览器用例复用 `tests/helpers/sidebar-navigation-fixture`（`withSidebar`），需先给 `mountSidebar` / `withSidebar` 增加 `platform` 与 `uiFontSize` 选项：前者同步设置 `document.body.dataset.platform`、`bootstrap.platform` 与对应 `shortcuts`；后者设置 `document.documentElement.style.fontSize = 16 × uiFontSize / 14`。
- 主进程用例直接测纯函数 `trafficLightPosition(zoom, uiFontSize, platform)`（`desktop/main/traffic-light-position.ts`），期望值按下表独立推导，不复用被测函数自证。
- 真实 Electron 验证在实现完成后执行：macOS 跑 HA-01 / HA-02；Windows 跑 HA-21 与窗控行真机项（`scripts/verify-sidebar-navigation.mjs` 断言 `process.platform === 'win32'`，不能交叉运行）。

## 2 用例清单

| ID | 目标 | 步骤 | 期望 |
| --- | --- | --- | --- |
| HA-01 | 系统窗口按钮可见左缘 | macOS 真机，zoom/字号四组：(1,14) (1,24) (1.5,14) (1.5,24)；截图像素 ÷ devicePixelRatio 换算 CSS px，并读 `getWindowButtonPosition()` | (1,14) x=16、y=15、圆心 y=22；(1,24) x=16、y=31、圆心≈38；(1.5,14) x=24 DIP（=16 CSS px）、y=26、圆心 33；(1.5,24) x=24、y=50、圆心≈57 |
| HA-02 | 系统窗口按钮与窗控按钮同心 | 同上，量红圆圆心 y 与窗控按钮中心 y | 四组均相等（22 / ≈38 / 33 / ≈57） |
| HA-03 | 新建对话图标盒左缘 16、中心 24、尺寸 16 | 量 `.create-action svg` 盒 | left 16、width/height 16、center 24；`parseFloat(getComputedStyle(svg).strokeWidth) === 2` |
| HA-04 | Logo 24px、盒左缘 12、中心 24 | 量 `.brand-logo` 盒与 `.brand-title` 左缘 | logo 24×24、left 12、center 24；标题左缘 46 |
| HA-05 | 品牌行几何 | 量 `.sidebar-brand` | 高 40；margin-top 4、margin-bottom 0；padding-left 12 |
| HA-06 | 新建对话行几何 | 量 `.create-actions` / `.create-action` | 容器 margin-top 8、padding 0 6px；按钮高 32、padding 0 10px |
| HA-07 | Tabs 轨道几何 | 量 `.nav-tabs` 与 `.nav-tab` | 轨道左缘 10；高 34；margin 20px 10px；padding 3px；圆角 8px；`border` 0；**`.nav-tab` 计算 padding-left/right = 2px** |
| HA-08 | Tabs 轨道底板色 | 读 `.nav-tabs` 计算背景 | 宣纸 `color(srgb 0.168627 0.145098 0.105882 / 0.06)`；玄墨 `color(srgb 0.92549 0.905882 0.882353 / 0.06)`（或与同 `color-mix` 探针元素相等）；`boxShadow === 'none'` |
| HA-09 | 200px 侧栏胶囊宽度与不横滚 | 侧栏宽 200，量 5 个 `.nav-tab` 宽、`.nav-tabs` 与各 `.nav-tab .nav-label` 的 `scrollWidth/clientWidth` | 单个胶囊宽 33.2±0.1px；`.nav-tabs` 与各 label `scrollWidth ≤ clientWidth + 1`；label 无 `data-overflow="true"` |
| HA-10 | Tabs 选中/悬停态不变 | 选中项读背景与边框；未选项 hover 读背景 | 选中：`--nav-tab-selected-bg` + 1px `--nav-tab-selected-border` + 600；未选项 hover 背景 `rgba(0, 0, 0, 0)`、文字变前景色 |
| HA-11 | 树区左缘同步基准线 | 量 `.tree-scroll` padding-left；量 `.nav-group-heading` 与 depth 0 `.tree-row` 的「盒左缘 + paddingLeft」 | padding-left 10px；两类首行内容左缘均为 16px |
| HA-12 | 头部总高 | 量 `.tree-scroll` 顶边相对侧栏顶，按平台与字号给期望 | win32（zoom=1）恒为 202px；darwin = 202 − 44 + 44×(uiFontSize/14) → 字号 11 = 192.57、14 = 202、24 = 233.43 |
| HA-13 | 入口名称与动作 | `getByRole('button',{name:'新建对话'})` 点击 | 按钮存在且唯一；点击后 `sidebarFixture.state().chat.newConversationRequested === true` |
| HA-14 | 窗控行左内边距与占位 | 平台 macOS / Windows × 界面字号 11/14/24 | 左内边距恒为 16px（px 固定）；macOS 占位 68px、后退按钮盒左缘 88；Windows 无占位、后退按钮盒左缘 16 |
| HA-15 | caption 契约回归 | 跑 `tests/browser/caption-alignment.test.ts` | 三栏 caption 高 44、按钮 28×28、图标 16px、win32 按钮中心 y=16 全部通过 |
| HA-16 | 主进程按钮位置纯函数 | 调 `trafficLightPosition(zoom, uiFontSize, platform)`，zoom ∈ {0.75,1,1.25,1.5,2} × uiFontSize ∈ {11,14,24} | 见下表；非 darwin 平台返回 `null` |
| HA-17 | 缩放/字号同步调用 | 主进程单测桩：`desktop:settings`、`desktop:configuration`、`desktop:onboarding` 成功路径与 `createWindow` | darwin：每条路径在 `setZoomFactor` 之后调用 `setWindowButtonPosition`，参数等于下表取值；构造参数含 `trafficLightPosition` 且等于该值。win32/linux：`setWindowButtonPosition` 零调用、构造参数**不含** `trafficLightPosition` 键。窗口为 `null` 或已销毁时不抛错、不调用 |
| HA-18 | Tabs 语义与键盘 | 新增断言：ArrowLeft / ArrowRight 首尾循环、Home / End、`tabIndex`（仅选中项为 0）、`aria-controls`、切换后 `aria-selected` 与焦点 | 全部符合现有语义；切换分类不触发业务动作、不改右侧 Tab |
| HA-19 | 长名称渐隐回归 | 现有 `sidebar-navigation.test.ts` 长名称用例（树区右移 4px 后） | `data-overflow` 与 24px 渐隐行为不变 |
| HA-20 | 双主题一致性 | 宣纸 / 玄墨各跑 HA-03…HA-12 | 几何一致；配色取自既有令牌；玄墨 `.nav-tabs`/'.nav-tab' `boxShadow === 'none'` |
| HA-21 | 既有脚本与全量回归 | 逐个运行并同步：`scripts/verify-sidebar-navigation.mjs`、`verify-create-mode-626.mjs`、`verify-defer-title-627.mjs`、`verify-markdown-live-630.mjs`；再跑 `npm test` 全量 | 四个脚本的旧几何与「新对话」文案已同步并通过；**先核对 `verify-sidebar-navigation.mjs:177` 的 `actions.length === 2` 与当前 DOM（仅 1 个 `.create-action`）的差异**（脚本口径或已过期），确认后再改；全量用例通过 |

### HA-16 期望表（`{x, y}`，由公式独立推导）

| zoom | uiFontSize 11 | uiFontSize 14 | uiFontSize 24 |
| --- | --- | --- | --- |
| 0.75 | `{12, 6}` | `{12, 10}` | `{12, 21}` |
| 1 | `{16, 10}` | `{16, 15}` | `{16, 31}` |
| 1.25 | `{20, 15}` | `{20, 21}` | `{20, 40}` |
| 1.5 | `{24, 19}` | `{24, 26}` | `{24, 50}` |
| 2 | `{32, 28}` | `{32, 37}` | `{32, 68}` |

## 3 矩阵

- 浏览器用例 HA-03…HA-14、HA-18…HA-20：2 主题 × 2 平台 × 3 侧栏宽（200 / 260 / 420）× 3 界面字号（11 / 14 / 24）。
- 主进程用例 HA-16：5 zoom × 3 uiFontSize × 3 platform；HA-17：4 条路径 × 3 platform ×（窗口存在 / `null` / 已销毁）。
- 真机：macOS = HA-01 / HA-02（zoom 1 与 1.5 × 字号 14 与 24）；Windows = HA-21 + 窗控行真机项（左内边距 16、无占位、行高 44 DIP）。

## 4 不在本轮范围

- 树区行样式、缩进步长与渐隐规则本身；底部账户区；右侧 ChatPanel / ContentTabs 的 caption 内部实现。
- Tabs 方案 A / B（设计稿仅供对照，不实现）。
- 缩放档位下原生圆径不缩放导致的圆心偏差（记录为已知限制，以左缘对齐优先）。
