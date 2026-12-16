# 左上角（系统窗口按钮 / 品牌行 / 新对话 / 分类 Tabs）左边界对齐与图标规格统一 · 调研

> 任务编号 646。来源：用户 2026-12-16 指令（附左上角截图一张）：「美化应用左上角的 logo、按钮、tab 按钮组的布局设计」「应用左上角的所有内容（系统窗口按钮、logo 标题、按钮、tab 按钮组等）的左边界要对齐，logo 以及按钮图标大小样式也要做调整，使整体视觉上和谐、协调、美观、大方」。
> 输出顺序：调研文档 → UI 设计稿（HTML，需用户审核）→ 代码实现 → 测试。**本文档与设计稿均不代表实现或验收已完成。**

## 1 目标与范围

| 项 | 内容 |
| --- | --- |
| 目标 | 左上角四类内容的左边界统一到同一条基准线；logo 与按钮图标的大小/线宽统一；头部整体垂直节奏收紧、视觉协调 |
| 范围内 | `SidebarTree` 顶部四行（窗控行、品牌行、新对话行、分类 Tabs 行）、`SidebarWindowControls`、macOS `trafficLightPosition`、侧栏左基准线 |
| 范围外 | 树区行样式与缩进（仅提供「左缘是否同步对齐」可选项）、底部账户区、右侧 `ChatPanel`/`ContentTabs` 的 44px caption 契约、Tabs 的 role/键盘语义与业务动作、主题令牌体系 |
| 不变 | 五分类切换、`requestNewConversation`、`desktop:navigate`、tablist/tab 语义与方向键/Home/End、品牌行不进入 Tab 序 |

## 2 现状实测

### 2.1 截图像素实测（图一，用户提供）

方法：直接解码 PNG（390×410，8bit RGBA，非隔行），按背景色 `(22,18,17)` 阈值求各行内容簇的左右边界，再折算 CSS px。

**比例与裁切标定**

- 2×：分类 Tabs 选中框高 56px ↔ 源码 `.nav-tab{height:28px}`；标题「玄印写作」墨迹宽 140px ↔ 17px 字号 + 0.06em 字距的四个字 ≈ 71px；侧栏 200px ↔ 五项等宽 + 4px 间隔 + 左右 8px margin（`(200-16-16)/5 = 33.6px` ↔ 实测选中框宽 67px）。
- 图上原点 (0,0) 对应窗口坐标 **(3, 2)**：据此交通灯可见圆左缘 / 上缘正好等于名义 `trafficLightPosition (14,14)`，其余各行与源码逐一吻合（最大偏差 1px，属抗锯齿）。下文「窗口 CSS px」= 图上 px ÷ 2 + (3, 2)。

| 元素 | 图上左缘 (px) | 窗口 CSS px | 源码预测 CSS px | 差 |
| --- | --- | --- | --- | --- |
| 系统窗口按钮（红圆可见左缘） | 22 | 14 | 14（`trafficLightPosition.x`） | 0 |
| 后退图标墨迹 | 187 | 96.5 | 96.7（按钮盒 88 + 6 + 图标内缩 2.7） | −0.2 |
| 前进图标墨迹 | 251 | 128.5 | 128.7 | −0.2 |
| 侧栏开关图标墨迹 | 312 | 159 | 160 | −1 |
| Logo 墨迹 | 37 | 21.5 | 21.8（盒左缘 20 + SVG 内缩 1.8） | −0.3 |
| 标题墨迹 | 115 | 60.5 | 60 | +0.5 |
| 新对话图标墨迹 | 35 | 20.5 | 20.5（容器 8 + 按钮 12 + 图标内缩 0.5） | 0 |
| 新对话文字 | 90 | 48 | 48 | 0 |
| Tabs 选中框左缘 | 10 | 8 | 8（`.nav-tabs` 左右 margin 8） | 0 |
| Tabs 首项文字 | 19 | 12.5 | 12.8 | −0.3 |

垂直（窗口 CSS px）：窗控行图标墨迹 y 16.5–27.5（预测 16.7–27.3）；Logo 墨迹 y 56–84（预测 55.4–84.6）；新对话图标 y 115.5–132.5（预测 115–133）；Tabs 选中框 y 168–195.5（预测 168–196）。

系统窗口按钮实测几何（本机 macOS 27.0.1）：可见圆直径 28px = 14 CSS px；相邻圆心间距 46px = 23 CSS px；可见左缘 = 上缘 = `trafficLightPosition` 名义值（14, 14），可见圆心 y ≈ 21。

### 2.2 源码现状（当前仓库）

| 位置 | 取值 |
| --- | --- |
| `desktop/main/index.ts:1046` | `titleBarStyle:"hidden"`, `trafficLightPosition:{x:14,y:14}`；窗口创建后 `webContents.setZoomFactor(settings.appearance.zoom)` |
| `src/components/desktop/WindowControls.tsx:10` | `flex h-11 shrink-0 items-center gap-1 px-2`；darwin 插入 `w-[76px]` 占位；三个 `.desktop-control` 按钮（28×28，图标 `size-4`=16px，线宽默认 2）。**后退按钮盒左缘 = 8 + 76 + 4（gap）= 88** |
| `src/app/desktop.css:192` | `.desktop-control{width:28px;height:28px;border-radius:6px;color:var(--muted-foreground)}` |
| `src/app/desktop.css:135-137` | `.sidebar-brand{height:44px;margin:4px 0 8px;padding:0 20px;gap:10px}`；logo 30×30；标题 17px/24px、600、字距 .06em、衬线 |
| `src/app/desktop.css:138-141` | `.create-actions{padding:8px;gap:4px}`；`.create-action{height:32px;padding:0 12px;gap:10px;border-radius:6px;font-size:14px}`；图标 18px、线宽 1.7 |
| `src/app/desktop.css:142-147` | `.nav-tabs{height:36px;margin:16px 8px 12px;gap:4px}`；`.nav-tab{flex:1 1 0;height:28px;padding:0 3px;border-radius:6px;font-size:12px}`；仅选中项 `--nav-tab-selected-bg` + 1px `--nav-tab-selected-border`；hover 仅文字变色 |
| `src/app/desktop.css:148,158` | 树区 `.tree-scroll{padding:2px 6px 12px}`；分组标题 `.nav-group-heading{padding:0 6px;gap:6px}`（首行内容左缘 = 6 + 6 = 12） |
| `src/components/layout/SidebarTree.tsx:2061-2068` | 依次渲染 `SidebarWindowControls` → `.sidebar-brand` → `.create-actions` → `.nav-tabs` |
| `src/components/layout/DashboardShell.tsx:36` | 侧栏 Panel `defaultSize 260 / minSize 200 / maxSize 420` |

### 2.3 截图与源码的一致性结论

在 (3, 2) 裁切偏移下，截图的十个水平测点与九个垂直测点全部与当前源码吻合（最大 1px）。因此：

- 截图反映的就是当前源码的布局，**不存在构建差异**；
- 本机 macOS 27.0.1 上交通灯可见圆左缘 / 上缘 = `trafficLightPosition` 名义值，无需额外校准量（其它 macOS 版本仍需真机复核）；
- 实现后仍须在真实 Electron 应用内重新像素实测一次，以覆盖缩放档位、Windows 与其它 macOS 版本。

### 2.4 已批准设计（`design/sidebar-navigation/product-design.md` v8，2026-10-13 批准）中的相关条款

| 条款 | 现状取值 | 本次是否变更 |
| --- | --- | --- |
| 品牌行 44px 高、上 4 / 下 8 margin、左右 20px、logo 30px、gap 10px、标题 17px/24px/600/字距 .06em | 已实现 | 变更（基准线、logo 尺寸、行高） |
| 「Logo 与创建入口图标左边缘对齐」 | 已实现（同为 20px） | 保留该对齐关系，基准线改为统一值 |
| 创建入口 32px 高、容器 8px、按钮左右 12px、图文 10px、图标 18px/线宽 1.7 | 已实现 | 变更（图标 16px/线宽 2，图标左缘 = 基准线） |
| 入口名称「新对话」（图标 Lucide MessageCirclePlus） | 已实现 | **名称改为「新建对话」**（用户 2026-12-16 指示，覆盖本条；动作 \`requestNewConversation\` 不变） |
| Tabs 外组 36px、左右 margin 8px、上 16 / 下 12、间隔 4px、选项 28px/12px/圆角 6px、五项等宽、200px 不横滚 | 已实现 | 变更（左缘 = 基准线、间隔与内边距、垂直间距；等宽与不横滚保留） |
| 「仅当前项中性亮底 + 1px 亮细边 + foreground + 600；未选项与 hover 透明；不使用主题 primary、阴影或外底板」 | 已实现 | 方案 A/B 保留；方案 C 引入外底板轨道（**偏离该条**，需用户明确选择） |

## 3 问题诊断

1. **左边界四条线**（窗口 CSS px）：交通灯 14 · 窗控按钮盒 88 · 品牌盒 20（墨迹 21.8）· 新对话图标盒 20 · Tabs 选中框 8 · 树区首行 12。Tabs 比品牌左 12px，是最明显的错位；树区又比 Tabs 右 4px。
2. **图标三套规格**：窗控 16px/线宽 2、新对话 18px/线宽 1.7、树区 14px；logo 30px 不在 28px 控件网格上。
3. **垂直节奏松散**：窗控 44 + 品牌（4+44+8）+ 新对话（8+32+8）+ Tabs（16+36+12）= 头部 212px 才到树区；品牌墨迹底（84）到新对话图标顶（115.5）空 31px，新对话底（132.5）到 Tabs 框顶（168）空 35px。
4. **交通灯与窗控按钮略不同心**：交通灯可见圆心 y ≈ 21，窗控按钮（28px，44px 行内居中）中心 y = 22，差约 1px。
5. **窗控按钮位置与基准线脱钩**：由「8px 内边距 + 76px 占位 + 4px 间隔」硬编码为 88px，未与品牌/新对话/Tabs 的左边界建立关系；改基准线或缩放时必然漂移。

## 4 约束与风险

| # | 约束 / 风险 | 影响 |
| --- | --- | --- |
| C1 | 缩放：`appearance.zoom`（0.75–2）通过 `webContents.setZoomFactor` 放大渲染层，**原生交通灯不缩放** | 基准线对齐仅在 zoom=1 成立；若要全缩放档对齐，需主进程按 zoom 同步 `setTrafficLightPosition`（本机无既有调用） |
| C2 | 平台：Windows 无交通灯，窗控行左内边距即基准线；win32 caption 规则（行高 44/zoom、底部 12px 留白、按钮 28/zoom、图标 16/zoom）不得破坏 | 窗控行需按平台分别取「基准线」与「占位」 |
| C3 | 契约测试 `tests/browser/caption-alignment.test.ts`：断言窗控按钮 28×28、图标 16px、三栏 caption 高 44、win32 下按钮中心 y=16 | 本次不改这些取值；按钮盒左缘 88 也保持不变（该测试不校验 x） |
| C4 | 最窄侧栏 200px：Tabs 五项等宽，基准线 16px 后可用宽 168px，每项约 31.8px，12px 双字 24px + 内边距 4px | 必须不横滚、不裁字（v8 要求）；间隔与内边距需按 200px 反推 |
| C5 | 交通灯可见几何依赖 macOS 版本（本机实测圆径 14、圆心距 23、可见左缘 = 名义值） | 其它版本可能有 1–3px 差；实现须在真机复核，并把偏移收敛为单一常量 |
| C6 | 语义与无障碍：`role=tablist/tab`、`aria-selected`、`aria-controls`、方向键循环、Home/End、仅当前项在 Tab 序 | 布局改动不得触碰 |
| C7 | 主题：宣纸 / 玄墨双主题；选中 Tabs 沿用 `--nav-tab-selected-bg/-border`；玄墨禁投影、不用 primary | 新增样式只用既有令牌 |
| C8 | 树区：v8 已批准的行缩进与渐隐规则；左缘同步对齐会使整棵树右移 4px、内容宽减少 8px | 作为可选项交用户决定，默认不改树区 |
| C9 | 头部高度变化会影响树区可视高度与「底部账户区 72px」布局 | 收紧后头部 212→180px，树区多 32px |

## 5 设计方向（详见 `design/sidebar-header-alignment/index.html`）

1. **统一左基准线 R = 16px**：系统窗口按钮可见左缘、新建对话图标盒左缘 = 16。**Logo 盒左缘与 Tabs 组左缘不参与左对齐**（用户 2026-12-17 指示）：Logo 只保证中心线落在 x = 24，Tabs 组左右内缩默认 10px（见第 8 条）。
2. **图标统一 16px / 线宽 2**（与窗控按钮一致）；标题保持 17px 衬线 600。Logo **24px**（2026-12-17 选定；中心线对齐后不再受 16px 约束，可调 24 / 28 / 32，见第 7 条）。入口名称由「新对话」改为**「新建对话」**（用户 2026-12-16 指示，覆盖 v8 条款）。
3. **垂直节奏收紧**：窗控 44 → 品牌 40（+4）→ 新建对话 32（+8）→ Tabs 轨道 34（+20）→ 树区（+20），头部合计 **202px**（方案 C）。Tabs 上下间距 20px（2026-12-17 选定），设计稿可切换 12 / 16 / 20 预览。
4. **交通灯与窗控按钮同心**：可见左缘 16、圆心 y = 22（= 44px 行内 28px 按钮中心）；后退按钮盒左缘保持 88（占位 76 → 68），与交通灯右缘保持 12px。
5. **Tabs 三候选**（五项等宽、28px、12px、圆角 6、200px 不横滚均保留）：
   - **A 分段选中框**（推荐）：沿用 v8 语言，仅对齐、收紧间隔并给未选项加极淡 hover 底；
   - **B 底线指示**：无框，1px 基线 + 2px 选中线，文字左对齐到基准线（放弃等宽）；
   - **C 胶囊轨道**：轨道容器 + 选中胶囊（偏离 v8「无外底板」条款）。
6. **树区左缘**（2026-12-17 选定）：同步基准线——树区容器左内边距 6 → 10px，首行内容左缘 16px，整树右移 4px。
8. **Tabs 组内缩**（用户 2026-12-17 指示）：Tabs 组左缘不必对齐 16px，可适当加宽。左右内缩 **10px**（2026-12-17 选定，可调 16 / 12 / 10）。方案 C 轨道有 3px 内边距：200px 侧栏下单个胶囊 33.2px（现状 v8 为 33.6px，基本持平；相对本设计稿内缩 16px 的 30.8px 加宽 2.4px）。若需比现状更宽，内缩降到 6–8px（34.4–35.6px）。
7. **logo 中心线**（用户 2026-12-17 指示）：Logo **只对齐中心线**（x = 24，与新建对话图标中心 24 同轴），左缘不参与 16px 左对齐，因此尺寸可适当扩大。**24px**（盒左缘 12、右缘 36；2026-12-17 选定），设计稿顶部「logo 尺寸」可切换 24 / 28 / 32 预览。系统窗口按钮圆心 23 与轴差 1px（原生圆径 14 不可改；如需严格同轴可把 \`trafficLightPosition.x\` 设为 17）。

## 6 参数结论（2026-12-17 用户选定）

| # | 问题 | 推荐 |
| --- | --- | --- |
| Q1 | 左基准线取值 | 16px（备选 12 / 14 / 20） |
| Q2 | Tabs 方案 | **C 胶囊轨道**（2026-12-17 选定） |
| Q3 | 树区左缘是否同步对齐到基准线（整树右移 4px） | **同步基准线**（2026-12-17 选定） |
| Q4 | 缩放档位下是否同步移动原生交通灯（需主进程 `setTrafficLightPosition`） | 同步（保证各缩放档对齐） |
| Q5 | 新建对话图标 18px/1.7 → 16px/2 | 接受（2026-12-17 选定） |
| Q6 | logo 中心线对齐方式 | 已定（用户 2026-12-17）：只对齐中心线 x = 24，Logo 左缘不参与左对齐 |
| Q7 | Logo 尺寸（中心线对齐后不再受 16px 约束） | **24px**（2026-12-17 选定） |
| Q8 | Tabs 组左右内缩（左缘不必对齐后可否加宽） | 10px（设计稿可切换 16 / 12 / 10 预览） |
| Q9 | Tabs 组上下间距（用户 2026-12-17 指示调大） | **20px**（2026-12-17 选定；头部 202px） |

## 7 后续流程（按 AGENTS.md）

UI 设计稿经用户审核批准 → 技术方案 + 独立子代理审核 → 测试用例 + 独立子代理审核 → TDD 实现 + 子代理 code review → 全量用例 + 真实 Electron（macOS / Windows）验证 → 总结；同步更新 `docs/implementation-boundaries.md`（登记本次对 v8 头部条款的覆盖）与 `docs/requirements-traceability.json`。
