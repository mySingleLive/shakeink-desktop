# 630 · 技术方案独立审核（第 1 轮）

日期：2026-12-11。审核人：独立子代理，只读核对源码、设计稿 v23 与原型 `design/markdown-wysiwyg/src/*.js`。对象：`docs/630-markdown-wysiwyg-plan.md` 第 1 版。结论：2 个阻断、9 个主要问题，修订后才能进入用例阶段。阻断问题出在键盘剪贴板与撤销路径：方案以为表格与实时预览会收到浏览器原生事件，桌面端实际在捕获阶段就把这些按键截走了。主代理已逐条核对源码属实（`DesktopCommandController.tsx:50-86`、`desktop/main/index.ts:978-985`、`desktop/preload/index.ts:37-38`、`tests/browser/revise-current-version.test.ts:272-284`、`desktop/shared/command-registry.ts:12-20`），修订落实见方案第 2 版 §9。

## 阻断

- **B1 表格单元格（含框选态）里的 ⌘C / ⌘X / ⌘V / ⌘A / ⌘Z 到不了表格控件。**
  - 单元格是 `[contenteditable="true"]`，作用域为 `input`（`command-scope.ts:10-11`）。`textKey` 在 window 捕获阶段匹配到 `text.*` 后执行 `preventDefault` 和 `stopImmediatePropagation`（`DesktopCommandController.tsx:72-85`，`:82`）。控件自己的 keydown、`copy`、`paste` 处理器都不会执行。
  - 没有命令目标接受单元格：`installInputCommands` 只接 input/textarea（`input-commands.ts:107`、`:186`），方案的 live 目标只接 `markdown`（§4.9）。于是走通用 DOM 捕获（`text-context-selection.ts:65-83`）：复制写入 `selection.toString()`，全选为 `selectNodeContents(格)`，撤销和粘贴为 `execCommand`。
  - 结果：v10 的两段 ⌘A 和「框选时 ⌘Z 先取消框选」失效，v11 的独立表格（含 HTML）复制和逐格粘贴失效。v12 框选态只留折叠光标，`canCopy` 为假，⌘C 无反应。
  - 原生菜单「编辑 → 拷贝」不是 Electron `role:'copy'`，而是 `executeCommand` → `desktop:command` → 命令目标（`desktop/main/index.ts:978-985`，`DesktopCommandController.tsx:87-99`）。单元格没有目标，提示「此命令在当前视图不可用」。方案 §4.7、§6 用 v12 的隐藏选区解决「菜单拷贝被禁用」，那是浏览器上的问题，在桌面端不成立。
  - 桌面剪贴板只有文本接口（`desktop/preload/index.ts:37-38`，`desktop/shared/ipc.ts:71-72`），方案的「改用 `window.desktop.writeClipboardText`」写不了 HTML 表格。
  - → 修法：
    - 用 `registerTextContextAdapter` 注册适配器，再加一个命令目标，两者都接受单元格、框选与格内输入。`text.*` 路由到表格控件 API：copy → `rangeTable` 文本 + HTML；paste → 逐格填入或成块；selectAll → 两段；undo/redo → CodeMirror history；cut → 复制后清空。
    - HTML 剪贴板要么新增 IPC（主进程 `clipboard.write({text, html})`；注意 docs/631 正在修改 `index.ts`、`preload`、`ipc.ts` 且未提交，需协调），要么在桌面端放弃 HTML 并记为用户问题。
    - 用例用真实 Electron 的 `sendInputEvent` 按键和菜单点击各验证一次。

- **B2 实时预览正文（`.cm-content`，`markdown` 作用域）的键盘剪贴板路径与 §4.9 描述不符。**
  - ⌘C / ⌘X / ⌘V 在冒泡阶段由 `textShortcut(markdown=true)` 处理，跳过命令目标，直接走 `captureTextShortcut` 的文本上下文适配器（`DesktopCommandController.tsx:50-66`、`:77`）。
  - ⌘Z / ⇧⌘Z / ⌘A 交给编辑器自身 keymap（`:80`）。
  - `:82` 对 keydown 执行了 `preventDefault`，原生 `copy`/`paste` 事件不触发。所以 §4.7 的 `EditorView.domEventHandlers.paste` 表格识别和 CodeMirror 自带的复制在键盘路径上都不会运行。
  - 没有 live 适配器时，回落到 `textContextSourceAt` 选中的 `.cm-content`（`text-context-selection.ts:10`），复制的是渲染后 DOM 的文字。隐藏的标记丢失，Markdown 被剥掉；粘贴走 `execCommand('insertText')`，绕过表格成块。
  - → 修法：
    - 方案写明三条路径：键盘剪贴板走 live 文本上下文适配器，内容取 `state.sliceDoc`，粘贴调用与 paste 事件同一个函数；键盘撤销、重做、全选走 CodeMirror keymap（必须含 `history()` 和 `historyKeymap`）；原生菜单走 live 命令目标。
    - 单测与浏览器用例分别覆盖这三条路径。

## 主要

- **M1 Esc 的分派与方案不符。**
  - `markdown` 作用域的 Esc 先交给编辑器，未被消费才在冒泡阶段跑全局命令（`DesktopCommandController.tsx:142`、`:153`）。CodeMirror `defaultKeymap` 里有 `Escape → simplifySelection`，光标在 `.cm-content` 时它会先于 `liveEditor.escape` 执行，§4.9 设计的栈顺序在这里不成立。
  - 单元格、链接输入框、浮层按钮是 `input`/`preview` 作用域，走捕获阶段分派。没有可用命令时被吞（`shortcut-dispatch.ts:45`，`DesktopCommandController.tsx:148`）。
  - §3 只列了 `selectionAi.escape` 和 `ai.stop`。实际全局 Esc 还有 `worldline.escape`、`storyNavigation.escape`（`ChatPanel` 实际路径为 `src/components/layout/ChatPanel.tsx:1691`），另有 `markdown` 作用域的 `md.selectionCancel`。
  - 冲突检测靠 `command-registry.ts:13-21` 的 `contexts`；`selection-ai.test.ts:136-153`（SAU-12）与 `revise-current-version.test.ts:32-45`（RU-03）断言了精确的冲突集合。
  - → 修法：
    - `.cm-content` 内各层的 Esc 用高优先级 CodeMirror keymap 实现，排在 `simplifySelection` 之前。
    - 单元格、输入框、按钮用 `liveEditor.escape`。
    - 在 registry 中为它定义 `contexts`，并给 `ai.stop`、`selectionAi.escape`、`storyNavigation.escape`、`worldline.escape` 补 `liveEditor:false`。
    - 写明 SAU-12、RU-03 的预期。

- **M2 切换视图会重挂载，丢失撤销记录，与边界冲突。**
  - `implementation-boundaries.md:83` 规定「不重挂载丢选区/撤销/草稿」。`MarkdownEditor.tsx:496-527` 按 mode 条件挂载，原型也在切换时销毁视图（`main.js:277-279`）。
  - WYS-24 只恢复选区和滚动。切换视图不算编辑，撤销条（10 s）仍在，但「执行编辑器撤销」此时作用在新实例上，会撤错或空撤。
  - → 修法：把 CodeMirror 的 `EditorState`（含 history）保存在 ref 里，切回时用同一 state 重建视图。撤销条改为源码级反向替换：跟踪范围内的文本仍等于替换结果时，换回原文。

- **M3 公式在光标进入时显示 `$`，违背已批准的「标记始终隐藏」。**
  - 依据：README v4（`README.md:10`）、调研 Q3「已定：始终隐藏」（`630-…-research.md:129`）。原型隐藏 `InlineMathMark`，只把内容排成斜体（`live-preview.js:201-202`）。
  - §4.8 与 §6 单方面改为显示 `$`，并写「交付时向用户说明」。
  - → 修法：光标进入时显示 TeX 源码，`$` 仍隐藏；或者在用例阶段之前列为用户问题，不得先实现再说明。

- **M4 块控件的异步高度与 React portal 没有设计。**
  - 评论气泡、Composer（portal）、Mermaid SVG、KaTeX 都在 `toDOM` 之后才改变高度。CodeMirror 需要 `requestMeasure`，否则 `coordsAtPos`、`lineBlockAtHeight`（卡片定位、§4.4 分屏同步）会用旧高度。
  - 装饰重建时控件 DOM 若被换掉，portal 会重挂载，Composer 草稿和焦点丢失。§4.2「以源码与位置做 eq」对气泡不适用，位置会随上方编辑变化。
  - → 修法：每个线程用稳定容器（`eq` 只比 id，`toDOM` 复用缓存元素），用 ResizeObserver 调 `view.requestMeasure()`，设 `estimatedHeight`。用例覆盖：「Composer 输入中，上方文字被自动保存回写，草稿不丢」「图表渲染后分屏对齐」。

- **M5 处理框「浮在编辑器下方」与现有结构冲突。**
  - 根节点有 `overflow-hidden`（`MarkdownEditor.tsx:433`），放在根内会被裁掉。
  - 层用 `closest(".desktop-markdown-editor")` 找根（`useSelectionAiLayer.tsx:310`），Esc 归属的 `root()` 也依赖它，移到根外就失效。
  - 紧凑阈值：现层为 `< 480`（`:316`），设计稿为 `< 520`（`main.js:341`，WYS-08）。改共享阈值会改变正文工具栏（WYS-26）。
  - → 修法：由 `MarkdownEditor` 包一层外壳作为 panel host，显式传入 root 与 host；阈值参数化，正文仍用 480。

- **M6 缺少与现预览的功能对照表。**
  - 现预览是完整的 marked GFM，能渲染图片、原始 HTML、Setext 标题、引用式链接、嵌套列表（`src/lib/markdown.ts:10-25`）。
  - 原型只处理已列出的节点（`live-preview.js:145-250`），没有 `Image`、`HTMLBlock`、`SetextHeading`。`LinkMark`、`URL` 被隐藏后，图片会剩下半截源码。现有世界观、设定文本打开后会退化。
  - → 修法：逐个 GFM 构造写明「渲染 / 保留源码」策略，加入「打开不改写原文」样本与截图用例。

- **M7 文本宿主的接线不完整。**
  - 调用方只传 `live.ai`，没写明由谁调用 `useSelectionAiLayer`。
  - `onEdited` 需要宿主在每次变更时调用（`useSelectionAiLayer.tsx:200-218`），方案没写在哪里调用。
  - 分屏右侧是只读视图，在那里框选后替换写到哪个编辑器，没有说明。
  - §4.2「只读不显示卡片」与 WYS-08「分屏右侧只显示 AI 层」矛盾。
  - `escapeLayer` 对非 `edit` 视图调用 `window.getSelection().removeAllRanges()`（`:243-246`），需要加 live 分支。
  - → 修法：在 `LiveEditorChrome` 内实例化，`onChange` 中调用 `onEdited`。分屏右侧的替换写入 Monaco（`executeEdits`）。区分「`readOnly` 编辑器」与「分屏只读侧」。

- **M8 `.cm-content` 及其内部整体判为 `markdown`，范围过大。**
  - 块控件（评论气泡按钮与文字、图表的「编辑××」）也被算进去。焦点或选区在气泡里时，⌘C 和 `md.*` 会作用到正文。Monaco 的先例把 ViewZone 排除在外（`command-scope.ts:2-3`，`input-commands.ts:16-17`）。
  - 只读视图的 `.cm-content` 为 `contenteditable="false"`，需要单独规定。
  - → 修法：排除控件容器（如加 `data-preview-chrome` 或 widget UI 类），只读视图的 `md.*` 一律不可用。

- **M9 用例计划与现有用例冲突，真实验证有缺口。**
  - RB-14b（`tests/browser/revise-current-version.test.ts:272-284`）断言创作要求编辑器是 Monaco，改为默认预览后必须改断言。§4.1、§7 的「全部不改断言」只适用于正文、候选、历史。
  - 真实 Electron 验证要覆盖 B1、B2 的按键与菜单路径（`sendInputEvent`，不用 `keyboard.press`，见 docs/598）。
  - WebKit 结果不能作为产品证据。
  - 系统中文输入法若只能手工验证，未执行时如实写入 `notExecuted`。
  - 224 项映射须剔除审核控制条与模拟 AI 相关项。

## 次要

- §3 Esc 段：`ChatPanel.tsx` 路径应为 `src/components/layout/ChatPanel.tsx`。
- `md.find`/`md.replace` 有 `monacoBindings`（`command-catalogs.generated.json`），在 `:134` 被排除，在 `.cm-content` 中 ⌘F 不会被拦截。CodeMirror 没有 search keymap，结果是没有反应，§4.9「先切到代码视图」在键盘上不可达。需写明键盘路径或接受现状。
- `editor.focus` 在预览中聚焦根节点（`MarkdownEditor.tsx:191`），需改为聚焦 CodeMirror。
- `installPreviewTextCommands`（`MarkdownEditor.tsx:186`）与 `captureSelection` 的 `readPreviewSelection`（`use-editor-commands.ts:72`）不能作用于 CodeMirror DOM。CodeMirror DOM 上不要加 `.markdown-body` 或 `[data-block]`（`preview-selection.ts:6-9`）。
- 范围内调用方都不传 `foreshadowTarget`/`referenceFocus`，「查看批注」与 `firstComment` 不可达（`MarkdownEditor.tsx:198-229`）。WYS-21 中这一项应标为不适用。
- 创作要求面板在捕获阶段拦截 Enter（`StoryTaskNavigationPanel.tsx:188`），单元格内 Enter 会开始任务，不会新增行。需写明以哪个为准。
- `readOnly={busy}` 会切换，需要用 Compartment 重新配置，不能重建视图。`StoryWorkflowPanel.tsx:64/72` 是流式只读预览，逐 token 产生事务：Mermaid 渲染要节流，只读流式期间不显示语法错误提示。
- 概念解释的 `novelId` 来自可选的 `commentsTarget`（`SettingContentEditor.tsx:141`）。缺省时 AI 不可用，需确认。
- `docs/reuse-manifest.json`：CR611-61 只校验 3 个文件（`tests/unit/chapter-reader.test.ts:101-108`）。`ChatPanel`、`use-editor-commands`、`ForeshadowPanel`、`StoryTaskNavigationPanel` 现已与 `sha256` 不一致，却仍标 `imported-unmodified`。本次改到的调用点应全部更新 `currentSha256` 与 `reason`，不要写成「有单测校验」。
- `runtime-licenses/` 已被 `.gitignore:25` 忽略，属于构建产物，§5 不应列为新增源文件。
- `prepareTextSelectionRewrite` 需要做作品归属校验（章节端点用 `ownedChapter`，`selection-ai.ts:56`）。可以把 `quote` 并入 `buildNovelSections` 的 `task` 参数，提高上下文相关性。
- 离线扫描 `out/` 中 `http(s)://` 的做法很弱。应在真实 Electron 中记录被 `onBeforeRequest` 取消的请求（`desktop/main/index.ts:522`）作为证据。
- 在 `/tmp/cm630` 实查：五种模板的路径上没有 `new Function`；它只出现在 d3-dsv、lodash 根对象回退和 gantt 图表 chunk 中。真实验证应补一个手写 gantt 块，确认在 CSP 下给出错误提示而不是崩溃。
- 代码视图中，Monaco 查找框在右上角，会和悬浮按钮重叠。Monaco 的滚动条是自绘的，ResizeObserver 量出的宽度为 0，应改用 `getLayoutInfo()`。
- 大文档的语法树可能只解析了一部分，挂载时用 `ensureSyntaxTree`，避免表格先以源码闪现。需校验依赖树中 `@codemirror/state` 只有一份。
- 代码视图中格式行用 `formats.ts` 的切换语义，⌘B 仍走 `markdown-actions.ts`，两者在同一视图内行为不一致。需写明。

## 合规 / 确认无误

- §3 行号核对无误：`MarkdownEditor.tsx` :41-52、:165、:315-366、:380-389、:392-404、:435-466、:531、:551-561、:572-581；`command-scope.ts:4-16`；`DesktopCommandController.tsx` :77、:80、:98、:132、:134、:142；`monaco-commands.ts` :118-128、:190-193、:195-225；`command-targets.ts:8-20`；`CommentablePreview.tsx` :240-256、:526、:528-540、:590、:598、:611；`use-text-comments.ts:226`；`context.ts:394`；`seed-templates.ts:208`；`static-ui.ts:15`；`prepare-package-resources.mjs:45-58`；`desktop.css:180`。
- 路由：`/api/novels/[id]/...` 经 `generate-routes.mjs:8-10` 归入 `novel` 作用域，按现有 `migrate-handler` 条目格式登记即可。`coverage.json` 中 `servicePrompts` 应从 31 改为 32，`combined` 从 502 改为 503。
- 许可（`/tmp/cm630` 实查）：mermaid 12.4.1 为 MIT，依赖 `katex ^0.18.0`；katex 0.18.11 为 MIT；dompurify 为 `MPL-2.0 OR Apache-2.0`；elkjs 为 `EPL-2.0 OR GPL-3.0-or-later`，与项目的 `GPL-3.0-only`（`package.json:91`）兼容；khroma 的 package.json 没有 license 字段。
- 打包：`out/**/*` 与 `runtime-licenses/**/*` 已包含在内（`electron-builder.config.cjs:20,26`）。CSP 没有 `unsafe-eval`，有 `style-src 'unsafe-inline'`，`font-src 'self' data:`。`static-ui.ts:14` 已有 woff2，没有 woff。
- 排除范围：`ChapterContentPanel`、`CandidatePanel`、`ChapterHistory` 都不传 `live`，走原分支。三个 Foreshadow 编辑器不在 Dialog 内（Dialog 只到 `ForeshadowPanel.tsx:163`）。
- 图表模板是通用占位文字，不是示例作品内容，不违反 AGENTS 的「不复制示例内容」。
- 流程顺序（方案审核 → 用例审核 → TDD → 真实 Electron）、隔离数据目录、离线启动、Windows 记入 `notExecuted` 均符合 AGENTS。`requirements-traceability.json` 常有未提交条目，修改时不得 `git checkout`。浏览器层用例使用替身接口，台账中不得标为真实通过。
