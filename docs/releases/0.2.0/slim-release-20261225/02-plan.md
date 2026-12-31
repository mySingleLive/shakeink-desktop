# 玄印写作 0.2.0 四平台瘦身发行包重打包实施计划（v2.1 定稿）

前置：[01 调研](01-research.md)；第 1 轮独立方案审核「不通过」（原文与处置见 [02-plan-review.md](02-plan-review.md)），第 2 轮复审「不通过」（原文见 [02-plan-review-2.md](02-plan-review-2.md)）。本版（v2.1）在第 2 轮复审 RB1–RB9 与 N1–N8 基础上完成定点修订，是后续 `03-tests.md`、TDD 与验收执行引用的**唯一口径**；凡与本文表述不一致的旧草稿讨论均作废。流程遵循 `AGENTS.md`：调研 → 计划 + 独立子代理审核（复审通过后方可实施）→ 测试用例 + 独立子代理审核 → TDD 实现 + 子代理 code review → 全量用例/真实目标系统验证 → 总结。已获授权自动推进，不重复请求 UI 批准。

执行顺序总览：计划第 3 轮复审通过 → 编写 `03-tests.md` 并经独立用例审核 → **阶段 0 清理打包目录（实施的第一步文件系统变更，先清理再构建）** → 阶段 1 TDD（在 `W` 隔离树中 RED→GREEN + 独立 code review）→ 冻结源码快照 `S` → 阶段 2 全量回归（`W/reg-new`、`W/reg-base`、必要时 `W/reg-base-tests`）→ 阶段 3 四平台原生构建（Mac 本机 Developer ID 签名/公证/装订，Win/Linux GitHub Phase A 原生构建只出包）与阶段 3.5 签名包用例门禁 → 本地四包齐备写 `ready.json` → 阶段 4 VM 验收（GitHub 四个目标 OS 托管 VM Phase B + 本机两台最小资源 VM，严格先四包齐备后启动验证）→ 证据复核、总结与收尾清理。

## 1. 交付物、目录与术语口径

- 批次文档：`docs/releases/0.2.0/slim-release-20261225/`：
  `01-research.md`、`02-plan.md`、`02-plan-review.md`、`02-plan-review-2.md`、`02-plan-review-3.md`（若多轮顺延 `-4`）、`03-tests.md`、`03-tests-review.md`（多轮顺延 `-2`）、`04-implementation.md`、`04-code-review.md`、`05-verification.md`、`06-summary.md`。
- 本地原始证据目录 `E` = `docs/evidence/release-slim-20261225/`（`.gitignore` 忽略，不推公开分支；不含私钥/Key/用户小说正文或私有页渲染图）。
- 外部构建与临时传输根目录 `W` = `/tmp/shakeink-slim-release-20261225/`（realpath 后位于 `/private/tmp/shakeink-slim-release-20261225`，在主仓之外）。所有源码隔离树、克隆 `node_modules`、测试树、临时 git 对象、QEMU overlay/介质/socket 均放 `W` 下。
- 最终交付目录 `release/0.2.0/`（主仓 `release/` 下唯一子目录；`release/` 根不放 `.DS_Store` 或其他文件）：
  - 根目录 4 个安装文件 + `SHA256SUMS.txt`（仅覆盖这 4 个文件，`shasum -a 256 -c SHA256SUMS.txt` 四项 OK）：
    - `ShakeInk-0.2.0-mac-arm64.dmg`
    - `ShakeInk-0.2.0-mac-x64.dmg`
    - `ShakeInk-0.2.0-win-x64.exe`
    - `ShakeInk-0.2.0-linux-x86_64.AppImage`
  - `apple/mac-arm64/`、`apple/mac-x64/`：由 `finalizeMacRelease` 产出的 `verified-macos-<arch>-*` 目录**原样复制**（各恰好 4 个文件：`.dmg`、`.dmg.blockmap`、`release.json`、`SHA256SUMS.txt`；绝不放入 `package-static-*.json` 等额外文件）。复制后使用产出该架构的隔离树脚本复验（见 §5.1），保证 `project` 输入哈希与 `process.arch` 正确。
  - `verification/`：`ready.json`、`acceptance.json`（含顶层布尔 `packageAcceptancePassed` 与 `fullRegressionGreen`）、`apple.json`、原始 `notary-history.json`、四个托管 VM 子目录（`mac-arm64/`、`mac-x64/`、`win-x64/`、`linux-x64/`）、本地 VM 子目录（`local-linux/`、`local-win11/`）、各构建机的 `package-static-*.json` 与 PDF/静态检查证据（放 `verification/build-info/`）、汇总对照图 `comparison.png`（辅助图，非唯一证据）。
- **Windows 平台表述硬规则**（任何表格与总结均遵守，不得简写为 Win10/11 或「原生 x64 Win11」）：
  - GitHub `windows-2022` = **Windows Server 2022 x64 托管 VM（Server 桌面体验，非 Windows 10/11 客户端）**，原生 x64 OS 运行 x64 包。
  - 本地 Win11 VM = **Windows 11 Pro ARM64 桌面 OS（QEMU HVF）运行 x64 包，x64 进程经 Windows 自带 x64 模拟执行**；`process.arch` 与 `os.arch()` 在 x64 进程内为 `'x64'`，来宾系统 OS 架构在 `os-info.json` 中另记为 `ARM64` 并附 `osEmulationNote`。

## 2. 阶段 0：清理现有打包目录与本地 VM 镜像修复（实施的第一步文件系统变更）

保护对象（绝不删改）：`.tools/`（本地 VM 磁盘、密钥、固件、自定义 QEMU）、`docs/`（含 `docs/evidence/` 与全部 `docs/releases/`）、工作区全部源码与测试改动、`.git/` 正常分支/refs 及非 `release` 的 worktree、`docs/evidence/rebuild-20261225/intel/`、`build/` 受跟踪文件、`~/Library/Caches` 外部缓存。

前置只读检查与备份（全部落 `E/cleanup/`）：

1. 记录 `git rev-parse HEAD master`（应为 `9a3ffe05c915190204f893b2a4a7206a97df4eac`）、`git status --short`（非忽略文件清单）、`git diff` 字节 SHA-256、`git diff --cached` 字节 SHA-256、`git worktree list --porcelain` 全量、磁盘 `df -h`、`ps -ax -o pid,comm` 确认无 `qemu-system` 进程。
2. 已挂载 DMG 检查：`hdiutil info -plist` 解析所有 `system-entities` 的 `mount-point` 与 `image-path`；对 `image-path` 位于本项目 `release/`（realpath）下的镜像，普通执行 `hdiutil detach <mount-point>`（不用 `-force`），复查 `hdiutil info -plist` 确认无残留。
3. 保护 `release/.analysis` 分析脚本：核对 `E/pre-clean-release-analysis/` 已含 4 个 `.mjs` 与 `baseline-json/`（13 个文件），再补复制 `release/.analysis/paired-smoke/` 下 `.json`（若存在）并核对文件数与源文件 SHA-256 一致后才允许删 `release/`。
4. `release/.analysis/worktree-head` 安全移除：
   - 先保存其 `git status --porcelain --untracked-files=all`、`git diff`、`git diff --cached` 到 `E/cleanup/`。
   - 对其 `git diff --name-only` 的每个文件及未跟踪的 `tests/helpers/desktop-browser-css.ts`，用 `cmp -s` 断言与主仓工作区同名文件逐字节一致；若任何一个不一致，先把该文件复制到 `E/cleanup/worktree-head-unique/` 并记录 SHA-256 备份（已实测 13 个修改文件与该 helper 全部 `cmp -s` 相同，预期走 0 差异路径）。
   - 用 `lstat` 断言其 `node_modules` 是**符号链接**（已实测指向主仓 `node_modules`，只删链接本身不会删目标目录；若不是符号链接则停止清理并报错，不强行删目录）。
   - 核对 detached HEAD 为 `9a3ffe05c915190204f893b2a4a7206a97df4eac` 后执行 `git worktree remove --force release/.analysis/worktree-head`（不用 `rm -rf` 删 worktree 目录）。
   - 如需 prune：先 `git worktree prune --dry-run -v` 保存输出并断言不含任何 `.claude/worktrees` 路径，再执行；不硬编码剩余 worktree 数量，而是断言清理后 worktree 路径集合 == 清理前集合 − `{<abs>/release/.analysis/worktree-head}`。
5. 修复本地 Linux VM 后端指针：
   - 核对 `.tools/accept-local-020/media/jammy-server-cloudimg-amd64.img` SHA-256 == `9d01286c70ac21a4ba3753e207d972644c4da213d1e71daa26e5544e94a25c91`（等于 `media/linux-image.sha256`）。
   - 记录两个 qcow2 的 `qemu-img info` 与文件字节数；确认 `lsof` 无进程打开它们。
   - 执行 `/opt/homebrew/bin/qemu-img rebase -u -F qcow2 -b $HOME/Projects/shakeink-desktop/.tools/accept-local-020/media/jammy-server-cloudimg-amd64.img .tools/accept-local-020/linux/disk.qcow2`，然后 `/opt/homebrew/bin/qemu-img check .tools/accept-local-020/linux/disk.qcow2` 必须退出码 0；两个 qcow2 文件大小与 virtual size 不变。
6. 清理目录本体：断言 `git ls-files release dist out .next` 为空（0 跟踪文件）。用 Node/Python 逐项删除 `release/` 内所有内容（含 `.analysis`、`.staging`、`.DS_Store` 等隐藏项，保留空目录 `release/`）以及主仓 `.next/`、`dist/`、`out/`（全部已确认为 Git 忽略构建产物；realpath 校验这四个路径都直接位于仓库根直下，拒绝符号链接替换路径）。
7. 清理后断言：`release/` 存在且为空目录；`git rev-parse HEAD master` 不变；`git status --short` 集合与清理前完全一致；`git diff` 与 `git diff --cached` SHA-256 与清理前完全一致；非 `release` worktree 集合不变；`.tools` 两个 qcow2 大小与 `qemu-img info` virtual size 不变且 `qemu-img check` 通过；记录释放后 `df -h` 可用空间到 `E/cleanup.log`。主仓后续不运行 `generate`/`build`/`test`/`package`（全部在 `W` 隔离树执行），因此主仓 `dist/`、`out/` 保持不存在也不影响测试与交付。

## 3. 阶段 1：TDD 实现与独立代码审核

### 3.1 主仓文件改动白名单（只改下列文件，不改业务逻辑）

除 docs/703 已在工作区的改动外，本批只新增/修改下列文件：

1. `electron-builder.config.cjs`：在顶层增加 `appImage: {compression: 'xz'}`（不修改 `mac`/`win`/`linux` target、`dmg` 格式、`asar`、其他压缩参数）。SLIM-U14 追加在 `tests/unit/packaging-config.test.ts`（SLIM-U01 所在文件，自动纳入 `npm run test:package`；不改既有断言）。
2. `scripts/packaging-slimming.mjs`（703 新增未跟踪文件，本批在其上修复 musl 识别规则，对应第 2 轮审核 RB1）：新增导出纯函数 `muslPackageName(name)` 并修改 `keepsOptionalPackage`。规则如下（macOS/Windows 因 `libcDecision.applied === false` 首行返回 `true`，行为零改变）：
   ```js
   export function muslPackageName(name) {
     if (typeof name !== 'string' || !name) return false
     const base = name.slice(name.lastIndexOf('/') + 1)
     return /linuxmusl-/.test(base) || /linux-.+-musl$/.test(base)
   }

   export function keepsOptionalPackage(metadata, {targetPlatform, hostLibc}) {
     if (!libcDecision({targetPlatform, hostLibc}).applied) return true
     const libc = metadata?.libc
     if (Array.isArray(libc) && libc.length > 0) return libc.includes('glibc')
     return !muslPackageName(metadata?.name)
   }
   ```
   事实依据（已复核）：`package-lock.json` 中全部 17 个 musl 包条目均无 `libc` 字段（`libc === undefined`），本机 `node_modules` 对应包的 `package.json` 同样无 `libc` 字段；`@npmcli/arborist` `shrinkwrap.js` 的 `pkgMetaKeys` 含 `libc`，有字段才会入 lock。真实 musl 包名如 `@img/sharp-libvips-linuxmusl-x64`、`@img/sharp-linuxmusl-x64`、`@napi-rs/canvas-linux-x64-musl` 均被 `muslPackageName` 命中；glibc 包 `@img/sharp-linux-x64`、`@img/sharp-libvips-linux-x64`、`@napi-rs/canvas-linux-x64-gnu` 不命中。既有 `SLIM-U05` 断言保持原样不改且继续通过（`{os:['linux']}`、`{}`、`{libc:[]}`、`{libc:'musl'}` 的 `name` 为空或非字符串，走 `muslPackageName` 返回 `false` → 保留 `true`）。新增 `SLIM-U05b` 追加在 `tests/unit/package-slimming.test.ts`（不改既有行），覆盖 RB1 审核列出的全部真值组合与真实 `optionalDependencies` 裁剪场景。
3. 新增 `scripts/release-guest-accept.mjs`：单文件自包含，只静态 import `node:*`；通过 `--driver-root` 以 `createRequire(join(driverRoot, 'package.json'))` 加载外部 `playwright`；不依赖 GitHub 环境变量，可单文件拷到任意来宾运行。必须有 `isMain` 守卫：
   `if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(...)`（`main()` 自身处理报告与 `process.exitCode`，外层不再二次覆盖写报告）。顶层只导出纯函数（§3.3.1 清单），导入时不执行 CLI、不退出进程、不写文件。
4. 新增 `scripts/verify-packaged-pdf-synthetic.mjs`：单文件双模式（默认模式复制 `appRoot` 到临时副本、生成合成 PDF、spawn 自身 `--child` 子进程、做资源哈希与结果核验；`--child` 仅在 `main()` 内严格校验内部参数与 `--token` 前缀后进入）。同样必须有 `isMain` 守卫与纯函数导出（`recursiveRelativeFiles` 等）。报告文件单次 `writeFile`（失败分支也只写一次到目标结果路径，先收集完 JSON 对象再统一写），输出目录由脚本自行 `mkdir({recursive:true})`。
5. 测试文件：
   - 新增 `tests/unit/release-guest-accept.test.ts`、`tests/unit/packaged-pdf-synthetic.test.ts`；
   - `tests/unit/packaging-config.test.ts` 追加 `SLIM-U14`；
   - `tests/unit/package-slimming.test.ts` 追加 `SLIM-U05b`。
   既有所有测试断言不删除、不改宽、不跳过。
6. 主仓 `.mjs` 导出函数补简洁 JSDoc 参数类型（参照 703 `runtime-dependencies.mjs` 风格，不使用会触发严格类型冲突的复杂类型表达式；纯 JS 内部变量按需加 JSDoc 或保持 `checkJs: false` 可推断类型——`tsconfig.json` 为 `allowJs: true, checkJs: false`，`.mjs` 不被 `include` 匹配，仅当 `.ts` import 时读取导出签名，必要时在导出函数参数上用宽松但准确的 `@param {any}`/结构类型避免隐式 any 报错——实测 `tsc` 若报隐式 any 再补精确 JSDoc 直到本批文件 0 新增类型错误）。新 `.ts` 测试自身必须类型正确。
7. 宿主专用编排脚本（本地 QMP 分阶段驱动、Actions 轮询、证据回收）放在 `E/drivers/`（不进 `S`、不进程序包）；其中可复用的纯函数（`qmpKeySequence`、`encodePngFromRgba` 等）放在 `release-guest-accept.mjs` 导出以便单测覆盖。

### 3.2 TDD 与测试执行位置

- 主仓只编辑 §3.1 白名单内源码/测试文件；**所有测试运行都在 `W/test-new` 隔离树内**执行，主仓不运行测试或构建：
  - 准备 `W/test-new`：`git archive HEAD | tar -x -C W/test-new`（目标为新建空目录）后把主仓当前非忽略非 `docs/` 改动源文件/测试复制进去（`git diff --name-only HEAD -- . ':!docs'` 列表 + §3.1 新文件）；`/bin/cp -Rc node_modules W/test-new/node_modules` 克隆依赖（若 `cp -Rc` 报错则先删除不完整目标目录再用 `/bin/cp -R` 重拷）。核对 `package-lock.json` 与 `HEAD` 无差异（已核实无改动）。
  - 在 `W/test-new` 内（子 shell `(cd /tmp/shakeink-slim-release-20261225/test-new && umask 022 && export PATH=$HOME/.nvm/versions/node/v24.18.0/bin:$PATH && ...)`）依次执行：`npm run generate`、`npm run generate:test`、`npm run build:ui`、`npm run build:desktop`、`node --input-type=module -e "import('./scripts/prepare-package-resources.mjs').then(m=>m.preparePackageResources(process.cwd()))"`。确保 `dist/`、`out/`、`prisma/empty-database.*`、`runtime-licenses/`、`src/generated`、`tests/generated` 齐全。
  - 每次修改主仓文件后同步对应文件到 `W/test-new` 再跑测试。
- **TDD 顺序**：
  1. 先在主仓写 §3.1 的新增/追加测试（含 `SLIM-U05b`、`SLIM-U14`、两个新测试文件）以及被测脚本的**最小导出骨架**（每个导出函数存在且抛 `Error('NOT_IMPLEMENTED')`，配置 `appImage` 暂不加入；`muslPackageName` 骨架也抛 `NOT_IMPLEMENTED`，而 `keepsOptionalPackage` 暂保持原 703 实现以便 `SLIM-U05` 旧用例在 RED 轮照常运行）。骨架同步到 `W/test-new` 后运行定向测试，确认新增断言用例按预期失败（失败原因为 `NOT_IMPLEMENTED` 或 `appImage` 断言不等，而非测试文件语法/import 错误），记录 RED TAP 到 `E/tdd/red-round1.tap`。
  2. 再在主仓写入 §3.3/§3.4/`packaging-slimming.mjs` 真实实现与 `appImage.compression: 'xz'`，同步到 `W/test-new` 重跑全部相关测试至 **GREEN（0 失败）**，保存 `E/tdd/green-round1.tap` 及后续回归轮次日志。
- 独立子代理 code review：GREEN 后启动只读子代理（`subagent_type: explore`，具备 Bash 可读源码、执行只读检查）审核本批全部代码/测试/配置/脚本改动（含 `packaging-slimming.mjs` musl 修改）。审核原文落盘 `04-code-review.md` 并附主代理逐条处置；所有需修复项修复并补测试后重跑至 GREEN。冻结 `S` 前冻结源码快照，之后不再修改源码（若后续构建/验收暴露源码缺陷必须改源码，则修改后重跑相关测试、重新冻结新 `S` 并重新出全部受影响包，旧包与旧哈希作废披露）。

### 3.3 `release-guest-accept.mjs` 详细规格（与 `03-tests.md` 一一对应）

#### 3.3.1 CLI 与纯函数契约（非法参数退出码 2，不写假报告）

CLI 支持 `--key value` 与 `--key=value` 两种形式；未知 flag、重复 flag、缺参数值、位置多余参数一律抛带 `exitCode: 2` 的 Error（`main()` 在尚未初始化报告对象前遇到参数解析错误直接设 `process.exitCode = 2` 并不写验收报告）。

必需参数：
- `--target` ∈ `{mac-arm64, mac-x64, win-x64, linux-x64}`；
- `--installer`（安装包/DMG 路径）；
- `--executable`（实际要运行的可执行文件路径，启动与断言统一用 `launchPath = await realpath(--executable)`）；
- `--evidence`（证据输出目录）；
- `--expected-sha256`（64 位 hex，转 `.toLowerCase()` 后断言匹配 `/^[0-9a-f]{64}$/`）；
- `--source-commit`（40 位 hex，统一 `.toLowerCase()`）；
- `--driver-root`（含 `node_modules/playwright` 的目录）。

可选参数：
- `--baseline-executable`（基线可执行文件路径）；
- `--pairs`（默认 `5`；必须为**奇整数且 ≥3**，否则退出码 2；无基线时同样以 `--pairs` 为全新内存样本次数）；
- `--max-median-kib`（默认 **`983040`** = 960 MiB）、`--max-single-kib`（默认 **`1146880`** = 1120 MiB）：必须为正整数。阈值调整理由（测量前冻结声明）：在 clean macOS 基线 ~727 MiB 上为 Windows/Linux 字体与桌面/系统差异预留约 +32% 中位裕量（960 MiB）与单次峰值上限（1120 MiB），同时两者仍显著低于宿主机内存受压时实测的 ~1.18 GiB 工作集；正式验收（CI 与本地）一律不传这两个覆盖项，测量后不得改阈值重测冒充通过。
- `--ready-timeout-ms`（默认 `90000`；本地 TCG Linux 正式验收传 `180000`——只放宽等待时间，不放宽任何断言；必须为正整数）。
- `--ci-source-commit`（可选，40 位 hex；提供时要求 `--source-commit` 与之相等）。

导出纯函数精确契约（全部无闭包外部状态或纯参数输入，供 `tests/unit/release-guest-accept.test.ts` 直接 import 测试）：

本节另明确导出并由脚本/宿主工具真实调用的纯函数：`parseMeminfo`、`parseProcStatPpid`（§3.3.5 Linux `/proc` 树解析真实调用）、`encodePngFromRgba`、`ppmToPng`、`countSharpCacheEntries`、`shQuote`、`wfPath`（宿主轮询器 `E/drivers/gh-poll.mjs` 从本模块 import 复用）；其中 `parseProcStatPpid(text)` 算法为：非字符串或无 `)` 抛 Error，取 `lastIndexOf(')')` 后子串 `.trim().split(/\s+/)` 的 `tokens[1]` 转 Number，非整数或负数抛 Error。`makeIdentitySummary` 为模块内辅助函数（报告各 `identitySummary` 由它统一生成 8 键）。

1. `parseArgs(argv)` -> 规范化 options 对象（含默认参数值；`pairs` 为奇整数 ≥3；`maxMedianKiB`/`maxSingleKiB`/`readyTimeoutMs` 为正整数；hex 格式小写归一；所有失败抛 `exitCode: 2` 的 Error）。`targetSpec(target)` -> `{target, platform, arch, version: '0.2.0'}`：`mac-arm64`→`darwin/arm64`、`mac-x64`→`darwin/x64`、`win-x64`→`win32/x64`、`linux-x64`→`linux/x64`。
2. 内部辅助函数 `mid(sorted)`（不导出或作为内部函数）：输入已按 `(a,b)=>a-b` 升序排序的非空数组，长度为奇数返回中间元素，长度为偶数返回 `sorted[m/2 - 1]` 与 `sorted[m/2]` 的算术平均（`(a+b)/2`）。
3. `median(values)`：要求非空数组、长度为奇数、元素全为有限数值，否则抛 Error；`s = [...values].sort((a, b) => a - b)`，返回 `s[(s.length - 1) / 2]`（奇数下为原始整数样本，无舍入）。
4. `tukeyHinges(values)`：要求非空数组、奇数长度 `n >= 3`、元素全为有限数值，否则抛 Error；`s = [...values].sort((a, b) => a - b)`，`m = (n - 1) / 2`；`q1 = mid(s.slice(0, m))`、`med = mid(s)`（奇数下等于 `s[m]`）、`q3 = mid(s.slice(m + 1))`、`iqr = q3 - q1`；返回 `{q1, median: med, q3, iqr}`。固定单测真值：`tukeyHinges([10, 20, 30, 40, 50])` 返回 `{q1: 15, median: 30, q3: 45, iqr: 30}`；`tukeyHinges([10, 20, 30])` 返回 `{q1: 10, median: 20, q3: 30, iqr: 20}`（半段长度 1 走 `mid` 不触发偶数错误）。
5. `summarizeSamples(values)`：校验与 `median` 相同的奇数非空约束（`n >= 1`；当 `n >= 3` 时 `q1/q3/iqr` 用 `tukeyHinges`，当 `n === 1` 时 `{q1: v, median: v, q3: v, iqr: 0}`——正式样本均为 5 或奇数 ≥3，此处把 `n === 1` 边界写死消除歧义；正式门禁 `evaluateMemoryGate` 额外要求 `n >= 3`）-> `{n, min: s[0], q1, median: med, q3, max: s[s.length - 1], iqr}`。
6. `evaluateMemoryGate({newSamplesKiB, baselineSamplesKiB = null, maxMedianKiB = 983040, maxSingleKiB = 1146880})`：
   - 校验 `newSamplesKiB` 为奇数长度 `n >= 3`、元素为有限正数，`maxMedianKiB`/`maxSingleKiB` 为正数；若有基线，`baselineSamplesKiB` 长度必须等于 `newSamplesKiB.length` 且元素为有限正数，否则抛 Error。
   - `newMedianKiB = median(newSamplesKiB)`，`newMaxKiB = Math.max(...newSamplesKiB)`；`medianOk = newMedianKiB <= maxMedianKiB`，`singleOk = newMaxKiB <= maxSingleKiB`。
   - 无基线：`baselineCompared: false`、`baselineOk: true`（表示该子项不作为失败条件）、`baselineMedianKiB: null`、`pairedMedianDiffKiB: null`、`regressed: null`、`pairDiffStats: null`、`baselineStats: null`。
   - 有基线：`pairDiffs = newSamplesKiB.map((v, k) => v - baselineSamplesKiB[k])`，`pairedMedianDiffKiB = median(pairDiffs)`，`baselineMedianKiB = median(baselineSamplesKiB)`；**唯一退化判定式**：`regressed = (pairedMedianDiffKiB > baselineMedianKiB * 0.02) && (pairedMedianDiffKiB > 16384)`；`baselineOk = !regressed`。边界：恰好等于 `baselineMedianKiB * 0.02` 或恰好等于 `16384` 均不算 `regressed`（严格 `>`），两个条件必须**同时严格大于**才退化。
   - 返回 `{passed: medianOk && singleOk && baselineOk, medianOk, singleOk, baselineCompared, baselineOk, regressed, newMedianKiB, newMaxKiB, baselineMedianKiB, pairedMedianDiffKiB, thresholds: {maxMedianKiB, maxSingleKiB}, newStats: summarizeSamples(newSamplesKiB), baselineStats: baselineSamplesKiB ? summarizeSamples(baselineSamplesKiB) : null, pairDiffStats: baselineSamplesKiB ? summarizeSamples(pairDiffs) : null}`。
7. `checkRuntimeIdentity(actual, spec, launchPath, pid)`：按 §3.3.3 表断言全部条件（含 `pid !== undefined` 时 `actual.pid === pid`），不通过抛 AssertionError，通过返回 `true`（或规范化摘要对象，测试断言返回值与无抛错行为固定）。
8. `parseSmapsRollup(text)` -> `{pssKiB, rssKiB, privateCleanKiB, privateDirtyKiB}`：逐行匹配 `/^(Pss|Rss|Private_Clean|Private_Dirty):\s+(\d+)\s+kB$/` 解析整数；字段缺失时为 `null`。`parseMeminfo(text)`（也导出，供 `/proc/meminfo` 用）-> `{memTotalKiB, memAvailableKiB, swapTotalKiB, swapFreeKiB}`（同规则正则解析 `MemTotal`/`MemAvailable`/`SwapTotal`/`SwapFree`）。
9. `parseProcMapsPaths(text)` -> `{rawCount, paths}`：`text.split('\n')` 过滤非空行，每行取第 6 列起的路径（`line.trim().split(/\s+/).slice(5).join(' ')`——文件路径含空格时仍拼回完整路径），去除末尾 `' (deleted)'` 后仅保留以 `/` 开头的路径，去重排序返回 `paths` 数组（`rawCount` 为输入非空行数）。
10. `encodePngFromRgba(width, height, rgbaBytes)` -> `Buffer` 与 `makeSolidPng(width, height, rgba)` -> `Buffer`：`encodePngFromRgba` 校验 `rgbaBytes.length === width * height * 4`，用纯 `node:zlib` `deflateSync` + 自实现 CRC32（标准 IEEE 802.3 多项式 `0xEDB88320` 查表法）生成 PNG 签名 + `IHDR`（bit depth 8、color type 6 RGBA、compression 0、filter 0、interlace 0）+ `IDAT`（每行前置 filter byte `0` 后接该行 RGBA 像素）+ `IEND`；`makeSolidPng` 构造纯色 `rgba` 填充的 `width*height*4` Buffer 后调用 `encodePngFromRgba`。单测用 `sharp` 解码 40×60 PNG 验证宽高与四角像素颜色一致；另用 `encodePngFromRgba` 对构造的 2×1 RGBA 数据编码后用 `sharp` 读 raw 像素验证逐字节相等。`ppmToPng(ppmBuffer)`（也导出）解析 P6 PPM 头（跳过 `#` 注释行与任意空白 token：`P6`、`width`、`height`、`maxval=255`），把 RGB 像素扩为 RGBA 后调 `encodePngFromRgba`（单测构造小 P6 样本验证）。
11. `findSharpNativeModules(paths, {platform, arch})` -> 命中 sharp 原生绑定或 libvips 的路径数组（去重）：`platform`/`arch` 为参数形式以匹配目标平台命名（即使函数在 mac 单测中也能模拟测 Windows/Linux 路径）：当 `paths[i]` 为字符串且满足任一正则即命中——`/libvips/i.test(p)`，或 `/sharp-(?:darwin|win32|linux)-[a-z0-9]+\.(?:node|dll|so|dylib)(?:\.|$)/i.test(p)`，或 `/[/\\]sharp[/\\][^/\\]+\.node$/i.test(p)`；大小写不敏感。单测覆盖 macOS 的 `libvips-cpp.8.17.3.dylib` 与 `sharp-darwin-arm64.node`、Windows 的 `C:\\...\\libvips-42.dll` 与 `C:\\...\\sharp-win32-x64.node`、Linux 的 `.../libvips.so.42` 与 `.../sharp-linux-x64.node` 正例，以及 Electron Framework、`icudtl.dat`、字体文件、`/node_modules/sharp/lib/index.js`（`.js` 不命中）等反例。注意 Windows libvips 若静态链接进 `.node`（DLL 列表只有 `sharp-win32-x64.node`），`sharp-win32-x64.node` 命中使 `findSharpNativeModules` 长度 > 0 即代表 sharp 原生绑定已加载（报告文字与此口径一致）。
12. `hasSystemModulesPositiveControl(sharedObjects)`：`Array.isArray(sharedObjects)` 且 `sharedObjects.length > 20` 且 `sharedObjects.filter(p => typeof p === 'string' && /ntdll\.dll|kernel32\.dll|libc\.so|libsystem/i.test(p)).length >= 1` 时返回 `true`，否则 `false`。单测覆盖：Linux 形态（25 个 `.so` 路径，其中仅 `/lib/x86_64-linux-gnu/libc.so.6` 命中基库正则）返回 `true`；macOS 形态（仅 `libSystem.B.dylib` 命中）返回 `true`；Windows 形态返回 `true`；空数组、长度 ≤ 20、25 条无基库路径均返回 `false`。
13. `countSharpCacheEntries(cacheKeys)`（**函数体自包含、不引用模块外层变量**，可直接单测）：```js
    function countSharpCacheEntries(cacheKeys) {
      return cacheKeys.filter(k => typeof k === 'string' && k.replaceAll('\\', '/').includes('/node_modules/sharp/')).length
    }
    ```

    上述 `countSharpCacheEntries` 函数体不引用模块外层变量，单测断言 Windows 键 `['C:\\app\\node_modules\\sharp\\lib\\index.js', 'C:\\app\\node_modules\\other\\x.js']` 结果 `=== 1`，mac/Linux 正斜杠路径同样正确。
14. `sumTreeMetrics(entries)`：输入 `{workingSetKiB?, privateKiB?, pssKiB?}` 对象数组（每项对应一个 OS 进程采样），输出 `{processCount: entries.length, workingSetKiB: sum(workingSetKiB||0), privateKiB: sum(privateKiB||0), pssKiB: sum(pssKiB||0)}`（纯函数，单测验证求和）。
15. `inspectAppImageSquashfsHeader(buffer)`：输入 `.AppImage` 文件前 **4 MiB**（`4 * 1024 * 1024`）字节 `Buffer`（长度不足 1 MiB 直接抛 Error）。先断言 `buffer.toString('latin1', 0, 4) === '\x7fELF'`（ELF magic 字节 `0x7f,'E','L','F'`）、`buffer[4] === 2`（ELFCLASS64）、`buffer.readUInt16LE(18) === 0x3e`（EM_X86_64）、`buffer.toString('latin1', 8, 11) === 'AI\x02'`（AppImage Type 2 魔数，字节 8–10）。然后用 `needle = Buffer.from('hsqs', 'latin1')` 做逐字节 `indexOf` 循环扫描（从 `pos = 0` 开始；每次候选位置检查 `pos + 64 <= buffer.length`，不满足即停止搜索抛 Error；对候选读取 `compression = buffer.readUInt16LE(pos + 20)`、`blockSize = buffer.readUInt32LE(pos + 12)`、`sMajor = buffer.readUInt16LE(pos + 28)`，仅当 `sMajor === 4 && compression >= 1 && compression <= 7 && blockSize >= 4096 && blockSize <= 1048576 && (blockSize & (blockSize - 1)) === 0` 时认定找到超级块并返回 `{compression, compressionName: compression === 4 ? 'xz' : compression === 1 ? 'gzip' : String(compression), blockSize, superblockOffset: pos}`，否则 `pos = buffer.indexOf(needle, pos + 1)` 继续）。找不到符合条件超级块抛 Error。另导出 `evaluateAppImageXzHeader(buffer)` 返回 `{passed: header.compression === 4 && header.blockSize === 1048576, ...header}`（内部调 `inspectAppImageSquashfsHeader`，魔数非 AppImage 时抛错）。单测用构造 Buffer 覆盖：`xz + 1048576` 通过、`gzip + 1048576` 返回 `passed:false`（compression 1）、`xz + 65536` 块返回 `passed:false`、非 `hsqs` 魔数/非 ELF 抛错、超级块位于**非 4096 整数倍偏移**（如偏移 12345 或 runtime 非对齐长度处）也能被 `indexOf` 找到。正式包验收一律要求 `evaluateAppImageXzHeader` 的 `passed === true`。
16. `qmpKeySequence(text)`：把输入字符串逐字符映射为 `send-key` 调用序列的数组，返回元素为「一次 `send-key` 的 `keys` 数组」的二维数组（每个元素形如 `[{type:'qcode',data:'x'}]` 或组合键两元素数组 `[{type:'qcode',data:'shift'},{type:'qcode',data:'semicolon'}]`）。**所有 `qcode` 取值已于 2026-12-25 在本机 `qemu-system-aarch64` 用 `-machine none -nodefaults` 的 `query-qmp-schema` 实测确认属于 `QKeyCode` 枚举**（`semicolon`、`5`、`0`、`9`、`shift`、`meta_l`、`spc`、`dot`、`minus`、`slash`、`backslash`、`ret`、`esc`、`equal` 均合法，`equal` 在列表中实测见 `equal`）：
    - 小写字母 `a`–`z` 与数字 `0`–`9`：`[{type:'qcode', data: ch}]`；大写字母 `A`–`Z`：转对应小写并加 shift（两键同数组 `[{data:'shift'}, {data: lower}]`）。
    - 空格 `spc`、`.` `dot`、`-` `minus`、`_` `shift+minus`、`/` `slash`、`\` `backslash`、`:` `shift+semicolon`、`;` `semicolon`、`%` `shift+5`、`(` `shift+9`、`)` `shift+0`、`=` `equal`、`+` `shift+equal`（`equal` 与 `semicolon` 均已包含在本机 QMP schema 实测返回的合法键码集合中）。
    - 映射表外字符直接抛 Error（绝不静默丢字符）。
    - 本地 Win11 固定 Run 命令（纯小写）：`cmd /c for %d in (D E F G H I J K L) do if exist %d:\v.cmd call %d:\v.cmd` 中的大写 `D` 到 `L` 会被映射为 shift+字母，输入到 Run 框后仍显示大写字母盘符——更简洁做法是把盘符列表写成**小写 `d e f g h i j k l`**（Windows 盘符不区分大小写，`%d` 循环变量小写 `%d` 在 `for %d in (d e ...)` 中 `for` 变量名大小写敏感但 `if exist %d:\...` 引用同一个 `%d` 一致即可；**统一命令全小写、连 `%d` 也全小写**：`cmd /c for %d in (d e f g h i j k l) do if exist %d:\v.cmd call %d:\v.cmd`——这样命令里没有任何大写字母，全部单字符无需 shift，只有 `%`、`(`、`)`、`\`、`/` 五类组合/单键，全部走明确 shift 映射且键数最少、截图核对最直观）。采用这条**全小写 Run 命令**作为唯一命令文本（`qmpKeySequence` 仍完整实现上述大写映射并单测，但正式命令只用全小写版本减少组合键数）。单测逐字符断言该全小写 Run 命令每个字符都在映射表内、每个输出元素的 `type === 'qcode'` 且 `data` 属于实测合法 `QKeyCode` 集合。

#### 3.3.2 第 1 步：来宾与安装包身份核验

- `targetSpec(target)` 给出 `platform`/`arch`：断言 `process.platform === spec.platform` 且 `process.arch === spec.arch`（mac-arm64 darwin/arm64、mac-x64 darwin/x64、win-x64 win32/x64、linux-x64 linux/x64）。
- 采集 `os-info.json` 内容（也内嵌到 `guest-accept.json.guest`）：
  - 公共：Node 版本（`process.version`）、脚本启动时间 `startedAt`（UTC ISO）、`os.cpus().length`、`os.totalmem()`、`os.freemem()`、`os.type()`、`os.release()`、`process.arch`。不记录主机名。
  - macOS：`sw_vers` 文本、`uname -m`、`sysctl -n hw.optional.arm64`、`sysctl -n machdep.cpu.vendor`（失败记 `{error}` 不崩溃）、`sysctl -in sysctl.proc_translated`（保留 `-i` 参数，记录退出码与 stdout）、`sysctl -n hw.ncpu`、`sysctl -n hw.memsize`。硬断言：`mac-arm64` 要求 `uname -m === 'arm64'`、`hw.optional.arm64` trim 后 `=== '1'`、`proc_translated` 退出码 0 且 stdout trim `=== '0'`；`mac-x64` 硬断言 `uname -m === 'x86_64'`、`machdep.cpu.vendor` trim `=== 'GenuineIntel'`、`proc_translated`（`sysctl -in` 退出码 0 时取其 trim 值，非 0 退出码视为 absent 记 `null`）在 `null` 或 `'0'` 范围内（非 Rosetta 翻译），公式与 `release-020-target.yml` 判定块一致（原判定要求 `translated` 状态码逻辑：旧 workflow `:156-158` 用 `translated=$(sysctl -in sysctl.proc_translated) || status=$?` 后 `test "$status" = 0`，Intel 上 `-i` 使未知 oid 也返回 0 且输出为空 -> 本批断言 `translatedExitCode === 0 && (stdoutTrim === '' || stdoutTrim === '0')`，与旧 Intel 实测字段不存在输出为空的情形兼容且排除翻译值 1——在报告中写清此公式）。
  - Linux：`/etc/os-release` 解析 `ID`、`VERSION_ID`、`PRETTY_NAME`、`uname -m`（硬断言 `=== 'x86_64'`）、`parseMeminfo` 的 `memTotalKiB`/`memAvailableKiB`/`swapTotalKiB`/`swapFreeKiB`；记录 `ID`、`VERSION_ID`（预期 `ubuntu` / `'22.04'`，报告列出实际值）。
  - Windows：通过 `runPowerShell(script)` helper（内部 `spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {encoding: 'utf8', timeout: 60000})`，避免代码页/引号转义问题）执行 `Get-ComputerInfo -Property OsName,OsVersion,OsArchitecture,CsSystemType,CsNumberOfLogicalProcessors,CsTotalPhysicalMemory | ConvertTo-Json -Compress`，解析 JSON 写入 `os-info.json`。所有平台的 `os-info.json` 顶层均写 `osArchNote` 字段：Windows 上当 `OsArchitecture` 或 `CsSystemType` 字符串包含 `'ARM64'` 时写 `'ARM64 Windows OS running x64 package via OS emulation'`，否则写 `'x64 Windows OS running x64 package natively'`；macOS/Linux 上固定为 `null`。`guest-accept.json.guest` 内嵌同一 `osArchNote` 值。
  - PE 头检查（纯函数 `readPeMachine(filePath)` 读文件头：`MZ` 检查 + `uint32LE` 偏移 60 得 PE 头偏移 + 断言该处 4 字节为 `PE\0\0` + `readUInt16LE(peOffset + 4)` 得 machine）：
    - 全平台记录 `executablePeMachine`（mac 为 Mach-O 文件头非 PE 时不调 `readPeMachine`，mac 改用 `lipo -archs`/`file` 或直接记录可执行 Mach-O 首 4 字节魔数；`readPeMachine` 仅在 Windows 执行）。
    - Windows 硬断言 **`launchPath`（安装后的 `玄印写作.exe`）`executablePeMachine === 0x8664`**；对 **`installerPath`** 只断言存在 `MZ` 头与 `PE\0\0` 签名并记录 `installerPeMachine`（允许 `0x014c` 32 位 NSIS stub 或 `0x8664`，**不对安装器 PE machine 断言 `0x8664`**，与 `release-vm-artifact.mjs:54-55` 注释一致）。
- 安装包与可执行文件路径/哈希规则：
  - `installerPath = await realpath(--installer)`，`lstat` 断言为普通文件；流式计算 `installerSha256` 与字节数 `installerSize`，断言 `installerSha256 === expectedSha256`。
  - `launchPath = await realpath(--executable)`，`lstat` 断言为普通文件。
  - **仅 Linux**：计算 `executableSha256 = sha256(launchPath)` 并断言 `executableSha256 === installerSha256`（无论同路径还是复制路径均成立）。
  - **Windows / macOS**：不断言 `installerSha256` 与 `launchPath` 文件哈希相等（NSIS 安装包 ≠ 安装后 exe；DMG ≠ app 内二进制）。
  - **仅 Windows 额外断言**：`path.join(path.dirname(launchPath), 'resources', 'app', 'package.json')` 存在且 JSON `version === '0.2.0'`；外部包装器已断言安装目录是安装前不存在的新目录，来宾脚本把该目录路径与 `package.json` 版本写入报告。
- Linux 预检：执行 `unshare -Ur true` 断言退出码 0（记录到 `os-info.json` 的 `usernsUnshareOk: true`）；原因：`package-desktop.mjs` 删除 setuid `chrome-sandbox` 后依赖 user namespace，AppImage `AppRun` 在 `unshare` 失败时会自动追加 `--no-sandbox`（`appImageUtil.js`）。若 `unshare` 失败则直接失败退出（绝不加 `--no-sandbox` 绕过）。macOS/Windows 不执行该命令。

#### 3.3.3 `checkRuntimeIdentity` 精确公式表（照抄 `release-vm-smoke.mjs`）

`identity` 来自 `app.evaluate(({app, BrowserWindow}) => { const main = BrowserWindow.getAllWindows().find(w => w.webContents.getURL() === 'shakeink://app/') ?? BrowserWindow.getAllWindows()[0]; return {platform: process.platform, arch: process.arch, version: app.getVersion(), packaged: app.isPackaged, executable: process.execPath, appPath: app.getAppPath(), image: process.env.APPIMAGE, appDir: process.env.APPDIR, pid: process.pid, sandbox: main?.webContents.getLastWebPreferences().sandbox, visible: main?.isVisible(), sandboxDisabled: app.commandLine.hasSwitch('no-sandbox') || process.argv.some(a => /^--no-sandbox(?:=|$)/.test(a)), servers: process._getActiveHandles().filter(h => h.constructor?.name === 'Server' && h.listening && h.address()?.port).length}; })`。

| 检查项 | 断言 |
|---|---|
| 固定字段 | `platform === spec.platform`、`arch === spec.arch`、`version === '0.2.0'`、`packaged === true`、`visible === true`、`sandbox === true`、`sandboxDisabled === false`、`servers === 0` |
| pid | `pid !== undefined` 时 `identity.pid === pid`（调用方传 `app.process().pid`） |
| macOS / Windows 可执行路径 | `path.relative(identity.executable, expectedLaunchPath) === ''`（参数中的 `launchPath` 形参即 `expectedLaunchPath = await realpath(当前臂的 executablePath)`，`spawn` 与 `_electron.launch({executablePath})` 都用同一个 realpath 路径） |
| Linux `image` / `appDir` | `identity.image === expectedLaunchPath`；`path.isAbsolute(identity.appDir)`；`path.dirname(identity.executable) === identity.appDir`（不比较 `dirname(identity.executable)` 与 `expectedLaunchPath`） |
| `appPath` | `path.relative(identity.appPath, path.join(path.dirname(identity.executable), spec.platform === 'darwin' ? '../Resources/app' : 'resources/app')) === ''` |

Playwright 事件口径统一：`context.on('weberror', () => result.pageErrors++)`；`page.on('crash', () => result.crashes++)`；`context.on('request', request => { if (/^https?:/i.test(request.url())) result.httpRequests++ })`；`await context.setOffline(true)`。结束时断言 `result.pageErrors + result.crashes + result.httpRequests === 0`（不另挂 `pageerror` 以免与 `weberror` 重复计数）。账号按钮 selector 固定为 `page.getByRole('button', {name: /^账号菜单/, includeHidden: true}).first().waitFor({state: 'attached', timeout: readyTimeoutMs})`；主题对话框 `page.getByRole('dialog', {name: '选择主题', exact: true})` `waitFor({state: 'visible'})`。

#### 3.3.4 第 2 步：普通无参启动（1 次）

- `cwd = mkdtemp(join(await realpath(tmpdir()), 'shakeink-guest-cwd-'))`，`root = join(cwd, 'data')`。
- `spawn(launchPath, [], {cwd, env: launchEnv(root), stdio: 'ignore'})`：`launchEnv(root)` 沿用 `release-vm-smoke.mjs:14-17` 白名单（含 `PATH/HOME/USER/LOGNAME/SHELL/TMPDIR/TMP/TEMP/LANG/LC_ALL/DISPLAY/XAUTHORITY/XDG_*/DBUS_SESSION_BUS_ADDRESS/SYSTEMROOT/SYSTEMDRIVE/WINDIR/COMSPEC/PATHEXT/USERPROFILE/USERNAME/APPDATA/LOCALAPPDATA/PROGRAMDATA/PROGRAMFILES` 等），并设 `SHAKEINK_TEST_ROOT: root`、删除 `ELECTRON_RUN_AS_NODE`/`NODE_OPTIONS`/`NODE_PATH`。
- 轮询 `lstat(join(root, 'shakeink-app.json'))`（`isFile() && size > 0`），每 500ms 一次，上限 `readyTimeoutMs`；若子进程提前 `exit`/`error` 立即失败并记录 `earlyExit`。
- 标记出现后调用 `closeVisibleWindow(child.pid)`（沿用 `release-vm-smoke.mjs:58-111` 三个平台实现：mac Swift `CGWindowListCopyWindowInfo` + `terminate()`，Win PowerShell `MainWindowHandle` + `CloseMainWindow()`，Linux `python3` Xlib `WM_DELETE_WINDOW` + `xdotool search --onlyvisible --pid` 窗口 ≥760×580；execFile 超时 **90 秒** `closeTimeoutMs`），记录 `windowObserved: true`，随后等待进程退出（退出等待超时 **45 秒** `exitTimeoutMs`），断言 `{code: 0, signal: null}`。把 `report.ordinary` 落盘为精确结构 `{windowObserved: true, exit: {code, signal}, forcedCleanup: false, markerName: 'shakeink-app.json', markerBytes}`（`markerBytes` 为首次 `lstat` 观察到 `shakeink-app.json` 非空时的 `size` 整数值，`windowObserved` 取自实际观察布尔变量，`forcedCleanup` 取实际清理标记变量且成功路径为 `false`）。
- 每次启动函数 `finally` 里若子进程仍未退出才做清理性终止并给该样本标 `forcedCleanup: true`；任何 `forcedCleanup: true` 的样本都会使对应阶段断言失败、整轮 `passed` 为 `false`（成功路径绝不强杀）。

#### 3.3.5 第 3 步：内存测量启动（默认 5 对，成对交替顺序固定）

- 若 `--baseline-executable` 提供：`baselineLaunchPath = await realpath(--baseline-executable)`，`lstat` 为普通文件；断言 `baselineLaunchPath !== launchPath`。计算基线可执行文件 SHA-256 `baselineFileSha256` 记录报告；Linux 下硬断言 `baselineFileSha256 !== installerSha256`（防自我对比得出 0 差异假结论）。Mac/Windows 的基线整包哈希由外层 `pre` 核验（§5.5 中基线 DMG SHA-256 硬比对），基线 app 可执行文件另由 `baselineLaunchPath !== launchPath` 与 `checkRuntimeIdentity`（version `0.2.0`、平台/架构匹配）共同约束，防止误把新包当基线。
- 执行序列（`n = pairs`，奇数）：对 `k = 0..n-1`：若 `k` 为偶数执行顺序 `[baseline, new]`，若 `k` 为奇数执行顺序 `[new, baseline]`（`n=5` 时为 `B N | N B | B N | N B | B N`；**这是成对交替序列，文档与报告不称严格 ABBA**）。无基线时只执行 `n` 次新包样本。每次测量返回样本对象后，按臂分别 `push` 到 `newSamplesDetail[]` 与 `baselineSamplesDetail[]`，因此 `newSamples[k]`（`newSamplesDetail[k].workingSetKiB`）与 `baselineSamples[k]`（`baselineSamplesDetail[k].workingSetKiB`）严格对应第 `k` 对，随后 `newSamplesKiB = newSamplesDetail.map(s => s.workingSetKiB)`、`baselineSamplesKiB = baselineSamplesDetail.map(...)`（无基线为 `null`）交给 `evaluateMemoryGate`。
- 单次测量 `measureRun(executablePath, kind, pairIndex)`（`executablePath` 是该臂传入的可执行路径）：
  - `armReal = await realpath(executablePath)`；每次新建独立 `cwd`（`mkdtemp` 于 realpath 后的 `tmpdir()`）与全新隔离 `root = join(cwd, 'data')`。
  - `_electron.launch({executablePath: armReal, args: [], cwd, env: launchEnv(root), chromiumSandbox: true, timeout: readyTimeoutMs})`（`timeout` 直接取 `readyTimeoutMs`：默认 90000，本地 TCG 传 180000）。
  - **launch 返回后立即注册退出 Promise**：`const child = app.process(); const exitPromise = once(child, 'exit')`（`node:events` `once`），避免后续退出时漏监听。
  - `page = await app.firstWindow({timeout: readyTimeoutMs})`；断言 `page.url() === 'shakeink://app/'`；`context = app.context()`，`context.setDefaultTimeout(readyTimeoutMs)`；挂统一事件监听（`weberror`/`crash`/http 计数）；`await context.setOffline(true)`；等主题对话框 visible 与账号按钮 `.first()` attached 记为 ready（**不点击任何按钮、不改主题**，保持纯启动稳定态），记录 `readyMs`。
  - `await page.waitForTimeout(5000)` 后采集：
    - `identity` 与 `locale`（用 §3.3.3 的 `app.evaluate` 读回 `app.getLocale()` 一并放入 identity 对象 `locale` 字段）；调用 `checkRuntimeIdentity(identity, spec, armReal, child.pid)`——**`armReal` 是当前这一臂 realpath 后的可执行路径（新包臂为新路径、基线臂为基线路径），绝不闭包引用外层新包 `launchPath`**。断言 `identity.servers === 0`（已在公式表内）。
    - `workingSetKiB`：`app.getAppMetrics().map(x => ({type: x.type, workingSetKiB: x.memory.workingSetSize, privateKiB: x.memory.privateBytes ?? null}))` 的 `workingSetKiB` 求和（**内存预算与基线差值的唯一判据指标**，与 703 `benchmark-release.mjs` 同口径）；`privateKiB` 各项非 null 时记录求和值供参考，不进阈值公式。
    - `bootstrap` 与数据库查询抽查（新包与基线两臂都执行相同断言保证同口径同负载，抽样放在 5s 采样**之后**执行以免影响内存采样时点！）：
      - 顺序严格为：先完成 `app.getAppMetrics()` 工作集读取与 OS 进程树采样，**再**执行 `page.evaluate` 的 `bootstrap`/`/api/novels` 业务查询抽查（这样 `fetch` 查询不会给工作集测量注入额外瞬时波动）。
      - 抽查断言：`assert.equal(page.url(), 'shakeink://app/')`；`const b = await window.desktop.bootstrap()` 的 `b.models.length === 0`；`fetch('/api/novels')` 返回 `r.ok === true` 且 JSON `Array.isArray(data.novels)`、`data.novels.length === 0`（`novels === 0` 空初始作品，对齐 `release-vm-smoke.mjs:191-193`）；`b.settings.appearance.theme` 为 `'ink'` 或 `'paper'` 记录；新包额外断言 `await realpath(b.dataRoot) === await realpath(root)`（基线臂也执行同样 `dataRoot` 断言，因为基线也传了同一规则的 `root` 隔离目录）。
    - OS 级辅助指标（在工作集读取之后、`bootstrap` 抽查之前采样，辅助值不与工作集阈值混算）：以主进程 PID `child.pid`（已断言等于 `identity.pid`）收集进程树（根 PID + 所有后代 PID）：
      - Linux：一次读 `/proc` 下数字目录的 `/proc/<pid>/stat` 解析 ppid（取**最后一个 `)` 之后**的子串 trim 再按空白切分：第 0 项为 `state`、第 1 项即 `ppid` 整数）→ 建树取根及全部后代 → 对每个 PID 读 `/proc/<pid>/smaps_rollup`（ENOENT 跳过）用 `parseSmapsRollup` 汇总 `treePssKiB`、`treeRssKiB` 及 `treePrivateKiB`（各进程 `privateCleanKiB + privateDirtyKiB` 非 null 项之和），进程数记为 `treeProcessCount`；并用 `parseMeminfo` 计算 `memAvailableKiB` 与 `swapUsedKiB = swapTotalKiB - swapFreeKiB`。Linux 样本的 `osTree` 对象平铺精确含这 6 个键 `{treeProcessCount, treePssKiB, treeRssKiB, treePrivateKiB, memAvailableKiB, swapUsedKiB}`。
      - macOS：一次 `/bin/ps -axo pid=,ppid=` 建树取根及全部后代 → `/bin/ps -o rss= -p <逗号分隔PID列表>` 汇总 RSS KiB 为 `treeRssKiB`、进程数记为 `treeProcessCount`；并 `sysctl vm.swapusage` 正则解析 `used = X M/G` 换算为 `swapUsedKiB`。macOS 样本的 `osTree` 对象平铺精确含这 3 个键 `{treeProcessCount, treeRssKiB, swapUsedKiB}`。
      - Windows：用 `runPowerShell` 一次脚本（内嵌根 PID 数字参数）读取 `Get-CimInstance Win32_Process` 的 `ProcessId`/`ParentProcessId` 建树取根及后代，对每个 PID 用 `Get-Process -Id $id -ErrorAction SilentlyContinue` 取 `WorkingSet64`、`PrivateMemorySize64` 并输出 JSON `{procs:[{workingSetKiB, privateKiB}], freePhysicalKiB}`；Node 侧用 `sumTreeMetrics` 汇总 `treeWorkingSetKiB`/`treePrivateKiB`，进程数记为 `treeProcessCount`，另记 `freePhysicalKiB`。Windows 样本的 `osTree` 对象平铺精确含这 4 个键 `{treeProcessCount, treeWorkingSetKiB, treePrivateKiB, freePhysicalKiB}`。
  - 断言 `pageErrors + crashes + httpRequests === 0`；正常退出：`await app.evaluate(({app}) => { setTimeout(() => app.quit(), 50) }).catch(() => {})` 后 `const [code, signal] = await Promise.race([exitPromise, new Promise((_, rej) => { const t = setTimeout(() => rej(Error('normal quit timeout')), 45000); t.unref() })])` 断言 `{code: 0, signal: null}`，随后 `await app.close().catch(() => {})`（退出后不再因连接关闭报错；清 timer）。`finally` 里只在 `child.exitCode === null && child.signalCode === null` 时做清理终止并标 `forcedCleanup = true`；清理临时 `cwd`（成功路径删除 `cwd`，删除失败记 `cleanupWarning`）。返回样本 `{kind, pairIndex, workingSetKiB, privateMetrics, osTree, readyMs, locale: identity.locale, metrics, identitySummary: {version: identity.version, platform: identity.platform, arch: identity.arch, packaged: identity.packaged, sandbox: identity.sandbox, visible: identity.visible, servers: identity.servers, sandboxDisabled: identity.sandboxDisabled}, exit: {code, signal}, errors: {pageErrors, crashes, httpRequests}, forcedCleanup: false, passed: true}`；任一步失败抛错进入外层 `main` 捕获使整轮失败。
  - 报告内存字段：`report.memory = {newSamples: number[]（KiB 数组）, baselineSamples: number[] | null, newSamplesDetail, baselineSamplesDetail, baselineFileSha256: string | null, gate: evaluateMemoryGate(...), pairs: n}`。

#### 3.3.6 第 4、5、6 步：主题首启/重开、sharp 懒加载+图片处理、语言回退

4. **主题首启与重开**：独立新数据根 `rootTheme`（在新建临时 `cwdTheme` 下）。首启：
   - `_electron.launch({executablePath: launchPath, args: [], cwd: cwdTheme, env: launchEnv(rootTheme), chromiumSandbox: true, timeout: readyTimeoutMs})`，launch 后立即 `exitPromise = once(child, 'exit')`；`page = await app.firstWindow({timeout: readyTimeoutMs})`；统一事件监听 + `context.setOffline(true)`。
   - `dialog = page.getByRole('dialog', {name: '选择主题', exact: true})` `await dialog.waitFor({state: 'visible'})`；`await page.getByRole('button', {name: /^账号菜单/, includeHidden: true}).first().waitFor({state: 'attached'})`；`identity` 断言 + `assert.equal(page.url(), 'shakeink://app/')`。
   - `state = await page.evaluate(async () => { const b = await window.desktop.bootstrap(); const r = await fetch('/api/novels'); const data = await r.json(); return {theme: b.settings.appearance.theme, models: b.models.length, novels: r.ok && Array.isArray(data.novels) ? data.novels.length : null}; })`：断言 `state.models === 0 && state.novels === 0`；若 `state.theme` 为 `'system'`（默认通常 `'paper'`）映射函数 `themeToSelect(theme)` 与 `release-vm-smoke.mjs:42-45` 完全相同：`assert(['ink','paper','system'].includes(theme))`，`theme === 'ink' ? 'paper' : 'ink'`。
   - `radio = dialog.getByRole('radio', {name: theme === 'ink' ? '玄墨' : '宣纸', exact: true})`：`theme` 为要选的目标值（`savedTheme` 暂存 `selected`），未 savedTheme 时 `await radio.click()`（真实鼠标点击）；`await page.waitForFunction(async value => document.documentElement.classList.contains(value) && (await window.desktop.bootstrap()).settings.appearance.theme === value, selected)`；`assert.equal(await radio.isChecked(), true)`（对齐 `release-vm-smoke.mjs:201` 写法）。
   - 截图 `join(evidence, 'vm-first.png')`（`await page.screenshot({path: ...})`）；退出：`await bounded(app.close(), 45000)`（`app.close()` 走正常退出流程，`release-vm-smoke.mjs:206` 原写法）+ `exitPromise` 取 `{code, signal}` 断言 `{code: 0, signal: null}`；断言 `pageErrors + crashes + httpRequests === 0`。
   - 同 `rootTheme` 重开一次：断言 `bootstrap.settings.appearance.theme === selected`，同样 `identity` 断言与 `models === 0`、错误计数为 0，截图 `vm-reopen.png`，`app.close()` 正常退出 `{code: 0, signal: null}`。`finally` 仅在未退出时清理并标失败。
5. **sharp 懒加载与真实图片处理（独立新数据根 1 次）**：
   - Playwright 启动（同隔离规则、`args: []`、`context.setOffline(true)`、统一事件监听）；ready（主题对话框 visible + 账号按钮 attached）后测启动时内部原生状态（**此时尚未做任何图片操作、不 stub 任何模块**）：
     - `beforeRaw = await app.evaluate(() => { const rep = process.report.getReport(); const mod = process.getBuiltinModule('module'); const cache = mod && mod._cache ? mod._cache : null; return {pid: process.pid, sharedObjects: (rep.sharedObjects || []).slice(), cacheKeys: cache ? Object.keys(cache) : []}; })`。
     - 驱动侧用纯函数计算 `sharpCacheEntries = countSharpCacheEntries(beforeRaw.cacheKeys)` 与 `sharpNativeBefore = findSharpNativeModules(beforeRaw.sharedObjects, spec)`；`systemOk = hasSystemModulesPositiveControl(beforeRaw.sharedObjects)`。
     - 断言 `beforeRaw.pid === child.pid`、`systemOk === true`、`sharpNativeBefore.length === 0`、`sharpCacheEntries === 0`。
     - 辅助外部只读检查（独立 try/catch，异常只记 `{auxError}` 不当作 0 模块也不影响主判定）：mac 运行 `/usr/sbin/lsof -p <pid>` 统计含 `libvips` 或 `sharp-` 的行数；Linux 读 `/proc/<pid>/maps` 用 `parseProcMapsPaths` + `findSharpNativeModules` 计算外部命中数；Windows 用 `runPowerShell` 跑 `(Get-Process -Id <pid> -Module | ForEach-Object { $_.FileName }) -join \"\\n\"`（若抛错记 `auxError`）。把 before 辅助结果记为 `auxBefore`（不用于布尔断言）。
   - 生成 PNG：驱动侧用 `makeSolidPng(40, 60, [196, 171, 133, 255])` 写到本次临时 `cwd` 下 `avatar.png`（非项目目录）。
   - 在主进程内做**自恢复一次性替换并校验替换生效**（完整代码，不传函数句柄跨进程）：
     ```js
     await app.evaluate(({ dialog }, filePath) => {
       const original = dialog.showOpenDialog
       const wrapper = async (...args) => {
         dialog.showOpenDialog = original
         return { canceled: false, filePaths: [filePath] }
       }
       wrapper.__shakeinkWasTemporary = true
       dialog.showOpenDialog = wrapper
       if (dialog.showOpenDialog !== wrapper || dialog.showOpenDialog.__shakeinkWasTemporary !== true) {
         throw new Error('dialog.showOpenDialog replacement failed')
       }
     }, avatarPath)
     ```
   - 立即在页面调用 `draft = await page.evaluate(async () => { const r = await window.desktop.chooseAvatar(crypto.randomUUID(), null); return {draftId: r.draftId, width: r.width, height: r.height, bytes: r.bytes, previewDataUrlPrefixOk: r.previewDataUrl.startsWith('data:image/png;base64,')}; })`（**只调这一次，不再调第二次**）；断言 `typeof draft.draftId === 'string' && draft.draftId.length > 0`、`draft.width === 40`、`draft.height === 60`、`draft.bytes > 0`、`draft.previewDataUrlPrefixOk === true`。
   - 检查恢复标记：`restored = await app.evaluate(({ dialog }) => dialog.showOpenDialog.__shakeinkWasTemporary !== true)`，断言 `restored === true`（把变量 `restored` 写入报告，不写死字面量）。
   - 测 `afterRaw`（与 `beforeRaw` 相同 `app.evaluate`）并驱动侧计算：`sharpCacheAfter = countSharpCacheEntries(afterRaw.cacheKeys)`、`sharpNativeAfter = findSharpNativeModules(afterRaw.sharedObjects, spec)`；断言 `hasSystemModulesPositiveControl(afterRaw.sharedObjects) === true`、`sharpNativeAfter.length > 0`、`sharpCacheAfter > 0`。同时记 `auxAfter`（同 `auxBefore` 外部辅助测量，仅记录）。
   - 先计算 `const systemOkBefore = hasSystemModulesPositiveControl(beforeRaw.sharedObjects)` 与 `const systemOkAfter = hasSystemModulesPositiveControl(afterRaw.sharedObjects)` 并分别断言均为 `true`；`report.sharpLazy` 存 `{before: {pid, systemOk: systemOkBefore, sharpCacheEntries, sharpMatches: sharpNativeBefore, sharedObjectsCount: beforeRaw.sharedObjects.length}, after: {systemOk: systemOkAfter, sharpCacheEntries: sharpCacheAfter, sharpMatches: sharpNativeAfter, sharedObjectsCount: afterRaw.sharedObjects.length}, auxBefore, auxAfter, draft, restored, passed: true}`（所有布尔字段均存实际计算变量值）。
   - 断言 `pageErrors + crashes + httpRequests === 0`，正常退出码 0。
6. **语言回退（1 次）**：用 `args: ['--lang=ja']` 启动独立新隔离根（Playwright `chromiumSandbox: true`），等对话框与账号按钮 ready，`identity` 断言（`checkRuntimeIdentity` 只查 `no-sandbox` 开关，`--lang=ja` 不影响）、`page.url() === 'shakeink://app/'`、`bootstrap().models.length === 0`，记录 `locale: identity.locale`（不硬断言 locale 具体字符串，因各 OS 回退不同），`pageErrors + crashes + httpRequests === 0`，正常退出码 0。记入 `report.localeFallback = {locale, exit, passed: true}`（布尔字段存实际计算结果）。

#### 3.3.7 报告与 `passed` 计算（落盘字段唯一契约）

定义模块内辅助函数 `makeIdentitySummary(identity)`（返回精确 8 键对象 `{version: identity.version, platform: identity.platform, arch: identity.arch, packaged: identity.packaged, sandbox: identity.sandbox, visible: identity.visible, servers: identity.servers, sandboxDisabled: identity.sandboxDisabled}`）与 `makeErrors(errCounter)`（返回 `{pageErrors, crashes, httpRequests}`），所有样本和阶段对象的 `identitySummary` 与 `errors` 字段统一由这两个函数生成。

`report` 落盘字段契约（全部真实写入 `evidence/guest-accept.json`，字段名固定无「或」备选）：
- 顶层：`{schemaVersion: 1, target, sourceCommit, expectedSha256, installerSha256, installerSize, executableSha256（仅 Linux 为 64 hex，其他平台为 null）, launchPath, startedAt, completedAt, step, passed（初始 false）, args: {target, pairs, maxMedianKiB, maxSingleKiB, readyTimeoutMs}, guest: {...osInfo 顶层对象同值，含 osArchNote}, osInfoFile: 'os-info.json', ordinary, memory, theme, sharpLazy, localeFallback, screenshots: ['vm-first.png', 'vm-reopen.png']}`。
- `ordinary`：`{windowObserved, exit: {code, signal}, forcedCleanup: false, markerName: 'shakeink-app.json', markerBytes}`。
- `memory`：`{pairs: n, newSamples: number[], baselineSamples: number[] | null, baselineFileSha256: string | null, newSamplesDetail, baselineSamplesDetail, gate}`；`gate` 为 `evaluateMemoryGate` 原样返回值。每个样本 `s` 为 `{kind: 'new' | 'baseline', pairIndex: k, workingSetKiB, privateMetrics, osTree（§3.3.5 平铺键对象）, readyMs, locale, metrics, identitySummary, exit: {code, signal}, errors, forcedCleanup: false, passed: true}`（`kind`/`pairIndex`/`workingSetKiB`/`exit`/`identitySummary` 均取实际变量值）。
- `theme`：`{initialTheme（首启 bootstrap 读取的初始 theme 字符串）, savedTheme: selected, first: {theme: selected, locale, exit: {code, signal}, identitySummary, errors, models: state.models, novels: state.novels}, reopen: {theme: savedTheme, locale, exit: {code, signal}, identitySummary, errors}}`。首启/重开内部继续执行 `<html>` class、`radio.isChecked()`、`models === 0`（重开 `models` 也断言为 0）、首启 `novels === 0` 等运行时硬断言。
- `sharpLazy`：`{before: {pid, systemOk: systemOkBefore, sharpCacheEntries, sharpMatches: sharpNativeBefore, sharedObjectsCount}, after: {systemOk: systemOkAfter, sharpCacheEntries: sharpCacheAfter, sharpMatches: sharpNativeAfter, sharedObjectsCount}, auxBefore, auxAfter, draft: {draftId, width, height, bytes, previewDataUrlPrefixOk}, restored, exit: {code, signal}, errors, passed}`（其中 `systemOkBefore`/`systemOkAfter` 由 `hasSystemModulesPositiveControl` 计算，`restored` 取自 `app.evaluate` 返回值变量，`exit`/`errors` 取自本次启动实际退出与事件计数变量，`passed` 为各硬断言通过后计算的布尔变量）。
- `localeFallback`：`{locale, exit: {code, signal}, identitySummary, errors, passed}`（`passed` 为本次各断言通过后的布尔计算值）。

执行步骤与落盘时序：`init`（解析参数、建 evidence 目录）→ `identity`（核验并写一次 `os-info.json`）→ `ordinary` → `memory`（`assert.equal(gate.passed, true)`）→ `theme` → `sharp-lazy` → `locale-fallback` → 复核 `vm-first.png`/`vm-reopen.png` 存在且非空 → `report.step = 'complete'; report.passed = true`。参数解析在 `main` 最前独立 `try`，参数非法时 `process.exitCode = 2` 返回且**不写** `guest-accept.json`。参数合法后全程只在一个 `try/catch/finally` 的 `finally` 里**单次写**一次 `join(evidence, 'guest-accept.json')`（`catch` 中设 `report.passed = false` 与 `report.failure = {step: report.step, message, stack（截断4000字符）}` 并 `process.exitCode = 1`，`finally` 中更新 `completedAt`、清理残余临时目录后一次 `writeFile`）。每个阶段 `finally` 清理其临时数据根 `cwd`，清理失败只追加到 `report.cleanupWarnings` 数组不改变已通过的断言。

#### 3.3.8 内存门禁适用范围表（测量前冻结，任何环境超标都不临时改阈值）

统一硬阈值（默认，正式验收不传覆盖参数）：`maxMedianKiB = 983040`（960 MiB）、`maxSingleKiB = 1146880`（1120 MiB）；`pairs = 5`（6 个环境统一 5 对/5 次）。

| 来宾环境 | 系统/架构身份 | vCPU / 内存配置 | 960MiB 中位 + 1120MiB 单次门禁 | 基线不劣化门禁（公式见 §3.3.1） | sharp 懒加载 + 图片草稿 + 主题 + 普通启动 + 回退 |
|---|---|---|---|---|---|
| GitHub `macos-15` | macOS arm64 VM（`hw.optional.arm64=1`、`proc_translated=0`） | 托管标准最小固定 3 vCPU / 7 GiB（本机 0 开销） | 强制 | **强制**（基线 = `5f029f9` 重组并验签的 arm64 DMG 拷出 app） | 全部强制 |
| GitHub `macos-15-intel` | macOS x86_64 GenuineIntel VM（非 Rosetta） | 托管固定 4 vCPU / 14 GiB（本机 0 开销） | 强制 | **强制**（基线 = `5f029f9` x64 DMG 拷出 app） | 全部强制 |
| GitHub `windows-2022` | Windows Server 2022 x64 托管 VM（原生 x64） | 托管固定 4 vCPU / 16 GiB（本机 0 开销） | 强制 | 不适用（runner 无基线安装包，`baselineCompared: false`） | 全部强制 |
| GitHub `ubuntu-22.04` | Ubuntu 22.04 x86_64 托管 VM（FUSE + Xvfb + Openbox） | 托管固定 4 vCPU / ~15.6 GiB（本机 0 开销） | 强制 | 不适用（同上，`baselineCompared: false`） | 全部强制 |
| 本地 Ubuntu 22.04.5 QEMU | Ubuntu 22.04.5 x86_64（TCG 软模拟） | **显式配置 2 vCPU / 2560 MiB** | 强制 | **强制**（基线 = 来宾内备份的旧 `/opt/ShakeInk.AppImage` 副本；先实测哈希并硬断言 ≠ 新包哈希） | 全部强制（`--ready-timeout-ms 180000` 仅放宽等待时间） |
| 本地 Win11 Pro QEMU | Windows 11 Pro ARM64 桌面 OS 模拟运行 x64 包 | **显式配置 2 vCPU / 4096 MiB**（HVF） | 强制 | **条件强制**：若来宾预存 `$LOCALAPPDATA\ShakeInk\玄印写作.exe` 且其 `resources/app/package.json` version 为 `0.2.0`（且非新安装目录），必须传 `--baseline-executable` 执行；否则 `baselineCompared: false` 并在总结显著标注本地 Win11 未做基线成对对照 | 全部强制（同一个 `release-guest-accept.mjs`，含主题切换与 `chooseAvatar` 后加载） |

任何 VM 的 `memory.gate.passed` 为 `false` 则该 VM 验收结论为未通过；补验只能另起新轮次记录并在报告同时列出原失败轮次，不覆盖首轮。

## 3.4 `verify-packaged-pdf-synthetic.mjs` 详细规格

CLI（参数解析复用严格 `--key value`/`--key=value` 规则：未知参数、缺值、重复参数退出码 2；同样有 `isMain` 守卫）：
- 父进程模式（默认）：`--app-root <包内 app 目录（Resources/app 或 resources/app）> --project <项目根（含 node_modules/pdf-lib、scripts/packaging-slimming.mjs、desktop/main/novel-import-pdf-resource-manifest.json）> --evidence <输出目录>`（`--app-root` 与 `--project` 先 `realpath`）。
- 子进程模式（仅供脚本自身 spawn）：`--child --app-copy <临时副本 app 根> --input <临时输入目录> --evidence <证据目录> --token <父进程生成的随机 hex token>`。在 `main()` 内识别 `--child` 后严格校验这 5 个内部参数全部存在、`token` 匹配 `/^[0-9a-f]{16,}$/` 且 `appCopy` 路径字符串包含 `shakeink-pdf-synth-<token>`（父进程临时根目录名含该 token，验证通过才允许在 `appCopy` 内做负例改名）。child 参数错误退出码 2。

纯函数与常量契约（供 `tests/unit/packaged-pdf-synthetic.test.ts` 单测）：
- `recursiveRelativeFiles(root)`（async 导出）：递归 `readdir(directory)`（按 `.sort()` 顺序）+ `lstat`；若 `stat.isSymbolicLink()` 抛 Error；目录递归、普通文件把相对路径以 `/` 分隔 push 到 `files`（与 `inspect-packaged-app.mjs` 的 `relativeFiles` 口径一致：返回递归相对文件路径数组、不含目录项，按字典序排序返回）。空目录返回 `[]`；根目录不存在时 ENOENT 原样抛出（由调用方捕获断言）。
- 常量 `PDF_LICENSE_SHA256 = '6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2'`（与 `novel-import-pdf-package-probe.cjs:25` 完全一致的固定常量；`desktop/main/novel-import-pdf-resource-manifest.json` 顶层键已核实为 `['schemaVersion', 'pdfjsVersion', 'canvasVersion', 'fontGzipHash', 'fontHash', 'files']`，无 `licenseHash` 键，故 LICENSE 用此固定常量，不写条件分支）。
- `expectedPdfInkThreshold` 固定为 **`1000`**（`ink > 1000`）：合成 PDF 每页绘制文字为 `'ShakeInk packaged PDF probe page 1'` / `'ShakeInk packaged PDF probe page 2'`（长度 33–34 字符，比已实测通过 `ink > 1000` 的 probe `sentinel.pdf` 的 29 字符 `'Offline original PDF sentinel'` 更长），页面参数 `[400, 500]`、字体 `StandardFonts.Helvetica`、字号 `20`、`x: 20, y: 400` 与 probe 的 sentinel 完全一致，因此墨迹像素必然多于 sentinel（sentinel 已通过 `> 1000`）。阈值在测量前直接冻结为 `ink > 1000`，不留第二个候选数。

父进程步骤（`main()` 正常模式）：
在进入步骤前先显式绑定父进程局部常量（不依赖未定义自由变量）：`const appRoot = await realpath(options.appRoot); const project = await realpath(options.project); const evidence = resolve(options.evidence); const scriptRealPath = await realpath(process.argv[1]);`（`options` 为 `main()` 参数解析返回的父进程 options 对象；此后下文 `appRoot`/`project`/`evidence`/`scriptRealPath` 均指这四个已定义常量，child 分支内同名参数在 child 作用域各自独立解析，互不引用）。
1. 校验 `appRoot` 含 `dist/main/novel-import-pdf-worker.cjs`、`dist/runtime-dependencies.json`、`package.json`（任一缺失抛错使脚本失败）。生成随机 `token = randomBytes(8).toString('hex')`（16 hex 字符）。临时根 `tmpWork = await mkdtemp(join(await realpath(tmpdir()), 'shakeink-pdf-synth-' + token + '-'))`——注意 `--child` 校验前缀 `shakeink-pdf-synth-<token>` 时目录名以 `'shakeink-pdf-synth-' + token + '-'` 开头，因此 `appCopy` realpath 字符串必然 `.includes('shakeink-pdf-synth-' + token)`，满足 child 断言（单测验证目录命名与 child 前缀断言一致）。
2. 用 `fs.promises.cp(appRoot, appCopy, {recursive: true, verbatimSymlinks: true})` 完整复制到 `appCopy = join(tmpWork, 'app')`（先 `realpath` 确保 `appCopy` 路径是真实路径；`fs.cp` 对 symlink 默认按 `verbatimSymlinks` 保留相对链接，而包内正常无外部链接）。**绝不修改传入的原始 `appRoot`**，也不在 `release/.staging` 或 `candidate/` 内建副本。所有临时路径位于 realpath 后的 `os.tmpdir()` 下。
3. 只读静态校验（在 `appCopy` 或原 `appRoot` 上读取均可，统一在 `appCopy` 上做）：
   - `const slim = await import(pathToFileURL(join(project, 'scripts/packaging-slimming.mjs')).href)`：调 `slim.unexpectedPdfjsFiles(await recursiveRelativeFiles(join(appCopy, 'node_modules/pdfjs-dist')), pdfProfile)` 断言返回 `[]`。
   - `pdfProfile = JSON.parse(await readFile(join(project, 'desktop/main/novel-import-pdf-resource-manifest.json'), 'utf8'))`：`expectedResourceCount = Object.keys(pdfProfile.files).length`（当前 201，动态计算）；逐项核对 `appCopy/node_modules/pdfjs-dist/<rel>` 文件 SHA-256 == 期望哈希且字节长度 ≤ 12 MiB。
   - 字体与许可核对（`probe.cjs:23-26` 同口径）：`out/fonts/noto-sans-sc/NotoSansSC-Regular.ttf.gz` 字节 SHA-256 == `pdfProfile.fontGzipHash`、`gunzipSync` 后字节 SHA-256 == `pdfProfile.fontHash`；`out/fonts/noto-sans-sc/LICENSE` SHA-256 == `PDF_LICENSE_SHA256`；`out/fonts/noto-sans-sc/README.md` 内容长度 > 100。
   - 包内 PDF worker 哈希核对并绑定父进程局部常量：父进程计算 `const workerHash = createHash('sha256').update(await readFile(join(appCopy, 'dist/main/novel-import-pdf-worker.cjs'))).digest('hex')`，断言其等于 `dist/runtime-dependencies.json` 中 `path === 'dist/main/novel-import-pdf-worker.cjs'` 对应 entry 的 `sha256`（`workerHash` 为父进程常量，保留供第 7 步结果对象使用，不依赖 child 返回该字段）。
4. 生成合成 PDF 到 `inputDir = join(tmpWork, 'input')`（先 `mkdir`）：用 `createRequire(join(project, 'package.json'))('pdf-lib')` 的 `PDFDocument.create()`、`embedFont(StandardFonts.Helvetica)` 加 2 页（页面尺寸均 `[400, 500]`），页 1 调用 `drawText('ShakeInk packaged PDF probe page 1', {font, size: 20, x: 20, y: 400})`、页 2 调用 `drawText('ShakeInk packaged PDF probe page 2', {font, size: 20, x: 20, y: 400})`；`await pdfDoc.save()` 后把返回字节写入 `inputDir/synthetic.pdf`。子进程只渲染/解析 `synthetic.pdf` 并按 `appCopy` 相对路径做 `cmaps/GBK-EUC-H.bcmap` 负例，不读取额外输入文件。
5. 子进程执行：父进程使用 `spawnSync`（不用异步 `spawn` 以免等待逻辑分叉）执行 `spawnSync(process.execPath, [scriptRealPath, '--child', '--app-copy', appCopy, '--input', inputDir, '--evidence', evidence, '--token', token], {cwd: inputDir, env: {PATH: process.env.PATH ?? '', HOME: tmpWork, TMPDIR: tmpWork, DISABLE_SYSTEM_FONTS_LOAD: '1', NODE_ENV: 'test'}, encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024})`（`--evidence` 直接把父进程的 `evidence` 参数目录传给 child；子进程只做 1 次 inspect、2 页正常 preview 与 3 次负例 preview，原生构建机 < 20 秒，超时上限 180 秒充足）。子进程 `env` 对象显式不含 `NODE_PATH` 键。父进程断言 `result.error === undefined`、`status === 0`、`signal === null`、`stderr.trim() === ''`，并解析 `stdout.trim()` 最后一行 JSON 为 `childResult`、断言 `childResult.passed === true`。
6. child 内部逻辑（在 `main()` 的 child 分支）：
   - 先断言 `process.env.NODE_PATH === undefined` 与 `process.env.DISABLE_SYSTEM_FONTS_LOAD === '1'`、`await realpath(appCopy) === appCopy`（`appCopy` 参数本身已 realpath）。
   - `const canvas = createRequire(join(appCopy, 'package.json'))('@napi-rs/canvas')`；断言 `process.report.getReport().sharedObjects.filter(p => /\.node$/.test(p))` 非空且每条 `realpathSync` 都以 `appCopy + sep` 开头（加载的原生 canvas 来自包内副本而非外部环境）。
   - `runWorker(fileName, page)` 完全照 `novel-import-pdf-package-probe.cjs:32-44` 骨架：
     - 读 `join(inputDir, fileName)` 为 `Uint8Array`；`workerPath = join(appCopy, 'dist/main/novel-import-pdf-worker.cjs')`；禁网络 `bootstrap` 字符串与 probe 相同（覆盖 `node:http`/`node:https`/`node:net`/`node:tls` 的 `request/get/connect/createConnection` 与 `globalThis.fetch`）。
     - `const diagnosticSeal = new SharedArrayBuffer(4)`；`new Worker(bootstrap, {eval: true, workerData: {workerPath}, execArgv: [], env: {HOME: inputDir, TMPDIR: inputDir, DISABLE_SYSTEM_FONTS_LOAD: '1'}, stdout: true, stderr: true})`；`worker.stdout`/`worker.stderr` 任一 `'data'` 置 `output = true`；`worker.on('error', reject)`；`worker.on('message', m => { if (['result', 'failed'].includes(m.type)) final = m })`；`worker.on('exit', code => { clearTimeout(timer); if (settled) return; settled = true; if (output || code !== 0 || !final || Atomics.load(new Int32Array(diagnosticSeal), 0)) reject(Error('PDF_SYNTH_WORKER_FAILURE')) else resolve(final) })`；定时器 `120000`ms（`page === undefined` 120s，preview 25s 与 probe 相同：`page === undefined ? 120000 : 25000`）超时先 `settled = true` 再 `worker.terminate()` 并 `reject(Error('PDF_PROBE_TIMEOUT'))`。
     - `worker.postMessage({task: page === undefined ? {type: 'inspect', sourceTextPolicy: 'current'} : {type: 'preview', page}, bytes, appRoot: appCopy, diagnosticSeal}, [bytes.buffer])`。
   - `inspection = await runWorker('synthetic.pdf', undefined)`：断言 `inspection.type === 'result'`，`ledger = inspection.value.pdfInspection`，断言 `ledger.pageCount === 2 && ledger.scanState === 'complete' && ledger.blocker === undefined`。
   - 渲染第 1、2 页：`preview` 断言 `result.type === 'result'`，`bitmap = result.value`，`bitmap.png instanceof Uint8Array && bitmap.png.byteLength > 0 && bitmap.width > 0 && bitmap.width <= 4096 && bitmap.height > 0 && bitmap.height <= 4096 && bitmap.width * bitmap.height <= 4000000`；用包内 `canvas.loadImage(bitmap.png)` 画到 `canvas.createCanvas(bitmap.width, bitmap.height)` 取 `getImageData` 统计 `alpha > 0 && Math.min(r,g,b) < 190` 的 `ink`，断言 **`ink > 1000`**，并记录每页 `ink` 与尺寸。child 把两张页 PNG 直接写入 `--evidence` 指定的目录，文件名固定为 `synthetic-page-1.png`、`synthetic-page-2.png`；child 不写任何 JSON 文件，唯一 JSON 结果文件 `pdf-synthetic-result.json` 由父进程统一写出。
   - 负例（对 `join(appCopy, 'node_modules/pdfjs-dist/cmaps/GBK-EUC-H.bcmap')` 照 `probe.cjs:69-75`）：`saved = path + '.synth-saved'`，先 `rename(path, saved)`，在 `try` 内：① 直接跑 `preview` page 1 断言 `type === 'failed' && code === 'resource-missing'`（缺失负例 `negativeMissingRejected = true`）；② 在 `path` 写入 `'corrupt PDF resource'` 后再跑 `preview` page 1 断言 `type === 'failed' && code === 'resource-missing'`（损坏负例 `negativeCorruptRejected = true`）；`finally` 中 `rm(path, {force: true})` 并 `rename(saved, path)` 恢复原字节。
   - 恢复后正向复验：再跑一次 `preview` page 1 断言 `type === 'result'` 且非空 PNG（`restoredRenderPassed = true`）。
   - child 向 stdout **只输出一行 JSON**（无其他 `console.log`）：`{passed: true, platform: process.platform, arch: process.arch, pageCount: ledger.pageCount, renderedPages: 2, inkByPage: [ink1, ink2], negativeMissingRejected, negativeCorruptRejected, restoredRenderPassed}`，不调用 `process.exit()` 让 Node 自然退出（worker 均已自然 exit，无悬挂句柄）。
7. 父进程收到 child 成功后复算恢复后 `unexpectedPdfjsFiles(await recursiveRelativeFiles(join(appCopy, 'node_modules/pdfjs-dist')), pdfProfile)` 仍为 `[]`，组装最终结果对象 `{passed: true, platform: process.platform, arch: process.arch, checkedResourceHashes: expectedResourceCount, pdfjsUnexpectedFiles: [], fontAndLicenseVerified: true, workerHash, pageCount: childResult.pageCount, renderedPages: 2, inkByPage: childResult.inkByPage, negativeMissingRejected: true, negativeCorruptRejected: true, restoredRenderPassed: true, screenshots: ['synthetic-page-1.png', 'synthetic-page-2.png']}`，在 `try` 末尾 `mkdir(evidence, {recursive:true})` 后**单次写** `join(evidence, 'pdf-synthetic-result.json')`；若前面任何步骤抛错，`catch` 里构造 `{passed: false, platform: process.platform, arch: process.arch, step: currentStep, error: String(error?.message ?? error)}` **单次写**同一结果文件并设 `process.exitCode = 1`（`try/catch` 结构保证成功路径与失败路径**各自只执行一次写入**，使用 `let resultObj; let exitCode = 0; try {...} catch {...} finally { await mkdir; await writeFile(...) }` 模式，物理上只有一次 `writeFile`）。`finally` 删除 `tmpWork`（在 `writeFile` 之前删除临时目录以免报告文件在里面被删——结果文件写在 `--evidence` 下不在 `tmpWork` 内，顺序：`try` 算 `resultObj` → `catch` 算 `resultObj`/exitCode → `finally` 内先清理 `tmpWork`（清理异常合并为 warning 字段加入 `resultObj`）→ 最后写一次 `pdf-synthetic-result.json`）。

## 4. 阶段 2：冻结快照 `S` 与全量回归（在主仓之外的隔离树中执行）

### 4.1 冻结前预检与 `S` 构造（不使用 `git add -A`，显式白名单）

1. 命令目录预检（Node 24.18.0，正确 import 调用）：在 `W/test-new` 内（已同步待冻结文件）执行 `node --input-type=module -e "import {verifyCommandCatalogs} from './scripts/verify-command-catalogs.mjs'; await verifyCommandCatalogs(); console.log('command-catalogs OK')"`，断言输出含 `command-catalogs OK`。
2. 用临时索引在主仓构造 `S`（不碰主仓 `.git/index`、不移动 `HEAD`/`master`）：
   - 定义显式常量 `HEAD_SHA = '9a3ffe05c915190204f893b2a4a7206a97df4eac'`。
   - `tmpIndex = mktemp` 文件路径，先删除该空文件使路径不存在，再 `env GIT_INDEX_FILE=<tmpIndex> git read-tree <HEAD_SHA>`。
   - `trackedChanged`：用 `git diff --name-only -z <HEAD_SHA> -- . ':!docs'` 按 `\0` 分割过滤空串得到；脚本硬断言其中每个路径都匹配 `/^(desktop\/|src\/|scripts\/|tests\/|electron-builder\.config\.cjs$)/`，否则非零退出中止。对每个路径执行 `git add -- <path>`（均带 `GIT_INDEX_FILE=<tmpIndex>`）。
   - `newFiles` 显式数组（16 个相对路径，写进脚本常量，不用通配符）：
     - `desktop/shared/sharp.ts`
     - `scripts/packaging-slimming.mjs`、`scripts/measure-package-size.mjs`、`scripts/benchmark-release-paired.mjs`、`scripts/verify-image-paths-packaged.mjs`
     - `scripts/release-guest-accept.mjs`、`scripts/verify-packaged-pdf-synthetic.mjs`
     - `tests/fixtures/benchmark-report-keys.json`、`tests/fixtures/sharp-load-failure-probe.ts`
     - `tests/helpers/desktop-browser-css.ts`
     - `tests/unit/benchmark-script.test.ts`、`tests/unit/package-slimming.test.ts`、`tests/unit/scene-image-decode.test.ts`、`tests/unit/sharp-lazy-loading.test.ts`
     - `tests/unit/release-guest-accept.test.ts`、`tests/unit/packaged-pdf-synthetic.test.ts`
   - **未跟踪非 `docs/` 文件集合硬断言（N8）**：脚本读取 `git ls-files --others --exclude-standard -z`，过滤掉以 `docs/` 开头的路径并 `.sort()`，与 `newFiles.slice().sort()` 做数组深度相等比较（`assert.deepEqual`）——不相等则脚本非零退出，只有更新计划白名单并经核对后重跑才能继续。随后对 `newFiles` 逐个 `git add -- <path>`（带临时 `GIT_INDEX_FILE`）。
   - `S_tree = git write-tree`（带临时 `GIT_INDEX_FILE`）；`S = git -c user.name='ShakeInk Release Build' -c user.email='shakeink-release@users.noreply.github.com' commit-tree <S_tree> -p 9a3ffe05c915190204f893b2a4a7206a97df4eac -m 'Freeze 0.2.0 slim release source snapshot'`（`-p` 传显式 40 位 SHA，不用字面 `HEAD`）。删除临时索引文件并确认 `GIT_INDEX_FILE` 未泄漏到其他命令。
3. `S` 安全与范围硬断言（任一不满足即中止，绝不先推后审）：
   - `git diff --name-only -z <HEAD_SHA> S` 的每个变更路径都匹配 `/^(desktop\/|src\/|scripts\/|tests\/|electron-builder\.config\.cjs$)/`；`git diff --quiet <HEAD_SHA> S -- docs` 退出码 0（`S` 与 `HEAD` 的 `docs/` 树完全相同）。
   - `git diff --name-only <HEAD_SHA> S -- desktop src prisma` 的输出排序后精确等于以下 9 个路径的排序数组：`desktop/handlers/chat/images.ts`、`desktop/main/avatar-assets.ts`、`desktop/main/image-generation.ts`、`desktop/main/preview-image.ts`、`desktop/service/chat-attachments.ts`、`desktop/service/database/application-restore.ts`、`desktop/service/workspace-assets.ts`、`desktop/shared/sharp.ts`、`src/lib/services/scene-image.ts`（证明产品代码除 703 已审核 sharp 懒加载外零改动）。断言 `git diff --quiet <HEAD_SHA> S -- package.json package-lock.json prisma` 退出码 0。
   - `git ls-tree -r --name-only -z S` 的所有路径中，没有任何路径匹配 `(^|/)\.env($|\.)`，没有 `.tools/` 前缀路径，没有 `.github/workflows/release-020-retry.yml`（CI 专用 workflow 在 `Cb` 阶段才加入，不混入本地测试冻结树 `S`）。
   - 对 `git diff --name-only <HEAD_SHA> S` 中每个变更/新增文本文件用 `git show <S>:<path>` 读字节（单文件先检查 size ≤ `5 * 1024 * 1024` 字节，超限即中止），扫描密钥正则：`/-----BEGIN [A-Z ]*PRIVATE KEY-----/`、`/sk-[A-Za-z0-9]{20,}/`、`/ghp_[A-Za-z0-9]{20,}/`、`/github_pat_[A-Za-z0-9_]{20,}/`、`/APPLE_APP_SPECIFIC_PASSWORD\s*=/`，任何命中即中止（人工核实为误报时也必须记录证据后才允许调整正则，不静默豁免）。同时遍历 `git ls-tree -r -l -z S` 全树条目断言所有 blob size ≤ 5 MiB（5 × 1,048,576 字节）。
   - 主仓 `git rev-parse HEAD` 与 `master` 仍为 `<HEAD_SHA>`；`git diff` 与 `git diff --cached` SHA-256、`git status --short` 集合与阶段 0 清理后基线一致；`desktop/service/routes.generated.ts` 与 `HEAD` 无差异（`git diff --quiet <HEAD_SHA> -- desktop/service/routes.generated.ts` 退出码 0）。
4. 把 `S` SHA、`S_tree` SHA、`git diff HEAD S` 完整 patch 保存到 `E/source-snapshot/`（`git diff --binary <HEAD_SHA> <S> > E/source-snapshot/snapshot.patch`），并把变更文件分类写入 `04-implementation.md` 与 `E/source-snapshot.json`：
   - 分类 A（703 sharp 产品代码）：上述 9 个 `desktop`/`src` 路径；
   - 分类 B（703 打包/瘦身脚本与配置）：`electron-builder.config.cjs` 及非测试的 `scripts/*.mjs`（含本批修复的 `packaging-slimming.mjs`、新增的两个验证脚本、703 的测量/驱动脚本）；
   - 分类 C（703 测试/夹具与配置测试）：703 的 `tests/unit/{package-slimming,sharp-lazy-loading,scene-image-decode,benchmark-script}.test.ts`、`tests/fixtures/benchmark-report-keys.json`、`tests/fixtures/sharp-load-failure-probe.ts` 及本批在 `packaging-config.test.ts` 追加的 SLIM-U14 与本批两组新测试/SLIM-U05b；
   - 分类 D（非本轮既有未提交测试改动）：`trackedChanged` 中位于 `tests/` 下且不属于 `tests/unit/packaging-config.test.ts` 的全部文件（当前共 13 个测试文件）+ `tests/helpers/desktop-browser-css.ts`。脚本按上述规则自动计算 D 集合并把成员写入 JSON（不手工硬编码 13 个名字导致漏算，同时断言 D 集合 ⊆ `trackedChanged ∪ newFiles` 且 D 中每个文件内容属于测试代码路径）。
   - **在 `04-implementation.md` 与最终 `06-summary.md` 显著披露**：交付包产品代码 = HEAD `9a3ffe0` + 703 sharp 按需加载 9 个文件（无其他未提交产品代码改动）；`S` 的测试树同时包含 D 类既有未提交测试改动（只影响本地测试执行，不进入 `electron-builder` 打包白名单）。

### 4.2 准备全量回归测试树（`W/reg-new`、`W/reg-base` 及按需的 `W/reg-base-tests`）

所有回归树路径在准备前断言不存在（fresh dir，绝不往已有目录覆盖 `tar -x` 导致旧文件残留）：

1. `W/reg-new`（对象 = `S`）：`mkdir` 后 `git archive <S> | tar -x -C W/reg-new`；`/bin/cp -Rc <主仓>/node_modules W/reg-new/node_modules`（若 `cp -Rc` 报错先删不完整目录再用 `/bin/cp -R` 重拷）。校验 `lstat('node_modules/.bin/next').isSymbolicLink()` 为 `true` 且 `realpath` 以 `realpath(W/reg-new) + sep` 开头（主仓 `.bin/next` 已核实为相对链接 `../next/dist/bin/next`）。
2. `W/reg-base`（对象 = 纯 `HEAD 9a3ffe05c915190204f893b2a4a7206a97df4eac`）：同样 fresh dir `git archive <HEAD_SHA> | tar -x` + 克隆 `node_modules` 并做相同 symlink 断言。
3. `W/reg-base-tests`（按需构造：仅当 `newOnly` 中涉及 D 类修改过的测试文件或类型诊断时准备）：fresh dir `git archive <HEAD_SHA> | tar -x` 后，从主仓复制 D 集合的每个测试文件到相同相对路径，再复制 `tests/helpers/desktop-browser-css.ts`；同样克隆 `node_modules`。
4. 每个准备好的回归树都在子 shell 中（`(cd <tree绝对路径> && umask 022 && export PATH=$HOME/.nvm/versions/node/v24.18.0/bin:$PATH && ...)`）依次执行并把完整日志保存到 `E/full-regression/`：
   - `npm run generate` → `npm run generate:test` → `npm run build:ui` → `npm run build:desktop`
   - `node --input-type=module -e "import('./scripts/prepare-package-resources.mjs').then(m=>m.preparePackageResources(process.cwd()))"`
   准备完成后断言 `dist/main/index.cjs`、`dist/service/index.cjs`、`dist/preload/index.cjs`、`out/index.html`、`prisma/empty-database.json`、`prisma/empty-database.tar.gz`、`runtime-licenses/provenance.json` 存在且非空。记录各树 `dist/main/index.cjs`、`dist/service/index.cjs` 的 SHA-256 供对照。

### 4.3 全量回归执行与三层基线归因规则（不与本地 QEMU 或其他重型负载并发）

硬规则：所有全量运行期间**不启动任何本地 QEMU 虚拟机，不并行跑 Mac 打包或另一套全量测试**（避免 16 GiB 宿主内存/CPU 争抢制造超时与内存测量失真）。按下列顺序串行执行。

A. 在 `W/reg-new` 执行首轮全量（cwd 均为 `W/reg-new`，环境为 Node 24.18.0 `PATH`；所有输出保存 TAP/文本日志到 `E/full-regression/new-*`）：

1. **类型检查**：`npm run typecheck:foundation -- --pretty false` 与 `npm run typecheck -- --pretty false`（`--pretty false` 使输出统一为可解析行格式）。解析每行匹配 `/^(.+?)\((\d+),(\d+)\): error TS(\d+): (.*)$/` 的诊断，构造签名键 `sig = <规范化相对路径>/ + ' | TS' + code + ' | ' + message`（行号与列号不进入签名键，仅另存字段；路径用 `path.relative(repoRoot, absPath).split(sep).join('/')` 规范化），同时统计原始错误总数。
2. **本批定向必全过套件（硬门禁 0 失败）**：
   - 命令：`node --import tsx --test tests/unit/package-slimming.test.ts tests/unit/sharp-lazy-loading.test.ts tests/unit/scene-image-decode.test.ts tests/unit/benchmark-script.test.ts tests/unit/release-guest-accept.test.ts tests/unit/packaged-pdf-synthetic.test.ts tests/unit/packaging-config.test.ts`。
   - 断言：TAP 汇总 `fail === 0 && cancelled === 0`；解析 `pass` 计数写入报告（`packaging-config.test.ts` 已核实全部用例只依赖源码、`build/entitlements.mac.plist` 与克隆 `node_modules`，在准备好的 `W/reg-new` 可直接全过）。这组测试也在阶段 3.5 的 `npm run test:package` 中随打包套件再次验证（两次结果分开列报，不合并计数）。
3. **核心单元 + 集成全量**：采用**逐测试文件独立子进程**执行器（宿主脚本 `E/drivers/run-test-files.mjs`）：用 `fs.globSync` 取 `tests/unit/*.test.ts` 与 `tests/integration/*.test.ts` 排序后的相对路径列表写入日志。对每个文件在各自树根 `cwd` 下运行一次 `spawnSync(node24Path, ['--import', 'tsx', '--test', '--test-concurrency=3', '<相对文件路径>'], {cwd: 树根, encoding: 'utf8', timeout: 1200000, maxBuffer: 128 * 1024 * 1024, env: node24Env})`（外部超时 1,200,000ms = 20 分钟，覆盖内部单测试 `{timeout: 600_000}` 累计场景）。每个文件 stdout/stderr 单独保存并汇总 `<label>-core-summary.json`（`<label>` 为 `new` 或 `base`）。
   - **单文件完整性与计数（核心与浏览器共用同一执行器函数）**：检查 stdout 是否同时含无缩进 5 个汇总行（`# tests`、`# pass`、`# fail`、`# cancelled`、`# skipped`）得 `hasCompleteSummary`；`timedOut` 由 `spawnSync` 超时结果判定并记录；`crashedOrIncomplete = timedOut || result.signal !== null || !hasCompleteSummary`；若 `status !== 0 && !crashedOrIncomplete && parsedFail + parsedCancelled === 0` 则改标 `crashedOrIncomplete = true`；若 `status === 0 && !crashedOrIncomplete && parsedFail > 0` 也改标 `true`（普通断言失败 `status === 1` 且汇总完整时不标 `crashedOrIncomplete`）。`counts.fail = crashedOrIncomplete ? Math.max(parsedFail, 1) : parsedFail`；其余计数取汇总行原值（无完整汇总记 `null`，该文件按 `crashedOrIncomplete` 计入失败并在表中列出）。
   - **失败键与纯集合差归因**：失败键取该文件全部 `not ok` 行名称（去 `/^\s*not ok \d+ - /` 前缀与末尾 `\s+# .+$` directive 后去重 Set）映射为 `<相对文件路径>::<名称>`；仅当 `crashedOrIncomplete === true` 额外加入 `<相对文件路径>::__FILE_PROCESS_FAILURE__`。跨树比较只用**字符串精确相等的集合差** `C = F_new - F_base`，禁止任何「同文件在基线亦失败」或「名称交集非空」豁免：对 `f ∈ C`，仅当其所在文件 ∈ D 集合且 `f` 在对应 `W/reg-base-tests` 失败键集合 `F_base_tests` 中出现时归 `preexisting-D-test-change`，否则归 `newOnly`。另有**异常类别一致性复核**：对每个 `<file>::__FILE_PROCESS_FAILURE__` 键（无论是否在 `C` 中），若 `reg-new` 的异常类别 `catNew`（`timedOut` → `'timeout'`；否则 `signal !== null` → `'signal:' + signal`；否则 `'incomplete-tap'`）不等于 `reg-base` 该文件的 `catBase`（基线该文件无 `crashedOrIncomplete` 或不存在时为 `null`），强制把该键加入 `newOnly`。
   - `REG-CORE` 文件集合差断言与 `03-tests.md` `REG-CORE` 行完全相同：`baseFilesInCore - newFilesInCore` 为 `[]`，`newFilesInCore - baseFilesInCore` 为 6 个未跟踪进入 `S` 或本批新增单测文件（`benchmark-script`、`package-slimming`、`packaged-pdf-synthetic`、`release-guest-accept`、`scene-image-decode`、`sharp-lazy-loading`），这 6 个文件在 `reg-base` 无同名基线文件，其 `REG-CORE` 任何失败键自然落入 `newOnlyCore` 阻断放行。
4. **浏览器全量**：源码已核实统一读取 `process.env.SHAKEINK_TEST_CHROMIUM`。宿主固定使用 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`（已实测存在，`--version` 为 `Google Chrome 159.0.8154.113`；运行前仍执行 `--version` 断言退出码 0 并记录版本字符串）。在 `W/reg-new` 设 `SHAKEINK_TEST_CHROMIUM` 为该路径，用与 A.3 **同一执行器代码路径**（子进程参数 `['--import', 'tsx', '--test', '--test-concurrency=4', '<相对文件路径>']`、超时 `1200000`ms、相同 `crashedOrIncomplete` 与失败键规则）对 `tests/browser/*.test.ts` 全部文件各跑一次；首轮失败的文件在 `W/reg-base` 以完全相同参数与环境各跑一次得 `F_base_browser_targeted`；涉及 D 文件时按与核心完全相同的 `F_base_tests` 精确集合规则归因。

5. **Electron 全量**：在 `W/reg-new` 执行 `package.json` 原脚本 `npm run test:electron`（`node --import tsx --test --test-force-exit --test-concurrency=1 tests/electron/*.test.ts`）保存完整 TAP 与 stderr；解析汇总行与 `not ok` 失败名称列表（若退出码非零且汇总缺失，如实记录退出码与 `cancelled`/`fail` 原始可见数，不填 0 fail）。`F_new_electron` 与 `F_base_electron_targeted` 用 `<相对文件路径>::<测试名>` 键做精确集合差（从 TAP 层级归属提取文件路径；无法归属文件的项键为 `'tests/electron/__unattributed__::' + 名称` 并在 `reg-base` 对同名无法归属键比较，同样不允许「同文件亦失败」豁免）。对首轮失败文件在 `W/reg-base` 用 `node --import tsx --test --test-force-exit --test-concurrency=1 <文件列表>` 运行得 `F_base_electron_targeted`；涉及 D 文件须 `f ∈ F_base_tests` 才归 `preexisting-D-test-change`。硬门禁 `newOnlyElectron` 为空，E-03/E-04 等超时按原始未通过记录。

B. 在 `W/reg-base` 执行同机基线对照（准备完成后串行执行，不与 `W/reg-new` 测试并发）：

1. 完整运行 `npm run typecheck:foundation -- --pretty false` 与 `npm run typecheck -- --pretty false`（cwd `W/reg-base`），分别用与 A.1 相同的 `sig` 公式生成基线类型诊断签名集合 `baseSigFoundation` 与 `baseSigMain` 及原始退出码/计数；若差集诊断落在 D 类文件，fresh 准备 `W/reg-base-tests` 并完整跑对应同一 tsc 命令生成 `S_base_tests_ts` 对应集合。
2. 完整运行核心全量（与 A.3 同一执行器、参数、超时和失败键规则，对 `W/reg-base` 全部核心测试文件各一次）得 `F_base_core_full`、`base-core-summary.json` 与各文件 TAP。
3. 对 A.4 首轮失败键涉及的每个浏览器测试文件，在 `W/reg-base` 用与 A.4 完全相同的 `SHAKEINK_TEST_CHROMIUM` 与参数各跑一次，得 `F_base_browser_targeted`；对 A.5 按上述 A.5 基线命令运行得 `F_base_electron_targeted`。

C. D 类归因补充（`W/reg-base-tests`）：fresh 准备 `W/reg-base-tests`（按计划 §4.2 第 3、4 步完整准备）后对相关文件执行与首轮相同的测试命令，或对类型诊断跑对应完整 tsc 命令；仅当失败键 `f` **字符串精确相等**出现在 `F_base_tests`（类型诊断为签名键出现在 `S_base_tests_ts`）中时允许归入 `preexisting-D-test-change`。

D. 失败归因与放行规则（纯字符串精确集合差，无人工随意豁免）：

- 类型诊断：两个 tsc 命令分别求 `newOnlyTsFoundation = newSigFoundation - baseSigFoundation` 与 `newOnlyTsMain = S_new_ts - baseSigMain`；其中仅当键路径 ∈ D 集合且该签名键精确出现在对应 `W/reg-base-tests` 同命令集合 `S_base_tests_ts` 中时改归 `preexisting-D-test-change`。硬门禁为**两个命令的 `newOnly` 差集均为空**，且指定 4 个测试文件在两次诊断并集文件列表中出现数为 0。原始 tsc 退出码全部记录在 `ts-report.json`（含 D 类引起的非零退出码，不隐藏）。
- 核心/浏览器/Electron 测试：按 A.3 的纯集合差 `C = F_new - F_base`（D 类文件须 `f ∈ F_base_tests` 才改归）加进程异常类别一致性复核规则计算 `newOnlyCore`/`newOnlyBrowser`/`newOnlyElectron`。**硬门禁**：三者 `newOnly` 均为空，且 A.2 定向必全过套件 0 fail / 0 cancelled / 0 skipped。若 `newOnly` 非空，属于本轮改动的必须修复后重新冻结新 `S` 并重做受影响全量与构建验证；属于基线偶发未复现的，允许在两侧各做一次同条件对照复核并保留全部三轮日志，仍不能证明基线同源的按 `newOnly` 处理。绝不靠放宽断言、跳过或把复跑折算进首轮清空 `newOnly`。
- 报告双布尔字段：`acceptance.json` 含 `packageAcceptancePassed`（门禁 B、门禁 C 托管四目标子项、门禁 D 全过时为 `true` 的脚本计算值）与 `fullRegressionGreen`（严格等于：命令目录预检两树通过、两个 tsc 命令在 `reg-new` 与 `reg-base` 原始退出码全为 0、`REG-TARGETED-NEW` 0 fail/0 cancelled/0 skipped、核心/浏览器/Electron 首轮 `fail === 0 && cancelled === 0 && skipped === 0` 且无 `crashedOrIncomplete`），并另设 `localVms` 记录本地两台 VM 独立 `status`（不混入 `packageAcceptancePassed`）。若 `fullRegressionGreen === false`（例如 D 类 `CloseOwner` 使 tsc 原始退出码非零或基线同源测试失败），报告首页与总结明确写出「全量回归未全绿，AGENTS.md 字面『全部通过』条件未满足」及具体失败清单与归因，绝不宣称全量通过。首轮数字与复跑/基线对照数字分开列报。

## 5. 阶段 3 与阶段 3.5：四平台原生构建、Mac 签名公证与签名包用例门禁

### 5.1 本机 macOS 双架构（在 `W/mac-arm64` 与 `W/mac-x64` 串行构建，Developer ID + 公证 + 装订）

两个架构严格**串行**：先 arm64 完成构建、公证、装订、独立复验与 §5.2 阶段 3.5 用例门禁后，再做 x64（避免 16 GiB 内存争用与钥匙串并发弹窗）。

对每个 `<arch>` ∈ `arm64`, `x64`（`<nodeArchCmd>` 与 `PATH` 按架构取定值）：

- **arm64 环境**：`export PATH=$HOME/.nvm/versions/node/v24.18.0/bin:/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin`；node 调用前缀为 `node`（`process.arch` 为 `arm64`）；npm 调用为 `npm`。
- **x64 环境**：`XN=$HOME/Projects/shakeink-desktop/docs/evidence/rebuild-20261225/intel/node-v24.18.0-darwin-x64`；`export PATH="$XN/bin:/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin"`；node 调用前缀为 `arch -x86_64 "$XN/bin/node"`；npm 调用为 `arch -x86_64 "$XN/bin/node" "$XN/lib/node_modules/npm/bin/npm-cli.js"`（顶层显式 `arch -x86_64`，且 `$XN/bin` 在 PATH 最前使脚本内 `#!/usr/bin/env node` 也解析到 x64 node）。先跑 `arch -x86_64 "$XN/bin/node" -p "process.arch"` 断言输出 `x64`，arm64 `node -p "process.arch"` 断言 `arm64`。
- 公共环境变量：`NEXT_TELEMETRY_DISABLED=1`、`NODE_OPTIONS=--max-old-space-size=4096`、`APPLE_KEYCHAIN_PROFILE=shakeink-notary`；所有打包/预检命令外层用 `env -u APPLE_ID -u APPLE_APP_SPECIFIC_PASSWORD -u APPLE_API_KEY -u APPLE_API_KEY_ID -u APPLE_API_ISSUER` 确保冲突认证 env 不存在；不设 `CSC_NAME`。

步骤（所有命令子 shell 首行 `umask 022` 且 `cd` 到 `/tmp/shakeink-slim-release-20261225/mac-<arch>`）：

1. 准备源码与依赖：
   - `W/mac-<arch>` 必须 fresh 不存在；`mkdir -p` 后 `git archive <S> | tar -x -C /tmp/shakeink-slim-release-20261225/mac-<arch>`。
   - arm64 `/bin/cp -Rc $HOME/Projects/shakeink-desktop/node_modules node_modules`；x64 `/bin/cp -Rc $HOME/Projects/shakeink-desktop/docs/evidence/rebuild-20261225/intel/node_modules node_modules`。若 `cp -Rc` 非零退出，先 `rm -rf` 未完整的 `node_modules`（断言路径在 `W/mac-<arch>` 内）再用 `/bin/cp -R` 完整复制。
   - 断言 `node_modules/.bin/next` 为 symlink 且 `realpath` 以当前树 `node_modules` realpath 开头；`lipo -archs node_modules/electron/dist/Electron.app/Contents/MacOS/Electron` 对 arm64 含 `arm64`、对 x64 恰为 `x86_64`；`package-lock.json` 与主仓 lock SHA-256 相同。
2. 构建（依次执行并保存完整日志到 `E/build-mac-<arch>-*.log`）：
   - `npm run generate`（x64 用上面的 npm-cli.js 形式）
   - `npm run generate:test`
   - `npm run build:ui`
   - `npm run build:desktop`
   - 命令目录预检：`node --input-type=module -e "import {verifyCommandCatalogs} from './scripts/verify-command-catalogs.mjs'; await verifyCommandCatalogs()"`（x64 用 `arch -x86_64 "$XN/bin/node"`）。
   - 签名/公证预检：`node scripts/verify-macos-release.mjs --preflight`（x64 用 `arch -x86_64 "$XN/bin/node"`），断言 stdout 含 `"ready":true`。
   - 正式打包：`node scripts/package-desktop.mjs --dmg`（x64 用 `arch -x86_64 "$XN/bin/node" scripts/package-desktop.mjs --dmg`）。内部 `inspectLocalRuntime` 强校验 Electron/sharp/libvips 架构与 `process.arch` 一致；`afterPack` 执行裁剪、菜单本地化、`verifyPackagedLocales`、`inspectPackagedApp`、`verifyPackagedDependencies` 并写 `package-static-darwin-<arch>.json`；`afterSign` 验签；`finalizeMacRelease` 提交 DMG 公证要求 `Accepted`、`stapler staple`、`stapler validate`、`verifyMacArtifact` 并生成 blockmap/`release.json`/`SHA256SUMS.txt`，落盘 `W/mac-<arch>/release/verified-macos-<arch>-<uuid>/`。
   - 打包后断言：`W/mac-<arch>/release/` 下匹配 `verified-macos-<arch>-*` 的目录**恰好 1 个**；该目录内文件集合排序后恰好为 `[ShakeInk-0.2.0-mac-<arch>.dmg, ShakeInk-0.2.0-mac-<arch>.dmg.blockmap, SHA256SUMS.txt, release.json]`（`release.json` 的 `targets` 为 `['dmg']`）。把该目录记为 `V_DIR`（绝对路径写记录文件供后续步骤使用）。
3. 独立信任复验与只读 DMG 检查：
   - verified 目录复验（`project` 由被调用脚本位置推导为 `W/mac-<arch>`，输入哈希匹配）：
     - arm64：`node /tmp/shakeink-slim-release-20261225/mac-arm64/scripts/verify-macos-release.mjs <V_DIR> --team-id 738DY63GV2`
     - x64：`arch -x86_64 "$XN/bin/node" /tmp/shakeink-slim-release-20261225/mac-x64/scripts/verify-macos-release.mjs <V_DIR> --team-id 738DY63GV2`
     两者断言输出 `{"stage":"macos-release-reverified",...,"passed":true}`。
   - 只读挂载 DMG：`hdiutil attach -readonly -nobrowse -noautoopen -mountpoint <W/mnt-arch 新建空目录> <V_DIR>/ShakeInk-0.2.0-mac-<arch>.dmg`；`ditto <mount>/玄印写作.app W/app-copy-<arch>/玄印写作.app`；在 `finally` 中立即普通 `hdiutil detach <mount>` 并复查 `hdiutil info -plist` 确认该挂载点消失。对拷出的 `W/app-copy-<arch>/玄印写作.app` 执行：`codesign --verify --deep --strict`、`xcrun stapler validate`、`spctl -a -t execute`、`lipo <app>/Contents/MacOS/玄印写作 -verify_arch <arm64 或 x86_64>`，并断言 `stat -f %Lp <app>` 为 `'755'`（目录权限 0755）。
   - 把 staging 的 `package-static-darwin-<arch>.json` 复制到 `E/build-info/mac-<arch>/package-static-darwin-<arch>.json`（**绝不**放进 `V_DIR` 或最终 `apple/` 目录），解析该 JSON 断言 `locales.kept` 深度等于 `['en.lproj', 'zh_CN.lproj']`；另在独立 Node 进程对拷出 app 的 `Contents/Resources/app` 调 fresh `verifyRuntimeDependencies(appRoot)` 断言 `removed` 为 `[]`（脚本从 `W/mac-<arch>/scripts/runtime-dependencies.mjs` import，x64 用 x64 Node）。
4. 基线逻辑体积对照（arm64、x64 各自做一次）：
   - 从本地 git 对象重组基线 DMG：`git archive 5f029f97030e122249405720dbdde6d1b57bd826 .vm-input/mac-<arch> | tar -x -C W/baseline-dmg-src-<arch>`（fresh 目录）；在该目录 `.vm-input/mac-<arch>` 内按 `part-[0-9][0-9][0-9]` 字典序拼接 `part-*` 生成 `ShakeInk-0.2.0-mac-<arch>.dmg`（与 `SHA256SUMS.txt` 放到同一个全新空目录），执行 `(cd <dir> && shasum -a 256 -c SHA256SUMS.txt)` 通过，并额外硬断言 SHA-256 全值：arm64 `c4296f41893b4dd207878ff5e4a2cb446370cd87cd911a23ad53db539d4234db`（字节 241,848,900）、x64 `5f13a74f0304c430a24bac01a18ed1ce2b895f652315953d09e4d977637ff922`（字节 251,122,675）。
   - 只读挂载基线 DMG，`ditto` 拷出基线 `玄印写作.app` 到 `W/baseline-app/<arch>/玄印写作.app` 后普通卸载；对基线 app 跑 `codesign --verify --deep --strict` 验证其为有效签名包。
   - 使用**同一个**测量脚本（`W/mac-<arch>/scripts/measure-package-size.mjs`，用法 `node scripts/measure-package-size.mjs <app路径>`）分别测量基线 `.app` 与新包 `W/app-copy-<arch>/玄印写作.app` 的 `logicalBytes` 与 `fileCount`（两个 JSON 保存到 `E/build-info/mac-<arch>/`）。硬门禁：
     - 新包 DMG 字节数严格小于基线 DMG 字节数（241,848,900 / 251,122,675）；
     - 新 `.app` `logicalBytes` 比基线减少量 `baselineLogical - newLogical >= 115343360`（110 MiB）且减少比例 `(baselineLogical - newLogical) / baselineLogical >= 0.15`。
5. 最终 DMG 解出 app 的功能探针（全部在 `W` 下的隔离副本上运行，使用与 app 架构一致的 Node）：
   - 跨平台合成 PDF 探针：对拷出的 `W/app-copy-<arch>/玄印写作.app/Contents/Resources/app`（先 `realpath`）调用：
     `node /tmp/shakeink-slim-release-20261225/mac-<arch>/scripts/verify-packaged-pdf-synthetic.mjs --app-root <realpath(appRoot)> --project /tmp/shakeink-slim-release-20261225/mac-<arch> --evidence <E/mac-<arch>-pdf-synth>`（x64 用 `arch -x86_64 "$XN/bin/node"` 替代 `node`；脚本内部复制临时副本做负例，原始 `.app` 字节不变）。断言结果 JSON `passed === true`、`checkedResourceHashes >= 201`、`pageCount === 2`、`renderedPages === 2`、`negativeMissingRejected === true`、`negativeCorruptRejected === true`、`restoredRenderPassed === true`。把 `pdf-synthetic-result.json` 与两张合成页 PNG 复制到 `verification/build-info/pdf-synthetic-mac-<arch>/`（合成图非私有可保留）。
   - 真实 178 页私有 PDF 完整探针（**仅在本机运行，绝不上传任何公开 CI/分支或证据目录**）：
     - 先核对私有原件 `$HOME/Documents/拆书/真实小说导入测试-20261026/原始小说/L01-老残游记.pdf` SHA-256 == `fb1a231fc2cf94f38412566ad200d0a6d245ca92cdb6bae565e5329b462e9598`。
     - 在 realpath 后的 `tmpdir()` 下新建 `mkdtemp` 目录 `workPdf`（含 `input/` 与 `out/` 子目录）；在 `input/` 写入：
       - `L01.pdf`（上述私有原件的临时副本）；
       - `sentinel.pdf`（用 `createRequire(join('W/mac-<arch>', 'package.json'))('pdf-lib')` 生成：`PDFDocument.create()`、`embedFont(StandardFonts.Helvetica)`、`addPage([400, 500])`、`drawText('Offline original PDF sentinel', {font, size: 20, x: 20, y: 400})`，与 `novel-import-pdf-package.test.ts:37-38` 完全相同的绘制参数）；
       - `resource-manifest.json`（`W/mac-<arch>/desktop/main/novel-import-pdf-resource-manifest.json` 字节复制）。
     - 子进程环境显式构造为纯对象 `{PATH: '/usr/bin:/bin:/usr/local/bin', HOME: workPdf, TMPDIR: workPdf, DISABLE_SYSTEM_FONTS_LOAD: '1', NODE_ENV: 'test'}`（**对象中无 `NODE_PATH` 键**；`appRoot` 参数先 `await realpath` 为 realpath 字符串）；用匹配架构 Node（arm64 `node`；x64 `arch -x86_64 "$XN/bin/node"`——注意 `arch -x86_64` 替换 Node 进程后探针内 `process.execPath`/`process.arch` 均为 x64，`spawn` 的 `executable` 用数组形式 `['/usr/bin/arch', ['-x86_64', XN_NODE, probeScript, realAppRoot, inputDir, outDir]]` 执行最干净）运行 `W/mac-<arch>/tests/fixtures/novel-import-pdf-package-probe.cjs`，设置 `{timeout: 165000, maxBuffer: 256*1024, env: 上述纯对象}`，断言 `stderr === ''` 且 stdout JSON `passed === true`、`nativeArchitecture === '<arch>'`（`arm64`/`x64` 对应 `process.arch` 值）、`negativeResources === 3`、`renderedPages === 3`、`inspectedPages === 178`、`sourceDecodedCharacters === 269`、`checkedResources >= 201`。
     - **隐私强制清理（在复制任何证据之前完成）**：探针运行完立刻删除 `out/` 下的 `L01-page89.png`、`L01-page178.png`、`sentinel.png`（全部页渲染 PNG 都删除）并 `rm -rf inputDir`（连带删除临时 `L01.pdf`）；检查保留在 `out/result.json` 的 JSON 键集合精确等于 `['workerHash', 'resourceProfileHash', 'renderedPages', 'negativeResources', 'inspectedPages', 'sourceDecodedCharacters', 'sourceTextHash', 'sourceProofHash']`（先读文件确认键集合恰为这些哈希/计数字段、不含 `text` 字段），核对无误后把 `result.json` 复制到 `E/build-info/`（后续进 `verification/build-info/`），最后 `rm -rf workPdf` 整个临时目录并断言路径不存在。在报告中记录「私有原件临时副本与全部渲染页 PNG 已删除，仅留存哈希与计数 `result.json`」及删除时间。
   - 真实四路径图片处理验证（驱动侧在对应架构树内运行）：
     - arm64（子 shell `cd /tmp/shakeink-slim-release-20261225/mac-arm64`，arm64 Node PATH）：`node scripts/verify-image-paths-packaged.mjs /tmp/shakeink-slim-release-20261225/app-copy-arm64/玄印写作.app/Contents/MacOS/玄印写作 $HOME/Projects/shakeink-desktop/docs/evidence/release-slim-20261225/mac-arm64-image-paths`。
     - x64（子 shell `cd /tmp/shakeink-slim-release-20261225/mac-x64`，PATH 前置 `$XN/bin`）：`arch -x86_64 "$XN/bin/node" scripts/verify-image-paths-packaged.mjs /tmp/shakeink-slim-release-20261225/app-copy-x64/玄印写作.app/Contents/MacOS/玄印写作 $HOME/Projects/shakeink-desktop/docs/evidence/release-slim-20261225/mac-x64-image-paths`。
     脚本驱动侧 `import('sharp')` 与 `process.execPath` 子进程均匹配树内原生模块架构。断言退出码 0、证据 JSON `passed === true`、四条路径全通过、页面错误与 HTTP 请求均为 0、正常退出码 0（不修改被测 `.app` 包内字节，签名保持有效——验证后可再跑一次 `codesign --verify --deep --strict` 复核签名仍有效并写入日志）。

### 5.2 阶段 3.5：macOS arm64 签名包打包测试门禁（在 `W/mac-arm64` 内，先于 x64 构建与四包汇总）

前置：arm64 最终 DMG 已完成构建、签名、公证、装订、独立复验与 §5.1 全部功能探针。若本门禁出现非白名单失败，**停止后续构建汇总与验收流程**，先定位修复（若改源码则重冻新 `S` 并重出受影响包）。

严格按下列三步顺序执行（子 shell `cd /tmp/shakeink-slim-release-20261225/mac-arm64`，`umask 022`，arm64 Node 24 PATH）：

1. 生成干净临时 ZIP（供 `package-archive.test.ts` 对比文件表与 CRC）：
   - 输出目录 `W/pkg-zip/` 新建，执行：`ditto -c -k --keepParent --norsrc --noextattr --noqtn --noacl /tmp/shakeink-slim-release-20261225/app-copy-arm64/玄印写作.app /tmp/shakeink-slim-release-20261225/pkg-zip/ShakeInk-0.2.0-mac-arm64.zip`（与 703 验证相同 flags，无 `._*`/`__MACOSX` 多余条目）。`package-archive.test.ts:18` 已核实读取环境变量 `SHAKEINK_TEST_PACKAGE_ZIP`，其 `:27-29` 断言 ZIP 条目以 `玄印写作.app/` 为前缀，与上面 `ditto --keepParent` 产出的 ZIP 结构完全匹配。
2. 运行官方 NI-PDF15 harness 获取带真实准入证据的 `appRoot`：
   - 在 `W/mac-arm64` 内执行 `node scripts/verify-novel-import-pdf-package.mjs`，stdout 保存到 `E/ni-pdf-harness.log`；解析 stdout 最后一个以 `{` 开头的 JSON 行，断言 `stage === 'novel-import-pdf-isolated-package-ready'`，取 `appRoot`；断言 `dirname(appRoot)/package-origin.json` 存在、`origin.isolatedAppRoot === appRoot` 且 `origin.admission` 四个布尔字段全为 `true`（全部由 harness 在 afterPack 真实验证生成，不手工附造）。
3. 单次运行完整 `npm run test:package`（不再重复单独跑 `novel-import-pdf-package.test.ts`）：
   - 设环境变量：`SHAKEINK_TEST_PACKAGE_APP=/tmp/shakeink-slim-release-20261225/app-copy-arm64/玄印写作.app`、`SHAKEINK_TEST_PACKAGE_ZIP=/tmp/shakeink-slim-release-20261225/pkg-zip/ShakeInk-0.2.0-mac-arm64.zip`、`SHAKEINK_PDF_PACKAGE_ROOT=<上一步解析出的 appRoot>`。
   - 运行 `npm run test:package`，stdout/stderr 完整保存到 `E/test-package-arm64.tap` 与 `.stderr.log`。
   - 解析 TAP 断言：
     - 汇总行 `# fail`（或 `fail` 汇总字段）**恰为 2**，`# cancelled`（`cancelled`）**恰为 0**，`# skipped`（`skipped`）**恰为 0**，且 `pass + fail === tests`；
     - 解析所有 `not ok` 条目（去除 `not ok <n> - ` 前缀与行尾 TAP directive）得到失败名称数组，其集合精确等于下面 2 个完整测试名组成的集合：
       1. `'MACREL-11 investigated damaged app fails real integrity without a Team requirement, then the new gate rejects it'`
       2. `'MACREL-11 investigated DMG is truly unsigned without Team filtering and rejected without mounting or mutation'`
     - 这 2 个 `not ok` 各自的 TAP YAML 诊断块中都包含 `ENOENT` 字符串（固定历史损坏样本路径不存在），且 TAP 中没有任何其他失败块。
   - 把总 `tests`/`pass`/`fail`/`skipped`/`cancelled` 原始计数与 2 个白名单失败说明写入 `04-implementation.md`/`05-verification.md` 及 `release/0.2.0/verification/build-info/test-package-summary.json`，原始 TAP 留存 `E`。`skipped !== 0` 时不自动放行：若实测出现非 0 `skipped`，逐项核对其 skip 原因并写进报告，且该门禁记为需复核状态（在 `03-tests.md` 同步此硬断言口径）。

x64 包构建完成后执行 §5.1 的独立 `verifyReleaseDirectory`、fresh `verifyRuntimeDependencies`、合成 PDF、178 页真实 PDF、四路径图片与签名复核（`packaged-resources.test.ts` 内含硬编码 `result.arch === 'arm64'` 断言，故不把该文件作为 x64 测试跑；x64 资源与依赖正确性由上述架构参数化的 `inspectPackagedApp`/`verifyProjectResources`/`verifyRuntimeDependencies`/`verifyPackagedDependencies` 与真机 VM 验收共同证明——在报告中写明这一分工）。

### 5.3 GitHub Actions 阶段 A：原生构建 Windows x64 与 Linux x64（只出包，不启动应用）

#### 5.3.0 workflow 文件集合与公共规则（唯一 4 文件变更）

在 `Cb` 树中相对 `S` 的 `.github/workflows/` 变更**精确为以下 4 个路径**（脚本常量 `WORKFLOW_DIFF_PATHS` 排序数组，§6 断言共用同一常量）：

1. `.github/workflows/release-020.yml`：**修改覆盖**为 Phase A build workflow（job 消息标记 `[sr020b-<batch>]`）。
2. `.github/workflows/release-020-target.yml`：**删除**。
3. `.github/workflows/release-020-verify.yml`：**新增** Phase B verify workflow（标记 `[sr020v-<batch>]`）。
4. `.github/workflows/release-020-retry.yml`：**新增** retry workflow（标记 `[sr020r-<batch>]`）。

**绝不创建 `.github/workflows/release-020-build.yml`**，也绝不保留旧 `release-020-target.yml`（消除写死旧 run/commit/hash 与复用旧产物的风险）。

所有 workflow 公共规则：
- 触发均为：
  ```yaml
  on:
    push:
      branches: ['build/0.2.0-vm']
  ```
- **每一个 job（含 `gate`、`preflight`、`retry-select` 等无 `needs` 的前置 job）都必须显式写 job 级 `if`**，禁止省略：
  - 无 `needs` 的 job 用：`if: ${{ contains(github.event.head_commit.message, '[sr020<X>-<batch>]') }}`（其中 `<X>` 为对应 workflow 的 `b`/`v`/`r`）；同时**每一个 job 显式写 `name:`**（固定字符串如 `preflight`、`package-win`、`package-linux`、`gate`、`verify-mac-arm64`、`verify-mac-x64`、`verify-win-x64`、`verify-linux-x64`、`retry-select`、`retry-gate`、`retry-mac-arm64` 等），使本地与 `gate` 通过未认证/认证 API 查 jobs 时按精确 `name` 字符串匹配，无 matrix 名称歧义。
  - 有 `needs` 的普通 job（`retry-select` 子 job 除外按各自规则）用：`if: ${{ success() && contains(github.event.head_commit.message, '[sr020<X>-<batch>]') }}`（保留 `success()`，前置失败即跳过）。retry 目标 job 的额外条件见 §5.3/§6 retry 段。
  - 三个标记子串 `[sr020b-`、`[sr020v-`、`[sr020r-` 两两互不包含，不会交叉触发 job；GitHub 对每次 push 虽会创建其余两个 workflow 的 run 记录，但其全部 job 因 `if` 为 false 而 `skipped`（workflow run `conclusion` 为 `success` 但 jobs 全 skipped），因此本地轮询器定位 run 时必须**同时匹配 `head_sha` 和 workflow `path`**（见 §7），绝不只按 `head_sha` 取第一个 run。
- `permissions`：workflow 顶层 `permissions: {contents: read, actions: read}`；job 级覆盖规则：
  - `{contents: write, actions: read}`：`preflight`、`package-win`、`package-linux`、`gate`（Phase B 首轮）、四个 `verify` target job；retry workflow 中 `retry-gate` 与四个 retry target job。用途：允许各自把 orphan 输出/证据分支用 `GITHUB_TOKEN` 推回仓库。
  - 其余 job（如 `retry-select`）保持 `{contents: read, actions: read}`。
  - `actions/upload-artifact@v4` 与 `actions/download-artifact@v4` 在该权限下已在上批验证可用。
- 钉死 commit SHA 的 Actions（与仓库现有 workflow 相同）：
  - `actions/checkout@11d5960a326750d5838078e36cf38b85af677262`
  - `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020`
  - `actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02`
  - `actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093`

安全推 orphan 分支函数 `push_orphan_dir <stage_dir> <branch_name>`（以下经过宿主 `bash -n` 与本地 bare 仓库行为自测的子 shell 版本，原样写进各 workflow 需要的 bash 步骤中）：

- 调用约定：`<stage_dir>` 是调用方在 `mktemp -d` 下专门拼装好的目录，**只含本次允许公开的文件**（不含 `.git`、不含任何密钥/凭据/私有文件）；`<branch_name>` 必须是本轮固定分支名（`release-020-` 前缀且含本批 `20261225a`）。函数在 `tmpd` 创建后先执行 `find "$stage" -type f -print || exit 1` 把将推送的全部文件路径打印到日志（该行放在 `cp` 之前）。
- 行为已在本地用临时 bare 仓库实测验证（`bash -n` 语法通过；首次推新分支退出码 0 且 stderr 为空；同名分支第二次推送因不可变检查退出码为 1 且无 unbound variable 报错；非 `release-020-` 前缀分支名退出码 2；远端提交 author/committer 精确为 `github-actions[bot]` noreply）。函数采用 `f() ( ... )` **子 shell 函数体**、所有变量不用 `local` 声明（保证 EXIT trap 执行时 `tmpd` 仍在子 shell 全局作用域内）、内部显式 `cmd || exit 1`（不依赖会被调用方 `||` 屏蔽的 `set -e`）、`trap 'rm -rf "$tmpd"' EXIT`（trap 不调用 `exit`，保留子 shell 原退出码并清理临时目录）：

  ```bash
  push_orphan_dir() (
    set -u
    set -o pipefail
    stage="$1"; branch="$2"
    case "$branch" in release-020-*) ;; *) exit 2 ;; esac
    tmpd="$(mktemp -d)" || exit 1
    trap 'rm -rf "$tmpd"' EXIT
    find "$stage" -type f -print || exit 1
    export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
    export GIT_AUTHOR_NAME='github-actions[bot]' GIT_COMMITTER_NAME='github-actions[bot]'
    export GIT_AUTHOR_EMAIL='41898282+github-actions[bot]@users.noreply.github.com' GIT_COMMITTER_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
    git -c core.hooksPath=/dev/null -c credential.helper= init -q "$tmpd/repo" || exit 1
    cp -R "$stage"/. "$tmpd/repo/" || exit 1
    cd "$tmpd/repo" || exit 1
    git -c core.hooksPath=/dev/null -c credential.helper= add -- . || exit 1
    git -c core.hooksPath=/dev/null -c credential.helper= commit -q -m "Release 020 $branch" || exit 1
    local_sha="$(git rev-parse HEAD)" || exit 1
    existing="$(git ls-remote https://github.com/${GITHUB_REPOSITORY}.git "refs/heads/$branch" | awk '{print $1}')" || exit 1
    [ -z "$existing" ] || exit 1
    GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0='http.https://github.com/.extraheader' GIT_CONFIG_VALUE_0="Authorization: Bearer $GH_TOKEN" \
      git -c core.hooksPath=/dev/null -c credential.helper= push -q https://github.com/${GITHUB_REPOSITORY}.git HEAD:refs/heads/"$branch" || exit 1
    remote_sha="$(git ls-remote https://github.com/${GITHUB_REPOSITORY}.git "refs/heads/$branch" | awk '{print $1}')" || exit 1
    [ -n "$local_sha" ] && [ "$local_sha" = "$remote_sha" ] || exit 1
    exit 0
  )
  ```

- 安全与不可变性质：
  - token 通过步骤 `env: GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` 传入（`run:` 文本不插值 `${{ secrets... }}`），只经 `GIT_CONFIG_VALUE_0` 环境变量传给 `git push` 子进程，不进 `git` argv、不写 `.git/config`、不设 `remote`、不使用 credential.helper；`GIT_CONFIG_NOSYSTEM=1`/`GIT_CONFIG_GLOBAL=/dev/null` 屏蔽系统/全局 git 配置注入；`core.hooksPath=/dev/null` 防 hooks。
  - `git add -- .` 只作用于隔离空仓库内由调用方专门拼装的 `stage` 副本；不可变规则保证 `push` 前远端该分支必须不存在、推送非 force、推后 `ls-remote` 与本地 commit SHA 一致。
  - 调用方写法：`push_orphan_dir "$stage" "<完整分支名>" || exit 1`，步骤 `env` 传 `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` 与 `GITHUB_REPOSITORY: ${{ github.repository }}`（子 shell 函数内同时读取这两个 env）。
- 本地宿主自测（阶段 1 TDD 期间执行并保存 `E/tdd/push-helper-selftest.log`）：从最终 `Cb` 用的 workflow 文本中提取上述 `push_orphan_dir` 函数原文，在测试副本里把 `https://github.com/${GITHUB_REPOSITORY}.git` 字符串替换为宿主临时 bare 仓库路径（并用普通 `git -c core.hooksPath=/dev/null push "$url" ...` 替换带 `GIT_CONFIG_COUNT` 的 push 行——两处替换均用 `.replace` 并断言替换后文本不含 `https://github.com/${GITHUB_REPOSITORY}`），运行三项用例：① 新分支推成功且远端 ref == 本地 commit；② 同分支再推返回非零且原远端 ref SHA 不变；③ 非法前缀返回 2 且无临时目录泄漏。测试替换只发生在临时副本，正式 workflow 保持上面的原函数不变。

`preflight` job（`name: preflight`，`runs-on: ubuntu-22.04`，`timeout-minutes: 5`，无 `needs`，`if` 带 `[sr020b-<batch>]`，`permissions: {contents: write, actions: read}`）：

- 步骤：在一个 `mktemp -d` 的 stage 目录写 `preflight.txt`（内容含批次名与 `github.sha`），定义上面的安全函数后用 `env: {GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}, GITHUB_REPOSITORY: ${{ github.repository }}}` 执行 `push_orphan_dir "$stage" "release-020-pf-<batch>" || exit 1`。`preflight` 失败则 `package-win`/`package-linux` 因 `needs: preflight` 跳过，本地轮询很快发现，停下如实处理（不继续白跑大构建）。

#### `package-win` job（`name: package-win`，`runs-on: windows-2022`，`timeout-minutes: 40`，`needs: preflight`，`if: ${{ success() && contains(github.event.head_commit.message, '[sr020b-<batch>]') }}`，`permissions: {contents: write, actions: read}`）

job `env`：`NEXT_TELEMETRY_DISABLED: '1'`、`NODE_OPTIONS: --max-old-space-size=6144`、`npm_config_registry: https://registry.npmjs.org/`、`npm_config_replace_registry_host: 'always'`。

步骤顺序：
1. `git config --global core.autocrlf false`（bash，在 checkout 前执行）。
2. `actions/checkout`：`with: {ref: ${{ github.sha }}, persist-credentials: false, fetch-depth: 1}`（**不做 sparse**，完整检出 `Cb`——`Cb` 树无 `.vm-input`，含完整 `docs/migration-map.json` 等全部源码与资源）。checkout 后立即执行 `git config core.autocrlf false && git diff --quiet`（断言无 CRLF 转换导致的 tracked diff）。
3. `actions/setup-node`：`with: {node-version: 24.18.0}`。
4. 构建（bash 步骤，首行 `umask 022`；cwd `$GITHUB_WORKSPACE`）：`npm ci --no-audit --no-fund` → `node node_modules/electron/install.js` → `npm run generate:test` → `npm run package`（win32 `releaseMode` 为 `'windows'`，`package-desktop.mjs` 默认 target 走 NSIS；`verify-macos-release.mjs --preflight` 非 darwin 输出 `applicable:false` 正常继续；`createPackagingConfiguration` `forceCodeSigning:false` 未签 Authenticode）。
5. 包级门禁与合成 PDF（bash 步骤，把一段 Node 脚本写到 `$RUNNER_TEMP/check-win-pkg.mjs` 执行，stdout/stderr 保存到 `$RUNNER_TEMP/build-info/static-check.log`）：
   - `mkdir -p "$RUNNER_TEMP/build-info"` 与 `$RUNNER_TEMP/pdf-evidence`；用 Node 读 `release/.staging` 下以 `local-x64-` 开头的目录项，断言**恰好 1 个**目录记为 `stageDir`；`appRoot = join(stageDir, 'win-unpacked', 'resources', 'app')`，断言 `appRoot/package.json` 存在（记录路径到 `$RUNNER_TEMP/pkg-paths.json`）。
   - 运行合成 PDF 探针：`node scripts/verify-packaged-pdf-synthetic.mjs --app-root "<appRoot>" --project "$PWD" --evidence "$RUNNER_TEMP/pdf-evidence"`（断言退出码 0 且 `pdf-synthetic-result.json` `passed === true`）。
   - 静态/依赖门禁脚本断言（该脚本位于 `$RUNNER_TEMP`，import 工作区模块一律用绝对 file URL 动态 import，禁止相对 `./scripts/...` 路径）：脚本开头定义 `import {join} from 'node:path'; import {pathToFileURL} from 'node:url'; import {realpathSync} from 'node:fs'; const ws = realpathSync(process.env.GITHUB_WORKSPACE); const imp = rel => import(pathToFileURL(join(ws, rel)).href);`（cwd 校验断言 `realpathSync(process.cwd()) === ws`）。
     - `package-static-win32-x64.json`（精确文件名，在 `stageDir` 根下）：`locales.kept` 深度等于 `['en-US.pak', 'zh-CN.pak']`；`runtimeDependencies.prunedFiles` 的 `bytes` 总和 `>= 73400320`（70 MiB）；`runtimeDependencies.libc.applied === false`。
     - 通过上述 `imp` 加载模块：`const {verifyRuntimeDependencies} = await imp('scripts/runtime-dependencies.mjs')`、`const {verifyPackagedDependencies} = await imp('scripts/inspect-packaged-app.mjs')`；对 `appRoot` 重新调 fresh `verifyRuntimeDependencies(appRoot)` 断言 `removed` `deepEqual []`；调 `verifyPackagedDependencies(appRoot)` 正常返回无抛错。
     - 把 `package-static-win32-x64.json` 与 `pdf-evidence` 整个目录复制进 `$RUNNER_TEMP/build-info/`（`build-info/pdf-evidence/...` 子目录，`build-info/` 内容随后进 `out` orphan 分支的 `build-info/` 子目录，**绝不放进 `candidate/`**）。
6. 收集安装包（步骤 `id: collect`，`shell: bash`，`env: BUILD_COMMIT: ${{ github.sha }}`）：`node scripts/release-vm-artifact.mjs collect win-x64 release/.staging candidate`（脚本内部断言唯一 staging、唯一安装包 `ShakeInk-0.2.0-win-x64.exe`、PE/NSIS 标记，生成 `candidate/ShakeInk-0.2.0-win-x64.exe` 与 `candidate/artifact.json` 两文件，并向 `GITHUB_OUTPUT` 写 `sha256` 与 `name`）。加一步 Node 断言 `readdir('candidate').sort()` 深度等于 `['ShakeInk-0.2.0-win-x64.exe', 'artifact.json'].sort()` 且 `artifact.json.sourceCommit === '${{ github.sha }}'`（通过 env 读取 `EXPECTED_COMMIT: ${{ github.sha }}` 比较，不字符串拼接进代码）。
7. `actions/upload-artifact`：`with: {name: package-win-x64, path: candidate/, compression-level: 0, retention-days: 7, if-no-files-found: error}`。
8. 推送 orphan 输出分支 `release-020-out-<batch>-win-x64`（bash 步骤，`env: {GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}, GITHUB_REPOSITORY: ${{ github.repository }}}`）：
   - 在 `mktemp -d` 下建 `stageOut` 目录：里面建 `parts/` 子目录，用 Node 脚本把 `candidate/ShakeInk-0.2.0-win-x64.exe` 按 **40 MiB（41,943,040 字节）** 切成 `parts/part-000`、`parts/part-001`...（`part-` + 三位零填充十进制）；`stageOut/` 根复制 `candidate/artifact.json` 并写 `SHA256SUMS.txt`（内容为 `<sha256>  ShakeInk-0.2.0-win-x64.exe\n`）；把 `$RUNNER_TEMP/build-info` 复制为 `stageOut/build-info`。
   - 自检脚本：按 `parts/` 中文件名 `.sort()` 顺序（断言文件名列表等于 `part-000` 到 `part-(n-1)` 连续无缺号且每个文件大小 ≤ 41,943,040）拼接流式计算 SHA-256 == `artifact.json.sha256` 与 `SHA256SUMS.txt` 哈希，拼接总字节数 == `artifact.json.size`；然后 `push_orphan_dir "$stageOut" "release-020-out-<batch>-win-x64" || exit 1`。

#### `package-linux` job（`name: package-linux`，`runs-on: ubuntu-22.04`，`timeout-minutes: 40`，`needs: preflight`，`if: ${{ success() && contains(github.event.head_commit.message, '[sr020b-<batch>]') }}`，`permissions: {contents: write, actions: read}`）

job `env` 同 Windows（Node 选项与 npm registry 固定）。

步骤顺序：
1. `actions/checkout`：`with: {ref: ${{ github.sha }}, persist-credentials: false, fetch-depth: 1}`（完整 checkout `Cb`）。
2. `actions/setup-node`：`with: {node-version: 24.18.0}`。
3. 构建（bash，首行 `umask 022`）：`npm ci --no-audit --no-fund` → `node node_modules/electron/install.js` → `npm run generate:test` → `npm run package`（`releaseMode` `'linux'`，默认 AppImage，顶层 `appImage.compression: 'xz'` 生效）。
4. 包级门禁与静态 xz/musl/裁剪检查（写 `$RUNNER_TEMP/check-linux-pkg.mjs` 执行）：
   - 找唯一 `release/.staging/local-x64-*` 目录 `stageDir`，`appRoot = join(stageDir, 'linux-unpacked', 'resources', 'app')`；断言 `appRoot/package.json` 存在；找 staging 根下的安装包 `ShakeInk-0.2.0-linux-x86_64.AppImage` 存在。
   - 跑合成 PDF 探针到 `$RUNNER_TEMP/pdf-evidence`（断言 `passed === true`）。
   - 静态/依赖门禁断言（同样使用上面的 `ws` 与 `imp = rel => import(pathToFileURL(join(ws, rel)).href)` 绝对 file URL 动态 import 规则加载工作区脚本，禁止相对 `./scripts/` import）：
     - `package-static-linux-x64.json`（在 `stageDir` 根下，精确文件名）：`locales.kept` 深度等于 `['en-US.pak', 'zh-CN.pak']`；`prunedFiles` 的 `bytes` 总和 `>= 73400320`（70 MiB）；`runtimeDependencies.libc.applied === true` 且 `reason === 'applied'`。
     - musl 跳过字节计算：`skipped = runtimeDependencies.skipped`（字符串路径数组）；`topSkipped = skipped.filter(p => !skipped.some(other => other !== p && p.startsWith(other + '/')))`；断言 `topSkipped.length > 0` 且 `topSkipped` 无重复；对每个 `p` 在 `runtimeDependencies.removedPackages` 中 `find(x => x.path === p)` 必须存在（找不到抛错）；`muslSkippedBytes = sum(对应 bytes)`；断言 `muslSkippedBytes >= 41943040`（40 MiB）。
     - 包内 `node_modules/@img` 与 `node_modules/@napi-rs` 目录的 `readdir` 项中，含 `musl`（小写化后 `includes('musl')`）的条目数组都深度等于 `[]`（直接证明 musl 包目录不在最终 app 内）；同时用 `muslPackageName` 校验包内这两目录名无 musl 命中。
     - 通过 `await imp('scripts/runtime-dependencies.mjs')` 与 `await imp('scripts/inspect-packaged-app.mjs')` 取得函数后跑 fresh `verifyRuntimeDependencies(appRoot)`：`removed` 深度等于 `[]`、`libc.applied === true`（终态 libc 判定仍 applied）；`verifyPackagedDependencies(appRoot)` 通过。
     - AppImage 静态 squashfs xz 检查：用 `const {evaluateAppImageXzHeader} = await imp('scripts/release-guest-accept.mjs')` 加载导出函数（其中 `imp` 为上面定义的基于 `ws` 绝对路径 `pathToFileURL` 的动态 import helper），读最终 `.AppImage` 前 **4 MiB**（`4 * 1024 * 1024`）到 Buffer，调用 `evaluateAppImageXzHeader(buf)` 计算结果，断言 `passed === true`（`compression === 4` 且 `blockSize === 1048576`），保存完整返回值。
     - 汇总写 `$RUNNER_TEMP/build-info/slimming-static.json`（含 `prunedFilesBytes`、`muslSkippedBytes`、`topSkipped` 列表、`locales.kept`、squashfs header 字段、fresh `removed` 计数 0），并把 `package-static-linux-x64.json` 与 `pdf-evidence/` 复制进 `$RUNNER_TEMP/build-info/`（均不进 `candidate/`）。
5. `collect`（`id: collect`，`env: BUILD_COMMIT: ${{ github.sha }}`）：`node scripts/release-vm-artifact.mjs collect linux-x64 release/.staging candidate`；断言 `candidate/` 恰好为 `ShakeInk-0.2.0-linux-x86_64.AppImage` 与 `artifact.json` 两文件、`artifact.json.sourceCommit === github.sha`。
6. `actions/upload-artifact`：`name: package-linux-x64`，其余参数同 Win（`compression-level: 0`、`retention-days: 7`、`if-no-files-found: error`）。
7. 切分与推 orphan 分支 `release-020-out-<batch>-linux-x64`：与 Win 第 8 步相同（分片大小 40 MiB 放 `parts/`，根放 `artifact.json`/`SHA256SUMS.txt` 与 `build-info/`），自检拼接哈希后 `push_orphan_dir` 成功（`ls-remote` 核对一致）。

本地从 orphan 分支取回 Win/Linux 安装包（Phase A 完成后，§5.4 前置）：

- 初始化一次独立裸仓库：`git init --bare /tmp/shakeink-slim-release-20261225/fetch.git`（不配置 `origin`，不使用主仓 alternates——这两个 orphan 是单 commit 独立分支，直接 `--depth=1` 拉取 self-contained 不依赖其他历史对象）。
- 对每个目标 `<target>` ∈ `{win-x64, linux-x64}`，分支 `<branch>` = `release-020-out-<batch>-<target>`：
  - 远端 ref SHA：`remote_sha=$(git ls-remote git@github.com:mySingleLive/shakeink-desktop.git "refs/heads/$branch" | awk '{print $1}')`（SSH URL 完整给出，断言 `remote_sha` 为 40 hex）。
  - 浅拉到独立 ref：`git --git-dir=/tmp/shakeink-slim-release-20261225/fetch.git fetch --depth=1 git@github.com:mySingleLive/shakeink-desktop.git "+refs/heads/$branch:refs/slim/out-$target"`（分支各自独立 ref 名，互不覆盖）。
  - 核对 `git --git-dir=... rev-parse "refs/slim/out-$target"` == `remote_sha`，并核对 `git --git-dir=... log -1 --format='%an|%ae|%cn|%ce' "refs/slim/out-$target"` 精确为 `github-actions[bot]|41898282+github-actions[bot]@users.noreply.github.com|github-actions[bot]|41898282+github-actions[bot]@users.noreply.github.com`。
  - 导出到 fresh 空目录 `W/raw-out-<target>/`（先断言目录不存在再 `mkdir -p`）：`git --git-dir=... archive "refs/slim/out-$target" | tar -x -C <dir>`。
  - 在 `<dir>` 核对：`readdir` 根项集合 == `{parts, artifact.json, SHA256SUMS.txt, build-info}`；`parts/` 内文件名排序后精确为 `part-000`..`part-(n-1)` 连续序列；用 Node 按 `part-%03d` 字典序流式拼接各分片到另一个 fresh 目录 `W/reassembled/<target>/<name>`，计算重组文件字节数 == `artifact.json.size` 且流式 SHA-256 == `artifact.json.sha256` == `SHA256SUMS.txt` 解析出的哈希；`artifact.json.target === target`、`artifact.json.version === '0.2.0'`、`artifact.json.sourceCommit === Cb`（40 hex 相等）。Win 核对 `MZ`/`PE\0\0`/NSIS 头标记（照 `release-vm-artifact.mjs:69-74` 规则），Linux 核对 ELF 64 位 x86-64（字节 0–5 `\x7fELF\x02\x01`、偏移 18 uint16LE `0x3e`、偏移 8–10 `'AI\x02'`）并在本地对重组 AppImage 前 4 MiB 再跑 `evaluateAppImageXzHeader` 断言 `passed === true`（本地 macOS 直接对字节跑纯函数，不执行 Linux 文件）。Linux 重组文件 `chmod 755`。
  - 核对 `<dir>/build-info` 内静态报告与 PDF 结果 `passed === true`（复核 Linux `slimming-static.json` 的 `muslSkippedBytes`、`prunedFilesBytes`、squashfs header 值满足门禁），将 `<dir>/build-info` 复制保存到 `E/build-info/<target>/`（供后续进 `verification/build-info/`）。

### 5.4 本地汇总四包齐备（严格在 GitHub VM 验证与本地 VM 验证之前）

前置条件（全部满足才执行本步）：
- arm64 Mac 包已完成 §5.1 + §5.2 全部构建、签名公证装订、独立复验、功能探针与打包测试门禁；x64 Mac 包已完成 §5.1 全部构建、签名公证装订、独立复验与功能探针。
- Win x64 与 Linux x64 包已由 Phase A 构建完成（producer run `status === 'completed'`、`conclusion === 'success'` 且两个 package job `success`），并已通过 SSH orphan 分片拉取、重组与全部哈希/来源/静态门禁核对，保存在 `W/reassembled/<target>/<name>`。

步骤：
1. 断言 `release/0.2.0` 尚不存在，`release/` 根当前为空（仅 `release/` 目录本身）；创建 `release/0.2.0/`。把四个最终安装包复制到 `release/0.2.0/` 根：`ShakeInk-0.2.0-mac-arm64.dmg`、`ShakeInk-0.2.0-mac-x64.dmg` 来自对应 `V_DIR`，Win `.exe` 与 Linux `.AppImage` 来自 `W/reassembled/<target>/`（AppImage 权限 `chmod 755`，DMG/exe `chmod 644`）。
2. 用脚本流式计算四个安装文件的字节与 SHA-256：断言每个字节数严格小于基线（`241848900` / `251122675` / `206371333` / `260120332`），且四个哈希互不相同；写 `release/0.2.0/SHA256SUMS.txt`（按文件名升序 4 行 `<sha256>  <文件名>\n`），在 `release/0.2.0` 目录内执行 `shasum -a 256 -c SHA256SUMS.txt` 四项全 `OK`。
3. 创建 `release/0.2.0/apple/mac-arm64/` 与 `release/0.2.0/apple/mac-x64/`：原样复制各自 `V_DIR` 的 4 个文件（`cp` 后核对 `readdir` 各恰好 4 项）；随后用产出树脚本复验这两个目标目录（脚本位置决定 `project` = `W/mac-<arch>`）：
   - `node /tmp/shakeink-slim-release-20261225/mac-arm64/scripts/verify-macos-release.mjs $HOME/Projects/shakeink-desktop/release/0.2.0/apple/mac-arm64 --team-id 738DY63GV2`（arm64 Node）
   - `arch -x86_64 "$XN/bin/node" /tmp/shakeink-slim-release-20261225/mac-x64/scripts/verify-macos-release.mjs $HOME/Projects/shakeink-desktop/release/0.2.0/apple/mac-x64 --team-id 738DY63GV2`
   两者必须输出 `"passed":true`（证明 `apple/` 子目录内文件哈希、`release.json`、签名、票据与 Gatekeeper 全部通过）。
4. 用本地**未认证 API**（带 `User-Agent` 与 `If-None-Match` ETag，遵守 §7 节流器）查询 `/repos/mySingleLive/shakeink-desktop/actions/runs?branch=build/0.2.0-vm&head_sha=<Cb>&per_page=20`：
   - 从返回 `workflow_runs` 中过滤 `r.head_sha === Cb && r.event === 'push' && String(r.path ?? '').split('@')[0] === '.github/workflows/release-020.yml'`（REST `workflow_runs[].path` 形如 `.github/workflows/release-020.yml@build/0.2.0-vm`，先按第一个 `@` 截取前缀）（**必须匹配 `path`**，排除同时因 push 创建但全 job skipped 的 verify/retry workflow run）；断言恰好 1 个候选 run，记其 `id` 为 `producerRunId`（整数）；断言该 run `status === 'completed'` 且 `conclusion === 'success'`。
   - 查询 `/actions/runs/<producerRunId>/jobs?per_page=50`，按 job `name` 精确找 `package-win` 与 `package-linux`：断言各自存在且 `status === 'completed'`、`conclusion === 'success'`、`completed_at` 为非空 UTC 时间；断言二者 `completed_at` 均 ≤ 当前时间且各自有非空 `runner_id`（确实被 runner 执行过）。
   - 原始查询响应摘要保存到 `E/phase-a-producer.json`。
5. 在 `release/0.2.0/verification/` 写入 `ready.json`（`mkdir` 后写）：
   ```json
   {"format":"shakeink-020-slim-ready","schemaVersion":1,"version":"0.2.0","sourceSnapshot":"<S>","packageCommit":"<Cb>","producerRunId":<整数 producerRunId>,"readyAt":"<UTC ISO 毫秒时间>","names":{"mac-arm64":"ShakeInk-0.2.0-mac-arm64.dmg","mac-x64":"ShakeInk-0.2.0-mac-x64.dmg","win-x64":"ShakeInk-0.2.0-win-x64.exe","linux-x64":"ShakeInk-0.2.0-linux-x86_64.AppImage"},"sizes":{...实测字节...},"hashes":{...实测小写sha256...}}
   ```
   断言 `ready.json.hashes` 与 `SHA256SUMS.txt` 逐项一致；同时把四个安装包与基线的字节对比表写入 `E/size-comparison.json`（后续进报告与 `verification/`）。
6. `readyAt` 落盘之后、任何本地 VM 启动或 `Cv` push 之前，统一执行一个 sleep 检查脚本：计算 `Date.now() - Date.parse(readyAt)`，若小于 `10,000`ms 则 `sleep` 剩余毫秒数再加 500ms 缓冲，确保此后任何动作都发生在 `readyAt + 10.5s` 之后。该动作记录日志到 `E/ready-to-verify-gate.log`（本地 VM 驱动器与 `Cv` push 脚本启动时也都再检查一次当前时间 ≥ `readyAt + 10s`，双保险）。

### 5.5 GitHub Actions 阶段 B：四包齐备后的目标 OS 托管 VM 验收（`release-020-verify.yml`）

#### 5.5.1 `Cv` 验收提交与固定输入文件（§6 构造推送）

`Cv` 树 = `Cb` 树 + `.vm-input/mac-arm64/{part-*,SHA256SUMS.txt}` + `.vm-input/mac-x64/{part-*,SHA256SUMS.txt}` + `.release-input/verify-input.json`：

- `.vm-input/<target>` 制作：把 `release/0.2.0/ShakeInk-0.2.0-mac-<arch>.dmg` 按 **44 MiB（46,137,344 字节）** 切成 `part-000`...（`part-%03d` 三位零填充，每片 ≤ 46,137,344 字节 < GitHub 100 MiB 限制）；`SHA256SUMS.txt` 内容为 `<该 DMG 的 sha256>  ShakeInk-0.2.0-mac-<arch>.dmg\n`（sha256 必须与 `ready.json.hashes['mac-<arch>']` 相等）。推前本地脚本拼接全部 `part-*` 重算 SHA-256 复核 == `ready.json.hashes`；断言 `.vm-input` 下只有这两个 target 目录、每个目录只有 `part-*`（连续编号）与 `SHA256SUMS.txt`。
- `.release-input/verify-input.json`（UTF-8 JSON，< 16 KiB）：由 `ready.json` 提取公开字段生成：
  `{"schemaVersion":1,"version":"0.2.0","readyAt":<ready.json.readyAt>,"sourceSnapshot":<S>,"packageCommit":<Cb>,"producerRunId":<整数>,"names":<同 ready.json.names>,"sizes":<同 ready.json.sizes>,"hashes":<同 ready.json.hashes>}`。不含任何本地路径、密钥或个人数据。

#### 5.5.2 `release-020-verify.yml` 结构与 `gate` job

workflow 触发、job `if`（全部含 `success()`（无 `needs` 的 `gate` 用纯 `contains(...)`）且标记为 `[sr020v-<batch>]`）、显式 `name:`、permissions 均按 §5.3.0 公共规则；`gate` 与四个 `verify` job 的 `permissions` 都是 `{contents: write, actions: read}`。公共 env：在 workflow 顶层 `env` 设置 `NEXT_TELEMETRY_DISABLED: '1'`。

`gate` job（`name: gate`，`runs-on: ubuntu-22.04`，`timeout-minutes: 15`，无 `needs`，`if: ${{ contains(github.event.head_commit.message, '[sr020v-<batch>]') }}`，`permissions: {contents: write, actions: read}`）：

1. `actions/checkout`：`with: {ref: ${{ github.sha }}, persist-credentials: false, fetch-depth: 1, sparse-checkout-cone-mode: false, sparse-checkout: ...}`，sparse 块精确包含：
   ```
   /.release-input/verify-input.json
   /.vm-input/mac-arm64/*
   /.vm-input/mac-x64/*
   /package.json
   ```
2. `actions/setup-node` `node-version: 24.18.0`。
3. 门禁检查脚本（bash 首行先 `mkdir -p "$RUNNER_TEMP/gate-evidence"` 确保目录存在再执行 `tee`，脚本写到 `$RUNNER_TEMP/gate-check.mjs` 执行，stdout/stderr 落 `$RUNNER_TEMP/gate-evidence/gate-check.log`；`env` 传 `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`、`GITHUB_REPOSITORY: ${{ github.repository }}`）：
   - 读 `.release-input/verify-input.json` 并校验：`schemaVersion === 1`、`version === '0.2.0'`、`packageCommit`/`sourceSnapshot` 为 40 hex、`producerRunId` 为安全正整数、`readyAt` 为可解析时间且 `Date.parse(readyAt) < Date.now()`、`hashes` 的键集合精确为 `['linux-x64','mac-arm64','mac-x64','win-x64']` 且值均为 64 位小写 hex、`names` 精确等于预期 4 个文件名映射、`sizes` 各值为正整数。
   - 用 Node `fetch` 请求 `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${producerRunId}` 与 `/actions/runs/${producerRunId}/jobs?per_page=50`（headers：`Authorization: 'Bearer ' + process.env.GH_TOKEN`、`Accept: 'application/vnd.github+json'`、`User-Agent: 'shakeink-gate'`、`X-GitHub-Api-Version: '2022-11-28'`；任何非 2xx 直接抛错失败；不把 headers 或 token 打印到日志）：断言 run `id === producerRunId`、`head_sha === packageCommit`、`status === 'completed'`、`conclusion === 'success'`、`String(run.path ?? '').split('@')[0] === '.github/workflows/release-020.yml'`（`run` 即该 fetch 解析出的 run 响应 JSON 对象；REST `path` 形如 `.github/workflows/x.yml@<ref>`，故取第一个 `@` 前前缀比较）；jobs 数组按 `name` 找 `package-win` 与 `package-linux`，各自存在且 `status === 'completed'`、`conclusion === 'success'`、`completed_at` 非空，且两者 `completed_at` 均 ≤ `gate` 当前时间（另把二者 `completed_at` 最大值写入 `producer-gate.json` 的 `producersCompletedAtMax` 供本地服务端时间戳核对）。
   - 重组两张 Mac DMG：分别在 `$RUNNER_TEMP/dmg-stage/arm64/` 与 `$RUNNER_TEMP/dmg-stage/x64/`（各自 fresh 目录）按 `part-[0-9][0-9][0-9]` 字典序拼接 workspace `.vm-input/mac-arm64/part-*` 成完整文件名 `ShakeInk-0.2.0-mac-arm64.dmg`（x64 同理），并把对应 `.vm-input/mac-<arch>/SHA256SUMS.txt` 复制到同目录；断言 `parts` 列表与 `part-000..part-(n-1)` 连续无缺号；对每个目录执行 `(cd <dir> && shasum -a 256 -c SHA256SUMS.txt)` 退出码 0；计算 DMG SHA-256 断言 == `verify-input.json.hashes['mac-arm64']`/`['mac-x64']` 且字节数 == `sizes` 对应值；读取 DMG 末尾 512 字节断言前 4 字节 latin1 为 `'koly'`（与 `release-vm-artifact.mjs:62-65` 一致）。把每张 DMG 的 `sha256`、`size`、`koly` 检查通过结果写入 `$RUNNER_TEMP/gate-evidence/mac-dmg-check.json`。
   - 把上述 producer run 摘要（`id`、`head_sha`、`status`、`conclusion`、`path`、`created_at`、两个 package job 的 `name`/`conclusion`/`started_at`/`completed_at` 以及 `producersCompletedAtMax`）写 `$RUNNER_TEMP/gate-evidence/producer-gate.json`。
4. 证据哈希清单与推送（步骤 `id: pushev`，`env` 传 `GH_TOKEN`/`GITHUB_REPOSITORY`）：
   - Node 脚本生成 `$RUNNER_TEMP/gate-evidence/evidence-sha256.json`：遍历 `gate-evidence` 顶层普通文件，排除 `evidence-sha256.json` 自身，得到 `{filename: {size, sha256}}` 对象（所有 key 均为纯文件名不含 `/`）写入该文件。
   - 调用 §5.3.0 的 `push_orphan_dir` 把 `$RUNNER_TEMP/gate-evidence` 推到 orphan 分支 **`release-020-evidence-<batch>-r1-gate`**（`push_orphan_dir ... || exit 1`；`push_orphan_dir` 内部 `ls-remote` 已校验远端 ref == 本地 commit）。
   - 同时 `actions/upload-artifact`（`if: ${{ always() }}`，`name: gate-evidence-<batch>`，`path` 指向 `gate-evidence/`，`retention-days: 7`）作备份。任何门禁断言失败或证据推送失败都会使 `gate` job `conclusion` 非 `success`（不掩盖失败、不需要 `exit 0` 覆盖），从而阻止 `verify` 启动。

#### 5.5.3 四个 `verify` job（全部 `needs: [gate]`）

四个 job 分别为：
- `verify-mac-arm64`：`name: verify-mac-arm64`，`runs-on: macos-15`，`timeout-minutes: 45`
- `verify-mac-x64`：`name: verify-mac-x64`，`runs-on: macos-15-intel`，`timeout-minutes: 45`
- `verify-win-x64`：`name: verify-win-x64`，`runs-on: windows-2022`，`timeout-minutes: 35`
- `verify-linux-x64`：`name: verify-linux-x64`，`runs-on: ubuntu-22.04`，`timeout-minutes: 35`

四个 job 公共配置：`if: ${{ success() && contains(github.event.head_commit.message, '[sr020v-<batch>]') }}`（确保 `gate` 成功才运行）、`permissions: {contents: write, actions: read}`。

每个 job 的步骤骨架（按平台差异在下面逐条列明，所有 `if` 条件与路径明确无歧义）：

1. **主 checkout**（`actions/checkout`）：
   ```yaml
   with:
     ref: ${{ github.sha }}
     persist-credentials: false
     fetch-depth: 1
     sparse-checkout-cone-mode: false
     sparse-checkout: |
       /package.json
       /package-lock.json
       /scripts/release-vm-artifact.mjs
       /scripts/release-guest-accept.mjs
       /.release-input/verify-input.json
   ```
   两个 Mac job 在上述块末尾**各追加一行**对应路径（`verify-mac-arm64` 加 `/.vm-input/mac-arm64/*`，`verify-mac-x64` 加 `/.vm-input/mac-x64/*`）；Win/Linux job 不追加 `.vm-input`。
2. **基线 checkout**（**仅** `verify-mac-arm64` 与 `verify-mac-x64`）：另一个 `actions/checkout` 步骤，`with: {ref: 5f029f97030e122249405720dbdde6d1b57bd826, path: baseline-src, persist-credentials: false, fetch-depth: 1, sparse-checkout-cone-mode: false, sparse-checkout: '/.vm-input/mac-<arch>/*'}`（`<arch>` 对应 `arm64` 或 `x64`，字符串写完整路径不用占位）。
3. **`setup-node`**：`actions/setup-node`，`with: {node-version: 24.18.0}`（位于所有 `node`/`npm` 调用之前）。
4. **安装 Playwright driver 到独立目录**（bash 步骤，cwd `$GITHUB_WORKSPACE`）：
   - `PW_VER=$(node -p "require('./package-lock.json').packages['node_modules/playwright'].version")`
   - `npm install --prefix "$RUNNER_TEMP/driver" --no-fund --no-audit --ignore-scripts "playwright@$PW_VER"`
   - 用 Node 断言 `_electron` 可加载：`node -e "const {createRequire}=require('module');const r=createRequire(process.argv[1])('playwright');if(!r._electron)process.exit(1)" "$RUNNER_TEMP/driver/package.json"`。
5. **输入与下载步骤**（按平台）：
   - `read-input` 步骤（四个 job 都有，`id: inp`，bash）：Node 读 `$GITHUB_WORKSPACE/.release-input/verify-input.json`，把 `producer_run_id`（整数字符串）与 `round`（固定 `'r1'`）写入 `$GITHUB_OUTPUT`（`echo "producer_run_id=$v" >> "$GITHUB_OUTPUT"`）。
   - `download-artifact`（**仅 Win 与 Linux** job）：`id: dl`，`continue-on-error: true`，`uses: actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093`，`with: {name: package-win-x64（Linux 为 package-linux-x64）, path: candidate, run-id: ${{ steps.inp.outputs.producer_run_id }}, github-token: ${{ github.token }}, repository: ${{ github.repository }}}`。Mac 两个 job 无此步骤（后续检查 `DL_OUTCOME` 对 Mac 传固定字符串 `'not-applicable'`）。
6. **`pre` 前置检查步骤（`id: pre`，bash，`if: ${{ always() }}` 配合内部捕获退出码；给 `pre` 步骤本身不加 `continue-on-error` 而是脚本内永远以 `exit 0` 结束并把真实 rc 写入 `pre-check.exit`，保证后续步骤照常执行）**：
   - 先 `mkdir -p "$RUNNER_TEMP/evidence"`（注意：`evidence` 放在 `$RUNNER_TEMP/evidence`，**不在 workspace `candidate/` 内**，也不污染 git 工作区；`pre-checks.mjs` 写到 `$RUNNER_TEMP/pre-checks.mjs` 由 Node 生成/执行——用 `cat > "$RUNNER_TEMP/pre-checks.mjs" <<'EOF' ... EOF` heredoc 单引号定界符防 bash 变量展开破坏 JS，heredoc 脚本内用 `process.env.GITHUB_WORKSPACE`、`process.env.RUNNER_TEMP` 读路径）。各 job 把 `<target>`、期望哈希名等目标常量直接写成字面量写进各自的 `pre-checks.mjs`（四份 job 各自的脚本明确针对本 target，或用 env `TARGET: mac-arm64` 等由脚本读 `process.env.TARGET` 分支处理——写 4 份小而专的脚本块最直接，审核也最容易核对）。
   - bash 执行模板（统一原样使用）：
     ```bash
     mkdir -p "$RUNNER_TEMP/evidence"
     set +e
     set -o pipefail
     node "$RUNNER_TEMP/pre-checks.mjs" 2>&1 | tee "$RUNNER_TEMP/evidence/pre-checks.log"
     rc=${PIPESTATUS[0]}
     printf '%s\n' "$rc" > "$RUNNER_TEMP/evidence/pre-check.exit"
     exit 0
     ```
     每个 verify job 在 job 级 `env` 中定义 `TARGET`（分别写死为 `'mac-arm64'`、`'mac-x64'`、`'win-x64'`、`'linux-x64'`），`pre-checks.mjs` 通过 `process.env.TARGET` 读取并与各分支内硬编码预期 target 常量核对一致。
   - 各平台 `pre-checks.mjs` 内部逻辑（全部 stdout/stderr 输出会被 tee 到 `pre-checks.log`；Node `execFileSync` 若命令失败抛出的 `stdout`/`stderr` 先 `console.log` 打印出来再 rethrow，确保失败原因落在 `pre-checks.log` 中——因为本地无法下载 GitHub 日志，**所有检查工具的输出都必须显式打印或捕获后打印**！封装 `runTool(cmd, args, envExtra)` helper：`spawnSync(cmd, args, {encoding:'utf8', env: {...process.env, ...envExtra}, timeout: 120000})`，把 `> cmd args`（args 中无密钥，路径参数直接打印）、`stdout`、`stderr` 全部 `process.stdout.write` 输出，若 `status !== 0` 则抛带 `code` 的 Error——这样 `pre-checks.log` 完整记录每一步命令与结果，本地从证据分支就能审阅真实原生工具输出）：
     - **共同准备**：读 `$GITHUB_WORKSPACE/.release-input/verify-input.json`；`expectedSha = input.hashes[target]`；`packageCommit = input.packageCommit`；辅助子进程 env 传 `BUILD_COMMIT: packageCommit`、`EXPECTED_SHA256: expectedSha` 用于 `release-vm-artifact.mjs` 或自定义检查；把 `expectedSha` 与 `installerPath`/`executablePath`（以及 Mac 的 `baselineExecutablePath`）最后写入 `$RUNNER_TEMP/evidence/paths.json`；把 `input`（不含敏感字段）复制为 `evidence/verify-input.json`（便于本地核对证据与输入哈希对应），并写 `evidence/artifact.json` 副本（Win/Linux 从 `candidate/artifact.json` 复制；Mac 由 pre 脚本写一份本地清单 `{name: basename(installerPath), size, sha256: expectedSha, target, version: '0.2.0', sourceCommit: packageCommit}` 到 `evidence/artifact.json`）。
     - **Mac（`mac-arm64` / `mac-x64`）`pre-checks.mjs`**：
       - 硬件/OS 记录：执行 `sw_vers`、`uname -m`（`stdout.trim()` 记 `machine`）、`sysctl -n hw.optional.arm64`（arm64）、`sysctl -n machdep.cpu.vendor`（x64）、`sysctl -in sysctl.proc_translated`（`status` 与 `stdout`）、`sysctl -n hw.ncpu`、`sysctl -n hw.memsize`。硬断言：
         - `mac-arm64`：`machine === 'arm64'`、`hw.optional.arm64` trim `=== '1'`、`proc_translated` status 0 且 stdout trim `=== '0'`；
         - `mac-x64`：`machine === 'x86_64'`、`vendor` trim `=== 'GenuineIntel'`、`proc_translated` status 0 且 stdout trim 为 `''` 或 `'0'`（非翻译）。把全部值写 `evidence/os-pre-check.json`（并追加到 `pre-checks.log`）。
       - 重组新 DMG：用 Node 把 `$GITHUB_WORKSPACE/.vm-input/mac-<arch>/part-*`（断言文件名排序等于 `part-000`..`part-(n-1)`）复制拼接成 `$RUNNER_TEMP/pkg/ShakeInk-0.2.0-mac-<arch>.dmg`（fresh 目录，流式拼接 `fs.createWriteStream` 或 `Buffer.concat` 读入分片——44MiB×6 ≈ 250MB，流式拼接最稳），断言 SHA-256 == `expectedSha`；同目录放 `SHA256SUMS.txt` 后 `shasum -a 256 -c SHA256SUMS.txt` 通过；`lstat` DMG 末尾 512 字节前 4 字节 `'koly'`。
       - 新 DMG 信任检查（全部经 `runTool` 打印输出）：`req = '=anchor apple generic and certificate leaf[subject.OU] = "738DY63GV2" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'`；`codesign --verify --strict -R <req> <dmg>`、`xcrun stapler validate <dmg>`、`spctl -a -t open --context context:primary-signature <dmg>`。
       - 挂载与拷出：`mkdir` fresh `$RUNNER_TEMP/mount-new`；`hdiutil attach -readonly -nobrowse -noautoopen -mountpoint <mount> <dmg>`；在 `try` 内 `ditto <mount>/玄印写作.app $RUNNER_TEMP/new-app/玄印写作.app`（先 `mkdir -p` 父目录）；`finally` 中 `hdiutil detach <mount>` 并断言成功（若挂载本身失败 `mounted` 标记 false 则不 detach）。
       - 内层 app 检查：`codesign --verify --deep --strict -R <req> <app>`、`xcrun stapler validate <app>`、`spctl -a -t execute <app>`、`lipo <app>/Contents/MacOS/玄印写作 -verify_arch <arm64|x86_64>`。
       - 基线 DMG（`baseline-src/.vm-input/mac-<arch>/`）：同样拼接分片重组到 `$RUNNER_TEMP/baseline-pkg/ShakeInk-0.2.0-mac-<arch>.dmg` 并执行 `shasum` 或 Node SHA-256 核对 == 固定基线哈希（arm64 `c4296f41893b4dd207878ff5e4a2cb446370cd87cd911a23ad53db539d4234db`，x64 `5f13a74f0304c430a24bac01a18ed1ce2b895f652315953d09e4d977637ff922`）；`codesign --verify --strict -R`、`stapler validate`、`spctl -a -t open` 验基线 DMG；只读挂载 `$RUNNER_TEMP/mount-base` 拷出到 `$RUNNER_TEMP/base-app/玄印写作.app` 并在 `finally` detach；`codesign --verify --deep --strict -R`、`stapler validate`、`lipo -verify_arch` 验基线 app；写 `baselineAppPath` 到 `paths.json`（`baselineExecutablePath = $RUNNER_TEMP/base-app/玄印写作.app/Contents/MacOS/玄印写作`）。同时断言新 `executablePath`（`$RUNNER_TEMP/new-app/玄印写作.app/Contents/MacOS/玄印写作`）与基线路径字符串不同且各自存在。
     - **Win（`win-x64`）`pre-checks.mjs`**：
       - 先由外部传入 `DL_OUTCOME` env（步骤 `env` 写 `DL_OUTCOME: ${{ steps.dl.outcome }}`）：断言 `process.env.DL_OUTCOME === 'success'`，否则抛错（`download-artifact` 失败则前置检查失败，后续 run 步骤据此写失败报告）。
       - 运行 `node scripts/release-vm-artifact.mjs verify win-x64 candidate`：cwd 用 `$GITHUB_WORKSPACE`（脚本按 `../package.json` 找 package.json——脚本路径是 `$GITHUB_WORKSPACE/scripts/release-vm-artifact.mjs`，其 `new URL('../package.json', import.meta.url)` 解析到 `$GITHUB_WORKSPACE/package.json`，已在 sparse 中；`candidate` 参数解析为绝对路径 `$GITHUB_WORKSPACE/candidate`）；子进程 env 含 `BUILD_COMMIT: packageCommit`、`EXPECTED_SHA256: expectedSha`（`release-vm-artifact.mjs:96-100` 还断言 `process.platform === 'win32' && process.arch === 'x64'` 并 `deepEqual` 目录仅两文件——此处原生 Windows x64 runner 满足）；打印其 stdout JSON（`mode:'verify'`）。
       - 安装到全新目录：`installDir = path.join(process.env.RUNNER_TEMP, 'ShakeInkNSIS020')`；断言 `fs.existsSync(installDir)` 为 `false`（预先不存在，满足全新安装断言）；用 `runPowerShell`（`powershell.exe -NoProfile -NonInteractive -EncodedCommand <utf16le base64>`）执行：
         `$p = Start-Process -FilePath '<installer绝对路径>' -ArgumentList @('/S', "/D=<installDir>") -PassThru -Wait; Write-Output $p.ExitCode; exit $p.ExitCode`（`runPowerShell` 若 `status !== 0` 抛错前打印输出；同时把 PowerShell stdout 的 `ExitCode` 值记录为 `installExitCode` 写入 `evidence/install-check.json`）。注意在 PowerShell 字符串里用单引号引用路径（路径中无单引号，先断言路径不含 `'`）。
       - 安装后检查：安装后的 exe 路径 `exePath = path.join(installDir, '\u7384\u5370\u5199\u4F5C.exe')`（JS 源码写中文字面量 `'玄印写作.exe'` 直接可读写 UTF-8）存在且 `lstat` 普通文件；`resources/app/package.json` `version === '0.2.0'`；统计安装目录递归文件数 `fileCount > 0`；计算安装后 exe 的 PE machine `0x8664`；写 `evidence/install-check.json`（含 `installExitCode: 0`、`installDir`、`exePath`、`fileCount`、`installerSha256`、`peMachine: 0x8664`）；`installerPath` 为 `$GITHUB_WORKSPACE/candidate/ShakeInk-0.2.0-win-x64.exe`，写 `paths.json`（`installerPath`、`executablePath: exePath`）。
     - **Linux（`linux-x64`）`pre-checks.mjs`**：
       - 断言 `process.env.DL_OUTCOME === 'success'`；运行 `release-vm-artifact.mjs verify linux-x64 candidate`（env `BUILD_COMMIT`、`EXPECTED_SHA256`，cwd `$GITHUB_WORKSPACE`），确认目录仅 2 文件且哈希匹配。
       - 保存 `/etc/os-release` 文本到 `evidence/os-release.txt` 并打印。
       - `apt-get update -qq` 与依赖安装（用 `sudo` 执行：`runTool('sudo', ['apt-get', 'update', '-qq'])` 和 `runTool('sudo', ['apt-get', 'install', '-y', '--no-install-recommends', 'libfuse2', 'libgtk-3-0', 'libnss3', 'libasound2', 'libgbm1', 'libxss1', 'libxtst6', 'libnotify4', 'fonts-noto-cjk', 'xvfb', 'xauth', 'xdotool', 'openbox', 'python3-xlib'], env: {DEBIAN_FRONTEND: 'noninteractive'})`——`sudo` 保留 `DEBIAN_FRONTEND` 用 `sudo env DEBIAN_FRONTEND=noninteractive apt-get install ...` 形式避免 sudo env_reset 丢弃变量）。
       - 普通用户 user namespace 检查：`runTool('unshare', ['-Ur', 'true'])`（GitHub runner 默认普通 `runner` 用户，非 root，直接 `unshare -Ur true` 即为非特权测试）断言 status 0，结果记 `usernsOk: true`。
       - 复制运行用 AppImage：把 `candidate/ShakeInk-0.2.0-linux-x86_64.AppImage` 复制到 `$RUNNER_TEMP/run-image/ShakeInk.AppImage`（fresh 目录）并 `chmodSync(..., 0o755)`；计算该副本 SHA-256 断言 == `expectedSha`；写 `evidence/install-check.json`（含 `installerSha256: expectedSha`、`appImageCopyPath`、copy 大小）与 `paths.json`（`installerPath: $GITHUB_WORKSPACE/candidate/ShakeInk-0.2.0-linux-x86_64.AppImage`（`--installer` 指向原 candidate 核对哈希）、`executablePath: $RUNNER_TEMP/run-image/ShakeInk.AppImage`（`--executable` 指向实际运行的 AppImage，脚本内 Linux `executableSha256 === installerSha256` 与 `image === launchPath` 断言两者自洽））。
7. **`run` 验收脚本步骤（`id: run`，`if: ${{ always() }}`，bash）**：所有分支都在脚本内处理并以 `exit 0` 结束（把真实 rc 写 `evidence/guest-run.exit`），保证后续证据封存推送步骤一定执行：
   - bash 模板逻辑：
     - 读取 `$RUNNER_TEMP/evidence/pre-check.exit` 是否内容为 `0`（用 Node 统一判断，不在 bash 写复杂字符串比较）；对 Win/Linux 同时把 `DL_OUTCOME` 传入（已由 pre 检查，但 run wrapper 也检查 `DL_OUTCOME`）。
     - Node wrapper（`$RUNNER_TEMP/run-guest-wrapper.mjs` 通过 heredoc 写入后执行）：
       - 若前置未通过或 `pre-check.exit` 非 `0`：若 `evidence/guest-accept.json` 不存在则写 `{schemaVersion: 1, passed: false, target: process.env.TARGET, step: 'pre-checks-failed', failure: {message: 'pre-checks failed, see pre-checks.log'}, startedAt: ..., completedAt: ...}`（若已存在则不覆盖已有真实报告），写 `guest-run.exit` 为 `'1'`，`process.exit(0)`。
       - 若前置通过：从 `paths.json` 读路径、从 `verify-input.json` 读 `expectedSha`/`packageCommit`，组装参数数组（Node `spawnSync` 数组传参无 shell 转义问题）：
         `args = [join(workspace, 'scripts/release-guest-accept.mjs'), '--target', target, '--installer', paths.installerPath, '--executable', paths.executablePath, '--evidence', join(runnerTemp, 'evidence'), '--expected-sha256', input.hashes[target], '--source-commit', input.packageCommit, '--ci-source-commit', input.packageCommit, '--driver-root', join(runnerTemp, 'driver')]`；
         Mac 追加 `'--baseline-executable', paths.baselineExecutablePath`；阈值参数、`--pairs` 一律不传（用默认 960/1120 MiB 与 5 对）；`--ready-timeout-ms` 不传（托管原生 VM 用默认 90000ms）。
         - Mac/Win 直接 `spawnSync(process.execPath, args, {stdio: 'inherit', env: {...process.env, PATH: <setup-node后的PATH>}, timeout: 1500000})`（`process.execPath` 是 setup-node 的 Node 24，`stdio: 'inherit'` 输出到 Actions 日志；同时把 stdout/stderr 捕获或 tee 到 `evidence/guest-run.log`——用 `spawnSync(..., {encoding: 'utf8', timeout: 1500000})` 捕获后把 stdout/stderr 写入 `evidence/guest-run.log` 并 `process.stdout.write` 一份，确保本地能拿到完整运行日志）。
         - Linux 用 `xvfb-run` + Openbox 运行同一个命令：通过 bash 子脚本 `$RUNNER_TEMP/run-linux-guest.sh`（heredoc 生成）执行：
           ```bash
           #!/usr/bin/env bash
           set +e
           xvfb-run -a -s "-screen 0 1600x1000x24" bash -c '
             openbox >/dev/null 2>&1 &
             obpid=$!
             sleep 1
             node "$1" "${@:2}"
             rc=$?
             kill "$obpid" 2>/dev/null
             wait "$obpid" 2>/dev/null
             exit "$rc"
           ' _ "$@"
           ```
           Node wrapper 直接写一个临时 bash 脚本 `run-linux-guest.sh` 并用 `spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1600x1000x24', 'bash', shPath], {encoding: 'utf8', timeout: 1500000, maxBuffer: 64 * 1024 * 1024, env: process.env})` 执行。脚本内容的所有参数（含 `process.execPath`、guest 脚本路径与各 CLI 参数）在 Node 侧用导出的纯函数 `shQuote` 做单引号 shell 转义后拼接；`shQuote` 在 `release-guest-accept.mjs` 中导出，实现为 `function shQuote(value) { return "'" + value.replaceAll("'", "'\\''") + "'" }`（对含空格、单引号、双引号、`$`、反引号、换行的字符串均安全），单测用 `spawnSync('bash', ['-c', 'printf %s ' + shQuote(input)])` 断言 stdout 与输入逐字节相等且无副作用文件生成。生成的 `run-linux-guest.sh` 内容结构为：首行 `#!/usr/bin/env bash`；第二行 `openbox >/dev/null 2>&1 &`；第三行 `obpid=$!`；第四行 `sleep 1`；第五行为 `shQuote(process.execPath)` 与 `args` 中每个参数经 `shQuote` 后的空格连接串（`xvfb-run` 已为外层 `bash` 设置好 `DISPLAY`，内层子进程继承同一 `DISPLAY`）；随后四行依次是 `rc=$?`、`kill "$obpid" 2>/dev/null`、`wait "$obpid" 2>/dev/null`、`exit "$rc"`。
           ```
           #!/usr/bin/env bash
           openbox >/dev/null 2>&1 &
           obpid=$!
           sleep 1
           <shQuote(nodeExe)> <shQuote(guestScript)> <shQuote(arg1)> ...
           rc=$?
           kill "$obpid" 2>/dev/null
           wait "$obpid" 2>/dev/null
           exit "$rc"
           ```
           然后外层 `spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1600x1000x24', 'bash', tmpShPath], {encoding: 'utf8', timeout: 1500000, env: process.env})`。`xvfb-run` 自动设置 `DISPLAY` 传给 `bash` 及其子进程 `openbox` 与 `node`；脚本内参数经 `shQuote` 安全单引号包裹，0 注入风险。把 `shQuote` 放到 `release-guest-accept.mjs` 导出并在单测覆盖含空格/单引号/中文的参数！
         - wrapper 记录 guest 退出码：`guest-run.exit` 写 `result.status === 0 && result.signal === null ? '0' : String(result.status ?? 1)`；`result.error`（如超时）也写入 `evidence/guest-run-error.txt`；最后 wrapper `process.exit(0)`。
8. **证据哈希清单与推送步骤（`id: pushev`，`if: ${{ always() }}`，bash）**：
   - 先检查 `$RUNNER_TEMP/evidence` 存在（若极早期失败不存在则 `mkdir -p` 并写一个 `{passed:false, step:'workflow-error-before-evidence'}` 的 `guest-accept.json` 保证失败可查）。
   - Node 脚本生成 `evidence/evidence-sha256.json`：读取 `evidence/` 下**顶层全部普通文件**（断言所有条目都是普通文件，无子目录），排除 `evidence-sha256.json` 自身，生成 `{filename: {size, sha256}}` 写入 `evidence/evidence-sha256.json`（扁平 key 全为纯文件名）。
   - 把 `$RUNNER_TEMP/evidence` 用 `push_orphan_dir` 推到 orphan 分支：
     - 首轮：`release-020-evidence-<batch>-r1-<target>`（`mac-arm64`/`mac-x64`/`win-x64`/`linux-x64` 各自精确名字，写入各 job 步骤字面量，不用运行时拼接通配）。
     - `push_orphan_dir "$evidenceDir" "<精确分支名>" || exit 1`（步骤 `env` 传 `GH_TOKEN` 与 `GITHUB_REPOSITORY`；若 push 失败则本步骤退出码 1、`steps.pushev.outcome` 为 `failure`）。
   - 同时 `actions/upload-artifact`（`if: ${{ always() }}`，`name: evidence-<target>-<batch>-r1`，`with: {path: <绝对 evidence 路径——用 env 拼 path：${{ runner.temp }}/evidence，compression-level: 0, retention-days: 7}`）作备份。
9. **最终结论步骤（`if: ${{ always() }}`，bash，检查 `steps.pushev.outcome` 与文件）**：
   - `env` 传 `PUSHEV_OUTCOME: ${{ steps.pushev.outcome }}`、`TARGET: <target>`。
   - Node 脚本检查以下**全部**条件，任一不满足即 `process.exit(1)`，全部满足 `process.exit(0)`：
     - `process.env.PUSHEV_OUTCOME === 'success'`；
     - `evidence/pre-check.exit` 存在且内容 trim `=== '0'`；
     - `evidence/guest-run.exit` 存在且内容 trim `=== '0'`；
     - `evidence/guest-accept.json` 存在且 `JSON.parse` 后 `passed === true`、`target === process.env.TARGET`；
     - `evidence/evidence-sha256.json` 存在且通过自排除集合/哈希自校验（本地步骤复核刚写文件未被后续改动）。
   由此保证 **job `conclusion === 'success'` 当且仅当真实验收通过且证据分支成功推送且远端 ref 核对一致**。

## 5.6 本地最小资源 VM 补充验收（严格串行，一台关机并确认进程退出后再开下一台）

触发时机：本地 `ready.json` 已生成且当前时间 ≥ `readyAt + 10s`（四包已齐备并固定哈希）。本地两台 VM 之间严格串行，与本地全量测试、Mac 打包互不并发；运行期间主代理不在本机启动其他重负载。

### 5.6.1 本地 Ubuntu 22.04.5 x86_64 QEMU VM（2 vCPU / 2560 MiB，TCG）

资产保护与启动（宿主目录 `W/local-linux/` fresh 创建）：

- 原盘只读保护：用 `/opt/homebrew/bin/qemu-img create -f qcow2 -F qcow2 -b $HOME/Projects/shakeink-desktop/.tools/accept-local-020/linux/disk.qcow2 /tmp/shakeink-slim-release-20261225/local-linux/overlay.qcow2` 建临时增量盘；核对 `qemu-img info` backing 绝对路径正确；记录原 `disk.qcow2` 文件字节与 mtime（关机后复核不变）。
- 启动 QEMU（后台宿主脚本启动并负责 `wait` 回收子进程避免僵尸，启动参数写死在 `W/local-linux/start-vm.sh`）：
  - `PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`
  - 可执行文件：`/opt/homebrew/bin/qemu-system-x86_64`
  - 完整参数：`-name ShakeInk-Slim-Ubuntu-Verify -machine q35 -accel tcg,thread=multi -cpu max -smp 2 -m 2560 -vga virtio -display cocoa,zoom-to-fit=on -device qemu-xhci -device usb-tablet -drive file=/tmp/shakeink-slim-release-20261225/local-linux/overlay.qcow2,if=virtio,format=qcow2 -cdrom $HOME/Projects/shakeink-desktop/.tools/accept-local-020/linux/seed.iso -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:53162-:22 -serial file:/tmp/shakeink-slim-release-20261225/local-linux/serial.log -qmp unix:/tmp/shakeink-slim-release-20261225/local-linux/qmp.sock,server=on,wait=off -pidfile /tmp/shakeink-slim-release-20261225/local-linux/qemu.pid`（保留 `-cdrom` 只读 seed.iso 与原 `run.sh` 拓扑一致；`instance-id` 不变 cloud-init 不会重跑 `install.sh`；`qmp.sock` 绝对路径字符串长度 < 100 字节 < macOS 104 `sun_path` 上限）。
  - 启动前确认 pidfile 对应旧进程不存在（`kill -0` 失败或无该 pidfile）且 53162 端口未被占用（`lsof -iTCP:53162 -sTCP:LISTEN` 为空）才启动；记录 QEMU PID 到宿主驱动状态文件。
- SSH 连接模板（Node `spawnSync` 数组执行，不用 shell 字符串拼接）：
  `ssh -o IdentitiesOnly=yes -o PasswordAuthentication=no -o ConnectTimeout=8 -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/tmp/shakeink-slim-release-20261225/local-linux/known_hosts -i $HOME/Projects/shakeink-desktop/.tools/accept-local-020/linux/vmkey -p 53162 ubuntu@127.0.0.1 <remoteCommandString>`（`remoteCommandString` 由脚本单引号安全包裹拼接；`scp` 用 `-P 53162` 与相同 `-o` 选项和 `-i`）。`known_hosts` 用 `W` 下新文件，不改 `.tools` 内文件。
- 来宾准备与验证步骤（全部写进一个宿主 Python/Node 编排脚本执行并输出日志到 `E/local-linux/driver.log`，后台任务运行）：
  1. 轮询 SSH `true` 可达（每 10s 一次，上限 5 分钟）；随后执行 `cloud-init status --wait`（超时 120s，若 `cloud-init status` 返回非零状态记录实际输出，只要不是 error 状态阻断；已完成的实例应直接返回 `status: done`）并记录 `cat /etc/os-release`、`uname -m`（必须 `x86_64`）、`nproc`（硬断言 `=== '2'`）、`free -m`（记录 `Mem:` 行确认总内存约 2.4–2.5 GiB，符合 2560 MiB 配置）、`systemctl is-active lightdm` 与 `pgrep -ax openbox`（确认桌面会话运行）。
  2. apt 依赖补齐（显式安装，不假设预装）：`sudo DEBIAN_FRONTEND=noninteractive apt-get update`（若默认源失败，把 `/etc/apt/sources.list` 备份到 `/tmp/sources.list.bak-<batch>` 后临时替换域名为 `archive.ubuntu.com` 重试一次并记录；完成后恢复原 sources.list），再 `sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends libfuse2 libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libxtst6 libnotify4 fonts-noto-cjk xdotool python3-xlib`；断言 `command -v xdotool` 成功、`python3 -c "import Xlib"` 成功、`ldconfig -p | grep -q 'libfuse\.so\.2'` 成功；以普通用户 `ubuntu` 执行 `unshare -Ur true` 断言退出码 0（写入证据）。
  3. 优雅关闭桌面 autostart 的旧 AppImage（避免后台实例干扰窗口查找与内存测量）：
     - 从运行中属于 `ubuntu` 用户的 `openbox` 进程 `/proc/<openboxPid>/environ` 读取会话变量 `DISPLAY`、`XAUTHORITY`、`XDG_RUNTIME_DIR`、`DBUS_SESSION_BUS_ADDRESS`（读取脚本解析 `\0` 分隔字符串；断言 `XDG_RUNTIME_DIR` 存在、`stat` uid == 当前 `id -u` 且权限 `0700`，记录实际权限值；把这 4 个非密钥变量保存为来宾目录下 `session-env.json` 并写进后续远程命令的环境）。
     - 用 `DISPLAY=<session DISPLAY>`（以及 XAUTHORITY）执行一段 `python3` 脚本：用 `xdotool search --onlyvisible` 查找命令行含 `/opt/ShakeInk.AppImage` 的窗口 PID（通过 `pgrep -f '/opt/ShakeInk.AppImage'` 获取相关 PID 后 `xdotool search --pid <pid>`）发送 `WM_DELETE_WINDOW`（复用 `release-vm-smoke.mjs` 的 Xlib `ClientMessage` 代码，直接提取为内联 Python 字符串在来宾执行）；轮询最多 45 秒直到 `pgrep -f 'ShakeInk.AppImage'` 无残留进程（确认无匹配）；若超时则记录并失败停止本轮（不带着后台旧实例继续测内存）。
  4. 宿主准备并上传运行时与包（宿主侧先准备好再 `scp`）：
     - 宿主下载 `https://nodejs.org/dist/v24.18.0/SHASUMS256.txt` 与 `node-v24.18.0-linux-x64.tar.xz` 到 `W/downloads/`（缓存已存在且哈希对则复用）；用 Node `crypto` 校验 `node-v24.18.0-linux-x64.tar.xz` 的 SHA-256 与 `SHASUMS256.txt` 中对应行哈希完全一致；解压到 `W/downloads/linux-node/`（`tar -xJf`），取 `bin/node` 单二进制（官方 Node linux-x64 二进制为动态链接系统 libc/libm/libpthread/libdl 的独立可执行文件，无随附私有 `.so` 依赖）。
     - 宿主组装 `driver-stage/`（fresh 目录）：`driver-stage/node_modules/playwright` 与 `driver-stage/node_modules/playwright-core`（用 `fs.cpSync` 从主仓 `node_modules` 复制；已实测 `playwright@1.63.0` 仅依赖 `playwright-core@1.63.0`、无 optionalDependencies、纯 JS），把主仓 `scripts/release-guest-accept.mjs` 复制为 `driver-stage/release-guest-accept.mjs`（**来宾直接通过相对路径 `./release-guest-accept.mjs` 或绝对路径运行该文件**，脚本内部 `createRequire(join(driverRoot, 'package.json'))` 从 `--driver-root` 加载 playwright，因此脚本放哪个目录都不影响 playwright 解析——`--driver-root` 指向含 `node_modules/playwright` 的 `driver/` 目录）。宿主先做一次 dry check：对 `driver-stage` 以 `createRequire` 加载 `./node_modules/playwright` 断言 `_electron` 存在；打包命令在 `driver-stage` 内执行 `tar -czf /tmp/shakeink-slim-release-20261225/local-linux/driver-linux.tar.gz node_modules release-guest-accept.mjs`。
     - 在来宾 `home` 下建目录 `/home/ubuntu/shakeink-rel-<batch>/`（`mkdir -p`）；用 `scp` 上传：① `node` 二进制到 `/home/ubuntu/shakeink-rel-<batch>/node`；② `driver-linux.tar.gz` 到同目录；③ `release/0.2.0/ShakeInk-0.2.0-linux-x86_64.AppImage` 到 `/home/ubuntu/shakeink-rel-<batch>/ShakeInk-0.2.0-linux-x86_64.AppImage`。
     - 来宾内执行准备命令（工作目录 `cd /home/ubuntu/shakeink-rel-<batch>`）：`chmod 755 node ShakeInk-0.2.0-linux-x86_64.AppImage`；`mkdir -p driver && tar -xzf driver-linux.tar.gz -C driver`（解出 `driver/node_modules/playwright`、`driver/node_modules/playwright-core` 以及 `driver/release-guest-accept.mjs`——直接运行 `driver/release-guest-accept.mjs` 即可，它就是上传的那份脚本副本）；运行 `./node -e "console.log(process.version, process.arch)"` 断言 `v24.18.0 x64`，并 `cd driver && ../node -e "const {createRequire}=require('module');const r=createRequire(process.cwd()+'/package.json')('playwright');if(!r._electron)process.exit(1);console.log('pw-ok')"`（在 `driver` 目录 cwd 下 `createRequire` 解析 `driver/node_modules/playwright` 成功——注意脚本内部用的是 `createRequire(join(driverRoot, 'package.json'))`，`join('/.../driver', 'package.json')` 虽文件不存在但 `createRequire` 以它为基准路径向上/同目录 `node_modules` 查找，`/.../driver/node_modules/playwright` 正好在同级 `node_modules` 中可解析——已实测验证此模式）；`sha256sum` 核对来宾 `ShakeInk-0.2.0-linux-x86_64.AppImage` 哈希 == `ready.json.hashes['linux-x64']`。
  5. 基线 AppImage 副本与哈希硬断言：来宾 `cp -p /opt/ShakeInk.AppImage /home/ubuntu/shakeink-rel-<batch>/ShakeInk-baseline.AppImage`（`chmod 755`），计算 `sha256sum` 记录 `baselineSha256` 并断言非空且**硬断言 `baselineSha256 !== newAppImageSha256`**（防自我对比）；记录其是否与历史 `399fd60c70572172f87c71f892fff301d4ff4378507048119422c246d15ccf26` 相同（不同只记录事实不阻断，因真正门禁是基线 ≠ 新包且基线自身通过 `checkRuntimeIdentity` 0.2.0 验证）。
  6. 在真实桌面会话 `:0`（LightDM + Openbox）下运行新包完整验收（宿主后台任务运行，整体超时上限 45 分钟适配 TCG 5 对基线+新包共 10 次测量启动加其他 5 次启动）：
     - 把 `session-env.json` 中的 4 个会话变量与 `LANG=zh_CN.UTF-8` 一起放入远程命令环境（经 `env KEY=VALUE ... ./node ...` 传给 node 进程，参数均经单引号安全转义；`node` 进程的子进程通过 `launchEnv` 白名单继承 `DISPLAY`/`XAUTHORITY`/`XDG_RUNTIME_DIR`/`DBUS_SESSION_BUS_ADDRESS`）。
     - 命令：`cd /home/ubuntu/shakeink-rel-<batch> && ./node driver/release-guest-accept.mjs --target linux-x64 --installer /home/ubuntu/shakeink-rel-<batch>/ShakeInk-0.2.0-linux-x86_64.AppImage --executable /home/ubuntu/shakeink-rel-<batch>/ShakeInk-0.2.0-linux-x86_64.AppImage --evidence /home/ubuntu/shakeink-rel-<batch>/evidence --expected-sha256 <ready.json Linux hash> --source-commit Cb --ci-source-commit Cb --driver-root /home/ubuntu/shakeink-rel-<batch>/driver --baseline-executable /home/ubuntu/shakeink-rel-<batch>/ShakeInk-baseline.AppImage --ready-timeout-ms 180000`（`--installer` 与 `--executable` 同一路径同文件，Linux 哈希与 `APPIMAGE` 断言全部自洽；参数中的路径值由宿主脚本用单引号安全转义函数处理）。
     - 运行结束后无论退出码多少都用 `scp`（或来宾 `tar -czf evidence.tar.gz -C evidence .` 后 `scp` 回宿主机解包）把 `/home/ubuntu/shakeink-rel-<batch>/evidence` 拉回 `E/local-linux/`（先检查目录存在；拉不回时把错误记入证据并把本地 Linux 标为失败/未完成，不伪造）。核对 `guest-accept.json` 与全部原始样本、阈值与公式复算，用 `ReadMediaFile` 查看 `vm-first.png` 和 `vm-reopen.png` 确认真实中文桌面应用界面。
  7. 桌面 `.desktop` 启动路径补充验证（隔离数据根，结束后恢复原 `/opt/ShakeInk.AppImage`）：
     - 先 `sudo cp -p /opt/ShakeInk.AppImage /opt/ShakeInk.AppImage.bak-<batch>` 备份原文件并核对备份 sha256 等于第 5 步 `baselineSha256`（确保备份的是同一原文件）。
     - `sudo install -m 755 /home/ubuntu/shakeink-rel-<batch>/ShakeInk-0.2.0-linux-x86_64.AppImage /opt/.ShakeInk.new.tmp && sudo mv /opt/.ShakeInk.new.tmp /opt/ShakeInk.AppImage` 原子替换；核对 `/opt/ShakeInk.AppImage` sha256 == 新包哈希。
     - 用会话环境加 `SHAKEINK_TEST_ROOT=/tmp/shakeink-desktop-launch-<batch>`（先确保该目录不存在）执行 `gtk-launch ShakeInk`（后台子进程启动，重定向日志到 `/home/ubuntu/shakeink-rel-<batch>/gtk-launch.log`）；轮询最多 120 秒等 `/tmp/shakeink-desktop-launch-<batch>/shakeink-app.json` 非空文件出现；出现后用 `xdotool search --onlyvisible` 按窗口 PID/桌面会话确认窗口存在，再用 `WM_DELETE_WINDOW` Python 脚本发送关窗并等待进程退出（超时 60s，记录退出状态；若 `.AppImage` 子进程形态导致直接子进程退出码获取受限，记录观察到的窗口出现、标记文件生成与无残留进程三项事实）。写 `desktop-launch.json` 到证据目录并拉回宿主机（含标记 realpath、窗口观察、关闭结果）。
     - **恢复原 VM 文件**：`sudo mv /opt/ShakeInk.AppImage.bak-<batch> /opt/ShakeInk.AppImage`（覆盖回备份），核对 `/opt/ShakeInk.AppImage` sha256 恢复等于 `baselineSha256`；删除来宾 `/tmp/shakeink-desktop-launch-<batch>` 与 `/tmp/shakeink-rel-*` 临时测试数据（保留 `/home/ubuntu/shakeink-rel-<batch>` 或在证据拉回后也清理来宾上传目录以还原 VM 状态——证据已全部拉回 `E` 后清理来宾 `/home/ubuntu/shakeink-rel-<batch>` 并记录）。
  8. 干净关机与宿主机确认：
     - `ssh ... 'sudo poweroff'`（或 QMP `system_powerdown`），宿主启动脚本 `wait` 等待 QEMU 子进程退出（上限 120 秒）；超时未退则用 QMP `{"execute":"quit"}` 并记录 `forcedQuit: true`。
     - 确认 QEMU 进程已退出（`ps -p <pid>` 无该进程或非 Z 状态残留）、`lsof` 无进程打开 `overlay.qcow2`；核对原 `.tools` `disk.qcow2` 字节数与 mtime 未变；记录宿主 `vm.swapusage` 与 `vm_stat` 快照到 `E/local-linux/shutdown.json`（证明本地 VM 已释放、不在后台占用本机内存）。把本地 Linux 证据整理复制到 `release/0.2.0/verification/local-linux/`（含 `guest-accept.json`、`os-info.json`、`vm-first.png`、`vm-reopen.png`、`session-env.json`、`desktop-launch.json`、`shutdown.json` 等；Linux 内存中不含私有数据）。

### 5.6.2 本地 Windows 11 Pro ARM64 QEMU VM（2 vCPU / 4096 MiB，HVF，统一 guest 脚本）

前置：本地 Linux QEMU 已完全关机退出、确认无任何 QEMU 进程残留（`ps` 检查）且宿主内存压力回落。目录 `W/local-win11/` fresh 创建，工作绝对路径根记为 `WL = /tmp/shakeink-slim-release-20261225/local-win11`（路径无空格、所有 socket 路径 < 80 字节 < 104 上限）。

保护原资产（全部用副本/overlay，原文件零写入）：
- overlay 磁盘：`/opt/homebrew/bin/qemu-img create -f qcow2 -F qcow2 -b $HOME/Projects/shakeink-desktop/.tools/accept-local-020/windows/disk.qcow2 /tmp/shakeink-slim-release-20261225/local-win11/overlay.qcow2`（绝对路径 backing）。记录原 `disk.qcow2` 文件字节与 mtime，结束后复核不变。
- 固件与 NVRAM：pflash unit 0 直接用只读原文件 `$HOME/Projects/shakeink-desktop/.tools/accept-local-020/windows/firmware/stable/usr/share/AAVMF/AAVMF_CODE.ms.fd`（`readonly=on`）；`cp` 复制 `$HOME/Projects/shakeink-desktop/.tools/accept-local-020/windows/vars-ms.fd` 到 `WL/vars-ms.fd` 用副本（不碰另一个 `vars.fd`）。
- TPM 副本与独立 `swtpm`：
  - `mkdir -p WL/tpm`；复制原目录 `tpm2-00.permall` 到 `WL/tpm/tpm2-00.permall`（**不复制 `.lock`**，断言 `WL/tpm/.lock` 不存在）。
  - 用 `/opt/homebrew/bin/swtpm`（先 `test -x` 验证路径；若 `which swtpm` 在别处则用实测 `which` 绝对路径并记录）启动：
    `swtpm socket --tpm2 --tpmstate dir=<WL>/tpm --ctrl type=unixio,path=<WL>/tpm.sock,mode=0600,terminate --daemon --pid file=<WL>/tpm.pid --log file=<WL>/tpm.log`
    启动前确认旧 `tpm.pid` 对应进程不存在且旧 socket 文件不存在（仅在本目录 fresh 创建，无旧文件）。

FAT32 数据盘 `verify.fat`（1 GiB = 2,097,152 个 512 字节扇区，纯 ASCII 脚本与 UTF-8 数据）：

1. 在 `WL/fat-root/` 拼好内容（**根下直接放文件与目录，脚本内部全部通过 `%~dp0` 或 `$PSScriptRoot` 相对定位，不写死任何盘符**）：
   - `ShakeInk-0.2.0-win-x64.exe`：本轮最终 NSIS 安装包（宿主复制自 `release/0.2.0/` 并核对 SHA-256 == `ready.json.hashes['win-x64']`）。
   - `node/node.exe`：Windows x64 便携 Node 24 二进制。宿主下载 `https://nodejs.org/dist/v24.18.0/node-v24.18.0-win-x64.zip` 与 `SHASUMS256.txt` 到 `W/downloads/`，核对 zip SHA-256 匹配后解压到 `W/downloads/win-node/`（`/usr/bin/ditto -x -k` 或 `unzip -q`）。检查解压目录 `node-v24.18.0-win-x64/` 内容：复制 `node.exe` 到 `fat-root/node/node.exe`；检查该目录顶层是否存在 `node.exe` 必须同目录加载的非系统 DLL（官方 Node win-x64 zip 顶层为 `node.exe` + `npm.cmd`/`npx.cmd`/`corepack.cmd` 脚本 + `node_modules/` + `LICENSE` 等文档，`node.exe` 独立运行——宿主脚本断言顶层 `.dll` 文件列表为空或若存在 `.dll` 则一并复制这些顶层 `.dll` 到 `fat-root/node/`），并复制 `LICENSE` 到 `fat-root/node/LICENSE`（附带许可合规）。
   - `driver/node_modules/playwright` 与 `driver/node_modules/playwright-core`（从主仓 `node_modules` 复制，纯 JS）。宿主自检：`findSync` 遍历 `fat-root/driver` 下所有文件断言**没有任何 `.node` 扩展名原生模块**（确保跨平台拷贝在 Windows 加载不依赖 macOS 二进制）；宿主用 `createRequire(join(fatRootDriver, 'package.json'))` 在 macOS 上试加载 `'playwright'` 断言 `_electron` 存在（纯 JS 加载不触碰平台原生模块，已在调研实测通过）。
   - `release-guest-accept.mjs`（主仓本轮脚本原样复制到 `fat-root/release-guest-accept.mjs`）。
   - `params.json`（UTF-8 无 BOM，宿主 Node `writeFile` 默认 UTF-8 无 BOM）：
     `{expectedSha256: <ready.json win hash>, sourceCommit: <Cb>, installerFile: 'ShakeInk-0.2.0-win-x64.exe', scriptFile: 'release-guest-accept.mjs'}`（只放相对文件名，绝对路径由 `probe.ps1` 用 `$PSScriptRoot` 拼接，避免盘符差异）。
   - `v.cmd`（纯 ASCII、CRLF 行尾，写入后宿主断言只含 ASCII 且含 `\r\n`）——**`powershell` 之后不再写任何 FAT 文件**，只执行关机：
     ```bat
     @echo off
     setlocal
     set "ROOT=%~dp0"
     if not exist "%ROOT%out" mkdir "%ROOT%out"
     echo started>"%ROOT%out\started.txt"
     powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%ROOT%probe.ps1"
     shutdown /s /t 5
     ```
   - `probe.ps1`（**纯 ASCII 源码、UTF-8 无 BOM、CRLF 行尾**；所有中文 exe 名用 `[char]` 码点拼接，避免 PowerShell 5.1 对无 BOM UTF-8 脚本的编码误判）：
     逻辑结构（`try { ... } catch { ... } finally { ... }`）：
     - 顶部：`$ErrorActionPreference = 'Stop'`；`$exitCode = 0`；`$root = $PSScriptRoot`；`$out = Join-Path $root 'out'`；`New-Item -ItemType Directory -Force -Path $out | Out-Null`。
     - helper 函数 `Write-Utf8NoBom([string]$Path, [string]$Text)` 调用 `[System.IO.File]::WriteAllText($Path, $Text, [System.Text.UTF8Encoding]::new($false))`；helper `Write-JsonFile([string]$Path, $Obj)` 调 `ConvertTo-Json -Depth 8 -Compress` 后交 `Write-Utf8NoBom`。
     - `params` 读取：`Get-Content -LiteralPath (Join-Path $root 'params.json') -Raw -Encoding UTF8 | ConvertFrom-Json`。
     - `try` 内：
       1. 写心跳 `started` 确认后写 `$stage = 'hash'`；`$installer = Join-Path $root $params.installerFile`；`$hash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()`；若 `$hash -ne $params.expectedSha256.ToLowerInvariant()` 抛异常 `Installer SHA256 mismatch`。
       2. 基线探测（`$baselineExe = $null`）：`$exeName = (-join [char[]](0x7384,0x5370,0x5199,0x4F5C)) + '.exe'`；`$oldDir = Join-Path $env:LOCALAPPDATA 'ShakeInk'`；`$oldExe = Join-Path $oldDir $exeName`；若 `Test-Path -LiteralPath $oldExe` 为真：检查 `Join-Path $oldDir 'resources\app\package.json'` 存在且 `(Get-Content -Raw -Encoding UTF8 | ConvertFrom-Json).version -eq '0.2.0'`，满足则 `$baselineExe = $oldExe`；同时计算 `$oldExe` 的 SHA-256 记录。把 `{baselineFound: ($null -ne $baselineExe), baselinePath: $baselineExe, oldInstallExists: (Test-Path -LiteralPath $oldDir)}` 写 `baseline-probe.json` 到 `$out`。
       3. 安装：`$installDir = Join-Path $env:LOCALAPPDATA 'ShakeInkSlimVerify020'`；若 `Test-Path $installDir` 为真则先 `Remove-Item -Recurse -Force -LiteralPath $installDir`（只删本轮专用目录名）；记录 `$freshBefore = $true`（若原不存在）；`$p = Start-Process -FilePath $installer -ArgumentList @('/S', "/D=$installDir") -PassThru -Wait`；`$installedExe = Join-Path $installDir $exeName`；检查 `$p.ExitCode -eq 0` 且 `Test-Path -LiteralPath $installedExe`（不满足则写 `install-check.json` 记录失败后抛错）；统计文件数 `(Get-ChildItem -LiteralPath $installDir -Recurse -File).Count`；把 `{installExitCode: $p.ExitCode, installDir, exePath: $installedExe, fileCount, freshBefore, installerSha256: $hash}` 写 `install-check.json`。
       4. 运行统一 guest 脚本：`$nodeExe = Join-Path (Join-Path $root 'node') 'node.exe'`；`$scriptPath = Join-Path $root $params.scriptFile`；`$driverRoot = Join-Path $root 'driver'`；`$nodeArgs = @($scriptPath, '--target', 'win-x64', '--installer', $installer, '--executable', $installedExe, '--evidence', $out, '--expected-sha256', $params.expectedSha256, '--source-commit', $params.sourceCommit, '--ci-source-commit', $params.sourceCommit, '--driver-root', $driverRoot)`；若 `$null -ne $baselineExe` 则 `$nodeArgs += @('--baseline-executable', $baselineExe)`；追加全部参数前检查 `$nodeArgs` 每个字符串均**不包含空格字符**（`if ($a.Contains(' ')) { throw 'space in node arg' }`——`$PSScriptRoot` 在 FAT 根（如 `D:\`）无空格、`$LOCALAPPDATA` 在 `C:\Users\Review\AppData\Local` 无空格，满足断言）。
          调用 `$gp = Start-Process -FilePath $nodeExe -ArgumentList $nodeArgs -PassThru -Wait -WindowStyle Hidden -RedirectStandardOutput (Join-Path $out 'guest-stdout.log') -RedirectStandardError (Join-Path $out 'guest-stderr.log')`（只用 `-WindowStyle Hidden`，绝不同传 `-NoNewWindow`，两者互斥）；`Start-Process -ArgumentList $nodeArgs` 会把字符串数组以空格拼接，前面已断言每个元素不含空格，故拼接结果无歧义；隐藏窗口避免控制台窗口遮挡 Electron 被测窗口。把 `$gp.ExitCode` 赋给脚本变量 `$guestExitCode`；若 `$guestExitCode -ne 0` 则令 `$exitCode = 1`（不在 `try` 内直接 `exit`，让控制流正常进入 `finally` 写出全部证据清单）。
     - `catch` 分支：`$exitCode = 1`，并用 `Write-Utf8NoBom` 把 `$_.Exception.Message` 字符串（UTF-8 无 BOM 编码，允许包含任意 Unicode 字符，由宿主机 Node 以 UTF-8 读取）写入 `(Join-Path $out 'probe-error.txt')`。
     - `finally`（严格按此顺序，**写完 `_DONE` 之后绝对不再写任何文件**）：
       1. 用 `Write-Utf8NoBom` 写 `(Join-Path $out 'probe-exit.txt')`，内容为 `[string]$exitCode`（成功 0、失败 1，**由 `probe.ps1` 在这里写，不由 `v.cmd` 写**；`v.cmd` 已不碰它）。
       2. 生成 `out-SHA256.json`：只遍历 `$out` 的**顶层文件** `Get-ChildItem -LiteralPath $out -File`（`--evidence` 已直接传 `$out`，guest 的 `guest-accept.json`、`os-info.json`、`vm-first.png`、`vm-reopen.png` 也都在 `$out` 根下，整个 `$out` **没有任何子目录**——脚本断言 `Get-ChildItem -LiteralPath $out -Directory` 数量 == 0，保证无嵌套路径！），排除文件名 `out-SHA256.json` 与 `_DONE`，为每个文件计算 `Get-FileHash` 小写 sha256 与 `Length` 字节数，构造哈希表 `@{ filename = @{ size = ...; sha256 = ... } }` 并用 `Write-JsonFile` 写到 `Join-Path $out 'out-SHA256.json'`（注意 `ConvertTo-Json` 对空表/单元素表的行为：本流程文件数 > 8 不会触发单元素退化）。
       3. **最后**用 `Write-Utf8NoBom` 写 `Join-Path $out '_DONE'`，内容 `'DONE'`。
       4. `exit $exitCode`（`exit` 在 `finally` 内或 finally 外统一执行——把 `exit $exitCode` 放在 `finally` 块结束后下一行，确保 finally 完整执行完再退出 PowerShell）。
2. 制作 `verify.fat`（全部用 `/opt/homebrew/bin` 下 mtools 绝对路径执行）：
   - `FAT = WL/verify.fat`；`/opt/homebrew/bin/mformat -i "$FAT" -C -F -T 2097152 -v VERIFY ::`（`-i` 指定镜像文件、`-C` 自动创建文件、`-F` FAT32、`-T` 扇区数，与已验证的 `make-media.sh` 参数格式一致；`mformat` 返回码检查 0）。
   - 用 `/opt/homebrew/bin/mcopy` 把 `fat-root` 顶层项明确复制进 FAT 根：脚本定义固定项列表 `['ShakeInk-0.2.0-win-x64.exe', 'node', 'driver', 'release-guest-accept.mjs', 'probe.ps1', 'v.cmd', 'params.json']`，逐项执行 `mcopy`（目录项 `node`、`driver` 用参数 `['-o', '-s', '-i', FAT, srcItem, '::/']`，普通文件项用参数 `['-o', '-i', FAT, srcItem, '::/']`，均用 `execFileSync('/opt/homebrew/bin/mcopy', args)` 数组调用），每步断言退出码 0。
   - 核对 FAT 内容：`mdir -i "$FAT" ::/` 退出码 0；对关键文件 `mtype -i "$FAT" ::/<path>` 或 `mdir -i "$FAT" ::/<path>` 断言存在：`ShakeInk-0.2.0-win-x64.exe`、`node/node.exe`、`release-guest-accept.mjs`、`probe.ps1`、`v.cmd`、`params.json`、`driver/node_modules/playwright/package.json`、`driver/node_modules/playwright-core/package.json`；并用流式 `mtype` 或 `mcopy` 抽出 `ShakeInk-0.2.0-win-x64.exe` 到临时文件重算 SHA-256 == `ready.json` Win 哈希（验证大文件 FAT 写入无损）。宿主断言 `v.cmd` 和 `probe.ps1` 读回内容纯 ASCII 且无 BOM。
3. 启动 QEMU（从 `.tools/accept-local-020/windows/start.sh` 原样派生全部机器参数，替换磁盘/vars/TPM/日志/pidfile/socket 为 `WL` 下路径，增加 FAT USB 盘；工作目录设为 `WL`）：
   - QEMU 二进制绝对路径：`$HOME/Projects/shakeink-desktop/.tools/accept-local-020/windows/ShakeInk Win11.app/Contents/MacOS/qemu-system-aarch64`（已实测存在且可执行；路径含空格，故用 Node `spawn` 数组参数调用，绝不拼未加引号 shell 字符串）。
   - 完整 `args` 数组（逐项独立元素，无省略号）：
     `['-L', '/opt/homebrew/share/qemu', '-name', 'ShakeInk 0.2 Slim - Win11 Verify', '-machine', 'virt', '-accel', 'hvf', '-cpu', 'host', '-m', '4096', '-smp', '2', '-rtc', 'base=localtime', '-drive', 'if=pflash,unit=0,format=raw,file=$HOME/Projects/shakeink-desktop/.tools/accept-local-020/windows/firmware/stable/usr/share/AAVMF/AAVMF_CODE.ms.fd,readonly=on', '-drive', 'if=pflash,unit=1,format=raw,file=' + WL + '/vars-ms.fd', '-chardev', 'socket,id=chrtpm,path=' + WL + '/tpm.sock', '-tpmdev', 'emulator,id=tpm0,chardev=chrtpm', '-device', 'tpm-tis-device,tpmdev=tpm0,ppi=off', '-device', 'ramfb', '-drive', 'if=none,id=nvmedisk,format=qcow2,file=' + WL + '/overlay.qcow2', '-device', 'nvme,serial=ShakeInk020,drive=nvmedisk,bootindex=1', '-device', 'qemu-xhci', '-device', 'usb-kbd', '-device', 'usb-tablet', '-drive', 'if=none,id=verifydisk,format=raw,file=' + WL + '/verify.fat', '-device', 'usb-storage,removable=on,drive=verifydisk', '-nic', 'none', '-qmp', 'unix:' + WL + '/qmp.sock,server=on,wait=off', '-serial', 'file:' + WL + '/serial.log', '-pidfile', WL + '/qemu.pid', '-display', 'cocoa,zoom-to-fit=on']`。
     pflash unit 0/1 的 `-drive` 参数分别与上面数组字符串一致（`file=` 值不含多余修饰顺序）；verify 盘不设 `bootindex`，保持 NVMe `bootindex=1` 第一启动；不加 `-no-shutdown`（ACPI 关机后 QEMU 正常退出）；`-m 4096`、`-smp 2` 为显式配置的最小可用资源。
   - 由宿主后台守护脚本启动 `swtpm` 与 QEMU 并负责回收（进程退出后 `wait` 避免僵尸；确认退出后清理 `WL` 内残留 socket 前已验证进程全退）。

4. 分阶段 QMP 驱动（宿主 Node 脚本 `E/drivers/win11-qmp.mjs`，通过 `net.createConnection(WL + '/qmp.sock')` 连接：先读 greeting JSON 行 → 发 `{"execute":"qmp_capabilities"}` 并等到含 `'return'` 的响应行（跳过中间 event 消息）→ 后续每个命令同样等待 `'return'`/`'error'` 响应并检查无 `'error'`；每命令独立开关连接或保持一条连接按行缓冲解析 JSON 响应均可——实现一个 `QmpClient` 类带行缓冲队列，单测用模拟 socket 数据流测缓冲切分；超时每命令 10 秒）：
   - 阶段 1 `boot-check`（主代理调用并在后台等待截图产出）：
     - 每 15 秒检查一次 QEMU 进程存活并发送 `{"execute":"query-status"}`（确认 `running === true`），执行 `{"execute":"screendump","arguments":{"filename": "<WL>/shot-<i>.ppm"}}` 抓屏；抓屏后立即在宿主用 `ppmToPng`（已导入自 `release-guest-accept.mjs`）把 `<WL>/shot-<i>.ppm` 转成 `<WL>/shots/shot-<i>.png`。
     - 主代理用 `ReadMediaFile` 查看最新 PNG **亲自判断**来宾画面状态（QMP 脚本只负责定时抓屏到目录并维护索引，不在脚本里用脆弱像素规则猜锁屏；主代理每隔 ~30–60 秒查看一次新截图）：
       - 一旦主代理看图确认已进入 `Review` 的 Windows 桌面（任务栏、桌面图标、壁纸正常显示，无锁屏时钟大标题、无密码输入框），进入阶段 2。
       - 若 300 秒后仍未进入桌面（例如停在登录/锁屏界面且需密码），或主代理从截图判定为密码/锁屏界面：**立即停止键盘输入**（绝不向密码框敲键，不猜密码），通过 QMP 发送 `{"execute":"system_powerdown"}` 等待 60 秒，仍未退出则 QMP `{"execute":"quit"}`；随后确认 QEMU 与 `swtpm` 全部退出；把最新锁屏截图复制到 `E/local-win11/` 与最终 `verification/local-win11/autologon-unavailable-screen.png`，本地 Win11 状态如实记录为 `not-executed`（原因：`autologon unavailable / guest at sign-in screen after 300s`，附截图路径与 QEMU 关机记录），继续后续其他验证并在总结显著披露 Windows 11 桌面版未实测，Windows 原生 x64 结论由 `windows-2022` VM 承担。
   - 阶段 2 `type-run`（仅在主代理看图确认桌面已登录后执行）：
     - 发送 `{"execute":"send-key","arguments":{"keys":[{"type":"qcode","data":"meta_l"},{"type":"qcode","data":"r"}],"hold-time":100}}` 打开运行对话框；等 2 秒抓一次 `screendump` 转 PNG 确认运行框出现。
     - 对全小写命令字符串 `cmd /c for %d in (d e f g h i j k l) do if exist %d:\v.cmd call %d:\v.cmd` 调 `qmpKeySequence(text)` 得到每次 send-key 的 `keys` 数组列表；对每个元素依次发送 QMP `{"execute":"send-key","arguments":{"keys": keysItem, "hold-time": 40}}`，相邻两次之间 `await sleep(40)`；**全部发送完不发送 `ret`**。
     - 等 500ms 抓 `screendump` 转 PNG 保存为 `E/local-win11/run-dialog-before-enter.png`，主代理用 `ReadMediaFile` **亲自逐字符核对** Run 框内显示文本与 `cmd /c for %d in (d e f g h i j k l) do if exist %d:\v.cmd call %d:\v.cmd` 完全一致：
       - 若完全一致：主代理调用驱动子命令 `press-enter`（只发一次 `{"execute":"send-key","arguments":{"keys":[{"type":"qcode","data":"ret"}],"hold-time":50}}`）。
       - 若不一致：主代理调用 `retry-type`（发 `esc` 关闭运行框、等 1s、重新 `meta_l+r`、增加 `hold-time` 到 60ms/间隔 60ms 重发一次），重截 PNG 再核对；最多 3 次尝试后仍不一致则停止键盘操作（不发送回车），通过 QMP `system_powerdown`（60s 未退则 `quit`）关机，把最终 Run 框截图存证并把本地 Win11 记为 `failed`（原因 `run dialog command text mismatch`，附截图与尝试次数），不冒充通过。
   - 阶段 3 `poll-shutdown`（发送回车后由宿主脚本自动轮询，最长 **30 分钟**，每 15 秒检查一次）：
     - 检查 pidfile 中 QEMU PID 是否已退出（`process.kill(pid, 0)` 检测或 `ps -p` 排除 Z 僵尸状态；宿主守护进程同步 `wait` 回收）；每 120 秒若 QMP socket 仍连通则抓一张 `screendump` 转 PNG 存 `WL/progress/progress-<n>.png`（只读显示抓屏，不干扰来宾运行）。
     - QEMU 进程退出则记录 `forcedQuit = false`、`exitedAt`，并确认 `swtpm` 进程也已退出（`tpm.pid` 检查，若 `terminate` 未及时退出则发送 SIGTERM 并确认退出——记录该辅助清理动作）。
     - 若满 30 分钟仍未退出：先抓最后一张屏幕截图转 PNG 保存到 `E/local-win11/final-stuck-screen.png` 供主代理 `ReadMediaFile` 查看卡在哪一步；若主代理判断只是正常收尾关机较慢可延长最多 10 分钟一次并记录；仍不退出则 QMP `quit` 硬停，记 `forcedQuit = true`。
5. 读回与严格校验（必须在 QEMU 与 `swtpm` 进程完全退出后才读 `verify.fat`）：
   - 创建 fresh 空目录 `WL/readback/`；用 `/opt/homebrew/bin/mcopy -o -i "$FAT" ::/out/* "$WL/readback/"` 复制 `out/` 下全部文件（前面已断言 `$out` 内全是顶层文件无子目录，`::/out/*` 扁平匹配全部文件）；`mcopy` 退出码 0（若 FAT 有未闭合文件导致 mcopy 报错则直接判读回失败，记录错误，不忽略错误继续挑文件）。
   - 检查读回目录存在 `_DONE` 且文件内容 trim `=== 'DONE'`（不存在则判读回不完整失败，绝不从残缺 FAT 挑部分文件报通过）。
   - Node 校验脚本读取 `WL/readback/out-SHA256.json`（UTF-8 JSON 解析）：
     - 每个 key 是纯文件名（不含 `/`、`\`，不等于 `.`/`..`）；
     - 实际 `readdirSync(WL/readback)` 得到的文件集合 **减去 `{'out-SHA256.json', '_DONE'}` 后**，与 `Object.keys(outSHA256)` **集合精确相等**（数学公式写死，无遗漏）；
     - 对清单每个 `name`：读回文件 `stat.size === entry.size` 且流式 SHA-256 == `entry.sha256`（任一不符判读回失败）。
     - 额外检查 `probe-exit.txt` 存在并读取内容（数字字符串，原样记入报告）。
     - 若 `forcedQuit === true`：即使上述 `_DONE` 与哈希全部通过，也在报告中标记 `forcedQuit: true`（强制断电读回）；强制断电后 FAT 已正常闭合且所有文件哈希一致时可采用数据，但 `shutdown` 阶段标记如实写明非 ACPI 正常关机（不隐瞒）。
   - 验收结论判定（读回完整 ≠ 验收通过，分开记录两个布尔）：
     - `readbackComplete: true/false`（上述 FAT 读回完整性检查）。
     - 若 `readbackComplete === true`：把以下验收条件检查包在独立 `try/catch` 中（任一文件缺失、读取或 JSON 解析异常都捕获后记 `acceptanceCheckError` 并使验收条件为 false，不使外层读回脚本崩溃丢失已读回证据）：检查 `install-check.json` `installExitCode === 0`、`guest-accept.json` 存在且 `passed === true`（并复算 `guest-accept.json` 原始内存样本中位数、阈值公式与基线差值公式全部符合，`installerSha256` == `ready.json.hashes['win-x64']`、`sourceCommit === Cb`）、`os-info.json` 中 `platform === 'win32'`、`arch === 'x64'`（若字段路径为嵌套 guest 记录则按报告实际结构对应读取，脚本先断言字段存在）且 `PE machine` 检查通过、`osArchNote` 与实际系统架构对应的模拟/原生说明一致。
     - 本地 Win11 总 `status` 为 `'passed'` 当且仅当 `readbackComplete === true` 且上述全部验收条件通过；其余情况为 `'failed'`（能读回证据则附证据）或 `'not-executed'`（仅锁屏未执行分支），原样写入 `acceptance.json` 与总结。
   - 用 `ReadMediaFile` **逐张查看**读回的 `vm-first.png` 和 `vm-reopen.png`（确认真实中文界面与主题状态），以及过程中的 `run-dialog-before-enter.png`。
   - 把整理后的全部读回证据、进度/桌面/Run 框截图、`readback-verdict.json` 复制到 `release/0.2.0/verification/local-win11/`。确认 `overlay.qcow2` 与 `verify.fat` 无进程占用且证据已完整复制后，可删除 `overlay.qcow2` 与 `verify.fat` 释放空间（原 `.tools` `disk.qcow2` 大小/mtime 复核不变）。

## 6. Git 提交拓扑、分支不可变规则与两阶段触发（唯一方案）

### 6.1 批次标识与远端分支不可变硬规则

- 本批固定批次字符串 **`<batch>` = `20261225a`**（脚本与 workflow 生成时以常量 `BATCH = '20261225a'` 直接代入，生成的 YAML/JSON/分支名均为字面量，不含 `<batch>` 尖括号占位符）。本批各分支字面名如下：
  - 临时 preflight 分支：`release-020-pf-20261225a`
  - Phase A 输出分支：`release-020-out-20261225a-win-x64`、`release-020-out-20261225a-linux-x64`
  - 首轮证据分支：`release-020-evidence-20261225a-r1-gate`、`release-020-evidence-20261225a-r1-mac-arm64`、`release-020-evidence-20261225a-r1-mac-x64`、`release-020-evidence-20261225a-r1-win-x64`、`release-020-evidence-20261225a-r1-linux-x64`
  - 补验轮（第 `n` 次补验 `round` = `r{n+1}`，如 `r2`）：`release-020-evidence-20261225a-<round>-gate` 与 `release-020-evidence-20261225a-<round>-<target>`
- **分支不可变（immutable）规则**：`push_orphan_dir` 在执行 `git push` 前先执行 `existing=$(git ls-remote https://github.com/${GITHUB_REPOSITORY}.git "refs/heads/$branch" | awk '{print $1}')` 并断言 `test -z "$existing"`（远端该分支**必须尚不存在**）；推送使用**非 force** `git push ... HEAD:refs/heads/"$branch"`，推后再次 `git ls-remote` 核对远端 SHA == 本地 `HEAD` commit SHA。这样任何同名分支的重复写入都会被前置检查或非快进拒绝，绝不覆盖首轮或他人证据。
  - §5.3.0 的 `push_orphan_dir` 函数原文已经内置远端分支非空拒绝检查（`existing` 非空即 `exit 1`）、非 force push 与推后 `ls-remote` 一致性校验，各步骤直接调用无需再插代码。
- **任何需要重新出包/改源码重构建的情况一律递增批次号**（例如 `20261225a` → `20261225b`，同步更新 `BATCH` 常量、三份 workflow 中的标记子串 `[sr020b-20261225b]` 等，并重新走冻结 `S` 与阶段 3 构建/本地 `ready.json`/`Cv` 流程）；**绝不复用同一 `<batch>` 的已存在分支名去放另一批文件**。只有「同一批四个最终安装包哈希完全不变、仅在目标 VM 上补做/重跑验证」才使用本批 `retry` workflow 与新 `round`（`r2`、`r3`…）。

### 6.2 提交链与 Git 命令细则

提交链单向线性（非 force 快进）：

```text
远端 build/0.2.0-vm 原 tip R0
  └─ Cb（单父 R0；树 = S 树 + 4 文件 workflow 变更；消息含 [sr020b-20261225a]）   ← Phase A 构建 push，触发 release-020.yml
       └─ Cv（单父 Cb；树 = Cb 树 + .vm-input/ + .release-input/verify-input.json；消息含 [sr020v-20261225a]） ← Phase B push，触发 release-020-verify.yml
            └─ Cr2（单父当前 tip；树仅改 .release-input/retry-input.json；消息含 [sr020r-20261225a]）…（仅补验时产生）
```

`S`（本地冻结产品快照提交，父 `9a3ffe05c915190204f893b2a4a7206a97df4eac`）只作本地锚点与本地 `git archive S` 取材来源；`S` **不需要作为 commit 推送到远端**（CI 从不 checkout `ref: S`——CI 各 job checkout 显式 `ref: ${{ github.sha }}` 或 Phase B 默认值 `github.sha`，其树中所有产品/脚本/测试文件与 `S` 逐字节一致并由下述 diff 白名单证明；`git push Cb`/`Cv` 时 `Cb`/`Cv` tree 引用的所有文件 blob 都随推送对象包自动送达远端，服务端闭包完整性由 `receive-pack` 原子保证）。所有 `commit-tree` 显式使用 `-c user.name='ShakeInk Release Build' -c user.email='shakeink-release@users.noreply.github.com'` 且 `-p` 传显式 40 位 SHA。

**构造分支提交的专用 bare 仓库 `B_GIT = /tmp/shakeink-slim-release-20261225/branch.git`**：

- 初始化与对象库：
  - `git init --bare "$B_GIT"`；把主仓 objects 绝对路径 `$HOME/Projects/shakeink-desktop/.git/objects` 单行写入 `$B_GIT/objects/info/alternates`（写**绝对路径**；先用 `git -C $HOME/Projects/shakeink-desktop rev-parse --git-dir` 核对主仓 gitdir 确实是该 `.git` 目录）。
  - **禁止**在 `B_GIT` 上执行 `gc`/`prune`/`repack`；**不设置** `GIT_OBJECT_DIRECTORY`（`git hash-object -w` 直接写入 `B_GIT/objects`，alternates 只负责读取）；每次命令显式带 `git --git-dir="$B_GIT"`。
  - **bare 仓库索引规则**：所有索引修改只使用带 `env GIT_INDEX_FILE=<临时 mktemp 文件路径>`（先确保该文件不存在，`read-tree` 成功后为合法索引，用完删除）的 `git read-tree`、`git update-index --force-remove <path>` 与 `git update-index --add --cacheinfo 100644,<blobSha>,<repoRelPath>`（`--cacheinfo` 使用逗号分隔单参数格式；在阶段 6 正式执行前先在 `B_GIT` 上用一个测试文件路径做 `update-index --add --cacheinfo` 与 `--force-remove` 的语法 smoke test 并 `git ls-files --stage` 核对索引条目，通过后才用于真实提交）。**绝不使用 `git rm`/`git add`/`git checkout`**（bare 无工作树会报 `must be run in a work tree`）。
- `R0` 获取与核对：
  - `git -C $HOME/Projects/shakeink-desktop fetch --no-tags origin build/0.2.0-vm`（显式在主仓执行 fetch，对象进入主仓 `.git/objects`（`B_GIT` 经 alternates 可读），更新 `origin/build/0.2.0-vm` 远程跟踪引用；不动主仓工作区、`HEAD` 与本地分支指针）。
  - `R0 = git -C $HOME/Projects/shakeink-desktop rev-parse origin/build/0.2.0-vm`；同时 `git ls-remote git@github.com:mySingleLive/shakeink-desktop.git refs/heads/build/0.2.0-vm` 第一列 == `R0`（若不等说明 fetch 后远端又被移动，重新执行 fetch 与核对直到两者一致）。
  - `S` 对象在 `B_GIT` 可读性 smoke test：`git --git-dir="$B_GIT" cat-file -t <S>` 输出必须为 `'commit'`（若因主仓对象存储原因不可读，则在主仓显式 `git cat-file commit <S>` 经管道或先 `git --git-dir="$B_GIT" fetch` 对应 URL 使 `S` 可达——正常主仓 `.git/objects` 内 loose/pack 对象经 alternates 直接可读，实测断言输出 `'commit'` 即可）。
- **`Cb` 构造（在 `B_GIT` 上）**：
  - `read-tree <S>`（临时索引从 `S^{tree}` 起步；断言 `git --git-dir="$B_GIT" ls-tree --name-only <S>` 根目录**不含** `.vm-input` 与 `.release-input`）。
  - 删除旧 target workflow：`git --git-dir="$B_GIT" update-index --force-remove .github/workflows/release-020-target.yml`。
  - 写入三份 workflow 到宿主临时文件目录 `W/workflows/`：
    1. `W/workflows/release-020.yml`（Phase A build 内容，标记 `[sr020b-20261225a]`）→ 暂存路径 `.github/workflows/release-020.yml`；
    2. `W/workflows/release-020-verify.yml`（Phase B verify 内容，标记 `[sr020v-20261225a]`）→ 暂存路径 `.github/workflows/release-020-verify.yml`；
    3. `W/workflows/release-020-retry.yml`（retry 内容，标记 `[sr020r-20261225a]`）→ 暂存路径 `.github/workflows/release-020-retry.yml`。
    **绝不生成 `release-020-build.yml`**。对这三份文件逐个 `blob = git --git-dir="$B_GIT" hash-object -w <绝对文件路径>` 后执行 `git --git-dir="$B_GIT" update-index --add --cacheinfo "100644,$blob,$repoPath"`（`--cacheinfo` 值作为单个参数 `"100644,$blob,$repoPath"` 传入）。
  - `Cb_tree = git --git-dir="$B_GIT" write-tree`；`Cb = git --git-dir="$B_GIT" -c user.name='ShakeInk Release Build' -c user.email='shakeink-release@users.noreply.github.com' commit-tree "$Cb_tree" -p "$R0" -m 'Build 0.2.0 slim win/linux packages [sr020b-20261225a]'`（stdout trim 为 40 hex）。
  - 推前断言（全部带 `--git-dir="$B_GIT"`，临时 `GIT_INDEX_FILE` 操作完后即可执行只读断言）：
    - `git merge-base --is-ancestor "$R0" "$Cb"` 退出码 0；`git rev-list --objects "$Cb" >/dev/null` 退出码 0（对象闭包本地完整可读）。
    - `git diff --name-only "$S" "$Cb"` 按行读取 `.sort()` 后，与常量数组 `WORKFLOW_DIFF_PATHS`（`['.github/workflows/release-020.yml', '.github/workflows/release-020-verify.yml', '.github/workflows/release-020-retry.yml', '.github/workflows/release-020-target.yml']` 计算 `.sort()` 的结果）深度相等（**恰好 4 个路径**，`release-020-build.yml` 不在其中）。
    - `git ls-remote git@github.com:mySingleLive/shakeink-desktop.git refs/heads/build/0.2.0-vm` 第一列仍等于 `R0`。
  - 非 force 推送：`git --git-dir="$B_GIT" push git@github.com:mySingleLive/shakeink-desktop.git "${Cb}:refs/heads/build/0.2.0-vm"`（无 `--force`、refspec 无 `+` 前缀）。若因远端非 `R0` 导致 non-fast-forward 拒绝，重新 fetch 取新 `R0`、以新 `R0` 为父重制 `Cb`（workflow 内容不变）再推；绝不 force push。推送命令、输入 SHA 与时间追加记录到 `E/git-push-log.txt`。
  - 推送后服务端存在性核验：用本地未认证 API（带节流器）`GET /repos/mySingleLive/shakeink-desktop/commits/<Cb>` 返回 200 且 `sha === Cb`，证明 commit `Cb` 已真实存在于 GitHub 服务端。随后 `Cb` push 触发 `release-020.yml`（Phase A）；同时 GitHub 会因分支上存在 `release-020-verify.yml`/`release-020-retry.yml` 也为同一 push 建 run 记录，但它们的 job 因消息不含 `[sr020v-`/`[sr020r-` 而全部 `skipped`——本地轮询按 `head_sha` **和 `path`** 精确选 Phase A build run（§7）。

- **`Cv` 构造（在 `B_GIT` 上，§5.4 四包本地齐备 `ready.json` 之后）**：
  - 前置确认远端 `build/0.2.0-vm` tip == `Cb`（`git ls-remote` 核对）；`read-tree <Cb>`（带临时 `GIT_INDEX_FILE`）。
  - 写入 `.vm-input/mac-arm64/{part-000...,SHA256SUMS.txt}` 与 `.vm-input/mac-x64/{part-000...,SHA256SUMS.txt}`（按 §5.5.1 在 `W/vminput-tree/` 生成并自检哈希）以及 `.release-input/verify-input.json`（从 `ready.json` 生成并校验 < 16 KiB），每个文件 `hash-object -w` + `update-index --add --cacheinfo` 加入索引。
  - `Cv_tree = write-tree`，`Cv = commit-tree "$Cv_tree" -p "$Cb" -m 'Verify four packaged 0.2.0 slim releases on target VMs [sr020v-20261225a]'`（固定 author/committer）。
  - 推前断言（全部带 `--git-dir="$B_GIT"`）：
    - `git merge-base --is-ancestor "$Cb" "$Cv"` 退出码 0；`git rev-list --objects "$Cv" >/dev/null` 退出码 0。
    - `git diff --name-only "$Cb" "$Cv"` 排序后的数组**精确等于**预期新增文件路径集合（`.vm-input/mac-arm64/part-*` 实际连续编号列表 + 其 `SHA256SUMS.txt` + `.vm-input/mac-x64/` 同理 + `.release-input/verify-input.json`）排序后的结果；不含任何 workflow 路径或其他路径。
    - **跨树产品一致性谓词断言**：读取 `git diff --name-only -z "$S" "$Cv"`（NUL 分隔）得到路径列表，断言列表中**每一个** `p` 都满足谓词 `p in WORKFLOW_DIFF_PATHS || p.startsWith('.vm-input/mac-arm64/') || p.startsWith('.vm-input/mac-x64/') || p === '.release-input/verify-input.json'`（用 JS/Python 布尔谓词判断，**不使用** `git diff --quiet` 配 pathspec 排除的易错写法）。由此严格证明 `Cv` 与 `S` 的全部产品代码、构建脚本、测试与配置内容逐字节一致。
    - `git ls-remote` 远端 `build/0.2.0-vm` tip 仍 == `Cb`；当前 UTC 时间 `Date.now() >= Date.parse(readyAt) + 10000`（不足则 sleep 补足）。
  - 非 force push `"${Cv}:refs/heads/build/0.2.0-vm"`；推后用未认证 API `commits/<Cv>` 验证服务端 200。`Cv` push 只让 `release-020-verify.yml` 的 jobs 满足 `if` 条件运行（`release-020.yml` 和 `release-020-retry.yml` 的 jobs 全部 `skipped`）。

- **补验提交 `Cr`（`release-020-retry.yml` 内容在 `Cb` 树中已预置，后续 `Cv`/`Cr` 均不修改 workflow 文件）**：
  - `release-020-retry.yml` 固定读取 `.release-input/retry-input.json`（在 `Cr` 树内），JSON 字段精确为：
    `{"schemaVersion":1,"round":"r2","sourceSnapshot":"<S>","packageCommit":"<Cb>","producerRunId":<整数>,"readyAt":"<ready.json readyAt>","names":<ready.json.names>,"sizes":<ready.json.sizes>,"hashes":<ready.json.hashes>,"targets":["win-x64"],"runners":{}}`（字段 `hashes`、`sizes`、`names`、`packageCommit`、`producerRunId`、`sourceSnapshot`、`readyAt` 全部从 `ready.json` 复制；本地构造 `Cr` 的脚本硬断言 `retry-input.hashes` 与 `ready.json.hashes` 深度相等、`packageCommit === Cb`、`producerRunId` 相同，证明补验的就是**同一批四个最终字节**而非新包）。
    - `round` 必须匹配 `/^r[2-9][0-9]*$/` 且不与本地已推过的轮次重复（维护 `E/retry-rounds.json` 记录已用轮次递增）。
    - `targets` 为 `['mac-arm64','mac-x64','win-x64','linux-x64']` 的非空子集（无重复，至少 1 项）。
    - `runners` 为可选覆盖对象：键仅限 `targets` 内 target 名，值必须在对应白名单内——`mac-arm64`：`['macos-15','macos-27']`；`mac-x64`：`['macos-15-intel','macos-13']`；`win-x64`：`['windows-2022','windows-2025']`；`linux-x64`：`['ubuntu-22.04']`。缺省值（`runners` 未给某 target 时）= 各白名单数组第 1 个元素（首轮使用的 label；需要换容量更充足的 arm64 标签时显式写 `"runners":{"mac-arm64":"macos-27"}`）。`retry-select` job 在云端执行同一套白名单/格式校验（云端校验失败则 `retry-select` 失败，后续全部跳过，不会调度到错误架构机器）。
  - `retry` workflow 的 job 拓扑与 `runs-on`/`if`（每个 job 均显式 `name:` 与权限）：
    - `retry-select`：`name: retry-select`，`runs-on: ubuntu-22.04`，无 `needs` 字段，`if: ${{ contains(github.event.head_commit.message, '[sr020r-20261225a]') }}`，`permissions: {contents: read, actions: read}`。checkout 非 cone sparse 仅含 `/.release-input/retry-input.json`，`setup-node` 24.18.0 后用 Node 做上述全部 schema/白名单/格式校验；向 `$GITHUB_OUTPUT` 写 **8 个固定下划线输出键**：
      `mac_arm64_runs_on`、`mac_x64_runs_on`、`win_x64_runs_on`、`linux_x64_runs_on`（字符串 label）以及 `run_mac_arm64`、`run_mac_x64`、`run_win_x64`、`run_linux_x64`（`'true'` 当且仅当该 target 在 `targets` 数组中，否则 `'false'`）。键名全用下划线，点号属性访问合法（绝不出现 `outputs.mac-arm64_runs_on` 连字符写法）。
    - `retry-gate`：`name: retry-gate`，`runs-on: ubuntu-22.04`，`needs: retry-select`，`if: ${{ success() && contains(github.event.head_commit.message, '[sr020r-20261225a]') }}`，`permissions: {contents: write, actions: read}`。checkout 非 cone sparse 含 `/.release-input/retry-input.json`、`/.vm-input/mac-arm64/*`、`/.vm-input/mac-x64/*`、`/package.json`，`setup-node` 后执行与首轮 `gate` **完全相同**的核验（`retry-input.json` schema 与哈希格式、`producerRunId` run 为 `success` 且 `head_sha === packageCommit` 且两个 `package-*` job `success`、`retry-input.hashes` 与重组的两张 Mac DMG 实测 SHA-256 一致、`koly` 检查；把 `hashes` 与输入核对而非再读 `verify-input.json`），生成 `producer-gate.json`、`mac-dmg-check.json` 与排除自身的 `evidence-sha256.json` 到独立 `gate-evidence/` 目录，推 immutable orphan 分支 `release-020-evidence-20261225a-<round>-gate`（`<round>` 在步骤中由 `read-input` 从 `retry-input.json` 读出写入 `steps.inp.outputs.round` 后拼入分支名，并在推前由脚本断言该分支远端不存在）。任何核验或推送失败使 `retry-gate` `conclusion` 非 `success`（`retry-gate` 最后一步用 `if: always()` 检查所有 rc 与 `steps.pushev.outcome`，与 §5.5 同套显式判定）。
    - 四个补验目标 job（以 `retry-mac-arm64` 为例，其余三个替换 `<key>` 与对应显式 `name`）：
      - `retry-mac-arm64`：`name: retry-mac-arm64`，`needs: [retry-select, retry-gate]`，`runs-on: ${{ needs.retry-select.outputs.mac_arm64_runs_on }}`，`if: ${{ success() && needs.retry-select.outputs.run_mac_arm64 == 'true' && contains(github.event.head_commit.message, '[sr020r-20261225a]') }}`，`permissions: {contents: write, actions: read}`，`timeout-minutes: 45`（Win/Linux 为 35）。
      - 对应键映射写死：`retry-mac-arm64` 用 `mac_arm64` / `mac_arm64_runs_on`，`retry-mac-x64` 用 `mac_x64` / `mac_x64_runs_on`，`retry-win-x64` 用 `win_x64` / `win_x64_runs_on`，`retry-linux-x64` 用 `linux_x64` / `linux_x64_runs_on`（`needs` 显式包含 `retry-select`，`needs.retry-select.outputs` 上下文可用——已核实 GitHub 官方 `jobs.<job_id>.if` 与 `jobs.<job_id>.runs-on` 允许上下文均含 `needs`）。未被 `targets` 选中的 target job 因 job 级 `if` 中 `run_<key> == 'true'` 为 false 而直接 `skipped`（`conclusion === 'skipped'`，不占用目标 VM 运行时间，也不需要逐步 `if`）。
      - 四个目标 job 的运行步骤与首轮 `verify` **完全相同**的功能/参数/阈值/预算（同一 `scripts/release-guest-accept.mjs` 来自 `Cr` 树、哈希来自 `retry-input.json` 且本地已证明等于首轮 `ready.json` 哈希；Mac 同样 checkout 基线 `5f029f9` DMG 做 `--baseline-executable`），差异仅三处字面/变量：
        1. checkout sparse 中把 `/.release-input/verify-input.json` 替换为 `/.release-input/retry-input.json`（其余 sparse 项与首轮对应 job 完全一致：均含 `/package.json`、`/package-lock.json`、`/scripts/release-vm-artifact.mjs`、`/scripts/release-guest-accept.mjs`，Mac 另加 `/.vm-input/mac-<arch>/*`）；
        2. `read-input` 读 `.release-input/retry-input.json`，额外输出 `round`（校验 `/^r[2-9][0-9]*$/`）到 `steps.inp.outputs.round`；
        3. 证据推送分支名为 `release-020-evidence-20261225a-${{ steps.inp.outputs.round }}-<target>`（在 `push_orphan_dir` 调用前用 Node/shell 拼好完整分支名字符串传入参数 `$2`，且 `push_orphan_dir` 内部既有 `case` 前缀检查与远端不存在断言保证不可变）。证据目录里也复制一份 `retry-input.json` 为 `evidence/retry-input.json` 随证据推回（首轮 `evidence/` 已含 `verify-input.json`，同样规则）。
  - 构造 `Cr`（每次补验在 `B_GIT` 上）：
    - `Rcur = git ls-remote git@github.com:mySingleLive/shakeink-desktop.git refs/heads/build/0.2.0-vm` 第一列（须 40 hex）；`git -C <主仓> fetch --no-tags origin build/0.2.0-vm` 使对象在主仓可读（alternates 生效）；断言 `git --git-dir="$B_GIT" merge-base --is-ancestor <Cv> <Rcur>` 退出码 0（当前 tip 继承自首轮验收提交，`.vm-input` 已在树中无需再写）。
    - 临时索引 `read-tree <Rcur>`，写本地生成好的 `.release-input/retry-input.json`（自检 `hashes` == `ready.json.hashes` 等），`hash-object -w` + `update-index --add --cacheinfo` 只更新这一个路径；`Cr_tree = write-tree`，`Cr = commit-tree <Cr_tree> -p <Rcur> -m 'Retry VM verification round <round> [sr020r-20261225a]'`（消息中 `<round>` 由脚本替换为实际 `'r2'` 等字面字符串）。
    - 断言 `git --git-dir="$B_GIT" merge-base --is-ancestor <Rcur> <Cr>` 与 `git rev-list --objects <Cr>` 退出码 0，`git diff --name-only <Rcur> <Cr>` 行数组排序后精确等于 `['.release-input/retry-input.json']`（仅 1 个文件变更，workflow 与 `.vm-input` 零改动）；`git ls-remote` 远端 tip 仍 == `Rcur`；非 force push `"${Cr}:refs/heads/build/0.2.0-vm"` 并记录 `E/git-push-log.txt`。
  - 本地轮询补验时：对 `Cr` 对应的 run（`head_sha === Cr` 且 `String(r.path ?? '').split('@')[0] === '.github/workflows/release-020-retry.yml'`），只要求 `retry-select`、`retry-gate` 与 `retry-input.json.targets` 中列出的目标 job `conclusion === 'success'` 且对应 `<round>` 证据分支通过全部核验；不在 `targets` 中的目标 job 预期为 `conclusion === 'skipped'`，报告如实写 `skipped (not in retry targets)`，既不算失败也不算通过。

## 7. 本地编排轮询、证据回收与独立核验

### 7.1 未认证 GitHub REST API 节流轮询器（绝不超配额）

- 本地宿主轮询器（`E/drivers/gh-poll.mjs`）用 Node 24 `fetch` 访问 `https://api.github.com`：
  - headers 只带 `User-Agent: shakeink-release-verifier`、`Accept: application/vnd.github+json`、`X-GitHub-Api-Version: '2022-11-28'`；若该 URL 上次响应带 `ETag` 则带 `If-None-Match: <etag>`（收到 `304` 时沿用内存/磁盘缓存的 body，`304` 不消耗 GitHub 核心 API 配额）。
  - **双重限流硬节流**：
    1. 相邻两次实际网络请求间隔 `>= 20,000`ms（不足则 sleep 差额）；且**任何时候不并发发起多个 API 请求**（单飞串行请求队列）。
    2. 维护「过去 3,600,000ms（1 小时）滑动窗口内收到非 304 响应的请求时间戳」数组（持久化到 `E/api-budget-state.json` 防重启丢失），每次准备发新请求前检查窗口内非 304 请求数 `>= 50`（60 配额留 10 次安全余量）则 sleep 到最早一条请求满 1 小时再发。
  - 每次请求结束把 `{url, status, etagPresent, xRateLimitRemaining, at}` 追加写入 `E/api-budget.log`（不记录任何敏感头，因为本来也不带 Authorization）。
- 只查询以下公开只读端点：
  - 定位 run（仅首次定位时查询，拿到 `id` 后缓存进 `E/run-ids.json`）：`/repos/mySingleLive/shakeink-desktop/actions/runs?branch=build/0.2.0-vm&per_page=20`，在返回 `workflow_runs` 中按 `r.head_sha === 目标提交SHA && wfPath(r) === 精确workflow路径` 过滤（REST `r.path` 带 `@<ref>` 后缀，统一复用从主仓 `scripts/release-guest-accept.mjs` 导出的纯函数 `wfPath(r)` 取值（其实现为 `r && typeof r.path === 'string' ? r.path.split('@')[0] : ''`：字符串 `path` 取第一个 `@` 前前缀，非字符串或缺失返回 `''`））：
    - Phase A 构建 run：`wfPath(r) === '.github/workflows/release-020.yml'`、`r.head_sha === Cb`；
    - Phase B 首轮验收 run：`wfPath(r) === '.github/workflows/release-020-verify.yml'`、`r.head_sha === Cv`；
    - 第 `k` 次补验 run：`wfPath(r) === '.github/workflows/release-020-retry.yml'`、`r.head_sha === Cr_k`。
    对每个缓存的 run 断言过滤结果恰好 1 个匹配 run（若同一 commit 被重推触发两次同名 workflow run，则取 `created_at` 最早且 `event === 'push'` 的那个并记录异常，正常只推一次只有 1 个）。
  - 跟踪状态：`/repos/mySingleLive/shakeink-desktop/actions/runs/{run_id}` 与 `/repos/mySingleLive/shakeink-desktop/actions/runs/{run_id}/jobs?per_page=100`（仅当缓存 run 中仍有 job 未 `completed` 时才轮询这两个端点，间隔 `>= 45s`；run 完结后停止该 run 轮询）。job `timeout-minutes` 由 GitHub 服务端执行超时控制，本地不设杀远端 job 的操作（无 token 也不调用 cancel API）。
  - 阶段 A 公证/来源核验 `commits/<sha>` 与 `producer` run 查询沿用 §5.3/§5.4 同一节流器。

### 7.2 证据分支发现、SSH 浅拉与完整性与身份核验

- **远端证据分支发现优先用 SSH `git ls-remote`**（不消耗 REST API 配额）：`git ls-remote git@github.com:mySingleLive/shakeink-desktop.git 'refs/heads/release-020-evidence-20261225a-*'` 一次列出本批全部证据分支，每 30 秒轮询一次直到目标分支集合齐或对应 run 已完结进入证据回收。
- 需要采集的证据分支集合：
  - 首轮 `r1`：gate 分支 `release-020-evidence-20261225a-r1-gate` + 四个目标 `release-020-evidence-20261225a-r1-<target>`（只有 gate 与目标成功推送后分支才存在；失败 job 若走到证据推送也会推同名分支含失败报告）。
  - 每次补验 `round`（如 `r2`）：`release-020-evidence-20261225a-<round>-gate` + `retry-input.json.targets` 中每个 target 的 `release-020-evidence-20261225a-<round>-<target>`。
- 用本地专用裸 git 仓库 `git init --bare /tmp/shakeink-slim-release-20261225/fetch.git`（§5.3 已建，复用同一 `fetch.git` 但每个分支用**互不相同的独立 ref 名** `refs/slim/<branch>`——分支名本身不含 `/`，作为 ref 尾段合法且无 `..`）拉取，不使用 `origin` remote、不使用共享 `FETCH_HEAD`：
  - `remote_sha=$(git ls-remote git@github.com:mySingleLive/shakeink-desktop.git "refs/heads/$branch" | awk '{print $1}')`（断言 40 hex）。
  - `git --git-dir=/tmp/shakeink-slim-release-20261225/fetch.git fetch --depth=1 git@github.com:mySingleLive/shakeink-desktop.git "+refs/heads/$branch:refs/slim/$branch"`。
  - 本地核对：
    - `git --git-dir=... rev-parse "refs/slim/$branch"` == `remote_sha`；
    - `git --git-dir=... log -1 --format='%an|%ae|%cn|%ce' "refs/slim/$branch"` 精确等于 `github-actions[bot]|41898282+github-actions[bot]@users.noreply.github.com|github-actions[bot]|41898282+github-actions[bot]@users.noreply.github.com`（只有 `github-actions[bot]` 经 Actions `GITHUB_TOKEN` 推送的提交满足——不是冒用他人作者身份的提交；本地用该固定身份核对，不符则拒收并记异常）。
  - 导出到 fresh 目录（先断言不存在再创建）：`E/raw-branches/$branch/`，执行 `git --git-dir=... archive "refs/slim/$branch" | tar -x -C E/raw-branches/$branch`。解包后再次 `ls-remote` 确认远端该分支 SHA 未变化（不可变分支应始终等于首次记录的 SHA；任何后续发现 SHA 变化视为严重完整性异常，记录并拒收）。

### 7.3 证据独立复核脚本与检查项

每个证据目录（`gate` 与各目标目录）先做通用完整性校验，再对目标目录做验收复核：

1. **通用清单自校验**（所有证据分支，含 `gate`）：
   - 读取目录内 `evidence-sha256.json`（JSON 对象）；每个 key 是纯文件名（不含 `/`、`\`，不是 `.`/`..`，且不等于 `evidence-sha256.json`）。
   - 列出目录内全部文件 `readdirSync` 过滤 `isFile()`（同时断言目录下没有子目录——证据目录扁平布局）；计算 `diskNames = readdir` 文件名数组 **减去 `{'evidence-sha256.json'}` 后的集合**，断言 `sorted(diskNames)` 与 `sorted(Object.keys(manifest))` **深度相等**（集合精确相等）。
   - 对清单每个 `name`：读文件字节，断言 `stat.size === entry.size` 且 SHA-256 == `entry.sha256`；断言 `entry.size` 为正整数或 `>= 0`（按实际字段定义核对类型，统一 `Number.isInteger` 且 `>= 0`）。
2. **`gate` 证据复核**：
   - `producer-gate.json` 的 `run` 状态/`conclusion`/`head_sha` 与本地 jobs API 查询的 `producerRunId` 实际结果一致；`producersCompletedAtMax` 等于 producer run jobs API 中 `package-win`/`package-linux` 两个 `completed_at` 的最大值（交叉验证 gate 没有虚报）。
   - `mac-dmg-check.json` 两个架构的 `sha256` 等于 `ready.json.hashes` 对应值且与证据 `verify-input.json`（或 `retry-input.json`）中的 `hashes` 一致。
3. **目标 `guest-accept.json` 独立复核**（脚本 `E/drivers/audit-guest.mjs` 复核 + 主代理再用独立 Python 片段交叉复算内存公式，两种实现结果一致才算通过）：
   - `report.passed === true`、`report.target === target`、`report.sourceCommit === input.packageCommit`、`report.installerSha256 === ready.json.hashes[target]`、`report.installerSize === ready.json.sizes[target]`（对应 `ready.json.names/sizes` 一致）；`report.step === 'complete'`。
   - 内存独立复算：
     - 校验 `report.memory.pairs === 5`（默认正式值；若任何报告出现非 5 的 `pairs` 在正式托管验收中直接判不符合门禁——本地正式验收也统一 5，出现非 5 视为参数不一致失败），`Array.isArray(report.memory.newSamples)` 长度 `=== 5` 且元素均为有限正数。
     - Python 独立计算 `median`（排序取中间索引 `2` 的值）与 `max`：断言 `median == report.memory.gate.newMedianKiB`、`max == report.memory.gate.newMaxKiB`，且 `median <= 983040`、`max <= 1146880` 与 `gate.medianOk`、`gate.singleOk`、`gate.passed` 布尔值一致。
     - 有基线（`report.memory.baselineSamples` 非 null）：长度 `=== 5`、逐对差值 `d[k] = newSamples[k] - baselineSamples[k]` 的中位数 == `gate.pairedMedianDiffKiB`，且按公式 `regressed = (diff > median(baseline)*0.02) and (diff > 16384)` 复算 `gate.regressed` 与 `gate.baselineOk` 完全一致；检查 `baselineFileSha256 !== installerSha256`（当报告含该字段时）。
   - 其余子项检查：`ordinary` 退出 `{code:0, signal:null}` 且 `windowObserved === true`；`theme` 首启 `selected` 与重开 `savedTheme` 一致、`radio` checked 断言已通过且两次退出码 0；`sharpLazy.before` `sharpMatches.length === 0 && sharpCacheEntries === 0 && systemOk === true`，`after` `sharpMatches.length > 0 && sharpCacheEntries > 0 && systemOk === true`，`draft.width === 40 && draft.height === 60`、`restored === true`；`localeFallback` 退出码 0；各启动明细中的 `servers === 0`、`sandbox === true` 由 `guest-accept.json` 内嵌明细复核（明细记录 `identity` 摘要包含 `servers`/`sandbox`/`packaged` 字段以便离线复算——确认 §3.3.5/3.3.6 样本对象把 `identity` 关键字段也保存进 `newSamplesDetail[]`/`baselineSamplesDetail[]`/主题结果中：`identitySummary: {version, platform, arch, packaged, sandbox, visible, servers, sandboxDisabled}`，一并加入单测契约）。
4. **GitHub 运行身份与顺序核对**（全部用 jobs API 的服务端 UTC 时间戳）：
   - 对首轮 run（`Cv`）：
     - jobs API 中 `package` 不在本 run（在 producer run）；producer run（`producerRunId`）的 jobs 里 `package-win`、`package-linux` 均 `conclusion === 'success'`，其 `completed_at` 最大值 ≤ 首轮 `gate` job 的 `started_at`（解析 UTC epoch ms 比较：`maxProducerCompletedMs <= gateStartedMs`）。
     - `gate` job `conclusion === 'success'` 且 `gate.completed_at` ≤ 每个 `verify-*` job 的 `started_at`（对**每一个被记为通过的目标** `verify` job 断言 `Date.parse(gate.completed_at) <= Date.parse(job.started_at)`；并检查四个 `verify-*` job 的 `runner_id` 非空、`status === 'completed'`）。
     - 每个被记为通过的目标：`verify-<target>` job `conclusion === 'success'` **且**对应 `r1` 证据 `guest-accept.json.passed === true`（两者必须同时成立，单一条件不记通过；若 job `success` 但证据缺失/复核失败，记「证据不一致，不予通过」；若 job `failure` 但报告写 `passed:true`，同样记「不一致，不予通过」并披露）。
     - run `created_at`（`Cv` run 的服务端创建时间）严格晚于 `ready.json.readyAt`（`Date.parse(run.created_at) > Date.parse(readyAt)`），报告记录两者原值与时间差毫秒数（本地推 `Cv` 前已 sleep ≥10s，预期差值 > 10s）。
     - `gate` job `started_at` 与 `created_at` 也晚于 `readyAt`（`Date.parse(gate.started_at) >= Date.parse(readyAt)`）。
   - 对补验 run（`Cr`）：
     - `retry-select` 与 `retry-gate` job `conclusion === 'success'`；`retry-gate.completed_at` ≤ 所有在 `retry-input.json.targets` 中且 `conclusion === 'success'` 的目标 job `started_at`；producer run 的 package jobs `completed_at` ≤ `retry-gate.started_at`。
     - `retry-input.json.targets` 中每个目标必须同时满足对应 `retry-<target>` job `conclusion === 'success'` 与 `<round>` 证据复核通过才记该目标该轮补验通过；不在 `targets` 中的目标 job `conclusion` 预期为 `'skipped'`（若不为 `'skipped'` 记录实际值）。
     - `Cr` run `created_at` > `ready.json.readyAt` 且 > 首轮对应 run `created_at`（时间单调性）。
5. **硬件、OS 与最小资源配置核对**：
   - 托管 VM：核对 `os-info.json`/`os-pre-check.json` 的 `uname`/`vendor`/`proc_translated`/`OsArchitecture`/`/etc/os-release` 符合 §3.3.8 表；记录 `os.cpus().length` 与 `os.totalmem()` 换算的 GiB（写进 `05-verification.md` 资源表）；核对 `runner.labels`（jobs API `labels` 数组）包含预期 runner label（`macos-15`/`macos-15-intel`/`windows-2022`/`ubuntu-22.04` 或 retry 白名单 label）。
   - 本地两台 VM：核对 `os-info.json` 与启动脚本参数——本地 Linux `nproc === 2`、启动参数含 `-smp 2 -m 2560`（把 `start-vm.sh` 或启动参数 JSON 复制进 `verification/local-linux/` 作直接证据）；本地 Win11 `os-info.json` `cpus` 相关字段与 QEMU 参数含 `'-m','4096'`、`'-smp','2'`（把完整 QEMU `args` 数组 JSON 存 `verification/local-win11/qemu-args.json`），且 `disk.qcow2`/`tpm` 使用的是 overlay/副本证明（`qemu-img info` overlay backing 记录入证据）。
6. **人工视觉逐张查看与对照图**：
   - 主代理用 `ReadMediaFile` **逐张打开查看**以下原始 PNG（分批并行 Read 调用，每张都看）：
     - 每个通过托管 VM 的 `vm-first.png` 与 `vm-reopen.png`（首轮通过的看 `r1`，补验通过的也看其对应轮次 PNG 并标明轮次；首轮失败未出完整截图的查看已有诊断截图/报告）；
     - 本地 Linux（若执行）的 `vm-first.png`、`vm-reopen.png`；
     - 本地 Win11（若执行到截图阶段）的 `run-dialog-before-enter.png`、读回的 `vm-first.png` 与 `vm-reopen.png`（若未执行到桌面则查看 `autologon-unavailable-screen.png` 锁屏证据图）。
   - 每张记录核对结论：是否真实显示玄印写作工作台/中文主题引导对话框、`vm-first` 中被勾选的 radio 是否与报告所选目标主题（`宣纸` ↔ `paper`、`玄墨` ↔ `ink`）一致、`vm-reopen` 是否保持同一主题且界面正常无崩溃错误页。把逐张人工查看记录表（文件路径 + SHA-256 前 12 位 + 观察描述 + 结论）写入 `05-verification.md`。
   - 用 `sharp` 生成一张 `release/0.2.0/verification/comparison.png` 拼贴图（每行一个来宾环境，左列 `vm-first` 缩略图、右列 `vm-reopen` 缩略图，统一缩放到宽 480px，左侧加白底英文短标签 SVG——只用 ASCII 标签如 `macOS15 arm64 first`、`Win2022 x64 reopen` 避免缺中文字体，合成后 `sharp` 元数据检查 PNG 尺寸正确并自己 `ReadMediaFile` 看一遍确认拼贴清晰）。

### 7.4 Apple 公证记录核对与 `apple.json`

- 本机执行 `xcrun notarytool history --output-format json --keychain-profile shakeink-notary`（`spawnSync` 数组调用，timeout 120s；Node 24 环境无需额外地认证 env），原始 stdout 保存为 `release/0.2.0/verification/notary-history.json`（同时存 `E`；先 `JSON.parse` 确认是含 `history` 数组的合法 JSON 再落盘）。`notarytool history` 输出字段为提交记录元数据（id/name/createdDate/status 等），不含密码/私钥——落盘前用脚本扫描字符串值确认不包含任何本地路径密码或 `Bearer` token 字符串。
- 用两个本机打包时间窗口（记录自 `package-desktop.mjs` 开始到 `verify-macos-release.mjs` 完成时刻的 UTC 起止时间，arm64 与 x64 串行因此两窗口不重叠）关联提交记录：
  - arm64 窗口内 `status === 'Accepted'` 且名称属于本轮 app 提交（记录实际 `name`，通常为 builder 上传 zip 名如 `玄印写作.zip`）与 DMG 提交 `name === 'ShakeInk-0.2.0-mac-arm64.dmg'`；
  - x64 窗口内同理 `name === 'ShakeInk-0.2.0-mac-x64.dmg'` 与同窗口 app 提交。
  - 硬断言：arm64 窗口内至少 1 条 app `Accepted` 与恰好 1 条本轮 DMG 名 `Accepted`（若同窗口重跑过 DMG 提交导致同窗口多条同名 DMG 记录，全部列出并标注与 `finalizeMacRelease` 完成时间最接近且被 `stapler staple` 的最终那条，其余保留说明，不隐藏）；x64 窗口同理。
  - 写 `release/0.2.0/verification/apple.json`：`{teamId: '738DY63GV2', identity: 'Developer ID Application: James Gong (738DY63GV2)', windows: {arm64: {start, end}, x64: {start, end}}, entries: [{id, name, createdDate, status, windowArch, kind: 'app'|'dmg'}], note: '绑定依据为 Apple 提交 ID + 串行构建时间窗口 + stapler validate/spctl/codesign 对最终 DMG 与内层 app 票据的验证；notarytool history 本身不返回 SHA-256 字段，最终文件哈希以 release.json 与本地/来宾 sha256 实测为准'}`。报告表格按 `05-verification.md` 列出 `name`、提交时间（UTC 与北京时间）、`status`、对应架构与证据链接。

## 8. 收尾清理与仓库/远端状态保护

1. 清理前置条件（全部满足才开始删）：
   - 所有计划执行的验证轮次（含补验）已完成并写入 `05-verification.md` 与 `06-summary.md`；`release/0.2.0/` 下 4 个安装包、`SHA256SUMS.txt`、`apple/` 两目录、`verification/` 全部文件已落盘；运行一次完整性脚本：`shasum -a 256 -c SHA256SUMS.txt`（在 `release/0.2.0`）通过、`apple/` 两目录各 4 文件且 `verifyReleaseDirectory` 复验通过、`verification/` 与 `E` 中的关键 JSON 可解析且计数与报告文本一致。
   - 核对 `05-verification.md` 与 `06-summary.md` 中所有相对链接（Markdown `](...)` 指向本地文件的路径）逐一解析真实存在（脚本扫描链接并过滤 `http(s)://` 外链后逐个 `lstat` 检查存在性，外链也用未认证方式抽查 4 个 GitHub Actions run 链接为 200 或记录链接格式合法）。
2. 远端临时分支删除（只删本批自建的 `pf`/`out` 大分片分支，SSH 操作，不碰其他分支）：
   - 先 `git ls-remote git@github.com:mySingleLive/shakeink-desktop.git 'refs/heads/release-020-*'` 列出远端匹配分支。
   - 删除候选严格限定为以下精确全名（脚本写死数组，**精确相等比较**，不用前缀模糊匹配其他批次）：
     `release-020-out-20261225a-win-x64`、`release-020-out-20261225a-linux-x64`、`release-020-pf-20261225a`（外加仅当本次过程中确实因失败重出过 `20261225b` 等新批次时，在总结列明后也只删对应精确列出的本批 `pf`/`out` 名——默认本批一次成功时就是上述 3 个精确名字）。
   - 对这 3 个精确名字先逐个确认其已在 `E`/`release` 落盘对应产物（`pf` 仅测试文件），然后执行一次 SSH 删除：`git push git@github.com:mySingleLive/shakeink-desktop.git --delete release-020-out-20261225a-win-x64 release-020-out-20261225a-linux-x64 release-020-pf-20261225a`（只针对已确认存在的名字组装参数，不存在的跳过）。删后 `git ls-remote` 复核这 3 个名字已无远端 ref。
   - **保留**：小体积证据分支 `release-020-evidence-20261225a-*`（各几 MB，供远端复查）与公开构建验收分支 `build/0.2.0-vm`（停在最终 `Cv` 或最后一个 `Cr` tip；分支上三份 workflow 均有提交消息标记 `if` 守卫，后续无标记 push 不会执行任何业务 job）。在总结中给出保留分支的 URL 与 tip commit SHA。
3. 主仓本地进程与挂载清理确认：
   - `ps -ax -o pid,comm,args` 检查无 `qemu-system` 与 `swtpm` 进程残留；确认无任何 QEMU/测试进程 cwd 位于 `W` 内；`hdiutil info -plist` 确认没有任何 `image-path` 指向 `W` 或 `release/0.2.0` 的已挂载镜像（若有先普通 `hdiutil detach`）。
4. 删除本地外部临时根目录 `W`：
   - 先确认 `E` 与 `release/0.2.0/` 已收齐所有需要留存的文件（核对清单：`E/full-regression/` 全部 TAP/日志、`E/tdd/`、`E/cleanup/`、`E/build-info/`、各证据 `raw-branches` 目录均在且非空；`W` 内 `reg-*`/`mac-*` 树本身无需保留，它们只是可重建隔离树）。
   - 计算 `fs.realpathSync('/tmp/shakeink-slim-release-20261225')` 断言为 `/private/tmp/shakeink-slim-release-20261225`（或等于 `/tmp/shakeink-slim-release-20261225` 的 realpath，且其父目录 realpath 为 `/private/tmp`），目录 basename 精确为 `'shakeink-slim-release-20261225'` 后，才递归删除该精确路径（`fs.rmSync(W_real, {recursive: true, force: true})`）。**绝不**对 `W` 以外路径做任何递归删除。删后确认路径不存在并记录 `df -h` 释放后的磁盘空间。
5. 主仓与远端边界终检（全部脚本断言并打印结果）：
   - `git rev-parse master` 与 `git rev-parse HEAD` 仍为 `9a3ffe05c915190204f893b2a4a7206a97df4eac`；`git diff --cached` 字节 SHA-256 与阶段 0 清理后基线一致（主仓 index 未被动过）；`git ls-remote git@github.com:mySingleLive/shakeink-desktop.git refs/heads/master` 远端 master 值等于本批开始前 `ls-remote` 记录的 `origin/master` 值（未向 master 推送）；`git ls-remote --tags git@github.com:mySingleLive/shakeink-desktop.git` 的标签 SHA 集合与阶段 0 前记录的标签集合完全一致（未推/删任何 tag）；未认证 API `GET /repos/mySingleLive/shakeink-desktop/releases?per_page=10` 的 release `tag_name`/`id` 集合与阶段 0 前快照完全一致（未创建或删除 GitHub Release）。
   - `git status --short` 与「阶段 0 清理后基线」做集合差集：新增/变化的条目集合**精确等于**本批预期清单——`M electron-builder.config.cjs`、`M tests/unit/packaging-config.test.ts`、新增 `?? scripts/release-guest-accept.mjs`、`?? scripts/verify-packaged-pdf-synthetic.mjs`、`?? tests/unit/release-guest-accept.test.ts`、`?? tests/unit/packaged-pdf-synthetic.test.ts`，以及未跟踪的 `?? docs/releases/0.2.0/slim-release-20261225/`（`tests/unit/package-slimming.test.ts` 本就在阶段 0 基线里已是 `??` 未跟踪状态，追加 `SLIM-U05b` 后仍是同一个 `??` 条目，`scripts/packaging-slimming.mjs` 同理——因此这两条不会出现在差集中，但要单独说明它们的 `??` 状态不变）。若差集出现任何其他条目则排查到清楚并在总结披露，绝不留未解释的主仓改动。
   - 对本批主交付与报告 `.md` 文档（独立审核原文文件 `*-review*.md` 按原样保留原则排除在文字清洗之外）做占位符扫描：断言不匹配正则 `/<<[A-Z_]{2,}>>/`、`/TODO\s*待填/`、`/\bTBD\b/`；数字统计来自原始 TAP/JSON 解析，不手填未核实数字。

## 9. 验收门禁汇总（与 `03-tests.md` 用例 ID 一一对应）

- **门禁 A（流程与独立审核）**：调研、计划（第 3 轮复审通过）、测试用例（独立审核全部处置通过）、TDD RED/GREEN 证据、独立代码审核（问题全部修复并重测 GREEN）记录齐全；所有顺序在源码/脚本冻结前未发生实施抢跑。
- **门禁 B（瘦身、Apple 签名公证与包级功能）**：
  - 打包目录先清理完成（`release/` 先清空、`dist`/`.next`/`out` 清除、`worktree-head` 无数据损失移除、Linux qcow2 后端指针修复且 `qemu-img check` 通过，主仓用户源码与 `.tools` 资产零损失）。
  - Mac arm64 与 x64 的 `.app` 与 `.dmg` 均通过 `Developer ID Application: James Gong (738DY63GV2)` 签名（hardened runtime、entitlements 合规）、Apple 公证 `Accepted`、`stapler validate`、`spctl` Gatekeeper、`codesign --strict/-deep` 与 `lipo` 架构检查；`verifyReleaseDirectory` 在产出树及 `release/0.2.0/apple/<arch>/` 均通过；`release/0.2.0/SHA256SUMS.txt` 四项 OK。
  - 体积硬门禁：四个安装包字节数严格小于上一批基线（`241848900`/`251122675`/`206371333`/`260120332`）；Mac `.app` `logicalBytes` 用同一 `measure-package-size.mjs` 对比 `5f029f9` 基线 `.app` 减少 `>= 115343360` 字节（110 MiB）且比例 `>= 15%`；Win/Linux `prunedFiles` 字节总和 `>= 73400320`（70 MiB）；语言包精确为 `['en.lproj','zh_CN.lproj']`（mac）与 `['en-US.pak','zh-CN.pak']`（Win/Linux）；终态 fresh `verifyRuntimeDependencies` 的 `removed` 为 `[]`；Linux 另满足 `libc.applied === true`、`topSkipped` 非重叠 `skipped` 字节总和 `>= 41943040`（40 MiB）、`@img`/`@napi-rs` 目录无 `musl` 目录名、最终 `.AppImage` squashfs `compression === 4`（xz）且 `blockSize === 1048576`（本机对最终重组 AppImage 字节独立复核 `evaluateAppImageXzHeader` 通过）。
- **门禁 C（四包齐备后，在虚拟机上的实际目标平台 OS 打开程序包）**：
  - 四个托管目标 VM 全部满足（以下每行平台身份必须按实测记录标注）：
    - `macos-15`：macOS arm64 VM（Apple 芯片，`hw.optional.arm64=1`、`proc_translated=0`），DMG 只读挂载复制后启动；
    - `macos-15-intel`：macOS x86_64 VM（`GenuineIntel`、非翻译），DMG 只读挂载复制后启动；
    - `windows-2022`：Windows Server 2022 x64 托管 VM（原生 x64；**非 Windows 10/11 客户端**，报告显著写明），NSIS `/S` 全新目录安装退出码 0 后启动安装的 `玄印写作.exe`；
    - `ubuntu-22.04`：Ubuntu 22.04 LTS x86_64 托管 VM（FUSE 直接运行 AppImage，Xvfb + Openbox 窗口管理器），保留 Chromium 沙箱。
  - 每个记为通过的目标必须同时满足：对应 run/job 在 GitHub REST `conclusion === 'success'`、证据分支通过不可变作者与 `evidence-sha256.json` 哈希复核、`guest-accept.json` 独立复核通过；`guest-accept.json` 内含全部通过项：普通无参启动窗口真实可见并正常关窗退出码 0、主题切换与重开持久化（含 `app.url`/`shakeink://app/`、沙箱真、`--no-sandbox` 无、0 Node TCP 监听、`models=0`、`/api/novels` Prisma/PGlite 查询成功、0 http/0 weberror/0 crash、退出码 0）、`--lang=ja` 语言回退正常启动退出 0。
  - 时间顺序证据（GitHub 服务端时间戳）：producer 两个 package job `completed_at` ≤ `gate` `started_at`，`gate` `completed_at` ≤ 各通过 `verify` job `started_at`；Phase B run `created_at` 严格晚于本地 `ready.json.readyAt`（本地四包已齐备）。本地 VM 的 QEMU 启动时间也晚于 `ready.json.readyAt`。
  - 本地最小资源 VM 补充项单独记录 `status`（`passed`/`failed`/`not-executed`）：本地 Ubuntu 22.04 x86_64（2C/2560MiB）与本地 Win11 Pro ARM64（2C/4096MiB，x64 模拟运行）。本地补充项失败或未执行不篡改其状态、不混入通过计数；若本地 Win11 未通过，总结首页与 `acceptance.json` 显著写明 `Windows 11 桌面版 OS 未完成实测/未通过` 及原因（同时写清 `windows-2022` 为 Server 2022 非 Win10/11）。门禁 C 的「四目标托管 VM」子结论与本地补充项状态在 `acceptance.json` 中分别设字段，不混为一个含糊布尔。
- **门禁 D（启动内存足够小 + 裁剪不伤功能）**：
  - 所有实际运行 `release-guest-accept.mjs` 的来宾满足统一冻结预算：`newSamples`（默认 5 次）工作集总和的中位数 `<= 983040` KiB（960 MiB）、最大值 `<= 1146880` KiB（1120 MiB）；有基线的环境（两台 Mac 托管 VM、本地 Linux、满足前提时的本地 Win11）满足 `!(pairedMedianDiffKiB > baseMedian*0.02 && pairedMedianDiffKiB > 16384)`；无基线环境显式 `baselineCompared: false` 并在表内标明。原始样本、IQR 与 OS 辅助内存指标全量披露；任一通过验收的 VM `gate.passed` 必须为 `true`，超预算不得放宽阈值。
  - 所有运行 `release-guest-accept.mjs` 的来宾 sharp 懒加载与图片处理断言全过（启动 `sharedObjects` 系统模块正对照成立、sharp/libvips 命中 0、sharp 缓存 0；`chooseAvatar` 处理 40×60 PNG 返回正确草稿后 sharp 原生绑定/libvips 命中 >0 且缓存 >0）；本机最终 arm64 与 x64 `.app` 四路径图片验证全部通过且验证后签名仍有效。
  - PDF 功能：Win/Linux 构建机 staging `appRoot` 与 Mac 双架构最终 DMG 解出 app 的合成 PDF worker 探针全过（inspect 2 页、渲染 2 页墨迹 `> 1000`、缺失与损坏 `cmap` 负例 `resource-missing` 拒绝、恢复渲染成功）；本机最终 arm64 与 x64 app 副本真实 178 页 PDF 完整探针（`passed:true`、178 页、269 字、3 页渲染、3 组负例、201+ 资源）全过且私有 PDF 与渲染 PNG 临时文件已删净、只留哈希计数 `result.json`；官方 NI-PDF15 harness 与 `novel-import-pdf-package.test.ts` 通过；包内 PGlite `SELECT 42` 与 Prisma 编译器探针通过。
- **门禁 E（全量回归据实与新增用例全绿）**：
  - 本批新增/修改定向测试（SLIM 全套、`SLIM-U05b`、`SLIM-U14`、两组新测试文件与 `packaging-config.test.ts`）在 `W/reg-new` 100% 通过（0 fail、0 cancelled）。
  - `typecheck:foundation` 与 `typecheck` 在 `W/reg-new` 与 `W/reg-base` 均真实执行，按诊断签名键对比 `newOnly` 为空，本批新增文件路径零类型错误。
  - 核心单元+集成、浏览器、Electron 全量均真实执行（执行方式与进程隔离口径如实写明），首轮计数与复跑分开；`newOnly` 失败集合为空（所有新失败已修复并重新冻结/构建/重验，或经完整对照证明属基线既有/D 类测试改动）；`acceptance.json` 同时给出 `packageAcceptancePassed` 与 `fullRegressionGreen` 两个布尔值。若 `fullRegressionGreen === false`（存在基线同源或 D 类既有失败），总结首页明确写出「全量回归未全绿，AGENTS.md 字面『全部通过』条件未满足」，列出原始失败数与名单，并据此区分包级/VM 验收通过与全仓公开发布放行建议；**绝不**把任何未通过、取消或未执行项标为通过，绝不伪造历史样本或手工附造 `package-origin.json`。

## 10. 主要风险与应对（定稿）

| 风险 | 应对（均不降低断言标准、不伪造证据） |
|---|---|
| `GITHUB_TOKEN` 无 `contents: write` | `preflight` job 先行（约 1 分钟）实测 immutable orphan 分支 push 并 `ls-remote` 核对；失败则 `package-*` 因 `needs` 跳过，本地节流轮询很快看到，停止后续流程并如实说明需用户恢复 `gh auth login` 或网页登录（不索要密码/私钥），不伪造验收 |
| 公开仓库未认证 API 60 次/小时配额耗尽 | 本地节流器单飞队列（间隔 ≥20s）+ 滑动窗口非 304 请求 ≤50/小时硬上限 + ETag `If-None-Match`（304 零消耗）持久化预算状态；远端证据分支发现用 SSH `git ls-remote`（不占 REST 配额）；Actions runner 内查 API 用 `GH_TOKEN` 认证请求（不用 runner 共享 IP 未认证配额） |
| `macos-15`/`macos-15-intel` 托管容量排队 | 首轮 `r1` 原样记录；若某 job 排队超过 20 分钟仍 `runner_id` 为空，记录「托管容量未分配」，可通过 `retry`（`Cr` 只改 `retry-input.json`）按白名单为 `mac-arm64` 指定 `macos-27`（`mac-x64` 仅在 Intel label `macos-15-intel`/`macos-13` 内切换）补验同哈希包；`r1` 与 `r2` 证据分支与 run 分开保留，报告并列，不把排队/取消算通过，也不把 `r2` 混入首轮通过数 |
| Windows 首次主题/启动偶发异常（上批在 Server 2025 出现 1 次） | 保留 `r1` 原始 `guest-accept.json` 失败阶段、日志与证据分支；需要时用 `retry` 对同一哈希包补验并在报告并列两次记录与差异 |
| AppImage `xz` 配置未生效或 FUSE 运行异常 | 静态硬门禁直接读 squashfs 超级块 `compression == 4`/`block_size == 1MiB`（配置层或运行层不符在出包阶段即拦截）；两台 Ubuntu 22.04 VM 均通过 FUSE 直接执行 AppImage 并断言 `APPIMAGE`/`APPDIR` 与 `sandbox === true`；若 FUSE 不兼容则回退 `appImage.compression`、递增批次号重出 Linux 包并重建 `ready.json` 与受影响验收，不混用旧就绪时间 |
| 本地 Win11 自动登录次数耗尽（锁屏/密码框）或 `send-key` 文本不准 | 主代理用 `ReadMediaFile` 分阶段查看 `screendump` 转出的 PNG：未亲眼确认已进入桌面与 Run 框命令逐字符正确前绝不发 `ret`；绝不向密码框敲键；超上限即记录 `not-executed`（锁屏）或 `failed`（命令核对失败）并附截图、关机清理 QEMU 与 `swtpm`，Windows 11 未实测在总结显著披露 |
| 本地 Win11 FAT 写回缓存/时序问题 | `v.cmd` 在 PowerShell 之后不写任何 FAT 文件；`probe.ps1` 的 `finally` 严格按 `probe-exit.txt` → `out-SHA256.json`（排除自身与 `_DONE`、断言无子目录）→ `_DONE` 顺序写最后哨兵；QEMU 进程完全退出后才用 `mcopy` 读回；读回文件集合减两个固定文件与清单键集合精确相等且逐文件 size/SHA-256 全等才认 `readbackComplete` |
| 本地 16 GiB 内存压力与 TCG 慢导致测量失真 | 本地两台 VM 严格串行、overlay 保护原盘、测完关机并确认 QEMU/`swtpm` 进程全退与句柄释放；本地 VM 运行期间不跑全量测试、不打包、不开另一台 QEMU；Mac arm64/x64 串行构建（先 arm64 含阶段 3.5 门禁全过后再 x64）且子 shell `umask 022`；TCG 只把 `--ready-timeout-ms` 调到 180000 放宽等待时间，不放宽任何断言或内存阈值 |
