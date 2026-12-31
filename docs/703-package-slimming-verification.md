# 703 程序包瘦身验证记录

日期：2026-12-25。目标系统：本机 macOS 27.0.1 arm64（Apple M2 Pro、16 GiB）。工具链：Node 24.18.0、Electron 44.6.0、electron-builder 26.15.3。

宿主机在验证期间长期处于内存压力（交换区已用 5.5–8.5 GB）。这直接影响启动内存测量与部分 Electron 用例，下文逐项标注。

## 1. 被测对象

- **基线包**：`release/.staging/local-arm64-iWacYS/mac-arm64/玄印写作.app`。源码未改动；`dist/main/index.cjs`、`dist/service/index.cjs`、`dist/main/novel-import-pdf-worker.cjs`、`dist/runtime-dependencies.json` 与已发布 0.2.0 包逐字节一致。未签名本地 `--dir` 包。
- **优化包（最终）**：`release/.staging/local-arm64-SHWOYp/mac-arm64/玄印写作.app`。工作区冻结后构建；未签名本地 `--dir` 包；未改动 `release/0.2.0/`。
- **afterPack 报告**（`package-static-darwin-arm64.json`）：语言包保留 `en.lproj`、`zh_CN.lproj`；裁掉 227 个文件（38 个 Prisma 编译器文件 + 189 个未封存 pdfjs 文件）、267 个包、8 个目录；libc 判定 `target-not-linux`（macOS 不适用）。

## 2. 体积（SLIM-P04）

同一脚本 `scripts/measure-package-size.mjs` 测量，单位 MiB（1 MiB = 1,048,576 字节）：

| 指标 | 基线包 | 优化包 | 差值 |
|---|---:|---:|---:|
| 普通文件逻辑字节 | 577,917,250（551.14） | 450,894,360（430.01） | −127,022,890（−121.14，−21.98%） |
| 文件数 | 4,483 | 4,038 | −445 |
| gzip 估算（单条 gzip 流） | 233.90 | 195.37 | −38.53 |
| 同方法 ZIP（`ditto -c -k --keepParent --norsrc --noextattr --noqtn --noacl`） | 243,721,479（232.43） | 203,489,195（194.06） | −40,232,284（−38.37，−16.51%） |
| 目录树 SHA-256 | `21c9f1cf…` | `8f7fe6e1…` | — |

**验收线**：逻辑字节减少不少于 110 MiB —— **达标**（121.14 MiB）。gzip 估算与 ZIP 口径不同，不能互相比较。

分项（优化包）：Electron 框架 Resources 27,191,162 字节（基线 72.8 MB）；`@prisma/client` 6,396,505 字节（基线 71.7 MB，只剩 2 个编译器文件）；`pdfjs-dist` 6,965,436 字节、203 个文件（201 个封存文件 + `LICENSE` + `CODE_OF_CONDUCT.md`，0 个空目录）；`node_modules` 合计 105,160,811 字节。

## 3. 自动化用例

| 组 | 结果 |
|---|---|
| RED（实现前） | 新增用例 30 项中 23 项失败、7 项既有/回归通过（`red-round1.tap`） |
| 新增用例（最终构建后） | **42/42 通过**（`final-new-tests.tap`）：打包规则 13、sharp 12、语言包配置 4、场景图回归 1、基准脚本 3、既有裁剪 9 |
| 打包用例（优化包） | **50/50 通过**（`final-package-tests.tap`）：含 NI-PDF15 真实 178 页 PDF 导入、ZIP 文件表与 CRC、包内依赖零回退（查询 42、sharp 转码、编译器魔数）、OPT-P05 写入/拒绝变更/关闭/新进程重开、PK113 三项、macOS 发布与临时包用例 |
| `tests/packaging/macos-trust.test.ts` | **未运行**：依赖 `release/` 下两个固定损坏样本，当前工作区缺失（2 项失败）；新包未写入 `release/mac-arm64` |
| `npm run typecheck`、`typecheck:foundation` | 仅剩既有错误 `tests/unit/root-maintenance-main-review.test.ts:188 Cannot find name 'CloseOwner'`（用户未提交改动）；本轮改动未引入类型错误 |
| 核心（单元 + 集成） | <<CORE>> |
| 浏览器（144 个文件） | <<BROWSER>> |
| Electron（7 个文件） | 13 项中 10 项通过；`E-MU-02` 首次失败、重跑通过；`E-03`、`E-04` 超时 |

**Electron 超时的归因**：在未改动的 HEAD 工作树（`build:desktop` 重建，`require("sharp")` 6/5 处）用同样条件跑同一文件，`E-01`（正常启动）、`E-03`、`E-04` 同样超时、`E-02` 失败。判定为宿主机负载/环境所致，**不计入通过**。该对照工作树复用主树的 `out/`（渲染层静态导出），只重建了主进程与 service 产物。

## 4. 真实应用验证（macOS arm64，优化包）

### SLIM-N01 启动、退出与重开
两次启动（启动 + 同目录重开）均就绪；`app.isPackaged`、渲染沙箱为真；Node TCP 监听 0；零模型；退出码 0；无页面错误、无 HTTP 请求。

### SLIM-N02 语言回退
`--lang=zh-TW`、`--lang=ja` 各启动并重开一次：就绪、无页面错误、退出码 0。`app.getLocale()` 在优化包上为 `zh-CN`，基线包带 `--lang=ja` 时为 `ja`：缺失的语言包回退到了系统语言。非中英系统上的实际回退文案未在本机验证。

### SLIM-N03 sharp 未在启动加载
ready 时主进程 `lsof` 无 `libvips` 与 `sharp-darwin-arm64.node`，模块缓存中 sharp 条目为 0；调用 `window.desktop.chooseAvatar`（主进程 `dialog.showOpenDialog` 临时替换为返回预置图片）后两者都出现，模块缓存 14 条，返回草稿 40×60。

补充的确定性证据：ready 时基线包主进程多映射 `libvips-cpp.8.17.3.dylib`（15.33 MiB）与 `sharp-darwin-arm64.node`（0.25 MiB），优化包两者都没有。

### SLIM-N04 真实图片处理
`scripts/verify-image-paths-packaged.mjs` 四条路径全部通过：作品封面与场景图上传（7 项检查）、预览复制与另存（2 项）、设置页头像（2 项）、对话输入框粘贴附件（3 项）；页面错误 0、HTTP 请求 0、退出码 0。剪贴板与原生对话框在主进程内一次性隔离替换，不等于操作系统原生对话框验收。

### SLIM-N05 启动内存
**未达标 / 未验证。** 两次成对交替测量（5 对与 9 对）都被宿主机内存压力淹没：

| 轮次 | 基线中位 | 优化中位 | 成对差值中位 | 四分位距 | 判定 |
|---|---:|---:|---:|---:|---|
| 5 对 | 1,178,456 KiB | 1,171,112 KiB | +62,064 KiB | 124,368 KiB | 不劣化=否、下降=否 |
| 9 对 | 739,728 KiB | 793,632 KiB | +8,496 KiB | 239,512 KiB | 不劣化=是、下降=否 |

同一侧不同次启动的总工作集在 539 MB–1.17 GB 之间，渲染进程也出现约 140 MB 的波动，四分位距是允许阈值（基线中位数的 2%）的 16 倍以上。两次判定互相矛盾，说明该口径在当前宿主机上无法分辨约 16–30 MB 的差异。按用例口径记为未达标，不改口径、不换时点。

机制层面的确定性证据见 SLIM-N03；独立 Node 进程探针中加载 sharp 约增加 16 MB 常驻（单线程，非产品指标）。

### SLIM-N06 数据库
OPT-P05 在优化包上通过（见 §3 打包用例）。

### SLIM-N07 离线
`SHAKEINK_VERIFY_OFFLINE=1` 时渲染器上下文离线，四条图片路径仍全部通过，HTTP 请求 0、页面错误 0。

### SLIM-P07 变异包负例与开关降级
在优化包应用根的副本上：控制组通过；多出 `query_compiler_fast_bg.mysql.wasm-base64.js`、多出 `pdfjs-dist/build/pdf.mjs`、删掉保留的 `query_compiler_fast_bg.postgresql.wasm-base64.js` 三种变异都被 `verifyProjectResources` 拒绝。设置 `SHAKEINK_SLIMMING_RULES='{"queryCompilers":false,"pdfjsUnsealed":false}'` 后四种情况全部通过（历史包验证路径）。

## 5. 未验证与限制

- Windows 与 Linux 的真实包：取决于[方案 §7](703-package-slimming-plan.md)的验证范围确认；本轮未出包、未运行。Linux 的 musl 变体裁剪与 `locales/*.pak` 分支只有单元用例与纯函数核对。
- 启动内存收益未测得（见 SLIM-N05）。
- 非中英系统语言下 Chromium 原生文案的实际回退文案；Intel macOS；签名与公证；Playwright 自带 Chromium。
- 既有失败：`renderer-prompts.test.ts` RPM-12、`root-maintenance-main-review.test.ts` M71-12、上述类型错误。

## 6. 证据

全部在 `docs/evidence/package-slimming-20261225/`（本地，不提交）：`red-round1.tap`、`final-new-tests.tap`、`final-package-tests.tap`、`final-typecheck*.log`、`size-baseline.json`、`size-final.json`、`native-startup-*.json`、`native-images-final*/`、`paired-memory*.json`、`mapped-*.json`、`final-mutations*.json`、`core-before.tap`、`core-after.tap`、`browser-final/`、`final-electron*.log`、`head-worktree-*.log`。
