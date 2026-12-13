# 631 创建作品弹窗：拖入与打开文件夹 / 小说文件 调研

日期：2026-12-11。状态：调研完成，UI 设计稿 `design/work-entry-drag-drop/index.html` 待用户审核；尚未进入技术方案、用例与实现。文档编号取 631（630 为并行进行中的 markdown-wysiwyg 任务）。

## 1. 用户需求

- 创建作品弹出框需要支持文件拖动。
- 用户可以将文件夹或文件拖到弹出框中「作品名称」下方的大方框区域内。
- 拖到此大方框区域内但鼠标还未松开时，大方框高亮显示。
- 在创建作品弹出框中，支持拖动和打开文件夹和任何小说文本文件（txt、markdown、pdf、epub、html 等）。
- 2026-12-11 追加（已确认）：大方框中已有选择好的文件或文件夹时，同样可以把文件夹或文件拖到该区域，以更换当前文件或文件夹。
- 2026-12-11 追加（已确认）：① 点击或悬停在弹出框标题上弹出下拉列表（创建作品、打开作品、导入作品），标题右侧有向下箭头小图标提示可下拉；② 选择列表项可切换三种弹出框模式；③ 创建作品模式的方框文案为「选择或拖入文件夹」，不包含文件，但实际仍可打开和拖动作品文件，选择或拖动文件时按内容自动切换为导入或打开模式；④ 导入作品模式文案为「选择或导入文件夹、作品文件」；⑤ 无论在哪种模式，都会根据打开或拖入的文件夹或文件内容识别并切换到实际模式。

## 2. 现状（源码核对）

### 2.1 弹窗与渲染层状态

- `src/components/desktop/WorkEntryDialog.tsx:190-192`：未选时大方框只有一行「选择此电脑上的文件夹」和一个「打开」按钮。
- `src/components/desktop/WorkEntryDialog.tsx:193-206`：已选后显示文件夹名、`displayPath`、「更换」与识别结果行；识别中显示「正在识别文件夹内容…」。
- 样式 `src/components/desktop/work-entry-dialog.css:66-81`：`.we-folder` / `.we-folder-empty` / `.we-picked` / `.we-detect`。
- `src/lib/desktop/work-entry.ts:98-117` `chooseWorkFolder()`：调用主进程 `choose`，拿到 `{ id, probe }` 写入 store；`phase` 为 `idle | choosing | confirming`。
- `src/lib/work-entry-rules.ts:7-36`：类别决定标题与主按钮（创建作品 / 打开作品 / 导入作品）、书名自动填写与可确认条件。

### 2.2 主进程入口与安全模型

- `desktop/main/index.ts:175-181`：`showDialog` 只用 `dialog.showOpenDialog`，`properties:["openDirectory","createDirectory"]`，标题「选择作品文件夹」。**当前只能选文件夹。**
- `desktop/main/work-entry.ts:35-39`：`folderIdentity` 要求是目录，否则报 `NOT_DIRECTORY`；`:57-77` `choose` 保存 `{ owner, path, device, inode, probe, grant }`；`:79-100` `confirm` 重新识别并复核；`:102-110` `source` 把选择时捕获的授权交给导入。
- `desktop/shared/work-entry.ts:29-46`：动作只有 choose / confirm / release / drop / revoke，注释明确「渲染层只拿不透明 id，从不发送路径」。
- `desktop/main/index.ts:594-610`：IPC 校验 `trusted(event)`、owner、窗口 / 会话 / 关闭状态。
- `desktop/preload/index.ts:1-55`：只暴露 `window.desktop` 的 IPC 封装，**没有 `webUtils`**。

### 2.3 文件夹识别

- `desktop/main/work-entry-probe.ts:11-16`：遍历上限深度 4、2000 项、样例 6、摘录 800 字；`UNSUPPORTED_BOOKS = epub / mobi / azw / azw3`。
- `desktop/main/work-entry-probe.ts:44-101`：先判受保护目录与作品内部目录，再判空文件夹、作品清单，再广度遍历统计可导入文件与不支持文件；单个文件时建议书名取文件名，多个文件取文件夹名。

### 2.4 导入管线

- `desktop/shared/novel-import.ts:15`：`IMPORT_FORMATS = txt, md, doc, docx, pdf, html, htm`。**没有 epub。**
- `desktop/main/novel-import-files.ts:13`：单文件 50 MiB、总量 100 MiB、5000 项、2500 万字符、ZIP 1 万条目 / 100 MiB。
- `desktop/main/novel-import-files.ts:61-70`：`captureNovelSourceGrant` 已支持普通文件与文件夹，拒绝符号链接、要求可读、记录整条祖先链身份。
- `desktop/main/novel-import-files.ts:153+`：`scanNovelSources(paths, { grants })` 支持多个授权与单个文件。
- `desktop/main/novel-import.ts:2162-2176`：`chooseEntry` 目前只把 **一个** 授权交给 `readChosen`。
- `desktop/main/index.ts:225-242`：导入自己的来源选择在 macOS 用原生 `openFile + openDirectory + multiSelections`（带扩展名过滤），其他平台用应用内来源选择器。

### 2.5 拖拽与窗口行为

- 应用内拖拽只有实体卡片：`src/components/chat/chip-drag.ts:53-56` 用自定义 MIME 判断，`ChatPanel.tsx:2186-2194`、`RevisionComposer.tsx:252-256` 只接受卡片。**文件拖拽目前没有任何处理。**
- `desktop/main/index.ts:1064` 已拦截 `will-navigate`，拖入文件不会让窗口跳转。

### 2.6 Electron 取路径能力

- 版本 `electron 44.6.0`（package.json）。`File.path` 已移除，需在预加载用 `webUtils.getPathForFile(file)`。
- `node_modules/electron/electron.d.ts:20047-20061`：传入非 File 抛错；JS 构造、没有磁盘文件的 File 返回**空字符串**。官方文档示例即「渲染层把 File 交给预加载暴露的函数，预加载取路径后再走 IPC」。
- 文档没有说明拖入的**目录**是否返回路径，见 §5 待实证项。

## 3. 差距与方案要点

### 3.1 拖入取路径

渲染层在放置区处理 dragenter / dragover / dragleave / drop，只在 `dataTransfer.types` 含 `Files` 时响应；drop 后把每个 `File` 交给预加载新增的 `pathForFile(file)`，得到路径数组再发主进程。**渲染层从此会发送路径**，主进程必须按不可信输入处理：沿用 `captureNovelSourceGrant` 的符号链接 / 可读 / 身份链校验、受保护目录判断与条数上限。

### 3.2 主进程：来源从「一个文件夹」扩到「一个文件夹或一组文件」

- 新增带路径的来源动作，以及 `probe` 的文件分支：文件只能作为导入来源（`novel`），不能作为建书目录。
- entry 持有多个授权，`source()` 返回数组，`chooseEntry` 把全部授权交给 `readChosen`。
- `confirm` 复核：文件夹仍重新识别；文件按 `verifyNovelSourceGrant` 复核。
- 「打开」在 macOS 用 `openFile + openDirectory + multiSelections`；Windows / Linux 原生对话框不能同时选文件与文件夹，需要两个按钮或改用应用内选择器。

### 3.3 EPUB

导入器没有 EPUB 分支。EPUB 是 ZIP + XHTML，现有 `zipParts` / `unzipPart`（条目数、膨胀大小、CRC、加密与 ZIP64 拒绝）、`htmlText`、`xmlText`、`sections` 可复用（`desktop/main/novel-import-files.ts:254-361`）。加入后需同步：`IMPORT_FORMATS`、probe 的可导入集合、弹窗「暂不支持」文案、导入来源选择器的扩展名过滤。MOBI / AZW 仍不支持。

### 3.4 交互

- 放置区 = 作品名称下方整块大方框（空态与已选态都算）；拖入未松开时高亮；松开后进入与「打开」相同的识别流程。
- 已选态同样是放置区（已确认）：拖入未松开时整块高亮，方框上沿显示「松开即可更换」；松开后直接替换当前选择，等同点「更换」，不需要二次确认。
- 不能用的拖入（文件夹与文件混合、多个文件夹）不做选择，保持原有选择，只在方框下方提示；识别中、确认中不响应新的拖入。
- 非文件拖拽（文本、实体卡片）不高亮；识别中 / 确认中不响应。
- 已选后再拖入等同「更换」。
- 逐条文案与状态见设计稿。

### 3.5 标题下拉与三种模式

- 标题从「由识别结果决定的纯文本」改为「可下拉的模式切换器」：悬停或点击打开列表，标题右侧加 ▾ 提示；键盘 ↓ 打开、↑↓ 切换、↩ 确定、Esc 只关列表（与弹窗内已有的 AI 起名菜单、创建方式菜单同一套交互）。
- 模式决定标题、主按钮与方框空态文案：创建「选择或拖入文件夹」（文案不提文件，能力不变）、打开「选择或拖入作品文件夹」（需求未指定，待审核）、导入「选择或导入文件夹、作品文件」。
- 内容决定实际模式：空文件夹 → 创建；作品文件夹 → 打开；含可导入文件的文件夹 → 导入；文件是作品清单或位于作品文件夹内 → 打开，其余可导入文件 → 导入；不能用的内容不切换模式，只显示「不能使用」。
- 手动切换模式会清空当前选择（否则会与「内容决定模式」互相打架）；打开作品模式隐藏 AI 起名，暂不起名只在创建作品模式可用。
- 主进程需要新增：按文件判定「作品清单 / 位于作品文件夹内」的来源识别（现有 `probeWorkFolder` 只接受目录），以及把选择结果映射为模式。

## 4. 不改的部分

建书时机与令牌回收、AI 起名、暂不起名、创作向导 / 对话创建菜单、导入保存位置（保存时另选空目录）、侧栏「导入作品」与菜单「打开作品」等原流程。

## 5. 风险与待实证项

1. **文件夹能否取到路径**：`getPathForFile` 对拖入的目录是否返回路径，文档未说明，必须在真实 Electron + 真实系统拖拽中验证。若返回空字符串，备选方案是用 `webkitGetAsEntry()` 判定目录、读出子文件路径反推父目录；空目录将无法作为建书目录。
2. 渲染层发送路径后主进程校验面扩大，需要单测覆盖符号链接、受保护目录、超限条数、非普通文件。
3. EPUB 解析是新格式，需要覆盖损坏包、加密、ZIP64、超限、spine 顺序与 HTML 清洗。
4. 拖拽无法用合成事件端到端验证（合成的 File 没有磁盘路径）：组件测试用桩，真实验证需要真实系统拖拽。
5. 现有静态接线测试 `tests/unit/work-entry-wiring-static.test.ts` 约束 `showOpenDialog` 与选择器调用，改动后需保持通过。

## 6. 后续顺序

UI 设计稿审核 → 技术方案及独立审核 → 测试用例及独立审核 → TDD 实现及 code review → 真实 Electron 验证（含真实拖拽）→ 总结。
