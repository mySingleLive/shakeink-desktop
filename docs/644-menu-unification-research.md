# 644 菜单 / 下拉框 / 弹出菜单统一风格 · 调研

> 状态：**调研完成，UI 设计稿待用户审核**。本文件不含实现、不含测试结论；代码未改动。
> 用户指令日期：2026-12-15。设计稿：`design/menu-unification/index.html`（阅读说明 `design/menu-unification/README.md`，自检 `design/menu-unification/capture-preview.mjs`）。
> 2026-12-15 修订：§5 由目测估计改为**像素实测**（截图为 2×，以本应用侧栏行高 28px / 字号 13px / 图标 14px 为标尺）；§6 统一规格随之对齐（行高 28px、字号 14px、图标槽 16px、容器圆角 6px、项圆角 4px）；补入第二轮独立清点的漏项（§3.7）。

## 1. 用户要求（本轮原文要点）

| 项 | 内容 |
| --- | --- |
| 目标 | 统一所有鼠标右键菜单和下拉框的风格 |
| 统一范围 | ① 所有鼠标右键触发的弹出菜单（AI 聊天框、Markdown 编辑器、其他文本编辑器、其他 UI 元素）；② 所有下拉框（Dropdown 控件下拉、单选/多选控件下拉、标签列表下拉、文本输入中的智能提示下拉，以及所有其他控件触发的下拉）；③ 所有弹出菜单（导航栏项目弹出菜单、所有 `...` 图标按钮点击后的弹出菜单、世界线与叙事线界面中的所有弹出菜单［事件卡片弹出菜单、右上角菜单栏等］，以及其他所有 UI 界面触发的弹出菜单） |
| 统一风格 | 禁止使用操作系统本地菜单渲染（文本编辑器右键菜单、Dropdown 控件等）；必须自绘；必须统一使用「图一」的菜单风格绘制（可再加阴影增加层次感），**只能使用这一种风格**；必须统一弹出框中的列表布局与样式、鼠标悬停高亮样式、选中后的样式等各状态样式 |
| 输出顺序 | 调研文档 → UI 设计稿（HTML，需用户审核）→ 代码实现 → 测试 |

**与既有批准的覆盖关系（同一要求以后者为准）**：本指令覆盖 2026-10-13 已批准的「文本右键菜单正式产品使用 Electron 原生菜单」（`docs/implementation-boundaries.md` 中 `USER-2026-10-13-TEXT-CONTEXT-MENU`、`design/text-context-menu/product-design.md`）。覆盖登记见 `docs/implementation-boundaries.md` 的 `USER-2026-12-15-MENU-UNIFICATION`。

## 2. 现状盘点总览

| # | 类别 | 规模 | 是否操作系统原生渲染 | 现状风格 | 结论 |
| --- | --- | --- | --- | --- | --- |
| A | Electron 原生菜单（`Menu.buildFromTemplate` / `menu.popup` / `setApplicationMenu`） | 8 个构建或弹出点 | **是** | 系统外观，不可 CSS 化 | 必须改为渲染层自绘（系统菜单栏见 Q1） |
| B | 原生 HTML `<select>` / `<datalist>` | 57 个 `<select>`（14 个文件）+ 1 个 `<datalist>` | **是**（弹出层为系统下拉） | 系统外观 | 必须替换为自绘下拉 |
| C | Base UI 封装基元（`ui/context-menu`、`ui/dropdown-menu`、`ui/select`、Combobox、Popover、PreviewCard） | 右键 3 处、下拉菜单 25 处、Select 19 处、Combobox 1 组件（4 调用点）、Popover 2 处、PreviewCard+Menu 1 处 | 否（自绘） | **三套皮肤**：Menu / Select / 直用 Base UI 各一套 | 收敛为一套令牌与组件 |
| D | 手写自绘浮层（未走基元） | 24 处（其中 22 处属菜单/下拉，2 处为非菜单浮层） | 否（自绘） | 各自为政：圆角 6/8/10/12、内边距 4/5/6、阴影 5 种、层级 8 档 | 全部接入统一基元或统一样式 |
| E | 编辑器内置弹层 | Monaco 右键菜单、suggest、hover、参数提示；CodeMirror 无自带弹层 | 否（Monaco 内部 DOM） | Monaco 默认 `vs` / `vs-dark` 主题 | 用主题 colors + CSS 覆盖套统一令牌（Q2） |
| F | 范围外（本次不改） | Tooltip、Dialog、Toast、Sonner、悬停信息卡、原生文件/消息对话框、`window.confirm` | — | — | 见 §8 与 Q3/Q7 |

合计需改造的弹出面：**约 130 处**（A 8 + B 58 + C 约 55 + D 22 + E 若干 Monaco 弹层）。

## 3. 详细清单

### 3.1 A 类：操作系统原生菜单（Electron 主进程）

| 文件:行号 | 菜单 | 触发 | 菜单项 | 平台 |
| --- | --- | --- | --- | --- |
| `desktop/main/text-context-menu.ts:26-37`（IPC `desktop/main/index.ts:773-783`） | **文本右键菜单**（输入框 / 文本编辑器 / Monaco / CodeMirror / 只读文本共用） | 渲染层 `contextmenu`、`ContextMenu` 键、`Shift+F10`（`src/lib/desktop/text-context-menu.ts:86,77-80`） | 引用到对话、撤销、重做、剪切、复制、粘贴、粘贴为纯文本、删除、全选；`kind=preview` 去掉撤销/重做；`kind=editor` 追加「编辑器操作」 | 全平台主窗口 |
| `desktop/main/input-context-menu.ts:9-24`（IPC `index.ts:765-771`） | 旧输入框右键菜单 | 渲染层 `installInputContextMenu` | 撤销、重做、剪切、复制、粘贴、全选 | **当前未挂载**（`DesktopCommandController.tsx:13,34` 只导入 `isAPIKeyControl`），仅单测引用 |
| `desktop/main/index.ts:993-1003,1013` | 应用菜单栏 `menuTemplate()` | 创建窗口与 revision 变化时重建 | 6 组：app（仅 macOS）、文件、编辑、视图、窗口、帮助 | macOS 系统顶部菜单；Linux 窗口原生菜单栏；Windows `setMenu(null)` |
| `desktop/main/index.ts:1017` | Windows 标题栏「应用菜单」按钮弹出全量菜单 | `app.menu` 命令（`src/components/desktop/WindowControls.tsx:20`） | 同上全部组 | 仅 Windows 按钮，窗口内 `popup` |
| `desktop/main/index.ts:1024-1026` | 单组应用菜单弹出 `menu.file/edit/view/window/help/app` | 快捷键或 `desktop:command` | 对应组子项 | 有主窗口即生效 |
| `desktop/main/root-relocation-window.ts:102,139-147` | 数据目录重定位窗口菜单 | macOS 应用菜单；Windows 窗口内按钮 → `popup`；Linux 窗口菜单栏 | 文件/编辑/视图/窗口/帮助 | 三平台分支 |
| `desktop/main/root-maintenance-window.ts:68-69` | 数据迁移/维护窗口菜单 | 启动时一次性设置 | macOS：玄印 + 五个空子菜单 | 非 macOS `setMenu(null)` |
| `desktop/main/inbox-lease-recovery-window.ts:17` | 收件箱锁恢复窗口菜单 | 启动时设置 | macOS：退出玄印 | 仅 macOS |

非菜单的原生弹层（登记备查，本次不改）：`dialog.showOpenDialog` / `showSaveDialog`（`index.ts:184,188,243,257,347,380,389,465,466,470,829`）、`dialog.showMessageBox`（`window-load-wiring.ts:87`、`inbox-lease-recovery-window.ts:21,27,33`）、`dialog.showErrorBox`（启动失败兜底）、`app.showAboutPanel`（`index.ts:1043`）、渲染层 `window.confirm`（`CommentBubble.tsx:93`、`LevelSystemEditor.tsx:888,932`、`BeatsView.tsx:102`、`ProseView.tsx:96`、`SceneEditor.tsx:94`、`SceneImagePanel.tsx:47`、`arc-stage-editor.tsx:195`、`arc-chain.tsx:390`）。未发现系统托盘、通知、全局快捷键。

### 3.2 B 类：原生 `<select>` / `<datalist>`（57 + 1）

| 界面 | 文件 | 数量 | 控件 |
| --- | --- | --- | --- |
| 设置 › 外观 | `src/components/desktop/SettingsDialog.tsx:70` | 3 | 界面字体、界面缩放、正文字体 |
| 设置 › 智能体 | `src/components/desktop/AgentSettings.tsx:36` | 2 | 默认模式、默认思考强度 |
| 模型配置 › 自定义供应商 | `src/components/desktop/ModelConfigurationDialog.tsx:233` | 1 | 协议 |
| 配置导入 | `src/components/desktop/ConfigurationTransfer.tsx:70` | 1 | 导入后的思考强度 |
| 小说导入弹窗 | `src/components/desktop/NovelImportDialog.tsx:69,73` | 2 | 文本编码、片段类别 |
| 导入向导 | `src/components/desktop/NovelImportWizard.tsx:60,134,146` | 3 | 编码、角色类型、合并到 |
| 场景身份详情 | `src/components/desktop/SceneIdentityDetails.tsx:94,105,107,113` | 4 | 直接上级地点、归属状态、直接上级、分配提及 |
| PDF 图像页核对 | `src/components/desktop/PdfPageReview.tsx:117` | 1 | 图像页 |
| 场景面板 | `src/components/content/scene/SceneEditor.tsx:97,105` | 2 | 所属势力（含 `<optgroup>`）、新的上级场景 |
| 伏笔面板 | `src/components/content/ForeshadowPanel.tsx:136` | 1 | 章节 |
| 伏笔引用弹窗 | `src/components/foreshadow/references.tsx:175` | 1 | 此次操作 |
| 故事任务导航 | `src/components/chat/StoryTaskNavigationPanel.tsx:33` | 1 | 实体字段 |
| 叙事线 / 世界线 / 规划弹窗 | `src/components/content/planning/PlanningWorkspace.tsx`（1128、1200、1218、1269、1326、1359、1402、1428、1688、2418、2434、2506、3298、3330、3345、3352、3365、3481、3503、3558、3574、3589、3614、3657、3700、3730、3744、3751、3806、3819、3830、3932） | 32 | 叙事卡片 8 项、分配章节、世界线/时期/时间基准、世界线设置 5 项、规划弹窗 14 项、叙事线工具栏 |
| 世界线事件时间 | `src/components/content/planning/worldline/EventTimePicker.tsx:55,190,195` | 3 | 时间单位、时间参考、参考边界 |
| 角色关系目标 | `src/components/content/character-fields.tsx:340` | 1（`datalist`） | 关系对象（浏览器原生建议列表） |

样式来源分散：`.desktop-setting-control select`（`src/app/desktop.css:292`）、`.desktop-model-field select`（`desktop.css:331`）、`.ni-dialog select`（`novel-import.css:11`）、`.workspace select`（`planning.module.css:26`）、`.bar .select select`（`worldline.module.css:23-36`）、`s.edField`（`worldline.module.css:610`）等。

### 3.3 C 类：Base UI 封装基元与调用点

基元现状（`src/components/ui/`）：

| 基元 | 容器 | 列表项 | 状态 |
| --- | --- | --- | --- |
| `context-menu.tsx:15-27` | `rounded-lg bg-popover p-1 shadow-md ring-1 ring-foreground/10`，无侧向滑入动画、无 `side/align` 参数 | 复用 DropdownMenu 项 | 同下 |
| `dropdown-menu.tsx:38` | `z-50 max-h-(--available-height) w-(--anchor-width) min-w-32 rounded-lg bg-popover p-1 shadow-md ring-1 ring-foreground/10` + 四向滑入 + fade/zoom | `rounded-md px-1.5 py-1 text-sm gap-1.5`，图标 `size-4` | 悬停/键盘 `focus:bg-accent`；危险 `text-destructive` + `focus:bg-destructive/10`；禁用 `opacity-50`；子菜单箭头硬编码 `ChevronRightIcon ml-auto` |
| `select.tsx:97,125-151` | `rounded-lg bg-popover shadow-md ring-1 ring-foreground/10`，`min-w-36`，含上下滚动按钮 | `rounded-md py-1 pr-8 pl-1.5`，右侧 `CheckIcon` 指示器 | 无 `destructive`、无 `inset`、无多选/标签能力 |
| `ModelChoiceSelect.tsx:18-32`（直用 Combobox） | 自建 `.desktop-choice-popup`（`desktop.css:333-337`：radius 10、border、p5、`0 8px 24px #0003`） | `.desktop-choice-item`（p10、radius 6） | 与基元不一致 |

调用点：

- **右键菜单 3 处**，全在 `src/components/layout/SidebarTree.tsx:370,394,398`（作品组头、健康作品行、故障作品行）。
- **DropdownMenu 25 处**：`LiveEditorChrome.tsx:374`、`LevelSystemEditor.tsx:278,411`、`SceneTree.tsx:48`、`arc-chain.tsx:195`、`ScenarioLibraryDialog.tsx:150`、`SidebarTree.tsx:385,791,1052,2150,2259`、`ChatPanel.tsx:1979,2261,2341`、`RevisionComposer.tsx:279`、`ModelPicker.tsx:138`、`SelectionAiRow.tsx:58`、`SelectionRequestBox.tsx:175,220`、`ChapterContentPanel.tsx:327`、`WorldPanel.tsx:190`、`TrunkView.tsx:93`、`BeatsView.tsx:130`、`ContentTabs.tsx:185`、`OutlineTreeMenu.tsx:105`。
- **Select 19 处**（15 个文件）：`SidebarTree.tsx:913`、`ThemePanel.tsx:298,306,313`、`NovelCoverPanel.tsx:250`、`EntityAttributesEditor.tsx:82,331`、`CharacterPanel.tsx:515`、`CharacterImagePanel.tsx:274`、`ItemImagePanel.tsx:245`、`scene/SceneImagePanel.tsx:47`、`AttributesPanel.tsx:316`、`character-fields.tsx:238`、`arc-marker-input.tsx:92`、`arc-change-editor.tsx:256`、`arc-stage-editor.tsx:88,111`、`WizardTemplatesClient.tsx:37`、`TemplateManagementDialog.tsx:53`。**全部 SelectContent/SelectItem 零自定义类名**，仅 Trigger 宽度覆盖。
- **直用 Base UI**：`ChapterReader.tsx:169-205`（阅读设置 Popover）、`ItemLevelPicker.tsx:257-312`（分组多选 Popover）、`foreshadow/references.tsx:59-135`（PreviewCard + 悬停子菜单）。

### 3.4 D 类：手写自绘浮层（24 处）

| 界面 | 文件:行号 | 类型 | 现状样式 |
| --- | --- | --- | --- |
| 创建作品 · AI 起名 | `WorkEntryDialog.tsx:80` | 悬停菜单（两行项） | `.we-menu` radius 10、`0 0 0 1px` ring（`work-entry-dialog.css:48`） |
| 创建作品 · 创建方式 | `WorkEntryDialog.tsx:129` | 悬停菜单（图标 + 两行） | 同上，向上弹出 |
| 创建作品 · 标题模式 | `WorkEntryDialog.tsx:178` | 单选菜单 | 同上，右侧 Check |
| 选区工具栏 · 标题级别 | `selection-ai/SelectionFormatRow.tsx:92` | 下拉菜单 | `.selection-ai-menu` radius 8（`live/live.css:225`） |
| 对话输入 · `@` 引用 | `chat/MentionPopup.tsx:99` | 智能提示列表 | `rounded-xl border p-1.5` + 自定义阴影 |
| 故事任务参考 | `chat/TaskReferenceInput.tsx:34` | 多选搜索下拉 | portal、`fixed z-[100]`、`rounded-md shadow-md` |
| 阅读设置 · 正文字体 | `ReaderFontPicker.tsx:162` | 分组单选列表 | `.reader-font-list` radius 8、`--shadow-2`（`desktop.css:643`） |
| 主题面板 · 标签 | `ThemePanel.tsx:380` | 多选标签列表 | `rounded-xl p-1.5` + 自定义阴影，chip 式 |
| 世界线 · 事件类型 | `worldline/EventCardEditor.tsx:89` | 自绘 listbox | `s.edPop` radius 10（`worldline.module.css:576`） |
| 世界线 · 重要程度 | `EventCardEditor.tsx:110` | 自绘单选 | 同上 |
| 世界线 · 角色选择 | `EventCardEditor.tsx:144` | 可搜索单选 | `.edPopWide` + 搜索框 |
| 世界线 · 添加元信息 | `EventCardEditor.tsx:186` | 分组菜单 | 同上 |
| 世界线 · 事件时间 | `worldline/EventTimePicker.tsx:232` | 大型选择器（内嵌 3 个原生 select） | `.timePop` 宽 380（`worldline.module.css:594`） |
| 世界线 · 事件卡片 `…` | `worldline/EventCard.tsx:253-271` | `<details>` 菜单（最多 10 项） | `.menuHost/.menu` radius 8、z20（`worldline.module.css:169-175`） |
| 叙事线 · 叙事卡片 `…` | `PlanningWorkspace.tsx:981-1038` | `<details>` 菜单（6 项） | `planning.module.css:199` radius 6、z12 |
| 世界线 · 右上角 `⋯` | `PlanningWorkspace.tsx:2495-2514` | `<details>` 菜单（6 按钮 + 内嵌原生 select + 2 复选） | 内联 Tailwind `rounded-lg border p-1 shadow-lg`、z30 |
| 世界线 · 时期列表 | `PlanningWorkspace.tsx:2570` | **非浮层**（文档流内面板） | `s.worldList`（`planning.module.css:934`） |
| 伏笔信息卡 · 引用分组子菜单 | `foreshadow/references.tsx:73-100` | 直用 Base UI Menu 子菜单 | `z-[130] rounded-xl p-1.5 shadow-2` |
| 伏笔重叠选择浮框 | `foreshadow/use-editor-references.tsx:71`、`preview-references.tsx:193` | 浮层壳（内含菜单） | `fixed z-[110] rounded-xl shadow-2` |
| 创建作品 · 自定义标签输入 | `layout/CreateNovelDialog.tsx:161,762` | **非菜单**（编辑浮框） | `TagPopup` radius 8、z20 |
| 进度面板 · 任务列表 | `chat/ProgressPanel.tsx:268-277` | 悬停/固定列表 | `fixed z-[3000]`、`rounded-card shadow-2` |
| 表格工具栏 · `⋯` 折叠菜单 | `editor/live/table/widget.ts:481-494` | 原生 DOM 菜单 | `.cm-md-table-menu` radius 8（`live/live.css:168`） |
| 模型/供应商选择 | `desktop/ModelChoiceSelect.tsx:18-31` | 搜索式单选 | `.desktop-choice-*` |
| 物品 · 选择等级 | `content/ItemLevelPicker.tsx:257-311` | 分组多选 Popover | `rounded-xl border p-3 shadow-md ring-1` |

### 3.5 世界线 / 叙事线专项（用户点名范围）

共 **8 种自绘浮层实现**（3 个 `<details data-card-menu>` 菜单 + 5 类事件编辑器选择器），样式分散在 `worldline/worldline.module.css`、`planning.module.css` 与内联 Tailwind，**没有共用菜单样式文件**：

1. 事件卡片 `…` 菜单 — `worldline/EventCard.tsx:253`（引用到对话、引用所选、详情、编辑、定位子事件、新建子事件、复制、删除、删除所选、从此分叉）
2. 叙事卡片 `…` 菜单 — `PlanningWorkspace.tsx:981`（引用到对话、编辑、展开子卡片、复制、移动/调整层级、删除）
3. 世界线右上角 `⋯` 菜单 — `PlanningWorkspace.tsx:2495`（世界线设置、＋世界线、＋时期、时期列表、跨世界连接、单位与对应 + 时间基准原生 select + 2 个显示复选）
4. 事件类型 — `EventCardEditor.tsx:89`
5. 重要程度 — `EventCardEditor.tsx:110`
6. 角色搜索/选择 — `EventCardEditor.tsx:144`
7. 添加元信息 — `EventCardEditor.tsx:186`
8. 事件时间弹层 — `EventTimePicker.tsx:232`

三套菜单圆角（6 / 8 / `rounded-lg`）、内边距（6 / 4 / 1）、阴影（`shadow-2` / `shadow-lg`）均不一致；三个 `<details>` 菜单只有 Esc + 外部点击关闭，**无 ↑↓ 项间导航**（`PlanningWorkspace.tsx:415-438,2077-2093`）；事件编辑器弹层仅做横向防溢出（`worldline/popover-fit.ts:7-16`），无纵向翻转与滚动容器裁切处理。

### 3.6 E 类：编辑器内置弹层

| 弹层 | 现状 | 结论 |
| --- | --- | --- |
| Monaco 右键菜单 | `MonacoMarkdownEditor.tsx:117-145` 未设 `contextmenu:false`；普通右键先被 `src/lib/desktop/text-context-menu.ts:54-55` 拦截 `preventDefault()`，「编辑器操作」项映射到 `editor.action.showContextMenu`（`src/lib/desktop/monaco-text-context.ts:26,37`） | 两层并存：Electron 原生菜单 + Monaco 自带菜单 |
| Monaco suggest / 参数提示 / hover | 未显式配置，仅 `fixedOverflowWidgets:true`（`MonacoMarkdownEditor.tsx:136`）；主题 `defineTheme`（`monaco-setup.ts:27-95`）只覆盖 `editorWidget.background/border` 等少量颜色 | 依赖 Monaco 默认 `vs` / `vs-dark` 内部样式 |
| Monaco CSS 覆盖 | `globals.css:2048-2052` 仅处理 `context-view` 指针；全仓无 `.suggest-widget` / `.monaco-menu` / `.parameter-hints-widget` 样式 | 需新增覆盖 |
| CodeMirror 6 实时预览 | `live/extensions.ts:13-25` 明确 `addKeymap:false`、未加载 completion/tooltip 扩展 | 无自带弹层，可完全自绘 |
| 表格右键 | `live/table/widget.ts:291,482-597` 重放 `contextmenu` 后进入统一拦截层 | 走统一右键链路 |

### 3.7 第二轮独立清点补遗（初稿漏项）

第二轮只读清点（按区域分头复核）确认 §3.1–§3.6 的计数一致（右键 3 处、Select 19 处 / 15 文件、原生 `<select>` 57 处 / 14 文件、手写菜单与下拉 20+ 处），并补出初稿未单列的以下位置，纳入统一范围：

| 位置 | 类型 | 现状 |
| --- | --- | --- |
| `src/components/chat/SearchPalette.tsx:42-104` | ⌘K 对话内搜索面板（覆盖式，非锚定菜单） | `rounded-card border bg-popover shadow-2`；含结果列表与键盘导航。**判定：命令面板，容器与列表项套用统一令牌，但不作为菜单改造** |
| `src/components/layout/ContentTabs.tsx:184-198` | 页签溢出「所有标签」菜单 | 走 `DropdownMenuRadioGroup`，但带自定义 `.content-tabs-menu` CSS |
| `src/components/layout/sidebar-navigation-state.tsx:24-43` | 侧栏菜单包装层（点击 / 右键 + 抽屉暂停） | 统一基元改造时需一并保留其 `onShow` / 焦点与暂停逻辑 |
| `src/components/layout/SidebarTree.tsx:2259-2339` | 底部账号菜单 | 菜单内嵌 `Switch`（主题行）与帮助子菜单 → 归入「菜单内控件行」 |
| `src/components/layout/ChatPanel.tsx:1978-2058` | 空会话「选择要创作的小说」菜单 | `w-64 p-0` 覆盖默认内边距，内嵌搜索输入框 |
| `src/components/chat/ModelPicker.tsx:137-249` | 模型选择器 | 子菜单触发器同时可点击选中（`showChevron={false}`），需保留两层交互 |
| `src/components/foreshadow/references.tsx:73-102` | 伏笔引用分组子菜单 | 直用 Base UI `Menu`（未走 `ui/dropdown-menu`），`rounded-xl p-1.5 shadow-2`、`z-[130]` |
| `src/components/content/selection-ai/SelectionAiRow.tsx:57-70` | 选区 AI「更多 AI 修改」 | 两行项（图标 + 名称 + 描述） |

明确边界复核：**未发现** `/` 斜杠命令的智能提示下拉（仅有「插入 / 命令」写入字符）；**未发现** Radix / Headless UI 等第三方下拉；除 `SidebarTree` 外**未发现**其它页面内右键菜单；世界线事件卡片菜单是 `…` 的 `<details>` 菜单而非右键菜单。

## 4. 现状风格差异量化

| 维度 | 现状取值 |
| --- | --- |
| 容器圆角 | 6 / 8 / 10 / 12 / `rounded-lg` / `rounded-xl` |
| 容器内边距 | `p-1` / `p-1.5` / `p-3` / `p-4` / 4px / 5px / 6px |
| 容器边框 | `ring-1 ring-foreground/10`（基元）vs `border 1px`（手写）vs `0 0 0 1px` ring |
| 阴影 | `shadow-md` / `shadow-lg` / `--shadow-2` / `0 8px 24px -8px var(--shadow-color)` / `0 8px 24px #0003` / `0 0 0 1px + 0 10px 28px` |
| 列表项 | `rounded-md px-1.5 py-1` / `rounded p-2` / `rounded-md px-2 py-1` / `p-6×10` / `p-10` / `h-28 px-10` |
| 悬停高亮 | `bg-accent` / `bg-muted` / `hover-wash` / 前景 92% 叠加 / 前景 8% 叠加 / `bg-hover-wash` |
| 选中态 | 右侧 Check / 左侧 Check / 文字 `text-primary` / `selected-surface` 底色 / 字号字重变化 / `aria-checked` 底色 |
| 危险项 | 仅 `DropdownMenuItem variant="destructive"` 有；事件卡片、叙事卡片、事件编辑器的「删除」均为普通项 |
| 图标 | 14 / 16 / 18 / 20px，`size-3` / `size-3.5` / `size-4` 混用；无统一图标槽 |
| 层级 | z-2 / 5 / 12 / 20 / 30 / 40 / 50 / 100 / 110 / 130 / 3000（Monaco `context-view` 另有 2576） |
| 键盘 | Base UI 全套（↑↓/Home/End/Enter/Esc/外部点击/焦点归还）vs 仅 Esc vs 完全无 |
| 定位 | Base UI Positioner（翻转/碰撞）vs `absolute` 容器内（可能被裁切）vs portal + 手算坐标 |

## 5. 「图一」风格解析（像素实测）

依据用户提供的截图（玄墨主题下的作品右键菜单，554×774）。**比例标尺**：图中侧栏行距 56px、侧栏文字约 25px、文件夹图标墨迹 26×23px，对应本应用侧栏 `h-7`（28px）/ `text-[13px]` / `size-3.5`（14px）图标（`src/components/layout/SidebarTree.tsx:291,321,365`），故截图为 **2×**；下列 CSS 值为实测像素除以 2。

| 实测项 | 图一（2× 像素） | 换算 CSS px | 说明 |
| --- | --- | --- | --- |
| 容器宽度 | 244px（x 278–522） | 122px | 内容自适应，无固定最小宽 |
| 容器底色 / 描边 | `#181413` / `#2d2928`（2px） | — / 1px | 对应 `--popover`（玄墨 `#171312`）与 `--border`（`rgba(255,248,240,.09)`） |
| 容器圆角 | 弧线约 10–11px | 约 5px | 设计取 6px（与 `--radius` 同档） |
| 行高（行距） | 56px | 28px | 各组行距一致（55–56px） |
| 字号 | 4 字标签墨迹 110px → 约 27px/字 | 约 13.5–14px | 设计取 14px |
| 图标 | 墨迹 30×30px | 16px 图标 | 与侧栏 14px 图标同族，菜单略大 |
| 项左内边距 | 图标墨迹距面板内缘 22px | 约 10px | 容器 4px + 项 6px |
| 图标—文字间距 | 15px | 约 7.5px | 设计取 8px |
| 分隔线 | 2px，**通栏**（x 278–522 贴左右边） | 1px 通栏 | 上下各约 4px（首项中心距面板内缘 37px = 半行高 28 + 4） |
| 子菜单箭头 | 墨迹 10px 宽，距右边 31px | 16px 图标，右内边距约 12px | 颜色弱于文字 |
| 危险项 | 文字与图标 `#eb4f53` | `--destructive`（玄墨 `#e5534b`） | 文字与图标同色 |
| 正文颜色 | 最亮像素 `#fcf7f4` | `--popover-foreground`（玄墨 `#ece7e1`） | 图标与文字同色 |

- **分组**：1px 通栏分隔线切分（重命名/编辑 ｜ 创建角色…伏笔 ｜ 导出大纲/导出正文 ｜ 删除），分隔线上下各留 4px。
- **无 hover 截图**：悬停、键盘高亮、选中、禁用四态图一未呈现，按 §6 统一规则补齐。
- **与初稿的差异**：本节初稿按目测估计为「圆角约 12px、行高约 40px、文字 15–17px、左右留白 14px、间距 12px」，实测后全部修正；§6 规格与设计稿以实测值为准（见 §9 Q8）。

## 6. 统一规格提案（与设计稿一致）

### 6.1 容器

| 项 | 取值 |
| --- | --- |
| 背景 / 文字 | `var(--popover)` / `var(--popover-foreground)` |
| 圆角 | 6px（与 `--radius` 同档；图一实测约 5px） |
| 边框 | 1px `var(--border)` |
| 阴影 | 两层中性投影 + 1px 描边，无彩色外发光/内发光：宣纸 `0 2px 6px rgba(96,74,38,.10), 0 16px 40px -12px rgba(96,74,38,.30)`；玄墨 `0 2px 6px rgba(0,0,0,.45), 0 16px 40px -12px rgba(0,0,0,.75)` |
| 内边距 | 4px（分隔线通栏出血 `margin: 4px -4px`） |
| 宽度 | 最小 120px（图一实测 122px，随内容自适应），最大 360px；下拉默认贴合触发器宽度（不小于最小宽） |
| 高度 | `max-height: min(可用高度, 60vh)`，超出纵向滚动，`overscroll-behavior: contain`，细滚动条 |
| 动画 | 100ms fade + zoom 95%→100%（沿用现状） |
| 层级 | 统一令牌：菜单 3100、子菜单 3110、菜单内提示 3120（取代现有 8 档散值）。**2026-12-15 修订**：初稿取 100/110/120，但 Monaco `context-view` 为 2576、悬停信息卡为 3000，100 会被遮挡；3100 高于二者、低于 Sonner（999999999）。见 `docs/644-menu-unification-plan.md` §1.2 R1 |
| 定位 | portal + 碰撞翻转 + 滚动跟随；子菜单与父项右侧间距 4px |

### 6.2 列表项与各状态

| 状态 | 规则 |
| --- | --- |
| 布局 | `flex` 居中，图标槽 16px，间距 8px，内边距 `0 8px 0 6px`，最小行高 28px，圆角 4px，字号 14px，文字不可选中，光标 default |
| 图标槽 | 同一菜单内任一项有图标，则所有项保留 16px 图标槽（无图标项留空，文字左缘对齐）；整份菜单无图标则不保留槽位 |
| 默认 | 文字与图标 `--popover-foreground` |
| 悬停 / 键盘高亮 | 背景 = 前景色 8% 叠加（沿用 docs/627 已批准口径），文字与图标不变 |
| 按下 | 背景 = 前景色 12% 叠加 |
| 选中（当前值 / 勾选） | 文字与图标 `--primary`，右侧 ✓（`--primary`）；单选与多选同一表现 |
| 危险项 | 文字与图标 `--destructive`；悬停背景 = `--destructive` 12% 叠加；其上方必有一条分隔线 |
| 禁用 | 文字与图标 40% 不透明度，无悬停高亮，不可点击 |
| 两行项 | 主标题 14px + 说明 12px `--muted-foreground`，最小行高 44px，图标顶部对齐 |
| 分组标题 | 12px `--muted-foreground`，内边距 `6px 8px 4px`，不可点击 |
| 分隔线 | 1px `var(--border)`，**通栏**（左右贴容器边），上下各 4px |
| 子菜单箭头 | 右侧 16px `--muted-foreground` |
| 快捷键 | 右侧 12px `--muted-foreground` |
| 菜单内搜索框 | 高 28px，圆角 4px，边框 `--input`，聚焦 `--ring` |
| 菜单内控件行 | 与列表项同高（28px），控件右对齐（开关 / 复选 / 内嵌下拉） |
| 标签列表下拉 | 不另设 chip 样式：与其它下拉同一列表项样式，选中态同为 `--primary` + 右侧 ✓ |
| 空态 / 加载态 | 居中 `0.8125rem` `--muted-foreground`，内边距 16px |

### 6.3 交互契约

- 键盘：↑↓ 循环、Home/End、Enter/Space 激活、Esc 关闭并把焦点还给触发器、`ContextMenu` 键与 `Shift+F10` 打开（文本右键已有此契约）。
- 打开时保留触发前焦点与选区（现有 `protectTextContextMouseDown`、`assertCurrent`、IME 组合态禁用规则必须原样保留，见 §7）。
- 关闭源：外部 `pointerdown`、`Escape`、窗口失焦、滚动、路由/会话切换、模态对话框屏障。

## 7. 与既有批准 / 约定的关系

| 既有约定 | 位置 | 本次处理 |
| --- | --- | --- |
| 文本右键菜单「正式产品使用 Electron 原生菜单」 | `docs/implementation-boundaries.md` `USER-2026-10-13-TEXT-CONTEXT-MENU`；`design/text-context-menu/product-design.md` | **被本轮用户指令覆盖**：改为渲染层自绘 |
| 玄墨「禁投影」（`shadow-1/3 = none`；浮层允许 `shadow-2` + 描边） | `src/app/globals.css:84-87,247-251` | 不冲突：菜单属浮层，本次按用户要求加两层中性投影，仅用中性色、无彩色发光（与 docs/614 时间线卡片例外同口径） |
| 菜单悬停高亮用「前景色 8% 叠加」 | docs/627（`USER-2026-10-10-DEFER-TITLE`） | 沿用 |
| `design/dialog-style` 只管对话框，菜单/下拉候选不适用 | `design/dialog-style/README.md:9` | 不冲突 |
| 文本右键菜单项集合、能力判定、`nativeEdit` 剪贴板通道、IME 组合态禁用、模态屏障、`assertCurrent` 校验 | `src/lib/desktop/text-context-menu.ts`、`native-text-edits.ts`、`text-context-selection.ts`、`monaco-text-context.ts`、`live-commands.ts` | **必须原样保留**；仅把「主进程 `Menu.popup`」替换为渲染层自绘菜单 |
| 菜单快捷键 `registerAccelerator:false`（只显示不拦截） | `desktop/main/text-context-menu.ts:30` | 自绘菜单需自行按用户绑定显示快捷键，且不注册全局加速键 |
| `[role="menu"], [data-desktop-menu-button]` 被命令运行时用作「菜单焦点不算命令目标」的判据 | `src/lib/desktop/command-runtime.ts:45-50`、`use-editor-commands.ts:59,105`、`composer-text-commands.ts:9` | 自绘菜单容器必须保留 `role="menu"` 与 `data-desktop-menu-button` 标记 |
| 内容抽屉对 `ui/select` / `ui/dropdown-menu` 的暂停与所有权机制 | `src/lib/desktop/content-drawer-context.tsx`、`ui/dropdown-menu.tsx:10-17,41-46` | 手写浮层接入统一基元后一并继承；未接入者需补 |

## 8. 改造难点与风险

1. **文本右键菜单自绘**：能力驱动项、禁用态、`assertCurrent` 迟到结果校验、剪贴板异步 IPC（1 MiB 上限、先读后校验再写）、IME 组合态、模态对话框屏障、`ContextMenu` 键与 `Shift+F10`、只读预览选区裁剪、表格 copy 走 text+HTML 剪贴板——全部必须保留；风险集中在「菜单点击导致选区/焦点丢失」与「异步剪贴板结果写入新选区」。
2. **坐标与缩放**：主进程现用 `getContentBounds()` + `getZoomFactor()` 换算并裁剪（`desktop/main/text-context-menu.ts:36-37`）；自绘后需在渲染层处理界面缩放（75%–200%）与视口翻转。
3. **双层右键并存**：普通右键走自绘，「编辑器操作」仍会调起 Monaco 自带菜单（`monaco-text-context.ts:47-48`）；只改一层会出现两种风格。
4. **Monaco 内部 DOM 不可控**：suggest / hover / 参数提示只能靠 `defineTheme` colors 与 CSS 选择器覆盖，Monaco 升级可能改内部结构；不建议替换为 React 自绘（会丢失补全与 hover 能力）。
5. **系统菜单栏不是窗口内 DOM**：macOS 顶部菜单在系统层，DOM 无法绘制；Linux 为窗口原生菜单栏；Windows 已改为窗口内按钮弹出原生菜单。
6. **原生 `<select>` 替换面大**：57 处分布在设置、导入向导、世界线/叙事线、规划弹窗等；其中 `SceneEditor.tsx:97` 用 `<optgroup>` 分组、`PlanningWorkspace.tsx:2434` 选项带缩进与色块、`PdfPageReview.tsx:117` 选项带状态后缀、`EventTimePicker` 的 select 嵌在自绘弹层内——统一基元需支持分组标题、禁用项、富文本选项与「弹层内再开下拉」。
7. **手写浮层改造**：24 处各自实现定位、关闭与键盘；`absolute` 在卡片/弹窗内部可能被 `overflow` 裁切（`CreateNovelDialog` 已用 dialog 内 portal 规避）；世界线弹层仅横向防溢出。
8. **层级冲突**：现有 z 值 8 档（2/5/12/20/30/40/50/100/110/130/3000）+ Monaco `context-view` 2576；统一令牌后需回归检查选区工具栏、评论浮钮、抽屉、对话框、Monaco 浮层。
9. **测试与验证**：现有测试假设（`tests/unit/text-context-menu.test.ts`、`tests/unit/input-context-menu.test.ts`、`tests/unit/clipboard-ipc.test.ts`、`tests/browser/monaco-text-context.test.ts`、`tests/browser/text-selection.test.ts`）与原生菜单实现绑定；改造后需同步改写，并按仓库要求做真实 Electron 验证。

## 9. 待用户确认的问题（设计稿已按推荐项绘制）

| # | 问题 | 推荐项 |
| --- | --- | --- |
| Q1 | macOS 系统顶部菜单栏、Linux 窗口原生菜单栏是否纳入自绘？ | **不纳入**：二者位于系统层，DOM 无法绘制且承担系统 role（服务/隐藏/最小化/退出）。窗口内全部自绘；Windows 的 `app.menu` / `menu.*` 弹出改为窗口内自绘菜单 |
| Q2 | Monaco 内置弹层（智能提示、hover、参数提示）如何统一？ | 用 `defineTheme` colors + CSS 覆盖套用统一令牌（容器圆角/边框/阴影/行高/悬停与选中态），结构保留 Monaco 内部 DOM；不替换为 React 自绘 |
| Q3 | 悬停信息卡 / 预览卡（侧栏悬停卡、角色悬停卡、伏笔预览卡、输入框 chip 悬停卡）是否纳入？ | **不纳入**：它们是信息卡不是菜单；仅其内部列表菜单纳入 |
| Q4 | 文本右键菜单的「编辑器操作」项如何处理？ | 保留该项，展开为统一风格子菜单（列出编辑器操作），不再调起 Monaco 自带菜单 |
| Q5 | 是否强制图标列？ | 菜单内任一项有图标则全部保留 **16px** 图标槽（以批准登记与设计稿为准；本表初稿写 18px，已按图一实测修正）；整份菜单无图标则不保留 |
| Q6 | 实施是否分阶段？ | 三阶段：P0 统一令牌 + 基元 + 文本右键菜单 + 原生 `<select>`；P1 全部 DropdownMenu / ContextMenu / Select / 手写浮层 / 世界线叙事线；P2 Monaco 内置层与辅助窗口；每阶段独立验证 |
| Q7 | 原生文件/消息对话框与 `window.confirm` 是否纳入本次？ | **不纳入**，另行处理 |
| Q8 | 行高与密度是否按图一实测（28px 行高 / 14px 字号 / 16px 图标）？ | **按实测**。初稿目测估计为 36px 行高 / 18px 图标槽 / 12px 圆角，已按像素实测修正；若需更宽松密度请在审核意见中指定 |

## 10. 后续流程（按 AGENTS.md）

1. 本调研 + 设计稿 → **等待用户审核**（当前阶段）。
2. 审核通过后：技术方案 + 独立子代理审核 → 测试用例 + 独立子代理审核 → TDD 实现 + 子代理 code review → 全量用例 + 真实 Electron 验证 → 总结；同步更新 `docs/requirements-traceability.json` 与迁移清单。

## 附：证据来源

- 本文件所有结论均带 `文件:行号`，来自只读检索与读取；未修改任何源码、未运行测试、未构建。
- 盘点由四个只读子代理按区域分头完成（Electron 原生菜单层 / Base UI 基元与调用点 / 原生 select 与手写浮层 / 编辑器内置弹层与主题变量），主代理已对关键计数（57 个 `<select>`、25 处 DropdownMenu、3 处 ContextMenu、19 处 Select、24 处手写浮层、世界线 8 种浮层）复核。
- 主题令牌取自 `src/app/globals.css:107,127-164,210-251`；阴影约定取自 `globals.css:84-87,247-251`。
- §5 实测值由对用户截图的逐像素扫描得出（面板边界、分隔线 y 坐标、行墨迹范围、圆角弧线、颜色取样），比例标尺为本应用侧栏 `h-7` / `text-[13px]` / `size-3.5`（`SidebarTree.tsx:291,321,365`）。
- 设计稿自检：`node design/menu-unification/capture-preview.mjs`（离线打开 `design/menu-unification/index.html`，采集两主题整页、图一还原区与打开态截图，报告页面错误与外部资源；结果见 `design/menu-unification/preview-checks.json`）。该自检只验证设计产物，不代表产品实现或验收。
