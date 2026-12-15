# 644 菜单 / 下拉框 / 弹出菜单统一风格 · 测试用例（v3）

> 状态：**已按独立用例审核修订，待复审**。方案：`docs/644-menu-unification-plan.md`（v3）；调研：`docs/644-menu-unification-research.md`；设计稿：`design/menu-unification/index.html`；用例审核：`docs/644-menu-unification-test-cases-review.md`；方案审核：`docs/644-menu-unification-plan-review.md`、`docs/644-menu-unification-plan-review-2.md`。
> 阶段：P0（基元 + 文本右键菜单 + 原生 select）、P1（全部下拉 / 右键 / 手写浮层 / 世界线叙事线）、P2（Monaco 内置层 + Windows 应用菜单 + 重定位窗口）。

## 0. 夹具、口径与证明边界

- 单元：`node --import tsx --test tests/unit/*.test.ts`；浏览器：`tests/browser/*.test.ts`（node:test + playwright-core + esbuild 打包真实组件 + 真实 `globals.css` / `desktop.css`）；Electron：`tests/electron/*.test.ts`。
- 统一驱动辅助（新增于 `tests/helpers/`）：`chooseMenuItem(page, id)`（点击自绘菜单项）、`chooseSelectField(page, trigger, valueOrLabel)`（点击触发器 → 点击 `[role="option"]`），**不再使用 `selectOption` 与 `window.desktop.showTextContextMenu` 桩**。
- 静态扫描一律用 AST：TypeScript（`desktop/main/**`）、JSX（`src/**` 的 `<select` / `<datalist` 与 `SelectField` / `suggest-field` 使用数对账）、PostCSS（CSS 中 `select` 标签选择器）。不用字符串计数。
- **证明边界**：浏览器 headless 只能证明 `contextmenu` 的 `defaultPrevented === true` 与「无自绘菜单 / 无原生 `<select>`」；「不存在操作系统原生菜单」由 Electron 层 `Menu.prototype.popup` hook（MU-65a）与主进程 AST 扫描（MU-64）证明。
- 阶段门：P0-C 完成后必须跑**全量浏览器测试**（不只新增用例）；P1 完成后再跑一次；P2 完成后跑全量单测 + 浏览器 + Electron。

## 1. 统一基元（P0）

| ID | 用例 | 预期 |
| --- | --- | --- |
| MU-01 | `.ui-menu` 计算样式（两主题） | 背景 = `--popover`；描边 1px `--border`；圆角 6px；内边距 4px；`box-shadow` = `--menu-shadow`；`z-index` = 3100；`overscroll-behavior: contain`；进入动效 100ms 淡入 + 95%→100% |
| MU-02 | `.ui-menu-item` 计算样式 | 最小行高 28px；内边距 `0 8px 0 6px`；圆角 4px；字号 14px；文字不可选中；光标 default；**图标 16×16**、**图标—文字 `gap: 8px`** |
| MU-03 | 悬停与键盘高亮 | 背景 = 前景色 8%；文字与图标颜色不变；两者一致（`data-highlighted`） |
| MU-04 | 按下 | 背景 = 前景色 12% |
| MU-05 | 选中三种来源 | `DropdownMenuItem selected` prop、Checkbox / Radio `data-checked`、Select `data-selected` 三者表现一致：文字与图标 `--primary`，**指示器位于右侧**且与右内边距对齐（bounding box 断言） |
| MU-06 | 危险项 | 文字与图标 `--destructive`；悬停底 = 危险色 12%；其上方存在分隔线 |
| MU-07 | 禁用项 | 40% 不透明度；悬停无高亮；不可点击；键盘不可达 |
| MU-08 | 分隔线 | 1px `--border`；通栏；上下各 4px；**坏输入被归一化**：首条 / 末条 / 相邻两条中的后一条由 CSS 隐藏（不依赖调用点自律） |
| MU-09 | 图标槽对齐 | 有图标菜单中无图标项文字左缘与有图标项文字左缘一致；整份菜单无图标时不留槽位 |
| MU-17 | 图标识别四种情形 | ① 首子元素裸 `svg` → 图标；② 首子元素 `img`（`ProviderLogo` / 头像）→ 图标；③ 包裹组件显式 `.ui-menu-icon` → 图标；④ 指示器 / 快捷键 / 子菜单箭头 / 手工尾部 Check → **不**识别 |
| MU-10 | 两行项 / 分组标题 / 快捷键 / 子菜单箭头 | 两行项最小行高 44px、说明 12px `--muted-foreground`、图标顶对齐；分组标题 12px、内边距 `6px 8px 4px`、不可点击；快捷键 12px `--muted-foreground` 且不注册加速键；箭头 16px `--muted-foreground`，子菜单与父项间距 4px |
| MU-11 | 搜索框 / 控件行 / 空态 / 加载态 | 搜索框高 28px、圆角 4px、聚焦 `--ring`；控件行 28px 且控件右对齐；空态与加载态均居中 13px `--muted-foreground`、内边距 16px |
| MU-12 | 容器尺寸 | 最小宽 120px、最大宽 360px；`max-height: min(可用高度, 60vh)`；菜单内滚动不关闭菜单；**下拉默认贴合触发器宽度且不小于 120px** |
| MU-13 | 定位与关闭 | 视口右 / 下溢出时翻转，**翻转后距视口边 ≥ 8px**；子菜单与父项间距 4px；外部 `pointerdown`、`Escape`、路由 / 会话切换、**打开模态对话框**均关闭（`MenuSurface` / 文本宿主 / 应用菜单宿主另含窗口 `blur` 与页面滚动；Base UI 包装沿用自身 dismiss，不要求 blur / 滚动关闭） |
| MU-14 | 键盘矩阵 | ↑↓ 循环、Home/End、Enter/Space 激活、→ 展开子菜单、← 收起、Esc 关闭；`ui/*`、`MenuSurface`、文本菜单宿主分别执行同一矩阵；焦点归还：Base UI / `MenuSurface` 归还触发器，文本菜单归还来源（选区保留） |
| MU-15 | 层级 | 菜单 3100、子菜单 3110、菜单内提示 3120（`--z-menu-tooltip` 有实际使用点）；高于 Monaco `context-view`(2576) 与悬停信息卡(3000)；低于 Sonner |
| MU-16 | 主题 | 宣纸 / 玄墨两套取值均满足以上各条；无彩色发光、无内发光 |

## 2. 组件层（P0）

| ID | 用例 | 预期 |
| --- | --- | --- |
| MU-20 | `ui/dropdown-menu` | 全部部件使用 `.ui-menu*`；无残留 `rounded-lg` / `shadow-md` / `ring-1` / `p-1` / `focus:bg-accent` / `data-inset:pl-7`；`SubContent` 默认 `sideOffset: 4`、`alignOffset: -4`；`showChevron={false}` 行为保留 |
| MU-21 | `ui/select` | Content 有容器内边距；`SelectGroup` 不叠加内边距；Item 指示器右侧；下拉宽度贴合触发器 |
| MU-22 | `ui/context-menu` | 右键打开；Content 使用 `.ui-menu`；`side` / `align` / `sideOffset` 可透传 |
| MU-23 | 内容抽屉暂停 | `ui/*`、`MenuSurface`、`SelectField`、`suggest-field`、文本菜单宿主在抽屉暂停时 `inert` + `aria-hidden` + 禁用交互，恢复后可用 |
| MU-24 | `MenuSurface` | portal 到 body；关闭源与键盘矩阵符合 MU-13 / MU-14；容器 `role="menu"`；宿主触发器标记按 §2.7 约定 |
| MU-25 | `SelectField` | 受控值、分组标题、禁用项、占位、长文本省略、`disabled`、`size`（`sm` 28px / `default` 32px）、`align`、`onBlur` |
| MU-27 | `SelectField` 交互与 ARIA | 触发器 `role="combobox"`、`aria-expanded` 正确切换；↑↓ / Home / End / Enter / Space / Esc 按 Base UI Select 契约；外部 `pointerdown` 关闭；`disabled` 不可打开；Esc / 选择后焦点回到触发器；`ariaLabel` 成为可访问名称；`ariaDescribedBy` 指向说明元素 |
| MU-97 | `SelectField` 关联与焦点 | `id` 关联 `Label htmlFor`（`SceneEditor`）；`triggerRef` 供 `DialogContent initialFocus`（`PdfPageReview`） |
| MU-26 | `suggest-field` | 自由文本 + 候选：可输入不在候选中的值并提交；候选过滤、↑↓ / Enter / Esc、`onMouseDown preventDefault` 保持焦点 |
| MU-98 | 关系对象候选 | `character-fields` 迁移后 `setRelationshipTarget` 仍接受非候选自由文本；原候选行为不变 |

## 3. 原生 `<select>` / `<datalist>` 清零（P0）

| ID | 用例 | 预期 |
| --- | --- | --- |
| MU-30 | JSX 静态扫描 | `src/**` 内 `<select` 与 `<datalist` JSX 元素数为 0；`SelectField` 使用数与原 57 个调用点对账、`suggest-field` 与原 1 个 `<datalist>` 对账 |
| MU-31 | 界面级断言 | 15 个文件渲染后 `select, datalist` 元素数为 0（含条件分支：分别构造触发条件后断言） |
| MU-32 | 分组下拉 | `SceneEditor` 所属势力：分组标题不可点击；选项与原 `optgroup` 一致；**上方搜索框过滤后选项集合正确**；失效值选项「（已失效）」保留 |
| MU-33 | 缩进 / 状态后缀 | `PlanningWorkspace` 时期的缩进层级（DOM / 样式）与文案保持；`PdfPageReview` 改选后 `switchPage` 更新预览与草稿 |
| MU-34 | 弹层内再开下拉 | `EventTimePicker`：内嵌下拉可开可关，层级 3110，关闭后焦点回触发器；改时间单位 / 参考 / 边界后时间文本与提交数据更新 |
| MU-35 | 每个迁移文件至少一个联动用例 | 设置（字体 / 缩放 / 正文字体联动）、智能体（模式 / 思考强度）、模型配置（协议联动）、配置导入、导入弹窗与向导（编码 / 类别 / 角色类型 / 合并目标）、场景身份（父级 / 归属 / 分配提及）、伏笔（章节）、伏笔引用（此次操作）、故事任务导航（失效引用提示）、规划与世界线各表单（受控值 / 禁用 / 占位） |
| MU-36 | 旧 select 样式清理 | PostCSS AST 扫描 `src/**/*.css`：**不再存在以 `select` 为标签选择器的分支**——纯 `select` 规则整条删除，混合选择器（选择器列表 / `:is()` / `:not()` 参数）只移除 `select` 分支并保留其余控件样式；已知 21 条规则全部处理：`src/app/desktop.css:14,183,292,331,367`、`src/components/content/planning/planning.module.css:9,25,521,535,683,732`、`src/components/content/planning/worldline/worldline.module.css:23,28,34,36`、`src/components/desktop/novel-import-pdf-pages.css:2,3`、`src/components/desktop/novel-import.css:7,11,32`；新触发器具备不可选中文本、`-webkit-app-region: no-drag` 与 focus-visible 样式 |

## 4. 文本右键菜单自绘（P0）

| ID | 用例 | 预期 |
| --- | --- | --- |
| MU-40 | 打开方式 | 右键、`ContextMenu` 键、`Shift+F10` 均打开自绘菜单；容器 `role="menu"`、宿主带 `data-text-context-menu` |
| MU-41 | 能力矩阵（期望基线） | 见 §4.1 矩阵；实现时把矩阵固化到 fixture，现有 TCM04–TCM14 参数化用例保留为回归来源 |
| MU-42 | 分组与顺序 | 引用到对话 ｜ 撤销 / 重做 ｜ 剪切 / 复制 / 粘贴 / 粘贴为纯文本 / 删除 / 全选 ｜ 编辑器操作（`preview` 无撤销 / 重做）；**不照搬旧模板在「删除」前的分隔线** |
| MU-43 | 不可用项 | 禁用态显示而非隐藏；不可点击、键盘不可达 |
| MU-44 | 快捷键文本 | 显示 `bindingsFor(command, overrides)[0]`（主绑定）；无绑定不显示；覆盖取 `shortcutNamespace(platform)`；只显示，不注册 accelerator / globalShortcut（断言主进程无注册） |
| MU-45 | 选区与焦点 | 打开、菜单内键盘移动、Esc / 外部取消后来源选区与焦点不变；菜单项 `pointerdown` / `mousedown` 不抢焦点；「复制」执行前来源仍为当前焦点 / 选区；剪切 / 删除 / 粘贴按命令语义改变选区；**「引用到对话」成功后焦点移至对话输入框（既有行为，不要求保留原焦点）** |
| MU-46 | 取消源 | 选区变化、输入、页面滚动、窗口失焦、路由 / 会话切换、模态屏障均取消并关闭 |
| MU-47 | 会话租约 | 菜单内 `pointerdown` / `mousedown` / `focusin` / `keydown` / 内部滚动**不**取消；菜单外 `pointerdown` 取消；Esc 显式取消并归还焦点；右键打开后 ArrowDown / Enter 生效；`ContextMenu` 键打开后导航生效；**禁用原生控件（`selectionStart === null`）右键后点击菜单项仍可执行**（`nativeSource` 不被清空）；**聊天 composer 为来源时 Enter / ArrowDown 驱动菜单而不触发 `ai.send` 或 mention 导航**（键盘优先级：宿主先于 `DesktopCommandController`）；重入 `open()` 时旧请求的 `await` 返回不得清除新会话豁免 |
| MU-48 | 迟到结果与 store 契约 | 旧 `cancel(oldId)` 不影响新请求；重复 `cancel` / `choose` 幂等；未知 id 或能力为 false 的命令不执行；来源 DOM 变更后 ABA 场景 `assertCurrent` 拒绝；`command` 与 `action` 同时出现视为无效并走 `onError` |
| MU-49 | IME 组合态 | 组合期间仅保留复制 / 全选 / 编辑器操作，其余禁用 |
| MU-50 | 模态屏障（含嵌套） | 顶层模态打开时，对话框外来源（含外层对话框字段）不可打开；仅当前顶层对话框内来源可打开；Monaco 非模态 find widget 不触发屏障 |
| MU-51 | 引用到对话 | 追加 `> ` 引用到草稿且不发送；对话切换后引用失败并提示 |
| MU-52 | 剪贴板 | 复制 / 剪切 / 粘贴 / 粘贴为纯文本走既有 IPC 通道；1 MiB 上限；先读后校验再写；迟到结果不落盘 |
| MU-53 | 编辑器操作子菜单 | 动作列表精确等于方案 §4.3 白名单中 `isSupported()` 的子集（顺序与中文标签固定）；自定义动作（如 `Fixture editor action`）不出现；`executeAction` 收到 id 且 `assertCurrent` 失败时不调用；**只读编辑器仍显示该项**，仅列非变更动作（查找替换），空则禁用空态；`editor.context` 能力与改造前一致 |
| MU-54 | Monaco 右键 | `contextmenu: false` 生效；编辑器内右键只出现自绘菜单；不出现 `.monaco-menu` |
| MU-55 | API Key 输入框 | 右键出现统一文本菜单（不可复制 / 不可引用，其余按能力）；不出现原生菜单；不出现第二个菜单 |
| MU-56 | 优先级 | 文本来源嵌套在组件右键触发器内时只出现文本菜单；非文本目标仍可打开组件右键菜单 |
| MU-57a | 接入阶段 | 右键交互期间主进程文本菜单 IPC handler 调用计数保持 0（wrapper 计数）；渲染层 `show` / `cancel` 走 store |
| MU-57b | 删除阶段 | 源码扫描：`desktop/shared/ipc.ts` 无三个成员、`desktop/preload/index.ts` 无三个方法、`desktop/main/index.ts` 不注册三个 `ipcMain.handle`；渲染层 `typeof window.desktop.showTextContextMenu === 'undefined'` 等；主进程 `ipcMain._invokeHandlers?.has(channel) === false`（Electron 变更时回退源码扫描） |

### 4.1 能力矩阵期望基线（MU-41）

| 来源 | kind | quote | undo/redo | cut | copy | paste/pastePlain | delete | selectAll | editor.context |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 普通 input（有选区） | input | ✔ | 依 `queryCommandEnabled` | 依 `queryCommandEnabled('cut')` | ✔ | ✔ | ✔（有选区） | ✔ | ✘ |
| 只读 input | input | ✔ | ✘ | ✘ | ✔ | ✘ | ✘ | ✔ | ✘ |
| 禁用结构化 date/time input | input | 依选区 | ✘ | ✘ | 依选区 | ✘ | ✘ | ✘ | ✘ |
| password | input | ✘ | 依 `queryCommandEnabled` | ✘ | ✘ | ✔ | 依选区 | ✔ | ✘ |
| API Key（password + `data-desktop-clipboard="api-key"`） | input | ✘ | 依 `queryCommandEnabled` | ✘ | ✘ | ✔ | 依选区 | ✔ | ✘ |
| textarea | input | ✔ | 依 `queryCommandEnabled` | 依 `queryCommandEnabled('cut')` | ✔ | ✔ | ✔ | ✔ | ✘ |
| contenteditable（true / plaintext-only） | input | ✔ | 依 `queryCommandEnabled` | 依 `queryCommandEnabled('cut')` | ✔ | ✔ | ✔ | ✔ | ✘ |
| 预览 `[data-text-preview]` | preview | ✔ | ✘ | ✘ | ✔ | ✘ | ✘ | ✔ | ✘ |
| Monaco 可编辑 | editor | 依选区 | `canUndo/canRedo` | 依选区且非只读 | 依选区 | ✔ | 依选区且非只读 | ✔ | ✔ |
| Monaco 只读 | editor | 依选区 | ✘ | ✘ | 依选区 | ✘ | ✘ | ✔ | ✔ |

「依 …」项取决于 Chromium 实际行为，必须在 fixture 中固化为具体布尔值并在 Chromium 版本变更时更新；不得以「与改造前相同」作为唯一断言。

## 5. 全局原生菜单抑制与静态扫描（P0）

| ID | 用例 | 预期 |
| --- | --- | --- |
| MU-60 | 非文本区域右键（浏览器层） | `contextmenu` 事件 `defaultPrevented === true`；无自绘菜单处不弹任何菜单（**浏览器层不证明 OS 原生菜单不存在**，见 MU-64 / MU-65a） |
| MU-61 | 组件右键菜单 | `SidebarTree` 三处右键菜单仍可打开 |
| MU-62 | 文本区域 | 文本来源仍打开自绘菜单 |
| MU-63 | 录制态与 inert | 目标位于 `[data-desktop-recording="true"]` 或 `inert` / `aria-hidden` 子树内时，右键 / `ContextMenu` 键 / `Shift+F10` 均不打开任何自绘菜单，**且 `contextmenu` 必须 `defaultPrevented === true`**；录制输入框的按键录制不受影响；解除后恢复 |
| MU-64 | 主进程 AST 扫描 | TypeScript AST 遍历 `desktop/main/**/*.ts`：**不存在任何 `Menu` 实例的 `.popup(...)` 调用**（含链式与变量持有两种形态，以 `root-relocation-window.ts:102` 为负向样本证明可检出）；只允许 `setApplicationMenu(...)`（系统菜单栏）与辅助窗口 `setMenu(...)` / `setMenu(null)` |
| MU-65a | Electron 层 · macOS | 真实 Electron 中 hook `Menu.prototype.popup` 计数：文本右键、组件右键、子菜单、应用内菜单交互期间计数始终为 0（macOS 系统菜单栏不计入） |
| MU-65b | Windows 专属路径 | 由 MU-64 静态扫描 + MU-92 / MU-95 平台模拟用例覆盖；实机未执行项见 MU-108 |
| MU-66 | 文本菜单 IPC | 主进程不再注册文本菜单相关 handler（见 MU-57b） |

## 6. 全部下拉 / 右键 / 手写浮层 / 世界线叙事线（P1）

| ID | 用例 | 预期 |
| --- | --- | --- |
| MU-70 | Base UI 调用点 | 静态清单扫描：所有调用点使用统一组件，自定义 `className` 在白名单内（`w-*` / `min-w-*` / `p-0` 仅在允许清单）；每种自定义模式至少一个浏览器计算样式夹具落在统一令牌 |
| MU-82a | `foreshadow/references` | 子菜单统一类；hover 打开 / 关闭延迟、禁用态保留 |
| MU-82b | `ChapterReader` | 设置面板容器套统一容器令牌；内部 `ReaderFontPicker` 为菜单（见 MU-79） |
| MU-82c | `ItemLevelPicker` | 分组标题、选中态、空态 / 加载态符合规格；多选切换与二次点击取消不变 |
| MU-82d | `ModelChoiceSelect` | 搜索、禁用、空态保留；阴影与圆角落在统一令牌 |
| MU-82e | `sidebar-navigation-state` | 通过 `SidebarTree` 验证 `onShow` 隐藏悬停卡、焦点与抽屉暂停 |
| MU-71 | 手写浮层清单 | §6.3 逐项改用 `MenuSurface` 或统一类；静态扫描：旧类与散值（`rounded-lg` / `rounded-xl` / `shadow-2` / `shadow-lg` / `z-[...]` / 各自 `border-radius`）不再出现在菜单 / 下拉实现中（允许清单明确列出） |
| MU-72 | 世界线事件卡片 `⋯` | 图标槽、危险项、分隔线、↑↓、纵向翻转；**命令行为**：引用到对话 / 引用所选 / 详情 / 编辑 / 复制 / 从此分叉 / 删除 / 删除所选 均正确执行并关闭菜单 |
| MU-73 | 叙事卡片 `⋯` | 同上；只读禁用态保留；复制 / 移动 / 删除 / 展开子卡片行为不变 |
| MU-74 | 世界线右上角 `⋯` | 控件行同高；内嵌下拉层级 3110；**命令行为**：世界线设置打开弹窗、新增世界线 / 时期、时期列表、跨世界连接、时间基准切换、两个复选生效 |
| MU-75 | 事件编辑器选择器 | 类型 / 重要程度 / 角色搜索 / 添加元信息：选中态统一；搜索过滤、禁用已选、空态、关闭回焦不变 |
| MU-76 | 事件时间弹层 | 面板容器令牌；内嵌下拉改值后时间条与模型值更新；取消恢复打开时状态 |
| MU-77 | 聊天输入联想 | `@` 提及、任务参考多选：统一外观；键盘导航、失焦保护、Esc 不复活行为不变 |
| MU-78 | 标签下拉 | 去掉 chip 样式；选中态统一；自定义标签回车添加与长度上限不变 |
| MU-79 | 阅读设置字体列表 | 统一外观；异步下载进度、失败重试、**Esc 先关字体列表再关设置面板且焦点回触发按钮** |
| MU-80 | 选区 AI / live 表格菜单 | 统一外观；删除项危险色；选区保留 |
| MU-81 | 危险项补齐 | `SceneTree`、事件卡片、叙事卡片、live 表格删除项统一危险样式 |
| MU-83 | 非菜单浮层 | 伏笔重叠浮框、进度面板、⌘K 搜索面板仅套容器 / 列表项令牌，不引入菜单定位 / 键盘契约 |
| MU-84 | 页签溢出菜单 | 去掉 `.content-tabs-menu` 样式；单选选中态与关闭按钮行为不变 |
| MU-85 | 手工 Check 迁移 | `ChatPanel` / `ModelPicker` / `SelectionRequestBox` 手工尾部 Check 改为 `selected` / Radio / Checkbox 后，选中态与指示器位置一致 |
| MU-86 | 创建作品 `we-menu` ×3 | AI 起名 / 创建方式 / 标题模式三处均为 `MenuSurface`：两行项 44px、图标顶对齐、图标槽 16px；hover 打开与关闭延迟、↑↓ / Enter / Esc、向上 / 向左翻转、Dialog 焦点约束保留 |
| MU-87 | 侧栏账号菜单 | 主题行位于首行且 Switch 在控件行右对齐（28px）；帮助子菜单间距 4px、翻转、悬停 / 键盘高亮统一；账号菜单命令与主题切换行为保留 |
| MU-88 | 空会话小说选择菜单 | 去掉 `p-0` 后容器内边距 4px；内嵌搜索框 28px / 圆角 4px / 聚焦 `--ring`；搜索过滤、键盘导航、选择与焦点归还保留 |
| MU-89 | `ModelPicker` 双层交互与单选 | 任意时刻仅一个模型项处于选中（✓）；点击子菜单触发器仍选中该模型；展开思考强度子菜单走统一子菜单；`showChevron={false}` 与手工 Check 迁移不改变双层交互 |

## 7. Monaco 内置层与 Windows 菜单（P2）

| ID | 用例 | 预期 |
| --- | --- | --- |
| MU-90 | Monaco 智能提示 / hover / 参数提示 | 真实 Monaco DOM 计算样式：容器圆角 6px、1px 描边、统一阴影、行高 28px、高亮 = 前景 8%、选中 = `--primary`；两主题 |
| MU-91 | Monaco 主题 | 两主题 `defineTheme` 的 `colors` 显式覆盖 `menu.background/foreground/selectionBackground/separator` 与 `editorSuggestWidget.*`、`editorHoverWidget.*` 所需键；允许 `base` 主题名作为继承基底，但不得出现未覆盖的默认视觉颜色 |
| MU-92 | Windows 应用菜单（平台模拟 `win32`） | 标题栏按钮与 `menu.*` 命令打开窗口内自绘菜单；**与主进程 `menuTemplate()` 双树逐项比对**：label、分组、顺序、分隔线、enabled、role 映射一致（role 项按方案执行或隐藏，不得静默丢失）；快捷键仅显示；容器 `role="menu"`、按钮 `data-desktop-menu-button` |
| MU-93 | 命令路由 | 菜单项点击派发 `desktop:command` 渲染层事件：`text.*` 由渲染层输入控件执行（不触发主进程 `text.*` 拒绝）；主进程专属命令走 `window.desktop.command`；`Alt+F/E/V/W/H` 仍可用；`app.menu` / `menu.*` 不再发往主进程弹原生菜单；darwin / linux 下 `menu.*` 为无操作 |
| MU-94 | macOS / Linux 菜单栏 | 系统菜单栏保持；无回归 |
| MU-95 | Windows 重定位窗口 | win32 夹具：点击应用菜单打开自绘菜单且**不发 `command('menu')`**；菜单树与原主进程模板逐项一致；菜单项经白名单 IPC 执行（撤销 / 重做 / 剪切 / 复制 / 粘贴 / 全选 / 缩放 / 全屏 / 最小化 / 关闭 / 关于）；禁用项保持禁用；**未知 id 与未受信任 sender / 过期 owner 一律被拒**（沿用 `trusted(event)` + `assertOwner`）；主进程 Windows `popup` 分支删除由 MU-64 验证 |

## 8. 真实目标系统验收

| ID | 用例 | 预期 |
| --- | --- | --- |
| MU-100 | macOS 真实 Electron · 两主题 | 全部弹出面外观一致；无原生菜单；无原生下拉 |
| MU-101 | 界面缩放 75% / 100% / 150% / 200% | 定位、翻转、滚动正常；文字与图标不裁切 |
| MU-102 | 窗口边缘 | 贴右 / 贴下边缘翻转且距边 ≥ 8px；子菜单右侧不足时向左展开 |
| MU-103 | 右键全覆盖 | 侧栏行显示组件自绘菜单；输入框 / 文本域 / contenteditable / Monaco / 预览 / 聊天消息 / 表格单元格显示文本自绘菜单；API Key / 密码输入框显示受限文本菜单（无复制 / 引用）；既无文本来源又无组件菜单绑定的空白区域不弹任何菜单，且所有 `contextmenu` 均 `defaultPrevented` |
| MU-104 | IME 与异步剪贴板 | 组合态规则用 CDP `Input.imeSetComposition` / 合成事件验证；**目标机无法执行物理 IME 时，验收记录写明「物理 IME 未验证」，不得标为实机通过**；异步剪贴板用主进程读写队列制造延迟，验证 >1 MiB 拒绝与迟到结果不落盘 |
| MU-105 | 关闭重开 | 重启后外观与行为一致；无控制台错误 |
| MU-106 | 截图对照 | 固定数据夹具 + 两主题 + 100% 缩放下按设计稿场景表逐项截图；机器门槛为 MU-01～MU-17 的计算样式 / 几何断言；人工只允许列明差异（字体度量、滚动条），不使用「实现细节」等主观判定 |
| MU-107 | 阶段门 | P0-C 后、P1 后、P2 后各跑一次全量浏览器测试；P2 后跑全量单测 + 浏览器 + Electron |
| MU-108 | Windows 未验证项 | 明确列出未在 Windows 实机验证的项：主进程 `app.menu` / `menu.*` popup 删除、重定位窗口 Windows 分支、Windows 原生快捷键与焦点行为、Windows 安装包启动、Windows 物理 IME / 剪贴板；替代覆盖为 MU-64 静态扫描、MU-92 / MU-93 / MU-95 平台模拟、macOS Electron 共享渲染层用例 |

## 9. 迁移表

### 9.1 原生 `<select>` / `<datalist>`（P0-C）

| 文件 | 迁移 |
| --- | --- |
| `tests/browser/planning-worldline-{dialog,card-edit,workspace,infinite,regression,editor,table-scale,time,empty}.test.ts` | `.selectOption(` 改为 `chooseSelectField`；`locator('select')` 断言改为 `role="combobox"` / `[role="option"]` |
| `tests/browser/{novel-import,novel-import-wizard}.test.ts` | 同上 |
| `tests/browser/revise-current-version.test.ts` | 去掉 `locator('select').count() === 1` 与 `multiple === false` 断言，改为 `SelectField` 断言 |
| `tests/browser/dialog-appearance.test.ts` | `[data-slot="select-content"]` 与 `.desktop-choice-popup` 的旧阴影断言改为统一令牌断言 |
| `tests/unit/{onboarding-editors,onboarding-retry-integration,model-settings}.test.ts` | 虚拟渲染器按 `select` 元素类型查找控件的用例改为按 `SelectField` 触发器查找 |
| `tests/unit/novel-import-scene-identity-ui.test.ts` | 按 `type === 'select'` 与 `aria-label` 前缀「分配 」定位节点的用例（对应 `SceneIdentityDetails.tsx:94,105,107,113`）改为按 `SelectField` 触发器 / `role="combobox"` 与 `aria-label` 查找 |
| `scripts/{smoke-appearance,smoke-image-generation,smoke-application-restore,smoke-application-backup,smoke-work-backup,smoke-toast-style,smoke-onboarding,smoke-models,smoke-conversation-transfer,verify-custom-local-llm,verify-selection-ai,verify-selection-toolbar-width,run-lotm-local-import}.mjs` | `.selectOption(` 改为驱动 `SelectField` |

### 9.2 文本右键菜单（P0-B）

| 文件 | 迁移 |
| --- | --- |
| `tests/unit/text-context-menu.test.ts` | 删除绑定原生 `TextContextMenus` 的用例；改为 store / 会话租约 / 结果 schema / store 契约用例 |
| `tests/unit/input-context-menu.test.ts` | 随 `installInputContextMenu` 删除；API Key 右键由文本菜单用例覆盖 |
| `tests/unit/{input-command-integration-review,desktop-command-controller,native-command-priority,composer-command-review,monaco-command-controller-review}.test.ts` | 删除对 `installInputContextMenu` 的 import / mock；更新 `DesktopCommandController` 的虚拟依赖（store、Host） |
| `tests/unit/clipboard-ipc.test.ts` | 移除 `inputContextStateSchema` / `inputContextMenus` / `desktop:input-context-menu` 依赖与断言，保留剪贴板通道断言 |
| `tests/browser/monaco-text-context.test.ts` | 去掉 `contextmenu: true` 与「打开 Monaco 原生菜单」的 TCM14 断言；改为断言自绘子菜单、白名单与 `executeAction` 双重校验 |
| `tests/browser/text-context-menu.test.ts` | 改为 DOM 驱动（真实右键 → 点击菜单项 / 键盘）；保留能力、取消、IME、模态、引用断言 |
| `tests/browser/{chapter-reader,selection-ai,revise-current-version,api-key-clipboard,works-loading,text-shortcuts,work-menu-items,file-export,markdown-live-clipboard}.test.ts` | 去掉 `showTextContextMenu` / `cancelTextContextMenu` 桩 |
| `tests/helpers/{markdown-live-fixture,worldline-browser-fixture}.ts` | 同上；提供 `chooseMenuItem(id)` |
| `scripts/verify-text-context-menu.mjs`、`scripts/verify-markdown-live-630.mjs`、`scripts/verify-api-key-reveal.mjs`、`scripts/smoke-byok.mjs` | 去掉 IPC 拦截与 `Menu.prototype.popup` hook，改为真实右键后点击自绘菜单项 |

### 9.3 P1 / P2

| 文件 | 迁移 |
| --- | --- |
| `tests/browser/work-entry-dialog.test.ts` | `.we-menu` / `.we-menu-up` / `.we-menu-row` 选择器与旧 ring 阴影断言改为 `MenuSurface` / 统一类 |
| `tests/browser/content-tabs.test.ts`、`tests/browser/content-tabs-preparation.test.ts`、`scripts/verify-content-tabs.mjs` | **保留 `content-tabs-menu-trigger` / `-row` / `-close` 作为结构钩子类名**（供测试与脚本定位），其样式改由统一类提供；断言从旧样式值改为统一令牌 |
| `tests/browser/{caption-alignment,chat-caption-safe-area}.test.ts` | Windows 菜单按钮不再产生 `app.menu` 桥命令，改为断言打开自绘应用菜单 |
| `tests/browser/root-relocation-screen.test.ts` | 断言点击菜单按钮不发 `command('menu')`、打开自绘菜单 |
| `tests/unit/{root-relocation-window,root-relocation-100-review}.test.ts` | RW33-09 / RL100-07 从「Windows 原生 popup 固定动作」改为「渲染层自绘菜单结构 + 主进程白名单动作，不再存在 popup」 |
| `scripts/verify-create-mode-626.mjs`、`scripts/verify-defer-title-627.mjs` | `.we-menu` / `.we-menu-up` / `.we-ai .we-menu` 选择器与旧阴影断言改为 `MenuSurface` / 统一类 |
| `scripts/verify-plot-template-library.mjs` | 不再 hook 原生 `popup` 点击「文件 → 模板与提示词」，改为驱动应用菜单宿主 |

## 10. 不纳入

Tooltip、对话框、Toast、悬停信息卡 / 预览卡、原生文件与消息对话框、`window.confirm`、macOS 系统菜单栏与 Linux 窗口菜单栏、维护窗口与收件箱恢复窗口菜单、`CreateNovelDialog` 的 `TagPopup`。
