# 05 验证记录（0.2.0 四平台瘦身发行包）

生成时间：2026-12-25T22:21:20.427Z / 2026-12-26 06:21:20；批次固定为 `20261225c`。

## 0. 双布尔结论与本地 VM 独立结论（首页先读）

| 指标 | 值 | 口径说明 |
| --- | --- | --- |
| `packageAcceptancePassed` | `false` | Gate B && Gate C (four hosted target VMs each accepted in r1 or a verified retry round on identical hashes, incl. job conclusion=success, evidence audit, Python crosscheck, and visual review) && Gate D |
| `packageAcceptancePassedR1Strict` | `false` | 首轮 r1 四个托管 VM 即全过时的严格布尔（补验通过不改写首轮 r1 计数） |
| `fullRegressionGreen` | `false` | Computed by stage2-regression.mjs exact REG-SUMMARY-FLAGS formula from real regression runs (never hand-assigned) |
| `releaseStage2HardGatesPassed`（`02-plan.md §4.3 D` 获批基线同源归因后） | `true` | 差集硬门禁：tsc `newOnly` 空、定向 0 fail/cancel/skip、命令目录通过、core/browser `newOnly` 空；Electron 首轮 `E-MU-02` 1 键经允许的一轮两侧同条件复核证明基线同源后归因清空（三轮日志全保留） |
| `releaseStage2HardGatesPassedRawFirstRoundSetDiff`（首轮机械差集原值） | `false` | 未做获批归因前的纯机械首轮 `F_new - F_base` 集合差判定原值（Electron `E-MU-02` 首轮 1 键使其为 `false`；`regression-summary.json` 文件从未修改） |
| 本地 Linux VM `status` | `failed` | local Linux gates not all passed: guestRunExitCode=1, guestStep=ordinary, guestFailure=ordinary launch marker timeout, offlineAudit=false, pythonCross=false, desktopLaunchPassed=false, optRestoredToBaseline=true |
| 本地 Win11 VM `status` | `failed` | acceptance checks failed: probe-exit.txt content is not 0: 1<br><br>'1' !== '0'<br> \| original assets changed: {"diskSizeUnchanged":true,"diskMtimeUnchanged":true,"varsSizeUnchanged":true,"varsMtimeUnchanged":true,"tpmLockAbsentInCopy":false} |

> **托管目标 VM 四平台验收未全部通过（`packageAcceptancePassed: false`，首轮严格布尔 `packageAcceptancePassedR1Strict: false`）**：门禁 A 流程与独立审核=`true`、门禁 B 瘦身/Apple Developer ID 签名公证装订/包级静态=`true`、门禁 D 已通过轮次内存预算与包级 PDF/L01/图片功能=`true`，但门禁 C（四个托管目标 OS VM 各自在 r1 或补验轮完整验收通过）= `false`。未通过目标、原始失败门禁与补验轮次见 §5 各表（首轮 r1 与补验 r2/r3 严格分列，绝不把未通过写成通过）。

> **本地最小资源 Linux VM 补充验证未通过**：本地 Ubuntu 22.04 x64 QEMU（2 vCPU / 2560 MiB TCG）`status = failed`（原因：local Linux gates not all passed: guestRunExitCode=1, guestStep=ordinary, guestFailure=ordinary launch marker timeout, offlineAudit=false, pythonCross=false, desktopLaunchPassed=false, optRestoredToBaseline=true）；该项独立记录，不混入 `packageAcceptancePassed`。

> **全量回归未全绿（`fullRegressionGreen: false`），AGENTS.md 字面「全部通过」条件未满足。** 下文 §3 列出各套件原始退出码、首轮失败/取消/skipped 计数、完整失败名单与差集归因（基线同源/D 类既有测试改动 vs 新增失败）。本报告绝不把基线同源失败或未通过项写成通过，也不把复跑折算进首轮通过数。

> **Windows 11 桌面版 OS 本地最小资源验证未通过/未完成实测**：本地 Win11 状态为 `failed`（原因：acceptance checks failed: probe-exit.txt content is not 0: 1 '1' !== '0' | original assets changed: {"diskSizeUnchanged":true,"diskMtimeUnchanged":true,"varsSizeUnchanged":true,"varsMtimeUnchanged":true,"tpmLockAbsentInCopy":false}）。Windows 原生 x64 目标验证另由 GitHub 托管 Windows Server 系列 VM（具体标签与轮次见 §5 及平台口径说明，非 Win10/11 客户端）承担。

平台与包装口径强制说明：
- GitHub hosted Windows x64 target runs on Windows Server OS VMs (server OS, not Windows 10/11 client desktop). Per-round hosted win-x64 job status: r1: job failure on windows-2022 (Microsoft Windows Server 2022 Datacenter); r2: job skipped (not executed); r3: job failure on windows-2025 (Microsoft Windows Server 2025 Datacenter).
- Local Win11 VM is Windows 11 Pro ARM64 desktop OS emulating x64 package (status reported separately in localVms["local-win11"]).
- Windows packages are unsigned Authenticode (forceCodeSigning: false; no Authenticode cert configured); macOS DMGs use Developer ID Application: James Gong (738DY63GV2).
- Non-zh/en Chromium UI strings fall back to English per package locale keep set.

关键文件：[ready.json](../../../../release/0.2.0/verification/ready.json)、[acceptance.json](../../../../release/0.2.0/verification/acceptance.json)、[SHA256SUMS.txt](../../../../release/0.2.0/SHA256SUMS.txt)。

## 1. 阶段 0 打包目录清理与镜像资产保护

清理 UTC 时间 `2026-12-25T01:59:10.465511+00:00`，脚本总判定 `passed: true`。

| 检查项 | 实测结果 |
| --- | --- |
| `release/` 顶层移除项 | `.staging`, `.DS_Store`, `.analysis`；清理后为空目录 `true` |
| 主仓构建目录移除 | `.next`, `dist`, `out` 已删除；`git ls-files release dist out .next` 为 0 |
| worktree 移除 | worktree 数 `7 → 6`（`worktree-head` 经 13 个修改测试与 helper 逐字节 `cmp` 一致、符号链接 `node_modules` 与 ignored 产物核对后正常 `git worktree remove` 移除；其余 `.claude/worktrees` 未动） |
| Linux qcow2 backing 指针修复 | rebase 前后文件字节 `2607939584 → 2607939584`、virtualSize `15032385536` 不变；backing 指向 `$HOME/Projects/shakeink-desktop/.tools/accept-local-020/media/jammy-server-cloudimg-amd64.img`（backing SHA-256 核对 `9d01286c…`）；两块 qcow2 `qemu-img check` 通过 |
| 主仓保护断言 | `HEAD`=`9a3ffe05c915190204f893b2a4a7206a97df4eac`、`masterUnchanged=true`、`statusShortUnchanged=true`、`diffSha256Unchanged=cbaef87f047564aa77bf1b8be55db68a2c6ade96926aa2daddabd56a4d7d7379`、`cachedSha256Unchanged=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| 可用磁盘变化 | 约 47/48 GiB → 55 GiB（脚本前后 `df` 记录见证据） |
| 证据文件 | [cleanup-summary.json](../../../evidence/release-slim-20261225/cleanup/cleanup-summary.json)、[post-cleanup-git-baseline.json](../../../evidence/release-slim-20261225/cleanup/post-cleanup-git-baseline.json) |

## 2. 阶段 1 TDD、瘦身与审核链证据

### 2.1 本批改动范围与 `S` 快照

- 最终交付冻结源码快照 `S2 = 641362301a1cbab8516f372f1c3436b17f45e95c`（树 `541382ded87dba4552056921b04e6123ac49271e`，父 `9a3ffe05c915190204f893b2a4a7206a97df4eac`；`S1 = af781a4079e5e7c15a2a479f0ee8d71852b8f47b` 为阶段 1 原冻结与本机全量回归快照）。主仓 `HEAD`/`master` 保持 `9a3ffe05c915190204f893b2a4a7206a97df4eac`，`git diff --cached` 哈希不变。
- `S2` 相对 `HEAD` 变更/新增路径共 46 个：A 类（703 sharp 按需加载产品代码）9 个，另有 S2 热修复产品文件 `desktop/main/novel-import-pdf-resources.ts` 1 个（故相对 `HEAD` 的 `desktop/src/prisma` 产品代码改动共 10 个路径，其余 9 个即 sharp 懒加载）；B 类打包脚本/配置 13 个；C 类测试/夹具 9 个；D 类既有未提交测试改动 14 个（含 13 个已跟踪测试与 1 个 helper，不进入 electron-builder 打包白名单）。`S1→S2` 精确只改 3 个路径：`desktop/main/novel-import-pdf-resources.ts`、`scripts/verify-packaged-pdf-synthetic.mjs`、`tests/unit/packaged-pdf-synthetic.test.ts`，`categories.D` 与 D 文件内容在 `S1` 与 `S2` 间逐字节相同。
- 非 `docs/` 未跟踪文件精确等于计划 16 项 `newFiles`；46 个变更/新增 blob 全部 ≤5 MiB 且 5 条密钥正则 0 命中；`package.json`/`package-lock.json`/`prisma`/`docs` 树与 `HEAD` 一致；>5 MiB 历史大 blob 集合与 `HEAD` 完全相等。
[04-implementation.md（变更清单/修复记录）](04-implementation.md)、[source-snapshot.json（S2）](../../../evidence/release-slim-20261225/source-snapshot.json)、[source-snapshot-s1.json](../../../evidence/release-slim-20261225/source-snapshot-s1.json)、[s2.patch（HEAD..S2）](../../../evidence/release-slim-20261225/source-snapshot/s2.patch)、[snapshot.patch（S1 原快照）](../../../evidence/release-slim-20261225/source-snapshot/snapshot.patch)、[S2 冻结硬断言记录](../../../evidence/release-slim-20261225/s2-hotfix/freeze-verification.json)。

### 2.2 RED / GREEN 与独立审核

| 阶段 | 命令/结果摘要 | 证据链接 |
| --- | --- | --- |
| RED（实现前） | TAP tests=64、pass=35、fail=29、cancelled=0、skipped=0；失败精确为 29 个新测试 ID（`SLIM-U05b-A/B/C`、`SLIM-U14`、`RGA-U01..20`、`PDFS-U01..05`），无 import/语法错误（`passedRed=true`） | [red-round1.tap](../../../evidence/release-slim-20261225/tdd/red-round1.tap) |
| GREEN（最终冻结代码） | TAP tests=64、pass=64、fail=0、cancelled=0、skipped=0（7 个测试文件合计） | [green-final-stage1.tap](../../../evidence/release-slim-20261225/tdd/green-final-stage1.tap) |
| 方案独立审核 | 第 1 轮不通过+处置 → 第 2 轮不通过+处置 → 第 3 轮**通过** | [02-plan-review-3.md](02-plan-review-3.md) |
| 测试用例独立审核 | 第 1 轮不通过+处置 → 第 2 轮**通过**（另有一处 RED 后 `median([5,1,3])` 期望 `2`→`3` 算术勘误） | [03-tests-review-2.md](03-tests-review-2.md) |
| 代码独立审核 | 第 1 轮不通过（3 阻断/2 严重/7 一般/4 建议）→ 全部修复+故障注入实证 → 第 2 轮复审**通过**；复审 3 条非阻断可选小改进冻结前采纳并复测 64/64 | [04-code-review.md](04-code-review.md) |
| S2 热修复 TDD（`PDFS-U06`） | 在隔离 APFS CoW 克隆树 `W/s2-tdd` 执行（未触碰 `W/reg-new` 与主仓 `node_modules`）：RED `tests=6 pass=5 fail=1`（唯一 `not ok` 为 `PDFS-U06`，业务断言失败非 import/语法错）→ GREEN `6/6`；关联单文件测试 `release-guest-accept` 20/20、`novel-import-pdf` 46/46、`novel-import-pdf-source-text` 11/11 全过 | [s2-hotfix-red.tap](../../../evidence/release-slim-20261225/tdd/s2-hotfix-red.tap)、[s2-hotfix-green.tap](../../../evidence/release-slim-20261225/tdd/s2-hotfix-green.tap)、[PDF 46 项 GREEN TAP](../../../evidence/release-slim-20261225/tdd/s2-hotfix-novel-import-pdf.tap) |
| S2 独立代码审核（第 3 轮补充审核） | 独立 `explore` 只读子代理审核 `S1→S2` diff，结论 **通过**（0 阻断、0 严重；3 条非阻断操作前提/测试维护/披露提醒已由主代理逐条处置记录），报告原文与处置追加于 `04-code-review.md` | [04-code-review.md（第 3 轮审核原文）](04-code-review.md) |
| 宿主工具自测 | PUSH-SELF-01..05 全过（含不可变拒绝与 trap 无泄漏）；REL-YML-01..07 全过；AUDIT-SELF-00..06 + EXTRA-AUDIT-01..04 共 11/11 通过；QmpClient 缓冲自测通过 | [push-helper-selftest.log](../../../evidence/release-slim-20261225/tdd/push-helper-selftest.log)、[audit-selftests-final.log](../../../evidence/release-slim-20261225/tdd/audit-selftests-final.log) |

**真实缺陷修复披露**：① `package-lock.json` 17 个 musl 包条目均无 `libc` 字段导致 703 规则漏裁 musl 变体，修复为 `muslPackageName` 名称回退判定（`libc` 非空数组优先），本批 `SLIM-U05b` 锁定；② macOS `swift -e` JIT 找不到 `_OBJC_CLASS_$_NSRunningApplication` 符号，改 `swiftc` 临时编译小工具关窗并实测退出码 0；③ 来宾脚本故障路径句柄清理/早退竞态/`stopMarkerPoll` 保活与 `isDirectRun` 符号链接比较修复（第 2 轮 code review 独立复验通过）。

## 3. 阶段 2 全量回归（`S1` 全量树 vs `HEAD` 基线）与 `S2` 增量核验

执行说明：Node v24.18.0 管道 stdout 默认 reporter 实测为 `spec`（无 `# tests`/`not ok` TAP 行），故所有按 TAP 解析的测试命令均在 `--test` 后显式插入 `--test-reporter=tap` 参数（不改变任何测试断言、超时或并发）。回归执行器每个测试文件独立子进程首轮只跑一次；浏览器使用同一执行器代码路径与 `SHAKEINK_TEST_CHROMIUM`（版本 `Google Chrome（--version 已核验）`）。
**`S1` 全量回归与 `S2` 交付源码的关系（如实披露）**：本地 §6 全量回归 A→B→C→D 全部在 `S1`（`af781a4079e5e7c15a2a479f0ee8d71852b8f47b`）`git archive` 树（`W/reg-new`、`W/reg-base` 及按需 `W/reg-base-tests`）上无干扰跑完，进程内存中冻结的 `S_SHA`/`D` 集不受后续快照文件更新影响；本节 3.1/3.2 与 `regression-summary.json` 的计数与 `fullRegressionGreen` 均为 **`S1` 树上的原始结果**。最终四安装包全部在 `S2`（`641362301a1cbab8516f372f1c3436b17f45e95c`）上重建并过包级门禁。`S1→S2` 仅改 3 个文件（1 个产品 PDF 资源 URL 分隔符修复、1 个 PDF 探针 Layer 1 原生路径检查、1 个新增 `PDFS-U06` 测试），D 文件集合零变化。全量回归期间本机未启动 QEMU、未跑 Mac 打包、未跑另一套全量回归；S2 热修复 TDD 仅在隔离 CoW 树 `W/s2-tdd` 串行跑过 4 个单文件测试（见 §2.2），未触碰 `W/reg-new` 与主仓 `node_modules`。
`S2` 增量核验（stage2 结束后在 fresh `W/reg-new-s2` 树上由 `verify-s2-delta.mjs` 执行，总判定 `passed=true`）：

| 核验项 | S2 实测结果 | 门禁 |
| --- | --- | --- |
| `W/reg-new-s2` 命令目录预检 | `verifyCommandCatalogs()` exitCode 通过（`catalogOk=true`） | 通过 |
| S2 两次 tsc 的 `newOnly`（对 `reg-base` 集合差并按 D 归因） | `typecheck:foundation` `newOnlyCount=0`（exit=2）；`typecheck` `newOnlyCount=0`（exit=2）；4 指定测试文件诊断出现 0：`fourFilesZero=true` | 通过（原始 tsc 非零退出码如实保留） |
| S2 与 S1 的 tsc 签名集双向差 / `newOnly` 归因一致性 | `s2MinusS1` foundation=0、main=0；`s1MinusS2` foundation=0、main=0；`tsAttrIdenticalToS1=true` | 通过 |
| S2 `REG-TARGETED-NEW` 7 文件（含新增 `PDFS-U06`） | `tests=65、pass=65、fail=0、cancelled=0、skipped=0`（S1 定向为 64 项，精确 +1 来自 `PDFS-U06`；`pdfS06Present=true`） | 通过 |
| S2 PDF 相关既有单测复验 | `novel-import-pdf.test.ts` pass=46/46；`novel-import-pdf-source-text.test.ts` pass=11/11 | 通过 |
| S2 PDF worker bundle 重建哈希变化 | `S1` worker sha256 `52645a7d85a982d1…` → `S2` `4fb12a594df04c7b…`（`changed=true`） | 通过 |
S2 增量核验证据：[s2-delta-verification.json](../../../evidence/release-slim-20261225/full-regression/s2-delta-verification.json)、[s2-targeted.stdout.tap](../../../evidence/release-slim-20261225/full-regression/s2-targeted.stdout.tap)。

### 3.1 命令目录、类型检查与定向必过套件

| 项 | 实测结果 | 硬门禁判定 |
| --- | --- | --- |
| `REG-CMD-CATALOG` 两树 `verifyCommandCatalogs()` | reg-new 退出码、reg-base 退出码见 JSON（catalogOk=true） | 通过 |
| `typecheck:foundation -- --pretty false` | reg-new 退出码 2（诊断签名数 1）、reg-base 退出码 0（基线签名数 0）；候选差集 1，归 `preexisting-D-test-change` 1 条，剩 `newOnlyTsFoundation`=0` | 通过（`newOnly` 为空） |
| `typecheck -- --pretty false` | reg-new 退出码 2（诊断签名数 1）、reg-base 退出码 2（基线签名数 1）；候选差集 1，归 D 类 1 条，剩 `newOnlyTsMain`=0 | 通过（`newOnly` 为空） |
| 本批 4 指定测试文件自身类型诊断 | 两次 `reg-new` tsc 诊断文件集合中出现数为 0：`true` | 通过 |
| `REG-TARGETED-NEW` 7 文件 | TAP tests=64、pass=64、fail=0、cancelled=0、skipped=0（退出码 0，耗时 6.5s） | 通过 |

tsc 差集归因明细（签名 `relPath|TScode|message`，不含行列号；D 类签名必须精确出现在 `W/reg-base-tests` 同命令集合才改归 `preexisting-D-test-change`）：

**`foundation` 归 D 类项：**
- `tests/unit/root-maintenance-main-review.test.ts:188` TS2304: Cannot find name 'CloseOwner'.（签名键 `tests/unit/root-maintenance-main-review.test.ts|TS2304|Cannot find name 'CloseOwner'.`）

**`foundation` 剩余 `newOnly` 项：**
（空列表）
**`main` 归 D 类项：**
- `tests/unit/root-maintenance-main-review.test.ts:188` TS2304: Cannot find name 'CloseOwner'.（签名键 `tests/unit/root-maintenance-main-review.test.ts|TS2304|Cannot find name 'CloseOwner'.`）

**`main` 剩余 `newOnly` 项：**
（空列表）
[ts-report.json](../../../evidence/release-slim-20261225/full-regression/ts-report.json)。

### 3.2 核心（unit+integration）、浏览器、Electron 全量首轮计数与差集归因

| 套件 | reg-new 首轮原始计数（首轮一次执行） | reg-base 基线对照计数 | 异常/不完整文件数 | 候选集合差 C | 归 preexisting-D 键数 | 剩余 newOnly 键数 | `newOnly` 门禁 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `REG-CORE`（逐文件子进程，`--test-concurrency=3`） | tests=7111、pass=7109、fail=2、cancelled=0、skipped=0；文件数 647 | tests=7051、pass=7041、fail=10、cancelled=0、skipped=0；文件数 641 | 0 / 基线 0 | 1 | 1 | 0 | `newOnlyCore=[]` 通过 |
| `REG-BROWSER`（同一执行器，`--test-concurrency=4`） | tests=2300、pass=2233、fail=67、cancelled=0、skipped=0；文件数 144 | 首轮失败文件定向对照：文件数 8，tests=117、pass=50、fail=67、cancelled=0、skipped=0 | 0 | 0 | 0 | 0 | `newOnlyBrowser=[]` 通过 |
| `REG-ELECTRON`（`test:electron` 同参数 + TAP reporter） | 命令退出码 1，hasCompleteSummary=true；tests=13、pass=10、fail=1、cancelled=2、skipped=0 | 对首轮失败涉及文件/全集对照（文件数 7）：见 base summary JSON | 无法归属文件的 __unattributed__ 记录数 0 | 1 | 0 | 1 | 存在 newOnly |

核心文件集合差断言：`baseFilesInCore - newFilesInCore` 为 `[]`，`newFilesInCore - baseFilesInCore` 精确为 6 个未跟踪/新增测试文件（[core-files.json](../../../evidence/release-slim-20261225/full-regression/core-files.json)）。

**`REG-CORE` 归因结果：** `newOnly` 0 条、`preexisting-D-test-change` 1 条（候选差集 1 条）。
- 归 `preexisting-D` 的键（全部列出）：
  - `tests/unit/root-maintenance-main-review.test.ts`（1 个失败键）: `M71-12: only the current failed, unready main document can close without a renderer receipt`
- 剩余 `newOnly` 键（全部列出）：
  - （无）
**`REG-BROWSER` 归因结果：** `newOnly` 0 条、`preexisting-D-test-change` 0 条（候选差集 0 条）。
- 归 `preexisting-D` 的键（全部列出）：
  - （无）
- 剩余 `newOnly` 键（全部列出）：
  - （无）
**`REG-ELECTRON` 归因结果：** `newOnly` 1 条、`preexisting-D-test-change` 0 条（候选差集 1 条）。
- 归 `preexisting-D` 的键（全部列出）：
  - （无）
- 剩余 `newOnly` 键（全部列出）：
  - `tests/electron/menu-unification.test.ts`（1 个失败键）: `E-MU-02 真实 Electron · 玄墨主题：同一菜单使用玄墨令牌`
`reg-new` 核心首轮出现失败/取消/异常的文件（原始事实，不因基线归因而隐藏）：共 2 个文件。
  - `tests/unit/renderer-prompts.test.ts`（1 个失败键）: `RPM-12: native message boxes remain only where no window can show a React prompt`
  - `tests/unit/root-maintenance-main-review.test.ts`（1 个失败键）: `M71-12: only the current failed, unready main document can close without a renderer receipt`
`reg-new` 浏览器首轮出现失败/取消/异常的文件：共 8 个文件。
  - `tests/browser/ai-markdown-rich-chat.test.ts`（7 个失败键）: `TC-C-01: 历史普通分支消息：顶层 mermaid 渲染为卡片；html 块仍按 Markdown 渲染；图表块不走 linkifyHtml`、`TC-C-02: 可控 SSE 流式（ordered 分支）：未闭合 mermaid 只显示源码且无错误，定稿后绘制 SVG`、`TC-C-03: 加载态 ordered（parts）消息：settled 直接出图`、`TC-C-04: 流式光标只作用于最后一块（图表），卡片不被光标破坏`、`TC-C-05: 复制与选区：卡片带 data-text-preview；「复制回复」复制原始 Markdown（含围栏）`、`TC-C-06: 按钮重叠：首块为图表时「复制回复」与「查看源码」都可见且各自可点`、`TC-C-07: 两个 AssistantMarkdown 调用点都传 streaming（源码守卫）`
  - `tests/browser/chat-message-tone-panels.test.ts`（7 个失败键）: `B-09 候选操作面板 ⚠ 提示行为警告黄，状态徽标仍为红色`、`B-12 内容面板 ⚠ 提示行为警告黄且整块底色为警告色`、`B-13a 候选操作面板读取失败提示为淡灰`、`B-13b 候选操作面板选项下方的错误说明为淡灰`、`B-13c 候选操作面板操作失败提示为淡灰`、`B-13d 换一批字数范围错误为淡灰`、`B-13e 任务导航面板错误提示为淡灰`
  - `tests/browser/chat-message-tone.test.ts`（11 个失败键）: `B-01/B-02 技术失败行不渲染 JSON，摘要与 ✕ 为淡灰（玄墨）`、`B-03 业务失败文案保留且为淡灰（玄墨）`、`B-04 成功行 ✓ 仍为 success 色（玄墨）`、`B-05 展开区不渲染原文并给出隐藏说明`、`B-06 宣纸主题下失败行为淡灰`、`B-07 回合失败卡：标题「生成未完成」、正文为分类文案、无 JSON、中性配色`、`B-08a/B-08b 用户停止类：中文文案原样、技术原文被净化`、`B-10 内部失败仍折叠为一行中性摘要`、`B-11 子代理中断行为淡灰`、`B-14 原始字符串入参与技术原文字段的净化路径`、`R-03 复制出口仍提供原始数据（工具行与失败卡）`
  - `tests/browser/planning-worldline-regression.test.ts`（1 个失败键）: `E-WU90 narrow panel: at the 470px content width beside chat, table cards keep a usable width; the tree overlays`
  - `tests/browser/root-relocation-routing.test.ts`（1 个失败键）: `RH33-01 actual Home gives restricted relocation priority and never mounts workbench/maintenance leaves`
  - `tests/browser/sidebar-navigation.test.ts`（1 个失败键）: `SN-01/03/05/08/16 real navigation has compact creation, brand and single-row entries`
  - `tests/browser/sidebar-surfaces.test.ts`（1 个失败键）: `SS-06 real business Dialog stays above a still-existing hover card`
  - `tests/browser/user-message-actions.test.ts`（38 个失败键）: `WD-B01 宣纸主题气泡保持 --chat-surface 与细边`、`WD-B01/B02 操作行默认隐藏、悬停与聚焦显示、贴右对齐且不撑宽气泡（玄墨气泡样式）`、`WD-B03/B06 按钮顺序、编辑仅最后一条用户消息、旧复制钮移除、助手复制钮保留`、`WD-B04 时间显示：当天 HH:mm、昨天、跨天日期与完整本地时间 title`、`WD-B05 复制反馈：对勾不变绿、1.2s 恢复且反馈期间整行保持可见`、`WD-B05/B24 共享复制钮成功态保持绿色（助手回复与错误详情），用户操作行保持原图标颜色`、`WD-B07 撤回成功：移除该消息及其后消息、空草稿直接回填/非空按 D6 追加、光标置末尾`、`WD-B08 撤回反馈与 D1 提示：N 取响应 removed，写副作用文案二选一`、`WD-B09 忙状态禁用（7 项参数化）：disabled/aria-disabled/说明性 aria-label 且不发送撤回请求`、`WD-B10 进入编辑态：类名/回填/光标末尾/等宽对齐/操作行隐藏/高度增长`、`WD-B11 取消编辑：恢复气泡原文本与样式，不产生任何请求`、`WD-B12 编辑内容为空时发送按钮禁用且点击不撤回`、`WD-B13 编辑发送成功后记住新输入：按上一条取回编辑后的文本`、`WD-B13 编辑态快捷键：Shift+Enter 换行不发送、Enter 发送且主输入框文本不变`、`WD-B13 编辑态让出 ai.clear / ai.historyPrev / ai.historyNext：不操作主输入框`、`WD-B14 编辑发送顺序与载荷：先 withdraw(mode edit) 后 /api/chat，全程无 interaction`、`WD-B15 编辑发送未受理矩阵·send 返回 false（/api/chat 4xx）`、`WD-B15 编辑发送未受理矩阵·早退（recoveryStatus=restoring）`、`WD-B15 编辑发送未受理矩阵·早退（模型不可用）`、`WD-B15 编辑发送未受理矩阵·网络异常`、`WD-B15/P1-1 sendText 忙时编辑发送仍统一回填输入框且不误报`、`WD-B16 编辑态右键菜单：阻止默认、9 项分 3 组`、`WD-B17 在途锁：withdraw 挂起期间切换会话被延后，结束后加载会话 B`、`WD-B17/P0-1 编辑发送进行中切换会话与新建会话：请求结束后处理延后导航`、`WD-B18 失败路径：409/500 保持列表、编辑态与草稿，toast 显示服务端错误且不发 /api/chat`、`WD-B19 暂存批次（D5/D12）：撤回回填与编辑发送只处理用户输入文字且不恢复批次`、`WD-B20 编辑态右键引用到对话：追加主草稿末尾，编辑气泡与编辑态保持，不发起撤回`、`WD-B21 编辑态其后回复保持（D13）：进入编辑不隐藏其后回复，发送后才撤回并移除`、`WD-B22 编辑态生命周期：切换会话 / 重载当前会话 / 撤回其他消息均退出且不泄漏编辑文本`、`WD-B23 编辑发送门控：无 live model 与超过长度上限均禁用发送且不撤回`、`WD-B24 复制内容：优先走桌面桥写入 displayContent 原文，无桥时回退浏览器剪贴板；助手复制钮保留`、`WD-B24/B05 复制失败反馈：桌面桥与浏览器剪贴板均失败时提示错误 toast 且图标不切对勾`、`WD-B25 输入历史移除：撤回 U2 后按上一条取回 U1 而非被撤回文本`、`WD-B26 未受理的乐观消息不显示撤回/编辑按钮，受理后出现`、`WD-B27 在途期间按钮禁用且不产生第二个 withdraw POST`、`WD-B28 等待期间补输：不覆盖当前草稿，按 D6 追加编辑文本并 toast`、`WD-B29 撤回后前端界面状态复位：选卡清除、SOP 计划重新请求、进度面板更新与主输入框回填`、`WD-B30 编辑态 Esc 顺序：先关闭提及弹窗，再次 Esc 才取消编辑，全程无请求`
浏览器未失败文件未在 `reg-base` 重跑（首轮失败定向对照规则），其 `F_base` 贡献为空集，已在表注标明；`__FILE_PROCESS_FAILURE__` 键另做 `catNew === catBase` 异常类别一致性复核。
证据链接：[new-core-summary.json](../../../evidence/release-slim-20261225/full-regression/new-core-summary.json)、[base-core-summary.json](../../../evidence/release-slim-20261225/full-regression/base-core-summary.json)、[new-browser-summary.json](../../../evidence/release-slim-20261225/full-regression/new-browser-summary.json)、[base-browser-targeted-summary.json](../../../evidence/release-slim-20261225/full-regression/base-browser-targeted-summary.json)、[new-electron-summary.json](../../../evidence/release-slim-20261225/full-regression/new-electron-summary.json)、[base-electron-targeted-summary.json](../../../evidence/release-slim-20261225/full-regression/base-electron-targeted-summary.json)、[reg-core-attribution.json](../../../evidence/release-slim-20261225/full-regression/reg-core-attribution.json)、[reg-browser-attribution.json](../../../evidence/release-slim-20261225/full-regression/reg-browser-attribution.json)、[reg-electron-attribution.json](../../../evidence/release-slim-20261225/full-regression/reg-electron-attribution.json)。

### 3.3 Electron 首轮 `newOnlyElectron` 键的三轮对照与获批基线同源归因（`02-plan.md §4.3 D`）

`S1` 首轮 Electron 全量中 `newOnlyElectron` 仅 1 键：`E-MU-02`（`[aria-label="笔名"]` 30s `locator.waitFor` 超时）。纯 `HEAD` 基线 R2 中同文件兄弟用例 `E-MU-01` 出现**完全相同选择器与 30s 超时签名**（`E-MU-02` 在基线 R2 通过）。按 `02-plan.md §4.3 D`「属于基线偶发未复现的，允许在两侧各做一次同条件对照复核并保留全部三轮日志」，在不修改首轮任何汇总/TAP/归因文件（上述 8 个受保护文件 SHA-256 前后逐一相等，报告生成器再次实测复核）的前提下，于 stage2 完全结束后在 `reg-new` 与 `reg-base` **严格串行**各做一次同条件复核（同一文件、同一 `--import tsx --test --test-reporter=tap --test-force-exit --test-concurrency=1` 参数与 stage2 相同 env 公式，两次运行前断言无其它 `tsx --test` 进程）。

| 轮次/树 | 命令范围 | E-MU-01 结果 | E-MU-02 结果 | 本轮计数（tests/pass/fail/cancelled/skipped） | 说明 |
| --- | --- | --- | --- | --- | --- |
| R1 `reg-new`（`S1` 首轮全量） | 7 个 `tests/electron/*.test.ts` 全量一次运行 | pass | fail（`笔名` 30s 超时） | 13/10/1/2/0 | 另含基线同样超时的 `E-03`/`E-04`（各 300s，原始未通过记录） |
| R2 `reg-base`（`HEAD` 首轮定向对照） | 同 7 个 Electron 文件对照运行 | fail（同一 `笔名` 30s 超时） | pass | 见 base summary（首轮原值未改） | 基线上 `E-MU-01` 出现与 `E-MU-02` 完全同型的 `笔名` 超时，且基线另有 `WD-E01` 偶发超时（新树未出现） |
| R3 同条件复核 `reg-new`（`S1`） | `menu-unification.test.ts` 单文件同参数 | fail | pass | 2/1/1/0/0 | `E-MU-02` 在新树复跑通过（非确定性回归） |
| R3 同条件复核 `reg-base`（`HEAD`） | `menu-unification.test.ts` 单文件同参数 | fail | pass | 2/1/1/0/0 | R3 两树唯一失败键完全相同（均为 `E-MU-01`） |
结论：`testFileSha256` 在 `reg-new`、`reg-base`、`HEAD` 三处完全相同（`90239f3721a3d0b565157486d45deffb96af5830cdd3e0487085dd8e2b5bd41e`），`S1` 相对 `HEAD` 的 `desktop`/`src` 改动精确只有 sharp 懒加载 9 个文件（UI/引导/菜单源码零改动）；`E-MU-02` 属基线同源偶发竞态（客观判据 `baselineSameProven = true`），按 `02-plan.md §4.3 D` 获批归因后 `newOnlyElectron` 为空，`releaseStage2HardGatesPassed`（归因后）=`true`，原始首轮机械差集布尔 =`false`。`fullRegressionGreen` 严格保持首轮公式值 `false` 不变，绝不因复跑改绿。

三轮与解析证据链接：[recheck-result.json](../../../evidence/release-slim-20261225/full-regression/electron-flake-recheck/recheck-result.json)、[R3 reg-new TAP](../../../evidence/release-slim-20261225/full-regression/electron-flake-recheck/round3-reg-new-menu-unification.stdout.tap)、[R3 reg-base TAP](../../../evidence/release-slim-20261225/full-regression/electron-flake-recheck/round3-reg-base-menu-unification.stdout.tap)、[release-stage2-hard-gates-resolution.json](../../../evidence/release-slim-20261225/full-regression/release-stage2-hard-gates-resolution.json)。

## 4. 阶段 3 四平台原生构建、Apple 签名公证与包级门禁（门禁 B）

### 4.1 四安装包字节与哈希（SIZE-INSTALLER-BYTES）

| 目标 | 最终安装文件 | 新包字节 | 基线字节 | 减少字节 / 比例 | 新包 SHA-256（完整 64 位） | 小于基线 |
| --- | --- | --- | --- | --- | --- | --- |
| macOS arm64（Apple 芯片） | `ShakeInk-0.2.0-mac-arm64.dmg` | 201444311 | 241848900 | 40404589 / 16.71% | `fe396048c9902ec385522e12b3a6d038102982a962db3c6cd2a0a8519c8eb720` | 是 |
| macOS x86_64（Intel 芯片） | `ShakeInk-0.2.0-mac-x64.dmg` | 210714381 | 251122675 | 40408294 / 16.09% | `fb7c63f1d231b19396d66f7950e1ebbb4d760e97e837a67ea670042ccb5bad4b` | 是 |
| Windows x64 | `ShakeInk-0.2.0-win-x64.exe` | 178524059 | 206371333 | 27847274 / 13.49% | `04fb2cdd6e17b174b92bca88c0e082edeca92629b5203732e7156aa28bd77b43` | 是 |
| Linux x64 | `ShakeInk-0.2.0-linux-x86_64.AppImage` | 173622050 | 260120332 | 86498282 / 33.25% | `11396295bbc7e83721fe82eacc12aab563a1a7626be3c6be18f948732482401e` | 是 |

四包 SHA-256 互不相同且均不等于上一批四个已公布哈希；`shasum -a 256 -c SHA256SUMS.txt` 在 `release/0.2.0/` 输出 4 行 OK。目录内副本链接：[ShakeInk-0.2.0-mac-arm64.dmg](../../../../release/0.2.0/ShakeInk-0.2.0-mac-arm64.dmg)、[ShakeInk-0.2.0-mac-x64.dmg](../../../../release/0.2.0/ShakeInk-0.2.0-mac-x64.dmg)、[ShakeInk-0.2.0-win-x64.exe](../../../../release/0.2.0/ShakeInk-0.2.0-win-x64.exe)、[ShakeInk-0.2.0-linux-x86_64.AppImage](../../../../release/0.2.0/ShakeInk-0.2.0-linux-x86_64.AppImage)。

### 4.2 Mac `.app` 逻辑体积对比（SIZE-MAC-LOGICAL）与静态瘦身

| 架构 | 基线 `logicalBytes` / `fileCount` | 新包 `logicalBytes` / `fileCount` | 逻辑减少字节（≥115343360） | 减少比例（≥15%） | `prunedFiles` 字节合计 | 判定 |
| --- | --- | --- | --- | --- | --- | --- |
| arm64 | 578102239 / 4493 | 450919909 / 4048 | 127182330 | 22.00% | 77829694 | 通过 |
| x64 | 592222441 / 4493 | 465040433 / 4048 | 127182008 | 21.48% | 77829694 | 通过 |

基线 DMG 从提交 `5f029f97030e122249405720dbdde6d1b57bd826` 的 `.vm-input` 分片本地重组，SHA-256 与公布基线哈希（arm64 `c4296f41893b4dd207878ff5e4a2cb446370cd87cd911a23ad53db539d4234db`、x64 `5f13a74f0304c430a24bac01a18ed1ce2b895f652315953d09e4d977637ff922`）及字节数完全一致，`shasum -c` 通过；基线与新 DMG 只读挂载 `ditto` 拷出后均普通 `detach` 卸载并核对挂载点消失。同一测量脚本 `W/mac-<arch>/scripts/measure-package-size.mjs` 测量。

### 4.3 各平台静态裁剪、语言包与依赖闭包门禁

| 平台 | 语言包 `locales.kept` | `prunedFiles` 字节（门禁 ≥73400320） | fresh `verifyRuntimeDependencies` `removed`/`skipped` | musl 裁剪/其他硬项 |
| --- | --- | --- | --- | --- |
| mac-arm64 | `en.lproj, zh_CN.lproj` | 77829694 | `removed=[]`, `skipped=[]`（fresh 独立复验通过） | mac `libc.applied=false`（非目标 libc 规则不生效） |
| mac-x64 | `en.lproj, zh_CN.lproj` | 77829694 | `removed=[]`, `skipped=[]`（fresh 独立复验通过） | 同上 |
| win-x64（构建机 + 本地复核） | `en-US.pak, zh-CN.pak` | 77829694 | `removed=[]`, `skipped=[]`（fresh 构建机检查 `passed=true`） | `libc.applied=false`；`verifyProjectResources` 正向与 3 临时副本负例拒绝全过（extra-unsealed-query-compiler:true；delete-kept-query-compiler:true；extra-unsealed-pdfjs-file:true） |
| linux-x64（构建机 + 本地复核） | `en-US.pak, zh-CN.pak` | 77829694 | `removed=[]`, `skipped=[]`（fresh 构建机检查通过） | `libc.applied=true`、`reason=applied`；`muslSkippedBytes=48314827`（≥41943040），`topSkipped` 非重叠 3 项且均在 `removedPackages` 找到对应 bytes；`@img`/`@napi-rs` musl 目录 0 项；3 个负例拒绝全过 |

Linux AppImage squashfs xz 静态复核：CI `appImageXz` 与本地重组字节 `xzLocal` 均 `passed=true, compression=4 (xz), blockSize=1048576, superblockOffset=188392`（两处偏移相等）。

静态与 PDF 证据文件：`build-info/` 已随交付落入 `verification/build-info/`：[Win slimming-static.json](../../../../release/0.2.0/verification/build-info/win-x64/slimming-static.json)、[Win package-static-win32-x64.json](../../../../release/0.2.0/verification/build-info/win-x64/package-static-win32-x64.json)、[Linux slimming-static.json](../../../../release/0.2.0/verification/build-info/linux-x64/slimming-static.json)、[Linux package-static-linux-x64.json](../../../../release/0.2.0/verification/build-info/linux-x64/package-static-linux-x64.json)、[mac-arm64 package-static](../../../../release/0.2.0/verification/build-info/mac-arm64/package-static-darwin-arm64.json)、[mac-x64 package-static](../../../../release/0.2.0/verification/build-info/mac-x64/package-static-darwin-x64.json)。

### 4.4 Apple Developer ID 签名、公证、装订与 Gatekeeper（MAC-TRUST / MAC-APPLE-DIR-VERIFY）

**arm64 续跑说明（宿主驱动修复，非产品改动）**：本次 `macArm` 的 `package-dmg`（Developer ID 签名、Apple `.app` 与 DMG 公证 Accepted、DMG 装订与 `finalizeMacRelease` 校验）已一次成功产出 `verified-macos-arm64-*` 正式目录；随后宿主驱动 `run-mac-arch.mjs` 的 `runToolOk` 因漏把 `opts.cwd` 传给 `spawnSync`，在默认 cwd 跑 `shasum -c SHA256SUMS.txt` 报找不到文件。仅修复宿主驱动该参数传递（`S2` 与产物字节完全未动），用 `--resume-verified-dmg` 复用这份已公证装订的 DMG 继续跑完其后全部硬门禁（独立 `verify-macos-release` 目录复验、挂载拷出验签/stapler/spctl/lipo、逻辑体积对比、合成 PDF、L01、图片与 `stage35`），原 `package-dmg` 步骤记录与 `packStart`/`packEnd` 时间窗原样保留供 `apple.json` 绑定。归档失败日志：[续跑前宿主脚本 cwd 报错记录](../../../evidence/release-slim-20261225/build-attempts/arm64-resume-driver-cwd/post-reg-logs-mac-arm64.log)。

签名身份：`Developer ID Application: James Gong (738DY63GV2)`（Team `738DY63GV2`），使用 Apple Developer Program 证书与 Keychain 公证 profile `shakeink-notary`。

| 架构 | `V_DIR` 4 文件与 `release.json` 校验 | `verify-macos-release.mjs` 产出目录复验 | 拷出 `.app` 深度验签 / `-R` Team OU 需求串 | `stapler validate` / `spctl -a -t execute` / `lipo` / 权限 | `release/0.2.0/apple/<arch>/` 4 文件复验 |
| --- | --- | --- | --- | --- | --- |
| arm64 | `passed=true`，`targets=["dmg"]`，dmg/blockmap size 与 sha256 实测一致 | `stage=macos-release-reverified, passed=true` | `codesign --verify --deep --strict`（及 `-R` 738DY63GV2 需求串）通过；TeamIdentifier=`738DY63GV2`、hardened runtime flag 存在 | 全通过，`lipo -archs=arm64`，目录权限 `755` | [复验日志](../../../evidence/release-slim-20261225/apple-verify-mac-arm64.log)（`passed:true`） |
| x64 | `passed=true`，`targets=["dmg"]`，dmg/blockmap size 与 sha256 实测一致 | `stage=macos-release-reverified, passed=true` | 同上通过；`codesign` 详情含 Developer ID Authority 与 TeamIdentifier | 全通过，`lipo -archs=x86_64`（纯 x86_64），目录权限 `755` | [复验日志](../../../evidence/release-slim-20261225/apple-verify-mac-x64.log)（`passed:true`） |

**Apple 公证提交记录绑定（`apple.json` 与原始 `notarytool history`）**：两架构串行构建窗口不重叠（arm64 `2026-12-25T17:59:23.859Z` ~ `2026-12-25T18:52:10.590Z`，x64 `2026-12-25T18:56:53.251Z` ~ `2026-12-25T19:17:06.353Z`）。绑定依据：绑定依据为 Apple 提交 ID + 串行构建时间窗口 + stapler validate/spctl/codesign 对最终 DMG 与内层 app 票据的验证；notarytool history 本身不返回 SHA-256 字段，最终文件哈希以 release.json 与本地/来宾 sha256 实测为准

| 提交 ID | 名称 `name` | 类型 | 窗口架构 | `createdDate`（UTC / 北京） | 状态 |
| --- | --- | --- | --- | --- | --- |
| `ace7d389-6886-4d33-9a2d-42a0bc97c2a4` | `玄印写作.zip` | app | arm64 | 2026-12-25T18:03:21.242Z / 2026-12-26 02:03:21 | Accepted |
| `11b38351-337c-412b-80ac-3c61ca542b85` | `ShakeInk-0.2.0-mac-arm64.dmg` | dmg | arm64 | 2026-12-25T18:10:24.072Z / 2026-12-26 02:10:24 | Accepted |
| `be0f7c88-3781-4475-bbec-c1da43c36579` | `玄印写作.zip` | app | x64 | 2026-12-25T19:01:03.760Z / 2026-12-26 03:01:03 | Accepted |
| `cb954d2d-7ac8-4f52-8195-e1842a3e4231` | `ShakeInk-0.2.0-mac-x64.dmg` | dmg | x64 | 2026-12-25T19:08:31.653Z / 2026-12-26 03:08:31 | Accepted |

链接：[apple.json](../../../../release/0.2.0/verification/apple.json)、[notary-history.json（原始输出）](../../../../release/0.2.0/verification/notary-history.json)。

### 4.5 包内 PDF、图片与打包测试功能门禁（门禁 D 功能子项）

| 用例 | 实测结果摘要 | 证据链接 |
| --- | --- | --- |
| `PDF-SYNTH-WIN`（`package-win` staging） | passed=true、checkedResourceHashes=201、workerHash 匹配、2 页检查/2 页渲染、inkByPage=[2926,2934]（均 >1000）、pdfjsUnexpectedFiles=[]、3 项恢复/负例布尔全 true | [pdf-synthetic-result.json](../../../../release/0.2.0/verification/build-info/win-x64/pdf-evidence/pdf-synthetic-result.json) |
| `PDF-SYNTH-LINUX`（`package-linux` staging） | passed=true、checkedResourceHashes=201、workerHash 匹配、2 页检查/2 页渲染、inkByPage=[2926,2934]（均 >1000）、pdfjsUnexpectedFiles=[]、3 项恢复/负例布尔全 true | [pdf-synthetic-result.json](../../../../release/0.2.0/verification/build-info/linux-x64/pdf-evidence/pdf-synthetic-result.json) |
| `PDF-SYNTH-MAC-ARM`（最终 DMG 拷出 app） | passed=true、checkedResourceHashes=201、workerHash 匹配、2 页检查/2 页渲染、inkByPage=[2903,2947]（均 >1000）、pdfjsUnexpectedFiles=[]、3 项恢复/负例布尔全 true | [pdf-synthetic-result.json](../../../../release/0.2.0/verification/build-info/pdf-synthetic-mac-arm64/pdf-synthetic-result.json) |
| `PDF-SYNTH-MAC-X64`（最终 DMG 拷出 app） | passed=true、checkedResourceHashes=201、workerHash 匹配、2 页检查/2 页渲染、inkByPage=[2903,2947]（均 >1000）、pdfjsUnexpectedFiles=[]、3 项恢复/负例布尔全 true | [pdf-synthetic-result.json](../../../../release/0.2.0/verification/build-info/pdf-synthetic-mac-x64/pdf-synthetic-result.json) |
| `PDF-L01-MAC-ARM`（私有 178 页原件临时副本） | 探针 stdout 断言 passed=true、nativeArchitecture=arm64 通过；保留的原始 result.json 精确 8 键（无正文 text 字段）：页数 178、解码源字数 269、渲染页 3、负例资源组 3、8 个哈希/计数字段齐全 | [l01-probe-result.json（mac-arm64）](../../../../release/0.2.0/verification/build-info/mac-arm64/l01-probe-result.json) |
| `PDF-L01-MAC-X64` | 探针 stdout 断言 passed=true、nativeArchitecture=x64 通过；8 键 result.json：页数 178、解码源字数 269、渲染页 3、负例资源组 3；原件 SHA-256 核对 `fb1a231f…9598` 一致 | [l01-probe-result.json（mac-x64）](../../../../release/0.2.0/verification/build-info/mac-x64/l01-probe-result.json) |
| `NI-PDF15-OFFICIAL` 官方 harness | stdout JSON `stage=novel-import-pdf-isolated-package-ready`；真实 harness 写出的 `package-origin.json` 的 `isolatedAppRoot === appRoot` 且 admission 四布尔（missingCapability/unexpectedMetadata/builderTransformation/usedCapability）全 `true`（非手工附造） | [ni-pdf-origin.json](../../../../release/0.2.0/verification/build-info/mac-arm64/ni-pdf-origin.json) |
| `TPKG-ARM`（arm64 签名包 `test:package`） | tests=53、pass=51、fail=2、cancelled=0、skipped=0；`not ok` 精确为两个 `MACREL-11` 固定历史损坏样本不存在项且诊断各含 `ENOENT`；`NI-PDF15` 用例通过（`niPdf15Passed=true`） | [test-package-summary.json](../../../../release/0.2.0/verification/build-info/mac-arm64/test-package-summary.json)、[test-package-arm64.tap](../../../evidence/release-slim-20261225/test-package-arm64.tap) |
| `IMG-PATHS-ARM` / `IMG-PATHS-X64` 四路径图片验证 | arm64 report.passed=true（4 条路径全 `passed`、checks 全 true、errors=[]、httpRequests=[]、exit={code:0,signal:null}）；x64 report.passed=true；验证前后 `.app` `codesign --verify --deep --strict` 均退出 0（未破坏签名） | [arm64 图片报告](../../../evidence/release-slim-20261225/mac-arm64-image-paths/verify-image-paths-packaged.json)、[x64 图片报告](../../../evidence/release-slim-20261225/mac-x64-image-paths/verify-image-paths-packaged.json) |

**私有 PDF 隐私清理记录**：两架构 178 页探针均在系统临时目录隔离副本上运行；运行后先删除全部页渲染 PNG（`L01-page89.png`、`L01-page178.png`、`sentinel.png`），核对 `result.json` 仅 8 个哈希/计数键后复制保留，随后删除整个 `inputDir`（含临时 `L01.pdf`）与整个 `workPdf` 并断言路径不存在（arm64 删除时间 2026-12-25T20:07:47.426Z，x64 2026-12-25T20:10:34.306Z，workPdfRemoved=true）。**私有原件与渲染 PNG 从未上传远端或写入任何证据目录。**

`IMG-PATHS` 各次尝试原始记录（宿主桌面外部鼠标点击干扰如实保留，复用通过回执不抹掉历史尝试）：

| 架构 | attempt | 探针 exitCode | passed | 耗时 | 失败原因（无则写通过） |
| --- | --- | --- | --- | --- | --- |
| arm64 | 1 | `1` | `false` | 20s | probe exit status=1 |
| arm64 | 2 | `1` | `false` | 18s | probe exit status=1 |
| arm64 | 3 | `1` | `false` | 19s | probe exit status=1 |
| arm64 | 4 | `1` | `false` | 18s | probe exit status=1 |
| arm64 | 5 | `1` | `false` | 18s | probe exit status=1 |
| arm64 | 6 | `1` | `false` | 18s | probe exit status=1 |
| arm64 | 7 | `1` | `false` | 19s | probe exit status=1 |
| arm64 | 8 | `1` | `false` | 18s | probe exit status=1 |
| arm64 | 9 | `1` | `false` | 18s | probe exit status=1 |
| arm64 | 10 | `1` | `false` | 18s | probe exit status=1 |
| arm64 | 11 | `1` | `false` | 19s | probe exit status=1 |
| arm64 | 12 | `1` | `false` | 18s | probe exit status=1 |
| arm64 | 13 | `0` | `true` | 63s | 通过 |
| x64 | 1 | `1` | `false` | 227s | probe exit status=1 |
| x64 | 2 | `1` | `false` | 159s | probe exit status=1 |
| x64 | 3 | `1` | `false` | 205s | probe exit status=1 |
| x64 | 4 | `1` | `false` | 180s | probe exit status=1 |
| x64 | 5 | `1` | `false` | 157s | probe exit status=1 |
| x64 | 6 | `1` | `false` | 98s | probe exit status=1 |
| x64 | 7 | `1` | `false` | 191s | probe exit status=1 |
| x64 | 8 | `1` | `false` | 151s | probe exit status=1 |
| x64 | 9 | `1` | `false` | 202s | probe exit status=1 |
| x64 | 10 | `1` | `false` | 170s | probe exit status=1 |
| x64 | 11 | `1` | `false` | 192s | probe exit status=1 |
| x64 | 12 | `1` | `false` | 181s | probe exit status=1 |
| x64 | 13 | `1` | `false` | 275s | probe exit status=1 |
| x64 | 14 | `1` | `false` | 235s | probe exit status=1 |
| x64 | 15 | `1` | `false` | 161s | probe exit status=1 |
| x64 | 16 | `1` | `false` | 225s | probe exit status=1 |
| x64 | 17 | `1` | `false` | 150s | probe exit status=1 |
| x64 | 18 | `0` | `true` | 273s | 通过 |

尝试账本：[arm64 账本](../../../evidence/release-slim-20261225/build-info/mac-arm64/image-paths-attempts.json)、[x64 账本](../../../evidence/release-slim-20261225/build-info/mac-x64/image-paths-attempts.json)；失败尝试产物归档目录：[mac-image-paths-archive/](../../../evidence/release-slim-20261225/mac-image-paths-archive)。

## 5. 阶段 4 托管目标 OS 虚拟机验收（Phase B，门禁 C 托管四目标与门禁 D 内存）

四包本地齐备门禁：`ready.json.readyAt` = `2026-12-25T20:34:08.846Z`；`ready-to-verify-gate.log` 记录 `2026-12-25T20:34:19.347Z readyAt=2026-12-25T20:34:08.846Z waitedUntilMs=10501`；`Cv = 534fdb203c80552767ba7aca4958c5df00df88ee`（父 `Cb = f4246ec36c24bb1958e77c8f20582ae7528b333d`，即 producer 提交 `ready.packageCommit=f4246ec36c24bb1958e77c8f20582ae7528b333d`）经 `REL-YML`/`PUSH-SELF` 预推后非 force SSH 推送。托管 `gate` job 验证 producer run（runId `51725578257`，`package-win`/`package-linux` 均 `completed/success`，`runner_id` 非空）与两张 DMG 重组哈希、`shasum`、`koly` 尾标后才放行四个 `verify` job。

producer 核验摘要：run `51725578257`（`https://github.com/mySingleLive/shakeink-desktop/actions/runs/51725578257`），`head_sha=f4246ec36c24bb1958e77c8f20582ae7528b333d`，`conclusion=success`，jobs：preflight=success（completed_at=2026-12-25T04:36:31Z，runner_id=1000000051）；package-win=success（completed_at=2026-12-25T04:41:22Z，runner_id=1000000053）；package-linux=success（completed_at=2026-12-25T04:39:51Z，runner_id=1000000052）。

### 5.1 时间顺序、身份与 job 结论独立核对

| 核对项 | 实测服务端时间/值 | 判定 |
| --- | --- | --- |
| producer 两 package `completed_at` 最大值 ≤ 首轮 `gate.started_at` | 2026-12-25T04:41:22.000Z ≤ 2026-12-25T20:43:48Z | 通过 |
| `run.created_at` 严格晚于 `readyAt`（本地四包齐备时间） | 2026-12-25T20:43:40Z > 2026-12-25T20:34:08.846Z | 通过 |
| `gate.started_at` ≥ `readyAt` | 2026-12-25T20:43:48Z ≥ 2026-12-25T20:34:08.846Z | 通过 |
| `gate` 证据分支与 `producer-gate.json`/`mac-dmg-check.json` 复核 | 分支 `release-020-evidence-20261225c-r1-gate`；gate job conclusion=`success` | 通过 |
| 首轮 `gate.completed_at` ≤ 各通过目标 `started_at`、每个目标 `job.conclusion === success`、`combineTargetVerdict`、`auditGuestEvidence` 与 Python 交叉复算 | 逐目标见 §5.2 表（三者必须同时成立才记该目标该轮通过） | 首轮未全过 |

### 5.2 首轮 `r1` 四个托管目标结果总表（首轮原值，补验不修改本表计数）

| 目标 | Job（runs-on / labels / runner_id） | Job conclusion | 离线审计 `auditGuestEvidence` | Python 9 键复算 | `combineTargetVerdict` | 身份/时间/输入一致性附加检查 | 第 7 条人工看图 | 首轮 `r1` 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| macOS arm64（Apple 芯片） | `verify-mac-arm64`（`macos-15`，runner_id=`1000000057`） | `failure` | `false` | `false` | `false` | 未过：job conclusion not success<br>+ actual - expected<br><br>+ 'failure'<br>- 'success'<br> | 未通过/未查看 | 未通过/未完整通过（preVisual=false, visual=false） |
| macOS x86_64（Intel 芯片） | `verify-mac-x64`（`macos-15-intel`，runner_id=`1000000055`） | `failure` | `false` | `false` | `false` | 未过：job conclusion not success<br>+ actual - expected<br><br>+ 'failure'<br>- 'success'<br> | 未通过/未查看 | 未通过/未完整通过（preVisual=false, visual=false） |
| Windows x64 | `verify-win-x64`（`windows-2022`，runner_id=`1000000056`） | `failure` | `false` | `null` | `false` | 未过：job conclusion not success<br>+ actual - expected<br><br>+ 'failure'<br>- 'success'<br> | 未通过/未查看 | 未通过/未完整通过（preVisual=false, visual=false） |
| Linux x64 | `verify-linux-x64`（`ubuntu-22.04`，runner_id=`1000000058`） | `success` | `true` | `true` | `true` | 全过 | 已逐张查看通过 | 通过（含人工看图） |

- `mac-arm64` 首轮 `r1` 未过原因摘要：审计 reasons = `["Expected values to be strictly equal:\n\nfalse !== true\n","Expected values to be strictly equal:\n\nfalse !== true\n","The expression evaluated to a falsy value:\n\n  assert.ok(t && ['initialTheme', 'savedTheme', 'first', 'reopen'].every(k => Object.hasOwn(t, k)))\n","The expression evaluated to a falsy value:\n\n  assert.ok(s && typeof s === 'object')\n","The expression evaluated to a falsy value:\n\n  assert.ok(l)\n","python crosscheck mismatch"]`；身份/时间附加错误 = `["job conclusion not success\n+ actual - expected\n\n+ 'failure'\n- 'success'\n"]`。
- `mac-x64` 首轮 `r1` 未过原因摘要：审计 reasons = `["Expected values to be strictly equal:\n\nfalse !== true\n","Expected values to be strictly equal:\n\nfalse !== true\n","The expression evaluated to a falsy value:\n\n  assert.ok(t && ['initialTheme', 'savedTheme', 'first', 'reopen'].every(k => Object.hasOwn(t, k)))\n","The expression evaluated to a falsy value:\n\n  assert.ok(s && typeof s === 'object')\n","The expression evaluated to a falsy value:\n\n  assert.ok(l)\n","python crosscheck mismatch"]`；身份/时间附加错误 = `["job conclusion not success\n+ actual - expected\n\n+ 'failure'\n- 'success'\n"]`。
- `win-x64` 首轮 `r1` 未过原因摘要：审计 reasons = `["Expected values to be strictly equal:\n\nfalse !== true\n","The expression evaluated to a falsy value:\n\n  assert.ok(m && m.pairs === 5)\n","The expression evaluated to a falsy value:\n\n  assert.ok(t && ['initialTheme', 'savedTheme', 'first', 'reopen'].every(k => Object.hasOwn(t, k)))\n","The expression evaluated to a falsy value:\n\n  assert.ok(s && typeof s === 'object')\n","The expression evaluated to a falsy value:\n\n  assert.ok(l)\n"]`；身份/时间附加错误 = `["job conclusion not success\n+ actual - expected\n\n+ 'failure'\n- 'success'\n"]`。

### 5.3 通过目标的来宾实测详情（含安装包打开方式与原始样本）

安装包打开方式（Linux）：下载 `package-linux-x64` 并经 `release-vm-artifact.mjs verify` 校验哈希；安装 `libfuse2` 等依赖后把 AppImage 复制到 `$RUNNER_TEMP/run-image/ShakeInk.AppImage`（chmod 755 且副本 SHA-256 == 原包）；在 `xvfb-run` + `openbox` 窗口管理器下**直接以 FUSE 挂载方式执行 AppImage 本体**（未加 `--appimage-extract`、未解包运行），来宾内 `identity.image === launchPath`（`APPIMAGE` 等于运行路径）与 `APPDIR` 断言全过证明 FUSE 挂载运行，沙箱 `sandbox=true` 且无 `--no-sandbox`。见 [install-check.json](../../../evidence/release-slim-20261225/raw-branches/release-020-evidence-20261225c-r1-linux-x64/install-check.json)、[os-info.json](../../../evidence/release-slim-20261225/raw-branches/release-020-evidence-20261225c-r1-linux-x64/os-info.json)。
#### `linux-x64`（轮次 `r1`）来宾身份、内存样本与功能明细

- 来宾系统与架构身份：Ubuntu 22.04 LTS x86_64（ID=ubuntu、VERSION_ID=22.04、uname -m=x86_64、usernsUnshareOk=true）；cpuCount=4、totalmemBytes=16765358080（15.61 GiB）；`osArchNote` = `null`。
- 验收参数回显 `report.args`：`{"target":"linux-x64","pairs":5,"maxMedianKiB":983040,"maxSingleKiB":1146880,"readyTimeoutMs":90000}`（5 对、默认 960/1120 MiB、默认 90s ready 超时，未传覆盖阈值）。
- 普通无参启动 `ordinary`：窗口观察 `true`，退出 `{"code":0,"signal":null}`，`forcedCleanup=false`，标记 `shakeink-app.json` bytes=115。

| 指标 | 数值/布尔 |
| --- | --- |
| 新包 5 次工作集样本 `newSamples`（KiB） | `[993432, 968116, 966708, 986104, 963916]`（MiB：970.1, 945.4, 944.1, 963.0, 941.3） |
| 新包中位数 / 最大值（KiB） | 968116 KiB（945.43 MiB） / 993432 KiB（970.15 MiB） |
| 预算判定 `medianOk`（≤983040） / `singleOk`（≤1146880） | `true` / `true` |
| 基线样本 `baselineSamples`（KiB） | `null`（无基线对照） |
| 基线中位 / 成对差中位（KiB） | `null` / `null` |
| 基线比较 `baselineCompared` / `regressed` / `baselineOk` / `gate.passed` | `false` / `null` / `true` / `true` |
| `gate.newStats`（min/q1/median/q3/max/iqr） | `{"n":5,"min":963916,"q1":965312,"median":968116,"q3":989768,"max":993432,"iqr":24456}` |
| `gate.baselineStats` / `pairDiffStats` | `null` / `null` |
| 基线可执行文件哈希（`memory.baselineFileSha256`） | `null`（未传基线） |
| OS 进程树辅助指标（以样本 0 `osTree` 示例，全量见明细数组） | `{"treeProcessCount":7,"treePssKiB":744812,"treeRssKiB":1132968,"treePrivateKiB":576616,"memAvailableKiB":14282260,"swapUsedKiB":0}` |
| 主题 `initialTheme` → `savedTheme`（重开一致） | `paper` → `ink`（重开 `ink`，locale=`en-US`/`en-US`，models=0，novels=0，两次 exit={"code":0,"signal":null}/{"code":0,"signal":null}） |
| 身份/沙箱/服务器摘要 `identitySummary` | `{"version":"0.2.0","platform":"linux","arch":"x64","packaged":true,"sandbox":true,"visible":true,"servers":0,"sandboxDisabled":false}` |
| sharp 懒加载 `before` → `after` | sharp 命中 0 个 / 缓存 0 → 2 个 / 缓存 14；`systemOk`=true/true；草稿 40×60 bytes=207；restored=true，exit={"code":0,"signal":null} |
| 语言回退 `localeFallback`（`--lang=ja`） | locale=`en-US`，exit=`{"code":0,"signal":null}`，passed=true |
| 原始证据文件（含 `pre-checks.log`、`install-check.json`/`os-pre-check.json`、`guest-run.log`） | [guest-accept.json](../../../evidence/release-slim-20261225/raw-branches/release-020-evidence-20261225c-r1-linux-x64/guest-accept.json)、[os-info.json](../../../evidence/release-slim-20261225/raw-branches/release-020-evidence-20261225c-r1-linux-x64/os-info.json)、[pre-checks.log](../../../evidence/release-slim-20261225/raw-branches/release-020-evidence-20261225c-r1-linux-x64/pre-checks.log)、[证据清单 evidence-sha256.json](../../../evidence/release-slim-20261225/raw-branches/release-020-evidence-20261225c-r1-linux-x64/evidence-sha256.json) |

### 5.4 补验轮次（`VM-RETRY`，与首轮 `r1` 严格分列）

#### 补验轮 `r2`（commit `b0d47ac107a2b5806b53d3fdf9609599b3aa8361`，runId `51848054301`，证据分支后缀 `r2`）

- `retry-select` conclusion：`success`；`retry-gate` conclusion：`success`，gate 证据分支复核 `passed=true`；`retry-gate.completed_at=2026-12-25T21:07:34Z`。
- 服务端时间顺序检查：`{"maxProducerCompletedMs":1798173682000,"gateStartedMs":1798232831000,"producerBeforeGateOk":true,"runCreatedAt":"2026-12-25T21:06:47Z","readyAt":"2026-12-25T20:34:08.846Z","runCreatedAfterReadyAt":true,"gateStartedAfterReadyAt":true}`；创建时间单调性 `retryMonotonicCreatedAt=true`。
| 目标 | 是否在 `targets` 中 | job conclusion | 证据审计通过 | Python 复算 | `passedPreVisual` | 记录 |
| --- | --- | --- | --- | --- | --- | --- |
| mac-arm64 | 是 | `skipped` | `false` | `null` | `false` | 审计原因：evidence directory not present |
| mac-x64 | 是 | `skipped` | `false` | `null` | `false` | 审计原因：evidence directory not present |
| win-x64 | 是 | `skipped` | `false` | `null` | `false` | 审计原因：evidence directory not present |
| linux-x64 | 否（非本轮目标） | `skipped` | — | — | — | 非目标预期 `skipped`（实际 skipped，符合预期，不计通过也不计失败） |

#### 补验轮 `r3`（commit `8f7c84fef55a78396e3b3d859cfae29b9813afa7`，runId `51848819418`，证据分支后缀 `r3`）

- `retry-select` conclusion：`success`；`retry-gate` conclusion：`success`，gate 证据分支复核 `passed=true`；`retry-gate.completed_at=2026-12-25T21:14:07Z`。
- 服务端时间顺序检查：`{"maxProducerCompletedMs":1798173682000,"gateStartedMs":1798233223000,"producerBeforeGateOk":true,"runCreatedAt":"2026-12-25T21:13:14Z","readyAt":"2026-12-25T20:34:08.846Z","runCreatedAfterReadyAt":true,"gateStartedAfterReadyAt":true}`；创建时间单调性 `retryMonotonicCreatedAt=true`。
| 目标 | 是否在 `targets` 中 | job conclusion | 证据审计通过 | Python 复算 | `passedPreVisual` | 记录 |
| --- | --- | --- | --- | --- | --- | --- |
| mac-arm64 | 是 | `failure` | `false` | `false` | `false` | 附加检查未过：job conclusion not success<br>+ actual - expected<br><br>+ 'failure'<br>- 'success'<br> |
| mac-x64 | 是 | `failure` | `false` | `false` | `false` | 附加检查未过：job conclusion not success<br>+ actual - expected<br><br>+ 'failure'<br>- 'success'<br> |
| win-x64 | 是 | `failure` | `false` | `null` | `false` | 附加检查未过：job conclusion not success<br>+ actual - expected<br><br>+ 'failure'<br>- 'success'<br> |
| linux-x64 | 否（非本轮目标） | `skipped` | — | — | — | 非目标预期 `skipped`（实际 skipped，符合预期，不计通过也不计失败） |

### 5.5 第 7 条人工视觉逐张查看记录与对照拼贴图

以下记录由主代理用 `ReadMediaFile` 实际打开原图查看后写入 `E/visual-review.json`，本生成器同时按文件实际 SHA-256 前 12 位复核绑定（详见 `acceptance.json` 中 `visualReviewPassed`）：

| 轮次/目标 | `vm-first` SHA12 | `vm-reopen` SHA12 | 人工观察描述 | 通过 | 原图链接 |
| --- | --- | --- | --- | --- | --- |
| r1 / linux-x64 | `65d26559812a` | `4f19a45901f4` | 真实中文界面，深色玄墨主题生效；选择主题对话框中玄墨卡片高亮边框且其行右端单选按钮为橙色对勾选中态，宣纸与跟随系统未选中；无崩溃或错误页。 ｜ 重启后仍为深色玄墨主题，玄墨单选按钮保持橙色对勾选中，主题持久化一致；无报错页。 | `true` | [first](../../../evidence/release-slim-20261225/raw-branches/release-020-evidence-20261225c-r1-linux-x64/vm-first.png) / [reopen](../../../evidence/release-slim-20261225/raw-branches/release-020-evidence-20261225c-r1-linux-x64/vm-reopen.png) |

对照拼贴图（左列 `vm-first`、右列 `vm-reopen`、左标签栏为 ASCII 英文标签，宽 480px 缩略）：

[comparison.png](../../../../release/0.2.0/verification/comparison.png)

## 6. 本地最小资源 VM 补充验收（独立 `status`，不混入 `packageAcceptancePassed`）

### 6.1 `VM-LOCAL-LINUX`（本地 Ubuntu 22.04.5 x86_64 QEMU，2 vCPU / 2560 MiB TCG）

独立状态：**`status = failed`**；`reason` = local Linux gates not all passed: guestRunExitCode=1, guestStep=ordinary, guestFailure=ordinary launch marker timeout, offlineAudit=false, pythonCross=false, desktopLaunchPassed=false, optRestoredToBaseline=true；`forcedQuit=false`，证据目录：[verification/local-linux/](../../../../release/0.2.0/verification/local-linux)（本地审计快照在 [E/local-linux/local-linux-verdict.json](../../../evidence/release-slim-20261225/local-linux/local-linux-verdict.json)）。

| 检查点 | 实测记录 | 结果 |
| --- | --- | --- |
| 资产隔离与原盘保护 | overlay qcow2 backing = `$HOME/Projects/shakeink-desktop/.tools/accept-local-020/linux/disk.qcow2`；启动参数存档含 `-smp 2 -m 2560 -accel tcg,thread=multi` 与 hostfwd 53162：`已核对`；关机后原盘 size/mtime 不变：`true` | 见 shutdown.json |
| 系统与最小资源 | ID=ubuntu / VERSION_ID=22.04、uname -m=x86_64、nproc=2（硬断言 2）、free -m 的 MemTotal=2464 MiB（2.41 GiB，区间 2.2–2.56 GiB）、lightdm=active、openbox 进程数=1、cloud-init status=status: done | 真实读取 |
| 依赖与沙箱前提 | xdotool=true、python3-xlib=true、libfuse.so.2=true、普通用户 `unshare -Ur true`=true、/dev/fuse=crw-rw-rw- 1 root root 10, 229 12月 26 05:42 /dev/fuse | 见 deps-check |
| 桌面会话与旧实例关闭 | openbox /proc environ 提取 DISPLAY=:0、XDG_RUNTIME_DIR=/run/user/1000（属主 uid=1000、权限模式=0o700）等 4 个非密钥会话变量；autostart 旧 `/opt/ShakeInk.AppImage` 经 WM_DELETE_WINDOW 关闭且确认无残留进程 | `oldInstanceClosed=true` |
| 上传运行时与哈希 | 来宾 x64 Node `v24.18.0 x64` 与 driver `_electron` 加载通过；上传新 AppImage 来宾 sha256sum == `ready.json.hashes['linux-x64']`（399fd60c7057 为基线前缀，基线 SHA 非空且 ≠ 新包哈希） | `runtimeAndPackageHashOk=true` |
| 真桌面 `:0` 完整验收（默认 5 对、960/1120 MiB，仅 `--ready-timeout-ms 180000`） | 来宾脚本退出码 = 1；`auditGuestEvidence`（expectedReadyTimeoutMs=180000, requireBaseline=true）passed=false；Python 交叉复算通过=false | `false` |
| `desktop` 文件 `gtk-launch ShakeInk` 桌面路径补充与恢复 | 备份原 /opt/ShakeInk.AppImage 且备份 sha256 == 基线 sha；原子替换为新包后 gtk-launch 隔离数据根标记生成、窗口观察与 WM_DELETE_WINDOW 关闭；结束后恢复原文件且 sha256 恢复 == 基线 sha：restoredToBaseline=true，桌面启动子项 passed=false | false |
| 干净关机与宿主释放 | sudo poweroff 后 QEMU 退出：`true`、`forcedQuit=false`、overlay 无进程句柄 `lsof` 为空：`true`、原盘不变 `true`；swapusage 快照 `vm.swapusage: total = 4096.00M  used = 2606.94M  free = 1489.06M  (encrypted)`（完整 vm_stat 在 [shutdown.json](../../../../release/0.2.0/verification/local-linux/shutdown.json)） | `true` |

本地 TCG 启动根因诊断（宿主侧独立观测，不改探针/应用/预算）：最终一次正式运行中 `ordinary` 在计划锁定的 `--ready-timeout-ms 180000`（180s）内未等到 `shakeink-app.json` 而超时退出（`guest-accept.json` `step=ordinary`、退出码 1），后续 `gtk-launch` 隔离标记 120s 未出现但 `/opt/ShakeInk.AppImage` 已原子恢复回基线（`restoredToBaseline=true`）。另做的独立预诊断启动（2C/2560MiB TCG、`cpu=qemu64`、只观察与采样）直接捕获应用主进程 stderr 为 `Error: ROOT_STARTUP_TIMEOUT`（`desktop/shared/root-startup.ts` 的主/worker `SharedArrayBuffer` 启动屏障 `waitRootStartup` 默认超时 `45_000ms`、参数上限 `120_000ms`，为 `S2` 硬编码产品逻辑，本批不修改），采样显示主进程大量时间处于 `D` 态（`wchan=request_wait_answer` / `wait_on_page_bit_common`，即 FUSE 缺页等待用户态 FUSE 守护进程应答），数据根标记最终在第 **195.5s** 才写出（晚于探针 180s 预算约 15.5s）。同一 AppImage 在同一 `release-guest-accept.mjs` 下于 GitHub `ubuntu-22.04` KVM 硬件 runner 完整通过（`r1` job `success`，新包测量启动 `readyMs` 约 77.5s）。宿主侧曾依次修正驱动自身的 `LC_ALL=C free -m` 中文 locale 表头解析、正确 `WM_DELETE_WINDOW` 原子（原驱动误传 `WM_PROTOCOLS` 作 `data[0]`）、python-xlib `CARDINAL` 序列取值、避免并发 SSH 连接触发 banner 丢弃、`-cpu max`→`qemu64` 与 `virtio-rng` 及 AppImage 页缓存预热；这些修正只作用于宿主 QEMU/关闭辅助与背景服务静默，未改动任何探针参数、断言或内存预算（`args.pairs=5`、`maxMedianKiB=983040`、`maxSingleKiB=1146880`、`readyTimeoutMs=180000`、`requireBaseline=true` 均经审计核对）。前 9 次过程失败尝试的 verdict/日志均完整归档在 `E/build-attempts/local-linux-*`（未删除），最终一次正式 verdict 保留在 `E/local-linux` 与 `verification/local-linux/`。链接：[diag-summary.json（独立诊断汇总）](../../../evidence/release-slim-20261225/local-linux-diag2/diag-summary.json)、[diag-app.log（应用 stderr：ROOT_STARTUP_TIMEOUT）](../../../evidence/release-slim-20261225/local-linux-diag2/diag-app.log)、[独立诊断 observations.jsonl](../../../evidence/release-slim-20261225/local-linux-diag2/observations.jsonl)、[最终运行 sidecar 资源采样](../../../evidence/release-slim-20261225/local-linux/guest-sidecar.log)、[最终来宾 guest-accept.json](../../../evidence/release-slim-20261225/local-linux/evidence/guest-accept.json)。

### 6.2 `VM-LOCAL-WIN11`（本地 Windows 11 Pro ARM64 QEMU，2 vCPU / 4096 MiB HVF，x64 系统模拟）

独立状态：**`status = failed`**；`reason` = acceptance checks failed: probe-exit.txt content is not 0: 1 '1' !== '0' | original assets changed: {"diskSizeUnchanged":true,"diskMtimeUnchanged":true,"varsSizeUnchanged":true,"varsMtimeUnchanged":true,"tpmLockAbsentInCopy":false}；`readbackComplete=true`（FAT 读回完整性与来宾验收结论分开列报）、`acceptancePassed=false`、`forcedQuit=false`。

| 检查点 | 实测记录 |
| --- | --- |
| 资产隔离与 QEMU 参数 | overlay 指向原 `disk.qcow2`（backing 绝对路径核对），`vars-ms.fd` 与 `tpm/tpm2-00.permall` 使用一次性副本，启动前断言副本 `tpm/.lock` 不存在；`qemu-args.json` 含 `-m 4096`、`-smp 2`、`hvf`、`usb-kbd`、`usb-tablet`、NVMe 启动盘、FAT USB 无 bootindex、`-nic none`；qmp.sock/tpm.sock 路径 <104 字节。关机后原盘与 vars 四项 size/mtime 不变 = `true`（原 `tpm2-00.permall` mtime/size 实测亦未变）；`v.assets.tpmLockAbsentInCopy = false`（swtpm 退出后在一次性副本 `WL/tpm/` 留下运行时锁文件 `.lock` 使该项为 false，汇总 `assetsOk = false`，非原资产变更，已如实保留原值）。`readbackVerify` 在断言 QEMU 与 swtpm 均已退出后才读 FAT（QEMU exit code=0，见 `qemu-exited.json` 与 `poll-shutdown-result.json`）。 |
| FAT32 介质自检 | 1 GiB FAT32 `mformat -i ... -C -F -T 2097152 -v VERIFY ::` 退出 0；FAT 内 NSIS 安装包抽出 SHA-256 == `ready.hashes['win-x64']`（已验证相等）；`node/node.exe` PE machine 0x8664；driver 内 .node 原生文件数 0（应为 0）；`v.cmd` 与 `probe.ps1` 纯 ASCII、CRLF、无 BOM 且 FAT 读回逐字节等于源文件。 |
| QMP 握手与桌面/Run 框人工把关 | QMP `qmp_capabilities` 握手成功（真实 greeting 字段为标准 `{"QMP":...}`）、`query-status` running；主代理用 `ReadMediaFile` 查看 `boot-1.png` 确认进入中文 Windows 11 桌面（自动登录可用、无锁屏阻断、任务栏输入为英文模式）后才执行输入；回车次数 = `1`（`enter-sent.json` 记录仅 1 次 `ret`）。最近一次 Run 框输入 attempt=2（hold=60ms、interval=140ms），主代理分别查看行尾截图 `run-dialog-before-enter.png` 与 `Home` 后行首截图 `run-dialog-home-check.png`（重叠段完全一致）逐字符核对完整命令等于 `cmd /c for %d in (d e f g h i j k l) do if exist %d:\v.cmd call %d:\v.cmd` 后才发送回车；attempt 1 部分丢键截图与元数据另存未删除。 |
| FAT 读回完整性（`readbackComplete`） | 只在 QEMU 与 swtpm 全部退出且 `lsof` 无 `verify.fat` 句柄后执行 `mcopy -o -i FAT ::/out/* readback/`（退出码 0）；`readbackComplete = true`（mcopy 退出 0、扁平无子目录、`_DONE === DONE`、文件集合减 `{out-SHA256.json, _DONE}` 精确等于清单键集合、每个文件 size/SHA-256 全对）。验证目录 `evidence-sha256.json` 覆盖全部 42 个文件且哈希零不符。 |
| 安装结果与来宾系统身份 | NSIS 静默安装（`/S /D=<fresh dir>`）退出码 `installExitCode = 0`，`freshBefore=true`，安装后文件数 `fileCount = 4018`，安装包 SHA-256 等于 `ready.hashes['win-x64']` = `true`；已安装 exe PE machine = `34404`（34404=0x8664 x64）。来宾 `cpuCount = 2`、`totalmemBytes` ≈ 3.99 GiB，`osRelease = 10.0.26300`，`osArchNote` = `ARM64 Windows OS running x64 package via OS emulation`（Windows 11 ARM64 桌面 OS 上经系统模拟运行 x64 包；`computerInfo.OsName` 因来宾 PowerShell GBK 输出按 UTF-8 解码出现乱码，此处采用脚本内干净 ASCII 字段 `osArchNote` 与版本号展示）。基线探测 `baselineFound = true`。 |
| 来宾验收结论（与读回完整性分开） | `guest-accept.json` `passed=false`、`step=ordinary`、失败信息 = `Expected values to be strictly equal:<br><br>1 !== 0<br>`；`probe-exit.txt` 读回内容 = `1`（要求 trim === '0'）。因 `probe-exit.txt` 非 0，`readbackVerify` 中前置断言 `probe-exit==='0'` 先于内存审计抛出并被捕获，故 `auditResult` 未执行、`acceptancePassed = false`（报告如实写 `status = failed`、`acceptancePassed = false`，不把安装成功或窗口打开写成验收通过）。全过程 `forcedQuit = false`。 |

本地 Win11 证据链接：[local-win11-verdict.json（验证目录副本）](../../../../release/0.2.0/verification/local-win11/local-win11-verdict.json)、[guest-accept.json（读回）](../../../../release/0.2.0/verification/local-win11/guest-accept.json)、[install-check.json（读回）](../../../../release/0.2.0/verification/local-win11/install-check.json)、[boot-1.png（Win11 桌面）](../../../../release/0.2.0/verification/local-win11/boot-1.png)、[after-enter-70s.png（来宾命令执行）](../../../../release/0.2.0/verification/local-win11/after-enter-70s.png)、[run-dialog-before-enter.png（行尾）](../../../../release/0.2.0/verification/local-win11/run-dialog-before-enter.png)、[run-dialog-home-check.png（行首）](../../../../release/0.2.0/verification/local-win11/run-dialog-home-check.png)、[run-dialog-before-enter-attempt1.png（首次丢键存档）](../../../../release/0.2.0/verification/local-win11/run-dialog-before-enter-attempt1.png)、vm-first.png（文件未生成）、vm-reopen.png（文件未生成）。注：`vm-first.png`/`vm-reopen.png` 因主题阶段未执行到而未生成，按 `optLink` 规则显示「文件未生成」提示。

## 7. 门禁汇总与交叉索引

| 门禁 | 脚本计算布尔 | 依据文件 |
| --- | --- | --- |
| 门禁 A（流程与独立审核） | `true` | [acceptance.json](../../../../release/0.2.0/verification/acceptance.json) |
| 门禁 B（瘦身、Apple 签名公证与包级功能） | `true` | §4 各表与 `apple.json`、`release.json`、`package-static-*.json` |
| 门禁 C 托管四目标（r1 全过 / 含补验轮） | `false` / `false` | §5 各表与 `audit-all-evidence.json` |
| 门禁 D（内存预算 + 懒加载/PDF/图片不伤功能） | `true` | §5 各通过 VM 内存表与 §4.5 功能表 |
| 门禁 E 之 `releaseStage2HardGatesPassed`（获批基线同源归因后） | `true` | [release-stage2-hard-gates-resolution.json](../../../evidence/release-slim-20261225/full-regression/release-stage2-hard-gates-resolution.json)、[regression-summary.json（首轮原值未改）](../../../evidence/release-slim-20261225/full-regression/regression-summary.json) |
| 首轮机械差集 `releaseStage2HardGatesPassedRawFirstRoundSetDiff`（未做 R3 归因前原值） | `false` | [recheck-result.json（三轮复核证据）](../../../evidence/release-slim-20261225/full-regression/electron-flake-recheck/recheck-result.json) |
| 门禁 E 之 `fullRegressionGreen`（字面全绿布尔） | `false` | 同上（公式严格来自 `REG-SUMMARY-FLAGS`） |
| `packageAcceptancePassed` | `false` | [acceptance.json](../../../../release/0.2.0/verification/acceptance.json) |
| 本地 Linux / 本地 Win11 独立 `status` | `failed` / `failed` | §6 本地 VM 各节 |

[audit-all-evidence.json（托管证据全量复核结果）](../../../evidence/release-slim-20261225/audit-all-evidence.json)。
