# 644 菜单统一 · 技术方案独立审核

> 审核对象：`docs/644-menu-unification-plan.md`（v1）。审核方：独立只读子代理（verifier）。
> 方法：实际读取方案、调研、设计稿、批准登记与仓库源码，检索调用方与 Base UI 属性；未修改任何文件，未执行构建或测试。
> 结论：**需修改后重审**（3 项阻断、9 项重要、1 项建议）。本文件由主代理落盘，逐条记录处理结论与修订位置。

## 阻断

| # | 问题 | 证据 | 处理 |
| --- | --- | --- | --- |
| 1 | 自绘文本菜单会被 `installTextContextMenu` 自身的 document 捕获监听（`pointerdown`/`keydown`/`focusin`/`input`/`selectionchange`）立即 `cancel()`；`onMouseDown preventDefault` 拦不住更早的 `pointerdown` 与 `focusin`，键盘 `keydown` 直接触发 `changed()`。另：识别到文本来源时若不 `stopPropagation`，文本源嵌套在 Base UI 右键触发器内会出现两个菜单 | `src/lib/desktop/text-context-menu.ts:31-38,45-48,83-89` | **采纳**。方案 §4.2 增加「菜单内部豁免」：事件目标位于文本菜单宿主（`[data-text-context-menu]`）内时跳过 `changed()`；菜单容器 `onMouseDown preventDefault` 保持焦点与选区；Esc 由宿主显式取消；识别到文本来源时保留 `stopPropagation`（优先级高于组件右键菜单），仅非文本目标放行 Base UI。新增状态机单测与浏览器用例 |
| 2 | 辅助窗口范围与 Q1/Q6 矛盾：`root-relocation-window.ts` 在 Windows 上是**窗口内**原生 `popup`，方案却写「辅助窗口保持现状」 | `desktop/main/root-relocation-window.ts:102,139-147`；`src/components/desktop/RootRelocationScreen.tsx:88` | **采纳**。按 Q1「窗口内全部自绘」把 Windows 重定位窗口的窗口内菜单纳入 P2（渲染层自绘），删除主进程 `popup`；维护窗口与收件箱恢复窗口在非 macOS 为 `setMenu(null)`、macOS 为系统菜单栏，登记为范围外 |
| 3 | 「直用 Base UI」不会随 `ui/*` 封装自动统一；P1 清单遗漏 `EventTimePicker` 弹层壳、伏笔重叠浮框、`ProgressPanel`、伏笔引用直用 Menu、`ChapterReader` / `ItemLevelPicker` 直用 Popover；`SearchPalette` 是命令面板不应按锚定菜单改造 | `src/components/foreshadow/references.tsx:6,73-102`；`content/ItemLevelPicker.tsx:9-12,257-276`；`content/ChapterReader.tsx:11`；`worldline/EventTimePicker.tsx:232`；`foreshadow/use-editor-references.tsx:71`；`chat/ProgressPanel.tsx:272` | **采纳**。P1 改为逐项清单（含直用 Base UI 五处与遗漏浮层），每项写明统一方式；`SearchPalette` 标注「仅套容器与列表项令牌，非锚定菜单」 |

## 重要

| # | 问题 | 处理 |
| --- | --- | --- |
| 4 | `:has(.ui-menu-icon)` 对现有裸 lucide SVG 调用点永远不匹配；手工尾部 `<Check />` 的选中态未纳入映射 | **采纳**。图标识别改为「首个子元素 SVG 或 `.ui-menu-icon`」，右侧指示器 / 快捷键 / 尾部 Check 排除；新增 `selected` 属性映射到 `data-selected` + `.ui-menu-indicator`，并列出手工 Check 调用点迁移清单 |
| 5 | Monaco「编辑器操作」的协议、Capture 接口与动作白名单未设计；strict schema 测试会拒绝新字段 | **采纳**。方案 §4.3 定义 `editorActions` 列表、`executeAction`、白名单动作 id 与只读限制、协议与 schema 变更及测试同步 |
| 6 | 删除主进程 / preload / IPC 的连带范围未列全（`desktop/shared/ipc.ts`、`desktop/main/index.ts` 的 import 与实例、12 个浏览器测试与夹具、`tests/unit/clipboard-ipc.test.ts`、`scripts/verify-text-context-menu.mjs`、`scripts/verify-markdown-live-630.mjs`），且与「保留至验收后再删」表述矛盾 | **采纳**。§4.4 给出两阶段时序（先接 store 并验收 → 再物理删除）与完整连带文件清单；§9 给出逐文件测试迁移表 |
| 7 | `installInputContextMenu` 是死代码，API Key 右键实际走文本菜单链路；按方案改它既不生效又可能双菜单 | **采纳**。删除 `installInputContextMenu`、`desktop/shared/input-context-menu.ts`、对应 IPC / preload / 单测；API Key 输入框右键走统一文本菜单（既有 `apiKey` 能力限制保留） |
| 8 | Windows `AppMenuHost` 的命令路由、`menu.*` 快捷键、`role` 映射与 `role="menu"` / `data-desktop-menu-button` 标记未设计；P2 改 Windows 却只列 macOS 验证 | **采纳**。§7.2 定义命令路由（`menu.*` / `app.menu` 从 `nativeCommands` 迁到渲染层，项点击走 `window.desktop.command(id)`，保留标记与 Alt 快捷键），并补充平台模拟测试与 Windows 实机验证限制 |
| 9 | `MenuSurface` / `SelectField` 缺内容抽屉暂停、ARIA / 命令标记、`id` / `ref` / `aria-describedby` / `onBlur`、ReactNode 选项；`<datalist>` 是自由文本 + 候选，不能换成 `SelectField`；文件数应为 15 | **采纳**。§3.2 补全接口契约；datalist 单独定义自由文本联想组件；文件数改为 14 个 select 文件 + 1 个 datalist 文件 |
| 10 | CSS 规格遗漏两行项等取值；`data-checked`（非 `checked`）；子菜单 `sideOffset/alignOffset` 默认值；`SelectGroup` 双层内边距；`data-inset` 旧类清理 | **采纳**。§2.5 给出完整规格表；§3.1 修正属性与默认值并列出旧类清理项 |
| 11 | 文件所有权重叠（P0-C 与 P1 同改 `PlanningWorkspace.tsx` 等；P2 改 `globals.css` 与「只由主代理改」冲突；`SidebarTree` / `ContentTabs` / `sidebar-navigation-state` / live table / `SelectionFormatRow` 无归属） | **采纳**。§8 改为「文件 → 唯一所有者 / 阶段」矩阵，P0-C 完成后才启动 P1，`globals.css` 与 `ui/*` 全程只由主代理修改 |
| 12 | 测试策略不足以证明「不再有原生菜单」；未覆盖测试迁移、源码级 select 扫描、Windows 验证 | **采纳**。§9 增加静态扫描（源码无 `<select` / `<datalist`；主进程无窗口内 `Menu.popup`）、Electron 层 hook `Menu.prototype.popup`、逐文件迁移表、Windows 平台模拟与实机限制 |

## 建议

| # | 问题 | 处理 |
| --- | --- | --- |
| 13 | `--z-menu: 3100` 与调研 §6.1 的 100/110/120 不一致（审核确认 3100 才正确：Monaco `context-view` 2576、悬停卡 3000、Sonner 999999999）；调研 Q5 仍写 18px 图标槽；`SearchPalette` 归类；旧 select 样式清理；删除时序 | **采纳**。登记为对调研 §6.1 与设计稿规格表的修订（同步更新调研、设计稿、批准登记），图标槽统一 16px，`SearchPalette` 只套令牌，P0-C 顺带清理旧 select CSS，删除分两阶段 |

## 已核对无问题（审核方确认）

- 批准配置主体（容器 / 列表项 / 状态 / 分隔线 / Q1–Q8 文字）与设计稿、调研 §6.1–§6.2、批准登记逐项一致。
- 涉及文件与基础 API 均存在；`ui/select.tsx` 确无容器内边距、`ui/context-menu.tsx` 确无 `side`/`align` 透传。
- 文本菜单职责（能力判定、`assertCurrent`、IME、模态屏障、引用追加、剪贴板通道）保留判断成立。
- 渲染层 import `@desktop/shared/command-registry` 与 `@desktop/core/shortcuts` 有先例。
- Monaco `contextmenu` 选项与 `editor.getAction` / `isSupported()` 用法可行。
- `:has()` 在本项目已广泛使用；Base UI 实际安装 1.8.0，属性为 `data-highlighted` / `data-selected` / `data-disabled` / `data-checked` / `data-popup-open`；`ContextMenuTrigger` 不检查 `defaultPrevented`。
- 盘点数量：`<select>` 57 处 / 14 文件，`<datalist>` 1 处（`character-fields.tsx`）。

## 未执行

审核方未运行 `npm test`、`tsc`、浏览器 / Electron 用例或构建；结论仅基于源码只读核对。
