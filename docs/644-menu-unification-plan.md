# 644 菜单 / 下拉框 / 弹出菜单统一风格 · 技术方案（v3）

> 状态：**已按两轮独立审核修订，待复审**。调研：`docs/644-menu-unification-research.md`；设计稿：`design/menu-unification/index.html`；批准登记：`docs/implementation-boundaries.md` `USER-2026-12-15-MENU-UNIFICATION`。
> 审核：v1 `docs/644-menu-unification-plan-review.md`（13 条）；v2 复审 `docs/644-menu-unification-plan-review-2.md`（N1–N9）。本版逐条处理。
> 用例：`docs/644-menu-unification-test-cases.md`。实现按 P0 → P1 → P2 分阶段，每阶段独立验证。

## 1. 批准配置与修订登记

### 1.1 批准配置（实现依据）

| 项 | 决定 |
| --- | --- |
| 风格来源 | 唯一一套自绘基元（容器 + 列表项 + 状态），禁止系统原生菜单与原生 `<select>` 下拉 |
| 容器 | `--popover` 底、1px `--border`、圆角 6px、内边距 4px、两层中性阴影、最小宽 120px / 最大 360px、`max-height: min(可用高度, 60vh)` |
| 列表项 | 最小行高 28px、内边距 `0 8px 0 6px`、图标槽 16px、图标—文字 8px、项圆角 4px、字号 14px |
| 状态 | 悬停/键盘高亮 = 前景色 8%；按下 12%；选中 = `--primary` + 右侧 ✓（单选多选同一表现）；危险 = `--destructive`（悬停底 = 危险色 12%，上方必有分隔线）；禁用 = 40% 不透明度、无高亮 |
| 分隔线 | 1px `--border`，通栏（`margin: 4px -4px`），上下各 4px |
| 图标槽 | 同一菜单内任一项有图标则全部保留 16px 槽；整份菜单无图标则不保留 |
| Q1 | 系统菜单栏（macOS 顶部 / Linux 窗口菜单栏）不纳入；**窗口内全部自绘**（含 Windows `app.menu` / `menu.*` 与 Windows 重定位窗口的窗口内菜单） |
| Q2 | Monaco 内置弹层用 `defineTheme` colors + CSS 覆盖套统一令牌，不替换为 React 自绘 |
| Q3 | 悬停信息卡 / 预览卡不纳入，仅其内部列表菜单纳入 |
| Q4 | 文本菜单「编辑器操作」改为统一风格子菜单，不再调起 Monaco 自带菜单；**能力矩阵不变**（只读编辑器仍显示该项） |
| Q5 | 见「图标槽」 |
| Q6 | 三阶段：P0 令牌 + 基元 + 文本右键菜单 + 原生 `<select>`；P1 全部下拉菜单 / 右键菜单 / Select / 手写浮层 / 世界线叙事线；P2 Monaco 内置层 + Windows 应用菜单 + 重定位窗口 |
| Q7 | 原生文件 / 消息对话框与 `window.confirm` 不纳入 |
| Q8 | 密度按图一实测（28px 行高 / 14px 字号 / 16px 图标） |

### 1.2 对调研 / 设计稿的修订登记

| # | 修订 | 依据 |
| --- | --- | --- |
| R1 | 层级令牌由「菜单 100、子菜单 110、菜单内提示 120」改为 **3100 / 3110 / 3120** | 100 低于 Monaco `context-view`（2576）与悬停信息卡（3000），菜单会被遮挡；3100 高于二者、低于 Sonner（999999999）。已同步调研 §6.1 与设计稿规格表 |
| R2 | 图标槽统一 **16px** | 调研 Q5 文字 18px 与批准配置 / 图一实测冲突，以批准配置为准 |
| R3 | Windows 重定位窗口的**窗口内**原生菜单纳入 P2 自绘 | Q1「窗口内全部自绘」；`desktop/main/root-relocation-window.ts:102,147`。维护窗口与收件箱恢复窗口非 macOS 为 `setMenu(null)`、macOS 为系统菜单栏，登记为范围外 |
| R4 | `SearchPalette`（⌘K）判定为命令面板 | 只套容器与列表项令牌，不按锚定菜单改造 |
| R5 | 「编辑器操作」能力矩阵不变：只读编辑器仍显示该项，子菜单仅列非变更动作（查找替换），过滤后为空时显示禁用空态 | Q4 只要求改为统一风格子菜单；调研 §7 要求能力判定原样保留，用例 MU-41 要求能力矩阵逐项相同 |

## 2. 架构决策

### 2.1 单一风格来源

1. **CSS 基元**：`src/app/globals.css` 新增 `--menu-*` 令牌与 `.ui-menu*` 类（`@layer components`），双主题取值。
2. **组件层**：`src/components/ui/{dropdown-menu,select,context-menu}.tsx` 改用上述类；新增 `menu-surface.tsx`（手写浮层）、`select-field.tsx`（原生 select 替代）、`suggest-field.tsx`（自由文本联想）。

### 2.2 层级

`--z-menu: 3100`、`--z-submenu: 3110`、`--z-menu-tooltip: 3120`（R1）。Base UI 包装、`MenuSurface`、文本菜单宿主、应用菜单宿主统一使用；P1 迁移手写浮层时逐个替换现有散值。

### 2.3 图标识别与图标槽

图标识别按 DOM 位置与元素类型判定：

- 图标 = 列表项的**首个子元素**为 `svg` / `img` / `.ui-menu-icon`（含被自定义组件包裹时显式加 `.ui-menu-icon`）。
- 右侧指示器（`.ui-menu-indicator`）、快捷键（`.ui-menu-shortcut`）、子菜单箭头（`.ui-menu-sub-arrow`）**不计入图标**。
- 现有 Base UI 的 checkbox / radio 指示器是 `<span>`、Select 项首子元素是 `ItemText` 的 `<span>`，不会被误判。

```css
.ui-menu:has(.ui-menu-item > svg:first-child, .ui-menu-item > img:first-child, .ui-menu-icon)
  .ui-menu-item:not(:has(> svg:first-child, > img:first-child, .ui-menu-icon))::before { content: ""; width: 16px; flex: none; }
```

需显式加 `.ui-menu-icon` 的调用点（P1 逐个处理）：`ProviderLogo`（`src/components/chat/provider-logos.tsx:11-14`，已收录供应商渲染 `<img>`）用于 `ModelPicker.tsx:171,194`、`SelectionRequestBox.tsx:187,228,230`、`RevisionComposer.tsx:288`、`ChatPanel.tsx:2310`；`MentionItemVisual`（`MentionPopup.tsx:35-64`，有头像时渲染 `<img>`）用于 `ChatPanel`、`RevisionComposer`、`SelectionRequestBox`。

手工尾部 `<Check />` 表示选中态的调用点（`ChatPanel.tsx:2037,2046,2057`、`ModelPicker.tsx:178,195,215`、`SelectionRequestBox.tsx:228,232` 等）改为 `DropdownMenuItem selected`（渲染 `.ui-menu-indicator` + `data-selected`）或改用 `RadioItem` / `CheckboxItem`。

### 2.4 状态映射（Base UI 1.8.0 实际属性）

| 状态 | 属性 | 统一表现 |
| --- | --- | --- |
| 高亮（悬停 / 键盘） | `data-highlighted` | 前景色 8% 底；不再依赖 `focus:` |
| 禁用 | `data-disabled` | 40% 不透明度、无高亮、不可点击 |
| 选中 | Select `data-selected`；Menu `CheckboxItem` / `RadioItem` `data-checked`；普通项 `selected` 属性 → `data-selected` | `--primary` 文字与图标 + 右侧 ✓ |
| 子菜单展开 | `data-popup-open` | 与高亮同底 |
| 危险 | `variant="destructive"` → `data-variant="destructive"` | `--destructive` 文字与图标，悬停底 = 危险色 12% |

### 2.5 规格全集

| 部件 | 取值 |
| --- | --- |
| 容器 | `--popover` / `--popover-foreground`；1px `--border`；圆角 6px；内边距 4px；`--menu-shadow`；最小宽 120px、最大 360px；**下拉默认贴合触发器宽度（不小于最小宽）**；`max-height: min(可用高度, 60vh)`；纵向滚动 + `overscroll-behavior: contain`；100ms 淡入 + 95%→100% 缩放 |
| 列表项 | 最小行高 28px；内边距 `0 8px 0 6px`；图标槽 16px；图标—文字 8px；项圆角 4px；字号 14px；不可选中；光标 default；超长省略 |
| 两行项 | `.ui-menu-item[data-two]`：最小行高 44px；主标题 14px；说明 12px `--muted-foreground`；图标顶部对齐；上下内边距 7px |
| 分组标题 | `.ui-menu-label`：12px `--muted-foreground`；内边距 `6px 8px 4px`；不可点击 |
| 分隔线 | `.ui-menu-separator`：1px `--border`；`margin: 4px -4px`（通栏）；首尾与相邻重复由 CSS 归一化隐藏（`.ui-menu > .ui-menu-separator:first-child`、`:last-child`、相邻两条中的后一条 `display: none`），调用点无需自行保证 |
| 子菜单箭头 | `.ui-menu-sub-arrow`：16px `--muted-foreground`；子菜单与父项间距 4px（`sideOffset: 4`，`alignOffset: -4`） |
| 快捷键 | `.ui-menu-shortcut`：12px `--muted-foreground`；只显示不注册加速键 |
| 菜单内搜索框 | `.ui-menu-search`：高 28px；圆角 4px；边框 `--input`；聚焦 `--ring` |
| 菜单内控件行 | `.ui-menu-row`：与列表项同高 28px；控件右对齐 |
| 空态 / 加载态 | `.ui-menu-empty`：居中 13px `--muted-foreground`；内边距 16px |

### 2.6 定位、关闭与键盘

- portal 到 `document.body`，`position: fixed`，视口内翻转（左 / 上），子菜单与父项间距 4px。
- **关闭源分两类**：
  - `MenuSurface`、文本菜单宿主、应用菜单宿主：外部 `pointerdown`、`Escape`、窗口 `blur`、页面滚动（菜单内部滚动不触发）、路由 / 会话切换、模态对话框屏障。
  - Base UI 包装（`ui/dropdown-menu` / `ui/select` / `ui/context-menu`）：沿用 Base UI 自身 dismiss 行为（`Escape` + 外部按下），**不新增**窗口失焦 / 页面滚动关闭。
- 键盘：↑↓ 循环、Home/End、Enter/Space 激活、→ 展开子菜单、← 收起、Esc 关闭并把焦点还给触发器；文本区 `ContextMenu` 键与 `Shift+F10` 打开。

### 2.7 与既有机制的契约

- **内容抽屉**：`MenuSurface` / `SelectField` / `suggest-field` / 文本菜单宿主接入 `useContentDrawerInteraction` / `useContentDrawerPopup`，抽屉暂停时 `inert` + `aria-hidden` + 禁用交互。
- **命令运行时**：菜单容器保留 `role="menu"`（下拉 `role="listbox"`）；`data-desktop-menu-button` **只加在 Windows 应用菜单按钮与重定位窗口菜单按钮上**（避免改变普通下拉触发器的命令目标记忆，`command-runtime.ts:45-50`）。
- **焦点**：关闭后焦点归还触发器；文本菜单关闭后焦点与选区保持在原来源。

## 3. P0-A：统一基元与组件层

### 3.1 CSS（`src/app/globals.css`）

令牌：`--menu-shadow`（宣纸 `0 2px 6px rgba(96,74,38,.10), 0 16px 40px -12px rgba(96,74,38,.30)`；玄墨 `0 2px 6px rgba(0,0,0,.45), 0 16px 40px -12px rgba(0,0,0,.75)`）、`--menu-highlight`（前景 8%）、`--menu-pressed`（12%）、`--menu-radius: 6px`、`--menu-item-radius: 4px`、`--menu-item-height: 28px`、`--menu-icon: 16px`、`--z-menu` / `--z-submenu` / `--z-menu-tooltip`。

类：`.ui-menu`、`.ui-menu-item`（`[data-two]` / `[data-selected]` / `[data-variant="destructive"]` / `[data-disabled]` / `[data-highlighted]`）、`.ui-menu-icon`、`.ui-menu-indicator`、`.ui-menu-label`、`.ui-menu-separator`、`.ui-menu-shortcut`、`.ui-menu-sub-arrow`、`.ui-menu-search`、`.ui-menu-row`、`.ui-menu-empty`。

清理项：`data-inset:pl-7` 等旧类与 `rounded-lg` / `shadow-md` / `ring-1` / `p-1` / `focus:bg-accent` 全部移除；`SelectGroup` 现有 `p-1` 改为 0。

### 3.2 组件层

| 文件 | 改动 |
| --- | --- |
| `ui/dropdown-menu.tsx` | 全部部件改用 `.ui-menu*`；Item 新增 `selected`；Checkbox / Radio 指示器移到右侧并按 `data-checked` 着色；`SubContent` 默认 `sideOffset: 4`、`alignOffset: -4`；保留 `showChevron`（含 `ModelPicker` 的「子触发器可点击选中」两层交互）与抽屉暂停 |
| `ui/select.tsx` | Content 补容器内边距；Group 去内边距；Item 指示器右侧；保留 `alignItemWithTrigger` 与抽屉暂停 |
| `ui/context-menu.tsx` | Content 用 `.ui-menu`；补 `side` / `align` / `sideOffset` 透传 |
| `ui/menu-surface.tsx`（新） | `MenuSurface`（portal + 定位翻转 + 关闭源 + 键盘导航 + 抽屉暂停）、`MenuItem`（`selected` / `two` / `destructive` / `disabled` / `sub`）、`MenuSeparator`、`MenuLabel`、`MenuRow`、`MenuSearch`、`MenuEmpty` |
| `ui/select-field.tsx`（新） | Props：`id`、`triggerRef`、`value`、`onValueChange`、`options: {value, label: ReactNode, disabled?, group?}[]`、`placeholder`、`disabled`、`size?: 'sm' \| 'default'`（触发器高 28px / 32px，与 `ui/select` 现状一致）、`className`、`ariaLabel`、`ariaDescribedBy`、`onBlur`、`align`；触发器 `role="combobox"` + `aria-expanded`，键盘与关闭沿用 Base UI Select 契约 |
| `ui/suggest-field.tsx`（新） | 自由文本 + 候选联想（替代 `<datalist>`）：输入框 + `MenuSurface` 候选列表，允许不在候选中的自由文本 |

## 4. P0-B：文本右键菜单自绘

### 4.1 保留不动

`text-context-selection.ts`、`text-quote-target.ts`、`text-context-modal.ts`、`monaco-text-context.ts` 的模型 / 选区快照与 `assertCurrent`、`text-context-menu.ts` 的 IME 组合态降级、取消语义与命令执行。

**分组按批准设计重排**（不照搬主进程旧模板——旧模板在「删除」前另起分隔线）：引用到对话 ｜ 撤销 / 重做 ｜ 剪切 / 复制 / 粘贴 / 粘贴为纯文本 / 删除 / 全选 ｜ 编辑器操作；`preview` 无撤销 / 重做。

**快捷键文本**：取 `bindingsFor(command, overrides)[0]`（主绑定），无绑定不显示；覆盖取 `shortcutNamespace(platform)`；只显示、不注册加速键。

### 4.2 菜单会话租约（v2 复审阻断 N1）

按事件目标豁免不可行：菜单打开后焦点仍在来源控件（菜单项 `onMouseDown preventDefault`），键盘事件 `target` 是来源而非菜单宿主；`nativePointer`（`text-context-menu.ts:17-23`）还会在点击菜单项时清空 `nativeSource`，使禁用原生控件来源的 `assertCurrent` 失败。因此改为**会话租约**：

- `installTextContextMenu` 增加 `menuHost?: { contains(target: EventTarget | null): boolean }` 选项与内部 `menuSession` 标志；`menuSession` 在调用 `options.show(request)` 前置位、`await` 返回后立即清除（在 `assertCurrent` 与命令执行之前）。
- **键盘优先级（硬性实现约束，F1）**：文本菜单会话期间焦点留在来源控件，因此 `DesktopCommandController` 的 `window` 捕获 `keydown`（`DesktopCommandController.tsx:160`）会先于菜单处理并可能消费 Enter / ArrowDown（composer 作用域 `ai.send` 默认 Enter、mention 绑定 ArrowDown/ArrowUp/Tab）。必须同时满足：① `TextContextMenuHost` 在 `DesktopApp` 中**挂载在 `DesktopCommandController` 之前**（其 `window` 捕获监听先注册，处理导航键时 `preventDefault()` + `stopPropagation()`）；② `DesktopCommandController` 在文本菜单会话期间（store 暴露 `textContextMenuSessionActive()` 或目标位于 `[data-text-context-menu]` 内）**直接 return 不处理键盘**。二者缺一不可。
- **会话标识（F6）**：会话豁免以当前 `pending` / `requestId` 标识而非单一布尔；`await options.show()` 返回后**仅当仍是当前请求**才清除豁免，避免重入 `open()` 时旧 `await` 的微任务误清新会话。
- 会话期间 `changed(event)` 的规则：
  - `pointerdown` / `mousedown` / `focusin` / `scroll`：目标在宿主内 → 忽略（不取消、不重置 `nativeSource`）；目标在宿主外 → 取消。
  - `keydown`：全部忽略（宿主在 `window` 捕获阶段先处理导航键并 `preventDefault` + `stopPropagation`，Esc 由宿主显式取消）；`ContextMenu` / `Shift+F10` 打开逻辑在会话期间跳过。
  - `input` / `selectionchange` / `compositionstart` / `compositionend`：保持原规则（取消），因为它们代表来源真的变了。
  - 窗口 `blur`、`contextIdentity` 变化：保持原规则（取消）。
- 会话期间 `nativePointer` 对宿主内事件直接返回，不改动 `nativeSource`。
- **焦点模型**：焦点留在来源控件，菜单不抢焦点（保证选区与 `ownsNative()`）；宿主键盘监听注册在 `window` 捕获阶段（早于 document 捕获）。
- **优先级与全局抑制**：`contextmenu` 捕获监听对所有目标 `preventDefault()`；识别到文本来源时 `stopPropagation()`（避免与组件右键菜单叠出两个菜单）；未识别到文本来源时不阻断传播，组件右键菜单照常打开；`[data-desktop-recording]` / `inert` / 模态屏障区域不打开菜单但仍 `preventDefault()`。
- 新增状态机单测与浏览器用例：菜单内点击 / ↑↓ / Enter / 内部滚动不取消；菜单外 `pointerdown` 取消；Esc 取消并归还焦点；右键打开后 ArrowDown / Enter 生效；`ContextMenu` 键打开后导航生效；禁用原生控件右键点击菜单项仍可执行。

### 4.3 协议、Monaco 动作白名单与校验（v2 复审 N4）

- `TextContextCapture` 增加 `editorActions?(): {id: string; label: string}[]` 与 `executeAction?(id: string, assertCurrent: () => void): void | Promise<void>`。
- 请求类型增加可选 `editorActions`；结果增加可选 `action`。合法形态只有两种：`command` 非空且无 `action`，或 `command` 为 `null` 且 `action` 非空；其余（两者皆空、两者皆非空）视为无效并走 `onError`。schema 用 `refine` 落实该互斥；`open()` 的结果分支由 `if (result.requestId !== id || !result.command) return` 改为同时接受 `action`（`action` 非空时走 `executeAction`）。
- **保留渲染层结果校验**：`desktop/shared/text-context-menu.ts` 的 `textContextResultSchema` 扩展可选 `action`（仍 `.strict()`），`src/lib/desktop/text-context-menu.ts:67` 继续 `parse`；`TextContextRequest` / `TextContextResult` 类型保留；删除主进程 IPC 对 request schema 的使用点。strict schema 单测改为覆盖扩展后的结果 schema。
- **双重校验**：`monaco-text-context.ts` 的 `executeAction` 内再次校验 `id` 属于当前 `editorActions()` 列表且 `editor.getAction(id)?.isSupported()`，再 `assertCurrent()` 后 `run(id)`。
- 动作白名单：`editor.action.formatDocument` 格式化文档、`editor.action.commentLine` 切换行注释、`editor.action.moveLinesUpAction` / `moveLinesDownAction` 上移 / 下移行、`editor.action.copyLinesDownAction` 向下复制行、`editor.action.deleteLines` 删除行、`editor.action.indentLines` / `editor.action.outdentLines` 增加 / 减少缩进、`editor.action.insertLineAfter` / `editor.action.insertLineBefore` 下方 / 上方插入行、`editor.action.transpose` 转置字符、`editor.action.startFindReplaceAction` 查找替换。
- **能力矩阵不变（R5）**：`editor.context` 仍按改造前判定；只读编辑器只列非变更动作（查找替换），过滤后为空时子菜单显示禁用空态，不隐藏该菜单项。
- 不调起 `editor.action.showContextMenu`；`MonacoMarkdownEditor` 设 `contextmenu: false`。

### 4.4 两阶段删除与连带文件（v1 重要 6、7；v2 复审 N5）

1. **接入**：新增 store + `TextContextMenuHost`，`DesktopCommandController` 把 `show` / `cancel` 接到 store（含 `menuHost`）；主进程 IPC 与 preload 暂留但不再被调用。跑通 P0 验收（含真实 Electron）。
2. **删除**：验收通过后物理删除并同步全部连带文件。

生产删除清单：`desktop/main/text-context-menu.ts`、`desktop/main/input-context-menu.ts`、`desktop/main/index.ts`（`InputContextMenus` / `TextContextMenus` import 与实例、三个 IPC handler、相关 schema import）、`desktop/preload/index.ts`（三个 API）、`desktop/shared/ipc.ts`（`DesktopBridge` 三个成员）、`desktop/shared/input-context-menu.ts`、`src/lib/desktop/input-commands.ts` 的 `installInputContextMenu`（死代码；API Key 右键走统一文本菜单，既有 `apiKey` 能力限制保留）。

测试与脚本同步（完整清单见 §9.1）：除 v2 已列文件外，补 `tests/unit/{input-command-integration-review,desktop-command-controller,native-command-priority,composer-command-review,monaco-command-controller-review}.test.ts`（mock / import `installInputContextMenu`）、`tests/unit/clipboard-ipc.test.ts`（import `inputContextStateSchema`）、`tests/browser/monaco-text-context.test.ts`（TCM14 绑定旧 `editor.context` 行为）。

## 5. P0-C：原生 `<select>` / `<datalist>` 替换

- 57 个 `<select>`（14 个文件）+ 1 个 `<datalist>`（`src/components/content/character-fields.tsx`，第 15 个文件）。
- `<select>` → `SelectField`；`<datalist>` → `suggest-field`（保留非候选自由文本）。
- 逐处保留：默认值与占位、禁用项、`<optgroup>` 分组、缩进与状态后缀、弹层内再开下拉、`id` / `ref` / `aria-*` 关联。
- 迁移后清理旧 select 样式：**PostCSS AST 扫描 `src/**/*.css`——纯 `select` 规则整条删除；混合选择器（选择器列表 / `:is()` / `:not()` 参数中含 `select`）只移除 `select` 分支，保留其余控件样式**；`SelectField` 触发器需要的通用样式（不可选中文本、`-webkit-app-region: no-drag`、focus-visible）改挂到触发器类。已知位置（21 条规则）：`src/app/desktop.css:14,183,292,331,367`；`src/components/content/planning/planning.module.css:9,25,521,535,683,732`；`src/components/content/planning/worldline/worldline.module.css:23,28,34,36`；`src/components/desktop/novel-import-pdf-pages.css:2,3`；`src/components/desktop/novel-import.css:7,11,32`。
- 验收：源码级扫描 `src` 内 `<select` / `<datalist` 为 0；逐界面 DOM 断言为 0。

## 6. P1：全部下拉 / 右键 / Select / 手写浮层 / 世界线叙事线

### 6.1 Base UI 调用点

DropdownMenu 25 处、Select 19 处、右键 3 处、Combobox 1 处随 §3.2 获得统一外观；逐处复查自定义 `className` 与内嵌控件；手工尾部 `<Check />` 按 §2.3 迁移；`ProviderLogo` / `MentionItemVisual` 按 §2.3 加 `.ui-menu-icon`；`ModelPicker` 保留「子触发器可点击选中 + `showChevron={false}`」两层交互。

### 6.2 直用 Base UI（逐个处理）

| 位置 | 处理 |
| --- | --- |
| `foreshadow/references.tsx:73-102` | 改用 `ui/dropdown-menu` 或套 `.ui-menu*`；保留 hover 打开 / 关闭延迟与禁用态 |
| `content/ChapterReader.tsx:159-175` | 面板容器套统一容器令牌；内部 `ReaderFontPicker` 列表按菜单处理 |
| `content/ItemLevelPicker.tsx:257-312` | 列表部分套 `.ui-menu*`（分组标题、选中态、空态 / 加载态） |
| `desktop/ModelChoiceSelect.tsx:18-32` | 改用统一类；保留搜索、禁用、空态 |
| `layout/sidebar-navigation-state.tsx:24-43` | 保留 `onShow` / 焦点 / 抽屉暂停 |

### 6.3 手写浮层逐项清单

| 位置 | 处理 |
| --- | --- |
| 世界线事件卡片 `<details>` 菜单（`EventCard.tsx:253`） | `MenuSurface`；图标槽、危险项、分隔线、↑↓、纵向翻转 |
| 事件编辑器 `edPop`（类型 / 重要程度 / 角色搜索 / 添加元信息） | `MenuSurface`；选中态 = `--primary` + 右侧 ✓ |
| 事件时间弹层壳（`EventTimePicker.tsx:232`） | 面板容器套统一容器令牌；内嵌下拉为 `SelectField` |
| 叙事卡片菜单（`PlanningWorkspace.tsx:981`） | `MenuSurface`；危险项、键盘导航 |
| 世界线右上角 `⋯`（`PlanningWorkspace.tsx:2495`） | `MenuSurface`；控件行同高；内嵌下拉层级 3110 |
| 创建作品 `we-menu` ×3（`WorkEntryDialog.tsx`） | `MenuSurface`；两行项 `[data-two]`；保留 hover 打开与键盘 |
| 聊天 `@` 提及（`MentionPopup.tsx`） | `MenuSurface`；保留键盘导航与 `onMouseDown preventDefault` |
| 任务参考多选（`TaskReferenceInput.tsx`） | `MenuSurface`；多选选中态统一 |
| 主题标签下拉（`ThemePanel.tsx:333-406`） | `MenuSurface`；去掉 chip 样式 |
| 阅读字体列表（`ReaderFontPicker.tsx`） | `MenuSurface`；保留异步进度、失败重试、Esc 层级 |
| 选区 AI 标题级别（`SelectionFormatRow.tsx`） | `MenuSurface`；保留 `onMouseDown preventDefault` |
| 选区 AI「更多 AI 修改」（`SelectionAiRow.tsx`） | 两行项 `[data-two]` |
| live 表格 `⋯` 菜单（`live/table/widget.ts:478`） | 统一类；删除项改危险色 |
| 伏笔重叠选择浮框（`use-editor-references.tsx:71`、`preview-references.tsx:194`） | 浮框壳套统一容器令牌；内部菜单按 §6.2 |
| 进度面板任务列表（`chat/ProgressPanel.tsx:272`） | 信息列表而非菜单：仅套容器与列表项令牌，维持现层级并登记 |
| ⌘K 搜索面板（`chat/SearchPalette.tsx`） | 仅套容器与列表项令牌（R4） |
| 页签溢出菜单（`ContentTabs.tsx:184`） | 去掉 `.content-tabs-menu` 自定义样式 |

### 6.4 危险项补齐

`SceneTree.tsx`、事件卡片、叙事卡片、live 表格的删除项统一为危险样式。

## 7. P2：编辑器内置层与 Windows 菜单

### 7.1 Monaco 内置弹层

`monaco-setup.ts` 的 `defineTheme` 增加 `menu.*`、`editorSuggestWidget.*`、`editorHoverWidget.*` 颜色；`globals.css` 增加 `.monaco-menu`、`.suggest-widget`、`.parameter-hints-widget`、`.monaco-hover` 覆盖（圆角 6、1px 描边、统一阴影、行高 28、高亮 = 前景 8%、选中 = `--primary`）。只改颜色与尺寸。

### 7.2 Windows 应用菜单自绘（v2 复审阻断 N2）

- 新增 `src/components/desktop/AppMenuHost.tsx`：用 `desktopMenu(platform, overrides)` 生成菜单树，`.ui-menu*` 渲染；容器 `role="menu"`；仅 Windows 菜单按钮加 `data-desktop-menu-button`。
- **触发**：`WindowControls.tsx:20` 改为打开本组件状态，不再调用 `window.desktop.command("app.menu")`；主进程删除 `app.menu` 特判（`desktop/main/index.ts:1017`）与 `menu.*` 分支（`:1024-1026`）。`app.menu` / `menu.*` 从 `DesktopCommandController` 的 `nativeCommands` 移除，改为渲染层命令：`bootstrap.platform === 'win32'` 时打开 `AppMenuHost` 对应分组，darwin / linux 为无操作（系统菜单栏承担）。`commands.json` 的命令 id 与绑定不变。
- **菜单项执行**：统一 `window.dispatchEvent(new CustomEvent("desktop:command", { detail: id }))`，走既有渲染层命令通道——`text.*` 由渲染层输入控件执行（主进程 `executeCommand(id, true)` 会拒绝 `text.*`，`desktop/main/index.ts:897,1021-1023`），主进程专属命令由 `DesktopCommandController` 的 `nativeCommands` 映射到 `window.desktop.command(id)`。不直接调用 `window.desktop.command` 执行菜单项。
- 快捷键：`Alt+F/E/V/W/H` 等既有绑定保持可用（改由渲染层命令打开菜单）。
- 验证：平台模拟（`bootstrap.platform = 'win32'`）的浏览器 / 单元用例；**Windows 实机验证受限**，验收记录如实标注。
- 迁移：`tests/browser/caption-alignment.test.ts:126`、`tests/browser/chat-caption-safe-area.test.ts:96`（断言点击 Windows 菜单按钮调用 `app.menu`）改为断言打开自绘菜单。

### 7.3 Windows 重定位窗口自绘菜单（v2 复审 N3）

- 现状：Windows 下 `owned.setMenu(null)` + 主进程固定模板 `popup`（文件 / 编辑 / 视图 / 窗口 / 帮助，编辑与视图为 Electron `role`，窗口与帮助为主进程回调），渲染层桥 `desktopRootRelocation.command` 只接受 `choose/cancel/restart/quit/menu/reset/reset-confirm/reset-back`。
- 改造：
  1. 菜单树定义放在共享模块（`desktop/shared/root-relocation.ts` 新增受限菜单常量），与现有模板逐项对应：文件（新建作品—禁用；退出玄印）、编辑（撤销 / 重做 / 剪切 / 复制 / 粘贴 / 全选）、视图（实际大小 / 放大 / 缩小 / 进入全屏）、窗口（最小化 / 关闭窗口）、帮助（关于玄印写作；帮助文档—禁用）。
  2. 新增白名单 IPC `desktop:relocation-menu-action`，只接受固定 id 集合（`undo` / `redo` / `cut` / `copy` / `paste` / `selectAll` / `resetZoom` / `zoomIn` / `zoomOut` / `toggleFullscreen` / `minimize` / `close` / `about`），由主进程用 `owned.webContents.*` / `owned.*` / `about` 执行（等价于原 role 与回调）。**安全前提（F5）**：与其他 relocation IPC 相同，先 `trusted(event)`（`event.sender === owned.webContents && event.senderFrame === mainFrame && url === 'shakeink://app/'`），动作经 `safe(...)` / `assertOwner(owner)`（含 `exiting` 判定）；未知 id 与未受信任 sender 一律拒绝。`RootRelocationCommand` 删除 `menu`；`RootRelocationBridge`（`desktop/shared/root-relocation.ts`）新增 `menuAction(id)` 并由 `desktop/preload/root-relocation.ts` 暴露，渲染层只能发送白名单 id。
  3. `RootRelocationScreen.tsx:88` 的菜单按钮改为打开该窗口渲染层自绘菜单（`MenuSurface` + `.ui-menu*`）；删除 `menu` 命令与主进程 `popup` 路径（`root-relocation-window.ts:102,147`）。
- 迁移：`tests/unit/root-relocation-window.test.ts:99-100`、`tests/unit/root-relocation-100-review.test.ts:178-192`、`tests/browser/root-relocation-screen.test.ts:97`。

## 8. 文件 → 唯一所有者 / 阶段

| 阶段 | 所有者 | 文件 |
| --- | --- | --- |
| P0-A | 主代理 | `src/app/globals.css`、`src/components/ui/{dropdown-menu,select,context-menu,menu-surface,select-field,suggest-field}.tsx` |
| P0-B | 主代理 | `src/lib/desktop/{text-context-menu.ts,text-context-menu-store.ts,text-context-adapters.ts,monaco-text-context.ts,input-commands.ts}`、`src/components/desktop/{TextContextMenuHost.tsx,DesktopCommandController.tsx,DesktopApp.tsx}`、`src/components/editor/MonacoMarkdownEditor.tsx`、`desktop/shared/{text-context-menu.ts,input-context-menu.ts,ipc.ts}`、`desktop/main/{index.ts,text-context-menu.ts,input-context-menu.ts}`、`desktop/preload/index.ts` |
| P0-C | 子代理 A | 14 个 select 文件 + `character-fields.tsx`（清单见 §5），以及 `src/app/desktop.css`、`src/components/desktop/{novel-import,novel-import-pdf-pages}.css`、`src/components/content/planning/planning.module.css`、`src/components/content/planning/worldline/worldline.module.css` **中的 select 规则** |
| P1-B | 子代理 B（聊天与选区） | `ChatPanel.tsx`、`RevisionComposer.tsx`、`ModelPicker.tsx`、`MentionPopup.tsx`、`TaskReferenceInput.tsx`、`SearchPalette.tsx`、`ProgressPanel.tsx`、`selection-ai/*`、`chat/provider-logos.tsx` |
| P1-C | 子代理 C（内容面板与编辑器） | `SidebarTree.tsx`、`ContentTabs.tsx`、`sidebar-navigation-state.tsx`、`OutlineTreeMenu.tsx`、`ScenarioLibraryDialog.tsx`、`LevelSystemEditor.tsx`、`SceneTree.tsx`、`WorldPanel.tsx`、`ChapterContentPanel.tsx`、`ChapterReader.tsx`、`ItemLevelPicker.tsx`、`ThemePanel.tsx`、`ReaderFontPicker.tsx`、`character-arc/*`、`foreshadow/*`、`editor/live/table/widget.ts`、`live.css`、`desktop.css` 中的 `.content-tabs-menu*` 与 `.reader-font-list` |
| P1-D | 子代理 D（世界线叙事线与桌面弹窗） | `planning/**`、`worldline/**`、`WorkEntryDialog.tsx`、`work-entry-dialog.css`、`ModelChoiceSelect.tsx`、`UnavailableWorks.tsx`、`CreateNovelDialog.tsx`、`desktop.css` 中的 `.desktop-choice-*` |
| P2 | 主代理 + 子代理 E | `monaco-setup.ts`、`globals.css`（主代理）；`AppMenuHost.tsx`、`WindowControls.tsx`、`DesktopCommandController.tsx`、`RootRelocationScreen.tsx`、`desktop/shared/root-relocation.ts`、`desktop/preload/root-relocation.ts`、`desktop/main/{index.ts,root-relocation-window.ts}`（子代理 E） |
| 测试与脚本 | 各阶段所有者 | 每阶段的测试 / 脚本迁移由该阶段所有者负责（§9.1 逐文件） |

规则：`globals.css` 与 `src/components/ui/*` 全程只由主代理修改；**P0-C 完成后才启动 P1**（`PlanningWorkspace.tsx`、`EventTimePicker.tsx`、`foreshadow/references.tsx`、`planning.module.css`、`worldline.module.css` 交接给 P1 所有者）；**P1 三个分片串行执行（B → C → D）**，因此 `src/app/desktop.css` 的分块改动（select → P0-C，`.content-tabs-menu*` / `.reader-font-list` → P1-C，`.desktop-choice-*` → P1-D）不会并发写同一文件；P0-B 与 P2-E 共享的 `DesktopCommandController.tsx`、`desktop/main/index.ts` 在 P0-B 验收通过后交接。测试与脚本迁移清单以 `docs/644-menu-unification-test-cases.md` §9.1–9.3 为唯一来源（见 §9.1）。

## 9. 测试策略

| 层 | 覆盖 |
| --- | --- |
| 单元 | 令牌与类名契约、图标识别（含 `img` / 包裹图标）、`SelectField` / `suggest-field`、文本菜单 store、**菜单会话租约状态机**、结果 schema（含 `action` 与互斥）、Monaco 动作白名单与双重校验、快捷键文本计算 |
| 浏览器 | 统一菜单渲染与全部状态、目标界面 `select` 为 0、右键在非文本区域 `defaultPrevented` 且无原生菜单、`SidebarTree` 右键菜单仍可打开、文本菜单自绘链路（点击菜单项 / 键盘驱动）、禁用原生控件菜单项可执行 |
| Electron | 文本菜单真实链路（能力、取消、IME、模态屏障、引用追加、粘贴异步校验）；hook `Menu.prototype.popup` 断言窗口内交互不触发原生菜单；主进程不再注册文本菜单 IPC |
| 静态扫描 | `src` 内无 `<select` / `<datalist`；`desktop/main` 内无窗口内 `Menu.buildFromTemplate(...).popup`（系统菜单栏与维护 / 收件箱窗口除外） |
| 真实目标系统 | macOS 真实 Electron：两主题、界面缩放 75%–200%、窗口边缘翻转、Monaco 内 / 输入框 / 预览 / 侧栏 / 表格右键、关闭重开；截图与设计稿对照。**Windows 专属路径以平台模拟用例覆盖，实机验证受限并如实记录** |

### 9.1 现有测试与脚本迁移清单

逐文件清单以 **`docs/644-menu-unification-test-cases.md` §9.1–9.3 为唯一来源**（本方案不重复维护，避免两处漂移）：

- §9.1：原生 `<select>` / `<datalist>`（P0-C）——11 个浏览器测试、13 个脚本、4 个单测（含 `novel-import-scene-identity-ui.test.ts`）、`revise-current-version`、`dialog-appearance`。
- §9.2：文本右键菜单（P0-B）——`text-context-menu` / `input-context-menu` / 5 个 mock 单测 / `clipboard-ipc` / `monaco-text-context` / 9 个浏览器用例 / 2 个夹具 / 4 个脚本（含 `verify-api-key-reveal.mjs`、`smoke-byok.mjs`）。
- §9.3：P1 / P2——`work-entry-dialog.test.ts`、`content-tabs.test.ts` 与 `content-tabs-preparation.test.ts`、`verify-content-tabs.mjs`、`verify-create-mode-626.mjs`、`verify-defer-title-627.mjs`、`caption-*`、重定位 3 个测试、`verify-plot-template-library.mjs`。

原「现有测试与脚本迁移表」小节内容已并入用例文档（§9.1–9.3 为唯一来源，本方案不再保留第二份清单）。

## 10. 风险与回滚

| 风险 | 缓解 |
| --- | --- |
| 菜单内部事件被 document 捕获监听取消 / 键盘路径失效 | §4.2 会话租约 + `window` 捕获键盘处理 + `nativePointer` 豁免 + 状态机单测 |
| 文本源与组件右键菜单同时打开 | 识别到文本来源时 `stopPropagation`；非文本目标只 `preventDefault` |
| 自绘菜单点击导致选区 / 焦点丢失 | 容器 `onMouseDown preventDefault`、焦点留在来源；沿用 `protectTextContextMouseDown` 与 `assertCurrent` |
| `action` 越权执行任意 Monaco 动作 | `executeAction` 内白名单 + `isSupported()` 双重校验；结果 schema 严格校验 |
| Windows 菜单项 `text.*` 被主进程拒绝 | 菜单项统一走 `desktop:command` 渲染层事件，不直接调 `window.desktop.command` |
| 重定位窗口安全边界 | 菜单树与动作 id 白名单只在主进程定义，渲染层只能请求固定 id |
| 界面缩放与视口翻转 | 渲染层 `getBoundingClientRect` 实测 + 8px 边距翻转 |
| 层级回归 | 统一令牌后逐个复查选区工具栏、评论浮钮、抽屉、对话框、Monaco 浮层、悬停信息卡 |
| 图标槽误判 / 漏判 | 识别 `svg` / `img` / `.ui-menu-icon` 并排除指示器类；浏览器用例覆盖裸 SVG、`img`、包裹图标、无图标四种情形 |
| 内容抽屉暂停 / 所有权 | 新组件接入抽屉上下文 |
| datalist 自由文本能力丢失 | 独立 `suggest-field` |
| 大量调用点与测试回归 | P0-C 与 P1 串行；每阶段跑相关浏览器用例 + 全量单测；P0 完成即做一次真实 Electron 验收 |
| Windows 专属路径无法实机验证 | 平台模拟用例 + 验收记录如实标注 |

回滚：每阶段独立提交；P0-B 分「接入」与「删除」两步，回滚到原生菜单只需恢复第二步。

## 11. 不做的事

Tooltip、对话框、Toast、悬停信息卡 / 预览卡、原生文件与消息对话框、`window.confirm`、macOS 系统菜单栏与 Linux 窗口菜单栏、维护窗口与收件箱恢复窗口菜单、`CreateNovelDialog` 的 `TagPopup`（非菜单编辑浮框，仅登记）。
