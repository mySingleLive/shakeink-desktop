# 630 · 代码审核记录

> **已被 docs/641 取代（2026-12-14）**：选区工具栏宽度恒定、不再折叠进「更多格式」、不再有紧凑行（`compactWidth` / `fitFormatRow` / `format-fit.ts` 已删除），窄编辑器下工具栏作为浮层超出编辑器。本文件其余内容为历史记录。

## 第 1 期（依赖、许可脚本、`live/` 纯函数）

日期：2026-12-12。审核人：独立子代理，只读；运行了 `tests/unit/markdown-live-*.test.ts`（30/30 通过，但未覆盖下列失败输入）。结论：4 项必须修改。`cellHtml` 无可利用的 XSS（htmlparser2 实测，引号只来自固定串）；锁文件、package.json 与 node_modules 版本一致，`@codemirror/state`、`@codemirror/view`、`@lezer/common` 各一份。

### 必须修改

1. `formats.ts:103-108`、`:43` 空选区：`"前后"` 光标在 1 加粗得到 `前<strong></strong>后`、selection 在闭标签后（空选区永远解析不出节点而走 HTML 后备；`mapPos(from,1)` 把同点开闭标记都计入）。修复：`from===to` 直接写 `open+close`，selection 为 `from+open.length`，跳过 `renders`；补单测。
2. `table/model.ts:123-128` `cellHas` 只看首尾：`cellWrap("*甲*和*乙*","italic",false)` 得 `甲*和*乙`；`**甲**和**乙**`、`` `a` 和 `b` `` 同理。修复：用 `parseMarkdown(md)`，段落唯一子节点是该格式节点且覆盖整格才算（`***x***` 同时满足两者）；WU-26 补多段同格式。
3. `scripts/renderer-licenses.mjs:24` 漏 `node_modules/mermaid/THIRD_PARTY_NOTICES`（打包进 dist 的 Pele 代码 MIT 声明）。修复：正则 `/^(licen[cs]e|notice|copying|third[-_]party[-_]notices?)([.-].*)?$/i`（同 `runtime-dependencies.mjs:63`）；WU-80 断言 mermaid 含该文件。
4. `formats.ts:98-108` 跨段落选区：`"一行\n\n二行"` 全选加粗得 `<strong>一行\n\n二行</strong>`，重新解析无格式节点。修复：按段落分别包裹，做不到返回 null。

### 建议修改

- `formats.ts:98-102` 与其他格式部分重叠：`前*斜体*后` 选「前*斜」加粗得 `**前*斜**体*后`。并入部分重叠节点或在节点边界外包裹。
- `formats.ts:103` 首尾空白：`"word "` 加粗得 `<strong>word </strong>`；`"文字 "` 加公式得 `$文字 $`（永不识别）。包裹前收缩到非空白。
- `formats.ts:103` 选区含反引号：`a`b` 得 `` `a`b` ``。反引号串长度取内容最长连续数 +1，必要时两侧加空格。
- `formats.ts:121` 清除行内代码造出新格式：`` `**x**` `` 清除得 `**x**`。拆 InlineCode/InlineMath 时对 `* _ ~ = $ < [` 加反斜杠。
- `formats.ts:135` `setLink` 地址含空格/括号：写成 `<…>` 或百分号编码。
- `formats.ts:145-146` 缩进列表：`"  - a"` 切 bullet 得 `-   - a`。前缀正则允许 `^(\s*)`。
- `markdown-syntax.ts:53` 删去 `cx.char(pos-1)===92` 判断（`\\$x$` 应为公式；`\$` 由 Escape 解析器消费）。
- `table/model.ts:15,19,54-56` 转义竖线按反斜杠奇偶判断：`splitRow("| a\\\\| b |")` 应为两格；`cellRange` 行末转义竖线返回 null。共用「下一个未转义竖线」扫描。
- `table/model.ts:35` 多出的格在序列化时被删：保留多出的格。
- `table/model.ts:56-59` CRLF 与制表符：注明只接受 LF，空白判断改 `/\s/`。
- `table/model.ts:99` `pastedTable` 核对表头与分隔行列数。
- `table/model.ts:105` `rangeOutput` 误删 `| - | - |` 数据行：只忽略每格满足 `/^:?-{3,}:?$/` 的行。
- `table/model.ts:144-145` `cellClear`：`\*注\*`、代码内字面星号、`$5 和 $6`、`_斜_`、`__粗__`、`~删~` 处理错误。改用 `parseMarkdown` + `clearInline`。
- `table/model.ts:159-166` 后续替换改坏 href：`[x](https://a.b/$c$)`、`?a==b==c`。先占位链接再替换；最后反转义 `\*` 等。
- `renderer-licenses.mjs:106` 输出目录不清空，旧版本目录会被打包。开头 `rm(outDir,{recursive,force})`。
- `renderer-licenses.mjs:56,87,90` 闭包边界：peer 依赖、同名同版本多路径去重、未安装的可选依赖跳过或带包名报错。
- `format-fit.ts:36` `folded` 按收纳顺序返回，菜单应按工具栏顺序：排序或改名。
- `diagram-text.ts:16` 跳过 YAML frontmatter（`---\nconfig…\n---`）。
- 第 2 期风险（实测）：`lineSeparator "\r\n"` 下插入 `"\n"` 不成为换行，多行插入须用 `state.lineBreak`；`formats.ts:209` 对混用换行文档把插入内容换成 CRLF，与方案「混用按 `\n`」不一致。
- WU-82 加 `@lezer/common`、`@codemirror/language` 的单份检查。

### 测试与用例 ID 不符或偏弱

WU-10 只重放了 bold 与 quote；WU-45 缺混用往返；WU-09 缺标题 1/3、单行、task 与列表互切；WU-06 未测 `**==a==**` 原样输入；WU-26 缺空格与多段同格式；WU-27 只测单向（缺 `[]()`、`|`→`\|`、换行→空格，双向留给浏览器层）；WU-40 缺空行折叠；WU-25 「不修改源码」无断言；WU-11 `askCompact` 原样返回为空断言（改为「紧凑即图标」与原型一致，或改代码）；WU-83 只检查源码文本，provenance 需真实 `packaged-resources.test.ts` 证明，台账不得记为通过；缺空选区单测。

### 确认无误

`applyChanges`/`mapPos` 各 assoc 情形；`toSource`/`fromSource` CRLF 与混用往返；`formatSource` CRLF 保持；标签与 Markdown 标记不误配对；`~`/`~~` 与 GFM 一致；`safeHref` 生效、属性引号转义、`style` 只来自对齐枚举；`cellClear`、`fitFormatRow` 必终止；`syncTarget` 除零保护；`tablePlacement` 与原型一致；`TEXT_KINDS` 与方案一致；锁文件闭包 138 包、无 dev 标记、全部已安装，khroma 按许可证文件为 MIT；packaging 测试的 source 与 packagedPath 都存在且 sha 同源。

### 落实

2026-12-12，先补失败单测再改代码；`node --import tsx --test tests/unit/markdown-live-*.test.ts` 42/42 通过，`tsc --noEmit` 对这些文件无报错。

必须修改：

1. 空选区：`toggleInline` 在 `from===to` 时直接写 `open+close`，光标在两者之间，不走 HTML 后备；光标严格位于同格式节点内部时改为取消该格式。单测「review 1 必须 1」。
2. `cellHas` 改为把单元格按 GFM 解析（单格表格 `| md |\n| --- |`，`# x`、`1. x` 仍是行内文本），只有一条节点链覆盖整格时才算（`***x***` 两者都算）；`cellWrap` 开启走 `toggleInline`（同格式多段合并成一段），关闭只去掉整格节点的标记。WU-26 补多段同格式与空格。
3. 许可证文件名正则改为 `/^(licen[cs]e|notice|copying|third[-_]party[-_]notices?)([.-].*)?$/i`，只收普通文件；WU-80 断言 mermaid 含 `THIRD_PARTY_NOTICES`。
4. 跨块选区：按语法树的行内块（段落、ATX/Setext 标题、表格单元格）逐块包裹各自的选中部分，去掉首尾空白和续行的 `>`；已有该格式的块不动，全部都有时整体取消；`formatState` 同规则。选区内没有可放行内格式的文字（只有代码块、空白），或包裹后不解析为该格式且无 HTML 后备（如公式跨行）时返回 null。**签名变化：`toggleInline` 返回 `FormatResult | null`。**

建议修改：

- 部分重叠：包裹点落在其他行内节点内部且不在其内容区时，扩到该节点边界（代码、公式、自动链接、图片等内部不可嵌套，整体包住）；同格式节点照旧合并。包裹后逐段重新解析核对，`**` 不成立时改用 HTML 标签。
- 首尾空白：包裹前收缩到非空白（`"word "` → `**word** `，`$文字$ `）；选区同步为实际包裹的范围。
- 反引号：代码围栏长度取内容最长连续反引号数 +1，内容首尾是反引号时两侧加空格。
- 清除/取消行内代码与公式：内容里的 `` \ ` * _ ~ = $ < [ & `` 加反斜杠（表格单元格内的 `\|` 不动），去掉 CommonMark 会剥掉的一对填充空格；任何格式被去掉后若内容落在行首且以能起块的字符开头（`# > - + * = _ ~ ` < | [`、`1.`），首字符转义。新增导出 `unwrapNodes` 供表格模型复用。
- `setLink`：地址含空白或括号时写成 `<…>`；含 `<`、`>` 或换行时对 `\s ( ) < >` 百分号编码；`linkHref` 去掉 `<…>`。
- 缩进列表：列表前缀与判断都允许行首缩进，切换时保留缩进（`"  - a"` 切 bullet 得 `"  a"`，切 ordered 得 `"  1. a"`）。
- `markdown-syntax.ts` 删去 `cx.char(pos-1)===92` 判断，`\\$x$` 为公式，`\$x$` 仍不是（WU-02）。
- `splitRow`/`cellRange` 共用「未转义竖线」扫描（反斜杠转义下一个字符），行末转义竖线不再当边界。
- 多出的格：`parseTable` 不截断超出表头的格，序列化原样写回（GFM 不显示，但不丢作者文字；第 2 期表格 DOM 需按 `header.length` 渲染）。
- `cellRange` 注明只接受 LF，空白判断改 `/\s/`（制表符、`\r` 都会被去掉）。
- `pastedTable` 要求表头与分隔行格数相同。
- `rangeOutput` 只忽略每格都满足 `/^:?-{3,}:?$/` 的行；注明函数为纯函数。
- `cellClear` 改为同一 GFM 解析 + `clearInline`（`\*注\*`、代码内星号、`$5 和 $6`、`_斜_`、`__粗__`、`~删~` 均按读者所见处理）。
- `cellHtml` 改为按语法树渲染：链接地址只来自 URL 节点，后续规则无法改写；转义字符显示为字符本身；格式标签保留原标签名（`<b>` 仍为 `<b>`）。另外 `serializeTable` 把格内未转义的 `|` 写成 `\|`（WU-27 的 Markdown 方向）。
- 输出目录：开头 `rm(outDir, {recursive, force})`。
- 闭包边界：跟随 `peerDependencies`（可选 peer、可选依赖不在锁文件时跳过，必需 peer 缺失报包名）；同名同版本多路径只列一次，licence file 内容不一致则报错；锁文件有但未安装的可选包跳过，必需包未安装报 `name@version` 与路径。
- `fitFormatRow` 的 `folded` 按工具栏顺序返回（收纳仍按 `FORMAT_OVERFLOW_ORDER`）；`askCompact` 保持「紧凑即图标」，与原型 `main.js:341-343` 一致并加注释。
- `kindName` 跳过开头的 YAML frontmatter；未闭合的 frontmatter 返回「图表」。
- 第 2 期风险：`state.lineBreak` 属于 CodeMirror 接入（第 2 期文件），本期未改；`formatSource` 已改为仅纯 CRLF 源插入 `\r\n`，LF 与混用插入 `\n`，已有换行不变。
- WU-82 加 `@codemirror/language`、`@lezer/common` 单份检查。

测试与用例 ID：

- WU-10：WU-03–WU-09 的 25 个用例逐个在 CRLF 源上重放，核对结果、选区与换行。
- WU-45：补混用换行往返；`formatSource` 插入换行在 LF / CRLF / 混用三种源上的结果。
- WU-09：补标题 1/3/正文、单行（含光标）、待办与两种列表互切及取消、缩进列表。
- WU-06：补 `**==a==**` 原样输入的 `formatState`。
- WU-26：补空格（`* x *`、`" x "`）与多段同格式。
- WU-27：补 `[]()`（含嵌套格式与改写地址的输入）、`|` → `\|`、换行 → 空格；DOM → Markdown 方向仍留给浏览器层 WB-82。
- WU-40：补空行折叠（空行在右侧并入下一块）。
- WU-25：补「不一致时不改源码」断言（`rangeOutput` 返回 null，表格序列化与原文相同）。
- WU-11：`askCompact` 宽面板为 false、紧凑为 true；`folded` 断言换成会乱序的宽度（340）并核对工具栏顺序。
- WU-83：单测改名为「wiring only」并注明不能据此记为通过；真实 provenance 仍需 `tests/packaging/packaged-resources.test.ts`，台账未改。
- 空选区：见必须 1。

## 第 2 期（实时预览、外框、调用点）

日期：2026-12-12。审核人：独立子代理，只读；在 `/tmp/rev630/probe.test.ts` 用同一夹具写探针复现。4 个浏览器文件 50/50 通过、WU-87 通过；旧分支与 HEAD 逐字一致。结论：不通过，必须修改 5 项。

### 必须修改

- M1 `LiveEditorChrome.tsx:158-174`：`focusText` 依赖 `[focusText, monaco]`，Monaco 卸载后 effect 重跑，切回预览时重新选中旧匹配，覆盖视图切换带来的选区。修复：按 `focusText.key` 只执行一次；Monaco 未挂载时挂起到 `onMountEditor`。
- M2 `LiveEditorChrome.tsx:121,136`、`LiveMarkdownView.tsx:112-115`：分屏中「插入图表」切到预览但未插入（只读 Compartment 尚未重配置）。修复：只读重配置之后再插入；WB-09 补分屏。
- M3 `decorations.ts:57-66`：只读时点击任务框视觉翻转但文档不变。修复：`click` 也 `preventDefault` 或只读时 `disabled`。
- M4 `LiveMarkdownView.tsx:45`：CRLF 文档中原生 paste/drop 插入的 `\n` 不成为换行（`@codemirror/view` `doPaste` / drop 用 `state.toText()`）。修复：`transactionFilter` 在 `lineBreak==="\r\n"` 时把插入文本按 `/\r\n|\r|\n/` 重新拆行；WB-43 补 paste/drop。
- M5 已知项「⌘Z 到不了 CodeMirror 历史」比描述严重：`execCommand('undo')` 乱序改文本（`- 一` 末尾输入甲、回车、乙，第 2 次 ⌘Z 删掉甲）并触发 `onChange` 进入自动保存。修复：第 8 期作用域判定与命令目标（过渡做法：`.cm-live` 内 `text.undo/redo` 交给 `historyKeymap`）。

### 建议修改

1. 世界观、文本设定接入实时预览后评论整体消失（第 6 期接入）；reuse-manifest 中 WorldPanel 的 reason「comments target unchanged」与实际不符。
2. `decorations.ts:292-307` 引用内围栏代码只隐藏首行 `>`（违反 §4.13）。
3. `decorations.ts:284-289`、`:180-190` 缩进分隔线留空白行；`   # 标题` 前导空格可见。
4. `decorations.ts:192-201` 段落下一行键入 `- ` 时上一行先变 Setext H2（应在该行只有 `-` 加空白时不按 Setext）。
5. `decorations.ts:334-348` 标题文字开头 Home 跳到上一行末尾。
6. `LiveMarkdownView.tsx:60-64,90-98` IME 组合期间外部值丢失，组合中把拼音作为 `onChange` 发出。修复：组合期间不发 `onChange`，结束时把外部差异映射过组合 changes。
7. 方案 §4.2「流式只读每帧合并一次」未实现（`LiveMarkdownView.tsx:110`）。
8. `decorations.ts:212-214` 首行是空 `>` 的引用整段不渲染（已有内容不应退化）。

### 测试与用例不符

WB-45 未断言外部改写在组合结束后被应用；WB-24 把原生 DOM 撤销也当通过；WB-03 macOS 无界面覆盖式滚动条 `sbw=0`，未真正测到避开滚动条（去掉 `--hide-scrollbars` 或注入固定宽度滚动条后断言 > 0）；WB-15 容差 1.5 行（应 ±1 行）；WB-12 缺分屏 ↔ 预览传递与 `focusText` 后切视图；WB-09 缺分屏插入；WB-26/32 缺只读点击任务框；WB-43 缺 paste/drop。

### 确认无误

旧分支逐字未变（仅改名与包装）；调用点只改 `live`；8 个清单条目 sha256 与文件一致；RB-14b 与 §6.3 一致；三种视图同一 `.cm-editor` 节点、分屏只读不重建、撤销深度保持；`onChange` 只在作者编辑后触发、外部同步不入历史；引用式链接、外链图片、原始 HTML、转义、Setext、拖选冻结正确；`editor.focus`、`view.*`、按钮组显隐正常；台账无 630 条目、无模拟记为真实。

### 落实

2026-12-12，第 8+3 期实施代理按 TDD 修复（先补失败用例再改代码），浏览器结果均为「浏览器模拟」口径。

必须修改：

- M1：`focusText` 按 `key` 只执行一次（`focusDone`），Monaco 挂载/卸载引起的 effect 重跑不再重新选中旧匹配；代码视图中 Monaco 未挂载时等到挂载再执行。新增 WB-12b（focusText 后切分屏、改 Monaco 选区、回预览与代码视图，选区不被旧匹配覆盖）。
- M2：`LiveMarkdownView` 的只读重配置改在 layout effect 中执行（子组件先于外框的 layout effect），分屏切回预览后插入图表成功。WB-09 补分屏插入。
- M3：任务框 `click` 一律 `preventDefault`，勾选状态只随源码重建；WB-32 补只读点击（框与源码都不变、无 onChange），WB-26 补可编辑点击后框跟随源码。
- M4：`transactionFilter`（`crlfInsert`）：CRLF 文档中插入文本若一「行」内仍含 `\n`/`\r`，按 `/\r\n|\r|\n/` 重新拆行，选区按新变更映射。WB-43 补原生 paste 与 drop（合成 ClipboardEvent / DragEvent，CodeMirror 自身处理），结果为真实 CRLF 行。
- M5：第 8 期作用域两步判断（可编辑 `.cm-content` → `markdown`），⌘Z/⇧⌘Z 进入 CodeMirror keymap（经 `live/history.ts`，可被 `setLiveUndoOverride` 接管），菜单经实时预览命令目标。新增用例「review 2 M5」：`- 一` 末尾键入甲、回车、乙后两次 ⌘Z，每次结果等于 CodeMirror 自身 `undo` 对当前状态的结果，每次恰好一次 onChange。

建议修改：

1. 评论（第 6 期）未接入；`docs/reuse-manifest.json` 中 WorldPanel 的 reason 改为「保存不变；评论目标属性照传，但实时预览在 docs/630 第 6 期前不显示评论」。
2. 引用内的代码块（围栏与缩进）每行的 `>` 都隐藏（`hideQuoteMarks`，已被块级隐藏的围栏行除外）；围栏识别允许行首 `>`。用例「review 2 S2/S3/S8」。
3. ATX 标题前 1–3 个缩进空格随 `#` 一起隐藏；缩进分隔线连同缩进替换为分隔线控件，不留只有空格的行。同上用例。
4. 段落下一行只有 `-`（可带空白）时不按 Setext 二级标题渲染（列表项正在输入）；两个以上 `-` 仍是 Setext。用例「review 2 S4」。
5. 标题/引用/列表行文字开头按 Home 停在文字开头（不再越过隐藏前缀跳到上一行）；Shift+Home 同理扩展；折行的后续视觉行保持 CodeMirror 原行为。用例「review 2 S5」；WB-23 仍通过。
6. IME：组合期间不发 `onChange`；组合中到达的外部值在 `compositionend` 后按组合变更映射（`ChangeSet.map`）合并应用，再发一次合并后的值。WB-45 补断言「外部改写」在组合结束后已应用且与组合文字并存。
7. 只读视图的外部值同步：同一帧内第一次立即应用，其余合并到下一帧应用一次最新值（WB-273b/c 仍通过）。
8. 首行是空 `>` 的引用：只要引用内任一 `>` 后有空格即渲染整段；只有孤立 `>` 时仍是文字（v5 规则）。用例「review 2 S2/S3/S8」。

测试与用例不符：

- WB-45：补组合结束后外部改写已应用的断言（见建议 6）。
- WB-24：去掉「原生 DOM 撤销 / 历史命令」后备，只认按键路径（`undoDepth` 减少）。
- WB-03：该文件浏览器保留滚动条（夹具 `useBrowser({ scrollbars: true })`）并注入 12 px 滚动条，测得宽度 12 px，断言 > 0 且按钮组避开。
- WB-15：居中容差改为 ±1 行。
- WB-12：去掉历史命令后备，⌘Z 必须经按键到达；新增 WB-12b（分屏 ↔ 预览传递与 focusText 后切视图）。
- WB-09：补分屏插入（见 M2）。
- WB-26 / WB-32：补任务框点击（见 M3）。
- WB-43：补 paste / drop（见 M4）。

以上断言改动登记于用例文档 §6.3。

## 第 8+3 期（桌面命令、Esc、剪贴板 IPC、表格）

日期：2026-12-12。只读审核，没有改动任何文件。复现探针放在 `/tmp/rev630b/probe*.test.ts`，用同一夹具运行。

审核时的文件修改时间：command-scope.ts、live-escape.ts 03:32；history.ts 03:36；keymap.ts 03:57；live-commands.ts、widget.ts 04:06；use-editor-commands.ts 03:44；decorations.ts 05:20；LiveMarkdownView.tsx、LiveEditorChrome.tsx 05:27（其他代理在审核期间改动过；第 8 期相关的部分与先前读到的一致，下文行号按 05:27 版本）。

**结论：不通过，2 项必须修改。** 三条路径（快捷键、菜单、右键）结果一致，作用域判断和 Esc 层栈正确，剪贴板 IPC 的检查齐全。必须修改的两项都在表格控件：格内键入会改写原有源码，只读视图里的表格无法选中和复制。

---

### 必须修改

**M1　格内键入会把整格源码按 DOM 重写，转义、代码、链接、实体丢失或变义**

- 位置：`table/widget.ts:63-73`（`domMarkdown`）与 `:525-531`（`commitCell`）。`domMarkdown` 不是 `table/model.ts:235-251`（`nodeHtml`）的逆运算。
- 复现：在下列单元格里任意键入一个字，该格源码被改写。

  | 原源码 | 键入后 | 后果 |
  |---|---|---|
  | `\*注\*` | `*注*甲` | 变成斜体（probe P1） |
  | ``` ``a`b`` ``` | `` `a`b` `` | 代码被拆开 |
  | ``` `` `a` `` ``` | ``` ``a`` ``` | 反引号丢失 |
  | `[x](<a b>)`、`[x](./a.md)`、`[x](mailto:…)` | `x` | 链接整个消失；第 1 期 `setLink` 自己写出的 `<…>` 地址也会这样 |
  | `&lt;u&gt;x&lt;/u&gt;` | `<u>x</u>` | 变成真下划线 |

  往返探针（probe4）有 6 种输入不一致（`<b>` 改写为 `**`、自动链接改写为 `[…](…)` 两种只是写法变化，未计入）。键入 `2*3*4` 也会在重建后显示斜体（probe P3）。格内复制（`cellSelection`，`:614`）同样经过 `domMarkdown`，复制 `\*注\*` 得到的是 `*注*`。
- 修复：
  - 只把被编辑的文本段映射回该格源码，在源码的文本区间内做差异替换，不要从 DOM 整格重写；
  - 或者让 `domMarkdown` 成为 `cellHtml` 的逆运算：文本节点中的 `` \ * _ ~ = $ < [ ] ` & `` 加反斜杠；代码的围栏长度按内容取；不安全链接、`<…>` 地址和实体在渲染时把原源码存到 `data-md`，回写时原样输出。
  - 补浏览器用例：上表每种输入，在格内键入后源码只多出键入的字。WU-27 承诺「DOM → Markdown 方向留给 WB-82」，目前 WB-82 只测了纯中文格，这一方向没有覆盖。

**M2　只读实时预览（分屏右侧、StoryWorkflowPanel ×3）中表格文字无法选中，⌘C 与右键都无效**

- 位置：`widget.ts:153`（`ignoreEvent` 恒为 true）、`:183`（只读时直接返回，不注册 API）；`live-commands.ts:152`（`ownsText` 排除控件内目标）、`:237`（`tableIn` 在只读时为 null）。
- 复现：probe3，`readOnly: true`，在表头格内从左拖到右。结果：
  - `getSelection()` 为空，CodeMirror 选区为 `[0,0]`；
  - ⌘C 后剪贴板仍是旧内容，`clipboardWrites` 为空；
  - 右键没有发出菜单请求。

  原来的 MarkdownPreview 中表格文字可以复制，所以这是退化，也不符合 §4.9 能力表的「只读：有选中文字可复制」。
- 修复：只读表格让 CodeMirror 处理鼠标事件（`ignoreEvent` 在只读时返回 false），拖选覆盖整个表格块，复制得到表格源码；或者为只读表格注册适配器，把 DOM 选区经 `cellRange` 映射为源码。WB-129 补「只读表格内选区复制」。

---

### 建议修改

1. **⌘F 在单元格内也会切到代码视图**（`LiveEditorChrome.tsx:250-260`）。监听器挂在 contentDOM 上，不看目标。复现 probe P6：格内按 ⌘F，视图变为 `edit`。§4.9 规定格内（`input` 作用域）`md.*` 不生效。修复：只在 `commandScope(event.target)==="markdown"` 时处理。
2. **只读视图中快捷键与菜单不一致**：`:252` 只读时 ⌘F 直接返回，但 `live-commands.ts:179` 的 `md.find` 在只读时也可用。结果是创作简报、分屏右侧按 ⌘F 无反应，菜单「查找」却切到代码视图（分屏时聚焦 Monaco 查找）。二者取一致，§4.9 没有只读例外。
3. **`crlfInsert` 重建事务时只保留 userEvent 和 addToHistory**（`LiveMarkdownView.tsx:70-80`）。
   - 丢失 `externalSync`：CRLF 文档的外部值含孤立 `\r` 时，同步会被当作作者编辑，触发 `onChange` 和自动保存，并把 `\r` 改成换行。
   - 选区按起始状态映射：原生拖放后选区不再是被拖入的文字。
   - 修复：原样带上 `externalSync`；`tr.selection` 存在时改为映射原事务的选区。
4. **撤销后的焦点**（`widget.ts:664-671`、`:691`）：
   - 撤销「下方插入行」后焦点落到表头首格，因为目标行已不存在（probe P7 得 `[-1,0]`）。应把行列钳到最近的现存格。
   - 格内撤销后光标总在格末（probe P9）。可以记录格内偏移并恢复。
5. **非表格文字粘贴到单元格不是独立的撤销步骤**（`widget.ts:476-482`）。`execCommand("insertText")` 触发的提交 userEvent 是 `input.type`，会与 500 ms 内的键入合并成一步。§4.7 把粘贴列为结构修改，应单独成一步（改用 `input.paste`）。
6. **格内部分选中带格式的文字时，复制丢格式**（`:614-621`）。复现 probe P8：只选 `**粗**` 里的「粗」并剪切，剪贴板为「粗」。可以向上补齐包裹该片段的格式元素。
7. **编辑器宽度变化时卡片不重新收纳**：`fit()` 只在进入表格和切换框选时运行。在 `view.dom` 上加 ResizeObserver（rAF 节流），并在 cleanup 中断开。
8. **`selectionAi.escape` 尚未调用 `liveSelectionAiEscapeAllowed`**（该函数在 `live-escape.ts:59`，目前没有任何调用方）。§4.9「二者运行时互斥」这一半未接线；第 7 期接入实时预览时必须补上，否则两条命令同时可用会被判为 blocked，Esc 无效。
9. **第 2 期建议 1 只落实了 WorldPanel**：`reuse-manifest.json` 中 SettingContentEditor（文本设定，同样带 commentsTarget）的 reason 仍只写「saving unchanged」，应补上「评论在第 6 期前不显示」。

---

### 测试与用例不符

- **WB-252**：测的是替身 `ai.stop`（`accepts:()=>true`，条件是手写的），不是 ChatPanel 的真实注册。WU-67 只用正则核对源码文本。真实 ChatPanel 的 Esc 让位没有浏览器证据，台账不能据此记为通过。
- **WU-66**：标题写「liveEditor.escape 与 selectionAi.escape 至多一个可用」，实际只测了 `live-escape` 的辅助函数。`selectionAi.escape` 的真实 `enabled` 没有调用它（见建议 8），所以该断言对 `selectionAi.escape` 一侧没有意义。
- **WB-251**：标题写「input.cancel 未执行」，但没有对应断言，也没有 `input.cancel` 替身。
- **WB-256**：断言 `.cm-md-table-bar[data-text-card]` 数量为 0，这个属性在代码中不存在（第 7 期才有），断言恒真。
- **WB-250**：说明写「栈空时 simplifySelection 运行」，但没有断言选区被收成光标。
- **WB-90、WB-129**：没有覆盖只读表格的选区与复制（M2）。
- **WB-82、WU-27**：没有覆盖转义、代码、链接格的键入往返（M1）。
- **WU-84**：主进程测试用的是假 `ClipboardItem`（`.items` 字段），Electron 44 真实的 `clipboard.write([ClipboardItem])` 没有执行过，只能记为单元/接线证据，WE 未执行项需如实列出。目前台账没有 630 条目，符合 AGENTS.md。

---

### 确认无误

- **作用域**（`command-scope.ts:13-19`）：
  - 两步判断与 §4.9 一致；
  - 单元格和控件内输入框判为 `input`，控件按钮判为 `preview`，只读判为 `preview`；
  - Monaco 的 `.inputarea` 和编辑器外的 `.cm-content` 走原规则，不受影响。
- **单一归属**：
  - 正文目标拒绝 `[data-live-widget]`；表格目标只接受本视图的表格；Esc 目标按编辑器根节点过滤；
  - `input-commands` 不接受 contenteditable，实时预览分支不安装 `installPreviewTextCommands`；
  - 两个编辑器同页（ForeshadowPanel）也只会有一个目标接受。没有发现同一目标被两处接受的情况。
- **三条路径一致**（实测）：
  - 框选复制：快捷键、菜单、右键三次写入的 text 与 html 相同，框选保留（R2）；
  - CRLF 列表项中粘贴表格单独成块、CRLF 保持，菜单撤销一次恢复（R3）；
  - 格内 ⌘B 与菜单 `md.bold` 都不生效（R4）；
  - 分屏右侧 ⌘A 加 ⌘C 得到源码（R5）；
  - 框选清空后菜单撤销逐步恢复（R6）。
- **剪贴板内容**：正文复制的是源码（WB-126），CRLF 文档粘贴得到真实换行（`lines()`、`crlfInsert`）。
- **Esc**：
  - 层栈顺序与 §4.9 一致；`ai.stop` 让位；注册表上下文正确；RU-03 与 SAU-12 的冲突集合不变；
  - `verify-command-catalogs` 通过；
  - `storyNavigationEscapeTarget` 只认 composer 和 none，单元格（input）与卡片按钮（preview）不会被它抢；
  - PlanningWorkspace 唯一的实时预览编辑器在叙事卡（projection 模式）里，不在 `data-command-scope="worldline"` 内，与 `worldline.escape` 不冲突。
- **剪贴板 IPC**（`main/index.ts:758-764`）：`trusted`、窗口聚焦、`z.strictObject` 校验 text 与 html 各 ≤ 1 MiB；preload 只加一项；Electron 44 的 d.ts 有 `clipboard.write(ClipboardItem[])`。
- **资源释放**：表格的 document 监听、滚动监听、层登记都在 `destroy` 中移除（CodeMirror 6.44 的 `WidgetTile.destroy` 会调用 `widget.destroy(dom)`）；`updateDOM` 复用 DOM 不会重复登记；外框的注销函数、ResizeObserver、rAF 都有清理。
- **撤销粒度**：`input.table` 不在 CodeMirror 的可合并事件（`input.type`、`delete`）内，每次结构修改单独一步（WB-88）。
- **格内 IME**：组合结束时提交一次，外框合并后只发一次 `onChange`（WB-82、WB-256 实跑）。
- **表格边界**：
  - 短行做行列互换不会写出 `undefined`（P5）；
  - 空格整体加粗时不被包裹（P4）；
  - 键入 `\|` 往返正确（P2）；
  - 代码内的 `\|` 正确（P10）；
  - CRLF 文档插行与撤销正确（P7）。
- **第 2 期落实**：M1–M5 与 S2–S8 在代码中都核实存在，且有对应用例；S1 只落实了一半（见建议 9）。
- **运行结果**：

  | 测试文件 | 结果 |
  |---|---|
  | `tests/unit/markdown-live-commands.test.ts` | 10/10 |
  | `tests/unit/clipboard-ipc.test.ts` | 5/5 |
  | `tests/unit/revise-current-version.test.ts` | 10/10 |
  | `tests/unit/composer-shortcuts.test.ts` | 5/5 |
  | `tests/unit/composer-command-review.test.ts` | 11/11 |
  | `tests/unit/markdown-live-table.test.ts` | 8/8 |
  | `tests/browser/markdown-live-clipboard.test.ts` | 18/18 |
  | `tests/browser/markdown-live-table.test.ts` | 28/28 |
  | `tests/browser/markdown-live-keys.test.ts` | 9/9 |
  | `tests/browser/markdown-live-webkit.test.ts` | 1/1 |

  chrome、typing、fidelity、panels 四个浏览器文件只读未跑。浏览器结果都是模拟环境证据。

### 落实

2026-12-12，第 8+3 期实施代理按 TDD 修复（先补失败用例再改代码），浏览器结果均为「浏览器模拟」口径。

必须修改：

- M1：单元格保留源码映射（`table/model.ts` 新增 `cellMap`、`cellTyped`、`cellSlice`，`domMarkdown` 删除）。渲染时记录每个 DOM 文本节点对应的源码区间：转义和实体各算一个整体，代码、公式、链接和格式另记内容区间与标记。键入、输入法提交、粘贴和删除只把改动的字符替换进该格的源码区间，表格其余源码不动，不再按 DOM 整格重写。删光某个格式里的文字时，标记一起删掉。格内键入反引号时，按内容重排代码围栏。键入的 `` \ * _ ~ = $ < [ ] ` & `` 只在会改变渲染时才加反斜杠，`|` 一律转义。DOM 与新源码对不上时，按源码重绘该格并保持光标位置。格内复制经 `cellSlice` 取源码。用例：WU-27b、WU-27c（单元）；WB-82b（浏览器模拟：14 种格内容逐格键入两字，源码只多这两字且 DOM 不重建，退格两次恢复原文；键入 `2*3*4` 不成斜体；全选后退格，格为空，不留 `****`）；WB-126b（格内复制 `\*注\*` 得到原样源码）。
- M2：只读视图和分屏右侧的表格可以选中并复制。只读单元格不再带 `contenteditable="false"`，表格外框开启文字选取（行内 `--desktop-text-selection: text`）并可获得焦点（`tabindex=-1`）。点击后焦点落在外框上，CodeMirror 不再把原生选区改回自己的选区。只读表格注册只读 `TableTextApi`：单格内的选区经 `cellSlice` 取源码；跨格时取首格尾段、两端之间的表格源码和末格首段。`live-commands.ts`：只读视图中选区在表格内时，由表格目标接受（正文目标让出）；复制和全选在只读时可用；右键为 `preview`，能力为引用、复制、全选。用例：WB-129b（浏览器模拟，只读视图与分屏右侧各跑一次，覆盖拖选、⌘C、菜单复制、右键复制）。WB-90 断言不变，仍通过。

建议修改：

1. 查找键只在 `commandScope(目标)` 为 `markdown`（可编辑）或 `preview`（只读视图）时处理，单元格和卡片按钮上按 ⌘F 不再切到代码视图。用例：WB-255b 第一段。
2. 只读视图中 ⌘F 与菜单「查找」一致，都切到代码视图并打开 Monaco 查找（§4.9 没有只读例外）。用例：WB-255b 第二、三段；WB-255 仍通过。
3. `crlfInsert` 改为在原事务之后追加一个顺序修正（`[tr, { changes, sequential: true }]`），原事务的注解（`externalSync`、userEvent、历史）、效果和选区都保留，选区随修正映射。用例：WB-43 补「拖放后选区仍是拖入的文字」和「含孤立 `\r` 的外部值同步不触发 onChange」。说明：修复前先失败的是选区断言，外部值断言排在它之后，修复前没有单独跑出失败（审核时的复现见原审核）；修复后两条都通过。
4. 撤销后的焦点：目标格已不存在时，钳到最近的现存格。格内撤销或重做时，先记下该格的文字和光标，重建后把光标放到文字变化处，没有变化时回到原位。用例：WB-88b。
5. 格内粘贴普通文字的提交改为 `input.paste` 并带 `isolateHistory("full")`，单独成一步撤销，不与前后键入合并。用例：WB-124b。
6. 格内部分选中带格式的文字时，复制和剪切带上包住该片段的格式标记（`cellSlice`），落在标记上的边界移到标记外。用例：WU-27c；WB-126b（剪切 `**粗体**` 中的「粗」得到 `**粗**`，格内剩 `**体**`）。
7. 在 `view.dom` 上加 ResizeObserver（rAF 节流），卡片显示时重新收纳，`destroy` 中断开。用例：WB-89b。
8. 未做：`selectionAi.escape` 调用 `liveSelectionAiEscapeAllowed` 属第 7 期（框选 AI 接入实时预览），第 7 期尚未实施。
9. `docs/reuse-manifest.json` 中 SettingContentEditor 的 reason 补上：评论目标属性照传，评论只经第 6 期的评论视图（`live/comments.ts`、`LiveComments`）显示。WorldPanel 的 reason 仍写「第 6 期前不显示评论」；第 6 期评论视图现已接入，这句已过时，但不在本次范围内，没有改。

测试与用例不符：

- WB-252：ChatPanel 无法合理地挂进本夹具，保留替身用例。标题加「（替身）」，并在用例文档 §6.3 注明只算替身证据，台账不能据此把 ChatPanel 的 Esc 让位记为通过。
- WU-66：标题改为只测 `live-escape` 的辅助函数，`selectionAi.escape` 一侧留待第 7 期。
- WB-251：在 DesktopCommandController 真实的 `installInputCommands` 注册上装探针，断言单元格、框选、⋯ 菜单和卡片按钮上的 Esc 都不执行 `input.cancel`；对照：真实输入框中 Esc 执行一次。
- WB-256：删去恒真的 `[data-text-card]` 断言，第 7 期再补。
- WB-250：补断言「栈空时选区收成光标」。
- WB-90、WB-129：新增 WB-129b（见 M2）。
- WB-82、WU-27：新增 WB-82b、WU-27b、WU-27c（见 M1）。
- WU-84：用例文档 §6.3 注明只算单元与接线证据，Electron 真实的 `clipboard.write` 没有执行过，对应 WE 项须列入台账 `notExecuted`。

另：`chapter-reader.test.ts`、`selection-ai.test.ts` 的打包选项 `loader` 补 `.woff`、`.woff2`。第 4 期 `math.ts` 引入 KaTeX CSS 后，这两个文件在打包阶段整体失败。

以上断言改动登记于用例文档 §6.3。

结果（Node v24.18.0，每个文件单独运行）：

| 文件 | 结果 |
| --- | --- |
| `tests/browser/markdown-live-table.test.ts` | 32/32（浏览器模拟） |
| `tests/browser/markdown-live-clipboard.test.ts` | 20/20（浏览器模拟） |
| `tests/browser/markdown-live-keys.test.ts` | 10/10（浏览器模拟） |
| `tests/browser/markdown-live-fidelity.test.ts` | 8/8（浏览器模拟） |
| `tests/browser/markdown-live-chrome.test.ts` | 18/18（浏览器模拟） |
| `tests/browser/markdown-live-typing.test.ts` | 17/17（浏览器模拟） |
| `tests/browser/markdown-live-panels.test.ts` | 13/13（浏览器模拟） |
| `tests/browser/markdown-live-comments.test.ts` | 13/13（浏览器模拟） |
| `tests/browser/markdown-live-diagram.test.ts` | 16/16（浏览器模拟） |
| `tests/browser/markdown-live-split.test.ts` | 6 通过、2 个第 7 期 todo（浏览器模拟） |
| `tests/browser/markdown-live-webkit.test.ts` | 1/1（引擎差异参考） |
| `tests/browser/chapter-reader.test.ts` | 44/44（浏览器模拟） |
| `tests/browser/selection-ai.test.ts` | 30/30（浏览器模拟） |
| `tests/browser/text-selection.test.ts`、`text-selection-cards.test.ts` | 8/8、70/70（浏览器模拟） |
| `tests/unit/markdown-live-*.test.ts`（6 个文件） | 10、21、1、8、6、10，全部通过 |
| `tests/unit/clipboard-ipc.test.ts` | 5/5 |
| `npx tsc --noEmit` | 只有已知的 `src/lib/sop/runner.ts` 错误 |

`selection-ai.test.ts` 的 SA-79b 在第一轮全量中超时一次，单独重跑和第二轮全量都通过。`tests/browser/about-text-selection.test.ts`（TS-ABOUT，关于窗口模板）两轮都失败；本次没有改动它涉及的文件（`desktop/main/project-about.ts`、`src/app/desktop.css`），与本期无关，未处理。

## 第 4–6 期（图表与公式、分屏同步、实时预览评论）

审核时各文件的 mtime（2026-12-12，14:57 复核未变）：`diagram.ts` 05:24:54、`diagram-text.ts` 01:40:06、`math.ts` 05:19:44、`decorations.ts` 05:20:07、`live.css` 05:20:28、`split-sync.ts` 05:26:47、`comments.ts` 05:35:02、`LiveComments.tsx` 05:36:41、`LiveMarkdownView.tsx` 05:39:59、`LiveEditorChrome.tsx` 05:37:09、`MarkdownEditor.tsx` 05:37:31、`use-editor-comments.tsx` 05:36:02、`selection-comment-bridge.ts` 05:30:13、`useSelectionAiLayer.tsx` 05:30:32、`markdown-live-fixture.ts` 05:24:32、`markdown-live-diagram/split/comments.test.ts` 05:27:02 / 05:29:30 / 05:38:48、`markdown-live-packaging.test.ts` 05:20:59、`static-ui.ts` 05:20:39。

### 结论

第 4 期、第 5 期没有阻断问题。实现者报告的三项偏离都成立，且符合方案：更严的净化、只读视图静止 400 ms 后才绘制、`suppressErrorRendering: true`。Mermaid 与 KaTeX 都是懒加载，探针中没有出现任何对外请求。

第 6 期有 3 处必须修改：
1. 锚点落在表格、公式、图表等控件内时，既不高亮，也没有展开/收起图标。已收起的线程因此无法展开，旧预览没有这个问题。
2. 只读视图在一帧内收到两次新值后，锚点会错位。
3. CRLF 文档中，段落评论钮发出的请求与旧预览不一致。

三处都有探针复现。

### 必须修改

1. **表格、公式、图表内的评论锚点不可见，收起的线程无法展开（与旧预览相比是退化）**
   - 位置：`comments.ts:101-105` 把 `mark` 和展开图标放在原文区间 `r.from..r.to` 上。但这个区间被块控件或行内控件整体替换掉了：表格在 `decorations.ts:329`，图表在 `decorations.ts:342`，行内公式在 `decorations.ts:274-278`。所以 `mark` 和图标都不会画出来。
   - 复现（`/tmp/rev630c/probe.test.ts` P3、P8、P7）：
     - 表格内，状态为 OPEN 的线程得到 `{"n":0,"toggles":0,"bubble":true}`；状态为 AGREED（默认收起）的线程得到 `{"n":0,"toggles":0,"bubble":false}`。
     - 公式 `$x^2$` 上的线程得到 `{"n":0,"toggles":0}`。
     - 同一份表格文档在旧预览（`live:false`）中得到 `{"marks":["乙"],"toggles":1,"inTable":true}`。
     - 作为对照，紧挨隐藏 `**` 的锚点正常：`{"n":1,"toggles":1}`。
   - 修改：
     - 当锚点区间落在被替换的范围内时，把展开图标放到覆盖它的节点之外：行内公式放在 `InlineMath.to`；表格和图表放在块尾，可以单独放一个行级或块级图标，也可以在控件根上标记 `data-thread-id` 并让它可点击。
     - 最好再把锚点区间传给 `TableWidget`，在单元格内高亮。
     - WB-200 补上表格、公式两种锚点。

2. **只读视图在同一帧内收到两次新值，锚点会错位，并且一直错到下一次值变化**
   - 位置：
     - `LiveMarkdownView.tsx:166-173`：只读时同一帧内的第二个值推迟到下一帧才写入文档。
     - `LiveComments.tsx:51,54-58`：却按最新的 `source` 换算偏移，并立即派发到还没更新的文档上。
     - `comments.ts:123-125`：下一帧写入文档时，又把这些已经是新坐标的区间按变更映射了一次，偏移被叠加了两次。
   - 这条路径会实际触发：分屏右侧总是只读（`LiveEditorChrome.tsx:299` 中的 `readOnly || mode === "split"`），带 `readOnly` 属性的世界观、文本设定也是。
   - 复现（P4，只读 harness，锚点「戊己庚辛」）：
     - 之前：`{"text":"戊己庚辛"}`。
     - 在同一次 evaluate 中连续调用 `f.setValue("前"+BODY)` 和 `f.setValue("前言"+BODY)` 后：`{"text":"己庚辛文"}`，此时文档已经是「前言# 标题」。
     - 再来一次单独的值变化后才恢复成「戊己庚辛」。
     - 分屏中在同一任务里连续两次 `monacoType`（P5）没有复现，因为 React 把两次更新合并成了一次渲染。只有两次渲染落在同一帧内时才会出现，例如快速连按或流式写入。
   - 修改：LiveComments 只在 `view.state.sliceDoc() === source` 时派发锚点。不相等时等外部同步事务落地，由 updateListener 再派发一次。或者改为按视图当前文本换算偏移。补一个用例：只读视图一帧内收到两次新值，锚点仍然正确。

3. **CRLF 文档的段落评论请求与旧预览不同**（任务要求「与经典分支完全一致」）
   - 位置：
     - `LiveComments.tsx:152-154` 去掉了末行的 `\r`。
     - 旧预览 `CommentablePreview.tsx:515` 用的是 `block.start + block.text.length`，包含这个 `\r`。
   - 复现（`/tmp/rev630c/crlf-block.ts`，文本设定样例）：旧预览为 `{"start":10,"end":21,"quote":"第二段戊己庚辛文字。\r"}`，实时预览为 `{"start":10,"end":20,"quote":"第二段戊己庚辛文字。"}`。请求体里的 `endOffset` 和 `quote` 都不同，`anchorHash` 相同。
   - 修改：照旧预览改成 `block.start + block.text.length`。如果认为去掉 `\r` 更合理，就需要在方案和用例里登记为偏离并取得认可，因为旧分支不能改。WB-203 补 CRLF 用例，并与旧预览的结果比对。

### 建议修改

1. **400 ms 静止延迟用到了所有只读视图，方案原本只针对流式只读**
   - 位置：`diagram.ts:207-210`（`quiet` 等于 `readOnly`）；方案 §4.2 第 24 行写的是「流式只读」。
   - 影响：分屏右侧和只读编辑器里第一次出现、还没缓存的图表，会先显示源码 400 ms 再变成图形，高度跳一次。分屏同步会重新对齐（`LiveEditorChrome.tsx:212`）。
   - 判断：行为可以接受，不违背「分屏右侧渲染图形」。建议在方案和用例里登记这项偏离；或者增加一个 `streaming` 标志，只让流式视图延迟。

2. **过期的渲染任务仍会执行**
   - 位置：`renderDiagram` 的串行队列（`diagram.ts:126-141`）不会跳过已被取代的源码。可编辑的实时预览每次键入都会调用 `paint`，进而调用 `renderDiagram`（`:213`）。
   - 影响：编辑大图时每个字符都会完整跑一次 Mermaid 渲染，结果只是被令牌丢弃。
   - 建议：出队时如果已没有画布在等这个源码，就跳过；或者对编辑态预览做约 100 ms 的防抖。

3. **Mermaid 加载失败后永久失败，且提示文字有误导**
   - 位置：`diagram.ts:23-25` 缓存了被拒绝的 Promise；`:134-137` 把加载失败当作「图表语法有误：…」并按源码缓存下来。
   - 建议：失败时清空 `mermaidPromise`；加载失败不进缓存，并换一条单独的提示。

4. **「编辑××」按钮无法获得键盘焦点，`:focus-visible` 规则不起作用**
   - 位置：`live.css:174,177`，按钮平时是 `display:none`。
   - 证据：P2 中调用 `focus()` 后得到 `{"display":"none","focused":false}`。
   - 键盘用户仍然可以用方向键进入代码块打开源码（`decorations.ts:341` 的选区相交判断），所以影响不大。建议删掉这条规则，或者改用 `opacity` / `visibility` 隐藏。

5. **四个及以上反引号的围栏没有被识别为闭合**
   - 位置：`decorations.ts:339` 的正则。`node -e` 验证 `/^\s*(```|~~~)\s*$/.test("````")` 为 `false`。
   - 影响：图表正文会带上结尾的 ```` ```` ````，导致 Mermaid 解析报错。属于边缘情况。

6. **方案 §4.5 的文字与实现不一致**
   - 位置：方案 `docs/630-markdown-wysiwyg-plan.md:128` 写段落评论钮「在段落右侧显示」。实现和旧预览都是在左侧留白内 10 px 处，并且方案同一句话又写了「与旧预览同位置规则」。建议改正方案文字。

7. **实时预览的评论桥还没有接上框选 AI 层**
   - 位置：`MarkdownEditor.tsx:163` 中，实时分支的 `bridge` 只有 `openers`，没有 `onComposerChange`，框选 AI 层因此不知道实时预览的 Composer 已打开。
   - 这项属于第 7 期，记在这里以免遗漏。

### 测试与用例不符

- **WB-172**：用例要求「400 ms 后才渲染」，断言却只要求 `>= 250` ms（`markdown-live-diagram.test.ts:208`）。
- **WB-174**：只能证明加载计数为 0 或 1。夹具不分块，看不到真实的懒加载分块，这部分仍待 WE-07 验证。
- **WB-176**：没有覆盖 `style` / `classDef` 中的 `url()`，也没有覆盖 `%%{init}%%` 中的 `themeVariables` 注入。我用 P1 补测了，结论见下文，建议并入用例。
- **WB-200**：没有表格、公式、图表内的锚点，所以漏掉了必须修改 1。
- **WB-203**：只测了 LF，只和 `BODY.slice` 比对（`markdown-live-comments.test.ts:222`），没有和旧预览比对，所以漏掉了必须修改 3。
- **WB-206 / WB-208**：没有覆盖只读视图连续收到新值，所以漏掉了必须修改 2。
- **WB-207**：用例要求伏笔、叙事规划、样文三处，测试只覆盖了 harness 和伏笔面板。
- **WB-167**：起始文档里已经有图表，没有撤销「插入」这一步。WB-160 插入后也没有撤销。用例写的是「逐步撤销插入与修改」。
- **WB-33**：光标位置断言只要求 `head` 在 3 到 8 之间，偏宽。
- **WU-86**：用假文件只验证了 MIME 表，不能证明构建产物里有 KaTeX 字体，也不能证明会去请求它们。这部分属于 WE-07。
- **WB-188 和 WB-189（替换部分）**：都是 `test.todo`（第 7 期），台账不能把它们记为通过。

### 确认无误

- **净化偏离合理**：
  - `diagram.ts:101` 自定义了 `dompurifyConfig`。
  - `:103` 的 `secure` 列表补了 `dompurifyConfig`、`themeCSS`、`htmlLabels`，指令无法放宽这些设置。Mermaid 默认已保护 `securityLevel` 等（`chunk-QDWOWVBQ.mjs:5394`）。
  - `:153-169` 用 `<template>` 对生成的 SVG 再剥一遍。
  - P1 探针结果：`style A fill:url(...)` 被 Mermaid 判为「图表源码第 3 行有语法错误」；标签内 `<span style=url()>` 的样式被剥掉；`%%{init}%%` 中 `primaryColor:"url(evil.png)"` 没有产生请求；全部请求为 `[]`；最终 DOM 中没有任何带 `url(` 的 style 属性或 style 标签。
  - 在 Electron 中，去掉 `click … href` 能避免点击图表导航整个应用窗口，这是合理的；标签内联样式失效也符合 v17「去掉 Mermaid 默认样式」的设计。
  - 打包版还有 CSP 兜底（`static-ui.ts:15`，`img-src` 不允许外部来源）。
- **`suppressErrorRendering: true` 合理**：它在 `secure` 列表里，指令改不了；再加上 `removeLeftovers`（`diagram.ts:113-117`），WB-177 通过。
- **懒加载与离线**：
  - `diagram.ts:16` 与 `math.ts:14` 只做类型导入，实际加载在 `diagram.ts:24`、`math.ts:22` 动态 `import()`；`decorations.ts` 不直接引用 mermaid 或 katex。
  - KaTeX 的 CSS 在 `math.ts:11` 静态引入，字体只有用到时才会请求。
  - `static-ui.ts:14` 新增 `woff: 'font/woff'`，WU-86 通过。
- **分屏同步**：
  - CRLF 文档两侧行数相等（WB-184 断言）。
  - 回环抑制靠实例级的 setter 计数验证，证据可信（`markdown-live-split.test.ts:143-146`）。
  - 混合行尾时，`docText` 把单独的 `\r` 也换成 `\n`（`LiveMarkdownView.tsx:60`），与 Monaco 的分行方式一致。
- **评论请求与旧分支一致**：
  - 请求体字段集合与 `use-text-comments.ts:91-99` 一致，WB-201 断言了字段集合与取值。
  - `use-editor-comments.tsx:20-33` 与旧分支 `MarkdownEditor.tsx:318-344` 的气泡绑定逐项相同。
  - 旧分支只是改名为 `ClassicEditorChrome`：`git diff --numstat` 为 +32/−1，函数体未改。
  - `CommentablePreview.tsx` 不在 `git status` 的修改列表里。
- **Portal 生命周期**：
  - 容器按 key 缓存，控件按 key 比较相等（`comments.ts:64-72`），WB-204 证明 Composer 不会重挂载。
  - 不再显示的容器在提交后才回收（`LiveComments.tsx:166`）。
  - 在 StrictMode 下挂载（Next 开发模式默认开启），气泡正常渲染（P6）。
- **CRLF 偏移换算**：WB-200 与 WB-201 的 CRLF 部分（含跨行选区）通过。

| 命令 | 结果 |
| --- | --- |
| `node --import tsx --test --test-force-exit --test-concurrency=1 tests/browser/markdown-live-diagram.test.ts` | 12/12 通过，27 s |
| 同上，`markdown-live-split.test.ts` | 6 通过，2 todo（WB-188、WB-189 替换部分），29 s |
| 同上，`markdown-live-comments.test.ts` | 9/9 通过，20 s |
| `node --import tsx --test tests/unit/markdown-live-packaging.test.ts tests/unit/markdown-live-misc.test.ts` | 14/14 通过 |
| `npx tsc --noEmit` | 2 个错误，都在 `src/lib/sop/runner.ts:642`（`z` 未定义），不在本次审核范围 |
| 探针 `/tmp/rev630c/probe.test.ts`（P1–P8）、`/tmp/rev630c/crlf-block.ts` | 结果见上文各条 |

说明：按要求跑图表测试时，测试重写了证据截图 `docs/630-markdown-wysiwyg-evidence/browser/wb-162-wireframe.png`、`wb-168-diagrams-ink.png`、`wb-168-diagrams-paper.png`（14:50）。该目录尚未纳入 git。除此之外没有改动仓库文件。

### 落实

2026-12-12，第 4–6 期实施代理按 TDD 修复：先补失败用例并确认失败，再改代码。浏览器结果均为「浏览器模拟」口径。

必须修改：

- M1（表格、公式、图表内的锚点）：`comments.ts` 新增 `anchorSpots`，读取 `livePreviewField` 的被替换区间（`atomic`）来决定 `<mark>` 和图标的位置。
  - 锚点与行内被替换区间（公式、图片）部分重叠时，`<mark>` 扩到整段，图标紧随控件。重叠一侧的 mark 端点设为 inclusive，否则 CodeMirror 会把同端点的 replace 放到 mark 外面，探针 `x^2` 曾因此为 `n:0`。
  - 锚点终点落在块级被替换区间（表格、图表、隐藏的围栏行）内时，图标放进块尾后的一行 `.cm-live-comment-toggles`（`data-live-widget`，图标旁显示最多 16 字的引文，用来区分同一块内的多条线程），位置在气泡（side 1）和 Composer（side 5）之前。
  - 被替换区间随光标变化，例如光标进入公式后改显源码，所以 `livePreviewField` 变化时评论装饰也重建。
  - 表格单元格内的高亮需要改 `table/widget.ts`（另一代理负责），本次没做，**仍未落实**。现在表格内的线程有图标、可以展开收起，但单元格文字不高亮。旧预览会高亮（探针 P7 `inTable:true`），这一点仍与旧预览不同。
  - 新增 WB-200 两条（可编辑、只读）：单元格内的打开线程和收起线程、公式、图表源码内的锚点。断言图标存在且可见，表格和图表的图标在块后一行，公式的 `<mark>` 包住 KaTeX 渲染结果且图标紧随；三个收起线程点图标后展开、再点收起；气泡在表格、图表、公式行之后；文档不变，可编辑时无 onChange。改代码前两条均失败（`timed out: table thread toggle + bubble`）。
  - 探针复跑：P3 表格内打开和收起的线程都是 `toggles:1`（之前为 0）；P8 公式 `{"n":1,"toggles":1}`（之前为 `n:0,toggles:0`）。
- M2（只读视图一帧两值，锚点错位）：只改 `LiveComments.tsx`，没有改 `LiveMarkdownView.tsx`。
  - 视图文档等于 `source`（`sliceDoc() === source`；混用行尾时比较 `\r\n?` 换成 `\n` 后的文本）时才换算偏移并派发锚点。不相等时先不派发，扩展按变更映射旧锚点。
  - 同步事务落地时，`comments.ts` 的 updateListener 调用 `LiveCommentHost.onDocChange`，LiveComments 再派发一次。
  - 新增 WB-206 / WB-208 用例：一帧两次新值、一帧三次新值（最后一次变短）。断言第二次新值确实推迟到下一帧，落地后锚点文字与源码偏移正确，气泡跟随。改代码前失败（`己庚辛文` 32–36），改后通过。探针 P4 复跑：`after two values in one frame` 为「戊己庚辛」（之前为「己庚辛文」）。
- M3（CRLF 段落评论请求）：`openBlock` 照 `CommentablePreview.tsx:515` 改为 `block.start + block.text.length`，保留行尾 `\r`。新增 WB-203 CRLF 用例：同一份 CRLF 文本分别在旧预览（`live:false`）和实时预览中点段落评论钮并发表，比较两次请求体的 `quote`、`startOffset`、`endOffset`、`anchorHash`。改前实时预览为 `10/20`、不含 `\r`；改后与旧预览完全相同（`10/21`、`"第二段戊己庚辛文字。\r"`）。

建议修改：

- S1（400 ms 延迟用于所有只读视图）：调用方没有「正在流式」信号。`StoryWorkflowPanel` 只传 `readOnly`，增加信号要从 `MarkdownEditor` 经 `LiveEditorChrome`、`LiveMarkdownView`（另一代理负责）、`decorations.ts` 一路传到 `DiagramWidget`，代价不小。因此按要求登记为偏离：方案 §4.2「流式只读」下加了「实施偏离」一条，写明原因、影响和以后的做法；用例 §6.3 的 WB-172 行写了同样的偏离。行为不变。
- S2（过期渲染任务仍执行）：`renderDiagram` 出队时，如果页面上已没有画布在等这个源码（`wanted`），就跳过并返回 null，`paint` 忽略 null。新增 WB-164 用例：源码内同一任务连续 8 次键入，只绘制 1–2 次（新导出 `diagramRenderCount`），最终图形是最新源码。暂时去掉跳过逻辑时，该用例失败（绘制 6 次）。
- S3（加载失败永久失败、提示误导）：`loadMermaid` 失败时清空 `mermaidPromise`；加载失败返回「图表组件加载失败」，不写入缓存，不当作语法错误。新增 WB-177 用例，通过 `mermaidImportForTests.load` 替身模拟分块加载失败：断言提示文字；恢复后切换主题触发重绘，可以绘制，加载计数为 2。改前提示为「图表语法有误：chunk load failed」。
- S4（「编辑××」按钮无法获得焦点）：`live.css` 改为 `opacity: 0; pointer-events: none` 隐藏，悬停或 `:focus-visible` 时 `opacity: 1`。新增用例：`focus()` 后获得焦点且可见，按 Enter 打开源码。探针 P2 复跑为 `focused:true`（之前为 `display:none, focused:false`）。
- S5（四个及以上反引号的围栏）：`decorations.ts` 只改了图表分支的闭合判断：闭合围栏与开头围栏字符相同，长度不少于开头。新增用例：四个反引号的图表正常绘制，节点只有「开始」「结束」，无错误；改前节点里多出 ```` ```` ````。
- S6（方案 §4.5 文字）：改为「显示在段落左上方、左侧留白内 10 px、段首下 2 px 处（与旧预览 `CommentablePreview` 同图标同位置规则）」。
- S7（评论桥接入框选 AI 层）：属第 7 期，本次未做。

测试与用例不符：

- WB-172：改为页面内计时（最后一段喂入时的 `performance.now()` 到 `MutationObserver` 观察到 SVG 的时刻），断言 `>= 400` ms。
- WB-176：新增一条，覆盖 `style` / `classDef` 的 `url()`、标签内 `style=url()`、`%%{init}%%` 中 `themeVariables` 与 `themeCSS` 的 `url()`。断言无请求、图形中无外部 `url()`、标签文字保留。
- WB-200、WB-203、WB-206 / WB-208：见必须修改。
- WB-207：扩到 harness、伏笔、叙事规划（NarrativePanel 视角讲述意图）、样文（ProseView）。断言无段落评论钮，框选后 `md.comment` 不打开 Composer，无评论界面，无评论请求。
- WB-167：WB-160 补「插入流程图 → 改源码 → ⌘Z 逐步撤销」，断言撤销途经刚插入的文本，最后回到原文且无图表。
- WB-33：点击公式后光标断言收紧为公式两端之一（3 或 8）；实测为 3。
- **仍未落实，留给 WE-07**：WB-174 的真实懒加载分块（夹具不分块，浏览器层只能证明加载计数），WU-86 的构建产物含 KaTeX 字体并被请求。两项都需要真实构建或 Electron，本次没做，也不标为通过。
- WB-188、WB-189（替换部分）仍为 `test.todo`（第 7 期）。
- 用例文档 §6.3 已追加以上各条。

| 命令 | 结果 |
| --- | --- |
| `node --import tsx --test --test-force-exit --test-concurrency=1 tests/browser/markdown-live-comments.test.ts` | 13/13 通过（浏览器模拟） |
| 同上，`markdown-live-diagram.test.ts` | 16/16 通过（浏览器模拟） |
| 同上，`markdown-live-split.test.ts` | 6 通过，2 todo（WB-188、WB-189 替换部分）（浏览器模拟） |
| 同上，`chrome` / `clipboard` / `fidelity` / `keys` / `panels` / `table` / `typing` / `webkit` | 18/18、20/20、8/8、10/10、13/13、32/32、17/17、1/1 通过（浏览器模拟） |
| `tests/unit/markdown-live-*.test.ts`（commands、formats、manifest、misc、packaging、table，经 xargs） | 56/56 通过 |
| `npx tsc --noEmit` | 仅 `src/lib/sop/runner.ts:642` 的 2 个已知错误（`z` 未定义），无新增 |
| 探针 `/tmp/rev630c/probe.test.ts`（P1–P8）复跑 | P1 请求为 `[]`、无外部 `url()`；P2 可获焦；P3 表格内图标 1；P4 为「戊己庚辛」；P5、P6 不变；P8 公式 `n:1,toggles:1` |

说明：
- 跑图表测试重写了 `docs/630-markdown-wysiwyg-evidence/browser/` 下的三张证据截图。
- 本次改动的文件：`comments.ts`、`LiveComments.tsx`、`diagram.ts`、`live.css`、`decorations.ts`（只改图表分支的围栏闭合判断）、`markdown-live-diagram/comments.test.ts`、方案 §4.2 与 §4.5、用例 §6.3。
- 没有改 `table/*`、`LiveMarkdownView.tsx`、`LiveEditorChrome.tsx`，也没有改 `use-editor-comments.tsx`（引文由 `LiveComments` 直接取 `rt.thread.quote`，不需要改它）。

## 第 7 期前端（框选 AI 文本宿主、格式卡片、表格 AI 行与格内卡片）

审核时各文件的 mtime（2026-12-12）：`LiveSelectionAi.tsx` 18:36:50、`format-targets.ts` 18:30:49、`ai-marks.ts` 18:30:28、`SelectionAiRow.tsx` 18:28:27、`SelectionFormatRow.tsx` 18:46:51、`SelectionToolbar.tsx` 18:29:36、`SelectionAiPanel.tsx` 18:31:54、`use-selection-ai.ts` 18:12:48、`useSelectionAiLayer.tsx` 18:59:11、`src/lib/selection-ai.ts` 18:11:07、`formats.ts` 18:14:14、`table/widget.ts` 18:40:40、`table/model.ts` 18:12:23、`comments.ts` 18:42:04、`live.css` 18:53:57、`LiveEditorChrome.tsx` 18:41:39、`MarkdownEditor.tsx` 18:27:39、`markdown-live-format.test.ts` 18:48:47、`markdown-live-ai.test.ts`（浏览器）18:51:44、`markdown-live-split.test.ts` 18:22:45、`tests/unit/markdown-live-ai.test.ts` 18:14:26、`tests/helpers/markdown-live-ai.ts` 18:46:51。

### 结论

现有用例全部通过。章节正文的框选 AI 没有变化。请求体和 `shape` 与服务端一致。Esc 互斥、创作要求的 Enter / Shift+Enter、分屏右侧替换后的焦点也都正确。

有 4 处必须修改，都有探针复现：
1. 实现者报告的已知限制（第 4 条）判为必须修改。实际影响比方案登记的范围大：只要之后在预览里逐步撤销到这一步，原文就会被插入两遍，并随自动保存写入作品。
2. 处理期间表格卡片的 AI 行仍可点击，处理框和请求框会互相顶掉。
3. 实现者的第 2 条（`toggleInline` 后备）只覆盖了部分组合。中文旁「粗体 / 斜体 + 删除线 / 行内代码 / 行内公式」等叠加仍会丢掉先加的格式，正文卡片和格内卡片都受影响。
4. 整表和单元格的「续写」，提示词要求与前端拼接方式互相矛盾，结果是表格重复，或单元格原文被续写文字覆盖。

实现者报告的其余各条：
- 第 1 条（格内格式改源码，不改 DOM）：成立且合理，理由与第 8+3 期 M1 一致，见「确认无误」。
- 第 3 条（宿主多出 `undoNeedsTakeover` 与 `undoReplacement`）：作为偏离可以接受。但纯函数 `replacementUndoPlan` 的 `native` 分支在产品中走不到，见「测试与用例不符」。
- 第 5 条（无评论目标时隐藏「添加评论」及其分隔线）：成立。分屏右侧另有一个按钮可点但没有效果的问题，见建议修改 1。

### 必须修改

1. **预览中替换 → 切到分屏 → 撤销 → 回预览后 ⌘Z，原文被插入两遍**（实现者已知限制，判为必须修改）
   - 位置：
     - `LiveSelectionAi.tsx:105` 的原生撤销分支要求 `!view.state.readOnly`。
     - 分屏中实时预览总是只读（`LiveEditorChrome.tsx:312` 的 `readOnly || mode === "split"`），所以落到 `:120-122`：只在 Monaco 里做反向替换（`applyEdits`，不入栈）。
     - CodeMirror 撤销栈顶仍是这次替换。外部同步不入历史（`LiveMarkdownView.tsx:117,130`），之后撤销这一步时，「删 AI 文字、插原文」经同步变更映射，删除区间变空，插入保留，于是原文出现两次。
   - 复现（`/tmp/rev630d/probe.test.ts`）：
     - P1：替换后点「分屏」，再点撤销条。Monaco 与 `f.current` 都恢复成原文，之后点「预览」、⌘Z，得到 `"第二段戊己庚辛戊己庚辛文字。"`，`f.current` 相同（会被自动保存）。
     - P1b：分屏里改用 Monaco ⌘Z，回预览后先键入「增」，等 600 ms，再按两次 ⌘Z，结果同样是 `戊己庚辛戊己庚辛`。
     - 所以方案「实施偏离」写的「只在切到分屏后立即撤销、再切回预览按 ⌘Z 时出现」不准确：任何时候往回撤销到这一步都会出现。
   - 判断：
     - 方案 §4.6 只有一套撤销判定：替换所在编辑器仍挂载、且仍是栈顶，就执行原生撤销。分屏中 CodeMirror 仍挂载、仍是栈顶，按方案应走原生撤销。
     - 实现因为只读改走反向替换，既偏离了方案，也违反了「之后再按 ⌘Z 不会找回 / 破坏原文」（WB-222/224 的同类要求）。
   - 修改：
     - 在 `undoReplacement` 中去掉 `!view.state.readOnly` 条件。
     - 分屏时照代码视图的做法：先 `m.applyEdits` 写入 Monaco（不入栈），再对 CodeMirror 执行一次绕过只读的原生撤销。例如 `LiveMarkdownView` 暴露一个方法，临时 `reconfigure` 只读 compartment，执行 `undo(view)`，再恢复（compartment 的切换带 `externalSync`）。
     - WB-224 加「分屏」一项：撤销条、⌘Z、菜单三种方式，回预览后 ⌘Z 断言原文只出现一次。

2. **处理期间表格卡片的 AI 行仍可点，处理框与请求框互相顶掉，已完成的结果会被直接丢弃**
   - 位置：
     - `useSelectionAiLayer.tsx:471-477` 的 `aiRowFor`：`onAsk` 直接 `ai.update({ phase: "ask", … })`，`onRun` 直接 `run(action, "", a)`，都不看当前是否在处理。
     - `use-selection-ai.ts:124` 用 `explicit` 锚点绕过了 `onSelection` 在处理期间的拦截（`:84`）。
     - 正文卡片在处理期间不显示，章节也一样；表格行与之不一致。
   - 复现（P2、P2b）：
     - 在表格卡片点「润色」，流出「部分」时，表格卡片 AI 行的「输入修改要求 / 润色 / 扩写 / 续写 / 更多」全部可用。
     - 点「输入修改要求」：`{"box":true,"panel":false}`，处理框消失，但请求没有中止。
     - 下一段流到达：`{"box":false,"panel":true,"aborted":false}`，请求框被收起，已输入的要求随之丢失。
     - 处理中点「扩写」：第一条请求被中止，换成新任务（`{"streams":2,"firstAborted":true}`）。
     - 完成后（phase `done`），AI 行仍有 5 个按钮可用，再点会无提示地丢掉已完成的结果。
   - 修改：`processing` 时，`aiRowFor` 的按钮禁用（`blockedReason` 给出「正在处理…」），或 `onAsk` / `onRun` 直接返回。补一条用例：表格卡片发起任务后，处理与完成阶段都点不了 AI 行。

3. **中文旁叠加格式仍会丢格式：84 种顺序组合中有 24 种失败（正文与格内各一半）**
   - 位置：`formats.ts:270-294`。后备只在「已有格式的内容恰好等于所选文字」且「外包后能解析」时生效。外包仍失败时退回原方案（`:293`），而 `:295` 的 HTML 标签后备只处理 `bad`（新格式本身没解析出来）。外层格式被吃掉属于 `lost`，这时既没有改用标签，也没有拒绝执行，结果照常返回。
   - 复现（`/tmp/rev630d/u/fmt2.ts`，「前文甲乙丙后文」选中「甲乙丙」，依次点两个按钮，再看两种格式是否都按下）：
     - 失败示例：
       - 粗体 + 删除线：`前文**~~甲乙丙~~**后文`，只剩 strike。
       - 删除线 + 粗体：`前文~~**甲乙丙**~~后文`，只剩 bold。
       - 粗体 + 行内代码：`前文**\`甲乙丙\`**后文`，只剩 code。
       - 另有斜体与删除线、代码、公式的组合，以及删除线与斜体、代码、公式的组合；`cellFormat` 的结果完全相同。
     - 剔除代码 / 公式互套这类语义上不可能的组合后，仍有 20 种失败。
     - 部分选中也会丢：`甲**乙丙**丁` 选「乙」后点高亮，得到 `甲**==乙==丙**丁`，「乙丙」的粗体都没了（`fmt.ts` 第 3 例）。
     - 现有用例都绕开了这些组合：WB-63 用的是 `<u>` 开头的序列，每个标记边界都挨着 `>` / `<`；WU-06b 只测了高亮、斜体、下划线三例。
   - 修改：`lost` 且外包失败时，把被吃掉的外层格式改写成它的 HTML 标签，或给新格式加标签并包在外层之外。已验证 `前文<del>**甲乙丙**</del>后文`、`前文<strong>\`甲乙丙\`</strong>后文`、`前文<strong>~~甲乙丙~~</strong>后文`、`前文<em>$甲乙丙$</em>后文` 都能解析出两种格式（`/tmp/rev630d/u/tree2.ts`）。仍做不到时返回 null（不改动），不能静默丢格式。WU-06b 改成全组合断言（正文与 `cellFormat` 各一遍），WB-63 补「粗体 + 删除线」。

4. **整表 / 单元格「续写」：提示词互相矛盾，前端拼接出错，表格重复或单元格原文被覆盖**
   - 位置：
     - 服务端对续写追加「只输出接在选区后的新文字，不重复选中的原文」（`services/selection-ai.ts:260`），同时 `shapeGuide` 要求 `table`「输出完整的 Markdown 表格」、`cells`「输出同样行列的表格行」（`:234-235`）。
     - 前端 `textReplacement`（`useSelectionAiLayer.tsx:96-103`）：`table` 走 `resultText`，即原表 + 空行 + 输出；`cells` 走 `cellsReplacement`，把输出整格覆盖进去。
     - 表格卡片的 AI 行提供「续写」（`TOOLBAR_ACTIONS`）。
   - 复现（P6）：
     - 整表续写，模型按 `shapeGuide` 返回完整表格加一行：替换后文档中出现两张表（原表，加上含「青云观」的完整新表）。
     - 单元格框选后续写，模型按续写要求只给新文字 `| 门下弟子三千 | 终年积雪 |…`：替换后「天衡宗 / 北境 / 玄水阁 / 中州」被全部覆盖。
     - 两种情况替换按钮都可用。
   - 修改：二选一。
     - 表格 AI 行不提供续写（`TOOLBAR_ACTIONS` 与 ⋯ 菜单都去掉）。
     - 或者给续写定义表格语义：`table` 要求输出包含原有行和新增行的完整表格，前端直接用输出、不走 `resultText`；`cells` 要求每格输出「原文 + 续写」的完整内容。
   - 方案 §4.6 与用例补上这一条（WB-235 目前只测扩写）。

### 建议修改

1. **分屏右侧（只读）卡片上的「添加评论」可点，但点了没有反应**
   - 位置：
     - `LiveComments.tsx:110` 不论只读都注册 `openers.live`。
     - `useSelectionAiLayer.tsx:434` 据此判断 `canComment` 为真。
     - 但 `LiveComments.tsx:82` 在只读时直接返回 false。
   - 复现（P3，WorldPanel 评论目标，分屏右侧拖选）：按钮可用（`{"disabled":false}`），点后没有 Composer，卡片仍在。
   - 修改：分屏中 `live` 锚点改用 `openers.edit`，在左侧 Monaco 打开 Composer，快照本来就是源码偏移；或者只读视图上禁用该按钮。WB-70 加一个带评论目标的版本。

2. **表格行少格时，单元格结果被误判为「行列不一致」**
   - 位置：`model.ts:79-81`、`:157`。少格的行，`cellRange` 返回 null，于是整个结果为 null。而发出去的请求（`rangeRows`，用的是补齐后的模型）带着空格。
   - 复现（`/tmp/rev630d/u/cells.ts`）：表格 `| 天衡宗 |`（两列表头）选两行两列，请求为 `"| 天衡宗 |  |\n| 玄水阁 | 中州 |"`，模型按行列返回后，`cellsReplacement` 为 null，提示「结果的行列与所选单元格不一致」。
   - 修改：缺格时在该行末尾补出该格再写回，或给出不同的提示。

3. **单元格结果的字数统计口径不对**
   - 位置：`SelectionAiPanel.tsx:34`。对 `cells`，`task.quote` 是整张表的源码。
   - 现象：P5 中只框选 2×2 格，却显示「原文 32 字 → 22 字」，32 是整张表（含表头）的字数。
   - 修改：`cells` 改用 `target.rows` 计数。

4. **替换失败会丢结果**
   - 位置：`useSelectionAiLayer.tsx:235-236`。先 `ai.close()`，再 `applyReplacement`；返回 false（代码视图下 Monaco 尚未挂载）时只提示一句，结果已经没了。
   - 修改：成功后再 `close`。

5. **格内文字卡片做格式后，该格的评论高亮要等焦点离开才回来**
   - 位置：`widget.ts:837` 的 `renderCell` 重写了 innerHTML，清掉了 `<mark>`；`paint`（`:347`）跳过有焦点的格，要等 `focusout` 才重画。
   - 判断：不影响数据。可以在 `applyText` 后对该格调用一次 `paintCell`。

6. **`tableAiRows` 的过期条目只在下一次建行时清理**
   - 位置：`LiveSelectionAi.tsx:263`。表格被删除后，它的 portal 会一直挂到下次建行。数量有上限（每张表最多一条），可以在 `widget` 的 `destroy` / `cleanup` 中通知删除。

### 测试与用例不符

- **WU-92**：断言的是 `replacementUndoPlan` 的 `native` / `reverse` / `changed`。但产品只以 `mounted: false, top: false` 调用它（`LiveSelectionAi.tsx:120`），真正的判定写在 `undoNeedsTakeover` 与 `undoReplacement`（`:94-119`）里，没有单测。方案「纯函数 `replacementUndoPlan`」与实际代码不符，必须修改 1 正是这段内联判定出的错。建议把判定（编辑器、深度 / 版本、视图、是否只读）收进纯函数并测试。
- **WB-224**：只覆盖代码视图，没有覆盖分屏（必须修改 1）。
- **WB-221**：用例要求「ForeshadowPanel 只更新草稿」，`markdown-live-ai.test.ts` 只测了 WorldPanel。撤销条「10 s」也没有浏览器断言。
- **WB-63 / WU-06b**：没有覆盖失败的组合（必须修改 3）。
- **WB-72**：用例要求 ⌘B、⌘I、`md.link`、`md.quote`、`md.unorderedList`、`md.taskList`、`md.heading2`，快捷键与菜单命令各一次，并断言 `md.moveUp` 不可用。测试只有 ⌘B（快捷键）和 `md.quote`、`md.heading2`、`md.unorderedList`（菜单）。缺 ⌘I、`md.link`、`md.taskList`、每项的另一种方式，以及 `md.moveUp` 不可用的断言。
- **WB-73**：组合输入时光标是折叠的，本来就不会出现卡片，所以「组合期间不弹出、不重排」没有被证明。应在已有选区上开始组合输入（例如选中文字后 `imeSetComposition`）。
- **WB-69**：没有断言「⌘B 走 Monaco 原有动作」。
- **WU-96**：标题说「与服务端 schema 一致」，实际只与手写对象比较。建议导出路由的 zod schema，对两个请求体 `safeParse`。我逐项核对了 `route.ts:11-15`，字段一致。
- **WB-233**：`"天衡宗".includes(quote)` 是弱断言，双击得到空串以外的任何子串都能通过。建议断言具体的 quote。
- **WB-274**：用例写「单行 AI 工具栏」，测试没有断言。SA-01 断言了章节工具栏高 34 px，可以覆盖这一点，但 WB-274 的标题与断言不一致。

### 确认无误

- **章节正文不变（WYS-26）**：
  - `ChapterContentPanel` 调用 `useSelectionAiLayer` 时不带 `kind` 和 `options`，`isText` 为假，因此走 `chapterRequest`（与原请求体逐字段相同，`use-selection-ai.ts` diff）、服务端提交与撤销路径。
  - `SelectionToolbar` 不带 `formatRow` 时的 DOM 与 HEAD 版本结构相同；`hideComment` 为 undefined，禁用的「添加评论」照旧显示；`compactWidth` 缺省 480。
  - `selectionAi.escape` 多加的 `liveSelectionAiEscapeAllowed()` 在没有 live 层时恒为真。
  - SA-01 断言工具栏高 34 px，`selection-ai` 30/30、`chapter-reader` 44/44、WB-274 通过。
- **请求体与服务端一致**：
  - `textRequestBody` 发送 `kind`、`shape`、`action`、`quote`、`before`、`after`、`requirement?`（空不发）、`modelId`、`thinkingEffort`（可为 null）、`continuation?`。这与路由 zod 定义（`route.ts:11-15`）、服务端校验（`services/selection-ai.ts:240-251`）一致。
  - `cells` 的 `quote` 为 `rows`，满足服务端「每行是表格行」的校验。
  - 前后文按码点截到 1500 字，与服务端 `chars()` 的计法一致；CRLF 截断后结尾没有孤立的 `\r`（WU-90、WB-220）。
- **Esc 互斥**：
  - `selectionAi.escape` 与 `liveEditor.escape` 都按 `liveEscapeTop` 判断，栈顶是 `selection-ai` 时只有前者可用，否则只有后者（`live-escape.ts:53-63`、`useSelectionAiLayer.tsx:369-373`）。
  - 层的顺序为链接行 → 菜单 → 卡片 → 单元格框选 → 单元格编辑。格内文字卡片先于 `cell-edit` 关闭。
  - `markdown-live-keys` 13/13（含 WB-253、WB-258）。
- **创作要求的 Enter / Shift+Enter**：`StoryTaskNavigationPanel.tsx:188` 在捕获阶段处理，单元格内 Shift+Enter 无动作。WB-272、WB-91/92 通过。
- **单元格结果校验**：
  - `rangeOutput` 去掉分隔行后，要求行数与列数都一致；不一致时显示 MISMATCH，替换禁用（WB-234）。
  - 一致时只改所选格，空白、对齐行、其余格保持原样，CRLF 保留（WU-93）。
  - 模型多输出的说明文字行会被忽略（P5），属于宽松但安全的处理。
- **冲突与撤销条**：
  - 替换前按跟踪范围核对 quote（`useSelectionAiLayer.tsx:231-232`）；处理期间改动原文时，替换禁用并提供复制（WB-227）。
  - 撤销条 10 s 后消失（`:191-195`），任何编辑都会让它消失（`onEdited` 比较的是整段文本）。
  - 替换后只改变选区（不改文本）不影响撤销深度，⌘Z 恰好撤掉替换，再按 ⌘Z 不出错（P7：`{d0:0, now:1}`，两次 ⌘Z 后为原文）。
- **分屏右侧替换后的焦点**：在 Monaco 替换结果的末尾，LF 与 CRLF 的偏移都正确（WB-189）。
- **格内格式改源码（实现者第 1 条）**：`applyText`（`widget.ts:829-848`）用 `cellFormat` 改源码，原地重画该格，再选回同一段文字；事务带 `isolateHistory`，每次一步撤销。避免了 DOM 反推源码改写转义、代码与实体，与第 8+3 期 M1 的结论一致。
- **隐私**：上述文件没有任何 `console.*` 或日志调用。toast 文案不带选中文字；复制结果走 `writeClipboardText`。
- **安全**：实时预览里的链接不渲染成可导航的 `<a>`；格内链接仍经 `safeHref` 过滤。
- **复用清单**：本期改到的、在 `docs/reuse-manifest.json` 中登记的文件（`MarkdownEditor.tsx`、`use-editor-commands.ts`、`ChatPanel.tsx`、`StoryTaskNavigationPanel.tsx`、`WorldPanel.tsx`、`ForeshadowPanel.tsx`、`SettingContentEditor.tsx`、`StoryWorkflowPanel.tsx`、`PlanningWorkspace.tsx`、`ProseView.tsx`），`currentSha256` 与当前文件一致，原因都写明 docs/630。`selection-ai/*`、`src/lib/selection-ai.ts` 是桌面自有文件，不在清单中。

| 命令 | 结果 |
| --- | --- |
| `node --import tsx --test --test-force-exit --test-concurrency=1 tests/browser/markdown-live-ai.test.ts` | 19/19 通过，55 s |
| 同上，`markdown-live-format.test.ts` | 15/15 通过，36 s |
| 同上，`markdown-live-split.test.ts` | 8/8 通过（WB-188、WB-189 已不是 todo），36 s |
| 同上，`markdown-live-table.test.ts` | 37/37 通过，70 s |
| 同上，`markdown-live-keys.test.ts` | 13/13 通过，32 s |
| 同上，`markdown-live-comments.test.ts` | 14/14 通过，39 s |
| 同上，`markdown-live-panels.test.ts` | 13/13 通过，30 s |
| 同上，`markdown-live-clipboard.test.ts` | 20/20 通过，52 s |
| 同上，`markdown-live-typing.test.ts` | 17/17 通过，32 s |
| 同上，`markdown-live-chrome.test.ts` | 18/18 通过，47 s |
| 同上，`markdown-live-fidelity.test.ts` | 8/8 通过，20 s |
| 同上，`markdown-live-diagram.test.ts` | 16/16 通过，36 s |
| 同上，`markdown-live-webkit.test.ts` | 1/1 通过，4 s |
| 同上，`selection-ai.test.ts`（章节） | 30/30 通过，72 s |
| 同上，`chapter-reader.test.ts` | 44/44 通过，101 s |
| 同上，`revise-current-version.test.ts` | 25/25 通过，61 s |
| 同上，`chat-message-tone-panels.test.ts` | 7/7 通过，11 s |
| 同上，`text-context-menu.test.ts`（`SHAKEINK_TEST_CHROMIUM` 指向本机 Chrome for Testing 1217） | 11/11 通过，26 s |
| `node --import tsx --test --test-force-exit` 跑 `tests/unit/markdown-live-*.test.ts`、`selection-ai`、`revise-current-version`、`composer-command-review`、`composer-shortcuts`（经 `xargs` 传入） | 105/105 通过 |
| `npx tsc --noEmit` | 2 个错误，都在 `src/lib/sop/runner.ts:642`（`z` 未定义），与第 4–6 期审核时相同，不在本次范围 |
| `npx eslint …` | 未执行：仓库中没有 `eslint.config.*`，ESLint 9 拒绝运行 |
| 探针 `/tmp/rev630d/probe.test.ts`（P1、P1b、P2、P2b、P3–P7）、`/tmp/rev630d/u/fmt.ts`、`fmt2.ts`、`tree.ts`、`tree2.ts`、`cells.ts` | 结果见上文各条 |

说明：跑浏览器用例时，测试重写了下列证据截图：
- `docs/630-markdown-wysiwyg-evidence/browser/` 下 7 张，19:55–19:58：`wb-07-float-tools-*`、`wb-41-samples-*`、`wb-162-wireframe`、`wb-168-diagrams-*`。该目录尚未纳入 git。
- `docs/629-revise-current-version-evidence/browser/*.png` 6 张，19:52，由 `revise-current-version.test.ts` 写出。其中 `ink-collapsed.png`、`paper-open.png` 已纳入 git，现在显示为已修改。我无法确认它们在本次运行之前是否已有未提交的改动，请主代理核对后决定是否恢复。

除此之外没有改动任何仓库文件，探针都在 `/tmp/rev630d/`。

### 落实

2026-12-12，第 7 期前端实施代理按 TDD 修复：每条先写用例并确认失败，再改代码。浏览器结果都是「浏览器模拟」口径。

必须修改：

- **M1（分屏撤销后，原文被插入两遍）**
  - 撤销判定收成纯函数，放在 `src/lib/selection-ai.ts`：
    - `replacementUndo` 判定用哪种撤销。替换所在的编辑器仍挂载、且这次替换仍是它的栈顶，就用它的原生撤销。实时预览始终挂载，所以分屏中虽然只读，也算原生撤销。
    - `undoTakeover` 判定是否接管：只有「接收方自己的原生撤销恰好就是这次撤销」时不接管。
    - `reverseUndo` 是源码级反向替换。原来的 `replacementUndoPlan` 删除。
  - `LiveSelectionAi.tsx` 只调用这三个函数。
  - `native-live` 分支：先把同一改动写进 Monaco（`model.applyEdits`，不入栈），再执行 CodeMirror 的 `undo`。`LiveMarkdownView` 新增 `whileEditable(view, run)`：先切换只读 compartment，执行，再切回，切换带 `externalSync`。
  - 新增 WB-224b，在分屏中分别用撤销条、Monaco ⌘Z、菜单撤销，回预览后再按三次 ⌘Z，断言原文只出现一次、`f.current` 相同。
  - 临时恢复旧的「只读时不走原生撤销」条件，WB-224b 失败（`bar: the original once … actual: 2`）；恢复修改后通过。
  - WU-92 改测上面两个判定函数（预览、分屏、代码视图三种视图，以及新编辑、版本变化、换实例、卸载），新增 WU-92b 测 `reverseUndo`。
- **M2（处理期间表格卡片的 AI 行仍可点）**
  - 处理中与完成后，`aiRowFor` 给出 `busy`：`SelectionAiRow` 的「输入修改要求」、三个功能按钮和 ⋯ 全部禁用，提示「正在处理当前 AI 修改，请先完成或放弃」。`onAsk`、`onRun`、`onComment` 经 `busyRef` 再拦一次。
  - 新增 WB-235b：处理中和完成后，AI 行没有可用按钮，功能按钮的提示含「正在处理」；请求未中止，结果保留。
  - 改代码前 WB-235b 失败（`running: nothing enabled (输入修改要求,润色,扩写,续写,更多 AI 修改)`）。
- **M3（中文旁叠加格式会丢格式）**
  - `formats.ts` 的 `toggleInline` 改为按顺序尝试候选方案：
    - Markdown 标记。
    - 新格式写成 HTML 标签。
    - 新标记包到外层格式的标记之外（hug）。
    - 新标记放进被整体覆盖的格式之内（shrink）。
    - 以上各项再把选区涉及的其他格式改写成 HTML 标签。
  - 取第一个「新格式解析出来、且选区涉及的每个其他格式仍覆盖它原来的内容」的方案；都不行时返回 null。
  - 结果：
    - 审核探针 `/tmp/rev630d/u/fmt2.ts` 从 84 种中失败 24 种，降到只剩 `code+math`、`math+code` 两种，二者返回 null（不改动）。
    - `fmt.ts` 中部分选中的例子 `甲**乙丙**丁` 选「乙」加高亮，现在得到 `甲<strong>==乙==丙</strong>丁`。
  - 新增用例：
    - WU-06c（正文 42 种顺序）与 WU-06d（`cellFormat` 42 种）：两种格式都按下；只有代码与公式互套允许返回 null。
    - WU-06e：部分选中的 4 例，未选中的部分保留原格式。
    - WB-63 补「粗体 → 删除线」「删除线 → 粗体」：两种格式都按下，也都渲染出来。
  - TDD 说明：WU-06c/d/e 写在修改之前，但第一次运行失败的原因是新导出不存在（不是断言失败）。修改前格式确实会丢，依据是审核探针 `fmt2.ts` 的结果。
  - 连带修改 WB-110（第 3 期）：「`**粗**` 格点行内代码」原来期望 `` `**粗**` ``，即粗体变成字面文字。现在期望 `` **`粗`** ``，已登记 §6.3。
- **M4（整表 / 单元格续写）**
  - 设计稿 README v9 写明：表格卡片的下行是「与框选时相同的 AI 工具栏（添加评论 · 输入修改要求 · 润色 · 扩写 · 续写 · ⋯）」，所以保留续写，并给出表格语义。
  - 服务端（`services/selection-ai.ts`）：续写按 `shape` 给出不同说明（`CONTINUE_GUIDES`）。
    - 文字：只输出新文字。
    - 整表：「在表格末尾续写新的行：输出包含原有的全部行与新增的行的完整表格」。
    - 单元格：「每格输出原文加续写的完整内容」。
    - 模板 `selection.rewrite-text` 第 2 条改为「续写按「本次任务」的说明输出」，不再与 `shapeGuide` 矛盾。`template-library.ts` 启动时会更新未修改过的内置模板；`local-template-library` 集成用例与 `plot-template-library` 单测都通过。
  - 前端：`textReplacement` 对整表与单元格的结果一律整体替换（整表 `trim` 后写入），不再走「原文 + 输出」的拼接。处理框对整表与单元格不再先把原文显示一遍，字数也不再按「原文 + 新增」相加。
  - 新增 WI-12b，以及 WB-235c（整表续写后文档中只有一张含新行的表；单元格续写逐格写回）。改前两者都失败：WI-12b 的断言失败；WB-235c 的结果是两张表。
  - 方案 §4.6「实施偏离」与用例 WB-235b/c、WI-12b 已登记。

建议修改：

- **S1（分屏右侧「添加评论」可点但无效）**
  - 只读视图不注册 `openers.live`（`LiveComments.tsx`）。
  - 文本宿主中，只要编辑器有评论目标（`openers.live` 或 `openers.edit` 存在），「添加评论」就显示；只有选区所在视图能打开 Composer 时才可用。
  - 新增 WB-70b：带评论目标时，分屏右侧的这个按钮不可点。临时去掉只读条件，用例失败；恢复后通过。
- **S2（少格的行被误判为行列不一致）**：`cellsReplacement` 先给缺格的行补出所需的格，再逐格写回。写入空格时，与管道符之间留一个空格。WU-93 补了少格的行。审核探针 `cells.ts` 现在得到 `| 天衡 | 北境 |`。
- **S3（单元格结果的字数口径）**：处理框新增 `whole` 参数，单元格按 `target.rows` 计字数。WB-234 补断言「原文 16 字 → 18 字」；改前显示「原文 32 字 → 18 字」。
- **S4（替换失败会丢结果）**：`applyReplacement` 成功之后才 `ai.close()`。这条没有浏览器用例：要让 `applyReplacement` 返回 false，需要代码视图下 Monaco 尚未挂载，夹具中造不出这种状态。
- **S5（格内做格式后，评论高亮要等焦点离开才回来）**
  - 表格控件重画有焦点的格时，按渲染文字位置保留光标与选区，组合输入期间不重画。`applyText` 写入后，立即重画该格并重新选中原文字。
  - 另发现两个问题：
    - 锚点落在表格内时，`comments.ts` 仍给 CodeMirror 加一个 mark 装饰。块控件里画不出来，变化时还会让 CodeMirror 重插表格 DOM，单元格因此失焦。改为不加。
    - 有评论块控件时，格式写入后单元格也会失焦，所以写入后把焦点还给该格。
  - 新增 WB-200d（锚点在格内，用不重复的引文，避免锚点被解析到别处）：做粗体后高亮回来，焦点与选区都留在格内。临时恢复旧的「跳过有焦点的格」，用例失败；恢复后通过。
  - WB-200c 的格内键入改为连续两字，验证两字之间焦点不丢。
- **S6（`tableAiRows` 过期条目）**
  - `tableAiRows` 改为 `{ create, remove }`。表格控件销毁、或重建 AI 行时，调用 `remove`，对应的 portal 随即卸载。
  - 这条没有专门的用例：portal 挂在已脱离文档的元素上，界面上观察不到。其余表格、AI 用例全部通过。

测试与用例不符：

- WU-92：见 M1。
- WB-224：见 M1（WB-224b）。
- WB-221：
  - 补撤销条时长：9.2 s 时仍在，10 s 后消失。
  - 新增 WB-221c（ForeshadowPanel）：替换只改草稿，1.5 s 内没有保存请求；点「保存」后请求体为 `{ content: 新源码 }`。用例第一次失败，是因为预期写了 `note`；面板只发送改动的字段，已改正预期。
- WB-63 / WU-06b：见 M3。
- WB-72：7 个命令各经快捷键与菜单命令执行一次，结果都等于对应卡片按钮。快捷键沿用 `markdown-live-keys` WB-72 的改绑方式。另断言 `md.moveUp` 提示「此命令在当前视图不可用」，且文档不变。
- WB-73：用键盘 Shift+→ 选中「末尾」（300 ms 后发布），在此之前用 `imeSetComposition` 开始组合输入，组合文字为选中态。断言此时正在组合；停 450 ms 后没有卡片；提交后也没有。
- WB-69：代码视图里选中已有粗体的内容按 ⌘B，结果为 `前文****粗体****与`。这是 Monaco 原有 `md.bold` 的再包一层；若走 `formats.ts`，粗体会被去掉。
- WU-96：路由的 zod schema 移到 `src/lib/selection-ai-request.ts`（`textSelectionRequestSchema`），路由与单测共用。两个请求体 `safeParse` 都通过，解析结果与原对象相同；非法 `action`、空 `modelId` 不通过。
- WB-233：改为真实拖选单元格中的「天衡」，断言 quote 恰好是「天衡」。
- WB-274：标题写明实际断言的内容（工具条、字数、状态栏、旧预览、无 `.cm-content`），并注明正文单行 AI 工具栏由 SA-01 断言。
- 以上断言改动都已登记到用例 §6.3；方案 §4.6「实施偏离」已更新：原「已知限制」一条删除，改为分屏原生撤销、格式候选、续写语义、表格 AI 行禁用、表格内评论锚点。

| 命令 | 结果 |
| --- | --- |
| `node --import tsx --test --test-force-exit --test-concurrency=1 tests/browser/markdown-live-ai.test.ts` | 23/23 通过（浏览器模拟） |
| 同上，`markdown-live-format.test.ts` | 16/16 通过 |
| 同上，`markdown-live-table.test.ts` | 37/37 通过 |
| 同上，`markdown-live-keys.test.ts` | 13/13 通过 |
| 同上，`markdown-live-comments.test.ts` | 15/15 通过（另见下方说明） |
| 同上，`markdown-live-split` / `chrome` / `clipboard` / `diagram` / `fidelity` / `panels` / `typing` / `webkit` | 8/8、18/18、20/20、16/16、8/8、13/13、17/17、1/1 通过 |
| 同上，`selection-ai.test.ts`（章节） | 30/30 通过 |
| 同上，`chapter-reader.test.ts` | 44/44 通过 |
| 同上，`text-selection.test.ts`、`text-selection-cards.test.ts` | 8/8、70/70 通过 |
| 同上，`revise-current-version.test.ts`、`chat-message-tone-panels.test.ts`、`preview-text-commands.test.ts`、`workspace-surfaces.test.ts`、`work-menu-items.test.ts` | 25/25、7/7、16/16、7/7、21/21 通过 |
| 同上，`text-context-menu.test.ts`（`SHAKEINK_TEST_CHROMIUM` 指向 Chrome for Testing 1217） | 11/11 通过 |
| `tests/unit/markdown-live-*.test.ts`、`selection-ai*`、`revise-current-version`、`composer-command-review`、`composer-shortcuts`、`chapter-reader*`、`plot-template-library`、`command-scope`、`monaco-command-controller-review`、`clipboard-ipc`（经 `xargs`） | 232/232 通过 |
| `tests/integration/selection-ai-service.test.ts`、`text-selection-ai.test.ts`、`review-model-selection.test.ts`、`local-template-library.test.ts` | 59/59 通过 |
| `npx tsc --noEmit` | 只有 `src/lib/sop/runner.ts:642` 的 2 个已知错误 |
| 审核探针 `/tmp/rev630d/u/fmt2.ts`、`fmt.ts`、`cells.ts` 复跑 | `fmt2` 只剩代码与公式互套 2 种（返回 null）；`fmt` 各例两种格式都按下；`cells` 少格的行正确写回 |

说明：
- 全量跑 `markdown-live-comments.test.ts` 时，WB-206 / WB-208 失败一次，单独重跑通过。最后一次全量见上表。
- `markdown-live-table.test.ts` 的 WB-110 在 M3 修改后失败（预期是旧的丢格式结果），改正预期后通过，已登记 §6.3。
- 修复中观察到：锚点在表格内时，如果评论装饰的结构变化（例如锚点被重新解析到别处，导致表格后的图标行消失），CodeMirror 会重插表格 DOM，有焦点的单元格随之失焦。本次去掉了表格内的 mark 装饰，格式写入后也把焦点还给单元格；但其他引起评论块控件变化的情形仍可能失焦。这种情况只在格内编辑改动了锚点文字时出现，影响较小，本次未处理，留给真实 Electron 阶段观察。
- 跑 `revise-current-version.test.ts` 重写了 `docs/629-revise-current-version-evidence/browser/` 下的截图，按主代理的说明不恢复。

## 第 7 期前端复审

审核时各文件的 mtime（2026-12-12）：`src/lib/selection-ai.ts` 20:06:19、`src/lib/selection-ai-request.ts` 20:06:19、`table/model.ts` 20:06:59、`LiveMarkdownView.tsx` 20:08:44、`services/selection-ai.ts` 20:14:12、`prisma/seed-templates.ts` 20:16:15、`SelectionAiPanel.tsx` / `SelectionAiRow.tsx` / `useSelectionAiLayer.tsx` 20:18:35、`LiveSelectionAi.tsx` 20:20:11、`comments.ts` 20:28:28、`table/widget.ts` 20:33:58、`LiveComments.tsx` 20:35:43、`formats.ts` 20:53:13。测试文件：`tests/unit/markdown-live-ai.test.ts` 20:05:51、浏览器 `markdown-live-ai` 20:18:02、`markdown-live-format` 20:23:53、`markdown-live-comments` 20:33:14、`markdown-live-table` 20:53:13。

### 结论

上一轮的 4 处必须修改、6 条建议和各条测试不符都已落实，复跑探针后结果正确。指定的用例全部通过。

但还不能发布，有 2 处必须修改：
1. 实现者留下的格内失焦问题，严重程度比登记的高。它不只是失焦：光标会跳到格首，后面打的字顺序错乱；评论展开时，后面打的字会写进表格前的正文，并吃掉表格前的空行，随自动保存写入作品。
2. 本轮新发现：在行首叠加两种格式后，取消其中一种，另一种也会丢掉，源码里还会多出一个反斜杠。这部分代码在第 1 期就有，本轮的格式候选修复没有覆盖取消。

### 上一轮各条是否落实

| 条目 | 结论 | 依据 |
| --- | --- | --- |
| M1 分屏撤销后原文插入两遍 | 已解决 | 探针 E1 覆盖撤销条、Monaco ⌘Z、菜单撤销三种方式（`/tmp/rev630e/run1.log`）。<br>• 撤销后实时预览恢复原文，仍为只读；CodeMirror 撤销深度 1→0，Monaco `canUndo` 撤销前后都是 false，两边一致。<br>• 之后再按 Monaco ⌘Z，替换结果不会回来。<br>• 回到预览按三次 ⌘Z：原文出现 1 次，`f.current` 也是 1 次；按 ⌘⇧Z 能重做回 AI 结果，这是原生重做，可以接受。<br>• `onChange` 触发两次，值相同（先是 Monaco `applyEdits`，再是 CodeMirror 撤销），无害。先写 Monaco 是有道理的：否则 `@monaco-editor/react` 同步 value 时会把这次改动压进 Monaco 的撤销栈。 |
| M2 处理期间表格 AI 行可点 | 已解决 | `useSelectionAiLayer.tsx:482-489`：`processing` 包括 done 和 conflict，此时给出 `blockedReason` / `busy`，回调里还有 `busyRef` 二次拦截。WB-235b 通过。 |
| M3 叠加格式丢格式 | 叠加已解决，取消未解决（见新问题 N1） | `fmt2.ts` 复跑：84 种组合只剩 `code+math`、`math+code` 两种返回 null。<br>• 标签安全：只会写入固定的 `strong/em/del/mark/u`，不带属性。格内由 `cellHtml` 转义渲染（`model.ts:295-299`），旧预览 marked 输出 `<strong><del>…`，往返正确（`off.ts`）。<br>• 行中间取消标签格式正常：前后有文字的情况下，200 种叠加的取消全部正确。 |
| M4 续写的表格语义 | 已解决 | 服务端 `CONTINUE_GUIDES`（`services/selection-ai.ts:239-243`），模板第 2 条（`seed-templates.ts:307`），前端 `useSelectionAiLayer.tsx:102` 对整表结果整体替换。WI-12b、WB-235c 通过。内置模板未被改过时，启动时会自动更新（`template-library.ts:54`）。 |
| S1 分屏右侧「添加评论」 | 已解决 | `LiveComments.tsx:110` 只读时不注册 `openers.live`；WB-70b 通过。 |
| S2 少格的行 | 已解决 | `cells.ts` 复跑结果为 `| 天衡 | 北境 |`。 |
| S3 字数口径 | 已解决 | `SelectionAiPanel.tsx:37-39` 加了 `whole` 参数；WB-234 通过。 |
| S4 替换失败丢结果 | 已解决 | `useSelectionAiLayer.tsx:241-242` 替换成功后才 `close`。 |
| S5 格式后高亮回来 | 已解决 | WB-200d 通过。但相关的 `paint` 逻辑有新问题，见 N2。 |
| S6 `tableAiRows` 过期条目 | 已解决 | `widget.ts:1016` 调用 `remove`；`LiveSelectionAi.tsx:275` 卸载对应 portal。 |
| WU-92 / WU-92b | 已解决 | 纯函数在 `src/lib/selection-ai.ts:191-213`；单测按三种视图覆盖。 |
| WB-224 分屏 | 已解决 | WB-224b 通过，探针 E1 独立复现了同样结果。 |
| WB-221 / WB-63 / WB-72 / WB-73 / WB-69 / WB-233 / WB-274 | 已解决 | 对应用例都在，全部通过。 |
| WU-96 路由 schema | 已解决 | `selection-ai-request.ts` 的字段与旧路由逐项一致；路由 `desktop/handlers/novels/[id]/selection-ai/route.ts:4` 引用它。前端只有单测引用，不会把 zod 打进前端包。 |
| 表格内的评论 mark | 已解决，无回退 | `comments.ts:153`：锚点完全落在块控件内时不加 mark，展开/收起图标仍在表格后一行（`:155-156`），气泡仍在表格后（`:159`）。单元格高亮由 `setTableCommentAnchors` 绘制，收起与展开的线程都会画出来。`markdown-live-comments` 15/15 通过。 |
| WB-110 改为 `**\`粗\`**` | 合理，与 README 一致 | README v13 写明格内格式「可叠加、再点取消」，v10 写明「对每格整体切换」。旧期望 `` `**粗**` `` 会把粗体变成字面文字，与「可叠加」矛盾。 |

### 新问题

#### 必须修改

**N1. 行首叠加的格式，取消外层时内层也丢掉，还写入一个反斜杠**
- 位置：`formats.ts:128-135`，`unwrapNodes` 的行首转义。`BLOCK_START` 包含 `* ~ = \` <`，去掉外层标记后，只要内容在行首、首字符在这个集合里就转义。这时首字符其实是内层格式自己的标记，被转义后内层格式就失效了。
- 复现：
  - 纯函数（`/tmp/rev630e/u/off3.ts`）：
    - `***粗体***：说明` 取消斜体，得到 `\**粗体**：说明`。粗体没了，正文显示字面的 `*`。
    - `**~~甲乙丙~~**` 取消粗体，得到 `\~~甲乙丙~~`，删除线也没了。
  - `off2.ts`：段首、列表项、引用、有序列表、文档开头五种位置，每种 42 个顺序中有 30 个取消失败。
  - 浏览器 E2：真实点卡片按钮，段首得到 `\~~甲乙丙~~`，列表项得到 `- \~~甲乙丙~~`，两种格式按钮都不再按下，`f.current` 相同（会被自动保存）。
- 影响：世界观、设定里「**名称**：说明」这种行首加粗的写法很常见。
- 修改：只在去掉标记后这一行真的会变成块时才转义。可以在去掉标记后重新解析，比较该位置所在块的类型是否变化；或者按真实的块起始规则判断：`#{1,6}\s`、`>`、`[-+*]\s`、`\d+[.)]\s`、三个以上的 `` ` `` 或 `~`、分隔线、HTML 块开头。另外，属于其他未去掉节点的标记位置，一律不转义。
- 补 WU-06f：两两叠加后分别取消，覆盖段首、列表项、引用三种位置，正文与 `cellFormat` 各跑一遍；断言另一种格式仍按下、源码里没有 `\`。

**N2. 格内编辑锚点文字时光标跳到格首，评论展开时还会把文字写进正文**（即实现者留下的问题）
- 复现（`/tmp/rev630e/probe.test.ts` E3/E4，日志在 `run2.log`、`run3.log`）：在锚点文字中间依次输入「子丑寅」。

| 情形 | 结果 |
| --- | --- |
| 引文在别处没有重复，线程收起或展开 | 焦点留在格内，但第 2 个字起光标跳到格首：`唯子一词语` → `丑唯子一词语` → `丑寅唯子一词语`。锚点因引文对不上而变成孤儿评论。 |
| 引文在正文中也出现，线程收起 | 同样跳到格首：`丑寅甲子乙`。 |
| 引文在正文中也出现，线程展开 | 第 1 个字后焦点离开单元格，`activeElement` 是 BODY（E4 的 focusout 记录 `to:null`）。之后的字写进了表格前的正文，并替换掉一个换行：`前文甲乙文字。丑⏎| 名称 | 说明 |…`。`f.current` 相同，会被自动保存。 |
| 对照：在锚点末尾输入（锚点不被破坏） | 一切正常。 |

- 原因：
  1. 光标跳到格首：`widget.ts:354` 只在重画后格内仍有锚点时才恢复选区。锚点离开该格时，`paintCell` 会拆掉旧的 `<mark>` 并调用 `normalize()`，选区所在的文本节点随之消失，选区却没有恢复。
  2. 失焦：每按一个键，上层就重新解析锚点并重发线程（`LiveComments.tsx:62-70`）。锚点被解析到正文后，气泡块控件从表格后挪到表格前，CodeMirror 重新插入表格 DOM，有焦点的单元格随之失焦。
- 判断：发布前必须修改。按评论意见修改被评论的文字，正是格内编辑最常见的用法。世界观、文本设定里的短引文（人名、地名）很容易在正文中重复，所以「影响较小」的说法不成立。后果包括字序错乱、正文被改，而且会写入作品。
- 修改：
  1. `widget.ts:354`：条件改为只看 `keep`。只要 `paintCell` 改过该格的 DOM，就按渲染文字位置恢复选区。更好的做法是让 `paintCell` 返回是否改动了 DOM。
  2. `LiveComments.tsx:62-70`：`document.activeElement` 是本视图表格内的单元格时，`sendAnchors` 不派发，保持 `waiting = true`；在 `view.contentDOM` 上监听 `focusout`（捕获阶段），焦点离开表格后再补发一次。输入期间，`comments.ts:177-180` 已经把锚点映射过这些改动，格内高亮仍然正确，气泡也不会每按一个键就跳一次。
  3. 兜底：`widget.ts:724` 的 `commitCell` 派发后，以及 `paint` 中，如果先前有焦点的格仍在文档中、但已失去焦点，就把焦点还给它并恢复光标。`applyText` 在 `widget.ts:858` 已经这样做了，照搬即可。
  4. 补 WB-200e：引文在正文中重复，线程展开与收起各一遍，在锚点中间连续输入 3 个字。断言该格源码为 `甲子丑寅乙`、焦点在 TD、正文不变。

#### 建议修改

1. **整表结果没有结构校验**（`useSelectionAiLayer.tsx:102`）。模型如果不按要求、只返回新增的行，替换后原有的行全部丢失；单元格有 `rangeOutput` 的行列校验，整表没有。建议至少检查输出是一张表、表头列数相同；续写时行数不少于原表，否则给出 MISMATCH 并禁用替换。
2. **续写的基础说明对表格不合适**。`selection-ai.ts:21` 的「承接选中文字的最后一句往下写…约 300–600 字」仍然拼在 `CONTINUE_GUIDES` 前面。对单元格，会被理解成每格续写 300–600 字。建议按 `shape` 换掉基础说明，例如整表「在末尾续写 1–3 行」，单元格「每格续写一两句」。
3. **分屏撤销时表格和图表会重建两次**。`whileEditable`（`LiveMarkdownView.tsx:181-184`）切换只读 compartment，`TableWidget` / `DiagramWidget` 的 `eq` 比较了 `readOnly`，所以控件重建，E1 中 `tableSame` / `diagramSame` 都是 false。mermaid 会重新渲染两次，有一次闪烁，不影响数据。可以让控件依据单独的 facet 判断只读，或者接受现状。

### 测试运行

| 命令 | 结果 |
| --- | --- |
| `node --import tsx --test --test-force-exit --test-concurrency=1 tests/browser/markdown-live-ai.test.ts` | 23/23 通过，79 s |
| 同上，`markdown-live-format.test.ts` | 16/16 通过，41 s |
| 同上，`markdown-live-table.test.ts` | 37/37 通过，66 s |
| 同上，`markdown-live-comments.test.ts` | 15/15 通过，38 s |
| 同上，`markdown-live-split.test.ts` | 8/8 通过，36 s |
| 同上，`selection-ai.test.ts` | 30/30 通过，70 s |
| `ls tests/unit/markdown-live-*.test.ts \| xargs node --import tsx --test --test-force-exit`（7 个文件） | 68/68 通过 |
| `tests/integration/text-selection-ai.test.ts`（含 WI-12b） | 13/13 通过 |
| 上一轮探针复跑：`/tmp/rev630e/u/fmt.ts`、`fmt2.ts`、`cells.ts` | `fmt2` 只剩 2 种返回 null；`fmt` 各例两种格式都按下；`cells` 少格的行正确写回 |
| 新探针 `/tmp/rev630e/u/off.ts`、`off2.ts`、`off3.ts` | 行中间：取消全部正确；行首：每种位置 42 个顺序中 30 个失败（N1） |
| 新探针 `/tmp/rev630e/probe.test.ts`：E1（分屏撤销三种方式）、E2（行首取消）、E3/E4（格内失焦） | 见上文；日志 `run1.log`–`run3.log`，各用例日志在 `/tmp/rev630e/logs/` |

没有修改任何仓库文件。本次跑的用例不写证据截图（table 用例的截图只在内存中比较）。`tsconfig.tsbuildinfo` 的 mtime 是 21:00:14，这个文件已被 git 忽略，我没有运行 tsc，不清楚是谁写的。

### 落实

2026-12-12，第 7 期前端实施代理按 TDD 修复：先写用例并确认失败，再改代码。浏览器结果都是「浏览器模拟」口径。

必须修改：

- **N1（行首取消叠加格式时，另一种也丢掉，并写入反斜杠）**
  - 先写 WU-06f：段首、列表项、引用、有序列表四种位置，各两两叠加 42 种顺序后分别取消；格内（`cellFormat`）也两两叠加后分别取消。断言另一种格式仍按下、被取消的不再按下、源码没有 `\`、前缀不变；另断言真会成块时仍然转义（`**# 标题**`、`*- 项*`、`` `1. 甲` ``）。
  - 改代码前 WU-06f 失败，例如 `段首 bold+italic −italic: \**甲乙丙**后文`。
  - 修改 `formats.ts` 的 `unwrapNodes`：内容移到行首时，比较该位置去掉标记前后的块结构（新函数 `blockChain`：从该位置往上取所在的块节点链）。只有链变了，也就是这一行真的会变成标题、列表、引用、围栏等，才转义。
  - 结果：WU-06f 通过。审核探针 `off.ts` 200 种、`off2.ts` 240 种都是 `problems 0`；`off3.ts` 中 `***粗体***：说明` 取消斜体得到 `**粗体**：说明`，取消粗体得到 `*粗体*：说明`。原有 WU-01–WU-10，以及「清除代码 / 公式时转义」等用例仍通过。
- **N2（编辑格内锚点文字时光标跳到格首，评论展开时文字写进正文）**
  - 先写 WB-200e：引文在正文中也出现，线程展开（OPEN）与收起（AGREED）各一遍，在格内锚点「甲乙」中间连续键入「子丑寅」。断言：
    - 源码为 `| 甲子丑寅乙 |`。
    - 焦点在 TD。
    - 表格前的正文不变。
    - 离开表格（Esc）后锚点补发，重新解析到正文中的「甲乙」。
  - 改代码前，展开的情形复现了审核结果：`前文甲乙文字。丑寅| 名称 |…`，格内为 `甲子乙`。
  - 另加「WB-200e（续）」：引文不重复时连续键入，光标不跳到格首。
  - 修改：
    1. `widget.ts`：`paintCell` 返回是否改动了该格的 DOM。`paint` 重画有焦点的格时，只要 DOM 改了就按渲染文字位置恢复选区；原来要求重画后格内仍有锚点才恢复。组合输入期间不重画。
    2. `LiveComments.tsx`：本视图有表格单元格获得焦点时，`sendAnchors` 不派发，保持 `waiting`。编辑期间锚点由 `comments.ts` 随改动映射，格内高亮照常。在 `contentDOM` 上捕获 `focusout`，焦点离开表格后补发一次。
    3. 兜底：`commitCell` 派发后，如果该格仍在文档中但已失去焦点，就把焦点和光标还给它。`applyText` 原来已有同样处理。
  - 结果：WB-200e（两种状态）和「续」都通过；原有 WB-200 / WB-200c / WB-200d 不变，全部通过。

建议修改：

- **S1（整表结果的结构校验）**：已修改。
  - `textReplacement` 移到 `selection-ai/text-replacement.ts`，可以单测；`useSelectionAiLayer.tsx` 再导出它。
  - 整表结果须满足三条，否则提示「结果不是与原表同列数的完整表格，无法替换」并禁用替换：
    - 只有一张表（用 `pastedTable` 解析，且没有空行分隔出第二块）。
    - 表头列数与原表相同。
    - 续写时行数不少于原表。
  - 先写的 WU-97 因模块不存在而失败，改后通过；新增浏览器用例 WB-235d（整表续写只返回新行）通过。
- **S2（续写的基础说明按 `shape` 选）**：已修改。
  - `services/selection-ai.ts` 新增 `CONTINUE_BASES`：整表「承接表格已有的内容，在末尾续写 1–3 行……」，单元格「承接每个单元格已有的文字，每格续写一两句……」。文字仍用原来约 300–600 字的说明。
  - WI-12b 先补断言（「本次任务」中，文字含 300–600，整表、单元格不含，且分别含「1–3 行」「一两句」）并确认失败，改后通过。
- **S3（分屏撤销时表格、图表重建两次）**：未做，作为取舍登记在方案 §4.6「实施偏离」。
  - 要避免重建，需要让 `decorations.ts` 与表格、图表控件改用独立于 `EditorState.readOnly` 的只读判断。这会波及第 2–6 期的只读逻辑（单元格可否编辑、卡片、插入图表、编辑按钮），风险大于一次重绘。
  - 影响只是图表重绘时闪一下，不影响数据。

| 命令 | 结果 |
| --- | --- |
| `node --import tsx --test --test-force-exit --test-concurrency=1 tests/browser/markdown-live-ai.test.ts` | 24/24 通过（浏览器模拟） |
| 同上，`markdown-live-comments.test.ts` | 17/17 通过（单独连跑 4 次都通过；见下方说明） |
| 同上，`markdown-live-format` / `table` / `keys` / `split` | 16/16、37/37、13/13、8/8 通过 |
| 同上，`markdown-live-chrome` / `clipboard` / `diagram` / `fidelity` / `panels` / `typing` / `webkit` | 18/18、20/20、16/16、8/8、13/13、17/17、1/1 通过 |
| 同上，`selection-ai.test.ts`、`chapter-reader.test.ts` | 30/30、44/44 通过 |
| 同上，`text-selection.test.ts`、`text-selection-cards.test.ts` | 8/8、70/70 通过 |
| 同上，`revise-current-version`、`chat-message-tone-panels`、`preview-text-commands`、`workspace-surfaces`、`work-menu-items` | 25/25、7/7、16/16、7/7、21/21 通过 |
| 同上，`text-context-menu.test.ts`（`SHAKEINK_TEST_CHROMIUM` 指向 Chrome for Testing 1217） | 11/11 通过 |
| 单元（`markdown-live-*`、`selection-ai*`、`revise-current-version`、`composer-*`、`chapter-reader*`、`plot-template-library`、`command-scope`、`monaco-command-controller-review`、`clipboard-ipc`，经 `xargs`） | 234/234 通过 |
| 集成（`selection-ai-service`、`text-selection-ai`、`review-model-selection`、`local-template-library`） | 59/59 通过 |
| `npx tsc --noEmit` | 只有 `src/lib/sop/runner.ts:642` 的 2 个已知错误 |
| 探针 `/tmp/rev630e/u/fmt2.ts`、`fmt.ts`、`cells.ts`、`off.ts`、`off2.ts`、`off3.ts` | `fmt2` 只剩代码与公式互套 2 种；`off`、`off2` 都是 `problems 0`；`off3` 各例保留另一种格式、无反斜杠 |

说明：
- 按顺序跑全部浏览器文件时，`markdown-live-comments.test.ts` 的 WB-206 / WB-208 失败了一次。这条用例断言「一帧内的第二个值推迟到下一帧」，机器负载高时两个值可能落在不同的帧里。上一轮全量（本轮 N2 修改之前）也失败过一次。单独连跑整个文件 4 次，17/17 都通过。我没有修改这条用例，请主代理决定是否放宽它的计时前提。
- 用例 §6.3 已登记 WU-06f、WU-97、WI-12b 补断言、WB-200e（含「续」）、WB-235d；方案 §4.6「实施偏离」已补 N1、N2、S1、S2 与 S3 的取舍。
- 跑 `revise-current-version.test.ts` 重写了 `docs/629-revise-current-version-evidence/browser/` 下的截图，按主代理的说明不恢复。

主代理补充（2026-12-12）：WB-206 / WB-208「只读视图一帧内连续收到两次新值」在负载下偶发失败。原因是测试的前提，不是产品缺陷：`LiveMarkdownView.tsx:193-196` 中，上一次外部值留下的合并帧（`frame.current`）在负载下可能还没执行，于是第一个新值也被推迟。测试在两组 `setValue` 前各加一次 `await ctx.frames()`，从干净的帧开始，断言不变。单独运行 17/17（浏览器模拟）。

主代理补充 2（2026-12-13）：浏览器全量中 WB-206 / WB-208 又失败一次，这次方向相反（实际 `前言`、预期 `前#`）。原因：`setValue` 与读取文档分在两次 `evaluate` 中，负载下两次往返之间合并帧已经执行。改为在同一次 `evaluate` 中连续 `setValue` 并读取文档，断言不变。

## 真实环境缺陷修复

日期：2026-12-13。对象：`docs/630-markdown-wysiwyg-verification.md` §5 的 BUG-630-01–05。每条都先在浏览器夹具中写出复现用例并确认失败，再改产品代码，用例转为通过。未改 `node_modules`，未改 `ForeshadowPanel.tsx`（`docs/reuse-manifest.json` 无需更新）。新增与修改的用例登记在用例文档 §3 与 §6.3。真实 Electron 复验（WE-06、WE-07、WE-11、WE-12）待主代理重新构建后执行，本节结论只是浏览器模拟证据。

### BUG-630-01 图表块之后的行，点击落到别的位置

- **根因**：CodeMirror 测块控件高度时取其根节点 `getBoundingClientRect()`，也就是 border box（`@codemirror/view` 6.44.3 `measureVisibleLineHeights`，`dist/index.js:3428`），不计外边距。`.cm-md-diagram` 带 `margin: 10px 0`，每张图表让高度图少算 20 px，图表之后的行都画在比高度图低 20 px 的位置。实时预览打开时的 `.cm-md-diagram.preview`（`margin: 0 0 10px`）同样少算 10 px。
- **修复**：`live/diagram.ts` 的控件根节点 `.cm-md-diagram` 只负责留白（`padding: 10px 0`，实时预览为 `padding: 0 0 10px`），边框、圆角、底色和「编辑××」按钮移到根内新增的 `.cm-md-diagram-card`（`live.css:170-188`）。外观不变，留白计入根节点的 border box。
- **其他块控件**：表格（`.cm-md-table-wrap`，`padding: 12px 0`）、分隔线（`.cm-md-hr`，`padding` + `box-sizing`）、图片（行内控件）、评论气泡与 Composer（`.cm-live-comment`，React 内容的 `my-2` 在容器内）、块后图标行都没有外边距落在根节点外。新用例逐种实测，偏差都在 1 px 内，无需修改。
- **测试**：
  - 夹具新增 `lineProbe` / `assertLineProbe`（`tests/helpers/markdown-live-fixture.ts`），比较一行的绘制位置与高度图位置，并检查行中点的 `posAtCoords` 和真实鼠标点击都落在该行。
  - WB-178（`markdown-live-diagram.test.ts`）：1200 px 宽面板，在图表、表格、分隔线、图片下方各取一行，再打开图表源码，看实时预览下方的行。修复前失败（「drawn at 284, height map 264」）。
  - WB-209（`markdown-live-comments.test.ts`）：评论气泡、表格与图表后的图标行、Composer 下方的行。修复前同样偏 20 px（来自其上方的图表），修复后通过。

### BUG-630-02 安装形态中「线框图」不能渲染

- **根因**：Mermaid 12.4.1 的 `setBlockSizes` 无论日志级别，都会对 `child.size` 做 `JSON.stringify`（`blockDiagram-BEDRHYPZ.mjs:1633`）。`size.node` 是 d3 选择集，由 `d3select('[id="…"]')` 产生（:2096），它的 `_parents` 是 `[document.documentElement]`。Next 应用中 React 渲染 `<html>`，该元素带 `__reactFiber$…`，fiber 的 `stateNode` 又指回元素，于是序列化成环。浏览器夹具把 React 挂在 `#app` 上，`<html>` 没有这类属性，所以之前没有暴露。
- **修复**：`live/diagram.ts` 新增 `withSerializableRoot`，只包住 `mermaid.render`。渲染期间，`<html>` 上临时加一个不可枚举的自有 `toJSON`（返回 `"<html>"`），渲染结束（含抛错）后删除。若元素已有 `toJSON`，则不加。渲染本来就串行（`queue`），不会重叠。
  - 没有改用分离文档或隔离容器：块图的选择器是 `d3select` 全局查 `document`（:2095-2096），渲染容器换了也找不到节点，`_parents` 仍是 `<html>`。
  - 净化（`securityLevel: "strict"`、`dompurifyConfig`、`svgNodes`）、离线规则与渲染缓存都不变。
- **测试**：WB-162b（`markdown-live-diagram.test.ts`）。`setup` 在 `<html>` 上放与 React 同形的循环属性，并先断言 `JSON.stringify(document.documentElement)` 确实抛错。然后渲染五种模板与手写 gantt：修复前线框图显示「图表语法有误：Converting circular structure to JSON」，修复后六张都是 SVG，`<html>` 的自有属性只剩原来两个。WB-160–177 断言不变，全部通过。

### BUG-630-03 文末一次提交多行文字，前文图表块之间的空行被删

- **根因**：问题出在 CodeMirror 读取 DOM 的路径，与 `crlfInsert` 和块控件的 DOM 复用无关。
  - 可取消的 `insertText` 输入（Electron `webContents.insertText`、CDP `Input.insertText`）由 Chromium 直接改 DOM：把光标所在行拆成几个新的 `div`。（更正：输入法组合提交走不可取消的 `insertCompositionText`，不在此列，见下方「真实环境缺陷修复审核」M1 与其「落实」。）
  - 新行里文字节点的 `characterData` 变动没有对应的 tile，`readMutation`（`dist/index.js:7708`）把范围算成整篇文档 `0–len`，CodeMirror 于是从 DOM 重读全文。
  - 重读时 `DOMReader.readRange` 只在「块元素且前面没有刚换行」时补换行（:4165）。块控件 tile 的 `isBlock()` 为 false（:1831），读完控件后 `afterBreak` 仍为 false，下一行的 `div` 便不补换行。结果每个块控件（图表、表格、分隔线）之后的空行都丢了（两张表格因此合成一张），文末的空行也与新文字合并。
  - ⌘V 粘贴不走 DOM 编辑，所以正常。
  - 已在夹具中确认：五种模板、两张表格、两条分隔线、普通段落、CRLF 表格五种文档全部复现。`beforeinput` 的 `inputType` 为 `insertText`，`cancelable` 为 true，`data` 为整段文字。
- **修复**：`LiveMarkdownView.tsx` 新增 `multiLineInsert`（`EditorView.domEventHandlers` 的 `beforeinput`），条件是：`inputType === "insertText"`、可取消、不在组合输入中、`data` 含换行、视图可编辑、目标不在 `[data-live-widget]` 内（单元格由表格控件自己处理）。满足时 `preventDefault`，改为一次 `replaceSelection` 事务（`userEvent: "input.type"`，可一次撤销），不让浏览器改 DOM。单行键入和输入法组合（`insertCompositionText`，不可取消）仍走 CodeMirror 原路径。CRLF 文档插入的行仍由 `crlfInsert` 拆成真实行。
- **测试**：WB-36（`markdown-live-typing.test.ts`，6 条）。五种文档在文末用 CDP `Input.insertText` 提交 `"\n\n探针一行\n探针二行"`，断言源码只多这段文字（CRLF 文档为 `\r\n`）、`onChange` 同值、光标在插入文字之后、一次 ⌘Z 恢复。另一条测带选区的段落中提交多行文字。修复前 5 条失败。五种模板文档的首个差异与 Electron 报告的片段相同（流程图与时序图之间的 `"```\n\n```mermaid"` 变为 `"```\n```mermaid"`）。修复后 6/6 通过。

### BUG-630-04 图表源码打开时 Esc 不关闭，生成中还会停止对话

- **根因**：`live-escape.ts` 的层栈中从未登记 `kind: "diagram"` 的层，`keymap.ts` 的 `escapeLayer` 返回 false，Esc 落到全局 `ai.stop`。浏览器层 WB-250 / WB-254 用的是 `registerLiveLayer` 登记的替身层，掩盖了这一点。
- **修复**：`live/decorations.ts`。
  - `buildLive` 在图表以源码显示时（光标在块内），把块的首行起点到末行终点记入 `LiveDecorations.diagrams`。
  - 新增 `diagramEscape` 插件，每个视图登记一层 `diagram`：
    - `active`：焦点在 `.cm-content` 正文（不在控件内），且主光标在某个打开的图表源码中。只读视图不显示源码，因此不会有该层。
    - `close`：按方案 §4.9 把光标移到块后一行。块后没有行时，移到块前一行末尾。整篇只有这一块时，正文失焦。
  - 层的顺序沿用 `LIVE_LAYER_ORDER`，`diagram` 在最底层。
- **同类缺口核对**：链接地址行与标题、更多格式菜单（`SelectionToolbar.tsx:52`）、格式卡片（`useSelectionAiLayer.tsx:366`）、表格 ⋯ 菜单、单元格框选、单元格编辑（`table/widget.ts:980-982`）都已真实登记，WE-06 中也逐层关闭。没有同类缺口。
- **测试**（`markdown-live-keys.test.ts`）：
  - WB-250 改用真实层：打开真实图表源码，在源码中拖选出卡片，分别经「标题」菜单和「链接」地址行，Esc 依次关闭菜单或地址行、卡片、图表源码。图表源码关闭后，光标在块后一行，焦点留在正文。
  - 新增 WB-250b：源码首行、正文行、文末都由该层持有；图表在文末时的去向；只读视图无该层。
  - 新增 WB-252b（替身 `ai.stop`）：生成中 Esc 只关闭源码、不停止生成，再按一次才停止。
  - WB-254 改在真实图表源码中按 Esc。
  - 修复前 WB-250、WB-250b、WB-252b、WB-254 都失败，修复后通过。
  - 夹具中 WB-251 的 `input.cancel` 探针原本恒可用，会抢走链接地址框（`<input>`）中的 Esc。现加开关 `f.cancelSpy`，WB-250 关闭它，WB-251 断言不变。

### BUG-630-05 小编辑器的处理框把编辑器压扁并盖住下方字段

- **根因**：`.md-live-shell` 是 flex 列，编辑器根为 `flex: 1 1 auto; min-height: 0`。伏笔备注的外框由调用方定为 `h-40`（160 px，`ForeshadowPanel.tsx:351`），外侧插槽 `.md-live-outside` 也在这个外框里。处理框（约 300 px）插入后，编辑器让出全部高度，被压到约 2 px；处理框溢出外框，盖住「状态」与「触点链」。夹具 WB-240 的外框不固定高度，所以没有暴露。
- **修复**：只改 `LiveEditorChrome.tsx` 与 `live.css`。
  - `LiveEditorChrome` 用 `ResizeObserver` 记住插槽为空时编辑器根的高度，用 `MutationObserver` 监视插槽。插槽有内容（处理框或撤销条）时，在外框上设 `data-outside` 与 `--md-live-h`。
  - CSS 让外框 `height: auto`，编辑器根固定为 `--md-live-h`（`live.css:12-13`）。外框随插槽内容变高，后面的字段被推下去。
  - 插槽清空后，两个属性都移除，布局复原。≥ 300 px 的编辑器处理框仍在编辑器内，不受影响。
- **测试**：WB-240b（`markdown-live-ai.test.ts`）。真实 ForeshadowPanel，在伏笔备注中拖选，润色后检查：处理框在 `.md-live-outside`；编辑器保持 160 px；处理框在编辑器下方、在「状态」行与「触点链」之上；处理框上、中、下三点 `elementFromPoint` 都落在处理框内。替换后撤销条同样不压扁编辑器，点「撤销」清空插槽后布局复原。修复前失败（「editor keeps its height (160 → 2)」），修复后通过。WB-240 断言不变，通过。

### 测试运行（2026-12-13，Node 24.18.0，Chrome for Testing 1217，逐个文件 `node --import tsx --test --test-force-exit --test-concurrency=1`，浏览器模拟）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-ai` / `chrome` / `clipboard` / `comments` / `diagram` | 25/25、18/18、20/20、18/18、18/18 |
| `markdown-live-fidelity` / `format` / `keys` / `panels` / `split` | 8/8、16/16、15/15、13/13、8/8 |
| `markdown-live-table` / `typing` / `webkit` | 37/37、23/23、1/1 |
| `selection-ai`、`chapter-reader`、`text-selection`、`text-selection-cards` | 30/30、44/44、8/8、70/70 |
| `novel-import-semantic-native`、`work-menu-items` | 1/1、21/21 |
| 单元 `tests/unit/markdown-live-*.test.ts`（经 `xargs`） | 70/70 |
| `npx tsc --noEmit` | 无错误 |

未执行 `npm run build`；真实 Electron 的 WE-06、WE-07、WE-11、WE-12 待主代理重新构建后用 `scripts/verify-markdown-live-630.mjs` 复验。

## 真实环境缺陷修复审核

**审核对象与 mtime**（2026-12-13，只读，探针放在 `/tmp/rev630f/`）

| 文件 | mtime |
| --- | --- |
| `src/components/editor/live/diagram.ts` | 04:50:02 |
| `src/components/editor/live/LiveMarkdownView.tsx` | 04:52:29 |
| `src/components/editor/live/decorations.ts` | 04:55:38 |
| `src/components/editor/live/live.css`、`src/components/editor/LiveEditorChrome.tsx` | 04:58:42 |
| `src/lib/desktop/live-escape.ts` / `live/keymap.ts`（本轮未改） | 12-12 03:32:44 / 03:57:57 |
| `tests/helpers/markdown-live-fixture.ts` | 04:46:31 |
| `tests/browser/markdown-live-{diagram,typing,keys,ai,comments}.test.ts` | 04:49:40 / 04:51:57 / 04:57:46 / 04:59:11 / 04:49:09 |
| `docs/630-markdown-wysiwyg-code-review.md` | 05:16:43 |

这些文件都未纳入 git 跟踪（`??`），没有 git 基线可比，只能对照 v23 设计稿与源码审核。

### 结论

- **01、02、04 正确。** 未发现回归。
- **03 只修好了一半。** 可取消的 `insertText` 已修好。但输入法组合中提交多行文字（`insertCompositionText`，不可取消）仍会删掉块控件后的空行，同时抛出 CodeMirror 内部错误。修复说明中「输入法提交是可取消的 insertText」这一前提与实测不符。
- **05 对固定高度的调用方有效**（伏笔备注、伏笔内容、创作要求）。叙事规划视角的处理框仍被外框裁掉；在 flex 布局中，记录的高度会过时。

### 必须修改

**M1（BUG-630-03 残留）输入法组合中提交多行文字仍会损坏全文**

- **位置**：`LiveMarkdownView.tsx:112-122`。守卫 `!event.cancelable || event.isComposing || view.composing` 把组合输入整体放行，交回 CodeMirror 的 DOM 读取路径，而这正是本缺陷的根因路径。
- **复现（探针 P03a、P03d）**：文档为两张表格、一条分隔线和「末段」，光标在文末。依次执行 `Input.imeSetComposition({text:"zhong"})` 和 `Input.insertText("\n\n中一\n中二")`。
  - 事件记录：两次都是 `insertCompositionText`，`cancelable:false`，`composing:true`。
  - 结果：两张表格之间的空行、分隔线前后的空行都被删除。
  - P03d 的组合文字含换行时，结果为 `"…| 四 |\n---末段你\n你\n好"`：分隔线与末段合成一行，「你」重复一次。页面同时抛出 `Cannot read properties of null (reading 'dom')` 和 `Cannot destructure property 'tile' of 'u.pop(...)'`。
  - 对照：没有块控件的普通段落文档结果正确。
  - 会以这种方式提交多行文字的有：带多行自定义短语的输入法（搜狗、Rime 等），以及组合进行中调用 `webContents.insertText`。
- **修改方向（二选一）**：
  - 在 `beforeinput` 遇到 `insertCompositionText` 且 data 含换行时，记下组合起点和 data。之后的 `input.type.compose` 事务如果改动超出「组合起点到光标」，用 transactionFilter 改写为 `{from: 组合起点, to: head, insert: data}`。
  - 或者在 `@codemirror/view` 的 DOMReader 根部修复（`dist/index.js:4165` 块控件 tile 之后不补换行，`:1831` `isBlock()` 为 false），并向上游报告。
- **两种方案都需要**：
  - 在 WB-36 中补一条「组合中提交多行文字」的用例。
  - 更正修复说明和 `LiveMarkdownView.tsx:18` 注释中「an input method」的说法。
  - 若决定暂不修，必须记为已知限制。

**M2（BUG-630-05 同类，不是本次引入）叙事规划视角的处理框被外框裁掉**

- **位置**：`PlanningWorkspace.tsx:1228-1234` 调用 `MarkdownEditor` 时不传 className，外框为 `.proseEdit { height: 220px; overflow: hidden }`（`planning.module.css:282-287`）。外壳没有设定高度，编辑器按内容撑高，处理框落在外侧插槽，处在 220 px 之外。
- **复现（P05p）**：用同样的外框和一行文字润色。编辑器 1–113 px，处理框 121–423 px，外框 0–220 px。`elementFromPoint` 在处理框上、中、下三点的结果为 `[true,false,false]`，即「替换 / 放弃」按钮点不到（P05 长文本版中，放弃按钮的点击落空，处理框一直开着）。
- **另一后果**：文字超过 220 px 时，编辑器高 290 px，超出部分被裁掉，鼠标滚轮无法滚到。
- **修改方向**：
  - 给 `MarkdownEditor` 传 `className="h-[220px]"`，`.proseEdit` 去掉固定高度与 `overflow:hidden`（边框和圆角可以保留）。
  - 按 AGENTS.md 更新 `docs/reuse-manifest.json`。
  - 补一条用真实 PlanningWorkspace 的 WB-240 类用例。

### 建议修改

- **S1（05）记录的高度在 flex 布局中会过时。** 处理框打开期间，`--md-live-h` 固定不变（`LiveEditorChrome.tsx:242` 只在插槽为空时记录高度）。外壳若由 flex 定高（ProseView：`h-full` 放在 `min-h-0 flex-1` 里），`height:auto` 不起作用，因为 flex-basis 为 0。
  - P05 实测：容器 260 px 时，处理框 233–535 px 被裁掉，命中为 `[true,false,false]`。
  - 容器缩到 200 px 时，编辑器仍是 225 px，外壳只有 176 px，下方字段（176–200 px）盖在编辑器上。
  - 容器长到 700 px 时，编辑器仍是 225 px（P05f）。
  - 主题切换不改变几何（P05 open+ink）。
  - 处理框关闭后布局复原。
  - 建议：插槽有内容时同时观察外壳父元素并更新高度，或在 `data-outside` 下给外壳加 `flex: none`，或者只对固定高度的调用方启用。
- **S2（03）撤销分组。** `userEvent: "input.type"` 会和 500 ms 内的键入合并。P03b：先键入 `ab` 再提交多行文字，一次 ⌘Z 同时撤掉两者。这与原生键入的行为一致。WB-36「一次撤销」只测了提交前没有键入的情形。如果希望多行提交单独成为一步，可以加 `isolateHistory`。
- **S3（03）返回 true 会跳过 CodeMirror 内置的 `beforeinput` 处理。**
  - 被跳过的有：`index.js:5475-5476` 的 `compositionEnd` 清理、`insertingText` 记录，以及 `:5516-5518` 的 Safari 补发 compositionend。
  - 原因是 `view.composing` 定义为 `composing > 0`（`:8096`）。在 compositionstart 之后、第一次 DOM 变动之前，`composing === 0`，这个状态能通过守卫。
  - 建议把组件内的 `composition.current` 也加进守卫。
- **S4（02）收紧临时属性。** 可以只在块图（`block` / `block-beta`）渲染时加 `toJSON`。删除前先确认描述符仍是自己加的那一个，以免误删渲染期间别人设置的属性。`renderDiagram` 没有超时，Mermaid 一旦挂起，`toJSON` 会一直留着。不过队列在这种情况下本来就会卡住，这是已有问题。
- **S5（01）外观细节。**
  - v23 `style.css:307` 的 `.cm-md-diagram:hover` 也作用于实时预览卡片的边框色，实现中 `live.css:186` 用 `:not(.preview)` 排除了预览卡片。
  - 根节点上的双击监听（`diagram.ts:300`）现在也覆盖上下 10 px 的留白区。
  - 两处影响都很小，请确认是否有意为之。
- **S6（表格控件，不是本次引入）** 在单元格内用 `insertText` 提交 `"格甲\n格乙"`，结果为 `| 一格乙 格甲 |`，顺序颠倒（P03c）。本次的修复正确地排除了单元格，这是表格控件自身的问题。

### 测试与用例不符

- **WB-36（BUG-630-03）没有覆盖输入法组合路径。** 6 条用例都只用 CDP `Input.insertText`，没有组合态。修复说明把它称作「输入法提交」，但输入法实际走的是 `insertCompositionText`（P03a），补上这条用例目前会失败（见 M1）。
- **WB-240b（BUG-630-05）只测了伏笔备注（160 px）。** 伏笔内容（`h-64`，256 px，同样小于 300，走外侧插槽）、叙事规划、创作要求都没有覆盖。补充探针：创作要求类 `h-[210px]` 通过，外壳 210→520 px，下方字段被推下，三点命中都是 true；叙事规划不通过（M2）。
- **`lineProbe` 的局限。** `lineAt(indexOf(text))` 按子串匹配，不是按行首匹配。`domAtPos(line.from+1)` 遇到只有一个字的行会取到下一行。这两点不影响当前用例，但复用时容易出错。

### 确认无误

- **01**
  - 根节点只负责留白：`padding: 10px 0`，实时预览为 `0 0 10px`。卡片保留 `18px 20px` 内边距、边框、圆角和底色（`live.css:171-188`），与 v23 `style.css:298-308` 的盒模型一致。悬停区等于卡片的 border box，与原设计相同。
  - `lineProbe` 比较的是 `.cm-line` 的 `getBoundingClientRect().top` 和 `lineBlockAt().top + documentTop`，误差上限 1 px。这直接检验高度图与绘制位置是否一致，再加上 `posAtCoords` 和真实点击两项检查，能证明修复有效。修复前用例输出「drawn at 284, height map 264」。
- **02**
  - P02a（替身 Mermaid）：
    - 渲染期间 `JSON.stringify({h:<html>})` 得到 `"<html>"`；
    - 渲染抛错后 `<html>` 自有属性为 `[]`，`'toJSON' in` 为 false；
    - 两个编辑器同时渲染时最大并发为 1（`queue`，`diagram.ts:155-177`）。
  - P02a2：已有的自有 `toJSON`（值为 `MINE`）在渲染期间和渲染后都保留。
  - P02b：`<html>` 和 `<body>` 都带循环 fiber 时，另外 18 种图表（类图、状态图、ER、journey、pie、gitGraph、quadrant、xychart、sankey、requirement、kanban、packet、block、architecture、C4、timeline、radar、treemap）全部渲染为 SVG，`<html>` 的自有属性恢复为原来两个。
  - `src` 与 `desktop` 中没有其他代码序列化 `<html>`（grep `toJSON`、`JSON.stringify(document` 只命中无关代码）。
  - 「分离文档不可行」的理由属实：`d3select('[id=…]')` 全局查找，见 `blockDiagram-BEDRHYPZ.mjs:2096`；`size.node` 在 `:1963` 赋值，`JSON.stringify` 在 `:1633`。
- **03**
  - 守卫本身的逻辑正确：
    - 只读视图返回 false；
    - 控件内的事件被 `eventBelongsToEditor` 拦下（`index.js:5039-5041`，表格、评论控件的 `ignoreEvent` 返回 true），`closest('[data-live-widget]')` 是第二层保护；
    - `insertFromPaste`、`insertFromDrop`、`insertReplacementText` 不受影响。
  - 已实测确认：
    - 一次多行提交 `onChange` 只触发一次（P03b）；
    - 选区跨表格控件时替换正确（P03c）；
    - CRLF 文档由 `crlfInsert` 拆成真实行（WB-36 CRLF 用例通过）；
    - LF 文档用默认的 `\r\n?|\n` 拆行。
  - `allowMultipleSelections` 关闭，所以不存在多光标问题。
- **04**
  - 层的生命周期正确：每个视图登记一层，视图销毁时注销。P04b：初始 1 层，三次只读切换后仍为 1，20 次成对重挂载后为 2（对应 2 个视图），没有泄漏。
  - 层栈顺序与方案 §4.9 一致，`diagram` 在最底层（`live-escape.ts` `LIVE_LAYER_ORDER`）。
  - 与 `selectionAi.escape` 互斥：`liveSelectionAiEscapeAllowed` 配合 `useSelectionAiLayer.tsx:368`。
  - 栈空时 Esc 仍能到达 `ai.stop`：条件 `!liveEditorEscapeOwner()` 在 `ChatPanel.tsx:1692`，WB-252b 通过。
  - 光标规则：关闭后移到块后一行；块在文末时移到块前一行末尾；整篇只有这一块时正文失焦。WB-250 / 250b 覆盖这些情形。
  - P04a：选区起点在源码内、终点在块后时，层不激活，由 `simplifySelection` 收起选区并关闭源码，`stops` 为 0。
  - `f.cancelSpy` 没有削弱 WB-251：每个用例都新建浏览器上下文，WB-251 不改开关，末尾的对照断言 `inputCancels === 1`。应用里 `input.cancel` 只在控件带取消动作时可用（`input-commands.ts:124`），`DesktopCommandController.tsx:36` 没有传动作，所以 WB-250 把开关关掉与应用一致。
  - WB-254 输出「closed by Esc = true」。
- **05**
  - 固定高度的调用方正常：外壳长高，下方字段下移，处理框关闭后复原（WB-240b、P05 创作要求类）。
  - 文本设定（`min-h-[320px]`）不低于 300 px，处理框在编辑器内，不受影响。
  - 主题切换不改变布局。

### 测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件，`--test-concurrency=1`）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-diagram` | 18/18 |
| `markdown-live-typing` | 23/23 |
| `markdown-live-keys` | 15/15 |
| `markdown-live-ai` | 25/25 |
| `markdown-live-webkit` | 1/1 |
| `/tmp/rev630f/probe.test.ts` | 10/11。P05 叙事规划长文本版超时，即 M2 的现象 |
| `/tmp/rev630f/probe2.test.ts` | 3/4。P03d 表格版文档损坏并抛出页面错误，即 M1 |

日志在 `/tmp/rev630f/run-*.log`、`probe.log`、`probe2.log`。没有改动仓库文件，没有执行 `npm run build`。

### 落实

日期：2026-12-13。每条都先写出用例并确认失败，再修改。审核探针 `/tmp/rev630f/probe.test.ts`、`probe2.test.ts` 的 P03a、P03b、P03d 现在全部正确，无页面错误。叙事规划视角改动了 `PlanningWorkspace.tsx` 与 `planning.module.css`，`docs/reuse-manifest.json` 两条的 `currentSha256` 与 `reason` 已更新，WU-87 把 `planning.module.css` 加进改动文件表。

- **M1（输入法组合中提交多行文字）**：已修改，`live/LiveMarkdownView.tsx` 的 `multiLineInput`。
  - 组合路径：`compositionstart` 记下组合范围（当时的选区）。`insertCompositionText` 的 `beforeinput` 记下这次输入的文字，文字含换行即标记为多行组合。从那一刻到组合结束，这次组合的每个文字事务（`input.type*`）都由 transactionFilter 改写为唯一正确的改动：组合范围替换为输入的文字，光标在其后。范围在 filter 中随每个事务映射：组合文字并入块控件时 CodeMirror 的视图更新会中途失败，update listener 不会运行，所以不放在 listener 里。没有换行的组合照旧交给 CodeMirror。
  - 监听改为挂在 `.cm-content` 上的原生捕获监听：CodeMirror 自己的 `domEventHandlers` 会跳过目标在控件内的事件，而组合文字并入块后，浏览器可能从控件 DOM 内报告后续输入。从单元格开始的组合不跟踪，由表格控件自己提交。
  - 附带发现并修复（WB-37）：GFM 把紧贴表格的下一行当作表格的一行。该行一有文字就被表格控件吞掉，光标在 DOM 中失去位置，下一个键落到表格上方的空行，在该行组合输入还会抛出 CodeMirror 错误。`live/decorations.ts`：光标在表格最后一行，且该行还没有 `|` 时，这一行留作文字行；光标离开后照 GFM 成为表格的一行。
  - `LiveMarkdownView.tsx` 文件头注释与 `multiLineInput` 的说明已更正：可取消的 `insertText` 来自 `webContents.insertText`，输入法提交走不可取消的 `insertCompositionText`。本节上方 BUG-630-03 的根因说明已加更正。
  - 用例：
    - WB-36b（10 条）：五种文档各测两种组合，一种是先组合拼音再提交多行文字，另一种是组合文字本身含换行。断言输入事件确为 `insertCompositionText` / 不可取消 / 组合中。修复前 10 条全部失败，修复后全部通过。
    - WB-37：修复前失败。
- **M2（叙事规划视角的处理框被外框裁掉）**：已修改。
  - `PlanningWorkspace.tsx` 给讲述意图的 `MarkdownEditor` 传 `className="h-[218px]"`；`.proseEdit` 去掉 `height: 220px` 与 `overflow: hidden`，保留边框与圆角。编辑器 218 px 加边框共 220 px，与原样相同。
  - 用例：
    - WB-240e 用真实 PlanningWorkspace，经卡片菜单「编辑」打开视角。断言：编辑器 218 px；处理框在编辑器与「引用与讲述设置」之间，三点命中；「替换」可点并写入。修复前失败。
    - WB-240d：伏笔内容（`h-64`）。
- **S1（flex 定高的外壳中记录的高度会过时）**：已修改，`LiveEditorChrome.tsx` 与 `live.css`。插槽有内容时选两种方式之一：
  - grow（`data-outside`，原方式，加 `flex: none`）：调用方给外壳本身定了高。
  - fit（`data-fit`）：外壳由父元素定高（`h-full`）。判断方法是先按 grow 放置，若外壳因此溢出父元素，就改为 fit。fit 下外壳保持调用方的布局，编辑器让出空间（最低 96 px），全部由 CSS 完成，改变尺寸时没有会过时的值。
  - `LiveSelectionAi.tsx` 观察编辑器高度：打开期间跨过 300 px 时重新渲染处理框的位置。
  - 用例 WB-240f：外框 260 → 700 → 240 px。依次为下方（fit）、回到编辑器内距底 16 px 且编辑器填满、回到下方。关闭后编辑器填满外框。
- **S2（撤销分组）**：已修改。可取消的多行 `insertText` 带 `isolateHistory.of("full")`。WB-36c：键入 `ab` 后提交多行文字，一次 ⌘Z 只撤销这次提交。修复前失败。
- **S3（守卫遗漏组件自己的组合状态）**：已修改。守卫加上 `composing()`（`composition.current`）与组合跟踪状态。改为原生捕获监听后，不再跳过 CodeMirror 内置的 `beforeinput` 处理：`compositionEnd` 清理、`insertingText` 记录和 Safari 补发照常执行。
- **S4（临时 `toJSON`）**：已修改，`live/diagram.ts`。
  - 只在块图（`kindName` 为「线框图」，即 `block` / `block-beta`，跳过 frontmatter 与 `%%` 注释）渲染时加 `toJSON`。删除前确认描述符的值仍是自己的函数。
  - WB-162c：流程图渲染时没有 `toJSON`，线框图渲染时有；渲染中另设的 `toJSON` 在渲染后保留。
- **S5（外观细节）**：按设计稿修改。
  - 实时预览卡片悬停也变边框色：v23 `style.css:307` 作用于全部 `.cm-md-diagram`，原实现的 `:not(.preview)` 属于偏离。
  - 双击监听移到卡片上：v23 `diagram.js:148` 挂在卡片元素上，卡片外的留白不属于图表。
  - WB-163b 覆盖以上两点。
- **S6（单元格内多行文字顺序颠倒）**：已修改，`live/table/widget.ts`。单元格只有一行（README v11：其他粘贴文字作为一行进入该格），换行与粘贴、拖放一样变为空格。
  - 可取消的 `insertText` 在 `beforeinput` 中改为插入替换后的文字。
  - 输入法组合提交含换行时，在 `compositionend` 先把格内的 `<br>` 与块元素并成空格再提交。
  - WB-82d：`insertText` 与组合两种都得到顺序正确的「原文格甲 格乙」，一次撤销。修复前失败。
- **`lineProbe` 的局限**：已修改。改为按行首匹配找第一行；行元素取 `posAtDOM(el, 0) === line.from` 的 `.cm-line`，行未绘制时报错。WB-178、WB-209 断言不变，都通过。
- **真实 Electron WE-12 补充（处理框部分落在视口外）**：
  - v23 README 未规定这种情况。章节正文的处理框始终在编辑器内，`useSelectionAiLayer` / `SelectionAiPanel` 中也没有现成的滚动逻辑。
  - 现在由 `LiveEditorChrome` 处理：外侧插槽有内容、或高度增加时（处理完成后流式区由 160 px 变为 260 px），在下一帧对插槽调用 `scrollIntoView({ block: "nearest" })`，滚动容器只滚到处理框完整可见。
  - WB-240c：伏笔面板放在 560 px 高的外框中，把伏笔备注滚到容器底部附近再润色。断言：打开时容器滚动，处理框底边距可见底不超过 12 px；完成变高后又滚动一次，仍完整可见。修复前失败（超时）。

测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件 `--test-concurrency=1`，浏览器模拟）：

| 文件 | 结果 |
| --- | --- |
| `markdown-live-ai` / `chrome` / `clipboard` / `comments` / `diagram` | 29/29、18/18、20/20、18/18、20/20 |
| `markdown-live-fidelity` / `format` / `keys` / `panels` / `split` | 8/8、16/16、15/15、13/13、8/8 |
| `markdown-live-table` / `typing` / `webkit` | 38/38、35/35、1/1 |
| `selection-ai`、`chapter-reader`、`text-selection`、`text-selection-cards` | 30/30、44/44、8/8、70/70 |
| `novel-import-semantic-native`、`work-menu-items` | 1/1、21/21 |
| 单元 `tests/unit/markdown-live-*.test.ts`（含 WU-87） | 70/70 |
| `/tmp/rev630f/probe2.test.ts`、`probe.test.ts` 的 P03 各项 | 全部正确，无页面错误 |
| `npx tsc --noEmit` | 无错误 |

未执行 `npm run build`。真实 Electron 的 WE-06、WE-07、WE-11、WE-12 由主代理重新构建后复验。

## 真实环境缺陷修复复审

**审核对象与 mtime**（2026-12-13，只读，探针在 `/tmp/rev630g/`）

| 文件 | mtime |
| --- | --- |
| `src/components/editor/live/LiveMarkdownView.tsx` | 06:19:42 |
| `src/components/editor/LiveEditorChrome.tsx` | 06:02:33 |
| `src/components/editor/live/LiveSelectionAi.tsx` | 06:01:20 |
| `src/components/editor/live/live.css` | 05:56:44 |
| `src/components/editor/live/diagram.ts` | 05:53:17 |
| `src/components/editor/live/table/widget.ts` | 05:51:18 |
| `src/components/editor/live/decorations.ts` | 05:50:08 |
| `src/components/content/planning/PlanningWorkspace.tsx`、`planning.module.css` | 06:02:33 |
| `docs/reuse-manifest.json` | 05:57:37 |
| `tests/helpers/markdown-live-fixture.ts` | 05:54:02 |
| `tests/browser/markdown-live-{ai,diagram,table,typing}.test.ts` | 06:00:25 / 05:53:39 / 05:50:55 / 05:49:06 |

### 结论

- **已修好：** M1 的主路径（文末多行组合提交）、M2、S2、S3、S4、S5、S6 和 `lineProbe`。上一轮两个探针全部正确，没有页面错误。在段落、标题、列表、单元格、控件后的普通单行中文输入法输入（含取消、换候选、40 步长组合）都正确。
- **WB-37 引入了一个新问题：** 在紧贴表格的那一行上，输入法提交多行文字后组合状态会卡住。之后键入的字被丢掉，也不再触发 `onChange`（N1）。
- **WB-37 只修好了一半：** 这一行出现 `|` 后，旧问题照旧，字会落到表格上方（N2）。
- **S1 只解决了一部分：** 容器矮于约 400 px 时，fit 模式放不下处理框。`scrollIntoView` 还会滚动 `overflow:hidden` 的祖先，标题栏随之被移出可见区（N3）。

### 上一轮各条

| 项 | 结论 | 证据 |
| --- | --- | --- |
| M1 输入法组合中提交多行文字 | 主路径已解决；表格下一行仍有问题，见 N1 | `probe.log` 重跑：P03a 结果正确，`changes 1`。`probe2` 重跑：P03d tables / plain 都为 `true`，`f.current` 与文档一致。`probe-ime.log` G1：10 种位置的多行组合都正确 |
| M2 叙事规划视角处理框被裁掉 | 已解决 | `probe-scroll.log` B3：关闭时外框 220 px（编辑器 218 px 加 1 px 边框），`overflow:visible`，圆角 6 px；打开时外框 530 px，编辑器仍 218 px，关闭后回到 220 px。`docs/reuse-manifest.json` 中两条的 `currentSha256` 与 `shasum -a 256` 一致（`1ab5e50c…`、`979374…`）。WB-240e 通过 |
| S1 flex 定高外壳中高度过时 | 部分解决，见 N3 | `probe.log` P05 ProseView 类（外框 260 px）：打开后外壳 −96–129 px，编辑器 −96–0 px，整块滚出可见区；处理框 8–310 px，三点命中为 `[true,true,false]`。容器 700 px 时正确（P05f：编辑器 662 px，处理框在编辑器内，命中全为 true） |
| S2 撤销分组 | 已解决 | `probe.log` P03b 一次撤销后为 `…末段ab`；WB-36c 通过 |
| S3 守卫遗漏组件自己的组合状态 | 已解决 | `LiveMarkdownView.tsx:160` 加入了 `composing()` 和 `ime`。改为原生捕获监听后，CodeMirror 的 `handlers.beforeinput`（`@codemirror/view` `index.js:5473-5526`）照常执行 |
| S4 临时 `toJSON` | 已解决 | `diagram.ts:143-146` 只对块图添加，删除前核对描述符。P02a 渲染期间 `has:false`；P02a2 保留 `"MINE"`；P02b 18 种图表都渲染为 SVG，`<html>` 自有属性复原 |
| S5 悬停与双击 | 已解决，与设计稿一致 | `live.css:190` 的 `.cm-md-diagram-card:hover` 对应 v23 `style.css:307`。`diagram.ts:313` 把 dblclick 挂在卡片上，对应 v23 `diagram.js:148`（`wrap` 即卡片） |
| S6 单元格多行文字顺序颠倒 | 已解决 | `probe.log` P03c 为 `| 一格甲 格乙 |`。G1 单元格中组合提交 `格甲\n格乙` 得到「格甲 格乙」，之后键入正确。WebKit 结果相同（W1） |
| `lineProbe` | 已解决 | `markdown-live-fixture.ts:183-191` 改为按行首匹配，并按 `posAtDOM(el,0)===line.from` 找行元素 |

### 新问题

#### 必须修改

**N1：紧贴表格的行上，多行组合提交后组合状态卡住，之后的键入被丢掉，`onChange` 不再触发**

- **复现**（`probe-stuck.log`，「表格下一行」和「表格下一行短前缀」两个用例；`probe-ime.log` G1「紧贴表格下一行」的 `keyAfterMulti` 也是同一现象）：
  1. 文档为 `开头\n\n|表格|\n`，光标在文末。
  2. 先 `insertText("你好x长句")`，再依次组合 `ni` → `第一\n第二`，然后提交。
  3. 这次提交本身写对了。但事件记录里提交是一个**不在组合中的 `insertText`**，之后**没有 `compositionend`**。
  4. 此后键入 `y`、插入 `z`，文档都不变。`f.current` 一直停在 `…你好x长句`，多行文字没有报告给父组件。
  5. 失焦再聚焦后键入 `w`，同样无效。直到开始下一次组合，状态才恢复。
- **对照：** 普通段落中同样的操作有 `compositionend`，一切正常。
- **原因：**
  - 组合写入第一行后，光标移到了「第二」行。`decorations.ts:336` 的 `lazy` 条件随即不再成立，上一行按 GFM 并入表格控件。组合所在的 DOM 被替换，Chromium 放弃了这次组合。
  - `compositionend` 不到，`LiveMarkdownView.tsx:151-153` 不会清空 `ime`，所以 `ime.multi` 一直为 true。
  - 之后每个 `input.type` 事务都被 `:135-137` 改写成「把组合范围替换为同一段文字」，`eq(insert)` 只返回选区，键入就被吞掉了。
  - 包装组件的 `composition.current`（`:242`）也一直不清，所以 `:229-232` 不再报告 `onChange`。
- **修改方向：**
  - 给 `ime` 加兜底清理：遇到不在组合中的 `insertText` / `keydown`、`blur`，或者 `view.composing` 已为 false 而下一个用户事务到达时，结束这次组合。`composition.current` 也一并结束，并补报 `onChange`。
  - 或者在多行组合进行中，让 `lazy` 保持组合起点所在的行。
  - 补一条 WB-37 用例：表格下一行先有文字，再多行组合提交，然后键入。

**N2（WB-37 没修完）：表格下一行键入 `|` 后，字落到表格上方**

- **复现**（`probe-lazy.log`）：
  - L1：在表格下一行键入 `|`，再键入 `x`。`x` 落到「开头」之后，文档为 `开头\nx\n| 名 |…\n|`，光标 −36。
  - L1b：`a|b` 中的 `b` 同样落到表格上方。
  - G5：逐字键入 `| 五 | 六 |`，除第一个 `|` 外全部错位。
- **原因：** `decorations.ts:336` 的条件 `!last.text.includes("|")` 一旦不成立，这一行马上并入控件。光标在 DOM 中失去位置，这正是 WB-37 要修的现象。用源码习惯手敲新的一行表格，是最自然会出现 `|` 的场景。
- **修改方向：** 光标在这一行时一律保留为文字行，不再看有没有 `|`；光标离开后再按 GFM 处理。补一条逐字键入 `| 五 | 六 |` 的用例。

**N3（S1 残留，`scrollIntoView` 引入）：父元素定高且小于约 400 px 时，fit 放不下处理框，并且滚动了 `overflow:hidden` 的祖先**

- **复现**（`probe-scroll.log` B1，模拟 ProseView：`overflow:hidden` 的定高面板、50 px 标题栏、`flex-1` 主体、`h-full` 外壳）：
  - 面板 330 px 打开处理框后，`pane` 的 `scrollTop` 为 99（`overflow:hidden`）。标题栏移到 −98…−48，「生成样文」按钮被移出可见区；编辑器在 −48…48，处理框 56–358 px，仍超出面板底边。
  - 关闭后复原。
  - 面板 420 px、560 px 时，处理框在编辑器内，没有滚动，结果正常。
- **原因：**
  - `live.css:15` 规定 fit 模式下编辑器最低 96 px，处理框连同边距约 310 px，所以父元素小于约 406 px 时放不下。
  - `LiveEditorChrome.tsx:259` 的 `slot.scrollIntoView` 会滚动包括 `overflow:hidden` 在内的所有祖先。
- **修改方向：**
  - 不用 `scrollIntoView`，改为自己向上找 `overflow-y` 为 `auto` / `scroll` 的容器，只滚动这个容器。
  - fit 模式放不下时，让处理框在编辑器内或可视范围内，或让流式区内部滚动，保证「替换 / 放弃」可点。
  - 补一条 WB-240f 类用例：外框 330 px，带标题栏和 `overflow:hidden`。

#### 建议修改

- **filter 只按 userEvent 判断，会改写无关事务。** 多行组合进行中，任何 `input.type` 事务都会被改写（`LiveMarkdownView.tsx:129-138`）。G3 中，程序在 0 位置派发的 `X`（`userEvent:'input.type'`）被丢掉了。不带 userEvent 的事务和 `input.paste` 只做映射，不受影响。目前我没找到在组合中派发 `input.type` 的其他来源（表格单元格 `commitCell` 在 `widget.ts` 中派发的是另一个焦点），所以实际风险低。建议只改写改动范围与 `ime` 范围相交的事务。
- **复用台账中的视觉差异（不是本轮引入）。** `.proseEdit` 外框与编辑器各有一层 1 px 边框，现在编辑器占满 218 px（B3）。总高与 HEAD 一致；如果要逐像素对照 Web 版，请截图确认。

### 其他已确认无误

- **外部 value 同步：** 多行组合前段或多行文字设好之后到达的外部 value，都能正确合并，`f.current` 一致，光标在文末（G2 early、`probe-lazy.log` G2 late 都为 true）。
- **监听清理：** 10 次卸载 / 重挂载后，新增和移除的捕获监听各 30 个（每个视图 3 个），在册数量保持 5，没有泄漏（`probe-lazy.log` G4）。
- **WB-37 光标离开后的行为：**
  - 源码始终不变。
  - CRLF 表格下一行键入 `ab中`，结果正确；失焦后该行成为表格的一行 `["名值","甲1乙1","ab中"]`，文档不变（G5 crlf）。
  - `ab` 回车后 `cd`：`ab` 成为表格行，`cd` 为文字行（L2c），符合 GFM。
  - 单列表格中没有 `|` 的末行：未聚焦时为表格行，光标在该行时为文字行（G5 nopipe）。
- **WebKit（playwright webkit-2359，引擎参考）：** 文末多行 `insertText`、在段落 / 列表 / 表格下一行逐字键入、单元格多行 `insertText`，结果都正确，无页面错误（`probe-webkit.log` W1）。WebKit 无法模拟输入法组合，组合路径没有覆盖。用例文档 §3.16 规定的参考文件 `tests/browser/markdown-live-webkit.reference.ts` 不存在，仓库里只有 `markdown-live-webkit.test.ts`（WB-301，Chromium）。
- **处理框打开期间键入不滚动：** 伏笔面板中处理框打开时，在编辑器内键入和回车，所有滚动位置都不变（B2）；只在处理框完成、高度增加时滚动一次（`overflow-y-auto` 容器，74 px）。
- **planning-card-menu：** 失败 4 条，为 CM-02、CM-03、CM-06、CM-10，都与世界线事件菜单有关，与视角编辑器无关。数量与已知 HEAD 基线（4 条失败）一致；我没有在 HEAD 上重跑逐条核对名字。

### 测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件，`--test-concurrency=1`）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-typing` | 35/35 |
| `markdown-live-table` | 38/38 |
| `markdown-live-ai` | 29/29 |
| `markdown-live-diagram` | 20/20 |
| `markdown-live-panels` | 13/13 |
| `planning-card-menu` | 6/10，失败 CM-02/03/06/10，数量与 HEAD 基线一致 |
| `planning-worldline-workspace` | 31/31 |
| `work-menu-items` | 21/21 |
| `chat-message-tone-panels` | 7/7 |
| `markdown-live-webkit` | 1/1 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `/tmp/rev630f/probe2.test.ts` 重跑 | P03d 两项正确；P05p / P05f 处理框可点 |
| `/tmp/rev630f/probe.test.ts` 重跑 | P02–P04 都正确；P05 ProseView 类 260 px 仍被裁掉（N3） |
| `/tmp/rev630g/probe-ime.test.ts` | G1 共 11 种位置中 10 种全部正确，「紧贴表格下一行」的 `keyAfterMulti` 失败（N1）；G3 发现改写无关事务（建议项） |
| `/tmp/rev630g/probe-lazy.test.ts`、`probe-lazy2.test.ts`、`probe-stuck.test.ts` | 复现 N1 和 N2 |
| `/tmp/rev630g/probe-scroll.test.ts` | B1 330 px 复现 N3；B2、B3 正常 |
| `/tmp/rev630g/probe-webkit.test.ts` | W1 五项都正确 |

日志在 `/tmp/rev630g/run-*.log` 和 `/tmp/rev630g/probe-*.log`。没有改动仓库文件，没有执行 `npm run build`。

### 落实

日期：2026-12-13。每条都先写出用例并确认失败，再修改。复审探针 `/tmp/rev630g/probe-stuck`、`probe-lazy`、`probe-lazy2`、`probe-scroll`、`probe-ime` 重跑全部通过。S 系列三个用例在 `y`、`z`、失焦后的 `w` 和新组合之后，文档与 `f.current` 都一致；L1、L1b、G5 的字都在该行；G3 中 `input.type` 事务照常生效；B1 330 px 时面板（`overflow:hidden`）不滚动，标题栏仍在。

- **N1（紧贴表格的行上组合状态卡住）**：已修改，从两处入手。
  - 根因处理（`live/decorations.ts`）：新增 `typedLineField`，记下作者开始键入的那一行。由键入或删除事务设定，光标留在从该行起的连续非空行内时保持。多行组合提交把光标移到下一行，起点不变；光标离开即清除，单纯移动光标不会设定它。表格最后几行从该起点到表格末尾在光标处于其中时一律留作文字行。于是组合所在的 DOM 不再被表格控件替换，Chromium 照常发出 `compositionend`（S 系列事件记录中可见）。
  - 兜底（`live/LiveMarkdownView.tsx`）：浏览器丢弃组合而不发 `compositionend` 时，以下任一情况结束组合跟踪，并调用 `finishComposition` 补报 `onChange`：
    - 组合范围内出现不带 `.compose` 的 `input.type` 事务；
    - 不属于组合的 `keydown`（`keyCode` 不是 229）或 `beforeinput`；
    - 焦点离开正文；
    - 包装组件这一侧，`view.composing` 已为 false 时到达的非组合用户事务。
  - 用例：
    - WB-37b（长、短前缀两条）：修复前失败。
    - WB-37d：用合成的 `compositionstart` 与含换行的 `insertCompositionText` 模拟被丢弃的组合，验证兜底。去掉兜底时失败。
- **N2（表格下一行键入 `|` 后字落到表格上方）**：已修改。
  - 留作文字行的条件不再看有没有 `|`，只看光标是否在 `typedLineField` 所记的范围内。
  - 附带发现并修复（WB-37e、WB-37f）：表格在文末、光标在控件末端时，该位置在 DOM 中没有落点，键入的字会落到表格上方的空行。分两种情况处理：
    - 光标是移动过去的（⌘↓，新增 `movedField`：只有选区变化的事务设为 true，改动文档的事务设为 false）：最后一行留作文字行。
    - 刚在文末插入或粘贴整张表格：表格照常渲染（v6，WB-91/92 依赖这一点）。此后的单字 `insertText` 由 `LiveMarkdownView.tsx` 的 `atTableEnd` 识别，改为事务写入。
    - 我第一版对这两种情况都把最后一行留作文字行，WB-91/92 因此失败：刚插入的表格最后一行不再是单元格。已改为上面的方式。
  - 用例：WB-37c 逐字键入 `| 五 | 六 |`，每个字后检查源码与光标，离开后成为表格的一行「五六」。修复前在第二个字就失败。WB-37e、WB-37f 修复前失败。
- **N3（父元素定高且矮于约 400 px）**：已修改。
  - 不再用 `scrollIntoView`。`LiveEditorChrome.tsx` 的 `revealSlot` 向上找第一个 `overflow-y` 为 `auto` / `scroll` 且确实可滚动的祖先，只滚动它，并保证插槽顶边不被滚出可见区；`overflow:hidden` 的祖先不会被滚动。
  - fit 模式下（`live.css`）插槽为可收缩的 flex 列，处理框随之收缩，流式区最低 40 px、在内部滚动。处理框的标题行和底部的「放弃 / 重试 / 替换」始终在调用方的框内。
  - 用例：WB-240g 用 ProseView 类面板，`overflow:hidden`、330 px、50 px 标题栏。修复前失败（面板被滚动）。WB-240c、WB-240f 断言不变，通过。
- **建议：只改写与组合相关的事务**：部分采纳。
  - 不带 `.compose` 的 `input.type` 事务，只有在 `compositionend` 之后且触及组合范围时才改写；其余（命令、程序派发）只做映射。WB-36d 修复前失败。
  - 带 `.compose` 的事务仍然一律改写。我先实现了「只改写触及范围的事务」，结果 WB-36b 的 CRLF 用例失败：CodeMirror 读 DOM 得出的错误改动可以完全落在组合范围之外，这正是本缺陷的表现，所以不能按范围放行。
- **§3.16 WB-300**：用例文档已更正为「参考文件未建立、WB-300 未执行」。
  - 原因：共用夹具的键入、按键与输入法都经 CDP，WebKit 没有 CDP，需要另写一套输入层。
  - 复审探针 W1 在 WebKit 中做过 5 项参考，结果正确，组合输入未覆盖。台账不能据此记 WB-300 通过。

测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件 `--test-concurrency=1`，浏览器模拟）：

| 文件 | 结果 |
| --- | --- |
| `markdown-live-ai` / `chrome` / `clipboard` / `comments` / `diagram` | 30/30、18/18、20/20、18/18、20/20 |
| `markdown-live-fidelity` / `format` / `keys` / `panels` / `split` | 8/8、16/16、15/15、13/13、8/8 |
| `markdown-live-table` / `typing` / `webkit` | 38/38、43/43、1/1 |
| `selection-ai`、`chapter-reader`、`text-selection`、`text-selection-cards` | 30/30、44/44、8/8、70/70 |
| `novel-import-semantic-native`、`work-menu-items`、`planning-worldline-workspace` | 1/1、21/21、31/31 |
| `planning-card-menu` | 6/10。失败的 CM-02 / 03 / 06 / 10 与复审记录、HEAD 基线相同，都是世界线事件卡片 `aria-expanded` 的断言，与视角编辑器和 `.proseEdit` 无关 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `/tmp/rev630g/probe-stuck`、`probe-lazy`、`probe-lazy2`、`probe-scroll`、`probe-ime` | 3/3、8/8、3/3、5/5、15/15，各项输出正确 |
| `npx tsc --noEmit` | 无错误 |

未执行 `npm run build`。

## 真实环境缺陷修复第三轮审核

**审核对象与 mtime**（2026-12-13，只读。探针和日志在 `/tmp/rev630h/`。没有改动仓库文件，没有执行 `npm run build`）

| 文件 | mtime |
| --- | --- |
| `src/components/editor/live/LiveMarkdownView.tsx` | 07:19:49 |
| `src/components/editor/live/decorations.ts` | 07:19:12 |
| `src/components/editor/live/live.css` | 07:01:49 |
| `src/components/editor/LiveEditorChrome.tsx` | 07:00:02 |
| `tests/browser/markdown-live-typing.test.ts` / `markdown-live-ai.test.ts` | 07:19:28 / 07:02:12 |
| `docs/630-markdown-wysiwyg-test-cases.md` | 07:23:59 |
| 其余（`LiveSelectionAi.tsx`、`diagram.ts`、`table/widget.ts`、`markdown-live-fixture.ts`） | 与上一轮相同 |

### 结论

- **上一轮的问题已修好：** N1、N2 的原复现和 N3 都已解决。上一轮的建议已部分采纳，验证无误。指定的 6 个浏览器文件和单元测试全部通过。
- **组合结束兜底没有问题：** 我在 12 种位置上用 229 键序列、换候选、Shift、数字选词、标点提交、取消做了探针。组合中途没有误结束，`onChange` 每次提交恰好一次。
- **`revealSlot` 与 fit 模式：** 各调用方在 260 px 及以上，标题和「放弃 / 重试 / 替换」都可点，`overflow:hidden` 的祖先不会被滚动。
- **两个必须修改的问题，都在表格最后一行附近：**
  - **M1：** 光标落在表格控件末端或控件内部时，在 DOM 中没有位置。输入法组合会写到表格上方，提交的字丢失，`rewrite` 筛选器抛出 `RangeError`。普通键入在非文末的情况下同样落到表格上方。之后再按一次退格，整张表格被删掉。
  - **M2：** 用退格把表格下一行并回最后一行后，`typedLineField` 的起点不在行首。表格控件只替换到行中间，`|` 单独显示成一行。在这里用输入法，CodeMirror 抛错，源码多出字和空行。
- 中文用户的主要输入方式是输入法，所以这两条要先改。

### 上一轮各条

| 项 | 结论 | 证据 |
| --- | --- | --- |
| N1 表格下一行多行组合后状态卡住 | 已解决 | `rerun-rev630g-probe-stuck.log`：三个用例的事件记录都有 `compositionend`。`y`、`z`、失焦后的 `w`、新组合都写入了，`f.current` 与文档一致 |
| N2 键入 `\|` 后字落到表格上方 | 原复现已解决；WB-37f 附带的修复不完整，见 M1 | `rerun-rev630g-probe-lazy.log`：L1 `\|x`、L1b `a\|b` 都在该行，`inWidget:false`；G5 逐字 `\| 五 \| 六 \|` 每步都正确 |
| N3 矮容器中处理框被裁、滚动 `overflow:hidden` | 已解决（200 px 有残留，见建议 S1） | `rerun-rev630g-probe-scroll.log` B1 330：只有 `cm-scroller` 滚动 28，标题栏在 1–51，处理框在 186–313，面板为 0–330。`probe-slot.log`：prose / world / setting 在 260、330、480、800 px 时三个按钮都是 `ok`，`hdrTop` 都为 0 |
| 建议：只改写与组合相关的事务 | 部分采纳，验证无误 | `rerun-rev630g-probe-ime.log` G3：`input.type`、无 userEvent、`input.paste` 三种都是 `final ok true` |
| `/tmp/rev630f` 探针 | P02–P04 正确；P05 ProseView 类 260 / 200 px 三点命中全为 true | `rerun-rev630f-probe.log`。「Planning-like」合成用例超时，前两轮也同样超时（220 px 的 `overflow:hidden` 盒子里，拖选目标不可见），不是产品问题。`probe2` 全部正确 |

补充：G4 的计数变成「添加 0、移除 30」。移除 30 次等于 10 次卸载乘以 3 类事件。源码 `LiveMarkdownView.tsx:194-196` 用同一个函数、同一个 capture 参数添加和移除，没有泄漏。添加为 0 是探针按 `cm-content` 类过滤造成的计数问题，我没有深究。

### 新问题

#### 必须修改

**M1：光标在表格控件末端或内部，没有 DOM 落点。输入法写到表格上方并丢字，筛选器抛 `RangeError`；普通键入在非文末同样错位；再按一次退格会删掉整张表格**

复现（每一步都记录了 `state.selection.main.head` 和 DOM 光标对应的位置 `domHead`）：

1. **输入法，文末：** 文档为 `开头\n\n`，光标在文末，`insertText` 一张整表，再组合 `n` → `ni` 并提交「你」。
   - 结果为 `开头\nn\n| 丙 | 丁 |…| 三 | 四 |x`：拼音 `n` 留在表格上方，「你」丢失。
   - 页面报错两次 `RangeError: Position 40 is out of range for changeset of length 39`。
   - 来源：`probe-table.log` T5 insertText end，`probe-stack.log` end-insert。
2. **同一现象的其他入口：**
   - 文末表格下一行键入 `ab`，退格 3 次，并回最后一行（T1 end）。
   - 文末键入 `ab`、回车、`cd`，再 ⌘Z（`probe-undo-ime.log`：撤销后 `head 42` 而 `domHead 3`，组合后为 `开头\nn\n…`，并有 `RangeError`）。
   - 只有表头的表格在文末，⌘↓ 后组合（T6 header-only）。
   - 原生粘贴整表到文末（T5 paste end）。
3. **普通键入，非文末：**
   - 文末表格下一行键入 `ab`，⌘←，退格把 `ab` 并入最后一行。此时 `head 39`、`domHead 3`，键入 `x` 后为 `开头\nx\n| 名 | 值 |…| 乙1 |ab`（`probe-real.log` R2 end）。
   - `ab`、回车、`cd` 后按 ← 三次回到 `ab` 行末。此时 `head 42`、`domHead 3`，`x` 落到表格上方。文中、文末都这样（R3 end / mid）。
   - 原因之一：回车产生的新空行让 `typedLineField` 清空（`decorations.ts:411`，空行结束这段连续行）。`ab` 随即成为表格行，← 就进入控件内部。`probe-bs2.log` 中回车后 DOM 已是 `[TABLE 名值/甲1乙1/ab]`。
4. **连带后果：** R1 end 在 `ab` 上连按退格。第 3 次时光标显示在表格上方（`domHead 3`），第 4 次文档变成 `开头\n\n`，整张表格一键删除。原因是表格控件属于原子范围（`decorations.ts:164`）。用编程方式把光标放到控件内的行首后退格，结果相同（`probe-bs.log` programmatic：`tableLost true`）。

原因：

- `atTableEnd`（`LiveMarkdownView.tsx:123-129`，在 `:183-187` 使用）有两个限制：
  - 只处理可取消的 `insertText`。输入法的 `insertCompositionText` 不能取消，浏览器直接在表格上方的行里组合。
  - 只处理光标在文末的情况。
- `movedField` / `typing`（`decorations.ts:342-344`）覆盖不到这些情况：撤销、退格并行、回车后再按 ←。
- 单行组合的分支 `:149` 设 `ime.to = ime.from + 文字长度`，它假定组合文字就在 `ime.from` 处。实际文字写在了表格上方，`ime.to` 于是超出文档长度，下一次 `:139` 的 `mapPos` 抛出 `RangeError`。这个异常在 `transactionFilter` 中，那次更新整个丢失。

修改方向：

- 统一一条规则：编辑时主光标落在顶层表格正文行（分隔行之后）的范围内，或落在控件末端，就从光标所在行到表格末尾都留作文字行。
- 如果要保留 WB-91/92 依赖的「刚插入的表格照常渲染」，就在 `keydown`（229 也算）或 `compositionstart` 时，在浏览器建立组合 DOM 之前，先派发效果把这一行显示为文字行。CodeMirror 处理 `keydown` 的时机早于 `compositionstart`。
- `:139` / `:149` 不再假定组合文字的位置。至少把 `ime` 的范围钳到文档长度以内，不让筛选器抛异常。
- 补用例：
  - 输入法版的 WB-37e / 37f / 37b（文末插入整表后组合、并行后组合、⌘Z 后组合），断言没有页面错误。
  - 退格把下一行并入最后一行后键入（文末、文中各一条）。
  - 回车后按 ← 回到上一行行末再键入。
  - 并行后再退格，表格不被整块删除。

**M2：`typedLineField` 的起点映射到行中间，控件只替换半行，`|` 单独成行；在这里用输入法，CodeMirror 抛错并写坏源码**

复现：

1. **R2 mid（`probe-real.log`，`probe-stack.log` mid-join）：**
   - 文档为 `开头\n\n<表格>\n\n后文`。在表格下的空行键入 `ab`，⌘←，再退格。
   - 聚焦时 DOM 为 `["开头","",[TABLE],"|ab","后文"]`：最后一行末尾的 `|` 和 `ab` 显示成单独的文字行。
   - 再组合 `n` → `ni` 并提交「你」，得到 `| 甲1 | 乙1 |x你ab\nb\n\n后文`，多出一行 `b` 和一个空行。
   - 页面报错 5 次 `TypeError: Cannot read properties of null (reading 'dom')`，位置在 CodeMirror 的 `addComposition`。
2. **T1 mid / T1 mid-crlf（`probe-table.log`）：**
   - 在表格下的空行键入 `ab`，退格 3 次（第 3 次并行）。并行后 DOM 有一行 `|`。
   - 之后键入 `x` 正确，但组合「你」后为 `…乙1 |x你\ni\n\n后文`。CRLF 文档相同，并且有同样的页面错误。
3. **R1 mid：** 第 3 次退格后出现 `|` 行；第 4 次退格删掉了这行源码中的 `|`（`| 甲1 | 乙1 \n后文`），而表格控件仍然显示完整的「甲1 / 乙1」。聚焦时的显示与源码不一致。

原因：

- `decorations.ts:404` 是 `tr.changes.mapPos(start, -1)`。退格删掉起点前面的换行时，起点被映射到上一行行尾。
- `:419` 的 `inRun(at)` 成立，所以不重新取行首。
- 文中这一行后面还有行（`后文` 也成了表格行），所以 `:342` 的 `typing` 成立。
- `:344` 把 `lazyFrom` 设为这个行中间位置，`:345` `b = lazyFrom - 1`，`:348` `replace(a, b)` 于是只替换到行中间。

修改方向：

- 起点一律取 `doc.lineAt(s).from`。
- 起点所在行不是正文行（是表头或分隔行）时清空。
- 只在行首处切分控件。
- 补用例：文中「键入 → ⌘← → 退格」之后，依次键入、组合、再退格；断言 DOM 中没有半行，也没有页面错误。

#### 建议修改

- **S1（N3 残留，低）：** fit 模式在 200 px 时（prose / world / setting 类布局）处理框只剩约 40–46 px，三个按钮的中心落在裁切区外（`probe-slot.log`：`covered:paper`），「替换」点不到。260 px 时正常。窗口最小高度为 580（`desktop/main/index.ts:1077`），这三个调用方的实际高度大概率高于这个阈值。如果要兜底，可以在空间不够时让编辑器的 96 px 下限（`live.css:15`）让出空间，或给 `.md-live-outside` 一个包含底栏的最小高度。

### 其他已确认无误

- **组合结束兜底**（`LiveMarkdownView.tsx:172-175`、`:263`），见 `probe-ime3.log`：
  - 覆盖 12 种位置：段落、文首、标题、圆点后、复选框后、行内公式后、图片后、分隔线后、图表后、表格下一行、表格下已有字、两表之间的空行。
  - 每个位置先做 30 步组合，每步之前发一个 229 键；再用 229 的 ArrowDown 换 3 次候选；组合中按一次 Shift；最后用 229 的 Enter 提交。
  - 结果：组合期间 `onChange` 为 0 次，提交后恰好 1 次；取消为 0 次；数字选词 1 次；「的」加全角逗号为 2 次（两次独立提交）。文档全部正确，没有重复报告。
- **始终改写 `.compose` 事务：** 我构造不出合法的 `.compose` 事务落在组合范围外、因而被改坏的情况。原因如下：
  - 编辑器只有单选区（`extensions.ts` 没有启用 `allowMultipleSelections`，CodeMirror 默认关闭），CodeMirror 把组合文字复制到多个光标的分支不会出现。
  - 组合期间外部 value 会延后应用（`:218`）。
  - 命令、同步和评论派发的事务都不带 `.compose`。
  - M1 中的 `RangeError` 来自单行分支对范围的记账（`:149`），与 `.compose` 改写无关。
- **只读与分屏：**
  - 只读视图聚焦后按 ⌘↓、⌘A，表格保持 2 行控件，没有文字行（T9）。
  - 分屏左侧在表格下键入 `ab|c`，右侧渲染为 `[["名","值"],["甲1","乙1"],["ab","c"]]`，与 marked（GFM）一致（T9b）。
- **外部 value 同步：** 键入中途在文首插入、改写已键入的行、删除已键入的行，之后的键入都在光标处（T8）。
- **两表之间只隔一个空行：** 在空行上键入后，第二张表按 GFM 并入第一张，离开后与 marked 一致；删掉键入的内容后恢复为两张表（T7）。
- **模板插表：**
  - `md.table` 插入后焦点在表头格，↓ 离开到表下的空行，之后的键入、组合、`|` 都在光标处。文末、文中、紧接另一张表时都正确（T5 md.table ×3）。
  - `text.paste` 粘贴整表后的键入和组合也都正确（R4）。
- **方向键：** 一行键入中，←、→、↑、↓ 之后的键入都在光标处（T3）。
- **撤销 / 重做：** 文中撤销、重做后键入正确（T4 mid）；文末撤销后见 M1。
- **离开后的渲染：** 每个探针失焦后都把渲染出的表格与 marked（GFM）对照，全部为 `GFM-OK`。
- **处理框打开时键入不滚动：** 在编辑器仍然可见的高度（480 / 800 / 900 px），外层容器都不动。在 300–330 px 的 grow 模式（创作要求类、伏笔内容、叙事规划）中，处理框显示后编辑器已整体移出可见区，此时在看不见的光标处键入，CodeMirror 会把光标滚回可见区。这是正常的光标跟随，不算缺陷。

### 测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件，`--test-concurrency=1`）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-typing` | 43/43 |
| `markdown-live-table` | 38/38 |
| `markdown-live-panels` | 13/13 |
| `markdown-live-ai` | 30/30 |
| `markdown-live-keys` | 15/15 |
| `markdown-live-clipboard` | 20/20 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `/tmp/rev630g` 探针 stuck / lazy / lazy2 / scroll / ime 重跑 | 都正确（`rerun-rev630g-*.log`） |
| `/tmp/rev630f` probe / probe2 重跑 | 正确；「Planning-like」合成用例超时，与前两轮相同 |
| `probe-table` | 10 项错位，6 个用例有页面错误（M1、M2） |
| `probe-real` / `probe-bs` / `probe-bs2` / `probe-undo-ime` / `probe-stack` | 复现 M1、M2，并取得异常栈 |
| `probe-left` | 文中空行上按 ← 后键入，字落在 DOM 光标所在的空行上（可见位置），未计为缺陷 |
| `probe-ime3` | 12 种位置全部正确 |
| `probe-slot` | 260 px 及以上全部可点；200 px 见 S1；3 个合成小高度用例因拖选目标不可见而超时（探针限制） |

日志在 `/tmp/rev630h/run-*.log` 和 `/tmp/rev630h/probe-*.log`。

### 落实

日期：2026-12-13。按审核要求，不在上一版上再打补丁，表格最后几行的处理整体换成一条规则。先写出用例并确认失败（WB-38 系列 11 条中有 10 条失败；WB-38g 修复前已通过，留作回归保护），再修改。第三轮探针 `/tmp/rev630h/probe-table`、`probe-real`、`probe-bs`、`probe-bs2`、`probe-undo-ime`、`probe-stack`、`probe-ime3` 重跑全部通过，没有页面错误；所有记录中 `head` 与 `domHead` 一致；没有单独的 `|` 行；`tableLost` 都为 false。

- **单一规则（M1、M2）**，在 `live/decorations.ts`。
  - 规则：编辑器有焦点、主光标在顶层表格的正文行范围内（分隔行之后）或在表格末端时，从光标所在行到表格末尾都显示为源码行（`cm-md-table-src`）。切分只在行首处；表格控件只保留上面的行。没有正文行的表格，在光标位于其末端时整体显示为源码。
  - 规则只看选区状态，⌘↓、鼠标、撤销、退格、方向键都适用。光标一到那里，装饰就已就位，早于任何按键或组合开始。
  - `typedLineField`、`movedField`（`decorations.ts`）与 `atTableEnd`（`LiveMarkdownView.tsx`）已删除，仓库中不再有引用。
  - 新增 `tableCaret` 筛选器：光标不会停在表头行或分隔行内部（表格起点与第一行正文之间）。这些位置是控件内部，在 DOM 中没有落点。向前移动时光标挪到第一行正文（或无正文的表格末端），向后移动时挪到表格前一行的行末。
  - 结果：
    - 退格不会整块删除表格：光标前的字总在源码行里，原子范围只包含控件保留的那些行。
    - 退格并行后，切分点仍在行首，不再出现半行。
- **组合期间冻结装饰**：`revealField` 增加 `composing`。`compositionstart` 时（浏览器建立组合 DOM 之前）冻结光标相关的装饰，CodeMirror 应用提交之后再解除。这样多行组合不会因为光标移到下一行而重新切分表格、替换掉组合所在的 DOM。兜底：不带 `.compose` 的输入、删除，或失焦，都会解除冻结。
- **`ime` 范围钳位**：`rewrite` 筛选器每次使用前都把 `ime.from` / `ime.to` 钳到文档长度以内，单行分支的 `ime.to` 也钳到新文档长度，筛选器不会再抛 `RangeError`。
- **与 v6「表格始终渲染」的冲突**：按要求以规则为准，已登记在用例 §6.3。
  - 文末刚插入整张表格时，光标在表格末端，于是最后一行显示为源码。
  - WB-37f 改为断言「表头渲染、最后一行为源码、离开后整表渲染」。
  - WB-91/92 在插入后先按 ⌘↑ 把光标移出表格，再把单元格滚入可见区后点击，断言不变。
- **S1（200 px）**：已修改，`live.css`。fit 模式下编辑器的最低高度改为 `clamp(40px, 100% - 140px, 96px)`，处理框流式区的最低高度改为 0，标题行和按钮让流式区先收缩。WB-240h（200 px 面板）修复前失败。WB-240f / 240g 断言不变，通过。
- **新增用例**（`markdown-live-typing.test.ts`，每条都由夹具断言没有页面错误）：
  - WB-38：文末插入整表后组合。
  - WB-38b：只有表头的表格在文末，⌘↓ 后组合。
  - WB-38c：文末、文中各一条，退格并行后键入、组合、连续退格。断言 DOM 光标位置、整行绘制、表格保留。
  - WB-38d：回车后按 ← 回到上一行行末再键入、组合，文末、文中各一条。
  - WB-38e：⌘Z 后组合，文末、文中各一条。
  - WB-38f：连按 8 次退格不整块删除表格，文末、文中各一条。
  - WB-38g：按 ↑ 逐行经过表格。
  - 共用辅助函数 `carets`、`caretInDom`、`wholeLines`、`imeCommit`。`imeCommit` 照真实 Chromium，每步组合前先发一个 229 键。

测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件 `--test-concurrency=1`，浏览器模拟）：

| 文件 | 结果 |
| --- | --- |
| `markdown-live-ai` / `chrome` / `clipboard` / `comments` / `diagram` | 31/31、18/18、20/20、18/18、20/20 |
| `markdown-live-fidelity` / `format` / `keys` / `panels` / `split` | 8/8、16/16、15/15、13/13、8/8 |
| `markdown-live-table` / `typing` / `webkit` | 38/38、54/54、1/1 |
| `selection-ai`、`chapter-reader`、`text-selection`、`text-selection-cards` | 30/30、44/44、8/8、70/70 |
| `novel-import-semantic-native`、`work-menu-items`、`planning-worldline-workspace` | 1/1、21/21、31/31 |
| `planning-card-menu` | 6/10。失败的 CM-02 / 03 / 06 / 10 与前两轮及 HEAD 基线相同，都是世界线事件卡片 `aria-expanded` 的断言 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `/tmp/rev630h` 探针 table / real / bs / bs2 / undo-ime / stack / ime3 | 25/25、8/8、8/8、2/2、1/1、1/1、12/12，无页面错误，`head` 与 `domHead` 全部一致 |
| `npx tsc --noEmit` | 无错误 |

未执行 `npm run build`。

## 真实环境缺陷修复第四轮审核

**审核对象与 mtime**（2026-12-13，只读审核。探针和日志在 `/tmp/rev630i/`。没有改动仓库文件，没有执行 `npm run build`。审核期间 mtime 没有变化）

| 文件 | mtime |
| --- | --- |
| `src/components/editor/live/decorations.ts` | 08:23:46 |
| `src/components/editor/live/LiveMarkdownView.tsx` | 08:20:36 |
| `src/components/editor/live/live.css` | 08:32:15 |
| `src/components/editor/live/table/widget.ts` | 05:51:18（与上一轮相同） |
| `tests/browser/markdown-live-typing.test.ts` / `-ai` / `-panels` | 08:25:56 / 08:28:30 / 08:39:07 |

### 结论

- **上一轮各条已解决：** M1、M2 的原复现和 S1 都已解决。指定的 8 个浏览器文件和单元测试全部通过。
- **单一规则本身运行正常：** 在下面这些位置，`head` 与 DOM 光标一致，键入正确，没有页面错误，性能也正常：表格正文行、表格末端、表格下一行，以及列表和引用中的表格。
- **还有两个必须修改的问题：**
  - **N1：** 表格被切分时（光标在正文行或表格末端），第一次点击单元格会丢失。焦点落到 `BODY`，键入的字丢失，卡片不出现，框选也不成立。方案 §4.7 写的是「点击单元格编辑不受影响」，与实际不符。
  - **N2：** 光标停在表格的第一个位置（`t.from`）时没有 DOM 落点。键入的字落到表格下方。用输入法时，拼音留在源码里，CodeMirror 抛出 `TypeError`。表格占满整篇文档时，字直接丢失。⌘A 后键入也不能替换整篇文档。
- **建议修改一条：** 组合异常中断后，只移动光标不会解除冻结（S-a）。

### 上一轮各条

| 项 | 结论 | 证据 |
| --- | --- | --- |
| M1 控件末端或内部没有落点 | 原复现已解决。同类问题在表格起点仍然存在，见 N2 | `rerun-rev630h-probe-table.log` 25/25，没有 `# note` 不一致行，没有页面错误；`probe-real` 8/8；`probe-undo-ime` 1/1；`probe-stack` 1/1；`probe-ime3` 12/12。<br>但 `rerun-rev630h-probe-bs.log` 的 click 变体不一致：退格后 `head 3`（正好是表格起点），`domHead 0`，键入 `x` 得到 `x开头…`，字落在文首。落实中「所有记录中 `head` 与 `domHead` 一致」这句不成立 |
| M2 半行和单独的 `\|` 行 | 已解决 | `rerun-rev630h-probe-bs.log` 8 条都是 `tableLost false`；`probe-bs2` 2/2；`probe-table` 中没有单独的 `"\|"` 行 |
| S1 200 px 时按钮点不到 | 已解决 | `rerun-rev630h-probe-slot.log`：prose / world / setting 在 200 px 时「放弃 / 重试 / 替换」都是 `ok`。task 200、task 260、foreshadow 300 三条失败与上一轮相同，都是 `timed out: panel`（探针限制） |
| `/tmp/rev630g` 探针 | 全部通过 | ime 15/15、lazy 8/8、lazy2 3/3、scroll 5/5、stuck 3/3、webkit 1/1 |
| `/tmp/rev630f` 探针 | 与前几轮相同 | probe 10/11（P05 Planning-like 超时，前三轮相同），probe2 4/4 |

### 新问题

#### 必须修改

**N1：表格被切分时，第一次点击单元格丢失（焦点落到 BODY，键入丢失，卡片和框选都不出现）**

复现见 `probe-click.log`、`probe-click2.log`、`probe-sel.log`、`probe-detach.log`。

1. 文档为 `开头\n\n` 加三行正文的表格，光标在文末。此时最后一行显示为源码，符合规则。
2. 用鼠标点击表头「名」或单元格「甲1」。
   - `activeElement` 为 `BODY`，`card false`，整张表重新渲染。
   - 键入 `x` 后文档不变，字丢失。
3. 光标在第 2 行行首时点击「甲1」，或光标在第 1 行内时点击「值」，结果相同。
4. 在单元格之间拖选（`D cell range drag while split`）：没有选中任何格，焦点为 `BODY`。
   - 对照：光标在「开头」时同样拖选，有 4 格 `in-range`，焦点在 `TD`。
5. 走纯鼠标路径（先点击最后一行源码，再点击单元格）同样复现。第二次点击才生效（`2nd first click active BODY`，`second click active TD`）。

原因，事件顺序见 `probe-detach.log`：`content blur, hasFocus=false` → `cell focus` → `cell detached, active=BODY`。

- 焦点移到单元格后，`revealField.focused` 变为 false，`editing` 随之为 false（`decorations.ts:205`）。
- 于是规则不再生效（`:387`），控件的源码从「上面几行」变成整张表（`:390-392`）。
- `TableWidget.eq` 不相等（`widget.ts:298`），`updateDOM` 也因源码不同返回 false（`widget.ts:302-308`）。CodeMirror 重建控件 DOM，刚获得焦点的单元格被移除。

现有用例绕开了这个场景：

- WB-91/92 在点击前先按 ⌘↑，把光标移出表格（`markdown-live-panels.test.ts:230-232`）。
- 没有一条用例覆盖「切分状态下点击单元格」。

修改方向：

- 在切分表格的单元格上 `mousedown` 时，先把光标移出表格，让整表渲染。
- 再用控件已有的 `pendings` 机制（`widget.ts:591-593`）把焦点和插入点交给重建后的对应单元格。
- 不能只让规则在单元格获得焦点时保持切分。那样控件的 `source` 只含上面几行，卡片的删除表格（`widget.ts:627-631`）、删列、互换和 AI「整张表格」目标都只作用于上面几行。
- 补用例：
  - 光标在表格末端和正文行时，点击表头和正文单元格，断言焦点在 `TD`、卡片可见、键入写回该格。
  - 切分状态下拖选单元格。
  - 去掉 WB-91/92 的 ⌘↑ 绕行。

**N2：光标停在表格起点 `t.from` 时没有 DOM 落点：键入落到表格下方，输入法写坏源码并抛错，整篇只有表格时字丢失，⌘A 后键入不能替换整篇**

复现见 `probe-start.log`、`probe-sel.log`、`probe-nav.log`、`rerun-rev630h-probe-bs.log`。每种情况都记录了 `head` 和 DOM 光标位置。

1. **能到达表格起点的操作：**
   - 文首是表格时按 ⌘↑。
   - 文首表格的下一行按 ↑。
   - 文中表格上方的空行按 →。
   - 点击表格左上边缘（bs click）。
   - 这些操作的结果都是 `head` 为表格起点（0 或 4），DOM 光标却在表格后的空行（50 或 54）。
2. **键入：**
   - 结果为 `A\nx\n段落`，字落在表格下方。
   - 期望的是字落在 `head` 处。对照之下，⌘↑ 后按回车由命令处理，换行确实插在 0 处，所以键入与命令的行为不一致。
3. **输入法：** 组合 `n` → `ni` 并提交「你」。
   - 结果为 `A\n你\ni\n\n段落`，拼音 `i` 留在源码里。
   - 文中的情况，表格多出「你」和「i」两行，离开后渲染与 GFM 不一致。
   - 4 个用例共有 5 次以上页面错误：`TypeError: Cannot read properties of null (reading 'dom')`、`Cannot destructure property 'tile' of 'u.pop(...)'`。
4. **整篇只有表格：** ⌘↑ 后键入 `x` 或用输入法，文档不变，字丢失。
5. **⌘A 后键入：** 选区为 0 到文末，键入 `x`。
   - 「only table」时只替换了最后一行，结果为 `…| 甲2 | 乙2 |\nx`。
   - 「table first」时只替换了表格后的文字，表格保留。
   - 撤销能恢复原文。
6. **连带后果：** 在表格起点出错一次之后，即使撤销恢复了原文，`probe-nav` 下一步在第 50 位（表格下一行）用输入法，结果把「段落」整行删掉并留下 `i`。同一位置在新挂载的页面上正常（`probe-ime-stops.log` 24/24）。

原因：

- `tableCaret` 用 `head <= t.from` 跳过了表格起点（`decorations.ts:170`）。
- `tableSourceFrom` 在 `head === span.from` 且表格有正文行时返回 -1（`:149`），于是整表渲染，块控件从 `t.from` 开始。这个位置在 DOM 中没有落点。
- 表格在文首时，向后移动没有目标，`:172` 回退到 `end`。
- 现有用例没有覆盖这里：WB-38g 判断「光标在控件内」用的是 `h>a&&h<b`，排除了 `h === a`（`markdown-live-typing.test.ts:530` 起），所有用例的表格也都不在文首。

修改方向：

- 把 `t.from` 也算作表格内部。向前移动时挪到第一行正文（或无正文表格的末端），向后移动时挪到 `t.from - 1`。
- 表格在文首时需要定一条规则，例如挪到第一行正文。在表格上方插入文字已经可以用 ⌘↑ 加回车完成。
- 主选区非空且某一端落在表格控件的边界或内部时（⌘A、Shift 选区），键入和组合应改由 CodeMirror 事务替换选区，不能交给被截短的 DOM 选区。
- 补用例：文首表格配合 ⌘↑、↑、点击后的键入和组合；文中表格上方空行按 → 后键入；文首表格时 ⌘A 后键入和组合。都断言没有页面错误。

#### 建议修改

**S-a：组合没有收到 `compositionend` 时，只移动光标不会解除冻结，于是 M1 重现**（`probe-freeze.log` E3、`probe-freeze-e3b.log`）

1. 光标在「开头」，派发一个 `compositionstart`，之后没有 `compositionend`。
2. 按 ⌘↓ 到文末表格的末端。此时 `head 63`、`domPos 3`，整表仍按冻结时的位置渲染。
3. 键入 `x`，结果为 `开头\nx\n| 名 |…`，字落在表格上方。

原因：

- 冻结只在三种情况下解除：非组合输入、删除、失焦（`decorations.ts:53`）。
- `multiLineInput` 已经把非 229 的 `keydown` 当作组合中断的信号（`LiveMarkdownView.tsx:167`），冻结没有用这个信号。

我没能在真实 Chromium 上触发没有 `compositionend` 的情况：取消、失焦、组合中按方向键、多行提交都会正常解除（E0–E2、E4、E5 正确）。所以这一条列为建议。修改方向：在 `pressSync` 中，非 229 的 `keydown` 或 `mousedown` 时也解除冻结。

### 其他已确认无误

- **Shift 选区跨表格**（`probe-sel.log`）：
  - 向下的 `head` 依次为 `[3,64,65,67]`，向上为 `[64,3,2,0]`。选区文字包含整张表，键入替换选区正确，离开后渲染与 GFM 一致。
- **拖选**：
  - 从「开头」拖到「后文」得到 1–66。从最后一行源码向上拖得到 61–1。拖选期间不重新排版，之后键入正确。
- **⌘A**：
  - 表格在文末时，键入和组合都正确。
  - 只要文首是表格，键入（`key` 变体）都会出错，见 N2；这几条的输入法变体正确。
- **撤销 / 重做**：
  - 文末、文中第 2 行各一条，经过 z、z、⇧z、⇧z、z 后 DOM 光标与 `head` 一致，之后键入和组合都正确。
- **输入法：**
  - 在多表格文档中，向下和向上导航能到达 24 个位置，每个位置新挂载后组合都正确，没有页面错误（`probe-ime-stops.log` 24/24）。
  - 这些位置包括表头行（`只 | 表头`）的上下两行，以及列表和引用中的表格行。
- **列表和引用中的表格：** 不受规则影响，保持 `cm-md-table-src` 源码样式。逐行键入正确，离开后渲染与 GFM 一致（`probe-nav.log`，`many key render GFM-OK`）。
- **`ime` 钳位：** 所有探针中都没有再出现 `RangeError`。
- **冻结：** 组合取消、失焦后再聚焦、组合中按 ↑、表格末端多行提交之后，切分都跟随光标逐行移动，键入和组合正确（E0–E2、E4、E5）。
- **性能**（`probe-perf.log`，12 行 × 4 列，每格带粗体）：
  - 逐行派发选区并强制布局，每行 0.8–3.7 ms。对照的纯段落为 0.5–0.9 ms。
  - 真实按键往返 30–34 ms（包含两帧），没有长任务。
- **与此前一致，不是本轮回归：** ↓ 从表格上方会越过整表，↑ 从源码行会越过上面仍在控件里的行（`probe-nav.log`：a1、b1、c1 都没有经过）。这是 CodeMirror 块控件的默认行为。但因为 N1，用键盘进入这些行之后，第一次点击单元格也会失败。

### 测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件，`--test-force-exit --test-concurrency=1`）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-typing` | 54/54 |
| `markdown-live-table` | 38/38 |
| `markdown-live-clipboard` | 20/20 |
| `markdown-live-keys` | 15/15 |
| `markdown-live-panels` | 13/13 |
| `markdown-live-ai` | 31/31 |
| `markdown-live-comments` | 18/18 |
| `markdown-live-fidelity` | 8/8 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `/tmp/rev630h` 重跑 | table 25/25、real 8/8、bs 8/8、bs2 2/2、stack 1/1、undo-ime 1/1、ime3 12/12、left 6/6、slot 23/26（3 条超时，与上一轮相同） |
| `/tmp/rev630g` 重跑 | ime 15/15、lazy 8/8、lazy2 3/3、scroll 5/5、stuck 3/3、webkit 1/1 |
| `/tmp/rev630f` 重跑 | probe 10/11（Planning-like 超时，与前几轮相同）、probe2 4/4 |
| `probe-click` / `probe-click2` / `probe-detach` | 复现 N1：4 种点击都失败，卡片按钮不可见；对照正常；第二次点击才生效 |
| `probe-start` | 复现 N2：14 条中 4 条有页面错误；键入错位或丢失 |
| `probe-nav` | N2（文首表格）；其余位置的键入正确 |
| `probe-sel` | Shift、拖选、撤销 / 重做正确；⌘A 见 N2；切分状态下框选见 N1 |
| `probe-ime-stops` | 24/24 |
| `probe-freeze` / `probe-freeze-e3b` | E0–E2、E4、E5 正确；E3、E3b 见 S-a |
| `probe-perf` | 见上文性能一项 |

日志在 `/tmp/rev630i/rerun-*.log`、`/tmp/rev630i/run-*.log`、`/tmp/rev630i/probe-*.log`。

### 落实

日期：2026-12-13。先写出用例并确认失败：新增 14 条中 12 条失败。「点击表格左上边缘」那条修复前已通过，那次点击并没有落到表格起点。之后再修改。

- **N1（切分状态下第一次点击单元格丢失）**：已修改，`live/table/widget.ts`。
  - 单元格 `mousedown` 时，若控件的 `source` 短于源码中的整张表（由 `syntaxTree` 求表格末行，即处于切分状态），先 `preventDefault`，把这次按下记入已有的 `pendings`（同一格、按下点的坐标、是否可能拖选），再让正文失焦。
  - 失焦后规则不再生效，整表重新渲染。新控件在恢复阶段聚焦同一格，用 `caretRangeFromPoint` 把插入点放在按下处，并接上拖选状态，于是后续的 `mousemove` 照常形成单元格框选。
  - 单元格获得焦点期间不再保持切分，卡片的整表操作（删除表格、删列、互换、AI 整张表格）作用于整张表。
  - 用例：
    - WB-38h（光标在末端 / 第二行正文，点击表头 / 正文，共 4 条）：断言焦点在所点的格、整表渲染、卡片出现、键入写入该格。
    - WB-38i：切分状态下拖选得到 2×2，焦点在锚点格。
    - WB-91/92 去掉 ⌘↑ 绕行，改为插入两行正文的表格，在切分状态下直接点击单元格，断言不变（登记在 §6.3）。
- **N2（表格起点没有 DOM 落点）**：已修改。
  - `decorations.ts` 的 `tableCaret` 把 `t.from` 也算作表格内部：
    - 向前移动时挪到第一行正文（没有正文的表格挪到末端）；
    - 向后移动时挪到 `t.from - 1`；
    - 表格在文首时，两个方向都挪到第一行正文。在表格上方插入文字仍可用 ⌘↑ 加回车，命令在 0 处插入。
  - 筛选器不再要求已获得焦点：`focus()` 之后立即设置的选区，比 CodeMirror 报告焦点（10 ms 后）来得早。复审探针 C 的「programmatic 0」就是这种情况，修改前仍有页面错误。
  - 主选区非空、且有一端落在顶层表格的范围内（⌘A、Shift 选区）时，可取消的 `insertText` 改由 CodeMirror 的 `replaceSelection` 处理（`LiveMarkdownView.tsx` 的 `selectionTouchesTable`）。跨行选区上的组合，由 CodeMirror 在 `compositionstart` 时先删除选区。
  - 用例：
    - WB-38j：文首表格，⌘↑ / ↑ / 点击边缘之后键入并组合。
    - WB-38k：文中上方空行按 →。
    - WB-38l：只有表格、文首表格，⌘A 后键入与组合。
    - WB-38m：只有表格，⌘↑ 后键入与组合。
    - WB-38g 的判断改为 `h >= a && h < b`。
- **S-a（组合未结束时冻结不解除）**：已修改。`pressSync` 中，非 229 的 `keydown` 或 `mousedown` 都会解除冻结（`view.composing` 为真时不解除）。WB-38n 修复前失败。
- **探针**：`/tmp/rev630i` 的 click、detach、start、nav、sel、freeze、ime-stops 重跑全部通过，没有页面错误。
  - probe-nav 记录的 `many↑ / two↑ stopped at 26`：文首表格时，↑ 停在第一行正文（26），这正是上面定的文首规则，不是缺陷；探针仍按旧行为预期回到 0。
  - `many↓` 的「正文行未经过」：↓ 从表格上方越过整张表，这是 CodeMirror 块控件的默认行为。审核已注明不是回归，本轮未改。

测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件 `--test-concurrency=1`，浏览器模拟）：

| 文件 | 结果 |
| --- | --- |
| `markdown-live-ai` / `chrome` / `clipboard` / `comments` / `diagram` | 31/31、18/18、20/20、18/18、20/20 |
| `markdown-live-fidelity` / `format` / `keys` / `panels` / `split` | 8/8、16/16、15/15、13/13、8/8 |
| `markdown-live-table` / `typing` / `webkit` | 38/38、67/67、1/1 |
| `selection-ai`、`chapter-reader`、`text-selection`、`text-selection-cards` | 30/30、44/44、8/8、70/70 |
| `novel-import-semantic-native`、`work-menu-items`、`planning-worldline-workspace` | 1/1、21/21、31/31 |
| `planning-card-menu` | 6/10。CM-02 / 03 / 06 / 10 与前几轮及 HEAD 基线相同，都是世界线事件卡片 `aria-expanded` 的断言 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `/tmp/rev630i` 探针 click / detach / start / nav / sel / freeze / ime-stops | 10/10、1/1、14/14、7/7、15/15、7/7、24/24，无页面错误 |
| `/tmp/rev630h` 探针 table / real / bs / bs2 / undo-ime / stack / ime3 | 25/25、8/8、8/8、2/2、1/1、1/1、12/12 |
| `npx tsc --noEmit` | 无错误 |

未执行 `npm run build`。

## 真实环境缺陷修复第五轮审核

**审核对象与 mtime**（2026-12-13，只读审核。探针和日志在 `/tmp/rev630j/`。没有改动仓库文件，没有执行 `npm run build`。审核期间下列源码与用例的 mtime 没有变化）

| 文件 | mtime |
| --- | --- |
| `src/components/editor/live/decorations.ts` | 11:05:15 |
| `src/components/editor/live/LiveMarkdownView.tsx` | 10:57:54 |
| `src/components/editor/live/table/widget.ts` | 10:55:53 |
| `src/components/editor/live/live.css` | 08:32:15（与上一轮相同） |
| `tests/browser/markdown-live-typing.test.ts` / `-panels` | 10:57:06 / 10:59:34 |

### 结论

- **上一轮各条：** N1、N2、S-a 的原复现都已解决。指定的 8 个浏览器文件和单元测试全部通过。
- **还有一个必须修改的问题：**
  - **N3：** 表格被切分时，右键单元格后焦点落到 `BODY`。之后右键菜单里的粘贴、纯文本粘贴、全选都会失败，并弹出「文本菜单操作未完成，请重新选择后重试」。
  - 原因是 N1 的交接只处理左键（`widget.ts:538` 的 `e.button !== 0` 直接返回）。
- **建议修改两条：**
  - **S-b：** 切分状态下按 Tab，焦点落到 `BODY`，之后键入的字丢失。
  - **S-c：** 文档含表格时，⌘A 后键入的撤销分组与普通文档不一致。

### 上一轮各条

| 项 | 结论 | 证据 |
| --- | --- | --- |
| N1 切分状态下第一次点击单元格丢失 | 已解决 | 用本轮代码重跑 `/tmp/rev630i/probe-click`，结果 10/10：<br>- 4 种点击后焦点都在所点的格，卡片可见，整表渲染。<br>- 卡片的「右侧插入列 / 删除列 / 删除表格 / 互换」都作用于整张表（`rerun-i-click.log`）。<br>- 该探针仍报 3 条 BAD，内容是键入得到 `甲x1` 而不是 `甲1x`。原因是插入点现在放在按下处，与对照 `A-ctl`（不切分，得到 `甲x1`）一致，所以不是缺陷。<br>`probe-detach` 1/1。WB-38h/i 通过。 |
| N2 表格起点 `t.from` 没有 DOM 落点 | 已解决 | `probe-start` 14/14，没有 BAD，没有页面错误。`probe-sel` 15/15，没有 BAD。<br>`probe-nav` 7/7，剩下的 BAD 有两类：<br>- `many↑/two↑ stopped at 26` 是落实中定下的文首规则。<br>- `many↓ b1/c1 never reached` 是 CodeMirror 块控件的默认行为，上一轮已注明不是回归。 |
| S-a 组合没有结束时冻结不解除 | 已解决 | `probe-freeze` 7/7。E3b 的结果为 `head 63 domPos 63`，键入落在文末，上一轮是 `domPos 3`。<br>E3 仍有一条 BAD，原因是探针预期 ↑↑ 能到达第 1 行。现在冻结已解除，整表渲染，↑ 越过块控件，这是 CodeMirror 的默认行为。上一轮的 E3 日志显示切分停在冻结时的位置，本轮已跟随光标。 |
| 其他重跑 | 通过 | `probe-ime-stops` 24/24。`probe-perf` 1/1。 |

### 新问题

#### 必须修改

**N3：切分状态下右键单元格，右键菜单的命令全部失败**

复现见 `/tmp/rev630j/probe-adv.log` 的 P2 和 `probe-adv2.log` 的 Q2。

1. 文档为 `开头\n\n` 加三行正文的表格，光标在文末，此时表格被切分。剪贴板内容为 `Z`。
2. 右键单元格「甲1」。
   - 菜单请求发出：`kind editor`，命令为 `text.paste / text.pastePlain / text.selectAll`。
   - 但此时 `activeElement` 已经是 `BODY`，整表已重新渲染（`rows 4`）。
3. 选择「粘贴」后文档不变，提示「文本菜单操作未完成，请重新选择后重试」（`DesktopCommandController.tsx:41`）。「纯文本粘贴」和「全选」的结果相同。
4. 对照：光标在「开头」时同样右键并粘贴，结果为 `| 甲Z1 | 乙1 |`，焦点在 `TD`，没有提示。

原因：

- `widget.ts:538` 遇到非左键直接返回，右键不经过 `:541-548` 的交接。
- 浏览器在右键时把焦点交给单元格，于是正文失焦，整表渲染，控件 DOM 重建。菜单打开时引用的是旧单元格。
- 选择菜单项后，`text-context-menu.ts:64` 的 `assertCurrent` 发现来源已经变化，于是抛错。

这违背方案 WYS-23 和 §4.9（键盘、菜单、右键三条路径结果一致），属于 N1 的同类问题。

修改方向：

- 右键（`button === 2`）也走同一交接：先失焦让整表渲染，再在重建后的同一格恢复焦点和按下点。
- 也可以在 `contextmenu` 之前完成重建，让菜单取到新单元格。
- 补用例：切分状态下右键单元格，选择粘贴、全选、复制，断言结果与不切分时一致，且没有错误提示。

#### 建议修改

**S-b：切分状态下按 Tab，焦点落到 BODY，之后键入丢失**（`probe-adv2.log` Q3、`probe-adv.log` P3）

| 情形 | Tab 后焦点 | 之后键入 `y` |
| --- | --- | --- |
| 光标在第 3 行正文（切分） | `BODY` | 丢失 |
| 光标在「开头」（整表） | `TH:名` | 写入 `| y名 |` |
| 没有表格的文档 | `BUTTON.md-insert` | 不写入正文 |

- 浏览器的顺序焦点把 Tab 交给单元格，单元格获得焦点后同样触发重建，所以和 N1 机制相同，只是交接只装在 `mousedown` 上（`widget.ts:537-549`）。
-方案只规定了格内的 Tab 移格（WYS-09），没有规定从正文按 Tab 进入表格。所以这一条列为建议。
- 修改方向：在单元格 `focusin` 时，若控件处于切分状态，用同一套 `pendings` 交接。

**S-c：⌘A 后键入，撤销分组与普通文档不一致**（`probe-adv.log` P9）

| 文档 | ⌘A 后键入 `abc`，按一次 ⌘Z | 按第二次 ⌘Z |
| --- | --- | --- |
| 含表格 | 剩下 `a` | 恢复原文 |
| 不含表格 | 恢复原文 | — |

- 原因：`LiveMarkdownView.tsx:188` 的 `replaceSelection` 带了 `isolateHistory.of("full")`，第一个字自成一步，不和后续键入合并。
- 修改方向：去掉 `isolateHistory`。多行文本仍需要单独一步时，只在 `/[\r\n]/` 分支保留。

### 其他已确认无误

- **双击和三击**（P1）：切分状态与对照结果一致。
  - 双击选中 `1`，键入得到 `甲x`。
  - 三击选中 `甲1`，键入得到 `x`。
  - 焦点都在 `TD`，卡片可见。
- **点击单元格右侧留白**（P4）：`caretRangeFromPoint` 落在文字外时，插入点放在格末，键入得到 `| 甲1x |`。
- **快速操作**：
  - 点击后等 30、60、120 ms 再键入，字都写入该格（Q5）。
  - 按下、移动、松开之间不等帧时没有形成框选，但之后不按键移动鼠标，也不会出现残留的框选（Q6）。
  - 点击后不等帧立即键入，字会丢（P5）。这在真实输入中不会出现，不列为问题。
- **组合进行中点击上方单元格**（P7）：失焦提交了组合中的 `ni`，这是浏览器原生行为。焦点在 `甲1`，键入正确，离开后渲染与 GFM 一致，没有页面错误。
- **按下后表格在重建前被外部改动移位**（Q8，用合成 `mousedown` 加 `setValue` 制造）：之后在正文键入、撤回外部改动、⌘↓ 到表格末端再键入，字落在 `乙3 |z`。没有观察到残留的 pending 抢走焦点。
- **单元格内的评论锚点**（`probe-comments.log`，OPEN 和 AGREED 各一条）：切分状态下点击带锚点的格，焦点在 `TD`，重建后锚点仍在。连续键入得到 `| 甲xy1 |`，离开后渲染与 GFM 一致。
- **只读视图和分屏右侧**（P12）：只读视图不会切分，点击时焦点在只读容器上，没有页面错误。
- **程序设置的选区**（P13）：
  - 编辑器未聚焦时，用 `focusText` 跳到 `甲2`、`名`、`| 名`，选区与目标一致，规则不移动非空选区。
  - 对话跳转、评论锚点、`selectionAi.reselect`（`LiveSelectionAi.tsx:185`）用的都是非空选区，不受影响。
  -分屏只有滚动同步（`LiveEditorChrome.tsx` 的 `bindSplitScroll`），右侧只读，不受规则影响。
- **从代码视图切回预览**（P12）：在 Monaco 中把光标放在表格起点（4），切回后光标为 `head 28`（第一行正文），与 DOM 一致，键入写在该行行首。这符合落实中定下的「向前移到第一行正文」规则，不是缺陷。
- **`selectionTouchesTable` 的边界**（P10）：选区 `0..t.from`、`t.to..文末`、反向的 `t.from-1..1`三种都与期望一致，键入替换选区正确。
- **S-a 的解除不会提前结束进行中的组合**（P11）：
  - 组合进行中，按键为 229、`view.composing` 为真，`decorations.ts:477-479` 都不会解除冻结。
  - 组合 `n` → Shift → `ni`，提交「你」，结果为 `乙3 |你`，`domPos` 与 `head` 一致。
  - CodeMirror 不在桌面端使用 EditContext（`@codemirror/view` 第 7366 行只在 Android 启用），`composing` 的判断成立。

### 测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件，`--test-force-exit --test-concurrency=1`）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-typing` | 67/67 |
| `markdown-live-table` | 38/38 |
| `markdown-live-clipboard` | 20/20 |
| `markdown-live-keys` | 15/15 |
| `markdown-live-panels` | 13/13 |
| `markdown-live-comments` | 18/18 |
| `markdown-live-split` | 8/8 |
| `markdown-live-ai` | 31/31 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `/tmp/rev630i` 重跑 | click 10/10、detach 1/1、start 14/14、nav 7/7、sel 15/15、freeze 7/7、ime-stops 24/24、perf 1/1（其中的 BAD 都是预期内的，见上表） |
| `probe-adv`（新） | 18 条：P2 复现 N3，P3 复现 S-b，P9 复现 S-c；P6 是探针本身写错（取了已在源码行中的格），已由 Q6 重做；其余正确 |
| `probe-adv2`（新） | 12/12：Q2 复现 N3，Q3 复现 S-b 并附对照；Q5、Q6、Q8 正确 |
| `probe-comments`（新） | 2/2 |

日志在 `/tmp/rev630j/summary.log`、`/tmp/rev630j/run-*.log`、`/tmp/rev630j/rerun-i-*.log`、`/tmp/rev630j/probe-*.log`。

### 落实

日期：2026-12-13。三条的根因相同：切分表格的交接只装在左键 `mousedown` 上，而且是异步的（先失焦，等 CodeMirror 约 10 ms 后报告焦点变化，再在下一帧恢复焦点）。本轮把交接改为同步，并覆盖所有进入单元格的方式。先写出用例并确认失败：WB-137 的 4 条、WB-38o、WB-38p 修复前都失败。之后再修改。

- **交接（N3、S-b）**：已修改，`live/table/widget.ts`。
  - 新增 `cellFocusEffect`，`decorations.ts` 的 `revealField` 收到后把 `focused` 设为 false。
  - 交接时，在同一个同步事务中派发 `cellFocusEffect`，规则立即失效，整表随即重建。紧接着同步调用重建后控件登记的 `restorers`，聚焦同一格，于是不再经过失焦和下一帧。
  - `pendings` 的恢复逻辑抽成 `restore`。它只运行一次：交接时立即调用，其余情况（撤销、`md.table` 等）仍在下一帧调用。
  - 进入单元格的方式都走同一交接：
    - 鼠标任一键的 `mousedown`：先 `preventDefault`。左键记下按下点和拖选状态，右键与中键只记下按下点。
    - 单元格的 `focusin`：Tab、Shift+Tab、程序调用 `focus()`。记下聚焦时格内的插入点偏移（`at`），恢复时放回同一位置。
  - 右键时，整表在 `contextmenu` 之前已经重建，焦点也已在新的单元格中。浏览器派发 `contextmenu` 时按坐标命中新单元格，右键菜单的请求和之后的 `assertCurrent` 都针对这一格。键盘、应用菜单、右键三条路径结果一致（WYS-23、§4.9）。
  - 重建后的控件 `source` 为整张表，`isSplit()` 为假，不会再次交接。
  - 例外：正文中有输入法组合在进行（`view.composing` 或 `compositionStarted`）时，同步重建会把组合所在的 DOM 换掉，CodeMirror 的组合跟踪随即抛错。复审探针 P7 在同步交接的第一版上出现了 `Cannot read properties of null (reading 'dom')`。这种情况下改为先让正文失焦，浏览器提交组合，整表在 CodeMirror 报告焦点变化后渲染，同一格在下一帧恢复焦点，与第四轮的方式相同。WB-38r 覆盖这条路径，去掉这一分支时失败。
- **S-c（⌘A 后键入的撤销分组）**：已修改，`LiveMarkdownView.tsx`。选区替换只在文字含换行时带 `isolateHistory`；单个字照常与后续键入合并为一步。
- **用例**：
  - WB-137（`markdown-live-clipboard`，粘贴 / 纯文本粘贴 / 全选 / 复制各一条）：切分状态下右键「甲1」选择命令。断言文档、焦点所在格、选区、剪贴板、请求的 `kind` 都与不切分时相同，且没有错误提示。
  - WB-38o：Tab 进入切分表格，焦点、插入点和键入结果都与不切分时相同。
  - WB-38p：含表格与不含表格的文档，⌘A 后键入 `abc`，一次 ⌘Z 都恢复原文。
  - WB-38q：中键和程序 `focus()`，焦点都留在该格，键入只写入该格。
  - WB-38r：最后一行源码中组合进行中点击上方单元格，焦点在该格，表格源码完好，无页面错误。
  - N1 的 WB-38h / 38i 与 WB-91/92 断言不变，都通过。

测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件 `--test-concurrency=1`，浏览器模拟）：

| 文件 | 结果 |
| --- | --- |
| `markdown-live-ai` / `chrome` / `clipboard` / `comments` / `diagram` | 31/31、18/18、24/24、18/18、20/20 |
| `markdown-live-fidelity` / `format` / `keys` / `panels` / `split` | 8/8、16/16、15/15、13/13、8/8 |
| `markdown-live-table` / `typing` / `webkit` | 38/38、71/71、1/1 |
| `selection-ai`、`chapter-reader`、`text-selection`、`text-selection-cards` | 30/30、44/44、8/8、70/70 |
| `novel-import-semantic-native`、`work-menu-items`、`planning-worldline-workspace` | 1/1、21/21、31/31 |
| `planning-card-menu` | 6/10。CM-02 / 03 / 06 / 10 与前几轮及 HEAD 基线相同 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `/tmp/rev630j` 探针 adv / adv2 / comments | 17/18、12/12、2/2。adv 中失败的 P6 是审核已注明的探针错误（取了已在源码行中的格，`null.x`），由 Q6 重做并通过 |
| `/tmp/rev630i` 探针 click / detach / start / nav / sel / freeze / ime-stops | 10/10、1/1、14/14、7/7、15/15、7/7、24/24 |
| `/tmp/rev630h` 探针 table / real / bs / bs2 / undo-ime / stack / ime3 | 25/25、8/8、8/8、2/2、1/1、1/1、12/12 |
| `npx tsc --noEmit` | 无错误 |

未执行 `npm run build`。

## 真实环境缺陷修复第六轮审核

**审核对象与 mtime**（2026-12-13，只读审核。探针和日志在 `/tmp/rev630k/`。没有改动仓库文件，没有执行 `npm run build`。审核开始和结束时复查过下列 mtime，期间没有变化。）

| 文件 | mtime |
| --- | --- |
| `src/components/editor/live/table/widget.ts` | 12:24:58 |
| `src/components/editor/live/decorations.ts` | 11:55:13 |
| `src/components/editor/live/LiveMarkdownView.tsx` | 11:55:13 |
| `src/components/editor/live/live.css` | 08:32:15（与前两轮相同） |
| `tests/browser/markdown-live-typing.test.ts` / `-clipboard` | 12:23:59 / 11:54:18 |
| `src/lib/desktop/text-context-menu.ts` / `live-commands.ts`（只读对照） | 19:07:10 / 15:11:35 |

### 结论

- **上一轮各条：** N3、S-b、S-c 的原复现都已解决。指定的 8 个浏览器文件和单元测试全部通过。
- **同步交接本身没有发现回归。**
  - 没有焦点循环，也没有递归。
  - `cellFocusEffect` 不进撤销历史，也不触发 `onChange`。
  - 不切分路径的行为不变。
  - 两个编辑器同页时互不干扰。
  - Esc、Tab、卡片按钮、单元格框选的复制粘贴（键、菜单、右键三条路径）、评论锚点，切分与不切分时结果都相同。
- **还有一个必须修改的问题：**
  - **N4：** 表格被切分时，第一次在单元格内拖选文字选不中任何字，所以单元格文字卡片（WB-233 的入口）不出现。第二次拖选才正常。
- **建议修改一条：**
  - **S-d：** 正文中输入法组合进行中时右键切分表格的单元格，右键菜单弹出约 45 ms 后被撤销。这是 N3 在组合回退分支里剩下的部分。

### 上一轮各条

| 项 | 结论 | 证据 |
| --- | --- | --- |
| N3 切分状态下右键单元格，菜单命令失败 | 已解决 | 重跑 `/tmp/rev630j/probe-adv` 的 P2：切分时菜单请求发出时焦点已在 `TD:甲1`，`rows 4`。选「粘贴」后为 `| 甲Z1 | 乙1 |`，没有提示，与对照相同。<br>`probe-adv2` 的 Q2：「全选」得到 `sel "甲1"`，「纯文本粘贴」得到 `甲Z1`，都没有提示。<br>WB-137 的 4 条通过（`run-markdown-live-clipboard.log`）。 |
| S-b 切分状态下按 Tab，焦点落到 BODY | 已解决 | Q3：切分时 Tab 后焦点为 `TH:名`，键入写入 `| y名 |`，与整表相同。<br>两种情形下 Shift+Tab 都到 `BODY`，没有表格的文档也一样。这是浏览器顺序焦点向前离开编辑器，不属于本问题。<br>WB-38o 通过。 |
| S-c ⌘A 后键入的撤销分组 | 已解决 | P9：含表格的文档按一次 ⌘Z 恢复原文，与无表格的文档相同。<br>K10（新）：先键入 `xy` 再 ⌘A 键入 `abc`，第一次 ⌘Z 回到 `开xy头`，第二次回到原文，两种文档相同。<br>⌘A 后插入多行 `甲\n乙` 再键入 `c`：第一次 ⌘Z 得到 `甲\n乙`，第二次回到原文，两种文档相同。多行一次插入仍是单独一步（`LiveMarkdownView.tsx:190`）。 |
| 前几轮重跑 | 通过 | click 10/10、detach 1/1、start 14/14、nav 7/7、sel 15/15、freeze 7/7、ime-stops 24/24、perf 1/1。剩下的 BAD 与上一轮已注明的相同：<br>- click 的 `甲x1`：插入点放在按下处。<br>- nav 的 `stopped at 26`、`never reached`：文首规则和块控件的默认行为。<br>- freeze 的 E3：冻结已解除，↑ 越过块控件。<br>P5（点击后不等帧立即键入）上一轮丢字，本轮写入 `甲x1`。 |
| probe-adv 的 P8 | 不是缺陷 | P8 仍报 BAD，但原先的「残留 pending 抢走焦点」已不出现。按下后焦点直接在 `TD:甲1`，之后焦点在正文。<br>剩下的差异来自探针的点击坐标：点在等宽 `|`（宽 2.8 px）中线右侧 0.4 px 处，CodeMirror 取到 `|` 之前（K15，`probe-k3.log`）。K13 用 `typeAt` 复核：`head 63`、`domPos 63`，键入落在 63，状态与 DOM 一致。 |

### 新问题

#### 必须修改

**N4：切分状态下第一次在单元格内拖选文字，选不中任何字**

复现见 `/tmp/rev630k/probe-ai.log` 的 A1 和 A4。

1. 文档为 `前文一段。\n\n` 加两行正文的表格，再加 `\n\n后文一段。`。光标在最后一行源码 `| 玄水阁 | 中州 |` 的末尾，表格被切分，只渲染两行。
2. 在「天衡宗」上按下鼠标，拖过「天衡」或「天衡宗」后松开。慢速 20 步、按住 300 ms 后再拖，结果相同。
3. 结果：`sel ""`，`f.card()` 为 `null`，焦点在 `TD:天衡宗`，整表已渲染。
4. 第二次同样拖选才得到 `sel "天衡宗"` 和 `card "cell"`。
5. 对照：光标在「前文一段。」时，第一次拖选就得到 `sel "天衡"` 和 `card "cell"`。

原因：

- `widget.ts:571`：切分状态下左键的 `mousedown` 先调用 `preventDefault()`，浏览器因此不会开始原生的文字拖选。
- `widget.ts:1067-1069`：重建后的 `restore` 只把插入点放在按下点，并设置 `drag`。
- `widget.ts:584`：`move` 在指针仍在第一格时直接返回，注释写的是「normal text selection」，但这次没有原生拖选可以依靠。

影响：文档以表格结尾、光标在文末时，表格就处于切分状态。点击文末下方的空白就会进入这种状态，所以很常见。这时第一次拖选失败，WB-233（单元格内选中文字后出现 AI 卡片）的入口也随之失败。这和 N1「第一次点击丢失」属于同类问题。

修改方向：

- 交接带 `drag` 时，在 `restore` 中记下按下点的 `caretRangeFromPoint` 作为锚点。
- 指针在同一格内移动时，用 `caretRangeFromPoint` 和 `getSelection().setBaseAndExtent(锚点, 当前点)` 扩展选区。松开后走原有的选区和卡片逻辑。
- 补用例：切分状态下在格内拖选，断言选中的文字和 `variant === "cell"` 的卡片都与不切分时相同。

#### 建议修改

**S-d：正文组合进行中右键切分表格的单元格，右键菜单被撤销**（`probe-k2.log` 的 K14，`probe-k.log` 的 K8）

| 情形 | 菜单请求 | 撤销 | 选「粘贴 / 全选 / 复制」后 |
| --- | --- | --- | --- |
| 切分（光标在最后一行源码，组合 `ni` 未提交） | 按下后 +3 ms 发出 | +46～48 ms，`cancelTextContextMenu`，同一 `requestId` | 命令不执行，文档只多出已提交的 `ni`，没有提示 |
| 对照（组合在「开头」，整表） | +7～8 ms 发出 | 没有撤销 | 粘贴得到 `| 甲Z1 |`，全选得到 `sel "甲1"` |

- **原因：**
  1. 组合进行中时，交接走回退分支（`widget.ts:558`）：只让正文失焦并返回。
  2. 紧接着到来的 `contextmenu` 仍按旧单元格打开菜单。
  3. 约 10 ms 后 CodeMirror 报告焦点变化，表格重建，下一帧 `restore` 聚焦新单元格。
  4. 这次 `focusin` 让 `text-context-menu.ts:32` 的 `changed()` 撤销了当前菜单。
- **真实应用中的表现：** 撤销会调用 `desktop/main/text-context-menu.ts:20` 的 `closePopup`，菜单在弹出约 45 ms 后自行关闭。
- **为什么列为建议：** 触发条件是组合进行中还要右键，比较少见。
- **修改方向：**
  - 回退分支中遇到 `button === 2` 时，拦下这一次 `contextmenu`（`preventDefault` 加 `stopPropagation`）。
  - `restore` 完成后，在新单元格上按原坐标派发一次 `contextmenu`。这样菜单的来源就是重建后的单元格，与 N3 的同步路径一致。

### 其他已确认无误

- **焦点循环与重入**（K1，左键、右键、中键、Tab、程序 `focus()`，切分和对照各一次，共 10 条）：
  - `focusin` 最多 2 次：Tab 和 `focus()` 路径是旧格一次、新格一次；鼠标路径只有新格一次。
  - 单元格 `focus()` 最多调用 2 次。
  - 重建后的控件 `isSplit()` 为假，新格的 `focusin` 不会再次交接。
- **历史与 `onChange`**（K1）：
  - 交接前后 `undoDepth` 都是 0，`f.changes` 都是 0，派发的事务中没有改动文档的。
  - 之后键入一个字，一次 ⌘Z 恢复原文，焦点仍在原格。
- **不切分路径**（K1 对照）：
  - 左键时单元格 `focus()` 调用 0 次，焦点由浏览器原生给出，与改动前的路径一致。
  - 8 个浏览器文件全部通过。
- **两个编辑器同页**：
  - K2（`pair`）：A、B 两个视图先后在切分状态下点击单元格。`a` 只写入 A 的 `乙1`，`b` 只写入 B 的 `甲2`。
  - A3（ForeshadowPanel 的内容和备注，两个 `[data-live-ai]`）：结果相同，Tab 在备注表格内正常移格。
- **Esc**（K3）：交接后按 Esc 离开单元格，光标在表格之后（`head 64`），键入落在该处，与对照相同。
- **Tab 与 Shift+Tab 在格内移格**（K4）：顺序为 `乙1 → 甲2 → 乙1 → 甲1 → 值`，与对照完全相同。
- **卡片按钮**（K5）：经 Tab 或点击交接后，「右侧插入列」都作用于整张表，与对照相同。
- **框选的复制和粘贴**（K6，键、应用菜单、右键）：
  - 切分状态下框选 `甲1..乙2`，三条路径复制的都是 `| 甲1 | 乙1 |\n| --- | --- |\n| 甲2 | 乙2 |`。
  - 在 `甲2` 粘贴后，三行源码与对照相同，没有提示。
- **选区 AI**（A2）：
  - Tab 或点击交接后，卡片的 AI 行可见（5 个按钮），文档中只有一个 `.sai-toolbar`。
  - 「润色」请求的 `shape` 为 `table`。
- **评论锚点**（`probe-comments` 2/2）：OPEN 和 AGREED 两种锚点所在的格，点击后焦点都在 `TD`。键入得到 `| 甲xy1 |`，渲染与 GFM 一致。
- **只读视图与分屏**（P12）：结果与上一轮相同。`isSplit()` 在只读时为假（`widget.ts:552`）。
- **组合回退分支的残留**（K8、K9、WB-38r）：
  - 左键回退后，焦点在 `TD:甲1`。
  - 之后 Esc、回到正文、键入、⌘Z、再键入，焦点都留在正文，没有残留的 pending 或 restorer 抢走焦点。
  - K8 报的一条 BAD 是探针写错：已提交的 `ni` 位于 `乙3 |` 之后，`k` 正确落在探针所设的光标处。
  - `restore` 在控件断开时不删除 `restorers` 中的条目（`widget.ts:1055`）。下次交接时，这样的条目要么被新登记的覆盖，要么因 `!wrap.isConnected` 直接返回，不会产生作用。
- **`md.table` 命令**（K12，文末、文中、空文档）：
  - 新表头首格获得焦点，`focusin` 只有 1 次。
  - 插入点在格末，键入得到 `| 列 1x |`。
- **Shift+单击**（K7）：从正文 Shift+单击切分表格的格时进入该格。对照（整表）中焦点留在正文，选区为 `头\n`。这是不切分路径原有的行为，本轮没有改动，不列为问题。

### 测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件，`--test-force-exit --test-concurrency=1`）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-typing` | 71/71 |
| `markdown-live-table` | 38/38 |
| `markdown-live-clipboard` | 24/24 |
| `markdown-live-keys` | 15/15 |
| `markdown-live-ai` | 31/31 |
| `markdown-live-comments` | 18/18 |
| `markdown-live-panels` | 13/13 |
| `text-context-menu`（`SHAKEINK_TEST_CHROMIUM`） | 11/11 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `/tmp/rev630j` 重跑 | adv 17/18：失败的 P6 是上一轮已注明的探针错误；P8 的 BAD 已在上表说明。adv2 12/12，comments 2/2 |
| `/tmp/rev630i` 重跑 | click 10/10、detach 1/1、start 14/14、nav 7/7、sel 15/15、freeze 7/7、ime-stops 24/24、perf 1/1。BAD 都是预期内的，见上表 |
| `probe-k`（新，K1–K12） | 37/37。没有缺陷，唯一的 BAD（K8）是探针写错 |
| `probe-k2`（新，K13–K14） | 7/7。K14 的 3 条 BAD 复现 S-d |
| `probe-k3`（新，K15） | 2/2。坐标对照，不是缺陷 |
| `probe-ai`（新，A1–A4） | 9/9。A1 和 A4 复现 N4 |

日志在 `/tmp/rev630k/summary.log`、`/tmp/rev630k/run-*.log`、`/tmp/rev630k/rerun-*.log`、`/tmp/rev630k/probe-*.log`。

### 落实

日期：2026-12-13。两条都先写出用例并确认失败，对照都通过：WB-233b 切分时 `sel ""`、无卡片；WB-137b 切分时菜单被撤销、粘贴未执行。之后修改 `live/table/widget.ts`。

- **N4（切分状态下第一次格内拖选选不中字）**：已修改。
  - 交接带 `drag` 时，`restore` 除了把插入点放在按下处，还把 `caretRangeFromPoint` 得到的位置记为拖选锚点（`dragAnchor`）。
  - `move` 中，指针仍在同一格时，用 `getSelection().setBaseAndExtent(锚点, 当前点的 caretRangeFromPoint)` 扩展选区。松开后走原有的选区与卡片逻辑，于是第一次拖选就出现格内文字卡片。
  - 拖到别的格时照旧进入单元格框选。`up` 或下一次原生按下时清除锚点，不切分时的原生拖选路径不变。
  - 用例 WB-233b：选中文字「天衡」、`variant === "cell"` 的卡片、焦点所在格，都与不切分时相同。
- **S-d（组合进行中右键，菜单被撤销）**：已修改。
  - 回退分支（正文组合进行中）遇到右键时，在 `window` 捕获阶段拦下紧接着的那一次 `contextmenu`（`preventDefault` 加 `stopImmediatePropagation`），并记下坐标。
  - 下一帧 `restore` 聚焦重建后的同一格之后，在该坐标处的元素上重新派发一次 `contextmenu`。右键菜单（`text-context-menu.ts` 的 `context`，不检查 `isTrusted`）于是以重建后的单元格为来源打开，之后不会再有使它撤销的 `focusin`。
  - 若 `contextmenu` 晚于恢复才到，就不拦截；拦截监听最多保留 1 秒。
  - 用例 WB-137b：菜单未被撤销，粘贴写入 `| 甲Z1 | 乙1 |`，焦点在该格，没有提示，与对照相同。

测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件 `--test-concurrency=1`，浏览器模拟）：

| 文件 | 结果 |
| --- | --- |
| `markdown-live-ai` / `chrome` / `clipboard` / `comments` / `diagram` | 32/32、18/18、25/25、18/18、20/20 |
| `markdown-live-fidelity` / `format` / `keys` / `panels` / `split` | 8/8、16/16、15/15、13/13、8/8 |
| `markdown-live-table` / `typing` / `webkit` | 38/38、71/71、1/1 |
| `selection-ai`、`chapter-reader`、`text-selection`、`text-selection-cards` | 30/30、44/44、8/8、70/70 |
| `novel-import-semantic-native`、`work-menu-items`、`planning-worldline-workspace` | 1/1、21/21、31/31 |
| `planning-card-menu` | 6/10。CM-02 / 03 / 06 / 10 与前几轮及 HEAD 基线相同 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `/tmp/rev630k` 探针 ai / k / k2 / k3 | 全部通过。A1、A4 切分时第一次拖选为 `sel "天衡"` / `"天衡宗"`、`card "cell"`，与对照相同；K14 切分时菜单没有被撤销（`cancelled []`），粘贴、全选、复制的结果与对照相同，没有提示 |
| `/tmp/rev630j` 探针 adv / adv2 / comments | 17/18、12/12、2/2。P6 是审核已注明的探针错误，由 Q6 重做并通过 |
| `/tmp/rev630i`、`/tmp/rev630h` 探针 | 全部通过 |
| `npx tsc --noEmit` | 无错误 |

未执行 `npm run build`。

## 真实环境缺陷修复第七轮审核

**审核对象与 mtime**（2026-12-13，只读审核。探针与日志在 `/tmp/rev630l/`。没有改动仓库源码，没有执行 `npm run build`，没有启动真实 Electron。审核开始与结束时各复查一次下列 mtime，期间没有变化。）

| 文件 | mtime（审核开始 = 审核结束） |
| --- | --- |
| `src/components/editor/live/table/widget.ts` | 13:17:08 |
| `src/components/editor/live/decorations.ts` | 11:55:13 |
| `src/components/editor/live/LiveMarkdownView.tsx` | 11:55:13 |
| `src/components/editor/live/live.css` | 08:32:15 |
| `tests/browser/markdown-live-ai.test.ts` / `-clipboard` | 13:14:47 / 13:14:47 |
| `src/lib/desktop/text-context-menu.ts`（只读对照） | 2026-10-15 19:07:10 |

> 说明（非源码改动）：重跑仓库自带的 `-chrome` / `-diagram` / `-fidelity` 三个取证用例时，它们自身会往 `docs/630-markdown-wysiwyg-evidence/browser/` 重写 7 张 PNG（14:44–14:45）。这是这些用例的既有副作用（第六轮同样会重写）；源码、用例、文档一律未改。

### 结论

- **上一轮各条都已解决**：N4、S-d 的原复现都消失，与不切分的对照完全一致。
- **没有必须修改的问题。**
- **建议修改 3 条**：S-e（restore 失败时这一次右键的菜单被完全吞掉）、S-f（按下点落在字符正中时切分与整表的拖选结果不同）、S-g（`document.caretRangeFromPoint` 只有 Chromium / WebKit 提供）。
- 同步交接与拖选路径没有发现回归：撤销历史、`onChange`、只读视图、分屏右侧、两个编辑器同页、评论锚点所在格、前六轮已修行为（切分 / 不切分对照）全部一致；大表下 `move` 的新增开销实测约 23 µs/次（60 次共 1.40 ms），不可测。
- 指定的 13 个浏览器文件 + `text-context-menu` + 4 个相邻文件 + 单元 + `tsc` 全部通过。

### 上一轮各条

| 项 | 结论 | 证据 |
| --- | --- | --- |
| **N4** 切分状态下第一次格内拖选选不中字 | 已解决 | `probe-l1` L1-1：切分 `sel "天衡"`、`card "cell"`、`anchorConnected true`、`anchorInActive true`，与对照相同；重跑 `/tmp/rev630k/probe-ai` A1：切分 `sel "天衡" card "cell"`（第六轮为 `sel ""`、无卡片），A1 / A4 与对照相同；仓库用例 WB-233b 通过 |
| **S-d** 组合进行中右键，菜单被撤销 | 已解决 | `probe-l2` L2-1：切分 `menus 0→1`、`count 1`、`open true`，粘贴得 `\| 甲Z1 \| 乙1 \|`，焦点 `甲Z1`，无 toast，与对照相同；重跑 `probe-k2` K14：`cancelled []`，粘贴 / 全选 / 复制与对照相同；仓库用例 WB-137b 通过；`probe-l3` L3-1：菜单请求在右键后 +20.2 ms 发出（restore 之后），400 ms 后仍 `open true` |

### 新问题

#### 必须修改

**无。**

#### 建议修改

**S-e：restore 失败时，这一次右键的菜单被完全吞掉（比修复前更静默）**

- 复现（`probe-l3` L3-2、`probe-l9` L9-1）：文档为「开头」加三行正文的表格；正文中输入法组合 `ni` 未提交；⌘↓ 把光标放到表格末行（表格被切分，只渲染 3 行）；在「甲1」上右键；在 restore 之前把 `.cm-md-table-wrap` 从 DOM 移除（等价于视图被销毁、外部值把表改掉导致 pending 的 `from` 不匹配等一切使 restore 提前返回的情形）。
- 观测：`f.menus` 0 → 0，这次右键没有产生任何菜单请求；对照（restore 成功）0 → 1、`open true`。
- 没有泄漏：紧接着在正文里再右键一次，`f.menus` 0 → 0 → 1、`open true`（只丢一次右键；监听器在抓到 `contextmenu` 时已自行摘除）。
- 原因：回退分支无条件在 `window` 捕获阶段拦下这一次 `contextmenu`，此时还不知道 restore 会不会成功；重新派发写在 `restore` 的成功路径里（在 `focusCell` 成功且 `pending.point` 之内）；`!wrap.isConnected` 时 `restore` 直接返回。「已拦截」与「会重派发」之间的空档没有兜底。
- 影响：触发条件较窄（组合进行中 + 右键切分表格的单元格 + restore 失败），但结果是静默无反馈；修复前是菜单弹出约 45 ms 后被撤销，用户看得见。
- 修改方向：① 在 1 秒清理定时器里兜底重派发；② 把重派发从 `focusCell` 成功分支里提出来。
- 建议补的用例：WB-137c。

**S-f：按下点落在字符正中时，切分与不切分的拖选结果不同**

- 复现（`probe-l4` L4-4、`probe-l6`，3/3）：整表里单元格「天衡宗」，按下点取某个字符的正中间，向右拖几像素（仍停在该字符内）。整表选不中任何字（`sel ""`），切分选中该字符（`sel "衡"`）。
- `probe-l7` 的 `selectionchange` 记录证明整表侧原生选区从未非空（7 次事件全为 `""`），不是「选中后被清掉」；`probe-l8` 证明单击落点在两侧 9/9 相同，差异只在拖动的延伸。
- 原因：拖选锚点与延伸都取自 `document.caretRangeFromPoint`，与 Chrome 原生拖选的命中取整在「字符正中」这一个边界上不同。
- 影响：轻微（切分与整表可能差一个字符，两边都可用），与「切分与不切分应一致」的口径有出入。
- 修改方向：让单击与拖选共用同一次命中结果，或在文档里明确记下这条边界差异。

**S-g（低优先级）：`document.caretRangeFromPoint` 只有 Chromium / WebKit 提供**

- 位置：`move` 里的延伸与 `restore` 里的锚点 / 光标。代码用可选调用，Firefox 下拖选延伸静默不生效。桌面端是 Electron（Chromium），`markdown-live-webkit` 也通过，对交付的安装包无影响。
- 修改方向：Firefox 走 `document.caretPositionFromPoint`，或在文档里写明平台限制。

### 其他已确认无误

- **拖选路径**：锚点节点始终 `isConnected` 且在焦点格内（L1-1）；`up` 后锚点已清（L4-3）；非切分的原生按下也清锚点；拖到别的格仍进入单元格框选（L1-3）；拖出表外再回来（L1-4）；拖选后立即键入（L1-5、L4-2）；拖选后三条复制路径（L1-6：⌘C / `desktop:command` / 右键菜单，剪贴板都是「天衡」，右键只产生 1 次菜单请求）；拖选后的选区 AI 请求（L1-9：`shape "text"`、`quote "天衡"`，`before` / `after` 逐字相同）；双击 / 三击（L1-10、L1-11）；Shift+单击（L1-12，整表侧是既有行为）；不等帧的快速操作（L1-13）；反向拖选（`probe-l11`）；从单元格内边距起拖与 `mouseup` 丢失（L10-1、L10-2）。
- **历史、视图与并行**：撤销历史与 `onChange`（L1-14：`undoDepth 0→0`、`f.changes 0→0`）；只读视图与分屏右侧（L1-15）；两个编辑器同页（L1-16）；评论锚点所在格（L4-4、L5-1、L5-2）。
- **性能**：40 行 × 4 列大表内拖 60 步（L4-1），切分侧 `caretRangeFromPoint` 61 次共 1.40 ms，整表侧 0 次；墙钟 573 ms / 556 ms（几乎全是 CDP 开销）。
- **S-d 路径**：重复右键（L2-2，两次请求都 `open true`）；重派发不产生第二个菜单（L2-1）；非组合路径不受影响（L2-6）；只读视图（L2-7）；监听器无泄漏（L9-1、L2-3）；`contextmenu` 晚于恢复时 `replay.restored` 分支为防御性代码。
- **前几轮已修行为**（`probe-l3` L3-4，8 项观测逐项相同）：N1 第一次点击、键入落点、⌘Z 恢复、Tab 移格、⌘A 选中格内文字、⌘A 后键入、⌘Z 一步回到原文。
- **旧探针重跑**：click 10/10、detach 1/1、start 14/14、nav 7/7、sel 15/15、freeze 7/7、ime-stops 24/24、perf 1/1、adv 17/18、adv2 12/12、comments 2/2、k 37/37、k2 7/7、k3 2/2；BAD 集合与第六轮基线逐条相同（都是前几轮已注明的探针自身问题）。
- **探针自身错误自查**：`probe-l1` 首跑 2 条失败是 `undoDepth` 取参写错；`probe-l11` 前两跑是左边界取错；L4-4 首读疑为时序假象，经 `probe-l5` / `probe-l6` / `probe-l7` 复核后定为真实差异。

### 测试运行（Node 24.18.0，Chrome for Testing 1217，逐个文件 `--test-force-exit --test-concurrency=1`）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-typing` / `-table` / `-clipboard` / `-keys` | 71/71、38/38、25/25、15/15 |
| `markdown-live-ai` / `-comments` / `-panels` / `-split` | 32/32、18/18、13/13、8/8 |
| `markdown-live-chrome` / `-format` / `-diagram` / `-fidelity` / `-webkit` | 18/18、16/16、20/20、8/8、1/1 |
| `text-context-menu` | 11/11 |
| `selection-ai` / `chapter-reader` / `text-selection` / `text-selection-cards` | 30/30、44/44、8/8、70/70 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `npx tsc --noEmit` | 无输出，exit 0 |
| `/tmp/rev630k` 探针 ai / k / k2 / k3（重跑） | 9/9、37/37、7/7、2/2 |
| `/tmp/rev630j` 探针 adv / adv2 / comments（重跑） | 17/18（第六轮已注明的探针错误）、12/12、2/2 |
| `/tmp/rev630i` 探针 click / detach / start / nav / sel / freeze / ime-stops / perf（重跑） | 10/10、1/1、14/14、7/7、15/15、7/7、24/24、1/1 |
| 新探针 `probe-l1` … `probe-l11` | 27/27、9/9、6/6、8/8、4/4、6/6、3/3、2/2、2/2、4/4、2/2（合计 73 条，全部通过） |

日志：`/tmp/rev630l/summary.log`、`/tmp/rev630l/tsc.log`、`/tmp/rev630l/run-*.log`、`/tmp/rev630l/rerun-*.log`、`/tmp/rev630l/probe-l*.log`；探针源码 `/tmp/rev630l/probe-l*.test.ts`、`common.ts`、`run-all.sh`。

**未验证项**：真实 Electron 下的右键菜单弹出与系统菜单「编辑」各项、真实中文输入法的组合过程（浏览器侧用 CDP `Input.imeSetComposition` 代替），由主代理在修复后按前几轮口径做真实 Electron 验证。

### 落实

日期：2026-12-13。第七轮审核没有必须修改项；三条建议修改中 S-e 实修，S-f、S-g 登记为已知边界（不改行为）。先写用例并确认失败：WB-137c 修复前 `f.menus` 为 0（断言 `0 !== 1`）。

- **S-e（restore 失败时右键菜单被静默吞掉）**：已修改，`live/table/widget.ts`。
  - `MenuReplay` 增加 `sent`；新增模块级 `replayMenu(replay, fallback)`：按记录的坐标在 `document.elementFromPoint(...) ?? fallback` 上派发一次 `contextmenu`，并置 `sent` 与 `restored`，保证无论哪条路径先到都只发一次。
  - 回退分支的 1 秒定时器改为兜底：摘掉拦截监听后，若 `replay.caught` 且尚未发送，就在该坐标重派发（覆盖 restore 从未运行、pending 的 `from` 不匹配等情形）。
  - `restore` 的三条出口都处理重派发：控件已断开（`!wrap.isConnected`，此前直接返回）、`focusCell` 失败（目标格已不存在）、以及成功路径（从 `pending.point` 分支里提出来，改为在 `if / else if` 链之后统一处理；range 恢复分支同样处理）。`restored` 仍在 restore 一开始就置位，晚到的 `contextmenu` 不会被拦截。
  - 用例 WB-137c（`markdown-live-clipboard`）：正文组合进行中右键切分表格的单元格「甲1」，随即移除 `.cm-md-table-wrap`；断言仍产生 1 次菜单请求，且随后在正文右键仍产生第 2 次请求（无监听残留）。修复前 0 次，修复后通过。

- **S-f（按下点正在字符正中时两侧拖选差一个字符）**：登记，不改行为。主代理用独立探针（`/tmp/rev630m/probe-m2.test.ts`，每例独立挂载，避免格内文字卡片遮挡后续点击）复测，差异是**双向**的：

| 按下 → 当前（字符序号 @ 字符内比例） | `caretRangeFromPoint` 偏移 | 整表（Chrome 原生） | 切分（本实现） |
| --- | --- | --- | --- |
| 0@0.5 → 0@0.9 | 0 / 1 | （空） | 天 |
| 0@0.5 → 0@0.6 | 0 / 1 | （空） | 天 |
| 0@0.1 → 0@0.5 | 0 / 0 | 天 | （空） |
| 0@0.1 → 0@0.9 | 0 / 1 | 天 | 天 |
| 0@0.5 → 1@0.5 | 0 / 1 | （空） | 天 |
| 0@0.1 → 1@0.9 | 0 / 2 | 天衡 | 天衡 |
| 1@0.1 → 2@0.5 | 1 / 2 | 衡宗 | 衡 |
| 1@0.5 → 2@0.5 | 1 / 2 | 衡宗 | 衡 |
| 2@0.1 → 2@0.5 | 2 / 2 | 宗 | （空） |
| 0@0.9 → 0@0.5 | 1 / 0 | （空） | 天 |

  - 结论：差异只出现在按下点或当前点正好落在字符正中（比例 0.5）时，且两个方向都有（有时本实现多选一个字，有时原生多选一个字）；按下点不在正中时两侧一致（0@0.1 → 0@0.9、0@0.1 → 1@0.9）。要完全对齐需要复刻 Chrome 原生拖选的命中取整，没有稳定规则可依，因此按审核给出的第二个选项登记为已知边界差异，写入方案 §4.7 与用例文档 §6.3，不新增断言。
  - 主代理核对：整表侧的原生选区不受控件自身 `selectionchange` 处理影响（`onSelChange` 只收起格内文字卡片，不改选区），差异确实来自命中取整。

- **S-g（`document.caretRangeFromPoint` 仅 Chromium / WebKit）**：登记，不改代码。桌面安装包是 Electron（Chromium）；可选调用在 Firefox 下不抛错、只是拖选延伸不生效。已写入方案 §4.7 与用例文档 §6.3。

- **顺带更正**：`tests/unit/markdown-live-commands.test.ts` 的注释与 WU-66 标题原写「`selectionAi.escape` 的 `enabled` 尚未调用 `liveSelectionAiEscapeAllowed`」，实际第 7 期已接入（`useSelectionAiLayer.tsx`），已按现状更正注释、标题与用例文档 §6.3 对应行。

测试运行（Node 24.18.0，Chrome for Testing 1217，逐文件 `--test-force-exit --test-concurrency=1`；日志 `/tmp/rev630m/post-*.log`）：

| 文件 | 结果 |
| --- | --- |
| `markdown-live-typing` / `-table` / `-clipboard` / `-keys` | 71/71、38/38、26/26（含 WB-137c）、15/15 |
| `markdown-live-ai` / `-comments` / `-panels` / `-split` | 32/32、18/18、13/13、8/8 |
| `markdown-live-chrome` / `-format` / `-diagram` / `-fidelity` / `-webkit` | 18/18、16/16、20/20、8/8、1/1 |
| `text-context-menu` | 11/11 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `npx tsc --noEmit` | 无错误 |

未执行 `npm run build`；真实 Electron 复验在第八轮复审之后进行。

## 真实环境缺陷修复第八轮审核

**审核对象与 mtime**（2026-12-13，只读审核。探针与日志在 `/tmp/rev630n/`。没有改动仓库任何文件，没有执行 `npm run build`，没有启动真实 Electron。审核开始与结束时各复查一次下列 mtime，期间没有变化。）

| 文件 | mtime（审核开始 = 审核结束） |
| --- | --- |
| `src/components/editor/live/table/widget.ts` | 14:58:55 |
| `tests/browser/markdown-live-clipboard.test.ts` | 14:58:24 |
| `src/components/editor/live/decorations.ts` / `LiveMarkdownView.tsx` | 11:55:13 / 11:55:13 |
| `docs/630-markdown-wysiwyg-plan.md` / `-test-cases.md`（S-f / S-g 登记） | 15:00:46 / 15:00:55 |

### 结论

- **S-e 已解决。** 被拦下的右键菜单不再静默消失；`sent` 守卫覆盖全部 5 条派发路径，实测没有重复派发；把重派发从 `pending.point` 分支移到 `if / else if` 链之后没有改变非右键路径；`done` 与 `!wrap.isConnected` 的顺序保持了第六轮语义。
- **必须修改：0 条。**
- **建议修改：2 条**（均为本轮新发现的兜底路径遗留，不是 S-e 的回归）：① `replayMenu` 的 `document.body` 兜底打不开任何菜单；② 兜底路径的菜单在右键后约 1.17 秒才出现。
- **S-f、S-g 的登记成立**，实测与第七轮「落实」的表逐行一致，未发现登记遗漏的更严重情形。
- 指定的 9 个浏览器文件 + `text-context-menu` + 单元 + `tsc` 全部通过；旧探针重跑的 BAD 集合与第七轮基线逐条相同。

### S-e 逐项核查

| 核查项 | 结论 | 证据 |
| --- | --- | --- |
| `sent` 守卫覆盖所有派发路径 | 是 | 5 个调用点（1 秒定时器、控件断开、range 恢复、`focusCell` 成功、`focusCell` 失败）全部经 `replayMenu`，其首行 `if (replay.sent) return`，派发前置 `sent = true`；所有调用点都先判 `replay.caught`。`probe-n1` N1-1：restore 成功时 300 ms 内 1 个请求，1800 ms 后仍是 1 个，contextmenu 事件恰好 2 个（原生 + 重派发）；`probe-n2` N2-1 / N2-2：restore 失败时同样只有 1 个请求 |
| restore 成功路径 | 正常 | `probe-n1` N1-1：`menus 1 / open true`；`probe-n4` N4-1：菜单请求在右键后 20.1 ms 发出 |
| 控件已断开 | 正常 | `probe-n2` N2-1（contextmenu 到达时移除 `.cm-md-table-wrap`）、N2-2（WB-137c 形状） |
| 兜底落在正文时的 kind / 命令 / 结果 | 合理，不抛错、不丢字 | `probe-n2` N2-3：`kind = "editor"`；`text.paste` / `pastePlain` / `selectAll` / `undo` 可用，`text.quote` / `cut` / `copy` / `delete` 不可用（正文无选区）；选「粘贴」文档尾部插入 `Z`、无 toast；选「全选」选中全文、无 toast |
| 非右键 / 非组合路径 | 不受影响 | N1-5（无组合的右键）只产生 1 个原生 contextmenu、0 次重派发；N1-7 / N2-6 的非右键路径 0 次派发 |

### 新问题

#### 必须修改

**无。**

#### 建议修改

**建议 1：`replayMenu` 的 `document.body` 兜底打不开菜单，S-e 想消除的「静默吞掉」仍可能复现**

- 触发条件：`document.elementFromPoint(replay.x, replay.y)` 返回 `null`——右键时坐标在视口内，但到派发时（最晚 1 秒后）坐标已移出视口（窗口缩放、页面滚动、编辑器内部滚动）。
- 观测（`probe-n2` N2-4）：在 `document.body` 上派发 `contextmenu` → 0 个菜单请求；在 `f.view().contentDOM` 上派发 → 1 个菜单请求。
- 原因：菜单适配器按 **target** 捕获而不是按坐标——`live-commands.ts` 的 `ownsText(view, target)` 要求 `view.contentDOM.contains(target)`；`textContextSourceAt(document.body)` 返回 `null`，`installTextContextMenu` 的 `open()` 在 `if (!root) return` 处直接返回，不产生任何请求。所以三处 `document.body` 是无效兜底。
- 修改方向：三处兜底元素改为 `view.contentDOM`（始终连接，且落在 `ownsText` 判定内）。
- 建议补的用例：组合中右键后让坐标移出视口，断言仍有 1 个菜单请求。

**建议 2：兜底路径的菜单延迟约 1.17 秒**

- 观测（`probe-n4` N4-2）：控件在恢复前被移除时，菜单请求在右键后 1171.2 ms 才发出；对照 restore 成功时是 20.1 ms。
- 原因：兜底定时器固定 1000 ms，且从交接时开始计时，而不是从「contextmenu 被抓到」开始。
- 修改方向：缩短清理窗口，或在 `hold` 里抓到时启动短定时器派发，1 秒定时器只负责摘除监听器。
- 建议补的用例：WB-137c 追加「菜单请求在右键后 500 ms 内到达」。

### S-f / S-g 登记核对

- **S-f 成立**：主代理的 `/tmp/rev630m/probe-m2.test.ts` 重跑 20/20，输出与「落实」的 10 行表逐行相同；审核另做独立扫描（`/tmp/rev630n/probe-n3.test.ts`，同一字符内 5 个按下比例 × 3 个当前比例 = 15 组，切分 / 整表各一次，共 30 例，30/30 通过）：15 组中 5 组不同，且**每一组都至少有一个点正好落在字符正中（比例 0.5）**；当前点不在正中时两侧完全一致；最大差 1 个字，两侧都可用，不丢字、不跨格（切分侧锚点与延伸点都被 `cell.contains(at.startContainer)` 限制在同一格内）。登记位置已核实（方案 §4.7、用例文档 §6.3）。
- **S-g 成立**：两处 `document.caretRangeFromPoint` 均为可选调用，Firefox 下不抛错、只是拖选延伸不生效；桌面安装包是 Electron（Chromium）。补充：仓库里已有 Firefox 兼容写法可参考（`src/components/chat/composer-editor.ts:222-230` 先试 `caretRangeFromPoint`、再退到 `caretPositionFromPoint`）。

### 其他已确认无误

- 撤销历史与 `onChange`（`probe-n1` N1-7、`probe-k`、`probe-l3`）；不切分路径；只读视图（`probe-l2` L2-7）；两个编辑器同页（`probe-k` K2）；评论锚点所在格（`probe-comments` 2/2、`probe-l4` 8/8）；Tab / Shift+Tab 移格（`probe-k` K4）；⌘A 后键入的撤销分组（`probe-l3` L3-4）。
- 旧探针的 BAD 集合与第七轮基线 `diff` 结果 IDENTICAL：`probe-click` 3 条、`probe-nav` 4 条、`probe-freeze` 1 条、`probe-k` 1 条（K8，探针自身）、`probe-adv` 2 条（P3 Shift+Tab 离开编辑器、P8 点击坐标落在等宽 `|` 中线右侧 0.4 px；另有 P6 是第七轮已注明的探针错误）。
- 整个编辑器被卸载后不再弹菜单（`probe-n4` N4-4：0 个请求）：已无操作对象，属正确行为。
- 探针自身错误自查：`probe-n1` 首跑 N1-2 / N1-3 失败是 `setup` 串拼接漏分号导致的 `SyntaxError`（探针自身写错），已在 `probe-n2` 修正。

### 测试运行（Node 24.18.0，Chrome for Testing 1217，逐文件 `--test-force-exit --test-concurrency=1`）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-typing` / `-table` / `-clipboard`（含 WB-137c）/ `-keys` | 71/71、38/38、26/26、15/15 |
| `markdown-live-ai` / `-comments` / `-panels` / `-split` | 32/32、18/18、13/13、8/8 |
| `text-context-menu` | 11/11 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `npx tsc --noEmit` | exit 0，无输出 |
| `/tmp/rev630l` probe-l2 / l3 / l4 / l9 / l11 | 9/9、6/6、8/8、2/2、2/2 |
| `/tmp/rev630k` probe-k / k2 / k3 | 37/37（1 BAD＝K8 探针自身）、7/7、2/2 |
| `/tmp/rev630j` probe-adv / adv2 / comments | 17/18（P6 探针自身）、12/12、2/2 |
| `/tmp/rev630i` probe-click / detach / start / nav / sel / freeze / ime-stops / perf | 10/10、1/1、14/14、7/7、15/15、7/7、24/24、1/1 |
| `/tmp/rev630m` probe-m2（S-f 主代理探针） | 20/20 |
| 本轮新探针 `probe-n1` / `n2` / `n3` / `n4` | 5/7（2 条为探针自身错误，已在 n2 修正）、6/6、30/30、4/4 |

日志：`/tmp/rev630n/summary-repo.log`、`summary-probes.log`、`run-*.log`、`rerun-*.log`、`probe-n*.log`、`tsc.log`。

### 落实

日期：2026-12-13。两条建议都先写用例并确认失败（WB-137c 的计时断言测得 1012 ms；WB-137d 测得 0 个菜单请求），之后修改 `live/table/widget.ts`。

- **建议 1（兜底元素）**：已修改。`handoff` 的定时器、`restore` 的控件已断开分支、`restore` 的 `focusCell` 失败分支，三处兜底元素由 `document.body` 改为 `view.contentDOM`——文本上下文菜单适配器按 target 捕获，只有落在 `view.contentDOM` 内的 target 才产生请求。新增 WB-137d：组合进行中右键切分表格的单元格，移除控件并把 `document.elementFromPoint` 置为返回 `null`，断言仍产生 1 个 `kind === "editor"` 的菜单请求。
- **建议 2（延迟）**：已修改。`hold` 抓到 `contextmenu` 时启动 150 ms 的 `send()` 短定时器（restore 正常成功时约 20 ms 已在该格上打开菜单，`sent` 守卫保证不重复）；1 秒定时器只负责摘除监听并作最后兜底。WB-137c 追加断言「菜单请求在 500 ms 内到达」。
- `send()` 在 `replay.caught && !replay.sent` 时先 `menuReplays.delete(view)` 再调用 `replayMenu`，因此晚到的 restore 不会重复派发。

测试运行（修复后）：`tests/browser/markdown-live-clipboard.test.ts` 27/27（含 WB-137c、WB-137d）。其余浏览器文件、单元与 `tsc` 由第九轮复审与全量回归重跑。

未执行 `npm run build`；真实 Electron 复验在全量回归之后进行。

## 真实环境缺陷修复第九轮审核

**审核对象与 mtime**（2026-12-13，只读审核。探针与日志在 `/tmp/rev630o/`。仓库文件一律未改，未执行 `npm run build`，未启动真实 Electron。审核开始与结束时各核对一次：`widget.ts` 15:32、`markdown-live-clipboard.test.ts` 15:32，均早于审核开始（15:33），期间无变化。）

### 结论

| 项 | 结论 |
| --- | --- |
| **建议 1（兜底元素 `document.body` → `view.contentDOM`）** | **已解决**。WB-137d 通过，独立复现成立（`elementFromPoint` 返回 null → 恰好 1 个 `kind === "editor"` 的请求，重放目标是 `DIV.cm-content`）。残留 1 处缺口（S-i，低优先级） |
| **建议 2（150 ms 短定时器）** | **主体有效，但新引入 1 个缺陷（S-h）**：restore 晚于 150 ms 时，短兜底抢在仍会到来的 restore 之前派发，菜单随后被 restore 的 `focusin` 撤销（或命令报「文本菜单操作未完成」），这次右键没有任何可用菜单。对照实验证实该场景在建议 2 之前（只有 1 s 兜底）是正常的 |
| **必须修改** | **0 条** |
| **建议修改** | **2 条**（S-h 建议回修或登记；S-i 低优先级） |
| 回归 | 指定 9 个浏览器文件 + 单元 + `tsc` 全绿；第七 / 八轮探针的 BAD 集合逐条与基线相同 |

### 逐项核查

| 核查项 | 结论 | 证据 |
| --- | --- | --- |
| 150 ms 宽限在 restore 正常成功时是否抢先或重复 | 不会 | `probe-o1` O1-1：原生 `contextmenu`@+1.6 ms → 重放@+20.3 ms（target = TD）→ 菜单请求@+20.7 ms；300 ms 时 `menus=1`、`open=true`；1.5 s 后仍为 1。O1-2：重放后的菜单命令仍生效（行变为 `\| 甲Z1 \| 乙1 \|`，无 toast） |
| restore 变慢（> 150 ms）时的副作用 | **有副作用，即 S-h** | `probe-o6` O6-1（帧推迟 400 ms、定时器准时）：重放@155.4 ms 命中重建前的旧 TD → 菜单@156.3 ms → restore 的 `focusin`@429.9 ms → `cancel`@430.1 ms；O6-2：不点命令则无效果、无提示；`probe-o8` O8-1：撤销前点「粘贴」→ toast「文本菜单操作未完成，请重新选择后重试」，命令未生效 |
| 兜底元素在 `elementFromPoint` 返回 null 时 | 正常 | 恰好 1 个 `kind === "editor"` 的请求，重放目标 `DIV.cm-content` |
| 非右键 / 非组合 / 只读路径 | 完全不受影响 | O4-1（无组合的右键）1 个原生请求、无重放；O4-2（组合中的正文右键）1 个原生请求、无重放；O4-3（只读视图）`kind = preview`、无重放；O4-4（持有期间卸载）无错误；1.2–1.5 s 后无第二个请求 |

### 新问题

#### 必须修改

**无。**

#### 建议修改

**S-h：150 ms 兜底会抢在仍会到来的 restore 之前派发，菜单随后被 restore 的 `focusin` 撤销（本次改动新引入的回归）**

- 复现（`probe-o6` O6-1 / O6-2、`probe-o8` O8-1、`probe-o9` O9-1 对照）：正文组合进行中 → 右键切分表格的单元格「甲1」→ 让**帧**推迟 400 ms（定时器仍准时，例如把 `requestAnimationFrame` 包装成 `setTimeout(cb, 400)`）。
- 观测：菜单请求确实产生（落在重建前的旧单元格），但约 275 ms 后被 restore 的 `focusin` 撤销；用户在撤销前点命令则得到 toast「文本菜单操作未完成，请重新选择后重试」。修复前（1 s 兜底）同一场景菜单保持打开、粘贴生效。
- 原因：`send` 只看 `caught / sent`，不判断 restore 是否还会来；`replayMenu` 命中重建前的旧单元格；restore 之后抢焦点 → `text-context-menu.ts` 的 `focusin` → `changed()` → `cancel()`。
- 影响：触发条件较窄（restore 晚于 150 ms），但后果与第七轮 S-e 同类——这次右键没有任何可用菜单。
- 修改方向（审核给出三选一）：① 短兜底只在「不会再有 restore」时派发（判断控件是否还在 DOM）；② 给 `MenuReplay` 增加「restore 仍在等待」标志；③ 让 restore 不再抢焦点（不可单独使用，菜单目标已失效）。
- 建议补的用例：WB-137e。

**S-i（低优先级）：兜底元素只在 `elementFromPoint` 返回 `null` 时才使用，命中编辑器之外的元素时这次右键仍被静默吞掉**

- 复现（`probe-o3` O3-2 / O3-3）：`document.elementFromPoint = () => document.body`（或任意外部元素）+ 正文组合中右键切分表格单元格 → `f.menus` 0 → 0，无任何提示。
- 原因：`document.elementFromPoint(...) ?? fallback` 只有 `null` 才用兜底；命中外部元素时 `ownsText` 与 `textContextSourceAt` 都返回 null，`open()` 直接 return。
- 影响：与 S-e 同类（静默无反馈）；实际可达场景主要是命中点落在编辑器之外（旁侧面板、滚动条等）。
- 修改方向：`replayMenu` 里判断命中元素是否属于兜底元素，不属于时改用兜底。
- 建议补的用例：WB-137f。

### 其他已确认无误

- 只发一次（`sent` + `menuReplays.delete` + `replayMenu` 守卫）在正常、失败、慢 restore 三条路径上都成立。
- 建议 1 的三个兜底点均已改为 `view.contentDOM`；restore 的成功路径仍用单元格本体。
- S-e 场景仍由 150 ms 兜底承担（`probe-o7` O7-1 / O7-2）：无 restore 时菜单在 +154.6 ms 派发（落在 `DIV.cm-content`），帧被推迟时同样在 +153.4 ms 派发且保持打开 → WB-137c 的「500 ms 内出菜单」成立。
- 监听器无泄漏（1 s 定时器摘除监听；`hold` 抓到事件后自摘除）。
- 仓库回归：`markdown-live-clipboard` 27/27、`typing` 71/71、`table` 38/38、`keys` 15/15、`ai` 32/32、`comments` 18/18、`panels` 13/13、`split` 8/8、`text-context-menu` 11/11、单元 70/70、`tsc` exit 0。
- 旧探针重跑的 BAD 集合与第七 / 八轮基线逐条相同。
- 探针自身错误自查（审核自己的，已修正后重跑）：`probe-o2` 的 `while` 少语句体、`probe-o4` O4-2 的正文锚点文本在组合后被改写、`probe-o5` / `probe-o7` 的 setup 串接造成 SyntaxError。

### 测试运行（Node 24.18.0，Chrome for Testing 1217，逐文件 `--test-force-exit --test-concurrency=1`）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-clipboard`（含 WB-137c、WB-137d） | 27/27 |
| `markdown-live-typing` / `-table` / `-keys` | 71/71、38/38、15/15 |
| `markdown-live-ai` / `-comments` / `-panels` / `-split` | 32/32、18/18、13/13、8/8 |
| `text-context-menu` | 11/11 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `npx tsc --noEmit` | 无输出，exit 0 |
| 新探针 `probe-o1` … `probe-o9` | 2/2、2/2、4/4、4/4、2/2、2/2（2 条 BAD 即 S-h）、2/2、1/1（S-h 的第二种表现）、1/1（S-h 的修复前对照） |
| 重跑 `/tmp/rev630n` probe-n1 / n2 / n4 | 5/7（与第八轮同 2 条探针自身失败）、6/6、4/4 |
| 重跑 `/tmp/rev630l` probe-l2 / l3 / l9 | 9/9、6/6、2/2 |

日志：`/tmp/rev630o/summary-repo.log`、`summary-probes.log`、`run-*.log`、`rerun-*.log`、`probe-o*.log`、`tsc.log`。

**未验证项**：真实 Electron 下的右键菜单弹出与系统菜单「编辑」各项；真实中文输入法提交延迟（S-h 的触发条件在浏览器用例里只能用「推迟帧」构造）。

### 落实

日期：2026-12-13。两条都先写用例并确认失败（WB-137e 修复前菜单被 restore 撤销；WB-137f 修复前 0 个菜单请求），之后修改 `live/table/widget.ts`。

- **S-h（短兜底抢在慢 restore 之前）**：已修改，按审核的修改方向 ① 并叠加 ② 的判定。`hold` 抓到 `contextmenu` 后的 150 ms 定时器改为 `sendIfNoRestore()`：只有「本控件已不在 DOM（`!wrap.isConnected`）且没有已登记的 restore（`!restorers.get(view)`）」时才派发；否则交给 restore，1 秒定时器仍作最后兜底。这样 restore 只是慢时菜单仍由 restore 在重建后的单元格上打开；S-e（控件已移除、无 restore）仍在 150 ms 派发。新增 WB-137e：把 `requestAnimationFrame` 换成 400 ms 的 `setTimeout`，断言菜单不被 restore 撤销、粘贴写入 `\| 甲Z1 \| 乙1 \|`、无 toast。
- **S-i（命中编辑器之外时仍被吞掉）**：已修改。`replayMenu` 改为 `const hit = document.elementFromPoint(x, y); (hit && fallback.contains(hit) ? hit : fallback).dispatchEvent(...)`——命中元素不在兜底元素内时改用兜底元素。新增 WB-137f：`document.elementFromPoint` 返回 `document.body`，断言仍有 1 个 `kind === "editor"` 的请求。

测试运行（修复后）：`tests/browser/markdown-live-clipboard.test.ts` 29/29（含 WB-137c–WB-137f）。其余浏览器文件、单元与 `tsc` 由第十轮复审与全量回归重跑。

未执行 `npm run build`；真实 Electron 复验在全量回归之后进行。

## 真实环境缺陷修复第十轮审核

**审核对象与 mtime**（2026-12-13 16:00–16:21，只读审核。探针与日志在 `/tmp/rev630p/`。未改动仓库任何文件，未执行 `npm run build`，未启动真实 Electron。审核开始与结束各核对一次 mtime / sha1，期间无变化。）

| 文件 | mtime | sha1 |
| --- | --- | --- |
| `src/components/editor/live/table/widget.ts` | 15:55:38 | `f0808dadf6456e161c8fb898bc3ac1b2fca53cfc` |
| `tests/browser/markdown-live-clipboard.test.ts` | 15:55:14 | `77b6f83f72b4810562ae589ccc9ca5fb5a31b494` |

### 结论

- **S-h 已解决。** 帧推迟 400 ms 时 150 ms 短定时器没有抢先派发；菜单由 restore 在重建后的单元格上打开（`probe-p1`：合成派发 435.2 ms、目标 `TD`「甲1」、无 cancel、粘贴落到 `\| 甲Z1 \| 乙1 \|`）。原复现 S-h 的 `probe-o6`（基线 2 条 BAD）与 `probe-o8`（基线 1 条 BAD）重跑 **BAD 均为 0**。
- **S-i 已解决。** 命中格内子元素时仍落在该格：格式标签 `<strong>`（`probe-p2` P2-1：粘贴落 `\| **甲Z1** \| 乙1 \|`）与**真实评论锚点** `<mark class="text-comment-anchor">`（`probe-p6` P6-1：合成派发目标就是该 `<mark>`，粘贴落 `\| 天Z衡宗 \| 北境 \|`，无 toast）；命中编辑器之外（`document.body`）时用兜底、仍是 1 个 `kind === "editor"` 请求（P2-2）。
- **必须修改：0 条。** **建议修改：2 条**（均为延迟边界，不是功能失效）。

### 逐项核查

| 核查项 | 结论 | 证据 |
| --- | --- | --- |
| `sendIfNoRestore` 的两个条件是否覆盖「restore 还会来」 | 是 | `!wrap.isConnected && !restorers.get(view)`；帧推迟时 150 ms 不派发，restore 在 435 ms 派发 |
| S-h 场景（帧推迟 400 ms） | 菜单由 restore 打开、保持有效 | `probe-p1` 2/2；`probe-o6` / `probe-o8` BAD 由 2 / 1 降为 0 |
| S-e 场景（控件被移除、无 restore） | 仍在 500 ms 内出菜单 | WB-137c 通过 |
| `replayMenu` 的 `fallback.contains(hit)` 是否把菜单开到错误目标 | 未发现缺陷 | 命中格内 `<strong>` / 真实评论锚点仍落在该格；命中编辑器内非表格元素时按设计作用在该元素（P2-3：命中 `.cm-line` → `kind = editor`）；命中编辑器之外 → 兜底 `view.contentDOM` |
| 仍只派发一次 | 成立 | `probe-n1` N1-1（300 ms 1 个、1800 ms 仍 1 个）、`probe-n2` N2-1 / N2-2、P1-1 / P2-* / P4-1、`probe-o6` / `o8` |
| 非右键 / 非组合 / 只读路径 | 不受影响 | `probe-n1` N1-5 / N1-7；只读路径 `handoff` 不注册（`isSplit()` 要求 `!view.state.readOnly`） |

### 新问题

#### 必须修改

**无。**

#### 建议修改

**建议 1：restore 永远不会来、但控件仍在 DOM 时，菜单要等满 1 秒**

- 复现（`probe-p3` P3-1）：让 `view.contentDOM.blur` 不生效（组合不结束、控件不重建）→ 正文组合 → 右键单元格「甲1」→ 合成 `contextmenu` 派发在 **1002.7 ms**（1 秒兜底），而不是 150 ms；菜单目标仍是该格 `TD`、未取消、无 toast。
- 原因：`sendIfNoRestore` 以 `!wrap.isConnected` 为必要条件；控件仍在 DOM ⇒ 150 ms 兜底被抑制。第八轮（无条件 150 ms）这一情形是 150 ms 出菜单，但菜单落在正文而非该格，且随后会被 restore 的 `focusin` 撤销——**旧行为更快但目标错、会被撤销**；新行为目标对、不被撤销，只是延迟 1 秒。
- 修改方向：把判据从「控件是否还在 DOM」换成「组合是否已结束 / 是否已发生重建」。

**建议 2：`restore` 早退时不清 `restorers`，留下陈旧条目，使 150 ms 兜底被无谓抑制**

- 触发：新控件已登记 restore，但在它的 rAF 触发前控件被移除 → `restore` 走 `!wrap.isConnected` 早退分支，该分支在 `return` 之前没有执行 `restorers.delete(view)`。
- 影响：此后 `sendIfNoRestore` 的第二个条件恒为假，150 ms 兜底被永久抑制，菜单只能等 1 秒定时器。
- 修改方向：把 `restorers.delete` 提到 `!wrap.isConnected` 判断之前（或在早退分支内一并删除）。

#### 登记（非本轮回归）

**组合进行中 1 秒内两次右键会开出两个菜单**（`probe-p3` P3-2）：两次原生右键后合成派发分别在 2438.7 ms、2567.8 ms，`f.menus.length = 2`，第二个菜单会取消第一个。原因是两个 `handoff` 各登记一个 `MenuReplay`，`menuReplays.set(view, replay)` 覆盖前一个，而两个 1 秒兜底各自 `send()` 一次，`sent` 守卫按 replay 而非按 view。第八轮代码同样会发两次，不是本轮引入；且该情形需要组合持续不结束（真实环境里第一次右键的 blur 通常就结束组合并触发重建）。

### 其他已确认无误

- 探针自身错误（本轮 3 处，均为探针写错）：`probe-o8` 把选命令的时机写死在 260 ms（修复后菜单由 restore 在约 436 ms 打开），放宽到 700 ms 的 `probe-o8b` 1/1 通过且原 BAD 消失；`probe-p5`（向单元格注入 `<mark>`）改变了 `api.identity()` 导致 `assertCurrent` 失败，改用真实评论锚点的 `probe-p6` 正常；`probe-n1` 的 2 条失败是第八轮基线已有的 setup 串接 SyntaxError。
- `probe-n1` / `probe-n2` 的全部 note 与基线**逐字相同**；`probe-o1` / `o3` / `o7` / `o9` 重跑 BAD 均为 0。

### 测试运行（Node 24.18.0，Chrome for Testing 1217，逐文件 `--test-force-exit --test-concurrency=1`）

| 文件 | 结果 |
| --- | --- |
| `markdown-live-clipboard`（含 WB-137、WB-137b–f） | 29/29 |
| `markdown-live-typing` / `-table` / `-keys` | 71/71、38/38、15/15 |
| `markdown-live-ai` / `-comments` / `-panels` / `-split` | 32/32、18/18、13/13、8/8 |
| `text-context-menu` | 11/11 |
| 单元 `tests/unit/markdown-live-*.test.ts` | 70/70 |
| `npx tsc --noEmit` | exit 0，输出为空 |
| `/tmp/rev630o` probe-o1 / o3 / o6 / o7 / o8 / o8b / o9 | 2/2、4/4、2/2（BAD 2→0）、2/2、0/1（探针时序假设失效）、1/1、1/1 |
| `/tmp/rev630n` probe-n1 / n2 / n4 | 5/7（2 条探针自身）、6/6、4/4 |
| 本轮新探针 `probe-p1` / `p2` / `p3` / `p4` / `p6` | 2/2、3/3、2/2（1 条 BAD 为已登记的双菜单）、1/1、1/1 |

日志：`/tmp/rev630p/summary-repo.log`、`summary-probes.log`、`summary-probes2.log`、`run-*.log`、`probe-*.log`、`tsc.log`。

**未覆盖项**：真实 Electron 安装包复验、真实 IME 下的组合时序（探针用 CDP `Input.imeSetComposition` 模拟）。

### 落实

日期：2026-12-13。

- **建议 2（陈旧 `restorers` 条目）**：已修改。`restore` 的 `!wrap.isConnected` 早退分支现在先 `if (restorers.get(view) === restore) restorers.delete(view)`，再处理被拦下的菜单；陈旧条目不再抑制 150 ms 兜底。复跑 `markdown-live-clipboard` 29/29；`probe-p3` 2/2（双菜单 BAD 为已登记项）、`probe-p4` 1/1，与修改前一致。
- **建议 1（控件仍在 DOM、restore 不会来时等满 1 秒）**：登记为已知延迟边界，不改行为。理由：改判据要监听组合结束 / 重建信号，而第八轮 S-h 的教训正是「抢在慢 restore 之前派发会让菜单被撤销」；现状是目标正确、不被撤销，只是等满 1 秒，且真实环境里第一次右键的 `blur` 通常就结束组合并触发重建。已写入用例文档 §6.3。
- **组合进行中 1 秒内两次右键开出两个菜单**：登记，不改（非本轮引入，需组合持续不结束）。已写入用例文档 §6.3。

未执行 `npm run build`；真实 Electron 复验在全量回归之后进行。

## 真实环境复验（第七至十轮落实后）：发现与处理

日期：2026-12-13。全量回归后 `npm run build`，用同一驱动跑真实 Electron。第一次运行（`offline-r8`）有三处失败，全部来自上一轮新增、此前从未在真实 Electron 跑过的驱动子步骤。

### BUG-630-06 文末有孤儿评论时，⌘A 全选后键入会多出一个换行（产品缺陷，已修复）

- 现象：世界观介绍（文末有一条孤儿评论）在「正文」与「切分状态」两处，⌘A 选中全文（0–852）后键入 `abc`，文档变成 `abc\n`（多一个空行）；其余五个编辑器（伏笔内容、文首表格、只有表格、CRLF 文本设定、试验场样文）都是 `abc`。
- 原因：`LiveMarkdownView.tsx` 的 `beforeinput` 只在「输入含换行」或「选区有一端落在顶层表格内」时接管；⌘A 的选区两端是文首与文末，都不在表格内，于是放行浏览器原生编辑。文末的孤儿评论气泡是块控件，浏览器删掉选区再插入文字后，CodeMirror 从 DOM 读回时多出一个换行。
- 浏览器夹具复现（`/tmp/rev630m/probe-c1.test.ts`）：无孤儿评论 → `abc`；有孤儿评论 → `abc\n`。事务记录（`probe-c2`）显示第一笔替换插入的就是 `Text(["a",""])`。
- 修复：任何非空选区都按 CodeMirror 的选区替换（`view.state.replaceSelection`），空选区仍交给 CodeMirror；`selectionTouchesTable` 随之删除（其判据已包含在新规则里）。
- 用例 WB-209b（`markdown-live-comments`）：文末有孤儿评论时 ⌘A 全选后键入 `abc`，整篇恰为 `abc`。修复前失败，修复后通过。
- 回归：`markdown-live-*` 13 个文件 + `text-context-menu` + 单元 + `tsc` 全部通过（typing 71/71、table 38/38、clipboard 29/29、keys 15/15、ai 32/32、comments 19/19、panels 13/13、split 8/8、chrome 18/18、format 16/16、diagram 20/20、fidelity 8/8、webkit 1/1、text-context-menu 11/11、单元 70/70、`tsc` 无错误）。

### 驱动子步骤的两处修正（不是产品缺陷）

- **WE-04「从源码行按 Tab 进入表格」**：真实应用里 Tab / Shift+Tab 从源码行出发都会把焦点带出编辑器（应用焦点顺序里编辑器之后还有其它可聚焦元素），表格随即整表渲染；最小浏览器夹具里 Tab 会绕回表格首格，所以浏览器用例 WB-38o 通过。WYS-09 只规定格内 Tab 移格，从正文按键进入表格不在方案范围内（第五轮审核 S-b 已注明）。子步骤改为：程序 `focus()` 单元格（第五轮 S-b 的第三条进入路径）后断言焦点留在该格、整表渲染、卡片出现、键入写入该格；真实 Tab / Shift+Tab 的结果记为 note（`offline-r10`：焦点离开编辑器）。
- **WE-19「切分状态右键」**：全量运行时第一次右键没有产生菜单请求，单独跑 WE-19 或 WE-17+WE-19 都通过。诊断（`offline-r9-diag2`）显示目标单元格在视口外（`y = 1024.8`，视口高 900，`elementFromPoint` 返回 `null`）——前序用例把编辑器滚到了别处，而子步骤没有先把单元格滚进视口。已在取点前 `scrollIntoView({block:'center'})` 并等待 350 ms。

### 复验结果

- **离线全量 `offline-r10`**：WE-01–05、07–09、11、12、14、15、17、19、20 全部通过；WE-06 / 10 / 13 归联网运行，WE-16（系统中文输入法，手工）与 WE-18（Windows）未执行。离线守卫 4 次启动，被拒 2 次（均为 WE-12 离线布局检查主动发起的润色请求），渲染层 http(s) 0、监听服务 0、页面错误 0、CSP 违规 0、协议处理器失败请求 0。
- **联网全量 `online-r16`**：WE-02 5/5（三阶段保存经真实模型落库，关闭重开一致）、WE-06 14/14、WE-10 7/7、WE-12 21/21、WE-13 2/2、WE-20 6/6 全部通过；2 次启动，渲染层 http(s) 0，页面错误 0。
- 全量回归（`npm test` 5922 项 56 失败、`npm run test:package` 51 项 11 失败、浏览器全量 114 文件 1675 项 50 失败且失败文件与 2026-12-12 基线一致）见验证文档 §12.1；`npm test` 与打包的失败文件均不涉及实时预览编辑器。

