# 631 创建作品弹窗：标题下拉三种模式与拖入 · 测试用例（修订 4）

依据：`docs/631-work-entry-drag-drop-plan.md`（修订 5，已通过第五轮独立复核）。编号 WD-xx。层级：U = 单元 / 源码级（`npm test`），B = 浏览器组件（`tests/browser`，真实 React 组件 + 受控桥接），E = 真实 Electron（隔离数据根，`out/` 构建）。模拟接口只算 U / B 证据。关闭延迟沿用 `.we-menu` 的 160ms。审核记录见 `docs/631-work-entry-drag-drop-test-cases-review.md`。

## A. 纯函数与主进程单元（U）

### A1. 规则（`src/lib/work-entry-rules.ts`）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-01 | `workEntryModeFromProbe(probe, current)`：empty / work / novel；other、unsupported-only、protected、work-incomplete 分别配 `current = "create"` 与 `current = "import"`；`probe === null` | empty→create、work→open、novel→import；四种不能使用的类别与 `null` 一律返回 `current`（不切换模式）。**既有 `tests/unit/work-entry-rules.test.ts` 的改法**：`:5` 的导入改为 `workEntryModeFromProbe`；WE-61 改为断言 `workEntryModeFromProbe(probe, current)`，含 current=create 与 current=import 两组；`:32` 的 `workEntryMode(null) === "create"` 改写为 `workEntryModeFromProbe(null, "create") === "create"` |
| WD-02 | `workEntryCopy(mode)` 三种模式 | 逐字：创建「选择或拖入文件夹」+「把文件夹拖到这里」；打开「选择或拖入作品文件夹」+「把作品所在的文件夹拖到这里」；导入「选择或导入文件夹、作品文件」+「把文件夹或作品文件拖到这里 · 支持 txt、md、doc、docx、pdf、epub、html」 |
| WD-03 | `canConfirmWorkEntry` 现有矩阵 | 与 625 / 627 一致（回归） |

### A2. 探针（`desktop/main/work-entry-probe.ts`）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-04 | `resolveWorkFolders`：作品文件夹内的文件 / 清单文件本身 / 两个文件同属一个作品 / 跨两个作品 / 不在任何作品 / 未登记但有清单的目录 | 依次为该作品文件夹、清单所在文件夹、同一路径、两个不同路径、`null`、仍判为作品 |
| WD-05 | `probeWorkFiles` 单个 txt | `kind: "novel"`、`novel.count === 1`、`suggestedTitle` 为去扩展名文件名、`folderName` 为文件名、`displayPath` 为所在目录且家目录缩写为 `~`、`source: "files"` |
| WD-06 | 多个文件同目录 | `folderName`「已选 n 个文件」、`suggestedTitle` 取共同父目录名、`samples` ≤ 6 |
| WD-07 | 多个文件跨目录 | `suggestedTitle` 取第一个文件名 |
| WD-08 | 部分文件在作品内 / 分属不同作品 | `protected` + `inWorkFiles: true`，且不带 `inWork` |
| WD-09 | 任一文件在应用数据根 | `protected`，无 `inWorkFiles`、无 `inWork` |
| WD-10 | 末段符号链接 / 祖先符号链接（非系统别名）/ 非普通文件 | `probeWorkFiles` 抛出 `WorkEntryError("NOT_FILE", …)`，message 不含路径；macOS `/var`、`/tmp`、`/etc` 系统别名被接受。**该检查是 `normalizeSelection` 之后的第二道防线**（探针返回类型无法表达错误码） |
| WD-11 | 只有 mobi / azw；含 epub | `unsupported-only`；含 epub 时 `kind: "novel"` 且 epub 计入 `count` |
| WD-12 | 第一个 txt/md 的摘录 | 前 800 字；二进制或非 txt/md 无摘录 |
| WD-13 | `probeWorkFolder` 回归 | 除 epub 计入可导入外与 625 一致。**`tests/unit/work-entry-probe.test.ts` 的具体改法**：删除 `:66` 的 `assert.equal(only.kind, "unsupported-only")`，`:67` 改为 `only.unsupported === 1` 并补 `only.kind === "novel"` 与 `only.novel?.count === 1`；`:70` 改为 `mixed.unsupported === 0` 并补 `mixed.novel?.count === 2` |

### A3. 控制器（`desktop/main/work-entry.ts`）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-14 | `choose` 带 paths（单目录） | 与 `showDialog` 路径等价：id 为随机 UUID（与文件夹来源同形）、同一 probe、`items` 长度 1 |
| WD-15 | `choose` 带 paths（多个文件） | 每个文件各调用一次 `captureGrant`，`items` 长度等于文件数 |
| WD-16 | 目录与文件混合 / 多个目录 | `WorkEntryError` 的 `code === "MIXED"`，message 为「一次只能拖入一个文件夹，或只拖入文件。」 |
| WD-17 | 符号链接 / 非普通文件 | `code === "NOT_FILE"`，message 不含路径 |
| WD-18 | 全部文件同属一个作品 | 归一化为该作品文件夹：`probe.kind === "work"`、`items` 长度 1 且为目录身份 |
| WD-19 | 文件来源 `confirm` | 返回 `{ kind: "novel", source: id }`；`source()` 返回授权数组；`verifyGrant` 失败 → `WORK_ENTRY_CHANGED` |
| WD-20 | 文件来源 confirm 时重新识别得到 `inWorkFiles` | `UNUSABLE`（不会中途变成作品来源） |
| WD-21 | 文件来源 | 永不返回 `empty` / `work` |
| WD-22 | owner 隔离、过期、每 owner 上限、release / drop / revoke | 与 625 一致（回归） |
| WD-23 | 在途去重 | 相同输入共享同一个 promise；不同 `paths` / `kind` 不共享 |
| WD-24 | 错误码透传 | `MIXED` / `NOT_FILE` 经 `desktop/main/index.ts` 以 `CODE:message` 透传，message 不含路径与英文 |

### A4. 协议与渲染层错误码

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-25 | `choose` 同时带 `paths` 与 `kind` | 拒绝 |
| WD-26 | `paths` 为空数组 / 5001 项 / 单项 4097 字符 / 含 NUL | 拒绝 |
| WD-27 | 既有探针字面量（`tests/unit/create-mode-menu.test.ts` 等） | `npm run typecheck` 通过（`source` / `inWorkFiles` 为可选） |
| WD-42 | `readableDesktopError`（扩展 `tests/unit/work-entry-errors.test.ts`） | `readableDesktopError(Error("Error invoking remote method 'desktop:work-entry': Error: MIXED:一次只能拖入一个文件夹，或只拖入文件。"))` → `{ code: "MIXED", message: "一次只能拖入一个文件夹，或只拖入文件。" }`；`NOT_FILE` 同理；英文原始错误（如 ${B}EACCES: permission denied, scandir '/Users/x/私密'${B}）回落「操作未完成，请重试。」；含中文的未登记码按现状原样返回 raw |
| WD-43 | 文件来源的错误文案 | 不含路径（`PATH_LIKE` 过滤）；主进程不写日志 |

### A5. 导入入口（`tests/unit/novel-import-work-entry.test.ts`）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-28 | `entrySource` 返回授权数组 | `readChosen` 收到全部 grants，`paths` 与 grants 一一对应 |
| WD-29 | 回归 | 入口仍绕过两个选择器；未完成导入仍阻塞入口 |
| WD-44 | 「重新选择文件 / 重新选择编码」白名单 | `desktop/main/novel-import.ts:2265` 的白名单不含 epub；EPUB 文件不进入重选流程 |

### A6. EPUB（新增 `tests/unit/novel-import-epub.test.ts`）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-30 | 正常包（container + OPF + spine 两篇） | 文本按 spine 顺序拼接，`parts` 记录每篇范围 |
| WD-31 | 缺 `META-INF/container.xml` / 缺 OPF / 缺 spine | 「EPUB 缺少正文目录」 |
| WD-32 | 加密、ZIP64、条目数或膨胀大小超限 | 「EPUB ZIP …」（不是「DOCX ZIP …」） |
| WD-33 | spine href 含 `..`、绝对路径或不在 zip 内 | 拒绝 |
| WD-34 | container / OPF / spine 文档声明实体（${B}<!ENTITY${B}）；只有 ${B}<!DOCTYPE html …>${B} 而无实体声明的章节 | 前者「EPUB 不支持外部实体或 DTD」；后者正常抽取（htmlparser2 不抓取外部子集、不展开自定义实体） |
| WD-35 | 正文非 UTF-8；带 BOM / UTF-16 | 前者「EPUB 正文编码无法识别」；后两者可解码 |
| WD-36 | 抽取后无文字 | 「文本中没有可导入的文字」 |
| WD-37 | 全部 EPUB 错误文案 | 不含 `/` 与反斜杠（`safeError` 白名单） |
| WD-38 | EPUB 的卷章候选元数据 | 可写入（`desktop/core/novel-import-structure.ts` 枚举含 epub） |
| WD-47 | 章节标题只出现一次（`<head><title>` 是元数据，不进正文） | 抽取文本中每章标题只出现一次（code review 新增） |
| WD-48 | spine href 含裸 `%`（非法转义） | 按字面 href 解析并仍做越界检查（code review 新增） |
| WD-45 | 格式图标映射 | `NovelImportDialog.tsx:33` 与 `NovelImportSourcePickerDialog.tsx:12` 对 epub 返回 `null`；`public/import-file-icons/` 不新增文件 |
| WD-46 | 侧栏来源选择器 | `desktop/main/novel-import-source-picker.ts:144` 对 epub 给出 format 并可选；mobi / azw 仍显示「不支持此格式」 |

### A7. 接线（`tests/unit/work-entry-wiring-static.test.ts`）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-39 | `desktop:work-entry` 处理器 | 仍走 `trusted`、`workEntryActionSchema.parse`、`businessGate`；`choose` 调用形式已更新为带 `kind / paths` |
| WD-40 | `entrySource` | 返回数组且不调用两个选择器 |
| WD-41 | 原生对话框参数（源码级） | macOS：`properties: ["openFile","openDirectory","multiSelections"]`、标题「选择文件夹或作品文件」、`filters[0].name === "作品文件"` 且 `filters[0].extensions` 逐项等于 `["txt","md","doc","docx","pdf","html","htm","epub"]`（Electron 的 filters 是 `[{ name, extensions }]` 形状）；Windows / Linux：`kind: "folder"` → `["openDirectory","createDirectory"]`，`kind: "files"` → `["openFile","multiSelections"]` + 同一过滤器；`desktop/main/index.ts:236` 的导入过滤器含 epub |

## B. 浏览器组件（B，`tests/browser/work-entry-dialog.test.ts`，真实组件 + 受控桥）

B 层夹具必须注入平台：`useDesktopStore.setState({ bootstrap: { platform: "win32" } as unknown as Bootstrap })`（组件从 store 读平台，不用 `process.platform`）；默认 `"darwin"`。

### B1. 标题下拉

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-50 | 打开弹窗 | 标题「创建作品」+ ▾；`aria-haspopup="menu"`、`aria-expanded="false"` |
| WD-51 | 悬停标题 | 列表出现，三项「创建作品 / 打开作品 / 导入作品」，当前项 `aria-checked="true"` |
| WD-52 | 移出标题 | 100ms 时仍在、250ms 时已关闭（关闭延迟 160ms）；经过间隙不关闭 |
| WD-53 | 点击标题 | 列表出现；已因悬停打开时点击不关闭 |
| WD-54 | 选「导入作品」（手动切换） | 标题与主按钮「导入作品」、方框文案「选择或导入文件夹、作品文件」；**调用 `release` 释放旧 entry，名称与识别结果清空**；列表关闭 |
| WD-55 | 选「打开作品」 | 文案「选择或拖入作品文件夹」；AI 起名图标隐藏 |
| WD-56 | 键盘 | 聚焦标题按 ↓ 打开并聚焦当前项；↑↓ 移动；↩ 选中并切换模式；Esc 只关列表、焦点回标题 |
| WD-57 | 识别中 / 确认中 | 点击或悬停标题不打开列表；模式不变 |
| WD-58 | 宣纸 / 玄墨两主题 | 列表背景为 `--popover` 计算值、无外发光；存截图 |

### B2. 放置区

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-59 | 三种模式空态 | 主行与第二行逐字符合 WD-02；macOS 一个「打开」按钮 |
| WD-60 | 空态拖入未松开 | 方框高亮（边框 `--primary`、底色主色 8%、无外发光），主行「松开即可使用」 |
| WD-61 | 已选态拖入未松开 | 整块高亮 + 上沿「松开即可更换」；原选择、识别行与「更换」按钮仍在 |
| WD-62 | 移出 / 非 Files 拖拽 / busy | 取消高亮；文本与实体卡片拖拽不高亮不拦截；识别中与确认中不响应 |
| WD-63 | drop | `pathForFile` 桩返回路径 → `choose` 带 `paths` 调用一次；返回空串 → 提示「无法读取拖入的项目，请改用「打开」」且不调用 `choose` |
| WD-64 | 识别成功后的模式（自动切换） | work → 打开作品、novel → 导入作品、empty → 创建作品；不能使用的类别保持当前模式；**自动切换不清空选择、不调用 `release`** |
| WD-65 | 已选态 drop | 替换当前选择，旧 entry 被 `release` |
| WD-66 | 不能用的拖入（混合 / 多个目录） | **`choose` 带 `paths` 调用一次并以 `MIXED` 失败**（混合与多目录的判定只在主进程）；方框下方 `.we-error` 显示「一次只能拖入一个文件夹，或只拖入文件。」，颜色为 `--muted-foreground` 计算值；**原选择与模式不变**，`store.folder` 仍是旧 entry。渲染层不做本地混合判定 |
| WD-67 | `protected` 三种文案 | 逐字：`inWorkFiles` →「所选文件位于作品内部，不能导入。请一次只选择一个作品的文件。」；`inWork` →「不能使用作品内部的文件夹。」；否则「不能使用应用数据所在的文件夹。」 |
| WD-68 | 拖入超过 5000 项 | 提示「一次最多选择 5000 个文件。」，**不调用 `choose`**（渲染层发送前检查） |
| WD-69 | 按钮与平台 | 注入 `platform: "win32"` → 显示「选择文件夹」「选择文件」，分别发 `kind: "folder"` / `"files"`；`platform: "darwin"` → 一个「打开」并发 `kind: "any"` |
| WD-70 | 「更换」 | 按当前来源类型发 `kind` |
| WD-71 | EPUB 相关文案 | 文件夹含 mobi 时：「⚠ 另有 1 个 MOBI/AZW 暂不支持，不会导入。」；只有 MOBI/AZW 的文件夹：「文件夹中只有 MOBI、AZW 文件，暂不支持导入。请先转换为 TXT 或 DOCX，或选择其他文件夹。」 |
| WD-73 | 文件来源的「不能使用」文案 | 不支持的格式：「不支持此文件格式：青崖剑录.mobi。支持 txt、md、doc、docx、pdf、epub、html。」，**主按钮不可用**；支持与不支持混合：「找到 2 个可导入的文件，将作为《x》导入。」+「⚠ 另有 1 个不支持的文件，不会导入。」，**填入名称后主按钮可用** |
| WD-74 | 导入作品模式下的 AI 起名菜单 | 菜单中没有「暂不起名」项；创建作品模式（未选或空文件夹）有该项 |
| WD-72 | 回归 | AI 起名、暂不起名、创建方式菜单、书名自动填写与 625 / 626 / 627 一致 |
| WD-75 | 既有断言更新 | `tests/browser/work-entry-dialog.test.ts`：`:55` 的 `probes.epub` **保持** `kind: "unsupported-only"`（可改名 `probes.unsupportedOnly`，因为 `:161` 仍需要它）；`:141` 的「⚠ 另有 1 个 EPUB/MOBI 暂不支持，不会导入。」改为「⚠ 另有 1 个 MOBI/AZW 暂不支持，不会导入。」；`:161` 的「文件夹中只有 EPUB、MOBI 文件…」改为「文件夹中只有 MOBI、AZW 文件…」 |

## C. 真实 Electron（E，隔离数据根，只替换 `dialog.showOpenDialog`）

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-80 | 打开弹窗并切换三种模式 | 标题 + ▾、三种文案逐字符合 WD-02；存截图 |
| WD-81 | macOS 点「打开」 | 记录每次 `showOpenDialog` 调用的标题「选择文件夹或作品文件」、`properties` 与完整 `filters`（同 WD-41：`filters[0].name` 与 `filters[0].extensions`）；驱动脚本需按 WD-89 记录 `filters`；Windows / Linux 分支在本机记为「未执行」 |
| WD-82 | 用磁盘支持的 File 模拟拖入单个 txt（`input[type=file]` + `DataTransfer`） | 模式自动切到导入作品；识别行显示文件名与「找到 1 个可导入的文件，将作为《x》导入。」；确认后进入导入向导且来源为该文件 |
| WD-83 | 拖入作品清单文件 | 模式自动切到打开作品，已选行显示作品文件夹；确认后打开该作品并在侧栏定位 |
| WD-84 | 拖入空文件夹（目录拖入可用时） | 模式切到创建作品；名称为空时主按钮「创建作品」且无 ▾，填入名称后主按钮右侧出现 ▾。**目录拖入未实证前本条记为「未执行」，不得以模拟代替** |
| WD-85 | 目录拖入：真实系统拖拽 | 验证 `getPathForFile` 对目录返回路径；**环境无法执行时记为「未执行」，不以模拟结果代替** |
| WD-86 | 导入一个 EPUB 文件 | 导入向导可读取正文；该文件无图标、无「重新选择文件」与「重新选择编码」入口 |
| WD-87 | 回归 | 打开作品、导入作品、AI 起名、暂不起名、创建方式菜单与 625 / 626 / 627 一致 |
| WD-88 | 关闭弹窗 / 手动切换模式 | 持有的 entry 被释放（`release` 调用） |
| WD-89 | 既有真实驱动脚本更新 | `scripts/verify-work-entry-625.mjs`：`:37` 的夹具 `"书.epub": "x"` 改为 `"书.mobi": "x"`；`:128` 的期望改为「找到 3 个可导入的文件，将作为《青崖剑录》导入。」+「⚠ 另有 1 个 MOBI/AZW 暂不支持，不会导入。」；`:39` 的夹具改为 `a.mobi / b.azw`（`:150` 是检查行）、期望改为「文件夹中只有 MOBI、AZW 文件，暂不支持导入。请先转换为 TXT 或 DOCX，或选择其他文件夹。」且主按钮禁用；`:64` 的对话框记录改为 `push({ title, properties, filters: o?.filters })`；`:99` 的 WE-93 期望改为标题「选择文件夹或作品文件」且 `properties` 含 `openFile` 与 `multiSelections`、不再要求 `createDirectory`；`docs/625-unified-work-entry-verification.md` 作为历史证据不改写 |

WD-82、WD-86 需要真实读取与扫描；需要模型的分析步骤没有可用模型时标为「未执行」，不算通过。

## D. 台账

| 编号 | 场景 | 期望 |
| --- | --- | --- |
| WD-90 | `docs/implementation-boundaries.md` | 有 2026-12-11 批准 631 的记录 |
| WD-91 | `docs/requirements-traceability.json` | 有 631 条目并引用本文件用例编号；WE-R4 / WE-R5 已按 631 更新；JSON 合法，原有条目不变 |
