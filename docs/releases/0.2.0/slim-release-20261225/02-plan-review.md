# 02 计划独立审核记录（第 1 轮）

审核方式：独立子代理（`subagent_type: plan`，只读工具，无 Bash；2026-12-25）。审核对象为初版 `02-plan.md` 与 `01-research.md`。以下为子代理返回原文（原样保留，不改一字），其后为主代理核实与修订处置表；第 2 轮复审另见 `02-plan-review-2.md`。

---

# 0.2.0 四平台瘦身重打包计划独立技术审核报告

审核范围：`AGENTS.md`、`docs/implementation-boundaries.md`、`01-research.md`、`02-plan.md` 及任务点名的全部打包、验包、VM、AppImage、electron-builder 26.15.3 内部实现与上一批证据脚本。全程只读，未修改任何文件、未构建、未启动 VM。

工具限制说明：本审核子代理的工具集中没有 Bash，只有只读 `Read`/`Grep`/`Glob` 等，因此 `git status`、`lsof`、`hdiutil info`、`ps`、`df -h`、`qemu-img info` 等 shell 检查未实际执行（正文中凡依赖这些结果的结论均列为执行前必做检查）。文件存在性已用 `Read`/`Glob` 直接核实（二进制经 `Read` 返回大小或非文本错误确认存在）。

---

## 1. 总体结论

**不通过。** 调研中的大部分基础事实准确，计划的目录布局、macOS 签名公证链路、AppImage `xz` 瘦身点、staging 目录名等核心假设经源码核对成立；但 `02-plan.md` 目前包含多处按字面实现必然失败或必然误判的断言公式、CI `verify` 环境/参数错误、`S`/`B`/`C` 提交拓扑自相矛盾、全量回归环境与顺序颠倒、打包测试缺必配 env 与错误的 `project`/arch 口径、本地 Win11 介质与 QEMU 命令关键参数缺失，以及若干可能产生「假通过」的检查口径（模块枚举失败当 0 模块、手工附 `package-origin.json`、重试触发重打包改变哈希）。

这些阻断项都可以通过修订计划文本明确解决，不需要改产品业务代码。建议修订后由独立审核复审通过，再进入 `03-tests.md` 用例编写与独立用例审核。

**已核实成立、无需推翻的计划/调研假设**（附证据）：

| 假设 | 核实结果与证据 |
|---|---|
| 顶层 `appImage: {compression: 'xz'}` 生效且 schema 合法 | `electron-builder.config.cjs` 未设 `toolsets.appimage` → 走 legacy FUSE2 分支（`node_modules/app-builder-lib/out/targets/appimage/AppImageTarget.js:67-92`，`this.options` 合并自 `packager.config.appImage`，见同文件 `:18,22`）；`appImageUtil.js:62-67` 传 `-comp xz -Xdict-size 100% -b 1048576`；schema 允许顶层 `appImage` 且 `compression` 枚举含 `"xz"`（`scheme.json:56-70,8984-8988`、`out/configuration.d.ts:135`） |
| Linux/Win staging 与 unpacked 目录名 | `staging` 为 `release/.staging/local-x64-*`（`scripts/package-desktop.mjs:34-36,43`）；`computeAppOutDir` 拼 `win-unpacked`/`linux-unpacked`（`platformPackager.js:90-93` + `builder-util/out/arch.js` `getArchSuffix` x64 默认返回 `""`），`resources/app` 路径与计划一致。产物文件名 `ShakeInk-0.2.0-win-x64.exe` / `ShakeInk-0.2.0-linux-x86_64.AppImage` 正确（`getArtifactArchName` 对 AppImage x64 映射 `x86_64`） |
| `--dmg` 后 `verified-macos-<arch>-*` 含 4 个文件 | `package-desktop.mjs:28,68,70` 传 `targets:['dmg']` → `finalizeMacRelease`（`macos-release.mjs:303,319-320,341-345,367-374`）只收 `.dmg`、`.dmg.blockmap`、`release.json`、`SHA256SUMS.txt`，落在 `<project>/release/verified-macos-<arch>-*`（`:371`）。不会生成 `.zip` |
| macOS Developer ID 签名 + 公证（4 次 Accepted） | `APPLE_KEYCHAIN_PROFILE` 被 electron-builder 采纳（`MacTargetHelper.js:245-253,256-269`），`notarize: true` 在签名后对 `.app` 调 `@electron/notarize`（`macPackager.js:318`），`finalizeMacRelease` 再对 DMG `notarytool submit --wait` 要求 `Accepted` 并 staple（`macos-release.mjs:350-357`），`macos-release.mjs:113-154` 严格验链/时间戳/runtime/JIT entitlement/`lipo`/`syspolicy_check`/`spctl`。与上一批 4 次 Accepted 记录一致（`rebuild-20261225/05-verification.md:27-32`） |
| Mac x64 在本机 Rosetta + `intel/node_modules` 构建可行 | `inspectLocalRuntime` 强制 `process.arch` 与 `lipo` 匹配（`packaging-runtime.mjs:13-16,35-61`）；已确认 `intel/node-v24.18.0-darwin-x64/bin/node` 与 `lib/node_modules/npm/bin/npm-cli.js` 存在，Electron `dist`、sharp/libvips x64、`@tailwindcss/oxide-darwin-x64`、`lightningcss-darwin-x64`、`@next/swc-darwin-x64` 均在位；上一批同流程已构建并公证成功（`rebuild-20261225/04-implementation.md:17`）。`generate`（输出 `src/generated/prisma`）与 `generate:test`（输出 `tests/generated/adapter`）目录互不覆盖（`prisma/schema.prisma:3`、`tests/fixtures/adapter.prisma:3`） |
| `shakeink-app.json` 标记与主题对话框/radio 文案 | 标记名正确：`brand-names.ts:9`、`release-vm-smoke.mjs:120` 检查 `<SHAKEINK_TEST_ROOT>/shakeink-app.json` 非空，且 `:190` 断言 `bootstrap().dataRoot` realpath 等于该根。对话框 `getByRole('dialog',{name:'选择主题',exact:true})`、账号按钮 `/^账号菜单/`、radio `宣纸`/`玄墨` exact（`release-vm-smoke.mjs:164,166,197`）正确。默认主题为 `"paper"`（`desktop/core/settings.ts:59`），`themeToSelect('paper')` → `'ink'` 选 `玄墨`，与计划一致 |
| `chooseAvatar` 参数与返回字段 | `desktop/main/index.ts:918-933` 校验 `sessionId` 为 UUID、`acceptedDraftId` 可空；`avatar-assets.ts:171-185` 主进程内 `loadSharp()`，`.resize({width:512,height:512,fit:'inside',withoutEnlargement:true})` 使 40×60 输入保持 40×60，返回 `{draftId, previewDataUrl:'data:image/png;base64,...', width, height, bytes}`，与计划断言完全一致（703 也已实测通过，`703-package-slimming-verification.md:53`）。`sharp` 在主进程加载，主进程模块缓存/lsof/maps 检测对象正确 |
| `loadedNative` mac `lsof` 与 Linux `/proc/<pid>/maps` | macOS 用 `/usr/sbin/lsof -p` 已在 703 实测检出前后差异（`703-package-slimming-verification.md:53-55`）；Linux `dlopen` 的 `.node`/`libvips` 文件映射会出现在 `/proc/<pid>/maps`，`sharp-linux-x64.node` 命名与 `packaging-runtime.mjs:48` 一致。Windows 原生 x64 VM 上 64 位 PowerShell `Get-Process -Module` 可用，但必须加失败关闭（见 B7/M4） |
| SLIM-U14 编号未占用 | 全仓 grep `tests/` 只有 U01–U13（含 U09b 等变体），无 SLIM-U14 |

**执行前须由主代理用 shell 补做的只读确认**（本环境无法执行）：
- `git -C release/.analysis/worktree-head status --porcelain --untracked-files=all` 与 `git -C ... diff --stat`（该 worktree 已确认是指向 `.git/worktrees/worktree-head` 的注册 worktree，`release/.analysis/worktree-head/.git:1`；内含 `src/generated/prisma` 等文件，是否有未提交修改/未跟踪非忽略文件必须用 git 确认后才能 `--force` 移除）。
- `git worktree list --porcelain` 实际清单（Glob 在 `.claude/worktrees` 下只找到 5 个 `.git` 文件：`master-base`、`pr-12`、`worldline-ui-redesign`、`worldline-chronology`、`close-discard-button`，与计划反复写的「6 个 `.claude/worktrees/`」不一致）。
- `lsof` 磁盘句柄、`hdiutil info -plist` 挂载、`ps` QEMU 进程、`df -h`、`qemu-img info`/`check` 输出。宿主工具二进制已确认存在：`/opt/homebrew/bin/qemu-img`、`/opt/homebrew/bin/mformat`、`/opt/homebrew/bin/swtpm`，`.tools/accept-local-020/media/jammy-server-cloudimg-amd64.img` 存在。

---

## 2. 阻断项（B1–B10）

### B1. `release-guest-accept.mjs` 的 Linux 路径断言自相矛盾，按字面实现必败；HTTP 与按钮选择器口径也有歧义

**位置与证据**
- `02-plan.md:66`：「`executable` 路径与 `--executable` realpath 后一致（Linux 下 `image === executable` 且 `appDir` 为绝对路径并等于可执行文件所在目录）」。
- 真实源码 `release-vm-smoke.mjs:172-174` 中 `identity.executable = process.execPath`、`image = process.env.APPIMAGE`、`appDir = process.env.APPDIR`；`:24-34` `checkRuntime` 的逻辑是：
  - Linux：`actual.image === expected.executable`（`APPIMAGE` 等于传入 AppImage 路径）、`path.dirname(actual.executable) === actual.appDir`（`dirname(process.execPath)` 等于 `APPDIR` 挂载目录）；
  - 非 Linux：`path.relative(actual.executable, expected.executable) === ''`；
  - 全平台：`actual.appPath === path.join(path.dirname(actual.executable), darwin ? '../Resources/app' : 'resources/app')`。
- 在 Linux AppImage 下，`process.execPath` 是 FUSE 挂载目录内的二进制（`/tmp/.mount_XXXX/<bin>`），`APPIMAGE` 是 `.AppImage` 文件路径，`APPDIR` 是 `/tmp/.mount_XXXX`。计划中括号内两个等式无论把 `executable` 解释成 `process.execPath` 还是 `--executable`，总有一个等式不成立。
- `02-plan.md:63` 同时写「非 localhost 的 `http(s)` 请求」和「`release-vm-smoke.mjs` 用 `/^https?:/i` 过滤，沿用之」：`release-vm-smoke.mjs:159` 统计**所有** `http(s)` 请求（不排除 localhost），实际验收 `httpRequests === 0`。
- `02-plan.md:64` 只写「账号按钮 attached」：`release-vm-smoke.mjs:166` 用的是 `page.getByRole('button',{name:/^账号菜单/,includeHidden:true}).first()`，若用精确字符串或不用 `.first()` 可能 strict-mode 多匹配失败。

**修改建议**
1. 将 §3.3 第 3 步 `checkRuntime` 明确为照抄 `release-vm-smoke.mjs:19-35`，并规定：`launchPath = await realpath(--executable)`，`spawn`、`_electron.launch({executablePath: launchPath})` 与 `checkRuntime` 全部使用同一个 `launchPath`（照抄 `release-vm-smoke.mjs:221` 的做法，避免 `/tmp` 等符号链接导致 `APPIMAGE` 字符串不等）。给出下表写入计划：

| 检查项 | 公式 |
|---|---|
| 公共 | `identity.platform/arch/version/packaged/visible/sandbox/sandboxDisabled/servers` 断言与 `release-vm-smoke.mjs:20-23` 完全一致 |
| macOS / Windows `executable` | `path.relative(identity.executable, launchPath) === ''`（Windows 用 `path.win32`） |
| Linux `image` 与 `appDir` | `identity.image === launchPath`；`path.isAbsolute(identity.appDir)`；`path.dirname(identity.executable) === identity.appDir` |
| `appPath` | `path.relative(identity.appPath, path.join(path.dirname(identity.executable), platform==='darwin' ? '../Resources/app' : 'resources/app')) === ''` |

2. `httpRequests` 判定明确写为 `if (/^https?:/i.test(request.url())) httpRequests++`，断言总和 `pageErrors + crashes + httpRequests === 0`（事件统一用 `context.on('weberror')` + `page.on('crash')`，不要同时挂 `weberror` 和 `pageerror` 重复计数）。账号按钮 selector 照抄 `release-vm-smoke.mjs:166`。
3. 在 `app.evaluate` 里同时返回 `pid: process.pid`，断言 `identity.pid === child.pid`，确认 OS 级 `/proc/<pid>`、`lsof`、`Get-Process -Id` 查的就是 Electron 主进程。

### B2. `--installer` 与 `--executable` 的哈希断言需按平台分开写进 §3.3，Linux 同异路径两种情形都要自洽

**位置与证据**
- `02-plan.md:58`（§3.3）只规定对 `--installer` 算 SHA-256 比对 `--expected-sha256`，未写 Linux 复制件一致性断言；Linux 哈希相等断言只出现在 §5.2 散文 `02-plan.md:148`。
- 各平台 `--installer` 与 `--executable` 关系不同：
  - Windows：`--installer` 是 NSIS 安装包，`--executable` 是安装后的 `玄印写作.exe`（`02-plan.md:147`），**两者哈希、字节数完全不同**，绝不可断言相等。
  - macOS：`--installer` 是 DMG，`--executable` 是复制出的 `.app` 内 Mach-O 二进制，**两者哈希不同**。
  - Linux GitHub `verify`：`--installer` 为 candidate 原件，`--executable` 为 `$RUNNER_TEMP` 下复制运行的 AppImage（路径不同、字节相同，`02-plan.md:148`）。
  - Linux 本地 VM：`--installer` 与 `--executable` 同一路径（`02-plan.md:161`）。

**修改建议**
在 §3.3 第 1 步写成明确规则：
- 始终流式计算 `installerSha256 = sha256(--installer)` 并断言 `=== --expected-sha256`，`report.installerSha256` 记录该值。
- 始终断言 `--executable` 为普通文件且非符号链接（`lstat`）。
- **仅 Linux**：额外计算 `executableSha256 = sha256(--executable)` 并断言 `=== installerSha256`（同路径或复制路径均成立）；`image`（`APPIMAGE`）比对用 `launchPath = await realpath(--executable)`（按 B1 表），绝不用 `dirname(--executable)` 去比对 `APPDIR`。
- Windows 另加断言：安装目录是安装前不存在的新目录（§5.2 `Start-Process` 前已检查，保留），安装后 `玄印写作.exe` 存在且其所在 `resources/app/package.json` 的 `version === '0.2.0'`。同时把 `--installer` 参数在脚本内改名为局部变量 `installerPath`、`--executable` 映射为 `launchPath`，代码里禁止混用。

### B3. GitHub Actions 的 `verify` 与 `package` 编排有多处确定性失败：matrix 输出互相覆盖、`verify` 未传 `BUILD_COMMIT`、sparse cone 模式、缺 `setup-node`

**位置与证据**
- `release-vm-artifact.mjs:22,100`：`sourceCommit = process.env.BUILD_COMMIT ?? process.env.GITHUB_SHA`，`verify` 模式要求 `artifact.json` 与该值完全 `deepEqual`；`:24` 要求 `EXPECTED_SHA256` 匹配 64 hex。
- `02-plan.md:138` 在 `collect` 时显式传 `BUILD_COMMIT=S`，因此 `artifact.json.sourceCommit = S`；但 `02-plan.md:144,147,148` 的 `verify` 只提核对 `EXPECTED_SHA256`，未设 `BUILD_COMMIT` → 默认取 `GITHUB_SHA`（推送 `C` 时为 `C`）≠ `S`，`verify` 必然报 `Artifact provenance mismatch`。
- `02-plan.md:133-138` 把 `win-x64` 与 `linux-x64` 放进同一个 `package` matrix job，§5.2 又在 `verify` 用 `needs.package.outputs.sha256` 类方式取哈希：GitHub Actions 中 matrix 各 leg 共享同一组 job-level `outputs`（同名 key 后写覆盖先写），`needs.package.outputs.sha256` 只剩一个值，两个 `verify` 必有一个哈希不匹配（`release-vm-artifact.mjs:82` 失败）。
- `02-plan.md:144` 写 checkout `S` 仅取 `/package.json`、`/package-lock.json`、`/scripts/release-guest-accept.mjs`，未写 `sparse-checkout-cone-mode: false`；`actions/checkout` 默认 cone 模式只接受目录 pattern，文件级 pattern 会报错或被改写。上一批 `.github/workflows/release-020-target.yml:29,100-107` 显式设了 `sparse-checkout-cone-mode: false`。
- `02-plan.md:143-145` 的 `verify` 流程没有列 `actions/setup-node` `24.18.0` 步骤，但 §3.1（`02-plan.md:39`）声明脚本是 Node 24 脚本，`release-vm-artifact.mjs:96` 还断言 `process.arch`；runner 默认 PATH 的 `node` 可能是 Node 20。
- `release-vm-artifact.mjs:97` 严格断言 `candidate/` 只有 `[name, 'artifact.json']`。若 `verify` 把含 `part-*`、`SHA256SUMS.txt` 的 orphan 输出分支内容直接放进 `candidate/`，`verify` 必败。若 `verify` 还运行 `release-vm-artifact.mjs`，sparse 必须包含 `/scripts/release-vm-artifact.mjs`（line 144 公共 sparse 清单漏了它，line 148 Linux 段也未补）。

**修改建议**
1. 将 `package` 拆成两个非 matrix job：`package-win`（`windows-2022`）与 `package-linux`（`ubuntu-22.04`），各自声明 `outputs: { sha256: ${{ steps.collect.outputs.sha256 }} }`。四个 `verify` job 统一 `needs: [preflight, package-win, package-linux, mac-inputs-ready]`（mac verify 也用 `needs` 等待，保证「四包齐备后才开始验收启动」；`if` 条件如需覆盖 `needs` 跳过情况另行明确写出）。
2. `verify` job 顶部 `env` 统一设 `BUILD_COMMIT: <构建提交 SHA>` 与 `EXPECTED_SHA256`（Win 取 `${{ needs['package-win'].outputs.sha256 }}`，Linux 取 `${{ needs['package-linux'].outputs.sha256 }}`，Mac 取 `${{ needs.mac-inputs-ready.outputs.* }}`），`--source-commit` 传同一个值。`verify` 内先跑 `actions/setup-node`（`24.18.0`）再跑 `release-vm-artifact.mjs verify`。
3. `verify` 内获取 `candidate/` 的首选方式是同 run 的 `actions/download-artifact`（固定 SHA `d3f86a...`，`name: package-<target>`，`path: candidate`）——同 run 下载用 `GITHUB_TOKEN` 即可，不依赖本地不可用的 artifact 下载 API，且解出恰好 2 个文件。若改用 orphan 分支，必须把分片重组到**另一个全新空目录** `candidate/`，只写入安装包本体与 `artifact.json`（从分支里另取的 `artifact.json` 先校验 sha256 一致），不得把 `part-*`/`SHA256SUMS.txt` 留在 `candidate/`。sparse checkout 参数显式加 `sparse-checkout-cone-mode: false`；若跑 `release-vm-artifact.mjs` 则在 sparse 中加入 `/scripts/release-vm-artifact.mjs`。
4. 合成 PDF 的 `pdf-evidence/` 与 afterPack 产出的 `package-static-win32-x64.json` / `package-static-linux-x64.json` 不得放进 `candidate/`，应放进 `evidence-build/` 并推入输出/证据分支供本地核查（本地无 artifact 下载权限，见 B6）。

### B4. `S`/`B`/`C` 提交拓扑前后矛盾、可达性与非快进前提不清，且重试方案会重打包改变安装包哈希

**位置与证据**
- `02-plan.md:188` 写「`C` 父提交为 `B`（`B` 父提交为 `S`）」；紧接 `:189` 又改为「`B` 以远端 `f56231e` 为父提交」，再给出 `-p f56231e -p S` 双父和推 `S` 到 `release-020-src-<batch>` 两个备选。三个互斥方案并列，未形成唯一规范。
- Git 可达性事实：若 `B` 唯一父提交是 `f56231e` 且 `B`/`C` 都不是 `S` 的后代、也没有远端 ref 指向 `S`，则 `git push C` **不会发送 `S` commit 对象**（`git push` 只发送从推送 ref 可达而对方没有的对象），服务端 `actions/checkout ref: S` 将找不到 commit。计划 `:189` 末尾自己提出的「推 `S` 到 `release-020-src-<batch>`」能解决可达性，但与 `:188` 的「`B` 父提交为 `S`」仍是两套话。
- `git diff --name-only S B` 的断言：若 `B` 父提交是 `f56231e` 而 `B` 树直接复制 `S` 树+新 workflow，由于 `S` 树中没有 `.vm-input/`（`.vm-input` 在 `build/0.2.0-vm` 分支上，本地 `9a3ffe0` 根目录没有），`B` 树相对 `S` 树实际只有 workflow 差异，逻辑上成立——但前提是 `B` 树确实基于 `S` 树构造，且执行 `commit-tree` 的对象库中必须存在 `f56231e` 的全部父链/树对象。
- `02-plan.md:130` 要求 job `if` 守卫检查提交消息含 `[slim-rel-<batch>]`。GitHub `push` 事件的 `github.event.head_commit.message` 是被推分支**顶端提交 `C`** 的消息；`:188-189` 没有规定 `C` 的提交消息必须包含该标记，漏写会导致所有 job 被 `if` 静默跳过（workflow 无有效运行）。
- `02-plan.md:214` 风险预案：mac 排队超时后「补充推送（只改 `release-020.yml` 的目标 VM，如 `macos-27` arm64）单独补验」。按 `:130` 的 `if` 守卫，只要补充推送消息仍含 `[slim-rel-<batch>]`，**`package` job 会重新构建 Win/Linux**。NSIS/mksquashfs 默认不是逐字节可复现构建，重出的 Win/Linux 哈希会改变，从而违反「同一批四个最终包哈希」门禁与 `ready.json` 绑定。
- `release-020-target.yml:155-167` 的 Intel 判定用了 `sysctl -in`（`-i` 忽略未知 oid，使无 `proc_translated` 键时退出码仍为 0），上一批 `05-verification.md:56` 记录 Intel 上该字段不存在；改写时必须原样保留该判定块，不得简化成不带 `-i` 的 `sysctl -n`。

**修改建议（选定唯一线性方案，最简洁且与上一批 `946c506` 先例一致）**
1. 本地先冻结 `S`（父 `9a3ffe05c915190204f893b2a4a7206a97df4eac`，仅作本地来源锚点，不推 `S` 分支也可）。
2. 在 `W` 下用独立 `git clone --branch build/0.2.0-vm --depth=1 git@github.com:mySingleLive/shakeink-desktop.git W/branch-work`（或在主仓对象库用临时 `GIT_INDEX_FILE` 操作，不碰主仓 index/工作区）确认远端当前 tip（记为 `R0`，计划假设为 `f56231e`，推前必须 `git ls-remote` 实测）。构造 `B`：
   - `B` 单父 = `R0`；
   - `B` 树 = `S` 树（`git ls-tree` 确认无 `.vm-input/`）+ 替换后的 `.github/workflows/release-020.yml`（以及若保留/替换的 `release-020-target.yml` 与新增重试 workflow）；
   - 断言 `git diff --name-only S B` 严格 ⊆ 允许的 workflow 文件集合（证明 `B` 中产品/测试/脚本与 `S` 逐字节一致）。
3. 构造 `C`：
   - `C` 单父 = `B`；
   - `C` 树 = `B` 树 + `.vm-input/mac-arm64/{part-*,SHA256SUMS.txt}` + `.vm-input/mac-x64/{part-*,SHA256SUMS.txt}`；**Mac 期望哈希不硬编码进 workflow env**，改由 `mac-inputs-ready` 重算分片哈希并与 `.vm-input/*/SHA256SUMS.txt` 及 job 输出核对，本地推 `C` 前已核对 `SHA256SUMS.txt` 内哈希 == `ready.json`/`release/0.2.0/` 实测哈希。这样 `git diff --name-only B C` **严格只含 `.vm-input/`**，白名单断言最干净。
   - `C` 的 commit message 必须含 `[slim-rel-<batch>]`。
4. 所有 checkout 用 `ref: B`（或默认 `github.sha`=`C`；两者代码树与 `S` 完全一致，已由 diff 白名单证明），`mac-inputs-ready` 读 `.vm-input` 时可 checkout `C`。`BUILD_COMMIT` 在 `package` 的 `collect`、`verify` 的 `verify` 以及 `release-guest-accept.mjs --source-commit` **统一传 `B`**（`B` 是远端 `build/0.2.0-vm` 上 `C` 的父提交，真实可达，无需额外源码分支；`artifact.json.sourceCommit`、`guest-accept.json.sourceCommit` 本地都与 `B` 核对，同时证明 `git diff S B` 只有 workflow）。如主代理仍偏好 `BUILD_COMMIT=S`，则必须先把 `S` 推到远端 `refs/heads/release-020-src-<batch>` 并 `git ls-remote` 验证返回 SHA == `S` 后再推 `C`，但 `B` 仍建议单父 `R0` 保持线性。
5. 推送前脚本断言：`git merge-base --is-ancestor <R0> C` 退出码 0、`git ls-remote origin refs/heads/build/0.2.0-vm` 仍等于 `R0`、diff 白名单通过；然后非 force `git push`（不带 `--force`/`+` refspec）。
6. **补验/重试必须走独立 workflow 文件**（如 `.github/workflows/release-020-retry.yml`，在 `B` 树中一并放入，触发 `if` 匹配另一标记如 `[slim-rel-retry-<batch>]`），该 workflow **不含任何 `package` 构建 job**：Mac 用 `C`/`build/0.2.0-vm` 分支上的 `.vm-input` 重组，Win/Linux 从 `release-020-out-<batch>-<target>` orphan 分支拉分片重组（或 `download-artifact` 带 `run-id`+`github.token` 拉首轮产物，上一批 `release-020-target.yml:54-59` 已验证此写法），固定核对首轮 `ready.json` 的四个 SHA-256 后只运行指定补验 target 的 `verify`。首轮 `verify` 因产品/脚本缺陷失败时同样保留首轮记录，不得把补验算进首轮通过。

### B5. 阶段 2 全量回归环境与打包测试顺序不可执行：缺 gitignored 构建输入会制造大面积假失败，且会在主仓写脏已跟踪文件

**位置与证据**
- `.gitignore:1-27`：`node_modules/`、`.next/`、`out/`、`dist/`、`src/generated/`、`tests/generated/`、`runtime-licenses/`、`prisma/empty-database.json`、`prisma/empty-database.tar.gz` 全部 ignored → `S` 树（`git add -A` 遵守 ignore）里**全都没有**；阶段 0（`02-plan.md:29`）又删除了主仓 `.next`、`dist`、`out` 并明确「主仓不必重建」。
- 依赖这些文件的测试：
  - 多个单测按 `process.cwd()` 相对路径读 `prisma/empty-database.json`（如 `tests/unit/novel-import-volume-audit.test.ts:59`、`novel-import-pdf-source-text.test.ts:152`）和 `prisma/migrations`；`prisma generate` 输出 `src/generated/prisma` 被 ignore，不跑 `generate` 直接 `tsc`/`npm test` 会大量缺模块/缺文件。
  - `tests/electron/diagram-selection-ai-e2e.test.ts:21,93` 等检查 `dist/service/index.cjs`、`dist/main/index.cjs`、`out/index.html` 存在。
  - `tests/packaging/packaging-113-review.test.ts:23-24` 从 `project` 复制 `out`、`prisma/empty-database.json`、`prisma/empty-database.tar.gz`、`runtime-licenses`——在没构建过的 `S` 导出树或被清空 `out` 的主仓直接 ENOENT。
- 会写主仓已跟踪文件/构建输入的链路：
  - `scripts/build-desktop.mjs:1` 引入 `generate-routes.mjs`，后者 `scripts/generate-routes.mjs:2` 读 `docs/migration-map.json` 并在 `:19` **覆写已跟踪文件 `desktop/service/routes.generated.ts`**；`build-desktop.mjs:8` 调 `generateDatabaseSeed` 写 `prisma/empty-database.{json,tar.gz}`（`database-seed.mjs:31-32`）；`preparePackageResources` 重写 `build/icon.{png,icns,ico}` 和 `runtime-licenses/`（`prepare-package-resources.mjs:21-73`）；`tsconfig.json:27` `incremental: true` 会写 tsbuildinfo。
  - 因此「在冻结后的 `S` 导出树**或工作区**运行」（`02-plan.md:94`）若选工作区，既会因 `dist`/`out` 已删而假失败，又会改写主仓文件。
- 顺序矛盾：`02-plan.md:97`（阶段 2、构建前）要求把 `SHAKEINK_TEST_PACKAGE_APP`「指向本轮签名装订后的隔离副本 app」，但签名装订包在 §5.1（阶段 3）才产出。

**修改建议**
1. 明确禁止在主仓工作区运行 `generate`/`build`/`preparePackageResources`/`npm test`/`test:package`。在 `W` 下建立两个独立测试树：
   - `W/test-new`：`git archive S | tar -x` 后 `cp -Rc node_modules`（先核对 `git diff HEAD S -- package-lock.json` 为空；非空则改为 `npm ci`）。
   - `W/test-base`：同样从干净 `HEAD 9a3ffe0` 导出并准备同样的依赖与构建。
   - 在两树各自 `cd` 进去后依次执行（Node 24.18.0、`umask 022`）：`npm run generate`、`npm run generate:test`、`npm run build:ui`、`npm run build:desktop`，再执行一次 `node -e` 调 `preparePackageResources`（提供 `runtime-licenses`）。只有此时两树的 `dist`/`out`/`prisma`/`src/generated` 齐全。
   - 在 `W/test-new` 跑首轮全量（typecheck:foundation、typecheck、SLIM 定向、`npm test`、浏览器、`npm run test:electron`）；基线差集用**同一台机器、同样准备好的 `W/test-base`** 跑相同命令得到的失败名称集合（见 B10 的三层基线规则），不拿历史其他代码快照的 TAP 当唯一基线。`W` 下跑测试不会污染主仓 `git status` 或交付包。
2. 把依赖已签名 `.app` 的打包测试（`package-archive`、`packaged-resources`、`packaged-worker`、`macos-trust`、NI-PDF15）移到**本机 arm64 签名包构建完成之后、VM 验收之前**（例如新增「阶段 3.5 最终包用例门禁」，在 `W/mac-arm64` 树内运行），未全过（除披露的 `macos-trust` 固定损坏样本 ENOENT 外）则不推 `C`、不启动 VM 验收。阶段 2 内只跑不依赖本轮签名 `.app` 的套件，并在计划中删去阶段 2 使用「本轮签名装订后 app」的表述。

### B6. 打包/验包测试与 PDF 探针缺少必配 env、错误的 `project`/arch 口径，及手工附 `package-origin.json` 的证据风险

**位置与证据（6 个具体硬错误）**
1. **`package-archive.test.ts` 必传 `SHAKEINK_TEST_PACKAGE_ZIP`**：`tests/packaging/package-archive.test.ts:18` 读 `SHAKEINK_TEST_PACKAGE_ZIP`（默认 `project/release/ShakeInk-0.2.0-mac-arm64.zip`），`:25-38` 要求 ZIP 文件表与 `app` 完全一致且 CRC 通过。`02-plan.md:97` 只设 `SHAKEINK_TEST_PACKAGE_APP`，且 `--dmg` 不产 ZIP → 默认路径 ENOENT（上一轮 49/51 或 50/50 之外的**新增非基线失败**）。
2. **`verifyProjectResources` 强绑定产生该包的 `project` 输入目录**：`inspect-packaged-app.mjs:55-64` 把包内 `dist/*`、`out/*`、`prisma/empty-database.*`、`runtime-licenses/*` 等与 `readFile(join(project, path))` 逐一比哈希。因此：
   - `02-plan.md:16` 在主仓跑 `npm run package:verify:mac -- release/0.2.0/apple/mac-...` 必败：主仓 `dist`/`out` 已被阶段 0 删除（而且另一次 `next build` 的 `out/_next/static/<buildId>` 也不同）；
   - `tests/packaging/packaged-resources.test.ts:16`（`inspectPackagedApp(project, app)`）与 `package-archive.test.ts:24` 也必须在**产出该包的 `W/mac-arm64` 树**内跑（`project` 才有对应输入）；`packaged-worker.test.ts:11,17` 用 `process.execPath` 跑 `resolve('tests/fixtures/packaged-worker-phase.ts')`，要求 `cwd` 为含该测试与 `tsx` 的树。
3. **架构口径**：
   - `inspect-packaged-app.mjs:144,147` 用 `process.arch` 校验 `lipo` 并返回 `arch` → x64 的 `verified` 目录/`apple/mac-x64` 目录复验（`verify-macos-release.mjs`/`verifyReleaseDirectory`）必须用 `arch -x86_64 <x64 node>` 跑；arm64 测试用 arm64 Node（`packaged-resources.test.ts:18` 硬断言 `result.arch === 'arm64'`）。
   - `novel-import-pdf-package-probe.cjs:15` 在**当前 `process.execPath` 进程内** `createRequire(appRoot)('@napi-rs/canvas')` 加载原生 `.node` → 对 **x64 DMG 解出的 app** 跑该探针必须用 `arch -x86_64` x64 Node（`02-plan.md:123` 写普通 `node`，若 PATH 是 arm64 Node 会直接 `ERR_DLOPEN_FAILED` wrong architecture）。`verifyPackagedDependencies` 同理（`inspect-packaged-app.mjs:172` 用 `process.execPath`）。
   - `verify-image-paths-packaged.mjs` 在驱动侧 `:132` 自己 `import('sharp')` 生成 PNG、`:6` import `@playwright/test`、`:133` 跑 `scripts/seed-electron-fixture.ts` → 最稳做法是从 `W/mac-<arch>/scripts/verify-image-paths-packaged.mjs` 运行（该树 `node_modules` 齐全，驱动 `sharp` 与目标 app 分属不同进程，x64 app 也可由 arm64 驱动启动经 Rosetta 运行），并在计划里写明这一点（替换 `02-plan.md:124` 未定的自问自答括号）。
4. **`package-origin.json` 不得手工附造**：`novel-import-pdf-package.test.ts:31-33` 断言 `origin.isolatedAppRoot === appRoot` 且 `origin.admission` 严格等于 `{missingCapability:true,unexpectedMetadata:true,builderTransformation:true,usedCapability:true}`。这 4 个布尔值是 `verify-novel-import-pdf-package.mjs:24-38` 在 afterPack 里真实跑完 4 项 capability 准入反例后才写出的证据。`02-plan.md:121` 建议对 DMG 副本「附 `package-origin.json`」会导致伪造准入验证证据（违反 `AGENTS.md` 证据约束）。
5. **178 页探针环境/文件名硬约束**（`tests/fixtures/novel-import-pdf-package-probe.cjs`）：
   - `:14`：`assert.equal(await realpath(appRoot), appRoot)`（`appRoot` 参数必须已 realpath，macOS `/var/folders` 路径要先 `realpath` mkdtemp 父目录）、`process.env.NODE_PATH === undefined`（设成 `''` 也失败，必须 `delete env.NODE_PATH`）、`process.env.DISABLE_SYSTEM_FONTS_LOAD === '1'`（`02-plan.md:123` 未写该 env）。
   - `:32,55`：输入文件名硬编码为 **`L01.pdf`**、`sentinel.pdf`、`resource-manifest.json`；`02-plan.md:123` 只说生成 `sentinel.pdf` 和清单，没写把私有原件复制为 `input/L01.pdf`，会 ENOENT。
6. **§3.4 合成 PDF 脚本规格细节错误/不全**（`02-plan.md:83-87`）：
   - `unexpectedPdfjsFiles(readdir(pdfjsRoot), profile)` 传顶层名是错的：`unexpectedPdfjsFiles`（`packaging-slimming.mjs:103-106`）期望**递归相对路径**（权威调用 `inspect-packaged-app.mjs:32-43,80` 用递归 `relativeFiles`，`runtime-dependencies.mjs:244-260` 也是递归路径）。传顶层 `readdir` 会把 `cmaps`、`standard_fonts` 等目录名判为未封存文件，`unexpected` 非空必失败。`relativeFiles` 未导出，脚本需自带递归遍历并单测。
   - 字段路径：`inspect` 结果在 `result.value.pdfInspection.pageCount` / `.scanState`（`novel-import-pdf-package-probe.cjs:48-49`），不是 `result.pageCount`；preview PNG 在 `result.value.png`（`Uint8Array`），宽高 `result.value.width/height`（`:58-59`）；worker `postMessage` 信封是 `{task:{type:'inspect',sourceTextPolicy:'current'} | {type:'preview',page}, bytes, appRoot, diagnosticSeal}` 且 `diagnosticSeal` 是 `SharedArrayBuffer(4)`（`:34-41`），stderr/stdout 为 0 靠 `SharedArrayBuffer` 与 stream `data` 双重检查。直接照抄该 probe 的 `run()` 骨架最稳。
   - 字体哈希对象：`fontGzipHash`/`fontHash`/LICENSE 校验针对的是 **`out/fonts/noto-sans-sc/NotoSansSC-Regular.ttf.gz`**（gz 字节与 gunzip 后字节）与 `out/fonts/noto-sans-sc/LICENSE`（固定哈希 `6a73f954...`）及 `README.md`（`probe.cjs:23-26`），不是 `pdfjs-dist` 根目录文件；`02-plan.md:84` 把这几项连在 pdfjs `files` 后表述含糊。
   - 临时副本位置：`mkdtemp` 必须落在 `$TMPDIR`/`RUNNER_TEMP`（先 `realpath`），**不得**建在 `release/.staging` 下或 `candidate/` 内——否则干扰 `release-vm-artifact.mjs:39-40` 的「唯一 `local-x64-*`」与 `:97` 的「`candidate/` 恰好 2 文件」检查。
   - 私有页 PNG 清理：`probe.cjs:64` 会把 `L01-page89.png`、`L01-page178.png` 等私有小说页面渲染图写进 evidence 目录。除计划已要求删 `L01.pdf` 临时副本外，还必须**删除这些渲染页 PNG**（只保留不含正文的 `result.json` 哈希/计数与 `passed` 结果），在 `W` 清理前完成。

**修改建议（落地写法）**
- 所有 Mac 侧 `verifyReleaseDirectory`/`verify-macos-release.mjs` 用绝对路径调用产出树的脚本：
  - arm64：`node W/mac-arm64/scripts/verify-macos-release.mjs <目录绝对路径> --team-id 738DY63GV2`（Node 24 arm64）。
  - x64：`arch -x86_64 <x64 node> W/mac-x64/scripts/verify-macos-release.mjs <目录绝对路径> --team-id 738DY63GV2`。
  - 这同样适用于复制到 `release/0.2.0/apple/mac-<arch>` 后的复验（脚本按 `import.meta.url` 推 `project`，所以 `project` 仍是 `W/mac-<arch>`，输入哈希与 `process.arch` 都对）。删去主仓 `npm run package:verify:mac` 写法。
- 在 `W/mac-arm64`（含完整 `node_modules` 与构建输入）内对 DMG 解出的 arm64 `玄印写作.app` 运行打包测试：
  - 先对该 `.app` 执行 `ditto -c -k --keepParent --norsrc --noextattr --noqtn --noacl <app路径> <临时目录>.zip`（与 703 验证一致的 flags，`703-package-slimming-verification.md:22`，不产生 `__MACOSX`/`._*` 多余条目）；
  - 设 `SHAKEINK_TEST_PACKAGE_APP=<该 .app 绝对路径>`、`SHAKEINK_TEST_PACKAGE_ZIP=<该 zip 绝对路径>`，跑 `npm run test:package`（`package.json:23` 自带并发 1/超时 100s，覆盖全部 6 个 `tests/packaging/*.test.ts` + `packaging-config`/`macos-release`/`macos-adhoc`），或分别明确列出；在计划中写清预期分母（含 `macos-trust` 时 2 项固定样本 ENOENT 保留原始失败，不含时按 703 的 50 项口径说明），不与历史分母混写。
  - NI-PDF15 只走真实 harness：在 `W/mac-arm64` 内执行 `node scripts/verify-novel-import-pdf-package.mjs`（解析其 stdout 最后一行的 `appRoot`），把该 `appRoot` 赋给 `SHAKEINK_PDF_PACKAGE_ROOT` 跑 `novel-import-pdf-package.test.ts`（harness 输出在 `$TMPDIR`、满足 `:30` 非项目路径断言，且真实生成 `package-origin.json`）。注意 harness 自己用 `mkdtemp` 新建 `novel-pdf-*` staging（`verify-novel-import-pdf-package.mjs:17-18`），放在构建后阶段跑不会干扰 `package-desktop` 已完成的签名构建；若 CI `package` job 内跑合成 PDF 探针，则用 `tmpdir` 副本而非再跑一次 builder。
  - 合成 PDF 脚本 `--app-root` 参数对 CI `win-unpacked`/`linux-unpacked` staging 内的 `resources/app` 只读拷贝后测试，原 staging 不动。

### B7. 本地 Win11 的 FAT 制作、驱动器号、`send-key`、QEMU 参数与模块枚举存在阻断/假通过问题；GitHub `GITHUB_TOKEN` 与孤儿分支命令也不完整

为便于逐条执行，拆为 **B7（本地 Win11）** 与 **B8（GitHub token/证据/孤儿分支与脚本 main guard/`S` 内容审计）** 两节陈述；后续编号顺延为 B9（内存与体积门禁）、B10（门禁 E 与全量基线）。

#### B7-A 本地 Win11 具体阻断点与修改建议

1. **`mformat` 缺 `-i` 与 `::` 目标参数**：`02-plan.md:167` 写 `mformat -C -F -T <扇区数>`。本仓已验证可用的写法是 `mformat -i setup.tmp -C -T 23068672 -F -v WIN11_PRO ::`（`.tools/accept-local-020/windows/make-media.sh:23`）。不带 `-i` 时 mtools 使用默认软驱 `A:`，在 macOS 上会失败或写错位置。改为：
   - `mformat -i "$W/local-vm-win/verify.fat" -C -F -T 1048576 -v VERIFY ::`
   - 写入用 `mcopy -o -i "$FAT" <src> ::/<name>`（`-o` 允许覆盖以便重跑），写后用 `mdir -i "$FAT" ::/` 核对根目录文件齐全。
2. **盘符写死 `D:` 与 `.ps1` 执行策略、BOM 编码**：
   - 盘符不保证是 `D:`（本仓 `unattended.py:54` 当年就是遍历 `D..Z` 找 `%D:\Review020.cmd`）。Run 框命令改为遍历盘符：
     `cmd /c for %d in (D E F G H I J K L) do if exist %d:\v.cmd call %d:\v.cmd`
   - `v.cmd` 内**一律用 `%~d0`/`%~dp0`** 定位 FAT 盘，不写 `D:\out`；先 `mkdir "%~dp0out"`。心跳写 `%~dp0out\started.txt`。
   - `v.cmd` 调 PowerShell 必须显式绕过默认 `Restricted` 执行策略（否则未签名 `.ps1` 直接被拒）：
     `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0probe.ps1"`。
   - Windows PowerShell 5.1 的 `Set-Content -Encoding UTF8` 会写 **BOM**（`02-plan.md:179` 要求 UTF-8 无 BOM，BOM 会让 Node `JSON.parse` 报错）。统一用 `[System.IO.File]::WriteAllText($path, $json, [System.Text.UTF8Encoding]::new($false))`。
   - 结束时先写 `win-local-summary.json` 及其中各文件 SHA-256，最后写 `_DONE` 哨兵文件，再 `shutdown /s /t 5`。
3. **QEMU 命令不得用省略号重排参数，必须从 `start.sh:18` 原样派生**（`start.sh` 当前指向的自定义二进制 `./ShakeInk Win11.app/Contents/MacOS/qemu-system-aarch64` 已确认存在且为非空二进制，`Info.plist` 指向它；`AAVMF_CODE.ms.fd` 也已用 `Read` 确认存在、大小 67,108,864 字节，Glob 未列出只是遍历遗漏）：
   - `02-plan.md:168` 的参数清单漏了 `-L /opt/homebrew/share/qemu`、`-device usb-kbd`、`-device usb-tablet`、完整 `swtpm` 启动和 `-chardev/-tpmdev/-device tpm-tis-device` 细节，还把 `vars-ms.fd` 写成了 `vars.fd`。
   - **`-device usb-kbd` 不可省**：`virt` 机器无传统 PS/2 键盘，QMP `send-key` 需要 USB 键盘设备才能注入按键；必须连同 `-device qemu-xhci -device usb-tablet` 一起保留。
   - **`ppi=off` 不可省**：`vm.log:2` 曾报 `tpm-tis-device ... HV_BAD_ARGUMENT`，`start.sh` 用 `-device tpm-tis-device,tpmdev=tpm0,ppi=off` 后正常启动。计划参数里 `tpm-tis-device` 未写明 `ppi=off`。
   - TPM 副本：复制 `.tools/.../windows/tpm/` 到 `W/local-vm-win/tpm/`（删掉副本里的陈旧锁文件 `tpm/.lock`——该文件已确认存在），单独启动 `swtpm socket --tpm2 --tpmstate dir=W/local-vm-win/tpm --ctrl type=unixio,path=W/local-vm-win/tpm.sock,mode=0600,terminate --daemon --pid file=W/local-vm-win/tpm.pid --log file=W/local-vm-win/tpm.log`，QEMU 用 `W` 下的 `tpm.sock`，退出 QEMU 后确认该 `swtpm` 也已退出（`start.sh:17` 的 `swtpm` 使用相对路径，直接复用 `start.sh` 会污染原 VM 的 `tpm/`、`tpm.pid`）。
   - pflash：unit=0 用 `firmware/stable/usr/share/AAVMF/AAVMF_CODE.ms.fd,readonly=on`；unit=1 把 **`vars-ms.fd`**（`start.sh:18` 实际用的文件，`vars.fd` 是另一个文件）复制到 `W/local-vm-win/vars-ms.fd` 后使用。
   - 磁盘：overlay 用 `/opt/homebrew/bin/qemu-img create -f qcow2 -F qcow2 -b <绝对路径 disk.qcow2> <绝对路径 overlay.qcow2>`；`-drive if=none,id=nvmedisk,format=qcow2,file=<overlay>` + `-device nvme,serial=ShakeInk020,drive=nvmedisk,bootindex=1`；verify 盘 `-drive if=none,id=verifydisk,format=raw,file=<verify.fat>` + `-device usb-storage,removable=on,drive=verifydisk`（**不给 verify 盘 `bootindex`**，保持 NVMe 第一启动）。显式 `export PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`，`-qmp unix:<绝对路径>/qmp.sock,server=on,wait=off`、`-pidfile <绝对路径>/qemu.pid`、`-display cocoa,zoom-to-fit=on`、`-nic none`，不加 `-no-shutdown`。启动后跑 `qemu-img info overlay.qcow2` 核对 backing 指向且原 `disk.qcow2` mtime/大小未变。
4. **`send-key` 键码、输入法与自动登录耗尽风险**：
   - 键名映射需补全并单测：空格是 **`spc`**（不是 `space`）、`.` 是 `dot`、`-` 是 `minus`、`/` 是 `slash`、`\` 是 `backslash`、`:` 是**一次** `send-key` 的 `keys:[{type:'qcode',data:'shift'},{type:'qcode',data:'semicolon'}]`（组合键放一个 keys 数组），普通字符逐键发送（间隔 30–50ms）。
   - 该 Win11 区域为 `zh-CN`（`unattended.py:14`），若默认输入法为微软拼音，直接敲字母会进入拼音组词。发完 `meta_l+r` 打开运行框后，先发一次 `shift` 切英文态，输入命令后**先 `screendump` 转 PNG 用 `ReadMediaFile` 确认命令行文本正确，再发 `ret`**（不要盲发 `ret`）。
   - **自动登录次数可能已耗尽**：`unattended.py:47` unattend 写的是 `<AutoLogon><Enabled>true</Enabled><Username>Review</Username><LogonCount>5</LogonCount>`，Winlogon 每次自动登录会递减 `AutoLogonCount`，用完后停在锁屏/登录界面（密码是安装时随机生成，现已无记录）。计划必须规定：等待后用 `screendump` 截图并检查是否已进入桌面（有任务栏/桌面特征、无锁屏时钟）；若判定仍在登录/锁屏界面，**立即停止按键输入**，把本地 Win11 记为「未执行（自动登录不可用）」并如实披露，不得向密码框反复敲命令。
5. **FAT 写回一致性**：关机后再 `mcopy` 的方案本身正确（QEMU 进程退出后文件页缓存一致）。但分两种退出路径写明：正常 `shutdown /s /t 5` → QEMU 退出（最多等 120s）→ `mcopy` 读 `_DONE`、`summary` 和逐文件 SHA-256 核对通过才算读回成功；若超时改用 QMP `quit`（硬断电），FAT 缓存可能未落盘，必须记 `forcedQuit: true`，只有当 `_DONE` 与 summary 中全部文件 SHA-256 均核对通过时才采用这些读回文件，否则本地 Win11 读回判失败，绝不从残缺 FAT 里挑部分文件报通过。
6. **ARM64 PowerShell 枚举 x64 进程模块的假通过风险（用户点名问题）**：`Get-Process -Id <mainPid> -Module` 从 ARM64 PowerShell 枚举 x64 模拟进程时可能抛 `Win32Exception` 或只返回部分模块。`probe.ps1` 若 `$ErrorActionPreference='Stop'`（`02-plan.md:174`）会直接中断；若被 try/catch 吞掉当成 `[]`，「启动时 sharp 模块数为 0」会**假通过**（后面「sharp 已加载」断言也必败，但若脚本只断言启动未加载就会假过）。而且 §5.3.2 无 Playwright，没有 `app.evaluate` 回退，却声称有基线对比和 sharp 懒加载差异（`02-plan.md:178`），与 §9 门禁 D「所有目标来宾……真实图片处理后加载」口径不一致。
   - 无论采用哪方案，模块枚举都必须**失败关闭**：任何异常、返回模块数过少或未包含正对照模块（`ntdll.dll`）时判 `loadedNative.error`，对应断言失败，绝不当 0。
   - **强烈推荐统一来宾脚本方案**：`verify.fat`（512 MiB 足够：新 NSIS 约 180–200 MB + x64 Node 24 zip 解压约 110 MB + 纯 JS `playwright-core` 约 10 MB，合计 < 350 MiB）里额外放入 **Node 24 win-x64 便携版**和宿主机预装好的 `playwright-core`（纯 JS 驱动，`_electron.launch` 不需要下载浏览器也不需要原生 addon）。来宾 `probe.ps1`/`v.cmd` 用该 Node 在来宾内运行**同一个 `scripts/release-guest-accept.mjs`**：
     - x64 Node 在 Win11 ARM64 上 `process.arch === 'x64'`，满足 §3.3 的 `win32/x64` 检查；`Get-ComputerInfo` 的 `OsArchitecture`/`CsSystemType` 在 `os-info.json` 中记录为 ARM64，并显式记录 PE machine `0x8664` 与「系统模拟运行 x64 包」说明（不冒充原生 x64）；
     - `loadedNative` 主用 `app.evaluate` 内 `process.report.getReport().sharedObjects`（在目标进程内部自检，跨位数问题消失），外部 `Get-Process -Module` 仅作参考并记录错误；
     - 同时获得与普通托管 VM **完全相同的** ready 判定（`选择主题` 对话框而非 `marker+句柄+5s` 近似点）、主题切换与重开截图断言、正常退出码断言、Playwright 0 HTTP/0 页面异常断言，消除 `02-plan.md:178` 自造一套弱断言（不做主题切换、只截图「可见中文界面」）带来的覆盖缩水，也满足门禁 D 对图片处理懒加载的要求。
   - 若坚持在本地 Win11 只做 PowerShell 简版（不跑 `release-guest-accept.mjs`），则门禁 C/D 与 `acceptance.json` 必须把本地 Win11 单列为「本地补充简化验证」，**不得**在 `Gate C`/`Gate D` 中写它满足 §3.3/主题/图片处理后加载等未执行断言；并将 NSIS 安装日志（`/D=` 后加 `/LOG=...` 仅调试用或记录 `ExitCode`）与哈希写入 `evidence`。

### B8. GitHub `GITHUB_TOKEN` 凭据安全、证据回传闭包、孤儿分支本地浅拉命令，以及 `release-guest-accept`/`S` 冻结前的工程阻断点

1. **`GITHUB_TOKEN` 明文 URL 推送与 git 身份未设**：
   - `02-plan.md:132` 写 `git push https://x-access-token:${{ secrets.GITHUB_TOKEN }}@...`：把 secret 直接插值进 `run` 脚本与 URL，会出现在进程 argv 中，失败时 URL 也可能进入错误文本；临时仓库若执行过 `git remote add origin <带 token URL>` 还会把 token 留在 `.git/config`。
   - `preflight`（`:132`）与 orphan 输出/证据提交（`:140,144`）都没写 `user.name`/`user.email` 或 `GIT_AUTHOR_*`/`GIT_COMMITTER_*`：干净临时 git 仓库 `git commit` 可能直接报 `Author identity unknown`；而 §7（`:196`）又计划校验 author/committer，必须确定性设置。
   - **修改建议**：所有推分支步骤用 `env: GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`（不在 `run` 文本里插值 secret），脚本内 `export GIT_CONFIG_NOSYSTEM=1` 并用 `mktemp -d` 作为临时 `HOME`/`GIT_CONFIG_GLOBAL`；推送用 `git -c credential.helper= -c http.https://github.com/.extraheader="Authorization: Bearer $GH_TOKEN" push https://github.com/${{ github.repository }}.git <本地ref>:refs/heads/<远端分支>`，token 只经环境变量和 `-c` 内存配置传递、绝不落 `.git/config`。临时 git 目录一律建在 `mktemp -d`（**不在 `$GITHUB_WORKSPACE` 内**），`git add` 只列明确文件名/目录（绝不 `git add -A`）。提交统一带 `-c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com'`（或 `GIT_AUTHOR_*`/`GIT_COMMITTER_*` env），使 §7 的 author 检查可精确断言为 `github-actions[bot]`。权限按 job 最小化：只给 `preflight`、`package-*`（若推 `out` 分支）和需要推证据的 job `contents: write`，其余保持 `contents: read, actions: read`（上一批 `upload-artifact@v4` 在该权限下已验证可用）。
2. **本地浅拉 orphan 分支命令缺 URL、共用 `FETCH_HEAD` 会被覆盖**：
   - `02-plan.md:196` 写「浅 fetch 到 `W/fetch-git`，用 `git archive FETCH_HEAD` 解出」：新 `git init` 的 `W/fetch-git` 没有名为 `origin` 的 remote（`:196` 没写 URL，不像 `:186` 写了 SSH URL），直接 `git fetch ... origin ...` 会报 `'origin' does not appear to be a git repository`；且连续 fetch 多个分支到同一 `GIT_DIR` 会互相覆盖 `FETCH_HEAD`。
   - **可行且明确的命令模板**（`--depth=1` 不带 `--filter` 时会拉全 tip 的树和 blob，`git archive` 无需在线补对象）：
     - 初始化一次：`git init --bare "$W/fetch.git"`（不要把主仓设为 objects alternates 也可，分片总量可控；若坚持省空间配 `objects/info/alternates` 指向主仓 `.git/objects`，则不要在该 gitdir 上运行 `git gc`/`git prune`）。
     - 每个分支单独拉取并立即导出（或各自落独立 ref）：
       `git --git-dir="$W/fetch.git" fetch --depth=1 git@github.com:mySingleLive/shakeink-desktop.git "+refs/heads/<branch>:refs/slim/<key>"`
       拉完先核对 `git --git-dir="$W/fetch.git" rev-parse refs/slim/<key>` 等于 `git ls-remote` 远端 SHA，再 `git --git-dir="$W/fetch.git" archive "refs/slim/<key>" | tar -x -C <已清空的独立目录>`。
   - 固定证据分支内文件布局（统一为根目录直接放 `guest-accept.json`、`os-info.json`、截图、`pre-checks.log`、`artifact.json` 等，或统一 `evidence/` 子目录——二选一写进计划与单测），让 §7（`:196`）解包后的查找路径确定。
3. **本地无权限下载日志/artifact，必须把所有前置检查输出落盘进证据分支**：
   - `01-research.md:101` 已实测 artifact zip 下载 401、job logs 403。因此本地审核只能拿到公开 REST 的 job `status/conclusion/started_at/completed_at/labels`（这些无需登录可读）和 orphan 证据分支里的文件。
   - 计划必须把以下输出重定向保存进证据目录并随 orphan 分支推回：macOS 的 DMG/app `codesign`/`stapler`/`spctl`/`lipo` 输出（`pre-checks.log`）、Windows 的 `release-vm-artifact.mjs verify` 输出与 NSIS `ExitCode`/安装目录文件数（`install-check.json`）、Linux 的 `release-vm-artifact verify`、`unshare -Ur true` 与 squashfs 校验输出（`pre-checks.log`）、以及各包的 `pdf-evidence/result.json` 和构建机的 `package-static-*.json`（`package` job 的 `evidence-build` 也推到输出/证据分支）。job 因前置检查失败退出时同样走 `if: always()` 推证据。job 末尾不要用 `exit 0` 覆盖前面失败：保留失败 step 的退出码（把验收步骤写为 `set +e; node ...; rc=$?; ...; exit $rc` 结构，证据推送失败也单独报错），保证 REST `conclusion` 与 `guest-accept.json.passed` 一致且本地都查得到。
4. **新增 `.mjs` 脚本缺 main 守卫会导致单测导入即执行 CLI**：
   - `release-guest-accept.mjs` 和 `verify-packaged-pdf-synthetic.mjs` 若顶层直接执行主流程，TDD 单测 `import()` 纯函数时就会触发参数检查 `process.exitCode = 2` 或尝试启动应用。
   - 必须照 `release-vm-smoke.mjs:246` / `inspect-packaged-app.mjs:184` 模式：只导出纯函数（参数解析、median、内存判定、各平台路径校验、`makeSolidPng`、递归 pdfjs 列表、`qmpKeySequence` 等），顶层以 `if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)` 守卫调用 `main()`；PDF 子进程 `--child` 模式在 `main` 内显式判定参数并校验内部参数后才进入 child 分支。`--evidence` 输出写文件照 `release-vm-smoke.mjs:241` 单次 `writeFile`（不要多处用 `flag:'wx'` 导致失败路径二次写同名文件抛错掩盖原错误），`evidence` 目录由脚本负责创建。
5. **冻结 `S` 前的两个必做门禁（关系公开仓库安全与构建必败）**：
   - **命令目录哈希预检**：`scripts/build-desktop.mjs:7` 和 `next.config.mjs:2` 都调用 `verifyCommandCatalogs()`，校验 9 个源文件 sha256（`scripts/command-catalog-sources.mjs:1-5`）与已跟踪的 `desktop/shared/command-catalogs.generated.json` 一致。`S` 含工作区 40 个已跟踪修改，若有任一源文件被改过而未重新生成目录，四个平台构建都会在 `build:ui`/`build:desktop` 报 `Stale installed command catalog`。注意**直接运行 `node scripts/verify-command-catalogs.mjs` 是空操作**（该文件 `:1-20` 只导出函数、无顶层调用，退出码恒 0）！正确预检命令是：
     `node --input-type=module -e "import {verifyCommandCatalogs} from './scripts/verify-command-catalogs.mjs'; await verifyCommandCatalogs()"`
     在阶段 1 TDD 完成、冻结 `S` **之前**先跑该预检。若 stale，先确认 stale 来源并在 `W` 内验证 `npm run generate:commands`（`generate-command-catalogs.mjs:10,26` 需要真实 Chromium，用已预检存在的 `SHAKEINK_TEST_CHROMIUM`）后的结果，按工作区变更透明规则处理并在 `04-implementation.md` 披露，不能到 CI 上才发现。
   - **`git add -A` 会把全部未跟踪非忽略文件带进 `S` 并推上公开 GitHub**：`02-plan.md:91,189` 用 `git add -A` 冻结，而工作区存在「若干未跟踪文件」（`01-research.md:21`）。已发现仓库里就有明确标注「scratch, not committed」的 `scripts/zz-real-hashes.ts:1` 这类脚本；若它或任何私有笔记/截图/PDF 未被 `.gitignore` 忽略，会被打进 `S` 并推上公开仓库。
     - 冻结后、任何 push 前，必须列出 `git diff --name-only 9a3ffe0 S` 与 `S` 相对 `HEAD` 新增的**全部未跟踪文件清单**（`git ls-tree -r --name-only S` 与 `git ls-tree -r --name-only HEAD` 差集），逐个人工核对，只保留本批预期源码/测试/文档；对意外混入的未跟踪文件重制 `S`（而不是推上去再删分支，公开分支推送即已暴露）。
     - 对 `S` 树做密钥模式扫描（`PRIVATE KEY`、`sk-` 等）和单文件 >5 MiB 检查并记录结果。
     - 同时把 40 个已跟踪修改文件按「703 瘦身相关 / 本批新增 / 其他非 703 工作区改动」三类列成清单写入 `04-implementation.md`；凡 `desktop/`、`src/`、`prisma/` 下不属于 703 的未提交改动若进入 `S`，必须在总结显著位置披露「本包包含这些未提交工作区改动」。

---

## 3. 重要改进项（M1–M8）

### M1. 内存门禁公式与体积降幅门禁存在定义矛盾，必须在用例文档中冻结成唯一可计算表达式（对应审查点 C）

- **成对差值用哪个量不一致**：`01-research.md:120` 先写「同时记录成对差值中位数，若新包工作集高于基线超过 +2%（且超过 +16 MiB）记为不达标」（暗指用成对差值中位数判定），`02-plan.md:73` 也算出了 `memory.pairedMedianDiffKiB`，但 `:76` 的判定式却用 `newMedianKiB - baselineMedianKiB`（中位数之差）。3 对样本下 `median(new_i - base_i)` 与 `median(new) - median(base)` 通常不相等。
  - 修改建议：明确选定一个量作门禁（建议用成对差值中位数 `pairedMedianDiffKiB = median_k(new_k - base_k)`，与 ABBA/交错配对消除时间漂移的初衷一致），另一个字段只作参考展示；或明确写「门禁只用 `newMedianKiB - baselineMedianKiB`，`pairedMedianDiffKiB` 仅展示」。用 `if` 公式写死，不用「不同时满足…且…」的双重否定中文句式：
    `regressed = (diffKiB > baselineMedianKiB * 0.02) && (diffKiB > 16384)`；基线子项通过当且仅当 `!regressed`。单测覆盖 4 个真值组合（仅超 2% 未超 16 MiB、仅超 16 MiB 未超 2%、两者皆超、皆未超）及 `diff == 阈值` 边界（严格 `>` 还是 `>=` 写死）。
- **布尔逻辑与阈值单位**：`02-plan.md:76`「`newMedianKiB - baselineMedianKiB` 不同时满足 `> ...` 且 `> 16384`」可读性易歧义，统一写成 `!(diffKiB > baselineMedianKiB*0.02 && diffKiB > 16384)` 并配真值表。
- **中位数与 `--pairs` 参数边界**：CLI 允许 `--pairs` 任意传值（`02-plan.md:52`），若传偶数，中位数定义未写（均值还是下中位？浮点还是四舍五入？）。建议限制 `--pairs` 为 3 或 5 的奇整数（断言 `Number.isInteger(n) && n>=3 && n%2===1`，非法时退出码 2），中位数即排序后中间元素（整数 KiB，无舍入歧义）。明确无基线时 `new` 样本数也等于 `--pairs`。
- **「ABBA/BAAB」名不副实**：`02-plan.md:64` 写 `i` 偶先基线、奇先新包、共 3 对，实际执行序列是 `B N | N B | B N`（B 位置 0,3,4，N 位置 1,2,5，均值位置 2.33 vs 2.67，并不平衡，也不是 ABBA 块）。改为明确定义：第 `k` 个基线样本（该臂第 `k` 次启动，`k=0..n-1`）与第 `k` 个新包样本配对，`pairDiff[k] = newSample[k] - baselineSample[k]`，执行顺序写成显式序列数组（例如 `pairs=3` 用 `[B,N,N,B,N,B]` 并在文中注明这是交错序列而非严格 ABBA；若要严格 ABBA+BAAB 平衡，改 `--pairs` 默认 4 并用 `[B,N,N,B, N,B,B,N]` 两块并明确配对索引）。
- **单次最大与基线判定的适用范围（本地 VM 算不算）**：`02-plan.md:226`（门禁 D）写「所有目标 VM 满足 §3.3 第 7 条内存预算与可选基线成对判据」，`:225`（门禁 C）对本地 VM 只要求「安装/打开与内存/退出验证」，`:161` 本地 Linux 又传 `--ready-timeout-ms 180000` 跑 `release-guest-accept`，而本地 Win11 按现计划根本不跑 `release-guest-accept`（B7）。必须在 §9 用一张表写清：900 MiB 中位 / 1050 MiB 单次上限 / 基线不劣化 / `loadedNative` 与图片后加载分别对哪 4 个托管 VM 强制、对哪 2 个本地 VM 强制或仅作参考。任何适用范围必须在**测量前**写死，看到超标数字后不得改门禁。
- **测量字段唯一口径**：`02-plan.md:65` 同时采集 `app.getAppMetrics()` 的 `workingSetKiB` 总和与 OS 进程树 RSS/PSS/Private，`:73` 的 `newMedianKiB` 没指明取自哪一个。明确写：预算与基线差值统一用 `sum(app.getAppMetrics()[].memory.workingSetSize)`（与 703 的 744,448 KiB 同口径，保证与基线比较同指标）；OS 树 RSS（mac/Linux）与 `smaps_rollup` PSS（Linux）、`PrivateMemorySize64`（Win）作为并列辅助列展示，不与工作集阈值混算。
- **体积门禁「≥ 20% 左右」自相矛盾**：`02-plan.md:224` 写「Mac 逻辑降幅 ≥ 20% 左右以实测为准」，「≥20%」是硬阈值、「左右」又允许不达标，且「逻辑体积」未指明是 `.app` 逻辑字节还是 DMG 字节。703 实测逻辑字节降 21.98%（121.14 MiB）、压缩 ZIP 降 16.51%（`703-package-slimming-verification.md:19-22`），DMG 压缩后字节降幅很可能低于 20% 逻辑降幅。
  - 修改建议（测量前冻结）：① 安装包文件字节严格小于 `01-research.md:40-43` 的四个基线字节（241,848,900 / 251,122,675 / 206,371,333 / 260,120,332），硬门禁保留；② `.app` 普通文件逻辑字节用 `scripts/measure-package-size.mjs`（与 703 同口径，排除目录项、符号链接单列）与上一批基线对比，硬阈值冻结为「减少 ≥ 110 MiB 且降幅 ≥ 15%」（或主代理选定的一个明确数值，禁止「左右」）；③ Win/Linux 无同机基线解包树时，用 `afterPack` 落盘的 `package-static-*.json` 中 `prunedFiles[].bytes` + `removedPackages[].bytes` 汇总字节数作为逻辑裁剪量下限并设明确阈值（如 ≥ 100 MiB，按 703 实测 mac 裁剪 127 MB、Win/Linux 语言包另裁推算前先在测试文档中核定）；④ 四项安装包相互独立判断，全部满足门禁 B 才通过。

### M2. 内存统计样本量偏小，建议加 IQR 噪声披露与默认 5 对样本（吸取 703 SLIM-N05 教训）

- 703 在本机已实测 5 对/9 对交替测量被内存压力淹没：IQR 达 124,368–239,512 KiB，两轮判定互相矛盾（`703-package-slimming-verification.md:60-68`）。GitHub 托管 VM 是独立干净机器，不受本机 swap 压力影响，适合做主要内存判据；但 n=3 的中位数对离群值仍敏感，`newMaxKiB <= 1050 MiB`（3 次取最大值）也容易被单次毛刺触发。
- 建议：托管 VM 默认 `--pairs` 改为 5（多 2 对约多花 1 分钟，`timeout-minutes: 25` 充足）；保留 n=3 也行但报告中必须同时给出 `newMin/newMedian/newMax`、样本 IQR 与 `pairDiff` IQR。预声明规则：不放宽阈值；若因超预算未通过，原轮记录保留为失败，单独补验另起条目披露，绝不重测后覆盖首轮数字。本地 VM 测量期间记录来宾 `MemAvailable`/Swap 与宿主 `vm.swapusage`（计划已写），本地两台 VM 严格串行且不在同时跑 Electron/浏览器测试（计划已有，保留为硬约束）。

### M3. AppImage `xz` 建议加产物级静态压缩算法核验，Linux FUSE 沙箱前提写清原因

- 配置层与 mksquashfs 参数已核实会生效（`scheme.json:70` 官方注释亦写明），但为直接证明「最终 `.AppImage` 内确实是 xz 而非 gzip」，建议在 Linux `package` job 的 afterPack/collect 后用纯 Node 静态读取文件做校验（不执行 AppImage，保持构建 job 不启动应用的纪律）：定位 squashfs 超级块魔数 `hsqs`（字节 `68 73 71 73`），读取偏移 `+20` 处 `uint16LE` 压缩算法 ID，断言 `=== 4`（Squashfs `SQUASHFS_COMP_XZ` = 4；gzip 为 1），结果写入 `package-static` 或证据 `pre-checks`。
- 在 §3.3/§5.2 说明 Linux 沙箱链路原理：electron-builder 26 的 AppImage 生成 bash `AppRun`（`appImageUtil.js:166-236`），当 `unshare -Ur true` 失败时会自动在启动参数前追加 `--no-sandbox`（`:223-225`），而 `package-desktop.mjs:21-23,50` 又删除了 `chrome-sandbox` setuid helper。因此 §3.3 的 `unshare -Ur true` 预检是 `sandbox === true` 的必要条件，两台 Linux 都必须保留该预检并把结果写进 `os-info.json`。本地 Linux 的 `.desktop` 文件 `Exec=/opt/ShakeInk.AppImage`（`seed/install.sh:45`）不带 `--no-sandbox`（`electron-builder.config.cjs:48` `executableArgs: []`），通过 `gtk-launch` 启动也会走同一 `AppRun` 检查。

### M4. 本地 Linux VM 的几个实操缺口

- **`xdotool` 与 `python3-xlib` 并未预装**：`.tools/accept-local-020/linux/seed/install.sh:16` 的 apt 列表里有 `x11-utils xauth xdg-utils`，**没有 `xdotool` 和 `python3-xlib`**，而关窗脚本 `release-vm-smoke.mjs:92-100` 两者都调用。`02-plan.md:159` 写「已装，检查补齐」不准确。改为显式必做步骤：`sudo apt-get update` 后 `sudo apt-get install -y --no-install-recommends libfuse2 libgtk-3-0 xdotool python3-xlib`（若镜像源 `mirrors.tuna.tsinghua.edu.cn` 超时，记录并改用 `archive.ubuntu.com` 或宿主下载 deb 后 scp），装完断言 `command -v xdotool` 和 `python3 -c "import Xlib"` 退出码均为 0 再继续。
- **autostart 旧 AppImage 必须干净关闭且确认退出**：`install.sh:39` 在 Openbox 会话自启动 `/opt/ShakeInk.AppImage` 且**不带** `SHAKEINK_TEST_ROOT`。计划 `:160` 只说「关闭并确认其退出」，建议明确用 `WM_DELETE_WINDOW`（或 `xdotool` 找窗口发 WM_DELETE）优雅关闭而非直接 `kill -9`，并轮询确认无 `/opt/ShakeInk.AppImage` 相关进程残留后再开始基线测量，避免旧实例占用 CPU 或干扰窗口查找。
- **基线 AppImage 防自我对比**：先把 `/opt/ShakeInk.AppImage` 复制为 `/tmp/shakeink-<batch>/ShakeInk-baseline.AppImage` 并记录实测 SHA-256（调研 `399fd60c…` 来自 12-23 网络修复包 `10-linux-startup-results.md:29`，而 `install.sh:28-29` 初始安装校验的是 `a0e0405f…`——两者都可能是历史值，以实测为准，计划的软处理合理）。显式断言 `baselineSha256 !== newSha256`（防止在已替换过的重跑场景里拿新包跟自己做「基线对照」得出 0 差异假结论）。`:162` 替换 `/opt/ShakeInk.AppImage` 做桌面启动验证后，建议在收尾时用备份恢复原 `/opt/ShakeInk.AppImage`，减少对原 VM 资产状态的永久改动（或在 `cleanup` 记录中明确列出最终状态）。
- **桌面 `.desktop` 启动也要隔离数据根**：`:162` 用 `gtk-launch` 启动时若不设 `SHAKEINK_TEST_ROOT`，会写入来宾默认用户数据目录，违反隔离测试目录原则。改为 `export SHAKEINK_TEST_ROOT=/tmp/shakeink-<batch>/desktop-root`（`GAppInfo` 默认继承父进程环境）后执行 `gtk-launch ShakeInk`，断言 `<desktop-root>/shakeink-app.json` 生成、窗口可见、正常关窗退出码 0。
- **来宾 Node 24 与 Playwright 离线安装更稳**：宿主机下载 `node-v24.18.0-linux-x64.tar.xz` 并核对 nodejs.org `SHASUMS256.txt` 后 scp（计划已有）之外，`playwright` 也建议在宿主用 `npm pack playwright@<lock版本>` 与 `npm pack playwright-core@<lock版本>` 打成 tgz 后 scp，在来宾内 `npm install --prefix driver --offline --ignore-scripts --no-audit --no-fund <两个tgz路径>`，避免 TCG 慢网络下 npm registry TLS 超时。安装后用 `node -e "console.log(require('/tmp/.../driver/node_modules/playwright')._electron ? 'ok':'no')"` 验证 `_electron` 可加载。
- **会话环境读取**：从运行中 `openbox` 进程 `/proc/<pid>/environ` 读取 `DISPLAY`、`XAUTHORITY`、`XDG_RUNTIME_DIR`、`DBUS_SESSION_BUS_ADDRESS` 后，校验 `XDG_RUNTIME_DIR` 目录存在、属主为当前 uid 且权限 0700，并把解析到的 env 写入 `os-info.json`（不记录任何敏感值——这些键均非密钥）。通过 SSH 启动 `node scripts/release-guest-accept.mjs` 时把这些变量 export 到 node 进程环境，保证脚本内部 `python3` Xlib 子进程继承到 `DISPLAY`/`XAUTHORITY`。
- 关窗超时数字统一表述：`closeVisibleWindow` 辅助进程 execFile 超时 90s（`release-vm-smoke.mjs:60`），发出关窗后的进程退出等待上限 45s（`:135`）；`02-plan.md:61` 与 `:218` 分别写了 45s 和 90s，把两个计时器名字分开写即不冲突。`--ready-timeout-ms 180000` 只放宽等待时长、不放宽任何断言，可接受。

### M5. 时间顺序校验的时钟偏差与基线固定参数

- `02-plan.md:201` 要求 `guest-accept.json.startedAt`（GitHub runner 时钟）≥ 本地 `ready.json.readyAt`（Mac 时钟）。跨机器时钟可能有零点几秒偏差。上一批 `commit-checks.sh:33` 专门 `sleep` 到 `readyAt + 1.2s` 后才 `commit-tree`；本批 `C` 生成还要切分 DMG 和推送，天然晚很多，但建议显式加一道「`ready.json` 落盘到 `git push` 之间至少间隔 ≥10 秒（不足则 sleep 补足）」，并在 §7 把 `job.started_at`（GitHub 服务端 UTC 时间戳）作为主比较依据，同时记录三个时间戳原值。
- `02-plan.md:145` 基线提交 `5f029f9` 与哈希前缀 `c4296f41…` 在正式 workflow 中必须写全：
  - 基线提交：`5f029f97030e122249405720dbdde6d1b57bd826`（`rebuild-20261225/04-implementation.md:27`）。
  - arm64 基线 DMG SHA-256：`c4296f41893b4dd207878ff5e4a2cb446370cd87cd911a23ad53db539d4234db`（241,848,900 字节）；x64：`5f13a74f0304c430a24bac01a18ed1ce2b895f652315953d09e4d977637ff922`（251,122,675 字节）（`rebuild-20261225/05-verification.md:36-37`）。
  - 基线源码 checkout 用 `actions/checkout` 的 `path: baseline-src` 子目录参数（避免覆盖主 checkout 的 `S` 脚本和 `package-lock.json`），从 `baseline-src/.vm-input/<target>` 重组 DMG 后按全哈希核对。
- `mac-inputs-ready` 的 `koly` trailer 检查写精确：读文件末尾 512 字节的前 4 字节 ASCII 为 `koly`（与 `release-vm-artifact.mjs:62-65` 一致）；分片拼接顺序用 `part-[0-9][0-9][0-9]` 字典序（`part-%03d` 零填充保证顺序一致），先重组成完整文件名 `ShakeInk-0.2.0-mac-<arch>.dmg` 再跑 `shasum -a 256 -c`（因 `finalize.py:63` 写的 `SHA256SUMS.txt` 内文件名是全名，不能在只有 `part-*` 的目录里直接 `shasum -c`）。

### M6. 本地 Win11 补充验收与主验收的关系表述（对应审查点 A「不弱化主验收」）

- `02-plan.md:217` 风险表写本地 Win11 多次失败后「以 `windows-2022` 原生 x64 VM 验收为主结论，不冒充本地 Win11 已通过」。这在概念诚实上合格（没有把未通过标为通过），但 Windows 用户场景更接近 Windows 10/11 桌面版，而上一批明确记录「没有评估 Windows 10/11」（`rebuild-20261225/05-verification.md:57`）。`windows-2022` 是 **Windows Server 2022**（Server 桌面体验）而非 Windows 10/11 客户端。
- 建议：
  - 在计划 §1/§9 与最终 `05-verification.md`、总结首页显著写明：「原生 x64 Windows 验证平台为 Windows Server 2022 x64 托管 VM（非 Windows 10/11 客户端）；Windows 11 Pro 桌面 OS 覆盖来自本地 Win11 ARM64 VM（x64 包经系统模拟执行）」。禁止在任何表格把 `windows-2022` 简写为「Win10/11」或「原生 x64 Windows 11」。
  - 本地 Win11 若因登录/驱动通道问题未通过，主验收门禁 C 中「Windows Server 2022 x64 VM」一项可独立成立，但 `acceptance.json` 和总结必须单列 `local-win11` 的 `status`（`passed` / `failed` / `not-executed` 及原因），并在「是否建议公开发布」中如实说明 Windows 11 桌面版验证覆盖程度（尤其当本地 Win11 未跑通时，公开发布建议中必须写明「Windows 11 桌面版未实测」），不能用一句话把补充项失败埋掉。

### M7. 构建与测试命令的工作目录、`umask` 与符号链接细节

- `scripts/build-desktop.mjs` 用相对路径 `desktop/...`、`dist/...` 且调用的 `verifyCommandCatalogs()` 读 `readFile('desktop/shared/...')`（`verify-command-catalogs.mjs:5,9` 相对 `process.cwd()`），而 `package-desktop.mjs` 用 `import.meta.url` 推 `project`。计划中每条构建与测试命令都要显式写明先 `cd` 到对应 `W` 隔离树根目录（或用子 shell `(cd <dir> && ...)`），防止在 `W` 外执行导致读写主仓。
- `umask 022` 放在构建脚本**第一行**（不只放在 `package` 前），确保 `out/`、`dist/`、`node_modules` 克隆后的目录权限都是 0755（避免重蹈上一批 `0700` 权限教训）。
- `cp -Rc` 符号链接：macOS `cp -R` 默认不跟随符号链接，`.bin/*` 相对 symlink 会保留；`cp -c` 在跨设备时会报错，`/tmp` 与主仓同在系统 APFS 卷通常可 clonefile，计划已备 `ditto` 回退。保留 `:111` 的检查并补一条强校验：断言 `!lstat('.bin/next').isSymbolicLink()` 为 false（即是 symlink）且 `realpath('.bin/next')` 仍在 `W/mac-<arch>/node_modules/` 内；对 `intel/node_modules` 的 x64 构建同样跑一遍 `inspectLocalRuntime` 自带的 Electron/sharp/libvips `lipo` 预检（`package-desktop.mjs:31` 自动执行，失败即停，不会混架构出包）。

### M8. 清理步骤保护用户数据与既有 worktree 的强化

- `02-plan.md:28` `git worktree remove --force release/.analysis/worktree-head` 前，除了核对 HEAD == `9a3ffe0`（计划写的 detached HEAD 与 `HEAD` 相同），必须先执行并保存：
  - `git -C release/.analysis/worktree-head status --porcelain --untracked-files=all > E/worktree-head-status.txt`
  - `git -C release/.analysis/worktree-head diff > E/worktree-head-unstaged.patch` 与 `git diff --cached > E/worktree-head-staged.patch`
  - 若 `status --porcelain` 非空（有修改的已跟踪文件或非忽略未跟踪文件），先把未跟踪非忽略文件原样复制到 `E/worktree-head-untracked/` 并核对文件数后再移除；不得对未备份的用户修改直接 `--force`。
- `git worktree prune` 改为先跑 `git worktree prune --dry-run -v` 保存输出并断言输出中**不包含任何 `.claude/worktrees` 下现存路径**后再正式执行（`worktree remove` 成功时本来也不需要再 `prune`）。
- 不要硬编码「6 个非 `release` worktree」数量断言（Glob 实测 `.claude/worktrees` 下只有 5 个 `.git` 文件，可能另有已删目录留下的 stale 记录）：清理前后各跑一次 `git worktree list --porcelain`，断言清理后 worktree 集合 == 清理前集合减去 `release/.analysis/worktree-head` 这一条；对 `.claude/worktrees` 下任何路径不做删除。
- 阶段 0 第 2 步 `02-plan.md:26`「已在清理前把…复制到 `E/...`」是完成时态写在待执行计划里，改成祈使句并加校验：复制后用文件清单和数量比对确认 `E/pre-clean-release-analysis/` 非空且齐全，再删 `release/`；清理前后不仅比 `git status --short` 集合，再比一次 `git diff` 与 `git diff --cached` 的 SHA-256（防止同名修改文件内容被误改而 `status --short` 不变）。
- 阶段 0 第 1 步挂载 DMG 卸载用普通 `hdiutil detach <device>`（不用 `-force` 强卸，避免正在写入的挂载点损坏）；卸载后确认 `hdiutil info` 中该镜像消失再清 `release/`。断言 `git ls-files release dist out .next` 为空保留。清空 `release/` 后 `.tools/` 两个 qcow2 的大小/`qemu-img info` virtual size 前后不变，符合计划。

---

## 4. 次要建议（S1–S7）

- **S1（`unexpectedPdfjsFiles` 与 pdfjs 文件数表述）**：`packaging-slimming.mjs:5` 的 `PDFJS_TEXT_FILES` 含 `LICENSE`、`README.md`、`CODE_OF_CONDUCT.md` 三个白名单文本名，而 703 实测优化包内 pdfjs 为 203 个文件（201 封存 + `LICENSE` + `CODE_OF_CONDUCT.md`，`703-package-slimming-verification.md:27`，源包根目录无 `README.md`）。`verify-packaged-pdf-synthetic.mjs` 应以 `unexpectedPdfjsFiles(recursiveRelFiles, profile)` 返回 `[]` 为权威断言，201 用 `Object.keys(pdfProfile.files).length` 动态计算并断言实际哈希匹配数等于该值（或 `>= 201`），不要写死「根目录 203/201 固定文件数」以免后续 pdfjs 文本文件差异引起误报。负例除 `GBK-EUC-H.bcmap` 改名→`resource-missing`→恢复外，恢复后成功渲染的断言很好，补断言恢复后 `unexpectedPdfjsFiles` 仍为 `[]`。
- **S2（SLIM-U14 放置文件）**：建议把 SLIM-U14（断言 `electron-builder.config.cjs` 的 `appImage.compression === 'xz'`，并可附一项 schema/有效配置校验）追加到 `tests/unit/packaging-config.test.ts`（SLIM-U01 语言包配置用例就在该文件 `:34`，且该文件在 `npm run test:package` 清单内，`package.json:23`），而不是 `package-slimming.test.ts`（后者专注裁剪规则纯函数）。这样自动进入打包套件，也不动既有瘦身规则测试文件。
- **S3（远端临时分支清理措辞与策略统一）**：`02-plan.md:205` 的「定为：删除 `release-020-out-*` 与 `release-020-pf-*`，保留 `release-020-src-<batch>` 与 `build/0.2.0-vm`（……可保留……）」一句话内自相矛盾。若采用 B4 推荐拓扑（不建 `release-020-src` 分支），直接写成一条规则：本地取回全部产物/证据并逐文件 SHA-256 核对、`release/0.2.0/` 与 `E` 落盘完成后，删除本轮新建的 `release-020-out-*` 与 `release-020-pf-*` 分支（删除前用 `git ls-remote` 核对删除的精确分支名列表只匹配本轮 `<batch>` 后缀）；保留小体积 `release-020-evidence-*` 分支与 `build/0.2.0-vm` 供远端复查，并在总结中给出对应分支 URL 和 commit SHA。
- **S4（本地 commit 身份不泄露私人邮箱）**：用 `git commit-tree` 本地制作 `S`/`B`/`C` 时会默认读取用户全局 `user.name`/`user.email` 并推到公开分支。建议显式传 `-c user.name='ShakeInk Release Build' -c user.email='shakeink-release@users.noreply.github.com'`（或 `github-actions[bot]` noreply），并在记录中写明 author/committer 便于复核。注意 `git archive` / `commit-tree` 的 `committer` 与 `author` 都可通过 `-c` 或 env 固定。
- **S5（`afterPack` JSON 文件名）**：`package-desktop.mjs:56` 写的是 `package-static-${process.platform}-${process.arch}.json`，所以 Linux 是 `package-static-linux-x64.json`、Windows 是 **`package-static-win32-x64.json`**（不是 `win-x64`）。回传和核对脚本按这两个确切名字查找；mac 为 `package-static-darwin-arm64.json` / `package-static-darwin-x64.json`，保存在 staging `outDir` 顶层，可随 `apple/` 或 `E` 归档（不进 `verified-macos-*` 目录，否则破坏 `verifyReleaseDirectory` 的严格目录白名单 `macos-release.mjs:319-320`！）。**特别强调**：不要把 `package-static-*.json` 拷进 `apple/mac-*/` 子目录，否则 `npm run package:verify:mac` 会因目录多出未声明文件而拒绝。
- **S6（防占位符残留与证据归档完整性）**：703 验证文档（`703-package-slimming-verification.md:38-39`）留下了 `<<CORE>>`、`<<BROWSER>>` 占位符。本批 `05-verification.md`/`06-summary.md` 写完后加一条检查：grep 不含 `<<`/`TODO 待填` 等占位符，所有测试计数由 TAP JSON/summary 解析生成；`W` 清理前核对 `E` 与 `release/0.2.0/verification/` 已收齐：4 份 `guest-accept.json`（含全部原始内存样本数组）、`os-info.json`、截图、`pre-checks` 日志、`package-static-*.json`、合成 PDF 与 178 页 PDF 探针的 `result.json`（不含私有页 PNG 与私有 PDF）、NI-PDF15 结果、`apple.json` 及原始 `notarytool history` JSON、4 次公证对应关系表（对照 `rebuild-20261225/05-verification.md:29-32` 的表格格式：应用提交与 DMG 提交时间、`Accepted` 状态）。`notarytool history` 在计划 `:203` 已写按实际 `name` 与时间对应、不硬凑名称，这点正确，落实为保存原始 JSON 并在 `apple.json` 记录每次提交 ID、name、createdDate、status 和对应本地产物 SHA-256 的依据。
- **S7（Unix socket 路径长度与进程锁检查）**：QMP 与 `swtpm` 的 Unix socket 放 `W/local-vm-win/` 下时路径约 55–65 字符，低于 macOS `sun_path` 104 字节上限，安全；保持不要继续往深层子目录加嵌套。启动 QEMU/`swtpm` 前删除 `W` 下同名旧 socket 文件（确认对应 pidfile 无存活进程后再删，不直接删可能仍被运行中 VM 使用的 socket），避免上一批 `vm.log:7-13` 出现过的 `Cannot lock pid file` 失败。

---

## 5. 按审查维度 A/B/C/D 的快速索引

- **A（硬约束覆盖与概念诚实）**：四平台、Apple Developer ID 签名公证、最小 VM 资源、四包齐备后 VM 验证、离线沙箱、诚实披露框架均已覆盖；`macos-15-intel` 用 GenuineIntel 真实硬件 VM、本机 Rosetta 只用于构建不冒充 Intel VM（`01-research.md:84`），本地 Win11 明确标注 ARM64 模拟 x64（`:88`），没有发现蓄意偷换概念。需要收紧的是：① `windows-2022` 是 Server 2022 而非 Win10/11，须显著披露（M6）；② 本地 Win11 现设计绕开统一脚本，未做主题/图片处理后断言却写入门禁 D（B7、M6）；③ Gate E 与 `AGENTS.md`「全部通过后总结」的口径及 `S` 内含非 703 未提交改动的披露（B8、B10）。
- **B（技术可行性）**：`appImage.compression: 'xz'`、`linux-unpacked`/`win-unpacked`、Mac x64 Rosetta 构建工具链、`chooseAvatar`、`shakeink-app.json`、主题文案均核实无误；阻断在 B1（Linux `checkRuntime` 自相矛盾）、B2（installer/executable 规则按平台写清）、B3（CI `verify` 与 matrix 输出等）、B4（git 拓扑/重试重打包）、B5–B6（测试环境/顺序/env/project/arch/PDF 探针规格）、B7（本地 Win11 FAT/QEMU/编码/模块假阴性）、B8（token、孤儿分支 fetch、main guard、`command-catalogs` 空操作陷阱与 `git add -A` 公开审计）。
- **C（内存判据）**：阈值数值（900 MiB 中位、1050 MiB 单次、+2% 且 +16 MiB 双条件不劣化）方向合理，`sharedObjects`/maps/modules 懒加载机制判据比内存差值更确定；当前扣分在差值量定义打架、布尔中文双重否定、中位数偶数未定义、伪 ABBA 标签、本地 VM 适用范围不明（M1）与 n=3 无 IQR 噪声披露（M2）。全部可凭上述公式与真值表消除争议。
- **D（全量回归与打包验证是否符合 `AGENTS.md`）**：流程文件链（方案/用例/审核/TDD/code review/验证/总结）齐全（门禁 A）；但全量测试若在主仓跑会写已跟踪的 `routes.generated.ts` 及构建输入、在裸 `S` 树跑会因缺 gitignored 产物产生海量假失败，打包测试又排在签名包产出之前（B5）；`package-archive` 缺 ZIP env 与 `package-origin.json` 手工附造问题必须先修正（B6）。修正后全量回归在 `W` 独立树跑不会污染主仓工作区，也不会污染最终签名包（裁剪与签名都在各自隔离 staging 内由 `createPruneSession` capability 保护，`runtime-dependencies.mjs:33-41,275-283`）。


---

## 主代理核实与修订处置（对应第 1 轮审核）

第 1 轮结论为「不通过」。主代理逐条核对源码后**采纳全部 B1–B8 与 M1–M8 的修正要求**。说明：审核正文把 B7 拆为 B7-A 后，正文未单列标题为 B9、B10 的小节，但第 144 行与第 182、332 行引用了「B9（内存与体积门禁）」「B10（三层基线规则/门禁 E）」——其具体要求实际落在 M1/M2（内存与体积公式/阈值）和 B5/§5-A（全量测试环境、基线对照与 Gate E 诚实口径）中，本次已全部完整落进 v2 计划，并在第 2 轮复审中请审核代理确认 B9/B10 无遗漏。S1–S7 亦全部采纳。审核代理因工具无 Bash 未执行的只读检查，主代理已在主会话用只读命令补做（结果附后），修订后的唯一可执行方案已写回 `02-plan.md`（v2，直接覆盖旧版，消除多方案并列）。

| 审核项 | 核实结果 | v2 计划修订位置与要点 |
|---|---|---|
| B1 Linux `APPIMAGE`/`appDir` 断言矛盾、HTTP 与按钮口径 | 属实，`release-vm-smoke.mjs:19-35,159,166` 为权威 | v2 §3.3：照抄 `checkRuntime` 公式表；统一 `launchPath = await realpath(--executable)`；所有 `/^https?:/i` 请求计数必须为 0（`shakeink:` 自定义协议不计入）；只用 `context.on('weberror')` 与 `page.on('crash')` 计页面错误与崩溃；账号按钮 `.first()`；断言 `identity.pid === child.pid` |
| B2 `--installer` 与 `--executable` 分平台规则 | 属实 | v2 §3.3 第 1 步：始终验 `installerSha256 === --expected-sha256`；Win/Mac 不断言 installer 与 exe 哈希相等；仅 Linux 断言 `executableSha256 === installerSha256`；Win 断言全新安装目录与 `resources/app/package.json` version `0.2.0`；局部变量 `installerPath`/`launchPath` 分离 |
| B3 CI matrix 输出覆盖、缺 `BUILD_COMMIT`、`sparse` cone、`setup-node` | 属实 | v2 §5.2/§6：取消 matrix，拆独立 `package-win`、`package-linux` job；采用两阶段（先构建出包并本地汇总四包写 `ready.json`，再推验收提交触发 `release-020-verify.yml`），所有哈希/`BUILD_COMMIT`/`EXPECTED_SHA256` 来自固定验收输入 JSON 并显式传给 verify；sparse 全部 `sparse-checkout-cone-mode: false`；所有 verify job 先 `setup-node` `24.18.0`；`candidate/` 严格只有 2 文件，其余入 `evidence` |
| B4 `S/B/C` 拓扑矛盾与重试重打包 | 属实（三方案混写、单父不含 `S` 导致 `S` 不可达） | v2 §6 选定唯一线性拓扑：`S` 仅本地冻结锚点；`Cb` 单父为远端 `R0`，树 = `S` 树 + 三份干净 workflow（并删旧两份 workflow），断言 `git diff --name-only S Cb` 严格为 workflow 白名单；`Cv` 单父 `Cb`，只增 `.vm-input/` 与 `.release-input/verify-input.json`；推前断言 `merge-base --is-ancestor R0` 且远端 tip 未变、非 force push；重试走独立 `release-020-retry.yml`（触发词 `[sr020r-`），只验不重打包，固定哈希来自 `.release-input` |
| B5 全量测试环境/顺序/主仓污染 | 属实（`routes.generated.ts` 被覆写、`S` 树缺 ignored 产物、打包测试顺序颠倒） | v2 §4：主仓禁止跑 generate/build/test/package；在 `W/test-new`（`S` 导出）与 `W/test-base`（`HEAD 9a3ffe0` 导出）各自完整 `generate`/`generate:test`/`build:ui`/`build:desktop`/`preparePackageResources` 后跑测试；依赖签名 `.app` 的打包测试移到 Mac 签名包构建之后（阶段 3.5 门禁） |
| B6 打包测试 env/project/arch、`package-origin.json` 伪造风险、PDF 探针规格 | 属实（全部 6 点核对源码一致） | v2 §4/§5.1/§5.3：`package-archive` 用干净 flags 生成临时 ZIP 并设 `SHAKEINK_TEST_PACKAGE_ZIP`；验包/`verifyReleaseDirectory` 一律调用产出该包的 `W/mac-<arch>` 树脚本且 x64 用 `arch -x86_64` x64 Node；NI-PDF15 只走官方 `verify-novel-import-pdf-package.mjs` harness 产出的 `package-origin.json`，绝不手工附造；178 页探针用 realpath、`delete env.NODE_PATH`、`DISABLE_SYSTEM_FONTS_LOAD=1`、输入文件名 `L01.pdf`/`sentinel.pdf`/`resource-manifest.json`，删除私有页 PNG 与临时私有 PDF；`verify-image-paths-packaged.mjs` 从对应 `W/mac-<arch>` 树运行；合成 PDF 脚本用递归相对路径调 `unexpectedPdfjsFiles`、照抄 `probe.cjs` 的 `value.pdfInspection`/`value.png`/`diagnosticSeal` 骨架、临时副本建在 realpath 后的 `$TMPDIR`/`RUNNER_TEMP` |
| B7-A 本地 Win11 FAT/QEMU/键码/自动登录/模块枚举 | 属实（含 `usb-kbd`、`ppi=off`、`vars-ms.fd`、`.lock`、BOM 等细节） | v2 §5.3.2 重写为统一方案：临时 `overlay.qcow2` + TPM/vars 副本（删副本 `.lock`），参数从 `start.sh` 完整派生（含 `-L`、`-device usb-kbd`、`-device usb-tablet`、`ppi=off`、`vars-ms.fd`、swtpm 绝对 socket）；FAT 用 `mformat -i ... -C -F -T 2097152 -v VERIFY ::`；盘内放 x64 便携 Node 与 `npm pack` 预解的纯 JS `playwright`/`playwright-core` 以及同一个 `release-guest-accept.mjs`，与托管 VM 跑完全相同的断言（含主题切换与图片处理后加载）；QMP 键码映射（`spc`/`dot`/`minus`/`slash`/`backslash`/组合键 `shift+semicolon` 等）单测；Run 命令遍历盘符、内部用 `%~dp0`；UTF-8 无 BOM 用 `[IO.File]::WriteAllText` + `_DONE` 哨兵 + SHA-256 清单；主代理分阶段用 `ReadMediaFile` 查看 `screendump` PNG 确认桌面已登录且命令行文本正确后才发 `ret`（不向锁屏/密码框敲键）；模块检测主用 `app.evaluate` 内 `sharedObjects` + 模块缓存并带系统模块正对照，`Get-Process -Module` 仅辅助且异常记为 `auxError` 不当 0 模块；关机退出后才 `mcopy` 读回，硬断电须 `_DONE` + 全哈希通过才采用 |
| B8 token 安全、孤儿分支浅拉、前置输出落证据、main guard、`S` 审计 | 属实（含 `verify-command-catalogs.mjs` 直接运行空操作陷阱） | v2 §3.1/§5.2/§6/§7：两个 `.mjs` 均有 `isMain` 守卫、`--child` 在 `main()` 内分流、单次写报告；Actions 内 token 只经 `env` + `git -c http.https://github.com/.extraheader` 内存配置，不设 remote、不落 `.git/config`，临时 git 目录在 `mktemp -d`，`git add` 只加显式文件名并 `-c user.name/email` 固定 `github-actions[bot]`；本地浅拉模板写全 `git --git-dir=<bare> fetch --depth=1 git@github.com:... "+refs/heads/<b>:refs/slim/<k>"` 并逐 ref 核对 SHA 后立即 `git archive <ref>`；`pre-checks.log`/`install-check.json`/`pdf-evidence`/`package-static-*.json` 全部进证据分支；job 末尾步骤保证 `conclusion == success` 当且仅当验收 `passed` 且证据远端推送成功；冻结 `S` 前已实测 `verifyCommandCatalogs()` 通过；`S` 改用 `read-tree HEAD` + **显式非 docs 路径白名单**（不用 `git add -A`），断言 `git diff --name-only HEAD S -- desktop src prisma` 恰为 9 个 703 sharp 文件、不含任何未跟踪文档/截图，做密钥模式与 >5 MiB 扫描 |
| B9（审核文交叉引用：内存与体积门禁，正文落点在 M1） | 已在 M1 一并核实 | 见 M1 行；v2 §3.3 第 7 步与 §9 门禁 B 冻结唯一公式和硬阈值 |
| B10（审核文交叉引用：门禁 E 与全量基线，正文落点在 B5/§5-A） | 属实：AGENTS 与边界要求据实披露，不能拿 mock/子集冲抵全量通过 | v2 §4 与 §9 门禁 E 明确：全量核心/浏览器/Electron/类型在准备完整的 `W/test-new` 跑首轮；失败子集所在文件在同环境 `W/test-base`（未改 `HEAD`）跑基线对照 + 历史 `rebuild-20261225/regression.json` 参考；首轮数字与复跑分开；若存在与 HEAD 同源的既有未通过项，报告写明「新增用例与打包门禁全过、目标 VM 验收通过，但全量回归仍有 N 项既有未通过」，公开发布建议如实给出有条件/暂缓措辞，绝不宣称「全量全部通过」 |
| M1 内存公式、奇数 `--pairs`、执行顺序、指标唯一口径、体积阈值 | 属实 | v2 §3.3 第 7 步：预算统一用 `sum(app.getAppMetrics()[].memory.workingSetSize)`；`--pairs` 限奇整数 ≥3，默认 5；`median` 奇数中位；`pairDiffs[k]=newSamples[k]-baselineSamples[k]`、`diffKiB=median(pairDiffs)`、`regressed = (diffKiB > baseMedian*0.02) && (diffKiB > 16384)`、`baselineOk = !regressed`；交替序列明确定义为按对索引 `k` 交替 `[B,N]/[N,B]`（不称严格 ABBA）；适用范围表测量前冻结；体积硬阈值：四安装包字节严格小于基线 + `.app` 逻辑字节用同脚本对比基线（本地用 `5f029f9` 基线 DMG 实测）减少 ≥110 MiB 且 ≥15% + Win/Linux `prunedFiles` 字节 ≥70 MiB 且 Linux musl 跳过包非重叠字节 ≥40 MiB + 语言包精确白名单断言 + 裁剪后包上重跑 `verifyRuntimeDependencies` 的 `removed` 为空（注意 `package-static` 里的 `runtimeDependencies.removed` 是裁剪前快照，不断言它为 `[]`） |
| M2 n=5、IQR 披露、不放宽阈值 | 采纳 | v2 §3.3 第 7 步：默认 5 对，输出 `min/q1/median/q3/max/iqr`（Tukey hinges，纯函数单测）与全部原始样本；超预算即该轮失败，补验单列不覆盖 |
| M3 AppImage xz 静态校验与 Linux 沙箱原理 | 采纳并核实 squashfs 超级块偏移（`s_magic` 0、`block_size` 12、`compression` 20） | v2 §5.2：纯函数 `inspectAppImageSquashfsHeader` 找 `hsqs` 超级块（校验 `block_size` 偏移 12 == 1048576，`compression` 偏移 20 uint16LE == 4），单测覆盖 gzip/错魔数/错块大小反例；两台 Linux 都保留 `unshare -Ur true` 预检（因 `package-desktop.mjs` 删除 setuid helper 后依赖 user namespace，否则 `AppRun` 会加 `--no-sandbox`） |
| M4 本地 Linux 细节 | 核实 `install.sh` 确实无 `xdotool`/`python3-xlib` | v2 §5.3.1：显式 apt 安装并验证 `command -v xdotool` 与 `import Xlib`；优雅关闭 autostart 旧包并确认无残留进程；基线复制到独立路径并断言 `baselineSha256 !== newSha256`（防自我对比）；桌面 `gtk-launch` 验证前 `export SHAKEINK_TEST_ROOT=<隔离目录>`，结束后恢复原 `/opt/ShakeInk.AppImage`；Node 24 与 `npm pack` 的 `playwright`/`playwright-core` tgz 由宿主下载/打包并校验后 scp，来宾本地离线安装；会话 env 从 `openbox` `/proc/<pid>/environ` 读取并校验 `XDG_RUNTIME_DIR` 属主与 0700；区分 `closeVisibleWindow` 90s 与退出等待 45s 两个计时器 |
| M5 时钟偏差与基线固定参数 | 采纳 | v2 §6/§7：`ready.json` 落盘到 `git push Cv` 间隔 ≥10s；顺序主判据全部用 GitHub 服务端 API 的 `completed_at`/`started_at`/`created_at`；基线提交写全 `5f029f97030e122249405720dbdde6d1b57bd826`、arm64 SHA 全值 `c4296f41893b4dd207878ff5e4a2cb446370cd87cd911a23ad53db539d4234db`、x64 `5f13a74f0304c430a24bac01a18ed1ce2b895f652315953d09e4d977637ff922`；基线 checkout 用 `path: baseline-src`；`koly` 末尾 512 字节前 4 字节；重组为完整文件名后再 `shasum -a 256 -c SHA256SUMS.txt` |
| M6 Win11 与 Server 2022 表述 | 采纳 | v2 §1/§9 与总结模板显著写明：`windows-2022` 是 Windows Server 2022 x64（非 Windows 10/11 客户端），Windows 11 桌面 OS 覆盖来自本地 Win11 Pro ARM64 VM（x64 包系统模拟执行）；本地 Win11 结果单独列 `status`，未通过时总结显著披露「Windows 11 桌面版未实测/未通过」 |
| M7 工作目录、`umask 022`、symlink 校验 | 采纳 | v2 §4/§5：所有构建与测试子 shell 显式 `cd` 到对应隔离树且首行 `umask 022`；断言 `.bin/next` 为 symlink 且 `realpath` 在克隆 `node_modules` 内；依赖 `package-desktop.mjs` 自带 `inspectLocalRuntime` 强校验 |
| M8 清理安全 | 已补 shell 检查并采纳全部建议 | 主会话实测：`git worktree list` 共 7 个 worktree（主仓 + 5 个 `.claude/worktrees/*` + `release/.analysis/worktree-head`），不写死数量；`worktree-head` HEAD 为 detached `9a3ffe0`，有 13 个测试文件修改 + 未跟踪 `tests/helpers/desktop-browser-css.ts` + `node_modules`（实测为**符号链接**指向主仓 `node_modules`）；13 个修改文件与 `tests/helpers/desktop-browser-css.ts` 经 `cmp -s` **全部与主工作区对应文件逐字节相同**（0 差异）。v2 §2 仍要求清理脚本先保存 status/diff、逐一 `cmp -s` 断言与主工作区一致（不一致则先复制备份再停）、断言 `node_modules` 是符号链接后才 `git worktree remove --force`；清理前后比 `git status --short` 集合及 `git diff`/`git diff --cached` SHA-256；`hdiutil detach` 普通卸载不用 `-force`；`prune` 先 `--dry-run` 核对不含 `.claude/worktrees` |
| S1–S7 | 全部采纳 | SLIM-U14 放 `tests/unit/packaging-config.test.ts`（S2）；pdfjs 文件数按 `Object.keys(profile.files).length` 动态核对（S1）；远端分支清理规则统一：全部验收（含任何补验）结束且本地哈希核对完成后删除 `release-020-out-*` 与 `release-020-pf-*`，保留 `release-020-evidence-*` 与 `build/0.2.0-vm`（S3）；本地 `commit-tree` 显式 `-c user.name='ShakeInk Release Build' -c user.email='shakeink-release@users.noreply.github.com'`（S4）；`package-static-win32-x64.json`/`package-static-linux-x64.json` 精确文件名，绝不放进 `verified` 或 `apple/` 目录（S5）；报告零 `<<`/`TODO 待填` 占位符，公证保存原始 history JSON 并按提交时间与 name 对应（S6）；Unix socket 路径 <104 字节，启动前核对 pidfile 无存活进程才清理旧 socket（S7） |

### 审核代理无 Bash 未做项的主代理补查记录（2026-12-25 只读命令结果）

- `ps`：当前无 `qemu-system` 运行（`ps aux | grep -iE 'qemu'` 未见 QEMU 进程行）。
- `git worktree list --porcelain`：共 7 条，如上 M8 行所述；其余 5 个 `.claude/worktrees/*` 均带各自分支，绝不触碰。
- `command-catalogs` 预检（Node v24.18.0，正确 import 调用）：`node --input-type=module -e "import {verifyCommandCatalogs} from './scripts/verify-command-catalogs.mjs'; await verifyCommandCatalogs()"` 输出 `command-catalogs OK`（直接执行 `.mjs` 确为空操作，必须 import 调用）。
- 未跟踪非忽略文件全量列表已导出检查：仅 703 源码/脚本/测试/夹具、`tests/helpers/desktop-browser-css.ts`、`docs/` 下截图 PNG 与文档，以及本批文档目录；无 `scripts/zz-real-hashes.ts`（审核代理提及的文件在当前主工作区未跟踪列表中不存在），无 `.env`/密钥文件（且 `.env*` 被 gitignore）。因此 v2 的 `S` 采用显式非 docs 白名单，所有 `docs/` 未跟踪文件天然不进 `S`。
- `.tools/accept-local-020/windows/`：自定义 `ShakeInk Win11.app/Contents/MacOS/qemu-system-aarch64` 存在（31,948,448 字节，`-r-x------`）；`tpm/.lock`（0 字节）与 `tpm/tpm2-00.permall` 存在；`firmware/stable/usr/share/AAVMF/AAVMF_CODE.ms.fd`（符号链接到 `AAVMF_CODE.secboot.fd`，67,108,864 字节）存在；`vars-ms.fd`（67,108,864 字节）与 `vars.fd` 是两个不同文件，v2 按 `start.sh` 复制 `vars-ms.fd`。
