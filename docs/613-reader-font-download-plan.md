# 613 · 阅读设置正文字体下载 技术方案

## 1. 依据

- 已批准设计：`design/reader-font-download/index.html` v4 与 README（用户 2026-11-29「UI 审核通过，可以继续」，记录于 `docs/implementation-boundaries.md`）。
- 用户决定：开源字体可点击下载；商业字体不显示、不列出。存放位置未答，按默认放在应用数据目录。
- 上一轮（612 后续）已内置朱雀仿宋、得意黑、霞鹜文楷 Regular（`public/fonts/reader`）。

## 2. 要求

| 编号 | 要求 |
|---|---|
| F1 | 「正文字体」改为自绘分组列表（宋体/明体、楷体、黑体、仿宋、其他、本机字体），替换原生下拉框；键盘可达（↑↓、Enter、Esc、Home/End），`role="listbox"` / `option` |
| F2 | 商业字体（方正、汉仪全部，以及华文/中易里随 Office 分发的隶书、新魏、彩云、琥珀、行楷）不列入内置目录；本机已装的仍出现在「本机字体」。macOS/Windows **系统自带**的字体（含华文宋体/楷体/仿宋/中宋、中易宋/黑/楷/仿宋）保留，但仅在本机实际已装时显示（复审 6） |
| F3 | 未安装的可下载字体：灰字「未安装」+ 大小 + 下载图标，整行可点 |
| F4 | 点击即下载：只从目录中写死的官方 URL 下载，校验 sha256 与大小上限；同一时间只装一个，其余排队 |
| F5 | 进度：行内圆环（起点固定 12 点、终点随百分比顺时针增长）+ 百分比；收起列表时选择框下方显示进度条、百分比与「取消」 |
| F6 | 成功：存入应用数据目录，立即用 FontFace 注册并切换为当前字体（若安装期间用户没改选）；列表不收起，该行 ✓ +「已安装」，淡绿底渐隐 |
| F7 | 失败：弹出对话框（原因 + 关闭/重试）；列表中该行标红「安装失败，点击重试」；取消不弹窗 |
| F8 | 已下载字体重启后仍可用（离线）；文件被删除或损坏时回到「未安装」 |
| F9 | 只在点击时联网；无 HTTP 监听；不写系统字体目录；渲染进程不直接联网 |
| F10 | 已安装的本机字体与已下载字体都标为可用；「跟随设置」保留 |

## 3. 方案（含 §6 审核修订）

### 3.1 字体目录 `src/components/content/reader-fonts.ts`

- `ReaderFont` 增加 `download?: { url; sha256; bytes; file; format: "opentype" | "truetype" }`。
- **列出规则（审核 B2）**：内置目录只显示「内置 / 已下载 / 可下载 / 本机实际已装」四类。系统自带字体只有本机确实装了才显示；未装的不显示，所以列表中不存在「未安装且不可下载」的行，与批准稿四种状态一致。**本机字体列表未知**（权限被拒或 API 不可用）时，系统自带字体全部隐藏，只显示内置、已下载、可下载与「跟随设置」（复审）。**空分组不显示**（如 Windows 上的「其他」）。
- **id 沿用（复审）**：可下载条目沿用现有 id `source-han-serif`、`source-han-sans`（原 families 中的本机名保留，本机已装时直接用本机字体，不再提示下载）；新建 `lxgw-wenkai-screen`、`lxgw-zhenkai`。原 `lxgw-wenkai` 中的 `"LXGW WenKai Screen"` 移到新条目。
- **旧 id 在列表中的显示（复审）**：保存值为被删 id（如 `fz-kaiti`）且本机已装对应字体时，「本机字体」组中该字体行显示为选中，「未安装」提示判断改为用 `LEGACY_FONTS` 判定。
- **删除商业字体（用户 F2）**：方正、汉仪全部条目，华文系列里随 Office 分发的（隶书、新魏、彩云、琥珀、行楷），MiSans、阿里巴巴普惠体、鸿蒙黑体等需单独授权条目，以及「书法 / 古风」分组（剩余条目都不可下载也非系统自带，整组删除）。
- **旧值兼容（审核 I3）**：被删 id 放入隐藏表 `LEGACY_FONTS`（id → families），`readerFontFamily` 继续解析；列表中若本机确实装了对应字体，以原名显示在「本机字体」并可选中。保存值不改写。
- **可下载条目（审核 I6 实测）**：思源宋体 CN、思源黑体 CN、霞鹜文楷 屏幕阅读版、霞鹜臻楷（Slab GB）。四个地址都是固定版本的单文件，实测各 1 次跳转（GitHub → `raw.githubusercontent.com` 或 `release-assets.githubusercontent.com`），sha256/字节见 §5。设计稿未列入的「霞鹜文楷 Medium」删除。
- `fontState(font, local, downloaded)` 只返回 `bundled | installed | downloaded | downloadable | hidden`。

### 3.2 主进程 `desktop/main/reader-fonts.ts`（新增）

- **网络（审核 B1，复审修订，已在 Electron 44.6.0 实测）**：defaultSession 的 `onBeforeRequest` 会取消所有非 `shakeink:` 请求（`index.ts:434`），主进程 `globalThis.fetch` 不走系统代理，`net.fetch` 固定走 defaultSession。所以下载用专用内存分区 `session.fromPartition("reader-fonts", { cache: false })`（不带 `persist:`，不写磁盘，默认系统代理），以 **`net.request({ session, redirect: "manual" })`** 发起：
  - 实测：`ses.fetch(url, { redirect: "manual" })` 被拒绝（`Redirect was cancelled`），不能用；`net.request` 的 `redirect` 事件可拿到 `newUrl`，校验后同步 `followRedirect()`。
  - 每一跳要求 `https:` 且主机在白名单 `github.com`、`raw.githubusercontent.com`、`release-assets.githubusercontent.com`、`objects.githubusercontent.com`，最多 5 跳；否则 `abort()`，报 `FONT_REDIRECT_BLOCKED`。
  - 该分区的 `onBeforeRequest` 执行同一白名单，作为第二道防线（实测每一跳都会经过它）；`setPermissionRequestHandler` 全部拒绝；`will-download` `preventDefault`；代理认证的 `login` 事件不处理，归为 `FONT_NETWORK`。
  - 30 秒无数据超时；`content-length` 超过 `bytes * 1.05` 时立即 `abort()`；流式累计超过也中止。
- **存放**：`<dataRoot>/reader-fonts/<file>`，目录 0700、文件 0600；临时文件与目标同目录，写入时边写边算 sha256 → fsync → 校验 → `rename`；文件名再用 `^[A-Za-z0-9._-]+$` 校验。旁注清单 `reader-fonts/index.json` 记录 id、sha、字节、mtime。
- **迁移（审核 I5；用户 2026-11-29「字体存放到配置的应用数据目录下」）**：字体属于用户当前配置的数据目录，随目录一起迁移。**两处同步登记**（复审阻断 1）：
  - `desktop/core/root-inventory-paths.ts`（`ownedRootFile` / `ownedRootDirectory`）：目录 `reader-fonts`；文件 `reader-fonts/index.json` 与 `reader-fonts/<目录中声明的文件名>`（逐个白名单，不用通配）；
  - `desktop/core/root-ownership.ts`（`allowedManagedFile` / `allowedManagedDirectory`，由 `data-root.ts` 校验迁移清单与日志）：同一组路径。
  - 临时文件 `.<uuid>.tmp` 不登记；**启动时与每个任务结束时清理** `reader-fonts/.*.tmp`（复审 4、7），避免迁移出现 cleanup-pending、旧备份/恢复代码因 preserved 项失败。
  - **迁移后仍为已下载（复审阻断 2）**：迁移按新建文件写入，不保留 mtime 与 inode。启动比对规则改为：字节相符且 mtime 相符 → 已下载；字节相符但 mtime 不同 → 后台重算一次 sha256（不阻塞启动），相符则更新 `index.json` 并视为已下载，不符删除；字节不符 → 删除条目。
  - 备份功能已于 2026-10-08 由用户取消，旧代码仍保留，此处靠清理 tmp 保证不受影响。
- **启动**：只读 `index.json` 并比对字节与 mtime，不重新计算 sha、不联网、不阻塞启动（审核 I4）。不符的条目视为未下载。
- **加载（审核 I4）**：不经 IPC 传字节。`protocol.handle("shakeink")` 在 `staticUiResponse` 兜底**之前**新增路由 `shakeink://app/reader-fonts/<id>`：`url.search`、username、password 必须为空；`id` 精确匹配目录常量，文件名取自目录常量而非 URL；必须已下载；读取放进 `businessGate.run`（与头像路由一致）；支持 HEAD；返回 `font/otf` / `font/ttf`、`X-Content-Type-Options: nosniff`。CSP `font-src 'self'` 已允许同源。
- **注册时机（复审 5）**：渲染进程启动时若当前阅读字体为已下载字体，先注册其 `FontFace("ShakeInk Reader <id>", "url(...)")` 再渲染正文；其余已下载字体在列表中可见时懒注册。`readerFontFamily` 对已下载 id 返回以 `"ShakeInk Reader <id>"` 开头的栈。
- **任务归属（审核 I8）**：队列在主进程，按 webContents 归属；挂进现有 `releaseOwner`（`index.ts:935-955`，已覆盖崩溃、销毁、导航、关闭窗口）中止并清理临时文件；**`closeData` 与数据目录迁移前、`businessGate.close()` 之前取消全部下载**（复审），避免迁移扫描期间写入；同一 id 重复点击幂等，返回当前任务。
- **IPC**：`desktop:reader-font-list`、`desktop:reader-font-install`（返回任务 id；进度经 `webContents.send("desktop:reader-font-progress")`，节流 100 ms）、`desktop:reader-font-cancel`，全部经 `trusted(event)`。错误码：`FONT_NETWORK`、`FONT_HTTP_<status>`、`FONT_REDIRECT_BLOCKED`、`FONT_TOO_LARGE`、`FONT_TIMEOUT`、`FONT_CHECKSUM`、`FONT_WRITE`、`FONT_CANCELLED`。

### 3.3 渲染进程

- `src/components/content/ReaderFontPicker.tsx`：自绘列表，放在现有阅读设置 Popover 内；listbox 语义，↑↓/Home/End/Enter；行布局、圆环（SVG `stroke-dashoffset`，逐帧缓动、不重建节点，起点固定 12 点）、收起时进度条与取消、成功不收起并显示「已安装」渐隐、失败用 AlertDialog（原因 + 关闭/重试），均按批准稿 v4。
- **「安装期间未改选」**：点击可下载行时不改变当前选中；记录点击时的 store 值，完成时若 store 值仍等于它才切换到新字体。
- **Esc 分层（审核 I7，复审更正）**：`ai.stop` 本就不会触发（`DesktopCommandController.tsx:106` 在焦点位于 `[role="listbox"]` 时返回，`:116` 在存在 `role="dialog"` 时返回，Popover 即 `role="dialog"`）。真正的冲突是 base-ui `useDismiss` 在 Esc 时关闭整个阅读设置弹层。处理：阅读设置 Popover 的 `onOpenChange` 中，若 `reason === "escapeKey"` 且字体列表打开，`details.cancel()` 并只收起列表。不改 `ChatPanel` 与命令目录。
- `src/stores/reader-font-downloads.ts`：已下载集合、排队、当前进度、最近失败。
- **不受影响**：`设置 › 正文字体`（`SettingsDialog.tsx`）不变，已下载字体不出现在那里。

### 3.4 不做

- 不写系统字体目录；不下载商业字体；不提供删除已下载字体的界面（缓存随数据目录清理）。

## 4. 验证（按层标注）

- 单元：目录不含商业字体；可下载条目为 https、固定版本、64 位 sha256、字节、文件名正则；旧 id 解析；`fontState` 各分支。
- 集成（`node:test`，假 fetch，**不联网**）：成功写入与校验；sha 不符不留文件；`Content-Length` 超限与流式超限；30 秒超时（假时钟）；非白名单跳转被拒；取消与 webContents 销毁清理临时文件；重复点击幂等；重启后 `list()` 只比对字节与 mtime；文件被篡改后不再返回。
- 需改写的现有测试（复审）：`tests/unit/chapter-reader.test.ts` CRU-17（断言商业字体存在）；`tests/browser/chapter-reader.test.ts` CR611-80（第 692、695、700 行）、CR611-80b、CR612-F01，以及 4 处依赖原生 `<select>` 的 `fontSelect`。
- 浏览器（真实 ChapterReader + Chromium，桥接为替身，**不是 Electron**）：以随包 woff2 作为真实字节来源验证渲染；列表分组与四种状态；进度逐帧单调、圆环起点固定；收起时进度条与取消；成功后列表仍开且已选中；失败对话框与重试；Esc 只收列表（含生成中）；键盘操作；两主题；旧 id `fz-kaiti` 在本机装有 `FZKai-Z03` 时仍渲染该字体。`CR611-80` 随方案改写。
- 真实 Electron：隔离数据目录，**真实下载**思源黑体（8 MB）并渲染；重启后离线可用；断网时出现 `FONT_NETWORK` 对话框；应用无 TCP 监听；defaultSession 过滤仍拦截渲染进程的外部请求。
- 台账：`docs/requirements-traceability.json` 追加 `RF-613`，三层结果分别记录。

## 5. 实测数据（2026-11-29 下载核对）

| 字体 | 文件 | 字节 | sha256 前 12 位 | 字体名 |
|---|---|---|---|---|
| 思源宋体 CN | SourceHanSerifCN-Regular.otf | 11,626,108 | 3754ea669c53 | Source Han Serif CN |
| 思源黑体 CN | SourceHanSansCN-Regular.otf | 8,429,224 | e2bc8a2e7f37 | Source Han Sans CN |
| 霞鹜文楷 屏幕阅读版 | LXGWWenKaiScreen.ttf | 26,095,590 | abd13364163e | LXGW WenKai Screen |
| 霞鹜臻楷 | LXGWZhenKaiSlabGB-Regular.ttf | 17,453,376 | bf4ea8c39b51 | LXGW ZhenKai Slab GB |
| ~~霞鹜文楷 Medium~~ | 已删除（设计稿未列入，且与内置 Regular 同名） | | | |

完整 sha256 与 URL 见实现中的目录常量。**注意**：霞鹜文楷 Medium 的字体名与内置 Regular 相同，若按原名注册会互相覆盖。下载字体一律以应用内的专用名注册（如 `ShakeInk Reader <id>`），CSS 栈中使用该专用名，不依赖文件内的 family 名。

## 6. 审核记录

- 2026-11-29 用户就 I5 回答「字体存放到配置的应用数据目录下」：按随数据目录迁移处理（§3.2）。
- 2026-11-29 独立子代理审核（只读）。阻断：B1 defaultSession `onBeforeRequest` 会取消 `net.fetch`、主进程 `fetch` 不走系统代理；B2 方案有设计稿没有的「未安装且不可下载」状态，「书法 / 古风」去留未定。重要：I3 被删 id 的已保存值会回退宋体；I4 字体字节经 IPC 克隆与启动全量 sha；I5 下载目录不在数据目录清单，迁移后丢失；I6 下载源需逐个实测单文件地址，Medium 未在设计稿；I7 Esc 分层与 `ai.stop`；I8 窗口重载或关闭时的任务归属。主代理核对 B1（`index.ts:434`）、I5（`root-inventory-paths.ts:32-38`）属实，并实测四个地址的跳转链（各 1 次跳转至 `raw.githubusercontent.com` 或 `release-assets.githubusercontent.com`），已按上文 §3、§4 修订。
- 2026-11-29 第二轮独立复审（只读）。B1 部分解决（`net.fetch` 固定 defaultSession；`redirect:"manual"` 在 fetch 中被拒）——主代理在 Electron 44.6.0 实测证实：`ses.fetch(..., {redirect:"manual"})` 报 `Redirect was cancelled`，`net.request` 的 `redirect` 事件可用，分区 `onBeforeRequest` 看到每一跳；已改为 `net.request`。新阻断：迁移清单与日志另由 `root-ownership.ts` 的 `allowedManaged*` 校验；迁移不保留 mtime。I7 方向更正为 base-ui `useDismiss`。另：迁移前取消下载、启动时清理 tmp、已选下载字体在正文渲染前注册、F2 与系统自带字体表述冲突、空组隐藏、id 沿用、需改写的现有测试清单。均已写入 §2、§3、§4。
