# 630 · 测试用例独立审核（第 1 轮）

日期：2026-12-12。审核对象：`docs/630-markdown-wysiwyg-test-cases.md` 第 1 版。对照：方案第 3 版、设计稿 README v23、`check-flow.mjs` / `check-flow-items.txt`、AGENTS.md、`implementation-boundaries.md`。审核人：独立子代理，只读，未改任何文件。

结论：3 个阻断、11 个主要问题、15 个次要问题。三个阻断都在执行层面：右键路径的夹具不完整，真实 Electron 没有数据来源，真实目标缺少剪贴板三条路径的验证。主代理核对 `docs/reuse-manifest.json` 条目同时有 `disposition`（如 `reuse`）与 `status`（如 `adapted-desktop-boundary`）两个字段，方案 §4.12 写错字段属实；落实见用例第 2 版 §7 与方案第 4 版 §9。

## 阻断

- **B1 右键菜单路径照写无法执行**
  - 问题：§0 写「右键菜单经 `installTextContextMenu` 的捕获接口」，但没有这个公开接口。实际路径是：真实右键（`contextmenu` 捕获）→ `DesktopCommandController` 安装的 `installTextContextMenu` → `window.desktop.showTextContextMenu(request)`。§0 的 `window.desktop` 替身只列了三个剪贴板方法，没有 `showTextContextMenu`、`cancelTextContextMenu`。缺这两个方法时会抛「本地菜单尚未就绪」，§3.7 每一条用例的第三条路径都跑不起来。
  - 证据：`DesktopCommandController.tsx:39`；`text-context-menu.ts:48-77`；先例 `tests/browser/text-context-menu.test.ts:25-27,49-55`（`menus` 记录请求，`chooseMenu` 选命令，`click({button:'right'})`）；`selection-ai.test.ts:77`。
  - 修改：§0 替身补 `showTextContextMenu`、`cancelTextContextMenu`、`command`、`onEvent`；右键写明做法：真实 `click({button:'right'})`，记录请求，再由 `chooseMenu(id)` 选择命令；§3.7 每条用例加断言：请求中的 `kind`（正文为 `editor`、只读为 `preview`）和 `commands` 中各项的启用值；单元格框选时，右键点在所选区域内，并断言框选在菜单打开后仍然保留。

- **B2 真实 Electron 没有数据来源**
  - 问题：测试根照 position-616 复制，写的是空 `catalog.json`，里面没有作品。WE-02 至 WE-14 需要世界观、文本设定（含评论目标）、伏笔、叙事规划视角、试验场样文、表格与图表样本、创作流程的「创作简报」，用例没有写这些数据怎么来。创作简报需要一次完成的创作流程，靠手工点出来不可复现。
  - 证据：memory 中 position-616 的记录；`scripts/seed-selection-ai.ts`（docs/612 用合成数据建作品的先例）。
  - 修改：新增 `scripts/seed-markdown-live-630.ts`，只建合成数据，只接受 `~/shakeink-test-roots/markdown-630*` 路径；用例写明种子内容：含 CRLF 文档、12 行长表、一张图表、一个评论线程、一条孤儿评论、`StoryWorkflowPanel` 的 brief；WE 各项引用这些种子。

- **B3 真实目标缺少三条剪贴板路径，原生菜单「点击」方式也未定义**
  - 问题：方案 §6 和 §7 要求在真实 Electron 中，对正文与单元格内的 ⌘C、⌘X、⌘V、⌘A、⌘Z，分别经快捷键、原生菜单、右键菜单三条路径验证。这正是方案审核 B1、B2 指出的最大风险，docs/598 也说明模拟层会掩盖这类问题。现有 WE 只覆盖：WE-04 的 ⌘C 与「拷贝」，WE-05 的 ⌘Z 与「撤销」，WE-14 只读文档的右键复制。正文与单元格的 ⌘X、⌘V、⌘A，以及可编辑区的右键菜单都没有。「经真实原生菜单点击」在自动化中做不到。现有驱动用的是主进程 `Menu.getApplicationMenu().getMenuItemById(id).click()`（`scripts/smoke-commands.mjs:55`），右键菜单用的是 `Menu.prototype.popup` 钩子（`scripts/verify-api-key-reveal.mjs:51-58`）。
  - 修改：新增 WE 矩阵：{正文, 单元格单格, 单元格框选} × {复制, 剪切, 粘贴, 全选, 撤销} × {`sendInputEvent`, 菜单项 `click()`, popup 钩子选项 `click()`}，逐格记录结果；证据口径写成「主进程菜单项处理器触发（非操作系统点击）」，不写成「真实点击」。

## 主要

- **M1 缺少 WebKit 一轮，非桌面后备路径也没有用例**：方案 §7 写明要用 playwright WebKit 再跑一遍，只作为引擎差异参考，用例全文没有 WebKit；§6.2 第 140 项映射到的 WB-100、WB-120 都在 Chromium 中跑并走桌面替身；方案 §4.7 的浏览器后备（原生 `copy`/`cut`/`paste` 事件、`navigator.clipboard.write`）没有用例。修改：选定 §3.5 至 §3.8 的用例在 WebKit 中各跑一次，口径「引擎差异参考」；后备路径加无 `window.desktop` 变体或写明剔除理由，并改正第 140 项映射。
- **M2 CDP 输入与输入法组合能否到达 CodeMirror，没有前置确认**：CodeMirror 在 Chrome 126 及以上默认使用 EditContext（设计稿打包可见 `EDIT_CONTEXT!==!1&&!(chrome_version<126)&&(this.editContext=…)`），Playwright 的 Chromium 和 Electron 44 都满足；现有用例已记录无界面 CDP 按键到不了 Monaco 的 EditContext，只能用 `executeEdits` 输入（`selection-ai.test.ts:28-30`）。用例没写正文文字怎么输入；`Input.imeSetComposition` 能否在 EditContext 上触发组合未经验证；WB-45、WB-73、WB-82、WB-256 依赖这一点。修改：新增 WB-00 夹具探针（`Input.insertText` 与 `dispatchKeyEvent` 输入进入 `view.state.doc`；`imeSetComposition` 期间 `view.composing === true`；单元格内有 `compositionstart`）；探针不通过时相关用例记为未执行，不得用 `view.dispatch` 冒充；Monaco 侧沿用 `monacoType`（`executeEdits`），写进 §0。
- **M3 WYS-24 `focusText` 和 WYS-25「跟随桌面正文设置」没有用例**：新增 `focusText(text)` 用例（选区等于首个匹配，所在行在滚动区中线 ±1 行；代码视图走 Monaco）；新增桌面正文字体、字号、行高设置生效用例（`.cm-line` 计算样式与同设置下旧 `.markdown-body p` 相同）。
- **M4 WYS-20 的「表格」类别既没有机制也没有用例**：`TextKind` 只有七类；表格与单元格目标的请求是否告诉模型「这是表格行，要保持列数」没有断言。修改：加 WI 项断言 `target: table/cells` 时提示词含表格说明；方案补机制或台账记偏差。
- **M5 CRLF 只覆盖了分屏替换**：方案 §4.2 的换算边界还有评论锚点、AI 选区与引文、Monaco 交互。修改：WB-200/201、WB-220、WB-12 加 CRLF 变体。
- **M6 撤销判定和「实时预览常驻、Monaco 按需挂载」覆盖不全**：WB-12 中途加一次 Monaco 编辑并断言不被预览 ⌘Z 撤销；预览视图下 `.monaco-editor` 数量为 0，离开代码视图后 Monaco 已卸载；WB-224 加「替换后切到代码视图按 ⌘Z / 菜单撤销」；「文字不等」分支可能不可达，请写用例触发或注明不可达并反馈方案。
- **M7 只读复制（WB-129）的路径和观测方式不明**：方案 §4.9 一处写经 `copySpanningSelection` → `execCommand('copy')`，另一处写正文适配器以 `kind:"preview"` 提供，而 `captureTextShortcut` 先命中适配器（`DesktopCommandController.tsx:56-60`）；走 `execCommand` 时不经过替身（`text-shortcut-source.ts:38-46`）。修改：写明预期路径与观测方式；快捷键与右键两条路径的内容都等于源码子串。
- **M8 外链图片的预期与夹具断言、方案机制互相矛盾**：WB-40 要求不发起网络请求，方案 §4.13 却会创建 `<img>` 由主进程拦截。修改：方案定为非 `shakeink:`/`data:`/`blob:` 地址不创建 `<img>`，直接显示 alt 与提示；WE-01 种子放一张外链图片验证。
- **M9 部分图表用例在 esbuild 单文件夹具里无法观测**：无 `splitting` 时 `import("mermaid")` 被内联，WB-174 看不出懒加载；KaTeX 字体需要 `.woff2`/`.woff` loader；WB-168 需要 `ThemeProvider`。修改：WB-174 改为模块级加载计数或移到 WE 层看 `out/_next/static/chunks` 请求；§0 补字体 loader 与 `ThemeProvider`。
- **M10 既有用例的修改和回归登记不全**：RU-03 循环加入 `liveEditor.escape` 属改动既有用例，登记 §6.3；CR611-61（`chapter-reader.test.ts:101-109`）列入回归，并新增 WU 逐个校验本次改动的清单文件 `currentSha256` 与 `status`（方案写的 `disposition` 字段名有误）；`workspace-surfaces.test.ts:34-44` 用 AST 找 `"grid min-h-0 flex-1"`，live 分支不得复用该类名或调整用例；WU-61 补 `desktop-command-controller.test.ts`（:20 假元素）、`editor-comment-command*.test.ts`、`text-shortcuts.test.ts`、`shortcut-settings.test.ts`；`chat-message-tone-panels.test.ts:22,60`、`work-menu-items.test.ts:74-75`（`.cm-content` 的 `role="textbox"` 可能使 `getByRole('textbox')` 多匹配）列入回归；写明全量浏览器回归与 HEAD 基线（worktree）按测试名比对、xargs 传文件并确认测试数大于 0。
- **M11 真实 Electron 漏了三个调用点**：文本设定（含概念解释）、叙事规划视角、试验场样文。修改：补 WE 各键入、加格式、保存、重开比对；文本设定另做一次评论。

## 次要

- 第 3 行「220 条断言」应改为：items 文件 220 行，其中 145–148 为选择器字符串，130、131 为模板各展开 5 种形状，共计 224。
- §6.1：「许可与离线」行引用的 WB-164 无关；WB-13、WB-34、WB-41、WB-44–WB-47、WB-69、WB-73、WB-273、WE-14、WU-45、WU-46 未映射；WB-13 补进 WYS-22，WB-14 补进 WYS-19。
- §6.2 遗漏：第 37 项（WB-27 未写粗体移开后隐藏）、第 40 项（列表、引用撤销）、第 89 项（处理表格时不改动表格）、第 102 项（⌘Z 撤销 AI 替换）、第 132、135 项（撤销粘贴）。
- WYS-02 补列表与引用开头退格、隐藏行内标记处退格一次删去整个标记。
- WYS-08「多出宽度给『输入修改要求…』」无断言；WU-11「极窄」无预期。
- WU-28 缺「表头可见但卡片在可视范围外」情形（`table.js:339`）。
- WU-44 直接定在浏览器层。
- WI-03 同时断言 HTTP 状态码（400/422，`selection-ai.ts:43-50`）并写明 1500 字的计数方式；WI-08 经 `routes.generated.ts` 分派；WI-10 由 `tests/unit/plot-template-library.test.ts:23-24` 校验计数（31→32，502→503）。
- WU-84 补真实 preload 暴露 `writeClipboardContent` 并调用新通道（参照 `backup-removal-main.test.ts:19-23`）与主进程 `clipboard.write` 收到 `{text, html}`。
- WB-47 改测 `view.dispatch` 耗时（CDP 输入）；WB-181–185 给容差（k 差 ≤ 0.05、到顶到底差 ≤ 2 px）。
- WB-250「栈空时不触发 `ai.stop`」与方案冲突，改为「无对话生成时」；WB-251 断言 `input.cancel` 未执行；WB-254 写出当前具体表现（Esc 被吞、图表源码保持打开）。
- 无用例：`text.pastePlain`；实时预览中 `md.image`、`md.escapeMarkup`、`md.reference`（应提示「此命令在当前视图不可用」）；显式 `defaultMode`；代码视图插入图表先切预览；创作要求单元格内 Shift+Enter 无动作；`escapeLayer` live 分支收拢选区。
- 无断言：CodeMirror DOM 无 `.markdown-body`/`[data-block]`、块控件有 `[data-live-widget]`；Mermaid `securityLevel:"strict"`（`click … call`、HTML 标签不执行）；渲染失败后 `<body>` 不残留 Mermaid 错误节点；大文档首帧表格不闪现源码。
- WE-01 写明断网方法并与需要模型的 WE-10 分两次运行；WE-08 改为 `document.fonts` 中 KaTeX_* 均 loaded 且无失败请求；WE-10「处理期间无外部请求以外的网络」改写；WE-15 写明基线做法（HEAD 构建经 `SHAKEINK_APP`，同种子截图比对）；引用验证报告 `docs/630-markdown-wysiwyg-verification.md`。
- §5 `check-browser-file-regression.mjs` 需要证据标签参数（脚本 :9-11）；macOS 需设 `SHAKEINK_TEST_CHROMIUM`。
- §0 `desktop:command` 事件应称「同一渲染层后半段」（`DesktopApp.tsx:160` → `DesktopCommandController.tsx:87-99`），主进程前半段只能在 WE 层验证。
- 台账：WE-16 未执行时 WYS-23 只能记为部分真实通过。

## 确认无误

- CDP 按键能到达 `DesktopCommandController`（窗口捕获 `keydown`，`DesktopCommandController.tsx:159`；`selection-ai.test.ts:131-140` 先例；SA-79 经 CDP ⌘Z 可用，:451-460）。
- `desktop:command` CustomEvent 能重现原生菜单在渲染层的路径（`DesktopApp.tsx:160`；`DesktopCommandController.tsx:87-99,161`）。
- 证据分级符合 AGENTS.md；测试根隔离，证据不复制 `state.json`。
- RB-14b 识别正确；SAU-12 集合不变；WU-65 预期与 RU-03 同构断言一致。
- 241 个用例 ID 无重复；除 WB-164 外交叉引用都能对上。
- §6.2 抽查范围与 items 文件一致；剔除 145–148 有依据（`check-flow.mjs:448-451`）；WB-89、WB-110 收纳顺序与 `table.js:277-280` 一致；WU-28 与 `table.js:333-351` 一致。
- 无模型提示与修改要求框宽、SSE 事件类型、`coverage.json` 计数、`liveEditor.escape` 分组均与源码一致。
- 测试根做法与 memory 记录一致，`~/shakeink-test-roots/position-616` 存在。
