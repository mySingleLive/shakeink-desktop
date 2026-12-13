# 630 · Markdown 编辑器所见即所得 技术方案

> **已被 docs/641 取代（2026-12-14）**：选区工具栏宽度恒定、不再折叠进「更多格式」、不再有紧凑行（`compactWidth` / `fitFormatRow` / `format-fit.ts` 已删除），窄编辑器下工具栏作为浮层超出编辑器。本文件其余内容为历史记录。

第 4 版（2026-12-12），按方案第 1、2 轮与用例第 1、2 轮独立审核修订，修订内容见 §9。

## 1. 依据

- 调研：`docs/630-markdown-wysiwyg-research.md`（方案 C：CodeMirror 6 实时预览）。
- 已批准设计：`design/markdown-wysiwyg/index.html` v23，修订记录见同目录 `README.md`（用户 2026-12-11 逐轮修改 v1–v23，同日「UI 审核通过,继续」，记录于 `docs/implementation-boundaries.md` `USER-2026-12-11-MARKDOWN-WYSIWYG`）。设计稿源码 `design/markdown-wysiwyg/src/*.js` 与自检 `check-flow.mjs`（224 项）是行为参考，不直接进入产品。
- 范围：除作品正文外的全部 `MarkdownEditor` 调用点。调研 §6 未答问题按推荐执行：Q1 章节候选稿、章节历史版本排除；Q2「创作要求」纳入所见即所得、不加框选工具栏、Enter 仍开始任务；Q4 非正文替换不写版本历史。
- 本批准覆盖 `implementation-boundaries.md`「正文及长文本：外观配置和命令注册接入」对上述编辑器预览视图的限制；作品正文、候选稿、历史版本的 `MarkdownEditor` 行为必须保持不变。
- 设计稿 v7 注明「公式仅以斜体衬线示意，产品中用公式渲染库」：产品用 KaTeX（Mermaid 12 已依赖 KaTeX 0.18，MIT）。
- v7 交付时提出、用户未回答的三个问题，按以下处理：保留下划线 `<u>`、高亮 `==`、公式 `$` 三个按钮（设计稿 v8–v23 一直保留，已随 UI 批准）；公式真实渲染（同上）；不新增快捷键，但已有的 `md.bold`（⌘B）等 Markdown 命令在实时预览中同样生效（§4.9），这是现有命令的覆盖范围而不是新快捷键。

## 2. 要求清单

编号沿用 `WYS-`。「设计」列为 README 版本。

| 编号 | 要求 | 设计 |
|---|---|---|
| WYS-01 | 范围内编辑器默认显示预览；预览为可编辑的 CodeMirror 实时预览，文档始终是 Markdown 源码，打开不改写原文 | 调研 §3、§5 |
| WYS-02 | 可识别标记始终隐藏（光标处也不显示）；隐藏范围原子化，光标一步跨过，退格一次删去整个标记，标题/引用/列表开头退格变回正文 | v4 |
| WYS-03 | `#`～`######`、`-`/`*`/`+`、`1.`、`>` 后跟空格才渲染；空块淡色提示「标题 N / 列表 / 待办事项 / 引用」；正在编辑的标题行左侧 `H1`–`H6`；`---` 光标离行后才变分隔线，行内时左侧「分隔线」；空引用行回车退出引用；回车延续列表，空项回车结束 | v5 |
| WYS-04 | 行内 `**` `*` `~~` `` ` `` `[]()` `==` `<u></u>` `$` 渲染为对应排版并隐藏标记；`$…$` 用 KaTeX 渲染；任务框可点击切换 | v4、v7 |
| WYS-05 | 块间空行压缩为块间距；内容铺满宽度，左右 44 px（窄面板 22 px）；格式标注距正文 8 px（宣纸 H2 20 px）；拖选期间不回流；未聚焦或只读时纯排版 | v2–v5、v22 |
| WYS-06 | 框选非空文字后选区下方弹出双层卡片：上层「粗体 / 斜体 / 下划线 / 删除线 / 行内代码 / 高亮 \| 标题▾ / 引用 / 无序列表 / 有序列表 / 待办事项 \| 链接 / 行内公式 / 清除格式」，下层 AI 工具栏；两层同宽同高 34 px、首尾对齐、按钮间距 ≤ 6 px | v7、v8 |
| WYS-07 | 格式按钮为切换：已有则去掉，否则包上标记；选区内同类合并为一段；按下态反映当前格式；操作后卡片与选区保留；段落工具作用于选区涉及的每个非空行，三种列表互切；标题菜单「正文 / 标题 1–3」；链接为同宽同高地址输入行（已有链接可改、可移除）；清除格式去掉选区内全部行内格式与链接 | v7、v8 |
| WYS-08 | 卡片宽度取两层较宽者，多出宽度给「输入修改要求…」；紧凑编辑器（宽 < 520 px）保持下层宽度，按「行内公式、待办、有序列表、行内代码、下划线、高亮、引用」顺序收进「更多格式」；只读视图（分屏右侧）只显示 AI 层 | v8 |
| WYS-09 | 表格始终渲染、逐格编辑；点进表格时上方弹出「表格工具 + AI」双层卡片（对齐 ×3、上/下插入行、左/右插入列、行列互换、删除行、删除列、删除表格）；表头不可删行或在其上插行；Tab/Shift+Tab、Enter（末行新增）、↑↓（首末行离开）、Esc；每次修改重写该表源码为一次可撤销事务；格内键入不重建 DOM；窄编辑器收进 ⋯ | v6、v9 |
| WYS-10 | 单元格框选：拖过多格成矩形、Shift+点击、Shift+方向键；格内第一次 ⌘A 选格内文字、第二次选整表；所选格淡主色底 + 外框；上层换成单元格工具（格式 ×8、所选列对齐 ×3、删除所选行/列、删除表格），格式对每格整体切换；退格/Delete 清空，Esc 取消，⌘Z 逐步撤销；窄编辑器收进 ⋯ | v10 |
| WYS-11 | 复制所选单元格写入独立 Markdown 表格（首行作表头、补分隔行、保留列对齐）与 HTML 表格；正文中粘贴 Markdown 表格单独成块并渲染；粘贴到单元格从该格（或框选左上角）起逐格填入、行列不足扩展、粘贴区保持框选；普通文字格内粘贴为一行；经原生菜单「编辑 → 拷贝」也有效（框选期间保留不可见文字选区） | v11、v12 |
| WYS-12 | 格内框选文字时在文字下方弹出文本 + AI 双层卡片（上层只有行内工具 9 个），表格卡片同时收起；格式只作用于所选文字，可叠加，单元格内链接可渲染 | v13 |
| WYS-13 | 表格卡片默认在表格上方；所选格与表头隔超过 3 行或表头/卡片不在可视范围时，贴在所选格（区域最上一行）正上方 6 px、左对齐；上方放不下放下方；滚动、换格重新判断；水平不超出编辑器 | v23 |
| WYS-14 | AI 作用对象：普通选区、格内选中文字、所选单元格（以表格行发送，结果行列一致才逐格写回）、整表（表格卡片未选文字时、或整表框选） | v9、v10 |
| WYS-15 | ```` ```mermaid ```` 渲染为图形；「插入图表」菜单（流程图 / 时序图 / 线框图 / 思维导图 / 时间线）插入后单独成段并立即渲染；双击或悬停「编辑××」打开源码，源码下实时预览，行左「图表」；语法错误保留上次图形并提示「图表源码第 N 行有语法错误」；光标移出恢复图形；配色随宣纸/玄墨，切换主题重绘；去掉默认文字描边、彩色粗线、事件框提亮；分屏右侧渲染、无编辑按钮；离线 | v17 |
| WYS-16 | 视图按钮只显示图标（`</>` 代码 / 分屏 / 预览），名称在提示与无障碍名称中；无边框无外框；选中主色 + 淡主色底，悬停正文色 + 中性浅灰；键盘焦点细框 | v14、v16 |
| WYS-17 | 去掉顶部工具栏、底部状态栏、字数与评论数；「插入图表 \| 代码 / 分屏 / 预览」悬浮在编辑器内部右上角（距上、右约 8 px，避开滚动条，滚动时固定），半透明编辑器底色 + 模糊；仅鼠标悬停该编辑器、焦点在其内或菜单打开时显示，0.15 s 淡入淡出；各编辑器互不影响；插入菜单向左展开不超出编辑器 | v18–v21 |
| WYS-18 | 分屏：左 Monaco 源码、右只读实时预览；按源码位置双向同步滚动（主导侧顶边所在块 → 另一侧同一块、同一相对位置），表格/空行等高度不同处对齐，到顶到底同步，跟随滚动不反向带动 | v15 |
| WYS-19 | 框选 AI 工具栏、请求框、处理框、撤销条沿用 docs/612 组件与交互；非正文由新端点生成，前端在编辑器中替换（一次可撤销编辑），随后走面板原有保存；撤销条与 ⌘Z 撤销该次替换；处理期间原文被改则禁用替换；处理框距编辑器底 16 px，编辑器高度 < 300 px 时浮在编辑器下方 | 调研 §4、v18 |
| WYS-20 | AI 上下文：选区与前后各约 1500 字、内容类别（世界观介绍 / 设定 / 伏笔内容 / 伏笔备注 / 叙事规划视角 / 试验场样文 / 表格）、小说主题、文风、角色、设定与世界观、伏笔摘要；按类别说明这段文字的性质，避免按正文风格改写设定 | 调研 §4 |
| WYS-21 | 「添加评论」只在有评论目标的编辑器（世界观、文本设定）显示；评论锚点高亮、气泡、段落评论钮、孤儿评论、「查看批注」定位在实时预览中可用 | 调研 §3.2、§4 |
| WYS-22 | 无模型时 AI 功能禁用并提示；选中超过 1 万字禁用；创作要求不弹框选工具栏、Enter 开始任务、Shift+Enter 换行；只读编辑器不弹工具栏、不显示插入图表 | v5 原型、调研 §4 |
| WYS-23 | 桌面命令：撤销/重做/剪切/复制/粘贴/纯文本粘贴/全选、右键菜单、`md.bold` 等格式命令、`view.*`、`editor.focus`、`md.comment` 在实时预览中可用；Esc 依次关闭浮层（链接行 → 菜单 → 卡片 → 单元格框选 → 离开表格/图表源码），不被 `ai.stop` 抢；IME 组合输入不被打断 | 调研 §3.1、§8 |
| WYS-24 | 视图切换按源码偏移保留选区与滚动位置；`focusText`（对话芯片跳转）在实时预览中选中并居中 | 调研 §3.2、§8 |
| WYS-25 | 宣纸/玄墨两主题；窄面板；排版字体、字号、行高跟随桌面正文设置（与现预览 `.markdown-body` 相同的设置变量） | 调研 §3 |
| WYS-26 | 作品正文、章节候选稿、章节历史版本的编辑器保持现状（工具栏、状态栏、预览、框选 AI 单行工具栏均不变） | 调研 §6 Q1 |

## 3. 现状要点

- **编辑器壳** `src/components/editor/MarkdownEditor.tsx`：视图 `edit | split | preview | review`，默认 `defaultMode ?? "edit"`（:165）；工具条（字数、标注伏笔、评论开关、模式条，:435-466）；状态栏（:572-581）；预览为 `CommentablePreview`（有评论/伏笔时，:531）或 `MarkdownPreview`；分屏按滚动比例单向同步（:392-404）；框选 AI 发布者分 Monaco（:315-366）与预览（:551-561），`SelectionAnchor.view` 为 `"edit" | "preview"`（:41-52）；`focusText` 只处理 Monaco（:380-389）。
- **调用点**（`grep "<MarkdownEditor" src`）：纳入范围 `WorldPanel.tsx:163`（评论 WORLD）、`SettingContentEditor.tsx:95`（评论设定字段）与 `:190`（概念解释）、`ForeshadowPanel.tsx:329/351`（伏笔内容/备注，面板内草稿）、`PlanningWorkspace.tsx:1229`、`scenario/prose/ProseView.tsx:113`、`StoryTaskNavigationPanel.tsx:188`（创作要求，外层捕获 Enter）、`StoryWorkflowPanel.tsx:44/64/72`（只读）。排除 `ChapterContentPanel.tsx:428`、`CandidatePanel.tsx:221`、`ChapterHistory.tsx:184`。各调用点都能拿到 `novelId`（概念解释经 `commentsTarget.novelId`）。
- **评论**：`CommentablePreview.tsx` 按块渲染，锚点 `<mark>`、块后气泡、孤儿评论末尾集中（:240-256, 590）、选区评论圆钮 `addBtn`（:598）、段落评论钮 `blockBtn`（:611）、`md.comment`（:526）、`commentBridge.openers.preview`（:528-540）；Monaco 侧 `use-monaco-comments.tsx`（ViewZone）。`useTextComments` 的 `showAll` 默认 `true`（:226）。
- **框选 AI**：`src/components/content/selection-ai/` 的 `SelectionToolbar` / `SelectionRequestBox` / `SelectionAiPanel` / `useSelectionAiLayer`（宿主接口 `SelectionAiHost` 是章节保存模型：`chapterId`、`flush`、`beforeCommit/applyCommit`、`onHistory`）；服务 `src/lib/services/selection-ai.ts` 只认章节（基准版本 + hash 校验，`promptFor` 组合 `buildNovelSections` 等）；路由 `desktop/handlers/novels/[id]/chapters/[chapterId]/selection-ai/{route,commit/route,undo/route}.ts`；模板 `selection.rewrite`（`prisma/seed-templates.ts:208`）；`buildNovelSections(novelId, chapterId?, focus?, task)`（`src/lib/ai/context.ts:394`）章节可选。
- **桌面命令**（子代理只读核对）：`command-scope.ts:4-16` 把 `[contenteditable="true"]` 判为 `input`、`.monaco-editor` 判为 `markdown`、编辑器内其他元素判为 `preview`；`DesktopCommandController.tsx:77,80,98,132,134,142` 按 `markdown/preview` 门控 `md.*` 与文本键；Monaco 适配 `monaco-commands.ts`（`createMonacoCommandTarget` :195-225、别名表 :118-128、`setMonacoUndoOverride` :190-193）、`monaco-text-context.ts`、`markdown-actions.ts`（`md.bold` 等，⌘B/⌘I…，scope `markdown`）；预览适配 `preview-text-commands.ts`（只有 5 个 `text.*`，无撤销）与 `preview-selection.ts`；`use-editor-commands.ts` 的所有改写经 Monaco `executeEdits`，预览中先切到编辑视图。contenteditable 现走 `native-text-edits.ts` 的 `execCommand`（`ParagraphEditor.tsx:69-96` 是自注册适配器的先例）。命令目标同一时刻只能有一个注册接受（`command-targets.ts:8-20`）。
- **Esc**：global Escape 命令有 `ai.stop`、`worldline.escape`、`storyNavigation.escape`、`selectionAi.escape`，靠 `command-registry.ts:12-20` 的 `contexts` 避免冲突（SAU-12、RU-03 断言精确冲突集合），`markdown` 作用域另有 `md.selectionCancel`；`selection-ai-escape.ts` 归属表使 `ai.stop` 让位（`src/components/layout/ChatPanel.tsx:1691`）。`markdown` 作用域的 Esc 先交给编辑器，未消费才在冒泡阶段跑全局命令（`DesktopCommandController.tsx:142,153`）；其他作用域在捕获阶段分派，无可用命令时吞掉（`shortcut-dispatch.ts:45`、`:148`）。
- **文本键与菜单**：`textKey` 在捕获阶段匹配 `text.*` 后 `preventDefault` + `stopImmediatePropagation`（`DesktopCommandController.tsx:72-85`），原生 `copy`/`paste` 事件不会触发；`markdown` 作用域里 ⌘C/⌘X/⌘V 在冒泡阶段走文本上下文适配器（`captureTextShortcut`，跳过命令目标），⌘Z/⇧⌘Z/⌘A 交给编辑器自身键位（`:77,80`）；其他作用域先找命令目标，没有则走通用 DOM 捕获（`text-context-selection.ts:65-83`，`execCommand`）。原生菜单「编辑」各项经 `executeCommand` → `desktop:command` → 命令目标（`desktop/main/index.ts:978-985`、`DesktopCommandController.tsx:87-99`），不是 Electron `role`。桌面剪贴板 IPC 只有纯文本读写（`desktop/preload/index.ts:37-38`、`desktop/shared/ipc.ts:71-72`）。
- **现预览的 Markdown 覆盖**：`src/lib/markdown.ts:10-25` 用 marked GFM，渲染图片、原始 HTML、Setext 标题、引用式链接、自动链接、嵌套列表、缩进代码块等；设计原型只处理了其中一部分（§4.13 对照表）。
- **源码清单与目录**：修改 `MarkdownEditor.tsx`、`CommentablePreview.tsx` 等须同步 `docs/reuse-manifest.json` 的 `currentSha256` 与原因（CR611-61 单测校验）；修改 `command-scope.ts`、`command-runtime.ts`、`commands.json`、`command-registry.ts`、`monaco-commands.ts`、`markdown-actions.ts` 须 `npm run generate:commands`（`next.config.mjs` 构建前校验）。路由经 `docs/migration-map.json` → `scripts/generate-routes.mjs` → `desktop/service/routes.generated.ts`。
- **打包与许可**：渲染层依赖随 Next 静态导出打进 `out/`，`node_modules` 被裁剪，所以渲染层库的许可证必须显式复制：`scripts/prepare-package-resources.mjs:45-58` 的 `copies` 列表 → `runtime-licenses/` + `provenance.json`（`tests/packaging/packaged-resources.test.ts` 校验 sha256），并在 `THIRD_PARTY_NOTICES.md` 补行。主进程拦截一切非 `shakeink:`/`devtools:`/`blob:`/`data:` 请求（`desktop/main/index.ts:522`），CSP `default-src 'self'`（`static-ui.ts:15`）。
- **排版**：`.markdown-body` 规则 `globals.css:418-678`；桌面正文设置变量 `--desktop-body-font/size/line-height`（`desktop.css:180`）；主题由 next-themes 以 `<html class="paper|ink">` 切换（`providers.tsx:20`）。
- **测试**：`npm test` 只跑 `tests/unit`、`tests/integration`；浏览器用例逐文件 `node --import tsx --test tests/browser/<file>.test.ts`（esbuild 打包真实组件 + playwright-core Chromium，`tests/browser/selection-ai.test.ts:12-123` 为范式），`scripts/check-browser-file-regression.mjs` 逐文件全量；真实 Electron 用 `scripts/verify-*.mjs` 驱动隔离数据目录。

## 4. 方案

### 4.1 开关：`MarkdownEditor` 的 `live` 属性

- 新增可选属性 `live?: LiveEditorOptions`，`{ ai?: { novelId: string; kind: TextKind } }`。`TextKind` 为 `world | setting | concept | foreshadow-content | foreshadow-note | planning-intent | prose`，每类有中文标签与提示词说明（§4.6）。
- 传了 `live` 的编辑器：默认视图 `preview`（调用方显式 `defaultMode` 时以其为准）；新外框（§4.3）；预览为实时预览（§4.2）；分屏右侧为只读实时预览。`live.ai` 缺省时不弹框选工具栏（创作要求、只读编辑器）。
- **未传 `live` 的编辑器走原分支，渲染树、工具条、状态栏、`CommentablePreview`、框选 AI 单行工具栏全部不变**（WYS-26）。实现上把现有外框与预览抽成 `ClassicEditorChrome`（同文件内私有组件，代码原样搬移，不改行为），`live` 分支用新的 `LiveEditorChrome`；两者共享 Monaco、评论数据层、引用、命令注册。回归由现有 `chapter-reader`、`selection-ai`、`preview-text-commands`、`text-selection`、`text-context-menu` 浏览器用例保证（全部不改断言）。
- 调用点改动：`WorldPanel`（`kind: "world"`）、`SettingContentEditor`（`setting`，概念解释 `concept`）、`ForeshadowPanel`（`foreshadow-content` / `foreshadow-note`）、`PlanningWorkspace`（`planning-intent`）、`ProseView`（`prose`）传 `live={{ ai: { novelId, kind } }}`；`StoryTaskNavigationPanel`、`StoryWorkflowPanel` ×3 传 `live={{}}`。`SettingContentEditor.tsx:190`、`StoryWorkflowPanel.tsx:44/64/72` 已传 `defaultMode="preview"`（与新默认一致），其余范围内调用点不传。概念解释的 `novelId` 取自可选的 `commentsTarget`（`SettingContentEditor.tsx:141`；`SettingPanel` 总会注入），缺省时不开 AI。
- **挂载方式**（`implementation-boundaries.md:83`「不重挂载丢选区/撤销/草稿」；第 2 轮 N-B1、N-M4）：
  - **实时预览常驻**：`live` 分支的渲染树固定为 `grid` 三格（Monaco 格 / 分隔线格 / 实时预览格），实时预览的 DOM 节点始终在同一个父节点内，预览、代码、分屏只靠 CSS 切换各格的显示与列宽；代码视图时实时预览格 `display: none`（回到时 `requestMeasure`）。分屏时同一实例经 `Compartment` 重配置为只读，不重建。实时预览的撤销栈、选区跨视图保留。
  - **Monaco 按需挂载**（与现状相同）：只在代码或分屏视图挂载于 Monaco 格，离开即卸载，代码视图里的撤销记录在离开后不保留（与现有编辑器一致，本次不改变）。挂载时以当前值初始化，所以不存在「隐藏的 Monaco 每次键入整篇替换」的问题；Monaco 的选区发布、跟踪范围、闪烁只在它挂载（即可见）时存在。
  - 在 Monaco 中做的修改经 `onChange` 回到父组件，实时预览按差异同步（`addToHistory: false`）；CodeMirror 的历史会把之前的撤销记录映射过这些修改（协同编辑同一机制），回到预览后 ⌘Z 只撤销预览里的编辑。
  - 旧分支（正文等）仍按原方式条件挂载，不受影响。

### 4.2 实时预览模块 `src/components/editor/live/`

由设计稿 `src/live-preview.js`、`table.js`、`diagram.js`、`formats.js` 移植为 TypeScript，按职责拆分，纯逻辑与 DOM 分离以便单测：

| 文件 | 内容 |
|---|---|
| `markdown-syntax.ts` | lezer 扩展：`Highlight`（`==`）、`Underline`（`<u>…</u>`，先于 `HTMLTag`）、`InlineMath`（`$…$`，两侧非空格、不跨行）、`SingleTildeStrike`（`~x~`，与 marked GFM 一致渲染为删除线）。语言基于 `commonmarkLanguage` + `GFM`（表格、任务、删除线、自动链接），**不启用** `markdownLanguage` 附带的 Subscript、Superscript、Emoji（`lang-markdown` `index.js:63`；否则 `~x~` 会成为下标，与现预览不同）。导出 `parseMarkdown(text)`（独立解析器，供 Monaco 侧格式命令用） |
| `decorations.ts` | 隐藏标记、行样式、空块提示、行左标注、分隔线、任务框、列表圆点、代码块（highlight.js 着色，与现预览同 token 类）、空行压缩、评论锚点与 AI 标记；隐藏范围进 `atomicRanges`；拖选期间冻结显隐（`pressEffect`） |
| `keymap.ts` | 空引用行回车退出、列表延续（`insertNewlineContinueMarkup`）、标题/引用/列表开头退格去标记、表格与图表的 Esc |
| `formats.ts` | **纯函数**：`formatState(tree, text, from, to)` 返回各格式按下态；`toggleInline(tree, text, from, to, key)`、`clearInline(...)`、`toggleBlock(text, from, to, key, level?)`、`setLink(...)` 返回 `{ changes, selection }`（源码偏移）。CodeMirror 与 Monaco 共用（Monaco 侧用 `parseMarkdown`） |
| `table/model.ts` | 纯函数：`parseTable`、`serializeTable`、`cellRange`、`rangeTable`、`tableHtml`、`pastedTable`、`applyRangeOutput` 的计算部分、`cellHas/cellWrap/cellClear`、单元格 HTML ↔ Markdown |
| `table/widget.ts` | `TableWidget`：逐格编辑、表格卡片（表格工具 / 单元格工具 + AI 行）、矩形框选（含隐藏文字选区，v12）、复制剪切粘贴、格内文字卡片的接入、卡片定位（v23）、窄编辑器收纳 ⋯ |
| `table/placement.ts` | 纯函数：`tablePlacement({ anchorRow, header, card, cell, view, editor })` → `{ mode: "table" \| "above-cell" \| "below-cell", top, left }`（FAR_ROWS = 3、GAP = 6） |
| `diagram.ts` | Mermaid 懒加载（首次遇到图表时 `import("mermaid")`）、主题变量取自 CSS 令牌、`securityLevel: "strict"`、按源码 + 主题缓存、错误行号提示、`DiagramWidget` / `DiagramPreviewWidget`、模板 |
| `math.ts` | KaTeX 懒加载渲染 `$…$`（`throwOnError: false`，错误时显示源码样式）；KaTeX CSS 与字体随包 |
| `scroll-sync.ts` | 纯函数：按源码行/块映射两侧滚动位置（§4.4） |
| `LiveMarkdownView.tsx` | React 包装：受控 `value` / `onChange`、`readOnly`、`placeholder`、主题与正文设置变量、评论与 AI 接入点、命令目标注册；`ref` 暴露 `view()`、`selection()`、`setSelection()`、`replace(range, text, userEvent)`、`scrollToOffset()` |
| `live.css` | 与 `.markdown-body` 同一组令牌与规则（宣纸/玄墨）写成行级类，由 `globals.css` 引入 |

- **换行符**（第 2 轮 N-M1）：载入时检测 `value` 的换行；全部为 `\r\n` 时设 `EditorState.lineSeparator` 为 `"\r\n"`，对外的值一律取 `state.sliceDoc()`（按该分隔符拼接，`@codemirror/state` `index.js:2698-2700`），比较、`onChange` 都用它，因此 CRLF 文档打开与编辑都不改写行尾；CodeMirror 偏移把换行计 1 个字符，`live/eol.ts` 提供 `toSource(pos)` / `fromSource(offset)`，在评论锚点、AI 选区与引文、分屏映射、Monaco 交互这些边界上换算（LF 文档为恒等）。混用 `\r\n` 与 `\n` 的文档按 `\n` 拆行：打开不改写，作者第一次编辑后整篇行尾统一为 `\n`（台账记录这一行为）。单测覆盖 LF、CRLF、混用三种样本。
- **受控值同步**：本地编辑经 `updateListener` 回调 `onChange(state.sliceDoc())`（仅在作者或命令产生的事务后调用，外部同步与装饰更新不触发）；外部 `value` 变化（自动保存回读、AI 替换后父组件回写、他处修改）且与当前文档不同时，计算公共前后缀，只替换中间差异（`addToHistory: false`，选区随映射），不重建视图，保留撤销栈与 IME 状态。父组件传回自己刚发出的值时不触发任何事务。
- **不改写原文**：除作者操作外不产生任何事务；打开文档、切换主题、渲染图表/公式都只是装饰。单测：对一组 Markdown 样本挂载后 `doc === value`。
- **只读**：`EditorState.readOnly` + `EditorView.editable(false)`，放在 `Compartment` 里，`readOnly` 属性变化（如创作要求 `readOnly={busy}`）或分屏切换时重配置，不重建视图。两种只读要区分：「只读编辑器」（`readOnly` 属性）不显示格式提示、标注、任何卡片与插入图表按钮；「分屏右侧」只读但框选后显示 AI 层（无格式层，WYS-08），替换写入左侧 Monaco（§4.6）。
- **流式只读**（`StoryWorkflowPanel.tsx:64/72` 逐 token 更新）：外部值同步合并到每帧一次；图表渲染在源码停止变化 400 ms 后才进行，只读时语法错误不显示提示，显示为代码块样式的源码。
  - 实施偏离（代码审核第 4–6 期建议 1，2026-12-12 登记）：调用方没有「正在流式」信号，`StoryWorkflowPanel` 只传 `readOnly`，`LiveMarkdownView` 的每帧合并也作用于所有只读视图。因此 400 ms 静止延迟和「语法错误显示为源码」用于**所有只读视图**，包括分屏右侧和带 `readOnly` 的编辑器。影响：这些视图里尚未缓存的图表第一次出现时，会先显示源码 400 ms 再变成图形，高度跳一次，分屏同步随后重新对齐；已缓存的图表立即显示。若要只让流式视图延迟，需要从 `MarkdownEditor` 经 `LiveEditorChrome`、`LiveMarkdownView`、`decorations.ts` 传一个 `streaming` 标志到 `DiagramWidget`，本期不做。
- **块控件高度**：评论气泡、Composer、图表、公式、表格在 `toDOM` 之后才确定高度。每个控件给 `estimatedHeight`，容器挂 `ResizeObserver`，尺寸变化时 `view.requestMeasure()`；卡片定位、分屏同步只在测量完成后读取 `lineBlockAt`/`coordsAtPos`。评论气泡与 Composer 的控件以线程 id（Composer 以固定 key）做 `eq`，`toDOM` 从缓存 `Map` 复用同一个容器元素，React portal 不因上方文字变化而重挂载，草稿与焦点保留。
- **DOM 约束**：CodeMirror DOM 上不加 `.markdown-body`、`[data-block]`（避免被 `preview-selection.ts:6-9`、`installPreviewTextCommands` 当作旧预览）；所有块控件与浮层根节点加 `data-live-widget`（命令作用域据此排除，§4.9）。挂载时 `ensureSyntaxTree(state, doc.length, 200)`，避免大文档中表格先以源码闪现。
- **性能**：装饰与块控件由 `StateField` 构建（块装饰只能来自状态字段）；只在文档、选区、焦点或语法树变化时重建；表格/图表控件以源码与位置做 `eq`，未变的不重建 DOM。预算：5 万字文档逐字键入单次事务处理 < 16 ms（浏览器用例测量，§7）。

### 4.3 外框（`LiveEditorChrome`）

- 根节点仍是 `.desktop-markdown-editor`（命令目标、`desktopEditorTarget()`、框选 AI 层的 `panelHost` 都依赖它），加 `data-live-editor`。无工具条行、无状态栏、无字数与评论数（WYS-17）。评论开关随按钮一起删除，`showAll` 保持默认 `true`。
- 悬浮按钮组 `.md-float-tools`（`role="toolbar"`，`aria-label="编辑器视图"`）：插入图表（非只读）、分隔线、视图按钮（`modes` 过滤、`aria-pressed`、`title` 与 `aria-label` 为视图名）；绝对定位 `top: 8px; right: calc(滚动条宽 + 8px)`，滚动条宽由 `ResizeObserver` 量出写入 CSS 变量。显隐：`opacity` 过渡 0.15 s，`.desktop-markdown-editor:hover`、`:focus-within`、菜单打开时为 1；不改 `pointer-events`（悬停到达按钮时编辑器本就处于悬停态，键盘 Tab 到按钮时 `:focus-within` 生效）。
- 视图按钮图标：`</>`（与格式工具「行内代码」同一图形）、分屏、预览；选中/悬停/焦点样式按 v16。
- 插入图表菜单：复用 `DropdownMenu`（与现有菜单一致的键盘与关闭行为），`align="end"` 向左展开，五个模板（§4.8）。代码视图中插入时先切到预览再插入（设计稿行为）。
- 正文留白 44 px / 窄面板 22 px：以编辑器自身宽度判断（容器查询 `@container`，宽 < 520 px 为窄），不依赖审核页的 `data-width`。
- 外壳：`live` 分支渲染 `.md-live-shell`（`position: relative`，不裁剪）包住 `.desktop-markdown-editor` 根节点（仍 `overflow-hidden`）与其后的 `.md-live-outside` 插槽。框选 AI 层通过参数显式拿到 `root`（编辑器根）与 `panelHost`（处理框挂载点：编辑器高度 ≥ 300 px 为根内底部、距底 16 px；< 300 px 为外侧插槽），不再用 `closest(".desktop-markdown-editor")` 推断；Esc 归属的 `root()` 用同一个根。旧分支沿用现有推断。
- 紧凑阈值参数化：文本宿主 520 px（设计稿），正文宿主保持 480 px（WYS-26）。
- 滚动条宽：实时预览取 `scrollDOM.offsetWidth - clientWidth`；Monaco 视图取 `getLayoutInfo().verticalScrollbarWidth`（Monaco 滚动条自绘）。Monaco 查找框显示时（`.find-widget.visible`）悬浮按钮组隐藏，避免重叠。
- `editor.focus`：`live` 分支在预览视图聚焦 CodeMirror（`view.focus()`），代码视图聚焦 Monaco。

### 4.4 分屏（左 Monaco、右只读实时预览）

- 右侧为 `readOnly` 的 `LiveMarkdownView`，与左侧同一 `value`。
- 同步：`scroll-sync.ts` 定义两侧共同的「块」= 实时预览的行块（`lineBlockAtHeight`，表格/图表/代码块是一个块，覆盖其全部源码行）。主导侧取顶边所在块与块内相对位置 `k`：左侧（Monaco）用 `getVisibleRanges()[0]` 与 `getTopForLineNumber(line)` 得到顶边行与行内偏移，换算成源码行区间；右侧用块的 `from/to` 行号。两侧以「两块源码行区间的并集」为同一单元，跟随侧滚到并集起点 + `k` × 并集高度。到顶/到底直接对齐。
- 回环抑制：跟随侧记下自己设定的 `scrollTop`，收到的滚动事件与之相差 < 2 px 时忽略；新内容测量后下一帧再对齐一次（设计稿同法）。
- 替换现有按比例单向同步（:392-404）；`live` 未开启时保留旧逻辑不变。

### 4.5 评论（世界观、文本设定）

- 数据层不变：`useTextComments`、`resolveAnchor`、`renderBubble`、`CommentComposer`、草稿列表、`comment-save-coordinator`。
- 锚点：`Decoration.mark({ class: "text-comment-anchor", attributes: { "data-thread-id" } })`，样式沿用 `globals.css` 的 `.text-comment-*`。
- 气泡：在锚点末行之后放块控件（`Decoration.widget({ block: true })`），控件 DOM 是一个空容器，由 React `createPortal(renderBubble(rt))` 渲染；`isExpanded` / `onToggleThread` 与旧预览同语义（锚点末尾的展开/收起图标）。孤儿与整体评论在文末块控件集中展示（同 `CommentablePreview` 末尾区）。
- 新建评论：框选卡片「添加评论」与 `md.comment` 打开 `CommentComposer`，放在选区末行后的块控件里；`commentBridge.openers.live` 提供给框选 AI 层（与 `openers.preview` 同协议）。段落评论钮：悬停段落时显示在段落左上方、左侧留白内 10 px、段首下 2 px 处（与旧预览 `CommentablePreview` 同图标同位置规则），composer/卡片打开期间不显示。
- 「查看批注」定位与 `focus.firstComment`：依赖 `foreshadowTarget`/`referenceFocus`（`MarkdownEditor.tsx:198-229`），范围内调用方都不传，**不适用**；保留旧分支逻辑不动。`live` 分支若日后收到该请求，滚到首个锚点居中（实现留接口，不在本次用例范围）。
- 门槛与旧预览一致：只读不能新建；`hideSelectionButton` 时不显示旧的选区圆钮（实时预览本来就没有圆钮，入口是卡片）。

### 4.6 框选 AI 与格式工具（非正文）

**前端**

- `SelectionAnchor.view` 扩为 `"edit" | "preview" | "live"`，并加 `target?: SelectionTarget`：`{ type: "text" }`、`{ type: "table"; from; to }`、`{ type: "cells"; from; to; range }`（单元格框选，`apply` 逐格写回）。实时预览发布者：鼠标松开、双击、键盘停 300 ms（同 Monaco 节奏），`rects` 用 `view.coordsAtPos`，`viewport` 为滚动容器，`reselect` 恢复 CodeMirror 选区。`live.ai` 开启时 Monaco（代码视图与分屏左）也发布，卡片同样两层。
- `useSelectionAiLayer` 增加宿主类型：现有 `SelectionAiHost` 改名 `ChapterSelectionHost`，行为与调用不变；新增 `TextSelectionHost { kind: "text"; novelId; textKind; disabled; liveText(); applyReplacement(range, text): boolean; revision() }`。
- **接线**：`LiveEditorChrome` 在 `live.ai` 存在时调用 `useSelectionAiLayer(textHost, { root, panelHost, compactWidth: 520 })`，把返回的 `selectionActions` 接到实时预览与 Monaco 的发布者；`onChange` 中调用层的 `onEdited`（每次本地或同步进来的变更）。`applyReplacement` 是源码级操作：在当前**可编辑**的编辑器上执行——预览视图为 CodeMirror 事务（`userEvent: "input.ai"`），代码视图与分屏（含右侧只读面板上的框选）为 Monaco `executeEdits`（前后 `pushUndoStop`）。
- **替换**：先以跟踪范围（CodeMirror `mapPos` / Monaco 装饰 / 文本差异跟踪，同正文的 `previewRange` 做法）核对原文仍等于 `quote`，否则进入冲突态；通过则替换一次，闪烁新文字，显示撤销条 10 s。没有服务端提交、没有版本历史（Q4）。
- **撤销**（第 2 轮 N-M6）：只有一套判定。替换记下 `{ editor, historyDepth, range, original, replacement }`。
  - 撤销条点击、或 ⌘Z / 菜单撤销被 `setLiveUndoOverride` / `setMonacoUndoOverride` 询问时：若替换所在编辑器仍挂载、且这次替换仍是它撤销栈的栈顶（CodeMirror `undoDepth` 与记录相同、之后没有新事务；Monaco 同理按版本号），**不接管**，执行该编辑器的原生撤销（一次撤销恰好撤掉替换）；否则（视图已切换、替换所在 Monaco 已卸载）执行源码级反向替换：跟踪范围内的文字仍等于替换结果时换回原文，不等时撤销条消失并提示「替换后内容已改动，请用撤销键逐步撤销」。
  - 之后有其他编辑则撤销条消失、不再接管（与正文同规则）。因此「跟踪范围内文字不等于替换结果」在正常流程中不可达（任何编辑都先让撤销条消失），保留为防御分支，由纯函数单测覆盖。
  - 分屏中在右侧只读面板框选并替换后，焦点移到左侧 Monaco 的替换结果末尾（否则 ⌘Z 落在 `preview` 作用域无人处理）。
- `escapeLayer` 增加 live 分支：关闭卡片时把 CodeMirror 选区收拢到选区末尾（同 Monaco 分支），不调用 `window.getSelection().removeAllRanges()`。
- `SelectionToolbar` 增加可选 `formatRow`：文本宿主传入、正文不传（正文仍为单行，WYS-26）。`formatRow` 组件 `SelectionFormatRow` 渲染 WYS-06/07/08 的按钮、标题菜单、更多格式菜单、链接行；按钮执行 `formats.ts` 的结果：实时预览中 `view.dispatch`，Monaco 中 `executeEdits("selection-format")`（前后 `pushUndoStop`），并在执行后重新发布同一选区以保留卡片。格内文字卡片（WYS-12）用同一组件的 `cell` 变体（只有 9 个行内工具），执行改为表格控件提供的单元格 DOM 操作。分屏右侧（只读）的卡片只有 AI 层。
- 代码视图（Monaco）中的差异如实保留：格式卡片按钮用 `formats.ts` 的切换语义；⌘B 等快捷键仍走 Monaco 现有的 `markdown-actions.ts`（行为不改，避免波及正文）。实时预览中 ⌘B 等走 `formats.ts`（§4.9）。
- 表格卡片的 AI 行复用 `SelectionToolbar` 的 AI 部分（抽出 `SelectionAiRow`），点击时由表格控件给出当前目标：格内选中文字 → `text`；单元格框选（非整表）→ `cells`；其余 → 整表 `table`。`cells` 的结果须能解析为与框选同行同列的表格行，否则处理框提示「结果的行列与所选单元格不一致，无法替换」，替换按钮禁用（v10）。
- 卡片宽度、两层对齐、紧凑收纳的计算放在 `SelectionFormatRow` 的布局 effect 中（量取 AI 行最大内容宽度，按 WYS-08 规则决定卡片宽与收纳），并有纯函数 `fitFormatRow(widths, available, compact)` 便于单测。
- 「添加评论」按钮只在有 `commentBridge.openers.live`（或 `edit`）时显示，否则连同分隔线隐藏（设计稿同）。
- 创作要求：`live.ai` 缺省，不弹卡片；外层 `onKeyDownCapture` 捕获 Enter 开始任务，Shift+Enter 由 CodeMirror 换行（列表延续照常）。用例确认 CodeMirror 在捕获阶段被阻止后不插入换行。面板规则优先：光标在表格单元格内按 Enter 同样开始任务（不新增行），Shift+Enter 在单元格内无动作（单元格不允许换行）。

- 实施偏离（第 7 期前端，2026-12-12 登记）：
  - 格内文字卡片的格式按钮不做单元格 DOM 操作，而是对该格源码做格式切换（`table/model.ts` 的 `cellFormat`，与 `formats.ts` 同一组纯函数），再原地重绘该格并选回同一段文字。原因：第 3 期代码审核 8+3 M1 之后单元格靠源码映射写回，DOM 操作后再反推源码会改写转义、代码与实体。
  - 撤销记录（`{ editor, 栈深度或版本号, range, original, replacement }`）放在文本宿主里（`live/LiveSelectionAi.tsx`），宿主接口在 `applyReplacement` 之外多出 `undoNeedsTakeover(receiver)` 与 `undoReplacement()`。判定是 `src/lib/selection-ai.ts` 的纯函数 `replacementUndo` / `undoTakeover`（WU-92），规则即本节「撤销」：替换所在编辑器仍挂载且仍为栈顶就用它的原生撤销。实时预览始终挂载，所以在分屏中（只读）也走 CodeMirror 原生撤销：先把同一改动写进左侧 Monaco（`model.applyEdits`，不入栈），再经 `LiveMarkdownView.whileEditable` 临时解除只读执行 `undo`（代码审核第 7 期必须修改 1；原先的「分屏中改为 Monaco 反向替换」会让 CodeMirror 栈顶残留这次替换，之后在预览中逐步撤销到这一步时原文被插入两遍并被自动保存，WB-224b）。只有替换不再是栈顶、或替换所在的 Monaco 已卸载时，才做源码级反向替换（`reverseUndo`），它不进入任何编辑器的撤销栈。
  - `formats.ts` 的 `toggleInline` 在 CJK 相邻时按顺序尝试：Markdown 标记 → 新格式写成 HTML 标签 → 新标记放在外层格式标记之外（`甲==**乙**==丁`）→ 外层格式改写成 HTML 标签（`前文<strong>\`甲乙丙\`</strong>后文`、`甲<strong>==乙==丙</strong>丁`），取第一个「新格式解析出来、且选区涉及的其他格式都还在」的方案；都不行时返回 null（不改动），绝不静默丢格式（代码审核第 7 期必须修改 3）。七种行内格式两两叠加的 42 种顺序在正文与格内各验证一遍（WU-06c/d），只有行内代码与行内公式互套（语义上不可能）返回 null；部分选中另测（WU-06e）。
  - 「添加评论」在文本宿主中缺少评论目标时连同分隔线隐藏；正文工具栏仍显示禁用按钮（WYS-26 不变）。有评论目标时，分屏右侧（只读）卡片上的「添加评论」禁用：只读视图不注册 `openers.live`（代码审核第 7 期建议 1，WB-70b）。
  - 「续写」作用于整表与单元格（v9/v10：表格卡片下行与框选时同一 AI 工具栏，含续写，所以保留）：整表续写要求「在表格末尾续写新的行，输出包含原有的全部行与新增的行的完整表格」，单元格续写要求「每格输出原文加续写的完整内容」；模板 `selection.rewrite-text` 第 2 条要求改为「续写按本次任务的说明输出」。前端对整表与单元格的结果一律整体替换（不再走「原文 + 输出」的拼接），处理框不再把原文另显示一遍，字数以所选单元格（表格行）计（代码审核第 7 期必须修改 4、建议 3；WI-12b、WB-235c、WB-234）。
  - 处理中与完成后，表格卡片的 AI 行全部禁用（提示「正在处理当前 AI 修改，请先完成或放弃」），与正文卡片在处理期间不出现一致（代码审核第 7 期必须修改 2，WB-235b）。
  - 取消格式（`unwrapNodes`）时，内容移到行首只在这一行真的会变成另一种块时才转义：比较该位置去掉标记前后的块结构（`blockChain`）。叠加的另一种格式自己的标记（`***粗体***` 取消斜体后的 `**`）不再被转义（复审 N1，WU-06f）。
  - 格内有焦点时，`LiveComments` 不重发评论锚点（编辑期间锚点随改动映射，格内高亮照常），焦点离开表格后补发；表格控件重画有焦点的格时，只要 DOM 改了就按渲染文字位置恢复选区；格内键入写入后若单元格失焦，把焦点和光标还给它（复审 N2，WB-200e）。
  - 整表结果须是一张表、表头列数与原表相同，续写时行数不少于原表，否则提示「结果不是与原表同列数的完整表格，无法替换」并禁用替换（`selection-ai/text-replacement.ts`，复审建议 1，WU-97、WB-235d）。续写的基础说明按 `shape` 选：整表「在末尾续写 1–3 行」，单元格「每格续写一两句」（复审建议 2，WI-12b）。
  - 已知取舍（复审建议 3，未做）：分屏撤销经 `whileEditable` 切换只读，表格与图表控件的 `eq` 含只读，因此重建两次（图表重绘一次、闪一下，不影响数据）。要避免，需要让 `decorations.ts` 与各控件改用独立于 `EditorState.readOnly` 的只读判断，波及第 2–6 期的只读逻辑，本期不改。
  - 表格内的评论锚点不再在 CodeMirror 中加 mark 装饰（块控件里画不出来，变化时还会让 CodeMirror 重插表格 DOM、使单元格失焦），由表格控件在单元格内画；有焦点的格按渲染文字位置保留光标与选区后重画，组合输入期间不重画（代码审核第 7 期建议 5，WB-200d）。

**服务端**

- 请求另带 `shape: "text" | "table" | "cells"`（用例审核 M4）：`table` 为整张表格源码、`cells` 为所选单元格组成的表格行。模板变量 `shapeGuide`：`text` 为空；`table` 要求「输出完整的 Markdown 表格，保留表头与分隔行，列数不变」；`cells` 要求「输出与输入同样行数、同样列数的表格行（每行以 `|` 开头与结尾），不要输出表头分隔行」。`cells` 的结果仍由前端 `applyRangeOutput` 校验行列（§4.6 前端）。
- 新模板 `selection.rewrite-text`（`prisma/seed-templates.ts`，`template-library.ts` 启动时补齐）：变量 `novelTitle`、`kindLabel`、`kindGuide`、`shapeGuide`、`action`、`instruction`、`requirement`、`theme`、`style`、`characters`、`settings`、`foreshadows`、`before`、`selection`、`after`、`continuation`。`kindGuide` 按类别说明文字性质与改写边界（如设定说明保持说明文体、不写成小说叙述；叙事规划写讲述意图；试验场样文按正文文风）；`instruction` 复用 `SELECTION_AI_ACTIONS`，其中「情节」字样对非叙事类按 `kindGuide` 理解（模板中写明）。提示词库计数 `docs/prompt-library-expansion/coverage.json` 相应 +1。
- 服务 `prepareTextSelectionRewrite(scope { userId, novelId }, input)`（`src/lib/services/selection-ai.ts` 新导出）：校验 `action`、`kind`、`quote` 非空且 ≤ 1 万字、`before`/`after` 各 ≤ 1500 字（前端截取，按段落边界，复用 `cutAtParagraph` 规则）、`requirement` ≤ 2000、`continuation` ≤ 20 万；作品归属：路由 `getOwnedNovel(id)`，服务内再按 `userId` 查 `novel`（不存在即 404，同章节端点的 `ownedChapter` 思路）；模型 `resolveLocalModel(userId, "text", modelId, "selection")`（失效不回退）；上下文 `buildNovelSections(novelId, undefined, undefined, requirement + "\n" + quote)`（选中文字并入 `task` 以提高相关性）的主题、文风、角色、设定、伏笔，按 `CONTEXT_LIMITS` 截断；`streamGeneration` 用量动作沿用 `selection.<功能>`。不读写任何内容表（替换在前端），所以不需要版本或 hash 校验。
- 路由 `POST /api/novels/[id]/selection-ai`：`desktop/handlers/novels/[id]/selection-ai/route.ts`，SSE 事件与章节端点相同；`docs/migration-map.json` 登记（桌面新增）→ `generate-routes`。
- 隐私：不记录选区、前后文与要求原文；输出不落库（同 docs/612）。
- 状态机 `use-selection-ai.ts`：请求体与端点由宿主提供（`buildRequest(task)`）。章节宿主保持现有 `baseVersion + baseHash` 与章节端点；文本宿主发 `{ kind, action, quote, before, after, requirement, modelId, effort, continuation }` 到新端点。停止、继续、重试、冲突检测（`checkChanged`）逻辑共用。

### 4.7 表格

- 行为按 WYS-09–14 移植设计稿 `table.js`。每次结构修改（对齐、插删行列、互换、删表、粘贴、单元格整体格式、清空）把该表源码整体替换为一次事务（`userEvent: "input.table"`），修改后按 `pendingFocus` / `pendingRange` 恢复焦点格与框选（控件按源码重建）。
- 格内键入：单元格 `input` 事件把该格 DOM 转回 Markdown（`cellMarkdown`），只替换该格源码区间之外不变的整表源码，并用 `__typing` 标记让 `updateDOM` 保留现有 DOM，不打断光标和 IME。`compositionstart`–`compositionend` 期间不提交，结束后提交一次。
- 单元格 HTML ↔ Markdown 覆盖 `**` `*` `~~` `` ` `` `<u>` `==` `$` `[]()`，`|` 转义为 `\|`，换行转空格。
- **剪贴板与撤销不能依赖浏览器原生事件**（审核 B1）：桌面端 ⌘C/⌘X/⌘V/⌘A/⌘Z 在捕获阶段被 `textKey` 截走，原生菜单走命令目标。表格控件因此提供 `TableTextApi`（`copy()`、`cut()`、`paste(text)`、`selectAll()`、`undo()`、`redo()`、`canCopy()`、`canPaste()`），由两处接入：
  - **命令目标**（`live-commands.ts` 的 `createLiveTableCommandTarget`）：`accepts` 接受该表格的单元格（`input` 作用域）与框选态焦点格；`text.copy` → `rangeTable` 生成的独立表格文本 + HTML（未框选时为格内选中文字），`text.cut` → 复制后清空，`text.paste` / `pastePlain` → 逐格填入或格内一行，`text.selectAll` → 两段全选，`text.undo/redo` → CodeMirror 历史（框选态 ⌘Z 先取消框选）。原生菜单「编辑」各项同经此目标。
  - **文本上下文适配器**（`registerTextContextAdapter`，仿 `ParagraphEditor.tsx:69-96`）：右键菜单与通用捕获路径（`captureTextShortcut`）使用同一组 API，`isCurrent` 比较表格源码与框选范围。
  - 浏览器环境（非桌面）下仍监听原生 `copy`/`cut`/`paste` 事件作为后备；框选期间保留不可见文字选区（v12），使浏览器的复制命令可用、WebKit 能收到按键。
- **HTML 内容安全**：`tableHtml` / 单元格渲染中的链接只保留 `http(s):` 与 `shakeink:` 协议，其他协议（如 `javascript:`）输出为纯文字；文本一律转义。
- **HTML 剪贴板**：桌面 IPC 只有纯文本。新增 `desktop:clipboard-write-content`（照 `desktop:clipboard-write` 的写法：`trusted(event)`、窗口聚焦、zod 校验 `{ text, html? }` 各 ≤ 1 MiB（与现有 `desktop:clipboard-write` 的上限一致，`desktop/main/index.ts:751`），`desktop/main/index.ts:748-753`），preload 暴露 `writeClipboardContent({ text, html? })`，主进程 `clipboard.write`；扩展 `tests/unit/clipboard-ipc.test.ts`。`desktop/main/index.ts`、`desktop/preload/index.ts`、`desktop/shared/ipc.ts` 各加一项；这三个文件有 docs/631 未提交的改动，只做追加、不动其他行，编辑前重新读取）。浏览器环境用 `navigator.clipboard.write([ClipboardItem])`。
- **粘贴**：正文中键盘与菜单粘贴都经实时预览的文本适配器 / 命令目标调用同一个 `pasteMarkdown(view, text)`（识别 Markdown 表格并单独成块，其余按 CodeMirror 插入）；`domEventHandlers.paste` 只作浏览器后备。单元格内经 `TableTextApi.paste`。
- 卡片定位按 WYS-13，`table/placement.ts` 计算，滚动（rAF 节流）、聚焦换格、框选变化、文字卡片收起时重算。
- 撤销：所有修改都是 CodeMirror 事务，`text.undo` / ⌘Z 逐步撤销；框选期间 ⌘Z 先取消框选再撤销（v12 修复）。
- 只读（分屏右侧、只读编辑器）：单元格不可编辑、无卡片。

- 实施偏离（真实环境缺陷修复第六、七轮审核，2026-12-13）：切分状态下进入单元格要经过「交接」（整表同步重建后在新格恢复焦点）。左键按下被 `preventDefault`，浏览器不再做原生拖选，格内拖选改由 `document.caretRangeFromPoint` 记锚点、`getSelection().setBaseAndExtent` 延伸（第六轮 N4）。两点已知边界：① 按下点正好落在某个字符的正中时，`caretRangeFromPoint` 与 Chrome 原生拖选的命中取整不同，切分与整表可能相差一个字符（两个方向都出现过，见代码审核第七轮 S-f 的实测表）；② `document.caretRangeFromPoint` 只有 Chromium / WebKit 提供，Firefox 下拖选延伸不生效（可选调用，不会抛错）。桌面安装包为 Electron（Chromium），不受影响；本条只作登记，不改行为。
- 实施偏离（真实环境缺陷修复第三轮审核，2026-12-13，用户确认保留）：设计稿 v6「表格始终渲染」有一处例外。编辑器聚焦且主光标落在顶层表格的正文行内或控件末端时（方向键、⌘↓、退格、撤销、在表格下一行键入等），从光标所在行到表格末尾显示为 Markdown 源码行，其余行仍渲染；光标离开后整表恢复渲染。点击单元格编辑不受影响。原因：控件内部没有 DOM 落点，输入法组合和键入会落到表格上方或丢字（BUG-630-03 及第三轮审核 M1/M2）。实现为 `live/decorations.ts` 的单一选区规则（`cm-md-table-src`），用例 WB-37f、WB-38–WB-38g（§6.3 登记）。

### 4.8 图表与公式

- `diagram.ts` 首次需要时 `await import("mermaid")`，`initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", themeVariables, themeCSS })`；`themeVariables` 从 `<html>` 当前主题的 CSS 变量读取（宣纸/玄墨两套，取自设计稿 `diagram.js`），主题切换时（`MutationObserver` 监听 `<html class>`）清缓存并重绘可见图表。
- `DiagramWidget`（未聚焦块）与 `DiagramPreviewWidget`（光标在代码块内：源码行 + 下方实时预览，行左「图表」）；渲染失败保留上次图形并显示「图表源码第 N 行有语法错误」（取 Mermaid 错误中的行号，无行号时「图表语法有误」）；`render` 失败后清除 Mermaid 留在 `<body>` 的错误节点。
- 模板文字（流程图 LR、时序图、线框图 `block`、思维导图、时间线）照设计稿；插入位置：当前行后（空行则在该行），前后各保证一个空行，光标落在块后空行。
- 公式：`$…$` 在光标不在公式内时渲染为 KaTeX 行内公式（`displayMode: false`，`throwOnError: false`）。光标进入公式时显示 TeX 源码供编辑，**两侧 `$` 仍隐藏且为原子范围**（遵守 v4「标记始终隐藏」，审核 M3），源码以公式样式（衬线斜体、浅底）显示，离开即渲染。KaTeX 解析失败时显示源码样式并带虚线下划线，不弹错误。`$$…$$` 块公式不在本次范围（设计稿未涉及）。
- 只读与分屏右侧：渲染图形与公式，无编辑按钮。
- 代码视图（Monaco）显示源码，不渲染。

### 4.9 桌面命令、右键菜单、Esc、IME

- **作用域**（审核 M8；第 2 轮 N-M3）：`command-scope.ts` 在 contenteditable 判断之前加一条，分两步判断：先 `target.closest('.cm-content[contenteditable="true"]')`，命中后再确认它在 `.desktop-markdown-editor` 内（不用组合选择器，避免 `monaco-command-controller-review.test.ts:76,112,125,129` 的假元素把任何含 `.desktop-markdown-editor` 的选择器都判为命中），可编辑的实时预览正文判为 `markdown`，但其中 `[data-live-widget]`（评论气泡、Composer、图表按钮、表格卡片、单元格）不算：单元格与链接地址框等输入元素仍为 `input`，控件里的按钮与文字为 `preview`（与 Monaco ViewZone 被排除同理）。只读的实时预览（`contenteditable="false"`，含分屏右侧）判为 `preview`：只有复制，`md.*` 不可用。
- **三条路径**（审核 B2）：
  1. **键盘剪贴板**（⌘C/⌘X/⌘V，`markdown` 作用域在冒泡阶段经 `captureTextShortcut`）：实时预览注册 `registerTextContextAdapter`，`kind: "editor"`，复制/剪切取 `state.sliceDoc(选区)`（Markdown 源码，不是渲染后的 DOM 文字），粘贴调用 `pasteMarkdown`，`isCurrent` 比较文档与选区。右键菜单用同一适配器。
  2. **键盘撤销、重做、全选**（交给编辑器自身键位）：CodeMirror 扩展必须含 `history()` 与 `historyKeymap`、`selectAll`；框选 AI 撤销接管经 `setLiveUndoOverride`（同 Monaco 的 `setMonacoUndoOverride`）挂在 keymap 前。
  3. **原生菜单**（`desktop:command` → 命令目标）：`createLiveCommandTarget(view)`，仿 `createMonacoCommandTarget`，`accepts` 只接受该视图内 `markdown` 作用域目标；处理 `text.undo/redo/cut/copy/paste/pastePlain/selectAll`（与 1、2 同一实现）与格式命令。
  单测与浏览器用例对三条路径分别断言（同一操作经键盘、菜单命令、右键菜单结果一致）。
  - 适配器按注册顺序取第一个命中（`text-context-adapters.ts:18`）：正文适配器的 `capture` 拒绝 `[data-live-widget]` 内的目标，表格适配器只接受单元格与框选态。
  - **右键菜单能力**（用例审核第 2 轮 N-M3；对齐现有 Monaco `monaco-text-context.ts:23-28` 与通用捕获 `text-context-selection.ts:46-53`，不得少于现状）：

    | 形态 | `kind` | quote | copy | cut / delete | paste / pastePlain | undo / redo | selectAll |
    |---|---|---|---|---|---|---|---|
    | 可编辑正文 | `editor` | 有选中文字 | 有选中文字 | 有选中文字 | 是 | 历史可撤销 / 可重做 | 是 |
    | 只读实时预览 | `preview` | 有选中文字 | 有选中文字 | 否 | 否 | 否 | 是 |
    | 单元格（编辑态） | `editor` | 格内有选中文字 | 格内有选中文字 | 格内有选中文字 | 是 | 历史可撤销 / 可重做 | 是（两段全选） |
    | 单元格框选态 | `editor` | 是（所选格的独立表格源码） | 是 | 是（清空所选格） | 是（逐格填入） | 历史可撤销 / 可重做 | 是（整表） |

    `text.quote` 的内容为所选 Markdown 源码（框选态为独立表格源码），交给 `text-quote-target.ts` 引用到对话；`text.delete` 删除选区（框选态清空所选格）。
  - **只读实时预览**（`StoryWorkflowPanel` ×3、分屏右侧）：作用域 `preview`。实时预览的文本上下文适配器对只读视图同样注册，以 `kind: "preview"`（只有复制）响应；⌘C 经 `captureTextShortcut` 先命中适配器（`DesktopCommandController.tsx:56-60`），写入 `writeClipboardText`（所选范围的 Markdown 源码）；右键菜单同一适配器。`copySpanningSelection` → `execCommand('copy')` 只在适配器未命中时作为后备（用例审核 M7）。
  - 单元格属于 `input` 作用域，`md.*`（⌘B 等）在格内不生效（`desktop/core/shortcuts.ts:91`）；格内格式只能用格内文字卡片或单元格工具，用例中记明。
- **格式命令**：`md.bold/italic/strikethrough/inlineCode/link/quote/orderedList/unorderedList/taskList/heading*/horizontalRule/table/codeBlock` 在实时预览中映射到 `formats.ts` 与插入模板（`md.table` 插入 2×2 表格）。按键由 `DesktopCommandController` 的 `markdownMatch`（`:134`，`markdown` 作用域内没有 Monaco 绑定的 `md.*`）分派到命令目标。其余 Monaco 专属 `md.*`（多光标、移动行、跳转行、命令面板等）在实时预览中不可用。
- **查找/替换**：`md.find`/`md.replace` 有 `monacoBindings`，在 `:134` 被排除，Monaco 不在时按键无人处理。实时预览的 keymap 按当前用户绑定（`bindingsFor(catalog, overrides)`，同 `useSelectionAiLayer` 的 `defaultUndoBound` 做法）捕获查找/替换键，切到代码视图并触发 Monaco 查找；菜单「查找/替换」经命令目标同样处理。
- **`MarkdownEditorHandle`**（`use-editor-commands.ts`）：`live` 分支中 `captureSelection` 读 CodeMirror 选区，`executeCommand` 直接在 CodeMirror 上执行，不再切视图；不安装 `installPreviewTextCommands`；Monaco 路径与旧分支不变。
- **Esc**（审核 M1）：
  - 光标在 `.cm-content` 时（`markdown` 作用域，编辑器先处理）：实时预览加 `Prec.highest` 的 Escape 键位，排在 `simplifySelection` 之前，按栈处理：链接地址行 → 标题/更多格式/插入图表菜单 → 格式卡片（调用框选 AI 层的 `escapeLayer`）→ 图表源码（光标移到块后）；栈空时返回 `false`，交给默认行为与冒泡阶段的全局命令。
  - 焦点在单元格、链接输入框、卡片按钮时（捕获阶段分派）：新增 global 命令 `liveEditor.escape`，按同一栈处理，并含单元格层：单元格框选 → 回到单元格编辑；单元格编辑 → 离开表格。
  - 单一归属：`live-escape.ts` 维护每个编辑器的层栈，框选 AI 层在 live 编辑器中也登记到这个栈。`selectionAi.escape` 只在栈顶是框选 AI 层时可用，`liveEditor.escape` 只在栈顶是其他 live 层时可用，二者运行时互斥。
  - 注册表 `command-registry.ts`：上下文 `liveEditor` 的含义是「当前编辑器的 live 层栈顶存在，且不是框选 AI 层」。`liveEditor.escape` 定义 `contexts: { liveEditor: true, worldlineEdit: false, selectionAi: false, storyNavigation: false, mention: false }`，并给 `ai.stop`、`selectionAi.escape`、`storyNavigation.escape`、`worldline.escape` 补 `liveEditor: false`；`ai.stop` 在 live 归属存在时让位（`ChatPanel.tsx:1691` 加条件）。按 `shortcut-context.ts:26-33`，它与上述命令及 `ai.mentionClose` 全部互斥，所以 SAU-12（`selection-ai.test.ts:151-152`）、RU-03（`revise-current-version.test.ts:42-43`）的现有冲突集合**不变**；新增断言：`liveEditor.escape` 的冲突集合为 `["input.cancel","md.selectionCancel"]`，并把它加入 RU-03 的互斥循环（第 2 轮 N-M5）。
  - `liveEditor.escape` 会出现在快捷键设置中（标签「关闭编辑浮层」，分组「Markdown 编辑器」，默认 Escape），与 `selectionAi.escape`、`storyNavigation.escape` 同类（docs/612、629 先例）；这是浮层的关闭命令，不属于 §1 所说的格式快捷键。
  - 已知限制（现有 Monaco 同样存在）：作者把某条全局 Esc 改键后，捕获阶段会以 `blocked` 吞掉 Esc（`DesktopCommandController.tsx:139,145-148`），`.cm-content` 内图表源码一层的 Esc 随之失效；记入用例，不在本次修改。
- **IME**：CodeMirror 原生处理；表格单元格见 §4.7；格式卡片在组合输入期间不弹出、不重排；外部值同步推迟到 `compositionend`（§4.2）。浏览器用例用 CDP `Input.imeSetComposition`；系统中文输入法只能在真实 Electron 手工验证，未执行时如实记入 `notExecuted`。
- **目录**：上述文件改动后 `npm run generate:commands`。

### 4.10 视图切换与定位

- 实时预览常驻、Monaco 按需挂载（§4.1）。切换 预览 ↔ 代码 ↔ 分屏 时，把切换前活动编辑器的选区与顶边源码偏移同步给新显示的编辑器（CodeMirror `dispatch({ selection, scrollIntoView })`；Monaco 挂载后 `setSelection` + `setScrollTop(getTopForPosition)`），之后聚焦它。
- `MarkdownEditor.tsx:379-389` 的 `focusText` 与 `:391-404` 的旧分屏同步在 `live` 分支按当前视图门控：预览视图作用于 CodeMirror，代码视图作用于 Monaco；旧比例同步只在旧分支运行。
- `focusText`：实时预览中用 `doc.toString().indexOf(text)` 找首个匹配，选中并 `scrollIntoView(y: "center")`，聚焦编辑器；代码视图沿用 Monaco 逻辑。
- 评论「查看批注」、伏笔/引用定位：范围内编辑器无伏笔引用；评论定位见 §4.5。

### 4.11 依赖与许可

- `package.json` `dependencies` 新增（版本取设计稿实测）：`@codemirror/state ^6.7.6`、`@codemirror/view ^6.44.3`、`@codemirror/commands ^6.11.2`、`@codemirror/language ^6.13.1`、`@codemirror/lang-markdown ^6.5.3`、`@lezer/markdown ^1.8.3`、`@lezer/highlight ^1.2.5`、`@lezer/common ^1.5.7`、`mermaid ^12.4.1`、`katex ^0.18.11`。全部 MIT。
- 传递依赖：`mermaid` 带入约 115 个包（d3 系列、dagre-d3-es、cytoscape、elkjs、dompurify、khroma、katex、marked 等），许可为 MIT / ISC / BSD-3-Clause / Apache-2.0 / Unlicense / `MPL-2.0 OR Apache-2.0`（dompurify，选 Apache-2.0）/ `EPL-2.0 OR GPL-3.0-or-later`（elkjs，选 GPL-3.0-or-later，与本项目 GPL-3.0-only 兼容）；`khroma` 的 package.json 未写 license 字段，许可证文件为 MIT。
- 新脚本 `scripts/renderer-licenses.mjs`：以 `package-lock.json` 从渲染层根包（上述 10 个）遍历运行时依赖闭包，逐包复制 LICENSE/NOTICE 到 `runtime-licenses/renderer/<name>@<version>/`，生成 `runtime-licenses/renderer/inventory.json`（包名、版本、选定 SPDX、来源文件 sha256）。`prepare-package-resources.mjs` 调用它并把结果并入 `provenance.json`。允许的 SPDX 为上面列出的集合，出现其他许可或缺少许可证文件时脚本失败。`runtime-licenses/` 是构建产物（`.gitignore:25`），不提交；脚本、白名单与单测提交。脚本同时校验依赖树中 `@codemirror/state`、`@codemirror/view` 只有一份（多份会导致扩展失效）。
- `THIRD_PARTY_NOTICES.md`：为 CodeMirror（含 lezer）、Mermaid、KaTeX 各加一行，并注明传递依赖清单见 `runtime-licenses/renderer/inventory.json`。
- 离线：Mermaid、KaTeX、CodeMirror 都随 Next 静态导出打包；KaTeX 字体作为静态资源进入 `out/_next/static/media/`（`electron-builder.config.cjs` 的 `out/**/*` 已包含）。`static-ui.ts` 的类型表补 `woff`（KaTeX 同时提供 woff2/woff/ttf）。新增单测：扫描构建产物 `out/` 中的 JS/CSS，不得出现 `http(s)://` 形式的运行时加载地址（Mermaid/KaTeX 源码中的注释与文档链接按白名单排除，白名单要求逐条说明）。
- CSP：现 CSP 有 `style-src 'unsafe-inline'`，Mermaid 内联 `<style>` 与 KaTeX 行内样式可用；无 `unsafe-eval`。2026-12-11 主代理实测：以产品完全相同的 CSP 头加载设计稿，五种模板全部渲染、无 CSP 报错（`/tmp/csp630/p.mjs`）；审核实查 `new Function` 只出现在 d3-dsv、lodash 根对象回退与 gantt 图表代码中。真实 Electron 验证另手写一个 gantt 块，确认给出错误提示而不是崩溃。不放宽 CSP。
- 离线证据：真实 Electron 验证期间记录主进程 `onBeforeRequest` 取消的请求（`desktop/main/index.ts:522`），要求为空；构建产物扫描只作辅助。

### 4.12 台账、清单、目录

- `docs/reuse-manifest.json`：本次改到的每个清单内文件（`MarkdownEditor.tsx`、`use-editor-commands.ts`、各调用点 `WorldPanel` / `SettingContentEditor` / `ForeshadowPanel` / `PlanningWorkspace` / `ProseView` / `StoryTaskNavigationPanel` / `StoryWorkflowPanel`、`ChatPanel.tsx` 等）更新 `status`（改为 `adapted-desktop-boundary`；`disposition` 保持原值）、`currentSha256` 与 `reason`（引用本方案与 USER-2026-12-11-MARKDOWN-WYSIWYG）。注意 CR611-61 只校验 3 个文件，其余靠本次逐项更新，不能以「有单测校验」代替。
- `docs/migration-map.json`：新路由 `/api/novels/[id]/selection-ai` 登记为桌面新增；新服务导出登记。
- `docs/requirements-traceability.json`：新增顶层对象 `markdownWysiwyg630`（`date`、`scope`、`status`、`uiApproval`、各文档路径、`requirements[]` 对应 WYS-01–26、`evidence[]`、`notExecuted[]`），只记录实际执行结果。
- 命令目录：`npm run generate:commands`。

### 4.13 与现预览（marked GFM）的覆盖对照（审核 M6）

范围内编辑器已有内容打开后不能退化。原则：能渲染的渲染；不渲染的保留源码原样显示（等宽淡色），绝不隐藏一半标记；任何情况下都不改写源码。

| 构造 | 现预览 | 实时预览 |
|---|---|---|
| ATX 标题 `#`～`######` | 渲染 | 渲染（WYS-03） |
| Setext 标题（`===` / `---` 下划线） | 渲染 | 渲染：标题行按级别排版；光标不在下划线行时下划线行隐藏为原子范围，光标在下划线行时显示源码并在行左标注「标题 N」（与 WYS-03 `---` 离行后才渲染一致，避免键入 `---` 时整行消失） |
| 段落、硬换行（行尾两空格 / `\`） | 渲染 | 渲染；硬换行即行尾，`\` 标记隐藏 |
| 强调、粗体、删除线、行内代码 | 渲染 | 渲染 |
| 行内链接 `[t](u "title")` | 渲染 | 渲染链接文字，`[`、`](u "title")` 隐藏 |
| 引用式链接 `[t][id]`、`[t]` + 定义 `[id]: u` | 渲染 | 先收集文档中 `LinkReference` 定义的标签（不区分大小写、折叠空白，同 CommonMark）；只有标签命中定义的 `Link` 节点才按链接排版并隐藏方括号与 `[id]`；未命中的方括号文字原样显示（lezer 会把任何 `[文字]` 解析为 `Link`，第 2 轮 N-M2）；定义行保留源码（淡色） |
| 单波浪线 `~x~` | 删除线 | 删除线（`SingleTildeStrike`） |
| 自动链接 `<https://…>`、GFM 裸网址 | 渲染 | 按链接排版，`<` `>` 隐藏 |
| 图片 `![alt](src)` | 渲染 `<img>` | 渲染为图片控件：`shakeink:`、`data:`、`blob:` 地址创建 `<img>` 显示图片；其他地址**不创建 `<img>`**、不发请求（离线原则，用例审核 M8），直接显示 alt 文字与「图片无法加载」淡色提示；光标不进入，整体为原子范围，改地址在代码视图 |
| 无序 / 有序 / 嵌套列表、起始序号 | 渲染 | 渲染：圆点或原序号文字，按层级缩进 |
| 任务列表 | 渲染 | 渲染，可点击切换 |
| 引用（含嵌套 `> >`） | 渲染 | 渲染，按层级加竖线 |
| 围栏代码块 | 渲染 + highlight.js | 渲染 + highlight.js（同 token 类与颜色）；` ```mermaid ` 为图表 |
| 缩进代码块 | 渲染 | 代码块样式 |
| 分隔线 `---` `***` `___` | 渲染 | 渲染（WYS-03 的光标规则） |
| 表格（含对齐） | 渲染 | 渲染并可编辑（WYS-09） |
| 转义 `\*` 等 | 显示字面字符 | 反斜杠隐藏，显示字面字符 |
| 原始 HTML 块 / 行内 HTML（`<u>` 除外） | 原样渲染（不 sanitize） | 保留源码显示，不渲染（不执行用户 HTML） |
| HTML 实体 `&amp;` 等 | 显示字符 | 保留源码显示 |
| `==高亮==`、`$公式$`（新增语法） | 显示源码 | 渲染（WYS-04） |

用例：一组覆盖上表每一行的样本文档，挂载后 `doc === value`、无事务产生，并与现预览截图对照。

## 5. 改动文件

新增：`src/components/editor/live/*`（§4.2 表）、`src/components/editor/LiveEditorChrome.tsx`、`src/components/content/selection-ai/SelectionFormatRow.tsx`、`SelectionAiRow.tsx`、`src/lib/desktop/live-commands.ts`（正文与表格两种命令目标、文本上下文适配器）、`src/lib/desktop/live-escape.ts`、`desktop/handlers/novels/[id]/selection-ai/route.ts`、`scripts/renderer-licenses.mjs`（与 SPDX 白名单）、单元/集成/浏览器用例与真实 Electron 驱动脚本 `scripts/verify-markdown-live-630.mjs`。`runtime-licenses/renderer/**` 为构建产物，不提交。

修改：`MarkdownEditor.tsx`（`live` 分支、`ClassicEditorChrome` 原样抽出）、`use-editor-commands.ts`、`useSelectionAiLayer.tsx`、`use-selection-ai.ts`、`SelectionToolbar.tsx`、`SelectionAiPanel.tsx`（位置规则）、`src/lib/selection-ai.ts`（`TextKind` 标签与说明）、`src/lib/services/selection-ai.ts`（新导出）、`prisma/seed-templates.ts`、`docs/prompt-library-expansion/coverage.json`、调用点 `WorldPanel` / `SettingContentEditor` / `ForeshadowPanel` / `PlanningWorkspace` / `ProseView` / `StoryTaskNavigationPanel` / `StoryWorkflowPanel`、`command-scope.ts`、`desktop/shared/commands.json`、`command-registry.ts`、`ChatPanel.tsx`（`ai.stop` 让位条件加 `liveEditor.escape`）、`command-catalogs.generated.json`、`globals.css`（引入 `live.css`）、`desktop/main/static-ui.ts`（`woff`）、`desktop/main/index.ts` / `desktop/preload/index.ts` / `desktop/shared/ipc.ts`（`writeClipboardContent`，只追加，保留 docs/631 未提交改动）、`package.json` / `package-lock.json`、`scripts/prepare-package-resources.mjs`、`THIRD_PARTY_NOTICES.md`、`docs/migration-map.json`、`desktop/service/routes.generated.ts`、`docs/reuse-manifest.json`、`docs/requirements-traceability.json`。

不改：`ChapterContentPanel.tsx`、`CandidatePanel.tsx`、`ChapterHistory.tsx`、`CommentablePreview.tsx`（实时预览不复用它；若评论 portal 需要共用的小函数，抽到 `comments/` 新文件而不改原文件）、`MarkdownPreview.tsx`、章节选区 AI 的服务与路由。

## 6. 风险与取舍

| 风险 | 处理 |
|---|---|
| 正文等排除范围被波及 | `live` 显式开启；旧外框原样搬移成私有组件；正文/候选/历史相关浏览器用例全部不改断言并全量重跑 |
| 受控 `value` 与 CodeMirror 文档来回同步导致光标跳动、撤销栈污染、IME 中断 | 只在值真正不同时按最小差异替换且不入撤销栈；组合输入期间推迟外部同步到 `compositionend`；用例覆盖自动保存回读与 AI 替换 |
| 设计稿行为在产品组件中走样 | 设计稿 `check-flow.mjs` 224 项逐项映射到产品浏览器用例（用例文档列映射表）；截图与设计稿同尺寸同主题对比 |
| 桌面端 ⌘C/⌘V/⌘Z/⌘A 在捕获阶段被截走、菜单走命令目标，控件收不到原生事件（审核 B1、B2） | 正文与表格各有命令目标 + 文本上下文适配器，键盘、菜单、右键三条路径同一实现；HTML 剪贴板新增 IPC；真实 Electron 用 `sendInputEvent` 按键与菜单点击分别验证（docs/598：`keyboard.press` 会掩盖此类问题） |
| Esc：编辑器先处理（`simplifySelection`）、其他作用域无可用命令即被吞、多个 global Esc 冲突 | `.cm-content` 内用 `Prec.highest` 键位；其余用 `liveEditor.escape`；单一层栈使 `selectionAi.escape` 与之互斥；registry `contexts` 与 SAU-12/RU-03 预期同步更新；真实 Electron 验证（含对话生成中） |
| 视图切换重挂载丢撤销（边界 :83） | 实时预览常驻（固定渲染树、CSS 切换）；Monaco 按需挂载，与现状相同；撤销按「是否仍为栈顶」选原生撤销或源码级反向替换 |
| 隐藏的 Monaco 受控同步造成整篇替换、装饰塌缩（第 2 轮 N-B1） | 不再常驻 Monaco，只在可见时挂载 |
| CRLF 文档被改写行尾或偏移错位（第 2 轮 N-M1） | `lineSeparator` + `sliceDoc` 保留行尾，边界处偏移换算；混用行尾的行为记入台账 |
| Mermaid 体积与 CSP | 懒加载，只在出现图表时加载；CSP 不放宽，真实 Electron 中五种模板全部渲染一遍 |
| Mermaid 传递依赖许可多 | 脚本按锁文件闭包复制并校验 SPDX 白名单，未知许可即失败 |
| 公式渲染后需要可编辑 | 光标进入时显示 TeX 源码供编辑，`$` 仍隐藏（遵守 v4），离开即渲染 |
| 已有内容含图片、引用链接、原始 HTML 等原型未覆盖的构造 | §4.13 逐项策略，不渲染的保留完整源码；样本文档用例 `doc === value` 并与现预览截图对照 |
| 块控件高度异步变化、portal 重挂载丢草稿 | `estimatedHeight` + `ResizeObserver` → `requestMeasure`；气泡/Composer 容器按 id 缓存复用 |
| 大文档性能 | 装饰按需重建、控件 `eq` 复用；5 万字预算用例 |
| 两套编辑器同时存在（代码视图 Monaco） | 视图切换按源码偏移恢复选区与滚动；两侧共用 `formats.ts`，格式结果一致（同一组纯函数用例分别在两种编辑器上回放） |
| 非正文 AI 没有服务端基准校验 | 替换前在前端以跟踪范围核对原文；冲突时禁用替换、可复制结果；服务端只生成不写库 |
| 段落评论钮在实时预览中的位置规则 | 与旧预览同图标、同出现条件；用例覆盖与卡片、composer 的互斥 |
| Windows 无法在本机验证 | 如实记入 `notExecuted` |

## 7. 验证计划（细化见用例文档）

- **单元**（`tests/unit/`，`npm test`）：`formats.ts`（每种格式的包裹、去除、合并、按下态、清除、块工具、列表互切、链接增改删；同一组用例在 Monaco 路径复用）；`markdown-syntax.ts`（`==`、`<u>`、`$` 解析边界）；`table/model.ts`（解析/序列化往返、转义、`cellRange`、`rangeTable` 各形状含对齐、`tableHtml`、`pastedTable` 识别、`applyRangeOutput` 行列校验、格内格式切换与清除）；`table/placement.ts`（四种情形）；`scroll-sync.ts`（行/块映射、表格与空行、到顶到底）；`fitFormatRow`；`diagram.ts` 的 `kindName`、错误文案；`selection-ai.ts` 的 `TextKind` 标签；命令作用域（`.cm-content` → `markdown`、单元格仍 `input`）；`liveEditor.escape` 归属与 `ai.stop` 让位；命令目录与 contexts；许可脚本（锁文件闭包、白名单、缺文件失败）；构建产物离线扫描。
- **集成**（`tests/integration/`，PGlite）：`prepareTextSelectionRewrite` 校验（动作、类别、长度）、模型失效不回退、上下文含主题/文风/角色/设定/伏笔且按限截断、各类别 `kindGuide` 进入提示词、用量动作名；路由 SSE 事件序列与错误 JSON；模板库启动补齐新模板。
- **浏览器**（`tests/browser/markdown-live-*.test.ts`，真实 `MarkdownEditor` 与真实面板 + Chromium，仿 `selection-ai.test.ts`；本地接口与 Electron 桥接为替身）：设计稿 224 项逐项映射（输入即渲染、提示与标注、格式卡片两层对齐与收纳、表格编辑/卡片/框选/复制粘贴/格内卡片/远离表头定位、图表五种模板/编辑/错误/主题、分屏同步、视图按钮与悬浮显隐、留白）；评论（锚点、气泡、新建、段落钮、孤儿、查看批注）；框选 AI 文本宿主（三视图发布、润色→替换→撤销条/⌘Z、冲突、无模型、超长、单元格与整表目标、行列不一致禁用）；创作要求 Enter；只读编辑器；受控同步（外部值变化、自动保存回读不跳光标）；IME 组合（CDP）；性能预算；WebKit 再跑一遍（`playwright` WebKit，覆盖 v12 一类引擎差异）。
- **回归**：`npm test`、`npm run typecheck`、`npm run generate:commands` 后目录校验、`scripts/check-browser-file-regression.mjs` 逐文件全量浏览器用例、`npm run test:package`（许可与资源）。正文、候选稿、历史版本相关用例（`chapter-reader`、`selection-ai`、`preview-text-commands`、`text-selection`、`text-context-menu`）**不改断言**。范围内编辑器的既有用例按新行为修改断言并在用例文档逐条列出原因：已知 `revise-current-version.test.ts` RB-14b（:272-284，断言创作要求编辑器为 Monaco，改为默认实时预览）。单元 SAU-12、RU-03 的现有冲突集合不变，新增 `liveEditor.escape` 自身的冲突集合断言并加入 RU-03 互斥循环（§4.9）。`monaco-command-controller-review.test.ts`、`command-scope.test.ts`、`worldline-command-scope.test.ts`、`native-command-priority.test.ts` 的夹具在两步判断下不受影响，列入回归并确认。`dialog-appearance`、`planning-card-menu`、`planning-worldline-time` 三个浏览器用例把 Monaco 桩为一挂载即抛错，默认预览下不挂载 Monaco，但从此会挂载 CodeMirror，列入回归。其余受影响用例在实施时逐个登记。
- **证据分级**（AGENTS.md）：浏览器层（替身接口）结果只记为「浏览器模拟通过」；WebKit 结果只作引擎差异参考，不作产品证据；只有真实 Electron 运行记为真实通过。设计稿 224 项映射剔除审核控制条（场景/主题/模型/宽窄/平台切换按钮本身）与模拟 AI 输出相关断言，改为产品中的等价操作（真实主题切换、真实面板宽度、替身或真实模型）。
- **真实 Electron**（隔离数据目录，`scripts/verify-markdown-live-630.mjs`；按键用 `webContents.sendInputEvent` / CDP 键盘事件，不用 `keyboard.press`，docs/598）：真实组件、鼠标拖拽/点击/滚轮、键盘（正文与单元格内 ⌘C/⌘X/⌘V/⌘A/⌘Z 各经快捷键、原生菜单点击、右键菜单三条路径）与系统中文输入法（手工；未执行则记入 `notExecuted`）；世界观、文本设定、伏笔、叙事规划、试验场样文、创作要求、只读创作简报各走一遍；真实模型对普通选区、单元格、整表各一次润色并替换与撤销；原生菜单「编辑 → 拷贝/粘贴/撤销」与快捷键分别验证；Esc（含对话生成中）；五种图表渲染（CSP 下）；公式渲染；关闭重开后内容与评论保留；离线启动（断网）。作品正文与候选稿抽查保持原样。
- 截图与设计稿 v23 同尺寸同主题对比，记录差异。

## 8. 实施分期

每期 TDD：先写该期用例（失败）→ 实现 → 该期与已完成各期用例通过 → 子代理 code review → 修正。

1. 依赖、许可脚本与测试、`live/` 纯函数模块与单测。
2. `LiveMarkdownView`（装饰、键位、受控同步、只读）、`MarkdownEditor` `live` 分支与外框、调用点开关、默认预览、视图切换与 `focusText`。
3. 表格（编辑、卡片、框选、复制粘贴、格内卡片接口、定位）。
4. 图表与公式。
5. 分屏同步。
6. 评论接入。
7. 框选 AI 文本宿主与格式卡片（前端）、服务、路由、模板。
8. 桌面命令、右键菜单、Esc、IME、命令目录。
9. 台账、清单、许可清单、离线扫描；全量回归；真实 Electron 验证；验证报告 `docs/630-markdown-wysiwyg-verification.md`。

## 9. 审核记录

- 2026-12-11 第 1 轮独立子代理审核（只读，`docs/630-markdown-wysiwyg-plan-review.md`）：阻断 B1 表格内剪贴板/撤销/全选到不了控件（捕获阶段截走、菜单走命令目标、桌面剪贴板只有文本），B2 实时预览正文的键盘剪贴板走文本适配器、原生 copy/paste 事件不触发；主要 M1 Esc 分派（编辑器先处理、多个 global Esc 的 contexts）、M2 视图切换重挂载丢撤销、M3 公式显示 `$` 违背 v4、M4 块控件异步高度与 portal 重挂载、M5 处理框外置与 `overflow-hidden`/`closest` 冲突及紧凑阈值、M6 缺 GFM 覆盖对照、M7 文本宿主接线、M8 作用域范围过大、M9 既有用例冲突与真实验证缺口；另有次要 17 条。主代理逐条核对源码属实（`DesktopCommandController.tsx:50-99`、`desktop/main/index.ts:978-985`、`desktop/preload/index.ts:37-38`、`command-registry.ts:12-20`、`revise-current-version.test.ts:272-284`、`src/lib/markdown.ts:10-25` 等），第 2 版修订：§3 补 Esc、文本键与菜单、现预览覆盖三段；§4.1 两个编辑器常驻、Compartment 只读；§4.2 两种只读、流式只读节流、块控件测量与容器复用、DOM 约束、`ensureSyntaxTree`；§4.3 外壳与显式 `root`/`panelHost`、紧凑阈值参数化、Monaco 滚动条与查找框、`editor.focus`；§4.5「查看批注」标为不适用；§4.6 接线、源码级替换与撤销、`escapeLayer` live 分支、Monaco 格式差异、服务归属校验与 `task` 参数、创作要求单元格内 Enter；§4.7 表格 `TableTextApi` 经命令目标与文本适配器、HTML 剪贴板 IPC、`pasteMarkdown`；§4.8 公式 `$` 保持隐藏；§4.9 作用域排除控件、三条路径、格式命令分派、查找键、Esc 层栈与 contexts；§4.10 常驻编辑器间同步位置；§4.11 `runtime-licenses` 不提交、单份依赖校验、CSP 实测与 gantt 验证、离线证据；新增 §4.13 覆盖对照；§5、§6、§7 相应更新。
- 2026-12-11 第 2 轮独立子代理复审（只读，`docs/630-markdown-wysiwyg-plan-review-2.md`）：B1、B2、M1、M3、M4、M5、M7、M8 已解决，M2、M6、M9 部分解决。新问题：阻断 N-B1 常驻且隐藏的 Monaco 受 `@monaco-editor/react` 受控 `value` 驱动，每次键入整篇替换、装饰塌缩、可能关闭卡片；主要 N-M1 CRLF 被规范为 `\n`，N-M2 引用式链接、`~x~` 下标、Setext 下划线与解析或设计冲突，N-M3 作用域组合选择器误伤 `monaco-command-controller-review` 夹具，N-M4 「同一实例」需要固定渲染树，N-M5 SAU-12/RU-03 预期写错，N-M6 两套撤销矛盾；次要 8 条。主代理核对 `@codemirror/state` `sliceDoc` 与 `lineSeparator`、`lang-markdown` 附带 Subscript/Superscript/Emoji 属实。第 3 版修订：§4.1 实时预览常驻（固定 grid 三格、CSS 切换）、Monaco 按需挂载；§4.2 换行符保留与偏移换算、`onChange` 只在编辑事务后触发、语言不启用 Sub/Super/Emoji 并加 `~x~` 删除线；§4.6 单一撤销判定（栈顶用原生撤销，否则源码级反向替换）、分屏替换后焦点到 Monaco；§4.7 HTML 协议过滤、剪贴板 IPC 写法与单测；§4.9 两步作用域判断、适配器顺序、只读复制路径、单元格内 `md.*` 不生效、`liveEditor` 上下文含义与 SAU-12/RU-03 正确预期、设置中显示、改键后的已知限制；§4.10 `focusText` 与旧分屏同步按视图门控；§4.13 引用式链接按定义命中、Setext 下划线光标规则、`~x~`；§6、§7 相应更新。
- 2026-12-12 用例第 1 轮独立审核（`docs/630-markdown-wysiwyg-test-cases-review.md`）牵出的方案修订（第 4 版）：§4.6 请求加 `shape`（text / table / cells）与模板变量 `shapeGuide`（M4）；撤销「文字不等」分支注明为正常流程不可达的防御分支（M6）；§4.9 只读复制改为经适配器写入 `writeClipboardText`，`execCommand` 仅作后备（M7）；§4.13 外链图片不创建 `<img>`、不发请求（M8）；§4.12 清单字段更正为 `status`，`disposition` 不变（M10）。
- 2026-12-12 用例第 2 轮审核（`docs/630-markdown-wysiwyg-test-cases-review-2.md`）牵出的方案修订：§4.9 补右键菜单四种形态的能力表（含 `text.quote`、`text.delete`，不少于现状，N-M3）；§4.1 更正 `defaultMode` 现状；§4.7 剪贴板新通道长度上限对齐现有 1 MiB。
