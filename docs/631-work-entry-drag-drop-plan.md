# 631 创建作品弹窗：标题下拉三种模式与拖入 技术方案（修订 5）

日期：2026-12-11。状态：已按第四轮独立复核修订，待第五轮复核。来源：`docs/631-work-entry-drag-drop-research.md`、`design/work-entry-drag-drop/index.html`、`docs/implementation-boundaries.md` 中 2026-12-11 的批准记录（十个未答问题按推荐项执行）；四轮审核记录见 `docs/631-work-entry-drag-drop-plan-review.md`。

## 1. 范围

1. 标题可下拉切换三种模式（创建作品 / 打开作品 / 导入作品），方框文案随模式变化。
2. 作品名称下方的大方框是放置区：拖入未松开时高亮；松开后按内容识别并自动切换模式；已有选择时拖入即更换。
3. 「打开」按钮可选择文件夹或作品文件（macOS 一个对话框，Windows / Linux 两个按钮）。
4. 导入器新增 EPUB 解析（MOBI / AZW 仍不支持）。
5. 不改：建书时机与令牌、AI 起名、暂不起名、创作向导 / 对话创建菜单、导入保存位置、菜单「打开作品」。

## 2. 现状要点

- 渲染层只拿不透明 id，从不发送路径（`desktop/shared/work-entry.ts:29-46`）；动作只有 choose / confirm / release / drop / revoke；桥接入参类型在 `desktop/shared/work-entry.ts:43`。
- 控制器 `desktop/main/work-entry.ts`：`folderIdentity` 要求目录（`:35-39`），`choose` 保存 `{owner, path, device, inode, probe, grant}`（`:57-77`），`confirm` 重新识别并复核（`:79-100`），`source` 交出授权（`:102-110`），`showDialog` 返回 `Promise<string | null>`（`:22-23`），在途去重只按 owner（`:49,57-62`）；错误以 `WorkEntryError` 抛出并由 `desktop/main/index.ts:607` 以 `CODE:message` 透传。
- 接线：`desktop/main/index.ts:175-181` 构造控制器（`showDialog`、`probe` 绑定 `probeWorkFolder`、`protectedRoots: appOwnedRoots()`、`workRoots: service.call('protected-directories')`）；`:594-610` 的 IPC 转发 action；导入自己的 macOS 原生对话框过滤器在 `:236`。
- 授权：`captureNovelSourceGrant` 沿**传入路径**逐级 `lstat` 祖先链并拒绝任一符号链接（`desktop/main/novel-import-files.ts:36-47`），**不先规范化**；系统别名例外只存在于 `canonicalSelection`（`:48-57`，macOS 的 `/var`、`/tmp`、`/etc`）。
- 探针 `desktop/main/work-entry-probe.ts:44-101` 只接受目录；`UNSUPPORTED_BOOKS = epub/mobi/azw/azw3`（`:12`）。
- 导入：`IMPORT_FORMATS = txt, md, doc, docx, pdf, html, htm`（`desktop/shared/novel-import.ts:15`）；`scanNovelSources(paths, { grants })` 已支持多个授权与单个文件（`desktop/main/novel-import-files.ts:153-226`）；`chooseEntry` 目前只把一个授权交给 `readChosen`（`desktop/main/novel-import.ts:2162-2176`）。
- EPUB 波及面：结构元数据枚举 `desktop/core/novel-import-structure.ts:11`（`:149-150` 强转写入、`:21` `safeParse` 失败即抛）；「重新选择文件」白名单 `desktop/main/novel-import.ts:2265` 与 `src/components/desktop/NovelImportDialog.tsx:39`；ZIP 错误文案 9 处（`novel-import-files.ts:283,286,289,291,294,300,306,308,313`）；图标资产 `public/import-file-icons/`（5 个 svg + `provenance.json`）；侧栏来源选择器 `desktop/main/novel-import-source-picker.ts:144` 用 `IMPORT_FORMATS` 判定格式。
- 预加载没有 `webUtils`（`desktop/preload/index.ts:1-55`）；Electron 44 的 `webUtils.getPathForFile` 对没有磁盘文件的 File 返回空字符串（`node_modules/electron/electron.d.ts:20047-20061`）。
- 渲染层可从 `useDesktopStore(state => state.bootstrap?.platform)` 取得平台。

## 3. 数据与协议

### 3.1 动作与类型（`desktop/shared/work-entry.ts`）

```ts
z.object({ type: z.literal("choose"), kind: z.enum(["any", "folder", "files"]).optional(),
  paths: z.array(z.string().min(1).max(4096).refine(p => !p.includes("\u0000"))).min(1).max(5000).optional() }).strict()
  .refine(v => !(v.paths && v.kind), "来源参数无效")
```

- `paths` 只来自拖入，`kind` 只来自「打开」按钮；两者互斥。`WorkEntryBridge.workEntry` 的入参类型（`:43`）同步。
- `WorkFolderProbe` 增加两个**可选**字段（保持既有夹具可编译）：`source?: "folder" | "files"`（缺省视为 folder）与 `inWorkFiles?: true`（文件来源位于作品内）。既有 `inWork` **只用于文件夹来源**；文件来源的「位于作品内」一律用 `inWorkFiles` 表达。文件来源的 `folderName` 为文件名或「已选 n 个文件」，`displayPath` 为所在目录或共同父目录。
- 错误码：`MIXED`（一次只能拖入一个文件夹，或只拖入文件）、`NOT_FILE`（不是普通文件或文件夹，含符号链接与祖先链接）由主进程 `WorkEntryError` 抛出并按现有 `CODE:message` 透传，渲染层 `WORK_ENTRY_CODES` 同步。**条数上限由渲染层在发送前检查**（超过 5000 提示「一次最多选择 5000 个文件。」），schema 的 `.max(5000)` 只作兜底——schema 拒绝会变成 ZodError，渲染层只能显示通用文案。

### 3.2 文件来源的识别

两个新函数都放在 `desktop/main/work-entry-probe.ts`：

- `resolveWorkFolders(paths): Promise<(string | null)[]>`：对每个文件路径沿祖先目录查找作品清单（`BRAND_NAMES` 的 workManifest），返回该文件所属的作品文件夹路径或 `null`。**祖先目录里存在作品清单即视为作品文件夹**，不要求该目录在 `protected-directories` 登记（`desktop/service/workspaces.ts:422-437` 的 open 直接读该路径清单）。
- `probeWorkFiles(paths, options)`：`options = { protectedRoots, home }`，**不接收作品根**；作品归属由 `resolveWorkFolders` 逐文件给出。

`probeWorkFiles` 的判定顺序：

1. 符号链接、祖先链上的符号链接（macOS 系统别名 `/var`、`/tmp`、`/etc` → `/private/...` 除外）、非普通文件 → **整单 `NOT_FILE`**。
2. 受保护：任一文件位于应用数据根（`dataRoot` / `bootstrapPath`）→ `protected`。
3. 作品归属：**「全部文件归属同一作品」只由 `normalizeSelection` 在 choose 阶段裁决**（§4.2），`probeWorkFiles` 永不产出该分支、也不返回 `work`。探针只处理未归一化的文件来源：`resolveWorkFolders` 的结果里**只要有一项非 `null`**（部分在作品内，或分属不同作品）→ `protected` + `inWorkFiles: true`，文案「所选文件位于作品内部，不能导入。请一次只选择一个作品的文件。」（一句话覆盖两种情形）；全部为 `null` → 继续。
4. 可导入：扩展名属于 `IMPORT_FORMATS`（含 epub）计入 `novel`；`mobi/azw/azw3` 计入 `unsupported`。
5. `novel.suggestedTitle`：单文件取去扩展名的文件名；多文件取共同父目录名，跨目录时取第一个文件名。
6. 摘录：第一个 txt/md 文件的前 800 字（沿用 `readExcerpt`）。
7. 全部不支持 → `unsupported-only`；其余 → `other`。
8. 文件来源**不会**返回 `empty` / `work` / `work-incomplete`。

### 3.3 模式

模式只是渲染层的呈现与入口选择，主进程不感知：`confirm` 仍按内容返回 `empty / work / novel`。渲染层规则：

- 初始 `create`；识别成功后按探针派生：`work → open`、`novel → import`、`empty → create`；**不能使用的类别（`other / unsupported-only / protected / work-incomplete`）保持当前模式**。
- 手动切换模式：清空当前选择并释放已持有的 entry，回到该模式空态。
- `src/lib/work-entry-rules.ts` 的 `workEntryMode(probe)` 改为 `workEntryModeFromProbe(probe, current)`（不能使用时返回 `current`），并新增 `workEntryCopy(mode)`；`canConfirmWorkEntry` 不变；调用点 `src/components/desktop/WorkEntryDialog.tsx:135` 同步。

## 4. 主进程

### 4.1 预加载取路径

`desktop/preload/index.ts` 引入 `webUtils`，在 `DesktopBridge` 增加 `pathForFile(file: File): string`。渲染层拿到空字符串时视为「不是磁盘文件」，提示「无法读取拖入的项目，请改用「打开」」，不发送任何路径。

### 4.2 选择与归一化（`choose(owner, assertCurrent, input)`）

- `showDialog(kind)` 改为 `Promise<string[] | null>`：macOS 用 `openFile + openDirectory + multiSelections`，标题「选择文件夹或作品文件」；Windows / Linux 按 `kind` 分别用 `openDirectory + createDirectory` 或 `openFile + multiSelections`。**扩展名过滤与 `IMPORT_FORMATS` 一致**（txt、md、doc、docx、pdf、html、htm、epub）；MOBI / AZW 只能通过拖入到达。**对话框结果与拖入路径走同一个 `normalizeSelection`**。
- `normalizeSelection(paths)`，每个路径：
  1. `lstat` **原始路径**：末段是符号链接、不是普通文件或目录 → `NOT_FILE`。
  2. `realpath` 得 canonical；若与 `resolve(原始路径)` 不同，说明祖先链有符号链接——**只有 macOS 系统别名（`/var`、`/tmp`、`/etc` → `/private/...`）被接受**并改用 canonical，其余 → `NOT_FILE`（与 `canonicalSelection` 的例外一致）。
  3. 之后一律使用 canonical 路径（此时祖先链已无符号链接，`captureNovelSourceGrant` 的祖先检查可以通过）。
  4. 每一步后 `assertCurrent()`。
  - 目录与文件混合、多个目录 → `MIXED`；单目录 → 文件夹来源；1..N 个文件 → `resolveWorkFolders` 全部非 `null` 且相同时**归一化为该作品文件夹路径**（走文件夹来源，已选行显示作品文件夹的名称与路径），否则文件来源。
- 文件夹来源：`identity` + `probeWorkFolder` +（`novel` 时）`captureGrant(path)`，与现状一致。
- 文件来源：每个文件用 **canonical 路径**调用 `captureGrant(path)`，再 `probeWorkFiles`。捕获**串行**执行，每步后 `assertCurrent()`；上限由渲染层与 schema 的 5000 项共同保证。
- 在途去重：`choose` 的去重键并入输入（`kind` 与 `paths` 的稳定序列化），不同输入不共享同一个 promise。

### 4.3 控制器

- Entry 扩展为 `{ owner, probe, items: { path, device, inode, grant? }[], expires, handed? }`；单目录时长度为 1，行为与现状等价。
- `confirm`：文件夹来源重查身份并重新识别（现状）；文件来源逐个 `verifyGrant` 并重新 `probeWorkFiles`（**复用同一套裁决**：文件来源不会在 confirm 时变成作品来源，若重新识别得到 `inWorkFiles` 则 `UNUSABLE`）。比较 `kind` 与 `work.novelId`，不一致报 `WORK_ENTRY_CHANGED`。`empty → target` 与 `work → openWork` 只服务文件夹来源；文件来源只会得到 `novel` 或 `UNUSABLE`。
- `source(owner, id)` 返回 `ImportSourceGrant[]`（文件夹来源为单元素数组）。

### 4.4 导入入口

`NovelImportController` 的 `entrySource` 改为 `Promise<ImportSourceGrant[]>`，`chooseEntry` 把整个数组交给 `readChosen`（`scanNovelSources` 已按 `grants` 逐项匹配路径）。

### 4.5 EPUB 解析（`desktop/main/novel-import-files.ts`）

- `IMPORT_FORMATS` 增加 `'epub'`；探针 `UNSUPPORTED_BOOKS` 去掉 epub。
- `extractNovelText` 增加 `epub` 分支 `epubText(bytes)`：
  - 容器：`zipParts` 校验（条目数、膨胀大小、CRC、加密与 ZIP64 拒绝）；**ZIP 错误文案前缀参数化，覆盖全部 9 处**（`:283,286,289,291,294,300,306,308,313`），EPUB 用「EPUB ZIP …」。
  - `META-INF/container.xml`：htmlparser2 `xmlMode` + `onattribute` 取 `rootfile@full-path`；OPF：解析 `item@id / @href / @media-type` 与 `itemref@idref`（spine 顺序）。
  - 逐个 spine 文档：路径相对 OPF 目录解析、URL 解码、拒绝 `..` 与绝对路径、只取 zip 内条目；每篇解码后 `htmlText()`；`sections()` 拼接并记录 parts。
  - **DTD / ENTITY 拒绝覆盖 container.xml、OPF 与每篇 spine 文档三处**，文案「EPUB 不支持外部实体或 DTD」。
  - 正文编码：按 UTF-8 解码（含 BOM 与 UTF-16 嗅探），失败报「EPUB 正文编码无法识别」；EPUB 不进入用户可选编码流程。
  - 缺容器 / OPF / spine → 「EPUB 缺少正文目录」；`safeError` 白名单增加 `EPUB ` 前缀，所有 EPUB 错误文案不含 `/` 与反斜杠。
- 波及面：
  - `desktop/shared/novel-import.ts`：`IMPORT_FORMATS`（`:15`）与 `ImportFormat`（`:16`）扩展，`ImportFileView.format`（`:154`）与 `desktop/shared/novel-import-source-picker.ts:10` 的格式类型随之放宽。
  - `desktop/core/novel-import-structure.ts:11` 的 format 枚举**必须加 epub**（`:149-150` 强转写入 `unit.part`，`:21` `safeParse` 失败即抛「卷章候选元数据无效」）。
  - EPUB **不支持「重新选择文件」与「重新选择编码」**（与 PDF 一致）：`desktop/main/novel-import.ts:2265` 与 `src/components/desktop/NovelImportDialog.tsx:39` 的白名单保持不含 epub。
  - **不新增图标资产**：`NovelImportDialog.tsx:33` 与 `NovelImportSourcePickerDialog.tsx:12` 的格式映射对 epub 返回 `null`（无图标），不触碰 `public/import-file-icons/provenance.json`。
  - `desktop/main/index.ts:236` 的导入原生对话框过滤器加 epub，使两条入口等价。
  - 侧栏「导入作品」的来源选择器（`desktop/main/novel-import-source-picker.ts:144`）**随之开始支持 epub**：无图标、不支持重新选择文件与编码、结构元数据枚举已覆盖；MOBI / AZW 在该选择器仍显示「不支持此格式」。
  - `src/components/desktop/WorkEntryDialog.tsx:28,30` 的「EPUB/MOBI 暂不支持」改为只提 MOBI / AZW。
- 不新增依赖（htmlparser2 已在依赖中）。

### 4.6 接线清单（改动点）

| 位置 | 改动 |
| --- | --- |
| `desktop/shared/work-entry.ts` | 动作 schema 增加 `kind / paths`；`WorkEntryBridge.workEntry` 入参类型（`:43`）；`WorkFolderProbe` 增加可选 `source` / `inWorkFiles`；新错误码 |
| `desktop/shared/novel-import.ts` | `IMPORT_FORMATS` 加 `'epub'`，`ImportFormat` 随之扩展；`ImportFileView.format` 与来源选择器格式类型放宽 |
| `desktop/main/work-entry-probe.ts` | 新增 `resolveWorkFolders`、`probeWorkFiles`；`UNSUPPORTED_BOOKS` 去掉 epub |
| `desktop/main/work-entry.ts` | `showDialog(kind): Promise<string[] | null>`；依赖新增 `probeFiles(paths)`；`choose(owner, assertCurrent, input)` 与 `normalizeSelection`；去重键并入输入；Entry 的 `items`；`source` 返回数组；`MIXED / NOT_FILE` 由 `WorkEntryError` 抛出 |
| `desktop/main/index.ts` | 控制器依赖接线（`:175-181`）：`showDialog` 按平台与 `kind` 分支、`probeFiles` 绑定 `probeWorkFiles`（`protectedRoots: appOwnedRoots()`）；IPC（`:594-610`）把 `action.kind / action.paths` 传给 `choose`；`entrySource` 返回数组；导入原生对话框过滤器（`:236`）加 epub |
| `desktop/preload/index.ts` | 引入 `webUtils`，暴露 `pathForFile` |
| `desktop/shared/ipc.ts` | `DesktopBridge` 增加 `pathForFile` |
| `desktop/main/novel-import.ts` | `entrySource` 类型与 `chooseEntry` 传数组 |
| `desktop/main/novel-import-files.ts` | `epubText`、ZIP 错误文案前缀参数化（9 处）、`safeError` 白名单 |
| `desktop/core/novel-import-structure.ts` | format 枚举加 epub |
| `src/lib/desktop/work-entry.ts` | `mode`、`chooseWorkFolder(kind)`（调用点 `:103`）、`dropWorkPaths(paths)`、`setWorkEntryMode`、新错误码、发送前条数检查 |
| `src/lib/work-entry-rules.ts` | `workEntryModeFromProbe`、`workEntryCopy` |
| `src/components/desktop/WorkEntryDialog.tsx` + `work-entry-dialog.css` | 标题下拉、按模式文案、放置区拖入、已选态更换、按钮按平台、文件来源的「不能使用」文案 |

## 5. 渲染层

### 5.1 store（`src/lib/desktop/work-entry.ts`）

- 新增 `mode: "create" | "open" | "import"`；`openWorkEntry` 重置为 `create`。
- `chooseWorkFolder(kind)`、新增 `dropWorkPaths(paths)`：发送前检查条数（> 5000 提示「一次最多选择 5000 个文件。」，不发送）；成功后按探针派生模式（§3.3），沿用 `applyProbeName` 的书名填写规则。
- `setWorkEntryMode(mode)`：释放当前 entry、清空名称与识别结果。

### 5.2 弹窗（`src/components/desktop/WorkEntryDialog.tsx` + `work-entry-dialog.css`）

- 标题改为按钮 + ▾：悬停或点击打开列表（沿用 `.we-menu` 的样式、160ms 关闭延迟与透明桥，新增**左对齐变体**，因为 `.we-menu` 现在是 `right: 0`），键盘 ↓ 打开、↑↓ 切换、↩ 确定、Esc 只关列表；识别中 / 确认中不可切换；当前项 `aria-checked`。
- 方框文案按模式：创建「选择或拖入文件夹」+「把文件夹拖到这里」；打开「选择或拖入作品文件夹」+「把作品所在的文件夹拖到这里」；导入「选择或导入文件夹、作品文件」+「把文件夹或作品文件拖到这里 · 支持 …」。
- 放置区：`dragenter / dragover / dragleave / drop`，深度计数，只在 `dataTransfer.types` 含 `Files` 时响应；未松开时加高亮类（边框主色 + 底色主色 8%，无外发光），空态主行换「松开即可使用」，已选态上沿显示「松开即可更换」；busy 时不响应；drop 后 `preventDefault`，逐个 `pathForFile` 得到路径再调用 `dropWorkPaths`。
- 已有选择时拖入即更换；不能用的拖入（混合、多个文件夹）不清空选择，只在方框下方用灰色提示。「更换」按钮沿用当前来源类型对应的 `kind`（文件夹来源 → `any` / `folder`，文件来源 → `any` / `files`）。
- 打开作品模式隐藏 AI 起名；暂不起名仅在创建作品模式且未选或为空文件夹时可用。
- `protected` 的文案顺序：先判 `probe.inWorkFiles`（「所选文件位于作品内部，不能导入。请一次只选择一个作品的文件。」），再判 `probe.inWork`（现有「不能使用作品内部的文件夹。」），否则「不能使用应用数据所在的文件夹。」。

## 6. 安全与边界

- 渲染层发送的路径一律按不可信输入处理：schema 严格校验（数量 ≤ 5000、长度 ≤ 4096、无 NUL），主进程先 `lstat` 原始路径、再 `realpath`、祖先链符号链接（系统别名除外）拒绝、受保护目录、授权链校验；错误文案不含路径（沿用 `readableDesktopError` 的路径过滤），不写日志。
- 拖入不触发窗口导航（已有 `will-navigate` 拦截），渲染层在 drop 时 `preventDefault`。
- 不向渲染层回显完整路径以外的任何文件系统信息；`displayPath` 沿用 `~` 缩写规则。

## 7. 测试与验证

- 单测（新增 / 更新）：
  - `work-entry-rules`：模式派生（不能使用保持当前模式）、三种文案；更新 `tests/unit/work-entry-rules.test.ts`（探针字面量在 `:7-10`，模式断言在 `:32-36`）。
  - `work-entry-probe`：`resolveWorkFolders`（同一作品 / 跨作品 / 未登记但有清单）、文件来源、epub 可导入；**更新 `tests/unit/work-entry-probe.test.ts:64-72` 的目标断言**：仅 `a.epub + b.mobi` 的目录 → `kind: "novel"`、`novel.count === 1`、`unsupported === 1`；`a.txt + b.epub` → `novel.count === 2`、`unsupported === 0`。
  - `work-entry-controller`：paths、混合拒绝、多个文件、归一化为作品文件夹、文件来源的 confirm 复核（含 inWorkFiles → UNUSABLE）、`source` 数组、末段与祖先符号链接（含 macOS 系统别名）、受保护目录、在途去重键。
  - schema：paths / kind 互斥、条数与长度上限、含 NUL 拒绝。
  - `novel-import-work-entry`：授权数组（更新现有断言）。
  - 新增 `novel-import-epub`：正常包、缺容器、缺 OPF / spine、加密与 ZIP64、越界路径、DTD、空文本、编码错误、错误文案不含路径；另加一条「EPUB 的卷章候选元数据可写入」（覆盖 `novel-import-structure.ts` 的枚举）。
  - `work-entry-wiring-static`：更新 `choose` 调用形式与 `entrySource` 断言，保留「入口绕过两个选择器」「只经控制器」的意图。
  - 夹具类型：`source` / `inWorkFiles` 为可选字段，`tests/unit/create-mode-menu.test.ts:35,64` 等既有字面量无需改动（若实现改为必填则必须同步）。
- 组件测试（Chromium + 桩桥）：标题下拉、三种文案、拖入高亮与移出、drop → `pathForFile` 桩 → `choose` 带 paths、自动切换、手动切换清空、busy 忽略、已选态更换、条数超限提示、protected 三种文案；更新 `tests/browser/work-entry-dialog.test.ts` 的 `:55`（probes.epub）、`:141`（「另有 1 个 EPUB/MOBI 暂不支持」）、`:161`（仅 EPUB/MOBI 文案）。
- 既有真实驱动脚本：`scripts/verify-work-entry-625.mjs` 的 `:128`（WE-76 计数与 EPUB 提示）与 `:149-150`（WE-97 仅 EPUB/MOBI 不可用）依赖旧行为，需随 631 更新 fixture 与断言；`docs/625-unified-work-entry-verification.md` 作为历史证据不改写。
- 真实 Electron 验证（隔离根，只替换 `dialog.showOpenDialog`）：用磁盘支持的 File（`input[type=file]` 取得后放进 `DataTransfer`）验证文件拖入全链路；目录拖入用真实系统拖拽验证 `getPathForFile` 对目录返回路径——环境无法执行时记为未执行，不以模拟结果代替。

## 8. 台账

`docs/requirements-traceability.json` 追加 631 条目（要求、设计依据、实施模块、测试 ID、状态）；同时更新被 631 取代的 625 条目：WE-R4（`:355-367`，testIds 含 WE-76、状态含「真实 Electron 通过（WE-96）」）与 WE-R5（`:371`「其他内容与仅 EPUB/MOBI 不可用」），不保留已失效的通过记录。

## 9. 不改的部分

建书时机与令牌回收、AI 起名与暂不起名的既有逻辑、创作向导 / 对话创建菜单、导入保存位置、菜单「打开作品」、作品清单与工作区规则、图标资产与 provenance。侧栏「导入作品」的流程不变，但其来源选择器随 `IMPORT_FORMATS` 开始支持 epub（见 §4.5）。

## 10. 风险与待实证

1. **目录能否取到路径**：`getPathForFile` 对拖入目录是否返回路径必须在真实 Electron + 真实系统拖拽中验证。证实前目录拖入视为未验证；若返回空字符串，目录拖入不可用（保留「打开」按钮路径）。备选方案（调研稿 §5.1）：用 `webkitGetAsEntry()` 判定目录并读出子文件路径反推父目录——**空目录无法反推**，因此不能作为建书目录；该备选是否采用在实证后决定。
2. EPUB 是新格式：需要覆盖损坏包、加密、ZIP64、越界路径、spine 顺序、HTML 清洗与结构元数据枚举；不新增依赖、不新增图标资产。
3. 渲染层开始发送路径，主进程校验面扩大；新增单测覆盖末段与祖先符号链接、系统别名、受保护目录、超限条数、非普通文件。
4. 文件来源的 `confirm` 复核语义与文件夹不同（授权校验 + 重新识别），需要单独用例。
5. 归一化后，文件落在作品文件夹内时已选行显示的是作品文件夹而不是被拖入的文件名；设计稿「拖入作品清单文件」示例已按此更新。
6. 文件来源在 choose 阶段串行捕获授权，上限 5000 项；每项走整条祖先链 `lstat`，最坏情况主进程耗时较长，弹窗在此期间保持「正在识别…」。
