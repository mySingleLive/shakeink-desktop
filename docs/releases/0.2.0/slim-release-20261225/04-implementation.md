# 04 阶段 1 实施与代码审核记录

## 1. 交付代码口径与范围披露（结论先行）

- 冻结源码快照提交 **`S = af781a4079e5e7c15a2a479f0ee8d71852b8f47b`**，树 **`S_tree = 463ed6a8f57120b2dfa04abd9665cd60f23600b1`**，唯一父提交 = 主仓 `HEAD` `9a3ffe05c915190204f893b2a4a7206a97df4eac`，作者/提交者 `ShakeInk Release Build <shakeink-release@users.noreply.github.com>`，消息 `Freeze 0.2.0 slim release source snapshot`。
- `S` 通过临时 `GIT_INDEX_FILE`（先 `mkstemp` 后 unlink 的非存在路径，`read-tree` 起步，`finally` 删除）在主仓构造，**未使用 `git add -A`、未触碰主仓 `.git/index`、未移动 `HEAD`/`master`**。`git diff --cached` SHA-256 仍为 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`（空 diff 哈希）。
- **交付包产品代码 = `HEAD 9a3ffe0` + 703 已审核 sharp 按需加载 9 个 `desktop/`/`src/` 文件，此外零产品代码改动**。脚本断言 `git diff --name-only HEAD S -- desktop src prisma` 精确等于这 9 个路径，`package.json`/`package-lock.json`/`prisma` 与 `HEAD` 完全一致，`desktop/service/routes.generated.ts` 无差异。
- `S` 的测试树同时包含 D 类既有未提交测试改动（13 个已跟踪测试文件 + 1 个未跟踪测试 helper `tests/helpers/desktop-browser-css.ts`，共 14 个路径），只影响本地全量测试执行，不进入 `electron-builder` 打包白名单。
- 本批新增未跟踪非 `docs/` 文件严格 16 项（12 项 703 原有 + 4 项本批新建脚本/测试），`git ls-files --others --exclude-standard` 过滤非 `docs/` 后与计划 `newFiles` 数组 `deepEqual` 通过。主仓未跟踪非 `docs/` 文件无第 17 项。
- 安全扫描：所有 45 个变更路径每个 blob 均 ≤ 5 MiB 且 5 条密钥正则（私钥头、`sk-`、`ghp_`、`github_pat_`、`APPLE_APP_SPECIFIC_PASSWORD=`）0 命中；无 `.env`、无 `.tools/`、无 `.github/workflows/release-020-{verify,retry}.yml`；`docs/` 树与 `HEAD` 完全相同（`git diff --quiet HEAD S -- docs` 退出码 0）。

### 全树大 blob 检查口径说明（对 `02-plan.md:339` 散文的实测勘误披露）

计划散文写“全树所有 blob ≤ 5 MiB”，实测 `HEAD` 历史提交中本身已跟踪大量 >5 MiB 的二进制（如 `design/assets/NotoSansSC-Regular.ttf` 10.6 MB、`docs/` 既有证据 PNG、`public/fonts/` 字体等共 80 个）。这些 blob 全部来自 `HEAD` 既有历史（远端已有这些对象，`S` 为纯本地锚点提交本就不推送远端，打包 `files` 白名单也不包含它们）。本批实际执行并通过的硬断言为：
1. **全部 45 个变更/新增 blob 均 ≤ 5 MiB**（单文件超限即中止断言全过）；
2. **`S` 中 >5 MiB 的 `(路径, blob OID, size)` 集合与 `HEAD` 完全一致**（差集为空，证明零新增大文件、零修改大文件）。

### 变更分类清单（A=9，B=13，C=9，D=14，合计 45，脚本验证互斥且并集等于全部变更路径）

分类 B 含 `electron-builder.config.cjs` 与非测试 `scripts/*.mjs` 及 703 的打包探针 `scripts/packaged-resource-probe.cjs`（`02-plan.md` 散文写 `scripts/*.mjs`，该 `.cjs` 为 703 打包资源探针，归入 B 类打包脚本一并披露）。

**分类 A（703 sharp 按需加载产品代码，9 个）：**
- `desktop/handlers/chat/images.ts`
- `desktop/main/avatar-assets.ts`
- `desktop/main/image-generation.ts`
- `desktop/main/preview-image.ts`
- `desktop/service/chat-attachments.ts`
- `desktop/service/database/application-restore.ts`
- `desktop/service/workspace-assets.ts`
- `desktop/shared/sharp.ts`
- `src/lib/services/scene-image.ts`

**分类 B（打包/瘦身脚本与配置，13 个）：**
- `electron-builder.config.cjs`
- `scripts/benchmark-release-paired.mjs`
- `scripts/benchmark-release.mjs`
- `scripts/inspect-packaged-app.mjs`
- `scripts/measure-package-size.mjs`
- `scripts/package-adhoc-macos.mjs`
- `scripts/package-desktop.mjs`
- `scripts/packaged-resource-probe.cjs`
- `scripts/packaging-slimming.mjs`
- `scripts/release-guest-accept.mjs`
- `scripts/runtime-dependencies.mjs`
- `scripts/verify-image-paths-packaged.mjs`
- `scripts/verify-packaged-pdf-synthetic.mjs`

**分类 C（703 测试/夹具与本批测试/配置测试，9 个）：**
- `tests/fixtures/benchmark-report-keys.json`
- `tests/fixtures/sharp-load-failure-probe.ts`
- `tests/unit/benchmark-script.test.ts`
- `tests/unit/package-slimming.test.ts`
- `tests/unit/packaged-pdf-synthetic.test.ts`
- `tests/unit/packaging-config.test.ts`
- `tests/unit/release-guest-accept.test.ts`
- `tests/unit/scene-image-decode.test.ts`
- `tests/unit/sharp-lazy-loading.test.ts`

**分类 D（非本轮既有未提交测试改动，14 个）：**
- `tests/browser/about-text-selection.test.ts`
- `tests/browser/ai-caption-message-drag.test.ts`
- `tests/browser/command-catalog-generation-review.test.ts`
- `tests/browser/monaco-menu-unification.test.ts`
- `tests/browser/monaco-text-context.test.ts`
- `tests/browser/text-context-menu.test.ts`
- `tests/browser/work-lease-ui-review.test.ts`
- `tests/browser/work-lease-ui.test.ts`
- `tests/electron/diagram-selection-ai-ui-e2e.test.ts`
- `tests/helpers/desktop-browser-css.ts`
- `tests/unit/pane-window-drag.test.ts`
- `tests/unit/root-maintenance-main-review.test.ts`
- `tests/unit/root-maintenance-window-review.test.ts`
- `tests/unit/root-relocation-navigation-100-review.test.ts`

完整机器可读清单见 `docs/evidence/release-slim-20261225/source-snapshot.json`，完整二进制 patch 见 `docs/evidence/release-slim-20261225/source-snapshot/snapshot.patch`。

## 2. TDD 与缺陷修复记录

### 2.1 本批 TDD 用例与 RED / GREEN 证据（均显式 `--test-reporter=tap`）

- 新增测试 ID：
  - `SLIM-U05b` 3 个（`SLIM-U05b-A/B/C`，追加到 `tests/unit/package-slimming.test.ts`，未改 `SLIM-U05` 既有断言）；
  - `SLIM-U14` 1 个（追加到 `tests/unit/packaging-config.test.ts`）；
  - `RGA-U01`–`RGA-U20` 20 个（新建 `tests/unit/release-guest-accept.test.ts`）；
  - `PDFS-U01`–`PDFS-U05` 5 个（新建 `tests/unit/packaged-pdf-synthetic.test.ts`）。
  - 合计 **29 个新测试**。
- **RED**：`E/tdd/red-round1.tap` 与 `E/tdd/red-round1-check.json`（实现前在 `W/test-new` 跑 7 个测试文件）：`tests 64, pass 35, fail 29, cancelled 0, skipped 0`，29 个失败精确等于 29 个新测试 ID（无 import/语法错误），35 个既有测试全过，`passedRed: true`。
- **GREEN 演进与最终冻结版结果**：
  - `green-round1.tap`（61/64，初版管道与断言对齐前记录）→ 修正 3 处后 `green-round2.tap`（64/64）；
  - 本地预演修复 macOS 关窗后 `green-round3.tap`（64/64）；
  - code review 第 1 轮修复后 `green-round4.tap`（64/64）与 `green-round5.tap`（64/64）；
  - 最终代码（含复审后 3 条可选小改进）冻结前结果：**`E/tdd/green-final-stage1.tap` = `tests 64, pass 64, fail 0, cancelled 0, skipped 0`（exit 0，顶层 `not ok` 0）**。

### 2.2 musl 裁剪真实缺陷修复（703 遗留规则在本批被实测核实并修复）

- 事实：`package-lock.json` 中全部 17 个 musl 包条目 `libc` 均为 `undefined`（安装后 `package.json` 同样无 `libc`），原 `keepsOptionalPackage` 只按 `metadata.libc` 过滤会漏裁全部 musl 变体。
- 修复：`scripts/packaging-slimming.mjs` 新增导出 `muslPackageName(name)`（`/linuxmusl-/` 或 `/linux-.+-musl$/`），`keepsOptionalPackage` 在 `libcDecision.applied` 后，`libc` 为非空数组时判 `libc.includes('glibc')`，否则 `!muslPackageName(metadata?.name)`。macOS/Windows 因 `applied === false` 首行返回 `true`，行为零改变；Linux glibc 包名不命中 musl 正则仍保留。第 1 轮 code review 独立核实 lock 17 项中 16 项命中（唯一不命中的 `@unrs/resolver-binding-linux-arm-musleabihf` 仅属 eslint 开发链不进生产闭包）。

### 2.3 本地真实包端到端预演发现并修复的运行时缺陷

1. **macOS `swift -e` JIT 找不到 `NSRunningApplication` 符号**：在 `release-vm-smoke.mjs` 原写法下本机 macOS 27 报 `JIT session error: Symbols not found: [ _OBJC_CLASS_$_NSRunningApplication ]`（加 `import Cocoa` / `-Xlinker -framework` 亦失败）。改为 `swiftc` 编译临时小工具到 `realpath(tmpdir())` 下独立 `mkdtemp` 目录，运行后 `finally` 删除。第 2 轮审核确认 GitHub `macos-15` 镜像预装 Xcode 16.4 与 CLT 16.4 可用。改用 `swiftc` 后第 3 次本地预演（`E/tdd/local-guest-dryrun-run3/`）全流程通过（`passed:true, step:'complete'`，普通启动 `windowObserved:true`、退出 `{code:0,signal:null}`、`forcedCleanup:false`；内存 3 对交错基线对照全过；主题 `paper`→`ink` 首启/重开持久化与截图全过；`sharpLazy` 启动时命中 0/缓存 0 → 处理后命中 >0/缓存 >0，40×60 草稿返回正确；`--lang=ja` 回退正常退出 0；两张截图经 `ReadMediaFile` 查看为真实界面且 `玄墨` 勾选一致）。**预演阈值覆盖说明**：预演在噪声大的宿主上用 `--pairs 3 --max-median-kib 2000000 --max-single-kib 2500000` 仅验证管道连通，不作为正式内存证据；正式托管/本地 VM 验收一律不传阈值覆盖（5 对、960/1120 MiB，TCG Linux 仅 `--ready-timeout-ms 180000`）。
2. **故障路径进程驻留与报告写入**（code review #7/#8 及主代理故障注入实测）：
   - 注入主题阶段断言失败：报告正确写 `passed:false, step:'theme'`、`cleanupWarnings:[]`、进程退出码 1 不挂起、无残留 Electron（证据在 `W/fault-tests/evA`，`W` 清理前已记录指标）。
   - 子进程立即 `exit 7`：首版 `Promise.race` 落败的 `waitMarker` 裸 `sleep` 定时器使进程多活 90s；加 `stopMarkerPoll` 取消标志后重测 **173ms 内完成报告写入并退出（rc=1，消息 `ordinary launch early exit [7,null]`）**（`W/fault-tests/evB2`）。
   - `evidence` 指向已存在普通文件：进程 0s 退出码 1，无二次覆盖写、无 stderr 未捕获异常。
   - `isDirectRun` 改 `realpathSync` 比较：修复 macOS `/tmp` → `/private/tmp` 符号链接绝对路径调用时 `import.meta.url` 与 `argv[1]` 不一致导致脚本静默退出 0 不执行的真实问题。

### 2.4 宿主工具自测与预推检查（最终冻结状态全部通过）

- `REL-YML-01`–`07`：`E/drivers/check-workflows.mjs` 对生成的 `W/workflows/` 三份 YAML 全过（`E/tdd/rel-yml-check.log` 末行 `{"passed":true,"checks":6}`）；生成器与 YAML 字节一致性经审核代理内存重跑验证。检查器自身修复了 `job.runs-on` → `job['runs-on']` 笔误及审核 #12 指出的 3 处盲区。
- `PUSH-SELF-01`–`05`：`E/tdd/push-helper-selftest.log` 全过（末行 JSON `passed:true`），13 处 `push_orphan_dir` 定义规范化后逐字节相同；原始 `release-020.yml` 文本 `'push_orphan_dir() ('` 恰好 1 处（`package-win`/`package-linux` 用等价换行头 `push_orphan_dir()\n(` 满足该行字面唯一约束，经第 1、2 轮审核认可）。
- `AUDIT-SELF-00`–`06` + `EXTRA-AUDIT-01`–`04`：`E/tdd/audit-selftests-final.log` 合计 `tests 11, pass 11, fail 0, cancelled 0, skipped 0`。
- `verifyCommandCatalogs()`：在 `W/test-new` 输出 `command-catalogs OK`（`E/tdd/command-catalog-precheck.log`）。
- `tsc`（`tsc-main-final-s1.log`、`tsc-foundation-final-s1.log`）：两次命令本批 4 个测试文件诊断均为 0；各仅有 1 条既有 D 类 `tests/unit/root-maintenance-main-review.test.ts` 的 `TS2304: Cannot find name 'CloseOwner'`（预计阶段 2 原始 `tsc` 退出码非零使 `fullRegressionGreen=false`，按 `03-tests.md REG-SUMMARY-FLAGS` 如实披露而不改 D 类文件）。

## 3. 独立子代理审核链

- 技术方案审核：`02-plan-review.md`（第 1 轮不通过+处置）、`02-plan-review-2.md`（第 2 轮不通过+处置）、`02-plan-review-3.md`（第 3 轮通过）。
- 测试用例审核：`03-tests-review.md`（第 1 轮不通过+处置）、`03-tests-review-2.md`（第 2 轮通过）。
- **代码审核**：`04-code-review.md`：
  - 第 1 轮（独立子代理 `agent-2`）结论 **`不通过`**：3 阻断、2 严重、7 一般、4 建议；主代理全部修复/合理维持并在处置表逐项列证据。
  - 第 2 轮（同一独立子代理 `agent-2` 复审）结论 **`通过`**：确认 #1–#14 全部真实修复并经独立复跑/实证，#15/#16 合理维持，无残留阻断/严重/影响门禁的一般问题。复审另提 3 条非阻断可选小改进，主代理在 `S` 冻结前顺手采纳并以 `green-final-stage1.tap`（64/64）与审计自测（11/11）验证通过，已在 `04-code-review.md` 末尾透明记录。
- **文档勘误记录**：`03-tests.md` 中 `median([5,1,3])` 期望值由笔误 `2` 勘误为 `3`（排序 `[1,3,5]` 中位为 3，仅测试期望散文勘误，产品 `median` 实现未变）。勘误后 `03-tests.md` 的 SHA-256 为 **`be4f31953432781cd9c4c5aa57bb5d4bec2ffc7359fa82d5204829430787610b`**（审核记录中旧的 `7601ee74...` 为勘误前哈希）；`02-plan.md` SHA-256 保持 **`3b13ea97e65aeda9b663799f2635c1e9a6b5b4aebd4457e6401714a4f282884e`** 不变。

## 4. 阶段 0 清理后基线保护复核

- 主仓 `HEAD` 与 `master` 均为 `9a3ffe05c915190204f893b2a4a7206a97df4eac`。
- `git status --short` 相对 `E/cleanup/post-cleanup-git-baseline.json` 的差集**仅为新增 4 行未跟踪项**（`?? scripts/release-guest-accept.mjs`、`?? scripts/verify-packaged-pdf-synthetic.mjs`、`?? tests/unit/packaged-pdf-synthetic.test.ts`、`?? tests/unit/release-guest-accept.test.ts`），无任何状态行被删除或回退（`electron-builder.config.cjs` 等文件在基线时已是修改状态故状态行文本不变；`git diff` 字节哈希随本批修改相应更新，`git diff --cached` 为空 diff 哈希不变）。
- 主仓 `release/` 保持为空目录；本节撰写前未执行任何远端 git push、未推 tag、未建 GitHub Release（后续 `Cb` 推送按 `02-plan.md §6` 单提交非 force 推送并逐次记录到 `E/git-push-log.txt`）。


---

## 追加章节：S2（Windows PDF 两层根因热修复）实施记录

> 说明：上文撰写于 `S1` 冻结与首次远端推送之前，其中“撰写前未执行远端 push”等为当时时点的事实描述。本节记录其后实际发生的 `Cb` 构建链、`S1→S2` 热修复 TDD、独立代码审核与 `Cb4` Phase A 重建结果。

### 1. 根因与远端诊断证据（不改 `S1` 的临时云端探针）

- `Cb1`（`a273057b…`）`preflight` 暴露 `push_orphan_dir` 用 `Bearer` 调 Git smart HTTP push 被拒，改为 `x-access-token` Basic header 后通过（探针 run `51714038310` 实证）。
- `Cb2`（`f79bba06…`，批次 `20261225a`）Linux 包全过出包，Windows `package-win` 第 7 步 PDF 合成探针失败（子进程 exit 1，脚本 child catch 未打印栈）。`Cb3`（`34cb92d5…`，批次 `20261225b`）加入 `if: failure()` 诊断分支与 `static-check.log` 注解后重跑：Linux 再次全过，Windows 仍在第 7 步失败。
- 临时云端诊断探针（在临时源分支跑完整 `npm run package` 后，只对 `$RUNNER_TEMP` 脚本副本与临时 `appCopy` 副本插桩；正式包字节、`S1`、生产 Worker 原包均不改动；本地预检通过后后台运行）：
  - r2/r4：Layer 1 定位到 `process.report.getReport().sharedObjects` 在 Windows 返回 `\\?\C:\...` NT verbatim 路径，JS `realpathSync(p)` 抛 `EISDIR: illegal operation on a directory, lstat 'C:'`；改为 `cleanedP`（`file:` 经 `fileURLToPath`、其余 `resolve`）+ `realpathSync.native(cleanedP)` 后，Windows runner 实测 `rp` 变为普通 `C:\...` 且 `rp.startsWith(appCopy + sep)` 为 `true`（`E/win-pdf-probe-compact-r4.json`）。
  - r6：变体 1（仅 Layer 1 修复，其余环境零改动）与变体 2（Layer 1 修复 + 临时 `appCopy` worker `.cjs` catch 栈落盘）均越过 Layer 1 进入 Worker `inspect`，随后失败于 `inspect must succeed`（`'failed' !== 'result'`）。变体 2 抓到 Worker 内原始 `error.stack`：`Error: Invalid factory url: "C:\...\app\node_modules\pdfjs-dist\cmaps\" must include trailing slash.`，栈帧 `getFactoryUrlProp`（`pdf.mjs:15104`）← `Module.getDocument`（`pdf.mjs:21977`）← `runPdfTask`（`novel-import-pdf-worker.cjs:867`）。本地归档证据 `E/win-pdf-probe-compact-r6.json` 与 `E/win-pdf-probe-r6/`（`win-pdf-probe-r6.fetch.json` `merkleVerified=true`）。
  - 机制核对：`novel-import-pdf-resources.ts` 原以 `join(base,'cmaps')+sep` 生成 `cMapUrl`/`standardFontDataUrl`/`wasmUrl`；pdfjs `getFactoryUrlProp` 硬要求 `endsWith('/')`，而 Windows `sep === '\\'`，故在 `engine.ts` 第 29 行 `getDocument` 同步调用处、`try`（第 31 行）之前抛出，被 `novel-import-pdf-worker.ts` 外层 catch 归类为 `render-failed`。POSIX 下 `sep === '/'` 因此 Linux/macOS 一直通过。`useWorkerFetch:false` + Node `NodeBinaryDataFactory` 走 `` `${baseUrl}${filename}` `` 字符串拼接后 `fs/promises.readFile`，Windows 下盘符普通路径混合 `/` 合法可读。
  - 临时远端诊断分支处置：`probe/win-pdf-diag-6` 由探针脚本自动删除；`release-020-probe-winpdf-20261225b-r4` 与 `-r6` 在确认本地 `.fetch.json` `merkleVerified === true` 且 `ls-remote` SHA 一致后经 SSH 精确删除；其余探针 orphan 分支在本地 Merkle 核验归档后已删，剩余 `pf`/`out` 临时分支留待 `final-cleanup-and-check.mjs` 按精确名单删除。所有推送均无 `--force`、refspec 无前导 `+`。

### 2. `S2` TDD、冻结与第 3 轮独立 code review

- 隔离测试树：`W/s2-tdd` 由 `W/reg-new` 经 APFS CoW `cp -Rc` 克隆，**不触碰正在跑 `S1` 全量回归的 `W/reg-new`，也不改主仓 `node_modules`**。
- 仅先加 `PDFS-U06` 跑 RED：`E/tdd/s2-hotfix-red.tap` `tests=6, pass=5, fail=1, cancelled=0, skipped=0`，唯一 `not ok 6` 为 `PDFS-U06`，失败为预期 `AssertionError`（`mappedNodes loop must normalize verbatim/file paths before native realpath`），非 import/语法错误。
- 应用两处最小修复后跑 GREEN：
  - `scripts/verify-packaged-pdf-synthetic.mjs`：`mappedNodes` 循环改为 `cleanedP` + `realpathSync.native(cleanedP)`（其余行零改动，含 child catch、Worker `env`、禁网 bootstrap、负例与 stderr 空断言）。
  - `desktop/main/novel-import-pdf-resources.ts`：第 26 行三个 URL 改为 `join(base,'...')+'/'`，import 去掉未再使用的 `sep`（第 5 行）。
  - GREEN 与关联单文件测试（均在 `W/s2-tdd` 串行执行）：`E/tdd/s2-hotfix-green.tap` 6/6 过；`s2-hotfix-release-guest-accept.tap` 20/20；`s2-hotfix-novel-import-pdf.tap` 46/46；`s2-hotfix-novel-import-pdf-source-text.tap` 11/11。`test:package` 不含该测试文件，其 `53/51/2` 计数预期不受影响。
- 第 3 轮独立 code review：只读 `explore` 子代理审核 `S1→S2` diff 结论 **通过**（0 阻断、0 严重，3 条非阻断项），原文与主代理逐条处置已追加至 `04-code-review.md` 末尾。
- `S2` 冻结（`E/drivers/freeze-s2.mjs`，全部硬断言通过后原子写 `E/source-snapshot.json`，原 `S1` 备份于 `E/source-snapshot-s1.json`，完整 patch 存 `E/source-snapshot/s2.patch`）：
  - `S2` = `641362301a1cbab8516f372f1c3436b17f45e95c`，树 = `541382ded87dba4552056921b04e6123ac49271e`，唯一父提交 = `HEAD 9a3ffe05c915190204f893b2a4a7206a97df4eac`。
  - `git diff --name-only S1 S2` 精确等于上述 3 个路径；相对 `HEAD` 变更/新增路径共 **46** 个；`categories`（A/B/C/D）成员不变，`D` 文件内容与 `S1` 逐字节相同；`package.json`/`package-lock.json`/`prisma`/`docs` 与 `HEAD` 树相同；46 个变更 blob 全 ≤5 MiB、5 条密钥正则 0 命中、>5 MiB 大 blob 集合与 `HEAD` 完全相等；无 `.env`/`.tools/`。
  - 主仓工作区保护：`desktop/main/novel-import-pdf-resources.ts` 通过临时 `GIT_INDEX_FILE`（同时 `GIT_WORK_TREE=/tmp`）`hash-object` + `update-index --cacheinfo` 写入 `S2` 树，**主仓工作区该已跟踪文件保持 `HEAD` 原字节未动**；`git status --short` 相对阶段 0 基线的 `added` 仍精确等于 4 个计划内 `??` 文件，`removed=[]`，`git diff --cached` SHA-256 仍为 `e3b0c442…`（空 diff）。`run-mac-arch.mjs` 从 `git archive S2` 取树构建，故构建产物含完整 `S2` 修复。
  - 正在运行的 `S1` 全量回归不受影响：`stage2-regression.mjs` 启动时已把 `S_SHA`（`S1`）与 `snap` 读入进程内存，测试树均为 `git archive` 生成的独立目录，D 文件来自 `git show S1:...`。`S1` 全量跑完并确认 `releaseStage2HardGatesPassed` 后，再按 `run-after-regression.mjs` 严格串行执行 fresh `W/reg-new-s2` 的 `verify-s2-delta.mjs`（tsc/定向 65 项/PDF 单测/worker bundle 哈希变化）→ Mac arm64 → Mac x64 → 四包组装 → `apple.json` → 非 force `push-cv`。

### 3. Phase A `Cb4`（批次 `20261225c`，`S2` 同源 Win/Linux 构建）结果

- `Cb4` = `f4246ec36c24bb1958e77c8f20582ae7528b333d`（父 `Cb3`，非 force 推至 `build/0.2.0-vm`；`git diff --name-only S2 Cb4` 精确等于 4 个 `WORKFLOW_DIFF_PATHS`；`REL-YML` 与 `PUSH-SELF` 在 `Cb4` 自身 workflow blob 解出目录上通过，日志在 `E/pre-push/`）。
- GitHub Actions run `51725578257`（`.github/workflows/release-020.yml`，`head_sha = Cb4`）：`preflight`、`package-linux`、`package-win` 三个 job 全部 `completed / success`（`package-win` 04:36:34Z–04:41:22Z；`package-linux` 04:36:37Z–04:39:51Z）。
- `watch-phase-a.mjs` 退出码 0，两包均经并行 Range 拉取、逐文件 git blob SHA-1 Merkle 校验、bot commit 四元组核对、`ls-remote` SHA 稳定核对、整包 SHA-256 与魔数/xz 头/静态与 PDF 结果硬断言通过：

| 目标 | 安装包字节 | 基线字节 | 减少字节 / 比例 | SHA-256 | `pdfPassed` | PDF `workerHash` |
| --- | --- | --- | --- | --- | --- | --- |
| Windows x64 | 178,524,059 | 206,371,333 | 27,847,274 / 13.49% | `04fb2cdd6e17b174b92bca88c0e082edeca92629b5203732e7156aa28bd77b43` | `true` | `4fb12a594df04c7b83efc80b0678ea39f144660107c27df4ce73fa79d556065f` |
| Linux x64 | 173,622,050 | 260,120,332 | 86,498,282 / 33.25% | `11396295bbc7e83721fe82eacc12aab563a1a7626be3c6be18f948732482401e` | `true` | `4fb12a594df04c7b83efc80b0678ea39f144660107c27df4ce73fa79d556065f` |

- 两平台 `pdfWorkerHash` 完全相同（S2 新 worker bundle，区别于 S1 旧 `52645a7d…`），且均与各自包内 `runtime-dependencies.json` 清单哈希一致；`inkByPage` 均为 `[2926, 2934]`（>1000），`pdfjsUnexpectedFiles=[]`，cmap 缺失/损坏负例与恢复渲染全过。Windows 负例与光栅化在真实 Windows runner 完整跑通，闭合了第 3 轮 code review 第 1 项“全新完整构建产物跑包级探针”的操作前提。
- 静态瘦身硬项：Win 与 Linux `prunedFilesBytes` 均为 `77,829,694`（≥73,400,320），`localesKept` 均为 `en-US.pak`/`zh-CN.pak`；Linux `muslSkippedBytes = 48,314,827`（≥41,943,040），AppImage xz `compression=4`、`blockSize=1048576`、`superblockOffset=188392`。结果 JSON：`E/fetch-out-win-x64.json`、`E/fetch-out-linux-x64.json`（均记录 `batch: 20261225c`、`commit: Cb4`）。`20261225b` 在 `S1` 上产出的 Linux 包不作为最终交付，四包统一使用 `S2` 产物。
