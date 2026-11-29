# 613 · 阅读设置正文字体下载 测试用例

依据 `docs/613-reader-font-download-plan.md`（含 §6 两轮审核修订）与已批准设计 `design/reader-font-download/index.html` v4。编号前缀 `RF`，台账键 `RF-613`。

## 0. 夹具

- **单元** `tests/unit/reader-fonts.test.ts`：纯函数与目录常量；`node --import tsx --test`。
- **集成** `tests/integration/reader-font-store.test.ts`：主进程模块 `desktop/main/reader-fonts.ts`，临时目录作数据根；网络经可注入的 `request(url, onRedirect)` 适配器，测试中替换为脚本化实现（状态、头、分块字节、跳转、挂起），注入假时钟。**不联网**。生产适配器（`net.request` + 专用分区）只在真实 Electron 层验证。字节来源为随包 `public/fonts/reader/SmileySans-Oblique.woff2`，目录条目在测试中以其真实 sha256/字节覆盖。
- **浏览器** `tests/browser/chapter-reader.test.ts` 新增 `RF-*`：真实 `ChapterReader` + 真实 `desktop.css` + Chromium；`window.desktop.readerFonts` 为替身（脚本控制进度、成功、失败）；`/reader-fonts/<id>` 由路由返回随包 woff2，验证真实渲染。**不是 Electron**。
- **真实 Electron** `scripts/verify-reader-font-download.mjs`：隔离合成数据根；**真实联网**下载思源黑体 CN（8 MB）；证据只记结果、sha256 与截图名，截图放仓库外。

## 1. 单元

| 编号 | 场景 | 期望 |
|---|---|---|
| RFU-01 | 不含商业字体 | 目录中无 id/标签/字体名匹配 `方正\|汉仪\|FZ\|HY\|华文隶书\|华文新魏\|华文彩云\|华文琥珀\|华文行楷\|MiSans\|PuHuiTi\|HarmonyOS`；无「书法 / 古风」分组 |
| RFU-02 | 可下载条目 | 恰为 思源宋体 CN、思源黑体 CN、霞鹜文楷 屏幕阅读版、霞鹜臻楷；每条 `url` 为 https、主机 github.com、路径含固定版本；`sha256` 64 位小写十六进制；`bytes` 与方案 §5 一致；`file` 匹配 `^[A-Za-z0-9._-]+$`；无 Medium |
| RFU-03 | `fontState` | 内置 → bundled；本机已装 → installed；已下载 → downloaded；可下载未装 → downloadable；系统字体未装 → hidden |
| RFU-04 | 列表可见项 | 本机字体集为空时，可见内置项只有 3 个内置 + 4 个可下载 + 「跟随设置」；装有 `PingFang SC` 时出现「苹方」 |
| RFU-05 | 旧 id 兼容 | `readerFontFamily("fz-kaiti")` 以 `"FZKai-Z03"` 开头；`fz-shusong`、`fz-xiaobiaosong`、`hanyi-*` 同理；未知 id 回退宋体栈 |
| RFU-06 | 下载字体注册名 | 已下载字体的 CSS 栈以 `"ShakeInk Reader <id>"` 开头，不依赖文件内 family 名 |
| RFU-07 | 错误文案 | 每个错误码映射到中文原因：`FONT_NETWORK`→「网络连接失败…」、`FONT_CHECKSUM`→「文件校验失败…」等，无未映射码 |
| RFU-08 | 数据目录分类器（两处） | `ownedRootDirectory("reader-fonts")`、`allowedManagedDirectory("reader-fonts")`；`ownedRootFile` 与 `allowedManagedFile` 对 `reader-fonts/index.json` 与四个声明文件名为 true；对 `reader-fonts/evil.ttf`、`reader-fonts/../x`、`reader-fonts/.abc.tmp` 为 false |
| RFU-09 | 本机列表未知 | `local === null` 时系统自带字体全部隐藏；内置、可下载与「跟随设置」仍显示 |
| RFU-10 | 空组与 id 沿用 | 本机字体集只含 `Microsoft YaHei` 时「其他」组不出现；`source-han-sans` 本机装有 `Source Han Sans SC` 时为 installed（不显示下载）；`lxgw-wenkai` 的 families 不含 `LXGW WenKai Screen` |

## 2. 集成（主进程模块）

| 编号 | 场景 | 期望 |
|---|---|---|
| RFI-01 | 成功 | 200 分块返回：进度回调单调、最后为 100；文件在 `<root>/reader-fonts/<file>`，权限 0600，目录 0700；`index.json` 记录 sha/字节/mtime；`list()` 含该 id |
| RFI-02 | 校验失败 | 字节 sha 不符：报 `FONT_CHECKSUM`；目标文件与临时文件都不存在 |
| RFI-03 | 超大 | `Content-Length` 超过 `bytes*1.05`：未读正文即 `FONT_TOO_LARGE`；无 Content-Length 但流式超限：中途中止，同码，无残留 |
| RFI-04 | 跳转 | github.com → release-assets.githubusercontent.com 成功；跳到 `https://evil.example` 或 `http://` 报 `FONT_REDIRECT_BLOCKED`；超过 5 跳同码 |
| RFI-05 | 超时 | 30 秒无数据（假时钟）：`FONT_TIMEOUT`，无残留 |
| RFI-06 | HTTP 错误与断网 | 404 → `FONT_HTTP_404`；fetch 抛 `TypeError` → `FONT_NETWORK` |
| RFI-07 | 取消 | 下载中取消：`FONT_CANCELLED`，无残留；归属的 webContents 销毁、导航时同样中止 |
| RFI-08 | 幂等与排队 | 同 id 连点两次只发一次请求、返回同一任务；两个不同 id 依次执行，第二个在第一个完成后才开始 |
| RFI-09 | 白名单 | 非目录 id、含 `/` 或 `..` 的 id：拒绝，不发请求 |
| RFI-10 | 启动 | 重启（新实例）后 `list()` 只读 `index.json` 并比对字节与 mtime，不读取文件内容、不调用网络适配器；启动时删除 `reader-fonts/.*.tmp` |
| RFI-10b | mtime 变化 | 字节相符、mtime 不同：先不返回，后台重算 sha 相符后返回并更新 `index.json`；重算不符则删除文件与条目 |
| RFI-11 | 篡改 | 文件字节或 mtime 被改：`list()` 不再返回该 id；再次安装覆盖并恢复 |
| RFI-12 | 协议路由 | `shakeink://app/reader-fonts/<已下载 id>` 返回正确字节、`Content-Type: font/otf` 或 `font/ttf`、`nosniff`；未下载、非白名单 id 返回 404 |
| RFI-13 | 迁移 | 用 `data-root` 的真实迁移流程（`owned-root-files` 清单 + `root-ownership` 校验）把含已下载字体的根迁到新目录：迁移成功、无 `OWNERSHIP_INVALID`；新根上 `list()` 经 RFI-10b 规则仍返回该 id |
| RFI-13b | 迁移残留 | 根下 `reader-fonts/.abc.tmp` 存在时启动清理后迁移，结果不是 cleanup-pending |
| RFI-14 | 关闭与迁移前停机 | `closeData`/迁移开始前调用 `cancelAll()`：进行中的下载中止、无残留、之后不再写入 |

## 3. 浏览器

| 编号 | 场景 | 期望 |
|---|---|---|
| RF-01 | 自绘列表 | 「正文字体」为按钮 + `role="listbox"`；分组为 宋体/明体、楷体、黑体、仿宋、其他、本机字体（空组不显示）；无「书法 / 古风」；无原生 `select` |
| RF-02 | 四种状态 | 内置行显示「内置」；可下载行显示「未安装 · 12 MB · ↓」且可点；本机已装行可选；不存在禁用行 |
| RF-03 | 点击下载 | 点「思源黑体」：替身收到 install(id)；当前选中不变；行内出现圆环与百分比 |
| RF-04 | 圆环 | 逐帧采样：圆环与其祖先的 transform 始终不变（起点固定 12 点）；`stroke-dashoffset` 对应角度单调增加；与百分比误差 ≤ 4° |
| RF-05 | 收起时进度 | 安装中收起列表：选择框下出现进度条、百分比与「取消」；点取消替身收到 cancel；不弹失败对话框 |
| RF-06 | 成功 | 替身报完成：列表保持打开；该行 ✓、`aria-selected="true"`、「已安装」；正文字体栈以 `"ShakeInk Reader shs-sans"` 开头且渲染宽度与宋体不同；1.6 秒后行背景回到透明 |
| RF-07 | 安装期间改选 | 安装中选了「得意黑」：完成后当前字体仍为得意黑，新字体只标「已安装」 |
| RF-08 | 失败 | 替身报 `FONT_NETWORK`：弹出 alertdialog「字体安装失败」，含字体名与「网络连接失败」；点「重试」再次 install；关闭后重开列表该行显示「安装失败，点击重试」 |
| RF-09 | 排队 | 依次点两个可下载字体：第二个显示「等待中」，第一个完成后开始 |
| RF-10 | 键盘 | Tab 到选择框，Enter 打开；↓/↑/Home/End 移动；Enter 选中或开始下载；Esc 只收起列表，阅读设置弹层仍打开 |
| RF-11 | Esc 分层 | 列表打开时按 Esc：列表收起、阅读设置弹层仍打开（base-ui `useDismiss` 的 escapeKey 被取消）；再按 Esc 才关闭弹层；对话生成中同样操作 `aiStop` 为 0 |
| RF-11b | 重启后首帧 | 当前阅读字体为已下载 `source-han-sans`：挂载时正文首次渲染前 `document.fonts` 已含 `ShakeInk Reader source-han-sans` 且状态为 loaded |
| RF-12 | 旧 id | 保存值为 `fz-kaiti`、本机字体含 `FZKai-Z03`：正文栈以 `"FZKai-Z03"` 开头；「本机字体」组内该字体显示为选中 |
| RF-13 | 两主题 | 宣纸与玄墨下列表、圆环、进度条、对话框颜色取自主题变量，与设计稿一致 |
| RF-14 | 不影响设置页 | 「设置 › 正文字体」仍为原选项集合，不含已下载字体 |

需改写的现有测试：`CRU-17`（单元）；`CR611-80`、`CR611-80b`、`CR612-F01` 及 4 处 `fontSelect`（浏览器）。

## 4. 真实 Electron

| 编号 | 场景 | 期望 |
|---|---|---|
| RFR-01 | 真实下载 | 隔离根中点击「思源黑体」：经专用分区与 `net.request`、跟随 1 次跳转到 `raw.githubusercontent.com`，下载完成，文件 sha256 = 方案 §5 值；正文以该字体渲染（截图） |
| RFR-01b | 真实迁移 | 下载后在应用内把数据目录迁到新位置，重启后思源黑体仍为已下载 |
| RFR-02 | 重启离线 | 退出后在断网状态启动：思源黑体仍为已下载且正文仍以它渲染 |
| RFR-03 | 断网下载 | 断网点击「思源宋体」：弹出「字体安装失败 · 网络连接失败」 |
| RFR-04 | 渲染进程仍不能外连 | 渲染进程 `fetch("https://github.com")` 被拒 |
| RFR-05 | 无监听 | 应用进程无 TCP 监听端口 |

## 5. 回归

`npm run typecheck`；`npm test`（全量，与 HEAD 基线对比）；`tests/browser/chapter-reader.test.ts` 全部；数据目录迁移与包验证相关测试（`owned-root*`、`application-*inventory*`、`root-relocation*`）。
