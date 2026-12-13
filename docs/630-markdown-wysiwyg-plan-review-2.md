# 630 · 技术方案独立审核（第 2 轮）

日期：2026-12-11。审核人：独立子代理，只读。核对对象是 `docs/630-markdown-wysiwyg-plan.md` 第 2 版，依据为源码、设计稿 README v23，以及 `/tmp/cm630` 中的 @codemirror/view 6.44.3、@lezer/markdown（实际解析了样本）、@monaco-editor/react。

结论：第 1 轮的两个阻断（B1、B2）已有可行修法。v2 新引入 1 个阻断：两个编辑器常驻时，Monaco 一侧的值同步做不到方案描述的那样。另有 6 个主要问题。修订后可以进入用例阶段。主代理核对 `@codemirror/state` 的 `sliceDoc` 使用 `lineSeparator`（`index.js:2698-2700,2779`）、`lang-markdown` 的 `markdownLanguage` 含 Subscript/Superscript/Emoji（`index.js:63`）属实；修订落实见方案第 3 版 §9。

## 第 1 轮问题复核

| 项 | 结论 | 理由 |
|---|---|---|
| B1 | 已解决 | 单元格属于 `input` 作用域，`textShortcut` 在 `markdown=false` 时先查 `owner()`（`DesktopCommandController.tsx:53-56`）。会接受 contenteditable 单元格的注册只有表格目标：`installInputCommands` 只接 input/textarea（`input-commands.ts:68-72`）；Monaco 目标要求在 Monaco DOM 内且作用域为 `markdown`（`monaco-commands.ts:224`）。所以单一归属成立，菜单路径同样经过目标（`:87-99`）。前提是正文目标的 `accepts` 必须用 `commandScope(target)==="markdown"`，把控件内的元素排除掉。 |
| B2 | 已解决 | `markdown` 作用域的 ⌘C/⌘X/⌘V 在冒泡阶段走 `captureTextShortcut`，先查已注册的适配器（`text-shortcut-source.ts:22`）；⌘Z/⇧⌘Z/⌘A 交给编辑器自身键位（`:80`）。三条路径与源码一致。只读实时预览的复制路径没有写明，见次要。 |
| M1 | 已解决（SAU-12/RU-03 的预期写错了，见 N-M5） | 在 `markdown` 作用域、有全局 Esc 绑定且未改键时，捕获阶段不拦截，事件交给编辑器（`:142`）。CodeMirror 的 `Prec.highest` 键位消费 Esc 并 `preventDefault`，冒泡阶段再判断 `defaultPrevented` 后直接返回（`:103`、`:153`）。`defaultKeymap` 的 Escape 只有 `simplifySelection`（实测），所以 `Prec.highest` 能排在它前面。`md.selectionCancel` 带 `monacoBindings`，被 `markdownMatch` 排除，不会在捕获阶段抢走 Esc。 |
| M2 | 部分解决 | CodeMirror 常驻可以保住撤销栈。Monaco 常驻后的同步做不到方案描述的那样，见 N-B1。 |
| M3 | 已解决 | §4.8 规定 `$` 始终隐藏，光标进入时显示 TeX 源码。 |
| M4 | 已解决 | 采用 `estimatedHeight` + `ResizeObserver` → `requestMeasure`，气泡容器按 id 缓存复用。 |
| M5 | 已解决 | 显式传入 `root`/`panelHost`（替换 `useSelectionAiLayer.tsx:296` 的 `closest` 推断）；紧凑阈值参数化，正文仍为 480（`:307`）。 |
| M6 | 部分解决 | 对照表已补。其中引用式链接、`~x~` 下标、Setext 下划线三处与 lezer 的实际解析或已批准设计冲突，见 N-M2。 |
| M7 | 已解决（隐藏的 Monaco 仍向框选层发布选区，见 N-B1） | 接线、`onEdited`、两种只读、分屏右侧替换写入 Monaco、`escapeLayer` 的 live 分支都已写明。 |
| M8 | 已解决（现有用例夹具会被误伤，见 N-M3） | 排除 `[data-live-widget]`，只读视图判为 `preview`。 |
| M9 | 部分解决 | RB-14b 已列出。其余受影响用例推到「实施时登记」，`monaco-command-controller-review.test.ts` 和 3 个桩掉 Monaco 的浏览器用例都没列（N-M3、次要）。 |
| 次要：ChatPanel 路径 | 已解决 | §3 已改为 `src/components/layout/ChatPanel.tsx:1691`。 |
| 次要：⌘F 键盘路径 | 已解决 | `md.find` 带 `monacoBindings`，没有全局匹配，在 `:139` 直接放行，CodeMirror 能收到按键，自定义键位可以接住。 |
| 次要：`editor.focus` | 已解决 | §4.3 改为预览视图聚焦 CodeMirror。 |
| 次要：不复用旧预览的选区与文本命令 | 已解决 | §4.2 规定 CodeMirror DOM 不加 `.markdown-body`/`[data-block]`；§4.9 规定 `live` 分支不装 `installPreviewTextCommands`。`MarkdownEditor.tsx:186` 在 `previewRef` 为空时本身就是空操作。 |
| 次要：「查看批注」 | 已解决 | 标为不适用。 |
| 次要：创作要求在单元格内按 Enter | 已解决 | 规定以面板为准，开始任务。 |
| 次要：Compartment 与流式节流 | 已解决 | — |
| 次要：概念解释的 `novelId` | 已解决 | 缺省时不开 AI。 |
| 次要：reuse-manifest | 部分解决 | 清单未列 `MonacoMarkdownEditor.tsx`（`reuse-manifest.json:1233`）和 `use-monaco-comments.tsx`（`:509`）。按 N-B1 修订后它们必须改。 |
| 次要：`runtime-licenses` 不提交 | 已解决 | — |
| 次要：作品归属校验与 `task` 参数 | 已解决 | — |
| 次要：离线证据 | 已解决 | 改为记录 `onBeforeRequest` 取消的请求。 |
| 次要：gantt 块在 CSP 下的验证 | 已解决 | — |
| 次要：Monaco 查找框与滚动条宽度 | 已解决 | 查找框显示时隐藏悬浮按钮组，滚动条宽改用 `getLayoutInfo()`。 |
| 次要：`ensureSyntaxTree` 与单份依赖 | 已解决 | — |
| 次要：代码视图中格式行与 ⌘B 语义不同 | 已解决 | §4.6 写明差异。 |

## 新问题

### 阻断

- **N-B1 两个编辑器常驻时，隐藏的 Monaco 同步方式与 §4.1/§4.2「按差异同步（不入撤销栈）」不符，还会干扰实时预览。**
  - **机制**：`MonacoMarkdownEditor.tsx:113` 把受控 `value` 交给 @monaco-editor/react。该库在 value 变化时执行 `executeEdits("",[{range:getFullModelRange(),text,forceMoveMarkers:true}]); pushUndoStop()`（`node_modules/@monaco-editor/react/dist/index.mjs`，只读时改用 `setValue`）。所以在实时预览里每敲一个字，隐藏的 Monaco 都做一次整篇替换，并进入它的撤销栈。
  - **后果 1，撤销栈与内存**：每一步都保存整篇旧文本。5 万字约 100 KB 一步，按 1000 次键入估算约 100 MB。之后在代码视图里按 ⌘Z，会逐字回退实时预览里的输入。
  - **后果 2，装饰被压扁**：整篇替换会把所有 Monaco 装饰压成一个点。框选层只要 Monaco 已挂载就优先用 Monaco 装饰追踪处理范围（`useSelectionAiLayer.tsx:87-92`、`:94-101`）。处理期间在实时预览里改动任何地方，追踪范围就塌缩，替换时误判为冲突，或者写到错误的位置。`flash()` 同样只闪隐藏的 Monaco（`:234-239`）。
  - **后果 3，卡片被关掉（待验证）**：同步若移动了 Monaco 光标，`MarkdownEditor.tsx:356` 的 `onDidChangeCursorSelection` 会以空选区调用 `onSelection(null)`，关掉实时预览刚重新发布的卡片。这违反 WYS-07「操作后卡片与选区保留」。
  - **后果 4，跨编辑器撤销（待验证）**：两份独立历史作用于同一文档。在 A 编辑后去 B 撤销，再回 A 撤销，A 的反向修改要经过 B 的非历史修改做映射，可能出现重复文本。
  - **修法**：
    - `live` 分支里隐藏的 Monaco 不吃受控 `value`：进入代码或分屏视图时，按公共前后缀差异用 `model.applyEdits` 同步（不入撤销栈）；或者明确改为「切换视图时清空另一侧历史」。
    - Monaco 的选区发布者、`trackedRange`、`flash`、处理范围装饰只在 Monaco 可见时使用 Monaco，否则走 CodeMirror 映射或文本差异追踪。
    - `MonacoMarkdownEditor.tsx` 与 `use-monaco-comments.tsx` 列入 §5 和 reuse-manifest。
    - 补用例：处理期间在实时预览中编辑别处后仍能替换；格式按钮点击后卡片保留；实时预览 ⌘Z 与代码视图 ⌘Z 交替使用时不出现重复文本。
    - 另一个可选方案：Monaco 按原样按需挂载（代码视图的撤销记录在切换后丢失，这与现状相同），只常驻 CodeMirror。

### 主要

- **N-M1 CodeMirror 统一把换行规范为 `\n`。**
  - 实测：文档 `'a\r\nb\r\n'` 的 `state.doc.toString()` 为 `'a\nb\n'`，设置 `lineSeparator` 后仍是如此。
  - 后果：若存量内容里有 CRLF，`doc === value` 不成立，受控同步每次渲染都判定「不同」。第一次编辑就会让 `onChange` 把全文行尾改写，违反 WYS-01「打开不改写原文」。CodeMirror 与 Monaco 的偏移逐行差 1，分屏右侧框选后替换（M7）和 AI 引文的偏移都会错。
  - `markdown-actions.ts:20` 专门处理 `\r\n`，导入链路上也没找到统一的规范化代码。（存量内容是否真有 CRLF，待确认。）
  - 修法：比较与同步都基于规范化后的值；用户编辑前不发出 `onChange`；对 CRLF 文档定义偏移换算，或在载入时一次性规范化，并写入台账。

- **N-M2 GFM 对照表有三处与实际解析或已批准设计冲突。**
  - 引用式链接：lezer 不解析引用，`[未定义]` 这种没有定义的方括号也解析为 `Link`（实测）。按 §4.13「链接文字按链接排版、`[id]` 隐藏」会吞掉普通方括号文字，而 marked 原样显示。应先收集 `LinkReference` 的标签，只有命中定义的才按链接渲染。
  - 单波浪线：`markdownLanguage` 带 Subscript、Superscript、Emoji（实测 `H~2~O` 解析为 `Subscript`）。marked GFM 把 `~x~` 渲染为删除线。对照表没有这一行。
  - Setext：`段落⏎---` 解析为 `SetextHeading2`。§4.13 要求把下划线行隐藏为原子范围，但用户正在键入 `---` 时所在行会立刻消失，与 WYS-03「`---` 光标离行后才渲染」冲突。应规定光标在下划线行时不隐藏，并显示提示。

- **N-M3 作用域改动会误伤现有单测夹具，方案未列出。**
  - `tests/unit/monaco-command-controller-review.test.ts:76`、`:112`、`:125`、`:129` 的假元素对任何包含 `.desktop-markdown-editor` 的选择器都返回自身。§4.9 字面写的选择器 `.desktop-markdown-editor .cm-content[contenteditable="true"]` 会把这些夹具从 `preview` 判成 `markdown`，MONACOCTRL48-03/06/07 随之失败。
  - `command-scope.test.ts` 和 `worldline-command-scope.test.ts` 的夹具对新选择器返回 null，不受影响。`native-command-priority.test.ts` 的夹具只匹配完全相同的选择器字符串，也不受影响。
  - 修法：分两步判断（先 `closest('.cm-content[contenteditable="true"]')`，再判断是否在 `.desktop-markdown-editor` 内），或者在 §7 列出夹具改动。

- **N-M4 分屏要求「同一个实时预览实例切为只读」，但没写 DOM 结构。**
  - 现有分屏按 mode 渲染不同的 JSX（`MarkdownEditor.tsx:496-527`）。React 不能把同一个 CodeMirror 节点挪到另一个父节点而不重挂载。
  - 必须规定 `live` 分支的渲染树固定不变，预览、代码、分屏只靠 CSS（grid/display）切换，否则仍会重挂载、丢失撤销（M2）。

- **N-M5 §4.9 与 §7 关于 SAU-12、RU-03 的预期写错了。**
  - 按方案的 contexts，`liveEditor.escape`（`liveEditor:true`、`mention:false`…）与 `ai.stop`、`selectionAi.escape`、`storyNavigation.escape`、`worldline.escape`、`ai.mentionClose` 全部互斥（`shortcut-context.ts:26-33`）。
  - 所以 `tests/unit/selection-ai.test.ts:151-152` 和 `tests/unit/revise-current-version.test.ts:42-43` 的现有集合不变，不会「加入 `liveEditor.escape`」。
  - 应新增断言：`liveEditor.escape` 的冲突集合为 `["input.cancel","md.selectionCancel"]`，并在 RU-03 的循环里加入它。
  - 另需写明 `liveEditor` 这个上下文的含义：live 层栈顶不是框选 AI 层。这样 `selectionAi.escape` 带 `liveEditor:false` 才说得通。

- **N-M6 撤销有两套机制，结论互相矛盾。**
  - §4.6 说「紧接替换后按 ⌘Z 走编辑器自身撤销」，§4.9 又说 `setLiveUndoOverride` 挂在键位之前。
  - 如果接管时执行一次新的反向替换，历史里就会是 [AI 替换][反向替换]，第二次 ⌘Z 会把 AI 文字找回来。
  - 修法：只有当替换不是当前编辑器历史栈顶时才接管，否则用原生撤销。还要写明从分屏右侧替换后焦点放在哪里；焦点留在右侧只读面板时，⌘Z 落在 `preview` 作用域，没有任何目标处理。

### 次要

- 只读实时预览（StoryWorkflowPanel ×3、分屏右侧）的复制路径没写。实际路径是 `copySpanningSelection` → `execCommand('copy')` → CodeMirror 的 copy 处理器，用状态选区复制 Markdown 源码（`@codemirror/view` index.js:5362-5370；非可编辑时也读选区，:7462）。右键菜单在这里找不到来源（`text-context-selection.ts:5-13`，没有 `data-text-preview`），应写明期望行为。
- 适配器按注册顺序取第一个命中的（`text-context-adapters.ts:18`）。正文适配器的 `capture` 必须拒绝 `[data-live-widget]` 内的目标，否则会抢在表格适配器之前。
- 单元格属于 `input` 作用域，`md.*` 在这里不生效（`shortcuts.ts:91`），格内的 ⌘B 等没有反应。应写明格内格式只能用卡片。
- `writeClipboardContent` 应照 `desktop:clipboard-write` 的写法（`trusted(event)`、窗口聚焦、zod 限长 `{text,html?}`，见 `desktop/main/index.ts:748-753`），并扩展 `tests/unit/clipboard-ipc.test.ts`。原型 `cellHtml` 生成 `<a href>` 时没有过滤协议（`table.js:36`），产品中应只允许 http(s) 和 `shakeink:`。
- `liveEditor.escape` 是 commands.json 里的新命令，会出现在快捷键设置中。这与 §1「不新增快捷键」的措辞不一致。应写明它与 `selectionAi.escape` 同类（有 docs/612、629 先例），并给出标签与分组。
- `MarkdownEditor.tsx:379-389` 的 `focusText` 和 `:391-404` 的分屏同步只要 Monaco 已挂载就会运行。`live` 分支必须按视图门控，否则会去聚焦隐藏的 Monaco。
- 用户把某条全局 Esc 改了键之后，`customized` 为真，捕获阶段会以 `blocked` 吞掉 Esc（`:139`、`:145-148`），CodeMirror 内图表源码这一层的 Esc 失效。现有 Monaco 也有同样的问题，记入用例即可（待验证）。
- `dialog-appearance`、`planning-card-menu`、`planning-worldline-time` 三个浏览器用例把 Monaco 桩成一旦挂载就抛错。默认预览下 Monaco 不挂载，这一点没问题，但这些用例从此会挂载 CodeMirror，应列入回归。

## 确认无误

- 隐藏的 Monaco（`display:none`）不会接受命令：`createMonacoCommandTarget` 的 `alive()` 要求 `getClientRects().length`（`monaco-commands.ts:197`），`editor-comment-command.ts:13` 也一样。所以同一个 `.desktop-markdown-editor` 内不会出现两个目标同时接受、导致 `command-targets.ts:20` 判定 `disabled`。`MarkdownEditor` 的 view/editor 命令按根节点注册（`use-command-target.ts:10`），`desktopEditorTarget()` 在原目标不可见时回落到唯一可见的根（`command-runtime.ts:56-60`），都能正常工作。
- `md.bold` 等在命令目录里没有 `monacoBindings`（生成的目录实测为空），所以 `markdownMatch` 能把它们分派给 live 目标（`:134`）。CodeMirror `defaultKeymap` 与全局或文本命令重合的键只有 Escape、Mod-a、Mod-z、Mod-Shift-z，都符合预期。
- 视图切换时 Monaco 评论 ViewZone 的高度会自动恢复：隐藏期间 `ResizeObserver` 把高度量成 1，显示后会重新量取（`use-monaco-comments.tsx:362-366`）。
- 创作要求编辑器在故事导航面板内，`storyNavigationEscapeTarget` 只认领 `composer`/`none` 作用域（`story-navigation-escape.ts:30-34`），卡片按钮（`preview`）和单元格（`input`）不会与它冲突。`onKeyDownCapture` 由 React 根节点的捕获监听器分发，先于 CodeMirror 的 keydown。
- lezer 实测：GFM 包含裸网址扩展，`<url>` 为 `Autolink`；`Escape`、`Entity`、`HTMLBlock`/`HTMLTag`、`HardBreak`、`CodeBlock`、`LinkReference` 都能识别。`<u>` 按方案优先于 `HTMLTag` 解析即可。
- `MarkdownEditor` 的调用点与 §3 一致：范围内 10 处，排除 3 处。`implementation-boundaries.md:3-5` 写明「代码 / 分屏左侧仍为 Monaco」，与方案一致。未发现违反 AGENTS 的流程、隔离或离线要求。
