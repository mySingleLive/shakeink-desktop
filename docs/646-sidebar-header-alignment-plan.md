# 左上角左边界对齐与图标规格统一 · 技术方案（646，v2）

> 依据：调研 `docs/646-sidebar-header-alignment-research.md`；设计稿 `design/sidebar-header-alignment/index.html`（2026-12-17 用户选定**方案 C 胶囊轨道**与图中配置）；批准登记见 `docs/implementation-boundaries.md` 的 `USER-2026-12-17-SIDEBAR-HEADER-ALIGNMENT`。
> **v2 修订**：按独立审核 `docs/646-sidebar-header-alignment-plan-review.md` 的 7 项阻塞问题修订（Electron API 名称、缩放/字号公式、200px 胶囊宽度、`color-mix` 计算值序列化、主进程单测桩、Tailwind rem 漂移、既有验证脚本）。

## 1 批准配置（实现目标）

| 项 | 取值 |
| --- | --- |
| 左基准线 16px | 系统窗口按钮可见左缘、新建对话图标盒左缘 |
| 中心轴 x = 24 | Logo 盒中心 = 新建对话图标中心（系统窗口按钮圆心 23，差 1px，原生圆径 14 不可改） |
| Logo | 24px，盒左缘 12、右缘 36；标题左缘 46（gap 10px） |
| 品牌行 | 高 40px；上 margin 4px、下 margin 0 |
| 新建对话 | 容器 `margin-top:8px; padding:0 6px`；按钮 32px、`padding:0 10px`；图标 16px / 线宽 2 |
| Tabs（方案 C） | 轨道高 34px（3px 内边距 + 28px 胶囊）、圆角 8px、底板 `color-mix(in srgb,var(--foreground) 6%,transparent)`；左右 margin 10px、上下 margin 20px；胶囊间隔 2px、`padding:0 2px` |
| 树区 | 容器左内边距 6 → 10px（首行内容左缘 = 16px，整树右移 4px） |
| 入口名称 | 「新对话」→「新建对话」 |
| 系统窗口按钮 | 可见左缘 16、圆心 y = 22（与 28px 窗控按钮同心）；随缩放与界面字号同步，见 §2.4 |
| 窗控按钮 | 28×28、图标 16px、盒左缘 88 不变；行左内边距 8 → 16，darwin 占位 76 → 68 |

头部总高（方案 C）：44 + 4 + 40 + 8 + 32 + 20 + 34 + 20 = **202px**（现状 212px）。

## 2 逐文件改动

### 2.1 `src/app/desktop.css`（侧栏头部与树区）

仅替换下表列出的声明，其余声明（`display`、`align-items`、`flex-shrink`、`min-width`、`border:0`、`line-height`、`font-size` 等）保持原样。

| 选择器 | 现状 | 目标 |
| --- | --- | --- |
| `.sidebar-brand` | `height:44px; margin:4px 0 8px; padding:0 20px; gap:10px` | `height:40px; margin:4px 0 0; padding:0 0 0 12px; gap:10px` |
| `.sidebar-brand .brand-logo` | `width:30px; height:30px` | `width:24px; height:24px` |
| `.sidebar-navigation .create-actions` | `padding:8px; gap:4px` | `margin-top:8px; padding:0 6px; gap:4px` |
| `.sidebar-navigation .create-action` | `padding:0 12px` | `padding:0 10px`（图标盒左缘 = 6 + 10 = 16） |
| `.sidebar-navigation .create-action svg` | `18px`、`stroke-width:1.7` | `16px`、`stroke-width:2` |
| `.sidebar-navigation .nav-tabs` | `height:36px; margin:16px 8px 12px; gap:4px; padding:0; border-radius:0; background:transparent` | `height:34px; margin:20px 10px; gap:2px; padding:3px; border-radius:8px; background:color-mix(in srgb,var(--foreground) 6%,transparent)` |
| `.sidebar-navigation .nav-tab` | `padding:0 3px` | `padding:0 2px`（高度 28px、圆角 6px、字号 12px、选中态不变） |
| `.sidebar-navigation .tree-scroll` | `padding:2px 6px 12px` | `padding:2px 10px 12px` |

同时把 `SidebarTree.tsx` 树区容器上的 Tailwind `px-1.5 pt-0.5 pb-3` 改为与 CSS 一致（`px-[10px] pt-[2px] pb-[12px]`），避免两处来源不一致。

### 2.2 `src/components/desktop/WindowControls.tsx`

- 容器 `px-2` → **`pl-[16px] pr-[8px] gap-[4px]`**（必须用固定 px：Tailwind v4 的 `pl-4`/`gap-1` 基于 `rem`，界面字号 11–24 会改根字号，导致 16px 基准线与 88px 左缘漂移）。
- darwin 占位 `w-[76px]` → `w-[68px]`（16 + 68 + 4 = 88，后退按钮盒左缘不变）。
- `h-11`、`size-4` **保持 rem**：三栏 caption 共用同一行高契约（`caption-alignment.test.ts` 在 win32 用 `/zoom` 固定、darwin/web 用 rem），本方案不改行高，只改水平内边距与占位。
- 按钮 `.desktop-control` 尺寸、图标、`aria-label`、事件均不变。

### 2.3 `src/components/layout/SidebarTree.tsx`

- `Seal` 的 `className="brand-logo size-[30px]"` → `size-[24px]`。
- `MessageCirclePlus` 的 `size={18} strokeWidth={1.7}` → `size={16} strokeWidth={2}`。
- `<NavigationLabel>新对话</NavigationLabel>` → `新建对话`（`requestNewConversation` 动作不变）。

### 2.4 `desktop/main/traffic-light-position.ts`（新增纯函数）+ `desktop/main/index.ts`

Electron 44 **没有** `setTrafficLightPosition`；macOS 的真实 API 是 `BrowserWindow.setWindowButtonPosition(position: Point | null)`（`@platform darwin`），仓内已有 `getWindowButtonPosition` 用例（`scripts/smoke-sidebar-restore-safe-area.mjs:23`）。

新增纯函数模块（无 Electron 副作用，便于单测）：

```ts
/** macOS 系统窗口按钮位置：可见左缘对齐 16px 基准线，圆心与窗控按钮同心。 */
export function trafficLightPosition(zoom: number, uiFontSize: number, platform = process.platform): { x: number; y: number } | null {
  if (platform !== "darwin") return null
  const scale = uiFontSize / 14
  return { x: Math.round(16 * zoom), y: Math.round(22 * scale * zoom - 7) }
}
```

- `x = round(16 × zoom)`：左内边距为固定 16px，随缩放线性放大；圆径 7 DIP 恒定，因此圆心相对中心轴 x=24 的偏差随缩放增大（zoom=1 时 1px，zoom=2 时 9px），**以左缘对齐优先**。
- `y = round(22 × (uiFontSize/14) × zoom − 7)`：窗控行高 `h-11 = 2.75rem`，根字号 `16 × uiFontSize/14`（`DesktopApp.tsx`），故行中心 = 22 × (uiFontSize/14) × zoom；减去原生圆半径 7。
- `createWindow()`：仅在 darwin 分支传 `trafficLightPosition: trafficLightPosition(zoom, uiFontSize)`，非 darwin 不传该键（避免 `undefined` 进入构造选项）。
- 在全部 `webContents.setZoomFactor(...)` 调用点之后调用 `window?.setWindowButtonPosition(...)`（配置导入 `desktop:configuration`、设置保存 `desktop:settings`、引导 `desktop:onboarding`、`createWindow`），调用前判 `process.platform === "darwin" && !window.isDestroyed()`；`desktop:onboarding` 使用已校验的 `currentWindow`。
- `root-relocation-window.ts` / `root-maintenance-window.ts` 的 `trafficLightPosition` 不动（独立窗口，无侧栏头部）。

### 2.5 既有测试与验证脚本更新

| 文件 | 需要更新的内容 |
| --- | --- |
| `tests/browser/sidebar-navigation.test.ts` | 按钮名 `新对话` → `新建对话`；`logo.width` 30 → 24；`create.y-(brand.y+brand.height)` 16 → 8；`tabMarginTop/Bottom` '16px'/'12px' → '20px'；`tabGroupBackground` 期望改为 Chromium 实际序列化值（宣纸 `color(srgb 0.168627 0.145098 0.105882 / 0.06)`、玄墨 `color(srgb 0.92549 0.905882 0.882353 / 0.06)`，或用同 `color-mix` 的探针元素取值比较）；`tabGroupBorder` '0px'、未选项悬停 `rgba(0, 0, 0, 0)` 不变 |
| `tests/helpers/sidebar-navigation-fixture.ts` | `mountSidebar` / `withSidebar` 增加 `platform` 选项（同时设置 `document.body.dataset.platform`、`bootstrap.platform` 与对应 `shortcuts`），用于覆盖 macOS 占位宽度 |
| `tests/unit/onboarding-ipc.test.ts`、`profile-ipc.test.ts`、`creation-tags-ipc.test.ts`、`configuration-files-review.test.ts`、`root-maintenance-main-review.test.ts`、`window-native-theme-source.test.ts` | 这些用例用 TS AST 抽取真实函数体并 `new Function` 执行：需为窗口桩补 `setWindowButtonPosition` / `isDestroyed`，并把新 helper 作为可注入声明（或因构造函数仅 darwin 分支引用而无需注入）；逐个按实际抽取范围补齐 |
| `scripts/verify-sidebar-navigation.mjs` | 品牌高 44 → 40、logo 30 → 24、图标 18 → 16、tabs margin 16/12 → 20/20、底板色、按钮名「新对话」→「新建对话」 |
| `scripts/verify-create-mode-626.mjs`、`verify-defer-title-627.mjs`、`verify-markdown-live-630.mjs` | 按钮名「新对话」→「新建对话」 |

## 3 平台与缩放

- **macOS**：系统窗口按钮由主进程定位；可见左缘 = `setWindowButtonPosition` 的 x（本机 macOS 27.0.1 实测圆径 14、圆心距 23）。
- **Windows / Linux**：无系统窗口按钮；窗控行左内边距 16 即基准线，后退按钮盒左缘 16。win32 caption 规则（行高 44/zoom、底部 12px 留白、按钮 28/zoom、图标 16/zoom）不变。
- **缩放（appearance.zoom 0.75–2）与界面字号（uiFontSize 11–24）**：渲染层整体放大、原生按钮不缩放，因此按钮位置按 §2.4 公式同步；原生圆径恒为 14 DIP，缩放后圆心相对中心轴的偏差按 §2.4 说明增大（以左缘对齐优先）。

## 4 契约与不改动项

- 三栏 caption 高度 44px、窗控按钮 28×28、图标 16px、win32 按钮中心 y=16（`tests/browser/caption-alignment.test.ts`）不变；本方案只改水平内边距与占位宽度。
- Tabs 语义（`role=tablist/tab`、`aria-selected`、`aria-controls`、方向键循环、Home/End、仅当前项在 Tab 序）与业务动作不变。
- 树区行样式、缩进步长（14px）、渐隐规则、底部账户区不变；仅容器左内边距 +4px。
- 主题令牌不新增：轨道底板用 `color-mix` 基于 `--foreground`，选中胶囊沿用 `--nav-tab-selected-bg/-border`；玄墨不引入投影。
- `Seal` 组件与 `public/brand/seal-mark-*.svg` 资源不改。

## 5 测试策略（用例文档另列）

新增 `tests/browser/sidebar-header-alignment.test.ts`（复用 `withSidebar`，矩阵 = 2 主题 × 2 平台 × 3 侧栏宽 200/260/420 × 界面字号 11/14/24）：

- 窗控行：左内边距 16px（px 固定，字号 11/24 下仍为 16）；macOS 占位 68px、后退按钮盒左缘 88；Windows 无占位、后退按钮盒左缘 16；行高与按钮尺寸在 win32 仍为 44 / 28 / 16。
- 品牌行：Logo 盒 24px、左缘 12、中心 24；标题左缘 46；行高 40。
- 新建对话：图标盒左缘 16、中心 24、尺寸 16px；按钮高 32。
- Tabs（方案 C）：轨道左缘 10、高 34、上下 margin 20px、底板计算值；**200px 侧栏下单个胶囊宽约 33.2px**（Chromium 实测 33.19–33.20px；现状 v8 为 33.6px，轨道 3px 内边距抵消了大部分加宽量），且 12px 双字不横滚、不裁字。
- 树区：首行内容左缘 16px（同时断言 `.nav-group-heading` 与 depth 0 `.tree-row`）。
- 头部总高 202px；入口名称「新建对话」。

主进程单测：`trafficLightPosition(zoom, uiFontSize, platform)` 在 zoom 0.75/1/1.25/1.5/2 × uiFontSize 11/14/24 下的取值（zoom=1、字号 14 → `{16, 15}`；zoom=2、字号 14 → `{32, 37}`；zoom=1、字号 24 → `{16, 31}`），非 darwin 返回 `null`。

## 6 风险与回滚

| 风险 | 处置 |
| --- | --- |
| 缩放/字号下原生圆径不缩放，圆心与中心轴偏差随缩放增大 | 以左缘对齐优先；偏差量写入用例与验证记录，必要时改用「中心优先」（x = 24×zoom − 7，zoom=1 时左缘 17） |
| 主进程新增窗口按钮调用，可能打断既有单测桩 | helper 独立成纯函数模块；逐个补齐 §2.5 列出的单测桩；全量 `npm test` 回归 |
| 树区整体右移 4px，200px 侧栏下长名称可用宽度减少 8px | 现有长名称渐隐用例（`data-overflow`）继续作为回归；真机 200px 复核 |
| 方案 C 轨道底板偏离 v8「无外底板」 | 已由用户 2026-12-17 批准覆盖 |
| 方案 C 在 200px 下胶囊 33.2px，与现状 33.6px 基本持平，未体现「加宽」 | 记录为已知结果；若需比现状更宽，把内缩降到 6–8px（200px 下 34.4–35.6px），需用户确认后再改 |

回滚方式：`desktop.css` 头部 8 条规则、`WindowControls.tsx` 三个类名、`SidebarTree.tsx` 三处属性 + 树区容器类、`main/index.ts` 按钮位置与新增纯函数模块，均可逐文件还原；测试与验证脚本随之回退。

## 7 实施顺序（TDD）

1. 先写失败用例（`sidebar-header-alignment.test.ts` + 主进程纯函数单测）并更新 §2.5 列出的既有断言与桩。
2. 再改 `desktop.css` / `WindowControls.tsx` / `SidebarTree.tsx` 使其通过。
3. 再改 `main/index.ts` 按钮位置与缩放/字号同步。
4. 全量用例 + 真实 Electron（macOS / Windows）验证。
5. 同步更新 `docs/requirements-traceability.json`、`docs/migration-map.json` 中「新对话」相关条目，并在 `docs/implementation-boundaries.md` 记录实现与验收状态（批准条目本身不代表实现完成）。
