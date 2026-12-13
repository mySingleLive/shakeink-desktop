# 630 · Markdown 编辑器所见即所得 测试用例（第 3 版）

> **已被 docs/641 取代（2026-12-14）**：选区工具栏宽度恒定、不再折叠进「更多格式」、不再有紧凑行（`compactWidth` / `fitFormatRow` / `format-fit.ts` 已删除），窄编辑器下工具栏作为浮层超出编辑器。本文件其余内容为历史记录。

日期：2026-12-12。依据：方案 `docs/630-markdown-wysiwyg-plan.md` 第 4 版；行为规格为设计稿 `design/markdown-wysiwyg/README.md` v23 与原型自检 `check-flow.mjs`（224 项：条目文件 `check-flow-items.txt` 220 行，其中 145–148 是混入的选择器字符串，130、131 为模板各展开 5 种形状；映射见 §6.2）。已按第 1、2 轮审核（`docs/630-markdown-wysiwyg-test-cases-review.md`、`-review-2.md`）修订，落实见 §7、§8。验证报告：`docs/630-markdown-wysiwyg-verification.md`。

## 0. 分层与运行（Node 24）

| 层 | 文件 | 证明 | 台账口径 |
| --- | --- | --- | --- |
| 单元 | `tests/unit/markdown-live-*.test.ts` | 纯函数、命令目录与冲突、作用域、许可脚本、离线扫描 | unit |
| 集成 | `tests/integration/text-selection-ai.test.ts` | PGlite 上的服务校验、上下文、模型解析、路由事件 | integration |
| 浏览器 | `tests/browser/markdown-live-*.test.ts` | 真实 `MarkdownEditor`、面板、`DesktopCommandController`、样式；接口与 Electron 桥接为替身 | **浏览器模拟**，不算真实通过 |
| 真实 Electron | `scripts/verify-markdown-live-630.mjs` | 真实安装形态、真实按键（`webContents.sendInputEvent`）、原生菜单、真实模型、离线 | real-electron（含真实模型的项另注） |

运行：`node --import tsx --test <文件>`；浏览器文件逐个运行（`--test-concurrency=1 --test-force-exit`）；Electron 层先 `npm run build`。

**浏览器夹具**（照 `tests/browser/selection-ai.test.ts:12-123`）：
- esbuild 打包真实 `MarkdownEditor`（`live` 开启）、`DesktopCommandController`、`Toaster`；样式为 `globals.css`（tailwind/postcss）+ `desktop.css`；Monaco worker 另行打包。
- 场景组件：`Harness`（直接挂 `MarkdownEditor`，可配 `value`、`readOnly`、`commentsTarget`、`live.ai`、外框宽高、主题），以及真实面板 `WorldPanel`、`SettingPanel`（经 `SettingContentEditor`，文本设定与结构化设定的概念解释）、`ForeshadowPanel`、`PlanningWorkspace`、`ProseView`（`ScenarioPanel` 的样文页）、`StoryTaskNavigationPanel`、`StoryWorkflowPanel`（创作简报，一次查询）。流式只读的 `StoryActivityPanel` 与 `StoryLivePreview` 由夹具直接驱动 `useStoryActivityStore`：设 `activity.conversationId` 等于当前对话、`state: "working"`、`targetTabId` 等于该标签，再逐段更新 `text`。
- `fetch` 桩：`/api/models`（可配有/无模型）、`/api/novels/novel-1/comments*`、`/api/novels/novel-1/selection-ai`（SSE，按脚本逐段返回文字，可配失败/挂起）；面板读取与保存端点（记录请求体）：`/api/novels/novel-1`、`…/worlds/*`、`…/settings*`、`…/foreshadows*`、`…/outline`、`…/planning`、`…/scenarios/*`（含 `prose`）、`…/story-workflow`。
- `window.desktop` 替身：`readClipboardText`、`writeClipboardText`、`writeClipboardContent` 写入内存剪贴板并记录；`showTextContextMenu(request)` 记录请求并返回、`cancelTextContextMenu`、`command`、`onEvent`（照 `tests/browser/text-context-menu.test.ts:25-27,49-55`）；`bootstrap` 平台 darwin（另有 win32 变体的命令单测）。
- 主题：场景包在真实 `ThemeProvider`（`attribute="class"`，同 `providers.tsx:20`）中，主题切换经 `setTheme`。
- esbuild：`loader` 含 `.woff2`/`.woff`/`.ttf`（KaTeX 字体，`dataurl` 或 `file`）；不开 `splitting`，因此懒加载只能用 `diagram.ts` / `math.ts` 导出的加载计数观测（WB-174）。
- 文字输入：先跑夹具探针 WB-00。正文文字用 CDP `Input.insertText` 与 `Input.dispatchKeyEvent`（带 `text`）；输入法用 `Input.imeSetComposition` + `Input.insertText`；Monaco 侧沿用 `monacoType`（`executeEdits`，`selection-ai.test.ts:28-30`，无界面 CDP 到不了 Monaco 的 EditContext）。探针不通过的输入方式，依赖它的用例记为「未执行」，不得改用 `view.dispatch` 冒充。
- 按键：编辑键（⌘C/⌘X/⌘V/⌘A/⌘Z/⇧⌘Z）、Esc、Tab、Enter 用 CDP `Input.dispatchKeyEvent`，不用 `keyboard.press`（docs/598）。菜单命令经 `window.dispatchEvent(new CustomEvent("desktop:command", { detail }))`，这是原生菜单在**渲染层的后半段**（`DesktopApp.tsx:160` → `DesktopCommandController.tsx:87-99`），主进程前半段只在 WE 层验证。右键菜单：真实 `click({ button: "right" })`，替身记录 `showTextContextMenu` 请求，再按 id 选择命令（`chooseMenu`）。
- 剪贴板观测：经替身记录读取；若某路径走 `execCommand('copy')` 后备，在 document 冒泡阶段监听 `copy` 事件读 `clipboardData.getData("text/plain")`。
- WebKit：§3.5–§3.8 选定用例另在 playwright WebKit 中各跑一次（WB-300），口径「引擎差异参考」，不作产品证据。（更正：WB-300 未实现、未执行，见 §3.16。）
- 全程断言无 `pageerror`、无未捕获的 promise 拒绝；网络全部拦截，记录任何非本地请求（要求为空）。
- 示例文字为用例自造的通用文字（不用设计稿示例作品内容）。

**真实测试根**：`~/shakeink-test-roots/markdown-630`，组装顺序：① 种子脚本（下）用 `Workspaces` 新建根（含 `inbox`，`desktop/service/workspaces.ts:214-215`）并经 prisma 写入数据（照 `scripts/verify-text-context-menu.mjs`）；② 从 `~/shakeink-test-roots/position-616` 只复制 `state.json` 与 `model-catalogs.json`（模型配置）；③ 按新根的标记写 bootstrap 的 `data-root.json`；④ 读回核对种子（作品、各字段源码、评论线程）。证据目录 `docs/630-markdown-wysiwyg-evidence/` 不复制 `state.json`，日志过滤 Key。

**种子数据**：`scripts/seed-markdown-live-630.ts`（路径守卫照 `scripts/seed-selection-ai.ts`；建根方式见上，不照搬其 `base/data` 与 `defaultState`），只建合成数据，只接受 `~/shakeink-test-roots/markdown-630*` 路径，否则退出。内容：一部作品「测试作品」；世界观介绍（含标题、列表、引用、一张 3×2 小表、一张 4 列 12 行长表、一张流程图、一个公式、一张 `data:` 图片与一张外链图片）及一个评论线程、一条孤儿评论；一条文本设定（CRLF 行尾，含评论线程）与一条结构化设定的概念解释；一条伏笔（内容与备注）；叙事规划中一个视角的讲述意图；一个试验场的样文；一条带 `brief` 的创作流程记录（`StoryWorkflowView.brief`，供创作简报）。所有文字为通用占位内容。

## 1. 单元（WU）

### 1.1 语法与格式（`markdown-live-formats.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WU-01 | `parseMarkdown` 解析 `==高亮==`、`<u>下划线</u>`、`$x^2$`、`~删~`、`H~2~O` | 依次为 `Highlight`、`Underline`（不是 `HTMLTag`）、`InlineMath`、删除线、删除线（不出现 `Subscript`/`Superscript`/`Emoji` 节点） |
| WU-02 | `$ x$`、`$x $`、跨行 `$a\nb$`、`\$5` | 均不是 `InlineMath` |
| WU-03 | `toggleInline` 对「文字」依次切换 bold/italic/underline/strike/code/highlight/math | 源码依次包上 `**` `*` `<u></u>` `~~` `` ` `` `==` `$`；返回的选区仍覆盖原文字 |
| WU-04 | 选区内已有 `**a**` 片段时再加粗整段 | 合并为一段 `**…**`，内部标记移除 |
| WU-05 | 选区正好是 `**a**` 的内容或包含其标记时点粗体 | 去掉粗体；`*a*` 与 `***a***` 的 italic/bold 判定互不误伤 |
| WU-06 | `formatState` 对叠加格式 `**==a==**` | bold、highlight 为按下，其余为未按下 |
| WU-07 | `clearInline` 对含粗体、高亮、链接、公式的选区 | 去掉全部行内标记与链接语法，文字保留；选区外不变 |
| WU-08 | `setLink`：无链接时加、已有时改地址、移除 | `[文字](url)`；只替换 URL；去掉 `[`、`](url)` |
| WU-09 | `toggleBlock` heading 1/2/3/0、quote、bullet、ordered、task，单行与多行（含空行） | 每个非空行加/换/去前缀；有序列表编号 1..n；三种列表互切；再点同一种取消；空行不变 |
| WU-10 | 以上每个用例在 CRLF 文档上重放 | 结果相同，且输出保持 `\r\n` |
| WU-11 | `fitFormatRow`：宽面板、紧凑（< 520）、极窄（可用宽 < 下层最小宽） | 宽面板 14 个按钮全显示、卡片宽 = max(两层)，多出宽度全部给「输入修改要求…」（其他按钮宽度不变、⋯ 在右端）；紧凑按「行内公式、待办、有序列表、行内代码、下划线、高亮、引用」顺序收进「更多格式」直到放得下；极窄时卡片宽 = 可用宽，收纳全部 7 项后仍不够则下层「输入修改要求」收为图标；分隔符不出现在首尾或相邻 |

### 1.2 表格模型（`markdown-live-table.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WU-20 | `parseTable` / `serializeTable` 往返：对齐 `:---`、`:---:`、`---:`、缺列行、`\|` 转义、行首尾无竖线 | 解析正确；序列化为规范形式；`\|` 保留 |
| WU-21 | `cellRange` 对表头、正文、首末列、含转义竖线的格 | 返回去掉两侧空格后的源码区间 |
| WU-22 | `rangeTable` 五种形状：含表头 2×2、不含表头中间区、单行、单列、单格；整表 | 首行作表头；分隔行保留所复制列的对齐；整表结果与原表源码完全相同 |
| WU-23 | `tableHtml`：转义 `<`、`&`；链接 `http(s):`/`shakeink:` 保留为 `<a>`，`javascript:` 输出为文字 | 符合；单元格 DOM（`cellHtml`）中的 `javascript:` 链接同样输出为文字 |
| WU-24 | `pastedTable`：合法表格、缺分隔行、混入非表格行、前后空行 | 只有前两行构成表头 + 分隔行且全部以 `\|` 开头时识别 |
| WU-25 | `applyRangeOutput` 行列一致 / 行数不同 / 列数不同 / 含分隔行的输出 | 一致时逐格写回；不一致返回 false 且不改源码；分隔行被忽略 |
| WU-26 | `cellHas` / `cellWrap` / `cellClear`：`*x*` vs `**x**` vs `***x***`，空格，已有格式不重复包裹 | 符合原型语义 |
| WU-27 | 单元格 HTML ↔ Markdown：`**` `*` `~~` `` ` `` `<u>` `==` `$` `[]()` 往返；`|` → `\|`；换行 → 空格 | 往返一致 |
| WU-28 | `tablePlacement`：表头可见且第 1–4 行；第 5 行起；表头不可见；表头可见但表格上方的卡片在可视范围外（`table.js:339`）；卡片上方空间不足；靠右单元格超出编辑器 | 依次 `table`、`above-cell`（cell.top − 卡片高 − 6）、`above-cell`、`above-cell`、`below-cell`、`left` 收进编辑器右边界 − 3 |

### 1.3 分屏、图表、换行、标签（`markdown-live-misc.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WU-40 | `scroll-sync`：左侧顶边在第 n 行行内 k 处 → 右侧目标；右侧顶边在表格块内 → 左侧落在表格源码行区间；空行折叠；到顶/到底 | 目标为并集起点 + k × 并集高度；到顶 0、到底 max |
| WU-41 | 回环抑制：跟随侧记录的 scrollTop 与事件相差 < 2 px | 不反向带动 |
| WU-42 | `kindName` 识别五种模板及 `graph`、`stateDiagram-v2`、首行注释 `%%` | 中文名正确，未知为「图表」 |
| WU-43 | 错误文案：Mermaid 错误含 `line 4` / 不含行号 | 「图表源码第 4 行有语法错误」/「图表语法有误」 |
| WU-44 | （移到浏览器层 WB-160，真实 `mermaid.parse` 需要浏览器 DOM） | — |
| WU-45 | `eol.ts`：LF / CRLF / 混用文档的 `toSource` / `fromSource` 往返；CRLF 文档每行偏移差 | 往返一致；混用按 `\n` |
| WU-46 | `TextKind` 七类的中文标签与说明非空且互不相同 | 符合 |

### 1.4 命令、作用域、Esc（`markdown-live-commands.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WU-60 | `commandScope`：可编辑 `.cm-content` 内文字 → `markdown`；`[data-live-widget]` 内按钮 → `preview`；单元格 → `input`；链接地址框 → `input`；只读 `.cm-content` → `preview`；不在 `.desktop-markdown-editor` 内的 `.cm-content` → 原规则 | 符合 |
| WU-61 | 现有 `command-scope.test.ts`、`worldline-command-scope.test.ts`、`native-command-priority.test.ts`、`monaco-command-controller-review.test.ts`、`desktop-command-controller.test.ts`（:20 假元素）、`editor-comment-command*.test.ts`、`text-shortcuts.test.ts`、`shortcut-settings.test.ts`（新命令出现在设置中） | 不改断言全部通过（`shortcut-settings` 中新增命令按设计出现，若有快照断言则登记 §6.3） |
| WU-62 | `liveEditor.escape` 在 darwin、win32 | scope global，默认 `["Escape"]`，标签「关闭编辑浮层」，组「Markdown 编辑器」，上下文 `liveEditor:true, worldlineEdit:false, selectionAi:false, storyNavigation:false, mention:false` |
| WU-63 | `ai.stop`、`selectionAi.escape`、`storyNavigation.escape`、`worldline.escape` 的上下文 | 均含 `liveEditor:false` |
| WU-64 | `commandContextsOverlap(liveEditor.escape, x)`，x 为 ai.stop、selectionAi.escape、storyNavigation.escape、worldline.escape、ai.mentionClose | 均为 false；RU-03 循环加入 `liveEditor.escape` 后通过 |
| WU-65 | `bindingConflicts(…, "liveEditor.escape", "Escape")` | 等于 `["input.cancel","md.selectionCancel"]`；SAU-12、RU-03 的原集合不变 |
| WU-66 | `live-escape` 层栈：链接行 > 菜单 > 框选 AI 层 > 单元格框选 > 单元格编辑 > 图表源码；`liveEditor.escape.enabled` 与 `selectionAi.escape.enabled` 在每种栈顶下的值 | 任何时刻至多一个为真 |
| WU-67 | `ai.stop` 在 live 归属存在时 enabled 为 false | 符合 |
| WU-68 | `scripts/verify-command-catalogs.mjs` 与 `release-optimization` 的目录比对 | 通过 |

### 1.5 许可、离线、剪贴板 IPC（`markdown-live-packaging.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WU-80 | `renderer-licenses.mjs` 对真实 `package-lock.json` | 闭包包含 10 个根包与其运行时依赖；每包有许可证文件与白名单内 SPDX；inventory 的 sha256 与源文件一致 |
| WU-81 | 注入一个未知许可的假包 / 缺许可证文件的假包 | 脚本失败并指出包名 |
| WU-82 | 依赖树中 `@codemirror/state`、`@codemirror/view` 的份数 | 各 1 份 |
| WU-83 | `prepare-package-resources` 产物的 `provenance.json` 含 renderer 条目；`packaged-resources.test.ts` | 通过 |
| WU-84 | `clipboard-ipc.test.ts` 扩展（夹具 :16-20 的 `clipboard` 桩补 `write`）：`desktop:clipboard-write-content` 信任校验、窗口未聚焦拒绝、`text` 或 `html` 超过 1 MiB 拒绝（与 `desktop:clipboard-write` 上限一致）、只有 text 时可用；真实 preload 暴露 `writeClipboardContent` 并调用新通道（照 `backup-removal-main.test.ts:20-26`），主进程处理器（照 :8-14）调用 `clipboard.write` 收到 `{ text, html }` | 符合 |
| WU-85 | 构建产物 `out/` 扫描（辅助）：JS/CSS 中运行时加载的 `http(s)://` 地址 | 白名单外为空，白名单逐条有原因 |
| WU-86 | `static-ui.ts` 类型表含 `woff` | `font/woff` |
| WU-87 | `docs/reuse-manifest.json`：本次改动的每个清单内文件 | `currentSha256` 等于文件实际 sha256、`status` 为 `adapted-desktop-boundary`、`reason` 引用 docs/630；CR611-61（`chapter-reader.test.ts:101-109`）通过 |

### 1.6 框选 AI 文本宿主的纯函数（`markdown-live-ai.test.ts`，第 7 期新增）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WU-90 | `selectionContext`：长文档中段选区、短文档、CRLF 文档 | 前后各 ≤ 1500 字、在换行处截断、为源码子串；CRLF 保留，`after` 不以孤立 `\r` 结尾 |
| WU-91 | `withSourceEol` | 纯 CRLF 文档写 CRLF；LF 与混用文档写 LF |
| WU-92 | `replacementUndo` / `undoTakeover`（产品实际调用的撤销判定）：实时预览栈顶（预览、分屏、代码视图）/ 之后有新编辑 / Monaco 同实例同版本 / 版本变了 / 另一个实例 / 已卸载；各接收方是否接管 | `native-live`（含分屏只读）/ `reverse` / `native-monaco` / `reverse` ×3；只有「接收方自己的原生撤销恰好就是这次撤销」时不接管 |
| WU-92b | `reverseUndo`：跟踪范围仍是替换结果 / 文字已变 / 越界 | `reverse`（换回原文）/ `changed`（防御分支）×2 |
| WU-93 | `cellsReplacement`：行列一致、列数不同、行数不同、含分隔行、少格的行、CRLF 表格 | 一致时只改所选格的文字（其余源码与空白原样）；不一致为 null；分隔行忽略；少格的行先补出缺的格再写；CRLF 保留 |
| WU-94 | `cellFormat` / `cellFormatState`：粗体 → 高亮 → 再点粗体、清除格式、加/改/移除链接、不能成为一格的文字 | 只作用于所选文字、可叠加（CJK 旁新标记包在已有标记外）、取消后高亮保留；选区跟随；无法成为一格时为 null |
| WU-95 | `renderedIndex`：格式标记、转义 | 源码偏移 → 渲染文字位置 |
| WU-96 | `textRequestBody`：`shape: "cells"`、续写带 `continuation`、有修改要求 | 两个请求体都通过路由的 zod schema（`src/lib/selection-ai-request.ts`，路由同用），解析结果与原对象相同；非法 `action`、空 `modelId` 不通过 |
| WU-06b | `toggleInline`：在已有格式的内容上叠加另一格式（CJK 相邻） | 新标记包在已有标记外，两种格式都按下（`markdown-live-formats.test.ts`） |
| WU-06c / WU-06d | 七种行内格式两两叠加的 42 种顺序，正文（`toggleInline`）与格内（`cellFormat`）各一遍，「前文甲乙丙后文」选中「甲乙丙」 | 两种格式都按下、文字不变；只有行内代码与行内公式互套返回 null（不改动） |
| WU-06e | 部分选中已有格式的文字再加格式（`甲**乙丙**丁` 选「乙」加高亮等 4 例） | 选中部分两种格式都在，未选中部分保留原格式 |
| WU-06f | 段首、列表项、引用、有序列表中两两叠加后分别取消（正文）；格内同样两两叠加后分别取消（`cellFormat`）；真会成块时仍转义（`**# 标题**`、`*- 项*`、`` `1. 甲` ``） | 另一种格式仍按下，被取消的不再按下，源码无反斜杠、前缀不变；三例分别得到 `\# 标题后文`、`\- 项后文`、`1\. 甲后文` |
| WU-97 | `textReplacement` 整表：改写、续写含新行、续写只给新行、列数变化、两张表、不是表格、改写删行、CRLF 文档 | 前两项照写（CRLF 文档写 CRLF）；只给新行 / 列数变化 / 两张表 / 不是表格为 null；改写可删行 |

## 2. 集成（WI，PGlite；种子：一部作品，含主题、文风、两个角色、一条设定、一条伏笔、一个世界观）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WI-01 | `prepareTextSelectionRewrite` 七类 `kind` × 润色 | 事件序列 `queued` → `text-delta`… → `done`；提示词含对应 `kindLabel` 与 `kindGuide` |
| WI-02 | 上下文 | 提示词含主题、文风、角色、设定、伏笔，按 `CONTEXT_LIMITS` 截断；选中文字并入 `task` 后相关设定排在前 |
| WI-03 | 校验：未知动作、未知类别、空 `quote`、`quote` > 1 万字（`countChineseWords`）、`before`/`after` > 1500 字（按字符数 `Array.from(s).length`）、`requirement` > 2000、`continuation` > 20 万、非法 `shape`、`shape: "cells"` 但 `quote` 不是表格行、缺模型 | 依次返回 `INVALID_ACTION` 400、`INVALID_KIND` 400、`EMPTY_SELECTION` 400、`SELECTION_TOO_LONG` 422、`INVALID_REQUEST` 400、`REQUIREMENT_TOO_LONG` 400、`INVALID_REQUEST` 400、`INVALID_SHAPE` 400、`INVALID_SHAPE` 400、`MODEL_NOT_SELECTED` 400（`INVALID_KIND`、`INVALID_SHAPE` 为本次新增错误码，方案 §4.6 服务端校验），均在流开始前抛出 |
| WI-04 | 模型 id 失效 | 报错，不回退默认模型 |
| WI-05 | 其他用户的作品 | 404，不读取上下文 |
| WI-06 | 续写带 `continuation` | 提示词含已生成部分，指令要求只输出新文字 |
| WI-07 | 用量 | 记录动作 `selection.polish` 等；不写任何内容表、不建版本 |
| WI-08 | 路由 `POST /api/novels/novel-1/selection-ai` 经 `desktop/service/routes.generated.ts` 分派（同时证明迁移表登记）：成功流、参数非法 400 JSON、流中模型报错 | SSE `data:` 事件格式同章节端点；错误为 `{type:"error",code,message}` |
| WI-09 | 客户端断开 | 上游中止（`abortSignal` 触发） |
| WI-10 | 模板库启动补齐 | `selection.rewrite-text` 存在；`coverage.json` `servicePrompts` 31→32、`combined` 502→503，由 `tests/unit/plot-template-library.test.ts:23-24` 校验 |
| WI-11 | 日志 | 不含选区、前后文、要求原文 |
| WI-12 | `shape: "table"` 与 `shape: "cells"` | 提示词含对应 `shapeGuide`（整表要求保留表头与分隔行；单元格要求同行同列、不输出分隔行）；`shape: "text"` 时不含 |
| WI-12b | 续写 × `shape` 三种 | 文字：「本次任务」要求只输出新文字；整表：要求输出包含原有全部行与新增行的完整表格；单元格：每格输出原文加续写；后两者不出现「只输出接在选区后的新文字」 |

## 3. 浏览器（WB，模拟环境）

### 3.1 外框与视图按钮（`markdown-live-chrome.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-00 | 夹具探针 | CDP `Input.insertText` 与带 `text` 的 `dispatchKeyEvent` 输入的文字进入 `view.state.doc`；`imeSetComposition` 期间 `view.composing === true`；单元格内收到 `compositionstart`。任一项不通过，依赖它的用例记为未执行 |
| WB-01 | 范围内编辑器打开 | 默认预览视图；`.cm-content` 可编辑；无工具条行、无状态栏、无「字数」、无评论数按钮 |
| WB-01b | 正文位置 | 实时预览滚动容器顶边与编辑器根顶边相差 < 2 px（无工具条行） |
| WB-02 | 正文左右留白 | 宽编辑器 44 px；编辑器宽 < 520 px 时 22 px |
| WB-03 | 悬浮按钮组 | 位于编辑器内部右上角（上、右约 8 px），右侧避开滚动条；按钮为「插入图表 \| 代码 / 分屏 / 预览」，只有图标，`title` 与 `aria-label` 为名称，`aria-pressed` 标选中；代码视图中右侧避开 Monaco 自绘滚动条（距 Monaco 内容区右缘 ≥ `getLayoutInfo().verticalScrollbarWidth`） |
| WB-04 | 显隐 | 默认 `opacity` 0；鼠标悬停编辑器 1；移出 0；焦点在正文（鼠标不在）1；失焦 0；Tab 到按钮 1；插入图表菜单打开期间鼠标移开仍为 1；关闭后 0；过渡 0.15 s |
| WB-05 | 两个编辑器（伏笔内容 / 备注） | 悬停一个只显示它自己的按钮组 |
| WB-06 | 正文滚动 | 按钮组位置不变 |
| WB-07 | 样式 | 按钮无边框无底色；按钮组无边框，有半透明编辑器底色（计算样式 `background-color` 的 alpha 介于 0 与 1）与 `backdrop-filter: blur(6px)`；选中图标为主色 + 淡主色底；悬停（未选中）为正文色 + 中性浅灰，与选中不同；键盘焦点有主色细框；宣纸、玄墨各截图 |
| WB-08 | 代码按钮 | 图标为 `</>`（与「行内代码」同一路径）；点击进入 Monaco 源码视图 |
| WB-09 | 插入图表菜单 | 向左展开、不超出编辑器；五项名称与说明 |
| WB-10 | 代码视图中 Monaco 查找框打开 | 悬浮按钮组隐藏；关闭后恢复 |
| WB-11 | `view.edit/preview/split`、`editor.focus` 命令 | 切换视图；预览视图下 `editor.focus` 聚焦 CodeMirror |
| WB-12 | 视图切换（LF 与 CRLF 文档各一次） | 预览中输入 A → 代码视图中用 `monacoType` 输入 B → 回预览：B 已同步；⌘Z 只撤销 A，B 保留；选区与顶边位置的源码偏移在切换前后不变；预览视图时 `.monaco-editor` 数量为 0，离开代码视图后 Monaco 已卸载；实时预览的 `.cm-editor` 节点在三种视图间是同一个 |
| WB-13 | 只读编辑器（创作简报） | 无插入图表按钮；视图按钮可用；无格式提示与卡片 |
| WB-14 | 处理框位置 | 编辑器高 ≥ 300 px 时距底 16 px；伏笔备注（160 px）时在编辑器下方外侧，不被裁剪 |
| WB-15 | `focusText`（预览视图与代码视图各一次） | 预览中选区等于首个匹配、所在行在滚动区中线 ±1 行、焦点在 CodeMirror；代码视图走 Monaco 原逻辑 |
| WB-16 | 修改桌面正文设置（字体、字号、行高） | `.cm-line` 计算样式的 font-family / font-size / line-height 与同设置下旧 `.markdown-body p` 相同 |
| WB-17 | 调用方显式传 `defaultMode="split"` | 以其为准打开分屏 |
| WB-18 | DOM 约束 | CodeMirror DOM 内无 `.markdown-body`、`[data-block]`；所有块控件与浮层根节点有 `[data-live-widget]` |

### 3.2 输入即渲染（`markdown-live-typing.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-20 | 打开含标题与表格的文档 | 标题标记不可见；表格渲染为表格；`doc === value`，未触发 `onChange` |
| WB-21 | 键入 `##` | 仍为文字，无标题样式与行左 `H2` |
| WB-22 | 再键入空格 | 成为二级标题；显示淡色「标题 2」与行左 `H2`；键入文字后提示消失；离开该行 `H2` 消失 |
| WB-23 | 光标在标题内 | `##` 不可见（原子范围，左右键一步跨过） |
| WB-24 | 标题、列表、引用开头退格；在隐藏的行内标记（如 `**粗**` 结尾）处退格 | 标题/列表/引用变回正文；行内一次退格删去整个隐藏标记；每种都可 ⌘Z 恢复；键入列表、引用后 ⌘Z 恢复原文 |
| WB-25 | 键入 `-` / `- ` | 前者不渲染；后者为列表并显示「列表」提示；回车续出列表项；空项回车结束列表；移开后为圆点 |
| WB-26 | `1. `、`- [ ] `、`> ` | 有序列表、待办（「待办事项」提示，复选框可点击切换 `x`）、引用（「引用」提示；引用内回车续行；空引用行回车退出并保留空行） |
| WB-27 | 键入 `**粗**` 第二个 `**` | 立即加粗、标记立即隐藏；光标移开后标记仍隐藏 |
| WB-28 | 键入 `---` | 光标在行内时为文字并标注「分隔线」；离行后为分隔线 |
| WB-29 | 行左标注位置 | 距正文 8 px（宣纸 H2 20 px），宽面板中完整显示在留白内 |
| WB-30 | 拖选跨标记段落 | 拖选期间文字不回流、标记不出现；松开后选区内也无标记 |
| WB-31 | 块间空行 | 折叠为块间距，不占一整行高 |
| WB-32 | 只读或未聚焦 | 无提示、无标注、无光标 |
| WB-33 | 公式 `$x^2$` | 光标在外时为 KaTeX 渲染；光标进入显示 TeX 源码，两侧 `$` 不可见；离开恢复；错误公式显示源码样式加虚线下划线，无报错 |
| WB-34 | 代码块 | highlight.js 着色，与旧预览 token 类一致 |
| WB-35 | 大文档（含长表格）打开 | 挂载后第一个 `requestAnimationFrame` 回调中检查 DOM：表格控件已存在，且没有以 `\|` 开头的源码行 |
| WB-36 | 一次提交多行文字（CDP `Input.insertText`，同 Electron `webContents.insertText`，可取消的 `insertText`）：文末（五种图表模板、两张表格、两条分隔线、普通段落、CRLF 表格五种文档）；段落中带选区（BUG-630-03） | 源码只在光标处多出这段文字（CRLF 文档为 `\r\n`），前文不变，`onChange` 同值，光标在插入文字之后，一次 ⌘Z 恢复；带选区时替换选区 |
| WB-36b | 输入法组合中提交多行文字（`insertCompositionText`，不可取消；CDP `imeSetComposition` 后 `insertText`）：先组合拼音再提交多行文字；组合文字本身含换行再提交同一段；同 WB-36 的五种文档（审核 M1） | 输入事件确为组合路径；组合期间不报 `onChange`；源码只在光标处多出提交的文字，前文不变，无页面错误，光标在其后，一次 ⌘Z 恢复 |
| WB-36c | 键入 `ab` 后紧接着一次提交多行文字（审核 S2） | 一次 ⌘Z 只撤销这次提交，`ab` 保留 |
| WB-36d | 多行组合进行中，程序在位置 0 派发 `userEvent: "input.type"` 的事务（复审建议） | 该事务照常生效，组合提交仍正确：`"X" + 原文 + 提交文字` |
| WB-37 | 紧贴表格下一行（文末）逐字键入、输入法组合、再键入（审核 M1 附带发现） | 字都在该行、光标不丢、无页面错误；光标离开后该行按 GFM 成为表格的一行 |
| WB-37b | 紧贴表格的行上先有文字（长、短两种前缀），再组合 `ni` → `第一\n第二` 并提交，然后键入 `y`、插入 `z`、失焦再聚焦键入 `w`、再组合一次（复审 N1） | 每一步的字都写入，`onChange` 每一步都报告 |
| WB-37c | 紧贴表格下一行逐字键入 `| 五 | 六 |`（复审 N2） | 每个字后源码只多这个字、光标在其后；光标在该行时为文字行；离开后成为表格的一行「五六」 |
| WB-37d | 组合被浏览器丢弃、没有 `compositionend`（以合成的 `compositionstart` 与含换行的 `insertCompositionText` `beforeinput` 模拟，不改 DOM）后真实键入（复审 N1 兜底） | 键入照常写入，`onChange` 照常 |
| WB-37e | 表格在文末（含末行无竖线的单列表格），⌘↓ 后键入（复审 N2 附带发现） | 字接在文末（表格最后一行的源码之后），不落到表格上方 |
| WB-37f | 文末一次插入整张表格（`insertText`）后紧接着键入（复审 N2 附带发现；第三轮按单一规则修改） | 光标所在的最后一行显示为源码行，其上的表头照常渲染；键入的字接在文末；光标离开后整表渲染 |
| WB-38 | 文末插入整张表格后输入法组合（每步前一个 229 键）提交「你」，再键入 `x`（第三轮 M1） | 源码为原文 + 表格 + `你x`，DOM 光标与 CodeMirror 光标一致，`onChange` 一致，无页面错误；离开后整表渲染（多出的文字按 GFM 不成格） |
| WB-38b | 只有表头的表格在文末，⌘↓ 后组合与键入（第三轮 M1） | 字接在文末；DOM 光标与光标一致 |
| WB-38c | 表格下一行（文末、文中各一条）键入 `ab`、⌘←、退格并入最后一行，再键入 `x`、组合「你」、连按 6 次退格（第三轮 M1/M2） | 每一步源码正确；每次退格只删光标前一个字；表头与分隔行始终在；每个绘制的行都从源码行首开始，没有半行，没有单独的 `|` 行；DOM 光标始终与光标一致 |
| WB-38d | `ab` 回车 `cd` 后按 ← 三次回到 `ab` 行末，键入 `x` 并组合「你」（文末、文中）（第三轮 M1） | 源码为 `abx你\ncd`；DOM 光标与光标一致，没有半行 |
| WB-38e | 表格下一行 `ab` 回车 `cd`，⌘Z 后组合「你」（文末、文中）（第三轮 M1） | 「你」写在撤销后的光标处；DOM 光标与光标一致 |
| WB-38f | 表格下一行键入 `ab` 后连按 8 次退格（文末、文中）（第三轮 M1「不整块删除」） | 每次只删光标前一个字，表头与分隔行始终在；DOM 光标与光标一致，没有半行 |
| WB-38g | 从表格下方按 ↑ 六次，逐行经过表格到表格上方（第三轮 M1「光标不落进控件」；第四轮起表格起点也算控件内） | 每一步光标都不在控件内部或起点（`h >= a && h < b` 时所在行须有绘制的行元素），DOM 光标与光标一致 |
| WB-38h | 三行正文的表格被切分时（光标在表格末端、光标在第二行正文），第一次点击表头「名」与正文「甲1」（第四轮 N1） | 焦点在所点的格，整表渲染，表格卡片出现；键入的字写入该格（插入点在点击处），文档其余不变 |
| WB-38i | 切分状态下从「甲1」拖到「乙2」（第四轮 N1） | 2×2 框选（甲1、乙1、甲2、乙2），焦点在锚点格 |
| WB-38j | 文首表格：⌘↑、表格下一行按 ↑、点击表格左上边缘之后键入与组合（第四轮 N2） | 光标不在 0；DOM 光标与光标一致，没有半行；`x你` 写在光标处，`onChange` 一致，无页面错误 |
| WB-38k | 文中表格上方空行按 → 后键入与组合（第四轮 N2） | 光标不在表格起点；`x你` 写在光标处 |
| WB-38l | 只有表格、文首表格两种文档，⌘A 后键入；撤销后 ⌘A 再组合（第四轮 N2） | 两次都替换整篇（`x`、`你`）；撤销恢复原文 |
| WB-38m | 只有表格的文档，⌘↑ 后键入与组合（第四轮 N2） | 字写在光标处，不丢 |
| WB-38n | 派发没有 `compositionend` 的 `compositionstart` 后按 ⌘↓ 到文末表格末端再键入（第四轮 S-a） | DOM 光标与光标一致；字在文末 |
| WB-38o | 切分状态下从正文按 Tab 进入表格后键入；对照：不切分时同样操作（第五轮 S-b） | 焦点在同一格（表头首格），插入点与对照相同，键入结果与对照相同 |
| WB-38p | 含表格与不含表格两种文档：⌘A 后键入 `abc`，按一次 ⌘Z（第五轮 S-c） | 两种文档都一次恢复原文 |
| WB-38q | 切分状态下中键按下单元格、程序 `focus()` 单元格（第五轮，把交接推广到所有进入单元格的方式） | 焦点留在该格，整表渲染，键入只写入该格 |
| WB-38r | 最后一行源码中输入法组合进行中（未提交）时点击上方单元格「甲1」（第五轮，同步交接的回归保护） | 焦点在「甲1」；表格源码完好；无页面错误；之后键入写入该行 |

### 3.3 内容保真与 GFM 覆盖（`markdown-live-fidelity.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-40 | 样本集（方案 §4.13 每行至少一例：Setext、硬换行、行内链接带标题、引用式链接含已定义与未定义 `[方括号]`、自动链接与裸网址、图片（`data:` 与外链）、嵌套列表与起始序号、嵌套引用、缩进代码块、三种分隔线、转义、HTML 块与行内 HTML、实体、`==`、`$`、`~x~`）逐个挂载 | 每个 `doc === value`、无 `onChange`、无事务；未定义的 `[方括号]` 原样显示；外链图片不创建 `<img>`、显示 alt 与「图片无法加载」，且不发起网络请求（方案第 4 版 §4.13）；HTML 以源码显示，不执行 |
| WB-41 | 样本集截图 | 与旧预览（`MarkdownPreview` 同样本）并排存档，差异逐项登记在验证报告 |
| WB-42 | Setext：光标在 `---` 下划线行 | 下划线可见并标注「标题 2」；离开后隐藏 |
| WB-43 | CRLF 文档：打开、键入一个字 | 打开不触发 `onChange`；键入后 `onChange` 的值仍全部为 `\r\n`，仅多一个字 |
| WB-44 | 混用行尾文档 | 打开不触发 `onChange`；第一次编辑后行尾统一为 `\n`（与方案一致） |
| WB-45 | 受控同步：父组件在光标位置之前改写一段文字（模拟自动保存回读） | 光标随映射移动到同一文字后，撤销栈不含这次同步；IME 组合进行中（CDP `imeSetComposition`）收到外部值时推迟到组合结束 |
| WB-46 | 父组件传回自己刚发出的值 | 不产生任何事务 |
| WB-47 | 性能：5 万字文档末尾经 CDP 连续键入 50 字 | 每次 `view.dispatch`（包装计时）耗时均 < 16 ms（与方案 §4.2「单次事务」一致），中位数与最大值记录在报告 |

### 3.4 格式卡片（`markdown-live-format.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-60 | 框选段落中一段文字（鼠标拖选、双击、键盘 Shift+方向键停 300 ms） | 选区下方 40 px 内弹出两层卡片；上层顺序：粗体/斜体/下划线/删除线/行内代码/高亮/标题/引用/无序列表/有序列表/待办事项/链接/行内公式/清除格式；下层：添加评论（仅有评论目标时）/输入修改要求/润色/扩写/续写/⋯ |
| WB-61 | 布局 | 两层同宽、同高 34 px、首尾按钮左右对齐；上层按钮间距 ≤ 6 px；宽面板不收纳 |
| WB-62 | 粗体（选区内已有粗体片段） | 合并为一段并渲染；卡片保留、粗体按下、选区不变；再点取消；⌘Z 逐步恢复 |
| WB-63 | 下划线/高亮/删除线/斜体叠加 | 源码写入对应标记且隐藏；多个按钮同时按下；清除格式恢复原文 |
| WB-64 | 链接 | 点开为与卡片同宽同高的地址行；Enter 写入并渲染、按钮按下；已有链接时显示原地址与「移除链接」；Esc 回到卡片 |
| WB-65 | 行内公式 | 写入 `$` 并渲染；清除格式同时移除链接与公式 |
| WB-66 | 标题菜单 | 「正文 / 标题 1 / 标题 2 / 标题 3」，当前项高亮；设为标题 2 写入 `## ` 并渲染、按钮按下；设回正文 |
| WB-67 | 引用、无序、有序、待办 | 写入并渲染；再点取消；三种列表直接互切；多行选区每个非空行生效 |
| WB-68 | 紧凑编辑器（宽 < 520 px） | 卡片宽度 = 下层宽度；工具按规定顺序收进上层末尾「更多格式」；两层仍同宽、首尾对齐；收起的工具在菜单中可用 |
| WB-69 | 代码视图（Monaco）框选 | 同样两层卡片；按钮结果与预览中相同（同一组源码断言）；⌘B 走 Monaco 原有动作（不改） |
| WB-70 | 分屏右侧（只读）框选 | 只有 AI 层 |
| WB-71 | 只读编辑器、创作要求框选 | 不弹卡片 |
| WB-72 | 实时预览中 ⌘B、⌘I、`md.link`、`md.quote`、`md.unorderedList`、`md.taskList`、`md.heading2` 等（快捷键与菜单命令各一次） | 结果与对应卡片按钮一致；Monaco 专属命令（如 `md.moveUp`）不可用 |
| WB-73 | IME 组合输入期间 | 卡片不弹出、不重排 |

### 3.5 表格编辑与表格卡片（`markdown-live-table.test.ts`）

样本：一张 3 列 × 2 行的小表（含一格粗体），以及一张 4 列 × 12 行的长表。

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-80 | 点击单元格 | 仍为渲染表格（不显示源码、无 `\|`）；该格获得焦点可编辑 |
| WB-81 | 表格卡片 | 出现在表格上方；上行：左/中/右对齐、上/下插入行、左/右插入列、行列互换、删除行、删除列、删除表格；下行为 AI 工具栏；两层同宽、同高 34 px、首尾对齐 |
| WB-82 | 格内键入 | 写回该格源码；焦点与光标保持在格内（DOM 不重建）；IME 组合（CDP）期间不提交，结束后一次提交 |
| WB-82d | 单元格内一次提交 `"格甲\n格乙"`（`insertText`）与输入法组合提交 `"组一\n组二"`（审核 S6） | 格内为「原文格甲 格乙」「原文组一 组二」，顺序不变，换行变为空格（同粘贴、拖放）；焦点在该格；`insertText` 一次撤销 |
| WB-83 | 居中 | 分隔行写入 `:---:`；按钮高亮；该列居中 |
| WB-84 | 下方插入行、右侧插入列、删除列、删除行 | 源码正确；焦点落到预期格 |
| WB-85 | 表头格 | 「删除行」「上方插入行」禁用 |
| WB-86 | Tab / Shift+Tab / 末格 Tab / Enter / 末行 Enter / ↑ 首行 / ↓ 末行 / Esc | 移格；末格 Tab 与末行 Enter 新增一行；首末行 ↑↓ 离开表格到上/下一行；Esc 回到正文 |
| WB-87 | 行列互换、删除表格 | 源码正确；⌘Z 恢复 |
| WB-88 | ⌘Z 连续撤销 | 逐步恢复到原表格 |
| WB-89 | 窄编辑器 | 卡片不超出编辑器；表格工具按「行列互换、删除列、删除行、左/右插入列、上/下插入行」顺序收进 ⋯，两层仍同宽首尾对齐；⋯ 中的工具可用 |
| WB-90 | 只读编辑器、分屏右侧 | 单元格不可编辑、无卡片 |
| WB-91 | 创作要求中的表格单元格按 Enter | 开始任务（面板规则优先），不新增行 |
| WB-92 | 创作要求中的表格单元格按 Shift+Enter | 无动作（单元格不允许换行），源码不变 |

### 3.6 单元格框选（同文件）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-100 | 从表头左上拖到第 1 行第 2 列 | 框选 2×2；淡主色底；一个主色外框包住所选格；无原生选区高亮（截图比对：锚点格有无隐藏选区像素一致） |
| WB-101 | 从右下往左上拖、拖出表格边缘、拖出再拖回原格 | 矩形正确；边缘停在最外行列；拖回得到单格框选 |
| WB-102 | 单元格工具 | 上行换为：粗体/斜体/下划线/删除线/行内代码/高亮/行内公式/清除格式 \| 所选列左/中/右对齐 \| 删除所选行/删除所选列/删除表格；含表头时删除所选行禁用；两层同宽同高首尾对齐 |
| WB-103 | 整体加粗 / 再点取消 | 每个非空格包 `**`；全部已加粗时按钮按下；取消时原本就有格式的格不受影响；框选保留 |
| WB-104 | 所选列居中 | 多列分隔行一起写入 `:---:`；⌘Z 撤销 |
| WB-105 | Shift+点击、Shift+方向键 | 扩展/收缩框选 |
| WB-106 | 退格 / Delete | 清空所选格；⌘Z 恢复 |
| WB-107 | Esc | 取消框选，回到锚点格编辑，光标在格末 |
| WB-108 | 格内 ⌘A 一次 / 两次（快捷键与菜单「全选」各一次） | 第一次选中格内文字；第二次整表框选 |
| WB-109 | 框选态 ⌘Z | 先取消框选再撤销（v12） |
| WB-110 | 窄编辑器 | 单元格工具按「行内公式、行内代码、下划线、高亮、删除列、删除行、对齐」顺序收进 ⋯，⋯ 中可用 |
| WB-111 | 依次做框选加粗、所选列居中、清空、粘贴后逐步 ⌘Z | 表格源码恢复为操作前原文 |

### 3.7 剪贴板三条路径（`markdown-live-clipboard.test.ts`）

每条用例分别经三条路径执行并断言相同结果：快捷键（CDP 按键）、菜单命令（`desktop:command`）、右键菜单（真实右键 + 选择命令）。右键路径另断言请求的 `kind`（可编辑正文与单元格为 `editor`、只读为 `preview`）与 `commands` 各项启用值；单元格框选时右键点在所选区域内，菜单打开后框选仍保留。

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-120 | 框选五种形状（含表头 2×2、不含表头中间区、单行、单列、单格）复制，粘贴到段落末尾 | 剪贴板（`writeClipboardContent`）文本为独立 Markdown 表格、HTML 为 `<table>`；粘贴后出现第二张渲染表格，其源码等于期望，首行为表头；⌘Z 撤销粘贴后恢复原文 |
| WB-121 | 整表复制（含居中列）粘贴 | 第二张表与原表逐格一致，居中列也居中；⌘Z 后只剩原表 |
| WB-122 | 段落中间粘贴表格 | 表格单独成块（前后空行），前后文字保留，立即渲染 |
| WB-123 | 粘贴到单元格（单格焦点 / 框选左上角） | 从该格起逐格填入，行列不足自动扩展，粘贴区保持框选；不出现嵌套表格；⌘Z 恢复 |
| WB-124 | 普通多行文字粘贴到单元格 | 合并为一行写入该格 |
| WB-125 | 剪切框选 | 剪贴板为独立表格；所选格清空 |
| WB-126 | 正文（非表格）选区复制 | 剪贴板为 Markdown 源码（含隐藏的标记，如 `**粗**`），不是渲染后的文字 |
| WB-127 | 正文粘贴纯文本、粘贴含 Markdown 的文本 | 插入源码，立即渲染 |
| WB-128 | 正文撤销、重做、全选（快捷键与菜单） | 作用于 CodeMirror 历史与全文 |
| WB-129 | 只读实时预览（创作简报、分屏右侧）复制（快捷键与右键） | 经适配器写入 `writeClipboardText`，内容为所选范围的 Markdown 源码子串；右键请求 `kind: "preview"`，能力按方案 §4.9 能力表「只读」行（引用、复制、全选启用，其余不启用） |
| WB-130 | 气泡、图表按钮内的文字选中后 ⌘C | 复制控件文字，不作用于正文；`md.*` 不可用 |
| WB-131 | 读剪贴板失败（替身抛错） | 提示「文本操作未完成…」，内容不变 |
| WB-132 | 正文与单元格内 `text.pastePlain` | 正文插入纯文本（不做表格识别）；单元格内合并为一行 |
| WB-133 | 实时预览中 `md.image`、`md.escapeMarkup`、`md.reference`（菜单命令） | 提示「此命令在当前视图不可用」，文档不变 |
| WB-134 | 右键菜单能力（可编辑正文、只读、单元格编辑态、单元格框选态，各有选中/无选中两种） | 请求的 `kind` 与各项启用值逐项等于方案 §4.9 能力表 |
| WB-135 | 可编辑正文与单元格框选态的「引用到对话」 | `text-quote-target` 收到所选 Markdown 源码（框选态为独立表格源码） |
| WB-136 | 「删除」（正文选区、格内选中文字、框选态） | 删除选区 / 清空所选格；⌘Z 恢复 |
| WB-137 | 切分状态下（三行正文的表格，光标在末端）右键单元格「甲1」，分别选粘贴、纯文本粘贴、全选、复制（复制前先双击选中格内文字）；对照：不切分时同样操作（第五轮 N3） | 文档、焦点所在格、选区、剪贴板、右键请求的 `kind` 都与对照相同；没有「文本菜单操作未完成」等错误提示 |
| WB-137b | 正文中输入法组合进行中（`ni` 未提交），右键切分表格的单元格「甲1」选「粘贴」；对照：组合在「开头」、整表（第六轮 S-d） | 右键菜单不被撤销；粘贴写入 `| 甲Z1 | 乙1 |`，焦点在该格，没有错误提示，与对照相同 |

### 3.8 格内文字卡片与卡片定位（`markdown-live-table.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-140 | 格内拖选 / 双击 / 一次 ⌘A 选中文字 | 所选文字下方弹出两层卡片（与文字左对齐、间距 < 12 px）；表格卡片同时隐藏；上层只有粗体/斜体/下划线/删除线/行内代码/高亮 \| 链接/行内公式/清除格式（清除格式靠右与 ⋯ 对齐）；两层同宽同高首尾对齐、间距紧凑 |
| WB-141 | 粗体 → 高亮 → 再点粗体 | 只作用于所选文字；可叠加；取消粗体后高亮保留；卡片与选区保留 |
| WB-142 | 链接 | 同宽地址行；写入 `[…](url)` 并在格内渲染为链接；按钮按下 |
| WB-143 | 清除格式 | 去掉所选文字全部格式，卡片保留 |
| WB-144 | 点击其他格 | 文字卡片收起，表格卡片回来 |
| WB-145 | 第二次 ⌘A | 文字卡片收起，整表框选，单元格工具出现 |
| WB-146 | ⌘Z | 逐步撤销格内格式 |
| WB-147 | 格内 ⌘B | 不生效（`input` 作用域，方案 §4.9），格式只能用卡片 |
| WB-148 | 长表定位：表头可见时选第 1、第 4 行 | 卡片在表格上方（距表格 6 px） |
| WB-149 | 选第 5 行 | 卡片在该格正上方 6 px、与该格左对齐、完全可见、两层对齐 |
| WB-150 | ↓ 换到第 6 行 | 卡片随之移到新格上方 |
| WB-151 | 滚动使表头离开视野，选第 2 行 | 卡片在第 2 行该格上方 |
| WB-152 | 卡片在表格上方时滚动使表头离开 | 卡片随即移到所选格旁；上方无空间时在下方 6 px |
| WB-153 | 回到表头可见 | 卡片回到表格上方 |
| WB-154 | 框选第 6–8 行 | 单元格卡片在第 6 行（区域最上一行）正上方 |
| WB-155 | 窄编辑器、选最右列格 | 卡片不超出编辑器 |

### 3.9 图表（`markdown-live-diagram.test.ts`，真实 Mermaid）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-160 | 插入流程图 | 写入 ```` ```mermaid ```` 代码块并单独成段（前后空行）；立即渲染为 SVG；有判断节点与连线文字；无错误提示 |
| WB-161 | 连续插入时序图、线框图、思维导图、时间线 | 各自单独成块（`` ```\n\n```mermaid `` 出现 4 次）；全部渲染成功 |
| WB-162 | 线框图 | 顶栏、底栏同宽；侧栏与主要内容同一行、侧栏窄于主要内容 |
| WB-162b | `<html>` 带 React 式的循环 `__reactFiber$…` 属性（Next 应用中 React 渲染 `<html>`）时，五种模板与手写 gantt（BUG-630-02） | 六张都渲染为 SVG、无错误提示；`<html>` 的自有属性渲染后不变 |
| WB-162c | 渲染流程图与线框图时观察 `<html>` 的 `toJSON`；线框图渲染中另设一个 `toJSON`（审核 S4） | 只在线框图渲染期间存在；渲染中被改写的 `toJSON` 渲染后保留 |
| WB-163 | 双击图形 / 悬停后点「编辑流程图」 | 显示源码，源码下方实时预览，源码首行左侧标注「图表」 |
| WB-163b | 双击卡片上方 10 px 留白、双击卡片；悬停实时预览卡片（审核 S5，对照 v23 `style.css:307`、`diagram.js:148`） | 留白处不打开源码，卡片上打开；实时预览卡片悬停时边框变色 |
| WB-164 | 编辑源码 | 预览即时更新（新增节点出现） |
| WB-165 | 写出语法错误 | 保留上一次图形，并提示「图表源码第 N 行有语法错误」；改正后提示消失 |
| WB-166 | 光标移出代码块 | 恢复为图形，且包含刚才的修改 |
| WB-167 | ⌘Z | 逐步撤销插入与修改至原文 |
| WB-168 | 切换玄墨 / 宣纸（真实 next-themes 切换 `<html class>`） | 图表按新主题重绘（节点填充色变化）；切回恢复 |
| WB-169 | 样式 | 无文字描边（`stroke: none`）、无彩色粗线（思维导图/时间线连线 ≤ 1.6 px）、时间线事件框无提亮（`filter: none`） |
| WB-170 | 代码视图 | 显示源码，不渲染 |
| WB-171 | 分屏右侧 | 渲染图形，无「编辑××」按钮 |
| WB-172 | 流式只读（StoryWorkflowPanel 逐段喂入半截图表） | 停止变化 400 ms 后才渲染；中途不显示错误提示 |
| WB-173 | 手写 gantt 块 | 渲染成功或给出错误提示，页面无未捕获错误 |
| WB-174 | 网络与懒加载 | 全程无外部请求；`diagram.ts` / `math.ts` 导出的加载计数：无图表、无公式的文档为 0，出现第一张图表/公式后为 1（产物分块与 `out/_next/static/chunks` 请求在 WE-07 验证） |
| WB-175 | 代码视图中点「插入图表」 | 先切到预览再插入，图表立即渲染 |
| WB-176 | `securityLevel: "strict"`：源码含 `click A call alert()`、节点文字含 `<img src=x onerror=…>` | 不执行任何脚本、不创建该 `<img>`；页面无对话框与请求 |
| WB-177 | 渲染失败后 | `<body>` 中不残留 Mermaid 的错误节点（`#d…` 临时元素） |
| WB-178 | 块控件（图表、图表实时预览、表格、分隔线、图片）下方的行，宽面板（BUG-630-01） | 行的绘制位置与 CodeMirror 高度图相差 ≤ 1 px；行中点的 `posAtCoords` 在该行内；真实鼠标点击该行中点，光标在该行内（实时预览打开时只比较位置，不点击） |

### 3.10 分屏（`markdown-live-split.test.ts`，长文档含两张表格与一张图表）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-180 | 进入分屏 | 左 Monaco 源码、右只读实时预览；右侧是同一个 CodeMirror 实例（切换前后 DOM 节点相同） |
| WB-181 | 鼠标滚轮在左侧逐步下滚 | 每次停下时两侧顶边所在块为同一源码块（表格算一块）（容差：块内相对位置 k 差 ≤ 0.05） |
| WB-182 | 左侧滚到底 | 右侧也到底（差 ≤ 2 px） |
| WB-183 | 右侧逐步上滚 | 左侧顶边落在同一源码块（容差：块内相对位置 k 差 ≤ 0.05） |
| WB-184 | 右侧停在表格内 | 左侧顶边行落在该表格源码行区间 |
| WB-185 | 右侧停在图表处（图表渲染完成后） | 左侧顶边落在该图表代码块行区间 |
| WB-186 | 滚回顶部 | 两侧都为 0（差 ≤ 2 px） |
| WB-187 | 跟随不反向 | 跟随侧的滚动不触发主导侧再滚动（事件计数） |
| WB-188 | 左侧框选 | 弹出两层卡片（可编辑侧） |
| WB-189 | 右侧框选后润色并替换 | 替换写入左侧 Monaco，偏移正确（CRLF 文档同样正确）；焦点移到 Monaco 替换结果末尾；⌘Z 撤销替换 |

### 3.11 评论（`markdown-live-comments.test.ts`，WorldPanel 与 SettingContentEditor）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-200 | 已有线程（LF 文档与 CRLF 文档各一次） | 锚点高亮（`.text-comment-anchor[data-thread-id]`）覆盖的文字与 `resolveAnchor` 的源码区间一致；锚点末行后气泡、展开/收起图标；孤儿与整体评论在文末集中 |
| WB-201 | 框选 → 卡片「添加评论」→ 发表（LF 与 CRLF 各一次） | Composer 在选区末行后；发表后出现锚点与气泡；请求体的 `start`/`end`/`quote` 是源码偏移与源码子串（CRLF 文档按 `\r\n` 计），与旧预览同一格式 |
| WB-202 | `md.comment`（快捷键与菜单） | 打开同一 Composer |
| WB-203 | 段落评论钮 | 悬停段落时出现（同旧预览图标与位置规则）；Composer 或卡片打开时不出现；点击后对整段建 Composer |
| WB-204 | Composer 输入中，上方文字被父组件改写（模拟自动保存回读） | 草稿与焦点保留，Composer 不重挂载 |
| WB-205 | 回复、驳回、应用、删除 | 与旧预览同请求；应用后正文按服务端结果更新且光标不跳 |
| WB-206 | 只读 | 不能新建；气泡仍可查看 |
| WB-207 | 无评论目标的编辑器（伏笔、叙事规划、样文） | 卡片无「添加评论」及其分隔线；无段落评论钮 |
| WB-208 | 气泡高度变化（展开长回复） | 下方内容与卡片定位随之更新（`requestMeasure`） |
| WB-209 | 评论气泡、表格/图表后的图标行、Composer 下方的行（BUG-630-01） | 同 WB-178 |

### 3.12 框选 AI 文本宿主（`markdown-live-ai.test.ts`，SSE 替身）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-220 | 预览中框选 → 润色（LF 与 CRLF 各一次） | 请求发到 `/api/novels/novel-1/selection-ai`，体含 `kind`、`shape: "text"`、`quote`、`before`/`after`（各 ≤ 1500 字、段落边界，CRLF 文档为含 `\r\n` 的源码子串）、`modelId`；处理框流式显示；完成后「替换」 |
| WB-221 | 替换 | 选区文字被替换（一次撤销记录）；新文字闪烁并可见；撤销条 10 s；父组件收到 `onChange` 并按原方式保存（WorldPanel 自动保存请求体正确；ForeshadowPanel 只更新草稿） |
| WB-221c | ForeshadowPanel 伏笔内容框选 → 润色 → 替换 | 请求 `kind: "foreshadow-content"`；只更新面板草稿，不发保存请求；点保存后请求体为新源码 |
| WB-222 | 撤销条「撤销」（替换仍是栈顶） | 恢复原文，等于一次原生撤销；再按 ⌘Z 不会找回 AI 文字 |
| WB-223 | 替换后立即 ⌘Z（快捷键与菜单） | 恢复原文；撤销条消失 |
| WB-224 | 替换后切到代码视图：点撤销条；另一次改为按 ⌘Z 与菜单撤销 | 三种方式都恢复原文（`setMonacoUndoOverride` 接管，先写入 Monaco 再执行实时预览的原生撤销），之后再按 ⌘Z 不会找回 AI 文字 |
| WB-224b | 替换后切到分屏：撤销条、⌘Z（左侧 Monaco）、菜单撤销；回预览后再逐步 ⌘Z | 恢复原文；回预览后原文只出现一次、无 AI 文字，`onChange` 的值相同 |
| WB-225 | 替换后在别处编辑 | 撤销条消失 |
| WB-226 | 处理期间在选区之外编辑 | 跟踪范围随之移动，完成后仍可替换到正确位置 |
| WB-227 | 处理期间改动选区原文 | 提示原文已改动，替换禁用，可复制结果 |
| WB-228 | 停止、继续、重试、放弃 | 与正文同行为（请求体相应带 `continuation`） |
| WB-229 | 续写 | 写回「原文 + 续写」 |
| WB-230 | 修改要求输入框 | 宽 min(560, 编辑器宽 − 32)；⌘↓ 切换选择；Enter 执行 |
| WB-231 | 无模型 | 卡片照常出现，AI 按钮禁用并提示「请先在 设置 → 模型 中添加模型」；格式按钮可用 |
| WB-232 | 选中超过 1 万字 | AI 按钮禁用并提示 |
| WB-233 | 单元格内选中文字 → 润色 → 替换 | 只替换该格这段文字 |
| WB-233b | 切分状态下（光标在最后一行源码末尾）第一次在单元格「天衡宗」内拖选「天衡」；对照：光标在「前文一段。」（第六轮 N4） | 选中文字为「天衡」、出现 `variant === "cell"` 的格内文字卡片、焦点在「天衡宗」，与对照相同 |
| WB-234 | 单元格框选（非整表）→ 润色 | 请求 `shape: "cells"`、`quote` 为这些格组成的表格行；结果行列一致时逐格写回，⌘Z 撤销替换；行列不一致时提示「结果的行列与所选单元格不一致，无法替换」且替换禁用 |
| WB-235 | 表格卡片未选文字 / 整表框选 → 扩写 | 请求 `shape: "table"`；处理期间表格源码不变；替换整表源码；⌘Z 恢复 |
| WB-235b | 表格卡片发起任务后，处理中与完成后的表格卡片 AI 行 | 全部按钮禁用（提示「正在处理…」），请求不中止，完成结果保留 |
| WB-235c | 整表续写、单元格续写（v9：表格卡片 AI 行含续写） | 整表结果为完整表格（原有行 + 新行），整体替换，文档中只有一张表；单元格结果每格为原文 + 续写，逐格写回 |
| WB-235d | 整表续写，模型只返回新行 | 提示「结果不是与原表同列数的完整表格，无法替换」，替换禁用，文档不变 |
| WB-236 | 代码视图（Monaco）框选 → 润色 → 替换 | 替换经 Monaco `executeEdits`；⌘Z 撤销 |
| WB-237 | 紧凑编辑器 | 「输入修改要求」收为图标（阈值 520，正文仍 480） |
| WB-238 | 创作要求、只读编辑器 | 无卡片、无请求 |
| WB-239 | 处理中关闭面板（卸载） | 请求中止，无错误 |
| WB-240b | ForeshadowPanel 伏笔备注（`h-40`，160 px）框选 → 润色 → 替换 → 撤销条「撤销」（BUG-630-05） | 处理框与撤销条在 `.md-live-outside`，位于编辑器下方；编辑器保持 160 px；处理框与撤销条在「状态」行与「触点链」之上、不重叠，处理框上、中、下三点 `elementFromPoint` 都落在处理框内；插槽清空后编辑器与下方字段回到原位 |
| WB-240c | 伏笔备注在滚动容器底部附近，框选润色（真实 Electron WE-12：处理框底 942 > 视口 900） | 打开时滚动容器只滚到处理框完整可见（底边距可见底 ≤ 12 px），完成后处理框变高仍完整可见 |
| WB-240d | 伏笔内容（`h-64`，256 px）框选润色（审核「测试与用例不符」） | 同 WB-240b：编辑器保持 256 px，处理框在编辑器与「备注」之间，三点命中 |
| WB-240e | 叙事规划视角讲述意图（真实 PlanningWorkspace，`.proseEdit`）框选润色 → 替换（审核 M2） | 编辑器 218 px（加外框边框共 220 px，同原样）；处理框在编辑器与「引用与讲述设置」之间、不被裁剪，「替换」可点并写入 |
| WB-240f | 由父元素定高的小编辑器（`h-full`，外框 260 px，同 ProseView），处理框打开期间外框改为 700 px、240 px，再放弃（审核 S1） | 260 px：fit 模式，处理框在编辑器下方，编辑器不小于 96 px；700 px：处理框回到编辑器内距底 16 px，编辑器填满外框（无过时高度）；240 px：回到下方；关闭后编辑器填满外框 |
| WB-240g | ProseView 类面板（`overflow:hidden`、330 px、50 px 标题栏、`flex-1` 主体、`h-full` 外壳）框选润色 → 替换（复审 N3） | 没有 `overflow:hidden` 的祖先被滚动，标题栏仍在面板顶部；编辑器不小于 96 px；处理框的「放弃」「重试」「替换」都在面板内且可点；替换写入 |
| WB-240h | 同 WB-240g，面板 200 px（第三轮 S1） | 标题栏不动；编辑器不小于 40 px；「放弃」「重试」「替换」都在面板内可点；替换写入 |

### 3.13 命令、Esc、IME（`markdown-live-keys.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-250 | Esc 层栈（光标在正文，无对话生成，真实各层）：在打开的图表源码中框选 → 标题菜单 / 链接地址行 → 格式卡片 → 图表源码 | 每次 Esc 关闭一层，图表源码关闭后光标在块后一行、焦点在正文；栈空时为 CodeMirror 默认行为 |
| WB-250b | 图表源码层（BUG-630-04）：光标在源码首行围栏、正文行、文末；图表在文末时 Esc；只读视图 | 三处都由 `diagram` 层持有；块后无行时光标到块前一行末尾，文档不变；只读视图图表保持渲染、无该层 |
| WB-251 | Esc（焦点在单元格 / 框选态 / 卡片按钮） | 框选 → 单元格编辑 → 离开表格；卡片按钮上 Esc 关闭卡片；`input.cancel` 未执行 |
| WB-252 | 对话正在生成时按 Esc（各层打开） | 只关闭浮层，生成不停止；各层都关闭后 Esc 才停止生成 |
| WB-252b（替身） | 对话生成中图表源码打开时按 Esc（BUG-630-04） | 只关闭源码，`ai.stop` 未执行；再按 Esc 才停止生成 |
| WB-253 | 框选 AI 请求框打开时 Esc | 由 `selectionAi.escape` 处理（回到卡片），`liveEditor.escape` 不同时可用 |
| WB-254 | 作者把 `ai.stop` 改键后，在图表源码（真实图表层）中按 Esc | 记录现状：Esc 被捕获阶段吞掉，图表源码保持打开（已知限制，与 Monaco 相同）；若行为变化则登记 |
| WB-255 | 查找键（默认 ⌘F 与改绑后的键） | 切到代码视图并打开 Monaco 查找；菜单「查找」同 |
| WB-256 | IME：在段落、标题、列表项、单元格中用 CDP `imeSetComposition` 输入中文并提交 | 组合期间不渲染半截标记、不弹卡片、不提交单元格；提交后文本正确 |
| WB-257 | 拖放文字（段落内移动） | CodeMirror 原生拖放，源码正确，可撤销 |
| WB-258 | 卡片打开时 Esc 关闭（经 `escapeLayer` live 分支） | CodeMirror 选区收拢到原选区末尾，焦点留在正文 |

### 3.14 调用点（`markdown-live-panels.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-270 | WorldPanel、SettingContentEditor（文本与概念解释）、ForeshadowPanel（内容、备注）、PlanningWorkspace、ProseView | 各自默认实时预览；`live.ai.kind` 为对应类别；保存方式不变（自动保存 / 手动保存的请求体与改动前一致） |
| WB-271 | 概念解释无 `commentsTarget` 时 | 无 AI 卡片 |
| WB-272 | StoryTaskNavigationPanel 创作要求 | 默认实时预览；Enter 开始任务（`startTask` 被调用一次，未插入换行）；Shift+Enter 换行；`readOnly={busy}` 切换不重建视图（DOM 节点不变） |
| WB-273 | StoryWorkflowPanel 三处（创作简报、实时预览、修改预览） | 只读实时预览；逐段更新时滚动与选区不跳 |
| WB-274 | 排除范围：ChapterContentPanel、CandidatePanel、ChapterHistory | 仍为旧外框（工具条、字数、状态栏、旧预览 `.markdown-body [data-block]`、单行 AI 工具栏），DOM 中无 `.cm-content` |

### 3.15 回归（不改断言）

- 浏览器：`chapter-reader`、`selection-ai`、`preview-text-commands`、`text-selection`、`text-context-menu`、`workspace-surfaces`、`desktop-modal-commands-review`、`dialog-appearance`、`planning-card-menu`、`planning-worldline-time`、`command-catalog-generation-review`、`chat-message-tone-panels`（:22,60 挂 `StoryTaskNavigationPanel`，确认 Enter 与面板文案）、`work-menu-items`（:74-75 挂 `ForeshadowPanel`；确认 `getByRole('textbox')` 不因 `.cm-content` 的 `role="textbox"` 多匹配，必要时收窄选择器并登记 §6.3）全部通过。
- 单元：WU-61 所列、`chapter-reader.test.ts` CR611-61、`selection-ai.test.ts` SAU-12、`revise-current-version.test.ts` RU-03（循环加入 `liveEditor.escape`，登记 §6.3）、`plot-template-library.test.ts`、`clipboard-ipc.test.ts`、`release-optimization`。
- 结构约束：`workspace-surfaces.test.ts:34-44` 用 AST 找 `"grid min-h-0 flex-1"` 元素及其中 `mode === "split"`，并以最后一个匹配为准；`live` 分支的三格 grid **不复用**该类名（用 `md-live-grid`），旧分支保持原类名，用例不改。
- 按新行为改断言的只有 `revise-current-version.test.ts` RB-14b 与 RU-03（见 §6.3）；实施中如发现其他用例需改，逐条登记到 §6.3 并说明原因。

### 3.16 引擎差异与浏览器后备（`markdown-live-webkit.test.ts`）

| ID | 用例 | 预期 |
| --- | --- | --- |
| WB-300 | WebKit 中运行 WB-80–WB-88、WB-100–WB-109、WB-120–WB-125、WB-140–WB-146 | 结果与 Chromium 相同；口径「引擎差异参考」；计划文件名 `markdown-live-webkit.reference.ts`（不以 `.test.ts` 结尾，不被全量回归扫入），单独运行。**现状（2026-12-13 复审更正）：该文件未建立，WB-300 未执行。** 原因：共用夹具的键入、按键与输入法都经 CDP（`Input.insertText` / `dispatchKeyEvent` / `imeSetComposition`，docs/598），playwright WebKit 没有 CDP，需要另写一套输入层。复审探针 `/tmp/rev630g/probe-webkit.test.ts`（W1，webkit-2359，不在仓库中）在 WebKit 中做过 5 项参考（文末多行 `insertText`、段落 / 列表 / 表格下一行逐字键入、单元格多行 `insertText`），结果正确；组合输入未覆盖。台账不得据此记 WB-300 通过 |
| WB-301 | 无 `window.desktop`（纯浏览器，`context.grantPermissions(["clipboard-read","clipboard-write"])`）：框选单元格后经 CDP `Input.dispatchKeyEvent` 带 `commands: ["copy"]` / `["cut"]` / `["paste"]` 触发原生事件，另调用一次 `navigator.clipboard.write` 路径 | 剪贴板含独立表格文本与 HTML；粘贴逐格填入（覆盖方案 §4.7 浏览器后备与设计稿第 140 项） |

## 4. 真实 Electron（WE，测试根与种子见 §0；按键全部用 `sendInputEvent`；应用菜单经主进程 `Menu.getApplicationMenu().getMenuItemById(id).click()`（`scripts/smoke-commands.mjs:55`），右键菜单经 `Menu.prototype.popup` 钩子（照 `scripts/verify-api-key-reveal.mjs:51-58` 的挂法），在钩子内按 id 直接调用菜单项 `click()`、**不先 `closePopup`**（正文右键菜单 `popup` 带 `callback: cancel`，`desktop/main/text-context-menu.ts:37`，先关闭会让 `finish(null)` 抢先完成），并照 `scripts/verify-text-context-menu.mjs:45-46` 包装 `desktop:text-context-menu` 处理器读出返回的命令作为证据；应用菜单可先 `closePopup` 再 `click`（`verify-plot-template-library.mjs:48-53`）；证据口径写「主进程菜单项处理器触发（非操作系统点击）」）

| ID | 用例 | 预期与证据 |
| --- | --- | --- |
| WE-01 | 离线运行：照 `scripts/smoke-onboarding.mjs:32` 与 `scripts/smoke-byok.mjs:52-56` 的守卫启动（包装产品自身的 `onBeforeRequest` 注册以记录被取消的请求、拒绝 `net.fetch`、TCP 守卫，`SHAKEINK_OFFLINE_GUARD_REPORT` 输出报告），打开种子作品的全部范围内编辑器（含外链图片、图表、公式） | 正常启动与渲染；守卫报告中被取消/被拒的请求为 0（外链图片不发请求）；与需要模型的 WE-06、WE-10、WE-13 分两次运行；报告存证 |
| WE-02 | 世界观介绍：键入标题、列表、引用、粗体、分隔线 | 输入即渲染；自动保存后关闭重开应用，内容（源码）一致 |
| WE-03 | 鼠标框选 → 格式卡片各按钮；⌘B（`sendInputEvent`） | 结果正确；卡片两层对齐（截图） |
| WE-04 | 表格：逐格编辑、插删行列、单元格框选、⌘C（按键）与「编辑 → 拷贝」（菜单点击）各一次、粘贴到段落 | 第二张表正确；Electron `clipboard.readHTML()` 为表格 HTML、`readText()` 为独立 Markdown 表格 |
| WE-05 | 正文与单元格内撤销：⌘Z 与「编辑 → 撤销」各一次 | 都撤销 CodeMirror 历史；框选态先取消框选 |
| WE-06 | （联网那次运行）Esc：打开链接行、标题菜单、卡片、单元格框选、图表源码，各按 Esc；对话（真实模型）生成中重复 | 逐层关闭；生成不被停止；各层关闭后 Esc 停止生成 |
| WE-07 | 五种图表模板 + 手写 gantt（CSP 下） | 五种渲染；gantt 渲染或给出错误提示，无崩溃；切换玄墨/宣纸重绘（截图） |
| WE-08 | 公式 | KaTeX 渲染；公式实际用到的字体（至少 KaTeX_Main、KaTeX_Math）在 `document.fonts` 中为 `loaded`，没有任何 KaTeX_* 为 `error`；协议处理器日志无失败请求 |
| WE-09 | 分屏：真实滚轮滚动两侧 | 同步到同一源码块（截图 + 位置记录） |
| WE-10 | 真实模型（联网那次运行）：普通选区、单元格文字、单元格框选、整表各一次润色 → 替换 → 撤销条撤销；再替换一次后保存 | 替换与撤销正确；关闭重开后保存的内容一致；渲染层 http(s) 请求为 0（守卫报告）；模型请求经主进程网关的真实响应确认（处理框收到文字） |
| WE-11 | 世界观评论：框选 → 添加评论 → 发表；段落评论钮 | 关闭重开后锚点与气泡仍在 |
| WE-12 | 伏笔备注（小编辑器）框选 → 润色 | 处理框在编辑器下方外侧完整可见 |
| WE-13 | （联网那次运行）创作流程「创作要求」：键入后 Enter | 真实开始任务 |
| WE-14 | 只读创作简报：⌘C 与右键「复制」 | 剪贴板为 Markdown 源码 |
| WE-15 | 作品正文、候选稿、历史版本 | 与 HEAD 基线（worktree 构建，经 `SHAKEINK_APP` 启动）在同一种子数据、同尺寸同主题下截图比对：遮盖光标、时间与滚动条区域后，像素差异比例 ≤ 0.5%（超出时逐处登记原因）；DOM 中无 `.cm-content` |
| WE-16 | 系统中文输入法（手工）：段落、标题、单元格中输入 | 组合不被打断；未执行则记入 `notExecuted` |
| WE-17 | 截图：世界观（宣纸、玄墨）、格式卡片、表格卡片、单元格框选、图表、分屏 | 与设计稿 v23 同尺寸同主题对比，差异登记 |
| WE-18 | Windows | 本机无法执行，记入 `notExecuted` |
| WE-19 | 剪贴板矩阵：{正文, 单元格单格, 单元格框选} × {复制, 剪切, 粘贴, 全选, 撤销} × {`sendInputEvent` 快捷键, 应用菜单项 `click()`, 右键菜单选项 `click()`} | 逐格记录结果；复制内容经 Electron `clipboard.readText()` / `readHTML()` 核对；与浏览器层同一预期（WB-120–WB-128、WB-108、WB-109） |
| WE-20 | 文本设定（含概念解释）、叙事规划视角、试验场样文 | 各自默认实时预览；键入、加一次格式、保存；关闭重开后源码一致；文本设定另做一次评论并重开确认 |

## 5. 全量

- `npm test`、`npm run typecheck`、`npm run generate:commands` 后 `node scripts/verify-command-catalogs.mjs`、`npm run test:package`、`npm run build`。
- 浏览器全量：`SHAKEINK_TEST_CHROMIUM=<本机 Chromium 路径> node scripts/check-browser-file-regression.mjs wysiwyg-630`（脚本第 1 个参数为证据标签，结果写入 `docs/evidence/chat-empty-state/browser-files-wysiwyg-630/`）。
- HEAD 基线：在 `git worktree` 中检出改动前的提交（复制 `node_modules` 与 `src/generated` 链接，见既有记录），以标签 `wysiwyg-630-base` 跑同一脚本；按测试名比对两次结果，新增失败逐条说明。逐文件运行时用 `xargs` 传文件列表，并确认每次统计的测试数 > 0（zsh 不拆分 `$FILES`）。
- 全部通过（或基线已有的失败逐条登记）后才进入 §4。

## 6. 映射

### 6.1 要求 → 用例

| 要求 | 用例 |
| --- | --- |
| WYS-01 | WB-01、WB-17、WB-20、WB-40、WB-41、WB-43、WB-44、WB-45、WB-46、WB-270、WE-02 |
| WYS-02 | WB-23、WB-24、WB-33 |
| WYS-03 | WB-21、WB-22、WB-25、WB-26、WB-28、WB-42 |
| WYS-04 | WU-01、WU-02、WB-26、WB-27、WB-33、WB-34、WE-08 |
| WYS-05 | WB-02、WB-29、WB-30、WB-31、WB-32、WB-35、WB-47 |
| WYS-06 | WB-60、WB-61、WE-03 |
| WYS-07 | WU-03–WU-10、WB-62–WB-67、WB-69、WB-72 |
| WYS-08 | WU-11、WB-68、WB-70 |
| WYS-09 | WU-20、WU-21、WU-27、WB-80–WB-92、WE-04 |
| WYS-10 | WU-26、WB-100–WB-111 |
| WYS-11 | WU-22–WU-24、WU-84、WB-120–WB-136、WB-301、WE-04、WE-05、WE-19 |
| WYS-12 | WB-140–WB-147 |
| WYS-13 | WU-28、WB-148–WB-155 |
| WYS-14 | WU-25、WI-12、WB-233–WB-235、WE-10 |
| WYS-15 | WU-42、WU-43、WB-160–WB-177、WE-07 |
| WYS-16 | WB-03、WB-07、WB-08 |
| WYS-17 | WB-01、WB-01b、WB-03–WB-06、WB-09、WB-10、WB-14 |
| WYS-18 | WU-40、WU-41、WB-180–WB-189、WE-09 |
| WYS-19 | WB-14、WB-220–WB-232、WB-236–WB-239、WE-10、WE-12 |
| WYS-20 | WI-01–WI-12 |
| WYS-21 | WB-200–WB-208、WE-11、WE-20（「查看批注」不适用，方案 §4.5） |
| WYS-22 | WB-13、WB-71、WB-231、WB-232、WB-238、WB-271、WB-272、WB-273、WE-13、WE-14 |
| WYS-23 | WU-60–WU-68、WB-00、WB-18、WB-72、WB-73、WB-128、WB-250–WB-258、WE-05、WE-06、WE-16、WE-19（WE-16 未执行时本项只能记为部分真实通过） |
| WYS-24 | WB-11、WB-12、WB-15 |
| WYS-25 | WB-02、WB-07、WB-16、WB-168、WE-17 |
| WYS-26 | WB-274、§3.15 回归、WU-87、WE-15 |
| 换行符 | WU-10、WU-45、WB-12、WB-43、WB-44、WB-189、WB-200、WB-201、WB-220 |
| 调用点 | WU-46、WB-270–WB-274、WE-20 |
| 引擎差异与浏览器后备 | WB-300（参考）、WB-301 |
| 许可与离线 | WU-80–WU-87、WB-174、WE-01 |

### 6.2 设计稿自检（`check-flow.mjs` 220 条）→ 产品用例

| 自检条目（`design/markdown-wysiwyg/check-flow-items.txt` 序号） | 产品用例 |
| --- | --- |
| 1 留白；2–3、18 无字数评论数/无工具栏（含 3 正文从顶边开始）/无状态栏 | WB-02；WB-01、WB-01b |
| 4–8 悬浮位置、按钮、滚动条、滚动固定、菜单向左 | WB-03、WB-06、WB-09 |
| 9–17 显隐 | WB-04、WB-05 |
| 19–22 默认预览、可编辑、标题隐藏、表格渲染 | WB-01、WB-20 |
| 23–29、32 标题输入、提示、标注 | WB-21–WB-23 |
| 30–31、33、36 列表 | WB-25 |
| 34–35、37 粗体输入（含移开后仍隐藏） | WB-27 |
| 38–39 引用 | WB-26 |
| 40–42 撤销（标题、列表、引用）、标题退格 | WB-24 |
| 43–44 拖选不回流 | WB-30 |
| 45–53 卡片顺序、位置、两层布局 | WB-60、WB-61 |
| 54–57 粗体合并与撤销 | WB-62 |
| 58–60 替换、撤销条 | WB-221、WB-222 |
| 61 评论 | WB-201 |
| 62–63 修改要求输入框 | WB-230 |
| 64 原文改动后替换禁用 | WB-227 |
| 65–72 表格单元格与表格卡片 | WB-80、WB-81 |
| 73–87 格内文字卡片 | WB-140–WB-147、WB-233、WB-108 |
| 88–89 整表 AI、处理期间不改动表格 | WB-235 |
| 90–111 单元格框选（含 102 ⌘Z 撤销 AI 替换、105 整表 AI、111 操作后表格复原） | WB-100–WB-111、WB-234、WB-235 |
| 112–128 表格编辑与撤销 | WB-82–WB-88 |
| 129–139、141–142 复制粘贴与撤销粘贴（130、131 各展开 5 种形状）；140 隐藏选区使浏览器复制可用 | WB-101、WB-120–WB-125、WB-100；140 → WB-301（纯浏览器后备）与 WB-300（WebKit 参考） |
| 143–144、149–151 视图按钮 | WB-03、WB-07、WB-08 |
| 152 代码视图 | WB-08 |
| 153–172 图表 | WB-160–WB-171 |
| 173–182 卡片定位 | WB-148–WB-155 |
| 183–187 分屏同步；188 右侧只读；189 左侧框选 | WB-180–WB-187；WB-180；WB-188 |
| 190–191 无评论编辑器 | WB-207 |
| 192 小编辑器处理框 | WB-14 |
| 193–200 行内格式、链接、公式、清除 | WB-63–WB-65 |
| 201–209 段落工具 | WB-66、WB-67 |
| 210–211 创作要求 | WB-71、WB-272 |
| 212 无模型 | WB-231 |
| 213–217 窄面板与紧凑收纳 | WB-68 |
| 218–219 窄面板表格 | WB-89 |
| 220 无页面错误 | 每个浏览器文件的夹具断言 |

剔除与替换：145–148 是提取时混入的 CSS 选择器字符串（`look(".md-mode…")` 的参数），不是断言；审核控制条（场景、主题、模型、宽窄、平台按钮）本身不进入产品，相关条目改为产品中的等价操作：主题用真实 next-themes 切换，宽窄用真实容器宽度，「无模型」用 `/api/models` 替身返回空列表，模拟 AI 输出改为 SSE 替身（浏览器）与真实模型（Electron）。

### 6.3 按新行为修改断言的既有用例

| 用例 | 原断言 | 新断言 | 原因 |
| --- | --- | --- | --- |
| `revise-current-version.test.ts` RB-14b（:272-284） | 创作要求编辑器为 Monaco，⌘F 打开 Monaco 查找 | 第 2 期：默认为可编辑实时预览且无 Monaco；⌘F 后 Esc，`f.cancels` 为 0；切到「代码」后 Monaco 查找可用。第 8 期补：实时预览中 ⌘F 切到代码视图并打开 Monaco 查找 | 方案 §4.1 范围内编辑器默认预览；⌘F 切视图属方案 §4.9（第 8 期） |
| `tests/unit/revise-current-version.test.ts` RU-03（:33-45） | 循环中 `storyNavigation.escape` 与 ai.stop、selectionAi.escape、worldline.escape、ai.mentionClose 互斥 | 循环加入 `liveEditor.escape`，仍全部互斥；原集合不变 | 方案 §4.9 新增 global Esc 命令 |
| `tests/browser/markdown-live-typing.test.ts` WB-20（第 2 期自有用例） | 表格行带 `cm-md-table-src`（第 2 期表格仍为源码样式） | 渲染为表格控件：一张 `.cm-md-table`、格内文字可见、正文无 `\|` | 第 3 期表格控件（方案 §4.7） |
| `markdown-live-typing.test.ts` WB-24、`markdown-live-chrome.test.ts` WB-12（第 2 期自有用例） | ⌘Z 未到达 CodeMirror 时改用历史命令或原生 DOM 撤销也算通过 | 只认真实按键路径：⌘Z 后 `undoDepth` 必须减少 | 代码审核第 2 期「测试与用例不符」；第 8 期作用域修正后按键可达 |
| `markdown-live-chrome.test.ts` WB-15（第 2 期自有用例） | 居中误差 ≤ 1.5 行 | ≤ 1 行 | 代码审核第 2 期 |
| `markdown-live-chrome.test.ts` WB-03（第 2 期自有用例） | 无界面覆盖式滚动条宽 0 也通过 | 该文件的浏览器保留滚动条（`useBrowser({ scrollbars: true })`）并注入 12 px 滚动条，断言测得宽度 > 0 且按钮组避开 | 代码审核第 2 期 |
| `markdown-live-keys.test.ts` WB-254（新用例，记录现状） | 方案 §4.9 预计：改键 `ai.stop` 后正文内浮层的 Esc 在捕获阶段被吞、浮层不关（同 Monaco） | 实测浮层关闭：`liveEditor.escape` 是全局 Esc 命令，持有全部 live 层，捕获阶段由它执行 | 行为变化登记（§3.13 WB-254「若行为变化则登记」）；比方案预计更好，Monaco 侧不变 |
| `tests/browser/revise-current-version.test.ts` RB-14b（第 8 期补） | 第 2 期：实时预览中 ⌘F 后 Esc，`f.cancels` 为 0 | 实时预览中 ⌘F 切到代码视图并打开 Monaco 查找，Esc 关闭查找框，`f.cancels` 为 0 | 本表第 1 行已登记的第 8 期补充，按此实施 |
| `tests/unit/composer-command-review.test.ts` CMP47-17 | `ai.stop` 的 contexts 精确等于 `{mention:false,worldlineEdit:false,selectionAi:false,storyNavigation:false}` | 多一项 `liveEditor:false` | 方案 §4.9 要求给 `ai.stop` 补 `liveEditor: false`（WU-63） |
| `tests/unit/composer-shortcuts.test.ts` CE-76 | `worldline.escape` 的 contexts 精确等于 `{worldlineEdit:true}` | `{worldlineEdit:true,liveEditor:false}` | 同上（WU-63）；冲突集合断言不变 |
| `composer-command-review.test.ts` CMP47-03 / CMP47-16 / DC-10（夹具，断言不变） | 夹具按固定参数表执行 ChatPanel 的 `useDesktopCommands` 源码 | 参数表补 `liveEditorEscapeOwner`（返回 null，表示无 live 层） | ChatPanel 的 `ai.stop` 条件按方案 §4.9 增加 `!liveEditorEscapeOwner()`，夹具缺该参数时 `enabled()` 抛错、生成停止不执行 |
| `markdown-live-typing.test.ts` WB-32（第 2 期自有用例） | 只读编辑器点击后 `.cm-editor` 无 `cm-focused` | 只读视图可获得焦点（`tabindex=-1`，⌘A/⌘C 与菜单作用于它，方案 §4.9 只读复制），仍断言无提示、无标注、无可见光标；`contenteditable` 为 false | 第 8 期只读复制需要焦点目标（WB-129）；「纯排版」由无光标、无提示保证 |
| `markdown-live-keys.test.ts` WB-252（第 8 期自有用例） | 标题未注明证据性质 | 标题加「（替身）」并注明：`ai.stop` 是复制 ChatPanel 让位条件的替身注册，不是 ChatPanel 的真实注册；ChatPanel 无法合理地挂进本夹具。WU-67 只核对源码文本。**本用例只算替身证据，台账不能据此把 ChatPanel 的 Esc 让位记为浏览器通过**；真实证据留给 WE（未执行） | 代码审核第 8+3 期「测试与用例不符」 |
| `tests/unit/markdown-live-commands.test.ts` WU-66（第 8 期自有用例） | 标题写「liveEditor.escape 与 selectionAi.escape 至多一个可用」 | 标题改为只测 `live-escape` 辅助函数（`liveEditorEscapeOwner` 与 `liveSelectionAiEscapeAllowed` 至多一个为真），断言不变；`selectionAi.escape` 的真实 `enabled` 自第 7 期起已调用该函数（`useSelectionAiLayer.tsx`），本文件仍只断言辅助函数，标题与注释已按现状更正 | 同上（建议 8 属第 7 期，已做） |
| `markdown-live-keys.test.ts` WB-251（第 8 期自有用例） | 标题写「input.cancel 未执行」但无断言 | 夹具在 DesktopCommandController 真实的 `installInputCommands` 注册上装探针（`input.cancel` 在该注册接受目标时可用并计数），断言单元格、框选、⋯ 菜单、卡片按钮上的 Esc 计数为 0；对照：真实 `<input>` 中 Esc 计数为 1 | 同上 |
| `markdown-live-keys.test.ts` WB-256（第 8 期自有用例） | 断言 `.cm-md-table-bar[data-text-card]` 数量为 0（该属性第 7 期才有，恒真） | 删去该断言；「不弹格内文字卡片」随第 7 期补 | 同上 |
| `markdown-live-keys.test.ts` WB-250（第 8 期自有用例） | 说明写「栈空时 simplifySelection 运行」但无断言 | 补断言：栈空时 Esc 后选区收成光标 | 同上 |
| `markdown-live-table.test.ts` WB-90 / `markdown-live-clipboard.test.ts` WB-129（第 3、8 期自有用例） | 只读表格只断言不可编辑、无卡片；WB-129 只测正文 | 新增 WB-129b：只读视图与分屏右侧在表格内拖选，原生选区为所选文字；⌘C、菜单「复制」、右键「复制」写入所选范围的源码（单格带格式标记，跨格为两端之间的表格源码）；右键为 `preview`，能力为引用、复制、全选；无 onChange。只读单元格不再带 `contenteditable` 属性（仍不可编辑，WB-90 断言不变） | 代码审核第 8+3 期 M2 |
| `markdown-live-table.test.ts` WB-82、`tests/unit/markdown-live-table.test.ts` WU-27（第 3 期自有用例） | WB-82 只测纯中文格；WU-27 把 DOM → Markdown 方向留给 WB-82 | 新增 WU-27b（单元格源码映射：渲染文字与源码一一对应，键入只替换改动的字符，转义、代码、链接、实体不变；删光格式文字连标记一起删；格内键入反引号重排代码围栏；键入的 Markdown 字符在会改变渲染时转义）、WU-27c（格内复制取源码，部分选中带上外层格式）；浏览器新增 WB-82b（14 种格内容逐格键入两字后源码只多这两字、DOM 不重建，退格两次恢复原文；键入 `2*3*4` 不成斜体；全选退格后格为空）、WB-126b（格内复制保留转义，部分剪切带格式） | 代码审核第 8+3 期 M1、建议 6 |
| `markdown-live-table.test.ts` WB-88 / WB-124 / WB-89（第 3 期自有用例，断言不变） | — | 新增 WB-88b（撤销末行「下方插入行」后焦点钳到最近的现存格；格内撤销后光标在撤销处）、WB-124b（格内粘贴普通文字单独成一步撤销）、WB-89b（编辑器变窄、变宽后卡片重新收纳） | 代码审核第 8+3 期建议 4、5、7 |
| `markdown-live-keys.test.ts` WB-255（第 8 期自有用例，断言不变） | — | 新增 WB-255b：单元格内 ⌘F 不切视图；只读视图 ⌘F 与菜单「查找」都切到代码视图并打开 Monaco 查找 | 代码审核第 8+3 期建议 1、2 |
| `markdown-live-fidelity.test.ts` WB-43（第 2 期自有用例） | 只断言粘贴、拖放后为真实 CRLF 行 | 补断言：拖放后选区仍是拖入的文字；含孤立 `\r` 的外部值同步不触发 onChange | 代码审核第 8+3 期建议 3 |
| `tests/unit/clipboard-ipc.test.ts` WU-84（第 8 期自有用例，断言不变） | — | 口径注明：主进程测试的 `clipboard` 是假对象，Electron 44 真实的 `clipboard.write([ClipboardItem])` 未执行，只算单元与接线证据；对应 WE 项未执行，须如实列入台账 `notExecuted` | 代码审核第 8+3 期「测试与用例不符」 |
| `chapter-reader.test.ts`、`selection-ai.test.ts`（既有用例，断言不变） | 打包选项 `loader` 只有 `.ttf` | 加 `".woff": "dataurl", ".woff2": "dataurl"`：第 4 期 `live/math.ts` 引入 `katex/dist/katex.min.css`，缺这两项时整个文件在打包阶段失败 | 打包配置，不涉断言 |
| `markdown-live-diagram.test.ts` WB-172（第 4 期自有用例） | 最后一段喂入后 `>= 250` ms 才出现图形（Node 侧计时） | 页面内计时：最后一段喂入时记 `performance.now()`，`MutationObserver` 记图形出现时刻，差值 `>= 400` ms。**偏离登记**：400 ms 静止延迟用于所有只读视图（分屏右侧、带 `readOnly` 的编辑器），不只流式只读，原因与影响见方案 §4.2「流式只读」 | 代码审核第 4–6 期「测试与用例不符」WB-172、建议 1 |
| `markdown-live-diagram.test.ts` WB-160 / WB-167（第 4 期自有用例） | WB-160 插入后不撤销；WB-167 的起始文档已有图表，只撤销修改 | WB-160 补：插入流程图后改源码，⌘Z 逐步撤销，途经「刚插入」的文本，最后回到原文且无图表 | 代码审核第 4–6 期 WB-167「逐步撤销插入与修改」 |
| `markdown-live-diagram.test.ts` WB-33（第 4 期自有用例） | 点击公式后光标 `head` 在 3–8 之间 | 光标在公式的某一端（3 或 8，即开头 `$` 前或结尾 `$` 后） | 代码审核第 4–6 期 |
| `markdown-live-diagram.test.ts` WB-176（第 4 期自有用例，断言不变） | — | 新增一条：`style` / `classDef` 的 `url()`、标签内 `style=url()`、`%%{init}%%` 中 `themeVariables` 与 `themeCSS` 的 `url()`：无请求，图形中无外部 `url()`，标签文字保留 | 代码审核第 4–6 期 WB-176（并入探针 P1） |
| `markdown-live-diagram.test.ts`（新增用例） | — | WB-164 补：源码内一次连续 8 次键入只绘制 1–2 次（`diagramRenderCount`，过期任务跳过）；WB-177 补：Mermaid 加载失败显示「图表组件加载失败」而非语法错误、失败不缓存，恢复后重绘即重新加载并绘制；另增：「编辑××」按钮可由键盘 `focus()` 获得焦点并显示（`opacity`），Enter 打开源码；四个反引号的围栏正确闭合，结尾围栏不进图表源码 | 代码审核第 4–6 期建议 2–5 |
| `markdown-live-comments.test.ts` WB-200（第 6 期自有用例，断言不变） | — | 新增两条（可编辑、只读）：表格单元格内、行内公式上、图表源码内的锚点。表格与图表的展开/收起图标在块后一行（`.cm-live-comment-toggles`，带引文），公式的锚点 `<mark>` 包住渲染后的公式、图标紧随其后；收起的线程点图标可展开、再点收起；气泡在表格/图表/公式行之后。单元格内的高亮不在范围内（见代码审核第 4–6 期落实） | 代码审核第 4–6 期必须修改 1 |
| `markdown-live-comments.test.ts` WB-203（第 6 期自有用例，断言不变） | — | 新增：CRLF 文档分别在旧预览与实时预览中点段落评论钮并发表，请求体的 `quote`、`startOffset`、`endOffset`、`anchorHash` 完全相同（含行尾 `\r`） | 代码审核第 4–6 期必须修改 3 |
| `markdown-live-comments.test.ts` WB-206 / WB-208（第 6 期自有用例，断言不变） | — | 新增：只读视图一帧内连续收到两次、三次新值，文档落地后锚点仍是原文字、源码偏移正确，气泡跟随 | 代码审核第 4–6 期必须修改 2 |
| `markdown-live-comments.test.ts` WB-207（第 6 期自有用例） | 只覆盖 harness 与伏笔面板 | 覆盖 harness、伏笔、叙事规划（NarrativePanel 视角讲述意图）、样文（ProseView）：无段落评论钮，框选后 `md.comment` 不打开 Composer，无评论界面，无评论请求 | 代码审核第 4–6 期 WB-207 |
| `markdown-live-split.test.ts` WB-188、WB-189（替换部分）（第 5 期 `test.todo`） | `test.todo` | 实测：左侧 Monaco 框选弹出两层卡片（14 个格式按钮、两层同宽）；右侧只读框选只有 AI 层，润色后替换写入左侧 Monaco 的源码偏移（LF 与 CRLF），焦点在 Monaco 替换结果末尾，菜单撤销恢复原文。打包内容加上第 7 期的 SSE 替身（`tests/helpers/markdown-live-ai.ts`），其余用例断言不变 | 第 7 期接入 |
| `markdown-live-keys.test.ts`（第 8 期自有用例，断言不变） | — | 新增 WB-253（请求框 Esc 由 `selectionAi.escape` 回到卡片，`liveEditorEscapeOwner()` 为 null）、WB-258（卡片 Esc 收拢到选区末尾、焦点留在正文、DOM 选区不清除）、WB-256b（补回 WB-256 删去的断言：格内组合输入期间不弹格内文字卡片）。打包内容加上 SSE 替身 | 代码审核第 8+3 期建议 8 与 WB-256 落实 |
| `markdown-live-table.test.ts`（第 3 期自有用例，断言不变） | WB-81 注明「AI 行为第 7 期」 | 新增 WB-81b（表格卡片下行为 AI 工具栏：两层同宽、34 px、首尾对齐）、WB-140、WB-141/143/146、WB-142、WB-144/145（格内文字卡片）。WB-140 的间距断言不含「清除格式」（v13 靠右与 ⋯ 对齐）。打包内容加上 SSE 替身与格内字符坐标辅助函数 | 第 7 期 |
| `markdown-live-comments.test.ts`（第 6 期自有用例，断言不变） | 「单元格内的高亮不在范围内」 | 新增 WB-200c：表格单元格内的锚点为 `<mark class="text-comment-anchor">`（与旧预览一致），格内键入源码正确，分屏右侧只读视图同样高亮 | 代码审核第 4–6 期必须修改 1 的未落实项 |
| `markdown-live-format.test.ts`（新文件，§3.4） | — | WB-60–WB-73，另加 WB-60b（有评论目标时「添加评论」打开 Composer；Composer 打开时不弹卡片）。WB-60 键盘选区按原子范围：Shift+→ 三次选中「前文**」（隐藏的 `**` 一步跨过，WYS-02）。WB-60b 中「Composer 打开时」用正文的键盘发布路径（派发 keyup）验证，因为在 Composer 外按下鼠标会按 `CommentComposer` 现有规则关闭它 | 第 7 期 |
| `markdown-live-ai.test.ts`（新文件，§3.12） | — | WB-220–WB-239，另加 WB-221b（WorldPanel 自动保存，请求经暂存拦截器时一并计入）与 WB-240（处理框：编辑器高 ≥ 300 px 在编辑器内距底 16 px，< 300 px 在编辑器下方） | 第 7 期 |
| `revise-current-version.test.ts`、`chat-message-tone-panels.test.ts`、`text-context-menu.test.ts`（既有用例，断言不变） | 打包选项 `loader` 只有 `.ttf` | 加 `".woff"`、`".woff2"` 为 `dataurl`（同上方 `chapter-reader` / `selection-ai` 一行）：三者打包的面板挂载 `MarkdownEditor live`，第 4 期起经 `live/math.ts` 引入 KaTeX CSS，缺这两项时整个文件在打包阶段失败（第 7 期回归时发现，与第 7 期改动无关）。`text-context-menu` 另需 `SHAKEINK_TEST_CHROMIUM` 指向本机 Chromium（默认路径是 Windows 的 Chrome） | 打包配置，不涉断言 |
| `markdown-live-ai.test.ts` WB-221、WB-233、WB-234（第 7 期自有用例） | WB-221 不测撤销条 10 s、不测 ForeshadowPanel；WB-233 以 `"天衡宗".includes(quote)` 判定；WB-234 不测字数 | WB-221 补「9.2 s 时仍在、10 s 后消失」；新增 WB-221c（ForeshadowPanel：替换只改草稿、不发保存，点保存时请求体为新源码）；WB-233 改为真实拖选「天衡」并断言 quote 精确等于「天衡」；WB-234 补处理框字数按所选格计（原文 16 字 → 18 字） | 代码审核第 7 期「测试与用例不符」、建议 3 |
| `markdown-live-ai.test.ts`（第 7 期新增） | — | WB-224b（分屏撤销）、WB-235b（处理中表格 AI 行禁用）、WB-235c（整表 / 单元格续写） | 代码审核第 7 期必须修改 1、2、4 |
| `markdown-live-format.test.ts` WB-63、WB-69、WB-72、WB-73（第 7 期自有用例） | WB-63 不含粗体 + 删除线；WB-69 不测 ⌘B；WB-72 只有部分命令、部分方式；WB-73 在折叠光标上组合输入 | WB-63 补粗体 → 删除线、删除线 → 粗体（都按下、都渲染）；WB-69 补代码视图 ⌘B 为 Monaco 原有动作（在已有粗体的内容上再包一层 `****`，卡片按钮则会去掉粗体）；WB-72 改为 7 个命令各经快捷键与菜单命令，结果都等于对应卡片按钮，另断言 `md.moveUp` 提示不可用且不改文档；WB-73 改为键盘选区待发布时开始组合输入（组合文字为选中态），停 300 ms 后仍无卡片 | 代码审核第 7 期「测试与用例不符」、必须修改 3 |
| `markdown-live-format.test.ts`（第 7 期新增） | — | WB-70b：带评论目标时分屏右侧「添加评论」不可点 | 代码审核第 7 期建议 1 |
| `markdown-live-comments.test.ts` WB-200c（第 7 期自有用例） | 格内键入一字 | 改为连续键入两字（两字之间焦点不丢）；新增 WB-200d：格内文字卡片做粗体后，该格评论高亮随即回来，焦点与选区留在格内 | 代码审核第 7 期建议 5 |
| `markdown-live-panels.test.ts` WB-274（第 2 期自有用例，断言不变） | 标题「保持旧外框」，用例表写「单行 AI 工具栏」 | 标题写明所断言的内容，并注明正文单行 AI 工具栏由 `selection-ai.test.ts` SA-01（工具栏高 34 px）断言 | 代码审核第 7 期「测试与用例不符」 |
| `tests/unit/markdown-live-ai.test.ts` WU-92、WU-93、WU-96（第 7 期自有用例） | WU-92 测 `replacementUndoPlan`（产品走不到其 `native` 分支）；WU-96 与手写对象比较 | WU-92 改测产品实际调用的 `replacementUndo` / `undoTakeover`，`reverseUndo` 另立 WU-92b；WU-93 补少格的行；WU-96 补经路由 zod schema `safeParse`；新增 WU-06c/d/e | 代码审核第 7 期「测试与用例不符」、必须修改 3、建议 2 |
| `tests/integration/text-selection-ai.test.ts`（第 7 期服务端自有用例，断言不变） | — | 新增 WI-12b：续写整表 / 单元格的提示词要求完整表格 / 每格原文 + 续写，不再出现「只输出接在选区后的新文字」；文字续写仍有 | 代码审核第 7 期必须修改 4 |
| `markdown-live-table.test.ts` WB-110（第 3 期自有用例） | 框选含 `**粗**` 的格点「行内代码」，期望 `` `**粗**` `` | 期望 `` **`粗`** ``：粗体保留，代码放在粗体内。原期望把粗体变成了代码里的字面文字，属于必须修改 3 所说的静默丢格式 | 代码审核第 7 期必须修改 3 |
| `tests/unit/markdown-live-ai.test.ts`、`tests/integration/text-selection-ai.test.ts` WI-12b（第 7 期自有用例） | WI-12b 不看续写的基础说明 | 新增 WU-06f（行首取消叠加格式）、WU-97（整表结果结构校验）；WI-12b 补「本次任务」中文字续写仍为 300–600 字，整表为「1–3 行」、单元格为「一两句」，后两者不含 300–600 | 代码审核第 7 期复审 N1、建议 1、2 |
| `markdown-live-comments.test.ts`、`markdown-live-ai.test.ts`（第 7 期新增） | — | WB-200e（引文在正文重复，展开与收起各一遍，格内锚点中间连续键入 3 字：源码为「甲子丑寅乙」、焦点在 TD、正文不变；离开表格后锚点补发）与「续」（引文不重复：光标不跳到格首）；WB-235d（整表结果只有新行时不能替换） | 代码审核第 7 期复审 N2、建议 1 |
| `chat-message-tone`、`chat-empty-state`、`novel-import-semantic-native`、`dialog-appearance`、`planning-card-menu`、`planning-worldline-time` 与共用夹具 `tests/helpers/worldline-browser-fixture.ts`（其余 22 个 `planning-worldline-*` 经它打包；既有用例，断言不变） | 打包选项 `loader` 只有 `.ttf` 或只有 `.css: local-css` | 加 `.ttf`、`.woff`、`.woff2` 为 `dataurl`（同上方两行）：浏览器全量（`browser-files-wysiwyg-630`）中这 27 个文件因 KaTeX 字体缺加载器在打包阶段整文件失败 | 打包配置，不涉断言 |
| `novel-import-semantic-native.test.ts` NI-SEM-B01（既有用例） | 概念解释与六种文本设定：经旧预览 `[data-text-preview]` 读文字、点「编辑」进入 Monaco、点「预览」回到旧预览 | 读文字改为实时预览的 `.cm-content`；进入 Monaco 改为点视图按钮「代码」（`realMarkdown` 开头点一次，去掉概念处单独的「编辑」）；「预览」不变。原因：docs/630 起这些编辑器默认实时预览（WB-270），旧预览与「编辑」按钮不再存在。读入、编辑、保存的值断言不变 | 按新行为修改 |
| `markdown-live-keys.test.ts` WB-250（第 8 期自有用例） | 用 `registerLiveLayer` 登记的替身层（`diagram`、`selection-ai`、`menu`、`link`）检查层栈机制 | 全部用真实层：打开真实图表源码（「编辑流程图」），在源码中拖选出格式卡片，先后经「标题」菜单与「链接」地址行：Esc 依次关闭菜单 / 地址行 → 卡片 → 图表源码（光标在块后一行、焦点在正文，`liveEditorEscapeOwner()` 依次为 `menu`/`link`、`diagram`、`null`）；栈空时 `simplifySelection` 断言不变 | 真实 Electron WE-06 发现 BUG-630-04：图表源码从未登记 `diagram` 层，替身层掩盖了这一点。链接行、标题菜单、格式卡片已有真实登记（`SelectionToolbar.tsx:52`、`useSelectionAiLayer.tsx:366`），无同类缺口 |
| `markdown-live-keys.test.ts` WB-254（第 8 期自有用例） | 在替身 `diagram` 层上按 Esc，断言 `f.closed` 为 `["diagram"]` | 在真实图表源码中按 Esc，断言源码关闭；登记的行为变化（`liveEditor.escape` 在捕获阶段执行）不变 | 同上 |
| `markdown-live-keys.test.ts` 夹具（WB-251 的 `input.cancel` 探针，断言不变） | 探针在其注册接受目标时恒可用 | 加开关 `f.cancelSpy`（默认开，WB-251 不变）；WB-250 关闭它，使链接地址框中的 Esc 像应用中一样交给 live 层 | 探针恒可用时会抢走链接地址框（`<input>`）中的 Esc，属夹具副作用 |
| 新增用例（真实环境缺陷修复，2026-12-13） | — | WB-36（BUG-630-03，`markdown-live-typing`）、WB-162b（BUG-630-02）与 WB-178（BUG-630-01，`markdown-live-diagram`）、WB-209（BUG-630-01，`markdown-live-comments`）、WB-240b（BUG-630-05，`markdown-live-ai`）、WB-250b 与 WB-252b（替身，BUG-630-04，`markdown-live-keys`）。每条先在浏览器夹具中复现失败，修复后通过；共用辅助函数 `lineProbe` / `assertLineProbe` 加在 `tests/helpers/markdown-live-fixture.ts` | `docs/630-markdown-wysiwyg-verification.md` §5 BUG-630-01–05 |
| `markdown-live-typing.test.ts` WB-36（真实环境缺陷修复自有用例，断言不变） | 用例说明把 CDP `Input.insertText` 称作「输入法提交」 | 说明更正为「可取消的 `insertText`（Electron `webContents.insertText`）」；输入法组合另立 WB-36b；新增 WB-36c（多行提交单独成为一步撤销）、WB-37（紧贴表格下一行键入与组合） | 真实环境缺陷修复审核 M1、S2、「测试与用例不符」 |
| `markdown-live-ai.test.ts` WB-240b（真实环境缺陷修复自有用例，断言不变） | 几何断言写在用例内 | 抽成共用的 `slotBoxes` / `runInView` / `assertBelow`，新增 WB-240c（滚动到可见，WE-12）、WB-240d（伏笔内容 256 px）、WB-240e（真实 PlanningWorkspace，M2）、WB-240f（父元素定高、打开期间改变外框高度，S1）；夹具 `f.mountForeshadow` 加可选高度参数，打包内容加 NarrativePanel 与规划接口替身 | 审核 M2、S1、「测试与用例不符」；真实 Electron WE-12 |
| `markdown-live-diagram.test.ts`、`markdown-live-table.test.ts`（新增） | — | WB-162c（S4）、WB-163b（S5）、WB-82d（S6） | 审核 S4、S5、S6 |
| `tests/helpers/markdown-live-fixture.ts` `lineProbe`（WB-178、WB-209 用，断言不变） | 按子串找行（`indexOf`），用 `domAtPos(from + 1)` 找行元素 | 按行首匹配找第一行；行元素为 `posAtDOM(el, 0) === line.from` 的 `.cm-line`，行未绘制时报错 | 审核「`lineProbe` 的局限」 |
| `tests/unit/markdown-live-manifest.test.ts` WU-87（断言不变） | 8 个改动文件 | 加 `planning.module.css`（M2 修改了它） | 审核 M2 |
| `markdown-live-typing.test.ts` WB-37（审核自有用例，断言不变）、WB-37c | — | 新增 WB-36d、WB-37b、WB-37c、WB-37d、WB-37e、WB-37f（复审 N1、N2、建议与 N2 附带发现）；共用 `compose()` 辅助函数 | 真实环境缺陷修复复审 |
| `markdown-live-ai.test.ts`（审核自有用例，断言不变） | — | 新增 WB-240g（复审 N3）；打包内容加 ProseView 类的 `Pane` 夹具（`f.mountPane`） | 真实环境缺陷修复复审 N3 |
| §3.16 WB-300（第 3 期计划用例） | 写明参考文件 `markdown-live-webkit.reference.ts` | 更正为「未建立、未执行」并写明原因（夹具输入经 CDP，WebKit 无 CDP）与复审探针 W1 的参考范围；§0 口径同步加注 | 复审指出该文件不存在 |
| `markdown-live-typing.test.ts` WB-37f（复审自有用例） | 文末插入整表后表格整体渲染为 `["甲乙","一二"]` | 光标所在的最后一行为源码行，渲染部分为 `["甲乙"]`；键入后离开，整表为 `["甲乙","一二"]` | 第三轮审核：表格最后几行改为单一规则（光标在正文行或控件末端时，从光标所在行到表格末尾为源码行），取代 `typedLineField` / `movedField` / `atTableEnd`。v23 README v6「表格始终渲染」与此冲突，按协调方要求以规则为准：光标所在的表格行没有 DOM 落点，输入法与退格都会出错 |
| `markdown-live-typing.test.ts` WB-38（新增，第三轮） | — | 离开后的断言为 `["名值","甲1乙1"]`：`你x` 写在最后一个 `|` 之后，按 GFM 是两列表格的第三格，被丢弃（与 marked 一致） | 断言 GFM 的实际渲染 |
| `markdown-live-panels.test.ts` WB-91 / WB-92（第 3 期自有用例） | 插入整表后直接等待并点击 `td` | 插入后先按 ⌘↑ 把光标移出表格，再把单元格滚入可见区后点击；Enter / Shift+Enter 的断言不变 | 同第一行：光标在表格末端时最后一行为源码行，没有 `td` |
| 新增用例（第三轮） | — | WB-38、WB-38b–g（`markdown-live-typing`）、WB-240h（`markdown-live-ai`） | 第三轮审核「补用例」与 S1 |
| `markdown-live-panels.test.ts` WB-91 / WB-92（第三轮修改过的用例） | 插入一行正文的表格后按 ⌘↑ 并把单元格滚入可见区再点击 | 去掉 ⌘↑ 绕行：插入两行正文的表格（光标所在的第二行为源码行，第一行是单元格），在切分状态下直接点击第一行的单元格；Enter / Shift+Enter 的断言不变 | 第四轮 N1：切分状态下第一次点击单元格已修好，用例直接覆盖这条路径 |
| `markdown-live-typing.test.ts` WB-38g（第三轮自有用例） | 判断光标在控件内时用 `h > a && h < b` | 改为 `h >= a && h < b`（表格起点也算控件内） | 第四轮 N2 |
| 新增用例（第四轮） | — | WB-38h–n（`markdown-live-typing`） | 第四轮审核 N1、N2、S-a |
| 新增用例（第五轮） | — | WB-137（`markdown-live-clipboard`）、WB-38o、WB-38p、WB-38q、WB-38r（`markdown-live-typing`） | 第五轮审核 N3、S-b、S-c，及把交接推广到所有进入单元格的方式 |
| 新增用例（第六轮） | — | WB-233b（`markdown-live-ai`）、WB-137b（`markdown-live-clipboard`） | 第六轮审核 N4、S-d |
| 新增用例（第七轮） | — | WB-137c（`markdown-live-clipboard`）：正文组合进行中右键切分表格的单元格、控件在恢复前断开时仍有右键菜单请求，且下一次右键仍正常（无监听残留） | 第七轮审核 S-e |
| 边界登记（第七轮，不新增断言） | — | ① 按下点正好在某个字符正中时，切分（`caretRangeFromPoint` 延伸）与整表（Chrome 原生拖选）的选中文字可能相差一个字符，两个方向都出现过，实测表见代码审核第七轮 S-f；② `document.caretRangeFromPoint` 仅 Chromium / WebKit 提供。方案 §4.7 已登记，桌面安装包（Electron/Chromium）不受影响 | 第七轮审核 S-f、S-g |
| 新增用例（第八轮） | — | WB-137d（`markdown-live-clipboard`）：组合进行中右键切分表格的单元格、控件断开且坐标处已无元素（`document.elementFromPoint` 返回 null）时，菜单在编辑器正文上打开（`kind === "editor"`）；WB-137c 追加「菜单请求在 500 ms 内到达」 | 第八轮审核建议 1、建议 2 |
| 新增用例（第九轮） | — | WB-137e（`markdown-live-clipboard`）：把 `requestAnimationFrame` 换成 400 ms 的 `setTimeout`（restore 晚于宽限期）时，菜单由 restore 在重建后的单元格上打开、不被撤销、粘贴写入 `\| 甲Z1 \| 乙1 \|`、无 toast；WB-137f：`document.elementFromPoint` 返回 `document.body`（命中编辑器之外）时仍有 1 个 `kind === "editor"` 的请求 | 第九轮审核 S-h、S-i |
| 边界登记（第十轮，不新增断言） | — | ① 组合进行中右键切分表格的单元格、控件仍在 DOM 且不会重建时，菜单等满 1 秒兜底才出现（目标正确、不被撤销；改判据需监听组合结束 / 重建，第八轮 S-h 的教训是抢先派发会被撤销）；② 组合持续不结束且 1 秒内两次右键会开出两个菜单（第二个取消第一个；非本轮引入） | 第十轮审核建议 1、登记项 |
| 新增用例（真实环境复验 offline-r8） | — | WB-209b（`markdown-live-comments`）：文末有孤儿评论（块控件）时 ⌘A 全选后键入 `abc`，整篇恰为 `abc`、不多出换行。真实环境 WE-04 的新增子步骤暴露：全选时选区两端都不在表格内，原实现放行浏览器原生编辑，DOM 读回多出一个换行；现改为任何非空选区都按 CodeMirror 选区替换（`LiveMarkdownView.tsx` 的 `beforeinput`） | 真实环境复验（offline-r8）WE-04 |

（实施中新增的条目追加于此。）

### 6.4 台账

`docs/requirements-traceability.json` 顶层新增 `markdownWysiwyg630`：`requirements[]` 对应 WYS-01–26，`verificationKind` 按 §0 口径；浏览器层只记「浏览器模拟通过」；WE 项按实际执行记；`notExecuted` 至少包含 WE-18（Windows），WE-16 未手工执行时一并记入，且 WYS-23 记为部分真实通过；WB-300（WebKit）只作引擎差异参考；WE 中菜单项与右键选项写「主进程菜单项处理器触发（非操作系统点击）」。

## 7. 第 1 轮审核落实（`docs/630-markdown-wysiwyg-test-cases-review.md`）

- B1：§0 替身补 `showTextContextMenu`、`cancelTextContextMenu`、`command`、`onEvent`，右键用真实 `click({button:"right"})` + 选择命令；§3.7 断言请求 `kind` 与启用值、框选保留。
- B2：新增种子脚本 `scripts/seed-markdown-live-630.ts` 与种子内容（§0），WE 引用。
- B3：新增 WE-19 剪贴板矩阵；§4 标题写明菜单驱动方式与证据口径。
- M1：新增 §3.16 WB-300（WebKit 参考）、WB-301（纯浏览器后备），改正第 140 项映射。
- M2：新增 WB-00 夹具探针与 §0 文字输入方式，探针不通过记未执行。
- M3：新增 WB-15（`focusText`）、WB-16（桌面正文设置）。
- M4：方案第 4 版加 `shape` / `shapeGuide`；新增 WI-12；WB-220/234/235 断言 `shape`。
- M5：WB-12、WB-200、WB-201、WB-220 加 CRLF 变体。
- M6：WB-12 加 Monaco 中途编辑与挂载断言；WB-224 加 ⌘Z/菜单撤销；「文字不等」分支在方案中注明为不可达的防御分支，由纯函数单测覆盖。
- M7：方案第 4 版只读复制走适配器；WB-129 写明路径与观测；§0 写明 `execCommand` 后备的观测方式。
- M8：方案第 4 版外链图片不创建 `<img>`；WB-40、WE-01 相应断言。
- M9：§0 补 `ThemeProvider` 与字体 loader；WB-174 改用加载计数，分块请求移到 WE-07。
- M10：§3.15 补回归清单与 `workspace-surfaces` 类名约束、§6.3 补 RU-03、新增 WU-87（清单 `status` 字段）、§5 写明 HEAD 基线比对与测试数检查。
- M11：新增 WE-20。
- 次要：标题改为 224 项说明；§6.1 重排并补全映射、去掉错误引用 WB-164；§6.2 补 37、40、89、102、132、135；WB-24 补列表/引用/行内标记退格；WU-11 补「多出宽度」与极窄预期；WU-28 补卡片在可视范围外；WU-44 移到浏览器层；WI-03 补状态码与计数方式、WI-08 经 `routes.generated.ts`、WI-10 引用计数单测；WU-84 补 preload 与主进程；WB-47 改测 `dispatch`；WB-181–186 加容差；WB-250/251/254 修正；新增 WB-17、WB-18、WB-35、WB-92、WB-132、WB-133、WB-175–WB-177、WB-258；WE-01/08/10/15 改写；§5 补证据标签与 `SHAKEINK_TEST_CHROMIUM`；§0 改称「渲染层后半段」；台账 WYS-23 部分通过规则。

## 8. 第 2 轮审核落实（`docs/630-markdown-wysiwyg-test-cases-review-2.md`）

- N-M1：WE-01 改用 `smoke-onboarding` / `smoke-byok` 的离线守卫与报告，WE-06、WE-10、WE-13 归入联网那次运行；WE-10 改为渲染层 http(s) 请求为 0、模型经网关真实响应确认。
- N-M2：§4 标题写明右键菜单在钩子内直接 `click()`、不先 `closePopup`，并包装 `desktop:text-context-menu` 处理器取证。
- N-M3：方案 §4.9 增加右键菜单能力表（含 `text.quote`、`text.delete`）；WB-129 按表断言；新增 WB-134–WB-136。
- N-M4：WB-07 改为按钮组有半透明底色与模糊（v20）；WB-03 补代码视图避开 Monaco 滚动条。
- N-M5：§0 场景组件补 `SettingPanel`、`PlanningWorkspace`、`ProseView`，流式只读改为直接驱动 `useStoryActivityStore` 的 `StoryActivityPanel` / `StoryLivePreview`，端点桩补全。
- N-M6：WE-08 只断言实际用到的 KaTeX 字体为 `loaded`、无 `error`。
- N-M7：§0 写明测试根组装顺序（`Workspaces` 建根含 `inbox` → 复制模型配置 → 写 `data-root.json` → 读回核对）；创作简报只需带 `brief` 的记录。
- 次要：WU-84 上限对齐 1 MiB、行号更正、补 `write` 桩；WI-03 补非法 `shape` 与新错误码；WB-47 统一为单次 < 16 ms；WB-35 改为首个 rAF 中检查 DOM；WE-15 给出像素差阈值与遮盖区域；WB-301 写明触发方式与权限；§3.16 移到 §3.15 之后，WebKit 文件不以 `.test.ts` 结尾；§6.2 补第 3、105、111 项（新增 WB-01b、WB-111）；WU-23 补单元格 DOM 的 `javascript:`；方案 §4.1 `defaultMode` 现状更正。
