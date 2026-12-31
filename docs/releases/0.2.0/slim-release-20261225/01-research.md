# 玄印写作 0.2.0 四平台瘦身发行包重打包调研

日期：2026-12-25（Asia/Shanghai）。本轮独立批次目录：`docs/releases/0.2.0/slim-release-20261225/`。前置文档：[703 调研](../../../703-package-slimming-research.md)、[703 实施](../../../703-package-slimming-implementation.md)、[703 验证](../../../703-package-slimming-verification.md)、[703 独立代码审核](../../../703-package-slimming-code-review.md)、[12-25 上一批重打包](../rebuild-20261225/05-verification.md)。

## 1. 目标与硬约束拆解

用户要求：把当前项目 0.2（`package.json` 为 `0.2.0`）重新打包成可发布 release 程序包，覆盖 macOS(Apple 芯片)、macOS(Intel)、Windows、Linux 桌面发行版。硬约束：

1. 先清理现有打包文件目录。
2. macOS 版必须使用 Apple Developer Program 的签名和证书打包。
3. 四个平台版本全部打包成功后，必须在虚拟机上的实际目标平台操作系统中打开对应程序包验证。
4. 虚拟机尽可能配置最少可用资源以节省本机物理机资源。
5. 程序包启动后占用内存足够小。
6. 最终程序包体积足够小、足够瘦身，不打包大量无用资源，且不破坏正常功能与逻辑。
7. 交付顺序：调研文档 → 计划文档 →（按 `AGENTS.md` 补充测试用例及各自独立子代理审核）→ TDD 实施及子代理 code review → 全量用例与真实目标系统验证 → 总结报告。

项目边界（`AGENTS.md`、`docs/implementation-boundaries.md`）：不改 UI、不改产品业务语义；真实数据与 Key 不进源码、日志、公开分支或证据；默认无模型、无平台后备、无 HTTP 监听服务、离线启动；不得把未执行或模拟项标为通过；主分支指针与用户工作区既有未提交改动必须保留。

## 2. 工作区现状与保护对象

- 当前 HEAD 为 `9a3ffe05c915190204f893b2a4a7206a97df4eac`（`master` 本地分支），`origin/master` 同值。工作区有 40 个已跟踪文件修改及若干未跟踪文件，**不能执行 `git reset`、`git clean` 或覆盖用户改动**。
- 工作区已包含 docs/703 的瘦身实现（未提交），经核实与 `703-package-slimming-implementation.md` §5 修复后状态一致：
  - `electron-builder.config.cjs`：`electronLanguages: ['zh_CN','zh-CN','en','en-US']`。
  - `scripts/packaging-slimming.mjs`（新增）、`runtime-dependencies.mjs`、`inspect-packaged-app.mjs`、`packaged-resource-probe.cjs`：按运行清单保留 Prisma postgresql 查询编译器、只保留 pdfjs 封存资源并清空空目录、在 glibc Linux 构建机上剔除 musl 原生包变体、校验保留语言包，并提供 `SHAKEINK_SLIMMING_RULES` 降级开关。
  - `desktop/shared/sharp.ts`（新增）及 8 个调用点改为 `await loadSharp()` 按需加载 sharp；启动时不再加载 libvips。
  - 703 独立代码审核结论为有条件通过，主代理已逐条修复 M1–M4、S1–S6（见审核文档「主代理核实与修订」表）；新增测试 42/42 通过，打包测试 50/50 通过（`docs/evidence/package-slimming-20261225/final-new-tests.tap`、`final-package-tests.tap` 复核一致）。这些结果来自此前的 `--dir` 未签名本地包，**不等于四平台最终发行包已验证**。
- 其他非 703 的未提交测试改动（如 `tests/unit/root-maintenance-main-review.test.ts`、`tests/browser/*`）属于既有工作区状态：本轮保留、不丢弃、不改写为通过。已知 `root-maintenance-main-review.test.ts:188` 存在 `CloseOwner` 未定义的类型错误（703 验证记录已披露），全量回归时如实记录并与基线差集对照。
- 忽略目录（`.gitignore`）中的工具与虚拟机均在仓库内、不会进入打包白名单：
  - `.tools/accept-local-020/`（25 GiB）：本地 QEMU 虚拟机（Ubuntu x86_64 与 Win11 ARM64），详见 §6。
  - `docs/evidence/rebuild-20261225/intel/`（2.1 GiB）：与当前 `package-lock.json` 匹配的 Intel x64 工具链。本轮用脚本逐包比对 `node_modules/.package-lock.json` 与根 `package-lock.json` 的 `version`：共 1,108 个包，**版本不一致数 = 0**。`@img/sharp-darwin-x64`、`@img/sharp-libvips-darwin-x64`、`@napi-rs/canvas-darwin-x64`、`@next/swc-darwin-x64`、`@esbuild/darwin-x64`、Electron 44.6.0（`lipo -archs` = `x86_64`）、`sharp`、`prisma` 全部在位。
- Node 版本陷阱：默认 PATH 的 `node` 是 **v20.20.2**（直接跑 `verify-macos-release.mjs` 报 `.ts` 扩展名错误）。本机 nvm 有 **Node v24.18.0**（`$HOME/.nvm/versions/node/v24.18.0/bin`），符合 `engines: >=24 <25`；后续所有命令显式前置该 PATH。
- 主机与磁盘：MacBook Pro Apple M2 Pro（arm64），10 核，物理内存 **16 GiB**，macOS 27.0.1。当前 `vm.swapusage` 已用约 **6.36 GB**（swap total 7 GiB），`kern.memorystatus_level=48`，说明宿主机本身已有内存压力。`/` 可用磁盘约 **47 GiB**。`release/` 占 5.4 GiB（只有 `.analysis` 和 `.staging` 及 `.DS_Store`，Git 跟踪文件数为 0；其中 `.analysis/worktree-head` 是一个已注册的 git worktree，路径在 `release/` 内，清理前需先 `git worktree remove`）。`dist/` 216 MiB、`out/` 64 MiB、`.next/` 805 MiB（均为 Git 忽略构建产物）。

## 3. 上一批 0.2.0 基线与体积基线

上一批已发布/验收的 0.2.0 安装包（来自 `rebuild-20261225/05-verification.md` 与 `703-package-slimming-research.md` §1.1）：

| 平台 | 文件名 | 字节 | 公布 SHA-256（前 16 位） |
|---|---|---:|---|
| macOS arm64 | `ShakeInk-0.2.0-mac-arm64.dmg` | 241,848,900 | `c4296f41893b4dd2…` |
| macOS x64 | `ShakeInk-0.2.0-mac-x64.dmg` | 251,122,675 | `5f13a74f0304c430…` |
| Windows x64 | `ShakeInk-0.2.0-win-x64.exe` | 206,371,333 | `3baeac09a9f44a53…` |
| Linux x86_64 | `ShakeInk-0.2.0-linux-x86_64.AppImage` | 260,120,332 | `8630a18fa5715f3f…` |

额外发现：本地已 fetch 的 `origin/build/0.2.0-vm` 历史提交 `5f029f9` 中仍保存着这批 arm64 与 x64 DMG 的分片（`.vm-input/mac-{arm64,x64}/part-000..005`，每片约 44 MiB）及 `SHA256SUMS.txt`。本机可通过 `git cat-file` 在仓库外临时目录重组这两张历史 DMG，并用文档公布的完整 SHA-256 校验，作为**同 VM 内成对内存对照和逻辑体积对照的基线**（不必重新上传基线包，也不混淆交付目录）。Win/Linux 基线安装包本地已无副本（上一批只把 DMG 分片推入 Git 分支）。

703 在本机 `--dir` 包上实测（`703-package-slimming-verification.md` §2）：

- 逻辑字节：551.14 MiB（4,483 文件）→ 430.01 MiB（4,038 文件），减少 **121.14 MiB（−21.98%）**。
- 同参数 `ditto` ZIP：232.43 MiB → 194.06 MiB，减少 **38.37 MiB（−16.51%）**。
- 分项来源：Prisma 查询编译器只留清单引用的 2 个文件（裁 227 个文件中的 38 个编译器文件，省约 65.33 MB）；pdfjs 只留 201 个封存文件（另加 `LICENSE`、`CODE_OF_CONDUCT.md`，省约 8.78 MB，清掉 8 个空目录）；语言包只留中英（mac 省约 46.36 MB）。
- Linux 额外裁掉 musl 原生库变体（`@napi-rs/canvas-linux-x64-musl` 29.6 MB、`@img/sharp-libvips-linuxmusl-x64` 16.2 MB 及 `sharp-linuxmusl` 绑定等，预计约 45.8 MB 逻辑字节）；Windows/Linux 语言包逻辑裁剪分别约 47.2 MB / 8.4 MB。

## 4. 额外瘦身空间核查（不删功能文件）

逐项检查 electron-builder 26.15.3 源码（`node_modules/app-builder-lib`）：

1. **AppImage squashfs 默认未压缩到 xz（本轮新增瘦身点）**
   - `electron-builder.config.cjs` 未配置 `appImage.compression`，根 `compression` 默认 `normal`。
   - `node_modules/app-builder-lib/out/targets/appimage/AppImageTarget.js:83-91`：默认 FUSE2 toolset（`toolsets.appimage` 未设置）下，`options.compression` 未设置且 `packager.compression !== 'maximum'` 时返回 `undefined`。
   - `appImageUtil.js:29-31,61-66`（`buildLegacyFuse2AppImage`）：`options.compression` 为空时不传 `-comp`，mksquashfs 默认使用 **gzip**；当 `compression === 'xz'` 时传 `-comp xz -Xdict-size 100% -b 1048576`。
   - 因此配置顶层 `appImage: {compression: 'xz'}` 可在**不删任何文件**的前提下把 AppImage 内 squashfs 从 gzip 改为 xz。AppImage Type 2 FUSE 运行时原生支持 xz squashfs，且本轮会在 Ubuntu VM 里**通过 FUSE 直接运行 AppImage**实测，而非只解压检查。
2. **NSIS / 7z 与 DMG 不需要改**
   - `archive.js` `compute7zCompressArgs`：7z 格式默认已传 `-mx=9`（只有 zip 在 `normal` 下用 `-7`），所以 `compression: 'maximum'` 对 NSIS 内 7z 包没有额外收益；NSIS 外层 `SetCompressor` 本来就是 `zlib`（`NsisTarget.js:266`）。
   - DMG 默认 `UDZO`（zlib）已经过签名、公证、装订与 Gatekeeper 验证；不改成风险更高的格式。`asar: false` 保持不动（`703-package-slimming-research.md` §3.6：PGlite/sharp/pdfjs 依赖真实路径，改 asar 不减体积且高风险）。
3. **不裁的项**：Electron Framework 二进制、`icudtl.dat`、`resources.pak`、`out/fonts`（19.5 MB 阅读器与 PDF 字体）、`@napi-rs/canvas`（PDF 渲染）、`@electric-sql/pglite`（数据库，WASM 128 MiB 初始内存是下限）、许可证文件（`LICENSE`、`THIRD_PARTY_NOTICES.md`、`runtime-licenses/`、根目录 Chromium 许可证）。Windows/Linux 根目录重复的 `LICENSES.chromium.html` 压缩后仅省约 2 MB，为减少改动面不删。

## 5. Apple 签名与公证条件

- 钥匙串有效签名身份唯一：`369509723F1E02E6B50E2401B35800C234BBB583` `Developer ID Application: James Gong (738DY63GV2)`，Team ID `738DY63GV2`，属于 Apple Developer Program 的 Developer ID 分发证书（站外分发正式方式）。
- 公证凭据：历史 shell 记录中用户创建的 profile 名为 `shakeink-notary`（`xcrun notarytool store-credentials shakeink-notary --apple-id ... --team-id 738DY63GV2`，密码已落钥匙串，不在本机文件中）。
- 实测：在 Node v24.18.0 且 `APPLE_KEYCHAIN_PROFILE=shakeink-notary` 下运行 `node scripts/verify-macos-release.mjs --preflight`，返回 `{"stage":"macos-signing-preflight","ready":true}`（内部含 `notarytool history` 真实认证查询、`spctl --status` Gatekeeper enabled、`codesign/notarytool/stapler/syspolicy_check` 定位、Developer ID 证书链与唯一身份检查）。环境变量中未设置 `APPLE_ID`/`APPLE_API_KEY` 等冲突项。
- `scripts/package-desktop.mjs --dmg` 在 macOS 上自动进入 `mode === 'release'`：隔离 `release/.staging/macos-<arch>-*`，调用 `afterPack` 完成裁剪与验包（含真实 sharp 转码、PGlite `SELECT 42`、编译器 wasm 魔数检查、语言包检查），用 Developer ID 签名（hardened runtime + entitlements），`afterSign` 验签，最后 `finalizeMacRelease` 对 DMG 提交 Apple 公证（要求 `Accepted`）、`stapler staple`、`stapler validate`、生成 blockmap、`release.json`（含最终字节 SHA-256）并落盘到该隔离树的 `release/verified-macos-<arch>-*/`。
- 权限与工具链细节：
  - `package-desktop.mjs` 强制 `inspectLocalRuntime` 目标 platform/arch 必须等于 `process.platform`/`process.arch`，所以 arm64 用本机 arm64 Node 构建；x64 用 `arch -x86_64` 经 Rosetta 运行 `docs/evidence/rebuild-20261225/intel/node-v24.18.0-darwin-x64/bin/node`，并在独立源码树中链接 x64 `node_modules`（Rosetta 实测 `/usr/bin/arch -x86_64 /usr/bin/true` 成功）。
  - 打包进程必须显式 `umask 022`（上一批曾因 `umask 077` 产生 0700 目录权限而重做），确保 `.app` 目录权限 0755。
  - 两个 Mac 架构在 16 GiB 主机上**串行**打包，避免内存压力与公证/构建争用。

## 6. 虚拟机资源与真实目标 OS 可行性

约束同时要求「在虚拟机上的实际目标平台操作系统打开程序包验证」和「尽可能为虚拟机配置最少可用资源，节省本机物理机资源」。关键事实：

1. **本机是 16 GiB 内存的 Apple Silicon，且当前 swap 已用 6.3 GB**：在本机同时跑多台 GUI VM 或把 VM 与全量 Electron 测试并发会互相挤压内存（703 已实测宿主机内存压力下工作集从 ~744 MiB 漂移到 ~1.18 GiB，且 Electron 测试出现超时）。因此：**本地 VM 严格串行、测完即关机并确认 QEMU 退出**；本地 VM 运行期间不跑重型回归测试。
2. **macOS x64（Intel）**：Apple Silicon 无法用硬件虚拟化运行 x86_64 macOS；QEMU TCG 纯软模拟 Intel macOS 既不现实也不稳定，Rosetta 只是宿主进程翻译、不能冒充 Intel macOS 虚拟机。GitHub 标准托管 runner **`macos-15-intel`** 运行在真实 Intel Mac（`GenuineIntel`、`uname -m = x86_64`、`sysctl.proc_translated` 非翻译）上的 macOS 虚拟机，上一批已实测通过（4 vCPU / 14 GiB）。这是真实目标硬件 + 真实目标 OS 的虚拟机，且**消耗本机 CPU/内存为 0**。
3. **macOS arm64**：GitHub **`macos-15`** 为 Apple Silicon 虚拟机（3 vCPU / 7 GiB，上一批 `macos-15` arm64 已成功；`macos-26` 曾因托管容量排队取消，`macos-27` 亦成功过，故首选 `macos-15`，若长时间无容量按预案单独记录补验，绝不把排队/取消算作通过）。本机亦可在需要时用 Virtualization.framework 起 2 vCPU/4 GiB 本地 arm64 VM，但需下载 ~15 GB IPSW 与安装盘（占用本机磁盘/内存），不符合节省本机资源原则，列为非首选。
4. **Windows**：
   - GitHub **`windows-2022`**（Windows Server 2022 x64 桌面体验 VM，固定 4 vCPU / 16 GiB）提供**原生 x64 Windows** 运行环境（上一批 `windows-2022` 通过，`windows-2025` 亦通过）。标准规格是 GitHub 免费最小规格，不能用付费大机型，本机开销为 0。
   - 本地已有 **Windows 11 Pro ARM64** QEMU 虚拟机（`.tools/accept-local-020/windows/`，配置 2 vCPU / 4096 MiB、HVF 硬件加速、TPM2 + 安全启动固件、`zh-CN` 区域、自动登录 `Review`），它是真实 **Windows 11 桌面版 OS**（比 Server 更贴近「windows 桌面」），配置本身就是最小可用档位。注意：内核为 ARM64，x64 NSIS 与 x64 Electron 通过 Windows 11 自带 x64 模拟执行，必须在报告中明确标注，不能写成原生 x64 Windows。
   - 本地 Win11 现状限制（703 调研 §7 + 脚本核实）：`-nic none` 无网络；无 SSH；安装介质 `setup.fat` 已删除；但有 `mtools`（`mformat`/`mcopy`/`mtype`/`mdir`，`/opt/homebrew/bin`）可重建**纯数据 FAT32 镜像**（`mformat -C -F -T <扇区数>`，无需原安装 ISO/wim），作为 QEMU USB 磁盘挂入。控制方式：QMP socket 发送 `send-key`（`meta_l+r` 打开运行框 → 输入 `cmd /c D:\v.cmd` → `ret`）与 `screendump` 截图；来宾脚本把安装日志、SHA-256 校验、3 次启动/关窗退出码、进程工作集/私有内存、屏幕截图 PNG 写回 FAT 盘（`D:\out\...`），关机或停止 QEMU 后宿主机用 `mcopy -i setup.fat ::/out/... .` 读回。此路径不需要 NTFS 写入、不需要网络、不需要上传密钥。
5. **Linux 桌面发行版**：
   - GitHub **`ubuntu-22.04`**（Ubuntu 22.04 LTS x86_64 VM，固定 4 vCPU / ~16 GiB），安装 `libfuse2`、GTK3、NSS、alsa、gbm、Noto CJK 字体、`xvfb`、`openbox`、`xdotool`、`python3-xlib` 后，在真实 X display + Openbox 窗口管理器下**直接执行 AppImage（走 FUSE，不解包运行）**。
   - 本地已有 **Ubuntu 22.04.5 x86_64** QEMU 虚拟机（`.tools/accept-local-020/linux/`，`run.sh` 配置 2 vCPU / **2560 MiB**、`tcg,thread=multi` 软件模拟、SSH 转发 `127.0.0.1:53162`、密钥 `vmkey` 在位、qemu-user NAT 网络可访问 apt）。`install.sh` 已安装 LightDM + Openbox + tint2 + pcmanfm + 中文字体 + libfuse2 + GTK3，配置 autologin 到 `openbox` 桌面会话（真实桌面环境，非只有容器/Xvfb）。来宾内 `/opt/ShakeInk.AppImage` 是 12-23 官方基线 AppImage（预期 SHA-256 `399fd60c70572172f87c71f892fff301d4ff4378507048119422c246d15ccf26`，启动后先实测核对）。
   - 本地 Linux 磁盘镜像后端指针当前损坏：`qemu-img info` 显示 backing file 为 `release/.staging/accept-local-020/media/jammy-server-cloudimg-amd64.img`（已不存在）。`.tools/accept-local-020/media/jammy-server-cloudimg-amd64.img` 实测 SHA-256 为 `9d01286c70ac21a4ba3753e207d972644c4da213d1e71daa26e5544e94a25c91`，与 `media/linux-image.sha256` 完全一致。清 `release/` 前用 `qemu-img rebase -u -F qcow2 -b <绝对路径>/.tools/accept-local-020/media/jammy-server-cloudimg-amd64.img` 重写后端指针并跑 `qemu-img check` 确认无错误。

## 7. GitHub 访问与产物/证据回传通道

实测（2026-12-25）：

- `gh` 存储在 keyring 的 token 已失效（401）；`~/.config/gh/hosts.yml` 无 `oauth_token`；`git credential fill` 无 HTTPS GitHub 凭据；内置浏览器未登录 GitHub（页面显示 `Sign in`）。
- **Git SSH 可用**：`ssh -T git@github.com` 返回 `Hi mySingleLive!`，可 `git fetch`/`git push`（上面已成功 fetch `build/0.2.0-vm`）。
- **未认证 GitHub REST API 可读公开元数据**：`/rate_limit` 剩 60/60；`/actions/runs/{id}`、`/actions/runs/{id}/jobs`、`/actions/runs/{id}/artifacts` 均返回 200（附件条目带官方 `digest: sha256:...`）。但 artifact zip 下载 API 返回 **401**、job logs API 返回 **403**，网页 artifact 链接跳登录/404。
- 结论：
  - 触发工作流：用 **SSH push** 到公开构建分支 `build/0.2.0-vm`（上一批用户已明确授权使用该公开分支、DMG 分片和 7 天 Actions 附件；不推 `master`、不创建 GitHub Release）。`push` 事件会按被推送提交上的 workflow 文件执行。
  - 查询状态：用**不带 Authorization 头**的 REST API + `If-None-Match`（ETag 304 不消耗配额）+ 合理轮询间隔（≥30s），不依赖失效的 `gh` token。
  - 非 Mac 构建产物与 VM 证据回传：Actions 内使用自动注入的 **`GITHUB_TOKEN`**（`permissions: contents: write`）通过 HTTPS git push 把文件推到专用输出/证据分支（**不把用户 SSH 私钥或 Apple 凭据放到 GitHub**）。因 GitHub 拒绝 >100 MiB 普通 git blob，NSIS/AppImage 及需要的传输文件一律切成 **40 MiB 分片**并附 SHA-256 清单（或单个 orphan commit 分支，`--depth=1` 拉取）。VM 证据（JSON + PNG，单台几 MB）直接提交到独立证据分支。本地通过 **SSH** `git fetch --depth=1` 到独立临时 git dir（objects alternates 指向主仓 `.git/objects`），逐字节校验 SHA-256 后落盘；验证无误后可删除远端临时输出/证据分支以保持远端整洁。
  - `GITHUB_TOKEN` 是否具有 `contents: write` 受仓库 Actions 设置约束：在正式构建前用一个**最小的 preflight job** 先测试向 `refs/heads/release-020-preflight/<batch>` 推一个小文件。若成功则按上述闭环自动推进；若被仓库设置拒绝（403），立即停下并在计划中启用备选（ Actions upload-artifact 仍可用，但下载需要用户重新 `gh auth login` 或在浏览器登录 GitHub——届时如实向用户报告阻塞点，不伪造验收）。
  - 防递归与防旧任务混入：workflow 的 `on.push.branches` 只匹配 `build/0.2.0-vm`（`GITHUB_TOKEN` push 本身也不会触发 push workflow）；新 workflow 清掉上一批写死的旧 run id（`51210669631`）、旧提交（`55489f8`）和旧哈希，所有目标绑定本轮 `S`（产品源码快照提交 SHA）与 `ready.json` 中的四个新 SHA-256。
  - 避免污染主仓：主仓 `master` 指针、主仓 index 不动。冻结源码用临时 `GIT_INDEX_FILE` 执行 `git add -A`（遵守 `.gitignore`，忽略 `.env`/`node_modules`/`release` 等）→ `write-tree` → `commit-tree` 生成不可变提交 `S`；`S` 的 tree 包含当前全部有效源码与瘦身改动。本机两个 Mac 构建树均从 `git archive S` 导出到 `/tmp` 下的隔离目录（不直接改主仓 `dist`/`out`），Win/Linux 在 Actions 中 checkout `ref: S` 原生构建。随后构建分支提交 `B` 以 `S` 为父提交且 `git diff --name-only S B` 严格只有 `.github/workflows/release-020*.yml`；验收提交 `C` 以 `B` 为父提交且 `diff B C` 严格只有 `.vm-input/` 与必要的固定验收参数文件（若参数放 workflow env，则 `C` 相对 `B` 只改 workflow env 或新增 `.vm-input`，在审核脚本里显式断言白名单 diff）。

## 8. 启动内存测量口径与预算依据

- 703 实测（macOS 已发布包、宿主机压力较小时）：ready 约 2.33 s，ready+5s 四进程工作集总和约 **744,448 KiB（727 MiB）**，构成约为 Browser 333–391 MiB（含 service worker、PGlite WASM、Prisma 编译器）、Tab 219–303 MiB、GPU 86–94 MiB、Utility 39–40 MiB。宿主机 swap 压力大时同一批进程工作集会膨胀到 1.14–1.18 GiB，导致跨会话比较失效。
- Electron `app.getAppMetrics()` 跨平台返回 `type` 与 `memory.workingSetSize`（KiB）；`privateBytes` 在部分平台为空（macOS 实测为 `undefined`）。补充 OS 级无重复计数指标：
  - Linux：读取应用进程树各 PID `/proc/<pid>/smaps_rollup` 的 `Pss` 与 `Rss`（PSS 不重复计共享页），同时记录 `free -b` 的 MemAvailable 与 SwapUsed。
  - macOS：`ps -o pid=,rss=` 汇总 RSS，并用 `process.report.getReport().sharedObjects`（Node 官方 API，枚举进程已加载动态库，主进程与 worker 线程同进程均可见）检查 sharp/libvips 是否在启动时已映射。
  - Windows：PowerShell `Get-Process` 汇总 `WorkingSet64` 与 `PrivateMemorySize64`，并用 `process.report.getReport().sharedObjects` 检查 `sharp`/`libvips` DLL 是否已加载。
- `process.report.getReport().sharedObjects` 跨平台列出进程已加载的原生动态库路径（macOS dylib、Linux `.so`、Windows `.dll`），因此可在真实打包 Electron 主进程里断言：**ready 时 sharp/libvips 未加载**；随后通过隔离替换一次 `dialog.showOpenDialog` 调真实 `chooseAvatar` 触发图片处理后，断言 sharp/libvips 已加载且图片草稿生成成功（沿用 SLIM-N03 与 `verify-image-paths-packaged.mjs` 已验证的隔离替换手法，仅替换文件选择对话框返回值，不替换业务逻辑）。
- 拟设定的内存判据（在计划与测试用例中冻结，测量后不放宽）：
  1. 每个来宾上新包启动稳定后总工作集中位数 **≤ 900 MiB**（给 Windows/Linux 字体与窗口系统差异留出相对 macOS 基线 ~727 MiB 的裕量，同时显著低于宿主机受压时的 ~1.18 GiB），且单次最大不超过 **1,050 MiB**；在本地最小内存 VM（Linux 2.5 GiB、Win11 4 GiB）中无 OOM、无强杀、正常退出码 0。
  2. 有基线可比环境的来宾（两台 GitHub macOS VM 用 `5f029f9` 基线 DMG 做同会话 ABBA 成对对照；本地 Linux VM 用 `/opt/ShakeInk.AppImage` 做同会话对照）同时记录成对差值中位数，若新包工作集高于基线超过 **+2%（且超过 +16 MiB）** 记为不达标；`sharedObjects` 启动 sharp/libvips 零加载必须在所有 4 类来宾通过。
- 注意「工作集相加」会重复计入进程间共享页，报告同时给出 OS 级 PSS（Linux）与 Private（Windows）辅助值，并明确这是「启动空配置稳定态」内存，不是所有业务峰值内存。

## 9. 功能不回归的验证层次

裁剪与 sharp 改动涉及三类功能风险：数据库（Prisma 编译器 + PGlite）、PDF 导入（pdfjs 封存资源 + native canvas + 字体）、图片处理（sharp/libvips 懒加载），外加语言包回退。对应验证：

1. 构建机 afterPack（`package-desktop.mjs` 既有逻辑，在原生 Win x64、原生 Linux x64、glibc、本机 arm64/x64 上分别执行）：`verifyProjectResources`（含编译器多余/缺失、pdfjs 未封存负例、语言包负例）、`verifyPackagedDependencies`（子进程隔离加载包内 sharp 转码、`SELECT 42` PGlite 内存库、编译器 wasm 魔数、模块逃逸防护）、`verifyPackagedLocales`。
2. 跨平台包内 PDF 合成样本实测：新写一个跨平台 Node 探针脚本，在 **Windows 与 Linux 构建机**以及 **macOS 最终 DMG 解出的 app 隔离副本**上，直接驱动包内 `dist/main/novel-import-pdf-worker.cjs`（`Worker` + 禁网络 bootstrap）：用 `pdf-lib` 现场生成合成多页 PDF（含文本），断言 `inspect` 页数正确、`preview` 每页产出非空 PNG（包内 canvas 解码并统计墨迹像素 > 阈值），并在一次性副本上做资源缺失负例（临时移走 `GBK-EUC-H.bcmap` → worker 返回 `failed`/`resource-missing` → 恢复）。**不把本机私有小说 PDF（`L01-老残游记.pdf`）上传到任何公开 CI**。在本机再用真实 178 页 `L01-老残游记.pdf` 跑既有完整探针 `tests/fixtures/novel-import-pdf-package-probe.cjs`（先核对 SHA-256 `fb1a231f…`），给出完整页数/解码/3 页渲染/3 组资源破坏断言。
3. 来宾真机运行：四个平台 VM 均执行同一套独立来宾验收脚本（不依赖 `GITHUB_ACTIONS` 环境变量），包含：
   - 安装包整包 SHA-256 核对（与本轮 `ready.json` 固定哈希一致）；
   - 安装/挂载流程：macOS 校验 DMG 与 app 的 Developer ID 证书链、team `738DY63GV2`、runtime 标志、notary stapler 票据、`spctl` Gatekeeper、`lipo` 架构、只读挂载复制后启动；Windows 运行 NSIS `/S` 全新目录安装（退出码 0）后启动安装的 `玄印写作.exe`；Linux 直接以 FUSE 运行 AppImage（核对 `APPIMAGE`/`APPDIR` 环境），Chromium 沙箱开启；
   - 普通无参启动（`SHAKEINK_TEST_ROOT` 隔离目录）→ 窗口真实可见 → 正常关窗 → 退出码 0；
   - Playwright 启动（`chromiumSandbox: true`、渲染上下文 offline）：主题引导对话框 `选择主题`、账号按钮、`shakeink://app/` URL、`app.isPackaged`、沙箱为真、`--no-sandbox` 未出现、Node TCP 监听 0、`bootstrap` models=0、`fetch('/api/novels')` 返回数组（真实 Prisma + PGlite 查询）、切换宣纸/玄墨主题、截图 `vm-first.png`、正常退出 0、同目录重开主题保留并截图 `vm-reopen.png`，全程 0 页面异常、0 崩溃、0 HTTP 请求；
   - 启动内存测量与 sharp 懒加载检查（上节口径），语言回退抽查（在非中英或繁体参数 `--lang=ja` 下能正常启动不崩）。

## 10. 已知边界（不夸大结论）

- Windows 现有配置 `win.signExecutable: false`（未签 Authenticode），用户本轮只强制要求 macOS 使用 Apple Developer Program 证书；Windows SmartScreen 信誉不在本次保证范围，如实写明。
- GitHub `windows-2022`/`windows-2025` 是 Windows Server x64（带完整桌面 shell）；本地 Win11 Pro ARM64 是 Windows 11 桌面版但运行 x64 包经系统模拟。两者结合覆盖，报告中分开标注，不声称在原生 x64 Windows 11 硬件上测过。
- 本地 Linux x86_64 VM 为 QEMU TCG 软件模拟，CPU 慢（12-23 实测窗口可见约 50–60 秒），但 OS、内核、libc、FUSE、X11/Openbox 桌面均为真实 Ubuntu 22.04 x86_64。
- 语言包裁剪后非中英系统的 Chromium 原生对话框/拼写检查文案回退英文；macOS 应用菜单由 `macos-menu-localization.mjs` 保持中文。
- 工作区非本轮引入的既有测试/类型失败将按「与 HEAD 基线同名差集对照 + 定向复跑」如实披露，不通过删除/跳过用例伪造全绿。
